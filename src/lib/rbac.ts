export type Role = 'OWNER' | 'ADMIN' | 'ACCOUNTANT' | 'SALES' | 'READER';

export const ROLES: readonly Role[] = ['OWNER', 'ADMIN', 'ACCOUNTANT', 'SALES', 'READER'];

export const PERMISSIONS = {
  'company.manage': ['OWNER', 'ADMIN'],
  'company.delete': ['OWNER'],
  'members.manage': ['OWNER', 'ADMIN'],
  'partners.write': ['OWNER', 'ADMIN', 'ACCOUNTANT', 'SALES'],
  'products.write': ['OWNER', 'ADMIN', 'ACCOUNTANT', 'SALES'],
  'documents.write': ['OWNER', 'ADMIN', 'ACCOUNTANT', 'SALES'],
  'payments.write': ['OWNER', 'ADMIN', 'ACCOUNTANT'],
  'instruments.write': ['OWNER', 'ADMIN', 'ACCOUNTANT'],
  'tax.write': ['OWNER', 'ADMIN', 'ACCOUNTANT'],
  'accounting.write': ['OWNER', 'ADMIN', 'ACCOUNTANT'],
  'einvoice.manage': ['OWNER', 'ADMIN', 'ACCOUNTANT'],
  'audit.read': ['OWNER', 'ADMIN'],
  'attachments.write': ['OWNER', 'ADMIN', 'ACCOUNTANT', 'SALES'],
} as const satisfies Record<string, readonly Role[]>;

export type Permission = keyof typeof PERMISSIONS;

export function can(role: Role, permission: Permission): boolean {
  return (PERMISSIONS[permission] as readonly Role[]).includes(role);
}

export function isRole(value: string): value is Role {
  return (ROLES as readonly string[]).includes(value);
}
