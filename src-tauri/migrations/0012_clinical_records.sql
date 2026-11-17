CREATE TABLE clinical_profile_view (
    account_id TEXT NOT NULL, user_id TEXT NOT NULL, device_id TEXT NOT NULL,
    entity_id TEXT NOT NULL, patient_id TEXT NOT NULL, section TEXT,
    state TEXT NOT NULL CHECK (json_valid(state) AND json_type(state) = 'object'),
    version INTEGER NOT NULL CHECK (typeof(version) = 'integer' AND version >= 0),
    PRIMARY KEY (account_id, user_id, device_id, entity_id)
);
CREATE TABLE clinical_condition_view (
    account_id TEXT NOT NULL, user_id TEXT NOT NULL, device_id TEXT NOT NULL,
    entity_id TEXT NOT NULL, patient_id TEXT NOT NULL, section TEXT,
    state TEXT NOT NULL CHECK (json_valid(state) AND json_type(state) = 'object'),
    version INTEGER NOT NULL CHECK (typeof(version) = 'integer' AND version > 0),
    PRIMARY KEY (account_id, user_id, device_id, entity_id)
);
CREATE TABLE clinical_section_review_view (
    account_id TEXT NOT NULL, user_id TEXT NOT NULL, device_id TEXT NOT NULL,
    entity_id TEXT NOT NULL, patient_id TEXT NOT NULL, section TEXT NOT NULL
        CHECK (section IN ('conditions','allergies')),
    state TEXT NOT NULL CHECK (json_valid(state) AND json_type(state) = 'object'),
    version INTEGER NOT NULL CHECK (typeof(version) = 'integer' AND version >= 0),
    PRIMARY KEY (account_id, user_id, device_id, patient_id, section)
);
CREATE TABLE clinical_allergy_view (
    account_id TEXT NOT NULL, user_id TEXT NOT NULL, device_id TEXT NOT NULL,
    entity_id TEXT NOT NULL, patient_id TEXT NOT NULL, section TEXT,
    state TEXT NOT NULL CHECK (json_valid(state) AND json_type(state) = 'object'),
    version INTEGER NOT NULL CHECK (typeof(version) = 'integer' AND version > 0),
    PRIMARY KEY (account_id, user_id, device_id, entity_id)
);
CREATE TABLE clinical_encounter_view (
    account_id TEXT NOT NULL, user_id TEXT NOT NULL, device_id TEXT NOT NULL,
    entity_id TEXT NOT NULL, patient_id TEXT NOT NULL, section TEXT,
    state TEXT NOT NULL CHECK (json_valid(state) AND json_type(state) = 'object'),
    version INTEGER NOT NULL CHECK (typeof(version) = 'integer' AND version > 0),
    PRIMARY KEY (account_id, user_id, device_id, entity_id)
);
CREATE TABLE clinical_note_view (
    account_id TEXT NOT NULL, user_id TEXT NOT NULL, device_id TEXT NOT NULL,
    entity_id TEXT NOT NULL, patient_id TEXT NOT NULL, section TEXT,
    state TEXT NOT NULL CHECK (json_valid(state) AND json_type(state) = 'object'),
    version INTEGER NOT NULL CHECK (typeof(version) = 'integer' AND version > 0),
    PRIMARY KEY (account_id, user_id, device_id, entity_id)
);
CREATE TABLE clinical_measurement_view (
    account_id TEXT NOT NULL, user_id TEXT NOT NULL, device_id TEXT NOT NULL,
    entity_id TEXT NOT NULL, patient_id TEXT NOT NULL, section TEXT,
    state TEXT NOT NULL CHECK (json_valid(state) AND json_type(state) = 'object'),
    version INTEGER NOT NULL CHECK (typeof(version) = 'integer' AND version > 0),
    PRIMARY KEY (account_id, user_id, device_id, entity_id)
);
CREATE TABLE clinical_immunization_view (
    account_id TEXT NOT NULL, user_id TEXT NOT NULL, device_id TEXT NOT NULL,
    entity_id TEXT NOT NULL, patient_id TEXT NOT NULL, section TEXT,
    state TEXT NOT NULL CHECK (json_valid(state) AND json_type(state) = 'object'),
    version INTEGER NOT NULL CHECK (typeof(version) = 'integer' AND version > 0),
    PRIMARY KEY (account_id, user_id, device_id, entity_id)
);
CREATE TABLE clinical_antecedent_view (
    account_id TEXT NOT NULL, user_id TEXT NOT NULL, device_id TEXT NOT NULL,
    entity_id TEXT NOT NULL, patient_id TEXT NOT NULL, section TEXT,
    state TEXT NOT NULL CHECK (json_valid(state) AND json_type(state) = 'object'),
    version INTEGER NOT NULL CHECK (typeof(version) = 'integer' AND version > 0),
    PRIMARY KEY (account_id, user_id, device_id, entity_id)
);

CREATE TABLE clinical_local (
    account_id TEXT NOT NULL, user_id TEXT NOT NULL, device_id TEXT NOT NULL,
    operation_id TEXT NOT NULL, entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL, patient_id TEXT NOT NULL,
    action TEXT NOT NULL,
    expected_version INTEGER NOT NULL CHECK (typeof(expected_version) = 'integer' AND expected_version >= 0),
    base_operation_id TEXT,
    depends_on TEXT NOT NULL CHECK (json_valid(depends_on) AND json_type(depends_on) = 'array' AND json_array_length(depends_on) <= 8),
    payload TEXT NOT NULL CHECK (json_valid(payload) AND json_type(payload) = 'object'),
    draft TEXT NOT NULL CHECK (json_valid(draft) AND json_type(draft) = 'object'),
    created_at INTEGER NOT NULL,
    PRIMARY KEY (account_id, user_id, device_id, operation_id)
);
CREATE INDEX clinical_local_entity ON clinical_local
    (account_id, user_id, device_id, entity_type, entity_id, created_at, operation_id);
CREATE INDEX clinical_condition_patient ON clinical_condition_view
    (account_id, user_id, device_id, patient_id, entity_id);
CREATE INDEX clinical_allergy_patient ON clinical_allergy_view
    (account_id, user_id, device_id, patient_id, entity_id);
INSERT INTO schema_migrations (version, name) VALUES (12, '0012_clinical_records');
PRAGMA user_version = 12;
