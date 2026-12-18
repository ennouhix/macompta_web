-- CreateTable
CREATE TABLE "JournalSequence" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "journalCode" TEXT NOT NULL,
    "fiscalYear" INTEGER NOT NULL,
    "nextValue" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "JournalSequence_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "JournalSequence_companyId_journalCode_fiscalYear_key" ON "JournalSequence"("companyId", "journalCode", "fiscalYear");

-- AddForeignKey
ALTER TABLE "JournalSequence" ADD CONSTRAINT "JournalSequence_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
