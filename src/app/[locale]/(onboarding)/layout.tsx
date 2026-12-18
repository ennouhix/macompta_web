import type { ReactNode } from 'react';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { redirect } from '@/i18n/navigation';
import { getSessionUser } from '@/lib/authz';
import { LocaleSwitcher } from '@/components/locale-switcher';
import { logoutAction } from '@/app/actions/auth';
import { LogOut } from 'lucide-react';

export default async function OnboardingLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const sessionUser = await getSessionUser();
  if (!sessionUser) {
    redirect({ href: '/login', locale });
    return null;
  }
  const user = sessionUser;
  const t = await getTranslations();
  return (
    <div className="min-h-screen bg-gradient-to-br from-primary/5 via-background to-accent/10">
      <header className="flex h-14 items-center justify-between border-b bg-card px-4">
        <span className="text-base font-bold text-primary">{t('common.appName')}</span>
        <div className="flex items-center gap-2">
          <span className="hidden text-xs text-muted-foreground sm:inline">{user.email}</span>
          <LocaleSwitcher />
          <form
            action={async () => {
              'use server';
              await logoutAction();
            }}
          >
            <button type="submit" className="btn-ghost btn-sm" title={t('common.logout')}>
              <LogOut className="h-4 w-4" aria-hidden />
              <span className="sr-only">{t('common.logout')}</span>
            </button>
          </form>
        </div>
      </header>
      <main id="main-content" className="mx-auto max-w-4xl p-4 sm:p-6">
        {children}
      </main>
    </div>
  );
}
