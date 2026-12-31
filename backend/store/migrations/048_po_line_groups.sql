
ALTER TABLE {{schema}}.purchase_order_items
    ADD COLUMN IF NOT EXISTS group_key TEXT NOT NULL DEFAULT ''
        CHECK (char_length(group_key) <= 120),
    ADD COLUMN IF NOT EXISTS parent_description TEXT NOT NULL DEFAULT ''
        CHECK (char_length(parent_description) <= 500),
    ADD COLUMN IF NOT EXISTS description_lines JSONB NOT NULL DEFAULT '[]'::jsonb
        CHECK (jsonb_typeof(description_lines) = 'array');

CREATE INDEX IF NOT EXISTS purchase_order_items_group_idx
    ON {{schema}}.purchase_order_items (purchase_order_id, group_key)
    WHERE group_key <> '';

ALTER TABLE {{schema}}.purchase_order_correction_items
    ADD COLUMN IF NOT EXISTS group_key TEXT NOT NULL DEFAULT ''
        CHECK (char_length(group_key) <= 120),
    ADD COLUMN IF NOT EXISTS parent_description TEXT NOT NULL DEFAULT ''
        CHECK (char_length(parent_description) <= 500),
    ADD COLUMN IF NOT EXISTS description_lines JSONB NOT NULL DEFAULT '[]'::jsonb
        CHECK (jsonb_typeof(description_lines) = 'array');

UPDATE {{schema}}.purchase_order_items
SET group_key = 'q:' || quotation_item_no
WHERE quotation_sub_no IS NOT NULL
  AND quotation_item_no IS NOT NULL
  AND group_key = '';
