'use server';

import { revalidatePath } from 'next/cache';
import { getCurrentTenant } from '@/lib/authz';
import { runAction, type ActionResult } from '@/lib/errors';
import { generateVatReport } from '@/lib/services/vat';
import { formToObject } from '@/lib/form-utils';

export async function generateVatReportAction(formData: FormData): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const ctx = await getCurrentTenant('tax.write');
    const raw = formToObject(formData);
    const res = await generateVatReport(ctx, {
      periodType: raw.periodType,
      year: raw.year,
      period: raw.period,
      regime: raw.regime || undefined,
    });
    revalidatePath('/[locale]/vat', 'page');
    return { id: res.id };
  });
}

export async function generateVatReportObjectAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const ctx = await getCurrentTenant('tax.write');
    const res = await generateVatReport(ctx, input);
    revalidatePath('/[locale]/vat', 'page');
    return { id: res.id };
  });
}
