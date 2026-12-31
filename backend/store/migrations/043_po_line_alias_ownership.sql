
CREATE TABLE IF NOT EXISTS {{schema}}.purchase_order_line_aliases (
    org_id UUID NOT NULL,
    purchase_order_id BIGINT NOT NULL,
    client_key TEXT NOT NULL
        CHECK (char_length(client_key) BETWEEN 8 AND 120
               AND client_key LIKE 'client:%'),
    owner_line_id BIGINT NULL
        CHECK (owner_line_id IS NULL OR owner_line_id > 0),
    PRIMARY KEY (purchase_order_id, client_key),
    FOREIGN KEY (purchase_order_id, org_id)
        REFERENCES {{schema}}.purchase_orders (id, org_id)
        ON DELETE CASCADE
);

DO $alias_backfill$
DECLARE
    sess RECORD;
    elem JSONB;
    alias_key TEXT;
    id_elem JSONB;
    id_numeric NUMERIC;
    owner_count INTEGER;
    conflict RECORD;
BEGIN
    LOCK TABLE {{schema}}.purchase_orders,
               {{schema}}.purchase_order_items,
               {{schema}}.purchase_order_reconciliation_sessions
        IN SHARE ROW EXCLUSIVE MODE;

    CREATE TEMPORARY TABLE alias_evidence (
        org_id UUID NOT NULL,
        purchase_order_id BIGINT NOT NULL,
        client_key TEXT NOT NULL,
        owner_line_id BIGINT NULL
    ) ON COMMIT DROP;

    
    INSERT INTO alias_evidence (org_id, purchase_order_id, client_key, owner_line_id)
    SELECT po.org_id, i.purchase_order_id, i.client_key, i.id
    FROM {{schema}}.purchase_order_items i
    JOIN {{schema}}.purchase_orders po ON po.id = i.purchase_order_id
    WHERE i.client_key IS NOT NULL;

    
    
    
    
    FOR sess IN
        SELECT s.purchase_order_id AS po_id, po.org_id AS org_id,
               s.line_identities AS identities
        FROM {{schema}}.purchase_order_reconciliation_sessions s
        JOIN {{schema}}.purchase_orders po ON po.id = s.purchase_order_id
    LOOP
        FOR elem IN
            SELECT * FROM jsonb_array_elements(sess.identities)
        LOOP
            alias_key := elem->>'Key';
            IF alias_key IS NULL OR alias_key NOT LIKE 'client:%' THEN
                CONTINUE;
            END IF;
            IF char_length(alias_key) NOT BETWEEN 8 AND 120 THEN
                RAISE EXCEPTION
                    'purchase order % has malformed retained alias (not recoverable as ownership): %',
                    sess.po_id, left(alias_key, 120)
                    USING ERRCODE = '23514';
            END IF;
            id_elem := elem->'ID';
            IF id_elem IS NULL OR id_elem = 'null'::jsonb THEN
                INSERT INTO alias_evidence (org_id, purchase_order_id, client_key, owner_line_id)
                VALUES (sess.org_id, sess.po_id, alias_key, NULL);
            ELSIF jsonb_typeof(id_elem) = 'number' THEN
                BEGIN
                    id_numeric := (id_elem)::text::numeric;
                EXCEPTION WHEN OTHERS THEN
                    RAISE EXCEPTION
                        'purchase order % has malformed retained alias owner for % (not recoverable as ownership)',
                        sess.po_id, left(alias_key, 120)
                        USING ERRCODE = '23514';
                END;
                IF trunc(id_numeric) <> id_numeric OR id_numeric < 1 OR id_numeric > 9223372036854775807 THEN
                    RAISE EXCEPTION
                        'purchase order % has malformed retained alias owner for % (not recoverable as ownership)',
                        sess.po_id, left(alias_key, 120)
                        USING ERRCODE = '23514';
                END IF;
                INSERT INTO alias_evidence (org_id, purchase_order_id, client_key, owner_line_id)
                VALUES (sess.org_id, sess.po_id, alias_key, id_numeric::bigint);
            ELSE
                RAISE EXCEPTION
                    'purchase order % has malformed retained alias owner for % (not recoverable as ownership)',
                    sess.po_id, left(alias_key, 120)
                    USING ERRCODE = '23514';
            END IF;
        END LOOP;
    END LOOP;

    
    
    FOR conflict IN
        SELECT e.purchase_order_id AS po_id, e.client_key AS alias_key,
               e.owner_line_id AS owner_id
        FROM alias_evidence e
        WHERE e.owner_line_id IS NOT NULL
          AND EXISTS (
              SELECT 1 FROM {{schema}}.purchase_order_items i
              WHERE i.id = e.owner_line_id AND i.purchase_order_id <> e.purchase_order_id
          )
    LOOP
        RAISE EXCEPTION
            'purchase order % claims alias % owned by row % of another purchase order (not recoverable as ownership)',
            conflict.po_id, left(conflict.alias_key, 120), conflict.owner_id
            USING ERRCODE = '23514';
    END LOOP;

    
    
    
    FOR conflict IN
        SELECT purchase_order_id AS po_id, client_key AS alias_key,
               array_agg(DISTINCT owner_line_id) AS owners
        FROM alias_evidence
        WHERE owner_line_id IS NOT NULL
        GROUP BY purchase_order_id, client_key
        HAVING COUNT(DISTINCT owner_line_id) > 1
    LOOP
        RAISE EXCEPTION
            'purchase order % has competing owners % for alias % (resolve with evidence, not automatic cleanup)',
            conflict.po_id, conflict.owners, left(conflict.alias_key, 120)
            USING ERRCODE = '23514';
    END LOOP;

    INSERT INTO {{schema}}.purchase_order_line_aliases
        (org_id, purchase_order_id, client_key, owner_line_id)
    SELECT DISTINCT e.org_id, e.purchase_order_id, e.client_key, e.owner_line_id
    FROM alias_evidence e
    WHERE e.owner_line_id IS NOT NULL;

    INSERT INTO {{schema}}.purchase_order_line_aliases
        (org_id, purchase_order_id, client_key, owner_line_id)
    SELECT DISTINCT e.org_id, e.purchase_order_id, e.client_key, NULL::bigint
    FROM alias_evidence e
    WHERE e.owner_line_id IS NULL
      AND NOT EXISTS (
          SELECT 1 FROM {{schema}}.purchase_order_line_aliases c
          WHERE c.purchase_order_id = e.purchase_order_id
            AND c.client_key = e.client_key
      );
END
$alias_backfill$;

CREATE OR REPLACE FUNCTION {{schema}}.purchase_order_line_alias_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $alias_guard$
DECLARE
    parent_exists BOOLEAN;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        RAISE EXCEPTION
            'purchase order line alias ownership is append-only'
            USING ERRCODE = '23514';
    END IF;
    SELECT EXISTS (
        SELECT 1 FROM {{schema}}.purchase_orders WHERE id = OLD.purchase_order_id
    ) INTO parent_exists;
    IF parent_exists THEN
        RAISE EXCEPTION
            'purchase order line alias % of purchase order % is retained and cannot be deleted',
            left(OLD.client_key, 120), OLD.purchase_order_id
            USING ERRCODE = '23514';
    END IF;
    RETURN OLD;
END;
$alias_guard$;

DROP TRIGGER IF EXISTS purchase_order_line_alias_guard_trigger
    ON {{schema}}.purchase_order_line_aliases;
CREATE TRIGGER purchase_order_line_alias_guard_trigger
    BEFORE UPDATE OR DELETE ON {{schema}}.purchase_order_line_aliases
    FOR EACH ROW
    EXECUTE FUNCTION {{schema}}.purchase_order_line_alias_guard();
