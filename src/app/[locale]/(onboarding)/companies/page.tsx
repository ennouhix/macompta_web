import { getTranslations, setRequestLocale } from 'next-intl/server';
import { getSessionUser, listUserMemberships } from '@/lib/authz';
import { createCompanyAction } from '@/app/actions/auth';
import { ActionForm } from '@/components/action-form';
import { Card, CardContent, CardHeader, CardTitle, Field, PageHeader, Badge } from '@/components/ui';
import { LEGAL_FORMS } from '@/lib/defaults';
import { redirect } from '@/i18n/navigation';
import { switchCompanyAction } from '@/app/actions/auth';

export default async function CompaniesPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('companies');
  const tc = await getTranslations('common');
  const ts = await getTranslations('settings');
  const te = await getTranslations('enums');
  const user = await getSessionUser();
  if (!user) {
    redirect({ href: '/login', locale });
    return null;
  }
  const memberships = await listUserMemberships(user.id);

  async function selectCompany(formData: FormData) {
    'use server';
    const id = String(formData.get('companyId') ?? '');
    await switchCompanyAction(id);
    redirect({ href: '/dashboard', locale });
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={memberships.length === 0 ? t('noCompanyTitle') : t('title')}
        subtitle={memberships.length === 0 ? t('noCompanySubtitle') : t('subtitle')}
      />

      {memberships.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>{t('myCompanies')}</CardTitle>
          </CardHeader>
          <CardContent className="divide-y">
            {memberships.map((m) => (
              <div
                key={m.companyId}
                className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <p className="font-medium">{m.companyName}</p>
                  <p className="text-xs text-muted-foreground">
                    {t('role')} : {te(`roles.${m.role}` as never)}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {m.isDefault ? <Badge tone="green">{t('current')}</Badge> : null}
                  <form action={selectCompany}>
                    <input type="hidden" name="companyId" value={m.companyId} />
                    <button type="submit" className="btn-outline btn-sm">
                      {m.isDefault ? t('enter') : t('switch')}
                    </button>
                  </form>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{t('new')}</CardTitle>
          <p className="text-xs text-muted-foreground">{t('createSubtitle')}</p>
        </CardHeader>
        <CardContent>
          <ActionForm
            action={createCompanyAction}
            submitLabel="companies.create"
            redirectTo={`/${locale}/dashboard`}
            data-testid="company-create-form"
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label={ts('companyTitle') + ' — ' + tc('name')}
                htmlFor="co-name"
                className="sm:col-span-2"
              >
                <input
                  id="co-name"
                  name="name"
                  required
                  minLength={2}
                  className="input"
                  placeholder="Atlas Négoce SARL"
                />
              </Field>
              <Field label={ts('legalForm')} htmlFor="co-legalForm">
                <select id="co-legalForm" name="legalForm" className="select" defaultValue="SARL">
                  {LEGAL_FORMS.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={ts('capital')} htmlFor="co-capital">
                <input
                  id="co-capital"
                  name="capital"
                  required
                  defaultValue="100000"
                  className="input"
                  inputMode="decimal"
                />
              </Field>
              <Field label={ts('ice')} htmlFor="co-ice">
                <input
                  id="co-ice"
                  name="ice"
                  className="input"
                  inputMode="numeric"
                  placeholder={t('icePlaceholder')}
                />
              </Field>
              <Field label={ts('if')} htmlFor="co-if">
                <input id="co-if" name="ifNumber" className="input" inputMode="numeric" />
              </Field>
              <Field label={ts('rc')} htmlFor="co-rc">
                <input id="co-rc" name="rc" className="input" />
              </Field>
              <Field label={ts('city')} htmlFor="co-city">
                <input id="co-city" name="city" className="input" />
              </Field>
              <Field label={ts('patente')} htmlFor="co-patente">
                <input id="co-patente" name="patente" className="input" />
              </Field>
              <Field label={ts('cnss')} htmlFor="co-cnss">
                <input id="co-cnss" name="cnss" className="input" inputMode="numeric" />
              </Field>
              <Field label={ts('address')} htmlFor="co-address" className="sm:col-span-2">
                <input id="co-address" name="address" className="input" />
              </Field>
              <Field label={ts('phone')} htmlFor="co-phone">
                <input id="co-phone" name="phone" className="input" />
              </Field>
              <Field label={ts('email')} htmlFor="co-email">
                <input id="co-email" name="email" type="email" className="input" />
              </Field>
              <Field label={ts('vatRegime')} htmlFor="co-vatRegime">
                <select id="co-vatRegime" name="vatRegime" className="select" defaultValue="DEBITS">
                  <option value="DEBITS">{te('vatRegime.DEBITS')}</option>
                  <option value="ENCAISSEMENTS">{te('vatRegime.ENCAISSEMENTS')}</option>
                </select>
              </Field>
              <Field label={ts('paymentTermsDays')} htmlFor="co-terms">
                <input
                  id="co-terms"
                  name="paymentTermsDays"
                  type="number"
                  min={0}
                  max={365}
                  defaultValue={30}
                  className="input"
                />
              </Field>
              <input type="hidden" name="latePenaltyRate" value="" />
              <input type="hidden" name="legalMentions" value="" />
              <input type="hidden" name="invoiceFooterNote" value="" />
            </div>
          </ActionForm>
        </CardContent>
      </Card>
    </div>
  );
}
