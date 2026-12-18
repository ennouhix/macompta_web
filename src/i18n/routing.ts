import { defineRouting } from 'next-intl/routing';

export const locales = ['fr', 'ar', 'en'] as const;
export type AppLocale = (typeof locales)[number];
export const defaultLocale: AppLocale = 'fr';

export const routing = defineRouting({
  locales,
  defaultLocale,
  localePrefix: 'always',
});
