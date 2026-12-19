import type { LEGAL_FORMS } from '@/lib/defaults';

export type LegalForm = (typeof LEGAL_FORMS)[number];

/**
 * Guide des mentions à faire figurer sur les documents, par forme juridique.
 * Aucun texte légal n'est rédigé ici : seuls des points de contrôle génériques sont listés,
 * et une note par forme renvoie vers une validation par un conseil (voir docs/A_VERIFIER.md).
 */
export const LEGAL_MENTION_KEYS = [
  'identity',
  'legalFormCapital',
  'address',
  'rc',
  'if',
  'ice',
  'cnss',
  'patente',
  'contact',
] as const;

export type LegalMentionKey = (typeof LEGAL_MENTION_KEYS)[number];

/** Note spécifique à la forme juridique (clé i18n `settings.legalGuide.notes.<forme>`). */
export function legalFormNoteKey(legalForm: string): string {
  switch (legalForm) {
    case 'SARL':
    case 'SARL AU':
      return 'settings.legalGuide.notes.sarl';
    case 'SA':
      return 'settings.legalGuide.notes.sa';
    case 'SAS':
      return 'settings.legalGuide.notes.sas';
    case 'SNC':
      return 'settings.legalGuide.notes.snc';
    case 'Auto-entrepreneur':
      return 'settings.legalGuide.notes.autoEntrepreneur';
    case 'Association':
      return 'settings.legalGuide.notes.association';
    default:
      return 'settings.legalGuide.notes.other';
  }
}

/** Liste ordonnée des points de contrôle pour la forme juridique donnée. */
export function legalMentionsChecklist(legalForm: string): {
  keys: readonly LegalMentionKey[];
  noteKey: string;
} {
  const keys: LegalMentionKey[] =
    legalForm === 'Auto-entrepreneur'
      ? LEGAL_MENTION_KEYS.filter((k) => k !== 'cnss' && k !== 'patente')
      : legalForm === 'Association'
        ? LEGAL_MENTION_KEYS.filter((k) => k !== 'cnss' && k !== 'patente' && k !== 'rc')
        : [...LEGAL_MENTION_KEYS];
  return { keys, noteKey: legalFormNoteKey(legalForm) };
}
