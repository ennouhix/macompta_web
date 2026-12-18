-- CreateEnum
CREATE TYPE "Role" AS ENUM ('OWNER', 'ADMIN', 'ACCOUNTANT', 'SALES', 'READER');

-- CreateEnum
CREATE TYPE "VatRegime" AS ENUM ('DEBITS', 'ENCAISSEMENTS');

-- CreateEnum
CREATE TYPE "CashLimitPeriod" AS ENUM ('DAY', 'MONTH', 'NONE');

-- CreateEnum
CREATE TYPE "CashLimitMode" AS ENUM ('WARN', 'BLOCK');

-- CreateEnum
CREATE TYPE "EInvoiceEnv" AS ENUM ('TEST', 'PRODUCTION');

-- CreateEnum
CREATE TYPE "PartnerType" AS ENUM ('CLIENT', 'SUPPLIER');

-- CreateEnum
CREATE TYPE "TaxKind" AS ENUM ('COLLECTED', 'DEDUCTIBLE');

-- CreateEnum
CREATE TYPE "TaxCategory" AS ENUM ('STANDARD', 'EXEMPT_NO_CREDIT', 'EXEMPT_WITH_CREDIT', 'OUT_OF_SCOPE');

-- CreateEnum
CREATE TYPE "DocumentType" AS ENUM ('QUOTE', 'INVOICE', 'CREDIT_NOTE', 'PURCHASE_ORDER', 'PURCHASE_INVOICE');

-- CreateEnum
CREATE TYPE "DocumentStatus" AS ENUM ('DRAFT', 'VALIDATED', 'PARTIALLY_PAID', 'PAID', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('CASH', 'CHEQUE', 'EFFET', 'VIREMENT', 'CARTE');

-- CreateEnum
CREATE TYPE "PaymentDirection" AS ENUM ('INBOUND', 'OUTBOUND');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('ACTIVE', 'FAILED');

-- CreateEnum
CREATE TYPE "InstrumentType" AS ENUM ('CHEQUE', 'EFFET');

-- CreateEnum
CREATE TYPE "InstrumentDirection" AS ENUM ('RECEIVED', 'ISSUED');

-- CreateEnum
CREATE TYPE "InstrumentStatus" AS ENUM ('DRAFT', 'PORTFOLIO', 'DEPOSITED', 'COLLECTED', 'UNPAID', 'CANCELLED');

-- CreateEnum
CREATE TYPE "VatPeriodType" AS ENUM ('MONTHLY', 'QUARTERLY');

-- CreateEnum
CREATE TYPE "EInvoiceStatus" AS ENUM ('PENDING', 'SENDING', 'SENT', 'ACCEPTED', 'REJECTED', 'ERROR');

-- CreateEnum
CREATE TYPE "NotificationType" AS ENUM ('INVOICE_DUE', 'INSTRUMENT_DUE', 'SYSTEM');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "locale" TEXT NOT NULL DEFAULT 'fr',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PasswordResetToken" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PasswordResetToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Company" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "legalForm" TEXT NOT NULL DEFAULT 'SARL',
    "capitalCents" BIGINT NOT NULL DEFAULT 0,
    "ice" TEXT,
    "ifNumber" TEXT,
    "rc" TEXT,
    "city" TEXT,
    "patente" TEXT,
    "cnss" TEXT,
    "address" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "logoUrl" TEXT,
    "vatRegime" "VatRegime" NOT NULL DEFAULT 'DEBITS',
    "currency" TEXT NOT NULL DEFAULT 'MAD',
    "timezone" TEXT NOT NULL DEFAULT 'Africa/Casablanca',
    "legalMentions" TEXT,
    "invoiceFooterNote" TEXT,
    "paymentTermsDays" INTEGER NOT NULL DEFAULT 30,
    "latePenaltyRateBps" INTEGER NOT NULL DEFAULT 0,
    "requireClientIce" BOOLEAN NOT NULL DEFAULT false,
    "cashLimitCents" BIGINT NOT NULL DEFAULT 0,
    "cashLimitPeriod" "CashLimitPeriod" NOT NULL DEFAULT 'MONTH',
    "cashLimitMode" "CashLimitMode" NOT NULL DEFAULT 'WARN',
    "reminderDaysBefore" INTEGER NOT NULL DEFAULT 3,
    "einvoiceEnabled" BOOLEAN NOT NULL DEFAULT false,
    "einvoiceEnv" "EInvoiceEnv" NOT NULL DEFAULT 'TEST',
    "einvoiceMaxAttempts" INTEGER NOT NULL DEFAULT 5,
    "einvoiceRetryBaseMinutes" INTEGER NOT NULL DEFAULT 15,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Company_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Membership" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "role" "Role" NOT NULL DEFAULT 'OWNER',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Membership_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Partner" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "type" "PartnerType" NOT NULL,
    "name" TEXT NOT NULL,
    "ice" TEXT,
    "ifNumber" TEXT,
    "rc" TEXT,
    "patente" TEXT,
    "cnss" TEXT,
    "address" TEXT,
    "city" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "paymentTermsDays" INTEGER,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Partner_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BankAccount" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "bankName" TEXT,
    "rib" TEXT NOT NULL,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BankAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Product" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "priceHtCents" BIGINT NOT NULL DEFAULT 0,
    "taxId" TEXT,
    "unit" TEXT NOT NULL DEFAULT 'U',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Product_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Tax" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "rateBps" INTEGER NOT NULL,
    "kind" "TaxKind" NOT NULL,
    "category" "TaxCategory" NOT NULL DEFAULT 'STANDARD',
    "rubriqueCode" TEXT NOT NULL,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Tax_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Sequence" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "type" "DocumentType" NOT NULL,
    "fiscalYear" INTEGER NOT NULL,
    "prefix" TEXT NOT NULL,
    "nextValue" INTEGER NOT NULL DEFAULT 1,
    "padding" INTEGER NOT NULL DEFAULT 4,

    CONSTRAINT "Sequence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Document" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "type" "DocumentType" NOT NULL,
    "status" "DocumentStatus" NOT NULL DEFAULT 'DRAFT',
    "number" TEXT,
    "fiscalYear" INTEGER NOT NULL,
    "issueDate" TIMESTAMP(3) NOT NULL,
    "dueDate" TIMESTAMP(3),
    "partnerId" TEXT NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'MAD',
    "notes" TEXT,
    "paymentTerms" TEXT,
    "latePenaltyNote" TEXT,
    "subtotalHtCents" BIGINT NOT NULL DEFAULT 0,
    "discountCents" BIGINT NOT NULL DEFAULT 0,
    "totalHtCents" BIGINT NOT NULL DEFAULT 0,
    "totalVatCents" BIGINT NOT NULL DEFAULT 0,
    "totalTtcCents" BIGINT NOT NULL DEFAULT 0,
    "paidCents" BIGINT NOT NULL DEFAULT 0,
    "creditedCents" BIGINT NOT NULL DEFAULT 0,
    "originalInvoiceId" TEXT,
    "sourceQuoteId" TEXT,
    "validatedAt" TIMESTAMP(3),
    "validatedById" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Document_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DocumentLine" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "description" TEXT NOT NULL,
    "unit" TEXT NOT NULL DEFAULT 'U',
    "quantity" DECIMAL(12,3) NOT NULL,
    "priceHtCents" BIGINT NOT NULL,
    "discountBps" INTEGER NOT NULL DEFAULT 0,
    "taxId" TEXT,
    "taxName" TEXT NOT NULL,
    "taxRateBps" INTEGER NOT NULL DEFAULT 0,
    "taxCategory" "TaxCategory" NOT NULL DEFAULT 'STANDARD',
    "taxKind" "TaxKind" NOT NULL DEFAULT 'COLLECTED',
    "rubriqueCode" TEXT NOT NULL DEFAULT '',
    "isAsset" BOOLEAN NOT NULL DEFAULT false,
    "lineGrossCents" BIGINT NOT NULL DEFAULT 0,
    "lineDiscountCents" BIGINT NOT NULL DEFAULT 0,
    "lineSubtotalCents" BIGINT NOT NULL DEFAULT 0,
    "lineTaxCents" BIGINT NOT NULL DEFAULT 0,
    "lineTotalCents" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "DocumentLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Payment" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "direction" "PaymentDirection" NOT NULL,
    "partnerId" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "amountCents" BIGINT NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "reference" TEXT,
    "bankAccountId" TEXT,
    "feesCents" BIGINT NOT NULL DEFAULT 0,
    "status" "PaymentStatus" NOT NULL DEFAULT 'ACTIVE',
    "notes" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentInstrument" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "type" "InstrumentType" NOT NULL,
    "direction" "InstrumentDirection" NOT NULL,
    "number" TEXT NOT NULL,
    "bankName" TEXT,
    "dueDate" TIMESTAMP(3) NOT NULL,
    "amountCents" BIGINT NOT NULL,
    "status" "InstrumentStatus" NOT NULL DEFAULT 'DRAFT',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PaymentInstrument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InstrumentEvent" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "instrumentId" TEXT NOT NULL,
    "fromStatus" "InstrumentStatus",
    "toStatus" "InstrumentStatus" NOT NULL,
    "note" TEXT,
    "userId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InstrumentEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Allocation" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "amountCents" BIGINT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Allocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Account" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "accountClass" INTEGER NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Account_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccountingRule" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "accountCode" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AccountingRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JournalEntry" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "journalCode" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "fiscalYear" INTEGER NOT NULL,
    "label" TEXT NOT NULL,
    "reference" TEXT,
    "documentId" TEXT,
    "paymentId" TEXT,
    "instrumentId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JournalEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JournalLine" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "entryId" TEXT NOT NULL,
    "accountCode" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "debitCents" BIGINT NOT NULL DEFAULT 0,
    "creditCents" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "JournalLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VatReport" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "periodType" "VatPeriodType" NOT NULL,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
    "regime" "VatRegime" NOT NULL,
    "snapshot" JSONB NOT NULL,
    "generatedById" TEXT,
    "generatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VatReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReportRubrique" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "rubriqueCode" TEXT NOT NULL DEFAULT '',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ReportRubrique_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EInvoiceLog" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'mock',
    "environment" "EInvoiceEnv" NOT NULL,
    "status" "EInvoiceStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 5,
    "nextAttemptAt" TIMESTAMP(3),
    "idempotencyKey" TEXT NOT NULL,
    "externalId" TEXT,
    "payload" JSONB,
    "response" JSONB,
    "lastError" TEXT,
    "archivedPath" TEXT,
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EInvoiceLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "userId" TEXT,
    "userEmail" TEXT,
    "action" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "metadata" JSONB,
    "ip" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Attachment" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "documentId" TEXT,
    "filename" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "storageKey" TEXT NOT NULL,
    "uploadedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Attachment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "type" "NotificationType" NOT NULL,
    "dedupeKey" TEXT,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "link" TEXT,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "PasswordResetToken_tokenHash_key" ON "PasswordResetToken"("tokenHash");

-- CreateIndex
CREATE INDEX "PasswordResetToken_userId_idx" ON "PasswordResetToken"("userId");

-- CreateIndex
CREATE INDEX "Membership_companyId_idx" ON "Membership"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "Membership_userId_companyId_key" ON "Membership"("userId", "companyId");

-- CreateIndex
CREATE INDEX "Partner_companyId_type_idx" ON "Partner"("companyId", "type");

-- CreateIndex
CREATE INDEX "Partner_companyId_name_idx" ON "Partner"("companyId", "name");

-- CreateIndex
CREATE INDEX "Partner_companyId_ice_idx" ON "Partner"("companyId", "ice");

-- CreateIndex
CREATE INDEX "BankAccount_companyId_idx" ON "BankAccount"("companyId");

-- CreateIndex
CREATE INDEX "Product_companyId_name_idx" ON "Product"("companyId", "name");

-- CreateIndex
CREATE INDEX "Tax_companyId_kind_idx" ON "Tax"("companyId", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "Tax_companyId_name_key" ON "Tax"("companyId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "Sequence_companyId_type_fiscalYear_key" ON "Sequence"("companyId", "type", "fiscalYear");

-- CreateIndex
CREATE INDEX "Document_companyId_type_status_idx" ON "Document"("companyId", "type", "status");

-- CreateIndex
CREATE INDEX "Document_companyId_partnerId_idx" ON "Document"("companyId", "partnerId");

-- CreateIndex
CREATE INDEX "Document_companyId_issueDate_idx" ON "Document"("companyId", "issueDate");

-- CreateIndex
CREATE INDEX "Document_companyId_dueDate_idx" ON "Document"("companyId", "dueDate");

-- CreateIndex
CREATE INDEX "Document_companyId_originalInvoiceId_idx" ON "Document"("companyId", "originalInvoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "Document_companyId_number_key" ON "Document"("companyId", "number");

-- CreateIndex
CREATE INDEX "DocumentLine_companyId_documentId_idx" ON "DocumentLine"("companyId", "documentId");

-- CreateIndex
CREATE INDEX "Payment_companyId_partnerId_idx" ON "Payment"("companyId", "partnerId");

-- CreateIndex
CREATE INDEX "Payment_companyId_date_idx" ON "Payment"("companyId", "date");

-- CreateIndex
CREATE INDEX "Payment_companyId_method_idx" ON "Payment"("companyId", "method");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentInstrument_paymentId_key" ON "PaymentInstrument"("paymentId");

-- CreateIndex
CREATE INDEX "PaymentInstrument_companyId_status_dueDate_idx" ON "PaymentInstrument"("companyId", "status", "dueDate");

-- CreateIndex
CREATE INDEX "PaymentInstrument_companyId_number_idx" ON "PaymentInstrument"("companyId", "number");

-- CreateIndex
CREATE INDEX "InstrumentEvent_companyId_instrumentId_idx" ON "InstrumentEvent"("companyId", "instrumentId");

-- CreateIndex
CREATE INDEX "Allocation_companyId_documentId_idx" ON "Allocation"("companyId", "documentId");

-- CreateIndex
CREATE UNIQUE INDEX "Allocation_paymentId_documentId_key" ON "Allocation"("paymentId", "documentId");

-- CreateIndex
CREATE UNIQUE INDEX "Account_companyId_code_key" ON "Account"("companyId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "AccountingRule_companyId_key_key" ON "AccountingRule"("companyId", "key");

-- CreateIndex
CREATE INDEX "JournalEntry_companyId_date_idx" ON "JournalEntry"("companyId", "date");

-- CreateIndex
CREATE INDEX "JournalEntry_companyId_journalCode_fiscalYear_idx" ON "JournalEntry"("companyId", "journalCode", "fiscalYear");

-- CreateIndex
CREATE INDEX "JournalEntry_companyId_documentId_idx" ON "JournalEntry"("companyId", "documentId");

-- CreateIndex
CREATE INDEX "JournalEntry_companyId_paymentId_idx" ON "JournalEntry"("companyId", "paymentId");

-- CreateIndex
CREATE UNIQUE INDEX "JournalEntry_companyId_number_key" ON "JournalEntry"("companyId", "number");

-- CreateIndex
CREATE INDEX "JournalLine_companyId_accountCode_idx" ON "JournalLine"("companyId", "accountCode");

-- CreateIndex
CREATE INDEX "JournalLine_companyId_entryId_idx" ON "JournalLine"("companyId", "entryId");

-- CreateIndex
CREATE INDEX "VatReport_companyId_periodStart_periodEnd_idx" ON "VatReport"("companyId", "periodStart", "periodEnd");

-- CreateIndex
CREATE UNIQUE INDEX "ReportRubrique_companyId_key_key" ON "ReportRubrique"("companyId", "key");

-- CreateIndex
CREATE UNIQUE INDEX "EInvoiceLog_idempotencyKey_key" ON "EInvoiceLog"("idempotencyKey");

-- CreateIndex
CREATE INDEX "EInvoiceLog_companyId_status_idx" ON "EInvoiceLog"("companyId", "status");

-- CreateIndex
CREATE INDEX "EInvoiceLog_status_nextAttemptAt_idx" ON "EInvoiceLog"("status", "nextAttemptAt");

-- CreateIndex
CREATE UNIQUE INDEX "EInvoiceLog_documentId_environment_key" ON "EInvoiceLog"("documentId", "environment");

-- CreateIndex
CREATE INDEX "AuditLog_companyId_createdAt_idx" ON "AuditLog"("companyId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_companyId_entityType_entityId_idx" ON "AuditLog"("companyId", "entityType", "entityId");

-- CreateIndex
CREATE INDEX "Attachment_companyId_documentId_idx" ON "Attachment"("companyId", "documentId");

-- CreateIndex
CREATE INDEX "Notification_companyId_userId_readAt_idx" ON "Notification"("companyId", "userId", "readAt");

-- CreateIndex
CREATE UNIQUE INDEX "Notification_companyId_dedupeKey_key" ON "Notification"("companyId", "dedupeKey");

-- AddForeignKey
ALTER TABLE "PasswordResetToken" ADD CONSTRAINT "PasswordResetToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Membership" ADD CONSTRAINT "Membership_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Membership" ADD CONSTRAINT "Membership_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Partner" ADD CONSTRAINT "Partner_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BankAccount" ADD CONSTRAINT "BankAccount_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Product" ADD CONSTRAINT "Product_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Product" ADD CONSTRAINT "Product_taxId_fkey" FOREIGN KEY ("taxId") REFERENCES "Tax"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Tax" ADD CONSTRAINT "Tax_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Sequence" ADD CONSTRAINT "Sequence_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_partnerId_fkey" FOREIGN KEY ("partnerId") REFERENCES "Partner"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_originalInvoiceId_fkey" FOREIGN KEY ("originalInvoiceId") REFERENCES "Document"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_sourceQuoteId_fkey" FOREIGN KEY ("sourceQuoteId") REFERENCES "Document"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentLine" ADD CONSTRAINT "DocumentLine_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentLine" ADD CONSTRAINT "DocumentLine_taxId_fkey" FOREIGN KEY ("taxId") REFERENCES "Tax"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_partnerId_fkey" FOREIGN KEY ("partnerId") REFERENCES "Partner"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_bankAccountId_fkey" FOREIGN KEY ("bankAccountId") REFERENCES "BankAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentInstrument" ADD CONSTRAINT "PaymentInstrument_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentInstrument" ADD CONSTRAINT "PaymentInstrument_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InstrumentEvent" ADD CONSTRAINT "InstrumentEvent_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InstrumentEvent" ADD CONSTRAINT "InstrumentEvent_instrumentId_fkey" FOREIGN KEY ("instrumentId") REFERENCES "PaymentInstrument"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Allocation" ADD CONSTRAINT "Allocation_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Allocation" ADD CONSTRAINT "Allocation_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Allocation" ADD CONSTRAINT "Allocation_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Account" ADD CONSTRAINT "Account_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountingRule" ADD CONSTRAINT "AccountingRule_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JournalEntry" ADD CONSTRAINT "JournalEntry_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JournalLine" ADD CONSTRAINT "JournalLine_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JournalLine" ADD CONSTRAINT "JournalLine_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "JournalEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VatReport" ADD CONSTRAINT "VatReport_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReportRubrique" ADD CONSTRAINT "ReportRubrique_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EInvoiceLog" ADD CONSTRAINT "EInvoiceLog_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EInvoiceLog" ADD CONSTRAINT "EInvoiceLog_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Attachment" ADD CONSTRAINT "Attachment_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Attachment" ADD CONSTRAINT "Attachment_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Intégrité métier (défense en profondeur, indépendante de l'application)
-- ---------------------------------------------------------------------------

-- 1) Un document non brouillon est immuable : seuls statut, montants payés/crédités,
--    updatedAt et cancellation sont modifiables. La suppression est interdite.
CREATE OR REPLACE FUNCTION macompta_guard_document() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'DRAFT' THEN
      RAISE EXCEPTION 'DOCUMENT_IMMUTABLE: suppression interdite pour un document non brouillon (%)', OLD.id;
    END IF;
    RETURN OLD;
  END IF;

  IF OLD.status <> 'DRAFT' THEN
    IF NEW.status = 'DRAFT' THEN
      RAISE EXCEPTION 'DOCUMENT_IMMUTABLE: retour au brouillon interdit (%)', OLD.id;
    END IF;
    IF NEW.number IS DISTINCT FROM OLD.number
      OR NEW.type IS DISTINCT FROM OLD.type
      OR NEW."partnerId" IS DISTINCT FROM OLD."partnerId"
      OR NEW."issueDate" IS DISTINCT FROM OLD."issueDate"
      OR NEW."dueDate" IS DISTINCT FROM OLD."dueDate"
      OR NEW.currency IS DISTINCT FROM OLD.currency
      OR NEW.notes IS DISTINCT FROM OLD.notes
      OR NEW."paymentTerms" IS DISTINCT FROM OLD."paymentTerms"
      OR NEW."latePenaltyNote" IS DISTINCT FROM OLD."latePenaltyNote"
      OR NEW."subtotalHtCents" IS DISTINCT FROM OLD."subtotalHtCents"
      OR NEW."discountCents" IS DISTINCT FROM OLD."discountCents"
      OR NEW."totalHtCents" IS DISTINCT FROM OLD."totalHtCents"
      OR NEW."totalVatCents" IS DISTINCT FROM OLD."totalVatCents"
      OR NEW."totalTtcCents" IS DISTINCT FROM OLD."totalTtcCents"
      OR NEW."originalInvoiceId" IS DISTINCT FROM OLD."originalInvoiceId"
      OR NEW."sourceQuoteId" IS DISTINCT FROM OLD."sourceQuoteId"
      OR NEW."fiscalYear" IS DISTINCT FROM OLD."fiscalYear"
      OR NEW."createdById" IS DISTINCT FROM OLD."createdById"
      OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt"
      OR (OLD."validatedAt" IS NOT NULL AND NEW."validatedAt" IS DISTINCT FROM OLD."validatedAt")
      OR (OLD."validatedById" IS NOT NULL AND NEW."validatedById" IS DISTINCT FROM OLD."validatedById")
    THEN
      RAISE EXCEPTION 'DOCUMENT_IMMUTABLE: modification interdite pour un document validé (%)', OLD.id;
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_documents_immutable
  BEFORE UPDATE OR DELETE ON "Document"
  FOR EACH ROW EXECUTE FUNCTION macompta_guard_document();

-- 2) Les lignes d'un document ne sont modifiables que si le document est en brouillon.
CREATE OR REPLACE FUNCTION macompta_guard_document_line() RETURNS trigger AS $$
DECLARE
  doc_status "DocumentStatus";
  old_doc_status "DocumentStatus";
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    SELECT status INTO old_doc_status FROM "Document" WHERE id = OLD."documentId";
    IF old_doc_status IS NULL OR old_doc_status <> 'DRAFT' THEN
      RAISE EXCEPTION 'DOCUMENT_IMMUTABLE: ligne non modifiable, document non brouillon';
    END IF;
  END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    SELECT status INTO doc_status FROM "Document" WHERE id = NEW."documentId";
    IF doc_status IS NULL OR doc_status <> 'DRAFT' THEN
      RAISE EXCEPTION 'DOCUMENT_IMMUTABLE: ligne non modifiable, document non brouillon';
    END IF;
    RETURN NEW;
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_document_lines_immutable
  BEFORE INSERT OR UPDATE OR DELETE ON "DocumentLine"
  FOR EACH ROW EXECUTE FUNCTION macompta_guard_document_line();

-- 3) Toute écriture comptable est équilibrée (contrôle différé au commit).
CREATE OR REPLACE FUNCTION macompta_check_entry_balance() RETURNS trigger AS $$
DECLARE
  entry_id TEXT;
  total_debit NUMERIC;
  total_credit NUMERIC;
BEGIN
  IF TG_OP = 'DELETE' THEN
    entry_id := OLD."entryId";
  ELSE
    entry_id := NEW."entryId";
  END IF;
  SELECT COALESCE(SUM("debitCents"), 0), COALESCE(SUM("creditCents"), 0)
    INTO total_debit, total_credit
    FROM "JournalLine" WHERE "entryId" = entry_id;
  IF total_debit <> total_credit OR total_debit = 0 THEN
    RAISE EXCEPTION 'JOURNAL_UNBALANCED: écriture % non équilibrée (débit %, crédit %)', entry_id, total_debit, total_credit;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER trg_journal_lines_balanced
  AFTER INSERT OR UPDATE OR DELETE ON "JournalLine"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION macompta_check_entry_balance();

ALTER TABLE "JournalLine"
  ADD CONSTRAINT "journal_line_non_negative" CHECK ("debitCents" >= 0 AND "creditCents" >= 0),
  ADD CONSTRAINT "journal_line_one_side" CHECK (NOT ("debitCents" > 0 AND "creditCents" > 0) AND ("debitCents" > 0 OR "creditCents" > 0));
