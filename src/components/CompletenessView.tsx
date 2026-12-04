/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 * Bandeja de Validación, Control de Completitud, Cierre Mensual y Motor de Recordatorios
 * Limones Piuranos S.A.C.
 */

import React, { useState, useMemo } from 'react';
import {
  KPIDefinition,
  MonthlyRecord,
  ProcessDefinition,
  UserAccount,
  RecordStatus
} from '../types/sig';
import {
  CheckCircle2,
  Send,
  BellRing,
  RefreshCw,
  Eye,
  FileCheck,
  RotateCcw,
  Paperclip,
  Inbox,
  Filter,
  AlertTriangle,
  X
} from 'lucide-react';

interface CompletenessViewProps {
  kpis: KPIDefinition[];
  records: MonthlyRecord[];
  processes: ProcessDefinition[];
  users: UserAccount[];
  selectedPeriod: string;
  onPeriodChange: (period: string) => void;
  currentUser: UserAccount;
  onReviewRecord?: (recordId: string, action: 'VALIDATE' | 'RETURN', reason?: string) => Promise<void>;
  onRefreshData?: () => Promise<void>;
  onOpenRecordDetail?: (kpi: KPIDefinition, record?: MonthlyRecord) => void;
}

const PERIOD_OPTIONS = [
  { value: '2026-01', label: 'Enero 2026' },
  { value: '2026-02', label: 'Febrero 2026' },
  { value: '2026-03', label: 'Marzo 2026' },
  { value: '2026-04', label: 'Abril 2026' },
  { value: '2026-05', label: 'Mayo 2026' },
  { value: '2026-06', label: 'Junio 2026' },
  { value: '2026-07', label: 'Julio 2026' },
  { value: '2026-08', label: 'Agosto 2026' },
  { value: '2026-09', label: 'Setiembre 2026' },
  { value: '2026-10', label: 'Octubre 2026' },
  { value: '2026-11', label: 'Noviembre 2026' },
  { value: '2026-12', label: 'Diciembre 2026' }
];

export const CompletenessView: React.FC<CompletenessViewProps> = ({
  kpis,
  records,
  processes,
  users,
  selectedPeriod,
  onPeriodChange,
  currentUser,
  onReviewRecord,
  onRefreshData,
  onOpenRecordDetail
}) => {
  // Bandeja de Validación filters (defaults: status = REGISTRADO, period = ALL so nothing gets hidden by month)
  const [inboxStatusFilter, setInboxStatusFilter] = useState<'ALL' | RecordStatus>('REGISTRADO');
  const [inboxPeriodFilter, setInboxPeriodFilter] = useState<string>('ALL');
  const [inboxProcessFilter, setInboxProcessFilter] = useState<string>('ALL');
  const [inboxDateFrom, setInboxDateFrom] = useState<string>('');
  const [inboxDateTo, setInboxDateTo] = useState<string>('');
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [processingRecordId, setProcessingRecordId] = useState<string | null>(null);
  const [inboxFeedback, setInboxFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Return reason modal state
  const [returnTarget, setReturnTarget] = useState<{ recordId: string; label: string } | null>(null);
  const [returnReason, setReturnReason] = useState<string>('');

  // Test date simulation state for America/Lima reminder rules
  const [simulatedDate, setSimulatedDate] = useState<string>('2026-08-30');
  const [simulationResult, setSimulationResult] = useState<any | null>(null);
  const [isRunningSim, setIsRunningSim] = useState<boolean>(false);

  const isAdmin = currentUser.role === 'ADMIN';

  // Scoped records for inbox (Admin sees all; process owners see their assigned processes)
  const visibleRecords = useMemo(() => {
    return records.filter(rec => {
      const kpi = kpis.find(k => k.id === rec.kpiId);
      if (!kpi) return false;
      if (!isAdmin) {
        if (!currentUser.processIds.includes(kpi.processId)) return false;
        if (currentUser.role === 'OPERATIONAL_USER' && currentUser.operationalLineId && kpi.operationalLineId) {
          if (kpi.operationalLineId !== currentUser.operationalLineId) return false;
        }
      }
      return true;
    });
  }, [records, kpis, isAdmin, currentUser]);

  const statusCounts = useMemo(() => {
    const counts = { ALL: visibleRecords.length, REGISTRADO: 0, VALIDADO: 0, DEVUELTO: 0, BORRADOR: 0 };
    visibleRecords.forEach(r => {
      if (r.recordStatus === 'REGISTRADO') counts.REGISTRADO++;
      else if (r.recordStatus === 'VALIDADO') counts.VALIDADO++;
      else if (r.recordStatus === 'DEVUELTO') counts.DEVUELTO++;
      else if (r.recordStatus === 'BORRADOR') counts.BORRADOR++;
    });
    return counts;
  }, [visibleRecords]);

  // Filtered & sorted inbox records (newest updatedAt first)
  const inboxRows = useMemo(() => {
    return visibleRecords
      .map(rec => {
        const kpi = kpis.find(k => k.id === rec.kpiId);
        const proc = kpi ? processes.find(p => p.id === kpi.processId) : undefined;
        return { rec, kpi, proc };
      })
      .filter(({ rec, kpi }) => {
        if (!kpi) return false;
        if (inboxStatusFilter !== 'ALL' && rec.recordStatus !== inboxStatusFilter) return false;
        if (inboxPeriodFilter !== 'ALL' && rec.period !== inboxPeriodFilter) return false;
        if (inboxProcessFilter !== 'ALL' && kpi.processId !== inboxProcessFilter) return false;

        const updatedDate = rec.updatedAt ? rec.updatedAt.slice(0, 10) : '';
        if (inboxDateFrom && updatedDate < inboxDateFrom) return false;
        if (inboxDateTo && updatedDate > inboxDateTo) return false;
        return true;
      })
      .sort((a, b) => {
        const tA = new Date(a.rec.updatedAt || 0).getTime();
        const tB = new Date(b.rec.updatedAt || 0).getTime();
        return tB - tA;
      });
  }, [visibleRecords, kpis, processes, inboxStatusFilter, inboxPeriodFilter, inboxProcessFilter, inboxDateFrom, inboxDateTo]);

  const handleManualRefresh = async () => {
    if (!onRefreshData) return;
    setIsRefreshing(true);
    setInboxFeedback(null);
    try {
      await onRefreshData();
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleValidate = async (recordId: string, label: string) => {
    if (!onReviewRecord) return;
    setProcessingRecordId(recordId);
    setInboxFeedback(null);
    try {
      await onReviewRecord(recordId, 'VALIDATE');
      setInboxFeedback({ type: 'success', text: `Registro ${label} validado y aprobado correctamente.` });
    } catch (err: any) {
      setInboxFeedback({ type: 'error', text: err?.message || 'Error al validar el registro.' });
    } finally {
      setProcessingRecordId(null);
    }
  };

  const handleConfirmReturn = async () => {
    if (!onReviewRecord || !returnTarget) return;
    const trimmed = returnReason.trim();
    if (!trimmed) return;

    setProcessingRecordId(returnTarget.recordId);
    setInboxFeedback(null);
    try {
      await onReviewRecord(returnTarget.recordId, 'RETURN', trimmed);
      setInboxFeedback({ type: 'success', text: `Registro ${returnTarget.label} devuelto al responsable para subsanación.` });
      setReturnTarget(null);
      setReturnReason('');
    } catch (err: any) {
      setInboxFeedback({ type: 'error', text: err?.message || 'Error al devolver el registro.' });
    } finally {
      setProcessingRecordId(null);
    }
  };

  // Filter applicable monthly KPIs
  const monthlyKpis = useMemo(() => {
    return kpis.filter(k => k.frequency === 'MENSUAL');
  }, [kpis]);

  // Process-by-process completeness data for selectedPeriod
  const processStats = useMemo(() => {
    return processes.map(proc => {
      const procKpis = monthlyKpis.filter(k => k.processId === proc.id);
      const total = procKpis.length;

      let completados = 0;
      let enRevision = 0;
      let borradores = 0;
      let devueltos = 0;
      let pendientes = 0;

      procKpis.forEach(k => {
        const rec = records.find(r => r.kpiId === k.id && r.period === selectedPeriod);
        if (!rec) {
          pendientes++;
        } else if (rec.recordStatus === 'VALIDADO') {
          completados++;
        } else if (rec.recordStatus === 'REGISTRADO') {
          enRevision++;
        } else if (rec.recordStatus === 'DEVUELTO') {
          devueltos++;
        } else {
          borradores++;
        }
      });

      const pct = total > 0 ? Number(((completados / total) * 100).toFixed(1)) : 100;
      const assignedUsers = users.filter(u => u.processIds.includes(proc.id) && u.active);

      return {
        process: proc,
        total,
        completados,
        enRevision,
        borradores,
        devueltos,
        pendientes,
        pct,
        assignedUsers
      };
    });
  }, [processes, monthlyKpis, records, selectedPeriod, users]);

  const globalTotal = processStats.reduce((acc, p) => acc + p.total, 0);
  const globalCompletados = processStats.reduce((acc, p) => acc + p.completados, 0);
  const globalEnRevision = processStats.reduce((acc, p) => acc + p.enRevision, 0);
  const globalPendientes = processStats.reduce((acc, p) => acc + p.pendientes + p.borradores + p.devueltos, 0);
  const globalPct = globalTotal > 0 ? Number(((globalCompletados / globalTotal) * 100).toFixed(1)) : 0;

  // Run Notification Simulation on API
  const handleRunSimulation = async () => {
    setIsRunningSim(true);
    try {
      const res = await fetch('/api/reminders/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          simulatedDateStr: simulatedDate,
          period: selectedPeriod
        })
      });
      const data = await res.json();
      if (data.success) {
        setSimulationResult(data.simulation);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setIsRunningSim(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 pb-6 border-b border-slate-200">
        <div>
          <span className="text-xs font-semibold text-emerald-800 uppercase tracking-wider block mb-1">
            Gobernanza del Cierre Mensual ISO 9001
          </span>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {isAdmin ? 'Bandeja de Validación y Cierre de Periodo' : 'Control de Completitud y Cierre de Periodo'}
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Revisión directa de envíos de dueños de proceso, aprobación con evidencias y control de cierre mensual.
          </p>
        </div>

        {/* Period Selector */}
        <div className="flex items-center gap-3">
          <label htmlFor="comp-period-select" className="text-xs font-semibold text-slate-600 whitespace-nowrap">
            Periodo resumen:
          </label>
          <select
            id="comp-period-select"
            value={selectedPeriod}
            onChange={(e) => onPeriodChange(e.target.value)}
            className="bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm font-semibold text-slate-800 shadow-xs focus:ring-2 focus:ring-emerald-600 focus:outline-none cursor-pointer"
          >
            {PERIOD_OPTIONS.map(p => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* BANDEJA DE VALIDACIÓN DE REGISTROS (VISIBLE Y CON FILTROS POR ESTADO, PERIODO Y FECHA) */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-200 bg-slate-50/70 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-lg bg-blue-100 text-blue-700">
                <Inbox className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Bandeja de Validación de Registros Enviados
                </h2>
                <p className="text-xs text-slate-500">
                  Muestra todos los registros guardados en el servidor compartido sin restringir por mes salvo que elija un filtro específico.
                </p>
              </div>
            </div>

            {onRefreshData && (
              <button
                type="button"
                onClick={handleManualRefresh}
                disabled={isRefreshing}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg text-xs font-semibold text-slate-700 transition-colors cursor-pointer disabled:opacity-50 self-start sm:self-auto"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
                <span>Actualizar bandeja</span>
              </button>
            )}
          </div>

          {/* Quick Status Tabs */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => setInboxStatusFilter('REGISTRADO')}
              className={`px-3 py-1.5 rounded-lg border font-semibold transition-colors cursor-pointer ${
                inboxStatusFilter === 'REGISTRADO'
                  ? 'bg-blue-700 text-white border-blue-700'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              }`}
            >
              Por Validar / En Revisión ({statusCounts.REGISTRADO})
            </button>
            <button
              type="button"
              onClick={() => setInboxStatusFilter('ALL')}
              className={`px-3 py-1.5 rounded-lg border font-semibold transition-colors cursor-pointer ${
                inboxStatusFilter === 'ALL'
                  ? 'bg-slate-800 text-white border-slate-800'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              }`}
            >
              Todos ({statusCounts.ALL})
            </button>
            <button
              type="button"
              onClick={() => setInboxStatusFilter('VALIDADO')}
              className={`px-3 py-1.5 rounded-lg border font-semibold transition-colors cursor-pointer ${
                inboxStatusFilter === 'VALIDADO'
                  ? 'bg-emerald-700 text-white border-emerald-700'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              }`}
            >
              Validados ({statusCounts.VALIDADO})
            </button>
            <button
              type="button"
              onClick={() => setInboxStatusFilter('DEVUELTO')}
              className={`px-3 py-1.5 rounded-lg border font-semibold transition-colors cursor-pointer ${
                inboxStatusFilter === 'DEVUELTO'
                  ? 'bg-red-700 text-white border-red-700'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              }`}
            >
              Devueltos ({statusCounts.DEVUELTO})
            </button>
            <button
              type="button"
              onClick={() => setInboxStatusFilter('BORRADOR')}
              className={`px-3 py-1.5 rounded-lg border font-semibold transition-colors cursor-pointer ${
                inboxStatusFilter === 'BORRADOR'
                  ? 'bg-slate-600 text-white border-slate-600'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              }`}
            >
              Borradores ({statusCounts.BORRADOR})
            </button>
          </div>

          {/* Period, Process & Date Filters */}
          <div className="flex flex-wrap items-center gap-3 text-xs pt-1">
            <div className="flex items-center gap-1.5 text-slate-500 font-semibold">
              <Filter className="w-3.5 h-3.5" />
              <span>Filtros:</span>
            </div>

            <select
              value={inboxPeriodFilter}
              onChange={(e) => setInboxPeriodFilter(e.target.value)}
              className="bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 font-medium focus:ring-1 focus:ring-emerald-600 focus:outline-none cursor-pointer"
            >
              <option value="ALL">Todos los períodos (Ene–Dic 2026)</option>
              {PERIOD_OPTIONS.map(p => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>

            <select
              value={inboxProcessFilter}
              onChange={(e) => setInboxProcessFilter(e.target.value)}
              className="bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 font-medium focus:ring-1 focus:ring-emerald-600 focus:outline-none cursor-pointer max-w-[220px]"
            >
              <option value="ALL">Todos los procesos</option>
              {processes.map(p => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>

            <div className="flex items-center gap-1.5">
              <span className="text-slate-500">Desde:</span>
              <input
                type="date"
                value={inboxDateFrom}
                onChange={(e) => setInboxDateFrom(e.target.value)}
                className="bg-white border border-slate-300 rounded-lg px-2 py-1 text-xs text-slate-800 focus:ring-1 focus:ring-emerald-600 focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-slate-500">Hasta:</span>
              <input
                type="date"
                value={inboxDateTo}
                onChange={(e) => setInboxDateTo(e.target.value)}
                className="bg-white border border-slate-300 rounded-lg px-2 py-1 text-xs text-slate-800 focus:ring-1 focus:ring-emerald-600 focus:outline-none"
              />
            </div>

            {(inboxPeriodFilter !== 'ALL' || inboxProcessFilter !== 'ALL' || inboxDateFrom || inboxDateTo) && (
              <button
                type="button"
                onClick={() => {
                  setInboxPeriodFilter('ALL');
                  setInboxProcessFilter('ALL');
                  setInboxDateFrom('');
                  setInboxDateTo('');
                }}
                className="text-xs font-semibold text-emerald-700 hover:underline cursor-pointer"
              >
                Limpiar filtros
              </button>
            )}
          </div>

          {inboxFeedback && (
            <div
              className={`p-3 rounded-lg border text-xs flex items-center gap-2 ${
                inboxFeedback.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-rose-50 border-rose-200 text-rose-900'
              }`}
            >
              {inboxFeedback.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              )}
              <span>{inboxFeedback.text}</span>
            </div>
          )}
        </div>

        {/* Inbox Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-100/75 border-b border-slate-200 text-slate-700 font-semibold uppercase tracking-wider text-[11px]">
                <th className="py-3 px-4 w-36">Fecha envío / Responsable</th>
                <th className="py-3 px-4 w-24">Período</th>
                <th className="py-3 px-4">Proceso / Indicador</th>
                <th className="py-3 px-4 w-28 text-right">Resultado / Meta</th>
                <th className="py-3 px-4 w-32">Evidencias</th>
                <th className="py-3 px-4 w-28 text-center">Estado</th>
                <th className="py-3 px-4 w-52 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {inboxRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-400">
                    {inboxStatusFilter === 'REGISTRADO'
                      ? 'No hay registros pendientes por validar con los filtros seleccionados.'
                      : 'No se encontraron registros con los filtros aplicados.'}
                  </td>
                </tr>
              ) : (
                inboxRows.slice(0, 60).map(({ rec, kpi, proc }) => {
                  if (!kpi) return null;
                  const fileCount = rec.evidenceFiles?.length || 0;
                  const isBusy = processingRecordId === rec.id;

                  return (
                    <tr key={rec.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3 px-4 text-slate-600">
                        <span className="font-mono text-[11px] font-semibold text-slate-800 block">
                          {rec.updatedAt ? new Date(rec.updatedAt).toLocaleString('es-PE', { dateStyle: 'short', timeStyle: 'short' }) : '—'}
                        </span>
                        <span className="text-[11px] text-slate-500 block truncate max-w-[160px]" title={rec.updatedBy}>
                          {rec.updatedBy}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono font-bold text-slate-800 whitespace-nowrap">
                        {rec.period}
                      </td>
                      <td className="py-3 px-4">
                        <span className="text-[11px] font-semibold text-emerald-800 block">
                          {proc?.name}
                        </span>
                        <span className="font-mono font-bold text-slate-900 mr-1.5">{kpi.code}</span>
                        <span className="text-slate-700 font-medium">{kpi.name}</span>
                        {rec.observations && (
                          <span className="block text-[11px] text-slate-500 mt-0.5 line-clamp-1">
                            Obs: {rec.observations}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono whitespace-nowrap">
                        <span
                          className={`font-bold text-sm block ${
                            rec.complianceStatus === 'VERDE'
                              ? 'text-emerald-700'
                              : rec.complianceStatus === 'AMARILLO'
                              ? 'text-amber-600'
                              : rec.complianceStatus === 'ROJO'
                              ? 'text-red-600'
                              : 'text-slate-600'
                          }`}
                        >
                          {rec.calculatedResult !== null ? `${rec.calculatedResult}${kpi.unit}` : '—'}
                        </span>
                        <span className="text-[10px] text-slate-400">
                          Meta {kpi.operator} {kpi.targetValue}{kpi.unit}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <div className="space-y-1">
                          {fileCount > 0 ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold text-[11px]">
                              <Paperclip className="w-3 h-3" />
                              <span>{fileCount} archivo{fileCount > 1 ? 's' : ''}</span>
                            </span>
                          ) : (
                            <span className="text-[11px] text-slate-400">Sin archivos</span>
                          )}
                          {rec.evidenceRef && (
                            <span className="block text-[10px] text-slate-500 truncate max-w-[130px]" title={rec.evidenceRef}>
                              {rec.evidenceRef}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-center whitespace-nowrap">
                        <span
                          className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold ${
                            rec.recordStatus === 'VALIDADO'
                              ? 'bg-emerald-100 text-emerald-800'
                              : rec.recordStatus === 'REGISTRADO'
                              ? 'bg-blue-100 text-blue-800'
                              : rec.recordStatus === 'DEVUELTO'
                              ? 'bg-red-100 text-red-800'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {rec.recordStatus === 'REGISTRADO' ? 'EN REVISIÓN' : rec.recordStatus}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1.5">
                          {onOpenRecordDetail && (
                            <button
                              type="button"
                              onClick={() => onOpenRecordDetail(kpi, rec)}
                              className="p-1.5 text-slate-500 hover:text-emerald-700 hover:bg-emerald-50 rounded border border-slate-200 transition-colors cursor-pointer"
                              title="Ver detalle y archivos adjuntos"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {isAdmin && onReviewRecord && rec.recordStatus !== 'VALIDADO' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleValidate(rec.id, `${kpi.code} (${rec.period})`)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-[11px] font-semibold transition-colors disabled:opacity-50 cursor-pointer"
                              title="Aprobar y validar este registro"
                            >
                              <FileCheck className="w-3.5 h-3.5" />
                              <span>Validar</span>
                            </button>
                          )}
                          {isAdmin && onReviewRecord && rec.recordStatus !== 'DEVUELTO' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => {
                                setReturnTarget({ recordId: rec.id, label: `${kpi.code} (${rec.period})` });
                                setReturnReason('');
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 bg-red-600 hover:bg-red-700 text-white rounded text-[11px] font-semibold transition-colors disabled:opacity-50 cursor-pointer"
                              title="Devolver con observaciones para subsanación"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>Devolver</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        {inboxRows.length > 60 && (
          <div className="px-4 py-2 bg-slate-50 border-t border-slate-200 text-[11px] text-slate-500">
            Mostrando los primeros 60 registros más recientes de {inboxRows.length}. Utilice los filtros de período o proceso para acotar la búsqueda.
          </div>
        )}
      </div>

      {/* Global Status Banner */}
      <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-4 bg-slate-50 rounded-lg border border-slate-100">
            <span className="text-xs text-slate-500 block">Total Indicadores Programados:</span>
            <span className="text-2xl font-bold font-mono text-slate-900">{globalTotal} KPIs</span>
          </div>
          <div className="p-4 bg-emerald-50 rounded-lg border border-emerald-100">
            <span className="text-xs text-emerald-800 block">Validados y Aprobados:</span>
            <span className="text-2xl font-bold font-mono text-emerald-800">{globalCompletados} KPIs</span>
          </div>
          <div className="p-4 bg-blue-50 rounded-lg border border-blue-100">
            <span className="text-xs text-blue-800 block">En Revisión / Por Validar:</span>
            <span className="text-2xl font-bold font-mono text-blue-800">{globalEnRevision} KPIs</span>
          </div>
          <div className="p-4 bg-amber-50 rounded-lg border border-amber-100">
            <span className="text-xs text-amber-800 block">Pendientes de Completar:</span>
            <span className="text-2xl font-bold font-mono text-amber-800">{globalPendientes} KPIs</span>
          </div>
        </div>

        {/* Global Progress Bar */}
        <div className="mt-6 space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold">
            <span className="text-slate-700">Completitud Global del Periodo {selectedPeriod}:</span>
            <span className="font-mono text-slate-900 text-sm">{globalPct}%</span>
          </div>
          <div className="w-full bg-slate-100 rounded-full h-3 overflow-hidden">
            <div
              className="bg-emerald-600 h-3 rounded-full transition-all duration-300"
              style={{ width: `${globalPct}%` }}
            />
          </div>
        </div>
      </div>

      {/* Table: Process-by-Process Completeness */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-4 border-b border-slate-200 bg-slate-50">
          <h3 className="text-sm font-bold text-slate-900">
            Estado de Carga por Proceso Responsable ({selectedPeriod})
          </h3>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-100/75 border-b border-slate-200 text-slate-700 font-semibold uppercase tracking-wider text-[11px]">
                <th className="py-3 px-4">Proceso</th>
                <th className="py-3 px-4 w-32">Categoría</th>
                <th className="py-3 px-4 w-20 text-center">Total</th>
                <th className="py-3 px-4 w-20 text-center">Validados</th>
                <th className="py-3 px-4 w-20 text-center">En Revisión</th>
                <th className="py-3 px-4 w-20 text-center">Borradores</th>
                <th className="py-3 px-4 w-20 text-center">Pendientes</th>
                <th className="py-3 px-4 w-32 text-right">Avance</th>
                <th className="py-3 px-4 w-44">Responsable Notificación</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {processStats.map(({ process, total, completados, enRevision, borradores, devueltos, pendientes, pct, assignedUsers }) => (
                <tr key={process.id} className="hover:bg-slate-50/70 transition-colors">
                  <td className="py-3 px-4 font-semibold text-slate-900">
                    {process.name}
                  </td>
                  <td className="py-3 px-4 text-slate-500 font-medium">
                    {process.category}
                  </td>
                  <td className="py-3 px-4 text-center font-mono text-slate-800 font-bold">
                    {total}
                  </td>
                  <td className="py-3 px-4 text-center font-mono text-emerald-700 font-bold">
                    {completados}
                  </td>
                  <td className="py-3 px-4 text-center font-mono text-blue-700 font-bold">
                    {enRevision}
                  </td>
                  <td className="py-3 px-4 text-center font-mono text-slate-500">
                    {borradores}
                  </td>
                  <td className="py-3 px-4 text-center font-mono text-red-600 font-bold">
                    {pendientes + devueltos}
                  </td>
                  <td className="py-3 px-4 text-right">
                    <div className="flex items-center justify-end gap-2">
                      <span className="font-mono font-bold text-slate-800">{pct}%</span>
                      <div className="w-16 bg-slate-100 rounded-full h-1.5 overflow-hidden">
                        <div
                          className={`h-1.5 rounded-full ${
                            pct === 100 ? 'bg-emerald-600' : pct >= 50 ? 'bg-amber-500' : 'bg-red-500'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  </td>
                  <td className="py-3 px-4 text-slate-500 text-[11px] truncate">
                    {assignedUsers.length > 0
                      ? assignedUsers.map(u => u.email).join(', ')
                      : process.defaultResponsible}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Simulator: Automated Reminder Engine (Days 29 to 2 America/Lima) */}
      <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-xs space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-slate-200">
          <div>
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <BellRing className="w-4 h-4 text-emerald-700" />
              <span>Simulador del Motor de Recordatorios Automáticos (Cron / America/Lima)</span>
            </h3>
            <p className="text-xs text-slate-500 mt-1">
              Regla obligatoria: Se envían correos desde el día 29 de cada mes hasta el día 2 del mes siguiente (America/Lima). Si un proceso completa sus KPIs, deja de recibir alertas inmediatamente.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <input
              type="date"
              value={simulatedDate}
              onChange={(e) => setSimulatedDate(e.target.value)}
              className="bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 focus:ring-1 focus:ring-emerald-600 focus:outline-none"
            />
            <button
              disabled={isRunningSim}
              onClick={handleRunSimulation}
              className="flex items-center gap-1.5 px-3.5 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg text-xs font-semibold shadow-xs transition-colors cursor-pointer disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Evaluar Regla</span>
            </button>
          </div>
        </div>

        {/* Simulation Output */}
        {simulationResult && (
          <div className="space-y-4">
            <div className="p-4 rounded-xl border flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs bg-slate-50">
              <div>
                <span className="text-slate-500 block">Fecha evaluada (Zona Horaria America/Lima):</span>
                <strong className="text-slate-900 text-sm font-mono">{simulationResult.evaluatedDate}</strong>
              </div>
              <div>
                <span className="text-slate-500 block">Ventana de notificación (Día 29 al 2):</span>
                <span
                  className={`font-bold px-2.5 py-0.5 rounded text-xs inline-block mt-0.5 ${
                    simulationResult.isInNotificationWindow
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-slate-200 text-slate-700'
                  }`}
                >
                  {simulationResult.isInNotificationWindow ? 'ACTIVA (Dentro de ventana)' : 'INACTIVA (Fuera de ventana)'}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Procesos con recordatorios requeridos:</span>
                <strong className="text-slate-900 text-sm font-mono">
                  {simulationResult.pendingProcessesCount} de {processes.length} procesos
                </strong>
              </div>
            </div>

            {simulationResult.pendingProcesses.length > 0 ? (
              <div className="space-y-2">
                <span className="text-xs font-bold text-slate-700 block">
                  Notificaciones calculadas para despacho automático:
                </span>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {simulationResult.pendingProcesses.map((p: any) => (
                    <div key={p.processId} className="p-3 bg-white border border-slate-200 rounded-lg text-xs space-y-1">
                      <div className="flex items-center justify-between font-semibold text-slate-800">
                        <span>{p.processName}</span>
                        <span className="text-red-600 font-mono font-bold">
                          {p.pendingCount} KPI pendiente{p.pendingCount > 1 ? 's' : ''}
                        </span>
                      </div>
                      <div className="text-slate-500 text-[11px]">
                        <span>Destinatarios: </span>
                        <strong className="text-slate-700 font-mono">{p.recipientEmails.join(', ')}</strong>
                      </div>
                      <div className="text-slate-400 text-[10px] pt-1">
                        Asunto: Recordatorio de Carga SIG — Periodo {simulationResult.targetPeriod} (Limones Piuranos S.A.C.)
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>Todos los procesos han completado sus registros para este periodo. No se emitirán recordatorios por correo.</span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Modal para ingresar motivo de devolución (sin window.prompt) */}
      {returnTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 shadow-xl max-w-md w-full p-5 space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-slate-200">
              <h3 className="text-sm font-bold text-slate-900">
                Devolver Registro {returnTarget.label}
              </h3>
              <button
                type="button"
                onClick={() => setReturnTarget(null)}
                className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2 text-xs">
              <label className="font-semibold text-slate-700 block">
                Motivo de observación / subsanación requerida:
              </label>
              <textarea
                rows={3}
                value={returnReason}
                onChange={(e) => setReturnReason(e.target.value)}
                placeholder="Ej. Adjuntar acta firmada o corregir el denominador según reporte de producción..."
                className="w-full bg-white border border-slate-300 rounded-lg p-2.5 text-xs text-slate-800 focus:ring-1 focus:ring-red-600 focus:outline-none resize-none"
              />
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setReturnTarget(null)}
                className="px-3 py-1.5 border border-slate-300 rounded-lg text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={!returnReason.trim() || processingRecordId === returnTarget.recordId}
                onClick={handleConfirmReturn}
                className="px-3 py-1.5 bg-red-600 hover:bg-red-700 text-white rounded-lg text-xs font-semibold disabled:opacity-50 cursor-pointer"
              >
                Confirmar Devolución
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
