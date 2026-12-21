-- Venezuelan patient identification (school_id, birth_certificate), home_address,
-- and server-assigned medical_record_number (D48).
-- contact_person_view keeps ('national_id','passport') per OpenAPI ContactResponse.
ALTER TABLE patient_profile_view
    ADD COLUMN home_address TEXT
    CHECK (home_address IS NULL OR (length(trim(home_address)) > 0 AND length(home_address) <= 500));

ALTER TABLE patient_profile_view
    ADD COLUMN medical_record_number TEXT
    CHECK (medical_record_number IS NULL OR length(trim(medical_record_number)) > 0);

CREATE TABLE patient_identifier_view_new (
    account_id TEXT NOT NULL, user_id TEXT NOT NULL, device_id TEXT NOT NULL,
    identifier_id TEXT NOT NULL,
    patient_id TEXT NOT NULL,
    issuing_country TEXT NOT NULL,
    document_type TEXT NOT NULL CHECK (document_type IN ('national_id','passport','school_id','birth_certificate')),
    document_number TEXT NOT NULL CHECK (length(document_number) > 0),
    verification_status TEXT NOT NULL CHECK (verification_status IN ('declared','verified','invalidated')),
    created_at TEXT,
    updated_at TEXT,
    version INTEGER NOT NULL CHECK (typeof(version) = 'integer' AND version > 0),
    PRIMARY KEY (account_id, user_id, device_id, identifier_id)
);

INSERT INTO patient_identifier_view_new (
    account_id, user_id, device_id, identifier_id, patient_id, issuing_country,
    document_type, document_number, verification_status, created_at, updated_at, version
)
SELECT
    account_id, user_id, device_id, identifier_id, patient_id, issuing_country,
    document_type, document_number, verification_status, created_at, updated_at, version
FROM patient_identifier_view;

DROP TABLE patient_identifier_view;
ALTER TABLE patient_identifier_view_new RENAME TO patient_identifier_view;

CREATE INDEX patient_identifier_patient ON patient_identifier_view
    (account_id, user_id, device_id, patient_id, identifier_id);

INSERT INTO schema_migrations (version, name) VALUES (33, '0033_patients_ve_legal_fields');
PRAGMA user_version = 33;
