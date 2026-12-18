import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

export function parseLocalizedNumber(value: string | undefined | null): number | null {
  if (value === undefined || value === null) return null;
  const cleaned = value.toString().trim().replace(/\s/g, '').replace(',', '.');
  if (cleaned === '') return null;
  const n = Number(cleaned);
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 100) / 100;
}

export function normalizeIce(value: string | null | undefined): string | null {
  if (!value) return null;
  const v = value.replace(/\s/g, '');
  return v === '' ? null : v;
}

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function truncate(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}
