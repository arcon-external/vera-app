ALTER TABLE {{schema}}.quotation_revisions
    ADD COLUMN IF NOT EXISTS note TEXT NOT NULL DEFAULT '';

ALTER TABLE {{schema}}.quotation_revisions
    ADD CONSTRAINT quotation_revisions_note_length
    CHECK (char_length(note) <= 1000);
