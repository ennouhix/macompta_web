import { describe, expect, it } from 'vitest';
import { amountToWordsAr, amountToWordsFr } from '@/lib/amount-to-words';

// 35 cas de test rédigés avant l'implémentation (règles d'accord françaises)
describe('amountToWordsFr', () => {
  const fr = (cents: number, currency = 'MAD') => amountToWordsFr(cents, currency);

  it('01 — zéro', () => {
    expect(fr(0)).toBe('zéro dirham et zéro centime');
  });
  it('02 — un', () => {
    expect(fr(100)).toBe('un dirham et zéro centime');
  });
  it('03 — deux', () => {
    expect(fr(200)).toBe('deux dirhams et zéro centime');
  });
  it('04 — dix-sept', () => {
    expect(fr(1700)).toBe('dix-sept dirhams et zéro centime');
  });
  it('05 — vingt et un (et non vingt-un)', () => {
    expect(fr(2100)).toBe('vingt et un dirhams et zéro centime');
  });
  it('06 — vingt-deux', () => {
    expect(fr(2200)).toBe('vingt-deux dirhams et zéro centime');
  });
  it('07 — soixante et onze', () => {
    expect(fr(7100)).toBe('soixante et onze dirhams et zéro centime');
  });
  it('08 — soixante-dix-neuf', () => {
    expect(fr(7900)).toBe('soixante-dix-neuf dirhams et zéro centime');
  });
  it('09 — quatre-vingts (s au pluriel)', () => {
    expect(fr(8000)).toBe('quatre-vingts dirhams et zéro centime');
  });
  it('10 — quatre-vingt-un (pas de s)', () => {
    expect(fr(8100)).toBe('quatre-vingt-un dirhams et zéro centime');
  });
  it('11 — quatre-vingt-dix-neuf', () => {
    expect(fr(9900)).toBe('quatre-vingt-dix-neuf dirhams et zéro centime');
  });
  it('12 — cent', () => {
    expect(fr(10000)).toBe('cent dirhams et zéro centime');
  });
  it('13 — deux cents (s)', () => {
    expect(fr(20000)).toBe('deux cents dirhams et zéro centime');
  });
  it('14 — deux cent un (pas de s)', () => {
    expect(fr(20100)).toBe('deux cent un dirhams et zéro centime');
  });
  it('15 — deux cent cinquante', () => {
    expect(fr(25000)).toBe('deux cent cinquante dirhams et zéro centime');
  });
  it('16 — mille (invariable, sans "un")', () => {
    expect(fr(100000)).toBe('mille dirhams et zéro centime');
  });
  it('17 — deux mille', () => {
    expect(fr(200000)).toBe('deux mille dirhams et zéro centime');
  });
  it('18 — quatre-vingt mille (pas de s devant mille)', () => {
    expect(fr(8000000)).toBe('quatre-vingt mille dirhams et zéro centime');
  });
  it('19 — deux cent mille (pas de s devant mille)', () => {
    expect(fr(20000000)).toBe('deux cent mille dirhams et zéro centime');
  });
  it('20 — mille deux cent trente-quatre', () => {
    expect(fr(123400)).toBe('mille deux cent trente-quatre dirhams et zéro centime');
  });
  it('21 — un million', () => {
    expect(fr(100000000)).toBe('un million de dirhams et zéro centime');
  });
  it('22 — deux millions', () => {
    expect(fr(200000000)).toBe('deux millions de dirhams et zéro centime');
  });
  it('23 — deux cent mille dirhams (pas de "de")', () => {
    expect(fr(20000000, 'MAD')).toContain('deux cent mille dirhams');
  });
  it('24 — deux cents millions (s conservé)', () => {
    expect(fr(20000000000)).toBe('deux cents millions de dirhams et zéro centime');
  });
  it('25 — quatre-vingts millions (s conservé)', () => {
    expect(fr(8000000000)).toBe('quatre-vingts millions de dirhams et zéro centime');
  });
  it('26 — un milliard', () => {
    expect(fr(100000000000)).toBe('un milliard de dirhams et zéro centime');
  });
  it('27 — deux milliards', () => {
    expect(fr(200000000000)).toBe('deux milliards de dirhams et zéro centime');
  });
  it('28 — centimes uniquement : un centime (singulier)', () => {
    expect(fr(1)).toBe('zéro dirham et un centime');
  });
  it('29 — centimes : deux centimes', () => {
    expect(fr(2)).toBe('zéro dirham et deux centimes');
  });
  it('30 — centimes : cinquante-six', () => {
    expect(fr(123456)).toBe('mille deux cent trente-quatre dirhams et cinquante-six centimes');
  });
  it('31 — quatre-vingts centimes', () => {
    expect(fr(80)).toBe('zéro dirham et quatre-vingts centimes');
  });
  it('32 — devise étrangère EUR', () => {
    expect(fr(15050, 'EUR')).toBe('cent cinquante euros et cinquante centimes');
  });
  it('33 — montant négatif (avoir/remise)', () => {
    expect(fr(-2500)).toBe('moins vingt-cinq dirhams et zéro centime');
  });
  it('34 — nombre complexe', () => {
    expect(fr(987565400)).toBe(
      'neuf millions huit cent soixante-quinze mille six cent cinquante-quatre dirhams et zéro centime',
    );
  });
  it('35 — au-delà du milliard', () => {
    expect(fr(123456789200)).toBe(
      'un milliard deux cent trente-quatre millions cinq cent soixante-sept mille huit cent quatre-vingt-douze dirhams et zéro centime',
    );
  });
  it('36 — "de" devant million/milliard uniquement', () => {
    expect(fr(100000050)).toBe('un million de dirhams et cinquante centimes');
    expect(fr(110000000)).toBe('un million cent mille dirhams et zéro centime');
  });
  it('37 — refus des montants non entiers ou hors limite', () => {
    expect(() => fr(12.5)).toThrowError(RangeError);
    expect(() => fr(1_000_000_000_000_00)).toThrowError(RangeError);
  });
});

describe('amountToWordsAr', () => {
  it('zéro', () => {
    expect(amountToWordsAr(0)).toContain('صفر');
  });
  it('un dirham', () => {
    expect(amountToWordsAr(100)).toBe('درهم واحد و صفر سنتيم');
  });
  it('mille deux cent trente-quatre', () => {
    const s = amountToWordsAr(123456);
    expect(s).toContain('ألف');
    expect(s).toContain('مائتان');
    expect(s).toContain('أربعة وثلاثون');
    expect(s).toContain('ستة وخمسون');
  });
});
