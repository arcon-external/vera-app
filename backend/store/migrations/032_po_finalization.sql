
ALTER TABLE {{schema}}.purchase_orders
    ADD COLUMN IF NOT EXISTS po_number_key TEXT NULL,
    ADD COLUMN IF NOT EXISTS saved_at TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS saved_by BIGINT NULL REFERENCES {{schema}}.users(id),
    ADD COLUMN IF NOT EXISTS pdf_absent_confirmed_at TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS pdf_absent_confirmed_by BIGINT NULL REFERENCES {{schema}}.users(id);

DO $saved_guard$
BEGIN
    IF EXISTS (
        SELECT 1 FROM {{schema}}.purchase_orders
        WHERE state = 'saved'
          AND (po_number IS NULL OR btrim(po_number) = ''
               OR po_number_key IS NULL OR po_number_key = ''
               OR saved_at IS NULL OR saved_by IS NULL)
    ) THEN
        RAISE EXCEPTION
            'migration 032 found a saved purchase order without a customer number or actor; it cannot be backfilled';
    END IF;
END
$saved_guard$;

ALTER TABLE {{schema}}.purchase_orders
    ADD CONSTRAINT purchase_orders_saved_identity_check CHECK (
        state <> 'saved'
        OR (
            po_number IS NOT NULL
            AND btrim(po_number) <> ''
            AND po_number_key IS NOT NULL
            AND po_number_key <> ''
            AND saved_at IS NOT NULL
            AND saved_by IS NOT NULL
        )
    );

CREATE UNIQUE INDEX IF NOT EXISTS purchase_orders_saved_number_idx
    ON {{schema}}.purchase_orders (org_id, customer_id, po_number_key)
    WHERE state = 'saved' AND po_number_key IS NOT NULL;
