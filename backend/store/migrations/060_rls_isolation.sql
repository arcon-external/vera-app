DROP FUNCTION IF EXISTS {{schema}}.delete_stale_sessions(TIMESTAMPTZ);
DROP FUNCTION IF EXISTS {{schema}}.total_user_count();
DROP FUNCTION IF EXISTS {{schema}}.foreign_linked_po_count(BIGINT, UUID);

CREATE OR REPLACE FUNCTION {{schema}}.current_org_uuid()
RETURNS UUID
LANGUAGE sql
STABLE
AS $$
    SELECT NULLIF(current_setting('app.org_id', true), '')::uuid
$$;

DO $rls$
DECLARE
    tenant_tables TEXT[] := ARRAY[
        'customers', 'customer_addresses', 'quotations', 'quotation_revisions',
        'quotation_revision_items', 'quotation_revision_totals', 'quotation_documents',
        'quotation_revision_sub_items', 'quotation_revision_sub_sub_items',
        'quotation_drafts', 'company_profile', 'company_uom', 'company_labels',
        'users', 'sessions', 'invite_tokens', 'deletion_requests',
        'email_change_requests', 'sequence_counters', 'auth_audit',
        'purchase_order_items', 'purchase_order_correction_items',
        'purchase_order_source_repairs', 'purchase_order_source_repair_decisions',
        'purchase_order_correction_allocations', 'purchase_order_correction_item_groups',
        'quotation_closure_events', 'quotation_superseded_verifications',
        'purchase_orders', 'purchase_order_allocations', 'purchase_order_corrections',
        'purchase_order_documents', 'purchase_order_extractions',
        'purchase_order_item_groups', 'purchase_order_line_aliases',
        'purchase_order_reconciliation_items', 'purchase_order_reconciliation_sessions',
        'deletion_audits', 'deletion_challenges'
    ];
    shared_tables TEXT[] := ARRAY[
        'organizations', 'tax_rates', 'signing_keys', 'schema_migrations'
    ];
    unexpected TEXT;
    table_name TEXT;
BEGIN
    SELECT string_agg(tablename, ', ' ORDER BY tablename)
    INTO unexpected
    FROM pg_tables
    WHERE schemaname = replace('{{schema}}', '"', '')
      AND tablename <> ALL (tenant_tables || shared_tables);

    IF unexpected IS NOT NULL THEN
        RAISE EXCEPTION 'unclassified table(s) in schema {{schema}}: %', unexpected;
    END IF;

    FOREACH table_name IN ARRAY tenant_tables LOOP
        IF EXISTS (
            SELECT 1
            FROM pg_tables
            WHERE schemaname = replace('{{schema}}', '"', '')
              AND tablename = table_name
        ) THEN
            EXECUTE format(
                'ALTER TABLE {{schema}}.%I ENABLE ROW LEVEL SECURITY',
                table_name);
            EXECUTE format(
                'DROP POLICY IF EXISTS org_isolation ON {{schema}}.%I',
                table_name);
            EXECUTE format(
                'CREATE POLICY org_isolation ON {{schema}}.%I USING (org_id = {{schema}}.current_org_uuid()) WITH CHECK (org_id = {{schema}}.current_org_uuid())',
                table_name);
        END IF;
    END LOOP;
END
$rls$;

CREATE OR REPLACE FUNCTION {{schema}}.org_id_for_login_email(p_email TEXT)
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = {{schema}}, pg_temp
AS $$
    SELECT org_id
    FROM {{schema}}.users
    WHERE LOWER(email) = LOWER(p_email)
    LIMIT 1
$$;

REVOKE ALL ON FUNCTION {{schema}}.org_id_for_login_email(TEXT) FROM PUBLIC;

CREATE OR REPLACE FUNCTION {{schema}}.org_id_for_session_token(p_token_hash TEXT)
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = {{schema}}, pg_temp
AS $$
    SELECT org_id
    FROM {{schema}}.sessions
    WHERE token_hash = p_token_hash
    LIMIT 1
$$;

REVOKE ALL ON FUNCTION {{schema}}.org_id_for_session_token(TEXT) FROM PUBLIC;

CREATE OR REPLACE FUNCTION {{schema}}.org_id_for_invite_token(p_token_hash TEXT)
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = {{schema}}, pg_temp
AS $$
    SELECT org_id
    FROM {{schema}}.invite_tokens
    WHERE token_hash = p_token_hash
    LIMIT 1
$$;

REVOKE ALL ON FUNCTION {{schema}}.org_id_for_invite_token(TEXT) FROM PUBLIC;

CREATE OR REPLACE FUNCTION {{schema}}.org_id_for_verification_short_id(p_short_id TEXT)
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = {{schema}}, pg_temp
AS $$
    SELECT org_id
    FROM (
        SELECT q.org_id AS org_id
        FROM {{schema}}.quotation_revisions r
        JOIN {{schema}}.quotations q ON q.id = r.quotation_id
        WHERE r.short_id = LOWER(btrim(p_short_id))
        UNION ALL
        SELECT q.org_id AS org_id
        FROM {{schema}}.quotation_superseded_verifications s
        JOIN {{schema}}.quotations q ON q.id = s.quotation_id
        WHERE s.short_id = LOWER(btrim(p_short_id))
    ) matches
    LIMIT 1
$$;

REVOKE ALL ON FUNCTION {{schema}}.org_id_for_verification_short_id(TEXT) FROM PUBLIC;

CREATE OR REPLACE FUNCTION {{schema}}.foreign_linked_po_count(p_quotation_id BIGINT)
RETURNS BIGINT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = {{schema}}, pg_temp
AS $$
    SELECT COUNT(*)
    FROM {{schema}}.purchase_orders po
    JOIN {{schema}}.quotations q
      ON q.id = po.quotation_id
     AND q.org_id = {{schema}}.current_org_uuid()
    WHERE po.quotation_id = p_quotation_id
      AND po.org_id <> {{schema}}.current_org_uuid()
$$;

REVOKE ALL ON FUNCTION {{schema}}.foreign_linked_po_count(BIGINT) FROM PUBLIC;
