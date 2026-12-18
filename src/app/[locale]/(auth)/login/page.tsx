import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { ActionForm } from '@/components/action-form';
import { Field } from '@/components/ui';
import { loginAction } from '@/app/actions/auth';

export default async function LoginPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('auth');
  const tc = await getTranslations('common');
  return (
    <div>
      <h1 className="text-xl font-bold">{t('loginTitle')}</h1>
      <p className="mb-5 mt-1 text-sm text-muted-foreground">{t('loginSubtitle')}</p>
      <ActionForm
        action={loginAction}
        submitLabel="auth.submitLogin"
        fullWidthSubmit
        data-testid="login-form"
      >
        <input type="hidden" name="locale" value={locale} />
        <div className="space-y-3">
          <Field label={t('email')} htmlFor="email">
            <input id="email" name="email" type="email" autoComplete="email" required className="input" />
          </Field>
          <Field label={t('password')} htmlFor="password">
            <input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              className="input"
            />
          </Field>
        </div>
      </ActionForm>
      <div className="mt-4 flex items-center justify-between text-sm">
        <Link href="/forgot-password" className="text-primary hover:underline">
          {t('forgotPassword')}
        </Link>
        <span className="text-muted-foreground">
          {t('noAccount')}{' '}
          <Link href="/register" className="font-medium text-primary hover:underline">
            {t('register')}
          </Link>
        </span>
      </div>
      <div className="alert-info mt-4 text-xs" data-testid="demo-hint">
        <strong>{t('demoTitle')}</strong>
        <br />
        <span dir="ltr">{t('demoText')}</span>
      </div>
      <p className="mt-3 text-center text-xs text-muted-foreground">{tc('appName')}</p>
    </div>
  );
}
