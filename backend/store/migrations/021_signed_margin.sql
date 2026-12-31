
ALTER TABLE {{schema}}.quotation_revision_items
    DROP CONSTRAINT IF EXISTS quotation_revision_items_margin_amount_check,
    ADD CONSTRAINT quotation_revision_items_margin_amount_check
        CHECK (margin_amount >= -unit_price);

ALTER TABLE {{schema}}.quotation_revision_sub_items
    DROP CONSTRAINT IF EXISTS quotation_revision_sub_items_margin_amount_check,
    ADD CONSTRAINT quotation_revision_sub_items_margin_amount_check
        CHECK (margin_amount >= -unit_cost);
