'use client';

import { useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { formatCents } from '@/lib/money';

export interface SlipInstrument {
  id: string;
  type: 'CHEQUE' | 'EFFET';
  number: string;
  partnerName: string;
  dueDate: string;
  amountCents: number;
  status: string;
  direction: 'RECEIVED' | 'ISSUED';
}

export interface SlipBank {
  id: string;
  label: string;
  bankName: string | null;
}

export function DepositSlipBuilder({
  instruments,
  banks,
  locale,
}: {
  instruments: SlipInstrument[];
  banks: SlipBank[];
  locale: string;
}) {
  const t = useTranslations();
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [bankId, setBankId] = useState(banks.find((b) => b.id)?.id ?? '');
  const [depositDate, setDepositDate] = useState(new Date().toISOString().slice(0, 10));

  const chosen = useMemo(() => instruments.filter((i) => selected[i.id]), [instruments, selected]);
  const total = useMemo(() => chosen.reduce((acc, i) => acc + i.amountCents, 0), [chosen]);

  function toggle(id: string) {
    setSelected((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  function openSlip() {
    if (chosen.length === 0) return;
    const q = new URLSearchParams();
    for (const c of chosen) q.append('ids', c.id);
    if (bankId) q.set('bankAccountId', bankId);
    if (depositDate) q.set('date', depositDate);
    q.set('lang', locale);
    window.open(`/api/instruments/deposit-slip?${q.toString()}`, '_blank', 'noopener,noreferrer');
  }

  if (instruments.length === 0) {
    return <p className="text-sm text-muted-foreground">{t('instruments.empty')}</p>;
  }

  return (
    <div className="space-y-3" data-testid="deposit-slip-builder">
      <div className="overflow-x-auto">
        <table className="table">
          <thead>
            <tr>
              <th className="w-10">{t('instruments.selectForSlip')}</th>
              <th>{t('instruments.type')}</th>
              <th>{t('instruments.number')}</th>
              <th>{t('instruments.partner')}</th>
              <th>{t('instruments.dueDate')}</th>
              <th>{t('instruments.status')}</th>
              <th className="text-end">{t('instruments.amount')}</th>
            </tr>
          </thead>
          <tbody>
            {instruments.map((i) => (
              <tr key={i.id}>
                <td>
                  <input
                    type="checkbox"
                    checked={Boolean(selected[i.id])}
                    onChange={() => toggle(i.id)}
                    aria-label={`${t('instruments.selectForSlip')} ${i.number}`}
                    data-testid={`slip-select-${i.id}`}
                  />
                </td>
                <td>{t(`enums.instrumentType.${i.type}` as never)}</td>
                <td className="font-medium">{i.number}</td>
                <td>{i.partnerName}</td>
                <td className="text-xs">{i.dueDate}</td>
                <td className="text-xs">{t(`enums.instrumentStatus.${i.status}` as never)}</td>
                <td className="text-end tabular-nums">{formatCents(i.amountCents, locale)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        {banks.length > 0 ? (
          <div>
            <label className="label text-xs" htmlFor="slip-bank">
              {t('instruments.bank')}
            </label>
            <select
              id="slip-bank"
              className="select w-56"
              value={bankId}
              onChange={(e) => setBankId(e.target.value)}
            >
              {banks.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.label} {b.bankName ? `— ${b.bankName}` : ''}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <p className="text-xs text-warning">{t('instruments.noBankAccountWarning')}</p>
        )}
        <div>
          <label className="label text-xs" htmlFor="slip-date">
            {t('instruments.depositDate')}
          </label>
          <input
            id="slip-date"
            type="date"
            className="input w-44"
            value={depositDate}
            onChange={(e) => setDepositDate(e.target.value)}
          />
        </div>
        <div className="ms-auto text-end">
          <p className="text-xs text-muted-foreground">{t('instruments.totalSelected')}</p>
          <p className="text-lg font-bold tabular-nums" data-testid="slip-total">
            {formatCents(total, locale)}
          </p>
        </div>
        <button
          type="button"
          className="btn-primary btn-md"
          disabled={chosen.length === 0}
          onClick={openSlip}
          data-testid="open-deposit-slip"
        >
          {t('instruments.depositSlipPdf')}
        </button>
      </div>
    </div>
  );
}
