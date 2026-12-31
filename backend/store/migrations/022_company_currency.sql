ALTER TABLE {{schema}}.company_profile
    ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'IDR';
