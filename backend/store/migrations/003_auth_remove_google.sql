ALTER TABLE {{schema}}.users DROP COLUMN IF EXISTS google_sub;

DO $$
DECLARE
    constraint_name TEXT;
BEGIN
    FOR constraint_name IN
        SELECT conname FROM pg_constraint
        WHERE conrelid = '{{schema}}.users'::regclass AND contype = 'c'
    LOOP
        IF pg_get_constraintdef((SELECT oid FROM pg_constraint WHERE conname = constraint_name AND conrelid = '{{schema}}.users'::regclass)) LIKE '%google_sub%' THEN
            EXECUTE 'ALTER TABLE {{schema}}.users DROP CONSTRAINT "' || REPLACE(constraint_name, '"', '""') || '"';
        END IF;
    END LOOP;
END
$$;

ALTER TABLE {{schema}}.users ALTER COLUMN password_hash SET NOT NULL;
