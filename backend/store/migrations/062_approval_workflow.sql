ALTER TABLE {{schema}}.company_profile
    ADD COLUMN IF NOT EXISTS approval_required BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS {{schema}}.approval_requests (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    org_id UUID NOT NULL REFERENCES {{schema}}.organizations(id) ON DELETE RESTRICT,
    team_id BIGINT NULL,
    document_type TEXT NOT NULL CHECK (document_type IN ('quotation_draft', 'purchase_order')),
    document_id BIGINT NOT NULL,
    document_label TEXT NOT NULL DEFAULT '',
    content_hash TEXT NOT NULL CHECK (btrim(content_hash) <> ''),
    submitted_by BIGINT NOT NULL,
    submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'rejected', 'stale')),
    decided_at TIMESTAMPTZ NULL,
    decided_by BIGINT NULL,
    decision_feedback TEXT NOT NULL DEFAULT '',
    CONSTRAINT approval_requests_id_org_unique UNIQUE (id, org_id),
    CONSTRAINT approval_requests_team_org_fk
        FOREIGN KEY (team_id, org_id)
        REFERENCES {{schema}}.teams (id, org_id)
        ON DELETE SET NULL (team_id),
    CONSTRAINT approval_requests_submitter_org_fk
        FOREIGN KEY (submitted_by, org_id)
        REFERENCES {{schema}}.users (id, org_id)
        ON DELETE CASCADE,
    CONSTRAINT approval_requests_decider_org_fk
        FOREIGN KEY (decided_by, org_id)
        REFERENCES {{schema}}.users (id, org_id)
        ON DELETE SET NULL (decided_by)
);

CREATE INDEX IF NOT EXISTS approval_requests_org_doc_idx
    ON {{schema}}.approval_requests (org_id, document_type, document_id, id DESC);

CREATE INDEX IF NOT EXISTS approval_requests_org_status_team_idx
    ON {{schema}}.approval_requests (org_id, status, team_id, submitted_at DESC);

CREATE INDEX IF NOT EXISTS approval_requests_org_submitter_idx
    ON {{schema}}.approval_requests (org_id, submitted_by, submitted_at DESC);

CREATE TABLE IF NOT EXISTS {{schema}}.approval_reviews (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    org_id UUID NOT NULL REFERENCES {{schema}}.organizations(id) ON DELETE RESTRICT,
    request_id BIGINT NOT NULL,
    reviewer_id BIGINT NOT NULL,
    decision TEXT NOT NULL CHECK (decision IN ('approved', 'rejected')),
    feedback TEXT NOT NULL DEFAULT '',
    reviewed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT approval_reviews_request_org_fk
        FOREIGN KEY (request_id, org_id)
        REFERENCES {{schema}}.approval_requests (id, org_id)
        ON DELETE CASCADE,
    CONSTRAINT approval_reviews_reviewer_org_fk
        FOREIGN KEY (reviewer_id, org_id)
        REFERENCES {{schema}}.users (id, org_id)
        ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS approval_reviews_org_request_idx
    ON {{schema}}.approval_reviews (org_id, request_id, reviewed_at DESC);

ALTER TABLE {{schema}}.approval_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS org_isolation ON {{schema}}.approval_requests;

CREATE POLICY org_isolation ON {{schema}}.approval_requests
    USING (org_id = {{schema}}.current_org_uuid())
    WITH CHECK (org_id = {{schema}}.current_org_uuid());

ALTER TABLE {{schema}}.approval_reviews ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS org_isolation ON {{schema}}.approval_reviews;

CREATE POLICY org_isolation ON {{schema}}.approval_reviews
    USING (org_id = {{schema}}.current_org_uuid())
    WITH CHECK (org_id = {{schema}}.current_org_uuid());
