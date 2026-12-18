import { getCurrentTenant } from '@/lib/authz';
import { toActionError } from '@/lib/errors';
import { exportPartnersCsv } from '@/lib/services/partners';
import { toCsv } from '@/lib/csv';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const tenant = await getCurrentTenant();
    const rows = await exportPartnersCsv(tenant.companyId);
    return new Response(toCsv(rows), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="tiers.csv"',
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    const res = toActionError(error);
    const status = res.error === 'errors.unauthorized' ? 401 : res.error === 'errors.forbidden' ? 403 : 400;
    return Response.json({ error: res.error }, { status });
  }
}
