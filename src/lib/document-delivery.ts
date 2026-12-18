import { getDocument } from '@/lib/services/documents';
import { getCompany } from '@/lib/services/companies';
import { listBankAccounts } from '@/lib/services/catalog';
import { renderInvoicePdf } from '@/lib/pdf/invoice';
import { sendMail, escapeHtml } from '@/lib/mail';
import { formatCents } from '@/lib/money';
import { formatDisplayDate } from '@/lib/dates';
import type { TenantContext } from '@/lib/authz';
import fr from '../../messages/fr.json';
import ar from '../../messages/ar.json';
import en from '../../messages/en.json';

const MESSAGES: Record<string, typeof fr> = { fr, ar, en };

export async function renderDocumentPdf(
  companyId: string,
  documentId: string,
  locale: string,
): Promise<Buffer> {
  const doc = await getDocument(companyId, documentId);
  const company = await getCompany(companyId);
  const banks = await listBankAccounts(companyId);
  return renderInvoicePdf({
    doc,
    company,
    banks: banks.map((b) => ({ label: b.label, bankName: b.bankName, rib: b.rib, isDefault: b.isDefault })),
    locale,
  });
}

function fill(template: string, vars: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => vars[key] ?? `{${key}}`);
}

export async function sendDocumentEmail(
  ctx: TenantContext,
  documentId: string,
  locale: string,
): Promise<{ email: string; mailSent: boolean }> {
  const doc = await getDocument(ctx.companyId, documentId);
  const company = await getCompany(ctx.companyId);
  const email = doc.partner.email;
  if (!email) throw Object.assign(new Error('documents.emailNoAddress'), { code: 'EMAIL_MISSING' });
  const m = MESSAGES[locale] ?? fr;
  const vars = {
    number: doc.number ?? m.pdf.draft,
    date: formatDisplayDate(doc.issueDate, locale),
    total: formatCents(doc.totalTtcCents, locale, doc.currency || 'MAD'),
    company: company.name,
  };
  const subject = fill(m.documents.emailSubject, vars);
  const text = fill(m.documents.emailBody, vars);
  const pdf = await renderDocumentPdf(ctx.companyId, documentId, locale);
  const mailSent = await sendMail({
    to: email,
    subject,
    text,
    html: `<p>${escapeHtml(text).replace(/\n/g, '<br />')}</p>`,
    attachments: [
      {
        filename: `${doc.type === 'INVOICE' ? 'facture' : 'document'}-${(doc.number ?? 'brouillon').replace(/[^A-Za-z0-9._-]/g, '-')}.pdf`,
        content: pdf,
        contentType: 'application/pdf',
      },
    ],
  });
  return { email, mailSent };
}
