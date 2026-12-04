/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 * Capa de Persistencia Compartida (PostgreSQL para Render / Disco Persistente o JSON Atómico)
 * SIG KPI — Limones Piuranos S.A.C.
 */

import fs from 'fs';
import path from 'path';
import { Pool } from 'pg';
import {
  INITIAL_USERS,
  KPIS,
  buildInitialMonthlyRecords,
  INITIAL_AUDIT_LOGS
} from '../data/seedData.ts';
import {
  MonthlyRecord,
  AuditLogEntry,
  UserAccount,
  KPIDefinition
} from '../types/sig.ts';

export interface PersistedState {
  users: UserAccount[];
  kpis: KPIDefinition[];
  records: MonthlyRecord[];
  auditLogs: AuditLogEntry[];
}

export type StorageMode = 'postgres' | 'file';

function serializeKpis(kpis: KPIDefinition[]) {
  return kpis.map(k => ({
    ...k,
    computeResult: undefined
  }));
}

function hydrateKpis(savedKpis: any[]): KPIDefinition[] {
  return KPIS.map(localKpi => {
    const match = savedKpis?.find((sk: any) => sk.id === localKpi.id);
    if (match) {
      return {
        ...localKpi,
        targetValue: typeof match.targetValue === 'number' ? match.targetValue : localKpi.targetValue,
        warningTolerance: typeof match.warningTolerance === 'number' ? match.warningTolerance : localKpi.warningTolerance,
        notes: typeof match.notes === 'string' ? match.notes : localKpi.notes
      };
    }
    return localKpi;
  });
}

export class PersistenceStore {
  public mode: StorageMode = 'file';
  private pool: Pool | null = null;
  private dbFile: string;
  private state: PersistedState;

  constructor() {
    const dataDir = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : process.cwd();
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    this.dbFile = path.join(dataDir, 'data_sig_kpi.json');

    this.state = {
      users: [...INITIAL_USERS],
      kpis: [...KPIS],
      records: buildInitialMonthlyRecords(),
      auditLogs: [...INITIAL_AUDIT_LOGS]
    };
  }

  public async init(): Promise<void> {
    const databaseUrl = process.env.DATABASE_URL?.trim();

    if (databaseUrl) {
      try {
        const isLocal =
          databaseUrl.includes('localhost') ||
          databaseUrl.includes('127.0.0.1') ||
          databaseUrl.includes('sslmode=disable');

        this.pool = new Pool({
          connectionString: databaseUrl,
          ssl: isLocal ? false : { rejectUnauthorized: false },
          max: 10,
          idleTimeoutMillis: 30000
        });

        await this.pool.query(`
          CREATE TABLE IF NOT EXISTS sig_users (
            id TEXT PRIMARY KEY,
            data JSONB NOT NULL
          );
          CREATE TABLE IF NOT EXISTS sig_kpis (
            id TEXT PRIMARY KEY,
            data JSONB NOT NULL
          );
          CREATE TABLE IF NOT EXISTS sig_records (
            id TEXT PRIMARY KEY,
            kpi_id TEXT NOT NULL,
            period TEXT NOT NULL,
            record_status TEXT NOT NULL,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            data JSONB NOT NULL
          );
          CREATE INDEX IF NOT EXISTS idx_sig_records_kpi_period ON sig_records(kpi_id, period);
          CREATE INDEX IF NOT EXISTS idx_sig_records_status ON sig_records(record_status);
          CREATE TABLE IF NOT EXISTS sig_audit_logs (
            id TEXT PRIMARY KEY,
            timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            data JSONB NOT NULL
          );
        `);

        // Seed if database is empty
        const { rows: countRows } = await this.pool.query('SELECT COUNT(*)::int AS cnt FROM sig_records');
        if (countRows[0].cnt === 0) {
          await this.seedPostgres();
        } else {
          await this.syncFromPostgres();
        }

        this.mode = 'postgres';
        console.log('[SIG KPI] Conectado a PostgreSQL persistente compartido.');
        return;
      } catch (err) {
        console.error('[SIG KPI] Error conectando a PostgreSQL, usando almacenamiento en archivo:', err);
        this.pool = null;
      }
    }

    this.mode = 'file';
    this.loadFromFile();
  }

  private async seedPostgres(): Promise<void> {
    if (!this.pool) return;
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      for (const u of INITIAL_USERS) {
        await client.query(
          'INSERT INTO sig_users (id, data) VALUES ($1, $2::jsonb) ON CONFLICT (id) DO NOTHING',
          [u.id, JSON.stringify(u)]
        );
      }

      for (const k of serializeKpis(KPIS)) {
        await client.query(
          'INSERT INTO sig_kpis (id, data) VALUES ($1, $2::jsonb) ON CONFLICT (id) DO NOTHING',
          [k.id, JSON.stringify(k)]
        );
      }

      const initialRecords = buildInitialMonthlyRecords();
      for (const r of initialRecords) {
        await client.query(
          `INSERT INTO sig_records (id, kpi_id, period, record_status, updated_at, data)
           VALUES ($1, $2, $3, $4, $5, $6::jsonb)
           ON CONFLICT (id) DO NOTHING`,
          [r.id, r.kpiId, r.period, r.recordStatus, r.updatedAt || new Date().toISOString(), JSON.stringify(r)]
        );
      }

      for (const log of INITIAL_AUDIT_LOGS) {
        await client.query(
          `INSERT INTO sig_audit_logs (id, timestamp, data)
           VALUES ($1, $2, $3::jsonb)
           ON CONFLICT (id) DO NOTHING`,
          [log.id, log.timestamp, JSON.stringify(log)]
        );
      }

      await client.query('COMMIT');
      await this.syncFromPostgres();
      console.log('[SIG KPI] Base de datos PostgreSQL inicializada con el semillero oficial LP-SIG-FR-011.');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  private async syncFromPostgres(): Promise<void> {
    if (!this.pool) return;
    const [usersRes, kpisRes, recordsRes, auditRes] = await Promise.all([
      this.pool.query('SELECT data FROM sig_users ORDER BY id ASC'),
      this.pool.query('SELECT data FROM sig_kpis ORDER BY id ASC'),
      this.pool.query('SELECT data FROM sig_records ORDER BY period DESC, id ASC'),
      this.pool.query('SELECT data FROM sig_audit_logs ORDER BY timestamp DESC LIMIT 200')
    ]);

    if (usersRes.rows.length > 0) {
      this.state.users = usersRes.rows.map(r => r.data as UserAccount);
    }
    if (kpisRes.rows.length > 0) {
      this.state.kpis = hydrateKpis(kpisRes.rows.map(r => r.data));
    }
    if (recordsRes.rows.length > 0) {
      this.state.records = recordsRes.rows.map(r => r.data as MonthlyRecord);
    }
    if (auditRes.rows.length > 0) {
      this.state.auditLogs = auditRes.rows.map(r => r.data as AuditLogEntry);
    }
  }

  private loadFromFile(): void {
    try {
      if (fs.existsSync(this.dbFile)) {
        const raw = fs.readFileSync(this.dbFile, 'utf-8');
        const parsed = JSON.parse(raw);
        if (parsed.records && Array.isArray(parsed.records)) {
          this.state.records = parsed.records;
        }
        if (parsed.auditLogs && Array.isArray(parsed.auditLogs)) {
          this.state.auditLogs = parsed.auditLogs;
        }
        if (parsed.users && Array.isArray(parsed.users)) {
          this.state.users = parsed.users;
        }
        if (parsed.kpis && Array.isArray(parsed.kpis)) {
          this.state.kpis = hydrateKpis(parsed.kpis);
        }
        console.log('[SIG KPI] Estado persistido cargado exitosamente desde', this.dbFile);
      } else {
        this.saveToFile();
        console.log('[SIG KPI] Archivo de persistencia inicial creado en', this.dbFile);
      }
    } catch (err) {
      console.warn('[SIG KPI] Error leyendo archivo persistido, usando semillero inicial:', err);
    }
  }

  private saveToFile(): void {
    try {
      const toSave = {
        users: this.state.users,
        kpis: serializeKpis(this.state.kpis),
        records: this.state.records,
        auditLogs: this.state.auditLogs,
        updatedAt: new Date().toISOString()
      };
      const tmpFile = `${this.dbFile}.tmp`;
      fs.writeFileSync(tmpFile, JSON.stringify(toSave, null, 2), 'utf-8');
      fs.renameSync(tmpFile, this.dbFile);
    } catch (err) {
      console.error('[SIG KPI] Error al guardar estado en disco:', err);
      throw err;
    }
  }

  public async getState(): Promise<PersistedState> {
    if (this.mode === 'postgres' && this.pool) {
      await this.syncFromPostgres();
    }
    return this.state;
  }

  public async upsertRecord(record: MonthlyRecord): Promise<void> {
    const idx = this.state.records.findIndex(r => r.id === record.id || (r.kpiId === record.kpiId && r.period === record.period));
    if (idx >= 0) {
      this.state.records[idx] = record;
    } else {
      this.state.records.push(record);
    }

    if (this.mode === 'postgres' && this.pool) {
      await this.pool.query(
        `INSERT INTO sig_records (id, kpi_id, period, record_status, updated_at, data)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb)
         ON CONFLICT (id) DO UPDATE SET
           kpi_id = EXCLUDED.kpi_id,
           period = EXCLUDED.period,
           record_status = EXCLUDED.record_status,
           updated_at = EXCLUDED.updated_at,
           data = EXCLUDED.data`,
        [record.id, record.kpiId, record.period, record.recordStatus, record.updatedAt || new Date().toISOString(), JSON.stringify(record)]
      );
    } else {
      this.saveToFile();
    }
  }

  public async saveAllRecords(records: MonthlyRecord[]): Promise<void> {
    this.state.records = records;
    if (this.mode === 'postgres' && this.pool) {
      const client = await this.pool.connect();
      try {
        await client.query('BEGIN');
        for (const r of records) {
          await client.query(
            `INSERT INTO sig_records (id, kpi_id, period, record_status, updated_at, data)
             VALUES ($1, $2, $3, $4, $5, $6::jsonb)
             ON CONFLICT (id) DO UPDATE SET
               record_status = EXCLUDED.record_status,
               updated_at = EXCLUDED.updated_at,
               data = EXCLUDED.data`,
            [r.id, r.kpiId, r.period, r.recordStatus, r.updatedAt || new Date().toISOString(), JSON.stringify(r)]
          );
        }
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    } else {
      this.saveToFile();
    }
  }

  public async updateKpi(kpi: KPIDefinition): Promise<void> {
    const idx = this.state.kpis.findIndex(k => k.id === kpi.id);
    if (idx >= 0) {
      this.state.kpis[idx] = kpi;
    }

    if (this.mode === 'postgres' && this.pool) {
      const serialized = { ...kpi, computeResult: undefined };
      await this.pool.query(
        `INSERT INTO sig_kpis (id, data) VALUES ($1, $2::jsonb)
         ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data`,
        [kpi.id, JSON.stringify(serialized)]
      );
    } else {
      this.saveToFile();
    }
  }

  public async updateUser(user: UserAccount): Promise<void> {
    const idx = this.state.users.findIndex(u => u.id === user.id);
    if (idx >= 0) {
      this.state.users[idx] = user;
    }

    if (this.mode === 'postgres' && this.pool) {
      await this.pool.query(
        `INSERT INTO sig_users (id, data) VALUES ($1, $2::jsonb)
         ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data`,
        [user.id, JSON.stringify(user)]
      );
    } else {
      this.saveToFile();
    }
  }

  public async addAuditLog(entry: AuditLogEntry): Promise<void> {
    this.state.auditLogs.unshift(entry);
    if (this.state.auditLogs.length > 500) {
      this.state.auditLogs = this.state.auditLogs.slice(0, 500);
    }

    if (this.mode === 'postgres' && this.pool) {
      await this.pool.query(
        `INSERT INTO sig_audit_logs (id, timestamp, data)
         VALUES ($1, $2, $3::jsonb)
         ON CONFLICT (id) DO NOTHING`,
        [entry.id, entry.timestamp, JSON.stringify(entry)]
      );
    } else {
      this.saveToFile();
    }
  }

  public async resetToSeed(auditEntry: AuditLogEntry): Promise<PersistedState> {
    const initialRecords = buildInitialMonthlyRecords();
    const initialAudit = [auditEntry, ...INITIAL_AUDIT_LOGS];

    this.state = {
      users: [...INITIAL_USERS],
      kpis: [...KPIS],
      records: initialRecords,
      auditLogs: initialAudit
    };

    if (this.mode === 'postgres' && this.pool) {
      const client = await this.pool.connect();
      try {
        await client.query('BEGIN');
        await client.query('TRUNCATE sig_users, sig_kpis, sig_records, sig_audit_logs');
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
      await this.seedPostgres();
      await this.addAuditLog(auditEntry);
    } else {
      this.saveToFile();
    }

    return this.state;
  }

  public getStorageInfo() {
    return {
      mode: this.mode,
      path: this.mode === 'postgres' ? 'PostgreSQL (DATABASE_URL)' : this.dbFile
    };
  }
}
