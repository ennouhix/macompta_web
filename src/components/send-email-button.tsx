'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { sendDocumentEmailAction } from '@/app/actions/documents';
import { Mail } from 'lucide-react';

export function SendEmailButton({
  documentId,
  locale,
  disabled,
}: {
  documentId: string;
  locale: string;
  disabled?: boolean;
}) {
  const t = useTranslations();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  function errText(key: string): string {
    try {
      return t(key as never);
    } catch {
      return key;
    }
  }

  async function onClick() {
    if (!window.confirm(t('documents.sendEmailConfirm'))) return;
    setMessage(null);
    setPending(true);
    try {
      const fd = new FormData();
      fd.set('id', documentId);
      fd.set('locale', locale);
      const res = await sendDocumentEmailAction(fd);
      if (res.ok) {
        setMessage({ ok: true, text: t('documents.emailSent', { email: res.data.email }) });
      } else {
        setMessage({ ok: false, text: errText(res.error) });
      }
    } catch {
      setMessage({ ok: false, text: errText('errors.unexpected') });
    } finally {
      setPending(false);
    }
  }

  return (
    <span className="inline-flex flex-col gap-1">
      <button
        type="button"
        className="btn-outline btn-sm"
        onClick={onClick}
        disabled={pending || disabled}
        title={disabled ? t('documents.emailNoAddress') : undefined}
        data-testid="send-email"
      >
        <Mail className="h-4 w-4" aria-hidden /> {pending ? t('common.loading') : t('documents.sendEmail')}
      </button>
      {message ? (
        <span className={`text-xs ${message.ok ? 'text-success' : 'text-destructive'}`} role="status">
          {message.text}
        </span>
      ) : null}
    </span>
  );
}
