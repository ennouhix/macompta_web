import { randomUUID } from 'node:crypto';
import type { EInvoiceEnv, Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { forCompany, type TenantDb } from '@/lib/tenant';
import { AppError, Errors } from '@/lib/errors';
import type { TenantContext } from '@/lib/authz';
import { can } from '@/lib/rbac';
import { writeAudit } from '@/lib/audit';
import { toCents } from '@/lib/money';
import { formatDateOnly } from '@/lib/dates';
import { writeStorageFile } from '@/lib/storage';

/**
 * Socle de facturation électronique.
 *
 * AUCUN appel réseau réel vers la DGI n'est effectué. Aucun format officiel n'est présumé :
 * le MockProvider produit un payload interne de démonstration. Une implémentation réelle
 * devra être ajoutée lorsque la DGI publiera ses spécifications (voir docs/A_VERIFIER.md).
 */

export interface EInvoiceBuildInput {
  company: {
    name: string;
    ice: string | null;
    ifNumber: string | null;
    rc: string | null;
    patente: string | null;
    cnss: string | null;
    address: string | null;
    city: string | null;
  };
  buyer: {
    name: string;
    ice: string | null;
    ifNumber: string | null;
    rc: string | null;
    address: string | null;
  };
  invoice: {
    id: string;
    number: string;
    issueDate: Date;
    dueDate: Date | null;
    currency: string;
    totalHtCents: number;
    totalVatCents: number;
    totalTtcCents: number;
  };
  lines: {
    description: string;
    quantity: string;
    unit: string;
    priceHtCents: number;
    taxName: string;
    taxRateBps: number;
    lineSubtotalCents: number;
    lineTaxCents: number;
    lineTotalCents: number;
  }[];
  environment: EInvoiceEnv;
}

export interface EInvoiceSendResult {
  outcome: 'ACCEPTED' | 'REJECTED' | 'ERROR';
  externalId?: string;
  message?: string;
  raw: unknown;
}

export interface EInvoiceProvider {
  readonly name: string;
  buildPayload(input: EInvoiceBuildInput): Record<string, unknown>;
  send(payload: Record<string, unknown>): Promise<EInvoiceSendResult>;
  parseResponse(raw: unknown): EInvoiceSendResult;
  checkStatus(
    externalId: string,
  ): Promise<{ status: 'ACCEPTED' | 'REJECTED' | 'PENDING' | 'UNKNOWN'; raw: unknown }>;
}

export type MockMode = 'accept' | 'reject' | 'network-error';

export class MockProvider implements EInvoiceProvider {
  readonly name = 'mock';
  private readonly statuses = new Map<string, 'ACCEPTED' | 'REJECTED'>();

  constructor(private readonly options: { mode?: MockMode } = {}) {}

  buildPayload(input: EInvoiceBuildInput): Record<string, unknown> {
    // Payload interne de simulation — ne prétend PAS être un format DGI officiel.
    return {
      provider: 'mock',
      format: 'macompta-mock-v1',
      official: false,
      environment: input.environment,
      invoice: {
        id: input.invoice.id,
        number: input.invoice.number,
        issueDate: formatDateOnly(input.invoice.issueDate),
        dueDate: input.invoice.dueDate ? formatDateOnly(input.invoice.dueDate) : null,
        currency: input.invoice.currency,
        totals: {
          htCents: input.invoice.totalHtCents,
          vatCents: input.invoice.totalVatCents,
          ttcCents: input.invoice.totalTtcCents,
        },
      },
      seller: input.company,
      buyer: input.buyer,
      lines: input.lines,
    };
  }

  async send(payload: Record<string, unknown>): Promise<EInvoiceSendResult> {
    const mode = this.options.mode ?? (process.env.EINVOICE_MOCK_MODE as MockMode | undefined) ?? 'accept';
    if (mode === 'network-error') {
      throw new Error('MOCK_NETWORK_ERROR: passerelle de démonstration indisponible');
    }
    if (mode === 'reject') {
      return this.parseResponse({ code: 'MOCK_REJECTED', message: 'Rejet simulé (mode test)' });
    }
    const buyer = payload.buyer as { ice?: string | null } | undefined;
    if (!buyer?.ice) {
      return this.parseResponse({
        code: 'MISSING_BUYER_ICE',
        message: 'ICE acheteur manquant (règle de simulation)',
      });
    }
    const externalId = `MOCK-${randomUUID()}`;
    this.statuses.set(externalId, 'ACCEPTED');
    return {
      outcome: 'ACCEPTED',
      externalId,
      message: 'Accepté (simulation)',
      raw: {
        code: 'ACCEPTED',
        externalId,
        message: 'Accepté (simulation)',
        receivedAt: new Date().toISOString(),
      },
    };
  }

  parseResponse(raw: unknown): EInvoiceSendResult {
    const r = (raw ?? {}) as { code?: string; externalId?: string; id?: string; message?: string };
    if (r.code === 'ACCEPTED') {
      return { outcome: 'ACCEPTED', externalId: r.externalId ?? r.id, message: r.message, raw };
    }
    if (r.code === 'REJECTED' || r.code === 'MOCK_REJECTED' || r.code === 'MISSING_BUYER_ICE') {
      return { outcome: 'REJECTED', message: r.message ?? 'Rejet', raw };
    }
    return { outcome: 'ERROR', message: r.message ?? 'Réponse illisible', raw };
  }

  async checkStatus(
    externalId: string,
  ): Promise<{ status: 'ACCEPTED' | 'REJECTED' | 'PENDING' | 'UNKNOWN'; raw: unknown }> {
    const s = this.statuses.get(externalId);
    return { status: s ?? 'UNKNOWN', raw: { externalId, simulated: true } };
  }
}

const providers = new Map<string, EInvoiceProvider>([['mock', new MockProvider()]]);

export function getProvider(name: string = 'mock'): EInvoiceProvider {
  const provider = providers.get(name);
  if (!provider) throw new AppError('errors.providerUnknown');
  return provider;
}

export function registerProvider(provider: EInvoiceProvider): void {
  providers.set(provider.name, provider);
}

async function buildPayloadForLog(
  db: TenantDb,
  companyId: string,
  documentId: string,
  environment: EInvoiceEnv,
  provider: EInvoiceProvider,
): Promise<Record<string, unknown>> {
  const company = await prisma.company.findUniqueOrThrow({ where: { id: companyId } });
  const doc = await db.document.findFirst({
    where: { id: documentId },
    include: { partner: true, lines: { orderBy: { position: 'asc' } } },
  });
  if (!doc) throw new AppError('errors.notFound');
  if (
    doc.type !== 'INVOICE' ||
    !['VALIDATED', 'PARTIALLY_PAID', 'PAID'].includes(doc.status) ||
    !doc.number
  ) {
    throw new AppError('errors.einvoiceNotValidatedInvoice');
  }
  return provider.buildPayload({
    company: {
      name: company.name,
      ice: company.ice,
      ifNumber: company.ifNumber,
      rc: company.rc,
      patente: company.patente,
      cnss: company.cnss,
      address: company.address,
      city: company.city,
    },
    buyer: {
      name: doc.partner.name,
      ice: doc.partner.ice,
      ifNumber: doc.partner.ifNumber,
      rc: doc.partner.rc,
      address: doc.partner.address,
    },
    invoice: {
      id: doc.id,
      number: doc.number,
      issueDate: doc.issueDate,
      dueDate: doc.dueDate,
      currency: doc.currency,
      totalHtCents: toCents(doc.totalHtCents),
      totalVatCents: toCents(doc.totalVatCents),
      totalTtcCents: toCents(doc.totalTtcCents),
    },
    lines: doc.lines.map((l) => ({
      description: l.description,
      quantity: l.quantity.toString(),
      unit: l.unit,
      priceHtCents: toCents(l.priceHtCents),
      taxName: l.taxName,
      taxRateBps: l.taxRateBps,
      lineSubtotalCents: toCents(l.lineSubtotalCents),
      lineTaxCents: toCents(l.lineTaxCents),
      lineTotalCents: toCents(l.lineTotalCents),
    })),
    environment,
  });
}

/** Archive le payload/la réponse sur disque (stockage local) en complément de la base. */
export async function archiveEInvoice(
  companyId: string,
  logId: string,
  attempt: number,
  content: Record<string, unknown>,
): Promise<string> {
  const key = `einvoice/${companyId}/${logId}-tentative-${attempt}.json`;
  await writeStorageFile(key, JSON.stringify(content, null, 2));
  return key;
}

export interface EInvoiceProcessSummary {
  processed: number;
  accepted: number;
  rejected: number;
  errors: number;
  skipped: number;
}

/**
 * Traite les envois en attente. Concurrence sûre : chaque ligne est réservée atomiquement
 * (updateMany conditionnel) avant envoi ; une facture acceptée/rejetée n'est jamais renvoyée.
 */
export async function processPendingEInvoices(
  opts: { now?: Date; provider?: EInvoiceProvider; companyId?: string; limit?: number } = {},
): Promise<EInvoiceProcessSummary> {
  const now = opts.now ?? new Date();
  const provider = opts.provider ?? getProvider('mock');
  const summary: EInvoiceProcessSummary = { processed: 0, accepted: 0, rejected: 0, errors: 0, skipped: 0 };
  const candidates = await prisma.eInvoiceLog.findMany({
    where: {
      status: { in: ['PENDING', 'ERROR'] },
      ...(opts.companyId ? { companyId: opts.companyId } : {}),
    },
    orderBy: { createdAt: 'asc' },
    take: opts.limit ?? 100,
  });
  for (const log of candidates) {
    if (log.attempts >= log.maxAttempts) {
      summary.skipped++;
      continue;
    }
    if (log.nextAttemptAt && log.nextAttemptAt.getTime() > now.getTime()) {
      summary.skipped++;
      continue;
    }
    // Réservation atomique : un seul worker peut passer PENDING/ERROR → SENDING
    const claim = await prisma.eInvoiceLog.updateMany({
      where: { id: log.id, status: { in: ['PENDING', 'ERROR'] }, attempts: { lt: log.maxAttempts } },
      data: { status: 'SENDING', attempts: { increment: 1 } },
    });
    if (claim.count !== 1) {
      summary.skipped++;
      continue;
    }
    const attempt = log.attempts + 1;
    const db = forCompany(log.companyId);
    try {
      const company = await prisma.company.findUniqueOrThrow({ where: { id: log.companyId } });
      const payload = await buildPayloadForLog(db, log.companyId, log.documentId, log.environment, provider);
      let archivedPath = await archiveEInvoice(log.companyId, log.id, attempt, { payload });
      await prisma.eInvoiceLog.update({
        where: { id: log.id },
        data: { payload: payload as Prisma.InputJsonValue, archivedPath },
      });
      let result: EInvoiceSendResult;
      try {
        const raw = await provider.send(payload);
        result =
          raw && typeof raw === 'object' && 'outcome' in raw && 'raw' in raw
            ? raw
            : provider.parseResponse(raw);
      } catch (err) {
        result = {
          outcome: 'ERROR',
          message: err instanceof Error ? err.message : 'Erreur réseau',
          raw: { error: err instanceof Error ? err.message : String(err) },
        };
      }
      archivedPath = await archiveEInvoice(log.companyId, log.id, attempt, {
        payload,
        response: result.raw,
        outcome: result.outcome,
      });
      if (result.outcome === 'ERROR') {
        const exhausted = attempt >= log.maxAttempts;
        // Backoff exponentiel : base * 2^(tentative-1), plafonné à 24 h
        const delayMinutes = Math.min(24 * 60, company.einvoiceRetryBaseMinutes * 2 ** (attempt - 1));
        const nextAttemptAt = exhausted ? null : new Date(now.getTime() + delayMinutes * 60_000);
        await prisma.eInvoiceLog.update({
          where: { id: log.id },
          data: {
            status: 'ERROR',
            lastError: result.message ?? 'Erreur réseau',
            response: result.raw as Prisma.InputJsonValue,
            nextAttemptAt,
            archivedPath,
          },
        });
        summary.errors++;
      } else {
        await prisma.eInvoiceLog.update({
          where: { id: log.id },
          data: {
            status: result.outcome,
            externalId: result.externalId ?? null,
            lastError: result.outcome === 'REJECTED' ? (result.message ?? 'Rejet') : null,
            response: result.raw as Prisma.InputJsonValue,
            nextAttemptAt: null,
            sentAt: now,
            archivedPath,
          },
        });
        if (result.outcome === 'ACCEPTED') summary.accepted++;
        else summary.rejected++;
      }
      await writeAudit(db, log.companyId, {
        userId: null,
        userEmail: 'system:cron',
        action: 'SEND',
        entityType: 'EInvoiceLog',
        entityId: log.id,
        summary: `Facturation électronique (${provider.name}/${log.environment}) tentative ${attempt} : ${result.outcome}`,
        metadata: { attempt, outcome: result.outcome, externalId: result.externalId ?? null },
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const exhausted = attempt >= log.maxAttempts;
      await prisma.eInvoiceLog.update({
        where: { id: log.id },
        data: {
          status: 'ERROR',
          lastError: message,
          response: { error: message } as Prisma.InputJsonValue,
          nextAttemptAt: exhausted ? null : new Date(now.getTime() + 15 * 60_000),
        },
      });
      summary.errors++;
    }
    summary.processed++;
  }
  return summary;
}

/** Remise en file manuelle d'un envoi en erreur (jamais pour un rejet ou un succès). */
export async function retryEInvoice(ctx: TenantContext, logId: string): Promise<void> {
  if (!can(ctx.role, 'einvoice.manage')) throw Errors.forbidden();
  const db = forCompany(ctx.companyId);
  const log = await db.eInvoiceLog.findFirst({ where: { id: logId } });
  if (!log) throw Errors.notFound();
  if (log.status !== 'ERROR') throw new AppError('errors.einvoiceNotRetryable');
  await db.eInvoiceLog.update({
    where: { id: logId },
    data: {
      status: 'PENDING',
      nextAttemptAt: new Date(),
      ...(log.attempts >= log.maxAttempts ? { maxAttempts: log.attempts + 3 } : {}),
    },
  });
  await writeAudit(db, ctx.companyId, {
    userId: ctx.userId,
    userEmail: ctx.userEmail,
    action: 'SEND',
    entityType: 'EInvoiceLog',
    entityId: log.id,
    summary: 'Remise en file manuelle de la facture électronique',
  });
}

export async function getEInvoiceLogs(companyId: string) {
  const db = forCompany(companyId);
  const logs = await db.eInvoiceLog.findMany({
    include: {
      document: { select: { id: true, number: true, partner: { select: { name: true, ice: true } } } },
    },
    orderBy: [{ createdAt: 'desc' }],
    take: 100,
  });
  return logs.map((l) => ({
    id: l.id,
    documentId: l.documentId,
    documentNumber: l.document.number,
    partnerName: l.document.partner.name,
    partnerIce: l.document.partner.ice,
    provider: l.provider,
    environment: l.environment,
    status: l.status,
    attempts: l.attempts,
    maxAttempts: l.maxAttempts,
    nextAttemptAt: l.nextAttemptAt,
    externalId: l.externalId,
    lastError: l.lastError,
    archivedPath: l.archivedPath,
    createdAt: l.createdAt,
    updatedAt: l.updatedAt,
  }));
}

export async function getEInvoiceDashboard(companyId: string) {
  const logs = await getEInvoiceLogs(companyId);
  const counts = { PENDING: 0, SENDING: 0, SENT: 0, ACCEPTED: 0, REJECTED: 0, ERROR: 0 };
  let exhausted = 0;
  for (const l of logs) {
    counts[l.status]++;
    if (l.status === 'ERROR' && l.nextAttemptAt === null) exhausted++;
  }
  const terminal = counts.ACCEPTED + counts.REJECTED;
  const successRate = terminal > 0 ? Math.round((counts.ACCEPTED / terminal) * 1000) / 10 : null;
  const company = await prisma.company.findUniqueOrThrow({ where: { id: companyId } });
  return {
    logs,
    counts,
    exhausted,
    successRate,
    settings: {
      einvoiceEnabled: company.einvoiceEnabled,
      einvoiceEnv: company.einvoiceEnv,
      einvoiceMaxAttempts: company.einvoiceMaxAttempts,
      einvoiceRetryBaseMinutes: company.einvoiceRetryBaseMinutes,
    },
  };
}
