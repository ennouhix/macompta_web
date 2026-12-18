import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { getCurrentTenant } from '@/lib/authz';
import { can } from '@/lib/rbac';
import { listVatReports } from '@/lib/services/vat';
import { getCompany } from '@/lib/services/companies';
import { generateVatReportAction } from '@/app/actions/vat';
import { ActionForm } from '@/components/action-form';
import { PageHeader, Card, CardContent, CardHeader, CardTitle, EmptyState, Badge } from '@/components/ui';
import { formatCents } from '@/lib/money';
import { todayInCasablanca } from '@/lib/dates';

export const dynamic = 'force-dynamic';

export default async function VatPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('vat');
  const te = await getTranslations('enums');
  const tenant = await getCurrentTenant();
  const writable = can(tenant.role, 'tax.write');
  const [reports, company] = await Promise.all([
    listVatReports(tenant.companyId),
    getCompany(tenant.companyId),
  ]);
  const today = todayInCasablanca();
  const currentYear = Number(today.slice(0, 4));
  const currentMonth = Number(today.slice(5, 7));
  const years = [currentYear, currentYear - 1, currentYear - 2];
  const dtLocale = locale === 'ar' ? 'ar-MA-u-nu-latn' : locale === 'en' ? 'en-GB' : 'fr-FR';
  const months = Array.from({ length: 12 }, (_, i) => i + 1);

  return (
    <div>
      <PageHeader title={t('title')} subtitle={t('subtitle')} />

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-1">
          <CardHeader>
            <CardTitle>{t('generate')}</CardTitle>
          </CardHeader>
          <CardContent>
            {writable ? (
              <ActionForm
                action={generateVatReportAction}
                submitLabel="vat.generate"
                data-testid="vat-form"
                redirectToIdPrefix={`/${locale}/vat`}
              >
                <input type="hidden" name="locale" value={locale} />
                <div className="space-y-3">
                  <div>
                    <label className="label" htmlFor="vat-period-type">
                      {t('periodType')}
                    </label>
                    <select id="vat-period-type" name="periodType" className="select" defaultValue="MONTHLY">
                      <option value="MONTHLY">{t('monthly')}</option>
                      <option value="QUARTERLY">{t('quarterly')}</option>
                    </select>
                  </div>
                  <div>
                    <label className="label" htmlFor="vat-year">
                      {t('year')}
                    </label>
                    <select id="vat-year" name="year" className="select" defaultValue={currentYear}>
                      {years.map((y) => (
                        <option key={y} value={y}>
                          {y}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="label" htmlFor="vat-period">
                      {t('period')}
                    </label>
                    <select id="vat-period" name="period" className="select" defaultValue={currentMonth}>
                      {months.map((m) => (
                        <option key={m} value={m}>
                          {m} {m >= 1 && m <= 4 ? `(T${m})` : ''}
                        </option>
                      ))}
                    </select>
                    <p className="mt-1 text-xs text-muted-foreground">{t('periodHint')}</p>
                  </div>
                  <div>
                    <label className="label" htmlFor="vat-regime">
                      {t('regime')}
                    </label>
                    <select id="vat-regime" name="regime" className="select" defaultValue={company.vatRegime}>
                      <option value="DEBITS">{t('debits')}</option>
                      <option value="ENCAISSEMENTS">{t('encaissements')}</option>
                    </select>
                  </div>
                  <p className="text-xs text-muted-foreground">{t('internalNote')}</p>
                </div>
              </ActionForm>
            ) : (
              <p className="text-sm text-muted-foreground">{t('noReportSelected')}</p>
            )}
            <div className="mt-4 rounded-md bg-muted/40 p-3 text-xs text-muted-foreground">
              <p>{t('debitsNote')}</p>
              <p className="mt-1">{t('encaissementsNote')}</p>
            </div>
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>{t('history')}</CardTitle>
          </CardHeader>
          <CardContent>
            {reports.length === 0 ? (
              <EmptyState title={t('noData')} hint={t('savedReports')} />
            ) : (
              <div className="overflow-x-auto">
                <table className="table" data-testid="vat-reports-table">
                  <thead>
                    <tr>
                      <th>{t('periodLabel')}</th>
                      <th>{t('periodType')}</th>
                      <th>{t('regime')}</th>
                      <th>{t('generatedAt')}</th>
                      <th className="text-end">{t('vatDue')}</th>
                      <th className="text-end">{t('vatCredit')}</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {reports.map((r) => (
                      <tr key={r.id}>
                        <td className="font-medium">{r.periodLabel}</td>
                        <td>
                          <Badge tone="neutral">{te(`vatPeriodType.${r.periodType}` as never)}</Badge>
                        </td>
                        <td className="text-xs">{te(`vatRegime.${r.regime}` as never)}</td>
                        <td className="text-xs">
                          {new Intl.DateTimeFormat(dtLocale, {
                            dateStyle: 'short',
                            timeStyle: 'short',
                            timeZone: 'Africa/Casablanca',
                          }).format(r.generatedAt)}
                        </td>
                        <td className="text-end tabular-nums">{formatCents(r.vatDueCents, locale)}</td>
                        <td className="text-end tabular-nums">{formatCents(r.vatCreditCents, locale)}</td>
                        <td>
                          <Link href={`/vat/${r.id}`} className="btn-outline btn-sm">
                            {t('open')}
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
