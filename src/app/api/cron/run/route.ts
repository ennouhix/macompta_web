import { runAllReminders } from '@/lib/services/payments';
import { processPendingEInvoices } from '@/lib/services/einvoice';
import { prisma } from '@/lib/db';

export const dynamic = 'force-dynamic';

async function handle(request: Request) {
  const secret = process.env.CRON_SECRET;
  const provided = request.headers.get('x-cron-secret') ?? new URL(request.url).searchParams.get('secret');
  if (!secret || provided !== secret) {
    return Response.json({ error: 'errors.forbidden' }, { status: 401 });
  }
  const reminders = await runAllReminders();
  const einvoice = await processPendingEInvoices();
  const companies = await prisma.company.count();
  return Response.json({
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
  });
}

export async function GET(request: Request) {
  return handle(request);
}

export async function POST(request: Request) {
  return handle(request);
}
