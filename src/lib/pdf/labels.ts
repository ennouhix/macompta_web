import fr from '../../../messages/fr.json';
import ar from '../../../messages/ar.json';
import en from '../../../messages/en.json';

type Messages = typeof fr;

const ALL: Record<string, Messages> = { fr, ar, en };

export function pdfLabels(locale: string) {
  const m = ALL[locale] ?? fr;
  return {
    pdf: m.pdf,
    enums: m.enums,
    common: m.common,
    vat: m.vat,
    accounting: m.accounting,
  };
}

export type PdfLabels = ReturnType<typeof pdfLabels>;
