ALTER TABLE {{schema}}.quotation_revisions
    ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'IDR';
