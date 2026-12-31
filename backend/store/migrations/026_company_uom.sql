CREATE TABLE {{schema}}.company_uom (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    value TEXT NOT NULL UNIQUE,
    label TEXT NOT NULL,
    sort_order INTEGER NOT NULL
);

INSERT INTO {{schema}}.company_uom (value, label, sort_order) VALUES
    ('Lot', 'Lot', 1),
    ('Pc', 'Pc', 2),
    ('EA', 'EA', 3),
    ('LS', 'LS', 4),
    ('set', 'set', 5),
    ('meter', 'meter', 6),
    ('m2', 'm2', 7),
    ('m3', 'm3', 8),
    ('Hour', 'Hour', 9),
    ('Day', 'Day', 10),
    ('Week', 'Week', 11),
    ('Month', 'Month', 12),
    ('Year', 'Year', 13),
    ('Quarter', 'Quarter', 14)
ON CONFLICT (value) DO NOTHING;

ALTER TABLE {{schema}}.company_profile
    ADD COLUMN IF NOT EXISTS canonical_uom TEXT NOT NULL DEFAULT 'Lot';

ALTER TABLE {{schema}}.company_profile
    ADD CONSTRAINT company_profile_canonical_uom_fkey
    FOREIGN KEY (canonical_uom) REFERENCES {{schema}}.company_uom(value)
    DEFERRABLE INITIALLY DEFERRED;