ALTER TABLE {{schema}}.quotation_revisions
    ADD COLUMN IF NOT EXISTS recipient_company TEXT NOT NULL DEFAULT '';
