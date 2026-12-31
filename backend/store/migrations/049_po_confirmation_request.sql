ALTER TABLE {{schema}}.purchase_orders
    ADD COLUMN IF NOT EXISTS confirmation_requested BOOLEAN NOT NULL DEFAULT FALSE;
