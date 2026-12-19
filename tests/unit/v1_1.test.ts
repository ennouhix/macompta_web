import { describe, expect, it } from 'vitest';
import { computeWithholdingCents } from '@/lib/money';
import { LEGAL_FORMS } from '@/lib/defaults';
import { LEGAL_MENTION_KEYS, legalFormNoteKey, legalMentionsChecklist } from '@/lib/legal-mentions';
import fr from '../../messages/fr.json';
import ar from '../../messages/ar.json';
import en from '../../messages/en.json';

function hasMessage(messages: unknown, path: string): boolean {
  let cur: unknown = messages;
  for (const key of path.split('.')) {
    if (!cur || typeof cur !== 'object' || !(key in cur)) return false;
    cur = (cur as Record<string, unknown>)[key];
  }
  return typeof cur === 'string' && cur.trim().length > 0;
}

describe('retenue à la source — calcul monétaire', () => {
  it('applique le taux sur la base HT avec arrondi demi-supérieur', () => {
    expect(computeWithholdingCents(100_000, 500)).toBe(5_000);
    expect(computeWithholdingCents(33_333, 500)).toBe(1_667); // 1666,65 -> 1667
    expect(computeWithholdingCents(10, 500)).toBe(1); // 0,5 -> 1
    expect(computeWithholdingCents(1, 500)).toBe(0); // 0,05 -> 0
  });

  it('applique le seuil uniquement en dessous (égalité incluse)', () => {
    expect(computeWithholdingCents(99_999, 500, 100_000)).toBe(0);
    expect(computeWithholdingCents(100_000, 500, 100_000)).toBe(5_000);
    expect(computeWithholdingCents(100_000, 500, 0)).toBe(5_000);
  });

  it('retourne 0 si taux nul ou base nulle et refuse les entrées invalides', () => {
    expect(computeWithholdingCents(100_000, 0)).toBe(0);
    expect(computeWithholdingCents(0, 500)).toBe(0);
    expect(() => computeWithholdingCents(-1, 500)).toThrow();
    expect(() => computeWithholdingCents(10.5, 500)).toThrow();
    expect(() => computeWithholdingCents(100_000, 20_000)).toThrow();
    expect(() => computeWithholdingCents(100_000, 500, -1)).toThrow();
  });
});

describe('guide des mentions légales par forme juridique', () => {
  it('toutes les formes ont une note et un point de contrôle traduits (fr/ar/en)', () => {
    for (const form of LEGAL_FORMS) {
      const guide = legalMentionsChecklist(form);
      expect(guide.keys.length).toBeGreaterThan(0);
      expect(guide.noteKey).toBe(legalFormNoteKey(form));
      for (const messages of [fr, ar, en]) {
        expect(hasMessage(messages, guide.noteKey), `${form} → ${guide.noteKey}`).toBe(true);
        for (const mention of guide.keys) {
          expect(
            hasMessage(messages, `settings.legalGuide.mentions.${mention}`),
            `${form} → ${mention}`,
          ).toBe(true);
        }
      }
    }
  });

  it('adapté à la forme : auto-entrepreneur et association', () => {
    const auto = legalMentionsChecklist('Auto-entrepreneur');
    expect(auto.noteKey).toBe('settings.legalGuide.notes.autoEntrepreneur');
    expect(auto.keys).not.toContain('cnss');
    expect(auto.keys).not.toContain('patente');
    const assoc = legalMentionsChecklist('Association');
    expect(assoc.noteKey).toBe('settings.legalGuide.notes.association');
    expect(assoc.keys).not.toContain('rc');
    expect(assoc.keys).not.toContain('cnss');
    expect(assoc.keys).not.toContain('patente');
    const sarl = legalMentionsChecklist('SARL');
    expect(sarl.keys).toEqual([...LEGAL_MENTION_KEYS]);
    expect(sarl.noteKey).toBe('settings.legalGuide.notes.sarl');
  });
});
