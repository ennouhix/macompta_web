'use server';

import { revalidatePath } from 'next/cache';
import { getCurrentTenant } from '@/lib/authz';
import { runAction, type ActionResult } from '@/lib/errors';
import { processPendingEInvoices, retryEInvoice, type EInvoiceProcessSummary } from '@/lib/services/einvoice';

export async function runEInvoiceQueueAction(): Promise<ActionResult<EInvoiceProcessSummary>> {
  return runAction(async () => {
    const ctx = await getCurrentTenant('einvoice.manage');
    const summary = await processPendingEInvoices({ companyId: ctx.companyId });
    revalidatePath('/[locale]/einvoice', 'page');
    return summary;
  });
}

export async function retryEInvoiceAction(formData: FormData): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await getCurrentTenant('einvoice.manage');
    const id = String(formData.get('id') ?? '');
    await retryEInvoice(ctx, id);
    revalidatePath('/[locale]/einvoice', 'page');
    return undefined;
  });
}
