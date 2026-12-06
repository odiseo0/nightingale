-- Optional owner booking reason projection, separated from administrative
-- appointment_view so clinical_encounters permissions gate visibility.
CREATE TABLE appointment_booking_reason_view (
    account_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    device_id TEXT NOT NULL,
    appointment_id TEXT NOT NULL,
    booking_reason TEXT NOT NULL CHECK (length(trim(booking_reason)) BETWEEN 1 AND 240),
    version INTEGER NOT NULL CHECK (typeof(version) = 'integer' AND version > 0),
    PRIMARY KEY (account_id, user_id, device_id, appointment_id)
);

INSERT INTO schema_migrations (version, name) VALUES (14, '0014_appointment_booking_reason');
PRAGMA user_version = 14;
