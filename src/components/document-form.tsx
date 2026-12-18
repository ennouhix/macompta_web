'use client';

import { useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import {
  computeLineAmounts,
  computeDocumentTotals,
  formatCents,
  parseQuantityToMilli,
  parseAmountToCents,
  type ComputedTotals,
} from '@/lib/money';
import {
  createDocumentAction,
  createAndValidateDocumentAction,
  updateDocumentAction,
  updateAndValidateDocumentAction,
} from '@/app/actions/documents';

export interface DocFormPartner {
  id: string;
  name: string;
  type: 'CLIENT' | 'SUPPLIER';
}

export interface DocFormTax {
  id: string;
  name: string;
  rateBps: number;
  ratePercent: string;
  kind: 'COLLECTED' | 'DEDUCTIBLE';
  category: 'STANDARD' | 'EXEMPT_NO_CREDIT' | 'EXEMPT_WITH_CREDIT' | 'OUT_OF_SCOPE';
}

export interface DocFormProduct {
  id: string;
  name: string;
  description: string | null;
  priceHt: string;
  unit: string;
  taxId: string | null;
}

export interface DocFormInvoice {
  id: string;
  number: string | null;
  partnerId: string;
  partnerName: string;
}

export interface DocFormLine {
  description: string;
  unit: string;
  quantity: string;
  priceHt: string;
  discount: string;
  taxId: string;
  isAsset: boolean;
}

export interface DocFormInitial {
  id: string;
  type: DocType;
  partnerId: string;
  issueDate: string;
  dueDate: string;
  notes: string;
  paymentTerms: string;
  latePenaltyNote: string;
  originalInvoiceId: string | null;
  lines: DocFormLine[];
}

export type DocType = 'QUOTE' | 'INVOICE' | 'CREDIT_NOTE' | 'PURCHASE_ORDER' | 'PURCHASE_INVOICE';

const SALES_TYPES: DocType[] = ['QUOTE', 'INVOICE', 'CREDIT_NOTE'];
const TYPES: DocType[] = ['QUOTE', 'INVOICE', 'CREDIT_NOTE', 'PURCHASE_ORDER', 'PURCHASE_INVOICE'];

export function DocumentForm({
  locale,
  partners,
  taxes,
  products,
  invoices,
  initial,
  defaultIssueDate,
  defaultDueDate,
  defaultPaymentTerms,
  defaultType = 'INVOICE',
  defaultPartnerId = '',
}: {
  locale: string;
  partners: DocFormPartner[];
  taxes: DocFormTax[];
  products: DocFormProduct[];
  invoices: DocFormInvoice[];
  initial?: DocFormInitial;
  defaultIssueDate: string;
  defaultDueDate: string;
  defaultPaymentTerms: string;
  defaultType?: DocType;
  defaultPartnerId?: string;
}) {
  const t = useTranslations();
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [type, setType] = useState<DocType>(initial?.type ?? defaultType);
  const [partnerId, setPartnerId] = useState(initial?.partnerId ?? defaultPartnerId);
  const [issueDate, setIssueDate] = useState(initial?.issueDate ?? defaultIssueDate);
  const [dueDate, setDueDate] = useState(initial?.dueDate ?? defaultDueDate);
  const [paymentTerms, setPaymentTerms] = useState(initial?.paymentTerms ?? defaultPaymentTerms);
  const [latePenaltyNote, setLatePenaltyNote] = useState(initial?.latePenaltyNote ?? '');
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [originalInvoiceId, setOriginalInvoiceId] = useState(initial?.originalInvoiceId ?? '');

  const kind: 'COLLECTED' | 'DEDUCTIBLE' = SALES_TYPES.includes(type) ? 'COLLECTED' : 'DEDUCTIBLE';
  const partnerType = SALES_TYPES.includes(type) ? 'CLIENT' : 'SUPPLIER';
  const eligibleTaxes = useMemo(
    () => taxes.filter((x) => x.kind === kind && x.category != null),
    [taxes, kind],
  );
  const eligiblePartners = useMemo(
    () => partners.filter((p) => p.type === partnerType),
    [partners, partnerType],
  );
  const defaultTaxId = eligibleTaxes.find((x) => x.category === 'STANDARD')?.id ?? eligibleTaxes[0]?.id ?? '';

  const makeEmptyLine = (): DocFormLine => ({
    description: '',
    unit: 'U',
    quantity: '1',
    priceHt: '0',
    discount: '0',
    taxId: defaultTaxId,
    isAsset: false,
  });

  const [lines, setLines] = useState<DocFormLine[]>(
    initial?.lines?.length
      ? initial.lines.map((l) => ({ ...l, isAsset: l.isAsset ?? false }))
      : [{ ...makeEmptyLine(), taxId: defaultTaxId }],
  );

  // Si le type change, s'assurer que la taxe de chaque ligne appartient au bon kind
  function onTypeChange(next: DocType) {
    setType(next);
    const nextKind: 'COLLECTED' | 'DEDUCTIBLE' = SALES_TYPES.includes(next) ? 'COLLECTED' : 'DEDUCTIBLE';
    const nextTaxes = taxes.filter((x) => x.kind === nextKind);
    const fallback = nextTaxes.find((x) => x.category === 'STANDARD')?.id ?? nextTaxes[0]?.id ?? '';
    setLines((prev) =>
      prev.map((l) => (nextTaxes.some((x) => x.id === l.taxId) ? l : { ...l, taxId: fallback })),
    );
    setOriginalInvoiceId('');
    if (next === 'CREDIT_NOTE') {
      // le tiers doit rester un client ; on conserve si compatible
    }
  }

  function updateLine(index: number, patch: Partial<DocFormLine>) {
    setLines((prev) => prev.map((l, i) => (i === index ? { ...l, ...patch } : l)));
  }

  function applyProduct(index: number, productId: string) {
    const p = products.find((x) => x.id === productId);
    if (!p) return;
    const taxOk = eligibleTaxes.some((x) => x.id === p.taxId);
    updateLine(index, {
      description: p.description || p.name,
      unit: p.unit || 'U',
      priceHt: p.priceHt,
      taxId: taxOk && p.taxId ? p.taxId : defaultTaxId,
    });
  }

  const totals: ComputedTotals | null = useMemo(() => {
    try {
      const computed = lines.map((l) => {
        const tax = taxes.find((x) => x.id === l.taxId) ?? eligibleTaxes[0];
        if (!tax) throw new Error('no-tax');
        const priceHtCents = parseAmountToCents(l.priceHt || '0');
        const quantityMilli = parseQuantityToMilli(l.quantity || '0');
        const discountBps =
          l.discount && l.discount.trim() !== '' ? Math.round(Number(l.discount.replace(',', '.')) * 100) : 0;
        const am = computeLineAmounts({
          priceHtCents,
          quantityMilli,
          discountBps,
          taxRateBps: tax.rateBps,
          taxCategory: tax.category,
        });
        return {
          taxName: tax.name,
          taxRateBps: tax.rateBps,
          taxCategory: tax.category,
          taxKind: tax.kind,
          rubriqueCode: '',
          ...am,
        };
      });
      return computeDocumentTotals(computed);
    } catch {
      return null;
    }
  }, [lines, taxes, eligibleTaxes]);

  const originalInvoices = useMemo(
    () => invoices.filter((inv) => !partnerId || inv.partnerId === partnerId),
    [invoices, partnerId],
  );

  function buildInput() {
    return {
      type,
      partnerId,
      issueDate,
      dueDate: dueDate || '',
      notes,
      paymentTerms,
      latePenaltyNote,
      originalInvoiceId: type === 'CREDIT_NOTE' && originalInvoiceId ? originalInvoiceId : undefined,
      lines: lines.map((l) => ({
        description: l.description,
        unit: l.unit || 'U',
        quantity: l.quantity,
        priceHt: l.priceHt,
        discount: l.discount || '0',
        taxId: l.taxId,
        isAsset: Boolean(l.isAsset),
      })),
    };
  }

  function errText(key: string): string {
    try {
      return t(key as never);
    } catch {
      return key;
    }
  }

  async function submit(validate: boolean) {
    setError(null);
    setPending(true);
    try {
      const input = buildInput();
      let res;
      if (initial) {
        res = validate
          ? await updateAndValidateDocumentAction(initial.id, input)
          : await updateDocumentAction(initial.id, input);
      } else {
        res = validate ? await createAndValidateDocumentAction(input) : await createDocumentAction(input);
      }
      if (!res.ok) {
        setError(res.error);
        return;
      }
      const id = res.data && 'id' in res.data ? res.data.id : (initial?.id ?? '');
      window.location.assign(`/${locale}/documents/${id}`);
    } catch (err) {
      const digest = (err as { digest?: string } | null)?.digest;
      if (typeof digest === 'string' && digest.startsWith('NEXT_REDIRECT')) throw err;
      setError('errors.unexpected');
    } finally {
      setPending(false);
    }
  }

  return (
    <form
      data-testid="document-form"
      onSubmit={(e) => {
        e.preventDefault();
        submit(false);
      }}
      noValidate
    >
      {error ? (
        <div className="alert-error mb-3" role="alert" data-testid="form-error">
          {errText(error)}
        </div>
      ) : null}

      <div className="grid gap-4 md:grid-cols-3">
        <div>
          <label className="label" htmlFor="doc-type">
            {t('documents.type')}
          </label>
          <select
            id="doc-type"
            name="type"
            className="select"
            value={type}
            disabled={Boolean(initial)}
            onChange={(e) => onTypeChange(e.target.value as DocType)}
            data-testid="doc-type"
          >
            {TYPES.map((ty) => (
              <option key={ty} value={ty}>
                {t(`enums.docType.${ty}` as never)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="doc-partner">
            {t('documents.partner')}
          </label>
          <select
            id="doc-partner"
            name="partnerId"
            className="select"
            value={partnerId}
            onChange={(e) => {
              setPartnerId(e.target.value);
              setOriginalInvoiceId('');
            }}
            required
            data-testid="doc-partner"
          >
            <option value="">{t('documents.selectPartner')}</option>
            {eligiblePartners.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
        {type === 'CREDIT_NOTE' ? (
          <div>
            <label className="label" htmlFor="doc-original">
              {t('documents.originalInvoice')}
            </label>
            <select
              id="doc-original"
              name="originalInvoiceId"
              className="select"
              value={originalInvoiceId}
              onChange={(e) => setOriginalInvoiceId(e.target.value)}
              data-testid="doc-original-invoice"
            >
              <option value="">{t('documents.select')}</option>
              {originalInvoices.map((inv) => (
                <option key={inv.id} value={inv.id}>
                  {inv.number ?? '—'} — {inv.partnerName}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        <div>
          <label className="label" htmlFor="doc-issue">
            {t('documents.issueDate')}
          </label>
          <input
            id="doc-issue"
            name="issueDate"
            type="date"
            className="input"
            value={issueDate}
            onChange={(e) => setIssueDate(e.target.value)}
            required
            data-testid="doc-issue-date"
          />
        </div>
        <div>
          <label className="label" htmlFor="doc-due">
            {t('documents.dueDate')}
          </label>
          <input
            id="doc-due"
            name="dueDate"
            type="date"
            className="input"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
            data-testid="doc-due-date"
          />
        </div>
        <div>
          <label className="label" htmlFor="doc-terms">
            {t('documents.paymentTerms')}
          </label>
          <input
            id="doc-terms"
            name="paymentTerms"
            className="input"
            value={paymentTerms}
            onChange={(e) => setPaymentTerms(e.target.value)}
            maxLength={500}
          />
        </div>
        <div className="md:col-span-3">
          <label className="label" htmlFor="doc-late">
            {t('documents.latePenaltyNote')}
          </label>
          <input
            id="doc-late"
            name="latePenaltyNote"
            className="input"
            value={latePenaltyNote}
            onChange={(e) => setLatePenaltyNote(e.target.value)}
            maxLength={500}
          />
        </div>
      </div>

      <div className="mt-6">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-base font-semibold">{t('common.lines')}</h2>
          <button
            type="button"
            className="btn-outline btn-sm"
            onClick={() => setLines((prev) => [...prev, { ...makeEmptyLine() }])}
            data-testid="add-line"
          >
            + {t('documents.addLine')}
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="table min-w-[900px]">
            <thead>
              <tr>
                <th className="w-40">{t('documents.description')}</th>
                <th className="w-20">{t('documents.unit')}</th>
                <th className="w-24">{t('documents.quantity')}</th>
                <th className="w-28">{t('documents.priceHt')}</th>
                <th className="w-24">{t('documents.discountPercent')}</th>
                <th className="w-44">{t('documents.tax')}</th>
                <th className="w-24">{t('documents.isAsset')}</th>
                <th className="w-28 text-end">{t('common.totalHt')}</th>
                <th className="w-10" />
              </tr>
            </thead>
            <tbody>
              {lines.map((line, idx) => {
                let lineHt = 0;
                try {
                  const tax = taxes.find((x) => x.id === line.taxId) ?? eligibleTaxes[0];
                  if (tax) {
                    const am = computeLineAmounts({
                      priceHtCents: parseAmountToCents(line.priceHt || '0'),
                      quantityMilli: parseQuantityToMilli(line.quantity || '0'),
                      discountBps: line.discount
                        ? Math.round(Number(line.discount.replace(',', '.')) * 100)
                        : 0,
                      taxRateBps: tax.rateBps,
                      taxCategory: tax.category,
                    });
                    lineHt = am.lineSubtotalCents;
                  }
                } catch {
                  lineHt = 0;
                }
                return (
                  <tr key={idx} data-testid={`line-row-${idx}`}>
                    <td>
                      <div className="space-y-1">
                        {products.length > 0 ? (
                          <select
                            className="select h-8 text-xs"
                            value=""
                            onChange={(e) => applyProduct(idx, e.target.value)}
                            aria-label={t('products.title')}
                          >
                            <option value="">{t('products.title')}…</option>
                            {products.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name}
                              </option>
                            ))}
                          </select>
                        ) : null}
                        <input
                          name={`lines[${idx}].description`}
                          className="input"
                          value={line.description}
                          onChange={(e) => updateLine(idx, { description: e.target.value })}
                          required
                          maxLength={500}
                          data-testid={`line-description-${idx}`}
                          placeholder={t('documents.description')}
                        />
                      </div>
                    </td>
                    <td>
                      <input
                        name={`lines[${idx}].unit`}
                        className="input"
                        value={line.unit}
                        onChange={(e) => updateLine(idx, { unit: e.target.value })}
                        maxLength={20}
                        data-testid={`line-unit-${idx}`}
                      />
                    </td>
                    <td>
                      <input
                        name={`lines[${idx}].quantity`}
                        className="input"
                        inputMode="decimal"
                        value={line.quantity}
                        onChange={(e) => updateLine(idx, { quantity: e.target.value })}
                        required
                        data-testid={`line-quantity-${idx}`}
                      />
                    </td>
                    <td>
                      <input
                        name={`lines[${idx}].priceHt`}
                        className="input"
                        inputMode="decimal"
                        value={line.priceHt}
                        onChange={(e) => updateLine(idx, { priceHt: e.target.value })}
                        required
                        data-testid={`line-price-${idx}`}
                      />
                    </td>
                    <td>
                      <input
                        name={`lines[${idx}].discount`}
                        className="input"
                        inputMode="decimal"
                        value={line.discount}
                        onChange={(e) => updateLine(idx, { discount: e.target.value })}
                        data-testid={`line-discount-${idx}`}
                      />
                    </td>
                    <td>
                      <select
                        name={`lines[${idx}].taxId`}
                        className="select"
                        value={line.taxId}
                        onChange={(e) => updateLine(idx, { taxId: e.target.value })}
                        data-testid={`line-tax-${idx}`}
                      >
                        {eligibleTaxes.map((tx) => (
                          <option key={tx.id} value={tx.id}>
                            {tx.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <label className="flex items-center gap-1 text-xs">
                        <input
                          type="checkbox"
                          name={`lines[${idx}].isAsset`}
                          checked={line.isAsset}
                          onChange={(e) => updateLine(idx, { isAsset: e.target.checked })}
                          data-testid={`line-asset-${idx}`}
                        />
                        <span title={t('documents.isAssetHint')}>{t('documents.isAsset')}</span>
                      </label>
                    </td>
                    <td className="text-end tabular-nums">{formatCents(lineHt, locale)}</td>
                    <td>
                      <button
                        type="button"
                        className="btn-ghost btn-sm text-destructive"
                        disabled={lines.length <= 1}
                        onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                        aria-label={t('documents.removeLine')}
                      >
                        ×
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="mt-6 grid gap-6 md:grid-cols-2">
        <div>
          <label className="label" htmlFor="doc-notes">
            {t('documents.notes')}
          </label>
          <textarea
            id="doc-notes"
            name="notes"
            className="textarea"
            rows={4}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            maxLength={2000}
          />
        </div>
        <div className="rounded-lg border bg-muted/30 p-4 text-sm" data-testid="doc-totals">
          {totals ? (
            <dl className="space-y-1.5">
              <div className="flex justify-between">
                <dt>{t('common.totalHt')}</dt>
                <dd className="tabular-nums">{formatCents(totals.totalHtCents, locale)}</dd>
              </div>
              {totals.discountCents > 0 ? (
                <div className="flex justify-between">
                  <dt>{t('common.discount')}</dt>
                  <dd className="tabular-nums">-{formatCents(totals.discountCents, locale)}</dd>
                </div>
              ) : null}
              <div className="flex justify-between">
                <dt>{t('common.totalVat')}</dt>
                <dd className="tabular-nums">{formatCents(totals.totalVatCents, locale)}</dd>
              </div>
              <div className="flex justify-between border-t pt-1.5 text-base font-bold">
                <dt>{t('common.totalTtc')}</dt>
                <dd className="tabular-nums" data-testid="doc-total-ttc">
                  {formatCents(totals.totalTtcCents, locale)}
                </dd>
              </div>
            </dl>
          ) : (
            <p className="text-muted-foreground">{t('documents.invalidTotals')}</p>
          )}
          <p className="mt-3 text-xs text-muted-foreground">{t('documents.draftNotice')}</p>
        </div>
      </div>

      <div className="mt-6 flex flex-wrap justify-end gap-2">
        <button
          type="button"
          className="btn-outline btn-md"
          disabled={pending}
          onClick={() => router.push(initial ? `/${locale}/documents/${initial.id}` : `/${locale}/documents`)}
        >
          {t('common.cancel')}
        </button>
        <button type="submit" className="btn-outline btn-md" disabled={pending} data-testid="save-draft">
          {pending ? t('common.loading') : t('documents.saveDraft')}
        </button>
        <button
          type="button"
          className="btn-primary btn-md"
          disabled={pending}
          onClick={() => submit(true)}
          data-testid="save-validate"
        >
          {pending ? t('common.loading') : t('documents.saveAndValidate')}
        </button>
      </div>
    </form>
  );
}
