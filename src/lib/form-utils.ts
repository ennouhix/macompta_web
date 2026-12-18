/** Convertit un FormData en objet simple (champs texte ; ignore les métadonnées Next). */
export function formToObject(formData: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  formData.forEach((value, key) => {
    if (key.startsWith('$')) return;
    if (typeof value === 'string') out[key] = value;
  });
  return out;
}

export function checkbox(formData: FormData, key: string): boolean {
  const v = formData.get(key);
  return v === 'on' || v === 'true' || v === '1';
}
