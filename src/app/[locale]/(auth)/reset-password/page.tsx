import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { ActionForm } from '@/components/action-form';
import { Field } from '@/components/ui';
import { resetPasswordAction } from '@/app/actions/auth';

export default async function ResetPasswordPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ token?: string }>;
}) {
  const { locale } = await params;
  const { token } = await searchParams;
  setRequestLocale(locale);
  const t = await getTranslations('auth');
  if (!token) {
    return (
      <div>
        <h1 className="text-xl font-bold">{t('resetTitle')}</h1>
        <p className="alert-error mt-4">{t('invalidToken')}</p>
        <p className="mt-4 text-center text-sm">
          <Link href="/login" className="text-primary hover:underline">
            {t('backToLogin')}
          </Link>
        </p>
      </div>
    );
  }
  return (
    <div>
      <h1 className="text-xl font-bold">{t('resetTitle')}</h1>
      <p className="mb-5 mt-1 text-sm text-muted-foreground">{t('resetSubtitle')}</p>
      <ActionForm
        action={resetPasswordAction}
        submitLabel="auth.resetSubmit"
        successMessage="auth.resetDone"
        fullWidthSubmit
      >
        <input type="hidden" name="token" value={token} />
        <Field label={t('newPassword')} htmlFor="password" hint={t('passwordHint')}>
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
      </ActionForm>
      <p className="mt-4 text-center text-sm">
        <Link href="/login" className="text-primary hover:underline">
          {t('backToLogin')}
        </Link>
      </p>
    </div>
  );
}
