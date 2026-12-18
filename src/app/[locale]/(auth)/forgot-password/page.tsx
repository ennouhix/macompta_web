import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { ActionForm } from '@/components/action-form';
import { Field } from '@/components/ui';
import { forgotPasswordAction } from '@/app/actions/auth';

export default async function ForgotPasswordPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('auth');
  return (
    <div>
      <h1 className="text-xl font-bold">{t('forgotTitle')}</h1>
      <p className="mb-5 mt-1 text-sm text-muted-foreground">{t('forgotSubtitle')}</p>
      <ActionForm
        action={forgotPasswordAction}
        submitLabel="auth.sendReset"
        successMessage="auth.resetSent"
        fullWidthSubmit
      >
        <input type="hidden" name="locale" value={locale} />
        <Field label={t('email')} htmlFor="email">
          <input id="email" name="email" type="email" autoComplete="email" required className="input" />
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
