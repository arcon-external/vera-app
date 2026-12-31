ALTER TABLE {{schema}}.quotation_revisions
    ADD COLUMN IF NOT EXISTS short_id TEXT;

ALTER TABLE {{schema}}.quotation_revisions
    ADD COLUMN IF NOT EXISTS signature TEXT NOT NULL DEFAULT '';

ALTER TABLE {{schema}}.quotation_revisions
    ADD COLUMN IF NOT EXISTS sig_key_id TEXT NOT NULL DEFAULT '';

ALTER TABLE {{schema}}.quotation_revisions
    ADD COLUMN IF NOT EXISTS canonical_sha256 TEXT NOT NULL DEFAULT '';

ALTER TABLE {{schema}}.quotation_revisions
    ADD COLUMN IF NOT EXISTS issuer_name TEXT NOT NULL DEFAULT '';

UPDATE {{schema}}.quotation_revisions r
SET short_id = LOWER(LEFT(REPLACE(q.uuid::text, '-', ''), 14))
    || LPAD(TO_HEX(r.revision_number::INTEGER), 2, '0')
FROM {{schema}}.quotations q
WHERE r.quotation_id = q.id AND r.short_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS quotation_revisions_short_id_idx
    ON {{schema}}.quotation_revisions (short_id);

CREATE TABLE IF NOT EXISTS {{schema}}.signing_keys (
    key_id TEXT PRIMARY KEY,
    public_key TEXT NOT NULL,
    active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    retired_at TIMESTAMPTZ
);
