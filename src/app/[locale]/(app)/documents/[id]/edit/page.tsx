import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { redirect } from '@/i18n/navigation';
import { getCurrentTenant } from '@/lib/authz';
import { can } from '@/lib/rbac';
import { getDocument } from '@/lib/services/documents';
import { listPartners } from '@/lib/services/partners';
import { listProducts, listTaxes } from '@/lib/services/catalog';
import { forCompany } from '@/lib/tenant';
import { DocumentForm } from '@/components/document-form';
import { PageHeader, Card, CardContent } from '@/components/ui';
import { formatDateOnly } from '@/lib/dates';
import { AppError } from '@/lib/errors';

export const dynamic = 'force-dynamic';

export default async function EditDocumentPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('documents');
  const tenant = await getCurrentTenant();
  if (!can(tenant.role, 'documents.write')) {
    redirect({ href: `/documents/${id}`, locale });
    return null;
  }
  let doc;
  try {
    doc = await getDocument(tenant.companyId, id);
  } catch (e) {
    if (e instanceof AppError) notFound();
    throw e;
  }
  if (doc.status !== 'DRAFT') {
    redirect({ href: `/documents/${id}`, locale });
    return null;
  }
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

  return (
    <div>
      <PageHeader title={t('editTitle')} subtitle={doc.number ?? t('newTitle')} />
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
            initial={{
              id: doc.id,
              type: doc.type,
              partnerId: doc.partnerId,
              issueDate: formatDateOnly(doc.issueDate),
              dueDate: doc.dueDate ? formatDateOnly(doc.dueDate) : '',
              notes: doc.notes ?? '',
              paymentTerms: doc.paymentTerms ?? '',
              latePenaltyNote: doc.latePenaltyNote ?? '',
              originalInvoiceId: doc.originalInvoiceId,
              lines: doc.lines.map((l) => ({
                description: l.description,
                unit: l.unit,
                quantity: l.quantity,
                priceHt: l.priceHt,
                discount: l.discountPercent,
                taxId: l.taxId ?? '',
                isAsset: l.isAsset,
              })),
            }}
            defaultIssueDate={formatDateOnly(doc.issueDate)}
            defaultDueDate=""
            defaultPaymentTerms=""
          />
        </CardContent>
      </Card>
    </div>
  );
}
