import { logError } from '@/lib/logger';

/** Erreurs applicatives : `code` est une clé i18n (namespace `errors.*`). */
export class AppError extends Error {
  constructor(
    public readonly code: string,
    public readonly fieldErrors?: Record<string, string>,
    public readonly status: number = 400,
  ) {
    super(code);
    this.name = 'AppError';
  }
}

export const Errors = {
  unauthorized: () => new AppError('errors.unauthorized', undefined, 401),
  forbidden: () => new AppError('errors.forbidden', undefined, 403),
  notFound: (code = 'errors.notFound') => new AppError(code, undefined, 404),
  validation: (fieldErrors?: Record<string, string>, code = 'errors.validation') =>
    new AppError(code, fieldErrors, 422),
  conflict: (code = 'errors.conflict') => new AppError(code, undefined, 409),
  badRequest: (code = 'errors.badRequest') => new AppError(code, undefined, 400),
};

export type ActionResult<T = undefined> =
  | { ok: true; data: T; warning?: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

export function toActionError(error: unknown): {
  ok: false;
  error: string;
  fieldErrors?: Record<string, string>;
} {
  if (error instanceof AppError) {
    return { ok: false, error: error.code, fieldErrors: error.fieldErrors };
  }
  if (error instanceof Error && error.name === 'MoneyError') {
    return { ok: false, error: 'errors.invalidAmount' };
  }
  // Erreurs Prisma connues
  const code = (error as { code?: string } | null)?.code;
  if (code === 'P2025') return { ok: false, error: 'errors.notFound' };
  if (code === 'P2002') return { ok: false, error: 'errors.duplicate' };
  if (code === 'P2003') return { ok: false, error: 'errors.conflict' };
  if (error instanceof Error && /DOCUMENT_IMMUTABLE/.test(error.message)) {
    return { ok: false, error: 'errors.documentImmutable' };
  }
  if (error instanceof Error && /JOURNAL_UNBALANCED/.test(error.message)) {
    return { ok: false, error: 'errors.journalUnbalanced' };
  }
  logError('action_error', { error });
  return { ok: false, error: 'errors.unexpected' };
}

/** Exécute une action serveur en convertissant toute exception en ActionResult. */
export async function runAction<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    const data = await fn();
    return { ok: true, data };
  } catch (error) {
    if (error instanceof Error && error.message === 'NEXT_REDIRECT') throw error;
    return toActionError(error);
  }
}
