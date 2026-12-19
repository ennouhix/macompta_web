import type { InstrumentStatus, Prisma } from '@prisma/client';
import { forCompany, type TenantDb } from '@/lib/tenant';
import { prisma } from '@/lib/db';
import { AppError, Errors } from '@/lib/errors';
import type { TenantContext } from '@/lib/authz';
import { can } from '@/lib/rbac';
import { writeAudit } from '@/lib/audit';
import { parseAmountToCents, toCents } from '@/lib/money';
import {
  addDays,
  endOfMonth,
  fiscalYearOf,
  formatDateOnly,
  parseDateOnly,
  startOfMonth,
  todayDateOnly,
} from '@/lib/dates';
import { assertFiscalYearOpen } from '@/lib/fiscal';
import { getRules, postEntry, rule } from '@/lib/services/accounting';
import {
  paymentInputSchema,
  instrumentTransitionSchema,
  withholdingRemitSchema,
  zodFieldErrors,
} from '@/lib/validation/schemas';
import { postInstrumentCollected, postInstrumentReversal, postPaymentEntry } from '@/lib/services/accounting';
import { recomputeDocumentStatus } from '@/lib/services/documents';
import { sendMail, appUrl } from '@/lib/mail';

// ---------------------------------------------------------------------------
// Plafond des paiements en espèces (paramétrable par société, 0 = désactivé)
// ---------------------------------------------------------------------------

export interface CashLimitCheck {
  exceeded: boolean;
  usedCents: number;
  limitCents: number;
  mode: 'WARN' | 'BLOCK';
}

export async function checkCashLimit(
  db: TenantDb,
  companyId: string,
  direction: 'INBOUND' | 'OUTBOUND',
  date: Date,
  additionalCents: number,
): Promise<CashLimitCheck> {
  const company = await prisma.company.findUniqueOrThrow({ where: { id: companyId } });
  const limitCents = toCents(company.cashLimitCents);
  if (limitCents <= 0 || company.cashLimitPeriod === 'NONE') {
    return { exceeded: false, usedCents: 0, limitCents, mode: company.cashLimitMode };
  }
  let from: Date;
  let to: Date;
  if (company.cashLimitPeriod === 'DAY') {
    from = parseDateOnly(formatDateOnly(date));
    to = from;
  } else {
    const year = date.getUTCFullYear();
    const month = date.getUTCMonth() + 1;
    from = startOfMonth(year, month);
    to = endOfMonth(year, month);
  }
  const payments = await db.payment.findMany({
    where: { method: 'CASH', status: 'ACTIVE', direction, date: { gte: from, lte: to } },
    select: { amountCents: true },
  });
  const used = payments.reduce((acc, p) => acc + toCents(p.amountCents), 0);
  return {
    exceeded: used + additionalCents > limitCents,
    usedCents: used,
    limitCents,
    mode: company.cashLimitMode,
  };
}

// ---------------------------------------------------------------------------
// Paiements
// ---------------------------------------------------------------------------

export async function createPayment(
  ctx: TenantContext,
  rawInput: unknown,
): Promise<{ id: string; warning?: string }> {
  if (!can(ctx.role, 'payments.write')) throw Errors.forbidden();
  const parsed = paymentInputSchema.safeParse(rawInput);
  if (!parsed.success) throw Errors.validation(zodFieldErrors(parsed.error));
  const data = parsed.data;
  const amountCents = parseAmountToCents(data.amount);
  if (amountCents <= 0) throw Errors.validation({ amount: 'validation.amountPositive' });
  const db = forCompany(ctx.companyId);
  return db.$transaction(
    async (tx) => {
      const tdb = tx as unknown as TenantDb;
      const partner = await tx.partner.findFirst({ where: { id: data.partnerId } });
      if (!partner) throw Errors.validation({ partnerId: 'validation.partnerUnknown' });
      const expectedType = data.direction === 'INBOUND' ? 'CLIENT' : 'SUPPLIER';
      if (partner.type !== expectedType)
        throw Errors.validation({ partnerId: 'validation.paymentPartnerType' });

      if (data.bankAccountId) {
        const bank = await tx.bankAccount.findFirst({ where: { id: data.bankAccountId } });
        if (!bank) throw Errors.validation({ bankAccountId: 'validation.bankAccountUnknown' });
      }

      const date = parseDateOnly(data.date);
      await assertFiscalYearOpen(tdb, fiscalYearOf(date));
      // Allocations
      const seen = new Set<string>();
      const allocations: { documentId: string; amountCents: number }[] = [];
      for (let i = 0; i < data.allocations.length; i++) {
        const a = data.allocations[i];
        const amt = parseAmountToCents(a.amount);
        if (amt <= 0) throw Errors.validation({ [`allocations.${i}.amount`]: 'validation.amountPositive' });
        if (seen.has(a.documentId))
          throw Errors.validation({ [`allocations.${i}.documentId`]: 'validation.duplicateAllocation' });
        seen.add(a.documentId);
        const doc = await tx.document.findFirst({ where: { id: a.documentId } });
        const expectedDocType = data.direction === 'INBOUND' ? 'INVOICE' : 'PURCHASE_INVOICE';
        if (!doc || doc.type !== expectedDocType || doc.partnerId !== partner.id) {
          throw Errors.validation({
            [`allocations.${i}.documentId`]: 'validation.allocationDocumentInvalid',
          });
        }
        if (!['VALIDATED', 'PARTIALLY_PAID'].includes(doc.status)) {
          throw Errors.validation({
            [`allocations.${i}.documentId`]: 'validation.allocationDocumentNotPayable',
          });
        }
        const balance =
          toCents(doc.totalTtcCents) -
          toCents(doc.withholdingCents) -
          toCents(doc.paidCents) -
          toCents(doc.creditedCents);
        if (amt > balance) {
          throw Errors.validation({ [`allocations.${i}.amount`]: 'validation.allocationExceedsBalance' });
        }
        allocations.push({ documentId: a.documentId, amountCents: amt });
      }
      const allocatedTotal = allocations.reduce((acc, a) => acc + a.amountCents, 0);
      if (allocatedTotal > amountCents) {
        throw Errors.validation({ allocations: 'validation.allocationsExceedAmount' });
      }

      // Plafond espèces
      let warning: string | undefined;
      if (data.method === 'CASH') {
        const check = await checkCashLimit(tdb, ctx.companyId, data.direction, date, amountCents);
        if (check.exceeded) {
          if (check.mode === 'BLOCK') throw new AppError('errors.cashLimitExceeded');
          warning = 'warnings.cashLimitExceeded';
        }
      }

      const payment = await tx.payment.create({
        data: {
          companyId: ctx.companyId,
          direction: data.direction,
          partnerId: partner.id,
          date,
          amountCents,
          method: data.method,
          reference: data.reference,
          bankAccountId: data.bankAccountId,
          notes: data.notes,
          createdById: ctx.userId,
        },
      });

      let instrumentId: string | null = null;
      if (data.method === 'CHEQUE' || data.method === 'EFFET') {
        const instrument = await tx.paymentInstrument.create({
          data: {
            companyId: ctx.companyId,
            paymentId: payment.id,
            type: data.method,
            direction: data.direction === 'INBOUND' ? 'RECEIVED' : 'ISSUED',
            number: data.instrumentNumber!,
            bankName: data.instrumentBank,
            dueDate: parseDateOnly(data.instrumentDueDate!),
            amountCents,
            status: 'DRAFT',
            events: {
              create: { companyId: ctx.companyId, toStatus: 'DRAFT', userId: ctx.userId, note: 'Création' },
            },
          },
        });
        instrumentId = instrument.id;
      }

      for (const a of allocations) {
        await tx.allocation.create({
          data: {
            companyId: ctx.companyId,
            paymentId: payment.id,
            documentId: a.documentId,
            amountCents: a.amountCents,
          },
        });
        await tx.document.update({
          where: { id: a.documentId },
          data: { paidCents: { increment: a.amountCents } },
        });
        await recomputeDocumentStatus(tdb, a.documentId);
      }

      await postPaymentEntry(
        tdb,
        ctx.companyId,
        {
          id: payment.id,
          direction: payment.direction,
          method: payment.method,
          amountCents,
          feesCents: 0,
          date: payment.date,
          reference: payment.reference,
        },
        partner.name,
        ctx.userId,
        instrumentId,
      );

      await writeAudit(tdb, ctx.companyId, {
        userId: ctx.userId,
        userEmail: ctx.userEmail,
        action: 'PAYMENT',
        entityType: 'Payment',
        entityId: payment.id,
        summary: `Paiement ${data.method} ${data.direction === 'INBOUND' ? 'reçu' : 'émis'} — ${partner.name}`,
        metadata: { amountCents, method: data.method, allocations, instrumentId, warning: warning ?? null },
      });
      if (instrumentId) {
        await writeAudit(tdb, ctx.companyId, {
          userId: ctx.userId,
          userEmail: ctx.userEmail,
          action: 'CREATE',
          entityType: 'PaymentInstrument',
          entityId: instrumentId,
          summary: `Création ${data.method === 'CHEQUE' ? 'chèque' : 'effet'} n° ${data.instrumentNumber} (brouillon)`,
        });
      }
      return { id: payment.id, warning };
    },
    { maxWait: 15000, timeout: 30000 },
  );
}

export async function listPayments(
  companyId: string,
  query: {
    direction?: 'INBOUND' | 'OUTBOUND' | '';
    method?: string;
    from?: string;
    to?: string;
    page?: number;
    partnerId?: string;
  } = {},
) {
  const db = forCompany(companyId);
  const page = Math.max(1, query.page ?? 1);
  const pageSize = 20;
  const where: Prisma.PaymentWhereInput = {};
  if (query.direction) where.direction = query.direction;
  if (query.method) where.method = query.method as Prisma.PaymentWhereInput['method'];
  if (query.partnerId) where.partnerId = query.partnerId;
  if (query.from || query.to) {
    where.date = {
      ...(query.from ? { gte: parseDateOnly(query.from) } : {}),
      ...(query.to ? { lte: parseDateOnly(query.to) } : {}),
    };
  }
  const [total, payments] = await Promise.all([
    db.payment.count({ where }),
    db.payment.findMany({
      where,
      include: {
        partner: { select: { name: true } },
        allocations: { include: { document: { select: { number: true, type: true } } } },
        instrument: { select: { id: true, type: true, number: true, status: true, dueDate: true } },
      },
      orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);
  return {
    items: payments.map((p) => {
      const allocated = p.allocations.reduce((acc, a) => acc + toCents(a.amountCents), 0);
      return {
        id: p.id,
        direction: p.direction,
        status: p.status,
        partnerId: p.partnerId,
        partnerName: p.partner.name,
        date: p.date,
        amountCents: toCents(p.amountCents),
        feesCents: toCents(p.feesCents),
        allocatedCents: allocated,
        unallocatedCents: toCents(p.amountCents) - allocated,
        method: p.method,
        reference: p.reference,
        allocations: p.allocations.map((a) => ({
          documentId: a.documentId,
          documentNumber: a.document.number,
          amountCents: toCents(a.amountCents),
        })),
        instrument: p.instrument
          ? {
              id: p.instrument.id,
              type: p.instrument.type,
              number: p.instrument.number,
              status: p.instrument.status,
              dueDate: p.instrument.dueDate,
            }
          : null,
      };
    }),
    total,
    page,
    pageSize,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
  };
}

/** Factures payables (solde > 0) pour un tiers et une direction donnés. */
export async function listPayableDocuments(
  companyId: string,
  partnerId: string,
  direction: 'INBOUND' | 'OUTBOUND',
) {
  const db = forCompany(companyId);
  const type = direction === 'INBOUND' ? 'INVOICE' : 'PURCHASE_INVOICE';
  const docs = await db.document.findMany({
    where: { partnerId, type, status: { in: ['VALIDATED', 'PARTIALLY_PAID'] } },
    orderBy: [{ issueDate: 'asc' }, { number: 'asc' }],
  });
  return docs
    .map((d) => ({
      id: d.id,
      number: d.number,
      issueDate: d.issueDate,
      dueDate: d.dueDate,
      totalTtcCents: toCents(d.totalTtcCents),
      withholdingCents: toCents(d.withholdingCents),
      paidCents: toCents(d.paidCents),
      creditedCents: toCents(d.creditedCents),
      balanceDueCents:
        toCents(d.totalTtcCents) -
        toCents(d.withholdingCents) -
        toCents(d.paidCents) -
        toCents(d.creditedCents),
    }))
    .filter((d) => d.balanceDueCents > 0);
}

// ---------------------------------------------------------------------------
// Retenue à la source : solde à payer et reversement
// ---------------------------------------------------------------------------

export async function getWithholdingPayableCents(companyId: string): Promise<number> {
  const db = forCompany(companyId);
  const rules = await getRules(db);
  const code = rule(rules, 'WITHHOLDING_PAYABLE');
  const lines = await db.journalLine.findMany({
    where: { accountCode: code },
    select: { debitCents: true, creditCents: true },
  });
  let balance = 0;
  for (const l of lines) balance += toCents(l.creditCents) - toCents(l.debitCents);
  return balance;
}

/** Reversement de la retenue à la source collectée (débit 4421 / crédit banque ou caisse). */
export async function remitWithholding(
  ctx: TenantContext,
  rawInput: unknown,
): Promise<{ id: string; entryNumber: string }> {
  if (!can(ctx.role, 'payments.write')) throw Errors.forbidden();
  const parsed = withholdingRemitSchema.safeParse(rawInput);
  if (!parsed.success) throw Errors.validation(zodFieldErrors(parsed.error));
  const data = parsed.data;
  const amountCents = parseAmountToCents(data.amount);
  if (amountCents <= 0) throw Errors.validation({ amount: 'validation.amountPositive' });
  const date = parseDateOnly(data.date);
  const db = forCompany(ctx.companyId);
  return db.$transaction(async (tx) => {
    const tdb = tx as unknown as TenantDb;
    await assertFiscalYearOpen(tdb, fiscalYearOf(date));
    const rules = await getRules(tdb);
    const payableCode = rule(rules, 'WITHHOLDING_PAYABLE');
    const lines = await tdb.journalLine.findMany({
      where: { accountCode: payableCode },
      select: { debitCents: true, creditCents: true },
    });
    let balance = 0;
    for (const l of lines) balance += toCents(l.creditCents) - toCents(l.debitCents);
    if (amountCents > balance) {
      throw Errors.validation({ amount: 'validation.withholdingExceedsBalance' });
    }
    const counterAccount = rule(rules, data.method === 'CASH' ? 'CASH' : 'BANK');
    const entry = await postEntry(tdb, ctx.companyId, {
      journalCode: data.method === 'CASH' ? 'CA' : 'BQ',
      date,
      label: `Reversement de la retenue à la source${data.reference ? ` — ${data.reference}` : ''}`,
      reference: data.reference,
      createdById: ctx.userId,
      lines: [
        {
          accountCode: payableCode,
          label: 'Reversement retenue à la source',
          debitCents: amountCents,
          creditCents: 0,
        },
        {
          accountCode: counterAccount,
          label: 'Reversement retenue à la source',
          debitCents: 0,
          creditCents: amountCents,
        },
      ],
    });
    await writeAudit(tdb, ctx.companyId, {
      userId: ctx.userId,
      userEmail: ctx.userEmail,
      action: 'PAYMENT',
      entityType: 'WithholdingRemittance',
      entityId: entry.id,
      summary: `Reversement de retenue à la source ${(amountCents / 100).toFixed(2)} MAD`,
      metadata: { amountCents, method: data.method, reference: data.reference, entryNumber: entry.number },
    });
    return { id: entry.id, entryNumber: entry.number };
  });
}

// ---------------------------------------------------------------------------
// Chèques et effets : workflow contrôlé et historisé
// ---------------------------------------------------------------------------

export const INSTRUMENT_TRANSITIONS: Record<InstrumentStatus, InstrumentStatus[]> = {
  DRAFT: ['PORTFOLIO', 'CANCELLED'],
  PORTFOLIO: ['DEPOSITED', 'UNPAID', 'CANCELLED'],
  DEPOSITED: ['COLLECTED', 'UNPAID'],
  COLLECTED: [],
  UNPAID: [],
  CANCELLED: [],
};

export async function transitionInstrument(ctx: TenantContext, rawInput: unknown) {
  if (!can(ctx.role, 'instruments.write')) throw Errors.forbidden();
  const parsed = instrumentTransitionSchema.safeParse(rawInput);
  if (!parsed.success) throw Errors.validation(zodFieldErrors(parsed.error));
  const data = parsed.data;
  const db = forCompany(ctx.companyId);
  return db.$transaction(
    async (tx) => {
      const tdb = tx as unknown as TenantDb;
      const instrument = await tx.paymentInstrument.findFirst({
        where: { id: data.instrumentId },
        include: { payment: { include: { partner: true } } },
      });
      if (!instrument) throw Errors.notFound();
      if (!INSTRUMENT_TRANSITIONS[instrument.status].includes(data.to)) {
        throw new AppError('errors.invalidInstrumentTransition');
      }
      const payment = instrument.payment;
      const label = `${instrument.type === 'CHEQUE' ? 'chèque' : 'effet'} n° ${instrument.number}`;
      let feesCents = 0;

      if (data.to === 'UNPAID') {
        feesCents = data.fees ? parseAmountToCents(data.fees) : 0;
        // Réouverture des factures : on retire les affectations du paiement (historique conservé)
        const allocations = await tx.allocation.findMany({ where: { paymentId: payment.id } });
        for (const a of allocations) {
          await tx.document.update({
            where: { id: a.documentId },
            data: { paidCents: { decrement: a.amountCents } },
          });
          await recomputeDocumentStatus(tdb, a.documentId);
        }
        await tx.payment.update({ where: { id: payment.id }, data: { status: 'FAILED', feesCents } });
        await postInstrumentReversal(tdb, ctx.companyId, {
          payment: {
            id: payment.id,
            direction: payment.direction,
            method: payment.method,
            amountCents: toCents(payment.amountCents),
            feesCents: 0,
            date: payment.date,
            reference: payment.reference,
          },
          instrumentId: instrument.id,
          instrumentLabel: label,
          userId: ctx.userId,
          reason: 'Impayé',
          feesCents,
        });
      } else if (data.to === 'COLLECTED') {
        await tx.payment.update({
          where: { id: payment.id },
          data: { ...(data.bankAccountId ? { bankAccountId: data.bankAccountId } : {}) },
        });
        await postInstrumentCollected(tdb, ctx.companyId, {
          payment: {
            id: payment.id,
            direction: payment.direction,
            method: payment.method,
            amountCents: toCents(payment.amountCents),
            feesCents: 0,
            date: payment.date,
            reference: payment.reference,
          },
          instrumentId: instrument.id,
          instrumentLabel: label,
          userId: ctx.userId,
        });
      } else if (data.to === 'CANCELLED') {
        const allocations = await tx.allocation.findMany({ where: { paymentId: payment.id } });
        for (const a of allocations) {
          await tx.document.update({
            where: { id: a.documentId },
            data: { paidCents: { decrement: a.amountCents } },
          });
          await recomputeDocumentStatus(tdb, a.documentId);
        }
        await tx.payment.update({ where: { id: payment.id }, data: { status: 'FAILED', feesCents: 0 } });
        await postInstrumentReversal(tdb, ctx.companyId, {
          payment: {
            id: payment.id,
            direction: payment.direction,
            method: payment.method,
            amountCents: toCents(payment.amountCents),
            feesCents: 0,
            date: payment.date,
            reference: payment.reference,
          },
          instrumentId: instrument.id,
          instrumentLabel: label,
          userId: ctx.userId,
          reason: 'Annulation',
          feesCents: 0,
        });
      } else if (data.to === 'DEPOSITED' && data.bankAccountId) {
        await tx.payment.update({ where: { id: payment.id }, data: { bankAccountId: data.bankAccountId } });
      }

      await tx.paymentInstrument.update({ where: { id: instrument.id }, data: { status: data.to } });
      await tx.instrumentEvent.create({
        data: {
          companyId: ctx.companyId,
          instrumentId: instrument.id,
          fromStatus: instrument.status,
          toStatus: data.to,
          note: data.note ?? (feesCents > 0 ? `Frais: ${(feesCents / 100).toFixed(2)} MAD` : null),
          userId: ctx.userId,
        },
      });
      await writeAudit(tdb, ctx.companyId, {
        userId: ctx.userId,
        userEmail: ctx.userEmail,
        action: 'TRANSITION',
        entityType: 'PaymentInstrument',
        entityId: instrument.id,
        summary: `${label} : ${instrument.status} → ${data.to}`,
        metadata: { feesCents, note: data.note ?? null },
      });
      return { status: data.to };
    },
    { maxWait: 15000, timeout: 30000 },
  );
}

export async function listInstruments(
  companyId: string,
  query: {
    status?: InstrumentStatus | '';
    type?: 'CHEQUE' | 'EFFET' | '';
    direction?: 'RECEIVED' | 'ISSUED' | '';
  } = {},
) {
  const db = forCompany(companyId);
  const where: Prisma.PaymentInstrumentWhereInput = {};
  if (query.status) where.status = query.status;
  if (query.type) where.type = query.type;
  if (query.direction) where.direction = query.direction;
  const instruments = await db.paymentInstrument.findMany({
    where,
    include: {
      payment: { include: { partner: { select: { name: true } } } },
      events: { orderBy: { createdAt: 'asc' } },
    },
    orderBy: [{ dueDate: 'asc' }, { createdAt: 'asc' }],
  });
  return instruments.map((i) => ({
    id: i.id,
    paymentId: i.paymentId,
    type: i.type,
    direction: i.direction,
    number: i.number,
    bankName: i.bankName,
    dueDate: i.dueDate,
    amountCents: toCents(i.amountCents),
    status: i.status,
    partnerName: i.payment.partner.name,
    paymentStatus: i.payment.status,
    feesCents: toCents(i.payment.feesCents),
    createdAt: i.createdAt,
    events: i.events.map((e) => ({
      id: e.id,
      fromStatus: e.fromStatus,
      toStatus: e.toStatus,
      note: e.note,
      createdAt: e.createdAt,
    })),
  }));
}

export async function getInstrumentHistory(companyId: string, instrumentId: string) {
  const db = forCompany(companyId);
  const instrument = await db.paymentInstrument.findFirst({
    where: { id: instrumentId },
    include: { events: { orderBy: { createdAt: 'asc' } }, payment: true },
  });
  if (!instrument) throw Errors.notFound();
  return instrument;
}

/** Échéancier : factures clients ouvertes + chèques/effets en cours. */
export async function listDueItems(companyId: string, asOf: Date = todayDateOnly()) {
  const db = forCompany(companyId);
  const [invoices, instruments] = await Promise.all([
    db.document.findMany({
      where: { type: 'INVOICE', status: { in: ['VALIDATED', 'PARTIALLY_PAID'] } },
      include: { partner: { select: { name: true } } },
      orderBy: { dueDate: 'asc' },
    }),
    db.paymentInstrument.findMany({
      where: { status: { in: ['DRAFT', 'PORTFOLIO', 'DEPOSITED'] } },
      include: { payment: { include: { partner: { select: { name: true } } } } },
      orderBy: { dueDate: 'asc' },
    }),
  ]);
  const invoiceItems = invoices
    .map((d) => {
      const balance = toCents(d.totalTtcCents) - toCents(d.paidCents) - toCents(d.creditedCents);
      const due = d.dueDate ?? d.issueDate;
      const days = Math.round((due.getTime() - asOf.getTime()) / 86_400_000);
      return {
        kind: 'INVOICE' as const,
        id: d.id,
        label: d.number ?? '',
        partnerName: d.partner.name,
        dueDate: due,
        amountCents: balance,
        daysUntilDue: days,
        status: d.status,
        href: `/documents/${d.id}`,
      };
    })
    .filter((i) => i.amountCents > 0 && i.status !== 'PAID');
  const instrumentItems = instruments.map((i) => {
    const days = Math.round((i.dueDate.getTime() - asOf.getTime()) / 86_400_000);
    return {
      kind: 'INSTRUMENT' as const,
      id: i.id,
      label: `${i.type === 'CHEQUE' ? 'Chèque' : 'Effet'} n° ${i.number}`,
      partnerName: i.payment.partner.name,
      dueDate: i.dueDate,
      amountCents: toCents(i.amountCents),
      daysUntilDue: days,
      status: i.status,
      href: '/instruments',
    };
  });
  return [...invoiceItems, ...instrumentItems].sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime());
}

// ---------------------------------------------------------------------------
// Rappels automatiques (tâche planifiée)
// ---------------------------------------------------------------------------

export interface ReminderResult {
  companyId: string;
  notifications: number;
  emails: number;
  skipped: number;
}

async function notifyUsers(
  db: TenantDb,
  companyId: string,
  dedupeBase: string,
  recipients: { userId: string; email: string }[],
  payload: { type: 'INVOICE_DUE' | 'INSTRUMENT_DUE'; title: string; body: string; link: string },
  result: ReminderResult,
): Promise<void> {
  for (const r of recipients) {
    const dedupeKey = `${dedupeBase}:${r.userId}`;
    const existing = await db.notification.findFirst({ where: { dedupeKey } });
    if (existing) {
      result.skipped++;
      continue;
    }
    await db.notification.create({
      data: {
        companyId,
        userId: r.userId,
        type: payload.type,
        dedupeKey,
        title: payload.title,
        body: payload.body,
        link: payload.link,
      },
    });
    result.notifications++;
    const sent = await sendMail({
      to: r.email,
      subject: `[MaCompta] ${payload.title}`,
      text: `${payload.body}\n\n${appUrl(payload.link)}`,
    });
    if (sent) result.emails++;
  }
}

/** Génère les rappels d'échéances proches pour une société (idempotent grâce à dedupeKey). */
export async function runRemindersForCompany(
  companyId: string,
  now: Date = todayDateOnly(),
): Promise<ReminderResult> {
  const db = forCompany(companyId);
  const company = await prisma.company.findUniqueOrThrow({ where: { id: companyId } });
  const result: ReminderResult = { companyId, notifications: 0, emails: 0, skipped: 0 };
  const memberships = await db.membership.findMany({
    where: { role: { in: ['OWNER', 'ADMIN', 'ACCOUNTANT'] } },
    include: { user: { select: { id: true, email: true } } },
  });
  const recipients = memberships.map((m) => ({ userId: m.user.id, email: m.user.email }));
  if (recipients.length === 0) return result;
  const horizon = addDays(now, company.reminderDaysBefore);

  const invoices = await db.document.findMany({
    where: {
      type: 'INVOICE',
      status: { in: ['VALIDATED', 'PARTIALLY_PAID'] },
      dueDate: { lte: horizon, not: null },
    },
    include: { partner: { select: { name: true } } },
  });
  for (const inv of invoices) {
    const balance = toCents(inv.totalTtcCents) - toCents(inv.paidCents) - toCents(inv.creditedCents);
    if (balance <= 0 || !inv.dueDate) continue;
    const overdue = inv.dueDate.getTime() < now.getTime();
    const base = overdue ? `invoice-overdue:${inv.id}` : `invoice-due:${inv.id}`;
    await notifyUsers(
      db,
      companyId,
      base,
      recipients,
      {
        type: 'INVOICE_DUE',
        title: overdue ? `Facture ${inv.number} en retard` : `Facture ${inv.number} à échoir`,
        body: `${inv.partner.name} — échéance ${formatDateOnly(inv.dueDate)} — solde ${(balance / 100).toFixed(2)} MAD`,
        link: `/documents/${inv.id}`,
      },
      result,
    );
  }

  const instruments = await db.paymentInstrument.findMany({
    where: { status: { in: ['DRAFT', 'PORTFOLIO', 'DEPOSITED'] }, dueDate: { lte: horizon } },
    include: { payment: { include: { partner: { select: { name: true } } } } },
  });
  for (const ins of instruments) {
    const overdue = ins.dueDate.getTime() < now.getTime();
    await notifyUsers(
      db,
      companyId,
      `instrument-due:${ins.id}`,
      recipients,
      {
        type: 'INSTRUMENT_DUE',
        title: overdue
          ? `${ins.type === 'CHEQUE' ? 'Chèque' : 'Effet'} n° ${ins.number} échu`
          : `${ins.type === 'CHEQUE' ? 'Chèque' : 'Effet'} n° ${ins.number} à échoir`,
        body: `${ins.payment.partner.name} — échéance ${formatDateOnly(ins.dueDate)} — ${(toCents(ins.amountCents) / 100).toFixed(2)} MAD (statut ${ins.status})`,
        link: `/instruments`,
      },
      result,
    );
  }
  return result;
}

/** Tâche planifiée globale : parcourt toutes les sociétés. */
export async function runAllReminders(now: Date = todayDateOnly()): Promise<ReminderResult[]> {
  const companies = await prisma.company.findMany({ select: { id: true } });
  const results: ReminderResult[] = [];
  for (const c of companies) results.push(await runRemindersForCompany(c.id, now));
  return results;
}

export { endOfMonth };
