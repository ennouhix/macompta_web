import { getTranslations } from 'next-intl/server';
import { Field } from '@/components/ui';

export interface PartnerFieldsValue {
  type?: 'CLIENT' | 'SUPPLIER';
  name?: string;
  ice?: string | null;
  ifNumber?: string | null;
  rc?: string | null;
  patente?: string | null;
  cnss?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  city?: string | null;
  paymentTermsDays?: number;
  isActive?: boolean;
}

export async function PartnerFormFields({ partner }: { partner?: PartnerFieldsValue }) {
  const t = await getTranslations('partners');
  const tc = await getTranslations('common');
  const p = partner ?? {};
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label={t('type')} htmlFor="partner-type">
        <select
          id="partner-type"
          name="type"
          className="select"
          defaultValue={p.type ?? 'CLIENT'}
          data-testid="partner-type"
        >
          <option value="CLIENT">{t('client')}</option>
          <option value="SUPPLIER">{t('supplier')}</option>
        </select>
      </Field>
      <Field label={tc('name')} htmlFor="partner-name">
        <input
          id="partner-name"
          name="name"
          className="input"
          defaultValue={p.name ?? ''}
          required
          minLength={2}
          maxLength={180}
          data-testid="partner-name"
        />
      </Field>
      <Field label={t('ice')} htmlFor="partner-ice">
        <input
          id="partner-ice"
          name="ice"
          className="input"
          defaultValue={p.ice ?? ''}
          inputMode="numeric"
          maxLength={15}
          placeholder="123456789012345"
          data-testid="partner-ice"
        />
      </Field>
      <Field label={t('if')} htmlFor="partner-if">
        <input
          id="partner-if"
          name="ifNumber"
          className="input"
          defaultValue={p.ifNumber ?? ''}
          inputMode="numeric"
          maxLength={10}
        />
      </Field>
      <Field label={t('rc')} htmlFor="partner-rc">
        <input id="partner-rc" name="rc" className="input" defaultValue={p.rc ?? ''} maxLength={30} />
      </Field>
      <Field label={t('patente')} htmlFor="partner-patente">
        <input
          id="partner-patente"
          name="patente"
          className="input"
          defaultValue={p.patente ?? ''}
          maxLength={30}
        />
      </Field>
      <Field label={t('cnss')} htmlFor="partner-cnss">
        <input
          id="partner-cnss"
          name="cnss"
          className="input"
          defaultValue={p.cnss ?? ''}
          inputMode="numeric"
          maxLength={20}
        />
      </Field>
      <Field label={tc('email')} htmlFor="partner-email">
        <input
          id="partner-email"
          name="email"
          type="email"
          className="input"
          defaultValue={p.email ?? ''}
          maxLength={200}
          data-testid="partner-email"
        />
      </Field>
      <Field label={tc('phone')} htmlFor="partner-phone">
        <input
          id="partner-phone"
          name="phone"
          className="input"
          defaultValue={p.phone ?? ''}
          maxLength={30}
        />
      </Field>
      <Field label={tc('city')} htmlFor="partner-city">
        <input id="partner-city" name="city" className="input" defaultValue={p.city ?? ''} maxLength={100} />
      </Field>
      <Field label={tc('address')} htmlFor="partner-address" className="sm:col-span-2">
        <input
          id="partner-address"
          name="address"
          className="input"
          defaultValue={p.address ?? ''}
          maxLength={250}
        />
      </Field>
      <Field label={t('paymentTermsDays')} htmlFor="partner-terms">
        <input
          id="partner-terms"
          name="paymentTermsDays"
          type="number"
          min={0}
          max={365}
          className="input"
          defaultValue={p.paymentTermsDays ?? 30}
        />
      </Field>
      <div className="flex items-end">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="isActive" defaultChecked={p.isActive ?? true} />
          <span>{tc('active')}</span>
        </label>
      </div>
      <p className="text-xs text-muted-foreground sm:col-span-2">{t('activeHint')}</p>
    </div>
  );
}
