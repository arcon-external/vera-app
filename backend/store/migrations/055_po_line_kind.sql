ALTER TABLE {{schema}}.purchase_order_items
    ADD COLUMN IF NOT EXISTS line_kind TEXT NOT NULL DEFAULT 'quotation';

ALTER TABLE {{schema}}.purchase_order_items
    ADD CONSTRAINT purchase_order_items_line_kind_check
    CHECK (line_kind IN ('quotation', 'extra'));

ALTER TABLE {{schema}}.purchase_order_items
    ADD CONSTRAINT purchase_order_items_extra_without_reference
    CHECK (
        line_kind <> 'extra'
        OR (quotation_item_no IS NULL AND quotation_sub_no IS NULL)
    );

ALTER TABLE {{schema}}.purchase_order_correction_items
    ADD COLUMN IF NOT EXISTS line_kind TEXT NOT NULL DEFAULT 'quotation';

ALTER TABLE {{schema}}.purchase_order_correction_items
    ADD CONSTRAINT purchase_order_correction_items_line_kind_check
    CHECK (line_kind IN ('quotation', 'extra'));

ALTER TABLE {{schema}}.purchase_order_allocations
    ADD COLUMN IF NOT EXISTS line_kind TEXT NOT NULL DEFAULT 'quotation';

ALTER TABLE {{schema}}.purchase_order_allocations
    ADD CONSTRAINT po_allocations_line_kind_check CHECK (line_kind = 'quotation');

CREATE UNIQUE INDEX IF NOT EXISTS purchase_order_items_id_po_kind_uidx
    ON {{schema}}.purchase_order_items (id, purchase_order_id, line_kind);

ALTER TABLE {{schema}}.purchase_order_allocations
    ADD CONSTRAINT po_allocations_line_kind_fkey
    FOREIGN KEY (purchase_order_item_id, purchase_order_id, line_kind)
    REFERENCES {{schema}}.purchase_order_items (id, purchase_order_id, line_kind)
    ON DELETE CASCADE
    DEFERRABLE INITIALLY DEFERRED
    NOT VALID;

ALTER TABLE {{schema}}.purchase_order_allocations
    VALIDATE CONSTRAINT po_allocations_line_kind_fkey;
