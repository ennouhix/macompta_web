import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { getCurrentTenant } from '@/lib/authz';
import { can } from '@/lib/rbac';
import { listAuditLogs } from '@/lib/services/misc';
import { PageHeader, Card, CardContent, EmptyState, Badge, Pagination } from '@/components/ui';
import { sp, spInt, type SearchParams } from '@/lib/search-params';

export const dynamic = 'force-dynamic';

const ACTIONS = [
  'CREATE',
  'UPDATE',
  'DELETE',
  'VALIDATE',
  'CANCEL',
  'CONVERT',
  'PAYMENT',
  'TRANSITION',
  'SEND',
  'SETTINGS',
] as const;
const ENTITIES = [
  'Document',
  'Partner',
  'Product',
  'Payment',
  'PaymentInstrument',
  'VatReport',
  'Company',
  'Tax',
  'BankAccount',
  'Account',
  'AccountingRule',
  'ReportRubrique',
  'Sequence',
  'Membership',
  'EInvoiceLog',
] as const;

export default async function AuditPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { locale } = await params;
  const qs = await searchParams;
  setRequestLocale(locale);
  const t = await getTranslations('audit');
  const tc = await getTranslations('common');
  const ts = await getTranslations('settings');
  const tenant = await getCurrentTenant();

  if (!can(tenant.role, 'audit.read')) {
    return (
      <div>
        <PageHeader title={t('title')} subtitle={t('subtitle')} />
        <Card>
          <CardContent>
            <p className="text-sm text-muted-foreground">{ts('noAccess')}</p>
          </CardContent>
        </Card>
      </div>
    );
  }

  const action = sp(qs.action);
  const entityType = sp(qs.entity);
  const page = spInt(qs.page, 1);
  const data = await listAuditLogs(tenant.companyId, { action, entityType, page });
  const dtLocale = locale === 'ar' ? 'ar-MA-u-nu-latn' : locale === 'en' ? 'en-GB' : 'fr-FR';
  const fmt = (d: Date) =>
    new Intl.DateTimeFormat(dtLocale, {
      dateStyle: 'short',
      timeStyle: 'medium',
      timeZone: 'Africa/Casablanca',
    }).format(d);

  const makeHref = (p: number) => {
    const q = new URLSearchParams();
    if (action) q.set('action', action);
    if (entityType) q.set('entity', entityType);
    q.set('page', String(p));
    return `/${locale}/audit?${q.toString()}`;
  };

  const toneFor = (a: string): 'green' | 'blue' | 'red' | 'amber' | 'neutral' => {
    if (a === 'DELETE' || a === 'CANCEL') return 'red';
    if (a === 'CREATE' || a === 'VALIDATE' || a === 'PAYMENT' || a === 'CONVERT') return 'green';
    if (a === 'UPDATE' || a === 'TRANSITION' || a === 'SEND' || a === 'SETTINGS') return 'blue';
    return 'neutral';
  };

  return (
    <div>
      <PageHeader title={t('title')} subtitle={t('subtitle')} />

      <Card className="mb-4 p-3">
        <form method="get" className="flex flex-wrap items-end gap-3">
          <div>
            <label className="label text-xs" htmlFor="audit-action">
              {t('action')}
            </label>
            <select id="audit-action" name="action" defaultValue={action} className="select w-44">
              <option value="">{t('allActions')}</option>
              {ACTIONS.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label text-xs" htmlFor="audit-entity">
              {t('entity')}
            </label>
            <select id="audit-entity" name="entity" defaultValue={entityType} className="select w-52">
              <option value="">{t('allEntities')}</option>
              {ENTITIES.map((e) => (
                <option key={e} value={e}>
                  {e}
                </option>
              ))}
            </select>
          </div>
          <button type="submit" className="btn-secondary btn-md">
            {tc('filter')}
          </button>
          {action || entityType ? (
            <Link href="/audit" className="btn-ghost btn-md">
              {tc('reset')}
            </Link>
          ) : null}
        </form>
      </Card>

      {data.items.length === 0 ? (
        <EmptyState title={t('empty')} />
      ) : (
        <Card className="overflow-x-auto">
          <CardContent className="p-0">
            <table className="table" data-testid="audit-table">
              <thead>
                <tr>
                  <th>{t('when')}</th>
                  <th>{t('who')}</th>
                  <th>{t('action')}</th>
                  <th>{t('entity')}</th>
                  <th>{t('summary')}</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((log) => (
                  <tr key={log.id}>
                    <td className="whitespace-nowrap text-xs">{fmt(log.createdAt)}</td>
                    <td className="text-xs">{log.userEmail ?? '—'}</td>
                    <td>
                      <Badge tone={toneFor(log.action)}>{log.action}</Badge>
                    </td>
                    <td className="text-xs">
                      <span className="font-medium">{log.entityType}</span>
                      <span className="block text-muted-foreground">{log.entityId.slice(0, 12)}…</span>
                    </td>
                    <td className="text-sm">
                      {log.entityType === 'Document' ? (
                        <Link href={`/documents/${log.entityId}`} className="text-primary hover:underline">
                          {log.summary}
                        </Link>
                      ) : (
                        log.summary
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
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
