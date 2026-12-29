-- Encounter closure and immutable addenda (Ola 3 · T12):
-- - clinical_encounter_addendum_view stores accepted addenda keyed by entity_id
-- - scoped strictly by (account_id, user_id, device_id) with patient_id and encounter_id indexes
CREATE TABLE clinical_encounter_addendum_view (
    account_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    device_id TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    patient_id TEXT NOT NULL,
    encounter_id TEXT NOT NULL,
    state TEXT NOT NULL CHECK (json_valid(state) AND json_type(state) = 'object'),
    version INTEGER NOT NULL CHECK (typeof(version) = 'integer' AND version > 0),
    PRIMARY KEY (account_id, user_id, device_id, entity_id)
);
CREATE INDEX clinical_encounter_addendum_patient
    ON clinical_encounter_addendum_view (account_id, user_id, device_id, patient_id, entity_id);
CREATE INDEX clinical_encounter_addendum_encounter
    ON clinical_encounter_addendum_view (account_id, user_id, device_id, encounter_id, entity_id);

INSERT INTO schema_migrations (version, name) VALUES (40, '0040_encounter_closure_addenda');
PRAGMA user_version = 40;
