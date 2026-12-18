import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { getCurrentTenant } from '@/lib/authz';
import { can } from '@/lib/rbac';
import { listPayments } from '@/lib/services/payments';
import { formatCents } from '@/lib/money';
import { formatDisplayDate } from '@/lib/dates';
import { PageHeader, Card, EmptyState, Badge, Pagination } from '@/components/ui';
import { sp, spInt, type SearchParams } from '@/lib/search-params';
import { Plus } from 'lucide-react';

export const dynamic = 'force-dynamic';

const DIRECTIONS = ['', 'INBOUND', 'OUTBOUND'] as const;
const METHODS = ['', 'CASH', 'CHEQUE', 'EFFET', 'VIREMENT', 'CARTE'] as const;

export default async function PaymentsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { locale } = await params;
  const qs = await searchParams;
  setRequestLocale(locale);
  const t = await getTranslations('payments');
  const tc = await getTranslations('common');
  const te = await getTranslations('enums');
  const tenant = await getCurrentTenant();
  const writable = can(tenant.role, 'payments.write');

  const directionRaw = sp(qs.direction);
  const methodRaw = sp(qs.method);
  const direction = (DIRECTIONS as readonly string[]).includes(directionRaw) ? directionRaw : '';
  const method = (METHODS as readonly string[]).includes(methodRaw) ? methodRaw : '';
  const page = spInt(qs.page, 1);
  const data = await listPayments(tenant.companyId, {
    direction: direction as never,
    method,
    page,
  });
  const dtLocale = locale === 'ar' ? 'ar-MA-u-nu-latn' : locale === 'en' ? 'en-GB' : 'fr-FR';

  const makeHref = (p: number) => {
    const q = new URLSearchParams();
    if (direction) q.set('direction', direction);
    if (method) q.set('method', method);
    q.set('page', String(p));
    return `/${locale}/payments?${q.toString()}`;
  };

  return (
    <div>
      <PageHeader
        title={t('title')}
        subtitle={t('subtitle')}
        actions={
          writable ? (
            <Link href="/payments/new" className="btn-primary btn-sm" data-testid="new-payment">
              <Plus className="h-4 w-4" aria-hidden /> {t('new')}
            </Link>
          ) : null
        }
      />

      <Card className="mb-4 p-3">
        <form method="get" className="flex flex-wrap items-end gap-3">
          <div>
            <label className="label text-xs" htmlFor="pay-f-direction">
              {t('direction')}
            </label>
            <select id="pay-f-direction" name="direction" defaultValue={direction} className="select w-48">
              <option value="">{t('allDirections')}</option>
              <option value="INBOUND">{t('inbound')}</option>
              <option value="OUTBOUND">{t('outbound')}</option>
            </select>
          </div>
          <div>
            <label className="label text-xs" htmlFor="pay-f-method">
              {t('method')}
            </label>
            <select id="pay-f-method" name="method" defaultValue={method} className="select w-44">
              <option value="">{t('allMethods')}</option>
              {METHODS.filter(Boolean).map((m) => (
                <option key={m} value={m}>
                  {te(`paymentMethod.${m}` as never)}
                </option>
              ))}
            </select>
          </div>
          <button type="submit" className="btn-secondary btn-md">
            {tc('filter')}
          </button>
          {direction || method ? (
            <Link href="/payments" className="btn-ghost btn-md">
              {tc('reset')}
            </Link>
          ) : null}
        </form>
      </Card>

      {data.items.length === 0 ? (
        <EmptyState
          title={t('empty')}
          hint={t('emptyHint')}
          action={
            writable ? (
              <Link href="/payments/new" className="btn-primary btn-sm">
                {t('new')}
              </Link>
            ) : undefined
          }
        />
      ) : (
        <Card className="overflow-x-auto">
          <table className="table" data-testid="payments-table">
            <thead>
              <tr>
                <th>{t('date')}</th>
                <th>{t('colPartner')}</th>
                <th>{t('colMethod')}</th>
                <th>{t('reference')}</th>
                <th>{t('allocationsSummary')}</th>
                <th className="text-end">{t('amount')}</th>
                <th className="text-end">{t('colAllocated')}</th>
                <th>{tc('status')}</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((p) => (
                <tr key={p.id}>
                  <td className="whitespace-nowrap text-xs">{formatDisplayDate(p.date, dtLocale)}</td>
                  <td>
                    <p className="font-medium">{p.partnerName}</p>
                    <span className="text-xs text-muted-foreground">
                      {te(`paymentDirection.${p.direction}` as never)}
                    </span>
                  </td>
                  <td>
                    <span>{te(`paymentMethod.${p.method}` as never)}</span>
                    {p.instrument ? (
                      <p className="text-xs text-muted-foreground">
                        n° {p.instrument.number} · {te(`instrumentStatus.${p.instrument.status}` as never)}
                      </p>
                    ) : null}
                  </td>
                  <td className="text-xs">{p.reference ?? '—'}</td>
                  <td className="text-xs">
                    {p.allocations.length === 0 ? (
                      <span className="text-muted-foreground">{t('unallocatedShort')}</span>
                    ) : (
                      <ul className="space-y-0.5">
                        {p.allocations.map((a) => (
                          <li key={a.documentId} className="flex items-center justify-between gap-2">
                            <span>{a.documentNumber ?? '—'}</span>
                            <span className="tabular-nums">{formatCents(a.amountCents, locale)}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </td>
                  <td className="text-end tabular-nums font-medium">{formatCents(p.amountCents, locale)}</td>
                  <td className="text-end tabular-nums">
                    {formatCents(p.allocatedCents, locale)}
                    {p.unallocatedCents > 0 ? (
                      <p className="text-xs text-warning">
                        {t('unallocatedShort')} : {formatCents(p.unallocatedCents, locale)}
                      </p>
                    ) : null}
                  </td>
                  <td>
                    <Badge tone={p.status === 'ACTIVE' ? 'green' : 'red'}>
                      {p.status === 'ACTIVE' ? t('active') : t('failed')}
                    </Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
      <Pagination
        page={data.page}
        pageCount={data.pageCount}
        labels={{ prev: tc('prev'), next: tc('next'), page: tc('page'), of: tc('of') }}
        makeHref={makeHref}
      />
    </div>
  );
}
