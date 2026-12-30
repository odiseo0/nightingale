-- Local blob upload queue for private binary diagnostic attachments (T17):
-- - Bytes live exclusively under app_data_dir/blobs/<account_id>/<attachment_id>.bin
-- - Zero contentBase64 in SQLite or sync_outbox
-- - Drained strictly after CreateDiagnosticReport is confirmed accepted in sync_outbox
CREATE TABLE pending_blob_uploads (
    attachment_id TEXT PRIMARY KEY NOT NULL,
    account_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    device_id TEXT NOT NULL,
    patient_id TEXT NOT NULL,
    report_id TEXT,
    file_name TEXT NOT NULL,
    content_type TEXT NOT NULL,
    byte_size INTEGER NOT NULL CHECK (typeof(byte_size) = 'integer' AND byte_size > 0),
    sha256 TEXT NOT NULL,
    local_rel_path TEXT NOT NULL,
    depends_on_operation_id TEXT,
    status TEXT NOT NULL CHECK (status IN ('pending', 'in_flight', 'invalidating', 'failed')),
    attempts INTEGER NOT NULL DEFAULT 0 CHECK (typeof(attempts) = 'integer' AND attempts >= 0),
    last_error_code TEXT,
    next_attempt_at_millis INTEGER,
    invalidation_reason TEXT,
    created_at_millis INTEGER NOT NULL,
    updated_at_millis INTEGER NOT NULL
) STRICT;

CREATE INDEX pending_blob_uploads_scope_idx
    ON pending_blob_uploads (account_id, user_id, device_id, status, created_at_millis);
CREATE INDEX pending_blob_uploads_report_idx
    ON pending_blob_uploads (account_id, user_id, device_id, patient_id, report_id);
CREATE INDEX pending_blob_uploads_user_idx
    ON pending_blob_uploads (user_id, attachment_id);

INSERT INTO schema_migrations (version, name) VALUES (41, '0041_local_blob_queue');
PRAGMA user_version = 41;
