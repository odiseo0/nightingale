ALTER TABLE identity_account_access
ADD COLUMN clinical_document_permissions TEXT
CHECK (clinical_document_permissions IS NULL OR json_valid(clinical_document_permissions));

INSERT INTO schema_migrations (version, name)
VALUES (16, '0016_identity_clinical_document_access');
PRAGMA user_version = 16;
