/**
 * Dates « métier » (sans heure) : stockées à 12:00:00 UTC pour être insensibles au fuseau,
 * l'exercice comptable est l'année civile de la date (Africa/Casablanca).
 */
export const DATE_ONLY_HOUR = 12;

export function parseDateOnly(input: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input)) throw new Error('invalid_date');
  const d = new Date(`${input}T${String(DATE_ONLY_HOUR).padStart(2, '0')}:00:00.000Z`);
  if (Number.isNaN(d.getTime())) throw new Error('invalid_date');
  return d;
}

export function tryParseDateOnly(input: string): Date | null {
  try {
    return parseDateOnly(input);
  } catch {
    return null;
  }
}

export function formatDateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Date du jour (YYYY-MM-DD) dans le fuseau Africa/Casablanca. */
export function todayInCasablanca(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Casablanca',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function todayDateOnly(): Date {
  return parseDateOnly(todayInCasablanca());
}

export function fiscalYearOf(date: Date): number {
  return date.getUTCFullYear();
}

export function addDays(date: Date, days: number): Date {
  const d = new Date(date.getTime());
  d.setUTCDate(d.getUTCDate() + days);
  return d;
}

/** Nombre de jours entiers entre deux dates (a - b). */
export function diffDays(a: Date, b: Date): number {
  const da = Date.UTC(a.getUTCFullYear(), a.getUTCMonth(), a.getUTCDate());
  const db = Date.UTC(b.getUTCFullYear(), b.getUTCMonth(), b.getUTCDate());
  return Math.round((da - db) / 86_400_000);
}

export function startOfMonth(year: number, month1to12: number): Date {
  return new Date(Date.UTC(year, month1to12 - 1, 1, DATE_ONLY_HOUR));
}

export function endOfMonth(year: number, month1to12: number): Date {
  return new Date(Date.UTC(year, month1to12, 0, DATE_ONLY_HOUR));
}

export function monthBounds(year: number, month1to12: number): { start: Date; end: Date } {
  return { start: startOfMonth(year, month1to12), end: endOfMonth(year, month1to12) };
}

export function startOfYear(year: number): Date {
  return new Date(Date.UTC(year, 0, 1, DATE_ONLY_HOUR));
}

export function endOfYear(year: number): Date {
  return new Date(Date.UTC(year, 11, 31, DATE_ONLY_HOUR));
}

export function quarterOfMonth(month1to12: number): number {
  return Math.floor((month1to12 - 1) / 3) + 1;
}

export function quarterBounds(year: number, quarter: number): { start: Date; end: Date } {
  const startMonth = (quarter - 1) * 3 + 1;
  return { start: startOfMonth(year, startMonth), end: endOfMonth(year, startMonth + 2) };
}

export function formatDisplayDate(date: Date, locale: string = 'fr'): string {
  const intlLocale = locale === 'ar' ? 'ar-MA-u-nu-latn' : locale === 'en' ? 'en-GB' : 'fr-FR';
  return new Intl.DateTimeFormat(intlLocale, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}
