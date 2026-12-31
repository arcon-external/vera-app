
ALTER TABLE {{schema}}.purchase_orders
    ADD COLUMN IF NOT EXISTS discount_percent SMALLINT NOT NULL DEFAULT 0
        CHECK (discount_percent BETWEEN 0 AND 100),
    ADD COLUMN IF NOT EXISTS subtotal_minor BIGINT NOT NULL DEFAULT 0
        CHECK (subtotal_minor >= 0),
    ADD COLUMN IF NOT EXISTS discount_minor BIGINT NOT NULL DEFAULT 0
        CHECK (discount_minor >= 0),
    ADD COLUMN IF NOT EXISTS ppn_bps SMALLINT NOT NULL DEFAULT 0
        CHECK (ppn_bps BETWEEN 0 AND 10000),
    ADD COLUMN IF NOT EXISTS ppn_minor BIGINT NOT NULL DEFAULT 0
        CHECK (ppn_minor >= 0),
    ADD COLUMN IF NOT EXISTS adjustment_minor BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS adjustment_reason TEXT NOT NULL DEFAULT ''
        CHECK (char_length(adjustment_reason) <= 200),
    ADD COLUMN IF NOT EXISTS grand_total_minor BIGINT NOT NULL DEFAULT 0
        CHECK (grand_total_minor >= 0),
    ADD COLUMN IF NOT EXISTS printed_subtotal_minor BIGINT NOT NULL DEFAULT 0
        CHECK (printed_subtotal_minor >= 0),
    ADD COLUMN IF NOT EXISTS printed_discount_minor BIGINT NOT NULL DEFAULT 0
        CHECK (printed_discount_minor >= 0),
    ADD COLUMN IF NOT EXISTS printed_ppn_minor BIGINT NOT NULL DEFAULT 0
        CHECK (printed_ppn_minor >= 0),
    ADD COLUMN IF NOT EXISTS printed_grand_total_minor BIGINT NOT NULL DEFAULT 0
        CHECK (printed_grand_total_minor >= 0);

ALTER TABLE {{schema}}.purchase_order_items
    ADD COLUMN IF NOT EXISTS discount_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS discount_percent SMALLINT NOT NULL DEFAULT 0
        CHECK (discount_percent BETWEEN 0 AND 100),
    ADD COLUMN IF NOT EXISTS gross_minor BIGINT NOT NULL DEFAULT 0
        CHECK (gross_minor >= 0),
    ADD COLUMN IF NOT EXISTS discount_minor BIGINT NOT NULL DEFAULT 0
        CHECK (discount_minor >= 0),
    ADD COLUMN IF NOT EXISTS net_minor BIGINT NOT NULL DEFAULT 0
        CHECK (net_minor >= 0);

ALTER TABLE {{schema}}.purchase_order_items
    ADD CONSTRAINT purchase_order_items_net_formula_check
        CHECK (net_minor = gross_minor - discount_minor),
    ADD CONSTRAINT purchase_order_items_discount_bound_check
        CHECK (discount_minor <= gross_minor);

ALTER TABLE {{schema}}.purchase_orders
    ADD CONSTRAINT purchase_orders_exact_range_check CHECK (
        subtotal_minor BETWEEN 0 AND 9007199254740991
        AND discount_minor BETWEEN 0 AND 9007199254740991
        AND ppn_minor BETWEEN 0 AND 9007199254740991
        AND adjustment_minor BETWEEN -9007199254740991 AND 9007199254740991
        AND grand_total_minor BETWEEN 0 AND 9007199254740991
        AND printed_subtotal_minor BETWEEN 0 AND 9007199254740991
        AND printed_discount_minor BETWEEN 0 AND 9007199254740991
        AND printed_ppn_minor BETWEEN 0 AND 9007199254740991
        AND printed_grand_total_minor BETWEEN 0 AND 9007199254740991
    );

ALTER TABLE {{schema}}.purchase_order_items
    ADD CONSTRAINT purchase_order_items_exact_range_check CHECK (
        quantity_scaled BETWEEN 1 AND 9007199254740991
        AND unit_price_minor BETWEEN 0 AND 9007199254740991
        AND gross_minor BETWEEN 0 AND 9007199254740991
        AND discount_minor BETWEEN 0 AND 9007199254740991
        AND net_minor BETWEEN 0 AND 9007199254740991
    );

DO $backfill_guard$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM {{schema}}.purchase_orders po
        LEFT JOIN {{schema}}.quotation_revisions r
          ON r.quotation_id = po.quotation_id
         AND r.revision_number = po.source_revision
        LEFT JOIN {{schema}}.quotation_revision_totals t
          ON t.revision_id = r.id
        WHERE r.id IS NULL OR t.revision_id IS NULL
    ) THEN
        RAISE EXCEPTION
            'migration 031 cannot backfill printed totals: a purchase order has no source revision totals';
    END IF;
END
$backfill_guard$;

UPDATE {{schema}}.purchase_order_items
SET gross_minor = round(quantity_scaled::numeric * unit_price_minor / 10000)::bigint,
    discount_minor = 0,
    net_minor = round(quantity_scaled::numeric * unit_price_minor / 10000)::bigint;

UPDATE {{schema}}.purchase_orders po
SET subtotal_minor = COALESCE(lines.subtotal, 0),
    discount_minor = 0,
    adjustment_minor = 0,
    adjustment_reason = ''
FROM (
    SELECT purchase_order_id, SUM(net_minor::numeric) AS subtotal
    FROM {{schema}}.purchase_order_items
    GROUP BY purchase_order_id
) AS lines
WHERE lines.purchase_order_id = po.id;

UPDATE {{schema}}.purchase_orders po
SET ppn_bps = CASE
        WHEN po.tax_zone <> 'NonFTZ' THEN 0
        WHEN r.tax_type = 'Goods' THEN 1100
        WHEN COALESCE(r.tax_type, '') = '' AND po.tax_category = 'SupplyOnly' THEN 1100
        ELSE 0
    END
FROM {{schema}}.quotation_revisions r
WHERE r.quotation_id = po.quotation_id AND r.revision_number = po.source_revision;

UPDATE {{schema}}.purchase_orders po
SET subtotal_minor = 0
WHERE NOT EXISTS (
    SELECT 1 FROM {{schema}}.purchase_order_items i
    WHERE i.purchase_order_id = po.id
);

UPDATE {{schema}}.purchase_orders po
SET ppn_minor = trunc(po.subtotal_minor::numeric * po.ppn_bps / 10000)::bigint,
    printed_subtotal_minor = t.marginalized_subtotal,
    printed_discount_minor = t.marginalized_discount,
    printed_ppn_minor = t.ppn_amount,
    printed_grand_total_minor = t.customer_grand_total
FROM {{schema}}.quotation_revisions r
JOIN {{schema}}.quotation_revision_totals t ON t.revision_id = r.id
WHERE r.quotation_id = po.quotation_id AND r.revision_number = po.source_revision;

UPDATE {{schema}}.purchase_orders
SET grand_total_minor = subtotal_minor - discount_minor + ppn_minor + adjustment_minor;

ALTER TABLE {{schema}}.purchase_orders
    ADD CONSTRAINT purchase_orders_discount_bound_check
        CHECK (discount_minor <= subtotal_minor),
    ADD CONSTRAINT purchase_orders_grand_formula_check
        CHECK (grand_total_minor = subtotal_minor - discount_minor + ppn_minor + adjustment_minor),
    ADD CONSTRAINT purchase_orders_adjustment_explained_check
        CHECK (
            adjustment_minor = 0
            OR adjustment_reason !~ '^[\t\n\v\f\r \u0085\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000]*$'
        );
