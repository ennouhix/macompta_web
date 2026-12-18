import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { getCurrentTenant } from '@/lib/authz';
import { can } from '@/lib/rbac';
import { getEInvoiceDashboard } from '@/lib/services/einvoice';
import { retryEInvoiceAction } from '@/app/actions/einvoice';
import { updateEInvoiceSettingsAction } from '@/app/actions/settings';
import { ActionForm } from '@/components/action-form';
import { EInvoiceRunButton } from '@/components/einvoice-run-button';
import {
  PageHeader,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Badge,
  EmptyState,
  StatCard,
} from '@/components/ui';
import { formatDateOnly } from '@/lib/dates';

export const dynamic = 'force-dynamic';

function statusTone(status: string): 'neutral' | 'blue' | 'green' | 'red' | 'amber' {
  if (status === 'ACCEPTED') return 'green';
  if (status === 'REJECTED' || status === 'ERROR') return 'red';
  if (status === 'PENDING' || status === 'SENDING') return 'amber';
  if (status === 'SENT') return 'blue';
  return 'neutral';
}

export default async function EInvoicePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('einvoice');
  const tc = await getTranslations('common');
  const te = await getTranslations('enums');
  const tenant = await getCurrentTenant();
  const writable = can(tenant.role, 'einvoice.manage');
  const data = await getEInvoiceDashboard(tenant.companyId);
  const dtLocale = locale === 'ar' ? 'ar-MA-u-nu-latn' : locale === 'en' ? 'en-GB' : 'fr-FR';
  const logs = data.logs;
  const problems = logs.filter((l) => l.status === 'REJECTED' || l.status === 'ERROR');

  const fmtDateTime = (d: Date) =>
    new Intl.DateTimeFormat(dtLocale, {
      dateStyle: 'short',
      timeStyle: 'short',
      timeZone: 'Africa/Casablanca',
    }).format(d);

  return (
    <div>
      <PageHeader
        title={t('title')}
        subtitle={t('subtitle')}
        actions={writable ? <EInvoiceRunButton /> : null}
      />

      <div className="alert-info mb-4 text-sm" role="note">
        {t('disclaimer')}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label={t('totalLogs')} value={String(logs.length)} />
        <StatCard
          label={t('successRate')}
          value={data.successRate === null ? '—' : `${data.successRate} %`}
          hint={`${t('accepted')} : ${data.counts.ACCEPTED} · ${t('rejected')} : ${data.counts.REJECTED}`}
          tone={data.successRate !== null && data.successRate < 80 ? 'warning' : 'success'}
        />
        <StatCard
          label={t('pending')}
          value={String(data.counts.PENDING + data.counts.SENDING)}
          hint={`${t('errors')} : ${data.counts.ERROR}`}
        />
        <StatCard
          label={t('exhausted')}
          value={String(data.exhausted)}
          tone={data.exhausted > 0 ? 'danger' : 'default'}
        />
      </div>

      {problems.length > 0 ? (
        <Card className="mt-6 border-destructive/40">
          <CardHeader>
            <CardTitle className="text-destructive">{t('rejections')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p className="text-xs text-muted-foreground">{t('rejectedHint')}</p>
            <ul className="divide-y">
              {problems.map((l) => (
                <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <div>
                    <Link
                      href={`/documents/${l.documentId}`}
                      className="font-medium text-primary hover:underline"
                    >
                      {l.documentNumber ?? l.documentId}
                    </Link>
                    <span className="ms-2 text-xs text-muted-foreground">{l.partnerName}</span>
                    <Badge tone={statusTone(l.status)}>{te(`einvoiceStatus.${l.status}` as never)}</Badge>
                    {l.lastError ? <p className="text-xs text-destructive">{l.lastError}</p> : null}
                  </div>
                  {writable && l.status === 'ERROR' ? (
                    <ActionForm
                      action={retryEInvoiceAction}
                      submitLabel="einvoice.retry"
                      submitSize="sm"
                      submitVariant="outline"
                      successMessage="einvoice.retryDone"
                    >
                      <input type="hidden" name="id" value={l.id} />
                    </ActionForm>
                  ) : null}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>{t('logs')}</CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            {logs.length === 0 ? (
              <EmptyState title={t('empty')} hint={t('emptyHint')} />
            ) : (
              <table className="table" data-testid="einvoice-logs">
                <thead>
                  <tr>
                    <th>{t('document')}</th>
                    <th>{t('status')}</th>
                    <th>{t('attempts')}</th>
                    <th>{t('externalId')}</th>
                    <th>{t('lastError')}</th>
                    <th>{t('nextAttempt')}</th>
                    <th>{t('archive')}</th>
                    {writable ? <th>{tc('actions')}</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {logs.map((l) => (
                    <tr key={l.id}>
                      <td>
                        <Link
                          href={`/documents/${l.documentId}`}
                          className="font-medium text-primary hover:underline"
                        >
                          {l.documentNumber ?? '—'}
                        </Link>
                        <p className="text-xs text-muted-foreground">{l.partnerName}</p>
                        <p className="text-[11px] text-muted-foreground">{fmtDateTime(l.createdAt)}</p>
                      </td>
                      <td>
                        <Badge tone={statusTone(l.status)}>{te(`einvoiceStatus.${l.status}` as never)}</Badge>
                        <p className="mt-1 text-[11px] text-muted-foreground">
                          {l.provider} · {te(`einvoiceEnv.${l.environment}` as never)}
                        </p>
                      </td>
                      <td className="text-xs tabular-nums">
                        {l.attempts} / {l.maxAttempts}
                      </td>
                      <td className="text-xs">{l.externalId ?? '—'}</td>
                      <td className="max-w-48 text-xs text-destructive">{l.lastError ?? '—'}</td>
                      <td className="text-xs">
                        {l.nextAttemptAt
                          ? formatDateOnly(l.nextAttemptAt)
                          : l.status === 'ERROR'
                            ? t('exhausted')
                            : '—'}
                      </td>
                      <td>
                        {l.archivedPath ? (
                          <a
                            href={`/api/einvoice/${l.id}/archive`}
                            className="text-xs text-primary hover:underline"
                          >
                            {t('downloadArchive')}
                          </a>
                        ) : (
                          <span className="text-xs text-muted-foreground">{t('noArchive')}</span>
                        )}
                      </td>
                      {writable ? (
                        <td>
                          {l.status === 'ERROR' ? (
                            <ActionForm
                              action={retryEInvoiceAction}
                              submitLabel="einvoice.retry"
                              submitSize="sm"
                              submitVariant="outline"
                              successMessage="einvoice.retryDone"
                            >
                              <input type="hidden" name="id" value={l.id} />
                            </ActionForm>
                          ) : (
                            <span className="text-xs text-muted-foreground">—</span>
                          )}
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <p className="mt-3 text-xs text-muted-foreground">{t('neverSentTwice')}</p>
          </CardContent>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>{t('settingsTitle')}</CardTitle>
            </CardHeader>
            <CardContent>
              {writable ? (
                <ActionForm
                  action={updateEInvoiceSettingsAction}
                  submitLabel="common.save"
                  successMessage="einvoice.saved"
                  data-testid="einvoice-settings-form"
                >
                  <div className="space-y-3">
                    <label className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        name="einvoiceEnabled"
                        defaultChecked={data.settings.einvoiceEnabled}
                      />
                      <span>{t('enabled')}</span>
                    </label>
                    <div>
                      <label className="label" htmlFor="ei-env">
                        {t('environment')}
                      </label>
                      <select
                        id="ei-env"
                        name="einvoiceEnv"
                        className="select"
                        defaultValue={data.settings.einvoiceEnv}
                      >
                        <option value="TEST">{t('envTest')}</option>
                        <option value="PRODUCTION">{t('envProduction')}</option>
                      </select>
                    </div>
                    <div>
                      <label className="label" htmlFor="ei-max">
                        {t('maxAttempts')}
                      </label>
                      <input
                        id="ei-max"
                        name="einvoiceMaxAttempts"
                        type="number"
                        min={1}
                        max={20}
                        className="input"
                        defaultValue={data.settings.einvoiceMaxAttempts}
                      />
                    </div>
                    <div>
                      <label className="label" htmlFor="ei-base">
                        {t('retryBaseMinutes')}
                      </label>
                      <input
                        id="ei-base"
                        name="einvoiceRetryBaseMinutes"
                        type="number"
                        min={1}
                        max={1440}
                        className="input"
                        defaultValue={data.settings.einvoiceRetryBaseMinutes}
                      />
                      <p className="mt-1 text-xs text-muted-foreground">{t('backoffHint')}</p>
                    </div>
                    <p className="text-xs text-muted-foreground">{t('provider')} : mock</p>
                  </div>
                </ActionForm>
              ) : (
                <dl className="space-y-1 text-sm">
                  <div className="flex justify-between">
                    <dt className="text-muted-foreground">{t('enabled')}</dt>
                    <dd>{data.settings.einvoiceEnabled ? tc('yes') : tc('no')}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-muted-foreground">{t('environment')}</dt>
                    <dd>{te(`einvoiceEnv.${data.settings.einvoiceEnv}` as never)}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-muted-foreground">{t('maxAttempts')}</dt>
                    <dd>{data.settings.einvoiceMaxAttempts}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-muted-foreground">{t('retryBaseMinutes')}</dt>
                    <dd>{data.settings.einvoiceRetryBaseMinutes}</dd>
                  </div>
                </dl>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardContent className="space-y-2 text-xs text-muted-foreground">
              <p>{t('errorRetryHint')}</p>
              <p>{t('backoffHint')}</p>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
