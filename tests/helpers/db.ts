import { PrismaClient } from '@prisma/client';
import { createCompanyForUser } from '@/lib/services/companies';
import type { TenantContext } from '@/lib/authz';
import type { Role } from '@/lib/rbac';

export const testPrisma = new PrismaClient();

const TABLES = [
  'PlatformAuditLog',
  'RateLimitBucket',
  'FiscalYear',
  'Notification',
  'Attachment',
  'AuditLog',
  'EInvoiceLog',
  'ReportRubrique',
  'VatReport',
  'JournalLine',
  'JournalEntry',
  'JournalSequence',
  'AccountingRule',
  'Account',
  'Allocation',
  'InstrumentEvent',
  'PaymentInstrument',
  'Payment',
  'DocumentLine',
  'Document',
  'Sequence',
  'Product',
  'Tax',
  'BankAccount',
  'Partner',
  'Membership',
  'PasswordResetToken',
  'Company',
  'User',
];

export async function resetDb(): Promise<void> {
  await testPrisma.$executeRawUnsafe(
    `TRUNCATE TABLE ${TABLES.map((t) => `"${t}"`).join(', ')} RESTART IDENTITY CASCADE`,
  );
}

let counter = 0;
export async function createTestUser(
  name = 'Test User',
): Promise<{ id: string; email: string; name: string }> {
  counter++;
  const email = `user${counter}-${Date.now()}@test.local`;
  const user = await testPrisma.user.create({
    data: { name, email, passwordHash: 'not-a-real-hash' },
  });
  return { id: user.id, email: user.email, name: user.name };
}

export function ctxFor(
  user: { id: string; email: string; name: string },
  companyId: string,
  role: Role = 'OWNER',
): TenantContext {
  return {
    ...user,
    userId: user.id,
    userEmail: user.email,
    userName: user.name,
    companyId,
    role,
  };
}

export function companyPayload(overrides: Record<string, unknown> = {}) {
  return {
    name: 'Atlas Test SARL',
    legalForm: 'SARL',
    capital: '100000',
    ice: '001525487000061',
    ifNumber: '1234567',
    rc: '12345',
    city: 'Casablanca',
    patente: '98765432',
    cnss: '1234567',
    address: '12 rue des Tests, Casablanca',
    phone: '+212522000000',
    email: 'contact@atlas-test.ma',
    vatRegime: 'DEBITS',
    paymentTermsDays: 30,
    latePenaltyRate: '',
    legalMentions: '',
    invoiceFooterNote: '',
    ...overrides,
  };
}

export async function setupCompany(
  user: { id: string; email: string; name: string },
  overrides: Record<string, unknown> = {},
  name?: string,
): Promise<TenantContext> {
  const payload = companyPayload({ ...(name ? { name } : {}), ...overrides });
  const companyId = await createCompanyForUser(user, payload);
  return ctxFor(user, companyId, 'OWNER');
}

export const VALID_RIB = '011780000012345678901232'; // clé mod 97 calculée (voir DECISIONS.md)
export const SECOND_VALID_RIB = '011780000098765432109822';
