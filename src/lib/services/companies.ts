import { prisma } from '@/lib/db';
import { forCompany } from '@/lib/tenant';
import { Errors } from '@/lib/errors';
import type { TenantContext } from '@/lib/authz';
import { can, type Role } from '@/lib/rbac';
import { writeAudit, writePlatformAudit } from '@/lib/audit';
import { parseAmountToCents, percentToBps } from '@/lib/money';
import { parseDateOnly, formatDateOnly } from '@/lib/dates';
import { setupCompanyDefaults } from '@/lib/defaults';
import {
  companySchema,
  companySettingsSchema,
  deleteCompanySchema,
  einvoiceSettingsSchema,
  memberInviteSchema,
  retentionSettingsSchema,
  withholdingSettingsSchema,
  zodFieldErrors,
} from '@/lib/validation/schemas';
import { deleteStorageFile } from '@/lib/storage';
import { parseSchema } from '@/lib/validation/parse';

export function parseOptionalRateBps(value: string | undefined): number {
  if (!value || value.trim() === '') return 0;
  return percentToBps(value);
}

export interface CompanyDto {
  id: string;
  name: string;
  legalForm: string;
  capitalCents: number;
  ice: string | null;
  ifNumber: string | null;
  rc: string | null;
  city: string | null;
  patente: string | null;
  cnss: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  logoUrl: string | null;
  vatRegime: 'DEBITS' | 'ENCAISSEMENTS';
  currency: string;
  legalMentions: string | null;
  invoiceFooterNote: string | null;
  paymentTermsDays: number;
  latePenaltyRateBps: number;
  requireClientIce: boolean;
  cashLimitCents: number;
  cashLimitPeriod: 'DAY' | 'MONTH' | 'NONE';
  cashLimitMode: 'WARN' | 'BLOCK';
  reminderDaysBefore: number;
  einvoiceEnabled: boolean;
  einvoiceEnv: 'TEST' | 'PRODUCTION';
  einvoiceMaxAttempts: number;
  einvoiceRetryBaseMinutes: number;
  withholdingEnabled: boolean;
  withholdingRateBps: number;
  withholdingThresholdCents: number;
  attachmentRetentionDays: number;
  archiveRetentionDays: number;
}

export function toCompanyDto(c: {
  [K in keyof CompanyDto]: K extends 'capitalCents' | 'cashLimitCents' | 'withholdingThresholdCents'
    ? bigint | number
    : CompanyDto[K];
}): CompanyDto {
  return {
    ...c,
    capitalCents: Number(c.capitalCents),
    cashLimitCents: Number(c.cashLimitCents),
    withholdingThresholdCents: Number(c.withholdingThresholdCents),
  } as CompanyDto;
}

export async function getCompany(companyId: string): Promise<CompanyDto> {
  // Accès réservé aux membres : appelé après requireTenant côté action/page.
  const c = await prisma.company.findUniqueOrThrow({ where: { id: companyId } });
  return toCompanyDto(c as any);
}

export async function createCompanyForUser(
  user: { id: string; email: string },
  rawInput: unknown,
): Promise<string> {
  const data = parseSchema(companySchema, rawInput);
  const capitalCents = parseAmountToCents(data.capital);
  const latePenaltyRateBps = parseOptionalRateBps(data.latePenaltyRate);
  const year = new Date().getUTCFullYear();
  const companyId = await prisma.$transaction(async (tx) => {
    const company = await tx.company.create({
      data: {
        name: data.name,
        legalForm: data.legalForm,
        capitalCents,
        ice: data.ice,
        ifNumber: data.ifNumber,
        rc: data.rc,
        city: data.city,
        patente: data.patente,
        cnss: data.cnss,
        address: data.address,
        phone: data.phone,
        email: data.email,
        vatRegime: data.vatRegime,
        paymentTermsDays: data.paymentTermsDays,
        latePenaltyRateBps,
        legalMentions: data.legalMentions,
        invoiceFooterNote: data.invoiceFooterNote,
      },
    });
    await tx.membership.create({ data: { userId: user.id, companyId: company.id, role: 'OWNER' } });
    await setupCompanyDefaults(tx, company.id, year);
    return company.id;
  });
  return companyId;
}

export async function updateCompany(ctx: TenantContext, rawInput: unknown): Promise<void> {
  if (!can(ctx.role, 'company.manage')) throw Errors.forbidden();
  const data = parseSchema(companySchema, rawInput);
  const capitalCents = parseAmountToCents(data.capital);
  const latePenaltyRateBps = parseOptionalRateBps(data.latePenaltyRate);
  await prisma.company.update({
    where: { id: ctx.companyId },
    data: {
      name: data.name,
      legalForm: data.legalForm,
      capitalCents,
      ice: data.ice,
      ifNumber: data.ifNumber,
      rc: data.rc,
      city: data.city,
      patente: data.patente,
      cnss: data.cnss,
      address: data.address,
      phone: data.phone,
      email: data.email,
      vatRegime: data.vatRegime,
      paymentTermsDays: data.paymentTermsDays,
      latePenaltyRateBps,
      legalMentions: data.legalMentions,
      invoiceFooterNote: data.invoiceFooterNote,
    },
  });
  await writeAudit(forCompany(ctx.companyId), ctx.companyId, {
    userId: ctx.userId,
    userEmail: ctx.userEmail,
    action: 'SETTINGS',
    entityType: 'Company',
    entityId: ctx.companyId,
    summary: `Mise à jour de la fiche société ${data.name}`,
  });
}

export async function updateCompanySettings(ctx: TenantContext, rawInput: unknown): Promise<void> {
  if (!can(ctx.role, 'company.manage')) throw Errors.forbidden();
  const data = parseSchema(companySettingsSchema, rawInput);
  await prisma.company.update({
    where: { id: ctx.companyId },
    data: {
      requireClientIce: data.requireClientIce,
      cashLimitCents: parseAmountToCents(data.cashLimit),
      cashLimitPeriod: data.cashLimitPeriod,
      cashLimitMode: data.cashLimitMode,
      reminderDaysBefore: data.reminderDaysBefore,
      paymentTermsDays: data.paymentTermsDays,
      latePenaltyRateBps: parseOptionalRateBps(data.latePenaltyRate),
      legalMentions: data.legalMentions,
      invoiceFooterNote: data.invoiceFooterNote,
    },
  });
  await writeAudit(forCompany(ctx.companyId), ctx.companyId, {
    userId: ctx.userId,
    userEmail: ctx.userEmail,
    action: 'SETTINGS',
    entityType: 'Company',
    entityId: ctx.companyId,
    summary: 'Mise à jour des paramètres de conformité et de facturation',
    metadata: { ...data, cashLimit: undefined },
  });
}

export async function updateEInvoiceSettings(ctx: TenantContext, rawInput: unknown): Promise<void> {
  if (!can(ctx.role, 'einvoice.manage')) throw Errors.forbidden();
  const data = parseSchema(einvoiceSettingsSchema, rawInput);
  await prisma.company.update({
    where: { id: ctx.companyId },
    data: {
      einvoiceEnabled: data.einvoiceEnabled,
      einvoiceEnv: data.einvoiceEnv,
      einvoiceMaxAttempts: data.einvoiceMaxAttempts,
      einvoiceRetryBaseMinutes: data.einvoiceRetryBaseMinutes,
    },
  });
  await writeAudit(forCompany(ctx.companyId), ctx.companyId, {
    userId: ctx.userId,
    userEmail: ctx.userEmail,
    action: 'SETTINGS',
    entityType: 'Company',
    entityId: ctx.companyId,
    summary: 'Mise à jour des paramètres de facturation électronique',
    metadata: data,
  });
}

export async function updateWithholdingSettings(ctx: TenantContext, rawInput: unknown): Promise<void> {
  if (!can(ctx.role, 'company.manage')) throw Errors.forbidden();
  const data = parseSchema(withholdingSettingsSchema, rawInput);
  const rateBps = data.withholdingRate ? percentToBps(data.withholdingRate) : 0;
  const thresholdCents = data.withholdingThreshold ? parseAmountToCents(data.withholdingThreshold) : 0;
  await prisma.company.update({
    where: { id: ctx.companyId },
    data: {
      withholdingEnabled: data.withholdingEnabled,
      withholdingRateBps: rateBps,
      withholdingThresholdCents: thresholdCents,
    },
  });
  await writeAudit(forCompany(ctx.companyId), ctx.companyId, {
    userId: ctx.userId,
    userEmail: ctx.userEmail,
    action: 'SETTINGS',
    entityType: 'Company',
    entityId: ctx.companyId,
    summary: `Mise à jour de la retenue à la source (${data.withholdingEnabled ? 'activée' : 'désactivée'}, ${rateBps / 100} %, seuil ${thresholdCents / 100} MAD)`,
    metadata: {
      withholdingEnabled: data.withholdingEnabled,
      withholdingRateBps: rateBps,
      withholdingThresholdCents: thresholdCents,
    },
  });
}

export async function updateRetentionSettings(ctx: TenantContext, rawInput: unknown): Promise<void> {
  if (!can(ctx.role, 'company.manage')) throw Errors.forbidden();
  const data = parseSchema(retentionSettingsSchema, rawInput);
  await prisma.company.update({
    where: { id: ctx.companyId },
    data: {
      attachmentRetentionDays: data.attachmentRetentionDays,
      archiveRetentionDays: data.archiveRetentionDays,
    },
  });
  await writeAudit(forCompany(ctx.companyId), ctx.companyId, {
    userId: ctx.userId,
    userEmail: ctx.userEmail,
    action: 'SETTINGS',
    entityType: 'Company',
    entityId: ctx.companyId,
    summary: `Mise à jour de la rétention (pièces jointes ${data.attachmentRetentionDays} j, archives e-facture ${data.archiveRetentionDays} j)`,
    metadata: data,
  });
}

/** Suppression définitive d'une société (OWNER uniquement), auditée au niveau plateforme. */
export async function deleteCompany(ctx: TenantContext, rawInput: unknown): Promise<void> {
  if (!can(ctx.role, 'company.delete')) throw Errors.forbidden();
  const data = parseSchema(deleteCompanySchema, rawInput);
  const company = await prisma.company.findUnique({ where: { id: ctx.companyId } });
  if (!company) throw Errors.notFound();
  if (data.confirmName !== company.name) {
    throw Errors.validation({ confirmName: 'validation.companyNameMismatch' });
  }
  const [attachments, archives] = await Promise.all([
    prisma.attachment.findMany({ where: { companyId: company.id }, select: { storageKey: true } }),
    prisma.eInvoiceLog.findMany({
      where: { companyId: company.id, archivedPath: { not: null } },
      select: { archivedPath: true },
    }),
  ]);
  await prisma.$transaction(async (tx) => {
    // Autorise la suppression des documents/écritures de cette seule société
    // (gardes PostgreSQL d'immuabilité et d'équilibre — voir migration v1.1).
    await tx.$queryRaw`SELECT set_config('macompta.allow_company_delete', ${company.id}, true)`;
    await writePlatformAudit(
      {
        companyId: company.id,
        companyName: company.name,
        userId: ctx.userId,
        userEmail: ctx.userEmail,
        action: 'DELETE',
        entityType: 'Company',
        entityId: company.id,
        summary: `Suppression définitive de la société ${company.name}`,
        metadata: { legalForm: company.legalForm, ice: company.ice },
      },
      tx as unknown as Parameters<typeof writePlatformAudit>[1],
    );
    const cid = company.id;
    await tx.allocation.deleteMany({ where: { companyId: cid } });
    await tx.instrumentEvent.deleteMany({ where: { companyId: cid } });
    await tx.paymentInstrument.deleteMany({ where: { companyId: cid } });
    await tx.payment.deleteMany({ where: { companyId: cid } });
    await tx.journalLine.deleteMany({ where: { companyId: cid } });
    await tx.journalEntry.deleteMany({ where: { companyId: cid } });
    await tx.eInvoiceLog.deleteMany({ where: { companyId: cid } });
    await tx.attachment.deleteMany({ where: { companyId: cid } });
    await tx.notification.deleteMany({ where: { companyId: cid } });
    await tx.auditLog.deleteMany({ where: { companyId: cid } });
    await tx.vatReport.deleteMany({ where: { companyId: cid } });
    await tx.reportRubrique.deleteMany({ where: { companyId: cid } });
    await tx.accountingRule.deleteMany({ where: { companyId: cid } });
    await tx.account.deleteMany({ where: { companyId: cid } });
    await tx.journalSequence.deleteMany({ where: { companyId: cid } });
    await tx.fiscalYear.deleteMany({ where: { companyId: cid } });
    await tx.document.updateMany({
      where: { companyId: cid },
      data: { originalInvoiceId: null, sourceQuoteId: null },
    });
    await tx.documentLine.deleteMany({ where: { companyId: cid } });
    await tx.document.deleteMany({ where: { companyId: cid } });
    await tx.sequence.deleteMany({ where: { companyId: cid } });
    await tx.product.deleteMany({ where: { companyId: cid } });
    await tx.tax.deleteMany({ where: { companyId: cid } });
    await tx.bankAccount.deleteMany({ where: { companyId: cid } });
    await tx.partner.deleteMany({ where: { companyId: cid } });
    await tx.membership.deleteMany({ where: { companyId: cid } });
    await tx.company.delete({ where: { id: cid } });
  });
  for (const a of attachments) await deleteStorageFile(a.storageKey);
  for (const ar of archives) if (ar.archivedPath) await deleteStorageFile(ar.archivedPath);
}

export async function listMembers(companyId: string) {
  const db = forCompany(companyId);
  const members = await db.membership.findMany({
    include: { user: { select: { id: true, name: true, email: true } } },
    orderBy: { createdAt: 'asc' },
  });
  return members.map((m) => ({
    id: m.id,
    userId: m.userId,
    name: m.user.name,
    email: m.user.email,
    role: m.role as Role,
  }));
}

export async function inviteMember(ctx: TenantContext, rawInput: unknown): Promise<void> {
  if (!can(ctx.role, 'members.manage')) throw Errors.forbidden();
  const parsed = memberInviteSchema.safeParse(rawInput);
  if (!parsed.success) throw Errors.validation(zodFieldErrors(parsed.error));
  const data = parsed.data;
  if (data.role === 'OWNER' && ctx.role !== 'OWNER') throw Errors.forbidden();
  const user = await prisma.user.findUnique({ where: { email: data.email } });
  if (!user) throw Errors.notFound('errors.userNotFound');
  const db = forCompany(ctx.companyId);
  const existing = await db.membership.findFirst({ where: { userId: user.id } });
  if (existing) throw Errors.conflict('errors.memberExists');
  await db.membership.create({ data: { companyId: ctx.companyId, userId: user.id, role: data.role } });
  await writeAudit(db, ctx.companyId, {
    userId: ctx.userId,
    userEmail: ctx.userEmail,
    action: 'CREATE',
    entityType: 'Membership',
    entityId: user.id,
    summary: `Ajout de ${user.email} avec le rôle ${data.role}`,
  });
}

export async function changeMemberRole(ctx: TenantContext, membershipId: string, role: Role): Promise<void> {
  if (!can(ctx.role, 'members.manage')) throw Errors.forbidden();
  if (role === 'OWNER' && ctx.role !== 'OWNER') throw Errors.forbidden();
  const db = forCompany(ctx.companyId);
  const target = await db.membership.findUnique({ where: { id: membershipId } });
  if (!target) throw Errors.notFound();
  if (target.role === 'OWNER' && role !== 'OWNER') {
    const owners = await db.membership.count({ where: { role: 'OWNER' } });
    if (owners <= 1) throw Errors.badRequest('errors.lastOwner');
  }
  await db.membership.update({ where: { id: membershipId }, data: { role } });
  await writeAudit(db, ctx.companyId, {
    userId: ctx.userId,
    userEmail: ctx.userEmail,
    action: 'UPDATE',
    entityType: 'Membership',
    entityId: membershipId,
    summary: `Rôle modifié : ${target.role} → ${role}`,
  });
}

export async function removeMember(ctx: TenantContext, membershipId: string): Promise<void> {
  if (!can(ctx.role, 'members.manage')) throw Errors.forbidden();
  const db = forCompany(ctx.companyId);
  const target = await db.membership.findUnique({ where: { id: membershipId } });
  if (!target) throw Errors.notFound();
  if (target.role === 'OWNER') {
    const owners = await db.membership.count({ where: { role: 'OWNER' } });
    if (owners <= 1) throw Errors.badRequest('errors.lastOwner');
  }
  if (target.userId === ctx.userId) throw Errors.badRequest('errors.cannotRemoveSelf');
  await db.membership.delete({ where: { id: membershipId } });
  await writeAudit(db, ctx.companyId, {
    userId: ctx.userId,
    userEmail: ctx.userEmail,
    action: 'DELETE',
    entityType: 'Membership',
    entityId: membershipId,
    summary: `Membre retiré : ${target.userId}`,
  });
}

/** Retourne la société par défaut (création auto des séquences de l'exercice en cours). */
export async function ensureCompanySequencesForYear(companyId: string, year: number): Promise<void> {
  const { ensureSequences } = await import('@/lib/defaults');
  await prisma.$transaction(async (tx) => ensureSequences(tx, companyId, year));
}

export { formatDateOnly, parseDateOnly };
