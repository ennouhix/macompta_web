'use client';

import { useLocale, useTranslations } from 'next-intl';
import { usePathname, useRouter } from '@/i18n/navigation';
import { locales } from '@/i18n/routing';

export function LocaleSwitcher() {
  const t = useTranslations('common');
  const locale = useLocale();
  const pathname = usePathname();
  const router = useRouter();
  return (
    <label className="flex items-center gap-1 text-xs text-muted-foreground">
      <span className="sr-only">{t('language')}</span>
      <select
        aria-label={t('language')}
        className="select h-8 w-auto text-xs"
        value={locale}
        onChange={(e) => {
          router.replace(pathname, { locale: e.target.value });
        }}
      >
        {locales.map((l) => (
          <option key={l} value={l}>
            {l === 'fr' ? 'Français' : l === 'ar' ? 'العربية' : 'English'}
          </option>
        ))}
      </select>
    </label>
  );
}
