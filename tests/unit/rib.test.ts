import { describe, expect, it } from 'vitest';
import { computeRibKey, isValidMoroccanRib, ribSchema } from '@/lib/validation/schemas';

describe('RIB marocain (24 chiffres, clé modulo 97)', () => {
  it('calcule la clé de contrôle des exemples documentés', () => {
    expect(computeRibKey('0117800000123456789012')).toBe('32');
    expect(computeRibKey('0117800000987654321098')).toBe('22');
  });

  it('valide les RIB dont la clé est correcte', () => {
    expect(isValidMoroccanRib('011780000012345678901232')).toBe(true);
    expect(isValidMoroccanRib('011780000098765432109822')).toBe(true);
  });

  it('refuse une clé erronée', () => {
    expect(isValidMoroccanRib('011780000012345678901233')).toBe(false);
    expect(isValidMoroccanRib('011780000012345678901200')).toBe(false);
  });

  it('refuse les formats invalides', () => {
    expect(isValidMoroccanRib('')).toBe(false);
    expect(isValidMoroccanRib('12345')).toBe(false);
    expect(isValidMoroccanRib('01178000001234567890123A')).toBe(false);
    expect(isValidMoroccanRib('0117800000123456789012320')).toBe(false);
  });

  it('le schéma Zod tolère les espaces mais vérifie la clé', () => {
    expect(ribSchema.parse('0117 8000 0012 3456 7890 1232')).toBe('011780000012345678901232');
    expect(ribSchema.safeParse('011780000012345678901233').success).toBe(false);
    expect(ribSchema.safeParse('01178000001234567890123').success).toBe(false);
  });

  it('la clé est toujours comprise entre 01 et 97', () => {
    for (let i = 0; i < 50; i++) {
      const first22 = `01178000001234567890${String(i).padStart(2, '0')}`;
      const key = Number(computeRibKey(first22));
      expect(key).toBeGreaterThanOrEqual(1);
      expect(key).toBeLessThanOrEqual(97);
    }
  });
});
