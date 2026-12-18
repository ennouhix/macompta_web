import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link, redirect } from '@/i18n/navigation';
import { getCurrentTenant } from '@/lib/authz';
import { can } from '@/lib/rbac';
import { listTaxes } from '@/lib/services/catalog';
import { forCompany } from '@/lib/tenant';
import { updateProductAction } from '@/app/actions/products';
import { ActionForm } from '@/components/action-form';
import { ProductFormFields } from '@/components/product-form-fields';
import { Card, CardContent, PageHeader } from '@/components/ui';
import { centsToDecimalString, toCents } from '@/lib/money';

export const dynamic = 'force-dynamic';

export default async function EditProductPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('products');
  const tc = await getTranslations('common');
  const tenant = await getCurrentTenant();
  if (!can(tenant.role, 'products.write')) {
    redirect({ href: '/products', locale });
    return null;
  }
  const db = forCompany(tenant.companyId);
  const product = await db.product.findFirst({ where: { id } });
  if (!product) notFound();
  const taxes = await listTaxes(tenant.companyId);
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title={t('edit')}
        subtitle={product.name}
        actions={
          <Link href="/products" className="btn-outline btn-sm">
            {tc('back')}
          </Link>
        }
      />
      <Card>
        <CardContent>
          <ActionForm
            action={updateProductAction}
            submitLabel="common.save"
            successMessage="products.updated"
            data-testid="product-form"
          >
            <input type="hidden" name="id" value={product.id} />
            <ProductFormFields
              product={{
                name: product.name,
                description: product.description,
                priceHt: centsToDecimalString(toCents(product.priceHtCents)),
                taxId: product.taxId,
                unit: product.unit,
                isActive: product.isActive,
              }}
              taxes={taxes}
            />
          </ActionForm>
        </CardContent>
      </Card>
    </div>
  );
}
