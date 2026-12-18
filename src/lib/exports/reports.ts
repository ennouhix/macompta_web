import ExcelJS from 'exceljs';
import { toCsv } from '@/lib/csv';
import { centsToDecimalString } from '@/lib/money';
import { formatDateOnly } from '@/lib/dates';
import type { AgedReceivables, SalesPurchasesJournal, VatReportSnapshot } from '@/lib/services/vat';

function decimal(cents: number): string {
  return centsToDecimalString(cents);
}

// ---------------------------------------------------------------------------
// Rapport de TVA
// ---------------------------------------------------------------------------

export function vatReportCsv(snapshot: VatReportSnapshot): string {
  const rows: (string | number)[][] = [];
  rows.push(['Section', 'Libelle', 'Rubrique', 'Base HT', 'TVA']);
  for (const l of snapshot.invoiced)
    rows.push(['TVA facturee', l.taxName, l.rubriqueCode, decimal(l.baseHtCents), decimal(l.taxCents)]);
  for (const l of snapshot.deductibleAssets)
    rows.push([
      'TVA recuperable immobilisations',
      l.taxName,
      l.rubriqueCode,
      decimal(l.baseHtCents),
      decimal(l.taxCents),
    ]);
  for (const l of snapshot.deductibleCharges)
    rows.push([
      'TVA recuperable charges',
      l.taxName,
      l.rubriqueCode,
      decimal(l.baseHtCents),
      decimal(l.taxCents),
    ]);
  rows.push(['Synthese', 'TVA due', '', '', decimal(snapshot.totals.vatDueCents)]);
  rows.push(['Synthese', 'Credit de TVA', '', '', decimal(snapshot.totals.vatCreditCents)]);
  rows.push([]);
  rows.push(['Detail', 'Date', 'Tiers', 'Document', 'Rubrique', 'Base HT', 'TVA', 'Sens']);
  for (const d of snapshot.details) {
    rows.push([
      d.label,
      d.date,
      d.partnerName,
      d.documentNumber ?? '',
      d.rubriqueCode,
      decimal(d.baseHtCents),
      decimal(d.taxCents),
      d.sign > 0 ? '+' : '-',
    ]);
  }
  return toCsv(rows);
}

export async function vatReportXlsx(snapshot: VatReportSnapshot): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'MaCompta Web';
  const ws = wb.addWorksheet('TVA');
  ws.columns = [
    { header: 'Section', key: 'section', width: 32 },
    { header: 'Libellé', key: 'label', width: 40 },
    { header: 'Rubrique', key: 'rubrique', width: 22 },
    { header: 'Base HT', key: 'base', width: 16 },
    { header: 'TVA', key: 'tax', width: 16 },
  ];
  for (const l of snapshot.invoiced)
    ws.addRow({
      section: 'TVA facturée',
      label: l.taxName,
      rubrique: l.rubriqueCode,
      base: l.baseHtCents / 100,
      tax: l.taxCents / 100,
    });
  for (const l of snapshot.deductibleAssets)
    ws.addRow({
      section: 'TVA récupérable immobilisations',
      label: l.taxName,
      rubrique: l.rubriqueCode,
      base: l.baseHtCents / 100,
      tax: l.taxCents / 100,
    });
  for (const l of snapshot.deductibleCharges)
    ws.addRow({
      section: 'TVA récupérable charges',
      label: l.taxName,
      rubrique: l.rubriqueCode,
      base: l.baseHtCents / 100,
      tax: l.taxCents / 100,
    });
  ws.addRow({ section: 'Synthèse', label: 'TVA due', tax: snapshot.totals.vatDueCents / 100 });
  ws.addRow({ section: 'Synthèse', label: 'Crédit de TVA', tax: snapshot.totals.vatCreditCents / 100 });
  ws.getRow(1).font = { bold: true };
  const det = wb.addWorksheet('Détail');
  det.columns = [
    { header: 'Source', key: 'source', width: 14 },
    { header: 'Date', key: 'date', width: 12 },
    { header: 'Tiers', key: 'partner', width: 32 },
    { header: 'Document', key: 'document', width: 18 },
    { header: 'Rubrique', key: 'rubrique', width: 22 },
    { header: 'Base HT', key: 'base', width: 16 },
    { header: 'TVA', key: 'tax', width: 16 },
    { header: 'Sens', key: 'sign', width: 8 },
  ];
  for (const d of snapshot.details) {
    det.addRow({
      source: d.label,
      date: d.date,
      partner: d.partnerName,
      document: d.documentNumber ?? '',
      rubrique: d.rubriqueCode,
      base: d.baseHtCents / 100,
      tax: d.taxCents / 100,
      sign: d.sign > 0 ? '+' : '-',
    });
  }
  det.getRow(1).font = { bold: true };
  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}

// ---------------------------------------------------------------------------
// Balance âgée
// ---------------------------------------------------------------------------

export function agedCsv(aged: AgedReceivables): string {
  const rows: (string | number)[][] = [
    ['Client', 'Non echu', '1-30 j', '31-60 j', '61-90 j', '> 90 j', 'Total', 'Factures ouvertes'],
  ];
  for (const r of aged.rows) {
    rows.push([
      r.partnerName,
      decimal(r.currentCents),
      decimal(r.days1to30Cents),
      decimal(r.days31to60Cents),
      decimal(r.days61to90Cents),
      decimal(r.over90Cents),
      decimal(r.totalCents),
      r.invoices.length,
    ]);
  }
  rows.push([
    'TOTAL',
    decimal(aged.totals.currentCents),
    decimal(aged.totals.days1to30Cents),
    decimal(aged.totals.days31to60Cents),
    decimal(aged.totals.days61to90Cents),
    decimal(aged.totals.over90Cents),
    decimal(aged.totals.totalCents),
    '',
  ]);
  return toCsv(rows);
}

export async function agedXlsx(aged: AgedReceivables): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Balance âgée');
  ws.columns = [
    { header: 'Client', key: 'name', width: 34 },
    { header: 'Non échu', key: 'current', width: 14 },
    { header: '1-30 j', key: 'd1', width: 14 },
    { header: '31-60 j', key: 'd2', width: 14 },
    { header: '61-90 j', key: 'd3', width: 14 },
    { header: '> 90 j', key: 'd4', width: 14 },
    { header: 'Total', key: 'total', width: 14 },
  ];
  for (const r of aged.rows) {
    ws.addRow({
      name: r.partnerName,
      current: r.currentCents / 100,
      d1: r.days1to30Cents / 100,
      d2: r.days31to60Cents / 100,
      d3: r.days61to90Cents / 100,
      d4: r.over90Cents / 100,
      total: r.totalCents / 100,
    });
  }
  ws.addRow({
    name: 'TOTAL',
    current: aged.totals.currentCents / 100,
    d1: aged.totals.days1to30Cents / 100,
    d2: aged.totals.days31to60Cents / 100,
    d3: aged.totals.days61to90Cents / 100,
    d4: aged.totals.over90Cents / 100,
    total: aged.totals.totalCents / 100,
  });
  ws.getRow(1).font = { bold: true };
  ws.lastRow!.font = { bold: true };
  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}

// ---------------------------------------------------------------------------
// Journaux
// ---------------------------------------------------------------------------

export function journalCsv(journal: SalesPurchasesJournal): string {
  const rows: (string | number)[][] = [
    ['Date', 'Numero', 'Type', 'Tiers', 'ICE', 'Total HT', 'Total TVA', 'Total TTC', 'Sens'],
  ];
  for (const r of journal.rows) {
    rows.push([
      r.date,
      r.number ?? '',
      r.type,
      r.partnerName,
      r.partnerIce ?? '',
      decimal(r.totalHtCents * r.sign),
      decimal(r.totalVatCents * r.sign),
      decimal(r.totalTtcCents * r.sign),
      r.sign > 0 ? '+' : '-',
    ]);
  }
  rows.push([
    'TOTAL',
    '',
    '',
    '',
    '',
    decimal(journal.totals.totalHtCents),
    decimal(journal.totals.totalVatCents),
    decimal(journal.totals.totalTtcCents),
    '',
  ]);
  return toCsv(rows);
}

export async function journalXlsx(journal: SalesPurchasesJournal): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Journal');
  ws.columns = [
    { header: 'Date', key: 'date', width: 12 },
    { header: 'N°', key: 'number', width: 18 },
    { header: 'Type', key: 'type', width: 16 },
    { header: 'Tiers', key: 'partner', width: 34 },
    { header: 'ICE', key: 'ice', width: 18 },
    { header: 'Total HT', key: 'ht', width: 14 },
    { header: 'Total TVA', key: 'vat', width: 14 },
    { header: 'Total TTC', key: 'ttc', width: 14 },
  ];
  for (const r of journal.rows) {
    ws.addRow({
      date: r.date,
      number: r.number ?? '',
      type: r.type,
      partner: r.partnerName,
      ice: r.partnerIce ?? '',
      ht: (r.totalHtCents * r.sign) / 100,
      vat: (r.totalVatCents * r.sign) / 100,
      ttc: (r.totalTtcCents * r.sign) / 100,
    });
  }
  ws.addRow({
    date: 'TOTAL',
    ht: journal.totals.totalHtCents / 100,
    vat: journal.totals.totalVatCents / 100,
    ttc: journal.totals.totalTtcCents / 100,
  });
  ws.getRow(1).font = { bold: true };
  ws.lastRow!.font = { bold: true };
  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}

export function todayStamp(): string {
  return formatDateOnly(new Date());
}
