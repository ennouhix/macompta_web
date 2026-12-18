import type { Tax } from '@prisma/client';
import type { TenantContext } from '@/lib/authz';
import { createDocument, validateDocument } from '@/lib/services/documents';
import { createPartner } from '@/lib/services/partners';
import { createTestUser, ctxFor, setupCompany, testPrisma } from './db';

export interface TestCompany {
  ctx: TenantContext;
  companyId: string;
  user: { id: string; email: string; name: string };
}

export async function setupTestCompany(
  overrides: Record<string, unknown> = {},
  name = 'Atlas Test SARL',
): Promise<TestCompany> {
  const user = await createTestUser('Test Owner');
  const ctx = await setupCompany(user, overrides, name);
  return { ctx, companyId: ctx.companyId, user };
}

export async function findTax(
  companyId: string,
  kind: 'COLLECTED' | 'DEDUCTIBLE',
  opts: { category?: string; rateBps?: number } = {},
): Promise<Tax> {
  const taxes = await testPrisma.tax.findMany({ where: { companyId, kind } });
  const found = taxes.find(
    (t) =>
      (opts.category === undefined || t.category === opts.category) &&
      (opts.rateBps === undefined || t.rateBps === opts.rateBps),
  );
  if (!found) throw new Error(`Taxe introuvable (${kind}, ${JSON.stringify(opts)})`);
  return found;
}

export async function makeClient(ctx: TenantContext, name = 'Client Test', ice = '001525487000061') {
  const res = await createPartner(ctx, {
    type: 'CLIENT',
    name,
    ice,
    email: 'client@test.local',
    city: 'Casablanca',
  });
  return res.partner;
}

export async function makeSupplier(ctx: TenantContext, name = 'Fournisseur Test', ice = '001525487000062') {
  const res = await createPartner(ctx, {
    type: 'SUPPLIER',
    name,
    ice,
    city: 'Casablanca',
  });
  return res.partner;
}

export interface InvoiceOptions {
  type?: 'INVOICE' | 'QUOTE' | 'CREDIT_NOTE' | 'PURCHASE_INVOICE' | 'PURCHASE_ORDER';
  partnerId: string;
  taxId: string;
  quantity?: string;
  priceHt?: string;
  discount?: string;
  isAsset?: boolean;
  issueDate?: string;
  dueDate?: string;
  validate?: boolean;
  originalInvoiceId?: string;
  description?: string;
  extraLines?: Array<{
    description: string;
    quantity: string;
    priceHt: string;
    taxId: string;
    discount?: string;
    isAsset?: boolean;
  }>;
}

export async function makeDocument(
  ctx: TenantContext,
  opts: InvoiceOptions,
): Promise<{ id: string; number?: string }> {
  const lines = [
    {
      description: opts.description ?? 'Prestation de test',
      unit: 'U',
      quantity: opts.quantity ?? '1',
      priceHt: opts.priceHt ?? '1000',
      discount: opts.discount ?? '0',
      taxId: opts.taxId,
      isAsset: opts.isAsset ?? false,
    },
    ...(opts.extraLines ?? []).map((l) => ({
      description: l.description,
      unit: 'U',
      quantity: l.quantity,
      priceHt: l.priceHt,
      discount: l.discount ?? '0',
      taxId: l.taxId,
      isAsset: l.isAsset ?? false,
    })),
  ];
  const created = await createDocument(ctx, {
    type: opts.type ?? 'INVOICE',
    partnerId: opts.partnerId,
    issueDate: opts.issueDate ?? '2026-03-10',
    dueDate: opts.dueDate ?? '',
    notes: '',
    paymentTerms: '',
    latePenaltyNote: '',
    ...(opts.originalInvoiceId ? { originalInvoiceId: opts.originalInvoiceId } : {}),
    lines,
  });
  if (opts.validate) {
    const v = await validateDocument(ctx, created.id);
    return { id: created.id, number: v.number };
  }
  return { id: created.id };
}

export async function makeValidatedInvoice(
  ctx: TenantContext,
  opts: Omit<InvoiceOptions, 'validate'>,
): Promise<{ id: string; number: string }> {
  const res = await makeDocument(ctx, { ...opts, validate: true });
  return { id: res.id, number: res.number! };
}

export function asCtx(company: TestCompany, role: TenantContext['role']): TenantContext {
  return { ...company.ctx, role };
}

export { testPrisma, ctxFor };
