import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { getCurrentTenant } from '@/lib/authz';
import { getJournalEntries, getLedger, getTrialBalance } from '@/lib/services/accounting';
import { checkVatCoherence } from '@/lib/services/dashboard';
import { listAccounts, listAccountingRules } from '@/lib/services/catalog';
import { formatCents } from '@/lib/money';
import { formatDateOnly, parseDateOnly, startOfMonth, todayDateOnly } from '@/lib/dates';
import { PageHeader, Card, CardContent, CardHeader, CardTitle, Badge, EmptyState } from '@/components/ui';
import { sp, type SearchParams } from '@/lib/search-params';

export const dynamic = 'force-dynamic';

const TABS = ['journal', 'ledger', 'balance', 'coherence'] as const;
type Tab = (typeof TABS)[number];
const JOURNALS = ['', 'VE', 'AC', 'BQ', 'CA', 'OD'] as const;

export default async function AccountingPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { locale } = await params;
  const qs = await searchParams;
  setRequestLocale(locale);
  const t = await getTranslations('accounting');
  const tc = await getTranslations('common');
  const te = await getTranslations('enums');
  const tv = await getTranslations('vat');
  const tenant = await getCurrentTenant();
  const dtLocale = locale === 'ar' ? 'ar-MA-u-nu-latn' : locale === 'en' ? 'en-GB' : 'fr-FR';

  const tabRaw = sp(qs.tab);
  const tab: Tab = (TABS as readonly string[]).includes(tabRaw) ? (tabRaw as Tab) : 'journal';
  const today = todayDateOnly();
  const yearStart = startOfMonth(today.getUTCFullYear(), 1);
  let from = yearStart;
  let to = today;
  const fromRaw = sp(qs.from);
  const toRaw = sp(qs.to);
  try {
    if (/^\d{4}-\d{2}-\d{2}$/.test(fromRaw)) from = parseDateOnly(fromRaw);
  } catch {
    from = yearStart;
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

  const journalRaw = sp(qs.journalCode);
  const journalCode = (JOURNALS as readonly string[]).includes(journalRaw) ? journalRaw : '';
  const accountCode = sp(qs.accountCode).trim();

  const accounts = await listAccounts(tenant.companyId);
  const accountNames = new Map(accounts.map((a) => [a.code, a.name]));
  const journalLabels: Record<string, string> = {
    VE: t('journalVE'),
    AC: t('journalAC'),
    BQ: t('journalBQ'),
    CA: t('journalCA'),
    OD: t('journalOD'),
  };

  const tabHref = (next: Tab) => {
    const q = new URLSearchParams();
    q.set('tab', next);
    if (fromRaw) q.set('from', formatDateOnly(from));
    if (toRaw) q.set('to', formatDateOnly(to));
    if (next === 'ledger' && accountCode) q.set('accountCode', accountCode);
    if (next === 'journal' && journalCode) q.set('journalCode', journalCode);
    return `/${locale}/accounting?${q.toString()}`;
  };

  let content: React.ReactNode = null;

  if (tab === 'journal') {
    const entries = await getJournalEntries(tenant.companyId, {
      from,
      to,
      journalCode: journalCode || undefined,
    });
    content =
      entries.length === 0 ? (
        <EmptyState title={t('empty')} />
      ) : (
        <div className="space-y-4" data-testid="accounting-journal">
          {entries.map((e) => {
            const totalDebit = e.lines.reduce((a, l) => a + l.debitCents, 0);
            const totalCredit = e.lines.reduce((a, l) => a + l.creditCents, 0);
            return (
              <Card key={e.id} className="overflow-x-auto">
                <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 bg-muted/30">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <Badge tone="blue">{journalLabels[e.journalCode] ?? e.journalCode}</Badge>
                    <span className="font-semibold">{e.number}</span>
                    <span className="text-xs text-muted-foreground">{formatDateOnly(e.date)}</span>
                    <span>{e.label}</span>
                    {e.reference ? (
                      <span className="text-xs text-muted-foreground">({e.reference})</span>
                    ) : null}
                  </div>
                  <span className="text-xs text-muted-foreground">{t('createdBy')}</span>
                </CardHeader>
                <table className="table">
                  <thead>
                    <tr>
                      <th>{t('account')}</th>
                      <th>{t('label')}</th>
                      <th className="text-end">{t('debit')}</th>
                      <th className="text-end">{t('credit')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {e.lines.map((l) => (
                      <tr key={l.id}>
                        <td className="whitespace-nowrap">
                          <span className="font-medium">{l.accountCode}</span>
                          <span className="ms-2 text-xs text-muted-foreground">
                            {accountNames.get(l.accountCode) ?? ''}
                          </span>
                        </td>
                        <td>{l.label}</td>
                        <td className="text-end tabular-nums">
                          {l.debitCents ? formatCents(l.debitCents, locale) : '—'}
                        </td>
                        <td className="text-end tabular-nums">
                          {l.creditCents ? formatCents(l.creditCents, locale) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t font-semibold">
                      <td colSpan={2}>
                        {totalDebit === totalCredit ? (
                          <Badge tone="green">{t('balanced')}</Badge>
                        ) : (
                          <Badge tone="red">{t('unbalanced')}</Badge>
                        )}
                      </td>
                      <td className="text-end tabular-nums">{formatCents(totalDebit, locale)}</td>
                      <td className="text-end tabular-nums">{formatCents(totalCredit, locale)}</td>
                    </tr>
                  </tfoot>
                </table>
              </Card>
            );
          })}
        </div>
      );
  } else if (tab === 'ledger') {
    const ledger = await getLedger(tenant.companyId, {
      from,
      to,
      accountCode: accountCode || undefined,
    });
    content =
      ledger.length === 0 ? (
        <EmptyState title={t('empty')} />
      ) : (
        <div className="space-y-4" data-testid="accounting-ledger">
          {ledger.map((acc) => (
            <Card key={acc.accountCode} className="overflow-x-auto">
              <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 bg-muted/30">
                <div>
                  <span className="font-semibold">{acc.accountCode}</span>
                  <span className="ms-2 text-sm text-muted-foreground">
                    {accountNames.get(acc.accountCode) ?? ''}
                  </span>
                </div>
                <div className="flex flex-wrap gap-4 text-xs">
                  <span>
                    {t('opening')} : {formatCents(acc.openingDebit - acc.openingCredit, locale)}
                  </span>
                  <span>
                    {t('debit')} : {formatCents(acc.totalDebit, locale)}
                  </span>
                  <span>
                    {t('credit')} : {formatCents(acc.totalCredit, locale)}
                  </span>
                  <span className="font-semibold">
                    {t('closing')} : {formatCents(acc.closingBalance, locale)}
                  </span>
                </div>
              </CardHeader>
              <table className="table">
                <thead>
                  <tr>
                    <th>{tc('date')}</th>
                    <th>{t('journalCode')}</th>
                    <th>{t('entryNumber')}</th>
                    <th>{t('label')}</th>
                    <th className="text-end">{t('debit')}</th>
                    <th className="text-end">{t('credit')}</th>
                    <th className="text-end">{t('runningBalance')}</th>
                  </tr>
                </thead>
                <tbody>
                  {acc.lines.map((l, idx) => (
                    <tr key={`${l.entryId}-${idx}`}>
                      <td className="whitespace-nowrap text-xs">{formatDateOnly(l.date)}</td>
                      <td className="text-xs">{journalLabels[l.journalCode] ?? l.journalCode}</td>
                      <td className="text-xs">{l.number}</td>
                      <td>{l.label}</td>
                      <td className="text-end tabular-nums">
                        {l.debitCents ? formatCents(l.debitCents, locale) : '—'}
                      </td>
                      <td className="text-end tabular-nums">
                        {l.creditCents ? formatCents(l.creditCents, locale) : '—'}
                      </td>
                      <td className="text-end tabular-nums">{formatCents(l.runningBalance, locale)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          ))}
        </div>
      );
  } else if (tab === 'balance') {
    const rows = await getTrialBalance(tenant.companyId, from, to);
    const totals = rows.reduce(
      (acc, r) => ({
        openingDebit: acc.openingDebit + r.openingDebit,
        openingCredit: acc.openingCredit + r.openingCredit,
        periodDebit: acc.periodDebit + r.periodDebit,
        periodCredit: acc.periodCredit + r.periodCredit,
        closingDebit: acc.closingDebit + r.closingDebit,
        closingCredit: acc.closingCredit + r.closingCredit,
      }),
      {
        openingDebit: 0,
        openingCredit: 0,
        periodDebit: 0,
        periodCredit: 0,
        closingDebit: 0,
        closingCredit: 0,
      },
    );
    const balanced =
      totals.periodDebit === totals.periodCredit &&
      totals.closingDebit === totals.closingCredit &&
      totals.openingDebit === totals.openingCredit;
    content =
      rows.length === 0 ? (
        <EmptyState title={t('empty')} />
      ) : (
        <Card className="overflow-x-auto" data-testid="accounting-balance">
          <table className="table">
            <thead>
              <tr>
                <th>{t('account')}</th>
                <th className="text-end">
                  {t('opening')} {t('debit')}
                </th>
                <th className="text-end">
                  {t('opening')} {t('credit')}
                </th>
                <th className="text-end">
                  {t('movements')} {t('debit')}
                </th>
                <th className="text-end">
                  {t('movements')} {t('credit')}
                </th>
                <th className="text-end">
                  {t('closing')} {t('debit')}
                </th>
                <th className="text-end">
                  {t('closing')} {t('credit')}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.accountCode}>
                  <td>
                    <span className="font-medium">{r.accountCode}</span>
                    <span className="ms-2 text-xs text-muted-foreground">{r.accountName}</span>
                  </td>
                  <td className="text-end tabular-nums">{formatCents(r.openingDebit, locale)}</td>
                  <td className="text-end tabular-nums">{formatCents(r.openingCredit, locale)}</td>
                  <td className="text-end tabular-nums">{formatCents(r.periodDebit, locale)}</td>
                  <td className="text-end tabular-nums">{formatCents(r.periodCredit, locale)}</td>
                  <td className="text-end tabular-nums">{formatCents(r.closingDebit, locale)}</td>
                  <td className="text-end tabular-nums">{formatCents(r.closingCredit, locale)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 font-bold">
                <td>{tc('total')}</td>
                <td className="text-end tabular-nums">{formatCents(totals.openingDebit, locale)}</td>
                <td className="text-end tabular-nums">{formatCents(totals.openingCredit, locale)}</td>
                <td className="text-end tabular-nums">{formatCents(totals.periodDebit, locale)}</td>
                <td className="text-end tabular-nums">{formatCents(totals.periodCredit, locale)}</td>
                <td className="text-end tabular-nums">{formatCents(totals.closingDebit, locale)}</td>
                <td className="text-end tabular-nums">{formatCents(totals.closingCredit, locale)}</td>
              </tr>
            </tfoot>
          </table>
          <div className="border-t p-3">
            {balanced ? (
              <Badge tone="green">{t('balanced')}</Badge>
            ) : (
              <Badge tone="red">{t('unbalanced')}</Badge>
            )}
          </div>
        </Card>
      );
  } else {
    // Contrôle TVA
    const periodType = sp(qs.periodType) === 'QUARTERLY' ? 'QUARTERLY' : 'MONTHLY';
    const year = Number(sp(qs.year)) || today.getUTCFullYear();
    const period = Number(sp(qs.period)) || today.getUTCMonth() + 1;
    const safePeriod =
      periodType === 'QUARTERLY' ? Math.min(4, Math.max(1, period)) : Math.min(12, Math.max(1, period));
    const coherence = await checkVatCoherence(tenant.companyId, {
      periodType,
      year,
      period: safePeriod,
    });
    const allRules = await listAccountingRules(tenant.companyId);
    const vatRules = allRules.filter((r) =>
      ['VAT_COLLECTED', 'VAT_DEDUCTIBLE_ASSETS', 'VAT_DEDUCTIBLE_CHARGES'].includes(r.key),
    );
    const monthNames = Array.from({ length: 12 }, (_, i) =>
      new Intl.DateTimeFormat(dtLocale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
        new Date(Date.UTC(year, i, 15)),
      ),
    );
    const periodLabel = periodType === 'MONTHLY' ? monthNames[safePeriod - 1] : `T${safePeriod} ${year}`;
    const amountCell = (cents: number, tone?: string) => (
      <span className={tone ?? ''}>{formatCents(cents, locale)}</span>
    );

    content = (
      <div className="grid gap-4 lg:grid-cols-3" data-testid="accounting-coherence">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>{t('coherenceTitle')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <form method="get" className="flex flex-wrap items-end gap-3">
              <input type="hidden" name="tab" value="coherence" />
              <div>
                <label className="label text-xs" htmlFor="coh-type">
                  {tv('periodType')}
                </label>
                <select id="coh-type" name="periodType" className="select w-44" defaultValue={periodType}>
                  <option value="MONTHLY">{tv('monthly')}</option>
                  <option value="QUARTERLY">{tv('quarterly')}</option>
                </select>
              </div>
              <div>
                <label className="label text-xs" htmlFor="coh-year">
                  {tc('year')}
                </label>
                <select id="coh-year" name="year" className="select w-28" defaultValue={year}>
                  {[year + 1, year, year - 1, year - 2].map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label text-xs" htmlFor="coh-period">
                  {tc('period')}
                </label>
                <select id="coh-period" name="period" className="select w-32" defaultValue={safePeriod}>
                  {(periodType === 'MONTHLY'
                    ? Array.from({ length: 12 }, (_, i) => i + 1)
                    : [1, 2, 3, 4]
                  ).map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>
              <button type="submit" className="btn-secondary btn-md">
                {tc('apply')}
              </button>
            </form>

            <p className="text-xs text-muted-foreground">
              {t('coherenceNote', {
                period: `${periodLabel} (${te(`vatRegime.${coherence.regime}` as never)})`,
              })}
            </p>

            {!coherence.applicable ? (
              <div className="alert-info" role="status" data-testid="coherence-not-applicable">
                {t('notApplicable')}
              </div>
            ) : null}

            <div
              className={coherence.ok ? 'alert-success' : 'alert-error'}
              role={coherence.ok ? 'status' : 'alert'}
              data-testid="coherence-result"
            >
              <p className="font-semibold">{coherence.ok ? t('coherenceOk') : t('coherenceGap')}</p>
              {!coherence.ok ? (
                <p className="mt-1 text-xs">
                  {t('diff')} :{' '}
                  {formatCents(coherence.diffCollectedCents + coherence.diffDeductibleCents, locale)}
                </p>
              ) : null}
            </div>

            <table className="table">
              <thead>
                <tr>
                  <th />
                  <th className="text-end">{t('reportCollected')}</th>
                  <th className="text-end">{t('accountCollected')}</th>
                  <th className="text-end">{t('diff')}</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>{t('reportCollected')}</td>
                  <td className="text-end tabular-nums">{amountCell(coherence.reportCollectedCents)}</td>
                  <td className="text-end tabular-nums">{amountCell(coherence.accountCollectedCents)}</td>
                  <td
                    className={`text-end tabular-nums ${coherence.diffCollectedCents !== 0 ? 'font-semibold text-destructive' : ''}`}
                  >
                    {amountCell(coherence.diffCollectedCents)}
                  </td>
                </tr>
                <tr>
                  <td>{t('reportDeductible')}</td>
                  <td className="text-end tabular-nums">{amountCell(coherence.reportDeductibleCents)}</td>
                  <td className="text-end tabular-nums">{amountCell(coherence.accountDeductibleCents)}</td>
                  <td
                    className={`text-end tabular-nums ${coherence.diffDeductibleCents !== 0 ? 'font-semibold text-destructive' : ''}`}
                  >
                    {amountCell(coherence.diffDeductibleCents)}
                  </td>
                </tr>
              </tbody>
            </table>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t('vatAccountsTitle')}</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="space-y-2 text-sm">
              {vatRules.map((r) => (
                <div key={r.key} className="flex items-center justify-between gap-2">
                  <dt className="text-muted-foreground">{r.label}</dt>
                  <dd className="font-mono font-medium">{r.accountCode}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-3 text-xs text-muted-foreground">
              <Link href="/settings?tab=rules" className="text-primary hover:underline">
                {tc('edit')} →
              </Link>
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div>
      <PageHeader title={t('title')} subtitle={t('subtitle')} />

      <div className="mb-4 flex flex-wrap gap-1 border-b pb-2" role="tablist">
        {TABS.map((x) => (
          <Link
            key={x}
            href={tabHref(x)}
            role="tab"
            aria-selected={tab === x}
            className={tab === x ? 'btn-primary btn-sm' : 'btn-ghost btn-sm'}
            data-testid={`tab-${x}`}
          >
            {x === 'journal'
              ? t('tabJournal')
              : x === 'ledger'
                ? t('tabLedger')
                : x === 'balance'
                  ? t('tabBalance')
                  : t('tabCoherence')}
          </Link>
        ))}
      </div>

      {tab !== 'coherence' ? (
        <Card className="mb-4 p-3">
          <form method="get" className="flex flex-wrap items-end gap-3">
            <input type="hidden" name="tab" value={tab} />
            <div>
              <label className="label text-xs" htmlFor="acc-from">
                {tc('from')}
              </label>
              <input
                id="acc-from"
                name="from"
                type="date"
                className="input w-40"
                defaultValue={formatDateOnly(from)}
              />
            </div>
            <div>
              <label className="label text-xs" htmlFor="acc-to">
                {tc('to')}
              </label>
              <input
                id="acc-to"
                name="to"
                type="date"
                className="input w-40"
                defaultValue={formatDateOnly(to)}
              />
            </div>
            {tab === 'journal' ? (
              <div>
                <label className="label text-xs" htmlFor="acc-journal">
                  {t('journalCode')}
                </label>
                <select
                  id="acc-journal"
                  name="journalCode"
                  className="select w-44"
                  defaultValue={journalCode}
                >
                  <option value="">{t('allJournals')}</option>
                  {JOURNALS.filter(Boolean).map((j) => (
                    <option key={j} value={j}>
                      {journalLabels[j]}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
            {tab === 'ledger' ? (
              <div>
                <label className="label text-xs" htmlFor="acc-account">
                  {t('accountFilter')}
                </label>
                <select
                  id="acc-account"
                  name="accountCode"
                  className="select w-60"
                  defaultValue={accountCode}
                >
                  <option value="">{tc('all')}</option>
                  {accounts.map((a) => (
                    <option key={a.code} value={a.code}>
                      {a.code} — {a.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
            <button type="submit" className="btn-secondary btn-md">
              {tc('filter')}
            </button>
          </form>
        </Card>
      ) : null}

      {content}
    </div>
  );
}
