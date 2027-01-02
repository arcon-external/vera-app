DO $replace_users_role_check$
DECLARE
    constraint_name TEXT;
BEGIN
    FOR constraint_name IN
        SELECT c.conname
        FROM pg_constraint c
        WHERE c.conrelid = '{{schema}}.users'::regclass
          AND c.contype = 'c'
          AND array_length(c.conkey, 1) = 1
          AND c.conkey[1] = (
              SELECT a.attnum
              FROM pg_attribute a
              WHERE a.attrelid = '{{schema}}.users'::regclass
                AND a.attname = 'role'
                AND NOT a.attisdropped
          )
    LOOP
        EXECUTE format(
            'ALTER TABLE {{schema}}.users DROP CONSTRAINT %I',
            constraint_name);
    END LOOP;
END
$replace_users_role_check$;

ALTER TABLE {{schema}}.users
    ADD CONSTRAINT users_role_check CHECK (role IN ('staff', 'supervisor', 'admin'));

DO $ensure_users_id_org_unique$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = '{{schema}}.users'::regclass
          AND conname = 'users_id_org_id_unique'
    ) THEN
        ALTER TABLE {{schema}}.users
            ADD CONSTRAINT users_id_org_id_unique UNIQUE (id, org_id);
    END IF;
END
$ensure_users_id_org_unique$;

CREATE TABLE IF NOT EXISTS {{schema}}.teams (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    org_id UUID NOT NULL REFERENCES {{schema}}.organizations(id) ON DELETE RESTRICT,
    name TEXT NOT NULL CHECK (btrim(name) <> ''),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT teams_id_org_id_unique UNIQUE (id, org_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS teams_org_lower_name_idx
    ON {{schema}}.teams (org_id, LOWER(btrim(name)));

CREATE INDEX IF NOT EXISTS teams_org_id_idx
    ON {{schema}}.teams (org_id);

CREATE TABLE IF NOT EXISTS {{schema}}.team_members (
    org_id UUID NOT NULL REFERENCES {{schema}}.organizations(id) ON DELETE RESTRICT,
    team_id BIGINT NOT NULL,
    user_id BIGINT NOT NULL,
    team_role TEXT NOT NULL CHECK (team_role IN ('member', 'supervisor')),
    assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (team_id, user_id),
    CONSTRAINT team_members_team_org_fk
        FOREIGN KEY (team_id, org_id)
        REFERENCES {{schema}}.teams (id, org_id)
        ON DELETE CASCADE,
    CONSTRAINT team_members_user_org_fk
        FOREIGN KEY (user_id, org_id)
        REFERENCES {{schema}}.users (id, org_id)
        ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS team_members_org_user_idx
    ON {{schema}}.team_members (org_id, user_id);

CREATE INDEX IF NOT EXISTS team_members_org_team_role_idx
    ON {{schema}}.team_members (org_id, team_id, team_role);

ALTER TABLE {{schema}}.teams ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS org_isolation ON {{schema}}.teams;

CREATE POLICY org_isolation ON {{schema}}.teams
    USING (org_id = {{schema}}.current_org_uuid())
    WITH CHECK (org_id = {{schema}}.current_org_uuid());

ALTER TABLE {{schema}}.team_members ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS org_isolation ON {{schema}}.team_members;

CREATE POLICY org_isolation ON {{schema}}.team_members
    USING (org_id = {{schema}}.current_org_uuid())
    WITH CHECK (org_id = {{schema}}.current_org_uuid());
