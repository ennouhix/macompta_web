import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';

export default async function NotFound() {
  const t = await getTranslations();
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 p-8 text-center">
      <p className="text-6xl font-bold text-primary">404</p>
      <h1 className="text-xl font-semibold">{t('errors.notFound')}</h1>
      <Link href="/dashboard" className="btn-primary btn-md">
        {t('nav.dashboard')}
      </Link>
    </main>
  );
}
