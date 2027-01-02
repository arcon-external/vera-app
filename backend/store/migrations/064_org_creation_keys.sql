CREATE TABLE IF NOT EXISTS {{schema}}.org_creation_keys (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    key_hash TEXT NOT NULL UNIQUE,
    key_prefix TEXT NOT NULL,
    label TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL,
    redeemed_at TIMESTAMPTZ NULL,
    redeemed_org_id UUID NULL REFERENCES {{schema}}.organizations(id) ON DELETE SET NULL,
    revoked_at TIMESTAMPTZ NULL
);

CREATE INDEX IF NOT EXISTS org_creation_keys_active_idx
    ON {{schema}}.org_creation_keys (expires_at)
    WHERE redeemed_at IS NULL AND revoked_at IS NULL;
