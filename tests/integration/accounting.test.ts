import { beforeAll, describe, expect, it } from 'vitest';
import { resetDb, testPrisma } from '../helpers/db';
import {
  asCtx,
  findTax,
  makeClient,
  makeDocument,
  makeSupplier,
  makeValidatedInvoice,
  setupTestCompany,
  type TestCompany,
} from '../helpers/fixtures';
import {
  accountMovements,
  getJournalEntries,
  getLedger,
  getRules,
  getTrialBalance,
  postEntry,
} from '@/lib/services/accounting';
import { validateDocument } from '@/lib/services/documents';
import { createPayment } from '@/lib/services/payments';
import { forCompany } from '@/lib/tenant';
import { parseDateOnly } from '@/lib/dates';
import { toCents } from '@/lib/money';
import { createAccount, updateAccountingRule, updateSequence } from '@/lib/services/catalog';

let c: TestCompany;
let clientId: string;
let supplierId: string;
let t20: string;
let d20: string;
let d10: string;
let invoiceId: string;

function sumLines(entry: { lines: { debitCents: bigint; creditCents: bigint }[] }) {
  return entry.lines.reduce(
    (acc, l) => ({ debit: acc.debit + toCents(l.debitCents), credit: acc.credit + toCents(l.creditCents) }),
    { debit: 0, credit: 0 },
  );
}

beforeAll(async () => {
  await resetDb();
  c = await setupTestCompany({ vatRegime: 'DEBITS' });
  clientId = (await makeClient(c.ctx, 'Client Compta', '001525487000061')).id;
  supplierId = (await makeSupplier(c.ctx, 'Fournisseur Compta', '001525487000062')).id;
  t20 = (await findTax(c.companyId, 'COLLECTED', { category: 'STANDARD', rateBps: 2000 })).id;
  d20 = (await findTax(c.companyId, 'DEDUCTIBLE', { category: 'STANDARD', rateBps: 2000 })).id;
  d10 = (await findTax(c.companyId, 'DEDUCTIBLE', { category: 'STANDARD', rateBps: 1000 })).id;
});

describe('écritures comptables automatiques', () => {
  it('validation d’une facture de vente : débit client, crédit vente et TVA', async () => {
    const inv = await makeValidatedInvoice(c.ctx, {
      partnerId: clientId,
      taxId: t20,
      priceHt: '1000',
      issueDate: '2026-05-10',
      dueDate: '2026-06-10',
    });
    invoiceId = inv.id;
    const entries = await getJournalEntries(c.companyId, { journalCode: 'VE' });
    expect(entries).toHaveLength(1);
    expect(entries[0].number).toBe('VE-2026-0001');
    expect(entries[0].documentId).toBe(inv.id);
    const byAccount = new Map(entries[0].lines.map((l) => [l.accountCode, l]));
    expect(byAccount.get('3421')).toMatchObject({ debitCents: 120000, creditCents: 0 });
    expect(byAccount.get('7111')).toMatchObject({ debitCents: 0, creditCents: 100000 });
    expect(byAccount.get('4451')).toMatchObject({ debitCents: 0, creditCents: 20000 });
    expect(
      sumLines({
        lines: entries[0].lines.map((l) => ({
          debitCents: BigInt(l.debitCents),
          creditCents: BigInt(l.creditCents),
        })),
      }),
    ).toEqual({
      debit: 120000,
      credit: 120000,
    });
  });

  it('avoir : contre-passation vente et TVA, crédit client', async () => {
    const cn = await makeDocument(c.ctx, {
      type: 'CREDIT_NOTE',
      partnerId: clientId,
      taxId: t20,
      priceHt: '500',
      issueDate: '2026-05-12',
      originalInvoiceId: invoiceId,
    });
    const v = await validateDocument(c.ctx, cn.id);
    const entries = await getJournalEntries(c.companyId, { journalCode: 'VE' });
    expect(entries).toHaveLength(2);
    const entry = entries.find((e) => e.documentId === cn.id)!;
    expect(entry.number).toBe('VE-2026-0002');
    expect(v.number).toMatch(/^AV\/2026\//);
    const byAccount = new Map(entry.lines.map((l) => [l.accountCode, l]));
    expect(byAccount.get('7111')).toMatchObject({ debitCents: 50000, creditCents: 0 });
    expect(byAccount.get('4451')).toMatchObject({ debitCents: 10000, creditCents: 0 });
    expect(byAccount.get('3421')).toMatchObject({ debitCents: 0, creditCents: 60000 });
  });

  it('facture d’achat : charges, immobilisations et TVA récupérable ventilées', async () => {
    const pi = await makeValidatedInvoice(c.ctx, {
      type: 'PURCHASE_INVOICE',
      partnerId: supplierId,
      taxId: d20,
      priceHt: '1000',
      isAsset: true,
      issueDate: '2026-05-11',
      extraLines: [{ description: 'Fournitures', quantity: '1', priceHt: '500', taxId: d10, isAsset: false }],
    });
    const entries = await getJournalEntries(c.companyId, { journalCode: 'AC' });
    expect(entries).toHaveLength(1);
    expect(entries[0].number).toBe('AC-2026-0001');
    expect(entries[0].documentId).toBe(pi.id);
    const byAccount = new Map(entries[0].lines.map((l) => [l.accountCode, l]));
    expect(byAccount.get('2311')).toMatchObject({ debitCents: 100000, creditCents: 0 });
    expect(byAccount.get('6111')).toMatchObject({ debitCents: 50000, creditCents: 0 });
    expect(byAccount.get('3452')).toMatchObject({ debitCents: 20000, creditCents: 0 });
    expect(byAccount.get('3451')).toMatchObject({ debitCents: 5000, creditCents: 0 });
    expect(byAccount.get('4411')).toMatchObject({ debitCents: 0, creditCents: 175000 });
  });

  it('paiement : débit banque, crédit client (soldes), comptes espèces et transit', async () => {
    await createPayment(c.ctx, {
      direction: 'INBOUND',
      partnerId: clientId,
      date: '2026-05-15',
      amount: '600',
      method: 'VIREMENT',
      reference: 'VIR-COMPTA',
      allocations: [{ documentId: invoiceId, amount: '600' }],
    });
    const entries = await getJournalEntries(c.companyId, { journalCode: 'BQ' });
    expect(entries).toHaveLength(1);
    expect(entries[0].number).toBe('BQ-2026-0001');
    const byAccount = new Map(entries[0].lines.map((l) => [l.accountCode, l]));
    expect(byAccount.get('5141')).toMatchObject({ debitCents: 60000, creditCents: 0 });
    expect(byAccount.get('3421')).toMatchObject({ debitCents: 0, creditCents: 60000 });
  });

  it('toutes les écritures de la base sont équilibrées (contrôle SQL global)', async () => {
    const unbalanced = await testPrisma.$queryRawUnsafe<Array<{ id: string; debit: bigint; credit: bigint }>>(
      `SELECT e.id, COALESCE(SUM(l."debitCents"), 0) AS debit, COALESCE(SUM(l."creditCents"), 0) AS credit
       FROM "JournalEntry" e LEFT JOIN "JournalLine" l ON l."entryId" = e.id
       GROUP BY e.id
       HAVING COALESCE(SUM(l."debitCents"), 0) <> COALESCE(SUM(l."creditCents"), 0) OR COALESCE(SUM(l."debitCents"), 0) = 0`,
    );
    expect(unbalanced).toEqual([]);
    const entries = await testPrisma.journalEntry.findMany({
      where: { companyId: c.companyId },
      include: { lines: true },
    });
    expect(entries.length).toBeGreaterThanOrEqual(4);
    for (const e of entries) {
      const tot = sumLines(e);
      expect(tot.debit, `écriture ${e.number}`).toBe(tot.credit);
      expect(tot.debit).toBeGreaterThan(0);
    }
  });
});

describe('grand livre, balance, journal', () => {
  it('grand livre du compte client : solde soldé après avoir et paiement', async () => {
    const ledger = await getLedger(c.companyId, { accountCode: '3421' });
    expect(ledger).toHaveLength(1);
    const acc = ledger[0];
    expect(acc.totalDebit).toBe(120000);
    expect(acc.totalCredit).toBe(120000);
    expect(acc.closingBalance).toBe(0);
    expect(acc.lines).toHaveLength(3);
  });

  it('grand livre avec dates d’ouverture (from) : report du solde antérieur', async () => {
    const ledger = await getLedger(c.companyId, {
      accountCode: '3421',
      from: parseDateOnly('2026-05-12'),
      to: parseDateOnly('2026-05-31'),
    });
    const acc = ledger[0];
    expect(acc.openingDebit).toBe(120000);
    expect(acc.openingCredit).toBe(0);
    expect(acc.totalCredit).toBe(120000);
    expect(acc.closingBalance).toBe(0);
    expect(acc.lines).toHaveLength(2);
  });

  it('balance générale : total débits = total crédits, soldes par compte', async () => {
    const rows = await getTrialBalance(c.companyId);
    const totalClosingDebit = rows.reduce((a, r) => a + r.closingDebit, 0);
    const totalClosingCredit = rows.reduce((a, r) => a + r.closingCredit, 0);
    expect(totalClosingDebit).toBe(totalClosingCredit);
    const periodDebit = rows.reduce((a, r) => a + r.periodDebit, 0);
    const periodCredit = rows.reduce((a, r) => a + r.periodCredit, 0);
    expect(periodDebit).toBe(periodCredit);
    expect(periodDebit).toBe(415000);
    const map = new Map(rows.map((r) => [r.accountCode, r]));
    expect(map.get('3421')).toMatchObject({ closingDebit: 0, closingCredit: 0 });
    expect(map.get('7111')).toMatchObject({ periodDebit: 50000, periodCredit: 100000, closingCredit: 50000 });
    expect(map.get('4451')).toMatchObject({ periodDebit: 10000, periodCredit: 20000, closingCredit: 10000 });
    expect(map.get('4411')).toMatchObject({ closingCredit: 175000 });
    expect(map.get('2311')).toMatchObject({ closingDebit: 100000 });
    expect(map.get('5141')).toMatchObject({ closingDebit: 60000 });
  });

  it('mouvements par compte sur période (utilisé par le contrôle TVA)', async () => {
    const vatCollected = await accountMovements(
      c.companyId,
      ['4451'],
      parseDateOnly('2026-05-01'),
      parseDateOnly('2026-05-31'),
    );
    expect(vatCollected).toEqual({ debit: 10000, credit: 20000 });
  });

  it('filtre du journal par période et code journal', async () => {
    const journal = await getJournalEntries(c.companyId, {
      from: parseDateOnly('2026-05-11'),
      to: parseDateOnly('2026-05-31'),
      journalCode: 'VE',
    });
    expect(journal).toHaveLength(1);
    expect(journal[0].number).toBe('VE-2026-0002');
  });
});

describe('intégrité, concurrence et configuration', () => {
  it('refuse une écriture déséquilibrée côté service', async () => {
    const db = forCompany(c.companyId);
    await expect(
      postEntry(db, c.companyId, {
        journalCode: 'OD',
        date: parseDateOnly('2026-05-20'),
        label: 'Déséquilibre',
        lines: [
          { accountCode: '3421', label: 'x', debitCents: 1000, creditCents: 0 },
          { accountCode: '7111', label: 'x', debitCents: 0, creditCents: 900 },
        ],
      }),
    ).rejects.toThrow(/journalUnbalanced/);
    await expect(
      postEntry(db, c.companyId, {
        journalCode: 'OD',
        date: parseDateOnly('2026-05-20'),
        label: 'Ligne double sens',
        lines: [{ accountCode: '3421', label: 'x', debitCents: 1000, creditCents: 1000 }],
      }),
    ).rejects.toThrow(/journalUnbalanced/);
  });

  it('le trigger PostgreSQL différé rejette une écriture déséquilibrée insérée directement', async () => {
    await expect(
      testPrisma.$transaction(async (tx) => {
        await tx.journalEntry.create({
          data: {
            companyId: c.companyId,
            journalCode: 'OD',
            number: 'OD-UNBALANCED-TRIGGER',
            date: parseDateOnly('2026-05-20'),
            fiscalYear: 2026,
            label: 'Écriture déséquilibrée',
            lines: {
              create: [
                {
                  companyId: c.companyId,
                  accountCode: '3421',
                  label: 'x',
                  debitCents: 1000n,
                  creditCents: 0n,
                },
              ],
            },
          },
        });
      }),
    ).rejects.toThrow(/JOURNAL_UNBALANCED/);
    expect(await testPrisma.journalEntry.count({ where: { number: 'OD-UNBALANCED-TRIGGER' } })).toBe(0);
  });

  it('contraintes CHECK sur les lignes : pas de montant négatif ni des deux côtés', async () => {
    const entry = await testPrisma.journalEntry.create({
      data: {
        companyId: c.companyId,
        journalCode: 'OD',
        number: 'OD-CHECK-TEST',
        date: parseDateOnly('2026-05-20'),
        fiscalYear: 2026,
        label: 'Test check',
        lines: {
          create: [
            { companyId: c.companyId, accountCode: '3421', label: 'ok', debitCents: 100n, creditCents: 0n },
            { companyId: c.companyId, accountCode: '7111', label: 'ok', debitCents: 0n, creditCents: 100n },
          ],
        },
      },
    });
    await expect(
      testPrisma.journalLine.create({
        data: {
          companyId: c.companyId,
          entryId: entry.id,
          accountCode: '3421',
          label: 'bad',
          debitCents: -5n,
          creditCents: 0n,
        },
      }),
    ).rejects.toThrow();
    await expect(
      testPrisma.journalLine.create({
        data: {
          companyId: c.companyId,
          entryId: entry.id,
          accountCode: '3421',
          label: 'bad',
          debitCents: 5n,
          creditCents: 5n,
        },
      }),
    ).rejects.toThrow();
    // Une écriture valide reste en base ; le trigger interdit aussi sa suppression directe.
    await expect(testPrisma.journalEntry.delete({ where: { id: entry.id } })).rejects.toThrow();
  });

  it('numérotation des écritures concurrente : unique et sans trou par journal', async () => {
    const db = forCompany(c.companyId);
    const calls = Array.from({ length: 6 }, (_, i) =>
      postEntry(db, c.companyId, {
        journalCode: 'OD',
        date: parseDateOnly('2026-05-21'),
        label: `Écriture concurrente ${i}`,
        lines: [
          { accountCode: '3421', label: 'd', debitCents: 1000, creditCents: 0 },
          { accountCode: '7111', label: 'c', debitCents: 0, creditCents: 1000 },
        ],
      }),
    );
    const created = await Promise.all(calls);
    const numbers = created.map((e) => e.number).sort();
    expect(new Set(numbers).size).toBe(6);
    expect(numbers).toEqual([
      'OD-2026-0001',
      'OD-2026-0002',
      'OD-2026-0003',
      'OD-2026-0004',
      'OD-2026-0005',
      'OD-2026-0006',
    ]);
    const totals = await testPrisma.journalEntry.findMany({
      where: { companyId: c.companyId, number: { in: numbers } },
      include: { lines: true },
    });
    for (const e of totals) {
      const t = sumLines(e);
      expect(t.debit).toBe(t.credit);
    }
  }, 30000);

  it('règles comptables configurables : changer la règle client modifie les écritures suivantes', async () => {
    const acc = await createAccount(asCtx(c, 'ACCOUNTANT'), {
      code: '3422',
      name: 'Clients — carte',
      accountClass: 3,
    });
    expect(acc.id).toBeTruthy();
    await expect(
      updateAccountingRule(asCtx(c, 'SALES'), { key: 'CUSTOMER_RECEIVABLE', accountCode: '3422' }),
    ).rejects.toThrow(/forbidden/);
    await updateAccountingRule(c.ctx, { key: 'CUSTOMER_RECEIVABLE', accountCode: '3422' });
    const rules = await getRules(forCompany(c.companyId));
    expect(rules.CUSTOMER_RECEIVABLE).toBe('3422');

    const inv = await makeValidatedInvoice(c.ctx, {
      partnerId: clientId,
      taxId: t20,
      priceHt: '100',
      issueDate: '2026-06-01',
    });
    const entries = await getJournalEntries(c.companyId, {
      journalCode: 'VE',
      from: parseDateOnly('2026-06-01'),
    });
    const entry = entries.find((e) => e.documentId === inv.id)!;
    expect(entry.lines.some((l) => l.accountCode === '3422' && l.debitCents === 12000)).toBe(true);
    expect(entry.lines.some((l) => l.accountCode === '3421')).toBe(false);
  });

  it('préfixe de séquence des documents configurable (settings)', async () => {
    // Vérifie que updateSequence persiste un préfixe personnalisé (utilisé par la numérotation)
    await updateSequence(c.ctx, { type: 'INVOICE', fiscalYear: 2026, prefix: 'FAC', nextValue: 1 });
    const seq = await testPrisma.sequence.findUniqueOrThrow({
      where: { companyId_type_fiscalYear: { companyId: c.companyId, type: 'INVOICE', fiscalYear: 2026 } },
    });
    expect(seq.prefix).toBe('FAC');
    const inv = await makeValidatedInvoice(c.ctx, {
      partnerId: clientId,
      taxId: t20,
      priceHt: '10',
      issueDate: '2026-06-02',
    });
    expect(inv.number).toBe('FAC/2026/0001');
  });

  it('isolation : journaux, grand livre et balance sont vides pour une autre société', async () => {
    const other = await setupTestCompany({ vatRegime: 'DEBITS' }, 'Autre Société Compta');
    expect(await getJournalEntries(other.companyId)).toEqual([]);
    expect(await getLedger(other.companyId)).toEqual([]);
    expect(await getTrialBalance(other.companyId)).toEqual([]);
    // Sa propre numérotation démarre à 1
    const cli = await makeClient(other.ctx, 'Client Autre', '001525487000071');
    const tax = await findTax(other.companyId, 'COLLECTED', { category: 'STANDARD', rateBps: 2000 });
    const inv = await makeValidatedInvoice(other.ctx, {
      partnerId: cli.id,
      taxId: tax.id,
      priceHt: '100',
      issueDate: '2026-05-10',
    });
    const entries = await getJournalEntries(other.companyId, { journalCode: 'VE' });
    expect(entries).toHaveLength(1);
    expect(entries[0].number).toBe('VE-2026-0001');
    expect(entries[0].documentId).toBe(inv.id);
  });
});
