import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { getCurrentTenant } from '@/lib/authz';
import { getDashboardData } from '@/lib/services/dashboard';
import { formatCents } from '@/lib/money';
import { formatDisplayDate, todayInCasablanca } from '@/lib/dates';
import {
  PageHeader,
  StatCard,
  Card,
  CardHeader,
  CardTitle,
  CardContent,
  Badge,
  EmptyState,
} from '@/components/ui';
import { AlertTriangle, ArrowRight, CheckCircle2, FilePlus2, UserPlus, Wallet, Receipt } from 'lucide-react';

export const dynamic = 'force-dynamic';

export default async function DashboardPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ month?: string }>;
}) {
  const { locale } = await params;
  await searchParams;
  setRequestLocale(locale);
  const t = await getTranslations('dashboard');
  const tc = await getTranslations('common');
  const te = await getTranslations('enums');
  const td = await getTranslations('documents');
  const tenant = await getCurrentTenant();
  const data = await getDashboardData(tenant.companyId);
  const dtLocale = locale === 'ar' ? 'ar-MA-u-nu-latn' : locale === 'en' ? 'en-GB' : 'fr-FR';
  const today = todayInCasablanca();
  const monthLabel = new Intl.DateTimeFormat(dtLocale, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(data.year, data.month - 1, 15)));
  const maxSeries = Math.max(1, ...data.series.map((s) => Math.abs(s.revenueHtCents)));
  const alerts = data.alerts;

  const docStatusTone = (status: string): 'neutral' | 'blue' | 'green' | 'red' | 'amber' => {
    if (status === 'PAID') return 'green';
    if (status === 'CANCELLED') return 'red';
    if (status === 'PARTIALLY_PAID') return 'amber';
    if (status === 'VALIDATED') return 'blue';
    return 'neutral';
  };

  return (
    <div>
      <PageHeader
        title={t('title')}
        subtitle={t('subtitle', { month: monthLabel })}
        actions={
          <>
            <Link
              href="/documents/new?type=INVOICE"
              className="btn-primary btn-sm"
              data-testid="quick-new-invoice"
            >
              <FilePlus2 className="h-4 w-4" aria-hidden /> {t('newInvoice')}
            </Link>
            <Link href="/payments/new" className="btn-outline btn-sm">
              <Wallet className="h-4 w-4" aria-hidden /> {t('recordPayment')}
            </Link>
            <Link href="/partners/new" className="btn-outline btn-sm">
              <UserPlus className="h-4 w-4" aria-hidden /> {t('newPartner')}
            </Link>
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label={t('yearRevenue', { year: data.year })}
          value={formatCents(data.yearRevenueHtCents, locale)}
          hint={t('basedOnRegime', { regime: te(`vatRegime.${data.vat.regime}` as never) })}
        />
        <StatCard label={t('monthRevenue')} value={formatCents(data.monthRevenueHtCents, locale)} />
        <StatCard
          label={t('monthPayments')}
          value={formatCents(data.monthPaymentsCents, locale)}
          tone="success"
        />
        <StatCard
          label={t('receivables')}
          value={formatCents(data.receivablesCents, locale)}
          tone={data.receivablesCents > 0 ? 'warning' : 'default'}
        />
        <StatCard
          label={t('overdue')}
          value={formatCents(data.overdueCents, locale)}
          hint={t('invoiceCount', { count: data.overdueCount })}
          tone={data.overdueCents > 0 ? 'danger' : 'default'}
        />
        <StatCard label={t('dueNext30')} value={formatCents(data.dueNext30Cents, locale)} />
        <StatCard
          label={t('vatEstimated', {})}
          value={formatCents(data.vat.invoicedTaxCents - data.vat.deductibleTaxCents, locale)}
          hint={
            data.vat.vatDueCents > 0
              ? `${t('vatDue')} : ${formatCents(data.vat.vatDueCents, locale)}`
              : `${t('vatCredit')} : ${formatCents(data.vat.vatCreditCents, locale)}`
          }
        />
        <StatCard
          label={t('unpaidInstruments')}
          value={formatCents(data.unpaidInstrumentsCents, locale)}
          hint={t('unpaidCount', { count: data.unpaidInstrumentsCount })}
          tone={data.alerts.unpaidInstrumentsCount > 0 ? 'danger' : 'default'}
        />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>{t('revenue6m')}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex h-48 items-end gap-3" role="img" aria-label={t('revenue6m')}>
              {data.series.map((s) => {
                const pct = Math.round((Math.abs(s.revenueHtCents) / maxSeries) * 100);
                return (
                  <div key={s.month} className="flex flex-1 flex-col items-center justify-end gap-1">
                    <span className="text-[10px] text-muted-foreground">
                      {formatCents(s.revenueHtCents, locale).replace(/\s?MAD/, '')}
                    </span>
                    <div
                      className={`w-full max-w-14 rounded-t ${s.revenueHtCents < 0 ? 'bg-destructive/70' : 'bg-primary/80'}`}
                      style={{ height: `${Math.max(4, pct)}%` }}
                    />
                    <span className="text-[10px] text-muted-foreground">
                      {s.month.slice(5)}/{s.month.slice(2, 4)}
                    </span>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t('complianceAlerts')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {data.totalComplianceAlerts === 0 ? (
              <p className="flex items-center gap-2 text-success">
                <CheckCircle2 className="h-4 w-4" aria-hidden /> {t('allGood')}
              </p>
            ) : (
              <ul className="space-y-2">
                {alerts.partnersMissingIce > 0 ? (
                  <li className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
                    <Link href="/partners?iceMissing=1" className="hover:underline">
                      {t('partnersMissingIce')} : <strong>{alerts.partnersMissingIce}</strong>
                    </Link>
                  </li>
                ) : null}
                {alerts.invoicesMissingIce > 0 ? (
                  <li className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
                    <span>
                      {t('invoicesMissingIce')} : <strong>{alerts.invoicesMissingIce}</strong>
                    </span>
                  </li>
                ) : null}
                {alerts.overdueCount > 0 ? (
                  <li className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden />
                    <Link href="/aged" className="hover:underline">
                      {t('overdue')} : <strong>{alerts.overdueCount}</strong> —{' '}
                      {formatCents(alerts.overdueCents, locale)}
                    </Link>
                  </li>
                ) : null}
                {!alerts.vatCoherenceOk ? (
                  <li className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden />
                    <Link href="/accounting?tab=coherence" className="hover:underline">
                      {t('vatCoherenceGap')}
                    </Link>
                  </li>
                ) : (
                  <li className="flex items-start gap-2 text-muted-foreground">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden />
                    {t('vatCoherenceOk')}
                  </li>
                )}
                {alerts.unpaidInstrumentsCount > 0 ? (
                  <li className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden />
                    <Link href="/instruments?status=UNPAID" className="hover:underline">
                      {t('unpaidInstruments')} : <strong>{alerts.unpaidInstrumentsCount}</strong> —{' '}
                      {formatCents(alerts.unpaidInstrumentsCents, locale)}
                    </Link>
                  </li>
                ) : null}
                {alerts.rejectedEInvoice > 0 ? (
                  <li className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden />
                    <Link href="/einvoice" className="hover:underline">
                      {t('rejectedEInvoice')} : <strong>{alerts.rejectedEInvoice}</strong>
                    </Link>
                  </li>
                ) : null}
              </ul>
            )}
            <div className="mt-4 border-t pt-3">
              <Link
                href="/vat"
                className="flex items-center justify-between text-sm font-medium text-primary hover:underline"
              >
                <span className="flex items-center gap-1.5">
                  <Receipt className="h-4 w-4" aria-hidden /> {t('vatReportLink')}
                </span>
                <ArrowRight className="h-4 w-4 rtl:rotate-180" aria-hidden />
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle>{t('recentDocuments')}</CardTitle>
            <Link href="/documents" className="text-xs text-primary hover:underline">
              {t('viewAll')}
            </Link>
          </CardHeader>
          <CardContent>
            {data.recentDocs.length === 0 ? (
              <EmptyState title={td('empty')} hint={td('emptyHint')} />
            ) : (
              <div className="overflow-x-auto">
                <table className="table">
                  <tbody>
                    {data.recentDocs.map((d) => (
                      <tr key={d.id}>
                        <td>
                          <Link
                            href={`/documents/${d.id}`}
                            className="font-medium text-primary hover:underline"
                          >
                            {d.number ?? td('new')}
                          </Link>
                          <p className="text-xs text-muted-foreground">{d.partnerName}</p>
                        </td>
                        <td className="text-xs">{te(`docType.${d.type}` as never)}</td>
                        <td>
                          <Badge tone={docStatusTone(d.status)}>{te(`docStatus.${d.status}` as never)}</Badge>
                        </td>
                        <td className="text-end tabular-nums">{formatCents(d.totalTtcCents, locale)}</td>
                        <td className="text-xs text-muted-foreground">
                          {formatDisplayDate(d.issueDate, dtLocale)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle>{t('recentPayments')}</CardTitle>
            <Link href="/payments" className="text-xs text-primary hover:underline">
              {t('viewAll')}
            </Link>
          </CardHeader>
          <CardContent>
            {data.recentPayments.length === 0 ? (
              <EmptyState title={tc('noData')} />
            ) : (
              <div className="overflow-x-auto">
                <table className="table">
                  <tbody>
                    {data.recentPayments.map((p) => (
                      <tr key={p.id}>
                        <td>
                          <p className="font-medium">{p.partnerName}</p>
                          <p className="text-xs text-muted-foreground">
                            {te(`paymentMethod.${p.method}` as never)} {p.reference ? `· ${p.reference}` : ''}
                          </p>
                        </td>
                        <td className="text-xs">{te(`paymentDirection.${p.direction}` as never)}</td>
                        <td className="text-end tabular-nums">{formatCents(p.amountCents, locale)}</td>
                        <td className="text-xs text-muted-foreground">
                          {formatDisplayDate(p.date, dtLocale)}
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
      <p className="mt-6 text-xs text-muted-foreground">{today}</p>
    </div>
  );
}
