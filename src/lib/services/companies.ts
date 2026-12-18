import { prisma } from '@/lib/db';
import { forCompany } from '@/lib/tenant';
import { Errors } from '@/lib/errors';
import type { TenantContext } from '@/lib/authz';
import { can, type Role } from '@/lib/rbac';
import { writeAudit } from '@/lib/audit';
import { parseAmountToCents, percentToBps } from '@/lib/money';
import { parseDateOnly, formatDateOnly } from '@/lib/dates';
import { setupCompanyDefaults } from '@/lib/defaults';
import {
  companySchema,
  companySettingsSchema,
  einvoiceSettingsSchema,
  memberInviteSchema,
  zodFieldErrors,
} from '@/lib/validation/schemas';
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
}

export function toCompanyDto(c: {
  [K in keyof CompanyDto]: K extends 'capitalCents' | 'cashLimitCents' ? bigint | number : CompanyDto[K];
}): CompanyDto {
  return {
    ...c,
    capitalCents: Number(c.capitalCents),
    cashLimitCents: Number(c.cashLimitCents),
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
