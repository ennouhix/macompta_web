/** Utilitaires CSV natifs (export & import), sans dépendance externe. */

export type CsvCell = string | number | null | undefined;

/**
 * Neutralise les injections de formules (CSV injection) : une cellule commençant par
 * =, +, -, @, tab ou CR est préfixée par une apostrophe.
 */
export function sanitizeCsvCell(value: CsvCell): string {
  if (value === null || value === undefined) return '';
  let s = String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return s;
}

export function toCsv(
  rows: CsvCell[][],
  options: { delimiter?: string; bom?: boolean; sanitize?: boolean } = {},
): string {
  const delimiter = options.delimiter ?? ',';
  const sanitize = options.sanitize ?? true;
  const lines = rows.map((row) =>
    row
      .map((cell) => {
        const raw = sanitize
          ? sanitizeCsvCell(cell)
          : cell === null || cell === undefined
            ? ''
            : String(cell);
        if (raw.includes(delimiter) || raw.includes('"') || raw.includes('\n') || raw.includes('\r')) {
          return `"${raw.replace(/"/g, '""')}"`;
        }
        return raw;
      })
      .join(delimiter),
  );
  const body = lines.join('\r\n');
  return options.bom === false ? body : `\ufeff${body}`;
}

/** Parse un CSV (guillemets, champs multi-lignes, délimiteur , ou ;). Retourne des lignes de chaînes. */
export function parseCsv(input: string): string[][] {
  const text = input.replace(/^\ufeff/, '');
  const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
  const delimiter = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    if (row.some((c) => c.trim() !== '')) rows.push(row);
  }
  return rows;
}

/** Convertit des lignes CSV + en-têtes en objets (clés = en-têtes trimés). */
export function csvToObjects(input: string): { headers: string[]; records: Record<string, string>[] } {
  const rows = parseCsv(input);
  if (rows.length === 0) return { headers: [], records: [] };
  const headers = rows[0].map((h) => h.trim());
  const records = rows.slice(1).map((r) => {
    const obj: Record<string, string> = {};
    headers.forEach((h, i) => {
      obj[h] = (r[i] ?? '').trim();
    });
    return obj;
  });
  return { headers, records };
}

export function csvResponseHeaders(filename: string): Record<string, string> {
  return {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="${filename.replace(/[^A-Za-z0-9._-]/g, '_')}"`,
    'Cache-Control': 'no-store',
  };
}
