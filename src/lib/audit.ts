import type { Prisma } from '@prisma/client';

export type AuditAction =
  | 'CREATE'
  | 'UPDATE'
  | 'DELETE'
  | 'VALIDATE'
  | 'CANCEL'
  | 'CONVERT'
  | 'SEND'
  | 'PAYMENT'
  | 'TRANSITION'
  | 'LOGIN'
  | 'SETTINGS'
  | 'CLOSE_FISCAL_YEAR'
  | 'PURGE';

export interface AuditInput {
  userId?: string | null;
  userEmail?: string | null;
  action: AuditAction;
  entityType: string;
  entityId: string;
  summary: string;
  metadata?: Record<string, unknown>;
  ip?: string | null;
}

export interface AuditSink {
  auditLog: { create: (args: any) => Promise<unknown> };
}

/**
 * Journal d'audit (qui, quoi, quand). `companyId` est toujours écrit explicitement
 * (et contrôlé par la couche tenant si `client` est un client isolé).
 */
export async function writeAudit(client: AuditSink, companyId: string, input: AuditInput): Promise<void> {
  await client.auditLog.create({
    data: {
      companyId,
      userId: input.userId ?? null,
      userEmail: input.userEmail ?? null,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      summary: input.summary,
      metadata: (input.metadata ?? undefined) as Prisma.InputJsonValue | undefined,
      ip: input.ip ?? null,
    },
  });
}

export interface PlatformAuditInput {
  companyId: string;
  companyName: string;
  userId?: string | null;
  userEmail?: string | null;
  action: AuditAction;
  entityType: string;
  entityId: string;
  summary: string;
  metadata?: Record<string, unknown>;
  ip?: string | null;
}

/**
 * Audit plateforme global : conservé après la suppression d'une société
 * (aucune clé étrangère vers Company, donc non supprimé en cascade).
 */
export async function writePlatformAudit(
  input: PlatformAuditInput,
  client?: { platformAuditLog: { create: (args: { data: Record<string, unknown> }) => Promise<unknown> } },
): Promise<void> {
  const sink = client ?? (await import('@/lib/db')).prisma;
  await sink.platformAuditLog.create({
    data: {
      companyId: input.companyId,
      companyName: input.companyName,
      userId: input.userId ?? null,
      userEmail: input.userEmail ?? null,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      summary: input.summary,
      metadata: (input.metadata ?? undefined) as Prisma.InputJsonValue | undefined,
      ip: input.ip ?? null,
    } as never,
  });
}
