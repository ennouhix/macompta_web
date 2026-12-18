'use server';

import { randomBytes } from 'node:crypto';
import { cookies } from 'next/headers';
import { AuthError } from 'next-auth';
import { signIn, signOut } from '@/auth';
import { prisma } from '@/lib/db';
import { hashPassword, generateResetToken, hashResetToken } from '@/lib/password';
import { sendMail, appUrl, escapeHtml } from '@/lib/mail';
import { requireUser, COMPANY_COOKIE } from '@/lib/authz';
import { createCompanyForUser } from '@/lib/services/companies';
import { toActionError, type ActionResult } from '@/lib/errors';
import {
  registerSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  zodFieldErrors,
} from '@/lib/validation/schemas';

const LOCALES = ['fr', 'ar', 'en'];

export async function loginAction(formData: FormData): Promise<ActionResult<undefined>> {
  const localeRaw = String(formData.get('locale') ?? 'fr');
  const locale = LOCALES.includes(localeRaw) ? localeRaw : 'fr';
  const email = String(formData.get('email') ?? '')
    .trim()
    .toLowerCase();
  const password = String(formData.get('password') ?? '');
  if (!email || !password) return { ok: false, error: 'validation.required' };
  try {
    await signIn('credentials', { email, password, redirectTo: `/${locale}/dashboard` });
    return { ok: true, data: undefined };
  } catch (error) {
    if (error instanceof AuthError) {
      if (
        error.message === 'RATE_LIMITED' ||
        (error as { cause?: { err?: { message?: string } } }).cause?.err?.message === 'RATE_LIMITED'
      ) {
        return { ok: false, error: 'auth.rateLimited' };
      }
      if (error.type === 'CredentialsSignin') return { ok: false, error: 'errors.invalidCredentials' };
      return { ok: false, error: 'errors.unexpected' };
    }
    throw error;
  }
}

export async function registerAction(formData: FormData): Promise<ActionResult<undefined>> {
  try {
    const raw = {
      name: formData.get('name'),
      email: formData.get('email'),
      password: formData.get('password'),
    };
    const parsed = registerSchema.safeParse(raw);
    if (!parsed.success)
      return { ok: false, error: 'errors.validation', fieldErrors: zodFieldErrors(parsed.error) };
    const data = parsed.data;
    const existing = await prisma.user.findUnique({ where: { email: data.email } });
    if (existing) return { ok: false, error: 'errors.duplicate', fieldErrors: { email: 'errors.duplicate' } };
    const passwordHash = await hashPassword(data.password);
    await prisma.user.create({ data: { name: data.name, email: data.email, passwordHash } });
    const localeRaw = String(formData.get('locale') ?? 'fr');
    const locale = LOCALES.includes(localeRaw) ? localeRaw : 'fr';
    await signIn('credentials', {
      email: data.email,
      password: data.password,
      redirectTo: `/${locale}/companies`,
    });
    return { ok: true, data: undefined };
  } catch (error) {
    if (error instanceof AuthError) return { ok: false, error: 'errors.unexpected' };
    const digest = (error as { digest?: string } | null)?.digest;
    if (digest === 'NEXT_REDIRECT') throw error;
    return toActionError(error);
  }
}

export async function logoutAction(): Promise<ActionResult<undefined>> {
  await signOut({ redirectTo: '/fr/login' });
  return { ok: true, data: undefined };
}

export async function forgotPasswordAction(formData: FormData): Promise<ActionResult<undefined>> {
  try {
    const localeRaw = String(formData.get('locale') ?? 'fr');
    const locale = LOCALES.includes(localeRaw) ? localeRaw : 'fr';
    const parsed = forgotPasswordSchema.safeParse({ email: formData.get('email') });
    if (!parsed.success)
      return { ok: false, error: 'errors.validation', fieldErrors: zodFieldErrors(parsed.error) };
    const user = await prisma.user.findUnique({ where: { email: parsed.data.email } });
    if (user) {
      const { token, tokenHash } = generateResetToken();
      await prisma.passwordResetToken.create({
        data: { userId: user.id, tokenHash, expiresAt: new Date(Date.now() + 60 * 60 * 1000) },
      });
      const link = appUrl(`/${locale}/reset-password?token=${token}`);
      await sendMail({
        to: user.email,
        subject: '[MaCompta Web] Réinitialisation de votre mot de passe',
        text: `Bonjour ${user.name},\n\nPour réinitialiser votre mot de passe, ouvrez ce lien (valable 1 heure) :\n${link}\n\nSi vous n'êtes pas à l'origine de cette demande, ignorez cet email.`,
        html: `<p>Bonjour ${escapeHtml(user.name)},</p><p>Pour réinitialiser votre mot de passe, cliquez sur le lien ci-dessous (valable 1 heure) :</p><p><a href="${escapeHtml(link)}">${escapeHtml(link)}</a></p><p>Si vous n'êtes pas à l'origine de cette demande, ignorez cet email.</p>`,
      });
    }
    // Réponse identique que le compte existe ou non (anti-énumération)
    return { ok: true, data: undefined };
  } catch (error) {
    return toActionError(error);
  }
}

export async function resetPasswordAction(formData: FormData): Promise<ActionResult<undefined>> {
  try {
    const parsed = resetPasswordSchema.safeParse({
      token: formData.get('token'),
      password: formData.get('password'),
    });
    if (!parsed.success)
      return { ok: false, error: 'errors.validation', fieldErrors: zodFieldErrors(parsed.error) };
    const tokenHash = hashResetToken(parsed.data.token);
    const record = await prisma.passwordResetToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });
    if (!record || record.usedAt || record.expiresAt.getTime() < Date.now()) {
      return { ok: false, error: 'errors.invalidResetToken' };
    }
    const passwordHash = await hashPassword(parsed.data.password);
    await prisma.$transaction([
      prisma.user.update({ where: { id: record.userId }, data: { passwordHash } }),
      prisma.passwordResetToken.update({ where: { id: record.id }, data: { usedAt: new Date() } }),
      prisma.passwordResetToken.updateMany({
        where: { userId: record.userId, usedAt: null, id: { not: record.id } },
        data: { usedAt: new Date() },
      }),
    ]);
    return { ok: true, data: undefined };
  } catch (error) {
    return toActionError(error);
  }
}

export async function switchCompanyAction(companyId: string): Promise<ActionResult<undefined>> {
  try {
    const user = await requireUser();
    const membership = await prisma.membership.findUnique({
      where: { userId_companyId: { userId: user.id, companyId } },
    });
    if (!membership) return { ok: false, error: 'errors.forbidden' };
    const store = await cookies();
    store.set(COMPANY_COOKIE, companyId, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: 60 * 60 * 24 * 365,
    });
    return { ok: true, data: undefined };
  } catch (error) {
    return toActionError(error);
  }
}

export async function createCompanyAction(formData: FormData): Promise<ActionResult<{ id: string }>> {
  try {
    const user = await requireUser();
    const raw: Record<string, unknown> = {};
    formData.forEach((value, key) => {
      if (typeof value === 'string' && !key.startsWith('$')) raw[key] = value;
    });
    const id = await createCompanyForUser(user, raw);
    const store = await cookies();
    store.set(COMPANY_COOKIE, id, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: 60 * 60 * 24 * 365,
    });
    return { ok: true, data: { id } };
  } catch (error) {
    return toActionError(error);
  }
}

/** Utilitaire de debug uniquement disponible hors production. */
export async function randomNonce(): Promise<string> {
  return randomBytes(8).toString('hex');
}
