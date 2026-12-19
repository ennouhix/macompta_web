import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { getCurrentTenant } from '@/lib/authz';
import { can, ROLES } from '@/lib/rbac';
import { getCompany, listMembers } from '@/lib/services/companies';
import {
  listTaxes,
  listSequences,
  listBankAccounts,
  listAccounts,
  listAccountingRules,
  listReportRubriques,
} from '@/lib/services/catalog';
import { LEGAL_FORMS } from '@/lib/defaults';
import {
  updateCompanyAction,
  updateCompanySettingsAction,
  updateEInvoiceSettingsAction,
  updateWithholdingSettingsAction,
  updateRetentionSettingsAction,
  closeFiscalYearAction,
  deleteCompanyAction,
  createTaxAction,
  updateTaxAction,
  setDefaultTaxAction,
  updateSequenceAction,
  createBankAccountAction,
  updateBankAccountAction,
  deleteBankAccountAction,
  createAccountAction,
  updateAccountAction,
  updateAccountingRuleAction,
  updateReportRubriqueAction,
  inviteMemberAction,
  changeMemberRoleAction,
  removeMemberAction,
} from '@/app/actions/settings';
import { ActionForm } from '@/components/action-form';
import {
  PageHeader,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Badge,
  EmptyState,
  Field,
} from '@/components/ui';
import { centsToDecimalString, bpsToPercentInput, formatCents } from '@/lib/money';
import { formatDisplayDate, todayInCasablanca } from '@/lib/dates';
import { sp, type SearchParams } from '@/lib/search-params';
import { listFiscalYears } from '@/lib/services/fiscalYears';
import { getWithholdingPayableCents } from '@/lib/services/payments';
import { legalMentionsChecklist } from '@/lib/legal-mentions';
import { remitWithholdingAction } from '@/app/actions/payments';

export const dynamic = 'force-dynamic';

const TABS = [
  'company',
  'taxes',
  'sequences',
  'banks',
  'accounts',
  'rules',
  'rubriques',
  'thresholds',
  'withholding',
  'retention',
  'fiscalYears',
  'einvoice',
  'members',
] as const;
type SettingsTab = (typeof TABS)[number];

const TAB_LABEL: Record<SettingsTab, string> = {
  company: 'tabCompany',
  taxes: 'tabTaxes',
  sequences: 'tabSequences',
  banks: 'tabBanks',
  accounts: 'tabAccounts',
  rules: 'tabRules',
  rubriques: 'tabRubriques',
  thresholds: 'tabThresholds',
  withholding: 'tabWithholding',
  retention: 'tabRetention',
  fiscalYears: 'tabFiscalYears',
  einvoice: 'tabEinvoice',
  members: 'tabMembers',
};

const TAX_CATEGORIES = ['STANDARD', 'EXEMPT_NO_CREDIT', 'EXEMPT_WITH_CREDIT', 'OUT_OF_SCOPE'] as const;

export default async function SettingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { locale } = await params;
  const qs = await searchParams;
  setRequestLocale(locale);
  const t = await getTranslations('settings');
  const tRoot = await getTranslations();
  const tc = await getTranslations('common');
  const te = await getTranslations('enums');
  const ti = await getTranslations('einvoice');
  const tenant = await getCurrentTenant();
  const tabRaw = sp(qs.tab);
  const tab: SettingsTab = (TABS as readonly string[]).includes(tabRaw) ? (tabRaw as SettingsTab) : 'company';
  const company = await getCompany(tenant.companyId);

  const canCompany = can(tenant.role, 'company.manage');
  const canTax = can(tenant.role, 'tax.write');
  const canAccounting = can(tenant.role, 'accounting.write');
  const canEinvoice = can(tenant.role, 'einvoice.manage');
  const canMembers = can(tenant.role, 'members.manage');
  const canPay = can(tenant.role, 'payments.write');
  const canDeleteCompany = can(tenant.role, 'company.delete');

  const tabAllowed: Record<SettingsTab, boolean> = {
    company: canCompany,
    taxes: canTax,
    sequences: canCompany,
    banks: canCompany,
    accounts: canAccounting,
    rules: canAccounting,
    rubriques: canTax,
    thresholds: canCompany,
    withholding: canCompany || canPay,
    retention: canCompany,
    fiscalYears: canAccounting,
    einvoice: canEinvoice,
    members: canMembers,
  };

  const noAccess = (
    <Card>
      <CardContent>
        <p className="text-sm text-muted-foreground">{t('noAccess')}</p>
      </CardContent>
    </Card>
  );

  let content: React.ReactNode = null;

  if (!tabAllowed[tab]) {
    content = noAccess;
  } else if (tab === 'company') {
    const legalGuide = legalMentionsChecklist(company.legalForm);
    content = (
      <div className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>{t('companyTitle')}</CardTitle>
          </CardHeader>
          <CardContent>
            <ActionForm
              action={updateCompanyAction}
              submitLabel="settings.saveCompany"
              successMessage="settings.companySaved"
              data-testid="company-form"
            >
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <Field label={tc('name')} htmlFor="co-name" className="sm:col-span-2">
                  <input
                    id="co-name"
                    name="name"
                    className="input"
                    defaultValue={company.name}
                    required
                    minLength={2}
                    maxLength={200}
                  />
                </Field>
                <Field label={t('legalForm')} htmlFor="co-legal">
                  <select id="co-legal" name="legalForm" className="select" defaultValue={company.legalForm}>
                    {LEGAL_FORMS.map((f) => (
                      <option key={f} value={f}>
                        {f}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label={t('capital')} htmlFor="co-capital">
                  <input
                    id="co-capital"
                    name="capital"
                    className="input"
                    inputMode="decimal"
                    defaultValue={centsToDecimalString(company.capitalCents)}
                    required
                  />
                </Field>
                <Field label={t('ice')} htmlFor="co-ice">
                  <input
                    id="co-ice"
                    name="ice"
                    className="input"
                    inputMode="numeric"
                    maxLength={15}
                    defaultValue={company.ice ?? ''}
                    required
                    placeholder="123456789012345"
                  />
                </Field>
                <Field label={t('if')} htmlFor="co-if">
                  <input
                    id="co-if"
                    name="ifNumber"
                    className="input"
                    inputMode="numeric"
                    maxLength={10}
                    defaultValue={company.ifNumber ?? ''}
                  />
                </Field>
                <Field label={t('rc')} htmlFor="co-rc">
                  <input
                    id="co-rc"
                    name="rc"
                    className="input"
                    maxLength={30}
                    defaultValue={company.rc ?? ''}
                  />
                </Field>
                <Field label={t('patente')} htmlFor="co-patente">
                  <input
                    id="co-patente"
                    name="patente"
                    className="input"
                    maxLength={30}
                    defaultValue={company.patente ?? ''}
                  />
                </Field>
                <Field label={t('cnss')} htmlFor="co-cnss">
                  <input
                    id="co-cnss"
                    name="cnss"
                    className="input"
                    inputMode="numeric"
                    maxLength={15}
                    defaultValue={company.cnss ?? ''}
                  />
                </Field>
                <Field label={t('city')} htmlFor="co-city">
                  <input
                    id="co-city"
                    name="city"
                    className="input"
                    maxLength={80}
                    defaultValue={company.city ?? ''}
                  />
                </Field>
                <Field label={t('address')} htmlFor="co-address" className="sm:col-span-2">
                  <input
                    id="co-address"
                    name="address"
                    className="input"
                    maxLength={300}
                    defaultValue={company.address ?? ''}
                  />
                </Field>
                <Field label={t('phone')} htmlFor="co-phone">
                  <input
                    id="co-phone"
                    name="phone"
                    className="input"
                    maxLength={30}
                    defaultValue={company.phone ?? ''}
                  />
                </Field>
                <Field label={t('email')} htmlFor="co-email">
                  <input
                    id="co-email"
                    name="email"
                    type="email"
                    className="input"
                    maxLength={200}
                    defaultValue={company.email ?? ''}
                  />
                </Field>
                <Field label={t('vatRegime')} htmlFor="co-vat">
                  <select id="co-vat" name="vatRegime" className="select" defaultValue={company.vatRegime}>
                    <option value="DEBITS">{te('vatRegime.DEBITS')}</option>
                    <option value="ENCAISSEMENTS">{te('vatRegime.ENCAISSEMENTS')}</option>
                  </select>
                </Field>
                <Field label={t('paymentTermsDays')} htmlFor="co-terms">
                  <input
                    id="co-terms"
                    name="paymentTermsDays"
                    type="number"
                    min={0}
                    max={365}
                    className="input"
                    defaultValue={company.paymentTermsDays}
                  />
                </Field>
                <Field label={t('latePenaltyRate')} htmlFor="co-late">
                  <input
                    id="co-late"
                    name="latePenaltyRate"
                    className="input"
                    inputMode="decimal"
                    defaultValue={
                      company.latePenaltyRateBps > 0 ? bpsToPercentInput(company.latePenaltyRateBps) : ''
                    }
                    placeholder="0"
                  />
                </Field>
                <Field
                  label={t('legalMentions')}
                  htmlFor="co-legal-mentions"
                  className="sm:col-span-2 lg:col-span-3"
                >
                  <textarea
                    id="co-legal-mentions"
                    name="legalMentions"
                    className="textarea"
                    rows={3}
                    maxLength={1000}
                    defaultValue={company.legalMentions ?? ''}
                  />
                </Field>
                <Field
                  label={t('invoiceFooterNote')}
                  htmlFor="co-footer"
                  className="sm:col-span-2 lg:col-span-3"
                >
                  <input
                    id="co-footer"
                    name="invoiceFooterNote"
                    className="input"
                    maxLength={500}
                    defaultValue={company.invoiceFooterNote ?? ''}
                  />
                </Field>
              </div>
            </ActionForm>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>{t('legalGuideTitle')}</CardTitle>
            <p className="text-xs text-muted-foreground">{t('legalGuideHint')}</p>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-muted-foreground">{t('legalForm')} :</span>
              <Badge tone="neutral">{company.legalForm}</Badge>
            </div>
            <div>
              <h3 className="mb-1 text-xs font-semibold uppercase text-muted-foreground">
                {t('legalGuideChecklist')}
              </h3>
              <ul className="list-inside list-disc space-y-1 text-sm" data-testid="legal-guide-list">
                {legalGuide.keys.map((k) => (
                  <li key={k}>{t(`legalGuide.mentions.${k}` as never)}</li>
                ))}
              </ul>
            </div>
            <div className="rounded-md bg-muted/50 p-3 text-sm">
              <p className="mb-1 text-xs font-semibold uppercase text-muted-foreground">
                {t('legalGuideNote')}
              </p>
              <p data-testid="legal-guide-note">{tRoot(legalGuide.noteKey as never)}</p>
            </div>
          </CardContent>
        </Card>
        {canDeleteCompany ? (
          <Card>
            <CardHeader>
              <CardTitle>{t('dangerZoneTitle')}</CardTitle>
              <p className="text-xs text-muted-foreground">{t('dangerZoneHint')}</p>
            </CardHeader>
            <CardContent>
              <ActionForm
                action={deleteCompanyAction}
                submitLabel="settings.deleteCompany"
                submitVariant="destructive"
                submitSize="sm"
                confirmMessage={t('deleteCompanyConfirm')}
                redirectTo={`/${locale}/dashboard`}
                data-testid="delete-company-form"
              >
                <Field label={t('deleteCompanyLabel')} htmlFor="delete-company-name">
                  <input
                    id="delete-company-name"
                    name="confirmName"
                    className="input"
                    required
                    autoComplete="off"
                    placeholder={company.name}
                  />
                </Field>
              </ActionForm>
            </CardContent>
          </Card>
        ) : null}
      </div>
    );
  } else if (tab === 'taxes') {
    const taxes = await listTaxes(tenant.companyId);
    const renderTax = (tx: (typeof taxes)[number]) => (
      <div key={tx.id} className="rounded-lg border p-3" data-testid={`tax-row-${tx.name}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">{tx.name}</span>
            <Badge tone={tx.kind === 'COLLECTED' ? 'blue' : 'amber'}>
              {te(`taxKind.${tx.kind}` as never)}
            </Badge>
            <Badge tone="neutral">{te(`taxCategory.${tx.category}` as never)}</Badge>
            {tx.isDefault ? <Badge tone="green">{t('default')}</Badge> : null}
            {!tx.isActive ? <Badge tone="red">{tc('no')}</Badge> : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium tabular-nums">{tx.ratePercent} %</span>
            {!tx.isDefault && tx.isActive ? (
              <ActionForm
                action={setDefaultTaxAction}
                submitLabel="settings.setDefault"
                submitSize="sm"
                submitVariant="outline"
              >
                <input type="hidden" name="id" value={tx.id} />
                <input type="hidden" name="kind" value={tx.kind} />
              </ActionForm>
            ) : null}
          </div>
        </div>
        <details className="mt-2">
          <summary className="cursor-pointer text-xs text-primary">{t('editTax')}</summary>
          <div className="mt-2">
            <ActionForm
              action={updateTaxAction}
              submitLabel="common.save"
              submitSize="sm"
              successMessage="settings.taxUpdated"
            >
              <input type="hidden" name="id" value={tx.id} />
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <Field label={t('taxName')} htmlFor={`tax-name-${tx.id}`}>
                  <input
                    id={`tax-name-${tx.id}`}
                    name="name"
                    className="input"
                    defaultValue={tx.name}
                    required
                  />
                </Field>
                <Field label={t('ratePercent')} htmlFor={`tax-rate-${tx.id}`}>
                  <input
                    id={`tax-rate-${tx.id}`}
                    name="ratePercent"
                    className="input"
                    inputMode="decimal"
                    defaultValue={tx.ratePercent}
                    required
                  />
                </Field>
                <Field label={t('kind')} htmlFor={`tax-kind-${tx.id}`}>
                  <select id={`tax-kind-${tx.id}`} name="kind" className="select" defaultValue={tx.kind}>
                    <option value="COLLECTED">{t('collected')}</option>
                    <option value="DEDUCTIBLE">{t('deductible')}</option>
                  </select>
                </Field>
                <Field label={t('category')} htmlFor={`tax-cat-${tx.id}`}>
                  <select
                    id={`tax-cat-${tx.id}`}
                    name="category"
                    className="select"
                    defaultValue={tx.category}
                  >
                    {TAX_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {te(`taxCategory.${c}` as never)}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label={t('rubriqueCode')} htmlFor={`tax-rub-${tx.id}`}>
                  <input
                    id={`tax-rub-${tx.id}`}
                    name="rubriqueCode"
                    className="input"
                    defaultValue={tx.rubriqueCode ?? ''}
                    maxLength={60}
                  />
                </Field>
                <div className="flex items-end gap-4 pb-1 text-sm">
                  <label className="flex items-center gap-2">
                    <input type="checkbox" name="isActive" defaultChecked={tx.isActive} />
                    <span>{tc('active')}</span>
                  </label>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" name="isDefault" defaultChecked={tx.isDefault} />
                    <span>{t('default')}</span>
                  </label>
                </div>
              </div>
            </ActionForm>
          </div>
        </details>
      </div>
    );
    const collected = taxes.filter((x) => x.kind === 'COLLECTED');
    const deductible = taxes.filter((x) => x.kind === 'DEDUCTIBLE');
    content = (
      <div className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>{t('taxesTitle')}</CardTitle>
            <p className="text-xs text-muted-foreground">{t('taxesHint')}</p>
          </CardHeader>
          <CardContent className="space-y-6">
            <div>
              <h3 className="mb-2 text-sm font-semibold">{t('collected')}</h3>
              <div className="space-y-2">{collected.map(renderTax)}</div>
            </div>
            <div>
              <h3 className="mb-2 text-sm font-semibold">{t('deductible')}</h3>
              <div className="space-y-2">{deductible.map(renderTax)}</div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t('addTax')}</CardTitle>
          </CardHeader>
          <CardContent>
            <ActionForm
              action={createTaxAction}
              submitLabel="settings.addTax"
              successMessage="settings.taxCreated"
              resetOnSuccess
            >
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <Field label={t('taxName')} htmlFor="new-tax-name">
                  <input
                    id="new-tax-name"
                    name="name"
                    className="input"
                    required
                    minLength={2}
                    maxLength={100}
                  />
                </Field>
                <Field label={t('ratePercent')} htmlFor="new-tax-rate">
                  <input
                    id="new-tax-rate"
                    name="ratePercent"
                    className="input"
                    inputMode="decimal"
                    required
                    placeholder="20"
                  />
                </Field>
                <Field label={t('kind')} htmlFor="new-tax-kind">
                  <select id="new-tax-kind" name="kind" className="select" defaultValue="COLLECTED">
                    <option value="COLLECTED">{t('collected')}</option>
                    <option value="DEDUCTIBLE">{t('deductible')}</option>
                  </select>
                </Field>
                <Field label={t('category')} htmlFor="new-tax-cat">
                  <select id="new-tax-cat" name="category" className="select" defaultValue="STANDARD">
                    {TAX_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {te(`taxCategory.${c}` as never)}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label={t('rubriqueCode')} htmlFor="new-tax-rub">
                  <input id="new-tax-rub" name="rubriqueCode" className="input" maxLength={60} />
                </Field>
                <div className="flex items-end gap-4 pb-1 text-sm">
                  <label className="flex items-center gap-2">
                    <input type="checkbox" name="isActive" defaultChecked />
                    <span>{tc('active')}</span>
                  </label>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" name="isDefault" />
                    <span>{t('default')}</span>
                  </label>
                </div>
              </div>
            </ActionForm>
          </CardContent>
        </Card>
      </div>
    );
  } else if (tab === 'sequences') {
    const sequences = await listSequences(tenant.companyId);
    content = (
      <Card>
        <CardHeader>
          <CardTitle>{t('sequencesTitle')}</CardTitle>
          <p className="text-xs text-muted-foreground">{t('sequencesHint')}</p>
        </CardHeader>
        <CardContent className="space-y-3">
          {sequences.length === 0 ? (
            <EmptyState title={tc('noData')} />
          ) : (
            sequences.map((seq) => (
              <div
                key={seq.id}
                className="rounded-lg border p-3"
                data-testid={`sequence-${seq.type}-${seq.fiscalYear}`}
              >
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">{te(`docType.${seq.type}` as never)}</span>
                    <Badge tone="neutral">
                      {t('fiscalYear')} {seq.fiscalYear}
                    </Badge>
                    <code className="rounded bg-muted px-1.5 py-0.5 text-xs" dir="ltr">
                      {t('example')} : {seq.prefix}/{seq.fiscalYear}/
                      {String(seq.nextValue).padStart(seq.padding ?? 4, '0')}
                    </code>
                  </div>
                </div>
                <ActionForm
                  action={updateSequenceAction}
                  submitLabel="settings.update"
                  submitSize="sm"
                  submitVariant="outline"
                  successMessage="settings.sequenceUpdated"
                >
                  <input type="hidden" name="type" value={seq.type} />
                  <input type="hidden" name="fiscalYear" value={seq.fiscalYear} />
                  <div className="flex flex-wrap items-end gap-3">
                    <Field label={t('prefix')} htmlFor={`seq-prefix-${seq.id}`}>
                      <input
                        id={`seq-prefix-${seq.id}`}
                        name="prefix"
                        className="input w-32"
                        defaultValue={seq.prefix}
                        required
                        maxLength={10}
                      />
                    </Field>
                    <Field label={t('nextValue')} htmlFor={`seq-next-${seq.id}`}>
                      <input
                        id={`seq-next-${seq.id}`}
                        name="nextValue"
                        type="number"
                        min={1}
                        className="input w-32"
                        defaultValue={seq.nextValue}
                        required
                      />
                    </Field>
                  </div>
                </ActionForm>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    );
  } else if (tab === 'banks') {
    const banks = await listBankAccounts(tenant.companyId);
    content = (
      <div className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>{t('banksTitle')}</CardTitle>
            <p className="text-xs text-muted-foreground">{t('banksHint')}</p>
          </CardHeader>
          <CardContent className="space-y-4">
            {banks.length === 0 ? (
              <EmptyState title={tc('noData')} />
            ) : (
              banks.map((b) => (
                <div key={b.id} className="rounded-lg border p-3" data-testid={`bank-row-${b.label}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold">
                        {b.label} {b.isDefault ? <Badge tone="green">{t('defaultBank')}</Badge> : null}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {b.bankName ?? '—'} · <span dir="ltr">{b.rib}</span>
                      </p>
                    </div>
                    <ActionForm
                      action={deleteBankAccountAction}
                      submitLabel="common.delete"
                      submitVariant="ghost"
                      submitSize="sm"
                      confirmMessage={tc('confirm')}
                    >
                      <input type="hidden" name="id" value={b.id} />
                    </ActionForm>
                  </div>
                  <details className="mt-2">
                    <summary className="cursor-pointer text-xs text-primary">{t('editBank')}</summary>
                    <div className="mt-2">
                      <ActionForm
                        action={updateBankAccountAction}
                        submitLabel="common.save"
                        submitSize="sm"
                        successMessage="settings.bankUpdated"
                      >
                        <input type="hidden" name="id" value={b.id} />
                        <div className="grid gap-3 sm:grid-cols-3">
                          <Field label={t('label')} htmlFor={`bank-label-${b.id}`}>
                            <input
                              id={`bank-label-${b.id}`}
                              name="label"
                              className="input"
                              defaultValue={b.label}
                              required
                            />
                          </Field>
                          <Field label={t('bankName')} htmlFor={`bank-name-${b.id}`}>
                            <input
                              id={`bank-name-${b.id}`}
                              name="bankName"
                              className="input"
                              defaultValue={b.bankName ?? ''}
                            />
                          </Field>
                          <Field label={t('rib')} htmlFor={`bank-rib-${b.id}`}>
                            <input
                              id={`bank-rib-${b.id}`}
                              name="rib"
                              className="input"
                              defaultValue={b.rib}
                              required
                              inputMode="numeric"
                              maxLength={24}
                            />
                          </Field>
                          <label className="flex items-center gap-2 text-sm">
                            <input type="checkbox" name="isDefault" defaultChecked={b.isDefault} />
                            <span>{t('defaultBank')}</span>
                          </label>
                        </div>
                      </ActionForm>
                    </div>
                  </details>
                </div>
              ))
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>{t('addBank')}</CardTitle>
          </CardHeader>
          <CardContent>
            <ActionForm
              action={createBankAccountAction}
              submitLabel="settings.addBank"
              successMessage="settings.bankCreated"
              resetOnSuccess
            >
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label={t('label')} htmlFor="new-bank-label">
                  <input
                    id="new-bank-label"
                    name="label"
                    className="input"
                    required
                    minLength={2}
                    maxLength={100}
                  />
                </Field>
                <Field label={t('bankName')} htmlFor="new-bank-name">
                  <input id="new-bank-name" name="bankName" className="input" maxLength={100} />
                </Field>
                <Field label={t('rib')} htmlFor="new-bank-rib" hint="011780000012345678901232">
                  <input
                    id="new-bank-rib"
                    name="rib"
                    className="input"
                    required
                    inputMode="numeric"
                    maxLength={24}
                    placeholder={t('ribPlaceholder')}
                  />
                </Field>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="isDefault" />
                  <span>{t('defaultBank')}</span>
                </label>
              </div>
            </ActionForm>
          </CardContent>
        </Card>
      </div>
    );
  } else if (tab === 'accounts') {
    const accounts = await listAccounts(tenant.companyId);
    content = (
      <div className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>{t('accountsTitle')}</CardTitle>
            <p className="text-xs text-muted-foreground">{t('accountsHint')}</p>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <table className="table" data-testid="accounts-table">
              <thead>
                <tr>
                  <th>{t('code')}</th>
                  <th>{t('accountName')}</th>
                  <th>{t('accountClass')}</th>
                  <th>{tc('status')}</th>
                  <th>{tc('actions')}</th>
                </tr>
              </thead>
              <tbody>
                {accounts.map((a) => (
                  <tr key={a.id}>
                    <td className="font-mono font-medium">{a.code}</td>
                    <td>{a.name}</td>
                    <td>{a.accountClass}</td>
                    <td>
                      {a.isActive ? (
                        <Badge tone="green">{tc('active')}</Badge>
                      ) : (
                        <Badge tone="neutral">{tc('no')}</Badge>
                      )}
                    </td>
                    <td>
                      <details>
                        <summary className="cursor-pointer text-xs text-primary">{t('editAccount')}</summary>
                        <div className="mt-2 min-w-72">
                          <ActionForm
                            action={updateAccountAction}
                            submitLabel="common.save"
                            submitSize="sm"
                            successMessage="settings.accountUpdated"
                          >
                            <input type="hidden" name="id" value={a.id} />
                            <div className="grid gap-2 sm:grid-cols-2">
                              <Field label={t('code')} htmlFor={`acc-code-${a.id}`}>
                                <input
                                  id={`acc-code-${a.id}`}
                                  name="code"
                                  className="input"
                                  defaultValue={a.code}
                                  required
                                />
                              </Field>
                              <Field label={t('accountClass')} htmlFor={`acc-class-${a.id}`}>
                                <input
                                  id={`acc-class-${a.id}`}
                                  name="accountClass"
                                  type="number"
                                  min={1}
                                  max={9}
                                  className="input"
                                  defaultValue={a.accountClass}
                                  required
                                />
                              </Field>
                              <Field
                                label={t('accountName')}
                                htmlFor={`acc-name-${a.id}`}
                                className="sm:col-span-2"
                              >
                                <input
                                  id={`acc-name-${a.id}`}
                                  name="name"
                                  className="input"
                                  defaultValue={a.name}
                                  required
                                />
                              </Field>
                              <label className="flex items-center gap-2 text-sm">
                                <input type="checkbox" name="isActive" defaultChecked={a.isActive} />
                                <span>{tc('active')}</span>
                              </label>
                            </div>
                          </ActionForm>
                        </div>
                      </details>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>{t('addAccount')}</CardTitle>
          </CardHeader>
          <CardContent>
            <ActionForm
              action={createAccountAction}
              submitLabel="settings.addAccount"
              successMessage="settings.accountCreated"
              resetOnSuccess
            >
              <div className="grid gap-3 sm:grid-cols-4">
                <Field label={t('code')} htmlFor="new-acc-code">
                  <input id="new-acc-code" name="code" className="input" required placeholder="3421" />
                </Field>
                <Field label={t('accountName')} htmlFor="new-acc-name" className="sm:col-span-2">
                  <input id="new-acc-name" name="name" className="input" required />
                </Field>
                <Field label={t('accountClass')} htmlFor="new-acc-class">
                  <input
                    id="new-acc-class"
                    name="accountClass"
                    type="number"
                    min={1}
                    max={9}
                    className="input"
                    required
                    defaultValue={3}
                  />
                </Field>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="isActive" defaultChecked />
                  <span>{tc('active')}</span>
                </label>
              </div>
            </ActionForm>
          </CardContent>
        </Card>
      </div>
    );
  } else if (tab === 'rules') {
    const [rules, accounts] = await Promise.all([
      listAccountingRules(tenant.companyId),
      listAccounts(tenant.companyId),
    ]);
    const activeAccounts = accounts.filter((a) => a.isActive);
    content = (
      <Card>
        <CardHeader>
          <CardTitle>{t('rulesTitle')}</CardTitle>
          <p className="text-xs text-muted-foreground">{t('rulesHint')}</p>
        </CardHeader>
        <CardContent className="space-y-3">
          {rules.map((r) => (
            <div key={r.id} className="flex flex-wrap items-end gap-3 rounded-lg border p-3">
              <div className="min-w-52 flex-1">
                <p className="font-medium">{r.label}</p>
                <p className="font-mono text-xs text-muted-foreground">{r.key}</p>
              </div>
              <div className="w-72">
                <ActionForm
                  action={updateAccountingRuleAction}
                  submitLabel="common.save"
                  submitSize="sm"
                  submitVariant="outline"
                  successMessage="settings.ruleUpdated"
                >
                  <input type="hidden" name="key" value={r.key} />
                  <div className="flex items-end gap-2">
                    <div className="flex-1">
                      <label className="sr-only" htmlFor={`rule-${r.key}`}>
                        {t('accountName')}
                      </label>
                      <select
                        id={`rule-${r.key}`}
                        name="accountCode"
                        className="select"
                        defaultValue={r.accountCode}
                      >
                        {activeAccounts.map((a) => (
                          <option key={a.code} value={a.code}>
                            {a.code} — {a.name}
                          </option>
                        ))}
                        {!activeAccounts.some((a) => a.code === r.accountCode) ? (
                          <option value={r.accountCode}>{r.accountCode}</option>
                        ) : null}
                      </select>
                    </div>
                  </div>
                </ActionForm>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
    );
  } else if (tab === 'rubriques') {
    const rubriques = await listReportRubriques(tenant.companyId);
    content = (
      <Card>
        <CardHeader>
          <CardTitle>{t('rubriquesTitle')}</CardTitle>
          <p className="text-xs text-muted-foreground">{t('rubriquesHint')}</p>
        </CardHeader>
        <CardContent className="space-y-3">
          {rubriques.map((r) => (
            <div key={r.id} className="rounded-lg border p-3">
              <p className="mb-2 font-mono text-xs text-muted-foreground">{r.key}</p>
              <ActionForm
                action={updateReportRubriqueAction}
                submitLabel="common.save"
                submitSize="sm"
                submitVariant="outline"
                successMessage="settings.rubriqueUpdated"
              >
                <input type="hidden" name="key" value={r.key} />
                <div className="grid gap-3 sm:grid-cols-3">
                  <Field label={t('rubriqueLabel')} htmlFor={`rub-label-${r.key}`} className="sm:col-span-2">
                    <input
                      id={`rub-label-${r.key}`}
                      name="label"
                      className="input"
                      defaultValue={r.label}
                      required
                      maxLength={150}
                    />
                  </Field>
                  <Field label={t('rubriqueCode')} htmlFor={`rub-code-${r.key}`}>
                    <input
                      id={`rub-code-${r.key}`}
                      name="rubriqueCode"
                      className="input"
                      defaultValue={r.rubriqueCode ?? ''}
                      maxLength={60}
                    />
                  </Field>
                </div>
              </ActionForm>
            </div>
          ))}
        </CardContent>
      </Card>
    );
  } else if (tab === 'thresholds') {
    content = (
      <Card>
        <CardHeader>
          <CardTitle>{t('thresholdsTitle')}</CardTitle>
        </CardHeader>
        <CardContent>
          <ActionForm
            action={updateCompanySettingsAction}
            submitLabel="settings.saveSettings"
            successMessage="settings.settingsSaved"
            data-testid="thresholds-form"
          >
            <input type="hidden" name="paymentTermsDays" value={company.paymentTermsDays} />
            <input
              type="hidden"
              name="latePenaltyRate"
              value={company.latePenaltyRateBps > 0 ? bpsToPercentInput(company.latePenaltyRateBps) : ''}
            />
            <input type="hidden" name="legalMentions" value={company.legalMentions ?? ''} />
            <input type="hidden" name="invoiceFooterNote" value={company.invoiceFooterNote ?? ''} />
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="flex items-center gap-2 text-sm sm:col-span-2">
                <input type="checkbox" name="requireClientIce" defaultChecked={company.requireClientIce} />
                <span>{t('requireClientIce')}</span>
              </label>
              <Field label={t('cashLimit')} htmlFor="th-cash" hint={t('cashLimitHint')}>
                <input
                  id="th-cash"
                  name="cashLimit"
                  className="input"
                  inputMode="decimal"
                  defaultValue={centsToDecimalString(company.cashLimitCents)}
                  required
                />
              </Field>
              <Field label={t('cashLimitPeriod')} htmlFor="th-period">
                <select
                  id="th-period"
                  name="cashLimitPeriod"
                  className="select"
                  defaultValue={company.cashLimitPeriod}
                >
                  <option value="DAY">{t('day')}</option>
                  <option value="MONTH">{t('month')}</option>
                  <option value="NONE">{t('none')}</option>
                </select>
              </Field>
              <Field label={t('cashLimitMode')} htmlFor="th-mode">
                <select
                  id="th-mode"
                  name="cashLimitMode"
                  className="select"
                  defaultValue={company.cashLimitMode}
                >
                  <option value="WARN">{t('warn')}</option>
                  <option value="BLOCK">{t('block')}</option>
                </select>
              </Field>
              <Field label={t('reminderDaysBefore')} htmlFor="th-reminder">
                <input
                  id="th-reminder"
                  name="reminderDaysBefore"
                  type="number"
                  min={0}
                  max={90}
                  className="input"
                  defaultValue={company.reminderDaysBefore}
                  required
                />
              </Field>
            </div>
          </ActionForm>
        </CardContent>
      </Card>
    );
  } else if (tab === 'withholding') {
    const payable = canPay ? await getWithholdingPayableCents(tenant.companyId) : 0;
    content = (
      <div className="space-y-6">
        {canCompany ? (
          <Card>
            <CardHeader>
              <CardTitle>{t('withholdingTitle')}</CardTitle>
              <p className="text-xs text-muted-foreground">{t('withholdingHint')}</p>
            </CardHeader>
            <CardContent>
              <ActionForm
                action={updateWithholdingSettingsAction}
                submitLabel="common.save"
                successMessage="settings.withholdingSaved"
                data-testid="withholding-settings-form"
              >
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="flex items-center gap-2 text-sm sm:col-span-2">
                    <input
                      type="checkbox"
                      name="withholdingEnabled"
                      defaultChecked={company.withholdingEnabled}
                    />
                    <span>{t('withholdingEnabled')}</span>
                  </label>
                  <Field label={t('withholdingRate')} htmlFor="wh-rate">
                    <input
                      id="wh-rate"
                      name="withholdingRate"
                      className="input"
                      inputMode="decimal"
                      defaultValue={
                        company.withholdingRateBps > 0 ? bpsToPercentInput(company.withholdingRateBps) : ''
                      }
                    />
                  </Field>
                  <Field label={t('withholdingThreshold')} htmlFor="wh-threshold">
                    <input
                      id="wh-threshold"
                      name="withholdingThreshold"
                      className="input"
                      inputMode="decimal"
                      defaultValue={centsToDecimalString(company.withholdingThresholdCents)}
                    />
                  </Field>
                </div>
              </ActionForm>
            </CardContent>
          </Card>
        ) : null}
        {canPay ? (
          <Card>
            <CardHeader>
              <CardTitle>{t('withholdingPayableTitle')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center justify-between rounded-lg border p-3 text-sm">
                <span>{t('withholdingPayableBalance')}</span>
                <span className="font-semibold tabular-nums" data-testid="withholding-payable-balance">
                  {formatCents(payable, locale)}
                </span>
              </div>
              <ActionForm
                action={remitWithholdingAction}
                submitLabel="settings.remitWithholding"
                submitVariant="outline"
                successMessage="settings.remitted"
                data-testid="remit-withholding-form"
              >
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <Field label={t('remitDate')} htmlFor="remit-date">
                    <input
                      id="remit-date"
                      name="date"
                      type="date"
                      className="input"
                      required
                      defaultValue={todayInCasablanca()}
                    />
                  </Field>
                  <Field label={t('remitAmount')} htmlFor="remit-amount">
                    <input
                      id="remit-amount"
                      name="amount"
                      className="input"
                      inputMode="decimal"
                      required
                      defaultValue={payable > 0 ? centsToDecimalString(payable) : ''}
                    />
                  </Field>
                  <Field label={t('remitMethod')} htmlFor="remit-method">
                    <select id="remit-method" name="method" className="select" defaultValue="BANK">
                      <option value="BANK">{t('remitMethodBank')}</option>
                      <option value="CASH">{t('remitMethodCash')}</option>
                    </select>
                  </Field>
                  <Field label={t('remitReference')} htmlFor="remit-reference">
                    <input id="remit-reference" name="reference" className="input" maxLength={80} />
                  </Field>
                </div>
              </ActionForm>
            </CardContent>
          </Card>
        ) : null}
      </div>
    );
  } else if (tab === 'retention') {
    content = (
      <Card>
        <CardHeader>
          <CardTitle>{t('retentionTitle')}</CardTitle>
          <p className="text-xs text-muted-foreground">{t('retentionHint')}</p>
        </CardHeader>
        <CardContent>
          <ActionForm
            action={updateRetentionSettingsAction}
            submitLabel="common.save"
            successMessage="settings.retentionSaved"
            data-testid="retention-form"
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t('attachmentRetentionDays')} htmlFor="ret-attachments">
                <input
                  id="ret-attachments"
                  name="attachmentRetentionDays"
                  type="number"
                  min={0}
                  max={36500}
                  className="input"
                  defaultValue={company.attachmentRetentionDays}
                  required
                />
              </Field>
              <Field label={t('archiveRetentionDays')} htmlFor="ret-archives">
                <input
                  id="ret-archives"
                  name="archiveRetentionDays"
                  type="number"
                  min={0}
                  max={36500}
                  className="input"
                  defaultValue={company.archiveRetentionDays}
                  required
                />
              </Field>
            </div>
          </ActionForm>
        </CardContent>
      </Card>
    );
  } else if (tab === 'fiscalYears') {
    const years = await listFiscalYears(tenant.companyId);
    const currentYear = Number(todayInCasablanca().slice(0, 4));
    content = (
      <Card>
        <CardHeader>
          <CardTitle>{t('fiscalYearsTitle')}</CardTitle>
          <p className="text-xs text-muted-foreground">{t('fiscalYearsHint')}</p>
        </CardHeader>
        <CardContent className="space-y-3">
          {years.length === 0 ? (
            <EmptyState title={t('noFiscalYears')} />
          ) : (
            <div className="overflow-x-auto">
              <table className="table" data-testid="fiscal-years-table">
                <thead>
                  <tr>
                    <th>{t('fiscalYear')}</th>
                    <th>{t('fiscalYearStatus')}</th>
                    <th>{t('fiscalYearClosedAt')}</th>
                    <th>{tc('actions')}</th>
                  </tr>
                </thead>
                <tbody>
                  {years.map((y) => (
                    <tr key={y.year} data-testid={`fiscal-year-${y.year}`}>
                      <td className="font-medium tabular-nums">{y.year}</td>
                      <td>
                        {y.status === 'CLOSED' ? (
                          <Badge tone="neutral">{t('fiscalYearClosedStatus')}</Badge>
                        ) : (
                          <Badge tone="green">{t('fiscalYearOpen')}</Badge>
                        )}
                      </td>
                      <td>{y.closedAt ? formatDisplayDate(y.closedAt, locale) : '—'}</td>
                      <td>
                        {y.status === 'OPEN' && y.year <= currentYear ? (
                          <ActionForm
                            action={closeFiscalYearAction}
                            submitLabel="settings.closeFiscalYear"
                            submitSize="sm"
                            submitVariant="outline"
                            confirmMessage={t('closeFiscalYearConfirm')}
                            successMessage="settings.fiscalYearClosedSuccess"
                            data-testid={`close-fiscal-year-${y.year}`}
                          >
                            <input type="hidden" name="year" value={y.year} />
                          </ActionForm>
                        ) : (
                          <span className="text-xs text-muted-foreground">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    );
  } else if (tab === 'einvoice') {
    content = (
      <Card>
        <CardHeader>
          <CardTitle>{t('einvoiceTitle')}</CardTitle>
        </CardHeader>
        <CardContent>
          <ActionForm
            action={updateEInvoiceSettingsAction}
            submitLabel="common.save"
            successMessage="settings.settingsSaved"
            data-testid="einvoice-settings-form"
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="flex items-center gap-2 text-sm sm:col-span-2">
                <input type="checkbox" name="einvoiceEnabled" defaultChecked={company.einvoiceEnabled} />
                <span>{ti('enabled')}</span>
              </label>
              <Field label={ti('environment')} htmlFor="set-ei-env">
                <select
                  id="set-ei-env"
                  name="einvoiceEnv"
                  className="select"
                  defaultValue={company.einvoiceEnv}
                >
                  <option value="TEST">{te('einvoiceEnv.TEST')}</option>
                  <option value="PRODUCTION">{te('einvoiceEnv.PRODUCTION')}</option>
                </select>
              </Field>
              <Field label={ti('maxAttempts')} htmlFor="set-ei-max">
                <input
                  id="set-ei-max"
                  name="einvoiceMaxAttempts"
                  type="number"
                  min={1}
                  max={20}
                  className="input"
                  defaultValue={company.einvoiceMaxAttempts}
                  required
                />
              </Field>
              <Field label={ti('retryBaseMinutes')} htmlFor="set-ei-base">
                <input
                  id="set-ei-base"
                  name="einvoiceRetryBaseMinutes"
                  type="number"
                  min={1}
                  max={1440}
                  className="input"
                  defaultValue={company.einvoiceRetryBaseMinutes}
                  required
                />
              </Field>
            </div>
          </ActionForm>
          <p className="mt-3 text-xs text-muted-foreground">
            <Link href="/einvoice" className="text-primary hover:underline">
              {t('tabEinvoice')} →
            </Link>
          </p>
        </CardContent>
      </Card>
    );
  } else {
    // Membres
    const members = await listMembers(tenant.companyId);
    content = (
      <div className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>{t('membersTitle')}</CardTitle>
            <p className="text-xs text-muted-foreground">{t('membersHint')}</p>
          </CardHeader>
          <CardContent className="space-y-3">
            {members.map((m) => (
              <div
                key={m.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3"
                data-testid="member-row"
              >
                <div>
                  <p className="font-medium">{m.name}</p>
                  <p className="text-xs text-muted-foreground">{m.email}</p>
                </div>
                <div className="flex flex-wrap items-end gap-2">
                  <ActionForm
                    action={changeMemberRoleAction}
                    submitLabel="common.save"
                    successMessage="settings.roleChanged"
                    submitSize="sm"
                    submitVariant="outline"
                  >
                    <input type="hidden" name="id" value={m.id} />
                    <div className="flex items-end gap-1">
                      <label className="sr-only" htmlFor={`member-role-${m.id}`}>
                        {t('role')}
                      </label>
                      <select
                        id={`member-role-${m.id}`}
                        name="role"
                        className="select h-8 text-xs"
                        defaultValue={m.role}
                      >
                        {ROLES.map((r) => (
                          <option key={r} value={r}>
                            {te(`roles.${r}` as never)}
                          </option>
                        ))}
                      </select>
                    </div>
                  </ActionForm>
                  <ActionForm
                    action={removeMemberAction}
                    submitLabel="common.remove"
                    submitSize="sm"
                    submitVariant="ghost"
                    confirmMessage={t('removeConfirm')}
                  >
                    <input type="hidden" name="id" value={m.id} />
                  </ActionForm>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>{t('invite')}</CardTitle>
          </CardHeader>
          <CardContent>
            <ActionForm
              action={inviteMemberAction}
              submitLabel="settings.invite"
              successMessage="settings.memberAdded"
              resetOnSuccess
            >
              <div className="flex flex-wrap items-end gap-3">
                <Field label={t('inviteEmail')} htmlFor="invite-email">
                  <input id="invite-email" name="email" type="email" className="input w-72" required />
                </Field>
                <Field label={t('role')} htmlFor="invite-role">
                  <select id="invite-role" name="role" className="select w-44" defaultValue="ACCOUNTANT">
                    {ROLES.map((r) => (
                      <option key={r} value={r}>
                        {te(`roles.${r}` as never)}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
            </ActionForm>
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
            href={`/settings?tab=${x}`}
            role="tab"
            aria-selected={tab === x}
            className={tab === x ? 'btn-primary btn-sm' : 'btn-ghost btn-sm'}
          >
            {t(TAB_LABEL[x] as never)}
          </Link>
        ))}
      </div>
      {content}
    </div>
  );
}
