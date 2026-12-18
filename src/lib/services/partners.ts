import type { Prisma, PartnerType } from '@prisma/client';
import { forCompany } from '@/lib/tenant';
import { Errors } from '@/lib/errors';
import type { TenantContext } from '@/lib/authz';
import { can } from '@/lib/rbac';
import { writeAudit } from '@/lib/audit';
import { partnerSchema, zodFieldErrors } from '@/lib/validation/schemas';
import { parseSchema } from '@/lib/validation/parse';
import { csvToObjects } from '@/lib/csv';
import { normalizeIce } from '@/lib/utils';

export interface PartnerQuery {
  search?: string;
  type?: PartnerType | '';
  iceMissing?: boolean;
  sort?: 'name' | 'createdAt' | 'city' | 'type';
  dir?: 'asc' | 'desc';
  page?: number;
  pageSize?: number;
}

export async function listPartners(companyId: string, query: PartnerQuery = {}) {
  const db = forCompany(companyId);
  const page = Math.max(1, query.page ?? 1);
  const pageSize = Math.min(100, Math.max(5, query.pageSize ?? 20));
  const where: Prisma.PartnerWhereInput = {};
  if (query.type) where.type = query.type;
  if (query.iceMissing) where.OR = [{ ice: null }, { ice: '' }];
  const search = query.search?.trim();
  if (search) {
    where.AND = [
      ...(where.AND ? (Array.isArray(where.AND) ? where.AND : [where.AND]) : []),
      {
        OR: [
          { name: { contains: search, mode: 'insensitive' } },
          { ice: { contains: search } },
          { email: { contains: search, mode: 'insensitive' } },
          { phone: { contains: search } },
          { city: { contains: search, mode: 'insensitive' } },
        ],
      },
    ];
  }
  const sort = query.sort ?? 'name';
  const dir = query.dir === 'desc' ? 'desc' : 'asc';
  const [total, items] = await Promise.all([
    db.partner.count({ where }),
    db.partner.findMany({
      where,
      orderBy: [{ [sort]: dir }, { id: 'asc' }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);
  return { items, total, page, pageSize, pageCount: Math.max(1, Math.ceil(total / pageSize)) };
}

export async function getPartner(companyId: string, id: string) {
  const db = forCompany(companyId);
  const partner = await db.partner.findFirst({ where: { id } });
  if (!partner) throw Errors.notFound();
  return partner;
}

export async function findDuplicateIce(companyId: string, ice: string | null, excludeId?: string) {
  if (!ice) return null;
  const db = forCompany(companyId);
  return db.partner.findFirst({
    where: { ice, ...(excludeId ? { id: { not: excludeId } } : {}) },
    select: { id: true, name: true },
  });
}

export async function createPartner(ctx: TenantContext, rawInput: unknown) {
  if (!can(ctx.role, 'partners.write')) throw Errors.forbidden();
  const data = parseSchema(partnerSchema, rawInput);
  const db = forCompany(ctx.companyId);
  const duplicate = await findDuplicateIce(ctx.companyId, data.ice);
  const partner = await db.partner.create({ data: { ...data, companyId: ctx.companyId } });
  await writeAudit(db, ctx.companyId, {
    userId: ctx.userId,
    userEmail: ctx.userEmail,
    action: 'CREATE',
    entityType: 'Partner',
    entityId: partner.id,
    summary: `Création du tiers ${partner.name} (${partner.type})`,
  });
  return { partner, duplicateIceOf: duplicate?.name ?? null };
}

export async function updatePartner(ctx: TenantContext, id: string, rawInput: unknown) {
  if (!can(ctx.role, 'partners.write')) throw Errors.forbidden();
  const data = parseSchema(partnerSchema, rawInput);
  const db = forCompany(ctx.companyId);
  const existing = await db.partner.findFirst({ where: { id } });
  if (!existing) throw Errors.notFound();
  if (existing.type !== data.type) {
    const docCount = await db.document.count({ where: { partnerId: id } });
    if (docCount > 0) throw Errors.badRequest('errors.partnerTypeLocked');
  }
  const duplicate = await findDuplicateIce(ctx.companyId, data.ice, id);
  const partner = await db.partner.update({ where: { id }, data });
  await writeAudit(db, ctx.companyId, {
    userId: ctx.userId,
    userEmail: ctx.userEmail,
    action: 'UPDATE',
    entityType: 'Partner',
    entityId: id,
    summary: `Modification du tiers ${partner.name}`,
  });
  return { partner, duplicateIceOf: duplicate?.name ?? null };
}

export async function deletePartner(ctx: TenantContext, id: string) {
  if (!can(ctx.role, 'partners.write')) throw Errors.forbidden();
  const db = forCompany(ctx.companyId);
  const existing = await db.partner.findFirst({ where: { id } });
  if (!existing) throw Errors.notFound();
  const [docCount, payCount] = await Promise.all([
    db.document.count({ where: { partnerId: id } }),
    db.payment.count({ where: { partnerId: id } }),
  ]);
  if (docCount > 0 || payCount > 0) throw Errors.conflict('errors.partnerInUse');
  await db.partner.delete({ where: { id } });
  await writeAudit(db, ctx.companyId, {
    userId: ctx.userId,
    userEmail: ctx.userEmail,
    action: 'DELETE',
    entityType: 'Partner',
    entityId: id,
    summary: `Suppression du tiers ${existing.name}`,
  });
}

export const PARTNER_CSV_HEADERS = [
  'type',
  'name',
  'ice',
  'ifNumber',
  'rc',
  'patente',
  'cnss',
  'address',
  'city',
  'email',
  'phone',
  'paymentTermsDays',
] as const;

export async function exportPartnersCsv(companyId: string): Promise<(string | number | null)[][]> {
  const db = forCompany(companyId);
  const partners = await db.partner.findMany({ orderBy: { name: 'asc' } });
  const rows: (string | number | null)[][] = [[...PARTNER_CSV_HEADERS]];
  for (const p of partners) {
    rows.push([
      p.type,
      p.name,
      p.ice ?? '',
      p.ifNumber ?? '',
      p.rc ?? '',
      p.patente ?? '',
      p.cnss ?? '',
      p.address ?? '',
      p.city ?? '',
      p.email ?? '',
      p.phone ?? '',
      p.paymentTermsDays ?? '',
    ]);
  }
  return rows;
}

export async function importPartnersCsv(ctx: TenantContext, csvText: string) {
  if (!can(ctx.role, 'partners.write')) throw Errors.forbidden();
  const db = forCompany(ctx.companyId);
  const { headers, records } = csvToObjects(csvText);
  const allowed = new Set<string>(PARTNER_CSV_HEADERS);
  if (headers.length === 0 || !headers.includes('name') || !headers.includes('type')) {
    throw Errors.badRequest('errors.csvHeaders');
  }
  let created = 0;
  const errors: { line: number; message: string }[] = [];
  const duplicateWarnings: string[] = [];
  for (let i = 0; i < records.length; i++) {
    const rec = Object.fromEntries(Object.entries(records[i]).filter(([k]) => allowed.has(k)));
    const typeRaw = (rec.type ?? '').toUpperCase();
    const type =
      typeRaw === 'FOURNISSEUR' || typeRaw === 'SUPPLIER'
        ? 'SUPPLIER'
        : typeRaw === 'CLIENT'
          ? 'CLIENT'
          : typeRaw;
    const candidate = {
      ...rec,
      type,
      ice: rec.ice ? normalizeIce(rec.ice) : '',
      paymentTermsDays: rec.paymentTermsDays || undefined,
    };
    const parsed = partnerSchema.safeParse(candidate);
    if (!parsed.success) {
      const first = parsed.error.issues[0];
      errors.push({ line: i + 2, message: `${first.path.join('.')}: ${first.message}` });
      continue;
    }
    const duplicate = await findDuplicateIce(ctx.companyId, parsed.data.ice);
    if (duplicate) duplicateWarnings.push(`Ligne ${i + 2}: ICE déjà utilisé par ${duplicate.name}`);
    await db.partner.create({ data: { ...parsed.data, companyId: ctx.companyId } });
    created++;
  }
  await writeAudit(db, ctx.companyId, {
    userId: ctx.userId,
    userEmail: ctx.userEmail,
    action: 'CREATE',
    entityType: 'Partner',
    entityId: 'csv-import',
    summary: `Import CSV de tiers : ${created} créés, ${errors.length} rejetés`,
  });
  return { created, skipped: errors.length, errors, duplicateWarnings };
}

export { zodFieldErrors };
