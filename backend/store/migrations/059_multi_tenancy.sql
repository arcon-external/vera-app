DO $ensure_org$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM {{schema}}.organizations) THEN
        INSERT INTO {{schema}}.organizations (name) VALUES ('PT Arcon Penta Persada');
    END IF;
END
$ensure_org$;

ALTER TABLE {{schema}}.organizations
    ADD COLUMN IF NOT EXISTS legacy_unprefixed_objects BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE {{schema}}.organizations
SET legacy_unprefixed_objects = TRUE
WHERE id = (
        SELECT id FROM {{schema}}.organizations
        ORDER BY created_at ASC, id ASC
        LIMIT 1
    )
  AND NOT EXISTS (
        SELECT 1 FROM {{schema}}.organizations WHERE legacy_unprefixed_objects
    );

DO $add_org_columns$
DECLARE
    arcon UUID;
    table_name TEXT;
    pre_tables TEXT[] := ARRAY[
        'customers', 'customer_addresses', 'quotations', 'quotation_revisions',
        'quotation_revision_items', 'quotation_revision_totals', 'quotation_documents',
        'quotation_revision_sub_items', 'quotation_revision_sub_sub_items',
        'quotation_drafts', 'company_profile', 'company_uom', 'company_labels',
        'users', 'sessions', 'invite_tokens', 'deletion_requests',
        'email_change_requests', 'sequence_counters'
    ];
    derived_tables TEXT[] := ARRAY[
        'purchase_order_items', 'purchase_order_correction_items',
        'purchase_order_source_repairs', 'purchase_order_source_repair_decisions',
        'purchase_order_correction_allocations', 'purchase_order_correction_item_groups',
        'quotation_closure_events', 'quotation_superseded_verifications'
    ];
    all_tables TEXT[];
BEGIN
    SELECT id INTO arcon
    FROM {{schema}}.organizations
    ORDER BY created_at ASC, id ASC
    LIMIT 1;

    FOREACH table_name IN ARRAY pre_tables || derived_tables LOOP
        EXECUTE format('ALTER TABLE {{schema}}.%I ADD COLUMN IF NOT EXISTS org_id UUID', table_name);
    END LOOP;

    ALTER TABLE {{schema}}.auth_audit
        ADD COLUMN IF NOT EXISTS org_id UUID;

    FOREACH table_name IN ARRAY pre_tables LOOP
        EXECUTE format('ALTER TABLE {{schema}}.%I DISABLE TRIGGER USER', table_name);
        EXECUTE format('UPDATE {{schema}}.%I SET org_id = $1 WHERE org_id IS NULL', table_name)
            USING arcon;
        EXECUTE format('ALTER TABLE {{schema}}.%I ENABLE TRIGGER USER', table_name);
        EXECUTE format('ALTER TABLE {{schema}}.%I ALTER COLUMN org_id SET NOT NULL', table_name);
    END LOOP;

    EXECUTE format('ALTER TABLE {{schema}}.auth_audit DISABLE TRIGGER USER');
    UPDATE {{schema}}.auth_audit SET org_id = arcon WHERE org_id IS NULL;
    EXECUTE format('ALTER TABLE {{schema}}.auth_audit ENABLE TRIGGER USER');
    ALTER TABLE {{schema}}.auth_audit ALTER COLUMN org_id SET NOT NULL;

    EXECUTE format('ALTER TABLE {{schema}}.purchase_order_items DISABLE TRIGGER USER');
    UPDATE {{schema}}.purchase_order_items i
    SET org_id = po.org_id
    FROM {{schema}}.purchase_orders po
    WHERE po.id = i.purchase_order_id AND i.org_id IS NULL;
    EXECUTE format('ALTER TABLE {{schema}}.purchase_order_items ENABLE TRIGGER USER');

    EXECUTE format('ALTER TABLE {{schema}}.purchase_order_correction_items DISABLE TRIGGER USER');
    UPDATE {{schema}}.purchase_order_correction_items i
    SET org_id = c.org_id
    FROM {{schema}}.purchase_order_corrections c
    WHERE c.id = i.correction_id AND i.org_id IS NULL;
    EXECUTE format('ALTER TABLE {{schema}}.purchase_order_correction_items ENABLE TRIGGER USER');

    EXECUTE format('ALTER TABLE {{schema}}.purchase_order_source_repairs DISABLE TRIGGER USER');
    UPDATE {{schema}}.purchase_order_source_repairs sr
    SET org_id = c.org_id
    FROM {{schema}}.purchase_order_corrections c
    WHERE c.id = sr.correction_id AND sr.org_id IS NULL;
    EXECUTE format('ALTER TABLE {{schema}}.purchase_order_source_repairs ENABLE TRIGGER USER');

    EXECUTE format('ALTER TABLE {{schema}}.purchase_order_source_repair_decisions DISABLE TRIGGER USER');
    UPDATE {{schema}}.purchase_order_source_repair_decisions d
    SET org_id = c.org_id
    FROM {{schema}}.purchase_order_corrections c
    WHERE c.id = d.correction_id AND d.org_id IS NULL;
    EXECUTE format('ALTER TABLE {{schema}}.purchase_order_source_repair_decisions ENABLE TRIGGER USER');

    EXECUTE format('ALTER TABLE {{schema}}.purchase_order_correction_allocations DISABLE TRIGGER USER');
    UPDATE {{schema}}.purchase_order_correction_allocations a
    SET org_id = c.org_id
    FROM {{schema}}.purchase_order_corrections c
    WHERE c.id = a.correction_id AND a.org_id IS NULL;
    EXECUTE format('ALTER TABLE {{schema}}.purchase_order_correction_allocations ENABLE TRIGGER USER');

    EXECUTE format('ALTER TABLE {{schema}}.purchase_order_correction_item_groups DISABLE TRIGGER USER');
    UPDATE {{schema}}.purchase_order_correction_item_groups g
    SET org_id = c.org_id
    FROM {{schema}}.purchase_order_corrections c
    WHERE c.id = g.correction_id AND g.org_id IS NULL;
    EXECUTE format('ALTER TABLE {{schema}}.purchase_order_correction_item_groups ENABLE TRIGGER USER');

    EXECUTE format('ALTER TABLE {{schema}}.quotation_closure_events DISABLE TRIGGER USER');
    UPDATE {{schema}}.quotation_closure_events e
    SET org_id = q.org_id
    FROM {{schema}}.quotations q
    WHERE q.id = e.quotation_id AND e.org_id IS NULL;
    EXECUTE format('ALTER TABLE {{schema}}.quotation_closure_events ENABLE TRIGGER USER');

    EXECUTE format('ALTER TABLE {{schema}}.quotation_superseded_verifications DISABLE TRIGGER USER');
    UPDATE {{schema}}.quotation_superseded_verifications s
    SET org_id = q.org_id
    FROM {{schema}}.quotations q
    WHERE q.id = s.quotation_id AND s.org_id IS NULL;
    EXECUTE format('ALTER TABLE {{schema}}.quotation_superseded_verifications ENABLE TRIGGER USER');

    FOREACH table_name IN ARRAY derived_tables LOOP
        EXECUTE format('ALTER TABLE {{schema}}.%I ALTER COLUMN org_id SET NOT NULL', table_name);
    END LOOP;

    all_tables := pre_tables || derived_tables || ARRAY['auth_audit'];

    FOREACH table_name IN ARRAY all_tables LOOP
        EXECUTE format('ALTER TABLE {{schema}}.%I ALTER COLUMN org_id DROP DEFAULT', table_name);
        IF NOT EXISTS (
            SELECT 1 FROM pg_constraint
            WHERE conrelid = format('{{schema}}.%I', table_name)::regclass
              AND conname = 'fk_' || table_name || '_org'
        ) THEN
            EXECUTE format(
                'ALTER TABLE {{schema}}.%I ADD CONSTRAINT %I FOREIGN KEY (org_id) REFERENCES {{schema}}.organizations(id)',
                table_name, 'fk_' || table_name || '_org');
        END IF;
        EXECUTE format(
            'CREATE INDEX IF NOT EXISTS %I ON {{schema}}.%I (org_id)',
            'idx_' || table_name || '_org', table_name);
    END LOOP;
END
$add_org_columns$;

ALTER TABLE {{schema}}.customers
    DROP CONSTRAINT IF EXISTS customers_customer_code_key;

ALTER TABLE {{schema}}.customers
    DROP CONSTRAINT IF EXISTS customers_legal_name_key;

CREATE UNIQUE INDEX IF NOT EXISTS customers_org_code_uidx
    ON {{schema}}.customers (org_id, customer_code);

CREATE UNIQUE INDEX IF NOT EXISTS customers_org_legal_name_uidx
    ON {{schema}}.customers (org_id, legal_name);

ALTER TABLE {{schema}}.company_profile
    DROP CONSTRAINT IF EXISTS company_profile_id_check;

DO $company_profile_id$
BEGIN
    IF EXISTS (
        SELECT 1 FROM pg_attribute
        WHERE attrelid = '{{schema}}.company_profile'::regclass
          AND attname = 'id'
          AND NOT attisdropped
          AND atttypid <> 'integer'::regtype
    ) THEN
        ALTER TABLE {{schema}}.company_profile
            ALTER COLUMN id TYPE INTEGER;
    END IF;
    IF EXISTS (
        SELECT 1 FROM pg_attribute
        WHERE attrelid = '{{schema}}.company_profile'::regclass
          AND attname = 'id'
          AND NOT attisdropped
          AND attidentity = ''
    ) THEN
        ALTER TABLE {{schema}}.company_profile
            ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (START WITH 2);
    END IF;
END
$company_profile_id$;

CREATE UNIQUE INDEX IF NOT EXISTS company_profile_org_uidx
    ON {{schema}}.company_profile (org_id);

ALTER TABLE {{schema}}.company_profile
    DROP CONSTRAINT IF EXISTS company_profile_canonical_uom_fkey;

ALTER TABLE {{schema}}.company_uom
    DROP CONSTRAINT IF EXISTS company_uom_value_key;

DO $company_constraints$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = '{{schema}}.company_uom'::regclass
          AND conname = 'company_uom_org_value_uniq'
    ) THEN
        ALTER TABLE {{schema}}.company_uom
            ADD CONSTRAINT company_uom_org_value_uniq UNIQUE (org_id, value);
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = '{{schema}}.company_profile'::regclass
          AND conname = 'company_profile_org_uom_fkey'
    ) THEN
        ALTER TABLE {{schema}}.company_profile
            ADD CONSTRAINT company_profile_org_uom_fkey
            FOREIGN KEY (org_id, canonical_uom)
            REFERENCES {{schema}}.company_uom (org_id, value)
            DEFERRABLE INITIALLY DEFERRED;
    END IF;
END
$company_constraints$;

ALTER TABLE {{schema}}.company_labels
    DROP CONSTRAINT IF EXISTS company_labels_pkey;

CREATE UNIQUE INDEX IF NOT EXISTS company_labels_org_key_uidx
    ON {{schema}}.company_labels (org_id, key);

ALTER TABLE {{schema}}.sequence_counters
    DROP CONSTRAINT IF EXISTS sequence_counters_pkey;

CREATE UNIQUE INDEX IF NOT EXISTS sequence_counters_org_name_uidx
    ON {{schema}}.sequence_counters (org_id, name);

ALTER TABLE {{schema}}.quotations
    DROP CONSTRAINT IF EXISTS quotation_cycle_unique;

CREATE UNIQUE INDEX IF NOT EXISTS quotations_org_cycle_uidx
    ON {{schema}}.quotations (org_id, customer_id, quote_number);

CREATE INDEX IF NOT EXISTS quotation_drafts_org_owner_idx
    ON {{schema}}.quotation_drafts (org_id, user_id, updated_at DESC);
