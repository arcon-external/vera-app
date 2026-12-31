ALTER TABLE {{schema}}.company_profile
    ADD COLUMN IF NOT EXISTS logo_bytes BYTEA;

ALTER TABLE {{schema}}.company_profile
    ADD COLUMN IF NOT EXISTS logo_mime TEXT NOT NULL DEFAULT '';
