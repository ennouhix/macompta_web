'use server';

import { revalidatePath } from 'next/cache';
import { getCurrentTenant } from '@/lib/authz';
import { runAction, type ActionResult } from '@/lib/errors';
import { createProduct, updateProduct, deleteProduct } from '@/lib/services/catalog';
import { formToObject, checkbox } from '@/lib/form-utils';

export async function createProductAction(formData: FormData): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const ctx = await getCurrentTenant('products.write');
    const raw = formToObject(formData);
    const res = await createProduct(ctx, { ...raw, isActive: checkbox(formData, 'isActive') });
    revalidatePath('/[locale]/products', 'page');
    return res;
  });
}

export async function updateProductAction(formData: FormData): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await getCurrentTenant('products.write');
    const raw = formToObject(formData);
    const id = raw.id;
    const input: Record<string, unknown> = { ...raw, isActive: checkbox(formData, 'isActive') };
    delete input.id;
    await updateProduct(ctx, id, input);
    revalidatePath('/[locale]/products', 'page');
    return undefined;
  });
}

export async function deleteProductAction(id: string): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await getCurrentTenant('products.write');
    await deleteProduct(ctx, id);
    revalidatePath('/[locale]/products', 'page');
    return undefined;
  });
}

export async function deleteProductFormAction(formData: FormData): Promise<ActionResult<undefined>> {
  return deleteProductAction(String(formData.get('id') ?? ''));
}
