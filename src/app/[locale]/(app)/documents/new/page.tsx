import { getTranslations, setRequestLocale } from 'next-intl/server';
import { redirect } from '@/i18n/navigation';
import { getCurrentTenant } from '@/lib/authz';
import { can } from '@/lib/rbac';
import { listPartners } from '@/lib/services/partners';
import { listProducts, listTaxes } from '@/lib/services/catalog';
import { getCompany } from '@/lib/services/companies';
import { forCompany } from '@/lib/tenant';
import { DocumentForm, type DocFormInitial, type DocType } from '@/components/document-form';
import { PageHeader, Card, CardContent } from '@/components/ui';
import { addDays, formatDateOnly, todayDateOnly } from '@/lib/dates';
import { sp, type SearchParams } from '@/lib/search-params';
import { centsToDecimalString, toCents } from '@/lib/money';

export const dynamic = 'force-dynamic';

const TYPES: DocType[] = ['QUOTE', 'INVOICE', 'CREDIT_NOTE', 'PURCHASE_ORDER', 'PURCHASE_INVOICE'];

export default async function NewDocumentPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { locale } = await params;
  const qs = await searchParams;
  setRequestLocale(locale);
  const t = await getTranslations('documents');
  const tenant = await getCurrentTenant();
  if (!can(tenant.role, 'documents.write')) {
    redirect({ href: '/documents', locale });
    return null;
  }
  const company = await getCompany(tenant.companyId);
  const [partnersRes, taxes, productsRes] = await Promise.all([
    listPartners(tenant.companyId, { pageSize: 100 }),
    listTaxes(tenant.companyId),
    listProducts(tenant.companyId, { activeOnly: true }),
  ]);
  const db = forCompany(tenant.companyId);
  const invoiceDocs = await db.document.findMany({
    where: { type: 'INVOICE', status: { in: ['VALIDATED', 'PARTIALLY_PAID', 'PAID'] } },
    include: { partner: { select: { id: true, name: true } } },
    orderBy: [{ issueDate: 'desc' }],
    take: 200,
  });

  const typeParam = sp(qs.type) as DocType;
  const defaultType: DocType = TYPES.includes(typeParam) ? typeParam : 'INVOICE';
  const partnerParam = sp(qs.partnerId);
  const originalParam = sp(qs.originalInvoiceId);
  const today = todayDateOnly();
  const due = addDays(today, company.paymentTermsDays);

  let initial: DocFormInitial | undefined;
  if (originalParam) {
    const inv = invoiceDocs.find((d) => d.id === originalParam);
    if (inv) {
      const invoiceTaxes = taxes.filter((x) => x.kind === 'COLLECTED');
      const stdTax = invoiceTaxes.find((x) => x.category === 'STANDARD' && x.isActive) ?? invoiceTaxes[0];
      initial = {
        id: '',
        type: 'CREDIT_NOTE',
        partnerId: inv.partnerId,
        issueDate: formatDateOnly(today),
        dueDate: '',
        notes: '',
        paymentTerms: '',
        latePenaltyNote: '',
        originalInvoiceId: inv.id,
        lines: [
          {
            description: inv.number ? `Avoir sur facture ${inv.number}` : 'Avoir',
            unit: 'U',
            quantity: '1',
            priceHt: centsToDecimalString(toCents(inv.totalHtCents)),
            discount: '0',
            taxId: stdTax?.id ?? '',
            isAsset: false,
          },
        ],
      };
    }
  }

  return (
    <div>
      <PageHeader title={t('newTitle')} subtitle={t('subtitle')} />
      <Card>
        <CardContent>
          <DocumentForm
            locale={locale}
            partners={partnersRes.items.map((p) => ({ id: p.id, name: p.name, type: p.type }))}
            taxes={taxes
              .filter((x) => x.isActive)
              .map((x) => ({
                id: x.id,
                name: x.name,
                rateBps: x.rateBps,
                ratePercent: x.ratePercent,
                kind: x.kind,
                category: x.category,
              }))}
            products={productsRes.items.map((p) => ({
              id: p.id,
              name: p.name,
              description: p.description,
              priceHt: p.priceHt,
              unit: p.unit,
              taxId: p.taxId,
            }))}
            invoices={invoiceDocs.map((d) => ({
              id: d.id,
              number: d.number,
              partnerId: d.partnerId,
              partnerName: d.partner.name,
            }))}
            initial={initial}
            defaultIssueDate={formatDateOnly(today)}
            defaultDueDate={formatDateOnly(due)}
            defaultPaymentTerms={`${company.paymentTermsDays} jours`}
            defaultType={defaultType}
            defaultPartnerId={partnerParam}
          />
        </CardContent>
      </Card>
    </div>
  );
}
