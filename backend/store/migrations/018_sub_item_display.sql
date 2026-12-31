
ALTER TABLE {{schema}}.quotation_revision_items
    ADD COLUMN IF NOT EXISTS show_sub_prices BOOLEAN NOT NULL DEFAULT FALSE;
