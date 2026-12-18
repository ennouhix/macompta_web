import { prisma } from '@/lib/db';
import { forCompany } from '@/lib/tenant';
import { toCents } from '@/lib/money';
import { fiscalYearOf, monthBounds, todayDateOnly, formatDateOnly } from '@/lib/dates';
import { accountMovements, getRules } from '@/lib/services/accounting';
import { computeVatReport } from '@/lib/services/vat';

export interface VatCoherence {
  applicable: boolean;
  regime: 'DEBITS' | 'ENCAISSEMENTS';
  reportCollectedCents: number;
  accountCollectedCents: number;
  diffCollectedCents: number;
  reportDeductibleCents: number;
  accountDeductibleCents: number;
  diffDeductibleCents: number;
  ok: boolean;
  checkedAt: string;
}

/**
 * Contrôle de cohérence entre la comptabilité (comptes de TVA) et le rapport de TVA.
 * Les écritures étant passées à la validation des factures (base débits), la comparaison
 * n'est pertinente qu'en régime débits ; en régime encaissements elle est signalée non applicable.
 */
export async function checkVatCoherence(
  companyId: string,
  input: { periodType: 'MONTHLY' | 'QUARTERLY'; year: number; period: number },
): Promise<VatCoherence> {
  const company = await prisma.company.findUniqueOrThrow({ where: { id: companyId } });
  const db = forCompany(companyId);
  const rules = await getRules(db);
  const report = await computeVatReport(companyId, { ...input, regime: 'DEBITS' });
  const from = new Date(`${report.periodStart}T12:00:00.000Z`);
  const to = new Date(`${report.periodEnd}T12:00:00.000Z`);
  const collectedAcc = await accountMovements(companyId, [rules.VAT_COLLECTED ?? ''], from, to);
  const deductibleAcc = await accountMovements(
    companyId,
    [rules.VAT_DEDUCTIBLE_CHARGES ?? '', rules.VAT_DEDUCTIBLE_ASSETS ?? ''].filter(Boolean),
    from,
    to,
  );
  const accountCollectedCents = collectedAcc.credit - collectedAcc.debit;
  const accountDeductibleCents = deductibleAcc.debit - deductibleAcc.credit;
  const diffCollected = accountCollectedCents - report.totals.invoicedTaxCents;
  const diffDeductible = accountDeductibleCents - report.totals.deductibleTaxCents;
  const applicable = company.vatRegime === 'DEBITS';
  return {
    applicable,
    regime: company.vatRegime,
    reportCollectedCents: report.totals.invoicedTaxCents,
    accountCollectedCents,
    diffCollectedCents: diffCollected,
    reportDeductibleCents: report.totals.deductibleTaxCents,
    accountDeductibleCents,
    diffDeductibleCents: diffDeductible,
    ok: diffCollected === 0 && diffDeductible === 0,
    checkedAt: new Date().toISOString(),
  };
}

export async function getDashboardData(companyId: string) {
  const db = forCompany(companyId);
  const today = todayDateOnly();
  const year = fiscalYearOf(today);
  const month = today.getUTCMonth() + 1;
  const { start: monthStart, end: monthEnd } = monthBounds(year, month);
  const yearStart = monthBounds(year, 1).start;
  const yearEnd = monthBounds(year, 12).end;
  const valid = ['VALIDATED', 'PARTIALLY_PAID', 'PAID'] as const;

  const [salesDocs, monthPayments, openInvoices, instruments, partnersMissingIce, rejectedEInvoice] =
    await Promise.all([
      db.document.findMany({
        where: {
          type: { in: ['INVOICE', 'CREDIT_NOTE'] },
          status: { in: [...valid] },
          issueDate: { gte: yearStart, lte: yearEnd },
        },
        select: { type: true, issueDate: true, totalHtCents: true, totalVatCents: true, totalTtcCents: true },
      }),
      db.payment.findMany({
        where: { direction: 'INBOUND', status: 'ACTIVE', date: { gte: monthStart, lte: monthEnd } },
        select: { amountCents: true },
      }),
      db.document.findMany({
        where: { type: 'INVOICE', status: { in: ['VALIDATED', 'PARTIALLY_PAID'] } },
        select: { totalTtcCents: true, paidCents: true, creditedCents: true, dueDate: true, issueDate: true },
      }),
      db.paymentInstrument.findMany({
        where: { status: { in: ['DRAFT', 'PORTFOLIO', 'DEPOSITED', 'UNPAID'] } },
        select: { status: true, amountCents: true },
      }),
      db.partner.count({ where: { type: 'CLIENT', isActive: true, OR: [{ ice: null }, { ice: '' }] } }),
      db.eInvoiceLog.count({ where: { status: 'REJECTED' } }),
    ]);

  const invoicesMissingIce = await db.document.count({
    where: { type: 'INVOICE', status: { in: [...valid] }, partner: { OR: [{ ice: null }, { ice: '' }] } },
  });

  let yearRevenue = 0;
  let monthRevenue = 0;
  const series: { month: string; revenueHtCents: number }[] = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(Date.UTC(year, month - 1 - i, 1));
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    const mStart = monthBounds(d.getUTCFullYear(), d.getUTCMonth() + 1).start.getTime();
    const mEnd = monthBounds(d.getUTCFullYear(), d.getUTCMonth() + 1).end.getTime();
    const total = salesDocs
      .filter((s) => s.issueDate.getTime() >= mStart && s.issueDate.getTime() <= mEnd)
      .reduce((acc, s) => acc + toCents(s.totalHtCents) * (s.type === 'CREDIT_NOTE' ? -1 : 1), 0);
    series.push({ month: key, revenueHtCents: total });
  }
  for (const s of salesDocs) {
    const sign = s.type === 'CREDIT_NOTE' ? -1 : 1;
    yearRevenue += toCents(s.totalHtCents) * sign;
    if (s.issueDate.getTime() >= monthStart.getTime() && s.issueDate.getTime() <= monthEnd.getTime()) {
      monthRevenue += toCents(s.totalHtCents) * sign;
    }
  }
  const monthPaymentsCents = monthPayments.reduce((a, p) => a + toCents(p.amountCents), 0);

  let receivablesCents = 0;
  let overdueCents = 0;
  let overdueCount = 0;
  let dueNext30Cents = 0;
  const in30 = new Date(today.getTime() + 30 * 86_400_000);
  for (const inv of openInvoices) {
    const balance = toCents(inv.totalTtcCents) - toCents(inv.paidCents) - toCents(inv.creditedCents);
    if (balance <= 0) continue;
    receivablesCents += balance;
    const due = inv.dueDate ?? inv.issueDate;
    if (due.getTime() < today.getTime()) {
      overdueCents += balance;
      overdueCount++;
    } else if (due.getTime() <= in30.getTime()) {
      dueNext30Cents += balance;
    }
  }
  const unpaidInstruments = instruments.filter((i) => i.status === 'UNPAID');
  const unpaidInstrumentsCents = unpaidInstruments.reduce((a, i) => a + toCents(i.amountCents), 0);

  const vat = await computeVatReport(companyId, { periodType: 'MONTHLY', year, period: month });
  const coherence = await checkVatCoherence(companyId, { periodType: 'MONTHLY', year, period: month });
  const alerts = {
    partnersMissingIce,
    invoicesMissingIce,
    vatCoherenceOk: !coherence.applicable || coherence.ok,
    coherence,
    overdueCount,
    overdueCents,
    unpaidInstrumentsCount: unpaidInstruments.length,
    unpaidInstrumentsCents,
    rejectedEInvoice,
  };

  const [recentDocs, recentPayments] = await Promise.all([
    db.document.findMany({
      include: { partner: { select: { name: true } } },
      orderBy: [{ createdAt: 'desc' }],
      take: 6,
    }),
    db.payment.findMany({
      include: { partner: { select: { name: true } } },
      orderBy: [{ createdAt: 'desc' }],
      take: 5,
    }),
  ]);

  return {
    year,
    month,
    today: formatDateOnly(today),
    yearRevenueHtCents: yearRevenue,
    monthRevenueHtCents: monthRevenue,
    monthPaymentsCents,
    receivablesCents,
    overdueCents,
    overdueCount,
    dueNext30Cents,
    unpaidInstrumentsCount: unpaidInstruments.length,
    unpaidInstrumentsCents,
    vat: {
      periodLabel: vat.periodLabel,
      regime: vat.regime,
      invoicedTaxCents: vat.totals.invoicedTaxCents,
      deductibleTaxCents: vat.totals.deductibleTaxCents,
      vatDueCents: vat.totals.vatDueCents,
      vatCreditCents: vat.totals.vatCreditCents,
    },
    series,
    alerts,
    recentDocs: recentDocs.map((d) => ({
      id: d.id,
      type: d.type,
      number: d.number,
      status: d.status,
      partnerName: d.partner.name,
      totalTtcCents: toCents(d.totalTtcCents),
      issueDate: d.issueDate,
    })),
    recentPayments: recentPayments.map((p) => ({
      id: p.id,
      direction: p.direction,
      method: p.method,
      reference: p.reference,
      partnerName: p.partner.name,
      amountCents: toCents(p.amountCents),
      date: p.date,
    })),
    totalComplianceAlerts:
      partnersMissingIce +
      invoicesMissingIce +
      overdueCount +
      unpaidInstruments.length +
      rejectedEInvoice +
      (coherence.applicable && !coherence.ok ? 1 : 0),
  };
}
