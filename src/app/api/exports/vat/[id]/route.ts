import { getCurrentTenant } from '@/lib/authz';
import { toActionError } from '@/lib/errors';
import { getVatReport } from '@/lib/services/vat';
import { vatReportCsv, vatReportXlsx } from '@/lib/exports/reports';
import { renderVatReportPdf } from '@/lib/pdf/reports';

export const dynamic = 'force-dynamic';

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const url = new URL(request.url);
    const format = url.searchParams.get('format') ?? 'pdf';
    const langRaw = url.searchParams.get('lang') ?? 'fr';
    const lang = ['fr', 'ar', 'en'].includes(langRaw) ? langRaw : 'fr';
    const tenant = await getCurrentTenant();
    const report = await getVatReport(tenant.companyId, id);
    const base = `tva-${report.snapshot.periodLabel.replace(/[^A-Za-z0-9._-]/g, '_')}`;
    if (format === 'csv') {
      return new Response(vatReportCsv(report.snapshot), {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="${base}.csv"`,
          'Cache-Control': 'no-store',
        },
      });
    }
    if (format === 'xlsx') {
      const buf = await vatReportXlsx(report.snapshot);
      return new Response(new Uint8Array(buf), {
        headers: {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': `attachment; filename="${base}.xlsx"`,
          'Cache-Control': 'no-store',
        },
      });
    }
    const buf = await renderVatReportPdf(report.snapshot, lang);
    return new Response(new Uint8Array(buf), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="${base}.pdf"`,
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
