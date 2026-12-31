ALTER TABLE {{schema}}.purchase_orders
    ADD COLUMN IF NOT EXISTS business_category TEXT NOT NULL DEFAULT ''
        CHECK (business_category IN ('', 'FM', 'FAB', 'SUPPLY_GEN', 'OTHERS'));

ALTER TABLE {{schema}}.purchase_order_corrections
    ADD COLUMN IF NOT EXISTS business_category TEXT NOT NULL DEFAULT ''
        CHECK (business_category IN ('', 'FM', 'FAB', 'SUPPLY_GEN', 'OTHERS'));
