'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { transitionInstrumentAction } from '@/app/actions/payments';

export type InstrumentStatusUI = 'DRAFT' | 'PORTFOLIO' | 'DEPOSITED' | 'COLLECTED' | 'UNPAID' | 'CANCELLED';

const TRANSITIONS: Record<InstrumentStatusUI, InstrumentStatusUI[]> = {
  DRAFT: ['PORTFOLIO', 'CANCELLED'],
  PORTFOLIO: ['DEPOSITED', 'UNPAID', 'CANCELLED'],
  DEPOSITED: ['COLLECTED', 'UNPAID'],
  UNPAID: [],
  COLLECTED: [],
  CANCELLED: [],
};

const LABEL_KEYS: Record<InstrumentStatusUI, string> = {
  DRAFT: 'enums.instrumentStatus.DRAFT',
  PORTFOLIO: 'instruments.toPortfolio',
  DEPOSITED: 'instruments.toDeposited',
  COLLECTED: 'instruments.toCollected',
  UNPAID: 'instruments.toUnpaid',
  CANCELLED: 'instruments.toCancelled',
};

export function InstrumentActions({
  instrumentId,
  status,
  banks,
}: {
  instrumentId: string;
  status: InstrumentStatusUI;
  banks: { id: string; label: string; bankName: string | null }[];
}) {
  const t = useTranslations();
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bankAccountId, setBankAccountId] = useState(banks.find((b) => b.id)?.id ?? '');
  const [fees, setFees] = useState('');
  const [note, setNote] = useState('');

  const allowed = TRANSITIONS[status];
  if (allowed.length === 0) return null;

  function errText(key: string): string {
    try {
      return t(key as never);
    } catch {
      return key;
    }
  }

  async function go(to: InstrumentStatusUI) {
    const statusLabel = t(`enums.instrumentStatus.${to}` as never);
    if (!window.confirm(t('instruments.confirmTransition', { status: statusLabel }))) return;
    setError(null);
    setPending(true);
    try {
      const res = await transitionInstrumentAction({
        instrumentId,
        to,
        note: note || undefined,
        fees: fees || undefined,
        bankAccountId: to === 'DEPOSITED' && bankAccountId ? bankAccountId : undefined,
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setFees('');
      setNote('');
      router.refresh();
    } catch {
      setError('errors.unexpected');
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-2" data-testid={`instrument-actions-${instrumentId}`}>
      {error ? (
        <p className="text-xs text-destructive" role="alert">
          {errText(error)}
        </p>
      ) : null}
      <div className="flex flex-wrap items-end gap-2">
        {allowed.includes('DEPOSITED') && banks.length > 0 ? (
          <label className="text-xs">
            <span className="label text-[11px]">{t('payments.bankAccount')}</span>
            <select
              className="select h-8 max-w-[160px] text-xs"
              value={bankAccountId}
              onChange={(e) => setBankAccountId(e.target.value)}
            >
              {banks.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.label}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {allowed.includes('UNPAID') ? (
          <label className="text-xs">
            <span className="label text-[11px]">{t('instruments.fees')}</span>
            <input
              className="input h-8 w-24 text-xs"
              inputMode="decimal"
              value={fees}
              onChange={(e) => setFees(e.target.value)}
              placeholder="0.00"
            />
          </label>
        ) : null}
        <label className="text-xs">
          <span className="label text-[11px]">{t('instruments.note')}</span>
          <input
            className="input h-8 w-32 text-xs"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={300}
          />
        </label>
        {allowed.map((to) => (
          <button
            key={to}
            type="button"
            disabled={pending}
            onClick={() => go(to)}
            className={`btn-sm ${to === 'UNPAID' || to === 'CANCELLED' ? 'btn-outline text-destructive' : 'btn-primary'}`}
            data-testid={`transition-${to}-${instrumentId}`}
          >
            {t(LABEL_KEYS[to] as never)}
          </button>
        ))}
      </div>
    </div>
  );
}
