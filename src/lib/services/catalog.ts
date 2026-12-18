import type { Prisma } from '@prisma/client';
import { forCompany } from '@/lib/tenant';
import { Errors } from '@/lib/errors';
import type { TenantContext } from '@/lib/authz';
import { can } from '@/lib/rbac';
import { writeAudit } from '@/lib/audit';
import {
  parseAmountToCents,
  percentToBps,
  centsToDecimalString,
  bpsToPercentInput,
  toCents,
} from '@/lib/money';
import {
  productSchema,
  taxSchema,
  bankAccountSchema,
  reportRubriqueSchema,
  accountingRuleSchema,
  accountSchema,
  sequenceSchema,
} from '@/lib/validation/schemas';
import { parseSchema } from '@/lib/validation/parse';

// ---------------------------------------------------------------------------
// TVA
// ---------------------------------------------------------------------------

export async function listTaxes(companyId: string, kind?: 'COLLECTED' | 'DEDUCTIBLE') {
  const db = forCompany(companyId);
  const taxes = await db.tax.findMany({
    where: kind ? { kind } : {},
    orderBy: [{ kind: 'asc' }, { sortOrder: 'asc' }, { rateBps: 'desc' }],
  });
  return taxes.map((t) => ({
    id: t.id,
    name: t.name,
    rateBps: t.rateBps,
    ratePercent: bpsToPercentInput(t.rateBps),
    kind: t.kind,
    category: t.category,
    rubriqueCode: t.rubriqueCode,
    isDefault: t.isDefault,
    isActive: t.isActive,
    sortOrder: t.sortOrder,
  }));
}

export async function createTax(ctx: TenantContext, rawInput: unknown) {
  if (!can(ctx.role, 'tax.write')) throw Errors.forbidden();
  const data = parseSchema(taxSchema, rawInput);
  const db = forCompany(ctx.companyId);
  const last = await db.tax.findFirst({ orderBy: { sortOrder: 'desc' }, select: { sortOrder: true } });
  const tax = await db.tax.create({
    data: {
      companyId: ctx.companyId,
      name: data.name,
      rateBps: percentToBps(data.ratePercent),
      kind: data.kind,
      category: data.category,
      rubriqueCode: data.rubriqueCode,
      isActive: data.isActive,
      isDefault: data.isDefault,
      sortOrder: (last?.sortOrder ?? 0) + 1,
    },
  });
  await writeAudit(db, ctx.companyId, {
    userId: ctx.userId,
    userEmail: ctx.userEmail,
    action: 'CREATE',
    entityType: 'Tax',
    entityId: tax.id,
    summary: `Création du taux ${tax.name} (${tax.rateBps} bps)`,
  });
  return { id: tax.id };
}

export async function updateTax(ctx: TenantContext, id: string, rawInput: unknown) {
  if (!can(ctx.role, 'tax.write')) throw Errors.forbidden();
  const data = parseSchema(taxSchema, rawInput);
  const db = forCompany(ctx.companyId);
  const existing = await db.tax.findFirst({ where: { id } });
  if (!existing) throw Errors.notFound();
  await db.tax.update({
    where: { id },
    data: {
      name: data.name,
      rateBps: percentToBps(data.ratePercent),
      kind: data.kind,
      category: data.category,
      rubriqueCode: data.rubriqueCode,
      isActive: data.isActive,
      isDefault: data.isDefault,
    },
  });
  await writeAudit(db, ctx.companyId, {
    userId: ctx.userId,
    userEmail: ctx.userEmail,
    action: 'UPDATE',
    entityType: 'Tax',
    entityId: id,
    summary: `Modification du taux ${data.name}`,
  });
}

export async function setDefaultTax(ctx: TenantContext, id: string, kind: 'COLLECTED' | 'DEDUCTIBLE') {
  if (!can(ctx.role, 'tax.write')) throw Errors.forbidden();
  const db = forCompany(ctx.companyId);
  const existing = await db.tax.findFirst({ where: { id } });
  if (!existing) throw Errors.notFound();
  await db.tax.updateMany({ where: { kind }, data: { isDefault: false } });
  await db.tax.update({ where: { id }, data: { isDefault: true } });
}

// ---------------------------------------------------------------------------
// Produits
// ---------------------------------------------------------------------------

export async function listProducts(
  companyId: string,
  query: { search?: string; page?: number; activeOnly?: boolean } = {},
) {
  const db = forCompany(companyId);
  const page = Math.max(1, query.page ?? 1);
  const pageSize = 20;
  const where: Prisma.ProductWhereInput = {};
  if (query.activeOnly) where.isActive = true;
  if (query.search?.trim()) where.name = { contains: query.search.trim(), mode: 'insensitive' };
  const [total, items] = await Promise.all([
    db.product.count({ where }),
    db.product.findMany({
      where,
      include: { tax: { select: { id: true, name: true, rateBps: true } } },
      orderBy: { name: 'asc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);
  return {
    items: items.map((p) => ({
      id: p.id,
      name: p.name,
      description: p.description,
      priceHtCents: toCents(p.priceHtCents),
      priceHt: centsToDecimalString(toCents(p.priceHtCents)),
      taxId: p.taxId,
      taxName: p.tax?.name ?? null,
      unit: p.unit,
      isActive: p.isActive,
    })),
    total,
    page,
    pageSize,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
  };
}

export async function createProduct(ctx: TenantContext, rawInput: unknown) {
  if (!can(ctx.role, 'products.write')) throw Errors.forbidden();
  const data = parseSchema(productSchema, rawInput);
  const db = forCompany(ctx.companyId);
  if (data.taxId) {
    const tax = await db.tax.findFirst({ where: { id: data.taxId } });
    if (!tax) throw Errors.validation({ taxId: 'validation.taxUnknown' });
  }
  const product = await db.product.create({
    data: {
      companyId: ctx.companyId,
      name: data.name,
      description: data.description,
      priceHtCents: parseAmountToCents(data.priceHt),
      taxId: data.taxId,
      unit: data.unit,
      isActive: data.isActive,
    },
  });
  await writeAudit(db, ctx.companyId, {
    userId: ctx.userId,
    userEmail: ctx.userEmail,
    action: 'CREATE',
    entityType: 'Product',
    entityId: product.id,
    summary: `Création du produit ${product.name}`,
  });
  return { id: product.id };
}

export async function updateProduct(ctx: TenantContext, id: string, rawInput: unknown) {
  if (!can(ctx.role, 'products.write')) throw Errors.forbidden();
  const data = parseSchema(productSchema, rawInput);
  const db = forCompany(ctx.companyId);
  const existing = await db.product.findFirst({ where: { id } });
  if (!existing) throw Errors.notFound();
  if (data.taxId) {
    const tax = await db.tax.findFirst({ where: { id: data.taxId } });
    if (!tax) throw Errors.validation({ taxId: 'validation.taxUnknown' });
  }
  await db.product.update({
    where: { id },
    data: {
      name: data.name,
      description: data.description,
      priceHtCents: parseAmountToCents(data.priceHt),
      taxId: data.taxId,
      unit: data.unit,
      isActive: data.isActive,
    },
  });
}

export async function deleteProduct(ctx: TenantContext, id: string) {
  if (!can(ctx.role, 'products.write')) throw Errors.forbidden();
  const db = forCompany(ctx.companyId);
  const existing = await db.product.findFirst({ where: { id } });
  if (!existing) throw Errors.notFound();
  await db.product.delete({ where: { id } });
}

// ---------------------------------------------------------------------------
// Comptes bancaires (RIB)
// ---------------------------------------------------------------------------

export async function listBankAccounts(companyId: string) {
  const db = forCompany(companyId);
  return db.bankAccount.findMany({ orderBy: [{ isDefault: 'desc' }, { label: 'asc' }] });
}

export async function createBankAccount(ctx: TenantContext, rawInput: unknown) {
  if (!can(ctx.role, 'company.manage')) throw Errors.forbidden();
  const data = parseSchema(bankAccountSchema, rawInput);
  const db = forCompany(ctx.companyId);
  const existingCount = await db.bankAccount.count();
  const isDefault = data.isDefault || existingCount === 0;
  if (isDefault) await db.bankAccount.updateMany({ data: { isDefault: false } });
  const account = await db.bankAccount.create({
    data: { companyId: ctx.companyId, label: data.label, bankName: data.bankName, rib: data.rib, isDefault },
  });
  await writeAudit(db, ctx.companyId, {
    userId: ctx.userId,
    userEmail: ctx.userEmail,
    action: 'CREATE',
    entityType: 'BankAccount',
    entityId: account.id,
    summary: `Ajout du compte bancaire ${account.label}`,
  });
  return { id: account.id };
}

export async function updateBankAccount(ctx: TenantContext, id: string, rawInput: unknown) {
  if (!can(ctx.role, 'company.manage')) throw Errors.forbidden();
  const data = parseSchema(bankAccountSchema, rawInput);
  const db = forCompany(ctx.companyId);
  const existing = await db.bankAccount.findFirst({ where: { id } });
  if (!existing) throw Errors.notFound();
  if (data.isDefault) await db.bankAccount.updateMany({ data: { isDefault: false } });
  await db.bankAccount.update({
    where: { id },
    data: {
      label: data.label,
      bankName: data.bankName,
      rib: data.rib,
      isDefault: data.isDefault || existing.isDefault,
    },
  });
}

export async function deleteBankAccount(ctx: TenantContext, id: string) {
  if (!can(ctx.role, 'company.manage')) throw Errors.forbidden();
  const db = forCompany(ctx.companyId);
  const existing = await db.bankAccount.findFirst({ where: { id } });
  if (!existing) throw Errors.notFound();
  const used = await db.payment.count({ where: { bankAccountId: id } });
  if (used > 0) throw Errors.conflict('errors.bankAccountInUse');
  await db.bankAccount.delete({ where: { id } });
}

// ---------------------------------------------------------------------------
// Paramétrage comptable & rubriques & séquences
// ---------------------------------------------------------------------------

export async function listAccounts(companyId: string) {
  const db = forCompany(companyId);
  return db.account.findMany({ orderBy: { code: 'asc' } });
}

export async function createAccount(ctx: TenantContext, rawInput: unknown) {
  if (!can(ctx.role, 'accounting.write')) throw Errors.forbidden();
  const data = parseSchema(accountSchema, rawInput);
  const db = forCompany(ctx.companyId);
  const account = await db.account.create({ data: { companyId: ctx.companyId, ...data } });
  await writeAudit(db, ctx.companyId, {
    userId: ctx.userId,
    userEmail: ctx.userEmail,
    action: 'CREATE',
    entityType: 'Account',
    entityId: account.id,
    summary: `Création du compte ${account.code} — ${account.name}`,
  });
  return { id: account.id };
}

export async function updateAccount(ctx: TenantContext, id: string, rawInput: unknown) {
  if (!can(ctx.role, 'accounting.write')) throw Errors.forbidden();
  const data = parseSchema(accountSchema, rawInput);
  const db = forCompany(ctx.companyId);
  const existing = await db.account.findFirst({ where: { id } });
  if (!existing) throw Errors.notFound();
  if (existing.code !== data.code) {
    const used = await db.journalLine.count({ where: { accountCode: existing.code } });
    if (used > 0) throw Errors.conflict('errors.accountInUse');
  }
  await db.account.update({ where: { id }, data });
}

export async function listAccountingRules(companyId: string) {
  const db = forCompany(companyId);
  return db.accountingRule.findMany({ orderBy: { key: 'asc' } });
}

export async function updateAccountingRule(ctx: TenantContext, rawInput: unknown) {
  if (!can(ctx.role, 'accounting.write')) throw Errors.forbidden();
  const data = parseSchema(accountingRuleSchema, rawInput);
  const db = forCompany(ctx.companyId);
  const existing = await db.accountingRule.findFirst({ where: { key: data.key } });
  if (!existing) throw Errors.notFound();
  const account = await db.account.findFirst({ where: { code: data.accountCode, isActive: true } });
  if (!account) throw Errors.validation({ accountCode: 'validation.accountUnknown' });
  await db.accountingRule.update({ where: { id: existing.id }, data: { accountCode: data.accountCode } });
  await writeAudit(db, ctx.companyId, {
    userId: ctx.userId,
    userEmail: ctx.userEmail,
    action: 'SETTINGS',
    entityType: 'AccountingRule',
    entityId: existing.id,
    summary: `Règle ${data.key} → compte ${data.accountCode}`,
  });
}

export async function listReportRubriques(companyId: string) {
  const db = forCompany(companyId);
  return db.reportRubrique.findMany({ orderBy: { sortOrder: 'asc' } });
}

export async function updateReportRubrique(ctx: TenantContext, rawInput: unknown) {
  if (!can(ctx.role, 'tax.write')) throw Errors.forbidden();
  const data = parseSchema(reportRubriqueSchema, rawInput);
  const db = forCompany(ctx.companyId);
  const existing = await db.reportRubrique.findFirst({ where: { key: data.key } });
  if (!existing) throw Errors.notFound();
  await db.reportRubrique.update({
    where: { id: existing.id },
    data: { label: data.label, rubriqueCode: data.rubriqueCode },
  });
  await writeAudit(db, ctx.companyId, {
    userId: ctx.userId,
    userEmail: ctx.userEmail,
    action: 'SETTINGS',
    entityType: 'ReportRubrique',
    entityId: existing.id,
    summary: `Rubrique ${data.key} mise à jour`,
  });
}

export async function listSequences(companyId: string) {
  const db = forCompany(companyId);
  return db.sequence.findMany({ orderBy: [{ fiscalYear: 'desc' }, { type: 'asc' }] });
}

export async function updateSequence(ctx: TenantContext, rawInput: unknown) {
  if (!can(ctx.role, 'company.manage')) throw Errors.forbidden();
  const data = parseSchema(sequenceSchema, rawInput);
  const db = forCompany(ctx.companyId);
  const updated = await db.sequence.updateMany({
    where: { type: data.type, fiscalYear: data.fiscalYear },
    data: { prefix: data.prefix, nextValue: data.nextValue },
  });
  if (updated.count === 0) throw Errors.notFound();
  await writeAudit(db, ctx.companyId, {
    userId: ctx.userId,
    userEmail: ctx.userEmail,
    action: 'SETTINGS',
    entityType: 'Sequence',
    entityId: `${data.type}-${data.fiscalYear}`,
    summary: `Séquence ${data.type}/${data.fiscalYear} : préfixe ${data.prefix}, prochain n° ${data.nextValue}`,
  });
}
