
ALTER TABLE {{schema}}.quotation_revision_items
    ADD COLUMN IF NOT EXISTS discount_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS discount_percent SMALLINT NOT NULL DEFAULT 0
        CHECK (discount_percent BETWEEN 0 AND 100),
    ADD COLUMN IF NOT EXISTS list_unit_price BIGINT NOT NULL DEFAULT 0
        CHECK (list_unit_price >= 0);

ALTER TABLE {{schema}}.quotation_revision_sub_items
    ADD COLUMN IF NOT EXISTS discount_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS discount_percent SMALLINT NOT NULL DEFAULT 0
        CHECK (discount_percent BETWEEN 0 AND 100),
    ADD COLUMN IF NOT EXISTS list_unit_price BIGINT NOT NULL DEFAULT 0
        CHECK (list_unit_price >= 0);
