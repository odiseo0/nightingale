-- Pediatrics VE clinical entities (physical exam, adolescent assessment) and
-- private vaccination certificate document type/actions (D49, D50, D52).

CREATE TABLE clinical_pediatric_physical_exam_view (
    account_id TEXT NOT NULL, user_id TEXT NOT NULL, device_id TEXT NOT NULL,
    entity_id TEXT NOT NULL, patient_id TEXT NOT NULL,
    state TEXT NOT NULL CHECK (json_valid(state) AND json_type(state) = 'object'),
    version INTEGER NOT NULL CHECK (typeof(version) = 'integer' AND version > 0),
    PRIMARY KEY (account_id, user_id, device_id, entity_id)
);
CREATE INDEX clinical_pediatric_physical_exam_patient ON clinical_pediatric_physical_exam_view
    (account_id, user_id, device_id, patient_id, entity_id);

CREATE TABLE clinical_pediatric_adolescent_view (
    account_id TEXT NOT NULL, user_id TEXT NOT NULL, device_id TEXT NOT NULL,
    entity_id TEXT NOT NULL, patient_id TEXT NOT NULL,
    state TEXT NOT NULL CHECK (json_valid(state) AND json_type(state) = 'object'),
    version INTEGER NOT NULL CHECK (typeof(version) = 'integer' AND version > 0),
    PRIMARY KEY (account_id, user_id, device_id, entity_id)
);
CREATE INDEX clinical_pediatric_adolescent_patient ON clinical_pediatric_adolescent_view
    (account_id, user_id, device_id, patient_id, entity_id);

CREATE TABLE clinical_document_accepted_v34 (
    account_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    device_id TEXT NOT NULL,
    document_id TEXT NOT NULL,
    patient_id TEXT NOT NULL,
    appointment_id TEXT,
    document_type TEXT NOT NULL CHECK (document_type IN ('prescription', 'diagnostic_order', 'parent_guidance', 'informed_consent', 'vaccination_certificate')),
    status TEXT NOT NULL CHECK (status IN ('draft', 'issued', 'superseded', 'voided')),
    state TEXT NOT NULL CHECK (json_valid(state) AND json_type(state) = 'object'),
    version INTEGER NOT NULL CHECK (typeof(version) = 'integer' AND version > 0),
    PRIMARY KEY (account_id, user_id, device_id, document_id)
);
INSERT INTO clinical_document_accepted_v34
    SELECT account_id, user_id, device_id, document_id, patient_id, appointment_id, document_type, status, state, version
    FROM clinical_document_accepted;
DROP TABLE clinical_document_accepted;
ALTER TABLE clinical_document_accepted_v34 RENAME TO clinical_document_accepted;
CREATE INDEX clinical_document_accepted_patient
    ON clinical_document_accepted (account_id, user_id, device_id, patient_id, document_id);
CREATE INDEX clinical_document_accepted_appointment
    ON clinical_document_accepted (account_id, user_id, device_id, appointment_id)
    WHERE appointment_id IS NOT NULL;

CREATE TABLE clinical_document_local_v34 (
    account_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    device_id TEXT NOT NULL,
    operation_id TEXT NOT NULL,
    document_id TEXT NOT NULL,
    patient_id TEXT NOT NULL,
    appointment_id TEXT,
    document_type TEXT NOT NULL CHECK (document_type IN ('prescription', 'diagnostic_order', 'parent_guidance', 'informed_consent', 'vaccination_certificate')),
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
        'UpdateVaccinationCertificateDraft'
    )),
    expected_version INTEGER NOT NULL CHECK (typeof(expected_version) = 'integer' AND expected_version >= 0),
    payload TEXT NOT NULL CHECK (json_valid(payload) AND json_type(payload) = 'object'),
    draft_state TEXT NOT NULL CHECK (json_valid(draft_state) AND json_type(draft_state) = 'object'),
    created_at INTEGER NOT NULL CHECK (typeof(created_at) = 'integer'),
    PRIMARY KEY (account_id, user_id, device_id, operation_id)
);
INSERT INTO clinical_document_local_v34
    SELECT account_id, user_id, device_id, operation_id, document_id, patient_id, appointment_id, document_type, action, expected_version, payload, draft_state, created_at
    FROM clinical_document_local;
DROP TABLE clinical_document_local;
ALTER TABLE clinical_document_local_v34 RENAME TO clinical_document_local;
CREATE INDEX clinical_document_local_patient
    ON clinical_document_local (account_id, user_id, device_id, patient_id, document_id);

INSERT INTO schema_migrations (version, name) VALUES (34, '0034_pediatrics_ve_clinical');
PRAGMA user_version = 34;
