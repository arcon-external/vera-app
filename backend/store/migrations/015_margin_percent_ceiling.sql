ALTER TABLE {{schema}}.quotation_revision_items
    DROP CONSTRAINT IF EXISTS quotation_revision_items_margin_percent_check;

ALTER TABLE {{schema}}.quotation_revision_items
    ADD CONSTRAINT quotation_revision_items_margin_percent_check
    CHECK (margin_percent BETWEEN 0 AND 1000);
