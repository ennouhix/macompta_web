import { existsSync } from 'node:fs';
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
} from '../helpers/fixtures';
import {
  deleteCompany,
  getCompany,
  updateRetentionSettings,
  updateWithholdingSettings,
} from '@/lib/services/companies';
import { createDocument, getDocument, validateDocument } from '@/lib/services/documents';
import {
  createPayment,
  getWithholdingPayableCents,
  listPayableDocuments,
  remitWithholding,
} from '@/lib/services/payments';
import { getJournalEntries, getLedger, getTrialBalance, postEntry } from '@/lib/services/accounting';
import { closeFiscalYear, getFiscalYear, listFiscalYears } from '@/lib/services/fiscalYears';
import { purgeExpiredStorage } from '@/lib/services/maintenance';
import { saveAttachment } from '@/lib/services/misc';
import { forCompany } from '@/lib/tenant';
import { parseDateOnly } from '@/lib/dates';
import { newStorageKey, safeStoragePath, writeStorageFile } from '@/lib/storage';
import { createPartner } from '@/lib/services/partners';
import { checkRateLimit, isRateLimited, pruneRateLimits, resetRateLimit } from '@/lib/rate-limit';

const OLD_DATE = new Date(Date.now() - 40 * 86_400_000);
const RECENT_DATE = new Date(Date.now() - 2 * 86_400_000);

async function enableWithholding(
  ctx: Parameters<typeof updateWithholdingSettings>[0],
  rate: string,
  threshold = '0',
) {
  await updateWithholdingSettings(ctx, {
    withholdingEnabled: true,
    withholdingRate: rate,
    withholdingThreshold: threshold,
  });
}

function sumEntry(entry: { lines: { debitCents: bigint; creditCents: bigint }[] }): {
  debit: number;
  credit: number;
} {
  return entry.lines.reduce(
    (acc, l) => ({
      debit: acc.debit + Number(l.debitCents),
      credit: acc.credit + Number(l.creditCents),
    }),
    { debit: 0, credit: 0 },
  );
}

beforeAll(async () => {
  await resetDb();
});

describe('v1.1 — retenue à la source paramétrable', () => {
  it('valide et enregistre les paramètres, avec audit et RBAC', async () => {
    const c = await setupTestCompany();
    await expect(
      updateWithholdingSettings(asCtx(c, 'SALES'), {
        withholdingEnabled: true,
        withholdingRate: '5',
        withholdingThreshold: '0',
      }),
    ).rejects.toThrow(/forbidden/);

    await expect(
      updateWithholdingSettings(c.ctx, {
        withholdingEnabled: true,
        withholdingRate: '',
        withholdingThreshold: '0',
      }),
    ).rejects.toMatchObject({
      fieldErrors: { withholdingRate: 'validation.withholdingRateRequired' },
    });

    await enableWithholding(c.ctx, '5', '1000');
    const company = await getCompany(c.companyId);
    expect(company.withholdingEnabled).toBe(true);
    expect(company.withholdingRateBps).toBe(500);
    expect(company.withholdingThresholdCents).toBe(100_000);
    const audit = await testPrisma.auditLog.findFirst({
      where: { companyId: c.companyId, action: 'SETTINGS', entityType: 'Company' },
    });
    expect(audit?.metadata).toMatchObject({
      withholdingEnabled: true,
      withholdingRateBps: 500,
      withholdingThresholdCents: 100_000,
    });
  });

  it('calcule la retenue sur facture d’achat, la comptabilise et l’intègre aux soldes', async () => {
    const c = await setupTestCompany();
    await enableWithholding(c.ctx, '5', '1000');
    const supplier = await makeSupplier(c.ctx);
    const ded20 = await findTax(c.companyId, 'DEDUCTIBLE', { category: 'STANDARD', rateBps: 2000 });

    // 2000 HT -> TVA 400 -> TTC 2400 ; retenue 5 % = 100 MAD (10 000 centimes)
    const inv = await makeDocument(c.ctx, {
      type: 'PURCHASE_INVOICE',
      partnerId: supplier.id,
      taxId: ded20.id,
      priceHt: '2000',
      issueDate: '2026-04-10',
      dueDate: '2026-05-10',
    });
    let dto = await getDocument(c.companyId, inv.id);
    expect(dto.withholdingCents).toBe(10_000);
    expect(dto.netPayableCents).toBe(230_000);
    expect(dto.balanceDueCents).toBe(230_000);

    await validateDocument(c.ctx, inv.id);
    dto = await getDocument(c.companyId, inv.id);
    expect(dto.withholdingCents).toBe(10_000);
    expect(dto.netPayableCents).toBe(230_000);
    expect(dto.balanceDueCents).toBe(230_000);

    const entries = await getJournalEntries(c.companyId, { journalCode: 'AC' });
    expect(entries).toHaveLength(1);
    const lines = new Map(entries[0].lines.map((l) => [l.accountCode, l]));
    expect(lines.get('6111')).toMatchObject({ debitCents: 200_000, creditCents: 0 });
    expect(lines.get('3451')).toMatchObject({ debitCents: 40_000, creditCents: 0 });
    expect(lines.get('4411')).toMatchObject({ debitCents: 0, creditCents: 230_000 });
    expect(lines.get('4421')).toMatchObject({ debitCents: 0, creditCents: 10_000 });
    expect(
      sumEntry({
        lines: entries[0].lines.map((l) => ({
          debitCents: BigInt(l.debitCents),
          creditCents: BigInt(l.creditCents),
        })),
      }),
    ).toEqual({ debit: 240_000, credit: 240_000 });
    expect(await getWithholdingPayableCents(c.companyId)).toBe(10_000);

    const payable = await listPayableDocuments(c.companyId, supplier.id, 'OUTBOUND');
    expect(payable).toHaveLength(1);
    expect(payable[0]).toMatchObject({
      id: inv.id,
      totalTtcCents: 240_000,
      withholdingCents: 10_000,
      balanceDueCents: 230_000,
    });

    // Paiement fournisseur limité au net dû (TTC - retenue)
    await expect(
      createPayment(c.ctx, {
        direction: 'OUTBOUND',
        partnerId: supplier.id,
        date: '2026-04-20',
        amount: '2301',
        method: 'VIREMENT',
        allocations: [{ documentId: inv.id, amount: '2301' }],
      }),
    ).rejects.toMatchObject({
      fieldErrors: { 'allocations.0.amount': 'validation.allocationExceedsBalance' },
    });
    await createPayment(c.ctx, {
      direction: 'OUTBOUND',
      partnerId: supplier.id,
      date: '2026-04-20',
      amount: '2300',
      method: 'VIREMENT',
      allocations: [{ documentId: inv.id, amount: '2300' }],
    });
    dto = await getDocument(c.companyId, inv.id);
    expect(dto.paidCents).toBe(230_000);
    expect(dto.balanceDueCents).toBe(0);
    expect(dto.status).toBe('PAID');

    // Une facture de vente n'est jamais soumise à la retenue
    const client = await makeClient(c.ctx);
    const t20 = await findTax(c.companyId, 'COLLECTED', { category: 'STANDARD', rateBps: 2000 });
    const sale = await makeValidatedInvoice(c.ctx, {
      partnerId: client.id,
      taxId: t20.id,
      priceHt: '1000',
      issueDate: '2026-04-15',
    });
    const saleDto = await getDocument(c.companyId, sale.id);
    expect(saleDto.withholdingCents).toBe(0);
    expect(saleDto.netPayableCents).toBe(saleDto.totalTtcCents);
  });

  it('applique le seuil : en dessous aucune retenue, à égalité oui', async () => {
    const c = await setupTestCompany();
    await enableWithholding(c.ctx, '5', '1500');
    const supplier = await makeSupplier(c.ctx);
    const ded20 = await findTax(c.companyId, 'DEDUCTIBLE', { category: 'STANDARD', rateBps: 2000 });

    const below = await makeValidatedInvoice(c.ctx, {
      type: 'PURCHASE_INVOICE',
      partnerId: supplier.id,
      taxId: ded20.id,
      priceHt: '1499',
      issueDate: '2026-04-10',
    });
    const belowDto = await getDocument(c.companyId, below.id);
    expect(belowDto.withholdingCents).toBe(0);
    const belowEntry = (await getJournalEntries(c.companyId, { journalCode: 'AC' })).find(
      (e) => e.documentId === below.id,
    );
    expect(belowEntry?.lines.some((l) => l.accountCode === '4421')).toBe(false);

    const atThreshold = await makeValidatedInvoice(c.ctx, {
      type: 'PURCHASE_INVOICE',
      partnerId: supplier.id,
      taxId: ded20.id,
      priceHt: '1500',
      issueDate: '2026-04-11',
    });
    const atDto = await getDocument(c.companyId, atThreshold.id);
    expect(atDto.withholdingCents).toBe(7500); // 1500 HT * 5 %
    expect(await getWithholdingPayableCents(c.companyId)).toBe(7500);
  });

  it('reversement de la retenue : contrôles, écriture, audit et RBAC', async () => {
    const c = await setupTestCompany();
    await enableWithholding(c.ctx, '10');
    const supplier = await makeSupplier(c.ctx);
    const ded20 = await findTax(c.companyId, 'DEDUCTIBLE', { category: 'STANDARD', rateBps: 2000 });
    await makeValidatedInvoice(c.ctx, {
      type: 'PURCHASE_INVOICE',
      partnerId: supplier.id,
      taxId: ded20.id,
      priceHt: '1000', // retenue 10 % = 100 MAD = 10 000 centimes
      issueDate: '2026-04-10',
    });
    expect(await getWithholdingPayableCents(c.companyId)).toBe(10_000);

    await expect(
      remitWithholding(asCtx(c, 'SALES'), {
        date: '2026-05-05',
        amount: '100',
        method: 'BANK',
        reference: '',
      }),
    ).rejects.toThrow(/forbidden/);

    await expect(
      remitWithholding(c.ctx, {
        date: '2026-05-05',
        amount: '150',
        method: 'BANK',
        reference: '',
      }),
    ).rejects.toMatchObject({ fieldErrors: { amount: 'validation.withholdingExceedsBalance' } });

    const partial = await remitWithholding(c.ctx, {
      date: '2026-05-05',
      amount: '60',
      method: 'BANK',
      reference: 'RAS-1',
    });
    expect(partial.entryNumber).toBe('BQ-2026-0001');
    expect(await getWithholdingPayableCents(c.companyId)).toBe(4000);
    const entry = await testPrisma.journalEntry.findUniqueOrThrow({
      where: { id: partial.id },
      include: { lines: true },
    });
    expect(entry.journalCode).toBe('BQ');
    const byAccount = new Map(entry.lines.map((l) => [l.accountCode, l]));
    expect(byAccount.get('4421')).toMatchObject({ debitCents: 6000n, creditCents: 0n });
    expect(byAccount.get('5141')).toMatchObject({ debitCents: 0n, creditCents: 6000n });
    const audit = await testPrisma.auditLog.findFirst({
      where: { companyId: c.companyId, entityType: 'WithholdingRemittance', action: 'PAYMENT' },
    });
    expect(audit).toBeTruthy();

    const rest = await remitWithholding(c.ctx, {
      date: '2026-05-06',
      amount: '40',
      method: 'CASH',
      reference: '',
    });
    expect(rest.entryNumber).toBe('CA-2026-0001');
    expect(await getWithholdingPayableCents(c.companyId)).toBe(0);
  });
});

describe('v1.1 — clôture d’exercice et verrouillage', () => {
  it('génère l’écriture de clôture et les à-nouveaux, verrouille l’année et isole les sociétés', async () => {
    const c = await setupTestCompany();
    const other = await setupTestCompany({}, 'Autre Société Clôture SARL');
    const client = await makeClient(c.ctx, 'Client Clôture');
    const supplier = await makeSupplier(c.ctx, 'Fournisseur Clôture');
    const t20 = await findTax(c.companyId, 'COLLECTED', { category: 'STANDARD', rateBps: 2000 });
    const ded20 = await findTax(c.companyId, 'DEDUCTIBLE', { category: 'STANDARD', rateBps: 2000 });

    // Vente 1000 HT -> TTC 1200, encaissée 600
    const inv = await makeValidatedInvoice(c.ctx, {
      partnerId: client.id,
      taxId: t20.id,
      priceHt: '1000',
      issueDate: '2026-03-10',
      dueDate: '2026-04-10',
    });
    await createPayment(c.ctx, {
      direction: 'INBOUND',
      partnerId: client.id,
      date: '2026-03-20',
      amount: '600',
      method: 'VIREMENT',
      allocations: [{ documentId: inv.id, amount: '600' }],
    });
    // Achat 500 HT -> TTC 600 non payé
    await makeValidatedInvoice(c.ctx, {
      type: 'PURCHASE_INVOICE',
      partnerId: supplier.id,
      taxId: ded20.id,
      priceHt: '500',
      issueDate: '2026-04-01',
      dueDate: '2026-05-01',
    });
    // Brouillon daté 2026 : sa validation devra être refusée après clôture
    const draft = await makeDocument(c.ctx, {
      partnerId: client.id,
      taxId: t20.id,
      priceHt: '100',
      issueDate: '2026-06-01',
      dueDate: '2026-07-01',
    });

    await expect(closeFiscalYear(asCtx(c, 'SALES'), { year: 2026 })).rejects.toThrow(/forbidden/);
    await expect(closeFiscalYear(asCtx(c, 'ACCOUNTANT'), { year: 2027 })).rejects.toThrow(
      /fiscalYearNotClosable/,
    );

    const closed = await closeFiscalYear(asCtx(c, 'ACCOUNTANT'), { year: 2026 });
    expect(closed.closingEntryId).toBeTruthy();
    expect(closed.openingEntryId).toBeTruthy();

    const fy = await testPrisma.fiscalYear.findUniqueOrThrow({
      where: { companyId_year: { companyId: c.companyId, year: 2026 } },
    });
    expect(fy.status).toBe('CLOSED');
    expect(fy.closedById).toBe(c.user.id);
    expect(fy.openingEntryId).toBe(closed.openingEntryId);
    expect(await getFiscalYear(c.companyId, 2026)).not.toBeNull();

    const clEntry = await testPrisma.journalEntry.findUniqueOrThrow({
      where: { id: closed.closingEntryId! },
      include: { lines: true },
    });
    expect(clEntry.journalCode).toBe('CL');
    expect(clEntry.date.toISOString().slice(0, 10)).toBe('2026-12-31');
    const clLines = new Map(clEntry.lines.map((l) => [l.accountCode, l]));
    expect(clLines.get('7111')).toMatchObject({ debitCents: 100_000n, creditCents: 0n });
    expect(clLines.get('6111')).toMatchObject({ debitCents: 0n, creditCents: 50_000n });
    expect(clLines.get('1201')).toMatchObject({ debitCents: 0n, creditCents: 50_000n });
    const clTotal = sumEntry(clEntry);
    expect(clTotal.debit).toBe(clTotal.credit);

    const anEntry = await testPrisma.journalEntry.findUniqueOrThrow({
      where: { id: closed.openingEntryId! },
      include: { lines: true },
    });
    expect(anEntry.journalCode).toBe('AN');
    expect(anEntry.date.toISOString().slice(0, 10)).toBe('2027-01-01');
    const anLines = new Map(anEntry.lines.map((l) => [l.accountCode, l]));
    expect(anLines.get('3421')).toMatchObject({ debitCents: 60_000n, creditCents: 0n });
    expect(anLines.get('3451')).toMatchObject({ debitCents: 10_000n, creditCents: 0n });
    expect(anLines.get('5141')).toMatchObject({ debitCents: 60_000n, creditCents: 0n });
    expect(anLines.get('4411')).toMatchObject({ debitCents: 0n, creditCents: 60_000n });
    expect(anLines.get('4451')).toMatchObject({ debitCents: 0n, creditCents: 20_000n });
    expect(anLines.get('1201')).toMatchObject({ debitCents: 0n, creditCents: 50_000n });
    expect(anLines.has('7111')).toBe(false);
    expect(anLines.has('6111')).toBe(false);
    const anTotal = sumEntry(anEntry);
    expect(anTotal.debit).toBe(anTotal.credit);
    expect(anTotal.debit).toBeGreaterThan(0);

    const audit = await testPrisma.auditLog.findFirst({
      where: { companyId: c.companyId, action: 'CLOSE_FISCAL_YEAR', entityType: 'FiscalYear' },
    });
    expect(audit?.metadata).toMatchObject({ year: 2026 });

    await expect(closeFiscalYear(c.ctx, { year: 2026 })).rejects.toThrow(/fiscalYearAlreadyClosed/);
    const years = await listFiscalYears(c.companyId);
    expect(years.find((y) => y.year === 2026)?.status).toBe('CLOSED');
    expect(years.find((y) => y.year === 2027)?.status).toBe('OPEN');

    // Grand livre 2027 : soldes d'ouverture repris des à-nouveaux
    const ledger = await getLedger(c.companyId, { from: parseDateOnly('2027-01-02') });
    const acc = (code: string) => ledger.find((a) => a.accountCode === code);
    expect(acc('3421')).toMatchObject({
      openingDebit: 60_000,
      openingCredit: 0,
      closingBalance: 60_000,
    });
    expect(acc('1201')).toMatchObject({
      openingDebit: 0,
      openingCredit: 50_000,
      closingBalance: -50_000,
    });
    expect(acc('7111')).toBeUndefined();

    // Verrouillage de l'exercice clôturé
    await expect(
      createDocument(c.ctx, {
        type: 'INVOICE',
        partnerId: client.id,
        issueDate: '2026-06-02',
        dueDate: '',
        notes: '',
        paymentTerms: '',
        latePenaltyNote: '',
        lines: [
          {
            description: 'Interdit',
            unit: 'U',
            quantity: '1',
            priceHt: '100',
            discount: '0',
            taxId: t20.id,
            isAsset: false,
          },
        ],
      }),
    ).rejects.toThrow(/fiscalYearClosed/);
    await expect(validateDocument(c.ctx, draft.id)).rejects.toThrow(/fiscalYearClosed/);
    await expect(
      createPayment(c.ctx, {
        direction: 'INBOUND',
        partnerId: client.id,
        date: '2026-12-31',
        amount: '10',
        method: 'VIREMENT',
        allocations: [],
      }),
    ).rejects.toThrow(/fiscalYearClosed/);
    await expect(
      postEntry(forCompany(c.companyId), c.companyId, {
        journalCode: 'OD',
        date: parseDateOnly('2026-12-31'),
        label: 'Écriture interdite',
        lines: [
          { accountCode: '5141', label: 'Débit', debitCents: 100, creditCents: 0 },
          { accountCode: '3421', label: 'Crédit', debitCents: 0, creditCents: 100 },
        ],
      }),
    ).rejects.toThrow(/fiscalYearClosed/);
    await expect(
      remitWithholding(c.ctx, {
        date: '2026-12-31',
        amount: '1',
        method: 'BANK',
        reference: '',
      }),
    ).rejects.toThrow(/fiscalYearClosed/);

    // 2027 reste utilisable et l'exercice suit les à-nouveaux
    const inv2027 = await makeValidatedInvoice(c.ctx, {
      partnerId: client.id,
      taxId: t20.id,
      priceHt: '200',
      issueDate: '2027-01-10',
      dueDate: '2027-02-10',
    });
    expect(inv2027.number).toContain('/2027/');
    const ledger2027 = await getLedger(c.companyId, { from: parseDateOnly('2027-01-01') });
    expect(ledger2027.find((a) => a.accountCode === '3421')?.closingBalance).toBe(84_000);
    expect(ledger2027.find((a) => a.accountCode === '7111')?.closingBalance).toBe(-20_000);
    const tb = await getTrialBalance(c.companyId, parseDateOnly('2027-01-01'), parseDateOnly('2027-12-31'));
    const totalDebit = tb.reduce((s, r) => s + r.closingDebit, 0);
    const totalCredit = tb.reduce((s, r) => s + r.closingCredit, 0);
    expect(totalDebit).toBe(totalCredit);

    // Isolation : la société B n'est pas affectée par la clôture de A
    const otherClient = await makeClient(other.ctx, 'Client Autre');
    const otherTax = await findTax(other.companyId, 'COLLECTED', {
      category: 'STANDARD',
      rateBps: 2000,
    });
    const otherInv = await makeValidatedInvoice(other.ctx, {
      partnerId: otherClient.id,
      taxId: otherTax.id,
      priceHt: '300',
      issueDate: '2026-05-05',
    });
    expect(otherInv.number).toContain('/2026/');
    expect(await getFiscalYear(other.companyId, 2026)).toBeNull();
  });
});

describe('v1.1 — rétention et purge du stockage', () => {
  it('purge les pièces jointes et archives expirées, garde le récent, audite', async () => {
    const c = await setupTestCompany();
    const client = await makeClient(c.ctx);
    const t20 = await findTax(c.companyId, 'COLLECTED', { category: 'STANDARD', rateBps: 2000 });
    const doc = await makeValidatedInvoice(c.ctx, {
      partnerId: client.id,
      taxId: t20.id,
      priceHt: '100',
      issueDate: '2026-03-10',
    });

    const oldAtt = await saveAttachment(c.ctx, null, {
      name: 'ancienne.pdf',
      type: 'application/pdf',
      buffer: Buffer.from('%PDF ancienne'),
    });
    const recentAtt = await saveAttachment(c.ctx, null, {
      name: 'recente.pdf',
      type: 'application/pdf',
      buffer: Buffer.from('%PDF recente'),
    });
    const oldKey = (await testPrisma.attachment.findUniqueOrThrow({ where: { id: oldAtt.id } })).storageKey;
    const recentKey = (await testPrisma.attachment.findUniqueOrThrow({ where: { id: recentAtt.id } }))
      .storageKey;
    await testPrisma.attachment.update({ where: { id: oldAtt.id }, data: { createdAt: OLD_DATE } });
    await testPrisma.attachment.update({
      where: { id: recentAtt.id },
      data: { createdAt: RECENT_DATE },
    });

    const archiveKey = newStorageKey(c.companyId, 'json');
    await writeStorageFile(archiveKey, '{"archive":true}');
    const log = await testPrisma.eInvoiceLog.create({
      data: {
        companyId: c.companyId,
        documentId: doc.id,
        environment: 'TEST',
        idempotencyKey: `${c.companyId}:${doc.id}:TEST`,
        archivedPath: archiveKey,
        createdAt: OLD_DATE,
      },
    });

    // RBAC et garde-fous de paramétrage
    await expect(
      updateRetentionSettings(asCtx(c, 'SALES'), {
        attachmentRetentionDays: 30,
        archiveRetentionDays: 30,
      }),
    ).rejects.toThrow(/forbidden/);
    await expect(
      updateRetentionSettings(c.ctx, { attachmentRetentionDays: -1, archiveRetentionDays: 30 }),
    ).rejects.toMatchObject({ fieldErrors: { attachmentRetentionDays: 'validation.range' } });

    await updateRetentionSettings(asCtx(c, 'ADMIN'), {
      attachmentRetentionDays: 30,
      archiveRetentionDays: 30,
    });
    const company = await getCompany(c.companyId);
    expect(company.attachmentRetentionDays).toBe(30);
    expect(company.archiveRetentionDays).toBe(30);

    const summary = await purgeExpiredStorage(new Date());
    expect(summary.companies).toBeGreaterThanOrEqual(1);
    expect(summary.attachments).toBe(1);
    expect(summary.archives).toBe(1);

    const remaining = await testPrisma.attachment.findMany({ where: { companyId: c.companyId } });
    expect(remaining.map((a) => a.id)).toEqual([recentAtt.id]);
    expect(existsSync(safeStoragePath(oldKey))).toBe(false);
    expect(existsSync(safeStoragePath(recentKey))).toBe(true);
    expect(existsSync(safeStoragePath(archiveKey))).toBe(false);
    const logAfter = await testPrisma.eInvoiceLog.findUniqueOrThrow({ where: { id: log.id } });
    expect(logAfter.archivedPath).toBeNull();

    const purgeAudit = await testPrisma.auditLog.findFirst({
      where: { companyId: c.companyId, action: 'PURGE', entityType: 'Retention' },
    });
    expect(purgeAudit?.metadata).toMatchObject({ attachmentsPurged: 1, archivesPurged: 1 });

    // Durée 0 = conservation illimitée
    const unlimited = await setupTestCompany({}, 'Société Conservation SARL');
    const kept = await saveAttachment(unlimited.ctx, null, {
      name: 'gardee.pdf',
      type: 'application/pdf',
      buffer: Buffer.from('%PDF gardee'),
    });
    await testPrisma.attachment.update({
      where: { id: kept.id },
      data: { createdAt: OLD_DATE },
    });
    await purgeExpiredStorage(new Date());
    expect(await testPrisma.attachment.findUnique({ where: { id: kept.id } })).not.toBeNull();
  });
});

describe('v1.1 — suppression définitive d’une société', () => {
  it('réservée au OWNER, confirmation du nom, supprime données et fichiers, audite au niveau plateforme', async () => {
    const c = await setupTestCompany({}, 'Société À Supprimer SARL');
    const other = await setupTestCompany({}, 'Société Conservée SARL');
    const client = await makeClient(c.ctx, 'Client Suppression');
    await makeClient(other.ctx, 'Client Conservé');
    const t20 = await findTax(c.companyId, 'COLLECTED', { category: 'STANDARD', rateBps: 2000 });
    const doc = await makeValidatedInvoice(c.ctx, {
      partnerId: client.id,
      taxId: t20.id,
      priceHt: '100',
      issueDate: '2026-03-10',
    });
    const att = await saveAttachment(c.ctx, doc.id, {
      name: 'piece.pdf',
      type: 'application/pdf',
      buffer: Buffer.from('%PDF piece'),
    });
    const attKey = (await testPrisma.attachment.findUniqueOrThrow({ where: { id: att.id } })).storageKey;
    const archiveKey = newStorageKey(c.companyId, 'json');
    await writeStorageFile(archiveKey, '{}');
    await testPrisma.eInvoiceLog.create({
      data: {
        companyId: c.companyId,
        documentId: doc.id,
        environment: 'TEST',
        idempotencyKey: `${c.companyId}:${doc.id}:TEST`,
        archivedPath: archiveKey,
      },
    });

    await expect(
      deleteCompany(asCtx(c, 'ADMIN'), { confirmName: 'Société À Supprimer SARL' }),
    ).rejects.toThrow(/forbidden/);
    await expect(
      deleteCompany(asCtx(c, 'SALES'), { confirmName: 'Société À Supprimer SARL' }),
    ).rejects.toThrow(/forbidden/);
    await expect(deleteCompany(c.ctx, { confirmName: 'Mauvais nom' })).rejects.toMatchObject({
      code: 'errors.validation',
      fieldErrors: { confirmName: 'validation.companyNameMismatch' },
    });
    await expect(deleteCompany(c.ctx, { confirmName: '' })).rejects.toMatchObject({
      fieldErrors: { confirmName: 'validation.required' },
    });

    const companyName = (await testPrisma.company.findUniqueOrThrow({ where: { id: c.companyId } })).name;
    expect(companyName).toBe('Société À Supprimer SARL');
    await deleteCompany(c.ctx, { confirmName: companyName });

    expect(await testPrisma.company.findUnique({ where: { id: c.companyId } })).toBeNull();
    expect(await testPrisma.partner.findFirst({ where: { id: client.id } })).toBeNull();
    expect(await testPrisma.document.findFirst({ where: { id: doc.id } })).toBeNull();
    expect(await testPrisma.journalEntry.count({ where: { companyId: c.companyId } })).toBe(0);
    expect(await testPrisma.account.count({ where: { companyId: c.companyId } })).toBe(0);
    expect(existsSync(safeStoragePath(attKey))).toBe(false);
    expect(existsSync(safeStoragePath(archiveKey))).toBe(false);

    const platform = await testPrisma.platformAuditLog.findFirst({
      where: { companyId: c.companyId },
    });
    expect(platform).toMatchObject({
      action: 'DELETE',
      entityType: 'Company',
      entityId: c.companyId,
      companyName,
      userId: c.ctx.userId,
    });

    // L'autre société est intacte
    expect(await testPrisma.company.findUnique({ where: { id: other.companyId } })).not.toBeNull();
    expect(await testPrisma.partner.count({ where: { companyId: other.companyId } })).toBe(1);
    expect(await testPrisma.account.count({ where: { companyId: other.companyId } })).toBeGreaterThan(0);
  });
});

describe('v1.1 — identifiants et rate limiting partagé', () => {
  it('refuse IF et CNSS invalides à la création de tiers, accepte les valides', async () => {
    const c = await setupTestCompany();
    await expect(
      createPartner(c.ctx, {
        type: 'CLIENT',
        name: 'Client IF Invalide',
        ifNumber: '12345',
      }),
    ).rejects.toMatchObject({ fieldErrors: { ifNumber: 'validation.ifFormat' } });
    await expect(
      createPartner(c.ctx, {
        type: 'CLIENT',
        name: 'Client CNSS Invalide',
        cnss: '1234',
      }),
    ).rejects.toMatchObject({ fieldErrors: { cnss: 'validation.cnssFormat' } });
    const ok = await createPartner(c.ctx, {
      type: 'CLIENT',
      name: 'Client Identifiants Valides',
      ice: '001525487000061',
      ifNumber: '1234567',
      cnss: '1234567',
    });
    expect(ok.partner.ifNumber).toBe('1234567');
    expect(ok.partner.cnss).toBe('1234567');
  });

  it('stockage PostgreSQL : incrément atomique, blocage, réinitialisation et purge', async () => {
    const previous = process.env.RATE_LIMIT_STORE;
    process.env.RATE_LIMIT_STORE = 'postgres';
    const key = `test:${Date.now()}:${Math.random().toString(36).slice(2)}`;
    try {
      expect((await checkRateLimit(key, 2, 60)).allowed).toBe(true);
      expect((await checkRateLimit(key, 2, 60)).allowed).toBe(true);
      expect(await isRateLimited(key, 2)).toBe(true);
      const third = await checkRateLimit(key, 2, 60);
      expect(third.allowed).toBe(false);
      expect(third.retryAfterSec).toBeGreaterThan(0);
      const row = await testPrisma.rateLimitBucket.findUniqueOrThrow({ where: { key } });
      expect(row.count).toBe(3);

      await resetRateLimit(key);
      expect(await isRateLimited(key, 2)).toBe(false);

      const expiredKey = `${key}:expired`;
      await testPrisma.rateLimitBucket.create({
        data: { key: expiredKey, count: 5, resetAt: new Date(Date.now() - 1000) },
      });
      const removed = await pruneRateLimits(new Date());
      expect(removed).toBeGreaterThanOrEqual(1);
      expect(await testPrisma.rateLimitBucket.findUnique({ where: { key: expiredKey } })).toBeNull();
    } finally {
      if (previous === undefined) delete process.env.RATE_LIMIT_STORE;
      else process.env.RATE_LIMIT_STORE = previous;
    }
  });
});
