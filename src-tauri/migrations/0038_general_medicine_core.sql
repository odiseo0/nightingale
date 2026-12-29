-- General Medicine Core Wave 1 (T01/T02):
-- - encounter_diagnoses and general_physical_exams accepted views
-- - professional_view CD-O02 credential columns
-- - clinical_document_accepted/local CHECK constraints expanded for REP, CST, REF

CREATE TABLE clinical_encounter_diagnosis_view (
    account_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    device_id TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    patient_id TEXT NOT NULL,
    state TEXT NOT NULL CHECK (json_valid(state) AND json_type(state) = 'object'),
    version INTEGER NOT NULL CHECK (typeof(version) = 'integer' AND version > 0),
    PRIMARY KEY (account_id, user_id, device_id, entity_id)
);
CREATE INDEX clinical_encounter_diagnosis_patient
    ON clinical_encounter_diagnosis_view (account_id, user_id, device_id, patient_id, entity_id);

CREATE TABLE clinical_general_physical_exam_view (
    account_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    device_id TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    patient_id TEXT NOT NULL,
    state TEXT NOT NULL CHECK (json_valid(state) AND json_type(state) = 'object'),
    version INTEGER NOT NULL CHECK (typeof(version) = 'integer' AND version > 0),
    PRIMARY KEY (account_id, user_id, device_id, entity_id)
);
CREATE INDEX clinical_general_physical_exam_patient
    ON clinical_general_physical_exam_view (account_id, user_id, device_id, patient_id, entity_id);

ALTER TABLE professional_view ADD COLUMN license_mpps TEXT;
ALTER TABLE professional_view ADD COLUMN medical_board_number TEXT;
ALTER TABLE professional_view ADD COLUMN specialty_title TEXT;
ALTER TABLE professional_view ADD COLUMN professional_subtitle TEXT;

CREATE TABLE clinical_document_accepted_v38 (
    account_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    device_id TEXT NOT NULL,
    document_id TEXT NOT NULL,
    patient_id TEXT NOT NULL,
    appointment_id TEXT,
    document_type TEXT NOT NULL CHECK (document_type IN (
        'prescription',
        'diagnostic_order',
        'parent_guidance',
        'informed_consent',
        'vaccination_certificate',
        'medical_leave',
        'medical_certificate',
        'specialist_referral'
    )),
    status TEXT NOT NULL CHECK (status IN ('draft', 'issued', 'superseded', 'voided')),
    state TEXT NOT NULL CHECK (json_valid(state) AND json_type(state) = 'object'),
    version INTEGER NOT NULL CHECK (typeof(version) = 'integer' AND version > 0),
    PRIMARY KEY (account_id, user_id, device_id, document_id)
);
INSERT INTO clinical_document_accepted_v38
    SELECT account_id, user_id, device_id, document_id, patient_id, appointment_id, document_type, status, state, version
    FROM clinical_document_accepted;
DROP TABLE clinical_document_accepted;
ALTER TABLE clinical_document_accepted_v38 RENAME TO clinical_document_accepted;
CREATE INDEX clinical_document_accepted_patient
    ON clinical_document_accepted (account_id, user_id, device_id, patient_id, document_id);
CREATE INDEX clinical_document_accepted_appointment
    ON clinical_document_accepted (account_id, user_id, device_id, appointment_id)
    WHERE appointment_id IS NOT NULL;

CREATE TABLE clinical_document_local_v38 (
    account_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    device_id TEXT NOT NULL,
    operation_id TEXT NOT NULL,
    document_id TEXT NOT NULL,
    patient_id TEXT NOT NULL,
    appointment_id TEXT,
    document_type TEXT NOT NULL CHECK (document_type IN (
        'prescription',
        'diagnostic_order',
        'parent_guidance',
        'informed_consent',
        'vaccination_certificate',
        'medical_leave',
        'medical_certificate',
        'specialist_referral'
    )),
    action TEXT NOT NULL CHECK (action IN (
        'CreatePrescriptionDraft',
        'UpdatePrescriptionDraft',
        'CreateDiagnosticOrderDraft',
        'UpdateDiagnosticOrderDraft',
        'CreateInformedConsentDraft',
        'UpdateInformedConsentDraft',
        'CreateParentGuidanceDraft',
        'UpdateParentGuidanceDraft',
        'CreateVaccinationCertificateDraft',
        'UpdateVaccinationCertificateDraft',
        'CreateMedicalLeaveDraft',
        'UpdateMedicalLeaveDraft',
        'CreateMedicalCertificateDraft',
        'UpdateMedicalCertificateDraft',
        'CreateSpecialistReferralDraft',
        'UpdateSpecialistReferralDraft'
    )),
    expected_version INTEGER NOT NULL CHECK (typeof(expected_version) = 'integer' AND expected_version >= 0),
    payload TEXT NOT NULL CHECK (json_valid(payload) AND json_type(payload) = 'object'),
    draft_state TEXT NOT NULL CHECK (json_valid(draft_state) AND json_type(draft_state) = 'object'),
    created_at INTEGER NOT NULL CHECK (typeof(created_at) = 'integer'),
    PRIMARY KEY (account_id, user_id, device_id, operation_id)
);
INSERT INTO clinical_document_local_v38
    SELECT account_id, user_id, device_id, operation_id, document_id, patient_id, appointment_id, document_type, action, expected_version, payload, draft_state, created_at
    FROM clinical_document_local;
DROP TABLE clinical_document_local;
ALTER TABLE clinical_document_local_v38 RENAME TO clinical_document_local;
CREATE INDEX clinical_document_local_patient
    ON clinical_document_local (account_id, user_id, device_id, patient_id, document_id);

CREATE TABLE appointment_history_view_v38 (
    account_id TEXT NOT NULL, user_id TEXT NOT NULL, device_id TEXT NOT NULL,
    appointment_id TEXT NOT NULL,
    version INTEGER NOT NULL CHECK (typeof(version) = 'integer' AND version > 0),
    action TEXT NOT NULL CHECK (action IN ('created','confirmed','rescheduled','cancelled','completed','no_show','checked_in','consultation_started','checked_out')),
    actor_kind TEXT NOT NULL CHECK (actor_kind IN ('staff','patient','contact')),
    actor_user_id TEXT,
    actor_contact_person_id TEXT,
    change_reason TEXT,
    changed_at TEXT NOT NULL,
    starts_at TEXT NOT NULL,
    ends_at TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('scheduled','confirmed','cancelled','completed','no_show')),
    confirmed_at TEXT,
    service_name_snapshot TEXT NOT NULL,
    offered_duration_minutes_snapshot INTEGER NOT NULL
        CHECK (typeof(offered_duration_minutes_snapshot) = 'integer' AND offered_duration_minutes_snapshot BETWEEN 1 AND 1440),
    professional_name_snapshot TEXT NOT NULL,
    location_name_snapshot TEXT NOT NULL,
    location_address_snapshot TEXT NOT NULL,
    location_country_snapshot TEXT NOT NULL CHECK (length(location_country_snapshot) = 2),
    location_state_snapshot TEXT NOT NULL,
    location_city_snapshot TEXT NOT NULL,
    time_zone_snapshot TEXT NOT NULL,
    CHECK (starts_at < ends_at),
    PRIMARY KEY (account_id, user_id, device_id, appointment_id, version)
);
INSERT INTO appointment_history_view_v38
    SELECT account_id, user_id, device_id, appointment_id, version, action, actor_kind, actor_user_id, actor_contact_person_id, change_reason, changed_at, starts_at, ends_at, status, confirmed_at, service_name_snapshot, offered_duration_minutes_snapshot, professional_name_snapshot, location_name_snapshot, location_address_snapshot, location_country_snapshot, location_state_snapshot, location_city_snapshot, time_zone_snapshot
    FROM appointment_history_view;
DROP TABLE appointment_history_view;
ALTER TABLE appointment_history_view_v38 RENAME TO appointment_history_view;
CREATE INDEX appointment_history_appointment ON appointment_history_view
    (account_id, user_id, device_id, appointment_id, version);

INSERT INTO schema_migrations (version, name) VALUES (38, '0038_general_medicine_core');
PRAGMA user_version = 38;
