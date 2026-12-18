import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { getCurrentTenant } from '@/lib/authz';
import { can } from '@/lib/rbac';
import { listInstruments } from '@/lib/services/payments';
import { listBankAccounts } from '@/lib/services/catalog';
import { formatCents } from '@/lib/money';
import { formatDisplayDate, formatDateOnly, todayDateOnly } from '@/lib/dates';
import { PageHeader, Card, CardContent, CardHeader, CardTitle, Badge, EmptyState } from '@/components/ui';
import { InstrumentActions } from '@/components/instrument-actions';
import { DepositSlipBuilder } from '@/components/deposit-slip-builder';
import { sp, type SearchParams } from '@/lib/search-params';
import { CalendarDays, List } from 'lucide-react';

export const dynamic = 'force-dynamic';

const STATUSES = ['', 'DRAFT', 'PORTFOLIO', 'DEPOSITED', 'COLLECTED', 'UNPAID', 'CANCELLED'] as const;
const TYPES = ['', 'CHEQUE', 'EFFET'] as const;
const DIRECTIONS = ['', 'RECEIVED', 'ISSUED'] as const;

function statusTone(status: string): 'neutral' | 'blue' | 'green' | 'red' | 'amber' {
  if (status === 'COLLECTED') return 'green';
  if (status === 'UNPAID' || status === 'CANCELLED') return 'red';
  if (status === 'DEPOSITED') return 'amber';
  if (status === 'PORTFOLIO') return 'blue';
  return 'neutral';
}

export default async function InstrumentsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { locale } = await params;
  const qs = await searchParams;
  setRequestLocale(locale);
  const t = await getTranslations('instruments');
  const tc = await getTranslations('common');
  const te = await getTranslations('enums');
  const tenant = await getCurrentTenant();
  const writable = can(tenant.role, 'instruments.write');
  const dtLocale = locale === 'ar' ? 'ar-MA-u-nu-latn' : locale === 'en' ? 'en-GB' : 'fr-FR';

  const statusRaw = sp(qs.status);
  const typeRaw = sp(qs.type);
  const directionRaw = sp(qs.direction);
  const status = (STATUSES as readonly string[]).includes(statusRaw) ? statusRaw : '';
  const type = (TYPES as readonly string[]).includes(typeRaw) ? typeRaw : '';
  const direction = (DIRECTIONS as readonly string[]).includes(directionRaw) ? directionRaw : '';
  const view = sp(qs.view) === 'calendar' ? 'calendar' : 'list';

  const today = todayDateOnly();
  const monthParam = sp(qs.month);
  const monthMatch = /^(\d{4})-(\d{2})$/.exec(monthParam);
  const calYear = monthMatch ? Number(monthMatch[1]) : today.getUTCFullYear();
  const calMonth = monthMatch ? Math.min(12, Math.max(1, Number(monthMatch[2]))) : today.getUTCMonth() + 1;

  const [instruments, banks] = await Promise.all([
    listInstruments(tenant.companyId, {
      status: status as never,
      type: type as never,
      direction: direction as never,
    }),
    listBankAccounts(tenant.companyId),
  ]);

  const filteredInstruments = instruments;
  const receivedSlipEligible = instruments.filter(
    (i) => i.direction === 'RECEIVED' && ['DRAFT', 'PORTFOLIO'].includes(i.status),
  );

  // Calendrier du mois
  const monthStart = Date.UTC(calYear, calMonth - 1, 1);
  const daysInMonth = new Date(Date.UTC(calYear, calMonth, 0)).getUTCDate();
  const firstWeekday = new Date(monthStart).getUTCDay(); // 0=dimanche
  const offset = (firstWeekday + 6) % 7; // lundi = 0
  const cells: (number | null)[] = [
    ...Array.from({ length: offset }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];
  while (cells.length % 7 !== 0) cells.push(null);
  const dueByDay = new Map<number, typeof instruments>();
  for (const i of instruments) {
    const y = i.dueDate.getUTCFullYear();
    const m = i.dueDate.getUTCMonth() + 1;
    const d = i.dueDate.getUTCDate();
    if (y === calYear && m === calMonth) {
      dueByDay.set(d, [...(dueByDay.get(d) ?? []), i]);
    }
  }
  const prevMonth =
    calMonth === 1 ? `${calYear - 1}-12` : `${calYear}-${String(calMonth - 1).padStart(2, '0')}`;
  const nextMonth =
    calMonth === 12 ? `${calYear + 1}-01` : `${calYear}-${String(calMonth + 1).padStart(2, '0')}`;
  const monthLabel = new Intl.DateTimeFormat(dtLocale, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(calYear, calMonth - 1, 15)));
  const todayIso = formatDateOnly(today);

  const filterHref = (over: Record<string, string>) => {
    const q = new URLSearchParams();
    const base = {
      status,
      type,
      direction,
      view,
      ...(view === 'calendar' ? { month: `${calYear}-${String(calMonth).padStart(2, '0')}` } : {}),
    };
    for (const [k, v] of Object.entries({ ...base, ...over })) if (v) q.set(k, v);
    return `/${locale}/instruments?${q.toString()}`;
  };

  const weekdayLabels =
    locale === 'ar'
      ? ['الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت', 'الأحد']
      : locale === 'en'
        ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
        : ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];

  return (
    <div>
      <PageHeader
        title={t('title')}
        subtitle={t('subtitle')}
        actions={
          <>
            <Link
              href={filterHref({ view: 'list' })}
              className={view === 'list' ? 'btn-primary btn-sm' : 'btn-outline btn-sm'}
            >
              <List className="h-4 w-4" aria-hidden /> {t('viewModeList')}
            </Link>
            <Link
              href={filterHref({ view: 'calendar' })}
              className={view === 'calendar' ? 'btn-primary btn-sm' : 'btn-outline btn-sm'}
            >
              <CalendarDays className="h-4 w-4" aria-hidden /> {t('viewModeCalendar')}
            </Link>
          </>
        }
      />

      <Card className="mb-4 p-3">
        <form method="get" className="flex flex-wrap items-end gap-3">
          <input type="hidden" name="view" value={view} />
          {view === 'calendar' ? (
            <input type="hidden" name="month" value={`${calYear}-${String(calMonth).padStart(2, '0')}`} />
          ) : null}
          <div>
            <label className="label text-xs" htmlFor="ins-status">
              {t('status')}
            </label>
            <select id="ins-status" name="status" defaultValue={status} className="select w-44">
              <option value="">{t('allStatuses')}</option>
              {STATUSES.filter(Boolean).map((s) => (
                <option key={s} value={s}>
                  {te(`instrumentStatus.${s}` as never)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label text-xs" htmlFor="ins-type">
              {t('type')}
            </label>
            <select id="ins-type" name="type" defaultValue={type} className="select w-36">
              <option value="">{t('allTypes')}</option>
              <option value="CHEQUE">{te('instrumentType.CHEQUE')}</option>
              <option value="EFFET">{te('instrumentType.EFFET')}</option>
            </select>
          </div>
          <div>
            <label className="label text-xs" htmlFor="ins-direction">
              {t('direction')}
            </label>
            <select id="ins-direction" name="direction" defaultValue={direction} className="select w-36">
              <option value="">{t('allDirections')}</option>
              <option value="RECEIVED">{t('received')}</option>
              <option value="ISSUED">{t('issued')}</option>
            </select>
          </div>
          <button type="submit" className="btn-secondary btn-md">
            {tc('filter')}
          </button>
          {status || type || direction ? (
            <Link href={filterHref({ status: '', type: '', direction: '' })} className="btn-ghost btn-md">
              {tc('reset')}
            </Link>
          ) : null}
        </form>
      </Card>

      {view === 'calendar' ? (
        <Card data-testid="instruments-calendar">
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle>
              {t('calendarTitle')} — <span className="capitalize">{monthLabel}</span>
            </CardTitle>
            <div className="flex gap-1">
              <Link href={filterHref({ view: 'calendar', month: prevMonth })} className="btn-outline btn-sm">
                ←
              </Link>
              <Link
                href={filterHref({
                  view: 'calendar',
                  month: `${today.getUTCFullYear()}-${String(today.getUTCMonth() + 1).padStart(2, '0')}`,
                })}
                className="btn-ghost btn-sm"
              >
                {tc('month')}
              </Link>
              <Link href={filterHref({ view: 'calendar', month: nextMonth })} className="btn-outline btn-sm">
                →
              </Link>
            </div>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <div className="grid min-w-[720px] grid-cols-7 gap-1">
              {weekdayLabels.map((d) => (
                <div key={d} className="pb-1 text-center text-xs font-semibold text-muted-foreground">
                  {d}
                </div>
              ))}
              {cells.map((day, idx) => {
                if (day === null)
                  return (
                    <div key={`empty-${idx}`} className="min-h-24 rounded border border-dashed bg-muted/20" />
                  );
                const iso = `${calYear}-${String(calMonth).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                const items = dueByDay.get(day) ?? [];
                return (
                  <div
                    key={iso}
                    className={`min-h-24 rounded border p-1 text-xs ${iso === todayIso ? 'border-primary bg-primary/5' : ''}`}
                    data-testid={`cal-day-${iso}`}
                  >
                    <p
                      className={`mb-1 text-end font-medium ${iso === todayIso ? 'text-primary' : 'text-muted-foreground'}`}
                    >
                      {day}
                    </p>
                    <div className="space-y-1">
                      {items.map((i) => (
                        <div
                          key={i.id}
                          className={`truncate rounded px-1 py-0.5 text-[10px] ${
                            i.direction === 'RECEIVED'
                              ? 'bg-primary/10 text-primary'
                              : 'bg-warning/10 text-warning'
                          }`}
                          title={`${te(`instrumentType.${i.type}` as never)} n° ${i.number} — ${i.partnerName} — ${formatCents(i.amountCents, locale)}`}
                        >
                          {te(`instrumentType.${i.type}` as never)} {i.number} ·{' '}
                          {formatCents(i.amountCents, locale).replace(/\s?MAD/, '')}
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
            {dueByDay.size === 0 ? (
              <p className="mt-4 text-center text-sm text-muted-foreground">{t('noDueThisMonth')}</p>
            ) : null}
          </CardContent>
        </Card>
      ) : (
        <>
          {filteredInstruments.length === 0 ? (
            <EmptyState title={t('empty')} hint={t('emptyHint')} />
          ) : (
            <Card className="overflow-x-auto">
              <table className="table" data-testid="instruments-table">
                <thead>
                  <tr>
                    <th>{t('type')}</th>
                    <th>{t('number')}</th>
                    <th>{t('partner')}</th>
                    <th>{t('direction')}</th>
                    <th>{t('dueDate')}</th>
                    <th className="text-end">{t('amount')}</th>
                    <th>{t('status')}</th>
                    <th>{t('events')}</th>
                    {writable ? <th>{t('actions')}</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {filteredInstruments.map((i) => (
                    <tr key={i.id}>
                      <td>
                        <span className="font-medium">{te(`instrumentType.${i.type}` as never)}</span>
                        {i.bankName ? <p className="text-xs text-muted-foreground">{i.bankName}</p> : null}
                      </td>
                      <td className="font-medium">{i.number}</td>
                      <td>
                        <p>{i.partnerName}</p>
                        {i.feesCents > 0 ? (
                          <p className="text-xs text-destructive">
                            {t('fees')} : {formatCents(i.feesCents, locale)}
                          </p>
                        ) : null}
                      </td>
                      <td className="text-xs">{t(i.direction === 'RECEIVED' ? 'received' : 'issued')}</td>
                      <td className="whitespace-nowrap text-xs">{formatDisplayDate(i.dueDate, dtLocale)}</td>
                      <td className="text-end tabular-nums font-medium">
                        {formatCents(i.amountCents, locale)}
                      </td>
                      <td>
                        <Badge tone={statusTone(i.status)}>
                          {te(`instrumentStatus.${i.status}` as never)}
                        </Badge>
                      </td>
                      <td>
                        {i.events.length === 0 ? (
                          <span className="text-xs text-muted-foreground">—</span>
                        ) : (
                          <ol className="space-y-0.5 text-[11px] text-muted-foreground">
                            {i.events.map((ev) => (
                              <li key={ev.id}>
                                {ev.fromStatus
                                  ? `${te(`instrumentStatus.${ev.fromStatus}` as never)} → `
                                  : ''}
                                {te(`instrumentStatus.${ev.toStatus}` as never)}
                                <span className="block">{formatDisplayDate(ev.createdAt, dtLocale)}</span>
                              </li>
                            ))}
                          </ol>
                        )}
                      </td>
                      {writable ? (
                        <td className="min-w-56">
                          <InstrumentActions
                            instrumentId={i.id}
                            status={i.status as never}
                            banks={banks.map((b) => ({ id: b.id, label: b.label, bankName: b.bankName }))}
                          />
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          )}
        </>
      )}

      {view === 'list' && receivedSlipEligible.length > 0 ? (
        <Card className="mt-6">
          <CardHeader>
            <CardTitle>{t('depositSlip')}</CardTitle>
          </CardHeader>
          <CardContent>
            <DepositSlipBuilder
              instruments={receivedSlipEligible.map((i) => ({
                id: i.id,
                type: i.type,
                number: i.number,
                partnerName: i.partnerName,
                dueDate: formatDateOnly(i.dueDate),
                amountCents: i.amountCents,
                status: i.status,
                direction: i.direction,
              }))}
              banks={banks.map((b) => ({ id: b.id, label: b.label, bankName: b.bankName }))}
              locale={locale}
            />
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
