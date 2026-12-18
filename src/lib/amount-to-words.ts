/**
 * Conversion d'un montant en toutes lettres — fonction pure, sans dépendance externe.
 *
 * amountToWordsFr(amountCents, currency) :
 *  - montant en centimes (entier, peut être négatif), devise au format code ("MAD", "EUR"…).
 *  - règles françaises : vingt/cent prennent un « s » quand ils sont multipliés et non suivis
 *    d'un autre adjectif numéral (quatre-vingts, deux cents) ; « mille » est invariable ;
 *    « million »/« milliard » sont des noms (accord au pluriel, « de » devant le nom de devise
 *    quand le nombre se termine par million/milliard) ; « et un » pour 21, 31…, 71.
 *  - centimes : singulier pour 1, pluriel sinon, zéro inclus.
 *  - limite : 999 999 999 999,99 (999 milliards).
 * TODO(A_VERIFIER): faire valider les formulations (devise, "de dirhams") par un expert-comptable.
 */

const FR_UNITS = [
  'zéro',
  'un',
  'deux',
  'trois',
  'quatre',
  'cinq',
  'six',
  'sept',
  'huit',
  'neuf',
  'dix',
  'onze',
  'douze',
  'treize',
  'quatorze',
  'quinze',
  'seize',
  'dix-sept',
  'dix-huit',
  'dix-neuf',
];
const FR_TENS = ['', '', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante'];

function frBelow100(n: number, allowPlural: boolean): string {
  if (n < 20) return FR_UNITS[n];
  if (n < 70) {
    const t = Math.floor(n / 10);
    const u = n % 10;
    if (u === 0) return FR_TENS[t];
    if (u === 1) return `${FR_TENS[t]} et un`;
    return `${FR_TENS[t]}-${FR_UNITS[u]}`;
  }
  if (n < 80) {
    const u = n - 70;
    if (u === 1) return 'soixante et onze';
    return `soixante-${FR_UNITS[10 + u]}`;
  }
  if (n === 80) return allowPlural ? 'quatre-vingts' : 'quatre-vingt';
  if (n < 100) return `quatre-vingt-${FR_UNITS[n - 80]}`;
  return '';
}

function frBelow1000(n: number, allowPlural: boolean): string {
  const h = Math.floor(n / 100);
  const rest = n % 100;
  if (h === 0) return frBelow100(rest, allowPlural);
  let head: string;
  if (h === 1) head = 'cent';
  else head = `${FR_UNITS[h]} cent${rest === 0 && allowPlural ? 's' : ''}`;
  if (rest === 0) return head;
  return `${head} ${frBelow100(rest, false)}`;
}

function frIntegerToWords(n: number): string {
  if (n === 0) return 'zéro';
  const milliards = Math.floor(n / 1_000_000_000);
  const millions = Math.floor(n / 1_000_000) % 1000;
  const milliers = Math.floor(n / 1000) % 1000;
  const unites = n % 1000;
  const parts: string[] = [];
  if (milliards > 0) {
    parts.push(`${frBelow1000(milliards, true)} milliard${milliards > 1 ? 's' : ''}`);
  }
  if (millions > 0) {
    parts.push(`${frBelow1000(millions, true)} million${millions > 1 ? 's' : ''}`);
  }
  if (milliers > 0) {
    parts.push(milliers === 1 ? 'mille' : `${frBelow1000(milliers, false)} mille`);
  }
  if (unites > 0) parts.push(frBelow1000(unites, true));
  return parts.join(' ');
}

const CURRENCY_NAMES: Record<string, [string, string]> = {
  MAD: ['dirham', 'dirhams'],
  EUR: ['euro', 'euros'],
  USD: ['dollar', 'dollars'],
  GBP: ['livre', 'livres'],
  SAR: ['riyal', 'riyals'],
  AED: ['dirham', 'dirhams'],
};

function currencyWords(currency: string, count: number): [string, string] {
  const code = currency.toUpperCase();
  const name = CURRENCY_NAMES[code] ?? [code.toLowerCase(), `${code.toLowerCase()}s`];
  return count > 1 ? [name[1], name[1]] : [name[0], name[0]];
}

export function amountToWordsFr(amountCents: number, currency: string = 'MAD'): string {
  if (!Number.isSafeInteger(amountCents)) throw new RangeError('amountToWordsFr: montant non entier');
  const abs = Math.abs(amountCents);
  const units = Math.floor(abs / 100);
  const cents = abs % 100;
  if (units > 999_999_999_999) throw new RangeError('amountToWordsFr: montant hors limite (999 milliards)');
  const [cur, curPlural] = currencyWords(currency, units);
  const usesDe = units >= 1_000_000 && units % 1_000_000 === 0;
  const currencyPart = usesDe ? `de ${curPlural}` : units > 1 ? curPlural : cur;
  const centWord = cents > 1 ? 'centimes' : 'centime';
  const prefix = amountCents < 0 ? 'moins ' : '';
  return `${prefix}${frIntegerToWords(units)} ${currencyPart} et ${frIntegerToWords(cents)} ${centWord}`;
}

// ---------------------------------------------------------------------------
// Version arabe (simplifiée, à faire valider — voir docs/A_VERIFIER.md)
// ---------------------------------------------------------------------------

const AR_UNITS = ['صفر', 'واحد', 'اثنان', 'ثلاثة', 'أربعة', 'خمسة', 'ستة', 'سبعة', 'ثمانية', 'تسعة'];
const AR_TEENS = [
  'عشرة',
  'أحد عشر',
  'اثنا عشر',
  'ثلاثة عشر',
  'أربعة عشر',
  'خمسة عشر',
  'ستة عشر',
  'سبعة عشر',
  'ثمانية عشر',
  'تسعة عشر',
];
const AR_TENS = ['', '', 'عشرون', 'ثلاثون', 'أربعون', 'خمسون', 'ستون', 'سبعون', 'ثمانون', 'تسعون'];
const AR_HUNDREDS = [
  '',
  'مائة',
  'مائتان',
  'ثلاثمائة',
  'أربعمائة',
  'خمسمائة',
  'ستمائة',
  'سبعمائة',
  'ثمانمائة',
  'تسعمائة',
];

function arBelow100(n: number): string {
  if (n < 10) return AR_UNITS[n];
  if (n < 20) return AR_TEENS[n - 10];
  const t = Math.floor(n / 10);
  const u = n % 10;
  if (u === 0) return AR_TENS[t];
  return `${AR_UNITS[u]} و${AR_TENS[t]}`;
}

function arBelow1000(n: number): string {
  const h = Math.floor(n / 100);
  const rest = n % 100;
  const parts: string[] = [];
  if (h > 0) parts.push(AR_HUNDREDS[h]);
  if (rest > 0) parts.push(arBelow100(rest));
  return parts.join(' و');
}

function arIntegerToWords(n: number): string {
  if (n === 0) return 'صفر';
  const milliards = Math.floor(n / 1_000_000_000);
  const millions = Math.floor(n / 1_000_000) % 1000;
  const milliers = Math.floor(n / 1000) % 1000;
  const unites = n % 1000;
  const parts: string[] = [];
  if (milliards > 0) {
    if (milliards === 1) parts.push('مليار');
    else if (milliards === 2) parts.push('ملياران');
    else if (milliards <= 10) parts.push(`${arBelow1000(milliards)} مليارات`);
    else parts.push(`${arBelow1000(milliards)} مليار`);
  }
  if (millions > 0) {
    if (millions === 1) parts.push('مليون');
    else if (millions === 2) parts.push('مليونان');
    else if (millions <= 10) parts.push(`${arBelow1000(millions)} ملايين`);
    else parts.push(`${arBelow1000(millions)} مليون`);
  }
  if (milliers > 0) {
    if (milliers === 1) parts.push('ألف');
    else if (milliers === 2) parts.push('ألفان');
    else if (milliers <= 10) parts.push(`${arBelow1000(milliers)} آلاف`);
    else parts.push(`${arBelow1000(milliers)} ألف`);
  }
  if (unites > 0) parts.push(arBelow1000(unites));
  return parts.join(' و');
}

export function amountToWordsAr(amountCents: number, currency: string = 'MAD'): string {
  if (!Number.isSafeInteger(amountCents)) throw new RangeError('amountToWordsAr: montant non entier');
  const abs = Math.abs(amountCents);
  const units = Math.floor(abs / 100);
  const cents = abs % 100;
  if (units > 999_999_999_999) throw new RangeError('amountToWordsAr: montant hors limite');
  const cur = currency.toUpperCase() === 'MAD' ? 'درهم' : currency;
  const unitWord =
    units === 1
      ? `درهم واحد`
      : units === 2
        ? 'درهمان'
        : `${arIntegerToWords(units)} ${cur === 'درهم' ? 'درهماً' : cur}`;
  const centWord =
    cents === 0
      ? 'صفر سنتيم'
      : cents === 1
        ? 'سنتيم واحد'
        : cents === 2
          ? 'سنتيمان'
          : `${arBelow100(cents)} سنتيماً`;
  return `${amountCents < 0 ? 'سالب ' : ''}${unitWord} و ${centWord}`;
}
