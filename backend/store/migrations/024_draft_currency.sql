ALTER TABLE {{schema}}.quotation_drafts
    ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'IDR';
