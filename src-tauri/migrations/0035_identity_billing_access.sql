ALTER TABLE identity_account_access
ADD COLUMN billing_permissions TEXT
CHECK (billing_permissions IS NULL OR json_valid(billing_permissions));

INSERT INTO schema_migrations (version, name)
VALUES (35, '0035_identity_billing_access');
PRAGMA user_version = 35;
