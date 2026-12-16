ALTER TABLE identity_account_access
ADD COLUMN inventory_permissions TEXT
CHECK (inventory_permissions IS NULL OR json_valid(inventory_permissions));

INSERT INTO schema_migrations (version, name)
VALUES (28, '0028_identity_inventory_access');
PRAGMA user_version = 28;
