import type { Prisma } from '@prisma/client';
import { forCompany } from '@/lib/tenant';
import { prisma } from '@/lib/db';
import { Errors } from '@/lib/errors';
import type { TenantContext } from '@/lib/authz';
import { can } from '@/lib/rbac';
import { writeAudit } from '@/lib/audit';
import { allocateProRata, toCents } from '@/lib/money';
import { formatDateOnly, monthBounds, parseDateOnly, quarterBounds, todayDateOnly } from '@/lib/dates';
import { vatReportInputSchema, zodFieldErrors } from '@/lib/validation/schemas';

export interface VatReportLine {
  taxName: string;
  rateBps: number;
  category: string;
  rubriqueCode: string;
  baseHtCents: number;
  taxCents: number;
}

export interface VatReportDetail {
  sourceType: 'INVOICE' | 'CREDIT_NOTE' | 'PURCHASE_INVOICE' | 'PAYMENT';
  sourceId: string;
  documentId: string | null;
  documentNumber: string | null;
  documentHref: string;
  date: string;
  partnerName: string;
  taxName: string;
  rateBps: number;
  category: string;
  rubriqueCode: string;
  baseHtCents: number;
  taxCents: number;
  sign: 1 | -1;
  label: string;
}

export interface VatRubriqueInfo {
  key: string;
  label: string;
  rubriqueCode: string;
}

export interface VatReportSnapshot {
  companyId: string;
  companyName: string;
  periodType: 'MONTHLY' | 'QUARTERLY';
  periodLabel: string;
  year: number;
  period: number;
  periodStart: string;
  periodEnd: string;
  regime: 'DEBITS' | 'ENCAISSEMENTS';
  generatedAt: string;
  invoiced: VatReportLine[];
  deductibleAssets: VatReportLine[];
  deductibleCharges: VatReportLine[];
  totals: {
    invoicedBaseCents: number;
    invoicedTaxCents: number;
    deductibleAssetsBaseCents: number;
    deductibleAssetsTaxCents: number;
    deductibleChargesBaseCents: number;
    deductibleChargesTaxCents: number;
    deductibleTaxCents: number;
    vatDueCents: number;
    vatCreditCents: number;
  };
  rubriques: VatRubriqueInfo[];
  details: VatReportDetail[];
}

interface GroupAcc {
  taxName: string;
  rateBps: number;
  category: string;
  rubriqueCode: string;
  baseHtCents: number;
  taxCents: number;
}

function addToGroup(
  map: Map<string, GroupAcc>,
  key: string,
  init: Omit<GroupAcc, 'baseHtCents' | 'taxCents'>,
  base: number,
  tax: number,
) {
  const cur = map.get(key) ?? { ...init, baseHtCents: 0, taxCents: 0 };
  cur.baseHtCents += base;
  cur.taxCents += tax;
  map.set(key, cur);
}

function groupKey(g: { taxName: string; rateBps: number; category: string; rubriqueCode: string }): string {
  return `${g.taxName}|${g.rateBps}|${g.category}|${g.rubriqueCode}`;
}

function toLines(map: Map<string, GroupAcc>): VatReportLine[] {
  return [...map.values()]
    .filter((l) => l.baseHtCents !== 0 || l.taxCents !== 0)
    .sort((a, b) => b.rateBps - a.rateBps || a.taxName.localeCompare(b.taxName));
}

export async function computeVatReport(
  companyId: string,
  input: {
    periodType: 'MONTHLY' | 'QUARTERLY';
    year: number;
    period: number;
    regime?: 'DEBITS' | 'ENCAISSEMENTS';
  },
): Promise<VatReportSnapshot> {
  const company = await prisma.company.findUniqueOrThrow({ where: { id: companyId } });
  const db = forCompany(companyId);
  const regime = input.regime ?? company.vatRegime;
  let start: Date;
  let end: Date;
  let periodLabel: string;
  if (input.periodType === 'MONTHLY') {
    const b = monthBounds(input.year, input.period);
    start = b.start;
    end = b.end;
    periodLabel = `${input.year}-${String(input.period).padStart(2, '0')}`;
  } else {
    const b = quarterBounds(input.year, input.period);
    start = b.start;
    end = b.end;
    periodLabel = `${input.year}-T${input.period}`;
  }
  const startIso = formatDateOnly(start);
  const endIso = formatDateOnly(end);
  const validStatuses = ['VALIDATED', 'PARTIALLY_PAID', 'PAID'] as const;

  const invoiced = new Map<string, GroupAcc>();
  const deductibleAssets = new Map<string, GroupAcc>();
  const deductibleCharges = new Map<string, GroupAcc>();
  const details: VatReportDetail[] = [];
  const dateFilter = { gte: start, lte: end };

  const salesDocs = await db.document.findMany({
    where: {
      type: { in: ['INVOICE', 'CREDIT_NOTE'] },
      status: { in: [...validStatuses] },
      issueDate: dateFilter,
    },
    include: { partner: { select: { name: true } }, lines: { orderBy: { position: 'asc' } } },
    orderBy: [{ issueDate: 'asc' }, { number: 'asc' }],
  });

  if (regime === 'DEBITS') {
    for (const doc of salesDocs) {
      const sign: 1 | -1 = doc.type === 'CREDIT_NOTE' ? -1 : 1;
      for (const l of doc.lines) {
        const info = {
          taxName: l.taxName,
          rateBps: l.taxRateBps,
          category: l.taxCategory as string,
          rubriqueCode: l.rubriqueCode,
        };
        const base = toCents(l.lineSubtotalCents) * sign;
        const tax = toCents(l.lineTaxCents) * sign;
        addToGroup(invoiced, groupKey(info), info, base, tax);
        details.push({
          sourceType: doc.type as 'INVOICE' | 'CREDIT_NOTE',
          sourceId: doc.id,
          documentId: doc.id,
          documentNumber: doc.number,
          documentHref: `/documents/${doc.id}`,
          date: formatDateOnly(doc.issueDate),
          partnerName: doc.partner.name,
          ...info,
          baseHtCents: base,
          taxCents: tax,
          sign,
          label: `${doc.number ?? ''} ${doc.partner.name}`.trim(),
        });
      }
    }
    const purchaseDocs = await db.document.findMany({
      where: { type: 'PURCHASE_INVOICE', status: { in: [...validStatuses] }, issueDate: dateFilter },
      include: { partner: { select: { name: true } }, lines: { orderBy: { position: 'asc' } } },
      orderBy: [{ issueDate: 'asc' }, { number: 'asc' }],
    });
    for (const doc of purchaseDocs) {
      for (const l of doc.lines) {
        const info = {
          taxName: l.taxName,
          rateBps: l.taxRateBps,
          category: l.taxCategory as string,
          rubriqueCode: l.rubriqueCode,
        };
        const target = l.isAsset ? deductibleAssets : deductibleCharges;
        addToGroup(target, groupKey(info), info, toCents(l.lineSubtotalCents), toCents(l.lineTaxCents));
        details.push({
          sourceType: 'PURCHASE_INVOICE',
          sourceId: doc.id,
          documentId: doc.id,
          documentNumber: doc.number,
          documentHref: `/documents/${doc.id}`,
          date: formatDateOnly(doc.issueDate),
          partnerName: doc.partner.name,
          ...info,
          baseHtCents: toCents(l.lineSubtotalCents),
          taxCents: toCents(l.lineTaxCents),
          sign: 1,
          label: `${doc.number ?? ''} ${doc.partner.name}`.trim(),
        });
      }
    }
  } else {
    // Régime des encaissements : TVA assise sur les paiements alloués (et avoirs à leur date)
    // Avoirs : impact à la date de l'avoir
    for (const doc of salesDocs) {
      if (doc.type !== 'CREDIT_NOTE') continue;
      for (const l of doc.lines) {
        const info = {
          taxName: l.taxName,
          rateBps: l.taxRateBps,
          category: l.taxCategory as string,
          rubriqueCode: l.rubriqueCode,
        };
        addToGroup(invoiced, groupKey(info), info, -toCents(l.lineSubtotalCents), -toCents(l.lineTaxCents));
        details.push({
          sourceType: 'CREDIT_NOTE',
          sourceId: doc.id,
          documentId: doc.id,
          documentNumber: doc.number,
          documentHref: `/documents/${doc.id}`,
          date: formatDateOnly(doc.issueDate),
          partnerName: doc.partner.name,
          ...info,
          baseHtCents: -toCents(l.lineSubtotalCents),
          taxCents: -toCents(l.lineTaxCents),
          sign: -1,
          label: `Avoir ${doc.number ?? ''} ${doc.partner.name}`.trim(),
        });
      }
    }
    // Paiements (encaissements effectifs) sur la période
    const allocations = await db.allocation.findMany({
      where: {
        payment: { status: 'ACTIVE', date: dateFilter },
      },
      include: {
        payment: { include: { partner: { select: { name: true } }, instrument: true } },
        document: {
          include: { partner: { select: { name: true } }, lines: { orderBy: { position: 'asc' } } },
        },
      },
    });
    for (const alloc of allocations) {
      const p = alloc.payment;
      // Chèque/effet : TVA exigible à l'encaissement effectif
      if ((p.method === 'CHEQUE' || p.method === 'EFFET') && p.instrument?.status !== 'COLLECTED') continue;
      const doc = alloc.document;
      if (p.direction === 'INBOUND' && doc.type === 'INVOICE') {
        // Regroupement des lignes de la facture par groupe de taxe (TTC par groupe)
        const groups = new Map<
          string,
          { info: { taxName: string; rateBps: number; category: string; rubriqueCode: string }; ttc: number }
        >();
        for (const l of doc.lines) {
          const info = {
            taxName: l.taxName,
            rateBps: l.taxRateBps,
            category: l.taxCategory as string,
            rubriqueCode: l.rubriqueCode,
          };
          const cur = groups.get(groupKey(info)) ?? { info, ttc: 0 };
          cur.ttc += toCents(l.lineTotalCents);
          groups.set(groupKey(info), cur);
        }
        const entries = [...groups.values()];
        const shares = allocateProRata(
          toCents(alloc.amountCents),
          entries.map((e) => e.ttc),
        );
        entries.forEach((e, idx) => {
          const share = shares[idx];
          if (share === 0) return;
          const standard = e.info.category === 'STANDARD' && e.info.rateBps > 0;
          const base = standard ? Math.round((share * 10000) / (10000 + e.info.rateBps)) : share;
          const tax = share - base;
          addToGroup(invoiced, groupKey(e.info), e.info, base, tax);
          details.push({
            sourceType: 'PAYMENT',
            sourceId: p.id,
            documentId: doc.id,
            documentNumber: doc.number,
            documentHref: `/documents/${doc.id}`,
            date: formatDateOnly(p.date),
            partnerName: p.partner.name,
            ...e.info,
            baseHtCents: base,
            taxCents: tax,
            sign: 1,
            label: `Encaissement ${p.reference ?? p.id.slice(-6)} / facture ${doc.number ?? ''}`.trim(),
          });
        });
      } else if (p.direction === 'OUTBOUND' && doc.type === 'PURCHASE_INVOICE') {
        const groups = new Map<
          string,
          {
            info: { taxName: string; rateBps: number; category: string; rubriqueCode: string };
            ttc: number;
            isAsset: boolean;
          }
        >();
        for (const l of doc.lines) {
          const info = {
            taxName: l.taxName,
            rateBps: l.taxRateBps,
            category: l.taxCategory as string,
            rubriqueCode: l.rubriqueCode,
          };
          const key = `${l.isAsset ? 'A' : 'C'}|${groupKey(info)}`;
          const cur = groups.get(key) ?? { info, ttc: 0, isAsset: l.isAsset };
          cur.ttc += toCents(l.lineTotalCents);
          groups.set(key, cur);
        }
        const entries = [...groups.values()];
        const shares = allocateProRata(
          toCents(alloc.amountCents),
          entries.map((e) => e.ttc),
        );
        entries.forEach((e, idx) => {
          const share = shares[idx];
          if (share === 0) return;
          const standard = e.info.category === 'STANDARD' && e.info.rateBps > 0;
          const base = standard ? Math.round((share * 10000) / (10000 + e.info.rateBps)) : share;
          const tax = share - base;
          const target = e.isAsset ? deductibleAssets : deductibleCharges;
          addToGroup(target, groupKey(e.info), e.info, base, tax);
          details.push({
            sourceType: 'PAYMENT',
            sourceId: p.id,
            documentId: doc.id,
            documentNumber: doc.number,
            documentHref: `/documents/${doc.id}`,
            date: formatDateOnly(p.date),
            partnerName: p.partner.name,
            ...e.info,
            baseHtCents: base,
            taxCents: tax,
            sign: 1,
            label: `Décaissement ${p.reference ?? p.id.slice(-6)} / facture ${doc.number ?? ''}`.trim(),
          });
        });
      }
    }
  }

  const invoicedLines = toLines(invoiced);
  const assetLines = toLines(deductibleAssets);
  const chargeLines = toLines(deductibleCharges);
  const invoicedTax = invoicedLines.reduce((a, l) => a + l.taxCents, 0);
  const assetTax = assetLines.reduce((a, l) => a + l.taxCents, 0);
  const chargeTax = chargeLines.reduce((a, l) => a + l.taxCents, 0);
  const deductibleTax = assetTax + chargeTax;
  const net = invoicedTax - deductibleTax;
  const rubriquesRows = await db.reportRubrique.findMany({ orderBy: { sortOrder: 'asc' } });

  return {
    companyId,
    companyName: company.name,
    periodType: input.periodType,
    periodLabel,
    year: input.year,
    period: input.period,
    periodStart: startIso,
    periodEnd: endIso,
    regime,
    generatedAt: new Date().toISOString(),
    invoiced: invoicedLines,
    deductibleAssets: assetLines,
    deductibleCharges: chargeLines,
    totals: {
      invoicedBaseCents: invoicedLines.reduce((a, l) => a + l.baseHtCents, 0),
      invoicedTaxCents: invoicedTax,
      deductibleAssetsBaseCents: assetLines.reduce((a, l) => a + l.baseHtCents, 0),
      deductibleAssetsTaxCents: assetTax,
      deductibleChargesBaseCents: chargeLines.reduce((a, l) => a + l.baseHtCents, 0),
      deductibleChargesTaxCents: chargeTax,
      deductibleTaxCents: deductibleTax,
      vatDueCents: net > 0 ? net : 0,
      vatCreditCents: net < 0 ? -net : 0,
    },
    rubriques: rubriquesRows.map((r) => ({ key: r.key, label: r.label, rubriqueCode: r.rubriqueCode })),
    details,
  };
}

export async function generateVatReport(ctx: TenantContext, rawInput: unknown) {
  if (!can(ctx.role, 'tax.write')) throw Errors.forbidden();
  const parsed = vatReportInputSchema.safeParse(rawInput);
  if (!parsed.success) throw Errors.validation(zodFieldErrors(parsed.error));
  const data = parsed.data;
  if (data.periodType === 'QUARTERLY' && data.period > 4) {
    throw Errors.validation({ period: 'validation.range' });
  }
  const snapshot = await computeVatReport(ctx.companyId, {
    periodType: data.periodType,
    year: data.year,
    period: data.period,
    regime: data.regime,
  });
  const db = forCompany(ctx.companyId);
  const report = await db.vatReport.create({
    data: {
      companyId: ctx.companyId,
      periodType: snapshot.periodType,
      periodStart: parseDateOnly(snapshot.periodStart),
      periodEnd: parseDateOnly(snapshot.periodEnd),
      regime: snapshot.regime,
      snapshot: snapshot as unknown as Prisma.InputJsonValue,
      generatedById: ctx.userId,
    },
  });
  await writeAudit(db, ctx.companyId, {
    userId: ctx.userId,
    userEmail: ctx.userEmail,
    action: 'CREATE',
    entityType: 'VatReport',
    entityId: report.id,
    summary: `Rapport de TVA ${snapshot.periodLabel} (${snapshot.regime})`,
    metadata: { totals: snapshot.totals },
  });
  return { id: report.id, snapshot };
}

export async function listVatReports(companyId: string) {
  const db = forCompany(companyId);
  const reports = await db.vatReport.findMany({ orderBy: { generatedAt: 'desc' }, take: 50 });
  return reports.map((r) => {
    const snap = r.snapshot as unknown as VatReportSnapshot;
    return {
      id: r.id,
      periodLabel: snap.periodLabel,
      periodType: r.periodType,
      regime: r.regime,
      generatedAt: r.generatedAt,
      vatDueCents: snap.totals?.vatDueCents ?? 0,
      vatCreditCents: snap.totals?.vatCreditCents ?? 0,
    };
  });
}

export async function getVatReport(companyId: string, id: string) {
  const db = forCompany(companyId);
  const report = await db.vatReport.findFirst({ where: { id } });
  if (!report) throw Errors.notFound();
  return {
    id: report.id,
    generatedAt: report.generatedAt,
    snapshot: report.snapshot as unknown as VatReportSnapshot,
  };
}

// ---------------------------------------------------------------------------
// Balance âgée clients
// ---------------------------------------------------------------------------

export interface AgedReceivables {
  asOf: string;
  rows: {
    partnerId: string;
    partnerName: string;
    currentCents: number;
    days1to30Cents: number;
    days31to60Cents: number;
    days61to90Cents: number;
    over90Cents: number;
    totalCents: number;
    invoices: {
      id: string;
      number: string | null;
      dueDate: string | null;
      balanceCents: number;
      daysOverdue: number;
    }[];
  }[];
  totals: {
    currentCents: number;
    days1to30Cents: number;
    days31to60Cents: number;
    days61to90Cents: number;
    over90Cents: number;
    totalCents: number;
  };
}

export async function computeAgedReceivables(
  companyId: string,
  asOf: Date = todayDateOnly(),
): Promise<AgedReceivables> {
  const db = forCompany(companyId);
  const invoices = await db.document.findMany({
    where: { type: 'INVOICE', status: { in: ['VALIDATED', 'PARTIALLY_PAID'] } },
    include: { partner: { select: { id: true, name: true } } },
    orderBy: [{ dueDate: 'asc' }, { number: 'asc' }],
  });
  const rowsMap = new Map<string, AgedReceivables['rows'][number]>();
  for (const inv of invoices) {
    const balance = toCents(inv.totalTtcCents) - toCents(inv.paidCents) - toCents(inv.creditedCents);
    if (balance <= 0) continue;
    const due = inv.dueDate ?? inv.issueDate;
    const daysOverdue = Math.round((asOf.getTime() - due.getTime()) / 86_400_000);
    let row = rowsMap.get(inv.partner.id);
    if (!row) {
      row = {
        partnerId: inv.partner.id,
        partnerName: inv.partner.name,
        currentCents: 0,
        days1to30Cents: 0,
        days31to60Cents: 0,
        days61to90Cents: 0,
        over90Cents: 0,
        totalCents: 0,
        invoices: [],
      };
      rowsMap.set(inv.partner.id, row);
    }
    if (daysOverdue <= 0) row.currentCents += balance;
    else if (daysOverdue <= 30) row.days1to30Cents += balance;
    else if (daysOverdue <= 60) row.days31to60Cents += balance;
    else if (daysOverdue <= 90) row.days61to90Cents += balance;
    else row.over90Cents += balance;
    row.totalCents += balance;
    row.invoices.push({
      id: inv.id,
      number: inv.number,
      dueDate: inv.dueDate ? formatDateOnly(inv.dueDate) : null,
      balanceCents: balance,
      daysOverdue,
    });
  }
  const rows = [...rowsMap.values()].sort((a, b) => b.totalCents - a.totalCents);
  const totals = rows.reduce(
    (acc, r) => ({
      currentCents: acc.currentCents + r.currentCents,
      days1to30Cents: acc.days1to30Cents + r.days1to30Cents,
      days31to60Cents: acc.days31to60Cents + r.days31to60Cents,
      days61to90Cents: acc.days61to90Cents + r.days61to90Cents,
      over90Cents: acc.over90Cents + r.over90Cents,
      totalCents: acc.totalCents + r.totalCents,
    }),
    {
      currentCents: 0,
      days1to30Cents: 0,
      days31to60Cents: 0,
      days61to90Cents: 0,
      over90Cents: 0,
      totalCents: 0,
    },
  );
  return { asOf: formatDateOnly(asOf), rows, totals };
}

// ---------------------------------------------------------------------------
// Journaux des ventes et des achats
// ---------------------------------------------------------------------------

export interface JournalRow {
  id: string;
  number: string | null;
  type: string;
  date: string;
  partnerName: string;
  partnerIce: string | null;
  totalHtCents: number;
  totalVatCents: number;
  totalTtcCents: number;
  sign: 1 | -1;
  status: string;
}

export interface SalesPurchasesJournal {
  from: string;
  to: string;
  rows: JournalRow[];
  totals: { totalHtCents: number; totalVatCents: number; totalTtcCents: number };
}

async function journalFor(
  companyId: string,
  types: ('INVOICE' | 'CREDIT_NOTE' | 'PURCHASE_INVOICE')[],
  from: Date,
  to: Date,
  signs: Record<string, 1 | -1>,
): Promise<SalesPurchasesJournal> {
  const db = forCompany(companyId);
  const docs = await db.document.findMany({
    where: {
      type: { in: types },
      status: { in: ['VALIDATED', 'PARTIALLY_PAID', 'PAID'] },
      issueDate: { gte: from, lte: to },
    },
    include: { partner: { select: { name: true, ice: true } } },
    orderBy: [{ issueDate: 'asc' }, { number: 'asc' }],
  });
  const rows: JournalRow[] = docs.map((d) => ({
    id: d.id,
    number: d.number,
    type: d.type,
    date: formatDateOnly(d.issueDate),
    partnerName: d.partner.name,
    partnerIce: d.partner.ice,
    totalHtCents: toCents(d.totalHtCents),
    totalVatCents: toCents(d.totalVatCents),
    totalTtcCents: toCents(d.totalTtcCents),
    sign: signs[d.type] ?? 1,
    status: d.status,
  }));
  const totals = rows.reduce(
    (acc, r) => ({
      totalHtCents: acc.totalHtCents + r.totalHtCents * r.sign,
      totalVatCents: acc.totalVatCents + r.totalVatCents * r.sign,
      totalTtcCents: acc.totalTtcCents + r.totalTtcCents * r.sign,
    }),
    { totalHtCents: 0, totalVatCents: 0, totalTtcCents: 0 },
  );
  return { from: formatDateOnly(from), to: formatDateOnly(to), rows, totals };
}

export async function getSalesJournal(
  companyId: string,
  from: Date,
  to: Date,
): Promise<SalesPurchasesJournal> {
  return journalFor(companyId, ['INVOICE', 'CREDIT_NOTE'], from, to, { INVOICE: 1, CREDIT_NOTE: -1 });
}

export async function getPurchaseJournal(
  companyId: string,
  from: Date,
  to: Date,
): Promise<SalesPurchasesJournal> {
  return journalFor(companyId, ['PURCHASE_INVOICE'], from, to, { PURCHASE_INVOICE: 1 });
}
