import { Prisma } from '@prisma/client';
import { prisma } from './db';

/**
 * Couche d'accès isolée par société.
 *
 * Toute table métier porte `companyId`. `forCompany(companyId)` retourne un client Prisma étendu qui :
 *  - injecte `companyId` dans tous les `where` (lecture, agrégation, mise à jour, suppression) ;
 *  - force `companyId` dans tous les `data` de création ;
 *  - refuse toute tentative de lire/écrire une ligne d'une autre société (P2025 / résultat vide).
 *
 * Les modèles globaux (User, Company, PasswordResetToken) ne sont pas concernés et ne doivent
 * jamais être utilisés pour lire des données métier.
 */
export const TENANT_MODELS = new Set([
  'Membership',
  'Partner',
  'BankAccount',
  'Product',
  'Tax',
  'Sequence',
  'Document',
  'DocumentLine',
  'Payment',
  'PaymentInstrument',
  'InstrumentEvent',
  'Allocation',
  'Account',
  'AccountingRule',
  'JournalSequence',
  'JournalEntry',
  'JournalLine',
  'VatReport',
  'ReportRubrique',
  'EInvoiceLog',
  'AuditLog',
  'Attachment',
  'Notification',
  'FiscalYear',
]);

const READ_OPS = new Set([
  'findFirst',
  'findFirstOrThrow',
  'findMany',
  'findUnique',
  'findUniqueOrThrow',
  'count',
  'aggregate',
  'groupBy',
]);
const WHERE_WRITE_OPS = new Set(['update', 'updateMany', 'delete', 'deleteMany']);

export class TenantViolationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TenantViolationError';
  }
}

type AnyArgs = Record<string, any>;

function withCompanyInWhere(args: AnyArgs | undefined, companyId: string): AnyArgs {
  const where = args?.where ?? {};
  if (where && typeof where === 'object' && 'companyId' in where && where.companyId !== companyId) {
    throw new TenantViolationError('Tentative de filtrage sur une autre société');
  }
  return { ...(args ?? {}), where: { ...where, companyId } };
}

function withCompanyInData(data: AnyArgs, companyId: string): AnyArgs {
  if (data.companyId !== undefined && data.companyId !== companyId) {
    throw new TenantViolationError('Tentative de création pour une autre société');
  }
  return { ...data, companyId };
}

export function makeTenantExtension(companyId: string) {
  if (!companyId || typeof companyId !== 'string') throw new TenantViolationError('companyId requis');
  return Prisma.defineExtension({
    name: 'tenant-isolation',
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          if (!model || !TENANT_MODELS.has(model)) {
            return query(args);
          }
          const a = (args ?? {}) as AnyArgs;
          let next: AnyArgs;
          if (READ_OPS.has(operation) || WHERE_WRITE_OPS.has(operation) || operation === 'upsert') {
            next = withCompanyInWhere(a, companyId);
            if (operation === 'upsert') {
              next.create = withCompanyInData(a.create ?? {}, companyId);
              if (a.update && typeof a.update === 'object') {
                if (a.update.companyId !== undefined && a.update.companyId !== companyId) {
                  throw new TenantViolationError('Tentative de modification de companyId');
                }
                const { companyId: _ignored, ...rest } = a.update;
                next.update = rest;
              }
            }
          } else if (operation === 'create') {
            next = { ...a, data: withCompanyInData(a.data ?? {}, companyId) };
          } else if (operation === 'createMany' || operation === 'createManyAndReturn') {
            const data = Array.isArray(a.data)
              ? a.data.map((d: AnyArgs) => withCompanyInData(d, companyId))
              : withCompanyInData(a.data ?? {}, companyId);
            next = { ...a, data };
          } else {
            next = a;
          }
          return query(next);
        },
      },
    },
  });
}

/** Retourne le client Prisma isolé pour une société. À utiliser dans TOUS les services métier. */
export function forCompany(companyId: string) {
  return prisma.$extends(makeTenantExtension(companyId));
}

export type TenantDb = ReturnType<typeof forCompany>;
