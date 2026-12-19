import type { FiscalYearStatus, Prisma } from '@prisma/client';
import type { TenantDb } from '@/lib/tenant';
import { forCompany } from '@/lib/tenant';
import { Errors } from '@/lib/errors';
import type { TenantContext } from '@/lib/authz';
import { can } from '@/lib/rbac';
import { writeAudit } from '@/lib/audit';
import { toCents } from '@/lib/money';
import { endOfYear, fiscalYearOf, startOfYear, todayDateOnly } from '@/lib/dates';
import { JOURNAL_CODES } from '@/lib/defaults';
import { fiscalYearSchema } from '@/lib/validation/schemas';
import { parseSchema } from '@/lib/validation/parse';
import { getRules, postEntry, rule } from '@/lib/services/accounting';

export interface FiscalYearRow {
  year: number;
  status: FiscalYearStatus;
  closedAt: Date | null;
  closedById: string | null;
  openingEntryId: string | null;
  hasActivity: boolean;
}

/** Liste les exercices connus (table FiscalYear + années présentes dans les écritures/documents). */
export async function listFiscalYears(companyId: string): Promise<FiscalYearRow[]> {
  const db = forCompany(companyId);
  const [rows, entries, documents] = await Promise.all([
    db.fiscalYear.findMany({ orderBy: { year: 'desc' } }),
    db.journalEntry.findMany({ select: { fiscalYear: true }, distinct: ['fiscalYear'] }),
    db.document.findMany({ select: { fiscalYear: true }, distinct: ['fiscalYear'] }),
  ]);
  const byYear = new Map<number, FiscalYearRow>();
  for (const r of rows) {
    byYear.set(r.year, {
      year: r.year,
      status: r.status,
      closedAt: r.closedAt,
      closedById: r.closedById,
      openingEntryId: r.openingEntryId,
      hasActivity: false,
    });
  }
  const activity = new Set<number>([
    ...entries.map((e) => e.fiscalYear),
    ...documents.map((d) => d.fiscalYear),
  ]);
  for (const year of activity) {
    if (!byYear.has(year)) {
      byYear.set(year, {
        year,
        status: 'OPEN',
        closedAt: null,
        closedById: null,
        openingEntryId: null,
        hasActivity: true,
      });
    }
  }
  for (const [year, row] of byYear) {
    row.hasActivity = activity.has(year);
  }
  return [...byYear.values()].sort((a, b) => b.year - a.year);
}

export async function getFiscalYear(companyId: string, year: number) {
  const db = forCompany(companyId);
  return db.fiscalYear.findFirst({ where: { year } });
}

async function accountClasses(db: TenantDb): Promise<Map<string, number>> {
  const accounts = await db.account.findMany({ select: { code: true, accountClass: true } });
  const map = new Map<string, number>();
  for (const a of accounts) map.set(a.code, a.accountClass);
  return map;
}

function classOf(map: Map<string, number>, code: string): number {
  return map.get(code) ?? Number(code[0]) ?? 0;
}

/** Soldes (débit - crédit) cumulés jusqu'à endDate, en repartant des derniers à-nouveaux. */
async function balancesThrough(db: TenantDb, endDate: Date): Promise<Map<string, number>> {
  const latestOpening = await db.journalEntry.findFirst({
    where: { journalCode: JOURNAL_CODES.OPENING, date: { lte: endDate } },
    orderBy: { date: 'desc' },
    select: { date: true },
  });
  const dateFilter: Prisma.DateTimeFilter = {
    ...(latestOpening ? { gte: latestOpening.date } : {}),
    lte: endDate,
  };
  const lines = await db.journalLine.findMany({
    where: { entry: { date: dateFilter } },
    select: { accountCode: true, debitCents: true, creditCents: true },
  });
  const balances = new Map<string, number>();
  for (const l of lines) {
    balances.set(
      l.accountCode,
      (balances.get(l.accountCode) ?? 0) + toCents(l.debitCents) - toCents(l.creditCents),
    );
  }
  return balances;
}

/**
 * Clôture un exercice :
 *  - refuse un exercice futur, déjà clôturé ou antérieur à un exercice déjà clôturé ;
 *  - écrit l'écriture de clôture (journal CL, 31/12) qui solde les classes 6 et 7 vers le compte de résultat ;
 *  - écrit les à-nouveaux (journal AN, 01/01 N+1) des soldes de bilan (classes 1 à 5) ;
 *  - verrouille ensuite toute création/modification d'écriture ou validation de document sur l'année.
 */
export async function closeFiscalYear(
  ctx: TenantContext,
  rawInput: unknown,
): Promise<{ year: number; closingEntryId: string | null; openingEntryId: string | null }> {
  if (!can(ctx.role, 'accounting.write')) throw Errors.forbidden();
  const data = parseSchema(fiscalYearSchema, rawInput);
  const year = data.year;
  const currentYear = fiscalYearOf(todayDateOnly());
  if (year > currentYear) throw Errors.badRequest('errors.fiscalYearNotClosable');
  const db = forCompany(ctx.companyId);
  return db.$transaction(
    async (tx) => {
      const tdb = tx as unknown as TenantDb;
      const existing = await tdb.fiscalYear.findFirst({ where: { year } });
      if (existing?.status === 'CLOSED') throw Errors.badRequest('errors.fiscalYearAlreadyClosed');
      const laterClosed = await tdb.fiscalYear.findFirst({
        where: { year: { gt: year }, status: 'CLOSED' },
        select: { year: true },
      });
      if (laterClosed) throw Errors.badRequest('errors.fiscalYearOrder');

      const rules = await getRules(tdb);
      const resultAccount = rule(rules, 'RESULT_CARRYFORWARD');
      const classes = await accountClasses(tdb);
      const endDate = endOfYear(year);
      const preBalances = await balancesThrough(tdb, endDate);

      const closingLines: {
        accountCode: string;
        label: string;
        debitCents: number;
        creditCents: number;
      }[] = [];
      for (const [code, balance] of [...preBalances.entries()].sort(([a], [b]) => a.localeCompare(b))) {
        if (balance === 0) continue;
        const cls = classOf(classes, code);
        if (cls !== 6 && cls !== 7) continue;
        if (balance > 0) {
          closingLines.push({
            accountCode: code,
            label: `Clôture exercice ${year}`,
            debitCents: 0,
            creditCents: balance,
          });
        } else {
          closingLines.push({
            accountCode: code,
            label: `Clôture exercice ${year}`,
            debitCents: -balance,
            creditCents: 0,
          });
        }
      }
      const totalDebit = closingLines.reduce((acc, l) => acc + l.debitCents, 0);
      const totalCredit = closingLines.reduce((acc, l) => acc + l.creditCents, 0);
      if (closingLines.length > 0 && totalDebit !== totalCredit) {
        if (totalDebit > totalCredit) {
          closingLines.push({
            accountCode: resultAccount,
            label: `Résultat de l'exercice ${year}`,
            debitCents: 0,
            creditCents: totalDebit - totalCredit,
          });
        } else {
          closingLines.push({
            accountCode: resultAccount,
            label: `Résultat de l'exercice ${year}`,
            debitCents: totalCredit - totalDebit,
            creditCents: 0,
          });
        }
      }

      let closingEntryId: string | null = null;
      if (closingLines.length > 0) {
        const closingEntry = await postEntry(tdb, ctx.companyId, {
          journalCode: JOURNAL_CODES.CLOSING,
          date: endDate,
          label: `Clôture de l'exercice ${year}`,
          createdById: ctx.userId,
          lines: closingLines,
        });
        closingEntryId = closingEntry.id;
      }

      // À-nouveaux : soldes de bilan après écriture de clôture (classes 1 à 5).
      let openingEntryId: string | null = null;
      const postCloseBalances = await balancesThrough(tdb, endDate);
      const openingLines: {
        accountCode: string;
        label: string;
        debitCents: number;
        creditCents: number;
      }[] = [];
      for (const [code, balance] of [...postCloseBalances.entries()].sort(([a], [b]) => a.localeCompare(b))) {
        if (balance === 0) continue;
        const cls = classOf(classes, code);
        if (cls === 6 || cls === 7) continue;
        if (balance > 0) {
          openingLines.push({
            accountCode: code,
            label: `À-nouveaux exercice ${year + 1}`,
            debitCents: balance,
            creditCents: 0,
          });
        } else {
          openingLines.push({
            accountCode: code,
            label: `À-nouveaux exercice ${year + 1}`,
            debitCents: 0,
            creditCents: -balance,
          });
        }
      }
      if (openingLines.length > 0) {
        const openingEntry = await postEntry(tdb, ctx.companyId, {
          journalCode: JOURNAL_CODES.OPENING,
          date: startOfYear(year + 1),
          label: `À-nouveaux de l'exercice ${year + 1}`,
          createdById: ctx.userId,
          lines: openingLines,
        });
        openingEntryId = openingEntry.id;
      }

      await tdb.fiscalYear.upsert({
        where: { companyId_year: { companyId: ctx.companyId, year } },
        create: {
          companyId: ctx.companyId,
          year,
          status: 'CLOSED',
          closedAt: new Date(),
          closedById: ctx.userId,
          openingEntryId,
        },
        update: {
          status: 'CLOSED',
          closedAt: new Date(),
          closedById: ctx.userId,
          openingEntryId,
        },
      });
      await tdb.fiscalYear.upsert({
        where: { companyId_year: { companyId: ctx.companyId, year: year + 1 } },
        create: { companyId: ctx.companyId, year: year + 1, status: 'OPEN' },
        update: {},
      });

      await writeAudit(tdb, ctx.companyId, {
        userId: ctx.userId,
        userEmail: ctx.userEmail,
        action: 'CLOSE_FISCAL_YEAR',
        entityType: 'FiscalYear',
        entityId: String(year),
        summary: `Clôture de l'exercice ${year}`,
        metadata: { year, closingEntryId, openingEntryId },
      });
      return { year, closingEntryId, openingEntryId };
    },
    { maxWait: 15000, timeout: 30000 },
  );
}
