/**
 * Contrôles d'identifiants marocains (ICE, IF, CNSS, RIB).
 *
 * Règles actuelles (à confirmer — voir docs/A_VERIFIER.md) :
 *  - ICE : exactement 15 chiffres (aucune clé de contrôle officielle n'est présumée) ;
 *  - IF  : 6 à 10 chiffres ;
 *  - CNSS : 5 à 15 chiffres ;
 *  - RIB : 24 chiffres, clé modulo 97 (97 − (22 premiers chiffres mod 97)).
 * Les espaces sont tolérés à la saisie puis retirés ; toute autre caractère est refusé.
 */

export function normalizeDigits(value: string): string {
  return value.replace(/\s/g, '');
}

export function isValidIce(value: string): boolean {
  return /^\d{15}$/.test(normalizeDigits(value));
}

export function isValidIfNumber(value: string): boolean {
  const v = normalizeDigits(value);
  return /^\d{6,10}$/.test(v);
}

export function isValidCnss(value: string): boolean {
  const v = normalizeDigits(value);
  return /^\d{5,15}$/.test(v);
}

export function computeRibKey(first22: string): string {
  const n = BigInt(first22);
  const key = 97n - (n % 97n);
  return key.toString().padStart(2, '0');
}

export function isValidMoroccanRib(rib: string): boolean {
  const v = normalizeDigits(rib);
  if (!/^\d{24}$/.test(v)) return false;
  return computeRibKey(v.slice(0, 22)) === v.slice(22);
}
