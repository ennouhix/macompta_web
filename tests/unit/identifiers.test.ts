import { describe, expect, it } from 'vitest';
import {
  computeRibKey,
  isValidCnss,
  isValidIce,
  isValidIfNumber,
  isValidMoroccanRib,
  normalizeDigits,
} from '@/lib/identifiers';
import { iceSchema, optionalCnssSchema, optionalIfSchema, requiredIceSchema } from '@/lib/validation/schemas';

describe('identifiants marocains — contrôles', () => {
  it('ICE : exactement 15 chiffres, espaces tolérés', () => {
    expect(isValidIce('001525487000061')).toBe(true);
    expect(isValidIce('0015 2548 7000 061')).toBe(true);
    expect(isValidIce('00152548700006')).toBe(false);
    expect(isValidIce('0015254870000611')).toBe(false);
    expect(isValidIce('00152548700006A')).toBe(false);
  });

  it('IF : 6 à 10 chiffres', () => {
    expect(isValidIfNumber('123456')).toBe(true);
    expect(isValidIfNumber('1234567890')).toBe(true);
    expect(isValidIfNumber('12345')).toBe(false);
    expect(isValidIfNumber('12345678901')).toBe(false);
    expect(isValidIfNumber('12345A7')).toBe(false);
  });

  it('CNSS : 5 à 15 chiffres', () => {
    expect(isValidCnss('12345')).toBe(true);
    expect(isValidCnss('123456789012345')).toBe(true);
    expect(isValidCnss('1234')).toBe(false);
    expect(isValidCnss('1234567890123456')).toBe(false);
  });

  it('RIB : 24 chiffres, clé modulo 97', () => {
    expect(computeRibKey('0117800000123456789012')).toBe('32');
    expect(isValidMoroccanRib('0117 8000 0012 3456 7890 1232')).toBe(true);
    expect(isValidMoroccanRib('011780000012345678901233')).toBe(false);
    expect(normalizeDigits(' 01 17 ')).toBe('0117');
  });

  it('schémas Zod : messages dédiés', () => {
    expect(optionalIfSchema.parse('1234567')).toBe('1234567');
    expect(optionalIfSchema.parse('')).toBeNull();
    expect(optionalIfSchema.safeParse('12345').error?.issues[0]?.message).toBe('validation.ifFormat');
    expect(optionalCnssSchema.parse('1234567')).toBe('1234567');
    expect(optionalCnssSchema.safeParse('1234').error?.issues[0]?.message).toBe('validation.cnssFormat');
    expect(iceSchema.parse('001525487000061')).toBe('001525487000061');
    expect(iceSchema.parse('')).toBeNull();
    expect(requiredIceSchema.safeParse('').error?.issues[0]?.message).toBe('validation.required');
    expect(requiredIceSchema.safeParse('123').error?.issues[0]?.message).toBe('validation.iceFormat');
  });
});
