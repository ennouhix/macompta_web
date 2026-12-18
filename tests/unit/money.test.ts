import { describe, expect, it } from 'vitest';
import {
  allocateProRata,
  applyRateBps,
  bpsToPercentInput,
  centsToDecimalString,
  centsToInput,
  computeDocumentTotals,
  computeLineAmounts,
  divRoundHalfUp,
  formatCents,
  formatQuantityFromMilli,
  parseAmountToCents,
  parseQuantityToMilli,
  percentToBps,
  sumCents,
} from '@/lib/money';

describe('money — arrondi HALF_UP', () => {
  it('arrondit 0,5 centime vers le haut', () => {
    expect(applyRateBps(1, 5000)).toBe(1); // 0,5 → 1
    expect(applyRateBps(3, 5000)).toBe(2); // 1,5 → 2
    expect(applyRateBps(1, 4999)).toBe(0);
    expect(applyRateBps(100, 2000)).toBe(20);
    expect(applyRateBps(999, 2000)).toBe(200); // 199,8 → 200
    expect(applyRateBps(1005, 2000)).toBe(201); // 201,0
    expect(applyRateBps(1025, 2000)).toBe(205);
    expect(applyRateBps(1024, 2000)).toBe(205); // 204,8 → 205
  });

  it('gère les négatifs en demi-vers-le-haut en valeur absolue', () => {
    expect(divRoundHalfUp(-1n, 2n)).toBe(-1n);
    expect(divRoundHalfUp(1n, 2n)).toBe(1n);
    expect(divRoundHalfUp(-3n, 2n)).toBe(-2n);
    expect(applyRateBps(-1050, 2000)).toBe(-210);
  });

  it('reste exact au-delà de Number.MAX_SAFE_INTEGER intermédiaire', () => {
    // 9 007 199 254 740 991 centimes * 2000 / 10000 : calcul BigInt exact
    expect(applyRateBps(9_007_199_254_740_991, 2000)).toBe(1_801_439_850_948_198);
  });
});

describe('money — analyse des saisies', () => {
  it('parse les montants français et anglais', () => {
    expect(parseAmountToCents('100')).toBe(10000);
    expect(parseAmountToCents('1 234,56')).toBe(123456);
    expect(parseAmountToCents('1234.5')).toBe(123450);
    expect(parseAmountToCents('0,01')).toBe(1);
    expect(parseAmountToCents('-12,30')).toBe(-1230);
    expect(parseAmountToCents(19.99)).toBe(1999);
  });

  it('refuse les montants invalides', () => {
    for (const bad of ['12,345', 'abc', '1.2.3', '', '1e5', '--1']) {
      expect(() => parseAmountToCents(bad)).toThrowError();
    }
  });

  it('convertit les quantités en milli-unités', () => {
    expect(parseQuantityToMilli('2')).toBe(2000);
    expect(parseQuantityToMilli('1,5')).toBe(1500);
    expect(parseQuantityToMilli('0.125')).toBe(125);
    expect(parseQuantityToMilli('12.345')).toBe(12345);
    expect(() => parseQuantityToMilli('1.2345')).toThrowError();
    expect(parseQuantityToMilli('-1')).toBe(-1000);
    expect(() => parseQuantityToMilli('abc')).toThrowError();
    expect(formatQuantityFromMilli(1500)).toBe('1.5');
    expect(formatQuantityFromMilli(12345)).toBe('12.345');
    expect(formatQuantityFromMilli(2000)).toBe('2');
  });

  it('convertit les pourcentages en points de base', () => {
    expect(percentToBps('20')).toBe(2000);
    expect(percentToBps('5,5')).toBe(550);
    expect(percentToBps('7')).toBe(700);
    expect(percentToBps('0')).toBe(0);
    expect(() => percentToBps('100.01')).toThrowError();
    expect(bpsToPercentInput(2000)).toBe('20');
    expect(bpsToPercentInput(550)).toBe('5,5');
    expect(bpsToPercentInput(550, 'en')).toBe('5.5');
    expect(bpsToPercentInput(1250, 'en')).toBe('12.5');
  });
});

describe('money — lignes et totaux', () => {
  it('calcule une ligne avec remise et TVA', () => {
    const r = computeLineAmounts({
      priceHtCents: 10000,
      quantityMilli: 3000,
      discountBps: 500,
      taxRateBps: 2000,
      taxCategory: 'STANDARD',
    });
    expect(r).toEqual({
      lineGrossCents: 30000,
      lineDiscountCents: 1500,
      lineSubtotalCents: 28500,
      lineTaxCents: 5700,
      lineTotalCents: 34200,
    });
  });

  it('ne calcule pas de TVA pour exonéré / hors champ', () => {
    for (const cat of ['EXEMPT_NO_CREDIT', 'EXEMPT_WITH_CREDIT', 'OUT_OF_SCOPE'] as const) {
      const r = computeLineAmounts({
        priceHtCents: 5000,
        quantityMilli: 1000,
        taxRateBps: 2000,
        taxCategory: cat,
      });
      expect(r.lineTaxCents).toBe(0);
      expect(r.lineTotalCents).toBe(5000);
    }
  });

  it('arrondit la TVA par ligne puis somme', () => {
    // 3 lignes identiques à 333 centimes HT, TVA 20 % : 66,6 → 67 chacune
    const line = computeLineAmounts({
      priceHtCents: 333,
      quantityMilli: 1000,
      taxRateBps: 2000,
      taxCategory: 'STANDARD',
    });
    expect(line.lineTaxCents).toBe(67);
    const totals = computeDocumentTotals([
      {
        ...line,
        taxName: 'TVA 20 %',
        taxRateBps: 2000,
        taxCategory: 'STANDARD',
        taxKind: 'COLLECTED',
        rubriqueCode: 'T20',
      },
      {
        ...line,
        taxName: 'TVA 20 %',
        taxRateBps: 2000,
        taxCategory: 'STANDARD',
        taxKind: 'COLLECTED',
        rubriqueCode: 'T20',
      },
      {
        ...line,
        taxName: 'TVA 20 %',
        taxRateBps: 2000,
        taxCategory: 'STANDARD',
        taxKind: 'COLLECTED',
        rubriqueCode: 'T20',
      },
    ]);
    expect(totals.totalHtCents).toBe(999);
    expect(totals.totalVatCents).toBe(201);
    expect(totals.totalTtcCents).toBe(1200);
    expect(totals.vatByRate).toHaveLength(1);
    expect(totals.vatByRate[0].baseHtCents).toBe(999);
  });

  it('quantité décimale : 1,5 × 199,99 et remise', () => {
    const r = computeLineAmounts({
      priceHtCents: 19999,
      quantityMilli: 1500,
      discountBps: 1000,
      taxRateBps: 1400,
      taxCategory: 'STANDARD',
    });
    // brut = 19999 * 1.5 = 29998.5 → 29999 ; remise 10 % = 2999.9 → 3000 ; HT = 26999 ; TVA 14 % = 3779.86 → 3780
    expect(r.lineGrossCents).toBe(29999);
    expect(r.lineDiscountCents).toBe(3000);
    expect(r.lineSubtotalCents).toBe(26999);
    expect(r.lineTaxCents).toBe(3780);
    expect(r.lineTotalCents).toBe(30779);
  });

  it('agrège la TVA par taux et catégorie', () => {
    const mk = (ht: number, rate: number, name: string, cat: 'STANDARD' | 'EXEMPT_NO_CREDIT') => {
      const a = computeLineAmounts({
        priceHtCents: ht,
        quantityMilli: 1000,
        taxRateBps: rate,
        taxCategory: cat,
      });
      return {
        ...a,
        taxName: name,
        taxRateBps: rate,
        taxCategory: cat,
        taxKind: 'COLLECTED' as const,
        rubriqueCode: name,
      };
    };
    const totals = computeDocumentTotals([
      mk(10000, 2000, 'TVA 20 %', 'STANDARD'),
      mk(5000, 1000, 'TVA 10 %', 'STANDARD'),
      mk(2000, 0, 'Exonéré', 'EXEMPT_NO_CREDIT'),
    ]);
    expect(totals.totalHtCents).toBe(17000);
    expect(totals.totalVatCents).toBe(2500);
    expect(totals.totalTtcCents).toBe(19500);
    expect(totals.vatByRate.map((r) => r.taxRateBps)).toEqual([2000, 1000, 0]);
  });

  it('refuse remise > 100 % ou quantité négative', () => {
    expect(() =>
      computeLineAmounts({
        priceHtCents: 100,
        quantityMilli: 1000,
        discountBps: 10001,
        taxRateBps: 2000,
        taxCategory: 'STANDARD',
      }),
    ).toThrowError();
    expect(() =>
      computeLineAmounts({
        priceHtCents: 100,
        quantityMilli: -1000,
        taxRateBps: 2000,
        taxCategory: 'STANDARD',
      }),
    ).toThrowError();
  });
});

describe('money — répartition et formatage', () => {
  it('répartit au centime près (plus fort reste)', () => {
    expect(allocateProRata(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(allocateProRata(100, [50, 30, 20])).toEqual([50, 30, 20]);
    expect(allocateProRata(10000, [7000, 2000, 1000])).toEqual([7000, 2000, 1000]);
    const shares = allocateProRata(12345, [333, 333, 334]);
    expect(shares.reduce((a, b) => a + b, 0)).toBe(12345);
    expect(allocateProRata(100, [0, 0])).toEqual([0, 0]);
  });

  it('formate les montants', () => {
    expect(centsToDecimalString(123456)).toBe('1234.56');
    expect(centsToDecimalString(-5)).toBe('-0.05');
    expect(centsToInput(123456, 'fr')).toBe('1234,56');
    expect(centsToInput(123456, 'en')).toBe('1234.56');
    // Espace insécable selon ICU : on normalise
    const norm = (s: string) => s.replace(/[\u00a0\u202f]/g, ' ');
    expect(norm(formatCents(123456, 'fr'))).toBe('1.234,56 MAD');
    expect(norm(formatCents(123456, 'fr')).replace(/\./g, ' ')).toBe('1 234,56 MAD');
    expect(norm(formatCents(123456, 'en'))).toBe('MAD 1,234.56');
  });

  it('somme sans dépassement', () => {
    expect(sumCents([1, 2, 3])).toBe(6);
    expect(() => sumCents([Number.MAX_SAFE_INTEGER, 1])).toThrowError();
  });
});
