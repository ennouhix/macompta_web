import type { z } from 'zod';
import { Errors } from '@/lib/errors';
import { zodFieldErrors } from '@/lib/validation/schemas';

/** Valide une entrée avec un schéma Zod partagé ou lève AppError('errors.validation') avec les erreurs par champ. */
export function parseSchema<T extends z.ZodTypeAny>(schema: T, input: unknown): z.infer<T> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw Errors.validation(zodFieldErrors(parsed.error));
  return parsed.data;
}
