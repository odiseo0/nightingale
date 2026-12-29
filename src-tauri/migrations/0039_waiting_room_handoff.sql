-- Waiting room handoff (Ola 2 · T10):
-- - arrival_status and operational timestamps on appointment_view and appointment_history_view
-- - default 'not_arrived' preserves existing appointments without backfilling fake timestamps
-- - appointment_local CHECK constraint expanded for CheckInAppointment, StartAppointmentConsultation, CheckOutAppointment

ALTER TABLE appointment_view
    ADD COLUMN arrival_status TEXT NOT NULL DEFAULT 'not_arrived'
    CHECK (arrival_status IN ('not_arrived','waiting','in_consultation','checked_out'));
ALTER TABLE appointment_view ADD COLUMN arrived_at TEXT;
ALTER TABLE appointment_view ADD COLUMN consultation_started_at TEXT;
ALTER TABLE appointment_view ADD COLUMN checked_out_at TEXT;

CREATE INDEX appointment_arrival_window ON appointment_view
    (account_id, user_id, device_id, arrival_status, starts_at);

ALTER TABLE appointment_history_view
    ADD COLUMN arrival_status TEXT NOT NULL DEFAULT 'not_arrived'
    CHECK (arrival_status IN ('not_arrived','waiting','in_consultation','checked_out'));
ALTER TABLE appointment_history_view ADD COLUMN arrived_at TEXT;
ALTER TABLE appointment_history_view ADD COLUMN consultation_started_at TEXT;
ALTER TABLE appointment_history_view ADD COLUMN checked_out_at TEXT;

CREATE TABLE appointment_local_v39 (
    account_id TEXT NOT NULL, user_id TEXT NOT NULL, device_id TEXT NOT NULL,
    operation_id TEXT NOT NULL,
    appointment_id TEXT NOT NULL,
    action TEXT NOT NULL CHECK (action IN
        ('CreateAppointment','ConfirmAppointment','RescheduleAppointment','CancelAppointment','CompleteAppointment','MarkAppointmentNoShow','CheckInAppointment','StartAppointmentConsultation','CheckOutAppointment')),
    expected_version INTEGER NOT NULL CHECK (typeof(expected_version) = 'integer' AND expected_version >= 0),
    base_operation_id TEXT,
    depends_on TEXT NOT NULL CHECK (json_valid(depends_on) AND json_type(depends_on) = 'array' AND json_array_length(depends_on) <= 8),
    payload TEXT NOT NULL CHECK (json_valid(payload) AND json_type(payload) = 'object'),
    draft TEXT NOT NULL CHECK (json_valid(draft) AND json_type(draft) = 'object'),
    created_at INTEGER NOT NULL,
    PRIMARY KEY (account_id, user_id, device_id, operation_id)
);
INSERT INTO appointment_local_v39
    SELECT account_id, user_id, device_id, operation_id, appointment_id, action, expected_version, base_operation_id, depends_on, payload, draft, created_at
    FROM appointment_local;
DROP TABLE appointment_local;
ALTER TABLE appointment_local_v39 RENAME TO appointment_local;
CREATE INDEX appointment_local_appointment ON appointment_local
    (account_id, user_id, device_id, appointment_id, created_at, operation_id);

INSERT INTO schema_migrations (version, name) VALUES (39, '0039_waiting_room_handoff');
PRAGMA user_version = 39;
