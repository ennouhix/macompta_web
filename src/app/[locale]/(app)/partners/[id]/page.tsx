import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link, redirect } from '@/i18n/navigation';
import { getCurrentTenant } from '@/lib/authz';
import { can } from '@/lib/rbac';
import { getPartner, findDuplicateIce } from '@/lib/services/partners';
import { updatePartnerAction } from '@/app/actions/partners';
import { ActionForm } from '@/components/action-form';
import { PartnerFormFields } from '@/components/partner-form-fields';
import { Card, CardContent, PageHeader, Badge } from '@/components/ui';
import { AppError } from '@/lib/errors';

export const dynamic = 'force-dynamic';

export default async function EditPartnerPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('partners');
  const tc = await getTranslations('common');
  const tenant = await getCurrentTenant();
  if (!can(tenant.role, 'partners.write')) {
    redirect({ href: '/partners', locale });
    return null;
  }
  let partner;
  try {
    partner = await getPartner(tenant.companyId, id);
  } catch (e) {
    if (e instanceof AppError) notFound();
    throw e;
  }
  const duplicate = partner.ice ? await findDuplicateIce(tenant.companyId, partner.ice, partner.id) : null;

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title={t('editTitle')}
        subtitle={partner.name}
        actions={
          <Link href="/partners" className="btn-outline btn-sm">
            {tc('back')}
          </Link>
        }
      />
      {duplicate ? (
        <div className="alert-warning mb-4">
          {t('iceDuplicateWarning', { ice: partner.ice ?? '', name: duplicate.name })}
        </div>
      ) : null}
      <Card>
        <CardContent>
          <ActionForm
            action={updatePartnerAction}
            submitLabel="common.save"
            successMessage="partners.updated"
            data-testid="partner-form"
          >
            <input type="hidden" name="id" value={partner.id} />
            <PartnerFormFields
              partner={{
                type: partner.type,
                name: partner.name,
                ice: partner.ice,
                ifNumber: partner.ifNumber,
                rc: partner.rc,
                patente: partner.patente,
                cnss: partner.cnss,
                email: partner.email,
                phone: partner.phone,
                address: partner.address,
                city: partner.city,
                paymentTermsDays: partner.paymentTermsDays ?? undefined,
                isActive: partner.isActive,
              }}
            />
            {partner.ice ? (
              <p className="mt-2 text-xs text-muted-foreground">
                <Badge tone="blue">ICE</Badge> <span dir="ltr">{partner.ice}</span>
              </p>
            ) : null}
          </ActionForm>
        </CardContent>
      </Card>
    </div>
  );
}
