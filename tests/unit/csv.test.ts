import { describe, expect, it } from 'vitest';
import { csvToObjects, parseCsv, sanitizeCsvCell, toCsv } from '@/lib/csv';

describe('CSV natif', () => {
  it('sérialise avec BOM, échappe guillemets, délimiteurs et sauts de ligne', () => {
    const csv = toCsv([
      ['nom', 'montant'],
      ['Atlas, SARL', '100.00'],
      ['Dites "bonjour"', 'ligne1\nligne2'],
    ]);
    expect(csv.startsWith('\ufeff')).toBe(true);
    const parsed = parseCsv(csv);
    expect(parsed).toEqual([
      ['nom', 'montant'],
      ['Atlas, SARL', '100.00'],
      ['Dites "bonjour"', 'ligne1\nligne2'],
    ]);
  });

  it('peut omettre le BOM', () => {
    expect(toCsv([['a']], { bom: false })).toBe('a');
  });

  it('neutralise les injections de formules', () => {
    expect(sanitizeCsvCell('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
    expect(sanitizeCsvCell('+212600')).toBe("'+212600");
    expect(sanitizeCsvCell('-1')).toBe("'-1");
    expect(sanitizeCsvCell('@cmd')).toBe("'@cmd");
    expect(sanitizeCsvCell('normal')).toBe('normal');
    expect(sanitizeCsvCell(null)).toBe('');
    expect(toCsv([['=1+1']], { bom: false })).toBe("'=1+1");
  });

  it('détecte le délimiteur point-virgule', () => {
    const rows = parseCsv('nom;ville\nAtlas;Casablanca');
    expect(rows).toEqual([
      ['nom', 'ville'],
      ['Atlas', 'Casablanca'],
    ]);
  });

  it('convertit en objets indexés par les en-têtes', () => {
    const { headers, records } = csvToObjects('name, ice ,city\nAtlas, 001525487000061 ,Casablanca\n');
    expect(headers).toEqual(['name', 'ice', 'city']);
    expect(records).toEqual([{ name: 'Atlas', ice: '001525487000061', city: 'Casablanca' }]);
  });

  it('gère un fichier vide', () => {
    expect(parseCsv('')).toEqual([]);
    expect(csvToObjects('')).toEqual({ headers: [], records: [] });
  });
});
