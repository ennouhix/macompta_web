'use server';

import { revalidatePath } from 'next/cache';
import { getCurrentTenant } from '@/lib/authz';
import { runAction, type ActionResult } from '@/lib/errors';
import { formToObject } from '@/lib/form-utils';
import {
  createPayment,
  transitionInstrument,
  listPayableDocuments,
  listInstruments,
  remitWithholding,
} from '@/lib/services/payments';

export interface PayableDocDto {
  id: string;
  number: string | null;
  issueDate: string;
  dueDate: string | null;
  totalTtcCents: number;
  withholdingCents: number;
  paidCents: number;
  creditedCents: number;
  balanceDueCents: number;
}

export async function getPayableDocumentsAction(
  partnerId: string,
  direction: 'INBOUND' | 'OUTBOUND',
): Promise<ActionResult<PayableDocDto[]>> {
  return runAction(async () => {
    const ctx = await getCurrentTenant();
    const docs = await listPayableDocuments(ctx.companyId, partnerId, direction);
    return docs.map((d) => ({
      id: d.id,
      number: d.number,
      issueDate: d.issueDate.toISOString().slice(0, 10),
      dueDate: d.dueDate ? d.dueDate.toISOString().slice(0, 10) : null,
      totalTtcCents: d.totalTtcCents,
      withholdingCents: d.withholdingCents,
      paidCents: d.paidCents,
      creditedCents: d.creditedCents,
      balanceDueCents: d.balanceDueCents,
    }));
  });
}

export async function remitWithholdingAction(
  formData: FormData,
): Promise<ActionResult<{ id: string; entryNumber: string }>> {
  return runAction(async () => {
    const ctx = await getCurrentTenant('payments.write');
    const raw = formToObject(formData);
    const res = await remitWithholding(ctx, {
      date: raw.date ?? '',
      amount: raw.amount ?? '',
      method: raw.method ?? '',
      reference: raw.reference ?? '',
    });
    revalidatePath('/[locale]/payments', 'page');
    revalidatePath('/[locale]/accounting', 'page');
    revalidatePath('/[locale]/settings', 'page');
    return res;
  });
}

export async function createPaymentAction(
  input: unknown,
): Promise<ActionResult<{ id: string; warning?: string }>> {
  return runAction(async () => {
    const ctx = await getCurrentTenant('payments.write');
    const res = await createPayment(ctx, input);
    revalidatePath('/[locale]/payments', 'page');
    revalidatePath('/[locale]/instruments', 'page');
    revalidatePath('/[locale]/documents', 'page');
    return res;
  });
}

export async function transitionInstrumentAction(input: unknown): Promise<ActionResult<{ status: string }>> {
  return runAction(async () => {
    const ctx = await getCurrentTenant('instruments.write');
    const res = await transitionInstrument(ctx, input);
    revalidatePath('/[locale]/instruments', 'page');
    revalidatePath('/[locale]/documents', 'page');
    return res;
  });
}

export async function listInstrumentsAction(): Promise<
  ActionResult<Awaited<ReturnType<typeof listInstruments>>>
> {
  return runAction(async () => {
    const ctx = await getCurrentTenant();
    return listInstruments(ctx.companyId);
  });
}
