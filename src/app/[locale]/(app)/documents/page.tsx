import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { getCurrentTenant } from '@/lib/authz';
import { can } from '@/lib/rbac';
import { listDocuments } from '@/lib/services/documents';
import { PageHeader, Card, EmptyState, Badge, Pagination } from '@/components/ui';
import { statusTone } from '@/components/status-tone';
import { formatCents } from '@/lib/money';
import { formatDisplayDate } from '@/lib/dates';
import { sp, spInt, type SearchParams } from '@/lib/search-params';
import { FilePlus2 } from 'lucide-react';

export const dynamic = 'force-dynamic';

const TYPES = ['', 'QUOTE', 'INVOICE', 'CREDIT_NOTE', 'PURCHASE_ORDER', 'PURCHASE_INVOICE'] as const;
const STATUSES = ['', 'DRAFT', 'VALIDATED', 'PARTIALLY_PAID', 'PAID', 'CANCELLED'] as const;

export default async function DocumentsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { locale } = await params;
  const qs = await searchParams;
  setRequestLocale(locale);
  const t = await getTranslations('documents');
  const tc = await getTranslations('common');
  const te = await getTranslations('enums');
  const tenant = await getCurrentTenant();
  const writable = can(tenant.role, 'documents.write');

  const typeRaw = sp(qs.type);
  const statusRaw = sp(qs.status);
  const type = (TYPES as readonly string[]).includes(typeRaw) ? typeRaw : '';
  const status = (STATUSES as readonly string[]).includes(statusRaw) ? statusRaw : '';
  const search = sp(qs.search);
  const page = spInt(qs.page, 1);
  const data = await listDocuments(tenant.companyId, {
    type: type as never,
    status: status as never,
    search,
    page,
  });
  const dtLocale = locale === 'ar' ? 'ar-MA-u-nu-latn' : locale === 'en' ? 'en-GB' : 'fr-FR';

  const makeHref = (p: number) => {
    const q = new URLSearchParams();
    if (search) q.set('search', search);
    if (type) q.set('type', type);
    if (status) q.set('status', status);
    q.set('page', String(p));
    return `/${locale}/documents?${q.toString()}`;
  };

  return (
    <div>
      <PageHeader
        title={t('title')}
        subtitle={t('subtitle')}
        actions={
          writable ? (
            <Link href="/documents/new" className="btn-primary btn-sm" data-testid="new-document">
              <FilePlus2 className="h-4 w-4" aria-hidden /> {t('new')}
            </Link>
          ) : null
        }
      />

      <Card className="mb-4 p-3">
        <form method="get" className="flex flex-wrap items-end gap-3">
          <div className="min-w-48 flex-1">
            <label className="label text-xs" htmlFor="d-search">
              {tc('search')}
            </label>
            <input
              id="d-search"
              name="search"
              type="search"
              defaultValue={search}
              className="input"
              placeholder={t('searchPlaceholder')}
            />
          </div>
          <div>
            <label className="label text-xs" htmlFor="d-type">
              {tc('type')}
            </label>
            <select id="d-type" name="type" defaultValue={type} className="select w-44">
              <option value="">{t('allTypes')}</option>
              {TYPES.filter(Boolean).map((ty) => (
                <option key={ty} value={ty}>
                  {te(`docType.${ty}` as never)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label text-xs" htmlFor="d-status">
              {tc('status')}
            </label>
            <select id="d-status" name="status" defaultValue={status} className="select w-40">
              <option value="">{t('allStatuses')}</option>
              {STATUSES.filter(Boolean).map((st) => (
                <option key={st} value={st}>
                  {te(`docStatus.${st}` as never)}
                </option>
              ))}
            </select>
          </div>
          <button type="submit" className="btn-secondary btn-md">
            {tc('filter')}
          </button>
          {search || type || status ? (
            <Link href="/documents" className="btn-ghost btn-md">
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
              <Link href="/documents/new" className="btn-primary btn-sm">
                {t('new')}
              </Link>
            ) : undefined
          }
        />
      ) : (
        <Card className="overflow-x-auto">
          <table className="table" data-testid="documents-table">
            <thead>
              <tr>
                <th>{t('number')}</th>
                <th>{tc('type')}</th>
                <th>{t('partner')}</th>
                <th>{t('issueDate')}</th>
                <th>{t('dueDate')}</th>
                <th className="text-end">{tc('totalTtc')}</th>
                <th className="text-end">{t('balanceDue')}</th>
                <th>{tc('status')}</th>
                <th>{tc('actions')}</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((d) => (
                <tr key={d.id}>
                  <td>
                    <Link href={`/documents/${d.id}`} className="font-medium text-primary hover:underline">
                      {d.number ?? t('newTitle')}
                    </Link>
                  </td>
                  <td>{te(`docType.${d.type}` as never)}</td>
                  <td>
                    <p>{d.partnerName}</p>
                    {!d.partnerIce && d.type === 'INVOICE' ? (
                      <Badge tone="amber">{tc('no')} ICE</Badge>
                    ) : null}
                  </td>
                  <td className="text-xs">{formatDisplayDate(d.issueDate, dtLocale)}</td>
                  <td className="text-xs">{d.dueDate ? formatDisplayDate(d.dueDate, dtLocale) : '—'}</td>
                  <td className="text-end tabular-nums">{formatCents(d.totalTtcCents, locale)}</td>
                  <td className="text-end tabular-nums">{formatCents(d.balanceDueCents, locale)}</td>
                  <td>
                    <Badge tone={statusTone(d.status)}>{te(`docStatus.${d.status}` as never)}</Badge>
                  </td>
                  <td>
                    <Link href={`/documents/${d.id}`} className="btn-outline btn-sm">
                      {tc('view')}
                    </Link>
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
