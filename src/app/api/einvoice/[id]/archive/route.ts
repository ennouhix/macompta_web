import { getCurrentTenant } from '@/lib/authz';
import { toActionError, Errors } from '@/lib/errors';
import { forCompany } from '@/lib/tenant';
import { readStorageFile } from '@/lib/storage';

export const dynamic = 'force-dynamic';

export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const tenant = await getCurrentTenant();
    const db = forCompany(tenant.companyId);
    const log = await db.eInvoiceLog.findFirst({ where: { id } });
    if (!log) throw Errors.notFound();
    if (!log.archivedPath) return Response.json({ error: 'errors.notFound' }, { status: 404 });
    const buffer = await readStorageFile(log.archivedPath);
    const asciiName = `${id}.json`;
    return new Response(new Uint8Array(buffer), {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="${asciiName}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    const res = toActionError(error);
    const status =
      res.error === 'errors.unauthorized'
        ? 401
        : res.error === 'errors.forbidden'
          ? 403
          : res.error === 'errors.notFound'
            ? 404
            : 400;
    return Response.json({ error: res.error }, { status });
  }
}
