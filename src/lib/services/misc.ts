import { forCompany } from '@/lib/tenant';
import { prisma } from '@/lib/db';
import { Errors } from '@/lib/errors';
import type { TenantContext } from '@/lib/authz';
import { can } from '@/lib/rbac';
import { writeAudit } from '@/lib/audit';
import { newStorageKey, writeStorageFile, readStorageFile, deleteStorageFile } from '@/lib/storage';
import { toCents } from '@/lib/money';

// ---------------------------------------------------------------------------
// Pièces jointes
// ---------------------------------------------------------------------------

export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
export const ALLOWED_ATTACHMENT_TYPES: Record<string, string> = {
  'application/pdf': 'pdf',
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'text/csv': 'csv',
  'text/plain': 'txt',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
};

export async function saveAttachment(
  ctx: TenantContext,
  documentId: string | null,
  file: { name: string; type: string; buffer: Buffer },
) {
  if (!can(ctx.role, 'attachments.write')) throw Errors.forbidden();
  const ext = ALLOWED_ATTACHMENT_TYPES[file.type];
  if (!ext) throw Errors.badRequest('errors.attachmentType');
  if (file.buffer.length === 0) throw Errors.badRequest('errors.attachmentEmpty');
  if (file.buffer.length > MAX_ATTACHMENT_BYTES) throw Errors.badRequest('errors.attachmentTooLarge');
  const db = forCompany(ctx.companyId);
  if (documentId) {
    const doc = await db.document.findFirst({ where: { id: documentId }, select: { id: true } });
    if (!doc) throw Errors.notFound();
  }
  const storageKey = newStorageKey(ctx.companyId, ext);
  await writeStorageFile(storageKey, file.buffer);
  const cleanName = file.name.replace(/[\r\n"\\/]/g, '_').slice(0, 180) || `piece-jointe.${ext}`;
  const attachment = await db.attachment.create({
    data: {
      companyId: ctx.companyId,
      documentId,
      filename: cleanName,
      mimeType: file.type,
      sizeBytes: file.buffer.length,
      storageKey,
      uploadedById: ctx.userId,
    },
  });
  await writeAudit(db, ctx.companyId, {
    userId: ctx.userId,
    userEmail: ctx.userEmail,
    action: 'CREATE',
    entityType: 'Attachment',
    entityId: attachment.id,
    summary: `Ajout de la pièce jointe ${cleanName}`,
    metadata: { documentId },
  });
  return { id: attachment.id };
}

export async function getAttachmentContent(companyId: string, attachmentId: string) {
  const db = forCompany(companyId);
  const attachment = await db.attachment.findFirst({ where: { id: attachmentId } });
  if (!attachment) throw Errors.notFound();
  const buffer = await readStorageFile(attachment.storageKey);
  return { attachment, buffer };
}

export async function deleteAttachment(ctx: TenantContext, attachmentId: string) {
  if (!can(ctx.role, 'attachments.write')) throw Errors.forbidden();
  const db = forCompany(ctx.companyId);
  const attachment = await db.attachment.findFirst({ where: { id: attachmentId } });
  if (!attachment) throw Errors.notFound();
  await db.attachment.delete({ where: { id: attachmentId } });
  await deleteStorageFile(attachment.storageKey);
  await writeAudit(db, ctx.companyId, {
    userId: ctx.userId,
    userEmail: ctx.userEmail,
    action: 'DELETE',
    entityType: 'Attachment',
    entityId: attachmentId,
    summary: `Suppression de la pièce jointe ${attachment.filename}`,
  });
}

// ---------------------------------------------------------------------------
// Notifications
// ---------------------------------------------------------------------------

export async function listNotifications(companyId: string, userId: string, limit = 15) {
  const db = forCompany(companyId);
  const [items, unread] = await Promise.all([
    db.notification.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: limit }),
    db.notification.count({ where: { userId, readAt: null } }),
  ]);
  return {
    unread,
    items: items.map((n) => ({
      id: n.id,
      type: n.type,
      title: n.title,
      body: n.body,
      link: n.link,
      readAt: n.readAt,
      createdAt: n.createdAt,
    })),
  };
}

export async function markNotificationRead(ctx: TenantContext, id: string) {
  const db = forCompany(ctx.companyId);
  await db.notification.updateMany({
    where: { id, userId: ctx.userId, readAt: null },
    data: { readAt: new Date() },
  });
}

export async function markAllNotificationsRead(ctx: TenantContext) {
  const db = forCompany(ctx.companyId);
  await db.notification.updateMany({
    where: { userId: ctx.userId, readAt: null },
    data: { readAt: new Date() },
  });
}

// ---------------------------------------------------------------------------
// Recherche globale & audit
// ---------------------------------------------------------------------------

export async function globalSearch(companyId: string, query: string) {
  const q = query.trim();
  if (q.length < 2) return { partners: [], documents: [], products: [] };
  const db = forCompany(companyId);
  const [partners, documents, products] = await Promise.all([
    db.partner.findMany({
      where: {
        OR: [
          { name: { contains: q, mode: 'insensitive' } },
          { ice: { contains: q } },
          { email: { contains: q, mode: 'insensitive' } },
        ],
      },
      select: { id: true, name: true, type: true, ice: true },
      take: 5,
    }),
    db.document.findMany({
      where: {
        OR: [
          { number: { contains: q, mode: 'insensitive' } },
          { partner: { name: { contains: q, mode: 'insensitive' } } },
        ],
      },
      select: {
        id: true,
        number: true,
        type: true,
        status: true,
        totalTtcCents: true,
        partner: { select: { name: true } },
      },
      orderBy: { issueDate: 'desc' },
      take: 5,
    }),
    db.product.findMany({
      where: { name: { contains: q, mode: 'insensitive' } },
      select: { id: true, name: true, priceHtCents: true },
      take: 5,
    }),
  ]);
  return {
    partners,
    documents: documents.map((d) => ({
      id: d.id,
      number: d.number,
      type: d.type,
      status: d.status,
      partnerName: d.partner.name,
      totalTtcCents: toCents(d.totalTtcCents),
    })),
    products: products.map((p) => ({ id: p.id, name: p.name, priceHtCents: toCents(p.priceHtCents) })),
  };
}

export async function listAuditLogs(
  companyId: string,
  query: { page?: number; entityType?: string; action?: string } = {},
) {
  const db = forCompany(companyId);
  const page = Math.max(1, query.page ?? 1);
  const pageSize = 50;
  const where = {
    ...(query.entityType ? { entityType: query.entityType } : {}),
    ...(query.action ? { action: query.action } : {}),
  };
  const [total, logs] = await Promise.all([
    db.auditLog.count({ where }),
    db.auditLog.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);
  return { items: logs, total, page, pageSize, pageCount: Math.max(1, Math.ceil(total / pageSize)) };
}

export async function logUserAction(
  companyId: string,
  user: { id: string; email: string },
  action: string,
  entityType: string,
  entityId: string,
  summary: string,
) {
  // Journalisation globale (ex. création de société) : client isolé + companyId explicite
  const db = forCompany(companyId);
  await writeAudit(db, companyId, {
    userId: user.id,
    userEmail: user.email,
    action: 'CREATE',
    entityType,
    entityId,
    summary,
  });
}

export { prisma };
