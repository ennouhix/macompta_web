export type SearchParams = Record<string, string | string[] | undefined>;

/** Extrait la première valeur d'un paramètre de recherche (Next 15 : promesse de promesse/objet). */
export function sp(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

export function spInt(value: string | string[] | undefined, fallback: number): number {
  const n = Number(sp(value));
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}
