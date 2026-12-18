'use server';

import { revalidatePath } from 'next/cache';
import { getCurrentTenant } from '@/lib/authz';
import { runAction, toActionError, type ActionResult } from '@/lib/errors';
import {
  createDocument,
  updateDocument,
  deleteDocument,
  validateDocument,
  cancelDocument,
  convertQuoteToInvoice,
  createCreditNoteFromInvoice,
} from '@/lib/services/documents';
import { saveAttachment, deleteAttachment } from '@/lib/services/misc';
import { sendDocumentEmail } from '@/lib/document-delivery';

function revalidateDocs() {
  revalidatePath('/[locale]/documents', 'page');
}

export async function createDocumentAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const ctx = await getCurrentTenant('documents.write');
    const res = await createDocument(ctx, input);
    revalidateDocs();
    return res;
  });
}

export async function updateDocumentAction(id: string, input: unknown): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await getCurrentTenant('documents.write');
    await updateDocument(ctx, id, input);
    revalidateDocs();
    return undefined;
  });
}

export async function createAndValidateDocumentAction(
  input: unknown,
): Promise<ActionResult<{ id: string; number: string }>> {
  return runAction(async () => {
    const ctx = await getCurrentTenant('documents.write');
    const created = await createDocument(ctx, input);
    const validated = await validateDocument(ctx, created.id);
    revalidateDocs();
    return { id: validated.id, number: validated.number };
  });
}

export async function updateAndValidateDocumentAction(
  id: string,
  input: unknown,
): Promise<ActionResult<{ id: string; number: string }>> {
  return runAction(async () => {
    const ctx = await getCurrentTenant('documents.write');
    await updateDocument(ctx, id, input);
    const validated = await validateDocument(ctx, id);
    revalidateDocs();
    return { id: validated.id, number: validated.number };
  });
}

export async function updateDocumentFormAction(id: string, input: unknown): Promise<ActionResult<undefined>> {
  return updateDocumentAction(id, input);
}

export async function validateDocumentAction(
  id: string,
): Promise<ActionResult<{ id: string; number: string }>> {
  return runAction(async () => {
    const ctx = await getCurrentTenant('documents.write');
    const res = await validateDocument(ctx, id);
    revalidateDocs();
    return res;
  });
}

export async function validateDocumentFormAction(
  formData: FormData,
): Promise<ActionResult<{ id: string; number: string }>> {
  const id = String(formData.get('id') ?? '');
  return validateDocumentAction(id);
}

export async function deleteDocumentAction(id: string): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await getCurrentTenant('documents.write');
    await deleteDocument(ctx, id);
    revalidateDocs();
    return undefined;
  });
}

export async function deleteDocumentFormAction(formData: FormData): Promise<ActionResult<undefined>> {
  return deleteDocumentAction(String(formData.get('id') ?? ''));
}

export async function cancelDocumentAction(id: string): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await getCurrentTenant('documents.write');
    await cancelDocument(ctx, id);
    revalidateDocs();
    return undefined;
  });
}

export async function cancelDocumentFormAction(formData: FormData): Promise<ActionResult<undefined>> {
  return cancelDocumentAction(String(formData.get('id') ?? ''));
}

export async function convertQuoteAction(id: string): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const ctx = await getCurrentTenant('documents.write');
    const res = await convertQuoteToInvoice(ctx, id);
    revalidateDocs();
    return res;
  });
}

export async function convertQuoteFormAction(formData: FormData): Promise<ActionResult<{ id: string }>> {
  return convertQuoteAction(String(formData.get('id') ?? ''));
}

export async function createCreditNoteAction(invoiceId: string): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const ctx = await getCurrentTenant('documents.write');
    const res = await createCreditNoteFromInvoice(ctx, invoiceId);
    revalidateDocs();
    return res;
  });
}

export async function createCreditNoteFormAction(formData: FormData): Promise<ActionResult<{ id: string }>> {
  return createCreditNoteAction(String(formData.get('id') ?? ''));
}

export async function convertQuoteAndRedirectAction(
  formData: FormData,
): Promise<ActionResult<{ id: string }>> {
  return convertQuoteAction(String(formData.get('id') ?? ''));
}

export async function createCreditNoteAndRedirectAction(
  formData: FormData,
): Promise<ActionResult<{ id: string }>> {
  return createCreditNoteAction(String(formData.get('id') ?? ''));
}

export async function sendDocumentEmailAction(formData: FormData): Promise<ActionResult<{ email: string }>> {
  try {
    const ctx = await getCurrentTenant('documents.write');
    const id = String(formData.get('id') ?? '');
    const locale = String(formData.get('locale') ?? 'fr');
    const { email } = await sendDocumentEmail(ctx, id, locale);
    return { ok: true, data: { email } };
  } catch (error) {
    if (error instanceof Error && error.message === 'documents.emailNoAddress') {
      return { ok: false, error: 'documents.emailNoAddress' };
    }
    return toActionError(error);
  }
}

export async function uploadAttachmentAction(formData: FormData): Promise<ActionResult<{ id: string }>> {
  try {
    const ctx = await getCurrentTenant('attachments.write');
    const file = formData.get('file');
    const documentIdRaw = String(formData.get('documentId') ?? '');
    if (!(file instanceof File) || file.size === 0) return { ok: false, error: 'errors.attachmentEmpty' };
    const buffer = Buffer.from(await file.arrayBuffer());
    const res = await saveAttachment(ctx, documentIdRaw || null, {
      name: file.name,
      type: file.type,
      buffer,
    });
    if (documentIdRaw) revalidatePath(`/[locale]/documents/${documentIdRaw}`, 'page');
    return { ok: true, data: res };
  } catch (error) {
    return toActionError(error);
  }
}

export async function deleteAttachmentFormAction(formData: FormData): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await getCurrentTenant('attachments.write');
    const id = String(formData.get('id') ?? '');
    const documentId = String(formData.get('documentId') ?? '');
    await deleteAttachment(ctx, id);
    if (documentId) revalidatePath(`/[locale]/documents/${documentId}`, 'page');
    return undefined;
  });
}
