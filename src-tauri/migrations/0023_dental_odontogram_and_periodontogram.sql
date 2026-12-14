-- Dental 3-layer odontogram (uses clinical_dental_finding_view) and 6-point periodontogram (Fase 3, 3A & 3B).
CREATE TABLE clinical_dental_periodontal_chart_view (
    account_id TEXT NOT NULL, user_id TEXT NOT NULL, device_id TEXT NOT NULL,
    entity_id TEXT NOT NULL, patient_id TEXT NOT NULL,
    state TEXT NOT NULL CHECK (json_valid(state) AND json_type(state) = 'object'),
    version INTEGER NOT NULL CHECK (typeof(version) = 'integer' AND version > 0),
    PRIMARY KEY (account_id, user_id, device_id, entity_id)
);
CREATE INDEX clinical_dental_periodontal_chart_patient ON clinical_dental_periodontal_chart_view
    (account_id, user_id, device_id, patient_id, entity_id);

INSERT INTO schema_migrations (version, name) VALUES (23, '0023_dental_odontogram_and_periodontogram');
PRAGMA user_version = 23;
