
ALTER TABLE {{schema}}.purchase_order_corrections
    DROP CONSTRAINT IF EXISTS purchase_order_corrections_kind_check;
ALTER TABLE {{schema}}.purchase_order_corrections
    ADD CONSTRAINT purchase_order_corrections_kind_check
        CHECK (kind IN ('correction', 'draft_overwrite', 'source_repair'));

CREATE TABLE IF NOT EXISTS {{schema}}.purchase_order_source_repairs (
    correction_id BIGINT PRIMARY KEY
        REFERENCES {{schema}}.purchase_order_corrections(id) ON DELETE CASCADE,
    previous_quotation_id BIGINT NOT NULL,
    previous_source_revision SMALLINT NOT NULL
        CHECK (previous_source_revision >= 0),
    previous_quote_number TEXT NOT NULL DEFAULT '',
    previous_customer_id BIGINT NOT NULL,
    previous_customer_name TEXT NOT NULL DEFAULT '',
    new_quotation_id BIGINT NOT NULL,
    new_source_revision SMALLINT NOT NULL CHECK (new_source_revision >= 0),
    new_quote_number TEXT NOT NULL DEFAULT '',
    new_customer_id BIGINT NOT NULL,
    new_customer_name TEXT NOT NULL DEFAULT '',
    CHECK (previous_quotation_id <> new_quotation_id
           OR previous_source_revision <> new_source_revision)
);

CREATE TABLE IF NOT EXISTS {{schema}}.purchase_order_source_repair_decisions (
    correction_id BIGINT NOT NULL
        REFERENCES {{schema}}.purchase_order_corrections(id) ON DELETE CASCADE,
    key TEXT NOT NULL CHECK (char_length(key) BETWEEN 1 AND 120),
    choice TEXT NOT NULL CHECK (choice IN ('po', 'quotation')),
    PRIMARY KEY (correction_id, key)
);

DROP TRIGGER IF EXISTS purchase_order_source_repairs_immutable_trigger
    ON {{schema}}.purchase_order_source_repairs;
CREATE TRIGGER purchase_order_source_repairs_immutable_trigger
    BEFORE UPDATE ON {{schema}}.purchase_order_source_repairs
    FOR EACH ROW
    EXECUTE FUNCTION {{schema}}.purchase_order_corrections_immutable();

DROP TRIGGER IF EXISTS purchase_order_source_repair_decisions_immutable_trigger
    ON {{schema}}.purchase_order_source_repair_decisions;
CREATE TRIGGER purchase_order_source_repair_decisions_immutable_trigger
    BEFORE UPDATE ON {{schema}}.purchase_order_source_repair_decisions
    FOR EACH ROW
    EXECUTE FUNCTION {{schema}}.purchase_order_corrections_immutable();
