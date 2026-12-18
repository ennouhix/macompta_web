-- Autorise la suppression en cascade des lignes lorsqu'un document brouillon est supprimé,
-- tout en conservant l'immuabilité des lignes de documents non brouillon.
CREATE OR REPLACE FUNCTION macompta_guard_document_line() RETURNS trigger AS $$
DECLARE
  doc_status "DocumentStatus";
  old_doc_status "DocumentStatus";
BEGIN
  IF TG_OP = 'DELETE' THEN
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
