import { beforeAll, describe, expect, it } from 'vitest';
import { forCompany } from '@/lib/tenant';
import { createPartner, listPartners } from '@/lib/services/partners';
import { createDocument, validateDocument } from '@/lib/services/documents';
import { ctxFor, resetDb, createTestUser, setupCompany, testPrisma } from '../helpers/db';

let userA: { id: string; email: string; name: string };
let userB: { id: string; email: string; name: string };
let companyA: string;
let companyB: string;

beforeAll(async () => {
  await resetDb();
  userA = await createTestUser('Alice');
  userB = await createTestUser('Bob');
  companyA = (await setupCompany(userA, {}, 'Société A')).companyId;
  companyB = (await setupCompany(userB, {}, 'Société B')).companyId;
});

describe('isolation stricte par société (couche tenant)', () => {
  it('isole les lectures entre sociétés', async () => {
    const ctxA = ctxFor(userA, companyA);
    const ctxB = ctxFor(userB, companyB);
    await createPartner(ctxA, { type: 'CLIENT', name: 'Client A', ice: '' });
    await createPartner(ctxB, { type: 'CLIENT', name: 'Client B', ice: '' });
    const listA = await listPartners(companyA);
    const listB = await listPartners(companyB);
    expect(listA.items.map((p) => p.name)).toEqual(['Client A']);
    expect(listB.items.map((p) => p.name)).toEqual(['Client B']);
    const dbA = forCompany(companyA);
    const dbB = forCompany(companyB);
    expect(await dbA.partner.count()).toBe(1);
    expect(await dbB.partner.count()).toBe(1);
  });

  it("empêche la lecture par identifiant d'une ligne d'une autre société", async () => {
    const ctxA = ctxFor(userA, companyA);
    const partnerA = await createPartner(ctxA, { type: 'CLIENT', name: 'Client Secret A', ice: '' });
    const dbB = forCompany(companyB);
    expect(await dbB.partner.findFirst({ where: { id: partnerA.partner.id } })).toBeNull();
    expect(await dbB.partner.findMany({ where: { id: partnerA.partner.id } })).toHaveLength(0);
    await expect(dbB.partner.findUniqueOrThrow({ where: { id: partnerA.partner.id } })).rejects.toThrow();
  });

  it('empêche les mises à jour et suppressions croisées', async () => {
    const ctxA = ctxFor(userA, companyA);
    const partnerA = await createPartner(ctxA, { type: 'CLIENT', name: 'Client MAJ A', ice: '' });
    const dbB = forCompany(companyB);
    await expect(
      dbB.partner.update({ where: { id: partnerA.partner.id }, data: { name: 'Hacké' } }),
    ).rejects.toThrow();
    await expect(dbB.partner.delete({ where: { id: partnerA.partner.id } })).rejects.toThrow();
    const updated = await testPrisma.partner.findUniqueOrThrow({ where: { id: partnerA.partner.id } });
    expect(updated.name).toBe('Client MAJ A');
  });

  it('empêche un service de société B de valider un document de la société A', async () => {
    const ctxA = ctxFor(userA, companyA);
    const ctxB = ctxFor(userB, companyB);
    const partner = await createPartner(ctxA, {
      type: 'CLIENT',
      name: 'Client Docs A',
      ice: '001525487000061',
    });
    const taxes = await testPrisma.tax.findMany({
      where: { companyId: companyA, kind: 'COLLECTED', category: 'STANDARD' },
    });
    const tax20 = taxes.find((t) => t.rateBps === 2000)!;
    const created = await createDocument(ctxA, {
      type: 'INVOICE',
      partnerId: partner.partner.id,
      issueDate: '2026-03-10',
      dueDate: '',
      notes: '',
      paymentTerms: '',
      latePenaltyNote: '',
      lines: [
        {
          description: 'Prestation',
          unit: 'U',
          quantity: '1',
          priceHt: '1000',
          discount: '0',
          taxId: tax20.id,
          isAsset: false,
        },
      ],
    });
    await expect(validateDocument(ctxB, created.id)).rejects.toThrow();
    // La société B ne peut pas utiliser le partenaire de A dans un document
    const taxesB = await testPrisma.tax.findMany({
      where: { companyId: companyB, kind: 'COLLECTED', category: 'STANDARD' },
    });
    const taxB = taxesB.find((t) => t.rateBps === 2000)!;
    await expect(
      createDocument(ctxB, {
        type: 'INVOICE',
        partnerId: partner.partner.id,
        issueDate: '2026-03-10',
        dueDate: '',
        notes: '',
        paymentTerms: '',
        latePenaltyNote: '',
        lines: [
          {
            description: 'Prestation',
            unit: 'U',
            quantity: '1',
            priceHt: '1000',
            discount: '0',
            taxId: taxB.id,
            isAsset: false,
          },
        ],
      }),
    ).rejects.toThrow();
  });

  it('refuse explicitement de filtrer ou créer sur une autre société', async () => {
    const dbA = forCompany(companyA);
    await expect(dbA.partner.findMany({ where: { companyId: companyB } })).rejects.toThrow(/Tentative/);
    await expect(
      dbA.partner.create({
        data: { companyId: companyB, type: 'CLIENT', name: 'Intrus', company: undefined } as any,
      }),
    ).rejects.toThrow(/Tentative/);
  });

  it('isole les séquences, journaux et audits', async () => {
    const dbA = forCompany(companyA);
    const dbB = forCompany(companyB);
    const auditsB = await dbB.auditLog.findMany();
    expect(auditsB.every((a) => a.companyId === companyB)).toBe(true);
    const seqA = await dbA.sequence.findMany();
    expect(seqA.every((s) => s.companyId === companyA)).toBe(true);
    expect(await dbB.sequence.count()).toBe(5);
  });

  it("refuse la lecture d'un document d'une autre société via getDocument", async () => {
    const docsA = await testPrisma.document.findMany({ where: { companyId: companyA } });
    expect(docsA.length).toBeGreaterThan(0);
    const { getDocument } = await import('@/lib/services/documents');
    await expect(getDocument(companyB, docsA[0].id)).rejects.toThrow();
  });
});
