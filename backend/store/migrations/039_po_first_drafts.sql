
ALTER TABLE {{schema}}.purchase_orders
    ALTER COLUMN customer_id DROP NOT NULL;

ALTER TABLE {{schema}}.purchase_orders
    ALTER COLUMN source_revision DROP NOT NULL;

ALTER TABLE {{schema}}.purchase_orders
    ADD COLUMN IF NOT EXISTS tax_type TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS service_category TEXT NOT NULL DEFAULT '';

ALTER TABLE {{schema}}.purchase_orders
    DISABLE TRIGGER purchase_orders_bump_version_trigger;
UPDATE {{schema}}.purchase_orders po
SET tax_type = r.tax_type,
    service_category = r.service_category
FROM {{schema}}.quotation_revisions r
WHERE r.quotation_id = po.quotation_id
  AND r.revision_number = po.source_revision
  AND po.tax_type = ''
  AND po.service_category = '';
ALTER TABLE {{schema}}.purchase_orders
    ENABLE TRIGGER purchase_orders_bump_version_trigger;

ALTER TABLE {{schema}}.purchase_orders
    DROP CONSTRAINT IF EXISTS purchase_orders_source_shape_check;
ALTER TABLE {{schema}}.purchase_orders
    ADD CONSTRAINT purchase_orders_source_shape_check CHECK (
        (
            quotation_id IS NOT NULL
            AND former_quotation_id IS NULL
            AND former_quotation_uuid IS NULL
            AND former_quote_number IS NULL
            AND former_source_revision IS NULL
        )
        OR
        (
            quotation_id IS NULL
            AND former_quotation_id IS NOT NULL
            AND former_quotation_uuid IS NOT NULL
            AND former_quote_number IS NOT NULL
            AND btrim(former_quote_number) <> ''
            AND former_source_revision IS NOT NULL
        )
        OR
        (
            quotation_id IS NULL
            AND former_quotation_id IS NULL
            AND former_quotation_uuid IS NULL
            AND former_quote_number IS NULL
            AND former_source_revision IS NULL
            AND state = 'draft'
        )
    );

ALTER TABLE {{schema}}.purchase_order_corrections
    ALTER COLUMN quotation_id DROP NOT NULL;
ALTER TABLE {{schema}}.purchase_order_corrections
    ALTER COLUMN source_revision DROP NOT NULL;
ALTER TABLE {{schema}}.purchase_order_corrections
    ALTER COLUMN customer_id DROP NOT NULL;
