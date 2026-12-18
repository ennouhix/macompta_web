import nodemailer from 'nodemailer';

export interface MailAttachment {
  filename: string;
  content: Buffer;
  contentType?: string;
}

export interface SendMailInput {
  to: string;
  subject: string;
  text: string;
  html?: string;
  attachments?: MailAttachment[];
}

function createTransport() {
  const host = process.env.SMTP_HOST;
  const port = Number(process.env.SMTP_PORT || 1025);
  if (!host) return null;
  return nodemailer.createTransport({
    host,
    port,
    secure: process.env.SMTP_SECURE === 'true',
    auth: process.env.SMTP_USER
      ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD ?? '' }
      : undefined,
    connectionTimeout: 5000,
    greetingTimeout: 5000,
  });
}

/** Envoie un email via SMTP (Mailpit en développement). Retourne false si SMTP non configuré/indisponible. */
export async function sendMail(input: SendMailInput): Promise<boolean> {
  const transport = createTransport();
  const from = process.env.MAIL_FROM || 'MaCompta Web <no-reply@macompta.local>';
  if (!transport) return false;
  try {
    await transport.sendMail({ from, ...input });
    return true;
  } catch (error) {
    console.error('[mail] échec envoi:', error instanceof Error ? error.message : error);
    return false;
  }
}

/** Enveloppe HTML minimale et échappée pour les emails transactionnels. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function appUrl(path: string = ''): string {
  const base = (process.env.NEXT_PUBLIC_APP_URL || process.env.AUTH_URL || 'http://localhost:13000').replace(
    /\/$/,
    '',
  );
  return `${base}${path}`;
}
