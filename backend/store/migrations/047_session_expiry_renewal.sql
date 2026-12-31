ALTER TABLE {{schema}}.sessions
    ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS absolute_expires_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS remembered BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE {{schema}}.sessions
SET absolute_expires_at = expires_at
WHERE absolute_expires_at IS NULL;

UPDATE {{schema}}.sessions
SET last_seen_at = created_at
WHERE last_seen_at IS NULL;

UPDATE {{schema}}.sessions
SET remembered = TRUE
WHERE remembered = FALSE
  AND expires_at - created_at > INTERVAL '1 day';

ALTER TABLE {{schema}}.sessions
    ALTER COLUMN last_seen_at SET NOT NULL,
    ALTER COLUMN absolute_expires_at SET NOT NULL;
