CREATE INDEX IF NOT EXISTS purchase_orders_report_idx
    ON {{schema}}.purchase_orders (org_id, received_date)
    WHERE state = 'saved';
