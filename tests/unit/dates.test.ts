import { describe, expect, it } from 'vitest';
import {
  addDays,
  diffDays,
  endOfMonth,
  fiscalYearOf,
  formatDateOnly,
  formatDisplayDate,
  monthBounds,
  parseDateOnly,
  quarterBounds,
  quarterOfMonth,
  startOfMonth,
  todayInCasablanca,
} from '@/lib/dates';

describe('dates métier (sans heure, 12:00 UTC)', () => {
  it('parse et formate une date sans décalage de fuseau', () => {
    const d = parseDateOnly('2026-03-15');
    expect(d.toISOString()).toBe('2026-03-15T12:00:00.000Z');
    expect(formatDateOnly(d)).toBe('2026-03-15');
  });

  it('refuse les dates invalides', () => {
    expect(() => parseDateOnly('15/03/2026')).toThrow();
    expect(() => parseDateOnly('2026-3-5')).toThrow();
    expect(() => parseDateOnly('')).toThrow();
  });

  it('addDays et diffDays sont exacts', () => {
    const d = parseDateOnly('2026-12-31');
    expect(formatDateOnly(addDays(d, 1))).toBe('2027-01-01');
    expect(formatDateOnly(addDays(d, -31))).toBe('2026-11-30');
    expect(diffDays(parseDateOnly('2026-03-31'), parseDateOnly('2026-03-01'))).toBe(30);
    expect(diffDays(parseDateOnly('2026-03-01'), parseDateOnly('2026-03-31'))).toBe(-30);
  });

  it('bornes de mois (y compris février bissextile)', () => {
    expect(formatDateOnly(startOfMonth(2024, 2))).toBe('2024-02-01');
    expect(formatDateOnly(endOfMonth(2024, 2))).toBe('2024-02-29');
    expect(formatDateOnly(endOfMonth(2026, 2))).toBe('2026-02-28');
    expect(formatDateOnly(endOfMonth(2026, 12))).toBe('2026-12-31');
    const b = monthBounds(2026, 7);
    expect(formatDateOnly(b.start)).toBe('2026-07-01');
    expect(formatDateOnly(b.end)).toBe('2026-07-31');
  });

  it('bornes de trimestre', () => {
    const q1 = quarterBounds(2026, 1);
    expect(formatDateOnly(q1.start)).toBe('2026-01-01');
    expect(formatDateOnly(q1.end)).toBe('2026-03-31');
    const q4 = quarterBounds(2026, 4);
    expect(formatDateOnly(q4.start)).toBe('2026-10-01');
    expect(formatDateOnly(q4.end)).toBe('2026-12-31');
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(quarterOfMonth)).toEqual([
      1, 1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 4,
    ]);
  });

  it('exercice = année civile de la date', () => {
    expect(fiscalYearOf(parseDateOnly('2026-01-01'))).toBe(2026);
    expect(fiscalYearOf(parseDateOnly('2026-12-31'))).toBe(2026);
  });

  it('todayInCasablanca tient compte du fuseau Africa/Casablanca (UTC+1)', () => {
    // 31 décembre 2026 23:30 UTC = 1er janvier 2027 00:30 à Casablanca
    expect(todayInCasablanca(new Date('2026-12-31T23:30:00.000Z'))).toBe('2027-01-01');
    expect(todayInCasablanca(new Date('2026-12-31T22:30:00.000Z'))).toBe('2026-12-31');
  });

  it('formatDisplayDate affiche en jj/mm/aaaa sans décalage', () => {
    expect(formatDisplayDate(parseDateOnly('2026-03-15'), 'fr')).toBe('15/03/2026');
    expect(formatDisplayDate(parseDateOnly('2026-03-15'), 'en')).toBe('15/03/2026');
  });
});
