import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link, redirect } from '@/i18n/navigation';
import { getCurrentTenant } from '@/lib/authz';
import { can } from '@/lib/rbac';
import { createPartnerAction } from '@/app/actions/partners';
import { ActionForm } from '@/components/action-form';
import { PartnerFormFields } from '@/components/partner-form-fields';
import { Card, CardContent, PageHeader } from '@/components/ui';

export default async function NewPartnerPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('partners');
  const tc = await getTranslations('common');
  const tenant = await getCurrentTenant();
  if (!can(tenant.role, 'partners.write')) {
    redirect({ href: '/partners', locale });
    return null;
  }
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title={t('createTitle')} subtitle={t('subtitle')} />
      <Card>
        <CardContent>
          <ActionForm
            action={createPartnerAction}
            submitLabel="common.create"
            redirectTo={`/${locale}/partners`}
            successMessage="partners.created"
            data-testid="partner-form"
          >
            <PartnerFormFields />
          </ActionForm>
        </CardContent>
      </Card>
      <p className="mt-4">
        <Link href="/partners" className="text-sm text-primary hover:underline">
          ← {tc('back')}
        </Link>
      </p>
    </div>
  );
}
