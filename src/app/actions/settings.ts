'use server';

import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { getCurrentTenant, COMPANY_COOKIE } from '@/lib/authz';
import { runAction, type ActionResult } from '@/lib/errors';
import {
  updateCompany,
  updateCompanySettings,
  updateEInvoiceSettings,
  updateWithholdingSettings,
  updateRetentionSettings,
  deleteCompany,
  inviteMember,
  changeMemberRole,
  removeMember,
} from '@/lib/services/companies';
import { closeFiscalYear } from '@/lib/services/fiscalYears';
import {
  createTax,
  updateTax,
  setDefaultTax,
  createBankAccount,
  updateBankAccount,
  deleteBankAccount,
  createAccount,
  updateAccount,
  updateAccountingRule,
  updateReportRubrique,
  updateSequence,
} from '@/lib/services/catalog';
import { ROLES, type Role } from '@/lib/rbac';
import { formToObject, checkbox } from '@/lib/form-utils';

function withoutId(raw: Record<string, string>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...raw };
  delete out.id;
  delete out.locale;
  return out;
}

export async function updateCompanyAction(formData: FormData): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await getCurrentTenant('company.manage');
    const input = withoutId(formToObject(formData));
    if (typeof input.legalMentions !== 'string') input.legalMentions = '';
    if (typeof input.invoiceFooterNote !== 'string') input.invoiceFooterNote = '';
    if (typeof input.latePenaltyRate !== 'string') input.latePenaltyRate = '';
    await updateCompany(ctx, input);
    revalidatePath('/[locale]', 'layout');
    return undefined;
  });
}

export async function updateCompanySettingsAction(formData: FormData): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await getCurrentTenant('company.manage');
    const raw = formToObject(formData);
    const input = {
      requireClientIce: checkbox(formData, 'requireClientIce'),
      cashLimit: raw.cashLimit ?? '0',
      cashLimitPeriod: raw.cashLimitPeriod,
      cashLimitMode: raw.cashLimitMode,
      reminderDaysBefore: raw.reminderDaysBefore,
      paymentTermsDays: raw.paymentTermsDays,
      latePenaltyRate: raw.latePenaltyRate ?? '',
      legalMentions: raw.legalMentions ?? '',
      invoiceFooterNote: raw.invoiceFooterNote ?? '',
    };
    await updateCompanySettings(ctx, input);
    revalidatePath('/[locale]', 'layout');
    return undefined;
  });
}

export async function updateEInvoiceSettingsAction(formData: FormData): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await getCurrentTenant('einvoice.manage');
    const raw = formToObject(formData);
    await updateEInvoiceSettings(ctx, {
      einvoiceEnabled: checkbox(formData, 'einvoiceEnabled'),
      einvoiceEnv: raw.einvoiceEnv,
      einvoiceMaxAttempts: raw.einvoiceMaxAttempts,
      einvoiceRetryBaseMinutes: raw.einvoiceRetryBaseMinutes,
    });
    revalidatePath('/[locale]/einvoice', 'page');
    revalidatePath('/[locale]/settings', 'page');
    return undefined;
  });
}

export async function updateWithholdingSettingsAction(formData: FormData): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await getCurrentTenant('company.manage');
    const raw = formToObject(formData);
    await updateWithholdingSettings(ctx, {
      withholdingEnabled: checkbox(formData, 'withholdingEnabled'),
      withholdingRate: raw.withholdingRate ?? '',
      withholdingThreshold: raw.withholdingThreshold ?? '0',
    });
    revalidatePath('/[locale]', 'layout');
    revalidatePath('/[locale]/settings', 'page');
    return undefined;
  });
}

export async function updateRetentionSettingsAction(formData: FormData): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await getCurrentTenant('company.manage');
    const raw = formToObject(formData);
    await updateRetentionSettings(ctx, {
      attachmentRetentionDays: raw.attachmentRetentionDays ?? '0',
      archiveRetentionDays: raw.archiveRetentionDays ?? '0',
    });
    revalidatePath('/[locale]/settings', 'page');
    return undefined;
  });
}

export async function closeFiscalYearAction(formData: FormData): Promise<ActionResult<{ year: number }>> {
  return runAction(async () => {
    const ctx = await getCurrentTenant('accounting.write');
    const raw = formToObject(formData);
    const res = await closeFiscalYear(ctx, { year: raw.year });
    revalidatePath('/[locale]/settings', 'page');
    revalidatePath('/[locale]/accounting', 'page');
    return { year: res.year };
  });
}

export async function deleteCompanyAction(formData: FormData): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await getCurrentTenant('company.delete');
    const raw = formToObject(formData);
    await deleteCompany(ctx, { confirmName: raw.confirmName ?? '' });
    const store = await cookies();
    store.delete(COMPANY_COOKIE);
    revalidatePath('/[locale]', 'layout');
    return undefined;
  });
}

// ---------------------------------------------------------------------------
// Taxes
// ---------------------------------------------------------------------------

export async function createTaxAction(formData: FormData): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const ctx = await getCurrentTenant('tax.write');
    const raw = withoutId(formToObject(formData));
    const res = await createTax(ctx, {
      ...raw,
      isActive: checkbox(formData, 'isActive'),
      isDefault: checkbox(formData, 'isDefault'),
    });
    revalidatePath('/[locale]/settings', 'page');
    return res;
  });
}

export async function updateTaxAction(formData: FormData): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await getCurrentTenant('tax.write');
    const raw = formToObject(formData);
    const id = raw.id;
    const input = withoutId(raw);
    await updateTax(ctx, id, {
      ...input,
      isActive: checkbox(formData, 'isActive'),
      isDefault: checkbox(formData, 'isDefault'),
    });
    revalidatePath('/[locale]/settings', 'page');
    return undefined;
  });
}

export async function setDefaultTaxAction(formData: FormData): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await getCurrentTenant('tax.write');
    const id = String(formData.get('id') ?? '');
    const kind = String(formData.get('kind') ?? 'COLLECTED') as 'COLLECTED' | 'DEDUCTIBLE';
    await setDefaultTax(ctx, id, kind);
    revalidatePath('/[locale]/settings', 'page');
    return undefined;
  });
}

// ---------------------------------------------------------------------------
// Banques
// ---------------------------------------------------------------------------

export async function createBankAccountAction(formData: FormData): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const ctx = await getCurrentTenant('company.manage');
    const raw = withoutId(formToObject(formData));
    const res = await createBankAccount(ctx, { ...raw, isDefault: checkbox(formData, 'isDefault') });
    revalidatePath('/[locale]/settings', 'page');
    return res;
  });
}

export async function updateBankAccountAction(formData: FormData): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await getCurrentTenant('company.manage');
    const raw = formToObject(formData);
    const id = raw.id;
    await updateBankAccount(ctx, id, { ...withoutId(raw), isDefault: checkbox(formData, 'isDefault') });
    revalidatePath('/[locale]/settings', 'page');
    return undefined;
  });
}

export async function deleteBankAccountAction(formData: FormData): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await getCurrentTenant('company.manage');
    await deleteBankAccount(ctx, String(formData.get('id') ?? ''));
    revalidatePath('/[locale]/settings', 'page');
    return undefined;
  });
}

// ---------------------------------------------------------------------------
// Comptes, règles, rubriques, séquences
// ---------------------------------------------------------------------------

export async function createAccountAction(formData: FormData): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const ctx = await getCurrentTenant('accounting.write');
    const raw = withoutId(formToObject(formData));
    const res = await createAccount(ctx, { ...raw, isActive: checkbox(formData, 'isActive') });
    revalidatePath('/[locale]/settings', 'page');
    return res;
  });
}

export async function updateAccountAction(formData: FormData): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await getCurrentTenant('accounting.write');
    const raw = formToObject(formData);
    const id = raw.id;
    await updateAccount(ctx, id, { ...withoutId(raw), isActive: checkbox(formData, 'isActive') });
    revalidatePath('/[locale]/settings', 'page');
    return undefined;
  });
}

export async function updateAccountingRuleAction(formData: FormData): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await getCurrentTenant('accounting.write');
    await updateAccountingRule(ctx, { key: formData.get('key'), accountCode: formData.get('accountCode') });
    revalidatePath('/[locale]/settings', 'page');
    return undefined;
  });
}

export async function updateReportRubriqueAction(formData: FormData): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await getCurrentTenant('tax.write');
    await updateReportRubrique(ctx, {
      key: formData.get('key'),
      label: formData.get('label'),
      rubriqueCode: formData.get('rubriqueCode') ?? '',
    });
    revalidatePath('/[locale]/settings', 'page');
    return undefined;
  });
}

export async function updateSequenceAction(formData: FormData): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await getCurrentTenant('company.manage');
    await updateSequence(ctx, {
      type: formData.get('type'),
      fiscalYear: formData.get('fiscalYear'),
      prefix: formData.get('prefix'),
      nextValue: formData.get('nextValue'),
    });
    revalidatePath('/[locale]/settings', 'page');
    return undefined;
  });
}

// ---------------------------------------------------------------------------
// Membres
// ---------------------------------------------------------------------------

export async function inviteMemberAction(formData: FormData): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await getCurrentTenant('members.manage');
    await inviteMember(ctx, { email: formData.get('email'), role: formData.get('role') });
    revalidatePath('/[locale]/settings', 'page');
    return undefined;
  });
}

export async function changeMemberRoleAction(formData: FormData): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await getCurrentTenant('members.manage');
    const role = String(formData.get('role') ?? '');
    if (!ROLES.includes(role as Role)) return { ok: false, error: 'errors.validation' } as never;
    await changeMemberRole(ctx, String(formData.get('id') ?? ''), role as Role);
    revalidatePath('/[locale]/settings', 'page');
    return undefined;
  });
}

export async function removeMemberAction(formData: FormData): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await getCurrentTenant('members.manage');
    await removeMember(ctx, String(formData.get('id') ?? ''));
    revalidatePath('/[locale]/settings', 'page');
    return undefined;
  });
}
