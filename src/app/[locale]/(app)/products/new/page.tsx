import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link, redirect } from '@/i18n/navigation';
import { getCurrentTenant } from '@/lib/authz';
import { can } from '@/lib/rbac';
import { listTaxes } from '@/lib/services/catalog';
import { createProductAction } from '@/app/actions/products';
import { ActionForm } from '@/components/action-form';
import { ProductFormFields } from '@/components/product-form-fields';
import { Card, CardContent, PageHeader } from '@/components/ui';

export default async function NewProductPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('products');
  const tc = await getTranslations('common');
  const tenant = await getCurrentTenant();
  if (!can(tenant.role, 'products.write')) {
    redirect({ href: '/products', locale });
    return null;
  }
  const taxes = await listTaxes(tenant.companyId);
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title={t('new')} subtitle={t('subtitle')} />
      <Card>
        <CardContent>
          <ActionForm
            action={createProductAction}
            submitLabel="common.create"
            redirectTo={`/${locale}/products`}
            successMessage="products.created"
            data-testid="product-form"
          >
            <ProductFormFields taxes={taxes} />
          </ActionForm>
        </CardContent>
      </Card>
      <p className="mt-4">
        <Link href="/products" className="text-sm text-primary hover:underline">
          ← {tc('back')}
        </Link>
      </p>
    </div>
  );
}
