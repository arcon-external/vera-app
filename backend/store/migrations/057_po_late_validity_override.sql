ALTER TABLE {{schema}}.purchase_orders
    ADD COLUMN IF NOT EXISTS late_validity_accepted_at TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS late_validity_accepted_by BIGINT NULL
        REFERENCES {{schema}}.users(id),
    ADD COLUMN IF NOT EXISTS late_validity_days_past INTEGER NULL
        CHECK (late_validity_days_past IS NULL OR late_validity_days_past >= 1),
    ADD COLUMN IF NOT EXISTS late_validity_note TEXT NOT NULL DEFAULT ''
        CHECK (char_length(late_validity_note) <= 500),
    ADD COLUMN IF NOT EXISTS late_validity_received_date DATE NULL,
    ADD COLUMN IF NOT EXISTS late_validity_valid_until DATE NULL;

ALTER TABLE {{schema}}.purchase_orders
    ADD CONSTRAINT purchase_orders_late_validity_shape_check CHECK (
        (
            late_validity_accepted_at IS NULL
            AND late_validity_accepted_by IS NULL
            AND late_validity_days_past IS NULL
            AND late_validity_received_date IS NULL
            AND late_validity_valid_until IS NULL
            AND late_validity_note = ''
        )
        OR
        (
            late_validity_accepted_at IS NOT NULL
            AND late_validity_accepted_by IS NOT NULL
            AND late_validity_days_past IS NOT NULL
            AND late_validity_received_date IS NOT NULL
            AND late_validity_valid_until IS NOT NULL
            AND late_validity_received_date > late_validity_valid_until
            AND late_validity_days_past =
                (late_validity_received_date - late_validity_valid_until)
        )
    );
