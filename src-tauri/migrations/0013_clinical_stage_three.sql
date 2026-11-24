-- Clinical Stage 3 accepted views and account-scoped intentions.
-- Views hold accepted state only: no attachment bytes, no histories, no analytics.

CREATE TABLE clinical_declared_medication_view (
    account_id TEXT NOT NULL, user_id TEXT NOT NULL, device_id TEXT NOT NULL,
    entity_id TEXT NOT NULL, patient_id TEXT NOT NULL,
    state TEXT NOT NULL CHECK (json_valid(state) AND json_type(state) = 'object'),
    version INTEGER NOT NULL CHECK (typeof(version) = 'integer' AND version > 0),
    PRIMARY KEY (account_id, user_id, device_id, entity_id)
);
CREATE INDEX clinical_declared_medication_patient ON clinical_declared_medication_view
    (account_id, user_id, device_id, patient_id, entity_id);

CREATE TABLE clinical_care_plan_view (
    account_id TEXT NOT NULL, user_id TEXT NOT NULL, device_id TEXT NOT NULL,
    entity_id TEXT NOT NULL, patient_id TEXT NOT NULL,
    state TEXT NOT NULL CHECK (json_valid(state) AND json_type(state) = 'object'),
    version INTEGER NOT NULL CHECK (typeof(version) = 'integer' AND version > 0),
    PRIMARY KEY (account_id, user_id, device_id, entity_id)
);
CREATE INDEX clinical_care_plan_patient ON clinical_care_plan_view
    (account_id, user_id, device_id, patient_id, entity_id);

CREATE TABLE clinical_care_plan_goal_view (
    account_id TEXT NOT NULL, user_id TEXT NOT NULL, device_id TEXT NOT NULL,
    entity_id TEXT NOT NULL, patient_id TEXT NOT NULL, plan_id TEXT NOT NULL,
    state TEXT NOT NULL CHECK (json_valid(state) AND json_type(state) = 'object'),
    version INTEGER NOT NULL CHECK (typeof(version) = 'integer' AND version > 0),
    PRIMARY KEY (account_id, user_id, device_id, entity_id)
);
CREATE INDEX clinical_care_plan_goal_parent ON clinical_care_plan_goal_view
    (account_id, user_id, device_id, plan_id, entity_id);
CREATE INDEX clinical_care_plan_goal_patient ON clinical_care_plan_goal_view
    (account_id, user_id, device_id, patient_id, entity_id);

CREATE TABLE clinical_care_plan_action_view (
    account_id TEXT NOT NULL, user_id TEXT NOT NULL, device_id TEXT NOT NULL,
    entity_id TEXT NOT NULL, patient_id TEXT NOT NULL, plan_id TEXT NOT NULL,
    goal_id TEXT,
    state TEXT NOT NULL CHECK (json_valid(state) AND json_type(state) = 'object'),
    version INTEGER NOT NULL CHECK (typeof(version) = 'integer' AND version > 0),
    PRIMARY KEY (account_id, user_id, device_id, entity_id)
);
CREATE INDEX clinical_care_plan_action_parent ON clinical_care_plan_action_view
    (account_id, user_id, device_id, plan_id, entity_id);
CREATE INDEX clinical_care_plan_action_patient ON clinical_care_plan_action_view
    (account_id, user_id, device_id, patient_id, entity_id);

CREATE TABLE clinical_care_plan_review_view (
    account_id TEXT NOT NULL, user_id TEXT NOT NULL, device_id TEXT NOT NULL,
    entity_id TEXT NOT NULL, patient_id TEXT NOT NULL, plan_id TEXT NOT NULL,
    state TEXT NOT NULL CHECK (json_valid(state) AND json_type(state) = 'object'),
    version INTEGER NOT NULL CHECK (typeof(version) = 'integer' AND version > 0),
    PRIMARY KEY (account_id, user_id, device_id, entity_id)
);
CREATE INDEX clinical_care_plan_review_parent ON clinical_care_plan_review_view
    (account_id, user_id, device_id, plan_id, entity_id);
CREATE INDEX clinical_care_plan_review_patient ON clinical_care_plan_review_view
    (account_id, user_id, device_id, patient_id, entity_id);

CREATE TABLE clinical_diagnostic_report_view (
    account_id TEXT NOT NULL, user_id TEXT NOT NULL, device_id TEXT NOT NULL,
    entity_id TEXT NOT NULL, patient_id TEXT NOT NULL,
    state TEXT NOT NULL CHECK (json_valid(state) AND json_type(state) = 'object'),
    version INTEGER NOT NULL CHECK (typeof(version) = 'integer' AND version > 0),
    PRIMARY KEY (account_id, user_id, device_id, entity_id)
);
CREATE INDEX clinical_diagnostic_report_patient ON clinical_diagnostic_report_view
    (account_id, user_id, device_id, patient_id, entity_id);

CREATE TABLE clinical_diagnostic_report_result_view (
    account_id TEXT NOT NULL, user_id TEXT NOT NULL, device_id TEXT NOT NULL,
    entity_id TEXT NOT NULL, patient_id TEXT NOT NULL, report_id TEXT NOT NULL,
    state TEXT NOT NULL CHECK (json_valid(state) AND json_type(state) = 'object'),
    version INTEGER NOT NULL CHECK (typeof(version) = 'integer' AND version > 0),
    PRIMARY KEY (account_id, user_id, device_id, entity_id)
);
CREATE INDEX clinical_diagnostic_report_result_parent ON clinical_diagnostic_report_result_view
    (account_id, user_id, device_id, report_id, entity_id);
CREATE INDEX clinical_diagnostic_report_result_patient ON clinical_diagnostic_report_result_view
    (account_id, user_id, device_id, patient_id, entity_id);

-- Attachment projections are metadata only; bytes never reach SQLite.
CREATE TABLE clinical_report_attachment_view (
    account_id TEXT NOT NULL, user_id TEXT NOT NULL, device_id TEXT NOT NULL,
    entity_id TEXT NOT NULL, patient_id TEXT NOT NULL, report_id TEXT,
    state TEXT NOT NULL CHECK (json_valid(state) AND json_type(state) = 'object'),
    version INTEGER NOT NULL CHECK (typeof(version) = 'integer' AND version > 0),
    PRIMARY KEY (account_id, user_id, device_id, entity_id)
);
CREATE INDEX clinical_report_attachment_report ON clinical_report_attachment_view
    (account_id, user_id, device_id, report_id, entity_id);
CREATE INDEX clinical_report_attachment_patient ON clinical_report_attachment_view
    (account_id, user_id, device_id, patient_id, entity_id);

-- Account-scoped template identity; no patient column and no sentinel patient ID.
CREATE TABLE clinical_specialty_template_view (
    account_id TEXT NOT NULL, user_id TEXT NOT NULL, device_id TEXT NOT NULL,
    template_id TEXT NOT NULL, template_version INTEGER NOT NULL
        CHECK (typeof(template_version) = 'integer' AND template_version > 0),
    state TEXT NOT NULL CHECK (json_valid(state) AND json_type(state) = 'object'),
    version INTEGER NOT NULL CHECK (typeof(version) = 'integer' AND version > 0),
    PRIMARY KEY (account_id, user_id, device_id, template_id, template_version)
);

CREATE TABLE clinical_specialty_record_view (
    account_id TEXT NOT NULL, user_id TEXT NOT NULL, device_id TEXT NOT NULL,
    entity_id TEXT NOT NULL, patient_id TEXT NOT NULL,
    template_id TEXT NOT NULL, template_version INTEGER NOT NULL
        CHECK (typeof(template_version) = 'integer' AND template_version > 0),
    state TEXT NOT NULL CHECK (json_valid(state) AND json_type(state) = 'object'),
    version INTEGER NOT NULL CHECK (typeof(version) = 'integer' AND version > 0),
    PRIMARY KEY (account_id, user_id, device_id, entity_id)
);
CREATE INDEX clinical_specialty_record_patient ON clinical_specialty_record_view
    (account_id, user_id, device_id, patient_id, entity_id);
CREATE INDEX clinical_specialty_record_template ON clinical_specialty_record_view
    (account_id, user_id, device_id, template_id, template_version, entity_id);

CREATE TABLE clinical_dental_finding_view (
    account_id TEXT NOT NULL, user_id TEXT NOT NULL, device_id TEXT NOT NULL,
    entity_id TEXT NOT NULL, patient_id TEXT NOT NULL,
    state TEXT NOT NULL CHECK (json_valid(state) AND json_type(state) = 'object'),
    version INTEGER NOT NULL CHECK (typeof(version) = 'integer' AND version > 0),
    PRIMARY KEY (account_id, user_id, device_id, entity_id)
);
CREATE INDEX clinical_dental_finding_patient ON clinical_dental_finding_view
    (account_id, user_id, device_id, patient_id, entity_id);

CREATE TABLE clinical_dental_treatment_view (
    account_id TEXT NOT NULL, user_id TEXT NOT NULL, device_id TEXT NOT NULL,
    entity_id TEXT NOT NULL, patient_id TEXT NOT NULL, finding_id TEXT NOT NULL,
    state TEXT NOT NULL CHECK (json_valid(state) AND json_type(state) = 'object'),
    version INTEGER NOT NULL CHECK (typeof(version) = 'integer' AND version > 0),
    PRIMARY KEY (account_id, user_id, device_id, entity_id)
);
CREATE INDEX clinical_dental_treatment_parent ON clinical_dental_treatment_view
    (account_id, user_id, device_id, finding_id, entity_id);
CREATE INDEX clinical_dental_treatment_patient ON clinical_dental_treatment_view
    (account_id, user_id, device_id, patient_id, entity_id);

-- Rebuild clinical_local: patient_id is nullable only for account-scoped
-- template intentions; patient-owned operations still require a real patient.
CREATE TABLE clinical_local_stage_three (
    account_id TEXT NOT NULL, user_id TEXT NOT NULL, device_id TEXT NOT NULL,
    operation_id TEXT NOT NULL, entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    patient_id TEXT CHECK (patient_id IS NOT NULL OR entity_type = 'specialty_template'),
    action TEXT NOT NULL,
    expected_version INTEGER NOT NULL CHECK (typeof(expected_version) = 'integer' AND expected_version >= 0),
    base_operation_id TEXT,
    depends_on TEXT NOT NULL CHECK (json_valid(depends_on) AND json_type(depends_on) = 'array' AND json_array_length(depends_on) <= 8),
    payload TEXT NOT NULL CHECK (json_valid(payload) AND json_type(payload) = 'object'),
    draft TEXT NOT NULL CHECK (json_valid(draft) AND json_type(draft) = 'object'),
    created_at INTEGER NOT NULL,
    PRIMARY KEY (account_id, user_id, device_id, operation_id)
);
INSERT INTO clinical_local_stage_three
    SELECT account_id, user_id, device_id, operation_id, entity_type, entity_id,
           patient_id, action, expected_version, base_operation_id, depends_on,
           payload, draft, created_at
    FROM clinical_local;
DROP TABLE clinical_local;
ALTER TABLE clinical_local_stage_three RENAME TO clinical_local;
CREATE INDEX clinical_local_entity ON clinical_local
    (account_id, user_id, device_id, entity_type, entity_id, created_at, operation_id);

INSERT INTO schema_migrations (version, name) VALUES (13, '0013_clinical_stage_three');
PRAGMA user_version = 13;
