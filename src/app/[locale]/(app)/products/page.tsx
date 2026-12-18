import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { getCurrentTenant } from '@/lib/authz';
import { can } from '@/lib/rbac';
import { listProducts } from '@/lib/services/catalog';
import { deleteProductFormAction } from '@/app/actions/products';
import { ActionForm } from '@/components/action-form';
import { PageHeader, Card, EmptyState, Pagination, Badge } from '@/components/ui';
import { formatCents } from '@/lib/money';
import { sp, spInt, type SearchParams } from '@/lib/search-params';
import { Plus } from 'lucide-react';

export const dynamic = 'force-dynamic';

export default async function ProductsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { locale } = await params;
  const qs = await searchParams;
  setRequestLocale(locale);
  const t = await getTranslations('products');
  const tc = await getTranslations('common');
  const tenant = await getCurrentTenant();
  const writable = can(tenant.role, 'products.write');
  const search = sp(qs.search);
  const page = spInt(qs.page, 1);
  const data = await listProducts(tenant.companyId, { search, page });

  return (
    <div>
      <PageHeader
        title={t('title')}
        subtitle={t('subtitle')}
        actions={
          writable ? (
            <Link href="/products/new" className="btn-primary btn-sm" data-testid="new-product">
              <Plus className="h-4 w-4" aria-hidden /> {t('new')}
            </Link>
          ) : null
        }
      />
      <Card className="mb-4 p-3">
        <form method="get" className="flex flex-wrap items-end gap-2">
          <div className="min-w-52 flex-1">
            <label className="label text-xs" htmlFor="prod-search">
              {tc('search')}
            </label>
            <input
              id="prod-search"
              name="search"
              type="search"
              defaultValue={search}
              className="input"
              placeholder={t('searchPlaceholder')}
            />
          </div>
          <button type="submit" className="btn-secondary btn-md">
            {tc('search')}
          </button>
          {search ? (
            <Link href="/products" className="btn-ghost btn-md">
              {tc('reset')}
            </Link>
          ) : null}
        </form>
      </Card>
      {data.items.length === 0 ? (
        <EmptyState
          title={t('empty')}
          hint={search ? tc('noResults') : t('emptyHint')}
          action={
            writable && !search ? (
              <Link href="/products/new" className="btn-primary btn-sm">
                {t('new')}
              </Link>
            ) : undefined
          }
        />
      ) : (
        <Card className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th>{tc('name')}</th>
                <th>{t('priceHt')}</th>
                <th>{t('defaultTax')}</th>
                <th>{t('unit')}</th>
                <th>{tc('status')}</th>
                <th>{tc('actions')}</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((p) => (
                <tr key={p.id}>
                  <td>
                    <p className="font-medium">{p.name}</p>
                    {p.description ? <p className="text-xs text-muted-foreground">{p.description}</p> : null}
                  </td>
                  <td className="tabular-nums">{formatCents(p.priceHtCents, locale)}</td>
                  <td>{p.taxName ?? t('noTax')}</td>
                  <td>{p.unit}</td>
                  <td>
                    {p.isActive ? (
                      <Badge tone="green">{tc('active')}</Badge>
                    ) : (
                      <Badge tone="neutral">{tc('no')}</Badge>
                    )}
                  </td>
                  <td>
                    {writable ? (
                      <div className="flex flex-wrap items-center gap-1">
                        <Link href={`/products/${p.id}`} className="btn-outline btn-sm">
                          {tc('edit')}
                        </Link>
                        <ActionForm
                          action={deleteProductFormAction}
                          submitLabel="common.delete"
                          submitVariant="ghost"
                          submitSize="sm"
                          confirmMessage={t('deleteConfirm')}
                        >
                          <input type="hidden" name="id" value={p.id} />
                        </ActionForm>
                      </div>
                    ) : null}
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
        makeHref={(p) =>
          `/${locale}/products?${new URLSearchParams({ ...(search ? { search } : {}), page: String(p) }).toString()}`
        }
      />
    </div>
  );
}
