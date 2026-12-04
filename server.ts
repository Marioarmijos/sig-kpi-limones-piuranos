/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 * Servidor Express Full-Stack con persistencia compartida (PostgreSQL / Disco Persistente)
 * e integración Vite (desarrollo) / dist estático (producción en Render)
 * SIG KPI — Limones Piuranos S.A.C.
 */

import 'dotenv/config';
import express, { Request, Response, NextFunction } from 'express';
import { createServer as createViteServer } from 'vite';
import fs from 'fs';
import path from 'path';
import {
  PROCESSES,
  OPERATIONAL_LINES,
  KPIS,
  evaluateKPICompliance
} from './src/data/seedData.ts';
import {
  MonthlyRecord,
  AuditLogEntry,
  ComplianceStatus
} from './src/types/sig.ts';
import { PersistenceStore } from './src/db/persistence.ts';

const PORT = Number(process.env.PORT) || 3000;
const store = new PersistenceStore();

async function startServer() {
  await store.init();

  const app = express();
  app.use(express.json({ limit: '100mb' }));
  app.use(express.urlencoded({ limit: '100mb', extended: true }));

  // === REST API ENDPOINTS ===

  // 0. Healthcheck endpoint (útil para Render y diagnóstico de almacenamiento)
  app.get('/api/health', async (_req: Request, res: Response) => {
    try {
      const state = await store.getState();
      const pendingValidationCount = state.records.filter(r => r.recordStatus === 'REGISTRADO').length;
      res.json({
        ok: true,
        ...store.getStorageInfo(),
        recordsCount: state.records.length,
        pendingValidationCount,
        timestamp: new Date().toISOString()
      });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'Error verificando almacenamiento' });
    }
  });

  // 1. Bootstrap full application data
  app.get('/api/bootstrap', async (_req: Request, res: Response) => {
    try {
      const state = await store.getState();
      const limaDateStr = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Lima',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      }).format(new Date());

      res.json({
        success: true,
        data: {
          company: 'Limones Piuranos S.A.C.',
          standard: 'ISO 9001:2015 & BASC',
          documentCode: 'LP-SIG-FR-011',
          version: '04',
          responsible: 'Ing. Mario Armijos Llontop',
          processes: PROCESSES,
          operationalLines: OPERATIONAL_LINES,
          users: state.users,
          kpis: state.kpis.map(k => ({
            ...k,
            computeResult: undefined
          })),
          records: state.records,
          auditLogs: state.auditLogs.slice(0, 100),
          currentDateInLima: limaDateStr,
          storageInfo: store.getStorageInfo()
        }
      });
    } catch (err: any) {
      console.error('[SIG KPI] Error en /api/bootstrap:', err);
      res.status(500).json({ success: false, error: 'No se pudo leer la base de datos del servidor.' });
    }
  });

  // 2. Save monthly KPI entry (Draft or Submitted for validation)
  app.post('/api/records/save', async (req: Request, res: Response) => {
    try {
      const {
        kpiId,
        period,
        inputs,
        observations,
        evidenceRef,
        evidenceFiles,
        userEmail,
        userName,
        submitForValidation
      } = req.body;

      if (!kpiId || !period || !inputs) {
        res.status(400).json({ success: false, error: 'Faltan parámetros obligatorios (kpiId, period, inputs).' });
        return;
      }

      const state = await store.getState();
      const kpi = state.kpis.find(k => k.id === kpiId) || KPIS.find(k => k.id === kpiId);
      if (!kpi) {
        res.status(404).json({ success: false, error: 'Indicador no encontrado.' });
        return;
      }

      const num = Number(inputs.numerador ?? 0);
      const den = Number(inputs.denominador ?? 1);
      if (!Number.isFinite(num) || !Number.isFinite(den)) {
        res.status(400).json({ success: false, error: 'Los valores numéricos ingresados no son válidos.' });
        return;
      }

      let calculated: number;
      if (kpi.variables.length >= 2) {
        if (den === 0) {
          calculated = 0;
        } else {
          calculated = Number(((num / den) * 100).toFixed(1));
        }
      } else {
        calculated = num;
      }

      const compliance: ComplianceStatus = evaluateKPICompliance(kpi, calculated);
      const status = submitForValidation ? 'REGISTRADO' : 'BORRADOR';

      const existing = state.records.find(r => r.kpiId === kpiId && r.period === period);
      const recordId = existing ? existing.id : `rec_${kpiId}_${period}`;
      const prevResult = existing ? existing.calculatedResult : null;

      const record: MonthlyRecord = {
        id: recordId,
        kpiId,
        period,
        inputs: {
          numerador: num,
          denominador: den
        },
        calculatedResult: calculated,
        complianceStatus: compliance,
        recordStatus: status,
        observations: observations || '',
        evidenceRef: evidenceRef || '',
        evidenceFiles: Array.isArray(evidenceFiles)
          ? evidenceFiles
          : (existing?.evidenceFiles ? existing.evidenceFiles : []),
        updatedBy: userEmail || 'siglimonespiuranos@gmail.com',
        updatedAt: new Date().toISOString()
      };

      const audit: AuditLogEntry = {
        id: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        timestamp: new Date().toISOString(),
        userEmail: userEmail || 'siglimonespiuranos@gmail.com',
        userName: userName || 'Usuario SIG',
        action: existing ? 'UPDATE' : 'CREATE',
        entity: 'RECORD',
        entityId: `${kpi.code} (${period})`,
        description: submitForValidation
          ? `Envío de registro mensual para validación: ${calculated}${kpi.unit} [${compliance}]`
          : `Guardado en borrador: ${calculated}${kpi.unit}`,
        previousValue: prevResult !== null ? `${prevResult}${kpi.unit}` : undefined,
        newValue: `${calculated}${kpi.unit}`
      };

      await store.upsertRecord(record);
      await store.addAuditLog(audit);

      res.json({ success: true, record, audit });
    } catch (err: any) {
      console.error('[SIG KPI] Error en /api/records/save:', err);
      res.status(500).json({ success: false, error: err?.message || 'Error interno al guardar el registro.' });
    }
  });

  // 3. Admin Review & Approval / Return
  app.post('/api/records/review', async (req: Request, res: Response) => {
    try {
      const { recordId, action, rejectionReason, userEmail, userName } = req.body;
      if (!recordId || (action !== 'VALIDATE' && action !== 'RETURN')) {
        res.status(400).json({ success: false, error: 'Parámetros de revisión inválidos.' });
        return;
      }

      const state = await store.getState();
      const existing = state.records.find(r => r.id === recordId);
      if (!existing) {
        res.status(404).json({ success: false, error: 'Registro no encontrado.' });
        return;
      }

      const kpi = state.kpis.find(k => k.id === existing.kpiId) || KPIS.find(k => k.id === existing.kpiId);
      const kpiCode = kpi ? kpi.code : existing.kpiId;

      const updatedRecord: MonthlyRecord = { ...existing };
      let audit: AuditLogEntry;

      if (action === 'VALIDATE') {
        updatedRecord.recordStatus = 'VALIDADO';
        updatedRecord.validatedBy = userEmail || 'siglimonespiuranos@gmail.com';
        updatedRecord.validatedAt = new Date().toISOString();
        updatedRecord.rejectionReason = undefined;

        audit = {
          id: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          timestamp: new Date().toISOString(),
          userEmail: userEmail || 'siglimonespiuranos@gmail.com',
          userName: userName || 'Administrador SIG',
          action: 'VALIDATE',
          entity: 'RECORD',
          entityId: `${kpiCode} (${updatedRecord.period})`,
          description: `Validación y aprobación definitiva de registro mensual por Gerencia SIG.`
        };
      } else {
        updatedRecord.recordStatus = 'DEVUELTO';
        updatedRecord.rejectionReason = rejectionReason || 'Observado para corrección de datos de origen.';

        audit = {
          id: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          timestamp: new Date().toISOString(),
          userEmail: userEmail || 'siglimonespiuranos@gmail.com',
          userName: userName || 'Administrador SIG',
          action: 'RETURN',
          entity: 'RECORD',
          entityId: `${kpiCode} (${updatedRecord.period})`,
          description: `Devolución de registro para subsanación. Motivo: ${updatedRecord.rejectionReason}`
        };
      }

      await store.upsertRecord(updatedRecord);
      await store.addAuditLog(audit);

      res.json({ success: true, record: updatedRecord, audit });
    } catch (err: any) {
      console.error('[SIG KPI] Error en /api/records/review:', err);
      res.status(500).json({ success: false, error: err?.message || 'Error al procesar validación.' });
    }
  });

  // 3b. Admin Delete Individual File to liberate workspace space
  app.post('/api/records/delete-file', async (req: Request, res: Response) => {
    try {
      const { recordId, fileId, userEmail, userName } = req.body;
      const state = await store.getState();

      const existing = state.records.find(r => r.id === recordId);
      if (!existing || !existing.evidenceFiles) {
        res.status(404).json({ success: false, error: 'Registro o archivos no encontrados.' });
        return;
      }

      const fileIndex = existing.evidenceFiles.findIndex(f => f.id === fileId);
      if (fileIndex === -1) {
        res.status(404).json({ success: false, error: 'Archivo no encontrado en el registro.' });
        return;
      }

      const removedFile = existing.evidenceFiles[fileIndex];
      const remainingFiles = existing.evidenceFiles.filter(f => f.id !== fileId);
      const updatedRecord: MonthlyRecord = { ...existing, evidenceFiles: remainingFiles };

      const kpi = KPIS.find(k => k.id === updatedRecord.kpiId);
      const kpiCode = kpi ? kpi.code : updatedRecord.kpiId;

      await store.upsertRecord(updatedRecord);
      await store.addAuditLog({
        id: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        timestamp: new Date().toISOString(),
        userEmail: userEmail || 'siglimonespiuranos@gmail.com',
        userName: userName || 'Administrador SIG',
        action: 'UPDATE',
        entity: 'RECORD',
        entityId: `${kpiCode} (${updatedRecord.period})`,
        description: `Liberación de espacio de trabajo: Se eliminó el archivo de evidencia "${removedFile.name}" (${(removedFile.size / 1024).toFixed(1)} KB).`
      });

      res.json({
        success: true,
        record: updatedRecord,
        freedBytes: removedFile.size,
        removedFileName: removedFile.name
      });
    } catch (err: any) {
      console.error('[SIG KPI] Error en /api/records/delete-file:', err);
      res.status(500).json({ success: false, error: err?.message || 'Error eliminando archivo.' });
    }
  });

  // 3c. Admin Bulk Delete Files to liberate workspace space
  app.post('/api/admin/clean-files', async (req: Request, res: Response) => {
    try {
      const { fileIds, userEmail, userName } = req.body;
      if (!Array.isArray(fileIds) || fileIds.length === 0) {
        res.status(400).json({ success: false, error: 'Lista de archivos vacía.' });
        return;
      }

      const state = await store.getState();
      let totalFreedBytes = 0;
      let deletedCount = 0;
      const targetSet = new Set(fileIds);

      const updatedRecords = state.records.map(rec => {
        if (rec.evidenceFiles && rec.evidenceFiles.length > 0) {
          const remaining = rec.evidenceFiles.filter(f => {
            if (targetSet.has(f.id)) {
              totalFreedBytes += f.size;
              deletedCount++;
              return false;
            }
            return true;
          });
          return { ...rec, evidenceFiles: remaining };
        }
        return rec;
      });

      await store.saveAllRecords(updatedRecords);
      await store.addAuditLog({
        id: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        timestamp: new Date().toISOString(),
        userEmail: userEmail || 'siglimonespiuranos@gmail.com',
        userName: userName || 'Administrador SIG',
        action: 'UPDATE',
        entity: 'RECORD',
        entityId: 'ALMACENAMIENTO',
        description: `Limpieza administrativa de almacenamiento: Se eliminaron ${deletedCount} archivos liberando ${(totalFreedBytes / (1024 * 1024)).toFixed(2)} MB.`
      });

      res.json({
        success: true,
        deletedCount,
        freedBytes: totalFreedBytes,
        records: updatedRecords
      });
    } catch (err: any) {
      console.error('[SIG KPI] Error en /api/admin/clean-files:', err);
      res.status(500).json({ success: false, error: err?.message || 'Error limpiando almacenamiento.' });
    }
  });

  // 4. Update KPI targets / tolerances
  app.post('/api/kpis/update', async (req: Request, res: Response) => {
    try {
      const { kpiId, targetValue, warningTolerance, notes, userEmail, userName } = req.body;
      const state = await store.getState();

      const existing = state.kpis.find(k => k.id === kpiId);
      if (!existing) {
        res.status(404).json({ success: false, error: 'KPI no encontrado.' });
        return;
      }

      const prevTarget = existing.targetValue;
      const updatedKpi = {
        ...existing,
        targetValue: typeof targetValue === 'number' ? targetValue : existing.targetValue,
        warningTolerance: typeof warningTolerance === 'number' ? warningTolerance : existing.warningTolerance,
        notes: typeof notes === 'string' ? notes : existing.notes
      };

      await store.updateKpi(updatedKpi);
      await store.addAuditLog({
        id: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        timestamp: new Date().toISOString(),
        userEmail: userEmail || 'siglimonespiuranos@gmail.com',
        userName: userName || 'Administrador SIG',
        action: 'CONFIG_CHANGE',
        entity: 'KPI',
        entityId: updatedKpi.code,
        description: `Actualización de meta y parámetros del indicador.`,
        previousValue: `Meta: ${prevTarget}${updatedKpi.unit}`,
        newValue: `Meta: ${updatedKpi.targetValue}${updatedKpi.unit}, Tolerancia: ${updatedKpi.warningTolerance}`
      });

      res.json({ success: true, kpi: { ...updatedKpi, computeResult: undefined } });
    } catch (err: any) {
      console.error('[SIG KPI] Error en /api/kpis/update:', err);
      res.status(500).json({ success: false, error: err?.message || 'Error actualizando indicador.' });
    }
  });

  // 5. Update user assignment & line limits
  app.post('/api/users/update', async (req: Request, res: Response) => {
    try {
      const { userId, processIds, operationalLineId, active, userEmail, userName } = req.body;
      const state = await store.getState();

      const targetUser = state.users.find(u => u.id === userId);
      if (!targetUser) {
        res.status(404).json({ success: false, error: 'Usuario no encontrado.' });
        return;
      }

      if (operationalLineId && operationalLineId !== 'GENERAL') {
        const activeLineUsers = state.users.filter(
          u => u.id !== userId && u.operationalLineId === operationalLineId && u.active
        );
        if (activeLineUsers.length >= 3) {
          res.status(400).json({
            success: false,
            error: `Se ha alcanzado el límite máximo de 3 usuarios activos para la línea operativa ${operationalLineId}.`
          });
          return;
        }
      }

      const updatedUser = {
        ...targetUser,
        processIds: Array.isArray(processIds) ? processIds : targetUser.processIds,
        operationalLineId: operationalLineId !== undefined ? operationalLineId : targetUser.operationalLineId,
        active: typeof active === 'boolean' ? active : targetUser.active
      };

      await store.updateUser(updatedUser);
      await store.addAuditLog({
        id: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        timestamp: new Date().toISOString(),
        userEmail: userEmail || 'siglimonespiuranos@gmail.com',
        userName: userName || 'Administrador SIG',
        action: 'CONFIG_CHANGE',
        entity: 'USER',
        entityId: updatedUser.email,
        description: `Modificación de asignación de procesos y línea operativa.`
      });

      const refreshedState = await store.getState();
      res.json({ success: true, users: refreshedState.users });
    } catch (err: any) {
      console.error('[SIG KPI] Error en /api/users/update:', err);
      res.status(500).json({ success: false, error: err?.message || 'Error actualizando usuario.' });
    }
  });

  // 6. Simulate Notification & Reminders Engine (Rule: 29th of current month to 2nd of next month, America/Lima)
  app.post('/api/reminders/simulate', async (req: Request, res: Response) => {
    try {
      const { simulatedDateStr, period } = req.body;
      const state = await store.getState();

      const dateToUse = simulatedDateStr ? new Date(`${simulatedDateStr}T12:00:00Z`) : new Date();
      const day = dateToUse.getDate();
      const year = dateToUse.getFullYear();
      const month = dateToUse.getMonth();
      const lastDayOfMonth = new Date(year, month + 1, 0).getDate();

      const isInWindow = (day >= Math.min(29, lastDayOfMonth) && day <= lastDayOfMonth) || (day >= 1 && day <= 2);
      const targetPeriod = period || `${year}-${String(month + 1).padStart(2, '0')}`;

      const pendingByProcess: Record<string, { count: number; processName: string; responsible: string[] }> = {};

      PROCESSES.forEach(proc => {
        const procKpis = KPIS.filter(k => k.processId === proc.id && k.frequency === 'MENSUAL');
        let pendingCount = 0;

        procKpis.forEach(k => {
          const rec = state.records.find(r => r.kpiId === k.id && r.period === targetPeriod);
          if (!rec || rec.recordStatus === 'BORRADOR' || rec.recordStatus === 'DEVUELTO') {
            pendingCount++;
          }
        });

        if (pendingCount > 0) {
          const assignedUsers = state.users.filter(u => u.processIds.includes(proc.id) && u.active);
          pendingByProcess[proc.id] = {
            count: pendingCount,
            processName: proc.name,
            responsible: assignedUsers.map(u => u.email)
          };
        }
      });

      res.json({
        success: true,
        simulation: {
          evaluatedDate: dateToUse.toISOString().split('T')[0],
          targetPeriod,
          isInNotificationWindow: isInWindow,
          windowRule: 'Día 29 de cada mes hasta el día 2 del mes siguiente (America/Lima)',
          pendingProcessesCount: Object.keys(pendingByProcess).length,
          pendingProcesses: Object.entries(pendingByProcess).map(([procId, val]) => ({
            processId: procId,
            processName: val.processName,
            pendingCount: val.count,
            recipientEmails: val.responsible.length > 0 ? val.responsible : ['siglimonespiuranos@gmail.com']
          }))
        }
      });
    } catch (err: any) {
      console.error('[SIG KPI] Error en /api/reminders/simulate:', err);
      res.status(500).json({ success: false, error: err?.message || 'Error simulando recordatorios.' });
    }
  });

  // 7. Reset to initial official seed from LP-SIG-FR-011 V.04
  app.post('/api/reset', async (_req: Request, res: Response) => {
    try {
      const auditEntry: AuditLogEntry = {
        id: `aud_${Date.now()}`,
        timestamp: new Date().toISOString(),
        userEmail: 'siglimonespiuranos@gmail.com',
        userName: 'Ing. Mario Armijos Llontop',
        action: 'REOPEN',
        entity: 'PERIOD',
        entityId: 'ALL',
        description: 'Restablecimiento oficial de datos históricos desde documento LP-SIG-FR-011 V.04.'
      };
      await store.resetToSeed(auditEntry);
      res.json({ success: true, message: 'Datos restablecidos exitosamente al semillero oficial.' });
    } catch (err: any) {
      console.error('[SIG KPI] Error en /api/reset:', err);
      res.status(500).json({ success: false, error: err?.message || 'Error al restablecer datos.' });
    }
  });

  // Serve static compiled frontend in production (e.g. Render) or Vite dev middleware
  const distPath = path.resolve(process.cwd(), 'dist');
  const distIndex = path.join(distPath, 'index.html');
  if (process.env.NODE_ENV === 'production' && fs.existsSync(distIndex)) {
    app.use(express.static(distPath, { maxAge: '1h' }));
    app.get('*', (req: Request, res: Response, next: NextFunction) => {
      if (req.path.startsWith('/api/')) {
        return next();
      }
      res.sendFile(distIndex);
    });
    console.log('[SIG KPI] Modo PRODUCCIÓN: Sirviendo frontend compilado desde dist/');
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa'
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    const info = store.getStorageInfo();
    console.log(`[SIG KPI] Servidor empresarial escuchando en http://0.0.0.0:${PORT} | Persistencia: ${info.mode} (${info.path})`);
  });
}

startServer().catch(err => {
  console.error('[SIG KPI] Error al iniciar servidor:', err);
  process.exit(1);
});
