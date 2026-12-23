CREATE TABLE billing_charges_view (
    account_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    device_id TEXT NOT NULL,
    charge_id TEXT NOT NULL,
    patient_id TEXT NOT NULL,
    appointment_id TEXT,
    encounter_id TEXT,
    service_id TEXT,
    description TEXT NOT NULL,
    amount TEXT NOT NULL,
    currency TEXT NOT NULL CHECK (currency IN ('USD', 'VES')),
    price_source TEXT NOT NULL CHECK (price_source IN ('offer', 'base', 'manual')),
    status TEXT NOT NULL CHECK (status IN ('draft', 'issued', 'cancelled')),
    paid_amount TEXT NOT NULL,
    outstanding_amount TEXT NOT NULL,
    balance_state TEXT NOT NULL CHECK (balance_state IN ('unpaid', 'partially_paid', 'paid')),
    issued_at TEXT,
    cancelled_at TEXT,
    created_at TEXT NOT NULL,
    version INTEGER NOT NULL CHECK (version > 0),
    PRIMARY KEY (account_id, user_id, device_id, charge_id)
);

CREATE INDEX ix_billing_charges_view_patient
    ON billing_charges_view (account_id, user_id, device_id, patient_id);

CREATE TABLE billing_payments_view (
    account_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    device_id TEXT NOT NULL,
    payment_id TEXT NOT NULL,
    charge_id TEXT NOT NULL,
    patient_id TEXT NOT NULL,
    origin TEXT NOT NULL CHECK (origin IN ('patient_report', 'staff_entry')),
    amount TEXT NOT NULL,
    currency TEXT NOT NULL CHECK (currency IN ('USD', 'VES')),
    status TEXT NOT NULL CHECK (status IN ('active', 'annulled')),
    paid_on TEXT NOT NULL,
    registered_by TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    version INTEGER NOT NULL CHECK (version > 0),
    PRIMARY KEY (account_id, user_id, device_id, payment_id)
);

CREATE INDEX ix_billing_payments_view_charge
    ON billing_payments_view (account_id, user_id, device_id, charge_id);

-- Local offline draft intentions only (D28). Never stores capture bytes, PDFs, or grant secrets.
CREATE TABLE billing_charges_local (
    account_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    device_id TEXT NOT NULL,
    charge_id TEXT NOT NULL,
    operation_id TEXT NOT NULL,
    patient_id TEXT NOT NULL,
    appointment_id TEXT,
    encounter_id TEXT,
    service_id TEXT,
    description TEXT,
    amount TEXT,
    currency TEXT CHECK (currency IS NULL OR currency IN ('USD', 'VES')),
    adjust_reason TEXT,
    expected_version INTEGER NOT NULL CHECK (expected_version >= 0),
    action TEXT NOT NULL CHECK (action IN ('CreatePatientCharge', 'UpdatePatientCharge')),
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (account_id, user_id, device_id, operation_id)
);

CREATE INDEX ix_billing_charges_local_charge
    ON billing_charges_local (account_id, user_id, device_id, charge_id);

INSERT INTO schema_migrations (version, name) VALUES (37, '0037_billing');
PRAGMA user_version = 37;
