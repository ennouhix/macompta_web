import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link, redirect } from '@/i18n/navigation';
import { getCurrentTenant } from '@/lib/authz';
import { can } from '@/lib/rbac';
import { listPartners } from '@/lib/services/partners';
import { listBankAccounts } from '@/lib/services/catalog';
import { getCompany } from '@/lib/services/companies';
import { PaymentForm } from '@/components/payment-form';
import { Card, CardContent, PageHeader } from '@/components/ui';
import { todayDateOnly, formatDateOnly } from '@/lib/dates';
import { sp, type SearchParams } from '@/lib/search-params';

export const dynamic = 'force-dynamic';

export default async function NewPaymentPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { locale } = await params;
  const qs = await searchParams;
  setRequestLocale(locale);
  const t = await getTranslations('payments');
  const tc = await getTranslations('common');
  const tenant = await getCurrentTenant();
  if (!can(tenant.role, 'payments.write')) {
    redirect({ href: '/payments', locale });
    return null;
  }
  const [partnersRes, banks, company] = await Promise.all([
    listPartners(tenant.companyId, { pageSize: 200 }),
    listBankAccounts(tenant.companyId),
    getCompany(tenant.companyId),
  ]);
  const partnerParam = sp(qs.partnerId);
  const dirParam = sp(qs.direction);
  const initialDirection = dirParam === 'OUTBOUND' ? 'OUTBOUND' : 'INBOUND';

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title={t('createTitle')}
        subtitle={t('subtitle')}
        actions={
          <Link href="/payments" className="btn-outline btn-sm">
            {tc('back')}
          </Link>
        }
      />
      <Card>
        <CardContent>
          <PaymentForm
            locale={locale}
            partners={partnersRes.items.map((p) => ({ id: p.id, name: p.name, type: p.type }))}
            banks={banks.map((b) => ({
              id: b.id,
              label: b.label,
              bankName: b.bankName,
              rib: b.rib,
              isDefault: b.isDefault,
            }))}
            today={formatDateOnly(todayDateOnly())}
            initialPartnerId={partnerParam}
            initialDirection={initialDirection}
            cashLimitMode={company.cashLimitMode}
          />
        </CardContent>
      </Card>
    </div>
  );
}
