-- Device-local onboardingState support in account_preferences.
CREATE TABLE account_preferences_new (
    account_id TEXT NOT NULL, user_id TEXT NOT NULL, device_id TEXT NOT NULL,
    key TEXT NOT NULL CHECK (key IN ('theme', 'servicesShowInactive', 'hourFormat', 'onboardingState')),
    value TEXT NOT NULL CHECK (json_valid(value)),
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (account_id, user_id, device_id, key)
);
INSERT INTO account_preferences_new
    SELECT account_id, user_id, device_id, key, value, updated_at FROM account_preferences;
DROP TABLE account_preferences;
ALTER TABLE account_preferences_new RENAME TO account_preferences;

INSERT INTO schema_migrations (version, name) VALUES (32, '0032_account_onboarding_preference');
PRAGMA user_version = 32;
