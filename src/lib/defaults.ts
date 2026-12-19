/**
 * Valeurs initiales (seed) — AUCUNE valeur légale codée en dur dans la logique métier.
 * Les taux, rubriques, comptes et plafonds ci-dessous sont des valeurs de départ
 * modifiables par l'administrateur de chaque société. Voir docs/A_VERIFIER.md.
 */
import type { Prisma } from '@prisma/client';

export type DocTypeKey = 'QUOTE' | 'INVOICE' | 'CREDIT_NOTE' | 'PURCHASE_ORDER' | 'PURCHASE_INVOICE';

export const DEFAULT_PREFIXES: Record<DocTypeKey, string> = {
  QUOTE: 'DEV',
  INVOICE: 'FA',
  CREDIT_NOTE: 'AV',
  PURCHASE_ORDER: 'BC',
  PURCHASE_INVOICE: 'ACH',
};

// TODO(A_VERIFIER): taux de TVA marocains à confirmer (20/14/10/7 %, exonérés, hors champ).
export const DEFAULT_TAX_PRESETS: ReadonlyArray<{
  name: string;
  rateBps: number;
  kind: 'COLLECTED' | 'DEDUCTIBLE';
  category: 'STANDARD' | 'EXEMPT_NO_CREDIT' | 'EXEMPT_WITH_CREDIT' | 'OUT_OF_SCOPE';
  rubriqueCode: string;
  isDefault?: boolean;
  sortOrder: number;
}> = [
  {
    name: 'TVA 20 %',
    rateBps: 2000,
    kind: 'COLLECTED',
    category: 'STANDARD',
    rubriqueCode: 'TVA_COLLECTEE_20',
    isDefault: true,
    sortOrder: 10,
  },
  {
    name: 'TVA 14 %',
    rateBps: 1400,
    kind: 'COLLECTED',
    category: 'STANDARD',
    rubriqueCode: 'TVA_COLLECTEE_14',
    sortOrder: 20,
  },
  {
    name: 'TVA 10 %',
    rateBps: 1000,
    kind: 'COLLECTED',
    category: 'STANDARD',
    rubriqueCode: 'TVA_COLLECTEE_10',
    sortOrder: 30,
  },
  {
    name: 'TVA 7 %',
    rateBps: 700,
    kind: 'COLLECTED',
    category: 'STANDARD',
    rubriqueCode: 'TVA_COLLECTEE_7',
    sortOrder: 40,
  },
  {
    name: 'Exonéré (sans droit à déduction)',
    rateBps: 0,
    kind: 'COLLECTED',
    category: 'EXEMPT_NO_CREDIT',
    rubriqueCode: 'TVA_EXONERE_SANS_DROIT',
    sortOrder: 50,
  },
  {
    name: 'Exonéré (avec droit à déduction)',
    rateBps: 0,
    kind: 'COLLECTED',
    category: 'EXEMPT_WITH_CREDIT',
    rubriqueCode: 'TVA_EXONERE_AVEC_DROIT',
    sortOrder: 60,
  },
  {
    name: 'Hors champ',
    rateBps: 0,
    kind: 'COLLECTED',
    category: 'OUT_OF_SCOPE',
    rubriqueCode: 'TVA_HORS_CHAMP',
    sortOrder: 70,
  },
  {
    name: 'TVA déductible 20 %',
    rateBps: 2000,
    kind: 'DEDUCTIBLE',
    category: 'STANDARD',
    rubriqueCode: 'TVA_DEDUCTIBLE_20',
    sortOrder: 110,
  },
  {
    name: 'TVA déductible 14 %',
    rateBps: 1400,
    kind: 'DEDUCTIBLE',
    category: 'STANDARD',
    rubriqueCode: 'TVA_DEDUCTIBLE_14',
    sortOrder: 120,
  },
  {
    name: 'TVA déductible 10 %',
    rateBps: 1000,
    kind: 'DEDUCTIBLE',
    category: 'STANDARD',
    rubriqueCode: 'TVA_DEDUCTIBLE_10',
    sortOrder: 130,
  },
  {
    name: 'TVA déductible 7 %',
    rateBps: 700,
    kind: 'DEDUCTIBLE',
    category: 'STANDARD',
    rubriqueCode: 'TVA_DEDUCTIBLE_7',
    sortOrder: 140,
  },
  {
    name: 'TVA déductible — exonérée (0 %)',
    rateBps: 0,
    kind: 'DEDUCTIBLE',
    category: 'EXEMPT_NO_CREDIT',
    rubriqueCode: 'TVA_DEDUCTIBLE_EXONERE',
    sortOrder: 150,
  },
];

// TODO(A_VERIFIER): plan de comptes CGNC indicatif — codes à valider par un expert-comptable.
export const DEFAULT_ACCOUNTS: ReadonlyArray<{ code: string; name: string; accountClass: number }> = [
  { code: '1111', name: 'Capital social', accountClass: 1 },
  { code: '1201', name: 'Résultat de l’exercice (indicatif)', accountClass: 1 },
  { code: '2311', name: 'Immobilisations corporelles (indicatif)', accountClass: 2 },
  { code: '3421', name: 'Clients', accountClass: 3 },
  { code: '3451', name: 'TVA récupérable sur charges', accountClass: 3 },
  { code: '3452', name: 'TVA récupérable sur immobilisations', accountClass: 3 },
  { code: '4411', name: 'Fournisseurs', accountClass: 4 },
  { code: '4421', name: 'Retenue à la source à payer (indicatif)', accountClass: 4 },
  { code: '4451', name: 'TVA facturée', accountClass: 4 },
  { code: '5111', name: 'Chèques à l’encaissement (indicatif)', accountClass: 5 },
  { code: '5112', name: 'Effets à l’encaissement (indicatif)', accountClass: 5 },
  { code: '5141', name: 'Banques', accountClass: 5 },
  { code: '5161', name: 'Caisses', accountClass: 5 },
  { code: '6111', name: 'Achats de biens et services (indicatif)', accountClass: 6 },
  { code: '6141', name: 'Charges bancaires (indicatif)', accountClass: 6 },
  { code: '7111', name: 'Ventes de biens et services (indicatif)', accountClass: 7 },
];

export const ACCOUNTING_RULE_KEYS = [
  'CUSTOMER_RECEIVABLE',
  'SUPPLIER_PAYABLE',
  'WITHHOLDING_PAYABLE',
  'RESULT_CARRYFORWARD',
  'VAT_COLLECTED',
  'VAT_DEDUCTIBLE_CHARGES',
  'VAT_DEDUCTIBLE_ASSETS',
  'SALES_REVENUE',
  'PURCHASE_EXPENSE',
  'PURCHASE_ASSET',
  'BANK',
  'CASH',
  'CHEQUE_IN_TRANSIT',
  'EFFET_IN_TRANSIT',
  'BANK_FEES',
] as const;

export type AccountingRuleKey = (typeof ACCOUNTING_RULE_KEYS)[number];

export const DEFAULT_ACCOUNTING_RULES: Record<AccountingRuleKey, { accountCode: string; label: string }> = {
  CUSTOMER_RECEIVABLE: { accountCode: '3421', label: 'Clients — comptes de tiers' },
  SUPPLIER_PAYABLE: { accountCode: '4411', label: 'Fournisseurs — comptes de tiers' },
  WITHHOLDING_PAYABLE: { accountCode: '4421', label: 'Retenue à la source à payer' },
  RESULT_CARRYFORWARD: { accountCode: '1201', label: 'Résultat de l’exercice (à-nouveaux, indicatif)' },
  VAT_COLLECTED: { accountCode: '4451', label: 'TVA facturée' },
  VAT_DEDUCTIBLE_CHARGES: { accountCode: '3451', label: 'TVA récupérable sur charges' },
  VAT_DEDUCTIBLE_ASSETS: { accountCode: '3452', label: 'TVA récupérable sur immobilisations' },
  SALES_REVENUE: { accountCode: '7111', label: 'Ventes de biens et services' },
  PURCHASE_EXPENSE: { accountCode: '6111', label: 'Achats et charges' },
  PURCHASE_ASSET: { accountCode: '2311', label: 'Immobilisations' },
  BANK: { accountCode: '5141', label: 'Banques' },
  CASH: { accountCode: '5161', label: 'Caisses' },
  CHEQUE_IN_TRANSIT: { accountCode: '5111', label: 'Chèques à l’encaissement' },
  EFFET_IN_TRANSIT: { accountCode: '5112', label: 'Effets à l’encaissement' },
  BANK_FEES: { accountCode: '6141', label: 'Charges bancaires' },
};

// Rubriques internes du rapport de TVA (aucune correspondance officielle DGI inventée).
export const DEFAULT_REPORT_RUBRIQUES: ReadonlyArray<{
  key: string;
  label: string;
  rubriqueCode: string;
  sortOrder: number;
}> = [
  { key: 'VAT_COLLECTED', label: 'TVA facturée par taux', rubriqueCode: '', sortOrder: 10 },
  {
    key: 'VAT_DEDUCTIBLE_ASSETS',
    label: 'TVA récupérable sur immobilisations',
    rubriqueCode: '',
    sortOrder: 20,
  },
  { key: 'VAT_DEDUCTIBLE_CHARGES', label: 'TVA récupérable sur charges', rubriqueCode: '', sortOrder: 30 },
  { key: 'VAT_DUE', label: 'TVA due', rubriqueCode: '', sortOrder: 40 },
  { key: 'VAT_CREDIT', label: 'Crédit de TVA', rubriqueCode: '', sortOrder: 50 },
];

export const JOURNAL_CODES = {
  SALES: 'VE',
  PURCHASES: 'AC',
  BANK: 'BQ',
  CASH: 'CA',
  MISC: 'OD',
  OPENING: 'AN',
  CLOSING: 'CL',
} as const;

export const LEGAL_FORMS = [
  'SARL',
  'SARL AU',
  'SA',
  'SAS',
  'SNC',
  'Auto-entrepreneur',
  'Association',
  'Autre',
] as const;

/** Crée les données de référence d'une nouvelle société (taxes, comptes, règles, rubriques, séquences). */
export async function setupCompanyDefaults(
  tx: Prisma.TransactionClient,
  companyId: string,
  fiscalYear: number,
) {
  await tx.tax.createMany({
    data: DEFAULT_TAX_PRESETS.map((t) => ({ companyId, ...t, isDefault: t.isDefault ?? false })),
  });
  await tx.account.createMany({ data: DEFAULT_ACCOUNTS.map((a) => ({ companyId, ...a })) });
  await tx.accountingRule.createMany({
    data: ACCOUNTING_RULE_KEYS.map((key) => ({ companyId, key, ...DEFAULT_ACCOUNTING_RULES[key] })),
  });
  await tx.reportRubrique.createMany({ data: DEFAULT_REPORT_RUBRIQUES.map((r) => ({ companyId, ...r })) });
  await tx.sequence.createMany({
    data: (Object.keys(DEFAULT_PREFIXES) as DocTypeKey[]).map((type) => ({
      companyId,
      type,
      fiscalYear,
      prefix: DEFAULT_PREFIXES[type],
      nextValue: 1,
      padding: 4,
    })),
  });
}

/** Crée les séquences manquantes pour un exercice donné (ex. changement d'année). */
export async function ensureSequences(tx: Prisma.TransactionClient, companyId: string, fiscalYear: number) {
  for (const type of Object.keys(DEFAULT_PREFIXES) as DocTypeKey[]) {
    await tx.sequence.upsert({
      where: { companyId_type_fiscalYear: { companyId, type, fiscalYear } },
      create: { companyId, type, fiscalYear, prefix: DEFAULT_PREFIXES[type], nextValue: 1, padding: 4 },
      update: {},
    });
  }
}
