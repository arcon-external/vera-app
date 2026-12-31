ALTER TABLE {{schema}}.purchase_orders
    ADD COLUMN IF NOT EXISTS confirmation_number TEXT NULL,
    ADD COLUMN IF NOT EXISTS confirmation_customer_code SMALLINT NULL,
    ADD COLUMN IF NOT EXISTS confirmation_year SMALLINT NULL,
    ADD COLUMN IF NOT EXISTS confirmation_sequence BIGINT NULL,
    ADD COLUMN IF NOT EXISTS confirmation_assigned_at TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS confirmation_assigned_by BIGINT NULL
        REFERENCES {{schema}}.users(id);

ALTER TABLE {{schema}}.purchase_orders
    ADD CONSTRAINT purchase_orders_confirmation_shape_check CHECK (
        (
            confirmation_number IS NULL
            AND confirmation_customer_code IS NULL
            AND confirmation_year IS NULL
            AND confirmation_sequence IS NULL
            AND confirmation_assigned_at IS NULL
            AND confirmation_assigned_by IS NULL
        )
        OR (
            confirmation_number IS NOT NULL
            AND btrim(confirmation_number) <> ''
            AND confirmation_customer_code IS NOT NULL
            AND confirmation_year IS NOT NULL
            AND confirmation_sequence IS NOT NULL
            AND confirmation_assigned_at IS NOT NULL
            AND confirmation_assigned_by IS NOT NULL
        )
    );

ALTER TABLE {{schema}}.purchase_orders
    ADD CONSTRAINT purchase_orders_confirmation_saved_check CHECK (
        confirmation_number IS NULL OR state = 'saved'
    );

ALTER TABLE {{schema}}.purchase_orders
    ADD CONSTRAINT purchase_orders_confirmation_format_check CHECK (
        confirmation_number IS NULL
        OR confirmation_number ~ '^23[0-9]{2}[0-9]{2}[0-9]{4,5}$'
    );

ALTER TABLE {{schema}}.purchase_orders
    ADD CONSTRAINT purchase_orders_confirmation_scope_check CHECK (
        confirmation_customer_code IS NULL
        OR (confirmation_customer_code BETWEEN 1 AND 99
            AND confirmation_year BETWEEN 0 AND 99
            AND confirmation_sequence BETWEEN 1 AND 99999)
    );

CREATE UNIQUE INDEX IF NOT EXISTS purchase_orders_confirmation_number_idx
    ON {{schema}}.purchase_orders (org_id, confirmation_number)
    WHERE confirmation_number IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS purchase_orders_confirmation_cycle_idx
    ON {{schema}}.purchase_orders (
        org_id, confirmation_customer_code, confirmation_year, confirmation_sequence)
    WHERE confirmation_number IS NOT NULL;

CREATE OR REPLACE FUNCTION {{schema}}.purchase_orders_confirmation_immutable()
RETURNS trigger
LANGUAGE plpgsql
AS $confirmation_guard$
BEGIN
    IF OLD.confirmation_number IS NOT NULL AND (
        NEW.confirmation_number IS DISTINCT FROM OLD.confirmation_number
        OR NEW.confirmation_customer_code IS DISTINCT FROM OLD.confirmation_customer_code
        OR NEW.confirmation_year IS DISTINCT FROM OLD.confirmation_year
        OR NEW.confirmation_sequence IS DISTINCT FROM OLD.confirmation_sequence
        OR NEW.confirmation_assigned_at IS DISTINCT FROM OLD.confirmation_assigned_at
        OR NEW.confirmation_assigned_by IS DISTINCT FROM OLD.confirmation_assigned_by
    ) THEN
        RAISE EXCEPTION
            'purchase order % already has confirmation number %; an issued number is immutable',
            OLD.id, OLD.confirmation_number
            USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$confirmation_guard$;

DROP TRIGGER IF EXISTS purchase_orders_confirmation_immutable_trigger
    ON {{schema}}.purchase_orders;
CREATE TRIGGER purchase_orders_confirmation_immutable_trigger
    BEFORE UPDATE ON {{schema}}.purchase_orders
    FOR EACH ROW
    EXECUTE FUNCTION {{schema}}.purchase_orders_confirmation_immutable();
