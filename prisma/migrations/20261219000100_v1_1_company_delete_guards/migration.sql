-- v1.1 : permettre la suppression définitive d'une société sans affaiblir
-- l'immuabilité des documents validés hors de ce contexte.
--
-- Le service deleteCompany positionne `macompta.allow_company_delete` (portée
-- transaction) à l'identifiant de la société supprimée. Les gardes ci-dessous
-- n'acceptent la suppression que pour cette société ; toute autre suppression
-- ou modification reste refusée.

CREATE OR REPLACE FUNCTION macompta_guard_document() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'DRAFT'
      AND COALESCE(current_setting('macompta.allow_company_delete', true), '') <> OLD."companyId" THEN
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

CREATE OR REPLACE FUNCTION macompta_guard_document_line() RETURNS trigger AS $$
DECLARE
  doc_status "DocumentStatus";
  old_doc_status "DocumentStatus";
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF COALESCE(current_setting('macompta.allow_company_delete', true), '') = OLD."companyId" THEN
      RETURN OLD;
    END IF;
    SELECT status INTO old_doc_status FROM "Document" WHERE id = OLD."documentId";
    IF old_doc_status IS NOT NULL AND old_doc_status <> 'DRAFT' THEN
      RAISE EXCEPTION 'DOCUMENT_IMMUTABLE: ligne non modifiable, document non brouillon';
    END IF;
    RETURN OLD;
  END IF;
  IF TG_OP = 'UPDATE' THEN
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

-- Une écriture supprimée (uniquement via la suppression d'une société) n'a plus
-- de lignes à équilibrer : le contrôle ne s'applique qu'aux écritures existantes.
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
  IF NOT EXISTS (SELECT 1 FROM "JournalEntry" WHERE id = entry_id) THEN
    IF TG_OP = 'DELETE'
      AND COALESCE(current_setting('macompta.allow_company_delete', true), '') = OLD."companyId" THEN
      RETURN NULL;
    END IF;
    RAISE EXCEPTION 'JOURNAL_UNBALANCED: écriture % introuvable (suppression interdite)', entry_id;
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


-- La suppression d'une écriture comptable est interdite, sauf dans le contexte
-- transactionnel de la suppression définitive de sa société.
CREATE OR REPLACE FUNCTION macompta_guard_journal_entry_delete() RETURNS trigger AS $$
BEGIN
  IF COALESCE(current_setting('macompta.allow_company_delete', true), '') = OLD."companyId" THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'JOURNAL_ENTRY_DELETE: suppression d''écriture interdite (%)', OLD.id;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_journal_entry_delete ON "JournalEntry";
CREATE TRIGGER trg_journal_entry_delete
  BEFORE DELETE ON "JournalEntry"
  FOR EACH ROW EXECUTE FUNCTION macompta_guard_journal_entry_delete();
