import { getCurrentTenant } from '@/lib/authz';
import { toActionError } from '@/lib/errors';
import { computeAgedReceivables } from '@/lib/services/vat';
import { getCompany } from '@/lib/services/companies';
import { agedCsv, agedXlsx } from '@/lib/exports/reports';
import { renderAgedPdf } from '@/lib/pdf/reports';
import { parseDateOnly, todayDateOnly } from '@/lib/dates';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const format = url.searchParams.get('format') ?? 'pdf';
    const langRaw = url.searchParams.get('lang') ?? 'fr';
    const lang = ['fr', 'ar', 'en'].includes(langRaw) ? langRaw : 'fr';
    const asOfRaw = url.searchParams.get('asOf');
    const asOf = asOfRaw ? parseDateOnly(asOfRaw) : todayDateOnly();
    const tenant = await getCurrentTenant();
    const aged = await computeAgedReceivables(tenant.companyId, asOf);
    const base = `balance-agee-${aged.asOf}`;
    if (format === 'csv') {
      return new Response(agedCsv(aged), {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="${base}.csv"`,
          'Cache-Control': 'no-store',
        },
      });
    }
    if (format === 'xlsx') {
      const buf = await agedXlsx(aged);
      return new Response(new Uint8Array(buf), {
        headers: {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': `attachment; filename="${base}.xlsx"`,
          'Cache-Control': 'no-store',
        },
      });
    }
    const company = await getCompany(tenant.companyId);
    const buf = await renderAgedPdf({ aged, companyName: company.name, locale: lang });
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
