import { z } from 'zod';
import { LEGAL_FORMS } from '@/lib/defaults';
import {
  computeRibKey,
  isValidCnss,
  isValidIce,
  isValidIfNumber,
  isValidMoroccanRib,
  normalizeDigits,
} from '@/lib/identifiers';

export { computeRibKey, isValidMoroccanRib };

/**
 * Schémas Zod partagés client/serveur.
 * Les messages sont des clés i18n complètes (namespace `validation.*`), traduites à l'affichage.
 */

const req = 'validation.required';

export const emailSchema = z
  .string()
  .trim()
  .min(1, req)
  .max(254, 'validation.tooLong')
  .email('validation.emailInvalid')
  .transform((v) => v.toLowerCase());

export const optionalEmailSchema = z
  .union([z.literal(''), z.string().trim().email('validation.emailInvalid').max(254, 'validation.tooLong')])
  .optional()
  .transform((v) => (v ? v : null));

export const iceSchema = z
  .string()
  .trim()
  .transform((v) => normalizeDigits(v))
  .refine((v) => v === '' || isValidIce(v), 'validation.iceFormat')
  .transform((v) => (v === '' ? null : v));

export const requiredIceSchema = z
  .string()
  .trim()
  .transform((v) => normalizeDigits(v))
  .refine((v) => v.length > 0, req)
  .refine((v) => isValidIce(v), 'validation.iceFormat');

export const optionalDigitsSchema = (min: number, max: number) =>
  z
    .string()
    .trim()
    .optional()
    .transform((v) => (v ? normalizeDigits(v) : ''))
    .refine((v) => v === '' || new RegExp(`^\\d{${min},${max}}$`).test(v), 'validation.digitsFormat')
    .transform((v) => (v === '' ? null : v));

/** IF marocain : 6 à 10 chiffres (règle à confirmer — docs/A_VERIFIER.md). */
export const optionalIfSchema = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v ? normalizeDigits(v) : ''))
  .refine((v) => v === '' || isValidIfNumber(v), 'validation.ifFormat')
  .transform((v) => (v === '' ? null : v));

/** CNSS : 5 à 15 chiffres (règle à confirmer — docs/A_VERIFIER.md). */
export const optionalCnssSchema = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v ? normalizeDigits(v) : ''))
  .refine((v) => v === '' || isValidCnss(v), 'validation.cnssFormat')
  .transform((v) => (v === '' ? null : v));

export const optionalTextSchema = (max = 200) =>
  z
    .string()
    .trim()
    .max(max, 'validation.tooLong')
    .optional()
    .transform((v) => (v ? v : null));

export const optionalPhoneSchema = z
  .string()
  .trim()
  .max(30, 'validation.tooLong')
  .optional()
  .refine((v) => !v || /^[+0-9 ().-]{6,30}$/.test(v), 'validation.phoneInvalid')
  .transform((v) => (v ? v : null));

/** RIB marocain : 24 chiffres dont une clé de contrôle modulo 97 (voir docs/DECISIONS.md). */
export const ribSchema = z
  .string()
  .trim()
  .transform((v) => normalizeDigits(v))
  .refine((v) => /^\d{24}$/.test(v), 'validation.ribFormat')
  .refine((v) => isValidMoroccanRib(v), 'validation.ribKey');

export const dateOnlySchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'validation.dateFormat')
  .refine((v) => !Number.isNaN(new Date(`${v}T12:00:00.000Z`).getTime()), 'validation.dateFormat');

export const optionalDateOnlySchema = z
  .union([z.literal(''), dateOnlySchema])
  .optional()
  .transform((v) => (v ? v : null));

// ---------------------------------------------------------------------------
// Authentification
// ---------------------------------------------------------------------------

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, req).max(200),
});

export const registerSchema = z.object({
  name: z.string().trim().min(2, 'validation.nameTooShort').max(100, 'validation.tooLong'),
  email: emailSchema,
  password: z
    .string()
    .min(10, 'validation.passwordTooShort')
    .max(128, 'validation.tooLong')
    .refine((v) => /[A-Za-z]/.test(v) && /\d/.test(v), 'validation.passwordWeak'),
});

export const forgotPasswordSchema = z.object({ email: emailSchema });

export const resetPasswordSchema = z.object({
  token: z.string().min(32, 'validation.required'),
  password: z
    .string()
    .min(10, 'validation.passwordTooShort')
    .max(128, 'validation.tooLong')
    .refine((v) => /[A-Za-z]/.test(v) && /\d/.test(v), 'validation.passwordWeak'),
});

// ---------------------------------------------------------------------------
// Société
// ---------------------------------------------------------------------------

export const partnerTypeSchema = z.enum(['CLIENT', 'SUPPLIER']);

export const companySchema = z.object({
  name: z.string().trim().min(2, 'validation.nameTooShort').max(200, 'validation.tooLong'),
  legalForm: z.enum(LEGAL_FORMS),
  capital: z
    .string()
    .trim()
    .regex(/^\d{1,12}([.,]\d{1,2})?$/, 'validation.amountFormat'),
  ice: iceSchema,
  ifNumber: optionalIfSchema,
  rc: optionalTextSchema(30),
  city: optionalTextSchema(80),
  patente: optionalTextSchema(30),
  cnss: optionalCnssSchema,
  address: optionalTextSchema(300),
  phone: optionalPhoneSchema,
  email: optionalEmailSchema,
  vatRegime: z.enum(['DEBITS', 'ENCAISSEMENTS']),
  paymentTermsDays: z.coerce.number().int().min(0, 'validation.range').max(365, 'validation.range'),
  latePenaltyRate: z
    .string()
    .trim()
    .optional()
    .refine((v) => !v || /^\d{1,2}([.,]\d{1,2})?$/.test(v), 'validation.percentFormat'),
  legalMentions: optionalTextSchema(1000),
  invoiceFooterNote: optionalTextSchema(500),
});

export const companySettingsSchema = z.object({
  requireClientIce: z.boolean(),
  cashLimit: z
    .string()
    .trim()
    .regex(/^\d{1,12}([.,]\d{1,2})?$/, 'validation.amountFormat'),
  cashLimitPeriod: z.enum(['DAY', 'MONTH', 'NONE']),
  cashLimitMode: z.enum(['WARN', 'BLOCK']),
  reminderDaysBefore: z.coerce.number().int().min(0, 'validation.range').max(90, 'validation.range'),
  paymentTermsDays: z.coerce.number().int().min(0, 'validation.range').max(365, 'validation.range'),
  latePenaltyRate: z
    .string()
    .trim()
    .optional()
    .refine((v) => !v || /^\d{1,2}([.,]\d{1,2})?$/.test(v), 'validation.percentFormat'),
  legalMentions: optionalTextSchema(1000),
  invoiceFooterNote: optionalTextSchema(500),
});

export const einvoiceSettingsSchema = z.object({
  einvoiceEnabled: z.boolean(),
  einvoiceEnv: z.enum(['TEST', 'PRODUCTION']),
  einvoiceMaxAttempts: z.coerce.number().int().min(1, 'validation.range').max(20, 'validation.range'),
  einvoiceRetryBaseMinutes: z.coerce.number().int().min(1, 'validation.range').max(1440, 'validation.range'),
});

const optionalPercentSchema = z
  .string()
  .trim()
  .optional()
  .default('')
  .refine((v) => v === '' || /^\d{1,3}([.,]\d{1,2})?$/.test(v), 'validation.percentFormat')
  .refine((v) => v === '' || Number(v.replace(',', '.')) <= 100, 'validation.percentFormat');

const amountInputSchema = z
  .string()
  .trim()
  .regex(/^\d{1,12}([.,]\d{1,2})?$/, 'validation.amountFormat');

/** Retenue à la source : désactivée par défaut, taux et seuil paramétrables (valeurs à confirmer). */
export const withholdingSettingsSchema = z
  .object({
    withholdingEnabled: z.boolean(),
    withholdingRate: optionalPercentSchema,
    withholdingThreshold: z
      .string()
      .trim()
      .optional()
      .default('0')
      .refine((v) => v === '' || /^\d{1,12}([.,]\d{1,2})?$/.test(v), 'validation.amountFormat'),
  })
  .superRefine((v, ctx) => {
    if (
      v.withholdingEnabled &&
      (v.withholdingRate === '' || Number(v.withholdingRate.replace(',', '.')) <= 0)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['withholdingRate'],
        message: 'validation.withholdingRateRequired',
      });
    }
  });

export const withholdingRemitSchema = z.object({
  date: dateOnlySchema,
  amount: amountInputSchema.refine((v) => Number(v.replace(',', '.')) > 0, 'validation.amountPositive'),
  method: z.enum(['BANK', 'CASH']),
  reference: optionalTextSchema(80),
});

export const retentionSettingsSchema = z.object({
  attachmentRetentionDays: z.coerce.number().int().min(0, 'validation.range').max(36500, 'validation.range'),
  archiveRetentionDays: z.coerce.number().int().min(0, 'validation.range').max(36500, 'validation.range'),
});

export const fiscalYearSchema = z.object({
  year: z.coerce.number().int().min(2000, 'validation.range').max(2100, 'validation.range'),
});

export const deleteCompanySchema = z.object({
  confirmName: z.string().trim().min(1, req).max(200, 'validation.tooLong'),
});

// ---------------------------------------------------------------------------
// Tiers, banque, produits, taxes
// ---------------------------------------------------------------------------

export const partnerSchema = z.object({
  type: partnerTypeSchema,
  name: z.string().trim().min(2, 'validation.nameTooShort').max(200, 'validation.tooLong'),
  ice: iceSchema,
  ifNumber: optionalIfSchema,
  rc: optionalTextSchema(30),
  patente: optionalTextSchema(30),
  cnss: optionalCnssSchema,
  address: optionalTextSchema(300),
  city: optionalTextSchema(80),
  email: optionalEmailSchema,
  phone: optionalPhoneSchema,
  paymentTermsDays: z
    .union([z.literal(''), z.coerce.number().int().min(0, 'validation.range').max(365, 'validation.range')])
    .optional()
    .transform((v) => (v === '' || v === undefined ? null : v)),
  isActive: z.boolean().optional().default(true),
});

export const bankAccountSchema = z.object({
  label: z.string().trim().min(2, 'validation.nameTooShort').max(100, 'validation.tooLong'),
  bankName: optionalTextSchema(100),
  rib: ribSchema,
  isDefault: z.boolean().optional().default(false),
});

export const productSchema = z.object({
  name: z.string().trim().min(2, 'validation.nameTooShort').max(200, 'validation.tooLong'),
  description: optionalTextSchema(500),
  priceHt: z
    .string()
    .trim()
    .regex(/^\d{1,10}([.,]\d{1,2})?$/, 'validation.amountFormat'),
  taxId: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v ? v : null)),
  unit: z.string().trim().min(1, req).max(20, 'validation.tooLong'),
  isActive: z.boolean().optional().default(true),
});

export const taxSchema = z.object({
  name: z.string().trim().min(2, 'validation.nameTooShort').max(100, 'validation.tooLong'),
  ratePercent: z
    .string()
    .trim()
    .regex(/^\d{1,2}([.,]\d{1,2})?$/, 'validation.percentFormat')
    .refine((v) => Number(v.replace(',', '.')) <= 100, 'validation.percentFormat'),
  kind: z.enum(['COLLECTED', 'DEDUCTIBLE']),
  category: z.enum(['STANDARD', 'EXEMPT_NO_CREDIT', 'EXEMPT_WITH_CREDIT', 'OUT_OF_SCOPE']),
  rubriqueCode: z
    .string()
    .trim()
    .max(60, 'validation.tooLong')
    .optional()
    .transform((v) => v ?? ''),
  isActive: z.boolean().optional().default(true),
  isDefault: z.boolean().optional().default(false),
});

export const reportRubriqueSchema = z.object({
  key: z.string().min(1),
  label: z.string().trim().min(1, req).max(150, 'validation.tooLong'),
  rubriqueCode: z.string().trim().max(60, 'validation.tooLong'),
});

export const accountingRuleSchema = z.object({
  key: z.string().min(1),
  accountCode: z.string().trim().min(3, req).max(10, 'validation.tooLong'),
});

export const accountSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^\d{2,10}$/, 'validation.codeFormat'),
  name: z.string().trim().min(2, 'validation.nameTooShort').max(150, 'validation.tooLong'),
  accountClass: z.coerce.number().int().min(1, 'validation.range').max(9, 'validation.range'),
  isActive: z.boolean().optional().default(true),
});

export const sequenceSchema = z.object({
  type: z.enum(['QUOTE', 'INVOICE', 'CREDIT_NOTE', 'PURCHASE_ORDER', 'PURCHASE_INVOICE']),
  fiscalYear: z.coerce.number().int().min(2000, 'validation.range').max(2100, 'validation.range'),
  prefix: z
    .string()
    .trim()
    .min(1, req)
    .max(10, 'validation.tooLong')
    .regex(/^[A-Za-z0-9-]+$/, 'validation.codeFormat'),
  nextValue: z.coerce.number().int().min(1, 'validation.range').max(999999, 'validation.range'),
});

// ---------------------------------------------------------------------------
// Documents commerciaux
// ---------------------------------------------------------------------------

export const discountPercentSchema = z
  .string()
  .trim()
  .optional()
  .default('0')
  .refine((v) => v === '' || /^\d{1,3}([.,]\d{1,2})?$/.test(v), 'validation.percentFormat')
  .refine((v) => v === '' || Number(v.replace(',', '.')) <= 100, 'validation.percentFormat');

export const documentLineSchema = z.object({
  description: z.string().trim().min(1, req).max(500, 'validation.tooLong'),
  unit: z.string().trim().min(1, req).max(20, 'validation.tooLong').default('U'),
  quantity: z
    .string()
    .trim()
    .regex(/^\d{1,9}([.,]\d{1,3})?$/, 'validation.quantityFormat')
    .refine((v) => Number(v.replace(',', '.')) > 0, 'validation.quantityPositive'),
  priceHt: z
    .string()
    .trim()
    .regex(/^\d{1,10}([.,]\d{1,2})?$/, 'validation.amountFormat'),
  discount: discountPercentSchema,
  taxId: z.string().trim().min(1, req),
  isAsset: z.boolean().optional().default(false),
});

export const documentInputSchema = z
  .object({
    type: z.enum(['QUOTE', 'INVOICE', 'CREDIT_NOTE', 'PURCHASE_ORDER', 'PURCHASE_INVOICE']),
    partnerId: z.string().trim().min(1, req),
    issueDate: dateOnlySchema,
    dueDate: optionalDateOnlySchema,
    notes: optionalTextSchema(2000),
    paymentTerms: optionalTextSchema(500),
    latePenaltyNote: optionalTextSchema(500),
    originalInvoiceId: z
      .string()
      .trim()
      .optional()
      .transform((v) => (v ? v : null)),
    lines: z.array(documentLineSchema).min(1, 'validation.linesRequired').max(200, 'validation.tooManyLines'),
  })
  .refine((d) => !d.dueDate || d.dueDate >= d.issueDate, {
    message: 'validation.dueDateBeforeIssue',
    path: ['dueDate'],
  });

export type DocumentInput = z.infer<typeof documentInputSchema>;
export type DocumentLineInput = z.infer<typeof documentLineSchema>;

// ---------------------------------------------------------------------------
// Paiements, instruments
// ---------------------------------------------------------------------------

export const allocationInputSchema = z.object({
  documentId: z.string().trim().min(1, req),
  amount: z
    .string()
    .trim()
    .regex(/^\d{1,12}([.,]\d{1,2})?$/, 'validation.amountFormat'),
});

export const paymentInputSchema = z
  .object({
    direction: z.enum(['INBOUND', 'OUTBOUND']),
    partnerId: z.string().trim().min(1, req),
    date: dateOnlySchema,
    amount: z
      .string()
      .trim()
      .regex(/^\d{1,12}([.,]\d{1,2})?$/, 'validation.amountFormat')
      .refine((v) => Number(v.replace(',', '.')) > 0, 'validation.amountPositive'),
    method: z.enum(['CASH', 'CHEQUE', 'EFFET', 'VIREMENT', 'CARTE']),
    reference: optionalTextSchema(80),
    bankAccountId: z
      .string()
      .trim()
      .optional()
      .transform((v) => (v ? v : null)),
    notes: optionalTextSchema(500),
    instrumentNumber: optionalTextSchema(40),
    instrumentBank: optionalTextSchema(80),
    instrumentDueDate: optionalDateOnlySchema,
    allocations: z.array(allocationInputSchema).max(100).default([]),
  })
  .superRefine((v, ctx) => {
    if (v.method === 'CHEQUE' || v.method === 'EFFET') {
      if (!v.instrumentNumber) {
        ctx.addIssue({ code: 'custom', path: ['instrumentNumber'], message: req });
      }
      if (!v.instrumentDueDate) {
        ctx.addIssue({ code: 'custom', path: ['instrumentDueDate'], message: req });
      }
    }
  });

export const instrumentTransitionSchema = z.object({
  instrumentId: z.string().min(1),
  to: z.enum(['PORTFOLIO', 'DEPOSITED', 'COLLECTED', 'UNPAID', 'CANCELLED']),
  note: optionalTextSchema(300),
  fees: z
    .string()
    .trim()
    .optional()
    .refine((v) => !v || /^\d{1,10}([.,]\d{1,2})?$/.test(v), 'validation.amountFormat'),
  bankAccountId: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v ? v : null)),
});

// ---------------------------------------------------------------------------
// Comptes / TVA / e-facturation / divers
// ---------------------------------------------------------------------------

export const vatReportInputSchema = z.object({
  periodType: z.enum(['MONTHLY', 'QUARTERLY']),
  year: z.coerce.number().int().min(2000, 'validation.range').max(2100, 'validation.range'),
  period: z.coerce.number().int().min(1, 'validation.range').max(12, 'validation.range'),
  regime: z.enum(['DEBITS', 'ENCAISSEMENTS']).optional(),
});

export const memberInviteSchema = z.object({
  email: emailSchema,
  role: z.enum(['OWNER', 'ADMIN', 'ACCOUNTANT', 'SALES', 'READER']),
});

/** Extrait la première erreur par champ d'une ZodError, au format clé i18n. */
export function zodFieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join('.') || '_form';
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}

export type CompanyInput = z.infer<typeof companySchema>;
export type PartnerInput = z.infer<typeof partnerSchema>;
export type PaymentInput = z.infer<typeof paymentInputSchema>;
export type BankAccountInput = z.infer<typeof bankAccountSchema>;
export type ProductInput = z.infer<typeof productSchema>;
export type TaxInput = z.infer<typeof taxSchema>;
