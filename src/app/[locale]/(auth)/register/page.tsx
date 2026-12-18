import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { ActionForm } from '@/components/action-form';
import { Field } from '@/components/ui';
import { registerAction } from '@/app/actions/auth';

export default async function RegisterPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('auth');
  return (
    <div>
      <h1 className="text-xl font-bold">{t('registerTitle')}</h1>
      <p className="mb-5 mt-1 text-sm text-muted-foreground">{t('registerSubtitle')}</p>
      <ActionForm
        action={registerAction}
        submitLabel="auth.submitRegister"
        fullWidthSubmit
        data-testid="register-form"
      >
        <input type="hidden" name="locale" value={locale} />
        <div className="space-y-3">
          <Field label={t('name')} htmlFor="name">
            <input id="name" name="name" autoComplete="name" required className="input" />
          </Field>
          <Field label={t('email')} htmlFor="email">
            <input id="email" name="email" type="email" autoComplete="email" required className="input" />
          </Field>
          <Field label={t('password')} htmlFor="password" hint={t('passwordHint')}>
            <input
              id="password"
              name="password"
              type="password"
              autoComplete="new-password"
              required
              minLength={10}
              className="input"
            />
          </Field>
        </div>
      </ActionForm>
      <p className="mt-4 text-center text-sm text-muted-foreground">
        {t('haveAccount')}{' '}
        <Link href="/login" className="font-medium text-primary hover:underline">
          {t('login')}
        </Link>
      </p>
    </div>
  );
}
