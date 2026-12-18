'use client';

import { useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { formatCents } from '@/lib/money';
import { createPaymentAction, getPayableDocumentsAction, type PayableDocDto } from '@/app/actions/payments';

export interface PayPartner {
  id: string;
  name: string;
  type: 'CLIENT' | 'SUPPLIER';
}

export interface PayBank {
  id: string;
  label: string;
  bankName: string | null;
  rib: string;
  isDefault: boolean;
}

const METHODS = ['CASH', 'CHEQUE', 'EFFET', 'VIREMENT', 'CARTE'] as const;
type Method = (typeof METHODS)[number];

export function PaymentForm({
  locale,
  partners,
  banks,
  today,
  initialPartnerId = '',
  initialDirection = 'INBOUND',
  cashLimitMode,
}: {
  locale: string;
  partners: PayPartner[];
  banks: PayBank[];
  today: string;
  initialPartnerId?: string;
  initialDirection?: 'INBOUND' | 'OUTBOUND';
  cashLimitMode?: 'WARN' | 'BLOCK' | null;
}) {
  const t = useTranslations();
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);

  const [direction, setDirection] = useState<'INBOUND' | 'OUTBOUND'>(initialDirection);
  const [partnerId, setPartnerId] = useState(initialPartnerId);
  const [date, setDate] = useState(today);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<Method>('CASH');
  const [reference, setReference] = useState('');
  const [bankAccountId, setBankAccountId] = useState(banks.find((b) => b.isDefault)?.id ?? '');
  const [notes, setNotes] = useState('');
  const [instrumentNumber, setInstrumentNumber] = useState('');
  const [instrumentBank, setInstrumentBank] = useState('');
  const [instrumentDueDate, setInstrumentDueDate] = useState('');
  const [docs, setDocs] = useState<PayableDocDto[]>([]);
  const [loadingDocs, setLoadingDocs] = useState(false);
  const [alloc, setAlloc] = useState<Record<string, string>>({});

  const eligiblePartners = useMemo(
    () => partners.filter((p) => p.type === (direction === 'INBOUND' ? 'CLIENT' : 'SUPPLIER')),
    [partners, direction],
  );

  const amountCents = useMemo(() => {
    const raw = amount.trim().replace(',', '.');
    if (!/^\d{1,12}(\.\d{1,2})?$/.test(raw)) return 0;
    return Math.round(Number(raw) * 100);
  }, [amount]);

  const allocatedCents = useMemo(() => {
    let total = 0;
    for (const v of Object.values(alloc)) {
      const raw = v.trim().replace(',', '.');
      if (/^\d{1,12}(\.\d{1,2})?$/.test(raw)) total += Math.round(Number(raw) * 100);
    }
    return total;
  }, [alloc]);

  const unallocatedCents = amountCents - allocatedCents;

  function errText(key: string): string {
    try {
      return t(key as never);
    } catch {
      return key;
    }
  }

  async function loadDocs(pid: string, dir: 'INBOUND' | 'OUTBOUND') {
    if (!pid) {
      setDocs([]);
      return;
    }
    setLoadingDocs(true);
    try {
      const res = await getPayableDocumentsAction(pid, dir);
      if (res.ok) setDocs(res.data);
      else setDocs([]);
    } catch {
      setDocs([]);
    } finally {
      setLoadingDocs(false);
    }
  }

  function onPartnerChange(pid: string) {
    setPartnerId(pid);
    setAlloc({});
    void loadDocs(pid, direction);
  }

  function onDirectionChange(dir: 'INBOUND' | 'OUTBOUND') {
    setDirection(dir);
    setPartnerId('');
    setDocs([]);
    setAlloc({});
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setWarning(null);
    setSuccess(null);
    setPending(true);
    try {
      const allocations = Object.entries(alloc)
        .filter(([, v]) => v.trim() !== '' && v.trim() !== '0')
        .map(([documentId, v]) => ({ documentId, amount: v.trim() }));
      const input = {
        direction,
        partnerId,
        date,
        amount: amount.trim(),
        method,
        reference,
        bankAccountId: bankAccountId || '',
        notes,
        instrumentNumber: method === 'CHEQUE' || method === 'EFFET' ? instrumentNumber : '',
        instrumentBank: method === 'CHEQUE' || method === 'EFFET' ? instrumentBank : '',
        instrumentDueDate: method === 'CHEQUE' || method === 'EFFET' ? instrumentDueDate : '',
        allocations,
      };
      const res = await createPaymentAction(input);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      if (res.data.warning) {
        setWarning(res.data.warning);
      }
      if (res.data.warning) {
        // Affichage de l'avertissement puis redirection
        window.setTimeout(() => {
          window.location.assign(`/${locale}/payments`);
        }, 900);
      } else {
        window.location.assign(`/${locale}/payments`);
      }
    } catch (err) {
      const digest = (err as { digest?: string } | null)?.digest;
      if (typeof digest === 'string' && digest.startsWith('NEXT_REDIRECT')) throw err;
      setError('errors.unexpected');
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={submit} data-testid="payment-form" noValidate>
      {error ? (
        <div className="alert-error mb-3" role="alert" data-testid="form-error">
          {errText(error)}
        </div>
      ) : null}
      {warning ? (
        <div className="alert-warning mb-3" role="status" data-testid="form-warning">
          {errText(warning)}
        </div>
      ) : null}
      {success ? <div className="alert-success mb-3">{success}</div> : null}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div>
          <label className="label" htmlFor="pay-direction">
            {t('payments.direction')}
          </label>
          <select
            id="pay-direction"
            className="select"
            value={direction}
            onChange={(e) => onDirectionChange(e.target.value as 'INBOUND' | 'OUTBOUND')}
            data-testid="payment-direction"
          >
            <option value="INBOUND">{t('payments.inbound')}</option>
            <option value="OUTBOUND">{t('payments.outbound')}</option>
          </select>
        </div>
        <div>
          <label className="label" htmlFor="pay-partner">
            {t('payments.colPartner')}
          </label>
          <select
            id="pay-partner"
            className="select"
            value={partnerId}
            onChange={(e) => onPartnerChange(e.target.value)}
            required
            data-testid="payment-partner"
          >
            <option value="">{t('payments.selectPartner')}</option>
            {eligiblePartners.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="pay-date">
            {t('payments.date')}
          </label>
          <input
            id="pay-date"
            type="date"
            className="input"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            required
            data-testid="payment-date"
          />
        </div>
        <div>
          <label className="label" htmlFor="pay-amount">
            {t('payments.amount')}
          </label>
          <input
            id="pay-amount"
            className="input"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            required
            placeholder="0.00"
            data-testid="payment-amount"
          />
        </div>
        <div>
          <label className="label" htmlFor="pay-method">
            {t('payments.method')}
          </label>
          <select
            id="pay-method"
            className="select"
            value={method}
            onChange={(e) => setMethod(e.target.value as Method)}
            data-testid="payment-method"
          >
            {METHODS.map((m) => (
              <option key={m} value={m}>
                {t(`enums.paymentMethod.${m}` as never)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="pay-bank">
            {t('payments.bankAccount')}
          </label>
          <select
            id="pay-bank"
            className="select"
            value={bankAccountId}
            onChange={(e) => setBankAccountId(e.target.value)}
          >
            <option value="">{t('payments.noBankAccount')}</option>
            {banks.map((b) => (
              <option key={b.id} value={b.id}>
                {b.label} — {b.bankName ?? ''} {b.rib.slice(-4)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="pay-ref">
            {t('payments.reference')}
          </label>
          <input
            id="pay-ref"
            className="input"
            value={reference}
            onChange={(e) => setReference(e.target.value)}
            maxLength={80}
          />
        </div>
        {method === 'CASH' && cashLimitMode ? (
          <div className="alert-info text-xs sm:col-span-2 lg:col-span-1">{t('settings.cashLimitHint')}</div>
        ) : null}
      </div>

      {method === 'CHEQUE' || method === 'EFFET' ? (
        <fieldset className="mt-4 rounded-lg border p-3">
          <legend className="px-1 text-sm font-medium">{t(`enums.paymentMethod.${method}` as never)}</legend>
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="label" htmlFor="pay-ins-num">
                {t('payments.instrumentNumber')}
              </label>
              <input
                id="pay-ins-num"
                className="input"
                value={instrumentNumber}
                onChange={(e) => setInstrumentNumber(e.target.value)}
                required
                data-testid="payment-instrument-number"
              />
            </div>
            <div>
              <label className="label" htmlFor="pay-ins-bank">
                {t('payments.instrumentBank')}
              </label>
              <input
                id="pay-ins-bank"
                className="input"
                value={instrumentBank}
                onChange={(e) => setInstrumentBank(e.target.value)}
              />
            </div>
            <div>
              <label className="label" htmlFor="pay-ins-due">
                {t('payments.instrumentDueDate')}
              </label>
              <input
                id="pay-ins-due"
                type="date"
                className="input"
                value={instrumentDueDate}
                onChange={(e) => setInstrumentDueDate(e.target.value)}
                required
                data-testid="payment-instrument-due"
              />
            </div>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">{t('payments.instrumentHint')}</p>
        </fieldset>
      ) : null}

      <div className="mt-6">
        <h2 className="mb-2 text-base font-semibold">{t('payments.allocations')}</h2>
        {!partnerId ? (
          <p className="text-sm text-muted-foreground">{t('documents.selectPartnerFirst')}</p>
        ) : loadingDocs ? (
          <p className="text-sm text-muted-foreground">{t('common.loading')}</p>
        ) : docs.length === 0 ? (
          <p className="text-sm text-muted-foreground" data-testid="no-open-invoices">
            {t('payments.noInvoices')}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="table">
              <thead>
                <tr>
                  <th>{t('payments.invoiceNumber')}</th>
                  <th>{t('common.dueDate')}</th>
                  <th className="text-end">{t('payments.balanceDue')}</th>
                  <th className="w-40">{t('payments.allocationAmount')}</th>
                </tr>
              </thead>
              <tbody>
                {docs.map((d) => (
                  <tr key={d.id}>
                    <td className="font-medium">{d.number ?? '—'}</td>
                    <td>{d.dueDate ?? d.issueDate}</td>
                    <td className="text-end tabular-nums">{formatCents(d.balanceDueCents, locale)}</td>
                    <td>
                      <input
                        className="input"
                        inputMode="decimal"
                        value={alloc[d.id] ?? ''}
                        onChange={(e) => setAlloc((prev) => ({ ...prev, [d.id]: e.target.value }))}
                        placeholder="0.00"
                        data-testid={`allocation-${d.id}`}
                        aria-label={`${t('payments.allocationAmount')} ${d.number ?? ''}`}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm">
          <span className="text-muted-foreground">{t('payments.overpaymentHint')}</span>
          <span className={unallocatedCents < 0 ? 'font-semibold text-destructive' : 'font-medium'}>
            {t('payments.unallocated')} : {formatCents(unallocatedCents, locale)}
          </span>
        </div>
      </div>

      <div className="mt-4">
        <label className="label" htmlFor="pay-notes">
          {t('payments.notes')}
        </label>
        <textarea
          id="pay-notes"
          className="textarea"
          rows={2}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          maxLength={500}
        />
      </div>

      <div className="mt-5 flex justify-end gap-2">
        <button
          type="button"
          className="btn-outline btn-md"
          onClick={() => router.push(`/${locale}/payments`)}
          disabled={pending}
        >
          {t('common.cancel')}
        </button>
        <button type="submit" className="btn-primary btn-md" disabled={pending} data-testid="payment-submit">
          {pending ? t('common.loading') : t('payments.save')}
        </button>
      </div>
    </form>
  );
}
