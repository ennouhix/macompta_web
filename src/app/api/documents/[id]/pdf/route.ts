import { getCurrentTenant } from '@/lib/authz';
import { toActionError } from '@/lib/errors';
import { renderDocumentPdf } from '@/lib/document-delivery';

export const dynamic = 'force-dynamic';

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const url = new URL(request.url);
    const langRaw = url.searchParams.get('lang') ?? 'fr';
    const lang = ['fr', 'ar', 'en'].includes(langRaw) ? langRaw : 'fr';
    const tenant = await getCurrentTenant();
    const buffer = await renderDocumentPdf(tenant.companyId, id, lang);
    const filename = `document-${id}-${lang}.pdf`;
    return new Response(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="${filename}"`,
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
