'use server';

import { revalidatePath } from 'next/cache';
import { getCurrentTenant } from '@/lib/authz';
import { runAction, type ActionResult } from '@/lib/errors';
import { createPartner, updatePartner, deletePartner, importPartnersCsv } from '@/lib/services/partners';
import { formToObject, checkbox } from '@/lib/form-utils';

export async function createPartnerAction(
  formData: FormData,
): Promise<ActionResult<{ id: string; warning?: string }>> {
  return runAction(async () => {
    const ctx = await getCurrentTenant('partners.write');
    const raw = formToObject(formData);
    const input = {
      ...raw,
      type: raw.type,
      ice: raw.ice ?? '',
      isActive: checkbox(formData, 'isActive'),
    };
    const res = await createPartner(ctx, input);
    if (res.duplicateIceOf) {
      revalidatePath('/[locale]/partners', 'page');
      return { id: res.partner.id, warning: 'warnings.duplicateIce' };
    }
    revalidatePath('/[locale]/partners', 'page');
    return { id: res.partner.id };
  });
}

export async function updatePartnerAction(formData: FormData): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await getCurrentTenant('partners.write');
    const raw = formToObject(formData);
    const id = raw.id;
    const input = { ...raw, ice: raw.ice ?? '', isActive: checkbox(formData, 'isActive') };
    delete (input as Record<string, unknown>).id;
    await updatePartner(ctx, id, input);
    revalidatePath('/[locale]/partners', 'page');
    return undefined;
  });
}

export async function deletePartnerAction(id: string): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await getCurrentTenant('partners.write');
    await deletePartner(ctx, id);
    revalidatePath('/[locale]/partners', 'page');
    return undefined;
  });
}

export async function deletePartnerFormAction(formData: FormData): Promise<ActionResult<undefined>> {
  return deletePartnerAction(String(formData.get('id') ?? ''));
}

export async function importPartnersAction(csvText: string): Promise<
  ActionResult<{
    created: number;
    skipped: number;
    errors: { line: number; message: string }[];
    duplicateWarnings: string[];
  }>
> {
  return runAction(async () => {
    const ctx = await getCurrentTenant('partners.write');
    const res = await importPartnersCsv(ctx, csvText);
    revalidatePath('/[locale]/partners', 'page');
    return res;
  });
}
