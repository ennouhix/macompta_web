import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { getCurrentTenant, getCurrentTenantSafe } from '@/lib/authz';
import { listPartners } from '@/lib/services/partners';
import { deletePartnerFormAction } from '@/app/actions/partners';
import { ActionForm } from '@/components/action-form';
import { PageHeader, Badge, EmptyState, Pagination, Card } from '@/components/ui';
import { can } from '@/lib/rbac';
import { sp, spInt, type SearchParams } from '@/lib/search-params';
import { Download, Upload, UserPlus } from 'lucide-react';

export const dynamic = 'force-dynamic';

export default async function PartnersPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { locale } = await params;
  const qs = await searchParams;
  setRequestLocale(locale);
  const t = await getTranslations('partners');
  const tc = await getTranslations('common');
  const tenant = await getCurrentTenant();
  const writable = can(tenant.role, 'partners.write');
  void getCurrentTenantSafe;

  const search = sp(qs.search);
  const typeRaw = sp(qs.type);
  const type = typeRaw === 'CLIENT' || typeRaw === 'SUPPLIER' ? typeRaw : '';
  const iceMissing = sp(qs.iceMissing) === '1';
  const page = spInt(qs.page, 1);
  const data = await listPartners(tenant.companyId, { search, type, iceMissing, page });

  const makeHref = (p: number) => {
    const q = new URLSearchParams();
    if (search) q.set('search', search);
    if (type) q.set('type', type);
    if (iceMissing) q.set('iceMissing', '1');
    q.set('page', String(p));
    return `/${locale}/partners?${q.toString()}`;
  };

  return (
    <div>
      <PageHeader
        title={t('title')}
        subtitle={t('subtitle')}
        actions={
          <>
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href="/api/exports/partners" className="btn-outline btn-sm">
              <Download className="h-4 w-4" aria-hidden /> {t('exportCsv')}
            </a>
            {writable ? (
              <Link href="/partners/import" className="btn-outline btn-sm">
                <Upload className="h-4 w-4" aria-hidden /> {t('importCsv')}
              </Link>
            ) : null}
            {writable ? (
              <Link href="/partners/new" className="btn-primary btn-sm" data-testid="new-partner">
                <UserPlus className="h-4 w-4" aria-hidden /> {t('new')}
              </Link>
            ) : null}
          </>
        }
      />

      <Card className="mb-4 p-3">
        <form method="get" className="flex flex-wrap items-end gap-3">
          <div className="min-w-48 flex-1">
            <label className="label text-xs" htmlFor="p-search">
              {tc('search')}
            </label>
            <input
              id="p-search"
              name="search"
              type="search"
              defaultValue={search}
              className="input"
              placeholder={t('searchPlaceholder')}
            />
          </div>
          <div>
            <label className="label text-xs" htmlFor="p-type">
              {t('type')}
            </label>
            <select id="p-type" name="type" defaultValue={type} className="select w-40">
              <option value="">{t('allTypes')}</option>
              <option value="CLIENT">{t('client')}</option>
              <option value="SUPPLIER">{t('supplier')}</option>
            </select>
          </div>
          <label className="flex items-center gap-2 pb-2 text-sm">
            <input type="checkbox" name="iceMissing" value="1" defaultChecked={iceMissing} />
            <span>{t('iceMissing')}</span>
          </label>
          <button type="submit" className="btn-secondary btn-md">
            {tc('filter')}
          </button>
          {search || type || iceMissing ? (
            <Link href="/partners" className="btn-ghost btn-md">
              {tc('reset')}
            </Link>
          ) : null}
        </form>
      </Card>

      {data.items.length === 0 && !search && !type && !iceMissing ? (
        <EmptyState
          title={t('empty')}
          hint={t('emptyHint')}
          action={
            writable ? (
              <Link href="/partners/new" className="btn-primary btn-sm">
                {t('new')}
              </Link>
            ) : undefined
          }
        />
      ) : data.items.length === 0 ? (
        <EmptyState title={tc('noResults')} />
      ) : (
        <Card className="overflow-x-auto">
          <table className="table" data-testid="partners-table">
            <thead>
              <tr>
                <th>{tc('name')}</th>
                <th>{tc('type')}</th>
                <th>ICE</th>
                <th>{tc('city')}</th>
                <th>{tc('email')}</th>
                <th>{tc('phone')}</th>
                <th>{tc('actions')}</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((p) => (
                <tr key={p.id}>
                  <td>
                    <Link href={`/partners/${p.id}`} className="font-medium text-primary hover:underline">
                      {p.name}
                    </Link>
                    {!p.isActive ? <Badge tone="neutral">{tc('no')}</Badge> : null}
                  </td>
                  <td>{t(p.type === 'CLIENT' ? 'client' : 'supplier')}</td>
                  <td>
                    {p.ice ? <span dir="ltr">{p.ice}</span> : <Badge tone="amber">{t('iceMissing')}</Badge>}
                  </td>
                  <td>{p.city ?? '—'}</td>
                  <td className="text-xs">{p.email ?? '—'}</td>
                  <td className="text-xs" dir="ltr">
                    {p.phone ?? '—'}
                  </td>
                  <td>
                    <div className="flex flex-wrap items-center gap-1">
                      {writable ? (
                        <>
                          <Link href={`/partners/${p.id}`} className="btn-outline btn-sm">
                            {tc('edit')}
                          </Link>
                          <ActionForm
                            action={deletePartnerFormAction}
                            submitLabel="common.delete"
                            submitVariant="ghost"
                            submitSize="sm"
                            confirmMessage={t('deleteConfirm')}
                            hideSubmit={false}
                          >
                            <input type="hidden" name="id" value={p.id} />
                          </ActionForm>
                        </>
                      ) : (
                        <Link href={`/partners/${p.id}`} className="btn-outline btn-sm">
                          {tc('view')}
                        </Link>
                      )}
                    </div>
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
