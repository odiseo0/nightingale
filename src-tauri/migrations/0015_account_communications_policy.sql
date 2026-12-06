-- Shared communications policy flags on accepted account_view and
-- device-local hourFormat support in account_preferences.
ALTER TABLE account_view
    ADD COLUMN reminders_enabled INTEGER NOT NULL DEFAULT 1
    CHECK (typeof(reminders_enabled) = 'integer' AND reminders_enabled IN (0, 1));
ALTER TABLE account_view
    ADD COLUMN reminder_include_appointment_link INTEGER NOT NULL DEFAULT 1
    CHECK (typeof(reminder_include_appointment_link) = 'integer' AND reminder_include_appointment_link IN (0, 1));

CREATE TABLE account_preferences_new (
    account_id TEXT NOT NULL, user_id TEXT NOT NULL, device_id TEXT NOT NULL,
    key TEXT NOT NULL CHECK (key IN ('theme', 'servicesShowInactive', 'hourFormat')),
    value TEXT NOT NULL CHECK (json_valid(value)),
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (account_id, user_id, device_id, key)
);
INSERT INTO account_preferences_new
    SELECT account_id, user_id, device_id, key, value, updated_at FROM account_preferences;
DROP TABLE account_preferences;
ALTER TABLE account_preferences_new RENAME TO account_preferences;

INSERT INTO schema_migrations (version, name) VALUES (15, '0015_account_communications_policy');
PRAGMA user_version = 15;
