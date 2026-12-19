-- v1.1 : socle production + conformité
-- - Retenue à la source paramétrable (société + documents)
-- - Rétention du stockage paramétrable
-- - Clôture d'exercice (FiscalYear)
-- - Rate limiting partagé (RateLimitBucket)
-- - Audit plateforme persistant après suppression d'une société (PlatformAuditLog)

-- Enums
CREATE TYPE "FiscalYearStatus" AS ENUM ('OPEN', 'CLOSED');

-- Colonnes société
ALTER TABLE "Company"
  ADD COLUMN "withholdingEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "withholdingRateBps" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "withholdingThresholdCents" BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN "attachmentRetentionDays" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "archiveRetentionDays" INTEGER NOT NULL DEFAULT 0;

-- Colonne document
ALTER TABLE "Document"
  ADD COLUMN "withholdingCents" BIGINT NOT NULL DEFAULT 0;

-- Exercices comptables
CREATE TABLE "FiscalYear" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "status" "FiscalYearStatus" NOT NULL DEFAULT 'OPEN',
    "closedAt" TIMESTAMP(3),
    "closedById" TEXT,
    "openingEntryId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FiscalYear_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "FiscalYear_companyId_year_key" ON "FiscalYear"("companyId", "year");
CREATE INDEX "FiscalYear_companyId_status_idx" ON "FiscalYear"("companyId", "status");

ALTER TABLE "FiscalYear"
  ADD CONSTRAINT "FiscalYear_companyId_fkey"
  FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Rate limiting partagé entre instances
CREATE TABLE "RateLimitBucket" (
    "key" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "resetAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RateLimitBucket_pkey" PRIMARY KEY ("key")
);

CREATE INDEX "RateLimitBucket_resetAt_idx" ON "RateLimitBucket"("resetAt");

-- Audit plateforme (survit à la suppression de la société)
CREATE TABLE "PlatformAuditLog" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "companyName" TEXT NOT NULL,
    "userId" TEXT,
    "userEmail" TEXT,
    "action" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "metadata" JSONB,
    "ip" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlatformAuditLog_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PlatformAuditLog_companyId_createdAt_idx" ON "PlatformAuditLog"("companyId", "createdAt");
CREATE INDEX "PlatformAuditLog_createdAt_idx" ON "PlatformAuditLog"("createdAt");

-- Backfill : compte et règle de retenue à la source pour les sociétés existantes
INSERT INTO "Account" ("id", "companyId", "code", "name", "accountClass", "isActive", "createdAt", "updatedAt")
SELECT replace(gen_random_uuid()::text, '-', ''), c."id", '4421', 'Retenue à la source à payer (indicatif)', 4, true, NOW(), NOW()
FROM "Company" c
WHERE NOT EXISTS (
  SELECT 1 FROM "Account" a WHERE a."companyId" = c."id" AND a."code" = '4421'
);

INSERT INTO "AccountingRule" ("id", "companyId", "key", "accountCode", "label", "updatedAt")
SELECT replace(gen_random_uuid()::text, '-', ''), c."id", 'WITHHOLDING_PAYABLE', '4421', 'Retenue à la source à payer', NOW()
FROM "Company" c
WHERE NOT EXISTS (
  SELECT 1 FROM "AccountingRule" r WHERE r."companyId" = c."id" AND r."key" = 'WITHHOLDING_PAYABLE'
);

-- Backfill : compte et règle de résultat de l'exercice (clôture / à-nouveaux)
INSERT INTO "Account" ("id", "companyId", "code", "name", "accountClass", "isActive", "createdAt", "updatedAt")
SELECT replace(gen_random_uuid()::text, '-', ''), c."id", '1201', 'Résultat de l''exercice (indicatif)', 1, true, NOW(), NOW()
FROM "Company" c
WHERE NOT EXISTS (
  SELECT 1 FROM "Account" a WHERE a."companyId" = c."id" AND a."code" = '1201'
);

INSERT INTO "AccountingRule" ("id", "companyId", "key", "accountCode", "label", "updatedAt")
SELECT replace(gen_random_uuid()::text, '-', ''), c."id", 'RESULT_CARRYFORWARD', '1201', 'Résultat de l''exercice (à-nouveaux, indicatif)', NOW()
FROM "Company" c
WHERE NOT EXISTS (
  SELECT 1 FROM "AccountingRule" r WHERE r."companyId" = c."id" AND r."key" = 'RESULT_CARRYFORWARD'
);
