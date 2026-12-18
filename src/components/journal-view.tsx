import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { getCurrentTenant } from '@/lib/authz';
import { getPurchaseJournal, getSalesJournal } from '@/lib/services/vat';
import { formatCents } from '@/lib/money';
import { formatDateOnly, monthBounds, parseDateOnly, todayDateOnly } from '@/lib/dates';
import { PageHeader, Card, CardContent, EmptyState } from '@/components/ui';
import { sp, type SearchParams } from '@/lib/search-params';
import { FileDown, FileSpreadsheet, FileText } from 'lucide-react';

export async function JournalView({
  kind,
  locale,
  qs,
}: {
  kind: 'sales' | 'purchases';
  locale: string;
  qs: SearchParams;
}) {
  setRequestLocale(locale);
  const t = await getTranslations('reports');
  const tc = await getTranslations('common');
  const te = await getTranslations('enums');
  const tenant = await getCurrentTenant();
  const today = todayDateOnly();
  const fallbackFrom = monthBounds(today.getUTCFullYear(), 1).start;
  const fromRaw = sp(qs.from);
  const toRaw = sp(qs.to);
  let from = fallbackFrom;
  let to = today;
  try {
    if (/^\d{4}-\d{2}-\d{2}$/.test(fromRaw)) from = parseDateOnly(fromRaw);
  } catch {
    from = fallbackFrom;
  }
  try {
    if (/^\d{4}-\d{2}-\d{2}$/.test(toRaw)) to = parseDateOnly(toRaw);
  } catch {
    to = today;
  }
  if (from.getTime() > to.getTime()) {
    const tmp = from;
    from = to;
    to = tmp;
  }
  const journal =
    kind === 'sales'
      ? await getSalesJournal(tenant.companyId, from, to)
      : await getPurchaseJournal(tenant.companyId, from, to);
  const exportBase = `/api/exports/journal?kind=${kind}&from=${formatDateOnly(from)}&to=${formatDateOnly(to)}`;

  return (
    <div>
      <PageHeader
        title={kind === 'sales' ? t('salesTitle') : t('purchasesTitle')}
        subtitle={kind === 'sales' ? t('salesSubtitle') : t('purchasesSubtitle')}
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
            <label className="label text-xs" htmlFor="j-from">
              {tc('from')}
            </label>
            <input
              id="j-from"
              name="from"
              type="date"
              className="input w-44"
              defaultValue={formatDateOnly(from)}
            />
          </div>
          <div>
            <label className="label text-xs" htmlFor="j-to">
              {tc('to')}
            </label>
            <input id="j-to" name="to" type="date" className="input w-44" defaultValue={formatDateOnly(to)} />
          </div>
          <button type="submit" className="btn-secondary btn-md">
            {t('generate')}
          </button>
          <Link href={kind === 'sales' ? '/sales-journal' : '/purchase-journal'} className="btn-ghost btn-md">
            {tc('reset')}
          </Link>
        </form>
      </Card>

      {journal.rows.length === 0 ? (
        <EmptyState title={t('noRows')} />
      ) : (
        <Card className="overflow-x-auto">
          <CardContent className="p-0">
            <table className="table" data-testid="journal-table">
              <thead>
                <tr>
                  <th>{tc('date')}</th>
                  <th>{tc('reference')}</th>
                  <th>{t('colType')}</th>
                  <th>{t('customer')}</th>
                  <th>ICE</th>
                  <th className="text-end">{tc('totalHt')}</th>
                  <th className="text-end">{tc('totalVat')}</th>
                  <th className="text-end">{tc('totalTtc')}</th>
                  <th>{t('colSign')}</th>
                </tr>
              </thead>
              <tbody>
                {journal.rows.map((r) => (
                  <tr key={r.id}>
                    <td className="whitespace-nowrap text-xs">{r.date}</td>
                    <td>
                      <Link href={`/documents/${r.id}`} className="font-medium text-primary hover:underline">
                        {r.number ?? '—'}
                      </Link>
                    </td>
                    <td className="text-xs">{te(`docType.${r.type}` as never)}</td>
                    <td>{r.partnerName}</td>
                    <td className="text-xs" dir="ltr">
                      {r.partnerIce ?? '—'}
                    </td>
                    <td className="text-end tabular-nums">{formatCents(r.totalHtCents * r.sign, locale)}</td>
                    <td className="text-end tabular-nums">{formatCents(r.totalVatCents * r.sign, locale)}</td>
                    <td className="text-end tabular-nums">{formatCents(r.totalTtcCents * r.sign, locale)}</td>
                    <td className="text-xs">{r.sign > 0 ? t('invoiceSign') : t('creditNoteSign')}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 font-bold">
                  <td colSpan={5}>{t('totalsNet')}</td>
                  <td className="text-end tabular-nums">
                    {formatCents(journal.totals.totalHtCents, locale)}
                  </td>
                  <td className="text-end tabular-nums">
                    {formatCents(journal.totals.totalVatCents, locale)}
                  </td>
                  <td className="text-end tabular-nums">
                    {formatCents(journal.totals.totalTtcCents, locale)}
                  </td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
