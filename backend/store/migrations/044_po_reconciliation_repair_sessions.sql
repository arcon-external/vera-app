
ALTER TABLE {{schema}}.purchase_order_reconciliation_sessions
    ADD COLUMN IF NOT EXISTS repair_correction_id BIGINT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS purchase_order_reconciliation_repair_idx
    ON {{schema}}.purchase_order_reconciliation_sessions (repair_correction_id)
    WHERE repair_correction_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS purchase_order_corrections_identity_idx
    ON {{schema}}.purchase_order_corrections (id, org_id, purchase_order_id);

ALTER TABLE {{schema}}.purchase_order_source_repairs
    ADD COLUMN IF NOT EXISTS reconciliation_seed_xid xid8 NULL;

ALTER TABLE {{schema}}.purchase_order_source_repairs
    ALTER COLUMN reconciliation_seed_xid SET DEFAULT pg_current_xact_id();

ALTER TABLE {{schema}}.purchase_order_reconciliation_sessions
    DROP CONSTRAINT IF EXISTS purchase_order_reconciliation_repair_correction_fk;
ALTER TABLE {{schema}}.purchase_order_reconciliation_sessions
    ADD CONSTRAINT purchase_order_reconciliation_repair_correction_fk
    FOREIGN KEY (repair_correction_id, org_id, purchase_order_id)
    REFERENCES {{schema}}.purchase_order_corrections (id, org_id, purchase_order_id)
    DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE {{schema}}.purchase_order_reconciliation_sessions
    DROP CONSTRAINT IF EXISTS purchase_order_reconciliation_repair_audit_fk;
ALTER TABLE {{schema}}.purchase_order_reconciliation_sessions
    ADD CONSTRAINT purchase_order_reconciliation_repair_audit_fk
    FOREIGN KEY (repair_correction_id)
    REFERENCES {{schema}}.purchase_order_source_repairs (correction_id)
    DEFERRABLE INITIALLY DEFERRED;

CREATE OR REPLACE FUNCTION {{schema}}.purchase_order_reconciliation_repair_seed_ok(
    p_po_id BIGINT,
    p_org_id UUID,
    p_correction_id BIGINT,
    p_quotation_id BIGINT,
    p_revision SMALLINT,
    p_revision_id BIGINT,
    p_po_version BIGINT,
    p_actor_id BIGINT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
AS $reconciliation_repair_seed$
DECLARE
    ok BOOLEAN;
BEGIN
    
    IF p_correction_id IS NULL OR p_actor_id IS NULL OR p_revision_id IS NULL THEN
        RETURN FALSE;
    END IF;

    SELECT EXISTS (
        SELECT 1
        FROM {{schema}}.purchase_orders po
        JOIN {{schema}}.purchase_order_corrections c
          ON c.id = p_correction_id
         AND c.org_id = p_org_id
         AND c.purchase_order_id = p_po_id
        JOIN {{schema}}.purchase_order_source_repairs sr
          ON sr.correction_id = c.id
        JOIN {{schema}}.users u
          ON u.id = p_actor_id
        WHERE po.id = p_po_id
          AND po.org_id = p_org_id
          AND po.state = 'saved'
          AND c.kind = 'source_repair'
          AND c.reason IS NOT NULL AND btrim(c.reason) <> ''
          AND c.actor = p_actor_id
          AND u.role = 'admin' AND u.is_active
          
          
          AND c.resulting_version = p_po_version
          AND po.version = p_po_version
          
          
          AND sr.new_quotation_id = p_quotation_id
          AND sr.new_source_revision = p_revision
          AND po.quotation_id = p_quotation_id
          AND po.source_revision = p_revision
          AND EXISTS (
              SELECT 1 FROM {{schema}}.quotation_revisions r
              WHERE r.id = p_revision_id
                AND r.quotation_id = p_quotation_id
                AND r.revision_number = p_revision
          )
          
          
          
          AND sr.reconciliation_seed_xid IS NOT NULL
          AND sr.reconciliation_seed_xid = pg_current_xact_id()
    ) INTO ok;

    IF NOT COALESCE(ok, FALSE) THEN
        RETURN FALSE;
    END IF;
    RETURN TRUE;
END;
$reconciliation_repair_seed$;

CREATE OR REPLACE FUNCTION {{schema}}.purchase_order_reconciliation_session_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $reconciliation_guard$
DECLARE
    po_state TEXT;
    parent_saved BOOLEAN;
BEGIN
    IF TG_OP = 'INSERT' THEN
        
        
        IF NOT EXISTS (
            SELECT 1 FROM {{schema}}.quotation_revisions
            WHERE quotation_id = NEW.source_quotation_id
              AND revision_number = NEW.source_revision
        ) THEN
            RAISE EXCEPTION
                'source revision %/% does not exist', NEW.source_quotation_id, NEW.source_revision
                USING ERRCODE = '23514';
        END IF;
        
        
        SELECT state = 'saved' INTO parent_saved
        FROM {{schema}}.purchase_orders WHERE id = NEW.purchase_order_id;
        IF NEW.readonly OR COALESCE(parent_saved, FALSE) THEN
            IF NOT {{schema}}.purchase_order_reconciliation_repair_seed_ok(
                NEW.purchase_order_id, NEW.org_id, NEW.repair_correction_id,
                NEW.source_quotation_id, NEW.source_revision, NEW.source_revision_id,
                NEW.po_version, NEW.created_by) THEN
                RAISE EXCEPTION
                    'purchase order % is saved; reconciliation session % may only be installed by the source repair that produced version %',
                    NEW.purchase_order_id, NEW.id, NEW.po_version
                    USING ERRCODE = '23514';
            END IF;
            IF NOT NEW.active OR NOT NEW.readonly THEN
                RAISE EXCEPTION
                    'a repair session must be installed active and read-only'
                    USING ERRCODE = '23514';
            END IF;
        END IF;
        RETURN NEW;
    END IF;
    IF TG_OP = 'UPDATE'
       AND (NEW.source_quotation_id IS DISTINCT FROM OLD.source_quotation_id
            OR NEW.source_revision IS DISTINCT FROM OLD.source_revision)
       AND NOT EXISTS (
           SELECT 1 FROM {{schema}}.quotation_revisions
           WHERE quotation_id = NEW.source_quotation_id
             AND revision_number = NEW.source_revision
       ) THEN
        RAISE EXCEPTION
            'source revision %/% does not exist', NEW.source_quotation_id, NEW.source_revision
            USING ERRCODE = '23514';
    END IF;
    
    
    IF TG_OP = 'UPDATE'
       AND NEW.repair_correction_id IS DISTINCT FROM OLD.repair_correction_id THEN
        RAISE EXCEPTION
            'purchase order reconciliation session % is immutable; its repair link cannot be changed',
            OLD.id
            USING ERRCODE = '23514';
    END IF;
    IF TG_OP = 'DELETE' THEN
        
        
        SELECT state INTO po_state FROM {{schema}}.purchase_orders WHERE id = OLD.purchase_order_id;
        IF NOT FOUND THEN
            RETURN OLD;
        END IF;
        IF OLD.readonly THEN
            RAISE EXCEPTION
                'purchase order reconciliation session % is read-only; it cannot be deleted',
                OLD.id
                USING ERRCODE = '23514';
        END IF;
        IF po_state = 'saved' THEN
            RAISE EXCEPTION
                'purchase order % is saved; its reconciliation session % cannot be deleted',
                OLD.purchase_order_id, OLD.id
                USING ERRCODE = '23514';
        END IF;
        RETURN OLD;
    END IF;
    IF OLD.readonly THEN
        
        
        
        
        IF NEW.source_revision_id IS DISTINCT FROM OLD.source_revision_id
           AND NEW.source_revision_id IS NOT NULL THEN
            RAISE EXCEPTION
                'purchase order reconciliation session % is read-only; its source revision may only be cleared',
                OLD.id
                USING ERRCODE = '23514';
        END IF;
        IF NEW.org_id IS NOT DISTINCT FROM OLD.org_id
           AND NEW.purchase_order_id IS NOT DISTINCT FROM OLD.purchase_order_id
           AND NEW.source_quotation_id IS NOT DISTINCT FROM OLD.source_quotation_id
           AND NEW.source_revision IS NOT DISTINCT FROM OLD.source_revision
           AND NEW.generation IS NOT DISTINCT FROM OLD.generation
           AND NEW.readonly IS NOT DISTINCT FROM OLD.readonly
           AND NEW.po_version IS NOT DISTINCT FROM OLD.po_version
           AND NEW.line_identities IS NOT DISTINCT FROM OLD.line_identities
           AND NEW.created_by IS NOT DISTINCT FROM OLD.created_by
           AND NEW.created_at IS NOT DISTINCT FROM OLD.created_at
           AND (
                (OLD.source_revision_id IS NOT NULL
                 AND NEW.source_revision_id IS NULL
                 AND NEW.active IS NOT DISTINCT FROM OLD.active)
                OR (NEW.source_revision_id IS NOT DISTINCT FROM OLD.source_revision_id
                    AND OLD.active AND NOT NEW.active)
           ) THEN
            NEW.updated_at := NOW();
            RETURN NEW;
        END IF;
        RAISE EXCEPTION
            'purchase order reconciliation session % is read-only; record a new session instead',
            OLD.id
            USING ERRCODE = '23514';
    END IF;
    SELECT state INTO po_state FROM {{schema}}.purchase_orders WHERE id = OLD.purchase_order_id;
    IF FOUND AND po_state = 'saved' THEN
        
        
        IF NEW.source_revision_id IS DISTINCT FROM OLD.source_revision_id
           AND NEW.source_revision_id IS NOT NULL THEN
            RAISE EXCEPTION
                'purchase order % is saved; its reconciliation session % may only clear its source revision',
                OLD.purchase_order_id, OLD.id
                USING ERRCODE = '23514';
        END IF;
        IF NEW.org_id IS NOT DISTINCT FROM OLD.org_id
           AND NEW.purchase_order_id IS NOT DISTINCT FROM OLD.purchase_order_id
           AND NEW.source_quotation_id IS NOT DISTINCT FROM OLD.source_quotation_id
           AND NEW.source_revision IS NOT DISTINCT FROM OLD.source_revision
           AND NEW.generation IS NOT DISTINCT FROM OLD.generation
           AND NEW.readonly IS NOT DISTINCT FROM OLD.readonly
           AND NEW.po_version IS NOT DISTINCT FROM OLD.po_version
           AND NEW.line_identities IS NOT DISTINCT FROM OLD.line_identities
           AND NEW.created_by IS NOT DISTINCT FROM OLD.created_by
           AND NEW.created_at IS NOT DISTINCT FROM OLD.created_at
           AND (
                (OLD.source_revision_id IS NOT NULL
                 AND NEW.source_revision_id IS NULL
                 AND NEW.active IS NOT DISTINCT FROM OLD.active)
                OR (NEW.source_revision_id IS NOT DISTINCT FROM OLD.source_revision_id
                    AND OLD.active AND NOT NEW.active)
           ) THEN
            NEW.updated_at := NOW();
            RETURN NEW;
        END IF;
        RAISE EXCEPTION
            'purchase order % is saved; its reconciliation session % is immutable',
            OLD.purchase_order_id, OLD.id
            USING ERRCODE = '23514';
    END IF;
    NEW.updated_at := NOW();
    RETURN NEW;
END;
$reconciliation_guard$;

DROP TRIGGER IF EXISTS purchase_order_reconciliation_sessions_guard_trigger
    ON {{schema}}.purchase_order_reconciliation_sessions;
CREATE TRIGGER purchase_order_reconciliation_sessions_guard_trigger
    BEFORE INSERT OR UPDATE OR DELETE ON {{schema}}.purchase_order_reconciliation_sessions
    FOR EACH ROW
    EXECUTE FUNCTION {{schema}}.purchase_order_reconciliation_session_guard();

CREATE OR REPLACE FUNCTION {{schema}}.purchase_order_reconciliation_value_object_ok(
    p_value JSONB
)
RETURNS BOOLEAN
LANGUAGE plpgsql
AS $reconciliation_value_object$
BEGIN
    IF jsonb_typeof(p_value) IS DISTINCT FROM 'object' THEN
        RETURN FALSE;
    END IF;
    IF (SELECT count(*) FROM jsonb_object_keys(p_value)) = 2
       AND p_value ? 'Enabled' AND p_value ? 'Percent' THEN
        RETURN jsonb_typeof(p_value->'Enabled') = 'boolean'
           AND jsonb_typeof(p_value->'Percent') = 'number'
           AND (p_value->>'Percent') ~ '^[0-9]{1,3}$'
           AND (p_value->>'Percent')::numeric <= 100;
    END IF;
    IF (SELECT count(*) FROM jsonb_object_keys(p_value)) = 3
       AND p_value ? 'TaxZone' AND p_value ? 'TaxType' AND p_value ? 'ServiceCategory' THEN
        RETURN jsonb_typeof(p_value->'TaxZone') = 'string'
           AND jsonb_typeof(p_value->'TaxType') = 'string'
           AND jsonb_typeof(p_value->'ServiceCategory') = 'string';
    END IF;
    RETURN FALSE;
END;
$reconciliation_value_object$;

CREATE OR REPLACE FUNCTION {{schema}}.purchase_order_reconciliation_item_shape_ok(
    p_key TEXT,
    p_field TEXT,
    p_kind TEXT,
    p_line_key TEXT,
    p_source_ref TEXT,
    p_po_value JSONB,
    p_source_value JSONB,
    p_status TEXT,
    p_resolution TEXT,
    p_actor_id BIGINT,
    p_history JSONB
)
RETURNS BOOLEAN
LANGUAGE plpgsql
AS $reconciliation_item_shape$
DECLARE
    suffix TEXT;
    percent NUMERIC;
BEGIN
    
    
    
    IF p_status IS DISTINCT FROM 'resolved' OR p_resolution IS NULL OR p_actor_id IS NULL OR p_actor_id < 1 THEN
        RETURN FALSE;
    END IF;

    IF jsonb_typeof(p_history) IS DISTINCT FROM 'array' OR jsonb_array_length(p_history) = 0 THEN
        RETURN FALSE;
    END IF;
    IF EXISTS (
        SELECT 1
        FROM jsonb_array_elements(p_history) AS event
        WHERE jsonb_typeof(event) IS DISTINCT FROM 'object'
           OR (SELECT count(*) FROM jsonb_object_keys(event)) <> 8
           OR NOT (event ? 'Kind' AND event ? 'SourceLineRef' AND event ? 'POValue'
                   AND event ? 'SourceValue' AND event ? 'Status'
                   AND event ? 'Resolution' AND event ? 'ActorID' AND event ? 'At')
           
           OR (event->>'Kind') IS NULL
           OR (event->>'Kind') NOT IN (
                'difference', 'missing_line', 'extra_line', 'duplicate_match', 'tax_basis')
           OR jsonb_typeof(event->'SourceLineRef') NOT IN ('string', 'null')
           OR jsonb_typeof(event->'SourceLineRef') IS NULL
           
           OR (event->>'Status') IS NULL
           OR (event->>'Status') NOT IN ('resolved', 'unresolved')
           OR jsonb_typeof(event->'Resolution') IS NULL
           OR (jsonb_typeof(event->'Resolution') = 'string'
               AND (event->>'Resolution') NOT IN (
                    'kept_po', 'used_quotation', 'values_now_match',
                    'acknowledged_missing', 'acknowledged_extra',
                    'match_corrected', 'line_removed'))
           OR jsonb_typeof(event->'Resolution') NOT IN ('string', 'null')
           
           OR jsonb_typeof(event->'ActorID') IS DISTINCT FROM 'number'
           OR (event->>'ActorID') !~ '^[0-9]+$'
           OR (event->>'ActorID')::numeric <= 0
           OR jsonb_typeof(event->'At') IS DISTINCT FROM 'string'
           OR (event->>'At') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]+)?(Z|[+-][0-9]{2}:[0-9]{2})$'
           
           OR jsonb_typeof(event->'POValue') IS NULL
           OR jsonb_typeof(event->'POValue') NOT IN ('string', 'number', 'boolean', 'null', 'object')
           OR jsonb_typeof(event->'SourceValue') IS NULL
           OR jsonb_typeof(event->'SourceValue') NOT IN ('string', 'number', 'boolean', 'null', 'object')
           OR (jsonb_typeof(event->'POValue') = 'object'
               AND NOT {{schema}}.purchase_order_reconciliation_value_object_ok(event->'POValue'))
           OR (jsonb_typeof(event->'SourceValue') = 'object'
               AND NOT {{schema}}.purchase_order_reconciliation_value_object_ok(event->'SourceValue'))
    ) THEN
        RETURN FALSE;
    END IF;

    IF p_field IN ('header:paymentTerms', 'header:incoterms') THEN
        IF p_key IS DISTINCT FROM p_field
           OR p_line_key IS NOT NULL OR p_source_ref IS NOT NULL
           OR p_kind IS DISTINCT FROM 'difference' THEN
            RETURN FALSE;
        END IF;
        IF jsonb_typeof(p_po_value) IS DISTINCT FROM 'string'
           OR jsonb_typeof(p_source_value) IS DISTINCT FROM 'string' THEN
            RETURN FALSE;
        END IF;
        RETURN p_resolution IN ('kept_po', 'used_quotation', 'values_now_match');
    END IF;

    IF p_field = 'header:discountPercent' THEN
        IF p_key IS DISTINCT FROM p_field
           OR p_line_key IS NOT NULL OR p_source_ref IS NOT NULL
           OR p_kind IS DISTINCT FROM 'difference' THEN
            RETURN FALSE;
        END IF;
        IF jsonb_typeof(p_po_value) IS DISTINCT FROM 'number'
           OR jsonb_typeof(p_source_value) IS DISTINCT FROM 'number' THEN
            RETURN FALSE;
        END IF;
        IF (p_po_value #>> '{}') !~ '^[0-9]{1,3}$' OR (p_source_value #>> '{}') !~ '^[0-9]{1,3}$' THEN
            RETURN FALSE;
        END IF;
        IF (p_po_value #>> '{}')::numeric > 100 OR (p_source_value #>> '{}')::numeric > 100 THEN
            RETURN FALSE;
        END IF;
        RETURN p_resolution IN ('kept_po', 'used_quotation', 'values_now_match');
    END IF;

    IF p_field IN ('line:description', 'line:uom', 'line:quantity', 'line:unitPrice', 'line:discount') THEN
        IF p_line_key IS NULL OR p_source_ref IS NULL OR p_kind IS DISTINCT FROM 'difference' THEN
            RETURN FALSE;
        END IF;
        suffix := split_part(p_field, ':', 2);
        IF p_key IS DISTINCT FROM 'line:' || p_line_key || ':' || suffix THEN
            RETURN FALSE;
        END IF;
        IF NOT (p_line_key ~ '^id:[0-9]+$' OR p_line_key LIKE 'client:%') THEN
            RETURN FALSE;
        END IF;
        IF p_resolution NOT IN ('kept_po', 'used_quotation', 'values_now_match', 'line_removed') THEN
            RETURN FALSE;
        END IF;
        IF p_field IN ('line:description', 'line:uom') THEN
            
            
            RETURN (jsonb_typeof(p_po_value) = 'string'
                    AND jsonb_typeof(p_source_value) = 'string') IS TRUE;
        END IF;
        IF p_field IN ('line:quantity', 'line:unitPrice') THEN
            IF jsonb_typeof(p_po_value) IS DISTINCT FROM 'number'
               OR jsonb_typeof(p_source_value) IS DISTINCT FROM 'number' THEN
                RETURN FALSE;
            END IF;
            IF (p_po_value #>> '{}') !~ '^-?[0-9]+$' OR (p_source_value #>> '{}') !~ '^-?[0-9]+$' THEN
                RETURN FALSE;
            END IF;
            IF p_field = 'line:quantity'
               AND ((p_po_value #>> '{}')::numeric <= 0 OR (p_source_value #>> '{}')::numeric <= 0) THEN
                RETURN FALSE;
            END IF;
            IF p_field = 'line:unitPrice'
               AND ((p_po_value #>> '{}')::numeric < 0 OR (p_source_value #>> '{}')::numeric < 0) THEN
                RETURN FALSE;
            END IF;
            RETURN TRUE;
        END IF;
        
        
        
        IF jsonb_typeof(p_po_value) IS DISTINCT FROM 'object'
           OR jsonb_typeof(p_source_value) IS DISTINCT FROM 'object' THEN
            RETURN FALSE;
        END IF;
        IF (SELECT count(*) FROM jsonb_object_keys(p_po_value)) <> 2
           OR (SELECT count(*) FROM jsonb_object_keys(p_source_value)) <> 2 THEN
            RETURN FALSE;
        END IF;
        IF NOT (p_po_value ? 'Enabled' AND p_po_value ? 'Percent'
                AND p_source_value ? 'Enabled' AND p_source_value ? 'Percent') THEN
            RETURN FALSE;
        END IF;
        IF jsonb_typeof(p_po_value->'Enabled') IS DISTINCT FROM 'boolean'
           OR jsonb_typeof(p_source_value->'Enabled') IS DISTINCT FROM 'boolean' THEN
            RETURN FALSE;
        END IF;
        IF jsonb_typeof(p_po_value->'Percent') IS DISTINCT FROM 'number'
           OR jsonb_typeof(p_source_value->'Percent') IS DISTINCT FROM 'number' THEN
            RETURN FALSE;
        END IF;
        IF (p_po_value->>'Percent') !~ '^[0-9]{1,3}$'
           OR (p_source_value->>'Percent') !~ '^[0-9]{1,3}$' THEN
            RETURN FALSE;
        END IF;
        percent := (p_po_value->>'Percent')::numeric;
        IF percent > 100 OR (p_source_value->>'Percent')::numeric > 100 THEN
            RETURN FALSE;
        END IF;
        RETURN TRUE;
    END IF;

    IF p_field = 'line:match' THEN
        IF p_line_key IS NULL THEN
            RETURN FALSE;
        END IF;
        IF p_key IS DISTINCT FROM 'line:' || p_line_key || ':match' THEN
            RETURN FALSE;
        END IF;
        IF jsonb_typeof(p_source_value) IS DISTINCT FROM 'null' THEN
            RETURN FALSE;
        END IF;
        IF p_kind = 'extra_line' THEN
            IF p_source_ref IS NOT NULL THEN
                RETURN FALSE;
            END IF;
            IF jsonb_typeof(p_po_value) NOT IN ('string', 'null')
               OR jsonb_typeof(p_po_value) IS NULL THEN
                RETURN FALSE;
            END IF;
        ELSIF p_kind = 'duplicate_match' THEN
            IF p_source_ref IS NULL OR p_source_ref !~ '^[0-9]+(\.[0-9]+)?$' THEN
                RETURN FALSE;
            END IF;
            IF jsonb_typeof(p_po_value) IS DISTINCT FROM 'string'
               OR (p_po_value #>> '{}') IS DISTINCT FROM p_source_ref THEN
                RETURN FALSE;
            END IF;
        ELSE
            RETURN FALSE;
        END IF;
        IF jsonb_typeof(p_po_value) = 'string'
           AND (p_po_value #>> '{}') !~ '^[0-9]+(\.[0-9]+)?$' THEN
            RETURN FALSE;
        END IF;
        RETURN TRUE;
    END IF;

    IF p_field = 'source:match' THEN
        IF p_line_key IS NOT NULL OR p_source_ref IS NULL OR p_kind IS DISTINCT FROM 'missing_line' THEN
            RETURN FALSE;
        END IF;
        IF p_key IS DISTINCT FROM 'source:' || p_source_ref || ':match' THEN
            RETURN FALSE;
        END IF;
        IF jsonb_typeof(p_po_value) IS DISTINCT FROM 'null'
           OR jsonb_typeof(p_source_value) IS DISTINCT FROM 'string' THEN
            RETURN FALSE;
        END IF;
        IF (p_source_value #>> '{}') IS DISTINCT FROM p_source_ref THEN
            RETURN FALSE;
        END IF;
        RETURN p_source_ref ~ '^[0-9]+(\.[0-9]+)?$';
    END IF;

    IF p_field = 'link:taxBasis' THEN
        IF p_key IS DISTINCT FROM 'link:taxBasis' OR p_line_key IS NOT NULL
           OR p_source_ref IS NOT NULL OR p_kind IS DISTINCT FROM 'tax_basis' THEN
            RETURN FALSE;
        END IF;
        IF p_resolution NOT IN ('kept_po', 'used_quotation') THEN
            RETURN FALSE;
        END IF;
        IF jsonb_typeof(p_po_value) IS DISTINCT FROM 'object'
           OR jsonb_typeof(p_source_value) IS DISTINCT FROM 'object' THEN
            RETURN FALSE;
        END IF;
        IF (SELECT count(*) FROM jsonb_object_keys(p_po_value)) <> 3
           OR (SELECT count(*) FROM jsonb_object_keys(p_source_value)) <> 3 THEN
            RETURN FALSE;
        END IF;
        IF NOT (p_po_value ? 'TaxZone' AND p_po_value ? 'TaxType' AND p_po_value ? 'ServiceCategory'
                AND p_source_value ? 'TaxZone' AND p_source_value ? 'TaxType'
                AND p_source_value ? 'ServiceCategory') THEN
            RETURN FALSE;
        END IF;
        RETURN (jsonb_typeof(p_po_value->'TaxZone') = 'string'
                AND jsonb_typeof(p_po_value->'TaxType') = 'string'
                AND jsonb_typeof(p_po_value->'ServiceCategory') = 'string'
                AND jsonb_typeof(p_source_value->'TaxZone') = 'string'
                AND jsonb_typeof(p_source_value->'TaxType') = 'string'
                AND jsonb_typeof(p_source_value->'ServiceCategory') = 'string') IS TRUE;
    END IF;

    RETURN FALSE;
END;
$reconciliation_item_shape$;

CREATE OR REPLACE FUNCTION {{schema}}.purchase_order_reconciliation_item_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $reconciliation_item_guard$
DECLARE
    session_readonly BOOLEAN;
    session_active BOOLEAN;
    session_found BOOLEAN;
    session_created_by BIGINT;
    session_repair_id BIGINT;
    session_quotation_id BIGINT;
    session_revision SMALLINT;
    session_revision_id BIGINT;
    session_po_version BIGINT;
    po_state TEXT;
    po_found BOOLEAN;
    seed_ok BOOLEAN;
BEGIN
    IF TG_OP = 'INSERT' THEN
        SELECT s.readonly, s.active, s.created_by, s.repair_correction_id,
               s.source_quotation_id, s.source_revision, s.source_revision_id,
               s.po_version
          INTO session_readonly, session_active, session_created_by, session_repair_id,
               session_quotation_id, session_revision, session_revision_id,
               session_po_version
        FROM {{schema}}.purchase_order_reconciliation_sessions s
        WHERE s.id = NEW.session_id AND s.org_id = NEW.org_id;
        session_found := FOUND;
        SELECT state INTO po_state FROM {{schema}}.purchase_orders WHERE id = NEW.purchase_order_id;
        po_found := FOUND;
        IF (session_found AND session_readonly) OR (po_found AND po_state = 'saved') THEN
            seed_ok := FALSE;
            IF session_found THEN
                seed_ok := {{schema}}.purchase_order_reconciliation_repair_seed_ok(
                    NEW.purchase_order_id, NEW.org_id, session_repair_id,
                    session_quotation_id, session_revision, session_revision_id,
                    session_po_version, session_created_by);
            END IF;
            IF NOT COALESCE(seed_ok, FALSE) THEN
                IF session_found AND session_readonly THEN
                    RAISE EXCEPTION
                        'purchase order reconciliation session % is read-only; it cannot gain items',
                        NEW.session_id
                        USING ERRCODE = '23514';
                END IF;
                RAISE EXCEPTION
                    'purchase order % is saved; its reconciliation session cannot gain items',
                    NEW.purchase_order_id
                    USING ERRCODE = '23514';
            END IF;
            
            IF NEW.actor_id IS DISTINCT FROM session_created_by THEN
                RAISE EXCEPTION
                    'a repair session may only be seeded by the actor who performed the repair'
                    USING ERRCODE = '23514';
            END IF;
            
            
            IF NOT COALESCE(session_active, FALSE) THEN
                RAISE EXCEPTION
                    'a repair session must be active while it is being seeded'
                    USING ERRCODE = '23514';
            END IF;
            
            IF NOT {{schema}}.purchase_order_reconciliation_item_shape_ok(
                NEW.key, NEW.field, NEW.kind, NEW.line_key, NEW.source_line_ref,
                NEW.po_value, NEW.source_value, NEW.status, NEW.resolution,
                NEW.actor_id, NEW.history) THEN
                RAISE EXCEPTION
                    'reconciliation item % is not a canonical terminal item', NEW.key
                    USING ERRCODE = '23514';
            END IF;
        END IF;
        RETURN NEW;
    END IF;
    IF TG_OP = 'DELETE' THEN
        SELECT s.readonly INTO session_readonly
        FROM {{schema}}.purchase_order_reconciliation_sessions s WHERE s.id = OLD.session_id;
        session_found := FOUND;
        SELECT state INTO po_state FROM {{schema}}.purchase_orders WHERE id = OLD.purchase_order_id;
        po_found := FOUND;
        
        
        IF NOT po_found THEN
            RETURN OLD;
        END IF;
        IF session_found AND session_readonly THEN
            RAISE EXCEPTION
                'purchase order reconciliation item % is read-only; it cannot be deleted',
                OLD.id
                USING ERRCODE = '23514';
        END IF;
        IF po_state = 'saved' THEN
            RAISE EXCEPTION
                'purchase order % is saved; its reconciliation item % cannot be deleted',
                OLD.purchase_order_id, OLD.id
                USING ERRCODE = '23514';
        END IF;
        RETURN OLD;
    END IF;
    
    
    SELECT s.readonly INTO session_readonly
    FROM {{schema}}.purchase_order_reconciliation_sessions s WHERE s.id = NEW.session_id;
    IF FOUND AND session_readonly THEN
        RAISE EXCEPTION
            'purchase order reconciliation session % is read-only; it cannot gain items',
            NEW.session_id
            USING ERRCODE = '23514';
    END IF;
    SELECT state INTO po_state FROM {{schema}}.purchase_orders WHERE id = NEW.purchase_order_id;
    IF FOUND AND po_state = 'saved' THEN
        RAISE EXCEPTION
            'purchase order % is saved; its reconciliation session cannot gain items',
            NEW.purchase_order_id
            USING ERRCODE = '23514';
    END IF;
    SELECT s.readonly INTO session_readonly
    FROM {{schema}}.purchase_order_reconciliation_sessions s WHERE s.id = OLD.session_id;
    IF FOUND AND session_readonly THEN
        RAISE EXCEPTION
            'purchase order reconciliation item % is read-only; record a new decision instead',
            OLD.id
            USING ERRCODE = '23514';
    END IF;
    SELECT state INTO po_state FROM {{schema}}.purchase_orders WHERE id = OLD.purchase_order_id;
    IF FOUND AND po_state = 'saved' THEN
        RAISE EXCEPTION
            'purchase order % is saved; its reconciliation item % is immutable',
            OLD.purchase_order_id, OLD.id
            USING ERRCODE = '23514';
    END IF;
    NEW.updated_at := NOW();
    RETURN NEW;
END;
$reconciliation_item_guard$;

DROP TRIGGER IF EXISTS purchase_order_reconciliation_items_guard_trigger
    ON {{schema}}.purchase_order_reconciliation_items;
CREATE TRIGGER purchase_order_reconciliation_items_guard_trigger
    BEFORE INSERT OR UPDATE OR DELETE ON {{schema}}.purchase_order_reconciliation_items
    FOR EACH ROW
    EXECUTE FUNCTION {{schema}}.purchase_order_reconciliation_item_guard();
