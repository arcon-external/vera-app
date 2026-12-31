CREATE TABLE IF NOT EXISTS {{schema}}.organizations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL CHECK (name <> ''),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    suspended_at TIMESTAMPTZ NULL
);

INSERT INTO {{schema}}.organizations (name)
SELECT COALESCE(NULLIF(TRIM(p.legal_name), ''), 'PT Arcon Penta Persada')
FROM {{schema}}.company_profile AS p
WHERE p.id = 1
  AND NOT EXISTS (SELECT 1 FROM {{schema}}.organizations)
UNION ALL
SELECT 'PT Arcon Penta Persada'
WHERE NOT EXISTS (SELECT 1 FROM {{schema}}.organizations)
  AND NOT EXISTS (SELECT 1 FROM {{schema}}.company_profile WHERE id = 1);
