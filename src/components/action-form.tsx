'use client';

import { useRef, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import type { ActionResult } from '@/lib/errors';

type SimpleResult = ActionResult<unknown>;

export interface ActionFormProps {
  action: (formData: FormData) => Promise<SimpleResult>;
  children: ReactNode;
  className?: string;
  redirectTo?: string;
  /** Si fourni et que l'action renvoie { id }, navigue vers `<prefix>/<id><suffix>`. */
  redirectToIdPrefix?: string;
  redirectToIdSuffix?: string;
  successMessage?: string;
  confirmMessage?: string;
  resetOnSuccess?: boolean;
  submitLabel?: string;
  submitVariant?: 'primary' | 'secondary' | 'outline' | 'destructive' | 'ghost';
  submitSize?: 'sm' | 'md';
  fullWidthSubmit?: boolean;
  hideSubmit?: boolean;
  'data-testid'?: string;
}

/**
 * Formulaire générique connecté à une Server Action.
 * Les messages d'erreur sont des clés i18n traduites à l'affichage.
 */
export function ActionForm({
  action,
  children,
  className,
  redirectTo,
  redirectToIdPrefix,
  redirectToIdSuffix,
  successMessage,
  confirmMessage,
  resetOnSuccess,
  submitLabel,
  submitVariant = 'primary',
  submitSize = 'md',
  fullWidthSubmit,
  hideSubmit,
  'data-testid': dataTestId,
}: ActionFormProps) {
  const t = useTranslations();
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string> | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (confirmMessage && !window.confirm(confirmMessage)) return;
    const form = e.currentTarget;
    const formData = new FormData(form);
    setError(null);
    setFieldErrors(null);
    setWarning(null);
    setSuccess(null);
    setPending(true);
    try {
      const result = await action(formData);
      if (!result) {
        // Redirection gérée par Next.js (ex. signIn/signOut)
        return;
      }
      if (result.ok) {
        if (resetOnSuccess) form.reset();
        if (successMessage) setSuccess(t(successMessage as never));
        const resultId =
          result.data &&
          typeof result.data === 'object' &&
          'id' in result.data &&
          typeof (result.data as { id?: unknown }).id === 'string'
            ? (result.data as { id: string }).id
            : null;
        const target =
          redirectTo ??
          (redirectToIdPrefix && resultId
            ? `${redirectToIdPrefix}/${resultId}${redirectToIdSuffix ?? ''}`
            : null);
        if (target) {
          window.location.assign(target);
        } else {
          router.refresh();
        }
      } else {
        setError(result.error);
        if (result.fieldErrors) setFieldErrors(result.fieldErrors);
      }
    } catch (err) {
      // Les redirections Next.js (NEXT_REDIRECT) sont relancées par Next côté client ;
      // on n'affiche une erreur que pour les vraies exceptions.
      const digest = (err as { digest?: string } | null)?.digest;
      if (typeof digest === 'string' && digest.startsWith('NEXT_REDIRECT')) throw err;
      setError('errors.unexpected');
    } finally {
      setPending(false);
    }
  }

  const errText = (key: string) => {
    try {
      return t(key as never);
    } catch {
      return key;
    }
  };

  return (
    <form ref={formRef} onSubmit={onSubmit} className={className} data-testid={dataTestId} noValidate>
      {error ? (
        <div className="alert-error mb-3" role="alert" data-testid="form-error">
          {errText(error)}
          {fieldErrors ? (
            <ul className="mt-1 list-inside list-disc text-xs">
              {Object.entries(fieldErrors).map(([field, key]) => (
                <li key={field}>
                  {field}: {errText(key)}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
      {warning ? <div className="alert-warning mb-3">{errText(warning)}</div> : null}
      {success ? (
        <div className="alert-success mb-3" role="status" data-testid="form-success">
          {success}
        </div>
      ) : null}
      {children}
      {hideSubmit ? null : (
        <div className={fullWidthSubmit ? 'mt-4' : 'mt-4 flex justify-end'}>
          <button
            type="submit"
            disabled={pending}
            className={`btn-${submitVariant} btn-${submitSize}${fullWidthSubmit ? ' w-full' : ''}`}
            data-testid={dataTestId ? `${dataTestId}-submit` : undefined}
          >
            {pending ? t('common.loading') : submitLabel ? t(submitLabel as never) : t('common.save')}
          </button>
        </div>
      )}
    </form>
  );
}
