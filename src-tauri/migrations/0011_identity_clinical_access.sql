ALTER TABLE identity_account_access
ADD COLUMN clinical_permissions TEXT
CHECK (clinical_permissions IS NULL OR json_valid(clinical_permissions));

INSERT INTO schema_migrations (version, name)
VALUES (11, '0011_identity_clinical_access');
PRAGMA user_version = 11;
