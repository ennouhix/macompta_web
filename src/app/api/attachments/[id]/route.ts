import { getCurrentTenant } from '@/lib/authz';
import { toActionError } from '@/lib/errors';
import { getAttachmentContent } from '@/lib/services/misc';

export const dynamic = 'force-dynamic';

export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const tenant = await getCurrentTenant();
    const { attachment, buffer } = await getAttachmentContent(tenant.companyId, id);
    const asciiName = attachment.filename.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '_');
    return new Response(new Uint8Array(buffer), {
      headers: {
        'Content-Type': attachment.mimeType,
        'Content-Disposition': `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(attachment.filename)}`,
        'X-Content-Type-Options': 'nosniff',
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
