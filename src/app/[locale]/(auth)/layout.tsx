import type { ReactNode } from 'react';
import { getTranslations } from 'next-intl/server';
import { LocaleSwitcher } from '@/components/locale-switcher';

export default async function AuthLayout({ children }: { children: ReactNode }) {
  const t = await getTranslations();
  return (
    <div className="flex min-h-screen flex-col bg-gradient-to-br from-primary/5 via-background to-accent/10">
      <header className="flex items-center justify-between p-4">
        <span className="text-lg font-bold text-primary">{t('common.appName')}</span>
        <LocaleSwitcher />
      </header>
      <main id="main-content" className="flex flex-1 flex-col items-center justify-center p-4">
        <div className="w-full max-w-md">
          <div className="card p-6 shadow-md">{children}</div>
          <p className="mt-4 text-center text-xs text-muted-foreground">{t('common.tagline')}</p>
        </div>
      </main>
    </div>
  );
}
