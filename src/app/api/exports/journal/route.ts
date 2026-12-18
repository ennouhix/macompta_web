import { getCurrentTenant } from '@/lib/authz';
import { toActionError } from '@/lib/errors';
import { getPurchaseJournal, getSalesJournal } from '@/lib/services/vat';
import { getCompany } from '@/lib/services/companies';
import { journalCsv, journalXlsx } from '@/lib/exports/reports';
import { renderJournalPdf } from '@/lib/pdf/reports';
import { monthBounds, parseDateOnly, todayDateOnly } from '@/lib/dates';
import fr from '../../../../../messages/fr.json';
import ar from '../../../../../messages/ar.json';
import en from '../../../../../messages/en.json';

export const dynamic = 'force-dynamic';

const MESSAGES: Record<string, typeof fr> = { fr, ar, en };

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const kind = url.searchParams.get('kind') === 'purchases' ? 'purchases' : 'sales';
    const format = url.searchParams.get('format') ?? 'pdf';
    const langRaw = url.searchParams.get('lang') ?? 'fr';
    const lang = ['fr', 'ar', 'en'].includes(langRaw) ? langRaw : 'fr';
    const today = todayDateOnly();
    const defaultFrom = monthBounds(today.getUTCFullYear(), 1).start;
    const from = url.searchParams.get('from') ? parseDateOnly(url.searchParams.get('from')!) : defaultFrom;
    const to = url.searchParams.get('to') ? parseDateOnly(url.searchParams.get('to')!) : today;
    const tenant = await getCurrentTenant();
    const journal =
      kind === 'sales'
        ? await getSalesJournal(tenant.companyId, from, to)
        : await getPurchaseJournal(tenant.companyId, from, to);
    const base = `${kind === 'sales' ? 'journal-ventes' : 'journal-achats'}-${journal.from}-${journal.to}`;
    if (format === 'csv') {
      return new Response(journalCsv(journal), {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="${base}.csv"`,
          'Cache-Control': 'no-store',
        },
      });
    }
    if (format === 'xlsx') {
      const buf = await journalXlsx(journal);
      return new Response(new Uint8Array(buf), {
        headers: {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': `attachment; filename="${base}.xlsx"`,
          'Cache-Control': 'no-store',
        },
      });
    }
    const company = await getCompany(tenant.companyId);
    const m = MESSAGES[lang] ?? fr;
    const buf = await renderJournalPdf({
      journal,
      title: kind === 'sales' ? m.pdf.journalSales : m.pdf.journalPurchases,
      companyName: company.name,
      locale: lang,
    });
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
