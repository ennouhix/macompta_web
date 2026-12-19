import type { Prisma } from '@prisma/client';
import type { TenantDb } from '@/lib/tenant';
import { forCompany } from '@/lib/tenant';
import { AppError, Errors } from '@/lib/errors';
import { sumCents, toCents } from '@/lib/money';
import { fiscalYearOf } from '@/lib/dates';
import { assertFiscalYearOpen } from '@/lib/fiscal';
import { JOURNAL_CODES, type AccountingRuleKey } from '@/lib/defaults';

export type Db = TenantDb;

export async function getRules(db: Db): Promise<Record<string, string>> {
  const rules = await db.accountingRule.findMany();
  const map: Record<string, string> = {};
  for (const r of rules) map[r.key] = r.accountCode;
  return map;
}

export function rule(rules: Record<string, string>, key: AccountingRuleKey): string {
  const code = rules[key];
  if (!code) throw new AppError('errors.accountingRuleMissing');
  return code;
}

export interface EntryLineInput {
  accountCode: string;
  label: string;
  debitCents: number;
  creditCents: number;
}

export interface PostEntryInput {
  journalCode: string;
  date: Date;
  label: string;
  reference?: string | null;
  documentId?: string | null;
  paymentId?: string | null;
  instrumentId?: string | null;
  createdById?: string | null;
  lines: EntryLineInput[];
}

/**
 * Crée une écriture comptable équilibrée. Refuse toute écriture déséquilibrée
 * (contrôle applicatif + trigger différé PostgreSQL).
 */
export async function postEntry(db: Db, companyId: string, input: PostEntryInput) {
  const lines = input.lines
    .map((l) => {
      if (!Number.isSafeInteger(l.debitCents) || !Number.isSafeInteger(l.creditCents)) {
        throw new AppError('errors.journalUnbalanced');
      }
      if (l.debitCents < 0 || l.creditCents < 0 || (l.debitCents > 0 && l.creditCents > 0)) {
        throw new AppError('errors.journalUnbalanced');
      }
      return l;
    })
    .filter((l) => l.debitCents > 0 || l.creditCents > 0);
  const totalDebit = sumCents(lines.map((l) => l.debitCents));
  const totalCredit = sumCents(lines.map((l) => l.creditCents));
  if (lines.length === 0 || totalDebit === 0 || totalDebit !== totalCredit) {
    throw new AppError('errors.journalUnbalanced');
  }
  const fiscalYear = fiscalYearOf(input.date);
  if (!lines.every((l) => l.accountCode)) throw new AppError('errors.accountingRuleMissing');
  await assertFiscalYearOpen(db, fiscalYear);

  const seq = await db.journalSequence.upsert({
    where: { companyId_journalCode_fiscalYear: { companyId, journalCode: input.journalCode, fiscalYear } },
    create: { companyId, journalCode: input.journalCode, fiscalYear, nextValue: 2 },
    update: { nextValue: { increment: 1 } },
  });
  const n = seq.nextValue - 1;
  const number = `${input.journalCode}-${fiscalYear}-${String(n).padStart(4, '0')}`;
  const entry = await db.journalEntry.create({
    data: {
      companyId,
      journalCode: input.journalCode,
      number,
      date: input.date,
      fiscalYear,
      label: input.label,
      reference: input.reference ?? null,
      documentId: input.documentId ?? null,
      paymentId: input.paymentId ?? null,
      instrumentId: input.instrumentId ?? null,
      createdById: input.createdById ?? null,
      lines: {
        create: lines.map((l) => ({
          companyId,
          accountCode: l.accountCode,
          label: l.label,
          debitCents: l.debitCents,
          creditCents: l.creditCents,
        })),
      },
    },
    include: { lines: true },
  });
  return entry;
}

// ---------------------------------------------------------------------------
// Règles de comptabilisation
// ---------------------------------------------------------------------------

export interface PostableLine {
  taxName: string;
  taxRateBps: number;
  taxCategory: string;
  taxKind: string;
  rubriqueCode: string;
  isAsset: boolean;
  lineSubtotalCents: number;
  lineTaxCents: number;
}

export interface PostableDocument {
  id: string;
  type: 'QUOTE' | 'INVOICE' | 'CREDIT_NOTE' | 'PURCHASE_ORDER' | 'PURCHASE_INVOICE';
  number: string | null;
  issueDate: Date;
  totalHtCents: number;
  totalVatCents: number;
  totalTtcCents: number;
  withholdingCents?: number;
  originalInvoiceNumber?: string | null;
}

function groupTax(lines: PostableLine[], filter?: (l: PostableLine) => boolean) {
  const map = new Map<string, { label: string; amount: number }>();
  for (const l of lines) {
    if (filter && !filter(l)) continue;
    if (l.lineTaxCents === 0) continue;
    const key = `${l.taxName}|${l.taxRateBps}`;
    const current = map.get(key) ?? { label: l.taxName, amount: 0 };
    current.amount += l.lineTaxCents;
    map.set(key, current);
  }
  return [...map.values()].filter((v) => v.amount !== 0);
}

/** Écriture de validation d'une facture, d'un avoir ou d'une facture fournisseur. */
export async function postDocumentEntry(
  db: Db,
  companyId: string,
  doc: PostableDocument,
  lines: PostableLine[],
  partnerName: string,
  userId: string | null,
): Promise<void> {
  if (doc.totalTtcCents === 0) return; // document à 0 : rien à comptabiliser
  const rules = await getRules(db);
  const ref = doc.number ?? doc.id;
  if (doc.type === 'INVOICE') {
    const entries: EntryLineInput[] = [
      {
        accountCode: rule(rules, 'CUSTOMER_RECEIVABLE'),
        label: `Facture ${ref} — ${partnerName}`,
        debitCents: doc.totalTtcCents,
        creditCents: 0,
      },
      {
        accountCode: rule(rules, 'SALES_REVENUE'),
        label: `Ventes facture ${ref}`,
        debitCents: 0,
        creditCents: doc.totalHtCents,
      },
      ...groupTax(lines).map((t) => ({
        accountCode: rule(rules, 'VAT_COLLECTED'),
        label: `TVA facturée ${t.label} — ${ref}`,
        debitCents: 0,
        creditCents: t.amount,
      })),
    ];
    await postEntry(db, companyId, {
      journalCode: JOURNAL_CODES.SALES,
      date: doc.issueDate,
      label: `Facture ${ref} — ${partnerName}`,
      reference: ref,
      documentId: doc.id,
      createdById: userId,
      lines: entries,
    });
  } else if (doc.type === 'CREDIT_NOTE') {
    const entries: EntryLineInput[] = [
      {
        accountCode: rule(rules, 'SALES_REVENUE'),
        label: `Avoir ${ref} — annulation de vente`,
        debitCents: doc.totalHtCents,
        creditCents: 0,
      },
      ...groupTax(lines).map((t) => ({
        accountCode: rule(rules, 'VAT_COLLECTED'),
        label: `TVA facturée ${t.label} — avoir ${ref}`,
        debitCents: t.amount,
        creditCents: 0,
      })),
      {
        accountCode: rule(rules, 'CUSTOMER_RECEIVABLE'),
        label: `Avoir ${ref}${doc.originalInvoiceNumber ? ` sur facture ${doc.originalInvoiceNumber}` : ''} — ${partnerName}`,
        debitCents: 0,
        creditCents: doc.totalTtcCents,
      },
    ];
    await postEntry(db, companyId, {
      journalCode: JOURNAL_CODES.SALES,
      date: doc.issueDate,
      label: `Avoir ${ref} — ${partnerName}`,
      reference: ref,
      documentId: doc.id,
      createdById: userId,
      lines: entries,
    });
  } else if (doc.type === 'PURCHASE_INVOICE') {
    const expenseHt = sumCents(lines.filter((l) => !l.isAsset).map((l) => l.lineSubtotalCents));
    const assetHt = sumCents(lines.filter((l) => l.isAsset).map((l) => l.lineSubtotalCents));
    const withholdingCents = Math.max(
      0,
      Math.min(doc.withholdingCents ?? 0, doc.totalTtcCents, doc.totalHtCents),
    );
    const supplierPayableCents = doc.totalTtcCents - withholdingCents;
    const entries: EntryLineInput[] = [
      {
        accountCode: rule(rules, 'PURCHASE_EXPENSE'),
        label: `Achats et charges facture ${ref} — ${partnerName}`,
        debitCents: expenseHt,
        creditCents: 0,
      },
      {
        accountCode: rule(rules, 'PURCHASE_ASSET'),
        label: `Immobilisations facture ${ref} — ${partnerName}`,
        debitCents: assetHt,
        creditCents: 0,
      },
      ...groupTax(lines, (l) => !l.isAsset).map((t) => ({
        accountCode: rule(rules, 'VAT_DEDUCTIBLE_CHARGES'),
        label: `TVA récupérable charges ${t.label} — ${ref}`,
        debitCents: t.amount,
        creditCents: 0,
      })),
      ...groupTax(lines, (l) => l.isAsset).map((t) => ({
        accountCode: rule(rules, 'VAT_DEDUCTIBLE_ASSETS'),
        label: `TVA récupérable immobilisations ${t.label} — ${ref}`,
        debitCents: t.amount,
        creditCents: 0,
      })),
      {
        accountCode: rule(rules, 'SUPPLIER_PAYABLE'),
        label: `Fournisseur ${partnerName} — facture ${ref}`,
        debitCents: 0,
        creditCents: supplierPayableCents,
      },
      ...(withholdingCents > 0
        ? [
            {
              accountCode: rule(rules, 'WITHHOLDING_PAYABLE'),
              label: `Retenue à la source — facture ${ref} — ${partnerName}`,
              debitCents: 0,
              creditCents: withholdingCents,
            },
          ]
        : []),
    ];
    await postEntry(db, companyId, {
      journalCode: JOURNAL_CODES.PURCHASES,
      date: doc.issueDate,
      label: `Facture fournisseur ${ref} — ${partnerName}`,
      reference: ref,
      documentId: doc.id,
      createdById: userId,
      lines: entries,
    });
  }
}

export interface PostablePayment {
  id: string;
  direction: 'INBOUND' | 'OUTBOUND';
  method: 'CASH' | 'CHEQUE' | 'EFFET' | 'VIREMENT' | 'CARTE';
  amountCents: number;
  feesCents: number;
  date: Date;
  reference: string | null;
}

function paymentAccount(rules: Record<string, string>, method: PostablePayment['method']): string {
  if (method === 'CASH') return rule(rules, 'CASH');
  if (method === 'CHEQUE') return rule(rules, 'CHEQUE_IN_TRANSIT');
  if (method === 'EFFET') return rule(rules, 'EFFET_IN_TRANSIT');
  return rule(rules, 'BANK');
}

function paymentJournal(method: PostablePayment['method']): string {
  if (method === 'CASH') return JOURNAL_CODES.CASH;
  if (method === 'CHEQUE' || method === 'EFFET') return JOURNAL_CODES.MISC;
  return JOURNAL_CODES.BANK;
}

/** Écriture de réception (encaissement client) ou d'émission (paiement fournisseur). */
export async function postPaymentEntry(
  db: Db,
  companyId: string,
  payment: PostablePayment,
  partnerName: string,
  userId: string | null,
  instrumentId?: string | null,
): Promise<void> {
  if (payment.amountCents <= 0) return;
  const rules = await getRules(db);
  const account = paymentAccount(rules, payment.method);
  const label =
    payment.direction === 'INBOUND'
      ? `Encaissement ${payment.reference ?? ''} — ${partnerName}`.trim()
      : `Paiement ${payment.reference ?? ''} — ${partnerName}`.trim();
  const lines: EntryLineInput[] =
    payment.direction === 'INBOUND'
      ? [
          { accountCode: account, label, debitCents: payment.amountCents, creditCents: 0 },
          {
            accountCode: rule(rules, 'CUSTOMER_RECEIVABLE'),
            label,
            debitCents: 0,
            creditCents: payment.amountCents,
          },
        ]
      : [
          {
            accountCode: rule(rules, 'SUPPLIER_PAYABLE'),
            label,
            debitCents: payment.amountCents,
            creditCents: 0,
          },
          { accountCode: account, label, debitCents: 0, creditCents: payment.amountCents },
        ];
  await postEntry(db, companyId, {
    journalCode: paymentJournal(payment.method),
    date: payment.date,
    label,
    reference: payment.reference,
    paymentId: payment.id,
    instrumentId: instrumentId ?? null,
    createdById: userId,
    lines,
  });
  if (payment.feesCents > 0) {
    await postEntry(db, companyId, {
      journalCode: JOURNAL_CODES.BANK,
      date: payment.date,
      label: `Frais bancaires sur impayé ${payment.reference ?? ''}`.trim(),
      reference: payment.reference,
      paymentId: payment.id,
      instrumentId: instrumentId ?? null,
      createdById: userId,
      lines: [
        {
          accountCode: rule(rules, 'BANK_FEES'),
          label: `Frais bancaires impayé ${payment.reference ?? ''}`.trim(),
          debitCents: payment.feesCents,
          creditCents: 0,
        },
        {
          accountCode: rule(rules, 'BANK'),
          label: `Frais bancaires impayé ${payment.reference ?? ''}`.trim(),
          debitCents: 0,
          creditCents: payment.feesCents,
        },
      ],
    });
  }
}

/** Écriture d'encaissement effectif d'un chèque/effet (remise en banque → encaissé). */
export async function postInstrumentCollected(
  db: Db,
  companyId: string,
  params: { payment: PostablePayment; instrumentId: string; instrumentLabel: string; userId: string | null },
): Promise<void> {
  const { payment } = params;
  if (payment.amountCents <= 0) return;
  const rules = await getRules(db);
  const transit = rule(rules, payment.method === 'CHEQUE' ? 'CHEQUE_IN_TRANSIT' : 'EFFET_IN_TRANSIT');
  const bank = rule(rules, 'BANK');
  const label =
    payment.direction === 'INBOUND'
      ? `Encaissement bancaire ${params.instrumentLabel}`
      : `Débit bancaire ${params.instrumentLabel}`;
  const lines: EntryLineInput[] =
    payment.direction === 'INBOUND'
      ? [
          { accountCode: bank, label, debitCents: payment.amountCents, creditCents: 0 },
          { accountCode: transit, label, debitCents: 0, creditCents: payment.amountCents },
        ]
      : [
          { accountCode: transit, label, debitCents: payment.amountCents, creditCents: 0 },
          { accountCode: bank, label, debitCents: 0, creditCents: payment.amountCents },
        ];
  await postEntry(db, companyId, {
    journalCode: JOURNAL_CODES.BANK,
    date: new Date(),
    label,
    reference: payment.reference,
    paymentId: payment.id,
    instrumentId: params.instrumentId,
    createdById: params.userId,
    lines,
  });
}

/** Contre-passation d'un paiement chèque/effet impayé ou annulé. */
export async function postInstrumentReversal(
  db: Db,
  companyId: string,
  params: {
    payment: PostablePayment;
    instrumentId: string;
    instrumentLabel: string;
    userId: string | null;
    reason: string;
    feesCents?: number;
  },
): Promise<void> {
  const { payment } = params;
  if (payment.amountCents <= 0) return;
  const rules = await getRules(db);
  const transit = rule(rules, payment.method === 'CHEQUE' ? 'CHEQUE_IN_TRANSIT' : 'EFFET_IN_TRANSIT');
  const counterpart = rule(
    rules,
    payment.direction === 'INBOUND' ? 'CUSTOMER_RECEIVABLE' : 'SUPPLIER_PAYABLE',
  );
  const label = `${params.reason} ${params.instrumentLabel}`;
  const lines: EntryLineInput[] =
    payment.direction === 'INBOUND'
      ? [
          { accountCode: counterpart, label, debitCents: payment.amountCents, creditCents: 0 },
          { accountCode: transit, label, debitCents: 0, creditCents: payment.amountCents },
        ]
      : [
          { accountCode: transit, label, debitCents: payment.amountCents, creditCents: 0 },
          { accountCode: counterpart, label, debitCents: 0, creditCents: payment.amountCents },
        ];
  await postEntry(db, companyId, {
    journalCode: JOURNAL_CODES.MISC,
    date: new Date(),
    label,
    reference: payment.reference,
    paymentId: payment.id,
    instrumentId: params.instrumentId,
    createdById: params.userId,
    lines,
  });
  const fees = params.feesCents ?? 0;
  if (fees > 0) {
    await postEntry(db, companyId, {
      journalCode: JOURNAL_CODES.BANK,
      date: new Date(),
      label: `Frais bancaires sur impayé ${params.instrumentLabel}`,
      reference: payment.reference,
      paymentId: payment.id,
      instrumentId: params.instrumentId,
      createdById: params.userId,
      lines: [
        {
          accountCode: rule(rules, 'BANK_FEES'),
          label: `Frais bancaires impayé ${params.instrumentLabel}`,
          debitCents: fees,
          creditCents: 0,
        },
        {
          accountCode: rule(rules, 'BANK'),
          label: `Frais bancaires impayé ${params.instrumentLabel}`,
          debitCents: 0,
          creditCents: fees,
        },
      ],
    });
  }
}

// ---------------------------------------------------------------------------
// Consultation : grand livre, balance, journal, contrôle TVA
// ---------------------------------------------------------------------------

export interface LedgerQuery {
  from?: Date;
  to?: Date;
  accountCode?: string;
}

export interface LedgerAccount {
  accountCode: string;
  openingDebit: number;
  openingCredit: number;
  lines: {
    entryId: string;
    number: string;
    journalCode: string;
    date: Date;
    label: string;
    debitCents: number;
    creditCents: number;
    runningBalance: number;
  }[];
  totalDebit: number;
  totalCredit: number;
  closingBalance: number;
}

export async function getLedger(companyId: string, query: LedgerQuery = {}): Promise<LedgerAccount[]> {
  const db = forCompany(companyId);
  // Les à-nouveaux les plus récents avant la borne servent de point de départ des soldes.
  const bound = query.from ?? query.to ?? null;
  const latestOpening = await db.journalEntry.findFirst({
    where: {
      journalCode: JOURNAL_CODES.OPENING,
      ...(bound ? { date: { lte: bound } } : {}),
    },
    orderBy: { date: 'desc' },
    select: { date: true },
  });
  const lineStart = query.from ?? latestOpening?.date ?? null;
  const dateFilter: Prisma.DateTimeFilter = {};
  if (lineStart) dateFilter.gte = lineStart;
  if (query.to) dateFilter.lte = query.to;
  const whereLine: Prisma.JournalLineWhereInput = {
    ...(query.accountCode ? { accountCode: query.accountCode } : {}),
    entry: Object.keys(dateFilter).length > 0 ? { date: dateFilter } : undefined,
  };
  const lines = await db.journalLine.findMany({
    where: whereLine,
    include: { entry: { select: { id: true, number: true, journalCode: true, date: true } } },
    orderBy: [{ entry: { date: 'asc' } }, { entry: { number: 'asc' } }, { id: 'asc' }],
  });
  // Soldes d'ouverture : écritures antérieures à `from`, depuis les derniers à-nouveaux.
  const openingMap = new Map<string, { d: number; c: number }>();
  if (query.from) {
    const openingDateFilter: Prisma.DateTimeFilter = { lt: query.from };
    if (latestOpening) openingDateFilter.gte = latestOpening.date;
    const opening = await db.journalLine.findMany({
      where: {
        ...(query.accountCode ? { accountCode: query.accountCode } : {}),
        entry: { date: openingDateFilter },
      },
      select: { accountCode: true, debitCents: true, creditCents: true },
    });
    for (const l of opening) {
      const cur = openingMap.get(l.accountCode) ?? { d: 0, c: 0 };
      cur.d += toCents(l.debitCents);
      cur.c += toCents(l.creditCents);
      openingMap.set(l.accountCode, cur);
    }
  }
  const accounts = new Map<string, LedgerAccount>();
  const ensure = (code: string): LedgerAccount => {
    let acc = accounts.get(code);
    if (!acc) {
      const op = openingMap.get(code) ?? { d: 0, c: 0 };
      acc = {
        accountCode: code,
        openingDebit: op.d,
        openingCredit: op.c,
        lines: [],
        totalDebit: 0,
        totalCredit: 0,
        closingBalance: op.d - op.c,
      };
      accounts.set(code, acc);
    }
    return acc;
  };
  for (const code of openingMap.keys()) ensure(code);
  for (const l of lines) {
    const acc = ensure(l.accountCode);
    const debit = toCents(l.debitCents);
    const credit = toCents(l.creditCents);
    acc.totalDebit += debit;
    acc.totalCredit += credit;
    acc.closingBalance += debit - credit;
    acc.lines.push({
      entryId: l.entryId,
      number: l.entry.number,
      journalCode: l.entry.journalCode,
      date: l.entry.date,
      label: l.label,
      debitCents: debit,
      creditCents: credit,
      runningBalance: acc.closingBalance,
    });
  }
  return [...accounts.values()].sort((a, b) => a.accountCode.localeCompare(b.accountCode));
}

export interface TrialBalanceRow {
  accountCode: string;
  accountName: string;
  openingDebit: number;
  openingCredit: number;
  periodDebit: number;
  periodCredit: number;
  closingDebit: number;
  closingCredit: number;
}

export async function getTrialBalance(companyId: string, from?: Date, to?: Date): Promise<TrialBalanceRow[]> {
  const ledger = await getLedger(companyId, { from, to });
  const db = forCompany(companyId);
  const accounts = await db.account.findMany({ select: { code: true, name: true } });
  const names = new Map(accounts.map((a) => [a.code, a.name]));
  return ledger
    .filter((a) => a.lines.length > 0 || a.openingDebit !== 0 || a.openingCredit !== 0)
    .map((a) => {
      const closing = a.closingBalance;
      return {
        accountCode: a.accountCode,
        accountName: names.get(a.accountCode) ?? a.accountCode,
        openingDebit: a.openingDebit,
        openingCredit: a.openingCredit,
        periodDebit: a.totalDebit,
        periodCredit: a.totalCredit,
        closingDebit: closing > 0 ? closing : 0,
        closingCredit: closing < 0 ? -closing : 0,
      };
    });
}

export async function getJournalEntries(
  companyId: string,
  query: { from?: Date; to?: Date; journalCode?: string } = {},
) {
  const db = forCompany(companyId);
  const where: Prisma.JournalEntryWhereInput = {};
  if (query.journalCode) where.journalCode = query.journalCode;
  if (query.from || query.to) {
    where.date = { ...(query.from ? { gte: query.from } : {}), ...(query.to ? { lte: query.to } : {}) };
  }
  const entries = await db.journalEntry.findMany({
    where,
    include: { lines: { orderBy: { accountCode: 'asc' } } },
    orderBy: [{ date: 'asc' }, { number: 'asc' }],
    take: 500,
  });
  return entries.map((e) => ({
    id: e.id,
    number: e.number,
    journalCode: e.journalCode,
    date: e.date,
    label: e.label,
    reference: e.reference,
    documentId: e.documentId,
    paymentId: e.paymentId,
    lines: e.lines.map((l) => ({
      id: l.id,
      accountCode: l.accountCode,
      label: l.label,
      debitCents: toCents(l.debitCents),
      creditCents: toCents(l.creditCents),
    })),
  }));
}

/** Somme des mouvements d'un compte (débit - crédit) sur une période. */
export async function accountNetMovement(
  companyId: string,
  accountCodes: string[],
  from: Date,
  to: Date,
  side: 'debit' | 'credit',
): Promise<number> {
  const db = forCompany(companyId);
  const lines = await db.journalLine.findMany({
    where: { accountCode: { in: accountCodes }, entry: { date: { gte: from, lte: to } } },
    select: { debitCents: true, creditCents: true },
  });
  let total = 0;
  for (const l of lines) {
    total +=
      side === 'credit'
        ? toCents(l.creditCents) - toCents(l.debitCents)
        : toCents(l.debitCents) - toCents(l.creditCents);
  }
  return total;
}

/** Somme des débits et crédits bruts par compte sur une plage. */
export async function accountMovements(
  companyId: string,
  accountCodes: string[],
  from: Date,
  to: Date,
): Promise<{ debit: number; credit: number }> {
  const db = forCompany(companyId);
  const lines = await db.journalLine.findMany({
    where: { accountCode: { in: accountCodes }, entry: { date: { gte: from, lte: to } } },
    select: { debitCents: true, creditCents: true },
  });
  let debit = 0;
  let credit = 0;
  for (const l of lines) {
    debit += toCents(l.debitCents);
    credit += toCents(l.creditCents);
  }
  return { debit, credit };
}

export { Errors };
