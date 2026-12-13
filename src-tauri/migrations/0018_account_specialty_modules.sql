-- Enabled clinical specialty modules on accepted account_view (D31 / SC-O01).
ALTER TABLE account_view
    ADD COLUMN enabled_specialty_modules TEXT NOT NULL DEFAULT '[]'
    CHECK (json_valid(enabled_specialty_modules) AND json_type(enabled_specialty_modules) = 'array');

INSERT INTO schema_migrations (version, name) VALUES (18, '0018_account_specialty_modules');
PRAGMA user_version = 18;
