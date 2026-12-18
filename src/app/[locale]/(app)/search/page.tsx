import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { getCurrentTenant } from '@/lib/authz';
import { globalSearch } from '@/lib/services/misc';
import { formatCents } from '@/lib/money';
import { PageHeader, Card, CardContent, CardHeader, CardTitle, Badge, EmptyState } from '@/components/ui';
import { sp, type SearchParams } from '@/lib/search-params';

export const dynamic = 'force-dynamic';

export default async function SearchPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { locale } = await params;
  const qs = await searchParams;
  setRequestLocale(locale);
  const t = await getTranslations('search');
  const tc = await getTranslations('common');
  const te = await getTranslations('enums');
  const tenant = await getCurrentTenant();
  const q = sp(qs.q).trim();
  const results = q.length >= 2 ? await globalSearch(tenant.companyId, q) : null;
  const empty =
    !results ||
    (results.partners.length === 0 && results.documents.length === 0 && results.products.length === 0);

  return (
    <div>
      <PageHeader title={t('title')} subtitle={q ? t('subtitle', { query: q }) : t('hint')} />

      <Card className="mb-4 p-3">
        <form method="get" className="flex flex-wrap items-end gap-2">
          <div className="min-w-64 flex-1">
            <label className="label text-xs" htmlFor="search-q">
              {tc('search')}
            </label>
            <input
              id="search-q"
              name="q"
              type="search"
              defaultValue={q}
              className="input"
              placeholder={tc('searchPlaceholder')}
            />
          </div>
          <button type="submit" className="btn-primary btn-md">
            {tc('search')}
          </button>
        </form>
      </Card>

      {q.length < 2 ? (
        <EmptyState title={t('hint')} />
      ) : empty ? (
        <EmptyState title={t('noResults')} />
      ) : (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card>
            <CardHeader>
              <CardTitle>{t('partners')}</CardTitle>
            </CardHeader>
            <CardContent>
              {results.partners.length === 0 ? (
                <p className="text-sm text-muted-foreground">{tc('noResults')}</p>
              ) : (
                <ul className="divide-y text-sm">
                  {results.partners.map((p) => (
                    <li key={p.id} className="py-2">
                      <Link href={`/partners/${p.id}`} className="font-medium text-primary hover:underline">
                        {p.name}
                      </Link>
                      <p className="text-xs text-muted-foreground">
                        {te(`partnerType.${p.type}` as never)} {p.ice ? `· ICE ${p.ice}` : ''}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{t('documents')}</CardTitle>
            </CardHeader>
            <CardContent>
              {results.documents.length === 0 ? (
                <p className="text-sm text-muted-foreground">{tc('noResults')}</p>
              ) : (
                <ul className="divide-y text-sm">
                  {results.documents.map((d) => (
                    <li key={d.id} className="flex items-center justify-between gap-2 py-2">
                      <div>
                        <Link
                          href={`/documents/${d.id}`}
                          className="font-medium text-primary hover:underline"
                        >
                          {d.number ?? '—'}
                        </Link>
                        <p className="text-xs text-muted-foreground">
                          {te(`docType.${d.type}` as never)} · {d.partnerName}
                        </p>
                      </div>
                      <div className="text-end">
                        <p className="tabular-nums text-xs">{formatCents(d.totalTtcCents, locale)}</p>
                        <Badge tone="neutral">{te(`docStatus.${d.status}` as never)}</Badge>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{t('products')}</CardTitle>
            </CardHeader>
            <CardContent>
              {results.products.length === 0 ? (
                <p className="text-sm text-muted-foreground">{tc('noResults')}</p>
              ) : (
                <ul className="divide-y text-sm">
                  {results.products.map((p) => (
                    <li key={p.id} className="flex items-center justify-between gap-2 py-2">
                      <Link href={`/products/${p.id}`} className="font-medium text-primary hover:underline">
                        {p.name}
                      </Link>
                      <span className="tabular-nums text-xs">{formatCents(p.priceHtCents, locale)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
