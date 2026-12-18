'use client';

import { useTranslations } from 'next-intl';

export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useTranslations();
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 p-8 text-center">
      <h1 className="text-xl font-semibold">{t('errors.unexpected')}</h1>
      <button type="button" onClick={() => reset()} className="btn-primary btn-md">
        {t('common.reset')}
      </button>
    </main>
  );
}
