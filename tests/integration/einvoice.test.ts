import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { resetDb, testPrisma } from '../helpers/db';
import {
  asCtx,
  findTax,
  makeClient,
  makeValidatedInvoice,
  setupTestCompany,
  type TestCompany,
} from '../helpers/fixtures';
import {
  getEInvoiceDashboard,
  getEInvoiceLogs,
  getProvider,
  type EInvoiceProvider,
  MockProvider,
  processPendingEInvoices,
  registerProvider,
  retryEInvoice,
} from '@/lib/services/einvoice';
import { createPartner } from '@/lib/services/partners';
import { updateEInvoiceSettings } from '@/lib/services/companies';
import { storageRoot } from '@/lib/storage';

let c: TestCompany;
let withIceId: string;
let noIceId: string;
let tax20: string;
let acceptProvider: MockProvider;
let errorProvider: MockProvider;

beforeAll(async () => {
  await resetDb();
  c = await setupTestCompany({ vatRegime: 'DEBITS' });
  withIceId = (await makeClient(c.ctx, 'Client E-Facture ICE', '001525487000061')).id;
  const noIce = await createPartner(c.ctx, { type: 'CLIENT', name: 'Client Sans ICE', ice: '' });
  noIceId = noIce.partner.id;
  tax20 = (await findTax(c.companyId, 'COLLECTED', { category: 'STANDARD', rateBps: 2000 })).id;
  await updateEInvoiceSettings(c.ctx, {
    einvoiceEnabled: true,
    einvoiceEnv: 'TEST',
    einvoiceMaxAttempts: 3,
    einvoiceRetryBaseMinutes: 15,
  });
  acceptProvider = new MockProvider({ mode: 'accept' });
  errorProvider = new MockProvider({ mode: 'network-error' });
});

function archiveFile(relativePath: string): string {
  return path.join(storageRoot(), relativePath);
}

describe('MockProvider (aucun appel DGI réel)', () => {
  it('construit un payload de simulation explicitement non officiel et gère les réponses', async () => {
    const provider = new MockProvider({ mode: 'accept' });
    const externalId = 'ext-1';
    const sent = await provider.send({
      buyer: { ice: '001525487000061' },
      invoice: { number: 'FA/2026/0001' },
    });
    expect(sent.outcome).toBe('ACCEPTED');
    expect(sent.externalId).toMatch(/^MOCK-/);
    const parsed = provider.parseResponse(sent.raw);
    expect(parsed.outcome).toBe('ACCEPTED');
    expect(parsed.externalId).toBe(sent.externalId);
    expect(provider.parseResponse({ code: 'MOCK_REJECTED', message: 'x' }).outcome).toBe('REJECTED');
    expect(provider.parseResponse({ code: 'MISSING_BUYER_ICE' }).outcome).toBe('REJECTED');
    expect(provider.parseResponse({ foo: 'bar' }).outcome).toBe('ERROR');
    const rej = await new MockProvider({ mode: 'reject' }).send({});
    expect(rej.outcome).toBe('REJECTED');
    await expect(new MockProvider({ mode: 'network-error' }).send({})).rejects.toThrow(/MOCK_NETWORK_ERROR/);
    const noIce = await provider.send({ buyer: {} });
    expect(noIce.outcome).toBe('REJECTED');
    expect((await provider.checkStatus(sent.externalId!)).status).toBe('ACCEPTED');
    expect((await provider.checkStatus('inconnu')).status).toBe('UNKNOWN');
    void externalId;
  });

  it('getProvider / registerProvider', () => {
    expect(getProvider('mock').name).toBe('mock');
    const base = new MockProvider({ mode: 'accept' });
    const custom: EInvoiceProvider = {
      name: 'custom-test',
      buildPayload: (input) => base.buildPayload(input),
      send: (payload) => base.send(payload),
      parseResponse: (raw) => base.parseResponse(raw),
      checkStatus: (externalId) => base.checkStatus(externalId),
    };
    registerProvider(custom);
    expect(getProvider('custom-test').name).toBe('custom-test');
    expect(() => getProvider('inconnu')).toThrow(/providerUnknown/);
  });
});

describe('facturation électronique — file, succès, rejet, réessais, idempotence', () => {
  it('met en file à la validation, envoie, archive et ne renvoie jamais une facture acceptée', async () => {
    const inv = await makeValidatedInvoice(c.ctx, { partnerId: withIceId, taxId: tax20, priceHt: '1000' });
    expect(inv.number).toMatch(/^FA\//);
    const log = await testPrisma.eInvoiceLog.findUniqueOrThrow({
      where: { documentId_environment: { documentId: inv.id, environment: 'TEST' } },
    });
    expect(log.status).toBe('PENDING');
    expect(log.attempts).toBe(0);
    expect(log.maxAttempts).toBe(3);
    expect(log.provider).toBe('mock');
    expect(log.idempotencyKey).toBe(`${c.companyId}:${inv.id}:TEST`);

    const summary = await processPendingEInvoices({ companyId: c.companyId, provider: acceptProvider });
    expect(summary).toMatchObject({ processed: 1, accepted: 1, rejected: 0, errors: 0 });

    const accepted = await testPrisma.eInvoiceLog.findUniqueOrThrow({ where: { id: log.id } });
    expect(accepted.status).toBe('ACCEPTED');
    expect(accepted.attempts).toBe(1);
    expect(accepted.externalId).toMatch(/^MOCK-/);
    expect(accepted.lastError).toBeNull();
    expect(accepted.nextAttemptAt).toBeNull();
    expect(accepted.sentAt).not.toBeNull();
    expect(accepted.archivedPath).toBe(`einvoice/${c.companyId}/${log.id}-tentative-1.json`);
    const payload = accepted.payload as Record<string, unknown>;
    expect(payload).toMatchObject({
      provider: 'mock',
      format: 'macompta-mock-v1',
      official: false,
      environment: 'TEST',
    });
    expect((payload.invoice as { number: string }).number).toBe(inv.number);
    expect((accepted.response as { code?: string }).code).toBe('ACCEPTED');
    const archivePath = archiveFile(accepted.archivedPath!);
    expect(existsSync(archivePath)).toBe(true);
    const archived = JSON.parse(readFileSync(archivePath, 'utf8'));
    expect(archived.payload.format).toBe('macompta-mock-v1');
    expect(archived.outcome).toBe('ACCEPTED');
    expect(archived.response.code).toBe('ACCEPTED');

    // Idempotence : un second passage ne renvoie rien
    const second = await processPendingEInvoices({ companyId: c.companyId, provider: acceptProvider });
    expect(second.processed).toBe(0);
    const still = await testPrisma.eInvoiceLog.findUniqueOrThrow({ where: { id: log.id } });
    expect(still.attempts).toBe(1);
    expect(await testPrisma.eInvoiceLog.count({ where: { documentId: inv.id, environment: 'TEST' } })).toBe(
      1,
    );
    // Un envoi accepté n'est pas remis en file manuellement
    await expect(retryEInvoice(c.ctx, log.id)).rejects.toThrow(/einvoiceNotRetryable/);
    // Audit de l'envoi
    const audit = await testPrisma.auditLog.findFirst({
      where: { companyId: c.companyId, entityType: 'EInvoiceLog', entityId: log.id, action: 'SEND' },
    });
    expect(audit?.userEmail).toBe('system:cron');
  });

  it('rejette une facture dont l’ICE acheteur est absent (règle du mock) sans réessai', async () => {
    const inv = await makeValidatedInvoice(c.ctx, { partnerId: noIceId, taxId: tax20, priceHt: '500' });
    const log = await testPrisma.eInvoiceLog.findUniqueOrThrow({
      where: { documentId_environment: { documentId: inv.id, environment: 'TEST' } },
    });
    const summary = await processPendingEInvoices({ companyId: c.companyId, provider: acceptProvider });
    expect(summary).toMatchObject({ processed: 1, accepted: 0, rejected: 1, errors: 0 });
    const rejected = await testPrisma.eInvoiceLog.findUniqueOrThrow({ where: { id: log.id } });
    expect(rejected.status).toBe('REJECTED');
    expect(rejected.attempts).toBe(1);
    expect(rejected.externalId).toBeNull();
    expect(rejected.nextAttemptAt).toBeNull();
    expect(rejected.lastError).toMatch(/ICE/);
    // Jamais renvoyé automatiquement
    const again = await processPendingEInvoices({ companyId: c.companyId, provider: acceptProvider });
    expect(again.processed).toBe(0);
    expect((await testPrisma.eInvoiceLog.findUniqueOrThrow({ where: { id: log.id } })).attempts).toBe(1);
    // Pas de remise en file manuelle pour un rejet
    await expect(retryEInvoice(c.ctx, log.id)).rejects.toThrow(/einvoiceNotRetryable/);
  });

  it('erreur réseau : backoff exponentiel croissant, respect de nextAttemptAt, puis succès', async () => {
    const inv = await makeValidatedInvoice(c.ctx, { partnerId: withIceId, taxId: tax20, priceHt: '200' });
    const log = await testPrisma.eInvoiceLog.findUniqueOrThrow({
      where: { documentId_environment: { documentId: inv.id, environment: 'TEST' } },
    });
    const now0 = new Date(Date.now() + 60_000);

    const s1 = await processPendingEInvoices({ companyId: c.companyId, provider: errorProvider, now: now0 });
    expect(s1).toMatchObject({ processed: 1, errors: 1 });
    let cur = await testPrisma.eInvoiceLog.findUniqueOrThrow({ where: { id: log.id } });
    expect(cur.status).toBe('ERROR');
    expect(cur.attempts).toBe(1);
    expect(cur.lastError).toMatch(/MOCK_NETWORK_ERROR/);
    expect(cur.nextAttemptAt!.getTime() - now0.getTime()).toBe(15 * 60_000); // base 15 min × 2^0
    expect(existsSync(archiveFile(cur.archivedPath!))).toBe(true);
    expect(cur.archivedPath).toBe(`einvoice/${c.companyId}/${log.id}-tentative-1.json`);

    // Avant l'échéance : ignoré
    const s2 = await processPendingEInvoices({
      companyId: c.companyId,
      provider: acceptProvider,
      now: new Date(now0.getTime() + 5 * 60_000),
    });
    expect(s2).toMatchObject({ processed: 0, skipped: 1 });
    expect((await testPrisma.eInvoiceLog.findUniqueOrThrow({ where: { id: log.id } })).attempts).toBe(1);

    // 2e tentative après 16 min → backoff 30 min (15 × 2^1)
    const now3 = new Date(now0.getTime() + 16 * 60_000);
    const s3 = await processPendingEInvoices({ companyId: c.companyId, provider: errorProvider, now: now3 });
    expect(s3).toMatchObject({ processed: 1, errors: 1 });
    cur = await testPrisma.eInvoiceLog.findUniqueOrThrow({ where: { id: log.id } });
    expect(cur.attempts).toBe(2);
    expect(cur.nextAttemptAt!.getTime() - now3.getTime()).toBe(30 * 60_000);
    expect(existsSync(archiveFile(`einvoice/${c.companyId}/${log.id}-tentative-2.json`))).toBe(true);

    // Toujours avant échéance (29 min)
    const s4 = await processPendingEInvoices({
      companyId: c.companyId,
      provider: acceptProvider,
      now: new Date(now3.getTime() + 29 * 60_000),
    });
    expect(s4).toMatchObject({ processed: 0, skipped: 1 });

    // 3e tentative après 31 min → accepté
    const now5 = new Date(now3.getTime() + 31 * 60_000);
    const s5 = await processPendingEInvoices({ companyId: c.companyId, provider: acceptProvider, now: now5 });
    expect(s5).toMatchObject({ processed: 1, accepted: 1 });
    cur = await testPrisma.eInvoiceLog.findUniqueOrThrow({ where: { id: log.id } });
    expect(cur.status).toBe('ACCEPTED');
    expect(cur.attempts).toBe(3);
    expect(cur.nextAttemptAt).toBeNull();
    expect(cur.externalId).toMatch(/^MOCK-/);
    expect(existsSync(archiveFile(`einvoice/${c.companyId}/${log.id}-tentative-3.json`))).toBe(true);
    expect(existsSync(archiveFile(`einvoice/${c.companyId}/${log.id}-tentative-1.json`))).toBe(true);
    await expect(retryEInvoice(c.ctx, log.id)).rejects.toThrow(/einvoiceNotRetryable/);
  });

  it('épuisement du plafond de tentatives puis remise en file manuelle (rôle autorisé)', async () => {
    const inv = await makeValidatedInvoice(c.ctx, { partnerId: withIceId, taxId: tax20, priceHt: '300' });
    const log = await testPrisma.eInvoiceLog.findUniqueOrThrow({
      where: { documentId_environment: { documentId: inv.id, environment: 'TEST' } },
    });
    let base = new Date(Date.now() + 2 * 60_000);
    for (let attempt = 1; attempt <= 3; attempt++) {
      const s = await processPendingEInvoices({ companyId: c.companyId, provider: errorProvider, now: base });
      expect(s.errors).toBe(1);
      base = new Date(base.getTime() + 2 * 24 * 3600_000);
    }
    let cur = await testPrisma.eInvoiceLog.findUniqueOrThrow({ where: { id: log.id } });
    expect(cur.status).toBe('ERROR');
    expect(cur.attempts).toBe(3);
    expect(cur.maxAttempts).toBe(3);
    expect(cur.nextAttemptAt).toBeNull();

    // Plafonné : plus de traitement automatique
    const exhaustedRun = await processPendingEInvoices({
      companyId: c.companyId,
      provider: acceptProvider,
      now: new Date(base.getTime() + 3 * 24 * 3600_000),
    });
    expect(exhaustedRun.processed).toBe(0);
    expect(exhaustedRun.skipped).toBeGreaterThanOrEqual(1);

    // RBAC : SALES ne peut pas relancer
    await expect(retryEInvoice(asCtx(c, 'SALES'), log.id)).rejects.toThrow(/forbidden/);
    await expect(retryEInvoice(asCtx(c, 'READER'), log.id)).rejects.toThrow(/forbidden/);
    await retryEInvoice(c.ctx, log.id);
    cur = await testPrisma.eInvoiceLog.findUniqueOrThrow({ where: { id: log.id } });
    expect(cur.status).toBe('PENDING');
    expect(cur.maxAttempts).toBe(6); // 3 tentatives suppl. après épuisement
    expect(cur.nextAttemptAt).not.toBeNull();

    const ok = await processPendingEInvoices({
      companyId: c.companyId,
      provider: acceptProvider,
      now: new Date((cur.nextAttemptAt ?? new Date()).getTime() + 1000),
    });
    expect(ok).toMatchObject({ processed: 1, accepted: 1 });
    cur = await testPrisma.eInvoiceLog.findUniqueOrThrow({ where: { id: log.id } });
    expect(cur.status).toBe('ACCEPTED');
    expect(cur.attempts).toBe(4);
    expect(existsSync(archiveFile(`einvoice/${c.companyId}/${log.id}-tentative-4.json`))).toBe(true);
  });

  it('tableau de bord : compteurs, taux de succès, paramètres et isolation par société', async () => {
    const dash = await getEInvoiceDashboard(c.companyId);
    expect(dash.counts.ACCEPTED).toBe(3);
    expect(dash.counts.REJECTED).toBe(1);
    expect(dash.counts.PENDING).toBe(0);
    expect(dash.counts.ERROR).toBe(0);
    expect(dash.successRate).toBe(75);
    expect(dash.exhausted).toBe(0);
    expect(dash.settings).toEqual({
      einvoiceEnabled: true,
      einvoiceEnv: 'TEST',
      einvoiceMaxAttempts: 3,
      einvoiceRetryBaseMinutes: 15,
    });
    const logs = await getEInvoiceLogs(c.companyId);
    expect(logs.length).toBe(4);
    expect(logs.every((l) => l.provider === 'mock' && l.environment === 'TEST' && l.documentNumber)).toBe(
      true,
    );
    expect(logs.some((l) => l.partnerName === 'Client E-Facture ICE')).toBe(true);

    const other = await setupTestCompany({ vatRegime: 'DEBITS' }, 'Autre Société E-Facture');
    const otherDash = await getEInvoiceDashboard(other.companyId);
    expect(otherDash.logs).toEqual([]);
    expect(otherDash.successRate).toBeNull();
    await expect(retryEInvoice(other.ctx, logs[0].id)).rejects.toThrow(/notFound/);
    // Traiter la file d'une autre société ne touche pas aux journaux de c
    const scoped = await processPendingEInvoices({ companyId: other.companyId, provider: acceptProvider });
    expect(scoped.processed).toBe(0);
    expect((await getEInvoiceDashboard(c.companyId)).counts.ACCEPTED).toBe(3);
  });

  it('backoff plafonné à 24 h quelle que soit la base configurée', async () => {
    const cap = await setupTestCompany({ vatRegime: 'DEBITS' }, 'Société Backoff');
    const cli = await makeClient(cap.ctx, 'Client Backoff', '001525487000061');
    const tx = await findTax(cap.companyId, 'COLLECTED', { category: 'STANDARD', rateBps: 2000 });
    await updateEInvoiceSettings(cap.ctx, {
      einvoiceEnabled: true,
      einvoiceEnv: 'PRODUCTION',
      einvoiceMaxAttempts: 4,
      einvoiceRetryBaseMinutes: 1440, // 24 h
    });
    const inv = await makeValidatedInvoice(cap.ctx, { partnerId: cli.id, taxId: tx.id, priceHt: '100' });
    const log = await testPrisma.eInvoiceLog.findUniqueOrThrow({
      where: { documentId_environment: { documentId: inv.id, environment: 'PRODUCTION' } },
    });
    const t0 = new Date(Date.now() + 60_000);
    await processPendingEInvoices({ companyId: cap.companyId, provider: errorProvider, now: t0 });
    let cur = await testPrisma.eInvoiceLog.findUniqueOrThrow({ where: { id: log.id } });
    expect(cur.nextAttemptAt!.getTime() - t0.getTime()).toBe(24 * 3600_000);
    const t1 = new Date(cur.nextAttemptAt!.getTime() + 1000);
    await processPendingEInvoices({ companyId: cap.companyId, provider: errorProvider, now: t1 });
    cur = await testPrisma.eInvoiceLog.findUniqueOrThrow({ where: { id: log.id } });
    expect(cur.attempts).toBe(2);
    // 1440 × 2 = 2880 min serait > 24 h : plafonné à 24 h
    expect(cur.nextAttemptAt!.getTime() - t1.getTime()).toBe(24 * 3600_000);
  });
});
