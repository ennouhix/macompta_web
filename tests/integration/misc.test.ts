import { existsSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { resetDb, testPrisma, createTestUser, VALID_RIB } from '../helpers/db';
import {
  asCtx,
  findTax,
  makeClient,
  makeDocument,
  makeValidatedInvoice,
  setupTestCompany,
  type TestCompany,
} from '../helpers/fixtures';
import { getDashboardData } from '@/lib/services/dashboard';
import {
  deleteAttachment,
  getAttachmentContent,
  globalSearch,
  listAuditLogs,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  saveAttachment,
} from '@/lib/services/misc';
import {
  changeMemberRole,
  inviteMember,
  listMembers,
  removeMember,
  updateCompanySettings,
} from '@/lib/services/companies';
import { createProduct } from '@/lib/services/catalog';
import { validateDocument } from '@/lib/services/documents';
import { createPayment, transitionInstrument } from '@/lib/services/payments';
import { createPartner } from '@/lib/services/partners';
import { addDays, formatDateOnly, todayDateOnly } from '@/lib/dates';
import { renderDepositSlipPdf } from '@/lib/pdf/deposit-slip';
import { storageRoot, safeStoragePath } from '@/lib/storage';

let c: TestCompany;
let clientId: string;
let noIceClientId: string;
let tax20: string;
let invoiceA: { id: string; number: string };
let invoiceC: { id: string; number: string };

beforeAll(async () => {
  await resetDb();
  c = await setupTestCompany({ vatRegime: 'DEBITS', reminderDaysBefore: 3 });
  clientId = (await makeClient(c.ctx, 'Client Tableau de Bord', '001525487000061')).id;
  const noIce = await createPartner(c.ctx, { type: 'CLIENT', name: 'Client Sans ICE Dashboard', ice: '' });
  noIceClientId = noIce.partner.id;
  tax20 = (await findTax(c.companyId, 'COLLECTED', { category: 'STANDARD', rateBps: 2000 })).id;

  const today = todayDateOnly();
  const todayStr = formatDateOnly(today);
  invoiceA = await makeValidatedInvoice(c.ctx, {
    partnerId: clientId,
    taxId: tax20,
    priceHt: '1000',
    issueDate: todayStr,
    dueDate: formatDateOnly(addDays(today, 10)),
  });
  await makeValidatedInvoice(c.ctx, {
    partnerId: clientId,
    taxId: tax20,
    priceHt: '200',
    issueDate: formatDateOnly(addDays(today, -5)),
    dueDate: formatDateOnly(addDays(today, -1)),
  });
  invoiceC = await makeValidatedInvoice(c.ctx, {
    partnerId: clientId,
    taxId: tax20,
    priceHt: '100',
    issueDate: todayStr,
    dueDate: formatDateOnly(addDays(today, 5)),
  });
  // Encaissement partiel de A (500 €)
  await createPayment(c.ctx, {
    direction: 'INBOUND',
    partnerId: clientId,
    date: todayStr,
    amount: '500',
    method: 'VIREMENT',
    reference: 'VIR-DASH',
    allocations: [{ documentId: invoiceA.id, amount: '500' }],
  });
  // Chèque sur C puis impayé → instrument UNPAID, facture rouverte
  const pay = await createPayment(c.ctx, {
    direction: 'INBOUND',
    partnerId: clientId,
    date: todayStr,
    amount: '120',
    method: 'CHEQUE',
    reference: 'CHQ-DASH',
    instrumentNumber: 'CHQ-DASH-1',
    instrumentBank: 'Banque Test',
    instrumentDueDate: formatDateOnly(addDays(today, 3)),
    allocations: [{ documentId: invoiceC.id, amount: '120' }],
  });
  const ins = await testPrisma.paymentInstrument.findUniqueOrThrow({ where: { paymentId: pay.id } });
  await transitionInstrument(c.ctx, { instrumentId: ins.id, to: 'PORTFOLIO' });
  await transitionInstrument(c.ctx, {
    instrumentId: ins.id,
    to: 'UNPAID',
    fees: '0',
    note: 'Impayé dashboard',
  });
});

describe('tableau de bord', () => {
  it('calcule CA, encaissements, créances, échéances, TVA estimée et alertes de conformité', async () => {
    const d = await getDashboardData(c.companyId);
    const today = todayDateOnly();
    const year = today.getUTCFullYear();
    const month = today.getUTCMonth() + 1;
    expect(d.year).toBe(year);
    expect(d.month).toBe(month);
    expect(d.today).toBe(formatDateOnly(today));

    expect(d.yearRevenueHtCents).toBe(130000); // 1000 + 200 + 100 HT
    expect(d.monthRevenueHtCents).toBe(130000);
    expect(d.monthPaymentsCents).toBe(50000); // seul le virement actif compte
    expect(d.receivablesCents).toBe(106000); // A 700 + B 240 + C 120
    expect(d.overdueCents).toBe(24000);
    expect(d.overdueCount).toBe(1);
    expect(d.dueNext30Cents).toBe(82000); // A 700 + C 120
    expect(d.unpaidInstrumentsCount).toBe(1);
    expect(d.unpaidInstrumentsCents).toBe(12000);

    expect(d.vat.periodLabel).toBe(`${year}-${String(month).padStart(2, '0')}`);
    expect(d.vat.regime).toBe('DEBITS');
    expect(d.vat.invoicedTaxCents).toBe(26000); // 200 + 40 + 20
    expect(d.vat.deductibleTaxCents).toBe(0);
    expect(d.vat.vatDueCents).toBe(26000);
    expect(d.vat.vatCreditCents).toBe(0);

    expect(d.series).toHaveLength(6);
    expect(d.series[5].month).toBe(`${year}-${String(month).padStart(2, '0')}`);
    expect(d.series[5].revenueHtCents).toBe(130000);

    expect(d.alerts.partnersMissingIce).toBe(1);
    expect(d.alerts.overdueCount).toBe(1);
    expect(d.alerts.unpaidInstrumentsCount).toBe(1);
    expect(d.alerts.vatCoherenceOk).toBe(true);
    expect(d.alerts.rejectedEInvoice).toBe(0);
    expect(d.totalComplianceAlerts).toBe(3);

    expect(d.recentDocs).toHaveLength(3);
    expect(d.recentPayments).toHaveLength(2);
    expect(d.recentDocs.every((x) => x.partnerName === 'Client Tableau de Bord')).toBe(true);
    expect(d.recentPayments.some((p) => p.reference === 'CHQ-DASH')).toBe(true);
  });

  it('isolation : le tableau de bord d’une autre société est vide', async () => {
    const other = await setupTestCompany({}, 'Autre Société Dashboard');
    const d = await getDashboardData(other.companyId);
    expect(d.yearRevenueHtCents).toBe(0);
    expect(d.receivablesCents).toBe(0);
    expect(d.totalComplianceAlerts).toBe(0);
    expect(d.recentDocs).toEqual([]);
    expect(d.series.every((s) => s.revenueHtCents === 0)).toBe(true);
  });
});

describe('recherche globale, audit, notifications, pièces jointes', () => {
  it('recherche globale : tiers, documents, produits (et requête trop courte ignorée)', async () => {
    const prod = await createProduct(c.ctx, {
      name: 'Ordinateur Portable Zenith',
      description: 'Test recherche',
      priceHt: '5000',
      taxId: tax20,
      unit: 'U',
      isActive: true,
    });
    expect(prod.id).toBeTruthy();
    const byPartner = await globalSearch(c.companyId, 'Tableau de Bord');
    expect(byPartner.partners.some((p) => p.name === 'Client Tableau de Bord')).toBe(true);
    expect(byPartner.documents.length).toBeGreaterThanOrEqual(3);
    const byProduct = await globalSearch(c.companyId, 'zenith');
    expect(byProduct.products.some((p) => p.id === prod.id && p.name === 'Ordinateur Portable Zenith')).toBe(
      true,
    );
    const byNumber = await globalSearch(c.companyId, invoiceA.number);
    expect(byNumber.documents.some((doc) => doc.id === invoiceA.id)).toBe(true);
    expect(await globalSearch(c.companyId, 'a')).toEqual({ partners: [], documents: [], products: [] });
    const other = await setupTestCompany({}, 'Autre Recherche');
    expect(await globalSearch(other.companyId, 'Zenith')).toEqual({
      partners: [],
      documents: [],
      products: [],
    });
  });

  it('journal d’audit : filtres action/entité et pagination', async () => {
    const all = await listAuditLogs(c.companyId, { page: 1 });
    expect(all.total).toBeGreaterThan(5);
    expect(all.page).toBe(1);
    expect(all.pageSize).toBe(50);
    expect(all.pageCount).toBeGreaterThanOrEqual(1);
    const validates = await listAuditLogs(c.companyId, { action: 'VALIDATE', entityType: 'Document' });
    expect(validates.total).toBe(3);
    expect(validates.items.every((l) => l.action === 'VALIDATE' && l.entityType === 'Document')).toBe(true);
    const partners = await listAuditLogs(c.companyId, { entityType: 'Partner' });
    expect(partners.items.some((l) => l.summary.includes('Client Tableau de Bord'))).toBe(true);
    // Isolation : autre société n'a que ses propres journaux
    const other = await setupTestCompany({}, 'Autre Audit');
    const otherLogs = await listAuditLogs(other.companyId);
    expect(otherLogs.items.every((l) => l.companyId === other.companyId)).toBe(true);
    expect(otherLogs.items.some((l) => l.entityId === invoiceA.id)).toBe(false);
  });

  it('notifications in-app : lecture individuelle et globale', async () => {
    const n1 = await testPrisma.notification.create({
      data: {
        companyId: c.companyId,
        userId: c.user.id,
        type: 'INVOICE_DUE',
        dedupeKey: 'test-n1',
        title: 'T1',
        body: 'B1',
        link: '/documents/x',
      },
    });
    await testPrisma.notification.create({
      data: {
        companyId: c.companyId,
        userId: c.user.id,
        type: 'INSTRUMENT_DUE',
        dedupeKey: 'test-n2',
        title: 'T2',
        body: 'B2',
        link: '/instruments',
      },
    });
    const before = await listNotifications(c.companyId, c.user.id);
    expect(before.unread).toBeGreaterThanOrEqual(2);
    expect(before.items.some((n) => n.id === n1.id)).toBe(true);

    // Une autre société ne peut pas marquer cette notification
    const other = await setupTestCompany({}, 'Autre Notifications');
    await markNotificationRead(other.ctx, n1.id);
    expect((await testPrisma.notification.findUniqueOrThrow({ where: { id: n1.id } })).readAt).toBeNull();

    await markNotificationRead(c.ctx, n1.id);
    expect((await testPrisma.notification.findUniqueOrThrow({ where: { id: n1.id } })).readAt).not.toBeNull();
    const afterOne = await listNotifications(c.companyId, c.user.id);
    expect(afterOne.items.find((n) => n.id === n1.id)?.readAt).not.toBeNull();

    await markAllNotificationsRead(c.ctx);
    const afterAll = await listNotifications(c.companyId, c.user.id);
    expect(afterAll.unread).toBe(0);
  });

  it('pièces jointes : validation type/taille, stockage, accès isolé, suppression', async () => {
    const buffer = Buffer.from('%PDF-1.4\n%contenu de test\n');
    const saved = await saveAttachment(c.ctx, invoiceA.id, {
      name: 'scan-facture.pdf',
      type: 'application/pdf',
      buffer,
    });
    const got = await getAttachmentContent(c.companyId, saved.id);
    expect(got.buffer.equals(buffer)).toBe(true);
    expect(got.attachment.filename).toBe('scan-facture.pdf');
    expect(got.attachment.sizeBytes).toBe(buffer.length);
    expect(existsSync(safeStoragePath(got.attachment.storageKey))).toBe(true);

    // Validation
    await expect(
      saveAttachment(c.ctx, invoiceA.id, { name: 'x.html', type: 'text/html', buffer }),
    ).rejects.toThrow(/attachmentType/);
    await expect(
      saveAttachment(c.ctx, invoiceA.id, {
        name: 'vide.pdf',
        type: 'application/pdf',
        buffer: Buffer.alloc(0),
      }),
    ).rejects.toThrow(/attachmentEmpty/);
    await expect(
      saveAttachment(c.ctx, invoiceA.id, {
        name: 'trop.pdf',
        type: 'application/pdf',
        buffer: Buffer.alloc(5 * 1024 * 1024 + 1),
      }),
    ).rejects.toThrow(/attachmentTooLarge/);
    await expect(
      saveAttachment(asCtx(c, 'READER'), invoiceA.id, { name: 'x.pdf', type: 'application/pdf', buffer }),
    ).rejects.toThrow(/forbidden/);

    // Isolation
    const other = await setupTestCompany({}, 'Autre PJ');
    await expect(getAttachmentContent(other.companyId, saved.id)).rejects.toThrow(/notFound/);
    // Document inexistant
    await expect(
      saveAttachment(c.ctx, 'doc-inexistant', { name: 'x.pdf', type: 'application/pdf', buffer }),
    ).rejects.toThrow(/notFound/);

    // Suppression par un rôle autorisé (ACCOUNTANT)
    await deleteAttachment(asCtx(c, 'ACCOUNTANT'), saved.id);
    await expect(getAttachmentContent(c.companyId, saved.id)).rejects.toThrow(/notFound/);
    expect(existsSync(safeStoragePath(got.attachment.storageKey))).toBe(false);
    // READER ne peut pas supprimer
    const saved2 = await saveAttachment(c.ctx, invoiceA.id, {
      name: 'scan2.pdf',
      type: 'application/pdf',
      buffer,
    });
    await expect(deleteAttachment(asCtx(c, 'READER'), saved2.id)).rejects.toThrow(/forbidden/);
    // SALES dispose de attachments.write et peut supprimer
    await deleteAttachment(asCtx(c, 'SALES'), saved2.id);
  });
});

describe('paramètres société, ICE obligatoire, membres et rôles', () => {
  it('paramètres : ADMIN autorisé, SALES/ACCOUNTANT interdits, audit', async () => {
    const payload = {
      requireClientIce: true,
      cashLimit: '5000',
      cashLimitPeriod: 'MONTH' as const,
      cashLimitMode: 'BLOCK' as const,
      reminderDaysBefore: 5,
      paymentTermsDays: 15,
      latePenaltyRate: '1.5',
      legalMentions: 'Mentions légales de test',
      invoiceFooterNote: 'Merci',
    };
    await expect(updateCompanySettings(asCtx(c, 'SALES'), payload)).rejects.toThrow(/forbidden/);
    await expect(updateCompanySettings(asCtx(c, 'ACCOUNTANT'), payload)).rejects.toThrow(/forbidden/);
    await updateCompanySettings(asCtx(c, 'ADMIN'), payload);
    const company = await testPrisma.company.findUniqueOrThrow({ where: { id: c.companyId } });
    expect(company.requireClientIce).toBe(true);
    expect(company.cashLimitCents).toBe(500000n);
    expect(company.cashLimitMode).toBe('BLOCK');
    expect(company.reminderDaysBefore).toBe(5);
    expect(company.paymentTermsDays).toBe(15);
    const log = await testPrisma.auditLog.findFirst({
      where: { companyId: c.companyId, entityType: 'Company', action: 'SETTINGS' },
      orderBy: { createdAt: 'desc' },
    });
    expect(log?.summary).toContain('paramètres');
  });

  it('ICE client obligatoire à la validation si l’option est activée', async () => {
    const draft = await makeDocument(c.ctx, {
      partnerId: noIceClientId,
      taxId: tax20,
      priceHt: '100',
      issueDate: formatDateOnly(todayDateOnly()),
    });
    await expect(validateDocument(c.ctx, draft.id)).rejects.toThrow(/clientIceRequired/);
    // Une fois l'option désactivée, la validation passe
    await updateCompanySettings(c.ctx, {
      requireClientIce: false,
      cashLimit: '5000',
      cashLimitPeriod: 'MONTH',
      cashLimitMode: 'BLOCK',
      reminderDaysBefore: 5,
      paymentTermsDays: 15,
      latePenaltyRate: '1.5',
      legalMentions: 'Mentions légales de test',
      invoiceFooterNote: 'Merci',
    });
    const v = await validateDocument(c.ctx, draft.id);
    expect(v.number).toBeTruthy();
  });

  it('membres : invitation, changement de rôle, dernier propriétaire protégé, RBAC', async () => {
    const u2 = await createTestUser('Membre Deux');
    const u3 = await createTestUser('Membre Trois');
    await expect(inviteMember(asCtx(c, 'SALES'), { email: u2.email, role: 'SALES' })).rejects.toThrow(
      /forbidden/,
    );
    await expect(
      inviteMember(asCtx(c, 'ACCOUNTANT'), { email: u2.email, role: 'ACCOUNTANT' }),
    ).rejects.toThrow(/forbidden/);
    await expect(inviteMember(c.ctx, { email: 'inconnu@test.local', role: 'SALES' })).rejects.toThrow(
      /userNotFound/,
    );
    await inviteMember(c.ctx, { email: u2.email, role: 'ACCOUNTANT' });
    await expect(inviteMember(c.ctx, { email: u2.email, role: 'SALES' })).rejects.toThrow(/memberExists/);
    let members = await listMembers(c.companyId);
    expect(members).toHaveLength(2);
    const m2 = members.find((m) => m.userId === u2.id)!;
    expect(m2.role).toBe('ACCOUNTANT');

    // Un ADMIN ne peut pas nommer OWNER
    const adminCtx = { ...c.ctx, role: 'ADMIN' as const };
    await expect(inviteMember(adminCtx, { email: u3.email, role: 'OWNER' })).rejects.toThrow(/forbidden/);
    await expect(changeMemberRole(adminCtx, m2.id, 'OWNER')).rejects.toThrow(/forbidden/);
    // ADMIN peut changer un rôle non-OWNER
    await changeMemberRole(adminCtx, m2.id, 'SALES');
    members = await listMembers(c.companyId);
    expect(members.find((m) => m.userId === u2.id)?.role).toBe('SALES');

    // Dernier OWNER ne peut être rétrogradé ni supprimé
    const ownerMembership = members.find((m) => m.role === 'OWNER')!;
    await expect(changeMemberRole(c.ctx, ownerMembership.id, 'ADMIN')).rejects.toThrow(/lastOwner/);
    await expect(removeMember(c.ctx, ownerMembership.id)).rejects.toThrow();

    // Auto-suppression interdite
    await inviteMember(c.ctx, { email: u3.email, role: 'ACCOUNTANT' });
    members = await listMembers(c.companyId);
    const selfMembership = members.find((m) => m.userId === c.user.id)!;
    await expect(removeMember(c.ctx, selfMembership.id)).rejects.toThrow(/lastOwner/); // seul owner
    const m3 = members.find((m) => m.userId === u3.id)!;
    await removeMember(c.ctx, m3.id);
    members = await listMembers(c.companyId);
    expect(members.some((m) => m.userId === u3.id)).toBe(false);
    // Un ADMIN ne peut pas retirer le OWNER
    const ownerCtx = asCtx(c, 'OWNER');
    const adminCtx2 = { ...c.ctx, userId: u2.id, userEmail: u2.email, role: 'ADMIN' as const };
    await expect(removeMember(adminCtx2, members.find((m) => m.role === 'OWNER')!.id)).rejects.toThrow(
      /lastOwner/,
    );
    await removeMember(ownerCtx, m2.id);
    expect(await listMembers(c.companyId)).toHaveLength(1);
  });
});

describe('bordereau de remise en banque (PDF)', () => {
  it('génère un bordereau FR/AR/EN valide', async () => {
    const props = {
      company: {
        name: 'Atlas Test SARL',
        ice: '001525487000061',
        ifNumber: '1234567',
        address: '12 rue des Tests',
        city: 'Casablanca',
      },
      bank: { label: 'Compte principal', bankName: 'Banque Test', rib: VALID_RIB },
      instruments: [
        {
          type: 'CHEQUE' as const,
          number: 'CHQ-100001',
          bankName: 'Banque Populaire',
          drawer: 'Client Tableau de Bord',
          dueDate: todayDateOnly(),
          amountCents: 120000,
        },
        {
          type: 'EFFET' as const,
          number: 'EFF-200001',
          bankName: 'Attijariwafa Bank',
          drawer: 'Fournisseur Test',
          dueDate: addDays(todayDateOnly(), 5),
          amountCents: 50000,
        },
      ],
      depositDate: todayDateOnly(),
      locale: 'fr',
    };
    for (const locale of ['fr', 'ar', 'en']) {
      const pdf = await renderDepositSlipPdf({ ...props, locale });
      expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
      expect(pdf.length).toBeGreaterThan(1500);
    }
  }, 30000);

  it('stockage local : racine dédiée', () => {
    expect(storageRoot()).toBeTruthy();
    expect(() => safeStoragePath('../evasion')).toThrow();
  });
});
