-- Pediatric 4-sphere neurodevelopment evaluations and scored screenings (Fase 2, 2C).
CREATE TABLE clinical_pediatric_development_view (
    account_id TEXT NOT NULL, user_id TEXT NOT NULL, device_id TEXT NOT NULL,
    entity_id TEXT NOT NULL, patient_id TEXT NOT NULL,
    state TEXT NOT NULL CHECK (json_valid(state) AND json_type(state) = 'object'),
    version INTEGER NOT NULL CHECK (typeof(version) = 'integer' AND version > 0),
    PRIMARY KEY (account_id, user_id, device_id, entity_id)
);
CREATE INDEX clinical_pediatric_development_patient ON clinical_pediatric_development_view
    (account_id, user_id, device_id, patient_id, entity_id);

CREATE TABLE clinical_pediatric_screening_view (
    account_id TEXT NOT NULL, user_id TEXT NOT NULL, device_id TEXT NOT NULL,
    entity_id TEXT NOT NULL, patient_id TEXT NOT NULL,
    state TEXT NOT NULL CHECK (json_valid(state) AND json_type(state) = 'object'),
    version INTEGER NOT NULL CHECK (typeof(version) = 'integer' AND version > 0),
    PRIMARY KEY (account_id, user_id, device_id, entity_id)
);
CREATE INDEX clinical_pediatric_screening_patient ON clinical_pediatric_screening_view
    (account_id, user_id, device_id, patient_id, entity_id);

INSERT INTO schema_migrations (version, name) VALUES (21, '0021_pediatric_development_and_screenings');
PRAGMA user_version = 21;
