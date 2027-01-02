CREATE INDEX IF NOT EXISTS approval_requests_org_doc_latest_idx
    ON {{schema}}.approval_requests (org_id, document_type, document_id, submitted_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS approval_requests_org_submitted_idx
    ON {{schema}}.approval_requests (org_id, submitted_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS approval_requests_org_status_submitted_idx
    ON {{schema}}.approval_requests (org_id, status, submitted_at DESC, id DESC);
