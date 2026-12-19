/**
 * Module monétaire unique de MaCompta Web.
 *
 * Règles :
 *  - Tous les montants sont des entiers en centimes (number safe-integer côté JS, BigInt en base).
 *  - Aucun flottant dans les calculs : les produits/quotients passent par BigInt.
 *  - Arrondi : HALF_UP (demi vers le haut en valeur absolue, "half away from zero").
 *  - TVA calculée ligne par ligne puis sommée (pas d'arrondi sur le total).
 */

export type TaxCategoryLike = 'STANDARD' | 'EXEMPT_NO_CREDIT' | 'EXEMPT_WITH_CREDIT' | 'OUT_OF_SCOPE';
export type TaxKindLike = 'COLLECTED' | 'DEDUCTIBLE';

export class MoneyError extends Error {
  constructor(public readonly code: 'invalid_amount' | 'invalid_quantity' | 'overflow') {
    super(code);
    this.name = 'MoneyError';
  }
}

/** Vérifie qu'un montant en centimes est un entier sûr (positif ou négatif pour les soldes). */
export function assertCents(value: number): number {
  if (!Number.isSafeInteger(value)) throw new MoneyError('overflow');
  return value;
}

/** Somme de montants en centimes. */
export function sumCents(values: readonly number[]): number {
  let total = 0n;
  for (const v of values) total += BigInt(assertCents(v));
  return toSafeNumber(total);
}

export function addCents(...values: readonly number[]): number {
  return sumCents(values);
}

function toSafeNumber(value: bigint): number {
  const n = Number(value);
  if (!Number.isSafeInteger(n)) throw new MoneyError('overflow');
  return n;
}

/** Division entière arrondie HALF_UP (demi vers le haut en valeur absolue). */
export function divRoundHalfUp(numerator: bigint, denominator: bigint): bigint {
  if (denominator === 0n) throw new MoneyError('overflow');
  const negative = numerator < 0n !== denominator < 0n;
  const a = numerator < 0n ? -numerator : numerator;
  const b = denominator < 0n ? -denominator : denominator;
  const q = a / b;
  const r = a % b;
  const rounded = r * 2n >= b ? q + 1n : q;
  return negative ? -rounded : rounded;
}

/** Applique un taux en points de base (10000 = 100 %) à un montant en centimes, arrondi HALF_UP. */
export function applyRateBps(amountCents: number, rateBps: number): number {
  if (!Number.isInteger(rateBps)) throw new MoneyError('invalid_amount');
  const result = divRoundHalfUp(BigInt(assertCents(amountCents)) * BigInt(rateBps), 10000n);
  return toSafeNumber(result);
}

/**
 * Retenue à la source paramétrable (aucun taux légal codé en dur).
 * Base = total HT de la facture d'achat. Retourne 0 si :
 *  - le taux est nul (ou désactivé côté société, géré par l'appelant) ;
 *  - la base est nulle ;
 *  - un seuil > 0 est configuré et la base est strictement inférieure au seuil.
 * Arrondi HALF_UP via applyRateBps (BigInt).
 */
export function computeWithholdingCents(
  baseHtCents: number,
  rateBps: number,
  thresholdCents: number = 0,
): number {
  if (!Number.isSafeInteger(baseHtCents) || baseHtCents < 0) throw new MoneyError('invalid_amount');
  if (!Number.isInteger(rateBps) || rateBps < 0 || rateBps > 10000) throw new MoneyError('invalid_amount');
  if (!Number.isSafeInteger(thresholdCents) || thresholdCents < 0) throw new MoneyError('invalid_amount');
  if (rateBps === 0 || baseHtCents === 0) return 0;
  if (thresholdCents > 0 && baseHtCents < thresholdCents) return 0;
  return applyRateBps(baseHtCents, rateBps);
}

/**
 * Convertit une quantité décimale (chaîne "1,5", "2.25", nombre, Decimal Prisma) en milli-unités entières.
 * Maximum 3 décimales. Lève MoneyError('invalid_quantity') sinon.
 */
export function parseQuantityToMilli(input: string | number | { toString(): string }): number {
  const raw = typeof input === 'number' ? input.toString() : input.toString().trim().replace(',', '.');
  if (!/^-?\d{1,9}(\.\d{1,3})?$/.test(raw)) throw new MoneyError('invalid_quantity');
  const negative = raw.startsWith('-');
  const [intPart, fracPart = ''] = raw.replace('-', '').split('.');
  const milli = Number(intPart) * 1000 + Number((fracPart + '000').slice(0, 3));
  return assertCents(negative ? -milli : milli);
}

export function formatQuantityFromMilli(milli: number): string {
  const negative = milli < 0;
  const abs = Math.abs(milli);
  const intPart = Math.floor(abs / 1000);
  const frac = abs % 1000;
  if (frac === 0) return `${negative ? '-' : ''}${intPart}`;
  return `${negative ? '-' : ''}${intPart}.${frac.toString().padStart(3, '0').replace(/0+$/, '')}`;
}

export interface LineAmountInput {
  priceHtCents: number;
  quantityMilli: number;
  discountBps?: number;
  taxRateBps: number;
  taxCategory: TaxCategoryLike;
}

export interface LineAmounts {
  lineGrossCents: number;
  lineDiscountCents: number;
  lineSubtotalCents: number;
  lineTaxCents: number;
  lineTotalCents: number;
}

/** Calcule les montants d'une ligne : brut, remise, HT net, TVA (si STANDARD uniquement), TTC. */
export function computeLineAmounts(input: LineAmountInput): LineAmounts {
  const discountBps = input.discountBps ?? 0;
  if (!Number.isInteger(discountBps) || discountBps < 0 || discountBps > 10000) {
    throw new MoneyError('invalid_amount');
  }
  if (!Number.isInteger(input.taxRateBps) || input.taxRateBps < 0) throw new MoneyError('invalid_amount');
  const price = BigInt(assertCents(input.priceHtCents));
  const qty = BigInt(assertCents(input.quantityMilli));
  if (qty < 0n) throw new MoneyError('invalid_quantity');

  const lineGrossCents = toSafeNumber(divRoundHalfUp(price * qty, 1000n));
  const lineDiscountCents = toSafeNumber(
    divRoundHalfUp(BigInt(lineGrossCents) * BigInt(discountBps), 10000n),
  );
  const lineSubtotalCents = assertCents(lineGrossCents - lineDiscountCents);
  const lineTaxCents =
    input.taxCategory === 'STANDARD' ? applyRateBps(lineSubtotalCents, input.taxRateBps) : 0;
  const lineTotalCents = assertCents(lineSubtotalCents + lineTaxCents);
  return {
    lineGrossCents,
    lineDiscountCents,
    lineSubtotalCents,
    lineTaxCents,
    lineTotalCents,
  };
}

export interface TaxSummaryRow {
  key: string;
  taxName: string;
  taxRateBps: number;
  taxCategory: TaxCategoryLike;
  taxKind: TaxKindLike;
  rubriqueCode: string;
  baseHtCents: number;
  taxCents: number;
  totalTtcCents: number;
}

export interface ComputedTotals {
  subtotalHtCents: number;
  discountCents: number;
  totalHtCents: number;
  totalVatCents: number;
  totalTtcCents: number;
  vatByRate: TaxSummaryRow[];
}

export interface TotalsLine extends LineAmounts {
  taxName: string;
  taxRateBps: number;
  taxCategory: TaxCategoryLike;
  taxKind: TaxKindLike;
  rubriqueCode: string;
}

/** Agrège les totaux d'un document à partir de ses lignes calculées. */
export function computeDocumentTotals(lines: readonly TotalsLine[]): ComputedTotals {
  const groups = new Map<string, TaxSummaryRow>();
  let subtotal = 0n;
  let discount = 0n;
  let vat = 0n;
  let ttc = 0n;
  for (const l of lines) {
    subtotal += BigInt(l.lineSubtotalCents);
    discount += BigInt(l.lineDiscountCents);
    vat += BigInt(l.lineTaxCents);
    ttc += BigInt(l.lineTotalCents);
    const key = `${l.taxKind}|${l.taxCategory}|${l.taxRateBps}|${l.rubriqueCode}|${l.taxName}`;
    const row = groups.get(key) ?? {
      key,
      taxName: l.taxName,
      taxRateBps: l.taxRateBps,
      taxCategory: l.taxCategory,
      taxKind: l.taxKind,
      rubriqueCode: l.rubriqueCode,
      baseHtCents: 0,
      taxCents: 0,
      totalTtcCents: 0,
    };
    row.baseHtCents = addCents(row.baseHtCents, l.lineSubtotalCents);
    row.taxCents = addCents(row.taxCents, l.lineTaxCents);
    row.totalTtcCents = addCents(row.totalTtcCents, l.lineTotalCents);
    groups.set(key, row);
  }
  const vatByRate = [...groups.values()].sort(
    (a, b) => b.taxRateBps - a.taxRateBps || a.taxName.localeCompare(b.taxName),
  );
  return {
    subtotalHtCents: toSafeNumber(subtotal),
    discountCents: toSafeNumber(discount),
    totalHtCents: toSafeNumber(subtotal),
    totalVatCents: toSafeNumber(vat),
    totalTtcCents: toSafeNumber(ttc),
    vatByRate,
  };
}

/** Analyse une saisie utilisateur ("1 234,56", "1234.5", "12") en centimes. Lève MoneyError('invalid_amount'). */
export function parseAmountToCents(input: string | number): number {
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) throw new MoneyError('invalid_amount');
    return parseAmountToCents(input.toFixed(2).replace('.', ','));
  }
  const raw = input.trim().replace(/\s/g, '').replace(',', '.');
  if (!/^-?\d{1,12}(\.\d{1,2})?$/.test(raw)) throw new MoneyError('invalid_amount');
  const negative = raw.startsWith('-');
  const [intPart, fracPart = ''] = raw.replace('-', '').split('.');
  const cents = Number(intPart) * 100 + Number((fracPart + '00').slice(0, 2));
  const result = negative ? -cents : cents;
  if (!Number.isSafeInteger(result)) throw new MoneyError('overflow');
  return result;
}

/** Formate des centimes en chaîne décimale sans séparateurs ("1234.50"). */
export function centsToDecimalString(cents: number): string {
  const negative = cents < 0;
  const abs = Math.abs(assertCents(cents));
  return `${negative ? '-' : ''}${Math.floor(abs / 100)}.${(abs % 100).toString().padStart(2, '0')}`;
}

/** Formate des centimes pour un champ de formulaire ("1234,50" en fr, "1234.50" sinon). */
export function centsToInput(cents: number, locale: string = 'fr'): string {
  const decimal = centsToDecimalString(cents);
  return locale === 'fr' ? decimal.replace('.', ',') : decimal;
}

const INTL_LOCALES: Record<string, string> = {
  fr: 'fr-MA',
  ar: 'ar-MA-u-nu-latn',
  en: 'en-MA',
};

/** Formate des centimes en devise lisible ("1 234,56 MAD"). */
export function formatCents(cents: number, locale: string = 'fr', currency: string = 'MAD'): string {
  assertCents(cents);
  const intlLocale = INTL_LOCALES[locale] ?? 'fr-MA';
  return new Intl.NumberFormat(intlLocale, {
    style: 'currency',
    currency,
    currencyDisplay: 'code',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(cents / 100);
}

/** Formate des centimes sans devise ("1 234,56"). */
export function formatAmount(cents: number, locale: string = 'fr'): string {
  assertCents(cents);
  const intlLocale = INTL_LOCALES[locale] ?? 'fr-MA';
  return new Intl.NumberFormat(intlLocale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(cents / 100);
}

/**
 * Répartit un montant selon des poids, au centime près (méthode du plus fort reste).
 * Utilisé pour la TVA sur encaissements et le calcul des remises/bases par taux.
 * Retourne des entiers dont la somme vaut exactement `totalCents` (si somme des poids > 0).
 */
export function allocateProRata(totalCents: number, weights: readonly number[]): number[] {
  assertCents(totalCents);
  if (totalCents < 0) throw new MoneyError('invalid_amount');
  const totalWeight = weights.reduce((acc, w) => acc + BigInt(assertCents(w)), 0n);
  if (weights.some((w) => w < 0)) throw new MoneyError('invalid_amount');
  if (totalWeight === 0n || totalCents === 0) return weights.map(() => 0);
  const total = BigInt(totalCents);
  const base: bigint[] = [];
  const remainders: { index: number; rem: bigint }[] = [];
  let allocated = 0n;
  weights.forEach((w, index) => {
    const numerator = total * BigInt(assertCents(w));
    const q = numerator / totalWeight;
    base.push(q);
    allocated += q;
    remainders.push({ index, rem: numerator % totalWeight });
  });
  let leftover = total - allocated;
  remainders.sort((a, b) => (a.rem === b.rem ? a.index - b.index : a.rem > b.rem ? -1 : 1));
  const result = base.map((v) => Number(v));
  for (const r of remainders) {
    if (leftover <= 0n) break;
    result[r.index] = Number(base[r.index] + 1n);
    leftover -= 1n;
  }
  return result;
}

/** Convertit un pourcentage saisi ("20", "5,5") en points de base (2000, 550). Lève MoneyError('invalid_amount'). */
export function percentToBps(input: string | number): number {
  const raw = (typeof input === 'number' ? input.toString() : input).trim().replace(',', '.');
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(raw)) throw new MoneyError('invalid_amount');
  const [intPart, fracPart = ''] = raw.split('.');
  const bps = Number(intPart) * 100 + Number((fracPart + '00').slice(0, 2));
  if (bps > 10000) throw new MoneyError('invalid_amount');
  return bps;
}

/** Convertit des points de base en chaîne pour champ de formulaire ("20", "5.5"). */
export function bpsToPercentInput(bps: number, locale: string = 'fr'): string {
  const percent = bps / 100;
  const s = Number.isInteger(percent)
    ? percent.toString()
    : percent.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
  return locale === 'fr' ? s.replace('.', ',') : s;
}

/** Convertit une valeur Prisma BigInt en number sûr. */
export function toCents(value: bigint | number): number {
  const n = typeof value === 'bigint' ? Number(value) : value;
  return assertCents(n);
}
