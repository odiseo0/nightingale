-- Extend clinical_document_local action CHECK constraint to allow offline
-- CreateParentGuidanceDraft and UpdateParentGuidanceDraft (D35) while preserving rows.

CREATE TABLE clinical_document_local_v27 (
    account_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    device_id TEXT NOT NULL,
    operation_id TEXT NOT NULL,
    document_id TEXT NOT NULL,
    patient_id TEXT NOT NULL,
    appointment_id TEXT,
    document_type TEXT NOT NULL CHECK (document_type IN ('prescription', 'diagnostic_order', 'parent_guidance', 'informed_consent')),
    action TEXT NOT NULL CHECK (action IN (
        'CreatePrescriptionDraft',
        'UpdatePrescriptionDraft',
        'CreateDiagnosticOrderDraft',
        'UpdateDiagnosticOrderDraft',
        'CreateInformedConsentDraft',
        'UpdateInformedConsentDraft',
        'CreateParentGuidanceDraft',
        'UpdateParentGuidanceDraft'
    )),
    expected_version INTEGER NOT NULL CHECK (typeof(expected_version) = 'integer' AND expected_version >= 0),
    payload TEXT NOT NULL CHECK (json_valid(payload) AND json_type(payload) = 'object'),
    draft_state TEXT NOT NULL CHECK (json_valid(draft_state) AND json_type(draft_state) = 'object'),
    created_at INTEGER NOT NULL CHECK (typeof(created_at) = 'integer'),
    PRIMARY KEY (account_id, user_id, device_id, operation_id)
);
INSERT INTO clinical_document_local_v27
    SELECT account_id, user_id, device_id, operation_id, document_id, patient_id, appointment_id, document_type, action, expected_version, payload, draft_state, created_at
    FROM clinical_document_local;
DROP TABLE clinical_document_local;
ALTER TABLE clinical_document_local_v27 RENAME TO clinical_document_local;
CREATE INDEX clinical_document_local_patient
    ON clinical_document_local (account_id, user_id, device_id, patient_id, document_id);

INSERT INTO schema_migrations (version, name) VALUES (27, '0027_clinical_documents_parent_guidance_actions');
PRAGMA user_version = 27;
