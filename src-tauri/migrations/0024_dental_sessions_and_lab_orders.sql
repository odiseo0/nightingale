-- Dental session technical notes and external dental lab orders (Fase 3, 3D part 1).
CREATE TABLE clinical_dental_session_note_view (
    account_id TEXT NOT NULL, user_id TEXT NOT NULL, device_id TEXT NOT NULL,
    entity_id TEXT NOT NULL, patient_id TEXT NOT NULL,
    state TEXT NOT NULL CHECK (json_valid(state) AND json_type(state) = 'object'),
    version INTEGER NOT NULL CHECK (typeof(version) = 'integer' AND version > 0),
    PRIMARY KEY (account_id, user_id, device_id, entity_id)
);
CREATE INDEX clinical_dental_session_note_patient ON clinical_dental_session_note_view
    (account_id, user_id, device_id, patient_id, entity_id);

CREATE TABLE clinical_dental_lab_order_view (
    account_id TEXT NOT NULL, user_id TEXT NOT NULL, device_id TEXT NOT NULL,
    entity_id TEXT NOT NULL, patient_id TEXT NOT NULL,
    state TEXT NOT NULL CHECK (json_valid(state) AND json_type(state) = 'object'),
    version INTEGER NOT NULL CHECK (typeof(version) = 'integer' AND version > 0),
    PRIMARY KEY (account_id, user_id, device_id, entity_id)
);
CREATE INDEX clinical_dental_lab_order_patient ON clinical_dental_lab_order_view
    (account_id, user_id, device_id, patient_id, entity_id);

INSERT INTO schema_migrations (version, name) VALUES (24, '0024_dental_sessions_and_lab_orders');
PRAGMA user_version = 24;
