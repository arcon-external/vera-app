ALTER TABLE {{schema}}.quotations
    ADD COLUMN IF NOT EXISTS uuid UUID NOT NULL DEFAULT gen_random_uuid();

ALTER TABLE {{schema}}.quotations DROP CONSTRAINT IF EXISTS quotations_quote_number_key;

ALTER TABLE {{schema}}.quotations
    ADD CONSTRAINT quotation_cycle_unique UNIQUE (customer_id, quote_number);

DELETE FROM {{schema}}.sequence_counters WHERE name = 'quotation';
