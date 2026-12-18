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
  checkCashLimit,
  createPayment,
  INSTRUMENT_TRANSITIONS,
  listDueItems,
  listInstruments,
  listPayableDocuments,
  listPayments,
  runRemindersForCompany,
  transitionInstrument,
} from '@/lib/services/payments';
import { getDocument } from '@/lib/services/documents';
import { updateCompanySettings } from '@/lib/services/companies';
import { formatDateOnly, todayDateOnly, addDays } from '@/lib/dates';
import { toCents } from '@/lib/money';
import { forCompany } from '@/lib/tenant';

let c: TestCompany;
let clientId: string;
let supplierId: string;
let tax20: string;
let taxDed20: string;

async function setCash(opts: { limit: string; period: 'DAY' | 'MONTH' | 'NONE'; mode: 'WARN' | 'BLOCK' }) {
  await updateCompanySettings(c.ctx, {
    requireClientIce: false,
    cashLimit: opts.limit,
    cashLimitPeriod: opts.period,
    cashLimitMode: opts.mode,
    reminderDaysBefore: 3,
    paymentTermsDays: 30,
    latePenaltyRate: '1',
    legalMentions: '',
    invoiceFooterNote: '',
  });
}

beforeAll(async () => {
  await resetDb();
  c = await setupTestCompany({ vatRegime: 'DEBITS' });
  const client = await makeClient(c.ctx, 'Client Paiements', '001525487000061');
  clientId = client.id;
  const supplier = await makeSupplier(c.ctx, 'Fournisseur Paiements', '001525487000062');
  supplierId = supplier.id;
  tax20 = (await findTax(c.companyId, 'COLLECTED', { category: 'STANDARD', rateBps: 2000 })).id;
  taxDed20 = (await findTax(c.companyId, 'DEDUCTIBLE', { category: 'STANDARD', rateBps: 2000 })).id;
});

describe('paiements — allocations, partiels, trop-perçu', () => {
  it('alloue un paiement partiel puis solde la facture', async () => {
    const inv = await makeValidatedInvoice(c.ctx, { partnerId: clientId, taxId: tax20, priceHt: '1000' }); // TTC 1200
    // 1er paiement partiel 500
    const p1 = await createPayment(c.ctx, {
      direction: 'INBOUND',
      partnerId: clientId,
      date: '2026-06-10',
      amount: '500',
      method: 'VIREMENT',
      reference: 'VIR-PART-1',
      allocations: [{ documentId: inv.id, amount: '500' }],
    });
    let doc = await getDocument(c.companyId, inv.id);
    expect(doc.paidCents).toBe(50000);
    expect(doc.balanceDueCents).toBe(70000);
    expect(doc.status).toBe('PARTIALLY_PAID');

    // Allocation supérieure au solde refusée
    await expect(
      createPayment(c.ctx, {
        direction: 'INBOUND',
        partnerId: clientId,
        date: '2026-06-11',
        amount: '800',
        method: 'VIREMENT',
        allocations: [{ documentId: inv.id, amount: '800' }],
      }),
    ).rejects.toThrow();

    // Solde
    await createPayment(c.ctx, {
      direction: 'INBOUND',
      partnerId: clientId,
      date: '2026-06-12',
      amount: '700',
      method: 'CARTE',
      allocations: [{ documentId: inv.id, amount: '700' }],
    });
    doc = await getDocument(c.companyId, inv.id);
    expect(doc.paidCents).toBe(120000);
    expect(doc.balanceDueCents).toBe(0);
    expect(doc.status).toBe('PAID');
    expect(await listPayableDocuments(c.companyId, clientId, 'INBOUND')).toHaveLength(0);

    const payments = await testPrisma.allocation.findMany({ where: { documentId: inv.id } });
    expect(payments).toHaveLength(2);
    const stored = await testPrisma.payment.findUniqueOrThrow({ where: { id: p1.id } });
    expect(toCents(stored.amountCents)).toBe(50000);
  });

  it('alloue un paiement à plusieurs factures et gère le trop-perçu (avance)', async () => {
    const i1 = await makeValidatedInvoice(c.ctx, { partnerId: clientId, taxId: tax20, priceHt: '100' }); // 120
    const i2 = await makeValidatedInvoice(c.ctx, { partnerId: clientId, taxId: tax20, priceHt: '200' }); // 240
    const res = await createPayment(c.ctx, {
      direction: 'INBOUND',
      partnerId: clientId,
      date: '2026-06-15',
      amount: '500', // 360 alloués + 140 de trop-perçu
      method: 'VIREMENT',
      reference: 'VIR-MULTI',
      allocations: [
        { documentId: i1.id, amount: '120' },
        { documentId: i2.id, amount: '240' },
      ],
    });
    const payment = await testPrisma.payment.findUniqueOrThrow({ where: { id: res.id } });
    expect(toCents(payment.amountCents)).toBe(50000);
    expect((await getDocument(c.companyId, i1.id)).status).toBe('PAID');
    expect((await getDocument(c.companyId, i2.id)).status).toBe('PAID');
    const allocs = await testPrisma.allocation.findMany({ where: { paymentId: res.id } });
    expect(allocs.map((a) => toCents(a.amountCents)).sort((a, b) => a - b)).toEqual([12000, 24000]);

    // Total alloué > montant du paiement → refusé
    const i3 = await makeValidatedInvoice(c.ctx, { partnerId: clientId, taxId: tax20, priceHt: '100' });
    await expect(
      createPayment(c.ctx, {
        direction: 'INBOUND',
        partnerId: clientId,
        date: '2026-06-15',
        amount: '100',
        method: 'VIREMENT',
        allocations: [{ documentId: i3.id, amount: '120' }],
      }),
    ).rejects.toThrow();
  });

  it('refuse une allocation sur une facture brouillon ou d’un autre tiers', async () => {
    const draft = await makeDocument(c.ctx, { partnerId: clientId, taxId: tax20, priceHt: '100' });
    await expect(
      createPayment(c.ctx, {
        direction: 'INBOUND',
        partnerId: clientId,
        date: '2026-06-15',
        amount: '120',
        method: 'VIREMENT',
        allocations: [{ documentId: draft.id, amount: '120' }],
      }),
    ).rejects.toThrow();

    const otherClient = await makeClient(c.ctx, 'Autre Client', '001525487000099');
    const inv = await makeValidatedInvoice(c.ctx, { partnerId: clientId, taxId: tax20, priceHt: '100' });
    await expect(
      createPayment(c.ctx, {
        direction: 'INBOUND',
        partnerId: otherClient.id,
        date: '2026-06-15',
        amount: '120',
        method: 'VIREMENT',
        allocations: [{ documentId: inv.id, amount: '120' }],
      }),
    ).rejects.toThrow();
  });

  it('paiement fournisseur sortant sur facture d’achat', async () => {
    const pi = await makeValidatedInvoice(c.ctx, {
      type: 'PURCHASE_INVOICE',
      partnerId: supplierId,
      taxId: taxDed20,
      priceHt: '1000',
    }); // TTC 1200
    await createPayment(c.ctx, {
      direction: 'OUTBOUND',
      partnerId: supplierId,
      date: '2026-06-16',
      amount: '600',
      method: 'VIREMENT',
      reference: 'VIR-FOURN',
      allocations: [{ documentId: pi.id, amount: '600' }],
    });
    const doc = await getDocument(c.companyId, pi.id);
    expect(doc.paidCents).toBe(60000);
    expect(doc.status).toBe('PARTIALLY_PAID');
    const list = await listPayments(c.companyId, { direction: 'OUTBOUND' });
    expect(list.items.some((p) => p.reference === 'VIR-FOURN')).toBe(true);
  });
});

describe('plafond des paiements en espèces (paramétrable)', () => {
  it('mode WARN : autorise avec avertissement au-delà du seuil mensuel', async () => {
    await setCash({ limit: '1000', period: 'MONTH', mode: 'WARN' });
    const inv = await makeValidatedInvoice(c.ctx, { partnerId: clientId, taxId: tax20, priceHt: '1000' }); // 1200
    const res = await createPayment(c.ctx, {
      direction: 'INBOUND',
      partnerId: clientId,
      date: '2026-07-05',
      amount: '1200',
      method: 'CASH',
      reference: 'ESP-WARN',
      allocations: [{ documentId: inv.id, amount: '1200' }],
    });
    expect(res.warning).toBe('warnings.cashLimitExceeded');
    const check = await checkCashLimit(
      forCompany(c.companyId),
      c.companyId,
      'INBOUND',
      new Date('2026-07-05T12:00:00.000Z'),
      1,
    );
    expect(check.limitCents).toBe(100000);
    expect(check.exceeded).toBe(true);
    expect(check.mode).toBe('WARN');
  });

  it('mode BLOCK : refuse tout paiement en espèces qui dépasse le seuil', async () => {
    await setCash({ limit: '1000', period: 'MONTH', mode: 'BLOCK' });
    const inv1 = await makeValidatedInvoice(c.ctx, { partnerId: clientId, taxId: tax20, priceHt: '600' }); // 720
    const inv2 = await makeValidatedInvoice(c.ctx, { partnerId: clientId, taxId: tax20, priceHt: '600' }); // 720
    // 720 ≤ 1000 : accepté
    await createPayment(c.ctx, {
      direction: 'INBOUND',
      partnerId: clientId,
      date: '2026-08-05',
      amount: '720',
      method: 'CASH',
      reference: 'ESP-OK',
      allocations: [{ documentId: inv1.id, amount: '720' }],
    });
    // 720 + 720 = 1440 > 1000 : bloqué
    await expect(
      createPayment(c.ctx, {
        direction: 'INBOUND',
        partnerId: clientId,
        date: '2026-08-06',
        amount: '720',
        method: 'CASH',
        reference: 'ESP-BLOCK',
        allocations: [{ documentId: inv2.id, amount: '720' }],
      }),
    ).rejects.toThrow(/cashLimitExceeded/);
    expect((await getDocument(c.companyId, inv2.id)).paidCents).toBe(0);
  });

  it('plafond journalier (DAY) et désactivation (NONE)', async () => {
    await setCash({ limit: '1000', period: 'DAY', mode: 'BLOCK' });
    const i1 = await makeValidatedInvoice(c.ctx, { partnerId: clientId, taxId: tax20, priceHt: '500' }); // 600
    const i2 = await makeValidatedInvoice(c.ctx, { partnerId: clientId, taxId: tax20, priceHt: '500' }); // 600
    const i3 = await makeValidatedInvoice(c.ctx, { partnerId: clientId, taxId: tax20, priceHt: '500' }); // 600
    await createPayment(c.ctx, {
      direction: 'INBOUND',
      partnerId: clientId,
      date: '2026-09-01',
      amount: '600',
      method: 'CASH',
      allocations: [{ documentId: i1.id, amount: '600' }],
    });
    await expect(
      createPayment(c.ctx, {
        direction: 'INBOUND',
        partnerId: clientId,
        date: '2026-09-01',
        amount: '600',
        method: 'CASH',
        allocations: [{ documentId: i2.id, amount: '600' }],
      }),
    ).rejects.toThrow();
    // Lendemain : nouveau plafond journalier
    const nextDay = await createPayment(c.ctx, {
      direction: 'INBOUND',
      partnerId: clientId,
      date: '2026-09-02',
      amount: '600',
      method: 'CASH',
      allocations: [{ documentId: i2.id, amount: '600' }],
    });
    expect(nextDay.id).toBeTruthy();

    // NONE : plus de contrôle
    await setCash({ limit: '1', period: 'NONE', mode: 'BLOCK' });
    const free = await createPayment(c.ctx, {
      direction: 'INBOUND',
      partnerId: clientId,
      date: '2026-09-02',
      amount: '600',
      method: 'CASH',
      allocations: [{ documentId: i3.id, amount: '600' }],
    });
    expect(free.warning).toBeUndefined();
  });
});

describe('chèques et effets — workflow, historique, réouverture', () => {
  it('workflow nominal DRAFT → PORTFOLIO → DEPOSITED → COLLECTED, transitions interdites', async () => {
    expect(INSTRUMENT_TRANSITIONS.DRAFT).toEqual(['PORTFOLIO', 'CANCELLED']);
    expect(INSTRUMENT_TRANSITIONS.UNPAID).toEqual([]);
    const inv = await makeValidatedInvoice(c.ctx, { partnerId: clientId, taxId: tax20, priceHt: '1000' }); // 1200
    const pay = await createPayment(c.ctx, {
      direction: 'INBOUND',
      partnerId: clientId,
      date: '2026-10-01',
      amount: '1200',
      method: 'CHEQUE',
      reference: 'CHQ-TEST-1',
      instrumentNumber: 'CHQ-777001',
      instrumentBank: 'Banque Test',
      instrumentDueDate: '2026-10-15',
      allocations: [{ documentId: inv.id, amount: '1200' }],
    });
    const instrument = await testPrisma.paymentInstrument.findUniqueOrThrow({ where: { paymentId: pay.id } });
    expect(instrument.status).toBe('DRAFT');
    expect(instrument.direction).toBe('RECEIVED');
    await expect(
      transitionInstrument(c.ctx, { instrumentId: instrument.id, to: 'COLLECTED' }),
    ).rejects.toThrow(/invalidInstrumentTransition/);
    await expect(
      transitionInstrument(c.ctx, { instrumentId: instrument.id, to: 'DEPOSITED' }),
    ).rejects.toThrow();

    await transitionInstrument(c.ctx, {
      instrumentId: instrument.id,
      to: 'PORTFOLIO',
      note: 'Remis en portefeuille',
    });
    await transitionInstrument(c.ctx, { instrumentId: instrument.id, to: 'DEPOSITED' });
    const collected = await transitionInstrument(c.ctx, { instrumentId: instrument.id, to: 'COLLECTED' });
    expect(collected.status).toBe('COLLECTED');
    await expect(transitionInstrument(c.ctx, { instrumentId: instrument.id, to: 'UNPAID' })).rejects.toThrow(
      /invalidInstrumentTransition/,
    );

    const events = await testPrisma.instrumentEvent.findMany({
      where: { instrumentId: instrument.id },
      orderBy: { createdAt: 'asc' },
    });
    expect(events.map((e) => e.toStatus)).toEqual(['DRAFT', 'PORTFOLIO', 'DEPOSITED', 'COLLECTED']);
    expect(events[1].note).toBe('Remis en portefeuille');

    // Comptabilité : passage en banque à l'encaissement (5111 → 5141)
    const entries = await testPrisma.journalEntry.findMany({
      where: { companyId: c.companyId, instrumentId: instrument.id },
      include: { lines: true },
    });
    const collectedEntry = entries.find((e) =>
      e.lines.some((l) => l.accountCode === '5141' && toCents(l.debitCents) === 120000),
    );
    expect(collectedEntry).toBeTruthy();
    expect(toCents(collectedEntry!.lines.find((l) => l.accountCode === '5111')!.creditCents)).toBe(120000);
  });

  it('impayé : rouvre la facture, passe le paiement en FAILED, comptabilise les frais', async () => {
    const inv = await makeValidatedInvoice(c.ctx, { partnerId: clientId, taxId: tax20, priceHt: '500' }); // 600
    const pay = await createPayment(c.ctx, {
      direction: 'INBOUND',
      partnerId: clientId,
      date: '2026-10-02',
      amount: '600',
      method: 'EFFET',
      reference: 'EFF-TEST-1',
      instrumentNumber: 'EFF-888001',
      instrumentBank: 'Banque Test',
      instrumentDueDate: '2026-10-16',
      allocations: [{ documentId: inv.id, amount: '600' }],
    });
    const instrument = await testPrisma.paymentInstrument.findUniqueOrThrow({ where: { paymentId: pay.id } });
    expect(instrument.status).toBe('DRAFT');
    expect((await getDocument(c.companyId, inv.id)).status).toBe('PAID');

    await transitionInstrument(c.ctx, { instrumentId: instrument.id, to: 'PORTFOLIO' });
    await transitionInstrument(c.ctx, { instrumentId: instrument.id, to: 'DEPOSITED' });
    await transitionInstrument(c.ctx, {
      instrumentId: instrument.id,
      to: 'UNPAID',
      fees: '50',
      note: 'Provision insuffisante',
    });

    const doc = await getDocument(c.companyId, inv.id);
    expect(doc.paidCents).toBe(0);
    expect(doc.balanceDueCents).toBe(60000);
    expect(doc.status).toBe('VALIDATED');
    const failed = await testPrisma.payment.findUniqueOrThrow({ where: { id: pay.id } });
    expect(failed.status).toBe('FAILED');
    expect(toCents(failed.feesCents)).toBe(5000);

    const feesEntry = await testPrisma.journalEntry.findFirst({
      where: { companyId: c.companyId, instrumentId: instrument.id, label: { contains: 'Frais bancaires' } },
      include: { lines: true },
    });
    expect(feesEntry).toBeTruthy();
    expect(toCents(feesEntry!.lines.find((l) => l.accountCode === '6141')!.debitCents)).toBe(5000);
    expect(toCents(feesEntry!.lines.find((l) => l.accountCode === '5141')!.creditCents)).toBe(5000);

    // Un impayé est terminal
    await expect(
      transitionInstrument(c.ctx, { instrumentId: instrument.id, to: 'COLLECTED' }),
    ).rejects.toThrow();
    const listed = await listInstruments(c.companyId, { status: 'UNPAID' });
    expect(listed.some((i) => i.id === instrument.id)).toBe(true);
    const history = await testPrisma.instrumentEvent.count({ where: { instrumentId: instrument.id } });
    expect(history).toBe(4); // DRAFT + PORTFOLIO + DEPOSITED + UNPAID
  });

  it('annulation : rouvre la facture et contre-passe l’écriture', async () => {
    const inv = await makeValidatedInvoice(c.ctx, { partnerId: clientId, taxId: tax20, priceHt: '100' }); // 120
    const pay = await createPayment(c.ctx, {
      direction: 'INBOUND',
      partnerId: clientId,
      date: '2026-10-03',
      amount: '120',
      method: 'CHEQUE',
      reference: 'CHQ-TEST-ANNUL',
      instrumentNumber: 'CHQ-777002',
      instrumentBank: 'Banque Test',
      instrumentDueDate: '2026-10-20',
      allocations: [{ documentId: inv.id, amount: '120' }],
    });
    const instrument = await testPrisma.paymentInstrument.findUniqueOrThrow({ where: { paymentId: pay.id } });
    await transitionInstrument(c.ctx, {
      instrumentId: instrument.id,
      to: 'CANCELLED',
      note: 'Erreur de saisie',
    });
    expect((await getDocument(c.companyId, inv.id)).paidCents).toBe(0);
    expect((await testPrisma.payment.findUniqueOrThrow({ where: { id: pay.id } })).status).toBe('FAILED');
    expect(
      (await testPrisma.paymentInstrument.findUniqueOrThrow({ where: { id: instrument.id } })).status,
    ).toBe('CANCELLED');
    const events = await testPrisma.instrumentEvent.findMany({ where: { instrumentId: instrument.id } });
    expect(events).toHaveLength(2);
    // Aucun instrument en portefeuille sur cette facture
    expect(await listInstruments(c.companyId, { status: 'CANCELLED' })).toEqual(
      expect.arrayContaining([expect.objectContaining({ number: 'CHQ-777002' })]),
    );
  });

  it('chèque émis (fournisseur) : direction ISSUED', async () => {
    const pi = await makeValidatedInvoice(c.ctx, {
      type: 'PURCHASE_INVOICE',
      partnerId: supplierId,
      taxId: taxDed20,
      priceHt: '500',
    });
    const pay = await createPayment(c.ctx, {
      direction: 'OUTBOUND',
      partnerId: supplierId,
      date: '2026-10-04',
      amount: '600',
      method: 'CHEQUE',
      reference: 'CHQ-FOURN',
      instrumentNumber: 'CHQ-900001',
      instrumentBank: 'Banque Test',
      instrumentDueDate: '2026-11-04',
      allocations: [{ documentId: pi.id, amount: '600' }],
    });
    const instrument = await testPrisma.paymentInstrument.findUniqueOrThrow({ where: { paymentId: pay.id } });
    expect(instrument.direction).toBe('ISSUED');
    expect(instrument.status).toBe('DRAFT');
  });
});

describe('échéancier, rappels, RBAC et isolation', () => {
  it('listDueItems inclut factures ouvertes et instruments en cours, triés par échéance', async () => {
    const today = todayDateOnly();
    const dueSoon = formatDateOnly(addDays(today, 2));
    const inv = await makeValidatedInvoice(c.ctx, {
      partnerId: clientId,
      taxId: tax20,
      priceHt: '100',
      issueDate: formatDateOnly(today),
      dueDate: dueSoon,
    });
    const items = await listDueItems(c.companyId, today);
    const row = items.find((i) => i.kind === 'INVOICE' && i.id === inv.id);
    expect(row).toBeTruthy();
    expect(row!.amountCents).toBe(12000);
    expect(row!.daysUntilDue).toBe(2);
    const sorted = [...items].sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime());
    expect(items.map((i) => i.id)).toEqual(sorted.map((i) => i.id));
  });

  it('rappels : notifications in-app idempotentes (déduplication)', async () => {
    const today = todayDateOnly();
    const inv = await makeValidatedInvoice(c.ctx, {
      partnerId: clientId,
      taxId: tax20,
      priceHt: '200',
      issueDate: formatDateOnly(today),
      dueDate: formatDateOnly(addDays(today, 1)),
    });
    const first = await runRemindersForCompany(c.companyId, today);
    expect(first.notifications).toBeGreaterThanOrEqual(1);
    const notif = await testPrisma.notification.findFirst({
      where: { companyId: c.companyId, link: `/documents/${inv.id}` },
    });
    expect(notif).toBeTruthy();
    expect(notif!.userId).toBe(c.user.id);
    const countAfterFirst = await testPrisma.notification.count({ where: { companyId: c.companyId } });

    const second = await runRemindersForCompany(c.companyId, today);
    expect(second.notifications).toBe(0);
    expect(second.skipped).toBeGreaterThanOrEqual(1);
    expect(await testPrisma.notification.count({ where: { companyId: c.companyId } })).toBe(countAfterFirst);
  });

  it('RBAC : SALES ne peut pas encaisser, ACCOUNTANT oui, READER non', async () => {
    const inv = await makeValidatedInvoice(c.ctx, { partnerId: clientId, taxId: tax20, priceHt: '100' });
    const payload = {
      direction: 'INBOUND' as const,
      partnerId: clientId,
      date: '2026-11-01',
      amount: '120',
      method: 'VIREMENT' as const,
      allocations: [{ documentId: inv.id, amount: '120' }],
    };
    await expect(createPayment(asCtx(c, 'SALES'), payload)).rejects.toThrow(/forbidden/);
    await expect(createPayment(asCtx(c, 'READER'), payload)).rejects.toThrow(/forbidden/);
    const ok = await createPayment(asCtx(c, 'ACCOUNTANT'), payload);
    expect(ok.id).toBeTruthy();
  });

  it('isolation : une autre société ne voit ni ne modifie paiements et instruments', async () => {
    const other = await setupTestCompany({}, 'Autre Société Paiements');
    const inv = await makeValidatedInvoice(c.ctx, { partnerId: clientId, taxId: tax20, priceHt: '100' });
    const pay = await createPayment(c.ctx, {
      direction: 'INBOUND',
      partnerId: clientId,
      date: '2026-11-02',
      amount: '120',
      method: 'CHEQUE',
      reference: 'CHQ-ISO',
      instrumentNumber: 'CHQ-ISO-1',
      instrumentDueDate: '2026-11-20',
      allocations: [{ documentId: inv.id, amount: '120' }],
    });
    const instrument = await testPrisma.paymentInstrument.findUniqueOrThrow({ where: { paymentId: pay.id } });
    expect((await listPayments(other.companyId)).items.some((p) => p.id === pay.id)).toBe(false);
    expect((await listInstruments(other.companyId)).some((i) => i.id === instrument.id)).toBe(false);
    await expect(
      transitionInstrument(other.ctx, { instrumentId: instrument.id, to: 'PORTFOLIO' }),
    ).rejects.toThrow(/notFound/);
    const auditCount = await testPrisma.auditLog.count({
      where: { companyId: c.companyId, entityId: pay.id },
    });
    expect(auditCount).toBeGreaterThanOrEqual(1);
  });
});
