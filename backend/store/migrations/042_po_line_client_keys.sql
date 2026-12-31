
ALTER TABLE {{schema}}.purchase_order_items
    ADD COLUMN IF NOT EXISTS client_key TEXT NULL
        CHECK (client_key IS NULL
               OR (char_length(client_key) BETWEEN 8 AND 120
                   AND client_key LIKE 'client:%'));

CREATE UNIQUE INDEX IF NOT EXISTS purchase_order_items_client_key_idx
    ON {{schema}}.purchase_order_items (purchase_order_id, client_key)
    WHERE client_key IS NOT NULL;

ALTER TABLE {{schema}}.purchase_order_items
    DROP CONSTRAINT IF EXISTS purchase_order_items_purchase_order_id_line_number_key;
ALTER TABLE {{schema}}.purchase_order_items
    ADD CONSTRAINT purchase_order_items_purchase_order_id_line_number_key
        UNIQUE (purchase_order_id, line_number) DEFERRABLE INITIALLY DEFERRED;
