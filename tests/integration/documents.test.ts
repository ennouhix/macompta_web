import { beforeAll, describe, expect, it } from 'vitest';
import { resetDb, testPrisma } from '../helpers/db';
import {
  asCtx,
  findTax,
  makeClient,
  makeDocument,
  makeValidatedInvoice,
  setupTestCompany,
  type TestCompany,
} from '../helpers/fixtures';
import {
  cancelDocument,
  convertQuoteToInvoice,
  createCreditNoteFromInvoice,
  deleteDocument,
  getDocument,
  updateDocument,
  validateDocument,
} from '@/lib/services/documents';
import { renderDocumentPdf } from '@/lib/document-delivery';
import { createPartner } from '@/lib/services/partners';
import { formatDateOnly, todayDateOnly } from '@/lib/dates';
import { fiscalYearOf } from '@/lib/dates';

let c: TestCompany;
let clientId: string;
let tax20: string;
let taxExempt: string;
let taxDed20: string;
let supplierId: string;

beforeAll(async () => {
  await resetDb();
  c = await setupTestCompany({ vatRegime: 'DEBITS' });
  const client = await makeClient(c.ctx, 'Client Facturation', '001525487000061');
  clientId = client.id;
  const sup = await createPartner(c.ctx, {
    type: 'SUPPLIER',
    name: 'Fournisseur Achat',
    ice: '001525487000063',
  });
  supplierId = sup.partner.id;
  tax20 = (await findTax(c.companyId, 'COLLECTED', { category: 'STANDARD', rateBps: 2000 })).id;
  taxExempt = (await findTax(c.companyId, 'COLLECTED', { category: 'EXEMPT_NO_CREDIT' })).id;
  taxDed20 = (await findTax(c.companyId, 'DEDUCTIBLE', { category: 'STANDARD', rateBps: 2000 })).id;
});

describe('documents — numérotation, calculs, immutabilité', () => {
  it('calcule les totaux ligne par ligne (remise, TVA, arrondi HALF_UP)', async () => {
    const inv = await makeValidatedInvoice(c.ctx, {
      partnerId: clientId,
      taxId: tax20,
      quantity: '2',
      priceHt: '1000.00',
      discount: '10',
    });
    const doc = await getDocument(c.companyId, inv.id);
    // 2 × 1000 = 2000 ; remise 10 % = 200 ; HT = 1800 ; TVA 20 % = 360 ; TTC = 2160
    expect(doc.totalHtCents).toBe(180000);
    expect(doc.discountCents).toBe(20000);
    expect(doc.totalVatCents).toBe(36000);
    expect(doc.totalTtcCents).toBe(216000);
    expect(doc.balanceDueCents).toBe(216000);
    expect(doc.lines[0].lineGrossCents).toBe(200000);
    expect(doc.lines[0].lineDiscountCents).toBe(20000);
    expect(doc.lines[0].lineSubtotalCents).toBe(180000);
    expect(doc.vatSummary).toHaveLength(1);
    expect(doc.vatSummary[0].taxRateBps).toBe(2000);
    expect(doc.vatSummary[0].taxCents).toBe(36000);
  });

  it('numérote de façon continue par type et exercice avec le préfixe configuré', async () => {
    const year = fiscalYearOf(todayDateOnly());
    const d1 = await makeValidatedInvoice(c.ctx, { partnerId: clientId, taxId: tax20, priceHt: '100' });
    expect(d1.number).toMatch(new RegExp(`^FA/${year}/\\d{4}$`));
    const n1 = Number(d1.number.split('/')[2]);
    const d2 = await makeValidatedInvoice(c.ctx, { partnerId: clientId, taxId: taxExempt, priceHt: '50' });
    expect(Number(d2.number.split('/')[2])).toBe(n1 + 1);

    // Avoir : séquence distincte
    const cn = await createCreditNoteFromInvoice(c.ctx, d1.id);
    const cnValidated = await validateDocument(c.ctx, cn.id);
    expect(cnValidated.number).toMatch(new RegExp(`^AV/${year}/\\d{4}$`));

    // Devis : séquence distincte
    const q = await makeDocument(c.ctx, { type: 'QUOTE', partnerId: clientId, taxId: tax20, validate: true });
    expect(q.number).toMatch(new RegExp(`^DEV/${year}/\\d{4}$`));

    // Préfixe personnalisé via la séquence
    await testPrisma.sequence.update({
      where: { companyId_type_fiscalYear: { companyId: c.companyId, type: 'INVOICE', fiscalYear: year } },
      data: { prefix: 'FAC' },
    });
    const d3 = await makeValidatedInvoice(c.ctx, { partnerId: clientId, taxId: tax20, priceHt: '100' });
    expect(d3.number).toMatch(new RegExp(`^FAC/${year}/\\d{4}$`));
    expect(Number(d3.number.split('/')[2])).toBe(n1 + 2);
  });

  it('numérotation concurrente : aucune collision, aucun trou', async () => {
    const year = fiscalYearOf(todayDateOnly());
    const seqBefore = await testPrisma.sequence.findUniqueOrThrow({
      where: { companyId_type_fiscalYear: { companyId: c.companyId, type: 'INVOICE', fiscalYear: year } },
    });
    const before = seqBefore.nextValue - 1;
    const drafts: string[] = [];
    for (let i = 0; i < 6; i++) {
      const d = await makeDocument(c.ctx, { partnerId: clientId, taxId: tax20, priceHt: '120' });
      drafts.push(d.id);
    }
    const results = await Promise.all(drafts.map((id) => validateDocument(c.ctx, id)));
    const nums = results.map((r) => Number(r.number.split('/')[2])).sort((a, b) => a - b);
    expect(new Set(nums).size).toBe(6);
    expect(nums).toEqual([before + 1, before + 2, before + 3, before + 4, before + 5, before + 6]);
  }, 30000);

  it('facture validée immuable : services et triggers PostgreSQL', async () => {
    const inv = await makeValidatedInvoice(c.ctx, { partnerId: clientId, taxId: tax20, priceHt: '500' });
    // Service : update et delete refusés
    await expect(
      updateDocument(c.ctx, inv.id, {
        type: 'INVOICE',
        partnerId: clientId,
        issueDate: '2026-03-10',
        dueDate: '',
        notes: '',
        paymentTerms: '',
        latePenaltyNote: '',
        lines: [
          {
            description: 'X',
            unit: 'U',
            quantity: '1',
            priceHt: '500',
            discount: '0',
            taxId: tax20,
            isAsset: false,
          },
        ],
      }),
    ).rejects.toThrow();
    await expect(deleteDocument(c.ctx, inv.id)).rejects.toThrow();
    // Trigger PostgreSQL : mutation directe refusée
    await expect(
      testPrisma.$executeRawUnsafe(`UPDATE "Document" SET "totalTtcCents" = 1 WHERE id = $1`, inv.id),
    ).rejects.toThrow();
    await expect(
      testPrisma.$executeRawUnsafe(`DELETE FROM "Document" WHERE id = $1`, inv.id),
    ).rejects.toThrow();
    const line = await testPrisma.documentLine.findFirstOrThrow({ where: { documentId: inv.id } });
    await expect(
      testPrisma.$executeRawUnsafe(`UPDATE "DocumentLine" SET "description" = 'hack' WHERE id = $1`, line.id),
    ).rejects.toThrow();
    await expect(
      testPrisma.$executeRawUnsafe(`DELETE FROM "DocumentLine" WHERE id = $1`, line.id),
    ).rejects.toThrow();
    const still = await getDocument(c.companyId, inv.id);
    expect(still.totalTtcCents).toBe(60000);
    expect(still.lines[0].description).toBe('Prestation de test');
  });

  it('brouillon modifiable puis supprimable', async () => {
    const draft = await makeDocument(c.ctx, { partnerId: clientId, taxId: tax20, priceHt: '100' });
    await updateDocument(c.ctx, draft.id, {
      type: 'INVOICE',
      partnerId: clientId,
      issueDate: '2026-03-11',
      dueDate: '',
      notes: 'modifié',
      paymentTerms: '',
      latePenaltyNote: '',
      lines: [
        {
          description: 'Nouvelle ligne',
          unit: 'U',
          quantity: '3',
          priceHt: '50',
          discount: '0',
          taxId: tax20,
          isAsset: false,
        },
      ],
    });
    const updated = await getDocument(c.companyId, draft.id);
    expect(updated.notes).toBe('modifié');
    expect(updated.totalTtcCents).toBe(18000); // 150 HT + 30 TVA
    await deleteDocument(c.ctx, draft.id);
    await expect(getDocument(c.companyId, draft.id)).rejects.toThrow();
  });

  it('avoir plafonné au restant de la facture d’origine', async () => {
    const inv = await makeValidatedInvoice(c.ctx, { partnerId: clientId, taxId: tax20, priceHt: '1000' }); // TTC 1200
    const cn1 = await makeDocument(c.ctx, {
      type: 'CREDIT_NOTE',
      partnerId: clientId,
      taxId: tax20,
      priceHt: '500', // TTC 600
      originalInvoiceId: inv.id,
    });
    await validateDocument(c.ctx, cn1.id);
    let orig = await getDocument(c.companyId, inv.id);
    expect(orig.creditedCents).toBe(60000);
    expect(orig.balanceDueCents).toBe(60000);
    expect(orig.status).toBe('PARTIALLY_PAID');

    const tooMuch = await makeDocument(c.ctx, {
      type: 'CREDIT_NOTE',
      partnerId: clientId,
      taxId: tax20,
      priceHt: '600', // TTC 720 > restant 600
      originalInvoiceId: inv.id,
    });
    await expect(validateDocument(c.ctx, tooMuch.id)).rejects.toThrow();

    const cn2 = await makeDocument(c.ctx, {
      type: 'CREDIT_NOTE',
      partnerId: clientId,
      taxId: tax20,
      priceHt: '500', // TTC 600
      originalInvoiceId: inv.id,
    });
    await validateDocument(c.ctx, cn2.id);
    orig = await getDocument(c.companyId, inv.id);
    expect(orig.creditedCents).toBe(120000);
    expect(orig.balanceDueCents).toBe(0);
    expect(orig.status).toBe('PAID');

    const third = await makeDocument(c.ctx, {
      type: 'CREDIT_NOTE',
      partnerId: clientId,
      taxId: tax20,
      priceHt: '1',
      originalInvoiceId: inv.id,
    });
    await expect(validateDocument(c.ctx, third.id)).rejects.toThrow();
  });

  it('avoir sans facture d’origine refusé', async () => {
    await expect(
      makeDocument(c.ctx, { type: 'CREDIT_NOTE', partnerId: clientId, taxId: tax20, priceHt: '10' }),
    ).rejects.toThrow();
  });

  it('conversion de devis en facture unique', async () => {
    const quote = await makeDocument(c.ctx, {
      type: 'QUOTE',
      partnerId: clientId,
      taxId: tax20,
      priceHt: '200',
    });
    await expect(convertQuoteToInvoice(c.ctx, quote.id)).rejects.toThrow(); // brouillon non validé
    await validateDocument(c.ctx, quote.id);
    const converted = await convertQuoteToInvoice(c.ctx, quote.id);
    const inv = await getDocument(c.companyId, converted.id);
    expect(inv.type).toBe('INVOICE');
    expect(inv.status).toBe('DRAFT');
    expect(inv.sourceQuote?.id).toBe(quote.id);
    expect(inv.totalTtcCents).toBe(24000);
    await expect(convertQuoteToInvoice(c.ctx, quote.id)).rejects.toThrow();
    // Un devis converti ne peut plus être annulé
    await expect(cancelDocument(c.ctx, quote.id)).rejects.toThrow();
    // Une facture ne s'annule pas : seul un avoir la corrige
    await expect(cancelDocument(c.ctx, inv.id)).rejects.toThrow();
  });

  it('isolation : un autre société ne lit ni ne valide le document', async () => {
    const other = await setupTestCompany({}, 'Autre Société');
    const inv = await makeDocument(c.ctx, { partnerId: clientId, taxId: tax20, priceHt: '100' });
    await expect(getDocument(other.companyId, inv.id)).rejects.toThrow();
    await expect(validateDocument(other.ctx, inv.id)).rejects.toThrow();
  });

  it('facture d’achat : ligne immobilisation marquée isAsset', async () => {
    const pi = await makeValidatedInvoice(c.ctx, {
      type: 'PURCHASE_INVOICE',
      partnerId: supplierId,
      taxId: taxDed20,
      priceHt: '1000',
      isAsset: true,
    });
    const doc = await getDocument(c.companyId, pi.id);
    expect(doc.lines[0].isAsset).toBe(true);
    expect(doc.totalVatCents).toBe(20000);
    expect(doc.totalTtcCents).toBe(120000);
    expect(doc.number).toMatch(/^ACH\//);
  });

  it('RBAC : READER ne peut rien écrire, SALES peut créer un document', async () => {
    const reader = asCtx(c, 'READER');
    await expect(
      makeDocument(reader, { partnerId: clientId, taxId: tax20, priceHt: '10' }),
    ).rejects.toThrow();
    const sales = asCtx(c, 'SALES');
    const inv = await makeDocument(sales, { partnerId: clientId, taxId: tax20, priceHt: '10' });
    await validateDocument(sales, inv.id);
    // READER peut lire
    const doc = await getDocument(c.companyId, inv.id);
    expect(doc.number).toBeTruthy();
  });

  it('audit : création et validation tracées', async () => {
    const inv = await makeValidatedInvoice(c.ctx, { partnerId: clientId, taxId: tax20, priceHt: '77' });
    const logs = await testPrisma.auditLog.findMany({ where: { companyId: c.companyId, entityId: inv.id } });
    expect(logs.map((l) => l.action)).toEqual(expect.arrayContaining(['CREATE', 'VALIDATE']));
    expect(logs.every((l) => l.userEmail === c.user.email)).toBe(true);
  });

  it('dates : échéance calculée depuis le délai de paiement par défaut', async () => {
    const issue = '2026-04-01';
    const inv = await makeValidatedInvoice(c.ctx, {
      partnerId: clientId,
      taxId: tax20,
      priceHt: '10',
      issueDate: issue,
    });
    const doc = await getDocument(c.companyId, inv.id);
    // Entreprise : 30 jours par défaut
    expect(doc.dueDate).not.toBeNull();
    expect(formatDateOnly(doc.dueDate!)).toBe('2026-05-01');
  });

  it('PDF facture FR et AR générés (en-tête %PDF, taille non triviale)', async () => {
    const inv = await makeValidatedInvoice(c.ctx, {
      partnerId: clientId,
      taxId: tax20,
      priceHt: '1234.56',
      issueDate: formatDateOnly(todayDateOnly()),
    });
    const fr = await renderDocumentPdf(c.companyId, inv.id, 'fr');
    expect(fr.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(fr.length).toBeGreaterThan(2000);
    const ar = await renderDocumentPdf(c.companyId, inv.id, 'ar');
    expect(ar.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(ar.length).toBeGreaterThan(2000);
    const en = await renderDocumentPdf(c.companyId, inv.id, 'en');
    expect(en.subarray(0, 5).toString('latin1')).toBe('%PDF-');
  }, 30000);
});
