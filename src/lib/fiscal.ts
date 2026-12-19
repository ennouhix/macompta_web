import type { TenantDb } from '@/lib/tenant';
import { AppError } from '@/lib/errors';

/** Vrai si l'exercice est clôturé (FiscalYear.status = CLOSED) pour la société courante. */
export async function isFiscalYearClosed(db: TenantDb, year: number): Promise<boolean> {
  const row = await db.fiscalYear.findFirst({
    where: { year, status: 'CLOSED' },
    select: { id: true },
  });
  return row !== null;
}

/** Refuse toute écriture ou validation sur un exercice clôturé. */
export async function assertFiscalYearOpen(db: TenantDb, year: number): Promise<void> {
  if (await isFiscalYearClosed(db, year)) {
    throw new AppError('errors.fiscalYearClosed');
  }
}
