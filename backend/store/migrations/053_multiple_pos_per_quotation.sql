
DROP INDEX IF EXISTS {{schema}}.purchase_orders_active_quotation_idx;

CREATE INDEX IF NOT EXISTS purchase_orders_source_lookup_idx
    ON {{schema}}.purchase_orders (org_id, quotation_id, source_revision, state)
    WHERE quotation_id IS NOT NULL;
