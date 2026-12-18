import path from 'node:path';
import { Font } from '@react-pdf/renderer';

let registered = false;

/** Enregistre les polices locales (latin + arabe). Appelé une seule fois par processus. */
export function ensurePdfFonts(): void {
  if (registered) return;
  const dir = path.join(process.cwd(), 'src', 'assets', 'fonts');
  Font.register({
    family: 'DejaVu',
    fonts: [
      { src: path.join(dir, 'DejaVuSans.ttf') },
      { src: path.join(dir, 'DejaVuSans-Bold.ttf'), fontWeight: 'bold' },
    ],
  });
  Font.register({
    family: 'NotoAr',
    fonts: [
      { src: path.join(dir, 'NotoSansArabic-Regular.ttf') },
      { src: path.join(dir, 'NotoSansArabic-Bold.ttf'), fontWeight: 'bold' },
    ],
  });
  Font.registerHyphenationCallback((word) => [word]);
  registered = true;
}

export function fontFamilyFor(locale: string): string {
  return locale === 'ar' ? 'NotoAr' : 'DejaVu';
}
