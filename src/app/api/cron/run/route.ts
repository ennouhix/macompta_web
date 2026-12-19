import { runAllReminders } from '@/lib/services/payments';
import { processPendingEInvoices } from '@/lib/services/einvoice';
import { purgeExpiredStorage } from '@/lib/services/maintenance';
import { pruneRateLimits } from '@/lib/rate-limit';
import { prisma } from '@/lib/db';
import { logError, logInfo } from '@/lib/logger';

export const dynamic = 'force-dynamic';

async function handle(request: Request) {
  const secret = process.env.CRON_SECRET;
  const provided = request.headers.get('x-cron-secret') ?? new URL(request.url).searchParams.get('secret');
  if (!secret || provided !== secret) {
    return Response.json({ error: 'errors.forbidden' }, { status: 401 });
  }
  try {
    const reminders = await runAllReminders();
    const einvoice = await processPendingEInvoices();
    const rateLimitsPruned = await pruneRateLimits();
    const retention = await purgeExpiredStorage();
    const companies = await prisma.company.count();
    const payload = {
      ok: true,
      timestamp: new Date().toISOString(),
      companies,
      reminders: reminders.map((r) => ({
        companyId: r.companyId,
        notifications: r.notifications,
        emails: r.emails,
        skipped: r.skipped,
      })),
      einvoice,
      rateLimitsPruned,
      retention,
    };
    logInfo('cron_run', {
      companies,
      rateLimitsPruned,
      retention,
      einvoiceProcessed: einvoice.processed,
    });
    return Response.json(payload);
  } catch (error) {
    logError('cron_run_failed', { error });
    return Response.json({ ok: false, error: 'errors.unexpected' }, { status: 500 });
  }
}

export async function GET(request: Request) {
  return handle(request);
}

export async function POST(request: Request) {
  return handle(request);
}
