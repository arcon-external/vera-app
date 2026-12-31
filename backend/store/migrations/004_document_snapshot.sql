ALTER TABLE {{schema}}.quotation_documents
    DROP CONSTRAINT IF EXISTS quotation_documents_check;

ALTER TABLE {{schema}}.quotation_documents
    ADD CONSTRAINT quotation_documents_snapshot_check
    CHECK (html_snapshot <> '');
