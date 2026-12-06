-- Printable clinical documents accepted views and offline draft intentions.
-- Never store PDF bytes, qr_token_hash, or one-time patient grant secrets.

CREATE TABLE clinical_document_accepted (
    account_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    device_id TEXT NOT NULL,
    document_id TEXT NOT NULL,
    patient_id TEXT NOT NULL,
    appointment_id TEXT,
    document_type TEXT NOT NULL CHECK (document_type IN ('prescription', 'diagnostic_order')),
    status TEXT NOT NULL CHECK (status IN ('draft', 'issued', 'superseded', 'voided')),
    state TEXT NOT NULL CHECK (json_valid(state) AND json_type(state) = 'object'),
    version INTEGER NOT NULL CHECK (typeof(version) = 'integer' AND version > 0),
    PRIMARY KEY (account_id, user_id, device_id, document_id)
);

CREATE INDEX clinical_document_accepted_patient
    ON clinical_document_accepted (account_id, user_id, device_id, patient_id, document_id);

CREATE INDEX clinical_document_accepted_appointment
    ON clinical_document_accepted (account_id, user_id, device_id, appointment_id)
    WHERE appointment_id IS NOT NULL;

CREATE TABLE clinical_document_local (
    account_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    device_id TEXT NOT NULL,
    operation_id TEXT NOT NULL,
    document_id TEXT NOT NULL,
    patient_id TEXT NOT NULL,
    appointment_id TEXT,
    document_type TEXT NOT NULL CHECK (document_type IN ('prescription', 'diagnostic_order')),
    action TEXT NOT NULL CHECK (action IN (
        'CreatePrescriptionDraft',
        'UpdatePrescriptionDraft',
        'CreateDiagnosticOrderDraft',
        'UpdateDiagnosticOrderDraft'
    )),
    expected_version INTEGER NOT NULL CHECK (typeof(expected_version) = 'integer' AND expected_version >= 0),
    payload TEXT NOT NULL CHECK (json_valid(payload) AND json_type(payload) = 'object'),
    draft_state TEXT NOT NULL CHECK (json_valid(draft_state) AND json_type(draft_state) = 'object'),
    created_at INTEGER NOT NULL CHECK (typeof(created_at) = 'integer'),
    PRIMARY KEY (account_id, user_id, device_id, operation_id)
);

CREATE INDEX clinical_document_local_patient
    ON clinical_document_local (account_id, user_id, device_id, patient_id, document_id);

INSERT INTO schema_migrations (version, name)
VALUES (17, '0017_clinical_documents');
PRAGMA user_version = 17;
