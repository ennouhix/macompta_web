import { getCurrentTenant } from '@/lib/authz';
import { toActionError, Errors } from '@/lib/errors';
import { forCompany } from '@/lib/tenant';
import { getCompany, toCompanyDto } from '@/lib/services/companies';
import { renderDepositSlipPdf } from '@/lib/pdf/deposit-slip';
import { parseDateOnly, todayDateOnly } from '@/lib/dates';
import { toCents } from '@/lib/money';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const ids = [
      ...new Set(
        [...url.searchParams.getAll('ids'), ...(url.searchParams.get('ids') ?? '').split(',')]
          .map((s) => s.trim())
          .filter(Boolean),
      ),
    ];
    if (ids.length === 0) throw Errors.badRequest('instruments.depositSlipNeedSelection');
    const langRaw = url.searchParams.get('lang') ?? 'fr';
    const lang = ['fr', 'ar', 'en'].includes(langRaw) ? langRaw : 'fr';
    const tenant = await getCurrentTenant();
    const db = forCompany(tenant.companyId);
    const instruments = await db.paymentInstrument.findMany({
      where: { id: { in: ids } },
      include: { payment: { include: { partner: { select: { name: true } } } } },
      orderBy: { dueDate: 'asc' },
    });
    if (instruments.length === 0) throw Errors.notFound();
    const banks = await db.bankAccount.findMany({ orderBy: [{ isDefault: 'desc' }, { label: 'asc' }] });
    const bankId = url.searchParams.get('bankAccountId');
    const bank = banks.find((b) => b.id === bankId) ?? banks[0] ?? null;
    const company = toCompanyDto((await getCompany(tenant.companyId)) as never);
    const depositDate = url.searchParams.get('date')
      ? parseDateOnly(url.searchParams.get('date')!)
      : todayDateOnly();
    const buf = await renderDepositSlipPdf({
      company: {
        name: company.name,
        ice: company.ice,
        ifNumber: company.ifNumber,
        address: company.address,
        city: company.city,
      },
      bank: bank ? { label: bank.label, bankName: bank.bankName, rib: bank.rib } : null,
      instruments: instruments.map((i) => ({
        type: i.type,
        number: i.number,
        bankName: i.bankName,
        drawer: i.payment.partner.name,
        dueDate: i.dueDate,
        amountCents: toCents(i.amountCents),
      })),
      depositDate,
      locale: lang,
    });
    return new Response(new Uint8Array(buf), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': 'inline; filename="bordereau-remise.pdf"',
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
