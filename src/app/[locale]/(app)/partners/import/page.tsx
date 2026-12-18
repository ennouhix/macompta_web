import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link, redirect } from '@/i18n/navigation';
import { getCurrentTenant } from '@/lib/authz';
import { can } from '@/lib/rbac';
import { PartnerImportForm } from '@/components/partner-import-form';
import { Card, CardContent, PageHeader } from '@/components/ui';

export default async function ImportPartnersPage({ params }: { params: Promise<{ locale: string }> }) {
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
      <PageHeader
        title={t('importTitle')}
        subtitle={t('csvHelp')}
        actions={
          <Link href="/partners" className="btn-outline btn-sm">
            {tc('back')}
          </Link>
        }
      />
      <Card>
        <CardContent>
          <PartnerImportForm />
        </CardContent>
      </Card>
    </div>
  );
}
