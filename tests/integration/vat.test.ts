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
  computeAgedReceivables,
  computeVatReport,
  generateVatReport,
  getPurchaseJournal,
  getSalesJournal,
  getVatReport,
  listVatReports,
} from '@/lib/services/vat';
import { checkVatCoherence } from '@/lib/services/dashboard';
import { createPayment, transitionInstrument } from '@/lib/services/payments';
import { postEntry } from '@/lib/services/accounting';
import { forCompany } from '@/lib/tenant';
import { parseDateOnly, formatDateOnly } from '@/lib/dates';
import {
  vatReportCsv,
  vatReportXlsx,
  agedCsv,
  agedXlsx,
  journalCsv,
  journalXlsx,
} from '@/lib/exports/reports';
import { renderVatReportPdf, renderAgedPdf, renderJournalPdf } from '@/lib/pdf/reports';

let c: TestCompany;
let clientId: string;
let supplierId: string;
let t20: string;
let t10: string;
let tExempt: string;
let tOut: string;
let d20: string;
let d10: string;

let invoiceA: { id: string; number: string };
let invoiceB: { id: string; number: string };
let invoiceF: { id: string; number: string };
let creditNote: { id: string; number: string };

beforeAll(async () => {
  await resetDb();
  c = await setupTestCompany({ vatRegime: 'DEBITS' });
  clientId = (await makeClient(c.ctx, 'Client TVA', '001525487000061')).id;
  supplierId = (await makeSupplier(c.ctx, 'Fournisseur TVA', '001525487000062')).id;
  t20 = (await findTax(c.companyId, 'COLLECTED', { category: 'STANDARD', rateBps: 2000 })).id;
  t10 = (await findTax(c.companyId, 'COLLECTED', { category: 'STANDARD', rateBps: 1000 })).id;
  tExempt = (await findTax(c.companyId, 'COLLECTED', { category: 'EXEMPT_NO_CREDIT' })).id;
  tOut = (await findTax(c.companyId, 'COLLECTED', { category: 'OUT_OF_SCOPE' })).id;
  d20 = (await findTax(c.companyId, 'DEDUCTIBLE', { category: 'STANDARD', rateBps: 2000 })).id;
  d10 = (await findTax(c.companyId, 'DEDUCTIBLE', { category: 'STANDARD', rateBps: 1000 })).id;

  // --- Septembre 2026 : ventes (débits) ---
  invoiceA = await makeValidatedInvoice(c.ctx, {
    partnerId: clientId,
    taxId: t20,
    priceHt: '1000',
    issueDate: '2026-09-05',
    dueDate: '2026-10-05',
  }); // HT 1000, TVA 200, TTC 1200
  invoiceB = await makeValidatedInvoice(c.ctx, {
    partnerId: clientId,
    taxId: t10,
    priceHt: '2000',
    issueDate: '2026-09-06',
    dueDate: '2026-10-06',
  }); // HT 2000, TVA 200, TTC 2200
  await makeValidatedInvoice(c.ctx, {
    partnerId: clientId,
    taxId: tExempt,
    priceHt: '500',
    issueDate: '2026-09-07',
    dueDate: '2026-10-07',
  }); // exonéré
  await makeValidatedInvoice(c.ctx, {
    partnerId: clientId,
    taxId: tOut,
    priceHt: '300',
    issueDate: '2026-09-08',
    dueDate: '2026-10-08',
  }); // hors champ
  invoiceF = await makeValidatedInvoice(c.ctx, {
    partnerId: clientId,
    taxId: t20,
    priceHt: '1000',
    issueDate: '2026-09-12',
    dueDate: '2026-10-12',
  }); // HT 1000, TVA 200, TTC 1200

  // Avoir partiel sur A : HT 500, TVA 100, TTC 600
  const cn = await makeDocument(c.ctx, {
    type: 'CREDIT_NOTE',
    partnerId: clientId,
    taxId: t20,
    priceHt: '500',
    issueDate: '2026-09-20',
    originalInvoiceId: invoiceA.id,
  });
  const cnVal = await (await import('@/lib/services/documents')).validateDocument(c.ctx, cn.id);
  creditNote = { id: cn.id, number: cnVal.number };

  // Brouillon : ne doit pas apparaître dans le rapport
  await makeDocument(c.ctx, { partnerId: clientId, taxId: t20, priceHt: '9999', issueDate: '2026-09-15' });

  // --- Achats ---
  await makeValidatedInvoice(c.ctx, {
    type: 'PURCHASE_INVOICE',
    partnerId: supplierId,
    taxId: d20,
    priceHt: '1000',
    isAsset: true,
    issueDate: '2026-09-10',
  }); // immobilisation 1000 / TVA 200
  await makeValidatedInvoice(c.ctx, {
    type: 'PURCHASE_INVOICE',
    partnerId: supplierId,
    taxId: d10,
    priceHt: '500',
    isAsset: false,
    issueDate: '2026-09-11',
    extraLines: [{ description: 'Matériel', quantity: '1', priceHt: '200', taxId: d20, isAsset: true }],
  }); // charge 500 / TVA 50 + immobilisation 200 / TVA 40
});

describe('rapport de TVA — régime des débits', () => {
  it('regroupe les ventes par taux, les avoirs en négatif et exclut les brouillons', async () => {
    const snap = await computeVatReport(c.companyId, {
      periodType: 'MONTHLY',
      year: 2026,
      period: 9,
      regime: 'DEBITS',
    });
    expect(snap.periodLabel).toBe('2026-09');
    expect(snap.periodStart).toBe('2026-09-01');
    expect(snap.periodEnd).toBe('2026-09-30');
    expect(snap.regime).toBe('DEBITS');

    const byRubrique = new Map(snap.invoiced.map((l) => [l.rubriqueCode, l]));
    expect(byRubrique.get('TVA_COLLECTEE_20')).toMatchObject({ baseHtCents: 150000, taxCents: 30000 }); // A + F - avoir
    expect(byRubrique.get('TVA_COLLECTEE_10')).toMatchObject({ baseHtCents: 200000, taxCents: 20000 }); // B
    expect(byRubrique.get('TVA_EXONERE_SANS_DROIT')).toMatchObject({ baseHtCents: 50000, taxCents: 0 });
    expect(byRubrique.get('TVA_HORS_CHAMP')).toMatchObject({ baseHtCents: 30000, taxCents: 0 });

    expect(snap.totals).toMatchObject({
      invoicedBaseCents: 430000,
      invoicedTaxCents: 50000,
      deductibleAssetsBaseCents: 120000,
      deductibleAssetsTaxCents: 24000,
      deductibleChargesBaseCents: 50000,
      deductibleChargesTaxCents: 5000,
      deductibleTaxCents: 29000,
      vatDueCents: 21000,
      vatCreditCents: 0,
    });
    // Détail : avoir présent en signe -
    const cnDetail = snap.details.find((d) => d.sourceType === 'CREDIT_NOTE');
    expect(cnDetail).toMatchObject({
      documentId: creditNote.id,
      sign: -1,
      taxCents: -10000,
      baseHtCents: -50000,
    });
    // Brouillon exclu
    expect(snap.details.some((d) => d.taxCents === 199980)).toBe(false);
    // Rubriques configurables (5 rubriques internes)
    expect(snap.rubriques.map((r) => r.key)).toEqual([
      'VAT_COLLECTED',
      'VAT_DEDUCTIBLE_ASSETS',
      'VAT_DEDUCTIBLE_CHARGES',
      'VAT_DUE',
      'VAT_CREDIT',
    ]);
  });

  it('rapport trimestriel T3 agrège juillet-août-septembre et refuse un trimestre > 4', async () => {
    const q = await computeVatReport(c.companyId, {
      periodType: 'QUARTERLY',
      year: 2026,
      period: 3,
      regime: 'DEBITS',
    });
    expect(q.periodLabel).toBe('2026-T3');
    expect(q.periodStart).toBe('2026-07-01');
    expect(q.periodEnd).toBe('2026-09-30');
    expect(q.totals.vatDueCents).toBe(21000);
    await expect(
      generateVatReport(c.ctx, { periodType: 'QUARTERLY', year: 2026, period: 5, regime: 'DEBITS' }),
    ).rejects.toThrow();
  });

  it('génère et persiste un rapport (snapshot immuable), audité, isolé par société', async () => {
    const res = await generateVatReport(c.ctx, {
      periodType: 'MONTHLY',
      year: 2026,
      period: 9,
      regime: 'DEBITS',
    });
    expect(res.id).toBeTruthy();
    expect(res.snapshot.totals.vatDueCents).toBe(21000);

    const stored = await getVatReport(c.companyId, res.id);
    expect(stored.snapshot.totals.invoicedTaxCents).toBe(50000);
    expect(stored.snapshot.totals.deductibleTaxCents).toBe(29000);
    const listed = await listVatReports(c.companyId);
    expect(
      listed.some((r) => r.id === res.id && r.periodLabel === '2026-09' && r.vatDueCents === 21000),
    ).toBe(true);

    const audit = await testPrisma.auditLog.findFirst({
      where: { companyId: c.companyId, entityType: 'VatReport', entityId: res.id },
    });
    expect(audit?.action).toBe('CREATE');

    // Isolation
    const other = await setupTestCompany({}, 'Autre Société TVA');
    await expect(getVatReport(other.companyId, res.id)).rejects.toThrow(/notFound/);
    // RBAC : SALES ne peut pas générer
    await expect(
      generateVatReport(asCtx(c, 'SALES'), { periodType: 'MONTHLY', year: 2026, period: 9 }),
    ).rejects.toThrow(/forbidden/);
    // READER non plus
    await expect(
      generateVatReport(asCtx(c, 'READER'), { periodType: 'MONTHLY', year: 2026, period: 9 }),
    ).rejects.toThrow(/forbidden/);
  });

  it('crédit de TVA : achats sans ventes → vatCreditCents', async () => {
    const cred = await setupTestCompany({ vatRegime: 'DEBITS' }, 'Société Crédit TVA');
    const sup = await makeSupplier(cred.ctx, 'Fournisseur Crédit', '001525487000088');
    const ded = await findTax(cred.companyId, 'DEDUCTIBLE', { category: 'STANDARD', rateBps: 2000 });
    await makeValidatedInvoice(cred.ctx, {
      type: 'PURCHASE_INVOICE',
      partnerId: sup.id,
      taxId: ded.id,
      priceHt: '1000',
      isAsset: true,
      issueDate: '2026-10-05',
    });
    const snap = await computeVatReport(cred.companyId, {
      periodType: 'MONTHLY',
      year: 2026,
      period: 10,
      regime: 'DEBITS',
    });
    expect(snap.totals.vatDueCents).toBe(0);
    expect(snap.totals.vatCreditCents).toBe(20000);
    expect(snap.totals.deductibleAssetsTaxCents).toBe(20000);
  });
});

describe('rapport de TVA — régime des encaissements', () => {
  it('TVA assise sur les paiements alloués, avoirs à leur date, chèques seulement à l’encaissement', async () => {
    // Paiements partiels : A 600 (TTC) → base 500 TVA 100 ; B 1100 → base 1000 TVA 100
    await createPayment(c.ctx, {
      direction: 'INBOUND',
      partnerId: clientId,
      date: '2026-09-25',
      amount: '600',
      method: 'VIREMENT',
      reference: 'VIR-A',
      allocations: [{ documentId: invoiceA.id, amount: '600' }],
    });
    await createPayment(c.ctx, {
      direction: 'INBOUND',
      partnerId: clientId,
      date: '2026-09-26',
      amount: '1100',
      method: 'CARTE',
      reference: 'TPE-B',
      allocations: [{ documentId: invoiceB.id, amount: '1100' }],
    });
    // Achat P2 payé intégralement : 550 (charge 10%) + 240 (immobilisation 20%) = 790
    const purchaseDoc = await testPrisma.document.findFirstOrThrow({
      where: { companyId: c.companyId, type: 'PURCHASE_INVOICE', totalTtcCents: 79000n },
    });
    await createPayment(c.ctx, {
      direction: 'OUTBOUND',
      partnerId: supplierId,
      date: '2026-09-27',
      amount: '790',
      method: 'VIREMENT',
      reference: 'VIR-P2',
      allocations: [{ documentId: purchaseDoc.id, amount: '790' }],
    });
    // Chèque sur F (1200) : DRAFT puis déposé → exclu du régime encaissements
    const chqPay = await createPayment(c.ctx, {
      direction: 'INBOUND',
      partnerId: clientId,
      date: '2026-09-28',
      amount: '1200',
      method: 'CHEQUE',
      reference: 'CHQ-F',
      instrumentNumber: 'CHQ-TVA-1',
      instrumentBank: 'Banque Test',
      instrumentDueDate: '2026-10-10',
      allocations: [{ documentId: invoiceF.id, amount: '1200' }],
    });
    const instrument = await testPrisma.paymentInstrument.findUniqueOrThrow({
      where: { paymentId: chqPay.id },
    });

    let snap = await computeVatReport(c.companyId, {
      periodType: 'MONTHLY',
      year: 2026,
      period: 9,
      regime: 'ENCAISSEMENTS',
    });
    expect(snap.regime).toBe('ENCAISSEMENTS');
    // Ventes encaissées : A 500/100 + B 1000/100 - avoir 500/100 = base 1000, TVA 100
    expect(snap.totals.invoicedBaseCents).toBe(100000);
    expect(snap.totals.invoicedTaxCents).toBe(10000);
    // Achats payés : immobilisation 200/40, charge 500/50
    expect(snap.totals.deductibleAssetsBaseCents).toBe(20000);
    expect(snap.totals.deductibleAssetsTaxCents).toBe(4000);
    expect(snap.totals.deductibleChargesBaseCents).toBe(50000);
    expect(snap.totals.deductibleChargesTaxCents).toBe(5000);
    expect(snap.totals.deductibleTaxCents).toBe(9000);
    expect(snap.totals.vatDueCents).toBe(1000);
    expect(snap.details.some((d) => d.sourceType === 'PAYMENT' && d.documentId === invoiceF.id)).toBe(false);

    // Chèque en portefeuille puis déposé : toujours exclu
    await transitionInstrument(c.ctx, { instrumentId: instrument.id, to: 'PORTFOLIO' });
    await transitionInstrument(c.ctx, { instrumentId: instrument.id, to: 'DEPOSITED' });
    snap = await computeVatReport(c.companyId, {
      periodType: 'MONTHLY',
      year: 2026,
      period: 9,
      regime: 'ENCAISSEMENTS',
    });
    expect(snap.totals.invoicedTaxCents).toBe(10000);

    // Encaissement effectif : la TVA sur F devient exigible (base 1000, TVA 200)
    await transitionInstrument(c.ctx, { instrumentId: instrument.id, to: 'COLLECTED' });
    snap = await computeVatReport(c.companyId, {
      periodType: 'MONTHLY',
      year: 2026,
      period: 9,
      regime: 'ENCAISSEMENTS',
    });
    expect(snap.totals.invoicedBaseCents).toBe(200000);
    expect(snap.totals.invoicedTaxCents).toBe(30000);
    expect(snap.totals.vatDueCents).toBe(21000);
    expect(snap.details.filter((d) => d.sourceType === 'PAYMENT').length).toBeGreaterThanOrEqual(4);
  });
});

describe('contrôle de cohérence TVA ↔ comptabilité', () => {
  it('comptes TVA collectée et déductible égaux au rapport en régime débits', async () => {
    const coh = await checkVatCoherence(c.companyId, { periodType: 'MONTHLY', year: 2026, period: 9 });
    expect(coh.applicable).toBe(true);
    expect(coh.regime).toBe('DEBITS');
    expect(coh.reportCollectedCents).toBe(50000);
    expect(coh.accountCollectedCents).toBe(50000);
    expect(coh.diffCollectedCents).toBe(0);
    expect(coh.reportDeductibleCents).toBe(29000);
    expect(coh.accountDeductibleCents).toBe(29000);
    expect(coh.diffDeductibleCents).toBe(0);
    expect(coh.ok).toBe(true);
  });

  it('signale un écart si un mouvement manuel affecte un compte de TVA', async () => {
    const db = forCompany(c.companyId);
    await postEntry(db, c.companyId, {
      journalCode: 'OD',
      date: parseDateOnly('2026-09-29'),
      label: 'Écart de test',
      lines: [
        { accountCode: '3421', label: 'Écart de test', debitCents: 1000, creditCents: 0 },
        { accountCode: '4451', label: 'Écart de test', debitCents: 0, creditCents: 1000 },
      ],
    });
    const coh = await checkVatCoherence(c.companyId, { periodType: 'MONTHLY', year: 2026, period: 9 });
    expect(coh.ok).toBe(false);
    expect(coh.diffCollectedCents).toBe(1000);
    expect(coh.diffDeductibleCents).toBe(0);
  });

  it('non applicable en régime des encaissements (information seulement)', async () => {
    const enc = await setupTestCompany({ vatRegime: 'ENCAISSEMENTS' }, 'Société Encaissements');
    const coh = await checkVatCoherence(enc.companyId, { periodType: 'MONTHLY', year: 2026, period: 9 });
    expect(coh.applicable).toBe(false);
    expect(coh.regime).toBe('ENCAISSEMENTS');
  });
});

describe('balance âgée clients', () => {
  it('classe les soldes par tranche d’ancienneté et calcule les totaux', async () => {
    const aged = await setupTestCompany({ vatRegime: 'DEBITS' }, 'Société Âgée');
    const cli = await makeClient(aged.ctx, 'Client Âgé', '001525487000077');
    const tx = await findTax(aged.companyId, 'COLLECTED', { category: 'STANDARD', rateBps: 2000 });
    const specs: Array<[string, string]> = [
      ['2026-03-10', '2026-04-10'], // non échu
      ['2026-02-15', '2026-03-15'], // 16 j
      ['2026-01-20', '2026-02-20'], // 39 j
      ['2025-12-10', '2026-01-10'], // 80 j
      ['2025-11-01', '2025-12-01'], // 120 j
    ];
    for (const [issueDate, dueDate] of specs) {
      await makeValidatedInvoice(aged.ctx, {
        partnerId: cli.id,
        taxId: tx.id,
        priceHt: '100',
        issueDate,
        dueDate,
      });
    }
    // Facture entièrement payée : exclue
    const paid = await makeValidatedInvoice(aged.ctx, {
      partnerId: cli.id,
      taxId: tx.id,
      priceHt: '50',
      issueDate: '2025-11-01',
      dueDate: '2025-12-01',
    });
    await createPayment(aged.ctx, {
      direction: 'INBOUND',
      partnerId: cli.id,
      date: '2025-11-15',
      amount: '60',
      method: 'VIREMENT',
      allocations: [{ documentId: paid.id, amount: '60' }],
    });

    const asOf = parseDateOnly('2026-03-31');
    const res = await computeAgedReceivables(aged.companyId, asOf);
    expect(res.asOf).toBe('2026-03-31');
    expect(res.rows).toHaveLength(1);
    const row = res.rows[0];
    expect(row.partnerName).toBe('Client Âgé');
    expect(row.currentCents).toBe(12000);
    expect(row.days1to30Cents).toBe(12000);
    expect(row.days31to60Cents).toBe(12000);
    expect(row.days61to90Cents).toBe(12000);
    expect(row.over90Cents).toBe(12000);
    expect(row.totalCents).toBe(60000);
    expect(row.invoices).toHaveLength(5);
    expect(res.totals.totalCents).toBe(60000);
    expect(res.totals.over90Cents).toBe(12000);

    // Exports
    const csv = agedCsv(res);
    expect(csv).toContain('Client Âgé');
    expect(csv).toContain('120.00');
    expect(csv).toContain('TOTAL');
    const xlsx = await agedXlsx(res);
    expect(xlsx.subarray(0, 2).toString('latin1')).toBe('PK');
    expect(xlsx.length).toBeGreaterThan(1000);
    for (const locale of ['fr', 'ar', 'en']) {
      const pdf = await renderAgedPdf({ aged: res, companyName: aged.ctx.name, locale });
      expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
      expect(pdf.length).toBeGreaterThan(2000);
    }
  }, 30000);
});

describe('journaux des ventes et des achats + exports', () => {
  it('journal des ventes : avoir en négatif, totaux cohérents avec le rapport TVA', async () => {
    const from = parseDateOnly('2026-09-01');
    const to = parseDateOnly('2026-09-30');
    const journal = await getSalesJournal(c.companyId, from, to);
    expect(journal.rows).toHaveLength(6);
    const cnRow = journal.rows.find((r) => r.id === creditNote.id);
    expect(cnRow).toMatchObject({
      sign: -1,
      totalHtCents: 50000,
      totalVatCents: 10000,
      totalTtcCents: 60000,
    });
    expect(journal.totals).toEqual({ totalHtCents: 430000, totalVatCents: 50000, totalTtcCents: 480000 });
    // Cohérent avec le rapport débits
    const snap = await computeVatReport(c.companyId, {
      periodType: 'MONTHLY',
      year: 2026,
      period: 9,
      regime: 'DEBITS',
    });
    expect(journal.totals.totalHtCents).toBe(snap.totals.invoicedBaseCents);
    expect(journal.totals.totalVatCents).toBe(snap.totals.invoicedTaxCents);

    const csv = journalCsv(journal);
    expect(csv).toContain(invoiceA.number);
    expect(csv).toContain(creditNote.number);
    const xlsx = await journalXlsx(journal);
    expect(xlsx.subarray(0, 2).toString('latin1')).toBe('PK');
    for (const locale of ['fr', 'ar']) {
      const pdf = await renderJournalPdf({
        journal,
        title: 'Journal des ventes',
        companyName: c.ctx.name,
        locale,
      });
      expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
      expect(pdf.length).toBeGreaterThan(2000);
    }
  }, 30000);

  it('journal des achats', async () => {
    const journal = await getPurchaseJournal(
      c.companyId,
      parseDateOnly('2026-09-01'),
      parseDateOnly('2026-09-30'),
    );
    expect(journal.rows).toHaveLength(2);
    expect(journal.totals).toEqual({ totalHtCents: 170000, totalVatCents: 29000, totalTtcCents: 199000 });
    expect(journal.rows.every((r) => r.sign === 1)).toBe(true);
  });

  it('export CSV et XLSX du rapport de TVA + PDF FR/AR/EN', async () => {
    const snap = await computeVatReport(c.companyId, {
      periodType: 'MONTHLY',
      year: 2026,
      period: 9,
      regime: 'DEBITS',
    });
    const csv = vatReportCsv(snap);
    expect(csv).toContain('TVA facturee');
    expect(csv).toContain('TVA recuperable immobilisations');
    expect(csv).toContain('TVA recuperable charges');
    expect(csv).toContain('TVA due');
    expect(csv).toContain('Credit de TVA');
    const xlsx = await vatReportXlsx(snap);
    expect(xlsx.subarray(0, 2).toString('latin1')).toBe('PK');
    expect(xlsx.length).toBeGreaterThan(3000);
    for (const locale of ['fr', 'ar', 'en']) {
      const pdf = await renderVatReportPdf(snap, locale);
      expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
      expect(pdf.length).toBeGreaterThan(2000);
    }
  }, 30000);

  it('formatage des dates pour les filtres de journaux', () => {
    const d = parseDateOnly('2026-09-01');
    expect(formatDateOnly(d)).toBe('2026-09-01');
  });
});
