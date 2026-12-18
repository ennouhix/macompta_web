import { getTranslations } from 'next-intl/server';
import { Field } from '@/components/ui';

export interface ProductFieldsValue {
  name?: string;
  description?: string | null;
  priceHt?: string;
  taxId?: string | null;
  unit?: string;
  isActive?: boolean;
}

export async function ProductFormFields({
  product,
  taxes,
}: {
  product?: ProductFieldsValue;
  taxes: { id: string; name: string; kind: string; isActive: boolean }[];
}) {
  const t = await getTranslations('products');
  const tc = await getTranslations('common');
  const p = product ?? {};
  const collected = taxes.filter((x) => x.kind === 'COLLECTED');
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label={tc('name')} htmlFor="prod-name">
        <input
          id="prod-name"
          name="name"
          className="input"
          defaultValue={p.name ?? ''}
          required
          minLength={2}
          maxLength={180}
          data-testid="product-name"
        />
      </Field>
      <Field label={t('unit')} htmlFor="prod-unit">
        <input
          id="prod-unit"
          name="unit"
          className="input"
          defaultValue={p.unit ?? 'U'}
          maxLength={20}
          data-testid="product-unit"
        />
      </Field>
      <Field label={t('priceHt')} htmlFor="prod-price">
        <input
          id="prod-price"
          name="priceHt"
          className="input"
          inputMode="decimal"
          defaultValue={p.priceHt ?? ''}
          required
          placeholder="0.00"
          data-testid="product-price"
        />
      </Field>
      <Field label={t('defaultTax')} htmlFor="prod-tax">
        <select
          id="prod-tax"
          name="taxId"
          className="select"
          defaultValue={p.taxId ?? ''}
          data-testid="product-tax"
        >
          <option value="">{t('noTax')}</option>
          {collected.map((tx) => (
            <option key={tx.id} value={tx.id}>
              {tx.name}
              {tx.isActive ? '' : ' (inactif)'}
            </option>
          ))}
        </select>
      </Field>
      <Field label={t('description')} htmlFor="prod-desc" className="sm:col-span-2">
        <textarea
          id="prod-desc"
          name="description"
          className="textarea"
          rows={3}
          defaultValue={p.description ?? ''}
          maxLength={500}
        />
      </Field>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="isActive" defaultChecked={p.isActive ?? true} />
        <span>{tc('active')}</span>
      </label>
    </div>
  );
}
