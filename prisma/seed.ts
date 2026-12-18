/**
 * Seed de démonstration — idempotent.
 *
 * Crée une SARL fictive (données 100 % fictives, ICE à 15 chiffres, RIB à clé mod 97 valide),
 * 10 clients, 10 fournisseurs, des produits, 20 factures de vente couvrant tous les taux,
 * 6 factures d'achat, 5 chèques, 5 effets, un paiement en espèces supérieur au seuil
 * paramétré, un avoir, un rapport de TVA et des envois e-facture simulés (MockProvider).
 *
 * Compte de démonstration : demo@macompta.ma / Demo2026!
 */
import 'dotenv/config';
import type { InstrumentStatus, Tax } from '@prisma/client';
import { prisma } from '@/lib/db';
import { hashPassword } from '@/lib/password';
import type { TenantContext } from '@/lib/authz';
import {
  createCompanyForUser,
  updateCompanySettings,
  updateEInvoiceSettings,
} from '@/lib/services/companies';
import { createPartner } from '@/lib/services/partners';
import { createBankAccount, createProduct } from '@/lib/services/catalog';
import { createCreditNoteFromInvoice, createDocument, validateDocument } from '@/lib/services/documents';
import { createPayment, transitionInstrument } from '@/lib/services/payments';
import { generateVatReport } from '@/lib/services/vat';
import { MockProvider, processPendingEInvoices } from '@/lib/services/einvoice';
import { addDays, formatDateOnly, todayDateOnly } from '@/lib/dates';

const DEMO_EMAIL = 'demo@macompta.ma';
const DEMO_PASSWORD = 'Demo2026!';
const DEMO_NAME = 'Démo Atlas';
const COMPANY_ICE = '001525487000061';
const VALID_RIB = '011780000012345678901232';
const SECOND_VALID_RIB = '011780000098765432109822';

const money = (n: number) => n.toFixed(2);

function iceFor(n: number): string {
  // ICE fictif à 15 chiffres (la clé de contrôle officielle n'est pas présumée — voir A_VERIFIER.md).
  return `001525487${String(10000 + n).padStart(6, '0')}`;
}

const CLIENTS: Array<{ name: string; city: string; address: string; email: string; phone: string }> = [
  {
    name: 'Mobilier Atlas SARL',
    city: 'Casablanca',
    address: '12 rue des Menuisiers, Aïn Sebaâ',
    email: 'achats@mobilier-atlas.example',
    phone: '+212 522 11 22 33',
  },
  {
    name: 'Épicerie Al Baraka SARL',
    city: 'Rabat',
    address: '8 avenue Hassan II',
    email: 'compta@albaraka.example',
    phone: '+212 537 44 55 66',
  },
  {
    name: 'Techno Solutions SARL AU',
    city: 'Casablanca',
    address: '25 rue Ibnou Mounir, Maârif',
    email: 'factures@techno-solutions.example',
    phone: '+212 522 77 88 99',
  },
  {
    name: 'BTP Chaouia SA',
    city: 'Settat',
    address: 'Zone industrielle Lot 14',
    email: 'tresorerie@btp-chaouia.example',
    phone: '+212 523 30 40 50',
  },
  {
    name: 'Pharmacie Ennasr SARL',
    city: 'Rabat',
    address: '3 avenue Ennasr',
    email: 'direction@pharmacie-ennasr.example',
    phone: '+212 537 60 70 80',
  },
  {
    name: 'Hôtel Riad Zitoun SARL',
    city: 'Marrakech',
    address: '18 derb Zitoun, Médina',
    email: 'achats@riad-zitoun.example',
    phone: '+212 524 90 10 20',
  },
  {
    name: 'Textile Nord SARL',
    city: 'Tanger',
    address: '10 rue de la Liberté',
    email: 'compta@textile-nord.example',
    phone: '+212 539 20 30 40',
  },
  {
    name: 'Boulangerie Le Fournil SARL',
    city: 'Casablanca',
    address: '44 boulevard Ghandi',
    email: 'gestion@lefournil.example',
    phone: '+212 522 50 60 70',
  },
  {
    name: 'Auto Pièces Fès SARL',
    city: 'Fès',
    address: '5 avenue Allal Ben Abdellah',
    email: 'facturation@autopieces-fes.example',
    phone: '+212 535 80 90 10',
  },
  {
    name: 'Coopérative Argan Souss',
    city: 'Agadir',
    address: 'Route d’Essaouira, Km 8',
    email: 'coop@argan-souss.example',
    phone: '+212 528 12 34 56',
  },
];

const SUPPLIERS: Array<{ name: string; city: string; address: string; email: string; phone: string }> = [
  {
    name: 'Distributeur Central Maroc SARL',
    city: 'Casablanca',
    address: 'Zone industrielle Sidi Bernoussi',
    email: 'ventes@distri-central.example',
    phone: '+212 522 01 02 03',
  },
  {
    name: 'Emballages du Littoral SARL',
    city: 'Mohammedia',
    address: '12 rue de la Mer',
    email: 'factures@emballages-littoral.example',
    phone: '+212 523 04 05 06',
  },
  {
    name: 'Énergie Solaire Maghreb SARL',
    city: 'Rabat',
    address: '7 rue Al Majd',
    email: 'compta@energie-solaire.example',
    phone: '+212 537 07 08 09',
  },
  {
    name: 'Papeterie Bureau Plus SARL',
    city: 'Casablanca',
    address: '20 rue du Parc',
    email: 'billing@bureau-plus.example',
    phone: '+212 522 10 11 12',
  },
  {
    name: 'Transport Rapid Express SARL',
    city: 'Tanger',
    address: 'Zone logistique Tanger Med',
    email: 'facturation@rapid-express.example',
    phone: '+212 539 13 14 15',
  },
  {
    name: 'Maintenance Industrie SARL',
    city: 'Casablanca',
    address: 'Quartier industriel Aïn Sebaâ',
    email: 'devis@maintenance-industrie.example',
    phone: '+212 522 16 17 18',
  },
  {
    name: 'Informatique Pro Services SARL',
    city: 'Rabat',
    address: '5 avenue Al Abtal',
    email: 'compta@info-pro.example',
    phone: '+212 537 19 20 21',
  },
  {
    name: 'Assurances Atlas SA',
    city: 'Casablanca',
    address: '100 boulevard Zerktouni',
    email: 'primes@assurances-atlas.example',
    phone: '+212 522 22 23 24',
  },
  {
    name: 'Immobilier Siège SARL',
    city: 'Casablanca',
    address: '2 place de la Ligue Arabe',
    email: 'loyers@immobilier-siege.example',
    phone: '+212 522 25 26 27',
  },
  {
    name: 'Fournitures Clinique Nord SARL',
    city: 'Tétouan',
    address: '15 avenue Al Massira',
    email: 'ventes@clinique-nord.example',
    phone: '+212 539 28 29 30',
  },
];

interface InvoiceSpec {
  clientIndex: number;
  lines: Array<{ description: string; quantity: string; priceHt: string; taxKey: TaxKey }>;
  termsDays: number;
  draft?: boolean;
}

type TaxKey = 't20' | 't14' | 't10' | 't7' | 'tExempt' | 'tExemptCredit' | 'tOut';

const SALES_INVOICES: InvoiceSpec[] = [
  {
    clientIndex: 0,
    termsDays: 30,
    lines: [{ description: 'Ordinateurs portables Pro 14"', quantity: '2', priceHt: '8500', taxKey: 't20' }],
  },
  {
    clientIndex: 1,
    termsDays: 15,
    lines: [
      { description: 'Logiciel comptable — licence annuelle', quantity: '1', priceHt: '4500', taxKey: 't20' },
    ],
  },
  {
    clientIndex: 2,
    termsDays: 0,
    lines: [{ description: 'Écrans 27" 4K', quantity: '5', priceHt: '1200', taxKey: 't14' }],
  },
  {
    clientIndex: 3,
    termsDays: 45,
    lines: [{ description: 'Fournitures de bureau (lot)', quantity: '10', priceHt: '350', taxKey: 't10' }],
  },
  {
    clientIndex: 4,
    termsDays: 10,
    lines: [
      { description: 'Formation utilisateurs (session)', quantity: '4', priceHt: '2500', taxKey: 't7' },
    ],
  },
  {
    clientIndex: 5,
    termsDays: 30,
    lines: [
      {
        description: 'Prestation d’installation — exonérée',
        quantity: '1',
        priceHt: '3000',
        taxKey: 'tExempt',
      },
    ],
  },
  {
    clientIndex: 6,
    termsDays: 0,
    lines: [{ description: 'Débours refacturés hors champ', quantity: '1', priceHt: '1500', taxKey: 'tOut' }],
  },
  {
    clientIndex: 7,
    termsDays: 30,
    lines: [
      { description: 'Ordinateur portable Pro 14"', quantity: '1', priceHt: '8500', taxKey: 't20' },
      { description: 'Fournitures de bureau (lot)', quantity: '3', priceHt: '350', taxKey: 't10' },
    ],
  },
  {
    clientIndex: 8,
    termsDays: 0,
    lines: [{ description: 'Main-d’œuvre technique', quantity: '2', priceHt: '2200', taxKey: 't14' }],
  },
  {
    clientIndex: 9,
    termsDays: 26,
    lines: [{ description: 'Écrans 27" 4K', quantity: '3', priceHt: '3200', taxKey: 't20' }],
  },
  {
    clientIndex: 0,
    termsDays: 60,
    lines: [{ description: 'Services de conseil', quantity: '2', priceHt: '1500', taxKey: 't10' }],
  },
  {
    clientIndex: 1,
    termsDays: 7,
    lines: [{ description: 'Livraison et logistique', quantity: '6', priceHt: '900', taxKey: 't7' }],
  },
  {
    clientIndex: 2,
    termsDays: 30,
    lines: [
      {
        description: 'Audit énergétique — exonéré avec droit à déduction',
        quantity: '1',
        priceHt: '5000',
        taxKey: 'tExemptCredit',
      },
    ],
  },
  {
    clientIndex: 3,
    termsDays: 45,
    lines: [{ description: 'Équipement informatique', quantity: '1', priceHt: '12000', taxKey: 't20' }],
  },
  {
    clientIndex: 4,
    termsDays: 15,
    lines: [{ description: 'Consommables spécialisés', quantity: '3', priceHt: '1800', taxKey: 't14' }],
  },
  {
    clientIndex: 5,
    termsDays: 30,
    lines: [
      { description: 'Prestations hôtelières partenaires', quantity: '4', priceHt: '800', taxKey: 't10' },
    ],
  },
  {
    clientIndex: 6,
    termsDays: 0,
    lines: [{ description: 'Transport de marchandises', quantity: '2', priceHt: '3500', taxKey: 't7' }],
  },
  {
    clientIndex: 7,
    termsDays: 30,
    lines: [{ description: 'Accessoires divers', quantity: '5', priceHt: '640', taxKey: 't20' }],
  },
  {
    clientIndex: 8,
    termsDays: 30,
    lines: [{ description: 'Frais de dossier hors champ', quantity: '2', priceHt: '1200', taxKey: 'tOut' }],
  },
  {
    clientIndex: 9,
    termsDays: 15,
    lines: [
      { description: 'Prestation exonérée ponctuelle', quantity: '1', priceHt: '750', taxKey: 'tExempt' },
    ],
  },
];

export async function seedDemo(): Promise<void> {
  const existing = await prisma.user.findUnique({ where: { email: DEMO_EMAIL } });
  if (existing) {
    const memberships = await prisma.membership.count({ where: { userId: existing.id } });
    if (memberships > 0) {
      console.log('[seed] Données de démonstration déjà présentes — rien à faire.');
      return;
    }
  }

  const passwordHash = existing ? existing.passwordHash : await hashPassword(DEMO_PASSWORD);
  const user =
    existing ??
    (await prisma.user.create({
      data: { name: DEMO_NAME, email: DEMO_EMAIL, passwordHash, locale: 'fr' },
    }));

  const companyId = await createCompanyForUser(user, {
    name: 'Atlas Négoce SARL',
    legalForm: 'SARL',
    capital: '250000',
    ice: COMPANY_ICE,
    ifNumber: '1234567',
    rc: 'RC-CASA-12345',
    patente: '35123456',
    cnss: '1234567',
    address: '45 boulevard des Démonstrations, Maârif',
    city: 'Casablanca',
    phone: '+212 522 00 00 00',
    email: 'contact@atlas-negoce.example',
    vatRegime: 'DEBITS',
    paymentTermsDays: 30,
    latePenaltyRate: '1',
    legalMentions:
      'Société fictive créée pour la démonstration de MaCompta Web — toutes les données sont fictives.',
    invoiceFooterNote: 'Merci de votre confiance.',
  });

  const ctx: TenantContext = {
    id: user.id,
    email: user.email,
    name: user.name,
    userId: user.id,
    userEmail: user.email,
    userName: user.name,
    companyId,
    role: 'OWNER',
  };

  await updateCompanySettings(ctx, {
    requireClientIce: false,
    cashLimit: '10000',
    cashLimitPeriod: 'MONTH',
    cashLimitMode: 'WARN',
    reminderDaysBefore: 3,
    paymentTermsDays: 30,
    latePenaltyRate: '1',
    legalMentions:
      'Société fictive créée pour la démonstration de MaCompta Web — toutes les données sont fictives.',
    invoiceFooterNote: 'Merci de votre confiance.',
  });
  await updateEInvoiceSettings(ctx, {
    einvoiceEnabled: true,
    einvoiceEnv: 'TEST',
    einvoiceMaxAttempts: 5,
    einvoiceRetryBaseMinutes: 15,
  });

  // --- Comptes bancaires (RIB valides, clé mod 97) ---
  const bank1 = await createBankAccount(ctx, {
    label: 'Compte principal',
    bankName: 'Banque Populaire (démo)',
    rib: VALID_RIB,
    isDefault: true,
  });
  const bank2 = await createBankAccount(ctx, {
    label: 'Compte secondaire',
    bankName: 'Attijariwafa Bank (démo)',
    rib: SECOND_VALID_RIB,
    isDefault: false,
  });

  // --- Tiers : 10 clients + 10 fournisseurs ---
  const clients = [] as Array<{ id: string; name: string }>;
  for (let i = 0; i < CLIENTS.length; i++) {
    const c = CLIENTS[i];
    const created = await createPartner(ctx, {
      type: 'CLIENT',
      name: c.name,
      ice: iceFor(i + 1),
      ifNumber: String(1000000 + i * 137),
      rc: `RC-CASA-${20000 + i}`,
      patente: String(40000000 + i),
      cnss: String(3000000 + i),
      address: c.address,
      city: c.city,
      email: c.email,
      phone: c.phone,
      paymentTermsDays: 30,
      isActive: true,
    });
    clients.push({ id: created.partner.id, name: c.name });
  }
  const suppliers = [] as Array<{ id: string; name: string }>;
  for (let i = 0; i < SUPPLIERS.length; i++) {
    const s = SUPPLIERS[i];
    const created = await createPartner(ctx, {
      type: 'SUPPLIER',
      name: s.name,
      ice: iceFor(100 + i + 1),
      ifNumber: String(2000000 + i * 211),
      rc: `RC-CASA-${30000 + i}`,
      patente: String(50000000 + i),
      cnss: String(4000000 + i),
      address: s.address,
      city: s.city,
      email: s.email,
      phone: s.phone,
      paymentTermsDays: 30,
      isActive: true,
    });
    suppliers.push({ id: created.partner.id, name: s.name });
  }

  // --- Taxes (récupérées depuis les valeurs seedées, jamais codées en dur dans la logique) ---
  const allTaxes = await prisma.tax.findMany({ where: { companyId } });
  const findTax = (kind: Tax['kind'], predicate: (t: Tax) => boolean): Tax => {
    const t = allTaxes.find((x) => x.kind === kind && predicate(x));
    if (!t) throw new Error(`[seed] taxe introuvable (${kind})`);
    return t;
  };
  const taxByKey: Record<TaxKey, Tax> = {
    t20: findTax('COLLECTED', (t) => t.category === 'STANDARD' && t.rateBps === 2000),
    t14: findTax('COLLECTED', (t) => t.category === 'STANDARD' && t.rateBps === 1400),
    t10: findTax('COLLECTED', (t) => t.category === 'STANDARD' && t.rateBps === 1000),
    t7: findTax('COLLECTED', (t) => t.category === 'STANDARD' && t.rateBps === 700),
    tExempt: findTax('COLLECTED', (t) => t.category === 'EXEMPT_NO_CREDIT'),
    tExemptCredit: findTax('COLLECTED', (t) => t.category === 'EXEMPT_WITH_CREDIT'),
    tOut: findTax('COLLECTED', (t) => t.category === 'OUT_OF_SCOPE'),
  };
  const ded20 = findTax('DEDUCTIBLE', (t) => t.category === 'STANDARD' && t.rateBps === 2000);
  const ded14 = findTax('DEDUCTIBLE', (t) => t.category === 'STANDARD' && t.rateBps === 1400);
  const ded10 = findTax('DEDUCTIBLE', (t) => t.category === 'STANDARD' && t.rateBps === 1000);
  const ded7 = findTax('DEDUCTIBLE', (t) => t.category === 'STANDARD' && t.rateBps === 700);

  // --- Produits ---
  const products = [
    {
      name: 'Ordinateur portable Pro 14"',
      description: 'Poste de travail professionnel',
      priceHt: '8500',
      taxId: taxByKey.t20.id,
      unit: 'U',
    },
    {
      name: 'Écran 27" 4K',
      description: 'Écran haute résolution',
      priceHt: '3200',
      taxId: taxByKey.t20.id,
      unit: 'U',
    },
    {
      name: 'Logiciel comptable — licence',
      description: 'Licence annuelle',
      priceHt: '4500',
      taxId: taxByKey.t20.id,
      unit: 'U',
    },
    {
      name: 'Formation utilisateurs',
      description: 'Journée de formation',
      priceHt: '2500',
      taxId: taxByKey.t7.id,
      unit: 'J',
    },
    {
      name: 'Fournitures de bureau (lot)',
      description: 'Lot standard',
      priceHt: '350',
      taxId: taxByKey.t10.id,
      unit: 'Lot',
    },
    {
      name: 'Service de livraison',
      description: 'Livraison forfaitaire',
      priceHt: '200',
      taxId: taxByKey.t14.id,
      unit: 'U',
    },
  ];
  for (const p of products) {
    await createProduct(ctx, { ...p, isActive: true });
  }

  // --- Dates : factures réparties sur le mois en cours (rapport TVA mensuel cohérent) ---
  const today = todayDateOnly();
  const year = today.getUTCFullYear();
  const month = today.getUTCMonth() + 1;
  const maxOffset = Math.max(0, today.getUTCDate() - 1);
  const issueDateFor = (i: number) => addDays(today, -Math.min(maxOffset, i % 12));

  type SeededInvoice = {
    id: string;
    partnerId: string;
    totalTtcCents: number;
    index: number;
  };
  const salesInvoices: SeededInvoice[] = [];

  for (let i = 0; i < SALES_INVOICES.length; i++) {
    const spec = SALES_INVOICES[i];
    const client = clients[spec.clientIndex];
    const issueDate = issueDateFor(i);
    const dueDate = addDays(issueDate, spec.termsDays);
    const created = await createDocument(ctx, {
      type: 'INVOICE',
      partnerId: client.id,
      issueDate: formatDateOnly(issueDate),
      dueDate: formatDateOnly(dueDate),
      notes: '',
      paymentTerms: '',
      latePenaltyNote: '',
      lines: spec.lines.map((l) => ({
        description: l.description,
        unit: 'U',
        quantity: l.quantity,
        priceHt: l.priceHt,
        discount: '0',
        taxId: taxByKey[l.taxKey].id,
        isAsset: false,
      })),
    });
    if (!spec.draft) await validateDocument(ctx, created.id);
    const doc = await prisma.document.findUniqueOrThrow({ where: { id: created.id } });
    salesInvoices.push({
      id: doc.id,
      partnerId: client.id,
      totalTtcCents: Number(doc.totalTtcCents),
      index: i,
    });
  }

  // --- Avoir sur la facture exonérée n° 20 (750,00 MAD) ---
  const invoice20 = salesInvoices[19];
  const creditNote = await createCreditNoteFromInvoice(ctx, invoice20.id);
  await validateDocument(ctx, creditNote.id);

  // --- Devis validé (pour démonstration conversion) ---
  const quote = await createDocument(ctx, {
    type: 'QUOTE',
    partnerId: clients[2].id,
    issueDate: formatDateOnly(today),
    dueDate: '',
    notes: 'Devis valable 30 jours.',
    paymentTerms: '',
    latePenaltyNote: '',
    lines: [
      {
        description: 'Écrans 27" 4K',
        unit: 'U',
        quantity: '4',
        priceHt: '3200',
        discount: '5',
        taxId: taxByKey.t20.id,
        isAsset: false,
      },
    ],
  });
  await validateDocument(ctx, quote.id);

  // --- Factures d'achat (TVA déductible : charges + immobilisations) ---
  const purchaseSpecs = [
    {
      supplierIndex: 0,
      termsDays: 30,
      lines: [
        {
          description: 'Serveur de stockage (immobilisation)',
          quantity: '1',
          priceHt: '10000',
          tax: ded20,
          isAsset: true,
        },
      ],
    },
    {
      supplierIndex: 1,
      termsDays: 30,
      lines: [
        { description: 'Cartons et emballages', quantity: '5', priceHt: '800', tax: ded20, isAsset: false },
      ],
    },
    {
      supplierIndex: 2,
      termsDays: 45,
      lines: [
        {
          description: 'Panneaux solaires (immobilisation)',
          quantity: '2',
          priceHt: '2500',
          tax: ded14,
          isAsset: true,
        },
      ],
    },
    {
      supplierIndex: 3,
      termsDays: 15,
      lines: [
        { description: 'Fournitures papier', quantity: '10', priceHt: '120', tax: ded10, isAsset: false },
      ],
    },
    {
      supplierIndex: 4,
      termsDays: 0,
      lines: [
        { description: 'Transport sur ventes', quantity: '4', priceHt: '600', tax: ded7, isAsset: false },
      ],
    },
    {
      supplierIndex: 5,
      termsDays: 30,
      lines: [
        { description: 'Contrat de maintenance', quantity: '1', priceHt: '3000', tax: ded20, isAsset: false },
        { description: 'Petit outillage', quantity: '2', priceHt: '500', tax: ded10, isAsset: true },
      ],
    },
  ];
  const purchaseInvoices: Array<{ id: string; partnerId: string; totalTtcCents: number }> = [];
  for (let i = 0; i < purchaseSpecs.length; i++) {
    const spec = purchaseSpecs[i];
    const supplier = suppliers[spec.supplierIndex];
    const issueDate = issueDateFor(i + 2);
    const created = await createDocument(ctx, {
      type: 'PURCHASE_INVOICE',
      partnerId: supplier.id,
      issueDate: formatDateOnly(issueDate),
      dueDate: formatDateOnly(addDays(issueDate, spec.termsDays)),
      notes: '',
      paymentTerms: '',
      latePenaltyNote: '',
      lines: spec.lines.map((l) => ({
        description: l.description,
        unit: 'U',
        quantity: l.quantity,
        priceHt: l.priceHt,
        discount: '0',
        taxId: l.tax.id,
        isAsset: l.isAsset,
      })),
    });
    await validateDocument(ctx, created.id);
    const doc = await prisma.document.findUniqueOrThrow({ where: { id: created.id } });
    purchaseInvoices.push({ id: doc.id, partnerId: supplier.id, totalTtcCents: Number(doc.totalTtcCents) });
  }

  const todayStr = formatDateOnly(today);
  const invTtc = (idx: number) => money(salesInvoices[idx].totalTtcCents / 100);
  const purTtc = (idx: number) => money(purchaseInvoices[idx].totalTtcCents / 100);

  // --- Paiements simples ---
  // Virement reçu : facture 2 payée intégralement
  await createPayment(ctx, {
    direction: 'INBOUND',
    partnerId: salesInvoices[1].partnerId,
    date: todayStr,
    amount: invTtc(1),
    method: 'VIREMENT',
    reference: 'VIR-2026-0001',
    bankAccountId: bank1.id,
    allocations: [{ documentId: salesInvoices[1].id, amount: invTtc(1) }],
  });
  // Carte reçue : paiement partiel facture 8
  await createPayment(ctx, {
    direction: 'INBOUND',
    partnerId: salesInvoices[7].partnerId,
    date: todayStr,
    amount: '5000',
    method: 'CARTE',
    reference: 'TPE-0042',
    allocations: [{ documentId: salesInvoices[7].id, amount: '5000' }],
  });
  // Virement reçu : facture hors champ n° 7 payée intégralement
  await createPayment(ctx, {
    direction: 'INBOUND',
    partnerId: salesInvoices[6].partnerId,
    date: todayStr,
    amount: invTtc(6),
    method: 'VIREMENT',
    reference: 'VIR-2026-0002',
    bankAccountId: bank1.id,
    allocations: [{ documentId: salesInvoices[6].id, amount: invTtc(6) }],
  });
  // Virement émis : facture d'achat immobilisation payée intégralement
  await createPayment(ctx, {
    direction: 'OUTBOUND',
    partnerId: purchaseInvoices[0].partnerId,
    date: todayStr,
    amount: purTtc(0),
    method: 'VIREMENT',
    reference: 'VIR-FOUR-0001',
    bankAccountId: bank2.id,
    allocations: [{ documentId: purchaseInvoices[0].id, amount: purTtc(0) }],
  });

  // --- Paiement en espèces supérieur au seuil paramétré (10 000 MAD / mois, mode WARN) ---
  await createPayment(ctx, {
    direction: 'INBOUND',
    partnerId: salesInvoices[0].partnerId,
    date: todayStr,
    amount: '12000',
    method: 'CASH',
    reference: 'ESP-0001',
    allocations: [{ documentId: salesInvoices[0].id, amount: '12000' }],
  });

  // --- Instruments : 5 chèques + 5 effets ---
  async function payWithInstrument(opts: {
    direction: 'INBOUND' | 'OUTBOUND';
    partnerId: string;
    documentId: string;
    amount: string;
    method: 'CHEQUE' | 'EFFET';
    number: string;
    bankName: string;
    dueDate: string;
    reference: string;
  }): Promise<string> {
    const res = await createPayment(ctx, {
      direction: opts.direction,
      partnerId: opts.partnerId,
      date: todayStr,
      amount: opts.amount,
      method: opts.method,
      reference: opts.reference,
      bankAccountId: opts.direction === 'INBOUND' ? bank1.id : bank2.id,
      instrumentNumber: opts.number,
      instrumentBank: opts.bankName,
      instrumentDueDate: opts.dueDate,
      allocations: [{ documentId: opts.documentId, amount: opts.amount }],
    });
    const instrument = await prisma.paymentInstrument.findUniqueOrThrow({ where: { paymentId: res.id } });
    return instrument.id;
  }

  async function move(
    instrumentId: string,
    path: InstrumentStatus[],
    opts: { fees?: string; note?: string } = {},
  ) {
    for (let i = 0; i < path.length; i++) {
      const to = path[i];
      const isLast = i === path.length - 1;
      await transitionInstrument(ctx, {
        instrumentId,
        to,
        note: opts.note && isLast ? opts.note : undefined,
        fees: isLast && to === 'UNPAID' ? opts.fees : undefined,
        bankAccountId: to === 'COLLECTED' ? bank1.id : undefined,
      });
    }
  }

  // Chèque 1 : reçu, encaissé (facture 3 payée)
  const chq1 = await payWithInstrument({
    direction: 'INBOUND',
    partnerId: salesInvoices[2].partnerId,
    documentId: salesInvoices[2].id,
    amount: invTtc(2),
    method: 'CHEQUE',
    number: 'CHQ-100001',
    bankName: 'Banque Populaire',
    dueDate: formatDateOnly(addDays(today, 5)),
    reference: 'CHQ client n° 100001',
  });
  await move(chq1, ['PORTFOLIO', 'DEPOSITED', 'COLLECTED']);

  // Chèque 2 : reçu, déposé en banque (facture 4)
  const chq2 = await payWithInstrument({
    direction: 'INBOUND',
    partnerId: salesInvoices[3].partnerId,
    documentId: salesInvoices[3].id,
    amount: invTtc(3),
    method: 'CHEQUE',
    number: 'CHQ-100002',
    bankName: 'Attijariwafa Bank',
    dueDate: formatDateOnly(addDays(today, 10)),
    reference: 'CHQ client n° 100002',
  });
  await move(chq2, ['PORTFOLIO', 'DEPOSITED']);

  // Chèque 3 : reçu, en portefeuille (facture 5)
  const chq3 = await payWithInstrument({
    direction: 'INBOUND',
    partnerId: salesInvoices[4].partnerId,
    documentId: salesInvoices[4].id,
    amount: invTtc(4),
    method: 'CHEQUE',
    number: 'CHQ-100003',
    bankName: 'BMCE Bank',
    dueDate: formatDateOnly(addDays(today, 20)),
    reference: 'CHQ client n° 100003',
  });
  await move(chq3, ['PORTFOLIO']);

  // Chèque 4 : reçu, impayé avec frais bancaires (facture 10 réouverte)
  const chq4 = await payWithInstrument({
    direction: 'INBOUND',
    partnerId: salesInvoices[9].partnerId,
    documentId: salesInvoices[9].id,
    amount: invTtc(9),
    method: 'CHEQUE',
    number: 'CHQ-100004',
    bankName: 'CIH Bank',
    dueDate: formatDateOnly(addDays(today, -2)),
    reference: 'CHQ client n° 100004',
  });
  await move(chq4, ['PORTFOLIO', 'DEPOSITED', 'UNPAID'], {
    fees: '50',
    note: 'Chèque impayé — provision insuffisante',
  });

  // Chèque 5 : émis, en portefeuille (facture d'achat 2 partiellement réglée)
  const chq5 = await payWithInstrument({
    direction: 'OUTBOUND',
    partnerId: purchaseInvoices[1].partnerId,
    documentId: purchaseInvoices[1].id,
    amount: '2000',
    method: 'CHEQUE',
    number: 'CHQ-200001',
    bankName: 'Banque Populaire',
    dueDate: formatDateOnly(addDays(today, 25)),
    reference: 'CHQ fournisseur n° 200001',
  });
  await move(chq5, ['PORTFOLIO']);

  // Effet 1 : reçu, encaissé (facture 6 exonérée)
  const eff1 = await payWithInstrument({
    direction: 'INBOUND',
    partnerId: salesInvoices[5].partnerId,
    documentId: salesInvoices[5].id,
    amount: invTtc(5),
    method: 'EFFET',
    number: 'EFF-100001',
    bankName: 'Banque Populaire',
    dueDate: formatDateOnly(addDays(today, 3)),
    reference: 'LCR n° 100001',
  });
  await move(eff1, ['PORTFOLIO', 'DEPOSITED', 'COLLECTED']);

  // Effet 2 : reçu, déposé (facture 11)
  const eff2 = await payWithInstrument({
    direction: 'INBOUND',
    partnerId: salesInvoices[10].partnerId,
    documentId: salesInvoices[10].id,
    amount: invTtc(10),
    method: 'EFFET',
    number: 'EFF-100002',
    bankName: 'Attijariwafa Bank',
    dueDate: formatDateOnly(addDays(today, 12)),
    reference: 'LCR n° 100002',
  });
  await move(eff2, ['PORTFOLIO', 'DEPOSITED']);

  // Effet 3 : reçu, impayé sans frais (facture 12 réouverte)
  const eff3 = await payWithInstrument({
    direction: 'INBOUND',
    partnerId: salesInvoices[11].partnerId,
    documentId: salesInvoices[11].id,
    amount: invTtc(11),
    method: 'EFFET',
    number: 'EFF-100003',
    bankName: 'BMCI',
    dueDate: formatDateOnly(addDays(today, -5)),
    reference: 'LCR n° 100003',
  });
  await move(eff3, ['PORTFOLIO', 'UNPAID'], { fees: '0', note: 'Effet impayé' });

  // Effet 4 : émis, déposé en banque (facture d'achat 3)
  const eff4 = await payWithInstrument({
    direction: 'OUTBOUND',
    partnerId: purchaseInvoices[2].partnerId,
    documentId: purchaseInvoices[2].id,
    amount: purTtc(2),
    method: 'EFFET',
    number: 'EFF-200001',
    bankName: 'Banque Populaire',
    dueDate: formatDateOnly(addDays(today, 18)),
    reference: 'Effet fournisseur n° 200001',
  });
  await move(eff4, ['PORTFOLIO', 'DEPOSITED']);

  // Effet 5 : émis, annulé (facture d'achat 4 réouverte)
  const eff5 = await payWithInstrument({
    direction: 'OUTBOUND',
    partnerId: purchaseInvoices[3].partnerId,
    documentId: purchaseInvoices[3].id,
    amount: purTtc(3),
    method: 'EFFET',
    number: 'EFF-200002',
    bankName: 'Banque Populaire',
    dueDate: formatDateOnly(addDays(today, 30)),
    reference: 'Effet fournisseur n° 200002',
  });
  await move(eff5, ['CANCELLED'], { note: 'Annulation — erreur de saisie' });

  // --- Facturation électronique simulée (MockProvider, aucun appel DGI réel) ---
  await processPendingEInvoices({
    companyId,
    provider: new MockProvider({ mode: 'accept' }),
  });

  // --- Rapport de TVA mensuel (régime des débits) ---
  await generateVatReport(ctx, {
    periodType: 'MONTHLY',
    year,
    period: month,
    regime: 'DEBITS',
  });

  console.log(
    `[seed] Démonstration prête : ${DEMO_EMAIL} / ${DEMO_PASSWORD} — société « Atlas Négoce SARL » (${companyId})`,
  );
}

async function main() {
  try {
    await seedDemo();
  } finally {
    await prisma.$disconnect();
  }
}

if (process.argv[1] && /seed\.(ts|js)$/.test(process.argv[1])) {
  main().catch((error) => {
    console.error('[seed] Échec :', error);
    process.exit(1);
  });
}
