ALTER TABLE {{schema}}.quotation_revisions
    ADD COLUMN IF NOT EXISTS lead_time_years SMALLINT NOT NULL DEFAULT 0
        CHECK (lead_time_years BETWEEN 0 AND 255),
    ADD COLUMN IF NOT EXISTS lead_time_months SMALLINT NOT NULL DEFAULT 0
        CHECK (lead_time_months BETWEEN 0 AND 255),
    ADD COLUMN IF NOT EXISTS lead_time_weeks SMALLINT NOT NULL DEFAULT 0
        CHECK (lead_time_weeks BETWEEN 0 AND 255);

ALTER TABLE {{schema}}.quotation_revisions
    DROP CONSTRAINT IF EXISTS quotation_revisions_lead_time_days_check,
    ADD CONSTRAINT quotation_revisions_lead_time_days_check
        CHECK (lead_time_days BETWEEN 0 AND 255);
