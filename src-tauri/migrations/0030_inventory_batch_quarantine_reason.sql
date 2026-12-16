-- Add batch quarantine_reason column for existing v29 practice inventory SQLite views (`D44`).

ALTER TABLE inventory_batches_view ADD COLUMN quarantine_reason TEXT;

INSERT INTO schema_migrations (version, name) VALUES (30, '0030_inventory_batch_quarantine_reason');
PRAGMA user_version = 30;
