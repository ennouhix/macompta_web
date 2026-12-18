import type { ReactNode } from 'react';
import { cookies } from 'next/headers';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { redirect } from '@/i18n/navigation';
import { getSessionUser, listUserMemberships, COMPANY_COOKIE } from '@/lib/authz';
import { listNotifications } from '@/lib/services/misc';
import { AppNav, AppNavMobile } from '@/components/app-nav';
import { CompanySwitcher } from '@/components/company-switcher';
import { LocaleSwitcher } from '@/components/locale-switcher';
import { ActionForm } from '@/components/action-form';
import { logoutAction } from '@/app/actions/auth';
import { markAllReadAction } from '@/app/actions/notifications';
import { Bell, LogOut, Search } from 'lucide-react';
import { formatDisplayDate } from '@/lib/dates';

export default async function AppLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations();
  const sessionUser = await getSessionUser();
  if (!sessionUser) {
    redirect({ href: '/login', locale });
    return null;
  }
  const user = sessionUser;
  const store = await cookies();
  const preferred = store.get(COMPANY_COOKIE)?.value ?? null;
  const memberships = await listUserMemberships(user.id, preferred);
  if (memberships.length === 0) redirect({ href: '/companies', locale });
  const current = memberships.find((m) => m.isDefault) ?? memberships[0];
  const notifications = await listNotifications(current.companyId, user.id, 12);
  const dtLocale = locale === 'ar' ? 'ar-MA-u-nu-latn' : locale;

  return (
    <div className="flex min-h-screen">
      <aside className="hidden w-64 shrink-0 border-e bg-card lg:flex lg:flex-col">
        <div className="flex h-14 items-center gap-2 border-b px-4">
          <div className="flex h-8 w-8 items-center justify-center rounded-md bg-primary text-sm font-bold text-primary-foreground">
            M
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-bold">{t('common.appName')}</p>
            <p className="truncate text-[11px] text-muted-foreground">{current.companyName}</p>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto px-2 pb-4">
          <AppNav />
        </div>
        <div className="border-t p-3 text-xs text-muted-foreground">
          <p className="truncate font-medium text-foreground">{user.name}</p>
          <p className="truncate">{user.email}</p>
          <p className="mt-1">{t(`enums.roles.${current.role}` as never)}</p>
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center gap-2 border-b bg-card px-3 sm:px-4">
          <div className="min-w-0 flex-1">
            <CompanySwitcher
              companies={memberships.map((m) => ({ companyId: m.companyId, companyName: m.companyName }))}
              currentId={current.companyId}
            />
          </div>
          <form action={`/${locale}/search`} className="hidden items-center gap-1 sm:flex" role="search">
            <label className="sr-only" htmlFor="global-search">
              {t('common.search')}
            </label>
            <div className="relative">
              <Search
                className="pointer-events-none absolute start-2 top-2 h-4 w-4 text-muted-foreground"
                aria-hidden
              />
              <input
                id="global-search"
                name="q"
                type="search"
                placeholder={t('common.searchPlaceholder')}
                className="input h-8 w-48 ps-8 text-xs md:w-64"
              />
            </div>
          </form>
          <details className="relative" data-testid="notifications-menu">
            <summary className="btn-ghost btn-sm relative cursor-pointer list-none">
              <Bell className="h-4 w-4" aria-hidden />
              <span className="sr-only">{t('common.notifications')}</span>
              {notifications.unread > 0 ? (
                <span className="absolute -end-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-semibold text-destructive-foreground">
                  {notifications.unread}
                </span>
              ) : null}
            </summary>
            <div className="absolute end-0 z-40 mt-1 w-80 rounded-md border bg-card p-2 shadow-lg">
              <div className="flex items-center justify-between border-b pb-2">
                <p className="text-sm font-semibold">{t('common.notifications')}</p>
                {notifications.unread > 0 ? (
                  <ActionForm
                    action={markAllReadAction}
                    submitLabel="common.markAllRead"
                    submitSize="sm"
                    submitVariant="ghost"
                    hideSubmit={false}
                  >
                    <span className="hidden" />
                  </ActionForm>
                ) : null}
              </div>
              <div className="max-h-80 overflow-y-auto py-1">
                {notifications.items.length === 0 ? (
                  <p className="p-3 text-xs text-muted-foreground">{t('common.noNotifications')}</p>
                ) : (
                  notifications.items.map((n) => (
                    <a
                      key={n.id}
                      href={`/${locale}${n.link ?? '/dashboard'}`}
                      className={`block rounded p-2 text-xs hover:bg-muted ${n.readAt ? 'opacity-60' : ''}`}
                    >
                      <p className="font-medium">{n.title}</p>
                      <p className="mt-0.5 text-muted-foreground">{n.body}</p>
                      <p className="mt-1 text-[10px] text-muted-foreground">
                        {formatDisplayDate(n.createdAt, dtLocale)}
                      </p>
                    </a>
                  ))
                )}
              </div>
            </div>
          </details>
          <LocaleSwitcher />
          <form
            action={async () => {
              'use server';
              await logoutAction();
            }}
          >
            <button
              type="submit"
              className="btn-ghost btn-sm"
              title={t('common.logout')}
              data-testid="logout-button"
            >
              <LogOut className="h-4 w-4" aria-hidden />
              <span className="sr-only">{t('common.logout')}</span>
            </button>
          </form>
        </header>
        <AppNavMobile />
        <main id="main-content" className="flex-1 p-4 sm:p-6">
          {children}
        </main>
      </div>
    </div>
  );
}
