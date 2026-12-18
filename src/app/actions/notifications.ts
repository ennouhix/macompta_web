'use server';

import { revalidatePath } from 'next/cache';
import { getCurrentTenant } from '@/lib/authz';
import { runAction, type ActionResult } from '@/lib/errors';
import { markAllNotificationsRead, markNotificationRead } from '@/lib/services/misc';

export async function markAllReadAction(): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await getCurrentTenant();
    await markAllNotificationsRead(ctx);
    revalidatePath('/[locale]', 'layout');
    return undefined;
  });
}

export async function markReadAction(id: string): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await getCurrentTenant();
    await markNotificationRead(ctx, id);
    revalidatePath('/[locale]', 'layout');
    return undefined;
  });
}
