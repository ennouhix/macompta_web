import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { getCurrentTenant } from '@/lib/authz';
import { getVatReport } from '@/lib/services/vat';
import { formatCents } from '@/lib/money';
import { AppError } from '@/lib/errors';
import { PageHeader, Card, CardContent, CardHeader, CardTitle, Badge, EmptyState } from '@/components/ui';
import { FileDown, FileSpreadsheet, FileText } from 'lucide-react';

export const dynamic = 'force-dynamic';

export default async function VatReportDetailPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('vat');
  const tc = await getTranslations('common');
  const te = await getTranslations('enums');
  const tenant = await getCurrentTenant();
  let report;
  try {
    report = await getVatReport(tenant.companyId, id);
  } catch (e) {
    if (e instanceof AppError) notFound();
    throw e;
  }
  const snap = report.snapshot;
  const totals = snap.totals;
  const dtLocale = locale === 'ar' ? 'ar-MA-u-nu-latn' : locale === 'en' ? 'en-GB' : 'fr-FR';

  const linesBlock = (title: string, lines: typeof snap.invoiced, baseTotal: number, taxTotal: number) => (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent className="overflow-x-auto">
        {lines.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('noData')}</p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>{t('rate')}</th>
                <th>{t('rubrique')}</th>
                <th className="text-end">{t('baseHt')}</th>
                <th className="text-end">{t('amount')}</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l, idx) => (
                <tr key={idx}>
                  <td>
                    <p className="font-medium">{l.taxName}</p>
                    <p className="text-xs text-muted-foreground">
                      {te(`taxCategory.${l.category}` as never)}
                    </p>
                  </td>
                  <td className="text-xs">{l.rubriqueCode || '—'}</td>
                  <td className="text-end tabular-nums">{formatCents(l.baseHtCents, locale)}</td>
                  <td className="text-end tabular-nums">{formatCents(l.taxCents, locale)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="font-semibold">
                <td colSpan={2}>{tc('total')}</td>
                <td className="text-end tabular-nums">{formatCents(baseTotal, locale)}</td>
                <td className="text-end tabular-nums">{formatCents(taxTotal, locale)}</td>
              </tr>
            </tfoot>
          </table>
        )}
      </CardContent>
    </Card>
  );

  return (
    <div>
      <PageHeader
        title={`${t('title')} — ${snap.periodLabel}`}
        subtitle={`${snap.periodStart} → ${snap.periodEnd}`}
        actions={
          <Link href="/vat" className="btn-outline btn-sm">
            {tc('back')}
          </Link>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Badge tone="blue">{te(`vatPeriodType.${snap.periodType}` as never)}</Badge>
        <Badge tone="neutral">{te(`vatRegime.${snap.regime}` as never)}</Badge>
        <span className="text-xs text-muted-foreground">
          {t('generatedAt')} :{' '}
          {new Intl.DateTimeFormat(dtLocale, {
            dateStyle: 'short',
            timeStyle: 'short',
            timeZone: 'Africa/Casablanca',
          }).format(new Date(snap.generatedAt))}
        </span>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2" data-testid="vat-export-links">
        <a
          href={`/api/exports/vat/${report.id}?format=pdf&lang=fr`}
          target="_blank"
          rel="noreferrer"
          className="btn-outline btn-sm"
        >
          <FileText className="h-4 w-4" aria-hidden /> {t('pdf')}
        </a>
        <a
          href={`/api/exports/vat/${report.id}?format=pdf&lang=ar`}
          target="_blank"
          rel="noreferrer"
          className="btn-outline btn-sm"
        >
          <FileText className="h-4 w-4" aria-hidden /> AR
        </a>
        <a href={`/api/exports/vat/${report.id}?format=csv`} className="btn-outline btn-sm">
          <FileDown className="h-4 w-4" aria-hidden /> {t('csv')}
        </a>
        <a href={`/api/exports/vat/${report.id}?format=xlsx`} className="btn-outline btn-sm">
          <FileSpreadsheet className="h-4 w-4" aria-hidden /> {t('xlsx')}
        </a>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" data-testid="vat-report">
        <div className="card p-4">
          <p className="text-xs uppercase text-muted-foreground">{t('invoiced')}</p>
          <p className="mt-1 text-lg font-bold tabular-nums">
            {formatCents(totals.invoicedTaxCents, locale)}
          </p>
          <p className="text-xs text-muted-foreground">
            {t('baseHt')} : {formatCents(totals.invoicedBaseCents, locale)}
          </p>
        </div>
        <div className="card p-4">
          <p className="text-xs uppercase text-muted-foreground">{t('deductible')}</p>
          <p className="mt-1 text-lg font-bold tabular-nums">
            {formatCents(totals.deductibleTaxCents, locale)}
          </p>
          <p className="text-xs text-muted-foreground">
            {t('deductibleAssets')} : {formatCents(totals.deductibleAssetsTaxCents, locale)}
          </p>
        </div>
        <div className="card p-4">
          <p className="text-xs uppercase text-muted-foreground">{t('vatDue')}</p>
          <p className="mt-1 text-lg font-bold tabular-nums text-destructive">
            {formatCents(totals.vatDueCents, locale)}
          </p>
        </div>
        <div className="card p-4">
          <p className="text-xs uppercase text-muted-foreground">{t('vatCredit')}</p>
          <p className="mt-1 text-lg font-bold tabular-nums text-success">
            {formatCents(totals.vatCreditCents, locale)}
          </p>
        </div>
      </div>

      <div className="mt-6 space-y-6">
        {linesBlock(t('invoiced'), snap.invoiced, totals.invoicedBaseCents, totals.invoicedTaxCents)}
        {linesBlock(
          t('deductibleAssets'),
          snap.deductibleAssets,
          totals.deductibleAssetsBaseCents,
          totals.deductibleAssetsTaxCents,
        )}
        {linesBlock(
          t('deductibleCharges'),
          snap.deductibleCharges,
          totals.deductibleChargesBaseCents,
          totals.deductibleChargesTaxCents,
        )}
      </div>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle>{t('detail')}</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          {snap.details.length === 0 ? (
            <EmptyState title={t('noData')} />
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>{t('date')}</th>
                  <th>{t('source')}</th>
                  <th>{t('partner')}</th>
                  <th>{t('document')}</th>
                  <th>{t('rubrique')}</th>
                  <th className="text-end">{t('baseHt')}</th>
                  <th className="text-end">{t('amount')}</th>
                  <th>{t('sign')}</th>
                </tr>
              </thead>
              <tbody>
                {snap.details.map((d, idx) => (
                  <tr key={idx}>
                    <td className="whitespace-nowrap text-xs">{d.date}</td>
                    <td className="text-xs">
                      {d.sourceType === 'INVOICE'
                        ? t('invoice')
                        : d.sourceType === 'CREDIT_NOTE'
                          ? t('creditNote')
                          : d.sourceType === 'PURCHASE_INVOICE'
                            ? t('purchaseInvoice')
                            : t('payment')}
                    </td>
                    <td>{d.partnerName}</td>
                    <td>
                      {d.documentId ? (
                        <Link href={`/documents/${d.documentId}`} className="text-primary hover:underline">
                          {d.documentNumber ?? d.label}
                        </Link>
                      ) : (
                        d.label
                      )}
                    </td>
                    <td className="text-xs">{d.rubriqueCode || d.taxName}</td>
                    <td className="text-end tabular-nums">{formatCents(d.baseHtCents * d.sign, locale)}</td>
                    <td className="text-end tabular-nums">{formatCents(d.taxCents * d.sign, locale)}</td>
                    <td>{d.sign > 0 ? '+' : '−'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>

      <Card className="mt-6">
        <CardContent>
          <p className="text-xs text-muted-foreground">{t('internalNote')}</p>
          <p className="mt-2 text-xs">
            {snap.regime === 'DEBITS' ? t('debitsNote') : t('encaissementsNote')}
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
