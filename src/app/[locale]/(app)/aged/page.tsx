import { getTranslations, setRequestLocale } from 'next-intl/server';
import { getCurrentTenant } from '@/lib/authz';
import { computeAgedReceivables } from '@/lib/services/vat';
import { formatCents } from '@/lib/money';
import { formatDateOnly, parseDateOnly, todayDateOnly } from '@/lib/dates';
import { PageHeader, Card, CardContent, EmptyState } from '@/components/ui';
import { sp, type SearchParams } from '@/lib/search-params';
import { FileDown, FileSpreadsheet, FileText } from 'lucide-react';

export const dynamic = 'force-dynamic';

export default async function AgedPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { locale } = await params;
  const qs = await searchParams;
  setRequestLocale(locale);
  const t = await getTranslations('reports');
  const tenant = await getCurrentTenant();
  const today = todayDateOnly();
  const asOfRaw = sp(qs.asOf);
  let asOfDate = today;
  if (/^\d{4}-\d{2}-\d{2}$/.test(asOfRaw)) {
    try {
      asOfDate = parseDateOnly(asOfRaw);
    } catch {
      asOfDate = today;
    }
  }
  const aged = await computeAgedReceivables(tenant.companyId, asOfDate);
  const exportBase = `/api/exports/aged?asOf=${aged.asOf}`;

  return (
    <div>
      <PageHeader
        title={t('agedTitle')}
        subtitle={t('agedSubtitle')}
        actions={
          <>
            <a
              href={`${exportBase}&format=pdf&lang=fr`}
              target="_blank"
              rel="noreferrer"
              className="btn-outline btn-sm"
            >
              <FileText className="h-4 w-4" aria-hidden /> {t('exportPdf')}
            </a>
            <a href={`${exportBase}&format=csv`} className="btn-outline btn-sm">
              <FileDown className="h-4 w-4" aria-hidden /> {t('exportCsv')}
            </a>
            <a href={`${exportBase}&format=xlsx`} className="btn-outline btn-sm">
              <FileSpreadsheet className="h-4 w-4" aria-hidden /> {t('exportXlsx')}
            </a>
          </>
        }
      />

      <Card className="mb-4 p-3">
        <form method="get" className="flex flex-wrap items-end gap-3">
          <div>
            <label className="label text-xs" htmlFor="aged-asof">
              {t('asOf')}
            </label>
            <input
              id="aged-asof"
              name="asOf"
              type="date"
              className="input w-44"
              defaultValue={formatDateOnly(asOfDate)}
            />
          </div>
          <button type="submit" className="btn-secondary btn-md">
            {t('generate')}
          </button>
        </form>
      </Card>

      {aged.rows.length === 0 ? (
        <EmptyState title={t('agedEmpty')} />
      ) : (
        <Card className="overflow-x-auto">
          <CardContent className="p-0">
            <table className="table" data-testid="aged-table">
              <thead>
                <tr>
                  <th>{t('customer')}</th>
                  <th className="text-end">{t('current')}</th>
                  <th className="text-end">{t('d1_30')}</th>
                  <th className="text-end">{t('d31_60')}</th>
                  <th className="text-end">{t('d61_90')}</th>
                  <th className="text-end">{t('over90')}</th>
                  <th className="text-end">{t('total')}</th>
                </tr>
              </thead>
              <tbody>
                {aged.rows.map((r) => (
                  <tr key={r.partnerId}>
                    <td>
                      <p className="font-medium">{r.partnerName}</p>
                      <p className="text-xs text-muted-foreground">
                        {t('invoicesOpen', { count: r.invoices.length })}
                      </p>
                    </td>
                    <td className="text-end tabular-nums">{formatCents(r.currentCents, locale)}</td>
                    <td className="text-end tabular-nums">{formatCents(r.days1to30Cents, locale)}</td>
                    <td className="text-end tabular-nums">{formatCents(r.days31to60Cents, locale)}</td>
                    <td className="text-end tabular-nums">{formatCents(r.days61to90Cents, locale)}</td>
                    <td
                      className={`text-end tabular-nums ${r.over90Cents > 0 ? 'font-semibold text-destructive' : ''}`}
                    >
                      {formatCents(r.over90Cents, locale)}
                    </td>
                    <td className="text-end font-semibold tabular-nums">
                      {formatCents(r.totalCents, locale)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 font-bold">
                  <td>{t('total')}</td>
                  <td className="text-end tabular-nums">{formatCents(aged.totals.currentCents, locale)}</td>
                  <td className="text-end tabular-nums">{formatCents(aged.totals.days1to30Cents, locale)}</td>
                  <td className="text-end tabular-nums">
                    {formatCents(aged.totals.days31to60Cents, locale)}
                  </td>
                  <td className="text-end tabular-nums">
                    {formatCents(aged.totals.days61to90Cents, locale)}
                  </td>
                  <td className="text-end tabular-nums">{formatCents(aged.totals.over90Cents, locale)}</td>
                  <td className="text-end tabular-nums">{formatCents(aged.totals.totalCents, locale)}</td>
                </tr>
              </tfoot>
            </table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
