import { describe, expect, it } from 'vitest';
import fr from '../../messages/fr.json';
import en from '../../messages/en.json';
import ar from '../../messages/ar.json';

type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

function flatten(obj: Json, prefix = ''): Map<string, string> {
  const out = new Map<string, string>();
  if (typeof obj === 'string') {
    out.set(prefix, obj);
  } else if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
    for (const [k, v] of Object.entries(obj)) {
      const next = prefix ? `${prefix}.${k}` : k;
      for (const [kk, vv] of flatten(v as Json, next)) out.set(kk, vv);
    }
  }
  return out;
}

const frKeys = flatten(fr as unknown as Json);
const enKeys = flatten(en as unknown as Json);
const arKeys = flatten(ar as unknown as Json);

describe('i18n — parité des clés fr / en / ar', () => {
  it('les trois locales exposent exactement les mêmes clés', () => {
    const missingInEn = [...frKeys.keys()].filter((k) => !enKeys.has(k));
    const missingInAr = [...frKeys.keys()].filter((k) => !arKeys.has(k));
    const extraInEn = [...enKeys.keys()].filter((k) => !frKeys.has(k));
    const extraInAr = [...arKeys.keys()].filter((k) => !frKeys.has(k));
    expect({ missingInEn, missingInAr, extraInEn, extraInAr }).toEqual({
      missingInEn: [],
      missingInAr: [],
      extraInEn: [],
      extraInAr: [],
    });
  });

  it('aucune traduction vide', () => {
    for (const [name, map] of [
      ['fr', frKeys],
      ['en', enKeys],
      ['ar', arKeys],
    ] as const) {
      const empties = [...map.entries()].filter(([, v]) => !v || !v.trim()).map(([k]) => k);
      expect(empties, `chaînes vides dans ${name}`).toEqual([]);
    }
  });

  it('les placeholders {…} sont cohérents entre locales', () => {
    const vars = (s: string) => [...s.matchAll(/\{([a-zA-Z0-9_]+)/g)].map((m) => m[1]).sort();
    for (const [key, value] of frKeys) {
      expect(vars(enKeys.get(key) ?? ''), `placeholders en pour ${key}`).toEqual(vars(value));
      expect(vars(arKeys.get(key) ?? ''), `placeholders ar pour ${key}`).toEqual(vars(value));
    }
  });

  it('libellés clés corrigés', () => {
    expect((fr as { documents: { credited: string } }).documents.credited).toBe('Avoir');
  });

  it('les namespaces principaux existent dans chaque locale', () => {
    const namespaces = [
      'common',
      'nav',
      'auth',
      'dashboard',
      'partners',
      'products',
      'documents',
      'payments',
      'instruments',
      'vat',
      'reports',
      'accounting',
      'einvoice',
      'settings',
      'audit',
      'companies',
      'search',
      'enums',
      'validation',
      'errors',
      'warnings',
      'pdf',
    ];
    for (const ns of namespaces) {
      for (const [name, obj] of [
        ['fr', fr],
        ['en', en],
        ['ar', ar],
      ] as const) {
        expect(obj, `namespace ${ns} manquant en ${name}`).toHaveProperty(ns);
      }
    }
  });
});
