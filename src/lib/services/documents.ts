import type { DocumentStatus, DocumentType, Prisma, TaxCategory, TaxKind } from '@prisma/client';
import { forCompany, type TenantDb } from '@/lib/tenant';
import { prisma } from '@/lib/db';
import { Errors, AppError } from '@/lib/errors';
import type { TenantContext } from '@/lib/authz';
import { can } from '@/lib/rbac';
import { writeAudit } from '@/lib/audit';
import {
  computeDocumentTotals,
  computeLineAmounts,
  computeWithholdingCents,
  percentToBps,
  parseQuantityToMilli,
  parseAmountToCents,
  toCents,
  formatQuantityFromMilli,
  centsToDecimalString,
} from '@/lib/money';
import { addDays, fiscalYearOf, formatDateOnly, parseDateOnly, todayDateOnly } from '@/lib/dates';
import { DEFAULT_PREFIXES } from '@/lib/defaults';
import { assertFiscalYearOpen } from '@/lib/fiscal';
import { documentInputSchema, zodFieldErrors, type DocumentInput } from '@/lib/validation/schemas';
import { parseSchema } from '@/lib/validation/parse';
import { postDocumentEntry } from '@/lib/services/accounting';

export const SALES_TYPES: DocumentType[] = ['QUOTE', 'INVOICE', 'CREDIT_NOTE'];
export const PURCHASE_TYPES: DocumentType[] = ['PURCHASE_ORDER', 'PURCHASE_INVOICE'];
export const ALL_DOCUMENT_TYPES: DocumentType[] = [
  'QUOTE',
  'INVOICE',
  'CREDIT_NOTE',
  'PURCHASE_ORDER',
  'PURCHASE_INVOICE',
];

function expectedPartnerType(type: DocumentType): 'CLIENT' | 'SUPPLIER' {
  return SALES_TYPES.includes(type) ? 'CLIENT' : 'SUPPLIER';
}
function expectedTaxKind(type: DocumentType): TaxKind {
  return SALES_TYPES.includes(type) ? 'COLLECTED' : 'DEDUCTIBLE';
}

export interface BuiltLine {
  companyId: string;
  position: number;
  description: string;
  unit: string;
  quantity: Prisma.Decimal;
  priceHtCents: number;
  discountBps: number;
  taxId: string;
  taxName: string;
  taxRateBps: number;
  taxCategory: TaxCategory;
  taxKind: TaxKind;
  rubriqueCode: string;
  isAsset: boolean;
  lineGrossCents: number;
  lineDiscountCents: number;
  lineSubtotalCents: number;
  lineTaxCents: number;
  lineTotalCents: number;
}

async function loadCompany(companyId: string) {
  return prisma.company.findUniqueOrThrow({ where: { id: companyId } });
}

function computeWithholdingFor(
  company: {
    withholdingEnabled: boolean;
    withholdingRateBps: number;
    withholdingThresholdCents: bigint | number;
  },
  type: DocumentType,
  totalHtCents: number,
): number {
  if (type !== 'PURCHASE_INVOICE' || !company.withholdingEnabled) return 0;
  return computeWithholdingCents(
    totalHtCents,
    company.withholdingRateBps,
    Number(company.withholdingThresholdCents),
  );
}

async function buildLines(
  db: TenantDb,
  companyId: string,
  type: DocumentType,
  lines: DocumentInput['lines'],
): Promise<{ lines: BuiltLine[]; totals: ReturnType<typeof computeDocumentTotals> }> {
  const taxes = await db.tax.findMany();
  const taxMap = new Map(taxes.map((t) => [t.id, t]));
  const expectedKind = expectedTaxKind(type);
  const built: BuiltLine[] = [];
  const fieldErrors: Record<string, string> = {};
  lines.forEach((line, index) => {
    const tax = taxMap.get(line.taxId);
    if (!tax) {
      fieldErrors[`lines.${index}.taxId`] = 'validation.taxUnknown';
      return;
    }
    if (tax.kind !== expectedKind) {
      fieldErrors[`lines.${index}.taxId`] = 'validation.taxKindMismatch';
      return;
    }
    if (!tax.isActive) {
      fieldErrors[`lines.${index}.taxId`] = 'validation.taxInactive';
      return;
    }
    try {
      const quantityMilli = parseQuantityToMilli(line.quantity);
      const priceHtCents = parseAmountToCents(line.priceHt);
      const discountBps = line.discount ? percentToBps(line.discount) : 0;
      const amounts = computeLineAmounts({
        priceHtCents,
        quantityMilli,
        discountBps,
        taxRateBps: tax.rateBps,
        taxCategory: tax.category as TaxCategory,
      });
      built.push({
        companyId,
        position: index,
        description: line.description,
        unit: line.unit,
        quantity: formatQuantityFromMilli(quantityMilli) as unknown as Prisma.Decimal,
        priceHtCents,
        discountBps,
        taxId: tax.id,
        taxName: tax.name,
        taxRateBps: tax.rateBps,
        taxCategory: tax.category,
        taxKind: tax.kind,
        rubriqueCode: tax.rubriqueCode,
        isAsset: type === 'PURCHASE_INVOICE' ? Boolean(line.isAsset) : false,
        ...amounts,
      });
    } catch {
      fieldErrors[`lines.${index}.priceHt`] = 'validation.amountFormat';
    }
  });
  if (Object.keys(fieldErrors).length > 0) throw Errors.validation(fieldErrors);
  const computed = built.map((l) => ({
    ...l,
    taxCategory: l.taxCategory as DocumentInputLineCategory,
  }));
  const totals = computeDocumentTotals(
    computed.map((l) => ({
      taxName: l.taxName,
      taxRateBps: l.taxRateBps,
      taxCategory: l.taxCategory,
      taxKind: l.taxKind,
      rubriqueCode: l.rubriqueCode,
      isAsset: l.isAsset,
      lineGrossCents: l.lineGrossCents,
      lineDiscountCents: l.lineDiscountCents,
      lineSubtotalCents: l.lineSubtotalCents,
      lineTaxCents: l.lineTaxCents,
      lineTotalCents: l.lineTotalCents,
    })),
  );
  return { lines: built, totals };
}

type DocumentInputLineCategory = Parameters<typeof computeLineAmounts>[0]['taxCategory'];

async function resolveDueDate(
  db: TenantDb,
  companyId: string,
  type: DocumentType,
  issueDate: string,
  dueDate: string | null,
  partnerTermsDays: number | null,
): Promise<Date | null> {
  if (dueDate) return parseDateOnly(dueDate);
  if (type === 'INVOICE' || type === 'PURCHASE_INVOICE') {
    const company = await loadCompany(companyId);
    const days = partnerTermsDays ?? company.paymentTermsDays;
    return addDays(parseDateOnly(issueDate), days);
  }
  return null;
}

async function validateRelations(
  db: TenantDb,
  type: DocumentType,
  partnerId: string,
  originalInvoiceId: string | null,
) {
  const partner = await db.partner.findFirst({ where: { id: partnerId } });
  if (!partner) throw Errors.validation({ partnerId: 'validation.partnerUnknown' });
  if (partner.type !== expectedPartnerType(type)) {
    throw Errors.validation({ partnerId: 'validation.partnerTypeMismatch' });
  }
  if (!partner.isActive) throw Errors.validation({ partnerId: 'validation.partnerInactive' });
  let originalInvoice: {
    id: string;
    partnerId: string;
    totalTtcCents: bigint;
    creditedCents: bigint;
    status: DocumentStatus;
    number: string | null;
  } | null = null;
  if (type === 'CREDIT_NOTE') {
    if (!originalInvoiceId)
      throw Errors.validation({ originalInvoiceId: 'validation.originalInvoiceRequired' });
    originalInvoice = await db.document.findFirst({
      where: { id: originalInvoiceId, type: 'INVOICE' },
      select: {
        id: true,
        partnerId: true,
        totalTtcCents: true,
        creditedCents: true,
        status: true,
        number: true,
      },
    });
    if (!originalInvoice) throw Errors.validation({ originalInvoiceId: 'validation.originalInvoiceUnknown' });
    if (!['VALIDATED', 'PARTIALLY_PAID', 'PAID'].includes(originalInvoice.status)) {
      throw Errors.validation({ originalInvoiceId: 'validation.originalInvoiceNotValidated' });
    }
    if (originalInvoice.partnerId !== partnerId) {
      throw Errors.validation({ partnerId: 'validation.creditNotePartnerMismatch' });
    }
  }
  return { partner, originalInvoice };
}

export async function createDocument(ctx: TenantContext, rawInput: unknown): Promise<{ id: string }> {
  if (!can(ctx.role, 'documents.write')) throw Errors.forbidden();
  const data = parseSchema(documentInputSchema, rawInput) as DocumentInput;
  const db = forCompany(ctx.companyId);
  const { partner, originalInvoice } = await validateRelations(
    db,
    data.type,
    data.partnerId,
    data.originalInvoiceId,
  );
  const { lines, totals } = await buildLines(db, ctx.companyId, data.type, data.lines);
  const issueDate = parseDateOnly(data.issueDate);
  const fiscalYear = fiscalYearOf(issueDate);
  await assertFiscalYearOpen(db, fiscalYear);
  const company = await loadCompany(ctx.companyId);
  const withholdingCents = computeWithholdingFor(company, data.type, totals.totalHtCents);
  const dueDate = await resolveDueDate(
    db,
    ctx.companyId,
    data.type,
    data.issueDate,
    data.dueDate,
    partner.paymentTermsDays,
  );
  const doc = await db.document.create({
    data: {
      companyId: ctx.companyId,
      type: data.type,
      status: 'DRAFT',
      fiscalYear,
      issueDate,
      dueDate,
      partnerId: partner.id,
      notes: data.notes,
      paymentTerms: data.paymentTerms,
      latePenaltyNote: data.latePenaltyNote,
      originalInvoiceId: originalInvoice?.id ?? null,
      subtotalHtCents: totals.subtotalHtCents,
      discountCents: totals.discountCents,
      totalHtCents: totals.totalHtCents,
      totalVatCents: totals.totalVatCents,
      totalTtcCents: totals.totalTtcCents,
      withholdingCents,
      createdById: ctx.userId,
      lines: {
        create: lines.map((l) => ({
          companyId: ctx.companyId,
          position: l.position,
          description: l.description,
          unit: l.unit,
          quantity: l.quantity,
          priceHtCents: l.priceHtCents,
          discountBps: l.discountBps,
          taxId: l.taxId,
          taxName: l.taxName,
          taxRateBps: l.taxRateBps,
          taxCategory: l.taxCategory,
          taxKind: l.taxKind,
          rubriqueCode: l.rubriqueCode,
          isAsset: l.isAsset,
          lineGrossCents: l.lineGrossCents,
          lineDiscountCents: l.lineDiscountCents,
          lineSubtotalCents: l.lineSubtotalCents,
          lineTaxCents: l.lineTaxCents,
          lineTotalCents: l.lineTotalCents,
        })),
      },
    },
  });
  await writeAudit(db, ctx.companyId, {
    userId: ctx.userId,
    userEmail: ctx.userEmail,
    action: 'CREATE',
    entityType: 'Document',
    entityId: doc.id,
    summary: `Création brouillon ${data.type} — ${partner.name} (${centsToDecimalString(totals.totalTtcCents)} MAD)`,
  });
  return { id: doc.id };
}

export async function updateDocument(ctx: TenantContext, id: string, rawInput: unknown): Promise<void> {
  if (!can(ctx.role, 'documents.write')) throw Errors.forbidden();
  const data = parseSchema(documentInputSchema, rawInput) as DocumentInput;
  const db = forCompany(ctx.companyId);
  await db.$transaction(async (tx) => {
    const existing = await tx.document.findFirst({ where: { id } });
    if (!existing) throw Errors.notFound();
    if (existing.status !== 'DRAFT') throw new AppError('errors.documentNotDraft');
    if (existing.type !== data.type) throw new AppError('errors.documentTypeImmutable');
    const tdb = tx as unknown as TenantDb;
    const { partner, originalInvoice } = await validateRelations(
      tdb,
      data.type,
      data.partnerId,
      data.originalInvoiceId ?? existing.originalInvoiceId,
    );
    const { lines, totals } = await buildLines(tdb, ctx.companyId, data.type, data.lines);
    const issueDate = parseDateOnly(data.issueDate);
    const fiscalYear = fiscalYearOf(issueDate);
    await assertFiscalYearOpen(tdb, fiscalYear);
    const company = await tx.company.findUniqueOrThrow({ where: { id: ctx.companyId } });
    const withholdingCents = computeWithholdingFor(company, data.type, totals.totalHtCents);
    const dueDate = await resolveDueDate(
      tdb,
      ctx.companyId,
      data.type,
      data.issueDate,
      data.dueDate,
      partner.paymentTermsDays,
    );
    await tx.documentLine.deleteMany({ where: { documentId: id } });
    await tx.document.update({
      where: { id },
      data: {
        fiscalYear,
        issueDate,
        dueDate,
        partnerId: partner.id,
        notes: data.notes,
        paymentTerms: data.paymentTerms,
        latePenaltyNote: data.latePenaltyNote,
        originalInvoiceId: originalInvoice?.id ?? null,
        subtotalHtCents: totals.subtotalHtCents,
        discountCents: totals.discountCents,
        totalHtCents: totals.totalHtCents,
        totalVatCents: totals.totalVatCents,
        totalTtcCents: totals.totalTtcCents,
        withholdingCents,
        lines: {
          create: lines.map((l) => ({
            companyId: ctx.companyId,
            position: l.position,
            description: l.description,
            unit: l.unit,
            quantity: l.quantity,
            priceHtCents: l.priceHtCents,
            discountBps: l.discountBps,
            taxId: l.taxId,
            taxName: l.taxName,
            taxRateBps: l.taxRateBps,
            taxCategory: l.taxCategory,
            taxKind: l.taxKind,
            rubriqueCode: l.rubriqueCode,
            isAsset: l.isAsset,
            lineGrossCents: l.lineGrossCents,
            lineDiscountCents: l.lineDiscountCents,
            lineSubtotalCents: l.lineSubtotalCents,
            lineTaxCents: l.lineTaxCents,
            lineTotalCents: l.lineTotalCents,
          })),
        },
      },
    });
    const auditDb = db;
    await writeAudit(auditDb, ctx.companyId, {
      userId: ctx.userId,
      userEmail: ctx.userEmail,
      action: 'UPDATE',
      entityType: 'Document',
      entityId: id,
      summary: `Modification brouillon ${data.type} — ${partner.name} (${centsToDecimalString(totals.totalTtcCents)} MAD)`,
    });
  });
}

export async function deleteDocument(ctx: TenantContext, id: string): Promise<void> {
  if (!can(ctx.role, 'documents.write')) throw Errors.forbidden();
  const db = forCompany(ctx.companyId);
  const existing = await db.document.findFirst({ where: { id } });
  if (!existing) throw Errors.notFound();
  if (existing.status !== 'DRAFT') throw new AppError('errors.documentNotDraft');
  await db.document.delete({ where: { id } });
  await writeAudit(db, ctx.companyId, {
    userId: ctx.userId,
    userEmail: ctx.userEmail,
    action: 'DELETE',
    entityType: 'Document',
    entityId: id,
    summary: `Suppression brouillon ${existing.type}`,
  });
}

export function computeInvoiceStatus(
  totalTtcCents: number,
  paidCents: number,
  creditedCents: number,
  current: DocumentStatus,
): DocumentStatus {
  if (current === 'DRAFT' || current === 'CANCELLED') return current;
  const balance = totalTtcCents - paidCents - creditedCents;
  if (balance <= 0) return 'PAID';
  if (paidCents + creditedCents > 0) return 'PARTIALLY_PAID';
  return 'VALIDATED';
}

/** Recalcule et persiste le statut d'une facture après paiement/avoir. */
export async function recomputeDocumentStatus(db: TenantDb, documentId: string): Promise<DocumentStatus> {
  const doc = await db.document.findFirst({ where: { id: documentId } });
  if (!doc) throw Errors.notFound();
  const next = computeInvoiceStatus(
    toCents(doc.totalTtcCents) - toCents(doc.withholdingCents),
    toCents(doc.paidCents),
    toCents(doc.creditedCents),
    doc.status,
  );
  if (next !== doc.status) {
    await db.document.update({ where: { id: documentId }, data: { status: next } });
  }
  return next;
}

/** Valide un document : numérotation transactionnelle, immuabilité, comptabilisation, e-facturation. */
export async function validateDocument(
  ctx: TenantContext,
  id: string,
): Promise<{ id: string; number: string }> {
  if (!can(ctx.role, 'documents.write')) throw Errors.forbidden();
  const db = forCompany(ctx.companyId);
  return db.$transaction(
    async (tx) => {
      const tdb = tx as unknown as TenantDb;
      const doc = await tx.document.findFirst({
        where: { id },
        include: { lines: { orderBy: { position: 'asc' } }, partner: true, originalInvoice: true },
      });
      if (!doc) throw Errors.notFound();
      if (doc.status !== 'DRAFT') throw new AppError('errors.documentNotDraft');
      await assertFiscalYearOpen(tdb, doc.fiscalYear);
      if (!doc.partner || doc.partner.type !== expectedPartnerType(doc.type)) {
        throw new AppError('errors.partnerTypeMismatch');
      }
      const company = await loadCompany(ctx.companyId);
      const withholdingCents = computeWithholdingFor(company, doc.type, toCents(doc.totalHtCents));
      if (doc.type === 'INVOICE' && company.requireClientIce && !doc.partner.ice) {
        throw new AppError('errors.clientIceRequired');
      }
      if (doc.type === 'CREDIT_NOTE' && doc.originalInvoice) {
        const orig = doc.originalInvoice;
        if (!['VALIDATED', 'PARTIALLY_PAID', 'PAID'].includes(orig.status)) {
          throw new AppError('errors.originalInvoiceNotValidated');
        }
        const remaining = toCents(orig.totalTtcCents) - toCents(orig.creditedCents);
        if (toCents(doc.totalTtcCents) > remaining) throw new AppError('errors.creditNoteExceeds');
      }
      // Numérotation atomique : l'upsert + incrément verrouille la ligne de séquence jusqu'au commit.
      const seq = await tx.sequence.upsert({
        where: {
          companyId_type_fiscalYear: { companyId: ctx.companyId, type: doc.type, fiscalYear: doc.fiscalYear },
        },
        create: {
          companyId: ctx.companyId,
          type: doc.type,
          fiscalYear: doc.fiscalYear,
          prefix: DEFAULT_PREFIXES[doc.type],
          nextValue: 2,
          padding: 4,
        },
        update: { nextValue: { increment: 1 } },
      });
      const n = seq.nextValue - 1;
      const number = `${seq.prefix}/${doc.fiscalYear}/${String(n).padStart(seq.padding, '0')}`;
      const now = new Date();
      await tx.document.update({
        where: { id },
        data: { status: 'VALIDATED', number, validatedAt: now, validatedById: ctx.userId, withholdingCents },
      });

      if (doc.type === 'CREDIT_NOTE' && doc.originalInvoice) {
        const orig = doc.originalInvoice;
        const credited = toCents(orig.creditedCents) + toCents(doc.totalTtcCents);
        const status = computeInvoiceStatus(
          toCents(orig.totalTtcCents),
          toCents(orig.paidCents),
          credited,
          orig.status,
        );
        await tx.document.update({ where: { id: orig.id }, data: { creditedCents: credited, status } });
      }

      await postDocumentEntry(
        tdb,
        ctx.companyId,
        {
          id: doc.id,
          type: doc.type,
          number,
          issueDate: doc.issueDate,
          totalHtCents: toCents(doc.totalHtCents),
          totalVatCents: toCents(doc.totalVatCents),
          totalTtcCents: toCents(doc.totalTtcCents),
          withholdingCents,
          originalInvoiceNumber: doc.originalInvoice?.number ?? null,
        },
        doc.lines.map((l) => ({
          taxName: l.taxName,
          taxRateBps: l.taxRateBps,
          taxCategory: l.taxCategory,
          taxKind: l.taxKind,
          rubriqueCode: l.rubriqueCode,
          isAsset: l.isAsset,
          lineSubtotalCents: toCents(l.lineSubtotalCents),
          lineTaxCents: toCents(l.lineTaxCents),
        })),
        doc.partner.name,
        ctx.userId,
      );

      // Mise en file de facturation électronique (idempotente)
      if (doc.type === 'INVOICE' && company.einvoiceEnabled) {
        const idempotencyKey = `${ctx.companyId}:${doc.id}:${company.einvoiceEnv}`;
        await tx.eInvoiceLog.upsert({
          where: { documentId_environment: { documentId: doc.id, environment: company.einvoiceEnv } },
          create: {
            companyId: ctx.companyId,
            documentId: doc.id,
            provider: 'mock',
            environment: company.einvoiceEnv,
            status: 'PENDING',
            maxAttempts: company.einvoiceMaxAttempts,
            nextAttemptAt: now,
            idempotencyKey,
          },
          update: {},
        });
      }

      await writeAudit(tdb, ctx.companyId, {
        userId: ctx.userId,
        userEmail: ctx.userEmail,
        action: 'VALIDATE',
        entityType: 'Document',
        entityId: doc.id,
        summary: `Validation ${doc.type} ${number} — ${doc.partner.name}`,
        metadata: {
          type: doc.type,
          number,
          partnerId: doc.partnerId,
          totalTtcCents: toCents(doc.totalTtcCents),
          totalVatCents: toCents(doc.totalVatCents),
          withholdingCents,
        },
      });
      return { id: doc.id, number };
    },
    { maxWait: 15000, timeout: 30000 },
  );
}

export async function cancelDocument(ctx: TenantContext, id: string): Promise<void> {
  if (!can(ctx.role, 'documents.write')) throw Errors.forbidden();
  const db = forCompany(ctx.companyId);
  const doc = await db.document.findFirst({ where: { id } });
  if (!doc) throw Errors.notFound();
  if (doc.type !== 'QUOTE' && doc.type !== 'PURCHASE_ORDER') {
    throw new AppError('errors.cancelRequiresCreditNote');
  }
  if (doc.status !== 'VALIDATED') throw new AppError('errors.documentNotValidated');
  if (doc.type === 'QUOTE') {
    const converted = await db.document.count({ where: { sourceQuoteId: id } });
    if (converted > 0) throw new AppError('errors.quoteAlreadyConverted');
  }
  await db.document.update({ where: { id }, data: { status: 'CANCELLED', cancelledAt: new Date() } });
  await writeAudit(db, ctx.companyId, {
    userId: ctx.userId,
    userEmail: ctx.userEmail,
    action: 'CANCEL',
    entityType: 'Document',
    entityId: id,
    summary: `Annulation ${doc.type} ${doc.number ?? ''}`.trim(),
  });
}

export async function convertQuoteToInvoice(ctx: TenantContext, quoteId: string): Promise<{ id: string }> {
  if (!can(ctx.role, 'documents.write')) throw Errors.forbidden();
  const db = forCompany(ctx.companyId);
  return db.$transaction(async (tx) => {
    const tdb = tx as unknown as TenantDb;
    const quote = await tx.document.findFirst({
      where: { id: quoteId, type: 'QUOTE' },
      include: { lines: { orderBy: { position: 'asc' } }, partner: true },
    });
    if (!quote) throw Errors.notFound();
    if (quote.status !== 'VALIDATED') throw new AppError('errors.quoteNotValidated');
    const existing = await tx.document.findFirst({ where: { sourceQuoteId: quoteId }, select: { id: true } });
    if (existing) throw new AppError('errors.quoteAlreadyConverted');
    const company = await loadCompany(ctx.companyId);
    const issueDate = todayDateOnly();
    await assertFiscalYearOpen(tdb, fiscalYearOf(issueDate));
    const days = quote.partner.paymentTermsDays ?? company.paymentTermsDays;
    const invoice = await tx.document.create({
      data: {
        companyId: ctx.companyId,
        type: 'INVOICE',
        status: 'DRAFT',
        fiscalYear: fiscalYearOf(issueDate),
        issueDate,
        dueDate: addDays(issueDate, days),
        partnerId: quote.partnerId,
        notes: quote.notes,
        paymentTerms: quote.paymentTerms,
        latePenaltyNote: quote.latePenaltyNote,
        sourceQuoteId: quote.id,
        subtotalHtCents: quote.subtotalHtCents,
        discountCents: quote.discountCents,
        totalHtCents: quote.totalHtCents,
        totalVatCents: quote.totalVatCents,
        totalTtcCents: quote.totalTtcCents,
        createdById: ctx.userId,
        lines: {
          create: quote.lines.map((l) => ({
            companyId: ctx.companyId,
            position: l.position,
            description: l.description,
            unit: l.unit,
            quantity: l.quantity,
            priceHtCents: l.priceHtCents,
            discountBps: l.discountBps,
            taxId: l.taxId,
            taxName: l.taxName,
            taxRateBps: l.taxRateBps,
            taxCategory: l.taxCategory,
            taxKind: l.taxKind,
            rubriqueCode: l.rubriqueCode,
            isAsset: false,
            lineGrossCents: l.lineGrossCents,
            lineDiscountCents: l.lineDiscountCents,
            lineSubtotalCents: l.lineSubtotalCents,
            lineTaxCents: l.lineTaxCents,
            lineTotalCents: l.lineTotalCents,
          })),
        },
      },
    });
    await writeAudit(tdb, ctx.companyId, {
      userId: ctx.userId,
      userEmail: ctx.userEmail,
      action: 'CONVERT',
      entityType: 'Document',
      entityId: invoice.id,
      summary: `Conversion du devis ${quote.number} en facture brouillon`,
      metadata: { quoteId: quote.id },
    });
    return { id: invoice.id };
  });
}

export async function createCreditNoteFromInvoice(
  ctx: TenantContext,
  invoiceId: string,
): Promise<{ id: string }> {
  if (!can(ctx.role, 'documents.write')) throw Errors.forbidden();
  const db = forCompany(ctx.companyId);
  return db.$transaction(async (tx) => {
    const tdb = tx as unknown as TenantDb;
    const invoice = await tx.document.findFirst({
      where: { id: invoiceId, type: 'INVOICE' },
      include: { lines: { orderBy: { position: 'asc' } }, partner: true },
    });
    if (!invoice) throw Errors.notFound();
    if (!['VALIDATED', 'PARTIALLY_PAID', 'PAID'].includes(invoice.status)) {
      throw new AppError('errors.originalInvoiceNotValidated');
    }
    const remaining = toCents(invoice.totalTtcCents) - toCents(invoice.creditedCents);
    if (remaining <= 0) throw new AppError('errors.invoiceFullyCredited');
    const issueDate = todayDateOnly();
    await assertFiscalYearOpen(tdb, fiscalYearOf(issueDate));
    const note = await tx.document.create({
      data: {
        companyId: ctx.companyId,
        type: 'CREDIT_NOTE',
        status: 'DRAFT',
        fiscalYear: fiscalYearOf(issueDate),
        issueDate,
        partnerId: invoice.partnerId,
        originalInvoiceId: invoice.id,
        notes: invoice.notes,
        paymentTerms: invoice.paymentTerms,
        latePenaltyNote: invoice.latePenaltyNote,
        subtotalHtCents: invoice.subtotalHtCents,
        discountCents: invoice.discountCents,
        totalHtCents: invoice.totalHtCents,
        totalVatCents: invoice.totalVatCents,
        totalTtcCents: invoice.totalTtcCents,
        createdById: ctx.userId,
        lines: {
          create: invoice.lines.map((l) => ({
            companyId: ctx.companyId,
            position: l.position,
            description: l.description,
            unit: l.unit,
            quantity: l.quantity,
            priceHtCents: l.priceHtCents,
            discountBps: l.discountBps,
            taxId: l.taxId,
            taxName: l.taxName,
            taxRateBps: l.taxRateBps,
            taxCategory: l.taxCategory,
            taxKind: l.taxKind,
            rubriqueCode: l.rubriqueCode,
            isAsset: false,
            lineGrossCents: l.lineGrossCents,
            lineDiscountCents: l.lineDiscountCents,
            lineSubtotalCents: l.lineSubtotalCents,
            lineTaxCents: l.lineTaxCents,
            lineTotalCents: l.lineTotalCents,
          })),
        },
      },
    });
    await writeAudit(tdb, ctx.companyId, {
      userId: ctx.userId,
      userEmail: ctx.userEmail,
      action: 'CREATE',
      entityType: 'Document',
      entityId: note.id,
      summary: `Création d'un avoir brouillon sur la facture ${invoice.number}`,
      metadata: { originalInvoiceId: invoice.id },
    });
    return { id: note.id };
  });
}

// ---------------------------------------------------------------------------
// Lecture / DTO
// ---------------------------------------------------------------------------

export interface DocumentListQuery {
  type?: DocumentType | '';
  status?: DocumentStatus | '';
  partnerId?: string;
  search?: string;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
}

export async function listDocuments(companyId: string, query: DocumentListQuery = {}) {
  const db = forCompany(companyId);
  const page = Math.max(1, query.page ?? 1);
  const pageSize = Math.min(100, Math.max(5, query.pageSize ?? 20));
  const where: Prisma.DocumentWhereInput = {};
  if (query.type) where.type = query.type;
  if (query.status) where.status = query.status;
  if (query.partnerId) where.partnerId = query.partnerId;
  if (query.from || query.to) {
    where.issueDate = {
      ...(query.from ? { gte: parseDateOnly(query.from) } : {}),
      ...(query.to ? { lte: parseDateOnly(query.to) } : {}),
    };
  }
  const search = query.search?.trim();
  if (search) {
    where.OR = [
      { number: { contains: search, mode: 'insensitive' } },
      { partner: { name: { contains: search, mode: 'insensitive' } } },
    ];
  }
  const [total, docs] = await Promise.all([
    db.document.count({ where }),
    db.document.findMany({
      where,
      include: { partner: { select: { id: true, name: true, ice: true } } },
      orderBy: [{ issueDate: 'desc' }, { createdAt: 'desc' }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);
  return {
    items: docs.map((d) => ({
      id: d.id,
      type: d.type,
      status: d.status,
      number: d.number,
      issueDate: d.issueDate,
      dueDate: d.dueDate,
      partnerId: d.partnerId,
      partnerName: d.partner.name,
      partnerIce: d.partner.ice,
      totalHtCents: toCents(d.totalHtCents),
      totalVatCents: toCents(d.totalVatCents),
      totalTtcCents: toCents(d.totalTtcCents),
      withholdingCents: toCents(d.withholdingCents),
      paidCents: toCents(d.paidCents),
      creditedCents: toCents(d.creditedCents),
      balanceDueCents:
        toCents(d.totalTtcCents) -
        toCents(d.withholdingCents) -
        toCents(d.paidCents) -
        toCents(d.creditedCents),
      currency: d.currency,
    })),
    total,
    page,
    pageSize,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
  };
}

export async function getDocument(companyId: string, id: string) {
  const db = forCompany(companyId);
  const doc = await db.document.findFirst({
    where: { id },
    include: {
      partner: true,
      lines: { orderBy: { position: 'asc' } },
      originalInvoice: { select: { id: true, number: true, status: true } },
      creditNotes: { select: { id: true, number: true, totalTtcCents: true, status: true } },
      sourceQuote: { select: { id: true, number: true } },
      convertedInvoices: { select: { id: true, number: true, status: true } },
      einvoiceLogs: { orderBy: { createdAt: 'desc' } },
      attachments: { orderBy: { createdAt: 'desc' } },
    },
  });
  if (!doc) throw Errors.notFound();
  return {
    id: doc.id,
    companyId: doc.companyId,
    type: doc.type,
    status: doc.status,
    number: doc.number,
    fiscalYear: doc.fiscalYear,
    issueDate: doc.issueDate,
    dueDate: doc.dueDate,
    partnerId: doc.partnerId,
    partner: {
      id: doc.partner.id,
      name: doc.partner.name,
      type: doc.partner.type,
      ice: doc.partner.ice,
      ifNumber: doc.partner.ifNumber,
      rc: doc.partner.rc,
      address: doc.partner.address,
      city: doc.partner.city,
      email: doc.partner.email,
      phone: doc.partner.phone,
    },
    currency: doc.currency,
    notes: doc.notes,
    paymentTerms: doc.paymentTerms,
    latePenaltyNote: doc.latePenaltyNote,
    subtotalHtCents: toCents(doc.subtotalHtCents),
    discountCents: toCents(doc.discountCents),
    totalHtCents: toCents(doc.totalHtCents),
    totalVatCents: toCents(doc.totalVatCents),
    totalTtcCents: toCents(doc.totalTtcCents),
    withholdingCents: toCents(doc.withholdingCents),
    netPayableCents: toCents(doc.totalTtcCents) - toCents(doc.withholdingCents),
    paidCents: toCents(doc.paidCents),
    creditedCents: toCents(doc.creditedCents),
    balanceDueCents:
      toCents(doc.totalTtcCents) -
      toCents(doc.withholdingCents) -
      toCents(doc.paidCents) -
      toCents(doc.creditedCents),
    originalInvoiceId: doc.originalInvoiceId,
    originalInvoice: doc.originalInvoice,
    creditNotes: doc.creditNotes.map((c) => ({
      id: c.id,
      number: c.number,
      status: c.status,
      totalTtcCents: toCents(c.totalTtcCents),
    })),
    sourceQuote: doc.sourceQuote,
    convertedInvoices: doc.convertedInvoices,
    validatedAt: doc.validatedAt,
    createdAt: doc.createdAt,
    lines: doc.lines.map((l) => ({
      id: l.id,
      position: l.position,
      description: l.description,
      unit: l.unit,
      quantity: formatQuantityFromMilli(parseQuantityToMilli(l.quantity.toString())),
      quantityMilli: parseQuantityToMilli(l.quantity.toString()),
      priceHtCents: toCents(l.priceHtCents),
      priceHt: centsToDecimalString(toCents(l.priceHtCents)),
      discountBps: l.discountBps,
      discountPercent: l.discountBps === 0 ? '0' : String(l.discountBps / 100),
      taxId: l.taxId,
      taxName: l.taxName,
      taxRateBps: l.taxRateBps,
      taxCategory: l.taxCategory,
      taxKind: l.taxKind,
      rubriqueCode: l.rubriqueCode,
      isAsset: l.isAsset,
      lineGrossCents: toCents(l.lineGrossCents),
      lineDiscountCents: toCents(l.lineDiscountCents),
      lineSubtotalCents: toCents(l.lineSubtotalCents),
      lineTaxCents: toCents(l.lineTaxCents),
      lineTotalCents: toCents(l.lineTotalCents),
    })),
    vatSummary: computeDocumentTotals(
      doc.lines.map((l) => ({
        taxName: l.taxName,
        taxRateBps: l.taxRateBps,
        taxCategory: l.taxCategory,
        taxKind: l.taxKind,
        rubriqueCode: l.rubriqueCode,
        lineGrossCents: toCents(l.lineGrossCents),
        lineDiscountCents: toCents(l.lineDiscountCents),
        lineSubtotalCents: toCents(l.lineSubtotalCents),
        lineTaxCents: toCents(l.lineTaxCents),
        lineTotalCents: toCents(l.lineTotalCents),
      })),
    ).vatByRate,
    einvoiceLogs: doc.einvoiceLogs.map((l) => ({
      id: l.id,
      status: l.status,
      environment: l.environment,
      attempts: l.attempts,
      maxAttempts: l.maxAttempts,
      provider: l.provider,
      lastError: l.lastError,
      externalId: l.externalId,
      nextAttemptAt: l.nextAttemptAt,
      updatedAt: l.updatedAt,
    })),
    attachments: doc.attachments.map((a) => ({
      id: a.id,
      filename: a.filename,
      mimeType: a.mimeType,
      sizeBytes: a.sizeBytes,
      createdAt: a.createdAt,
    })),
  };
}

export type DocumentDetail = Awaited<ReturnType<typeof getDocument>>;

export async function hasClientIceMissing(companyId: string): Promise<{ count: number }> {
  const db = forCompany(companyId);
  const count = await db.document.count({
    where: {
      type: 'INVOICE',
      status: { in: ['VALIDATED', 'PARTIALLY_PAID', 'PAID'] },
      partner: { OR: [{ ice: null }, { ice: '' }] },
    },
  });
  return { count };
}

export { zodFieldErrors, formatDateOnly };
