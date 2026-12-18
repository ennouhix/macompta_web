import { cookies } from 'next/headers';
import { auth } from '@/auth';
import { prisma } from '@/lib/db';
import { AppError, Errors } from '@/lib/errors';
import { can, type Permission, type Role } from '@/lib/rbac';

export const COMPANY_COOKIE = 'macompta_company';

export interface SessionUser {
  id: string;
  email: string;
  name: string;
}

export interface TenantContext extends SessionUser {
  userId: string;
  userEmail: string;
  userName: string;
  companyId: string;
  role: Role;
}

function toTenant(user: SessionUser, companyId: string, role: Role): TenantContext {
  return {
    ...user,
    userId: user.id,
    userEmail: user.email,
    userName: user.name,
    companyId,
    role,
  };
}

/** Utilisateur connecté ou null (pour les pages publiques). */
export async function getSessionUser(): Promise<SessionUser | null> {
  const session = await auth();
  const id = session?.user?.id;
  const email = session?.user?.email;
  if (!id || !email) return null;
  return { id, email, name: session.user?.name ?? email };
}

export async function requireUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) throw Errors.unauthorized();
  return user;
}

/** Vérifie côté serveur l'appartenance à la société ET la permission demandée. */
export async function requireTenant(companyId: string, permission?: Permission): Promise<TenantContext> {
  const user = await requireUser();
  if (!companyId) throw Errors.forbidden();
  const membership = await prisma.membership.findUnique({
    where: { userId_companyId: { userId: user.id, companyId } },
  });
  if (!membership) throw Errors.forbidden();
  if (permission && !can(membership.role, permission)) throw Errors.forbidden();
  return toTenant(user, companyId, membership.role);
}

export interface MembershipSummary {
  companyId: string;
  companyName: string;
  role: Role;
  isDefault: boolean;
}

export async function listUserMemberships(
  userId: string,
  preferredCompanyId?: string | null,
): Promise<MembershipSummary[]> {
  const memberships = await prisma.membership.findMany({
    where: { userId },
    include: { company: { select: { id: true, name: true } } },
    orderBy: { createdAt: 'asc' },
  });
  return memberships.map((m) => ({
    companyId: m.companyId,
    companyName: m.company.name,
    role: m.role,
    isDefault: m.companyId === preferredCompanyId,
  }));
}

/**
 * Société courante (cookie `macompta_company`), toujours re-vérifiée en base.
 * Lève errors.noCompany si l'utilisateur n'appartient à aucune société.
 */
export async function getCurrentTenant(permission?: Permission): Promise<TenantContext> {
  const user = await requireUser();
  const cookieStore = await cookies();
  const preferred = cookieStore.get(COMPANY_COOKIE)?.value;
  let membership = preferred
    ? await prisma.membership.findUnique({
        where: { userId_companyId: { userId: user.id, companyId: preferred } },
      })
    : null;
  if (!membership) {
    membership = await prisma.membership.findFirst({
      where: { userId: user.id },
      orderBy: { createdAt: 'asc' },
    });
  }
  if (!membership) throw new AppError('errors.noCompany', undefined, 400);
  if (permission && !can(membership.role, permission)) throw Errors.forbidden();
  return toTenant(user, membership.companyId, membership.role);
}

/** Variante tolérante pour l'interface : retourne null si pas de session / société / permission. */
export async function getCurrentTenantSafe(permission?: Permission): Promise<TenantContext | null> {
  try {
    return await getCurrentTenant(permission);
  } catch (error) {
    if (error instanceof AppError) return null;
    throw error;
  }
}
