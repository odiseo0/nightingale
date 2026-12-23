CREATE TABLE service_offer_price_view (
    account_id TEXT NOT NULL, user_id TEXT NOT NULL, device_id TEXT NOT NULL,
    professional_id TEXT NOT NULL, service_id TEXT NOT NULL,
    amount TEXT NOT NULL,
    currency TEXT NOT NULL CHECK (currency IN ('USD', 'VES')),
    version INTEGER NOT NULL CHECK (version > 0),
    PRIMARY KEY (account_id, user_id, device_id, professional_id, service_id)
);
CREATE TABLE service_offer_price_local (
    account_id TEXT NOT NULL, user_id TEXT NOT NULL, device_id TEXT NOT NULL,
    operation_id TEXT NOT NULL,
    professional_id TEXT NOT NULL, service_id TEXT NOT NULL,
    action TEXT NOT NULL,
    expected_version INTEGER NOT NULL CHECK (expected_version >= 0),
    payload TEXT NOT NULL CHECK (json_valid(payload) AND json_type(payload) = 'object'),
    draft TEXT NOT NULL CHECK (json_valid(draft) AND json_type(draft) = 'object'),
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
    PRIMARY KEY (account_id, user_id, device_id, operation_id)
);
INSERT INTO schema_migrations (version, name) VALUES (36, '0036_service_offer_prices');
PRAGMA user_version = 36;
