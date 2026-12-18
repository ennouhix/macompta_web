'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { runEInvoiceQueueAction } from '@/app/actions/einvoice';
import { Play } from 'lucide-react';

export function EInvoiceRunButton() {
  const t = useTranslations();
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  function errText(key: string): string {
    try {
      return t(key as never);
    } catch {
      return key;
    }
  }

  async function run() {
    setMessage(null);
    setPending(true);
    try {
      const res = await runEInvoiceQueueAction();
      if (res.ok) {
        setMessage({
          ok: true,
          text: t('einvoice.runResult', {
            processed: res.data.processed,
            accepted: res.data.accepted,
            rejected: res.data.rejected,
            errors: res.data.errors,
          }),
        });
        router.refresh();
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
    <div className="flex flex-col items-start gap-1 sm:items-end">
      <button
        type="button"
        className="btn-primary btn-sm"
        onClick={run}
        disabled={pending}
        data-testid="einvoice-run"
      >
        <Play className="h-4 w-4" aria-hidden /> {pending ? t('common.loading') : t('einvoice.runNow')}
      </button>
      {message ? (
        <p
          className={`text-xs ${message.ok ? 'text-success' : 'text-destructive'}`}
          role="status"
          data-testid="einvoice-run-result"
        >
          {message.text}
        </p>
      ) : null}
    </div>
  );
}
