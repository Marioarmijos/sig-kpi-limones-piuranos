/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 * Generador de Reporte Ejecutivo PDF Oficial (3 Hojas)
 * Hoja 1: Dashboard Ejecutivo (Cumplimiento, Completitud, Sin Datos, Alertas, Acción Correctiva)
 * Hoja 2: Cuadro de Líneas de Tendencia Ejecutiva (Ene–Dic 2026)
 * Hoja 3: Omisión de Carga (#¡DIV/0!) y Alertas Prioritarias (Amarillo / Rojo)
 * Limones Piuranos S.A.C. · LP-SIG-FR-011 V.04
 */

import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { KPIDefinition, MonthlyRecord, ProcessDefinition, ProcessCategory } from '../types/sig';

interface PDFReportOptions {
  period: string;
  periodLabel: string;
  processes: ProcessDefinition[];
  kpis: KPIDefinition[];
  records: MonthlyRecord[];
  categoryFilter?: string;
  processFilter?: string;
}

const MONTHS_2026 = [
  { value: '2026-01', short: 'Ene', label: 'Enero 2026' },
  { value: '2026-02', short: 'Feb', label: 'Febrero 2026' },
  { value: '2026-03', short: 'Mar', label: 'Marzo 2026' },
  { value: '2026-04', short: 'Abr', label: 'Abril 2026' },
  { value: '2026-05', short: 'May', label: 'Mayo 2026' },
  { value: '2026-06', short: 'Jun', label: 'Junio 2026' },
  { value: '2026-07', short: 'Jul', label: 'Julio 2026' },
  { value: '2026-08', short: 'Ago', label: 'Agosto 2026' },
  { value: '2026-09', short: 'Set', label: 'Setiembre 2026' },
  { value: '2026-10', short: 'Oct', label: 'Octubre 2026' },
  { value: '2026-11', short: 'Nov', label: 'Noviembre 2026' },
  { value: '2026-12', short: 'Dic', label: 'Diciembre 2026' }
];

function drawPageHeader(
  doc: jsPDF,
  periodLabel: string,
  sectionTitle: string,
  sectionSubtitle: string
) {
  // Top corporate bar
  doc.setFillColor(21, 128, 61);
  doc.rect(14, 10, 182, 2.5, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(15, 23, 42);
  doc.text('LIMONES PIURANOS S.A.C.', 14, 20);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text('Sistema Integrado de Gestión | ISO 9001:2015 · BRCGs · BASC', 14, 25);
  doc.text('Formato Oficial: LP-SIG-FR-011 · Versión: 04', 14, 29.5);

  // Right info box
  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(122, 14.5, 74, 17, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(21, 128, 61);
  doc.text(`PERIODO: ${periodLabel.toUpperCase()}`, 125.5, 20);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`Fecha Emisión: ${new Date().toLocaleDateString('es-PE')}`, 125.5, 25);
  doc.text('Responsable SIG: Ing. Mario Armijos Llontop', 125.5, 29);

  // Divider
  doc.setDrawColor(203, 213, 225);
  doc.line(14, 34.5, 196, 34.5);

  // Section heading
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(15, 23, 42);
  doc.text(sectionTitle, 14, 41.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text(sectionSubtitle, 14, 46);
}

export function generateExecutivePDF(options: PDFReportOptions) {
  const { period, periodLabel, processes, kpis, records, categoryFilter, processFilter } = options;

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4'
  });

  // Filter applicable monthly KPIs
  let applicableKpis = kpis.filter(k => k.frequency === 'MENSUAL');
  if (categoryFilter && categoryFilter !== 'ALL') {
    const validProcIds = processes.filter(p => p.category === categoryFilter).map(p => p.id);
    applicableKpis = applicableKpis.filter(k => validProcIds.includes(k.processId));
  }
  if (processFilter && processFilter !== 'ALL') {
    applicableKpis = applicableKpis.filter(k => k.processId === processFilter);
  }

  // Compute period dashboard metrics (exact mirror of DashboardView)
  let completed = 0;
  let verde = 0;
  let amarillo = 0;
  let rojo = 0;
  let sinDato = 0;

  let validadosCount = 0;
  let enRevisionCount = 0;
  let borradorDevueltoCount = 0;
  let sinRegistroCount = 0;

  const deviations: { kpi: KPIDefinition; record: MonthlyRecord; processName: string }[] = [];
  const missingKpis: { kpi: KPIDefinition; processName: string; processId: string; responsible: string }[] = [];

  applicableKpis.forEach(k => {
    const rec = records.find(r => r.kpiId === k.id && r.period === period);
    const proc = processes.find(p => p.id === k.processId);
    const procName = proc?.name || 'Proceso no identificado';
    const responsible = proc?.defaultResponsible || 'Responsable de Proceso';

    if (!rec) {
      sinRegistroCount++;
    } else if (rec.recordStatus === 'VALIDADO') {
      validadosCount++;
    } else if (rec.recordStatus === 'REGISTRADO') {
      enRevisionCount++;
    } else {
      borradorDevueltoCount++;
    }

    const hasRealData = rec && rec.calculatedResult !== null && !isNaN(rec.calculatedResult);
    if (hasRealData) {
      completed++;
      if (rec.complianceStatus === 'VERDE') {
        verde++;
      } else if (rec.complianceStatus === 'AMARILLO') {
        amarillo++;
        deviations.push({ kpi: k, record: rec, processName: procName });
      } else if (rec.complianceStatus === 'ROJO') {
        rojo++;
        deviations.push({ kpi: k, record: rec, processName: procName });
      } else {
        sinDato++;
        missingKpis.push({ kpi: k, processName: procName, processId: k.processId, responsible });
      }
    } else {
      sinDato++;
      missingKpis.push({ kpi: k, processName: procName, processId: k.processId, responsible });
    }
  });

  const totalKpis = applicableKpis.length;
  const completitudPct = totalKpis > 0 ? Number(((completed / totalKpis) * 100).toFixed(1)) : 0;
  const cumplimientoPct = completed > 0 ? Number(((verde / completed) * 100).toFixed(1)) : 0;

  // Group missing KPIs by process
  const missingByProcessMap = new Map<
    string,
    { processName: string; processId: string; responsible: string; category: string; kpis: KPIDefinition[] }
  >();
  missingKpis.forEach(item => {
    const proc = processes.find(p => p.id === item.processId);
    if (!missingByProcessMap.has(item.processId)) {
      missingByProcessMap.set(item.processId, {
        processName: item.processName,
        processId: item.processId,
        responsible: item.responsible,
        category: proc?.category || 'PROCESO',
        kpis: []
      });
    }
    missingByProcessMap.get(item.processId)!.kpis.push(item.kpi);
  });
  const missingProcesses = Array.from(missingByProcessMap.values());

  // =========================================================================
  // HOJA 1: DASHBOARD EJECUTIVO
  // =========================================================================
  drawPageHeader(
    doc,
    periodLabel,
    'HOJA 1 · DASHBOARD EJECUTIVO DE MONITOREO DE PROCESOS',
    'Resumen de cumplimiento de metas, completitud de carga, omisión de datos (#¡DIV/0!), alertas y acciones correctivas.'
  );

  // Row 1: 3 Primary Metric Cards (width 58mm, gap 4mm -> 14, 76, 138)
  const r1Y = 52;
  const cardH = 31;
  const c1W = 58;

  // Card 1: Cumplimiento de Metas
  doc.setDrawColor(167, 243, 208);
  doc.setFillColor(240, 253, 244);
  doc.roundedRect(14, r1Y, c1W, cardH, 2, 2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(22, 101, 52);
  doc.text('CUMPLIMIENTO DE METAS', 18, r1Y + 6.5);
  doc.setFontSize(19);
  doc.setTextColor(15, 23, 42);
  doc.text(`${cumplimientoPct}%`, 18, r1Y + 16);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(71, 85, 105);
  doc.text(`${verde} de ${completed} KPIs reportados`, 18, r1Y + 21.5);
  doc.setFillColor(209, 250, 229);
  doc.roundedRect(18, r1Y + 24.5, 50, 2.5, 1, 1, 'F');
  doc.setFillColor(5, 150, 105);
  doc.roundedRect(18, r1Y + 24.5, Math.max(0, Math.min(50, (cumplimientoPct / 100) * 50)), 2.5, 1, 1, 'F');

  // Card 2: Completitud de Carga
  doc.setDrawColor(191, 219, 254);
  doc.setFillColor(239, 246, 255);
  doc.roundedRect(76, r1Y, c1W, cardH, 2, 2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(30, 64, 175);
  doc.text('COMPLETITUD DE CARGA', 80, r1Y + 6.5);
  doc.setFontSize(19);
  doc.setTextColor(15, 23, 42);
  doc.text(`${completitudPct}%`, 80, r1Y + 16);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(71, 85, 105);
  doc.text(`${completed} de ${totalKpis} KPIs programados`, 80, r1Y + 21.5);
  doc.setFillColor(219, 234, 254);
  doc.roundedRect(80, r1Y + 24.5, 50, 2.5, 1, 1, 'F');
  doc.setFillColor(37, 99, 235);
  doc.roundedRect(80, r1Y + 24.5, Math.max(0, Math.min(50, (completitudPct / 100) * 50)), 2.5, 1, 1, 'F');

  // Card 3: Sin Entrega de Datos (#¡DIV/0!)
  doc.setDrawColor(254, 205, 211);
  doc.setFillColor(255, 241, 242);
  doc.roundedRect(138, r1Y, c1W, cardH, 2, 2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(159, 18, 57);
  doc.text('SIN ENTREGA DE DATOS', 142, r1Y + 6.5);
  doc.setFontSize(19);
  doc.setTextColor(190, 18, 60);
  doc.text(`${missingProcesses.length}`, 142, r1Y + 16);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(136, 19, 55);
  doc.text(missingProcesses.length === 1 ? 'proceso omitido' : 'procesos omitidos', 153, r1Y + 16);
  doc.setFontSize(7.5);
  doc.text(`${missingKpis.length} KPIs con error #¡DIV/0!`, 142, r1Y + 22);
  doc.setFontSize(6.8);
  doc.setTextColor(159, 18, 57);
  doc.text('Falta de carga por dueños de proceso.', 142, r1Y + 27);

  // Row 2: 2 Alert Cards (width 89mm each, gap 4mm -> 14, 107)
  const r2Y = r1Y + cardH + 4;
  const r2H = 26;
  const c2W = 89;

  // Card 4: En Alerta Preventiva (Amarillo)
  doc.setDrawColor(253, 230, 138);
  doc.setFillColor(255, 251, 235);
  doc.roundedRect(14, r2Y, c2W, r2H, 2, 2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(180, 83, 9);
  doc.text('EN ALERTA PREVENTIVA (AMARILLO)', 18, r2Y + 6.5);
  doc.setFontSize(18);
  doc.setTextColor(217, 119, 6);
  doc.text(`${amarillo}`, 18, r2Y + 16.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(146, 64, 14);
  doc.text(amarillo === 1 ? 'indicador en banda de tolerancia' : 'indicadores en banda de tolerancia', 30, r2Y + 16.5);
  doc.setFontSize(7);
  doc.setTextColor(120, 53, 15);
  doc.text('Monitoreo preventivo previo a requerir acción correctiva.', 18, r2Y + 22.5);

  // Card 5: Acción Correctiva (Rojo)
  doc.setDrawColor(254, 202, 202);
  doc.setFillColor(254, 242, 242);
  doc.roundedRect(107, r2Y, c2W, r2H, 2, 2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(185, 28, 28);
  doc.text('ACCIÓN CORRECTIVA (ROJO)', 111, r2Y + 6.5);
  doc.setFontSize(18);
  doc.setTextColor(220, 38, 38);
  doc.text(`${rojo}`, 111, r2Y + 16.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(153, 27, 27);
  doc.text(rojo === 1 ? 'desviación crítica' : 'desviaciones críticas', 123, r2Y + 16.5);
  doc.setFontSize(7);
  doc.setTextColor(127, 29, 29);
  doc.text('Incumplimiento formal ISO 9001 / BASC · Exige análisis de causa raíz.', 111, r2Y + 22.5);

  // Summary Table by Process Category (Estratégicos, Operativos, Soporte)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text('Desempeño Consolidado por Categoría de Proceso', 14, r2Y + r2H + 10);

  const categories: { key: ProcessCategory; label: string }[] = [
    { key: 'ESTRATEGICO', label: 'Procesos Estratégicos' },
    { key: 'OPERATIVO', label: 'Procesos Operativos' },
    { key: 'SOPORTE', label: 'Procesos de Soporte' }
  ];

  const categoryRows = categories.map(cat => {
    const procIds = processes.filter(p => p.category === cat.key).map(p => p.id);
    const catKpis = applicableKpis.filter(k => procIds.includes(k.processId));

    let cRep = 0;
    let cVer = 0;
    let cAma = 0;
    let cRoj = 0;
    let cSin = 0;

    catKpis.forEach(k => {
      const rec = records.find(r => r.kpiId === k.id && r.period === period);
      if (rec && rec.calculatedResult !== null && !isNaN(rec.calculatedResult)) {
        cRep++;
        if (rec.complianceStatus === 'VERDE') cVer++;
        else if (rec.complianceStatus === 'AMARILLO') cAma++;
        else if (rec.complianceStatus === 'ROJO') cRoj++;
        else cSin++;
      } else {
        cSin++;
      }
    });

    const catTotal = catKpis.length;
    const catCompl = catTotal > 0 ? `${((cRep / catTotal) * 100).toFixed(1)}%` : '0.0%';
    const catCump = cRep > 0 ? `${((cVer / cRep) * 100).toFixed(1)}%` : '0.0%';

    return [cat.label, catTotal, cRep, cSin, cVer, cAma, cRoj, catCompl, catCump];
  });

  categoryRows.push([
    'TOTAL GENERAL SIG',
    totalKpis,
    completed,
    sinDato,
    verde,
    amarillo,
    rojo,
    `${completitudPct}%`,
    `${cumplimientoPct}%`
  ]);

  autoTable(doc, {
    startY: r2Y + r2H + 13,
    head: [['Categoría', 'Prog.', 'Report.', '#¡DIV/0!', 'Meta OK', 'Alerta', 'Rojo', 'Completitud', 'Cumplim.']],
    body: categoryRows,
    theme: 'grid',
    styles: { fontSize: 8, cellPadding: 2.5, font: 'helvetica' },
    headStyles: { fillColor: [21, 128, 61], textColor: [255, 255, 255], fontStyle: 'bold' },
    columnStyles: {
      0: { cellWidth: 46, fontStyle: 'bold' },
      1: { halign: 'center' },
      2: { halign: 'center' },
      3: { halign: 'center', textColor: [190, 18, 60] },
      4: { halign: 'center', textColor: [22, 101, 52], fontStyle: 'bold' },
      5: { halign: 'center', textColor: [180, 83, 9] },
      6: { halign: 'center', textColor: [185, 28, 28] },
      7: { halign: 'right', fontStyle: 'bold' },
      8: { halign: 'right', fontStyle: 'bold' }
    },
    didParseCell: (data) => {
      if (data.section === 'body' && data.row.index === categoryRows.length - 1) {
        data.cell.styles.fillColor = [241, 245, 249];
        data.cell.styles.fontStyle = 'bold';
      }
    }
  });

  // Validation Workflow Status Block at bottom of Page 1
  const afterCatY = (doc as any).lastAutoTable.finalY + 10;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text('Estado del Flujo de Validación de Registros del Periodo', 14, afterCatY);

  const wfRows = [
    [
      `${validadosCount} KPIs`,
      `${enRevisionCount} KPIs`,
      `${borradorDevueltoCount} KPIs`,
      `${sinRegistroCount} KPIs`
    ]
  ];

  autoTable(doc, {
    startY: afterCatY + 3,
    head: [['Validados y Aprobados', 'En Revisión (Por Validar)', 'Borradores / Devueltos', 'Pendientes sin Registro']],
    body: wfRows,
    theme: 'grid',
    styles: { fontSize: 9, cellPadding: 3.5, halign: 'center', fontStyle: 'bold' },
    headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontSize: 8 }
  });

  // Process Compliance Summary Table (compact top processes overview if space remains on page 1)
  const afterWfY = (doc as any).lastAutoTable.finalY + 9;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text('Resumen de Cumplimiento por Proceso Responsable', 14, afterWfY);

  const procSummaryRows = processes.map(proc => {
    const pKpis = applicableKpis.filter(k => k.processId === proc.id);
    let pRep = 0;
    let pVer = 0;
    let pAlert = 0;
    let pMissing = 0;

    pKpis.forEach(k => {
      const rec = records.find(r => r.kpiId === k.id && r.period === period);
      if (rec && rec.calculatedResult !== null && !isNaN(rec.calculatedResult)) {
        pRep++;
        if (rec.complianceStatus === 'VERDE') pVer++;
        else if (rec.complianceStatus === 'AMARILLO' || rec.complianceStatus === 'ROJO') pAlert++;
        else pMissing++;
      } else {
        pMissing++;
      }
    });

    const pCump = pRep > 0 ? `${((pVer / pRep) * 100).toFixed(0)}%` : '—';
    const pComp = pKpis.length > 0 ? `${((pRep / pKpis.length) * 100).toFixed(0)}%` : '0%';
    return [proc.name, proc.defaultResponsible, pKpis.length, pRep, pMissing, pAlert, pComp, pCump];
  });

  autoTable(doc, {
    startY: afterWfY + 2.5,
    head: [['Proceso', 'Responsable', 'KPIs', 'Carga', '#¡DIV/0!', 'Alertas', '% Carga', '% Meta']],
    body: procSummaryRows,
    theme: 'striped',
    styles: { fontSize: 6.8, cellPadding: 1.4, font: 'helvetica' },
    headStyles: { fillColor: [21, 128, 61], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 7 },
    columnStyles: {
      0: { cellWidth: 46, fontStyle: 'bold' },
      1: { cellWidth: 44 },
      2: { halign: 'center', cellWidth: 12 },
      3: { halign: 'center', cellWidth: 13 },
      4: { halign: 'center', cellWidth: 16, textColor: [190, 18, 60] },
      5: { halign: 'center', cellWidth: 14, textColor: [180, 83, 9] },
      6: { halign: 'right', cellWidth: 18 },
      7: { halign: 'right', cellWidth: 19, fontStyle: 'bold' }
    }
  });

  // =========================================================================
  // HOJA 2: CUADRO DE LÍNEAS DE TENDENCIA EJECUTIVA
  // =========================================================================
  doc.addPage();
  drawPageHeader(
    doc,
    periodLabel,
    'HOJA 2 · CUADRO DE LÍNEAS DE TENDENCIA EJECUTIVA (ENE – DIC 2026)',
    'Evolución mensual del porcentaje de cumplimiento de metas vs. completitud de entrega de información.'
  );

  // Calculate historical monthly series
  const trendData = MONTHS_2026.map(m => {
    let v = 0;
    let count = 0;
    let missing = 0;
    const missingProcSet = new Set<string>();

    applicableKpis.forEach(k => {
      const rec = records.find(r => r.kpiId === k.id && r.period === m.value);
      if (rec && rec.calculatedResult !== null && !isNaN(rec.calculatedResult)) {
        count++;
        if (rec.complianceStatus === 'VERDE') v++;
      } else {
        missing++;
        missingProcSet.add(k.processId);
      }
    });

    const compPct = count > 0 ? Number(((v / count) * 100).toFixed(1)) : 0;
    const loadPct = applicableKpis.length > 0 ? Number(((count / applicableKpis.length) * 100).toFixed(1)) : 0;

    return {
      ...m,
      reported: count,
      verde: v,
      missing,
      missingProcs: missingProcSet.size,
      compliance: compPct,
      completitud: loadPct
    };
  });

  const avgCompliance = trendData.length
    ? (trendData.reduce((a, b) => a + b.compliance, 0) / trendData.length).toFixed(1)
    : '0.0';
  const avgCompletitud = trendData.length
    ? (trendData.reduce((a, b) => a + b.completitud, 0) / trendData.length).toFixed(1)
    : '0.0';

  // Top summary strip
  doc.setFillColor(240, 253, 244);
  doc.setDrawColor(167, 243, 208);
  doc.roundedRect(14, 50, 58, 13, 1.5, 1.5, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(22, 101, 52);
  doc.text('PROMEDIO ANUAL CUMPLIMIENTO', 17, 55);
  doc.setFontSize(12);
  doc.text(`${avgCompliance}%`, 17, 60.5);

  doc.setFillColor(239, 246, 255);
  doc.setDrawColor(191, 219, 254);
  doc.roundedRect(76, 50, 58, 13, 1.5, 1.5, 'FD');
  doc.setFontSize(7.5);
  doc.setTextColor(30, 64, 175);
  doc.text('PROMEDIO ANUAL COMPLETITUD', 79, 55);
  doc.setFontSize(12);
  doc.text(`${avgCompletitud}%`, 79, 60.5);

  doc.setFillColor(255, 241, 242);
  doc.setDrawColor(254, 205, 211);
  doc.roundedRect(138, 50, 58, 13, 1.5, 1.5, 'FD');
  doc.setFontSize(7.5);
  doc.setTextColor(190, 18, 60);
  doc.text('META CORPORATIVA SIG', 141, 55);
  doc.setFontSize(12);
  doc.text('90.0%', 141, 60.5);

  // Vector Line Chart Box
  const chartBoxX = 14;
  const chartBoxY = 67;
  const chartBoxW = 182;
  const chartBoxH = 88;
  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(chartBoxX, chartBoxY, chartBoxW, chartBoxH, 2, 2, 'FD');

  const plotLeft = 26;
  const plotRight = 188;
  const plotTop = 76;
  const plotBottom = 138;
  const plotW = plotRight - plotLeft;
  const plotH = plotBottom - plotTop;

  const getChartX = (idx: number) => plotLeft + (idx / (trendData.length - 1)) * plotW;
  const getChartY = (val: number) => plotTop + (1 - Math.max(0, Math.min(100, val)) / 100) * plotH;

  // Gridlines 0, 25, 50, 75, 90, 100
  [0, 25, 50, 75, 90, 100].forEach(val => {
    const gy = getChartY(val);
    if (val === 90) {
      // Dashed red target line
      doc.setDrawColor(244, 63, 94);
      doc.setLineWidth(0.45);
      for (let segX = plotLeft; segX < plotRight; segX += 4) {
        doc.line(segX, gy, Math.min(segX + 2.2, plotRight), gy);
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.8);
      doc.setTextColor(225, 29, 72);
      doc.text('90%', plotLeft - 2, gy + 1, { align: 'right' });
    } else {
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.25);
      doc.line(plotLeft, gy, plotRight, gy);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.8);
      doc.setTextColor(148, 163, 184);
      doc.text(`${val}%`, plotLeft - 2, gy + 1, { align: 'right' });
    }
  });

  // Highlight vertical column for selected period
  const selectedIdx = trendData.findIndex(t => t.value === period);
  if (selectedIdx >= 0) {
    const sx = getChartX(selectedIdx);
    doc.setDrawColor(16, 185, 129);
    doc.setLineWidth(0.4);
    for (let sy = plotTop; sy < plotBottom; sy += 3) {
      doc.line(sx, sy, sx, Math.min(sy + 1.5, plotBottom));
    }
  }

  // Draw Blue Line (% Completitud)
  doc.setDrawColor(37, 99, 235);
  doc.setLineWidth(0.7);
  for (let i = 0; i < trendData.length - 1; i++) {
    doc.line(
      getChartX(i),
      getChartY(trendData[i].completitud),
      getChartX(i + 1),
      getChartY(trendData[i + 1].completitud)
    );
  }

  // Draw Emerald Line (% Cumplimiento)
  doc.setDrawColor(5, 150, 105);
  doc.setLineWidth(0.95);
  for (let i = 0; i < trendData.length - 1; i++) {
    doc.line(
      getChartX(i),
      getChartY(trendData[i].compliance),
      getChartX(i + 1),
      getChartY(trendData[i + 1].compliance)
    );
  }

  // Draw nodes, data labels, and X-axis month labels
  trendData.forEach((t, idx) => {
    const px = getChartX(idx);
    const pyCompl = getChartY(t.completitud);
    const pyComp = getChartY(t.compliance);

    // Blue dot
    doc.setFillColor(37, 99, 235);
    doc.setDrawColor(255, 255, 255);
    doc.setLineWidth(0.35);
    doc.circle(px, pyCompl, 1.3, 'FD');

    // Emerald dot
    doc.setFillColor(5, 150, 105);
    doc.circle(px, pyComp, idx === selectedIdx ? 1.9 : 1.45, 'FD');

    // Value label for compliance
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(4, 120, 87);
    doc.text(`${t.compliance}%`, px, pyComp - 2.6, { align: 'center' });

    // Month label
    doc.setFont('helvetica', idx === selectedIdx ? 'bold' : 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(idx === selectedIdx ? 6 : 100, idx === selectedIdx ? 95 : 116, idx === selectedIdx ? 70 : 139);
    doc.text(t.short, px, plotBottom + 5, { align: 'center' });
  });

  // Legend at bottom of chart box
  doc.setFillColor(5, 150, 105);
  doc.rect(28, 148.5, 6, 1.2, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(51, 65, 85);
  doc.text('% Cumplimiento de Metas', 36, 150);

  doc.setFillColor(37, 99, 235);
  doc.rect(82, 148.5, 6, 1.2, 'F');
  doc.text('% Completitud de Carga', 90, 150);

  doc.setFillColor(244, 63, 94);
  doc.rect(136, 148.5, 6, 1.2, 'F');
  doc.setTextColor(225, 29, 72);
  doc.text('Meta Corporativa SIG (90%)', 144, 150);

  // Monthly Trend Table
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text('Tabla Comparativa de Evolución Mensual 2026', 14, 163);

  const trendRows = trendData.map(t => [
    t.label,
    applicableKpis.length,
    t.reported,
    t.missing,
    t.missingProcs,
    t.verde,
    `${t.completitud}%`,
    `${t.compliance}%`
  ]);

  autoTable(doc, {
    startY: 166,
    head: [['Periodo', 'Prog.', 'Report.', 'Sin Dato', 'Proc. Omitidos', 'Meta OK', '% Carga', '% Cumplimiento']],
    body: trendRows,
    theme: 'grid',
    styles: { fontSize: 7.8, cellPadding: 2, font: 'helvetica' },
    headStyles: { fillColor: [21, 128, 61], textColor: [255, 255, 255], fontStyle: 'bold' },
    columnStyles: {
      0: { cellWidth: 34, fontStyle: 'bold' },
      1: { halign: 'center' },
      2: { halign: 'center' },
      3: { halign: 'center', textColor: [190, 18, 60] },
      4: { halign: 'center' },
      5: { halign: 'center', textColor: [22, 101, 52] },
      6: { halign: 'right', textColor: [30, 64, 175], fontStyle: 'bold' },
      7: { halign: 'right', textColor: [4, 120, 87], fontStyle: 'bold' }
    },
    didParseCell: (data) => {
      if (data.section === 'body' && trendData[data.row.index]?.value === period) {
        data.cell.styles.fillColor = [236, 253, 245];
      }
    }
  });

  // =========================================================================
  // HOJA 3: OMISIÓN DE DATOS Y ALERTAS PRIORITARIAS
  // =========================================================================
  doc.addPage();
  drawPageHeader(
    doc,
    periodLabel,
    'HOJA 3 · OMISIÓN DE DATOS (#¡DIV/0!) Y ALERTAS PRIORITARIAS',
    'Detalle de procesos sin entrega de datos y listado de indicadores en alerta preventiva o acción correctiva.'
  );

  // Section A: Omisión de Carga por Dueño de Proceso
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(159, 18, 57);
  doc.text(
    `A. Alerta de Omisión de Carga por Dueño de Proceso (${missingProcesses.length} procesos · ${missingKpis.length} KPIs #¡DIV/0!)`,
    14,
    54
  );

  let nextSectionY = 60;

  if (missingProcesses.length > 0) {
    const omissionRows = missingProcesses.map(mp => [
      mp.processName,
      mp.category,
      mp.responsible,
      `${mp.kpis.length}`,
      mp.kpis.map(k => `${k.code}: ${k.name}`).join(' | ')
    ]);

    autoTable(doc, {
      startY: 57,
      head: [['Proceso', 'Categoría', 'Dueño / Responsable', 'KPIs', 'Indicadores Omitidos (#¡DIV/0!)']],
      body: omissionRows,
      theme: 'grid',
      styles: { fontSize: 7.3, cellPadding: 2, font: 'helvetica' },
      headStyles: { fillColor: [190, 18, 60], textColor: [255, 255, 255], fontStyle: 'bold' },
      columnStyles: {
        0: { cellWidth: 36, fontStyle: 'bold' },
        1: { cellWidth: 22 },
        2: { cellWidth: 36 },
        3: { cellWidth: 11, halign: 'center', fontStyle: 'bold', textColor: [190, 18, 60] },
        4: { cellWidth: 77 }
      }
    });
    nextSectionY = (doc as any).lastAutoTable.finalY + 10;
  } else {
    doc.setFillColor(240, 253, 244);
    doc.setDrawColor(167, 243, 208);
    doc.roundedRect(14, 57, 182, 14, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(22, 101, 52);
    doc.text('Cumplimiento Total de Entrega de Información (Sin omisiones #¡DIV/0!)', 18, 63);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.text(
      `Todos los dueños de proceso reportaron oportunamente sus indicadores para ${periodLabel}.`,
      18,
      68
    );
    nextSectionY = 79;
  }

  // Section B: Indicadores en Alerta Preventiva (Amarillo) y Acción Correctiva (Rojo)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(180, 83, 9);
  doc.text(
    `B. Alertas Preventivas y Acciones Correctivas (${amarillo} en alerta · ${rojo} en acción correctiva)`,
    14,
    nextSectionY
  );

  if (deviations.length > 0) {
    const alertRows = deviations
      .sort((a, b) => (a.record.complianceStatus === 'ROJO' ? -1 : 1) - (b.record.complianceStatus === 'ROJO' ? -1 : 1))
      .map(({ kpi, record, processName }) => [
        kpi.code,
        processName,
        kpi.name,
        `${kpi.operator} ${kpi.targetValue}${kpi.unit}`,
        record.calculatedResult !== null ? `${record.calculatedResult}${kpi.unit}` : '—',
        record.complianceStatus === 'ROJO' ? 'CORRECTIVA' : 'EN ALERTA',
        record.observations || 'Requiere análisis de causa y plan de acción.'
      ]);

    autoTable(doc, {
      startY: nextSectionY + 3,
      head: [['Código', 'Proceso', 'Indicador', 'Meta', 'Real', 'Estado', 'Observación / Causa']],
      body: alertRows,
      theme: 'grid',
      styles: { fontSize: 7.2, cellPadding: 2, font: 'helvetica' },
      headStyles: { fillColor: [180, 83, 9], textColor: [255, 255, 255], fontStyle: 'bold' },
      columnStyles: {
        0: { cellWidth: 18, fontStyle: 'bold' },
        1: { cellWidth: 30 },
        2: { cellWidth: 44 },
        3: { cellWidth: 16, halign: 'right' },
        4: { cellWidth: 16, halign: 'right', fontStyle: 'bold' },
        5: { cellWidth: 20, halign: 'center', fontStyle: 'bold' },
        6: { cellWidth: 38 }
      },
      didParseCell: (data) => {
        if (data.section === 'body' && data.column.index === 5) {
          const txt = data.cell.raw as string;
          if (txt === 'CORRECTIVA') {
            data.cell.styles.textColor = [153, 27, 27];
            data.cell.styles.fillColor = [254, 226, 226];
          } else {
            data.cell.styles.textColor = [154, 52, 18];
            data.cell.styles.fillColor = [254, 240, 138];
          }
        }
      }
    });
  } else {
    doc.setFillColor(240, 253, 244);
    doc.setDrawColor(167, 243, 208);
    doc.roundedRect(14, nextSectionY + 3, 182, 14, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(22, 101, 52);
    doc.text('Sin Desviaciones Críticas ni Alertas Preventivas', 18, nextSectionY + 9);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.text(
      `Todos los indicadores reportados en ${periodLabel} cumplieron satisfactoriamente su meta.`,
      18,
      nextSectionY + 14
    );
  }

  // Corporate Footer across all pages
  const pageCount = (doc as any).internal.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setDrawColor(226, 232, 240);
    doc.line(14, 282, 196, 282);
    doc.setFontSize(7.5);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(148, 163, 184);

    doc.text(
      'Limones Piuranos S.A.C. · Carretera Piura-Sullana Km 1025 · Documento Confidencial SIG',
      14,
      287
    );
    doc.text(`Página ${i} de ${pageCount}`, 196, 287, { align: 'right' });
  }

  doc.save(`SIG_KPI_Limones_Piuranos_${period}.pdf`);
}
