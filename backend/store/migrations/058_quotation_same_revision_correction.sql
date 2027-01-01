CREATE TABLE IF NOT EXISTS {{schema}}.quotation_superseded_verifications (
    short_id TEXT PRIMARY KEY CHECK (short_id ~ '^[0-9a-f]{16}$'),
    quotation_id BIGINT NOT NULL REFERENCES {{schema}}.quotations(id) ON DELETE CASCADE,
    revision_number SMALLINT NOT NULL CHECK (revision_number >= 0),
    quote_number TEXT NOT NULL,
    recipient_name TEXT NOT NULL,
    recipient_company TEXT NOT NULL,
    recipient_address TEXT NOT NULL,
    subject TEXT NOT NULL,
    incoterm TEXT NOT NULL,
    validity_days SMALLINT NOT NULL CHECK (validity_days > 0),
    payment_term_days SMALLINT NOT NULL CHECK (payment_term_days > 0),
    lead_time_days SMALLINT NOT NULL CHECK (lead_time_days BETWEEN 0 AND 255),
    lead_time_years SMALLINT NOT NULL DEFAULT 0
        CHECK (lead_time_years BETWEEN 0 AND 255),
    lead_time_months SMALLINT NOT NULL DEFAULT 0
        CHECK (lead_time_months BETWEEN 0 AND 255),
    lead_time_weeks SMALLINT NOT NULL DEFAULT 0
        CHECK (lead_time_weeks BETWEEN 0 AND 255),
    discount_percent SMALLINT NOT NULL
        CHECK (discount_percent BETWEEN 0 AND 100),
    currency TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT ''
        CHECK (char_length(note) <= 1000),
    issuer_name TEXT NOT NULL,
    subtotal BIGINT NOT NULL,
    discount_amount BIGINT NOT NULL,
    ppn_amount BIGINT NOT NULL,
    grand_total BIGINT NOT NULL,
    items JSONB NOT NULL CHECK (jsonb_typeof(items) = 'array'),
    signature TEXT NOT NULL CHECK (signature <> ''),
    sig_key_id TEXT NOT NULL CHECK (sig_key_id <> ''),
    canonical_sha256 TEXT NOT NULL
        CHECK (canonical_sha256 ~ '^[0-9a-f]{64}$'),
    issued_at TIMESTAMPTZ NOT NULL,
    superseded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    superseded_by BIGINT NULL REFERENCES {{schema}}.users(id) ON DELETE SET NULL,
    superseded_by_name TEXT NOT NULL DEFAULT '',
    replaced_by_short_id TEXT NOT NULL
        CHECK (replaced_by_short_id ~ '^[0-9a-f]{16}$'),
    reason TEXT NOT NULL DEFAULT '',
    CHECK (replaced_by_short_id <> short_id)
);

CREATE INDEX IF NOT EXISTS quotation_superseded_verifications_quotation_idx
    ON {{schema}}.quotation_superseded_verifications
        (quotation_id, revision_number, superseded_at DESC);
