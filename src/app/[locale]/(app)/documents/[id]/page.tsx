import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link, redirect } from '@/i18n/navigation';
import { getCurrentTenant } from '@/lib/authz';
import { can } from '@/lib/rbac';
import { getDocument } from '@/lib/services/documents';
import { getCompany } from '@/lib/services/companies';
import { amountToWordsAr, amountToWordsFr } from '@/lib/amount-to-words';
import { formatCents, bpsToPercentInput } from '@/lib/money';
import { formatDisplayDate } from '@/lib/dates';
import { AppError } from '@/lib/errors';
import {
  deleteDocumentFormAction,
  validateDocumentFormAction,
  cancelDocumentFormAction,
  convertQuoteAndRedirectAction,
  createCreditNoteAndRedirectAction,
  uploadAttachmentAction,
  deleteAttachmentFormAction,
} from '@/app/actions/documents';
import { ActionForm } from '@/components/action-form';
import { SendEmailButton } from '@/components/send-email-button';
import { Card, CardContent, CardHeader, CardTitle, PageHeader, Badge } from '@/components/ui';
import { statusTone } from '@/components/status-tone';
import { Paperclip } from 'lucide-react';

export const dynamic = 'force-dynamic';

export default async function DocumentDetailPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('documents');
  const tc = await getTranslations('common');
  const te = await getTranslations('enums');
  const tenant = await getCurrentTenant();
  const writable = can(tenant.role, 'documents.write');
  const attachWritable = can(tenant.role, 'attachments.write');

  let doc;
  try {
    doc = await getDocument(tenant.companyId, id);
  } catch (e) {
    if (e instanceof AppError) notFound();
    throw e;
  }
  void redirect;
  const company = await getCompany(tenant.companyId);
  const dtLocale = locale === 'ar' ? 'ar-MA-u-nu-latn' : locale === 'en' ? 'en-GB' : 'fr-FR';
  const docTitle = te(`docType.${doc.type}` as never);
  const words =
    locale === 'ar'
      ? amountToWordsAr(doc.totalTtcCents, doc.currency)
      : amountToWordsFr(doc.totalTtcCents, doc.currency);
  const isDraft = doc.status === 'DRAFT';
  const isQuoteConvertible =
    doc.type === 'QUOTE' && doc.status === 'VALIDATED' && doc.convertedInvoices.length === 0;
  const canCredit =
    doc.type === 'INVOICE' &&
    ['VALIDATED', 'PARTIALLY_PAID', 'PAID'].includes(doc.status) &&
    doc.balanceDueCents >= 0 &&
    doc.creditedCents < doc.totalTtcCents;
  const isCancellable =
    (doc.type === 'QUOTE' || doc.type === 'PURCHASE_ORDER') &&
    doc.status === 'VALIDATED' &&
    (doc.type !== 'QUOTE' || doc.convertedInvoices.length === 0);

  return (
    <div>
      <PageHeader
        title={`${docTitle} ${doc.number ?? ''}`.trim()}
        subtitle={doc.partner.name}
        actions={
          <>
            <Link href="/documents" className="btn-outline btn-sm">
              {t('backToList')}
            </Link>
            {isDraft && writable ? (
              <Link
                href={`/documents/${doc.id}/edit`}
                className="btn-primary btn-sm"
                data-testid="edit-document"
              >
                {tc('edit')}
              </Link>
            ) : null}
          </>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Badge tone={statusTone(doc.status)}>{te(`docStatus.${doc.status}` as never)}</Badge>
        {doc.sourceQuote ? (
          <Link href={`/documents/${doc.sourceQuote.id}`} className="text-xs text-primary hover:underline">
            {t('sourceQuote')} {doc.sourceQuote.number ?? ''}
          </Link>
        ) : null}
        {doc.originalInvoice ? (
          <Link
            href={`/documents/${doc.originalInvoice.id}`}
            className="text-xs text-primary hover:underline"
          >
            {t('originalInvoice')} : {doc.originalInvoice.number ?? ''}
          </Link>
        ) : null}
        {doc.convertedInvoices.map((inv) => (
          <Link key={inv.id} href={`/documents/${inv.id}`} className="text-xs text-primary hover:underline">
            {t('convertedTo')} : {inv.number ?? ''}
          </Link>
        ))}
      </div>

      {!isDraft ? (
        <div className="alert-info mb-4 text-sm">{t('immutableNotice')}</div>
      ) : (
        <div className="alert-warning mb-4 text-sm">{t('draftNotice')}</div>
      )}

      <div className="mb-6 flex flex-wrap items-center gap-2" data-testid="document-actions">
        <a
          href={`/api/documents/${doc.id}/pdf?lang=fr`}
          target="_blank"
          rel="noreferrer"
          className="btn-outline btn-sm"
          data-testid="pdf-fr"
        >
          {t('pdfFr')}
        </a>
        <a
          href={`/api/documents/${doc.id}/pdf?lang=ar`}
          target="_blank"
          rel="noreferrer"
          className="btn-outline btn-sm"
          data-testid="pdf-ar"
        >
          {t('pdfAr')}
        </a>
        <a
          href={`/api/documents/${doc.id}/pdf?lang=en`}
          target="_blank"
          rel="noreferrer"
          className="btn-outline btn-sm"
          data-testid="pdf-en"
        >
          {t('pdfEn')}
        </a>
        {writable ? (
          <SendEmailButton documentId={doc.id} locale={locale} disabled={!doc.partner.email} />
        ) : null}
        {isDraft && writable ? (
          <>
            <ActionForm
              action={validateDocumentFormAction}
              submitLabel="documents.validate"
              submitSize="sm"
              confirmMessage={t('validateConfirm')}
            >
              <input type="hidden" name="id" value={doc.id} />
            </ActionForm>
            <ActionForm
              action={deleteDocumentFormAction}
              submitLabel="common.delete"
              submitVariant="destructive"
              submitSize="sm"
              confirmMessage={t('deleteConfirm')}
              redirectTo={`/${locale}/documents`}
            >
              <input type="hidden" name="id" value={doc.id} />
            </ActionForm>
          </>
        ) : null}
        {writable && isQuoteConvertible ? (
          <ActionForm
            action={convertQuoteAndRedirectAction}
            submitLabel="documents.convertToInvoice"
            submitVariant="primary"
            submitSize="sm"
            confirmMessage={t('validateConfirm')}
            redirectToIdPrefix={`/${locale}/documents`}
          >
            <input type="hidden" name="id" value={doc.id} />
            <input type="hidden" name="locale" value={locale} />
          </ActionForm>
        ) : null}
        {writable && canCredit ? (
          <ActionForm
            action={createCreditNoteAndRedirectAction}
            submitLabel="documents.createCreditNote"
            submitVariant="secondary"
            submitSize="sm"
            redirectToIdPrefix={`/${locale}/documents`}
            redirectToIdSuffix="/edit"
          >
            <input type="hidden" name="id" value={doc.id} />
            <input type="hidden" name="locale" value={locale} />
          </ActionForm>
        ) : null}
        {writable && isCancellable ? (
          <ActionForm
            action={cancelDocumentFormAction}
            submitLabel="documents.cancelDoc"
            submitVariant="ghost"
            submitSize="sm"
            confirmMessage={t('cancelConfirm')}
          >
            <input type="hidden" name="id" value={doc.id} />
          </ActionForm>
        ) : null}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle>{tc('details')}</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4 text-sm sm:grid-cols-2">
              <div>
                <p className="text-xs text-muted-foreground">{t('partner')}</p>
                <p className="font-medium">{doc.partner.name}</p>
                {doc.partner.address ? <p>{doc.partner.address}</p> : null}
                {doc.partner.city ? <p>{doc.partner.city}</p> : null}
                <p className="text-xs">
                  ICE : {doc.partner.ice ?? '—'}{' '}
                  {doc.partner.ifNumber ? ` · IF : ${doc.partner.ifNumber}` : ''}
                </p>
                {doc.partner.email ? <p className="text-xs">{doc.partner.email}</p> : null}
              </div>
              <div className="space-y-1">
                <p>
                  <span className="text-muted-foreground">{t('issueDate')} :</span>{' '}
                  {formatDisplayDate(doc.issueDate, dtLocale)}
                </p>
                {doc.dueDate ? (
                  <p>
                    <span className="text-muted-foreground">{t('dueDate')} :</span>{' '}
                    {formatDisplayDate(doc.dueDate, dtLocale)}
                  </p>
                ) : null}
                {doc.paymentTerms ? (
                  <p>
                    <span className="text-muted-foreground">{t('paymentTerms')} :</span> {doc.paymentTerms}
                  </p>
                ) : null}
                {doc.latePenaltyNote ? (
                  <p>
                    <span className="text-muted-foreground">{t('latePenaltyNote')} :</span>{' '}
                    {doc.latePenaltyNote}
                  </p>
                ) : null}
                {doc.validatedAt ? (
                  <p className="text-xs text-muted-foreground">
                    {tc('date')} : {formatDisplayDate(doc.validatedAt, dtLocale)}
                  </p>
                ) : null}
              </div>
            </CardContent>
          </Card>

          <Card className="overflow-x-auto">
            <table className="table" data-testid="document-lines">
              <thead>
                <tr>
                  <th>{t('description')}</th>
                  <th>{t('unit')}</th>
                  <th className="text-end">{t('quantity')}</th>
                  <th className="text-end">{t('priceHt')}</th>
                  <th className="text-end">{t('discountPercent')}</th>
                  <th>{t('tax')}</th>
                  <th className="text-end">{tc('totalHt')}</th>
                </tr>
              </thead>
              <tbody>
                {doc.lines.map((l) => (
                  <tr key={l.id}>
                    <td>
                      {l.description}
                      {l.isAsset ? (
                        <span className="ms-1 text-[10px] text-muted-foreground">({t('isAsset')})</span>
                      ) : null}
                    </td>
                    <td>{l.unit}</td>
                    <td className="text-end tabular-nums">{l.quantity}</td>
                    <td className="text-end tabular-nums">{formatCents(l.priceHtCents, locale)}</td>
                    <td className="text-end tabular-nums">
                      {l.discountBps > 0 ? `${bpsToPercentInput(l.discountBps)} %` : '—'}
                    </td>
                    <td>
                      {l.taxCategory === 'STANDARD' ? `${bpsToPercentInput(l.taxRateBps)} %` : l.taxName}
                    </td>
                    <td className="text-end tabular-nums">{formatCents(l.lineSubtotalCents, locale)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>

          {doc.vatSummary.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle>{t('vatBreakdown')}</CardTitle>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                <table className="table">
                  <thead>
                    <tr>
                      <th>{t('rate')}</th>
                      <th className="text-end">{t('baseHt')}</th>
                      <th className="text-end">{t('vatAmount')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {doc.vatSummary.map((v, i) => (
                      <tr key={i}>
                        <td>{v.taxName}</td>
                        <td className="text-end tabular-nums">{formatCents(v.baseHtCents, locale)}</td>
                        <td className="text-end tabular-nums">{formatCents(v.taxCents, locale)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </CardContent>
            </Card>
          ) : null}

          {doc.notes ? (
            <Card>
              <CardHeader>
                <CardTitle>{t('notes')}</CardTitle>
              </CardHeader>
              <CardContent className="whitespace-pre-wrap text-sm">{doc.notes}</CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Paperclip className="h-4 w-4" aria-hidden /> {t('attachments')}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {doc.attachments.length === 0 ? (
                <p className="text-sm text-muted-foreground">{tc('noData')}</p>
              ) : (
                <ul className="divide-y text-sm">
                  {doc.attachments.map((a) => (
                    <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <a href={`/api/attachments/${a.id}`} className="text-primary hover:underline">
                        {a.filename}
                      </a>
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-muted-foreground">
                          {(a.sizeBytes / 1024).toFixed(0)} Ko
                        </span>
                        {attachWritable ? (
                          <ActionForm
                            action={deleteAttachmentFormAction}
                            submitLabel="common.delete"
                            submitVariant="ghost"
                            submitSize="sm"
                            confirmMessage={t('deleteAttachmentConfirm')}
                          >
                            <input type="hidden" name="id" value={a.id} />
                            <input type="hidden" name="documentId" value={doc.id} />
                          </ActionForm>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {attachWritable ? (
                <ActionForm
                  action={uploadAttachmentAction}
                  submitLabel="documents.addAttachment"
                  submitSize="sm"
                  submitVariant="outline"
                >
                  <input type="hidden" name="documentId" value={doc.id} />
                  <label className="label text-xs" htmlFor="doc-file">
                    {t('attachmentHint')}
                  </label>
                  <input
                    id="doc-file"
                    name="file"
                    type="file"
                    className="input"
                    required
                    accept=".pdf,.png,.jpg,.jpeg,.webp,.csv,.txt,.xlsx"
                  />
                </ActionForm>
              ) : null}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>{t('totals')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1.5 text-sm">
              <div className="flex justify-between">
                <span>{tc('subtotal')}</span>
                <span className="tabular-nums">
                  {formatCents(doc.totalHtCents + doc.discountCents, locale)}
                </span>
              </div>
              {doc.discountCents > 0 ? (
                <div className="flex justify-between">
                  <span>{tc('discount')}</span>
                  <span className="tabular-nums">-{formatCents(doc.discountCents, locale)}</span>
                </div>
              ) : null}
              <div className="flex justify-between">
                <span>{tc('totalHt')}</span>
                <span className="tabular-nums">{formatCents(doc.totalHtCents, locale)}</span>
              </div>
              <div className="flex justify-between">
                <span>{tc('totalVat')}</span>
                <span className="tabular-nums">{formatCents(doc.totalVatCents, locale)}</span>
              </div>
              <div className="flex justify-between border-t pt-1.5 text-base font-bold">
                <span>{tc('totalTtc')}</span>
                <span className="tabular-nums" data-testid="document-total-ttc">
                  {formatCents(doc.totalTtcCents, locale)}
                </span>
              </div>
              {doc.withholdingCents > 0 ? (
                <>
                  <div className="flex justify-between text-xs">
                    <span>{t('withholding')}</span>
                    <span className="tabular-nums" data-testid="document-withholding">
                      -{formatCents(doc.withholdingCents, locale)}
                    </span>
                  </div>
                  <div className="flex justify-between border-t pt-1.5 font-bold">
                    <span>{t('netPayable')}</span>
                    <span className="tabular-nums" data-testid="document-net-payable">
                      {formatCents(doc.netPayableCents, locale)}
                    </span>
                  </div>
                </>
              ) : null}
              {doc.type === 'INVOICE' || doc.type === 'PURCHASE_INVOICE' ? (
                <>
                  <div className="mt-3 flex justify-between border-t pt-2 text-xs">
                    <span>{t('paid')}</span>
                    <span className="tabular-nums">{formatCents(doc.paidCents, locale)}</span>
                  </div>
                  <div className="flex justify-between text-xs">
                    <span>{t('credited')}</span>
                    <span className="tabular-nums">{formatCents(doc.creditedCents, locale)}</span>
                  </div>
                  <div className="flex justify-between font-semibold">
                    <span>{t('balanceDue')}</span>
                    <span className="tabular-nums">{formatCents(doc.balanceDueCents, locale)}</span>
                  </div>
                </>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{t('amountInWords')}</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm italic">{words}</p>
            </CardContent>
          </Card>

          {doc.creditNotes.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle>{t('creditNotes')}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                {doc.creditNotes.map((cn) => (
                  <div key={cn.id} className="flex items-center justify-between">
                    <Link href={`/documents/${cn.id}`} className="text-primary hover:underline">
                      {cn.number ?? t('newTitle')}
                    </Link>
                    <span className="tabular-nums">{formatCents(cn.totalTtcCents, locale)}</span>
                  </div>
                ))}
              </CardContent>
            </Card>
          ) : null}

          {doc.einvoiceLogs.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle>{t('einvoice')}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                {doc.einvoiceLogs.map((log) => (
                  <div key={log.id} className="flex items-center justify-between">
                    <span>{te(`einvoiceStatus.${log.status}` as never)}</span>
                    <Link href="/einvoice" className="text-xs text-primary hover:underline">
                      {tc('view')}
                    </Link>
                  </div>
                ))}
              </CardContent>
            </Card>
          ) : null}

          {company.legalMentions ? (
            <Card>
              <CardHeader>
                <CardTitle>{tc('notes')}</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-xs text-muted-foreground">{company.legalMentions}</p>
              </CardContent>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}
