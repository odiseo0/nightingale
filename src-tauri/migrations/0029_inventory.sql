-- Practice Inventory accepted remote views and local offline intentions (`D44`).
-- Never mix patient clinical or billing records with practice inventory tables.

CREATE TABLE inventory_locations_view (
    account_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    device_id TEXT NOT NULL,
    location_id TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT,
    status TEXT NOT NULL CHECK (status IN ('active', 'inactive')),
    created_at TEXT,
    updated_at TEXT,
    version INTEGER NOT NULL CHECK (typeof(version) = 'integer' AND version > 0),
    PRIMARY KEY (account_id, user_id, device_id, location_id)
);

CREATE TABLE inventory_suppliers_view (
    account_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    device_id TEXT NOT NULL,
    supplier_id TEXT NOT NULL,
    name TEXT NOT NULL,
    phone_code TEXT,
    phone TEXT,
    email TEXT,
    notes TEXT,
    status TEXT NOT NULL CHECK (status IN ('active', 'inactive')),
    created_at TEXT,
    updated_at TEXT,
    version INTEGER NOT NULL CHECK (typeof(version) = 'integer' AND version > 0),
    PRIMARY KEY (account_id, user_id, device_id, supplier_id)
);

CREATE TABLE inventory_items_view (
    account_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    device_id TEXT NOT NULL,
    item_id TEXT NOT NULL,
    name TEXT NOT NULL,
    sku TEXT,
    template_item_code TEXT,
    item_kind TEXT NOT NULL CHECK (item_kind IN ('consumable', 'expirable_consumable', 'reusable_instrument')),
    category TEXT NOT NULL,
    counting_unit TEXT NOT NULL,
    pack_size_note TEXT,
    location_id TEXT,
    preferred_supplier_id TEXT,
    current_qty INTEGER NOT NULL CHECK (typeof(current_qty) = 'integer' AND current_qty >= 0),
    min_stock INTEGER NOT NULL CHECK (typeof(min_stock) = 'integer' AND min_stock >= 0),
    par_level INTEGER NOT NULL CHECK (typeof(par_level) = 'integer' AND par_level >= min_stock),
    instrument_status TEXT,
    maintenance_notes TEXT,
    next_maintenance_date TEXT,
    last_unit_cost TEXT,
    cost_currency TEXT,
    notes TEXT,
    status TEXT NOT NULL CHECK (status IN ('active', 'inactive')),
    created_at TEXT,
    updated_at TEXT,
    version INTEGER NOT NULL CHECK (typeof(version) = 'integer' AND version > 0),
    PRIMARY KEY (account_id, user_id, device_id, item_id)
);

CREATE INDEX inventory_items_view_filter
    ON inventory_items_view (account_id, user_id, device_id, status, category, name);

CREATE TABLE inventory_batches_view (
    account_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    device_id TEXT NOT NULL,
    batch_id TEXT NOT NULL,
    item_id TEXT NOT NULL,
    batch_code TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    qty_remaining INTEGER NOT NULL CHECK (typeof(qty_remaining) = 'integer' AND qty_remaining >= 0),
    status TEXT NOT NULL CHECK (status IN ('active', 'quarantined', 'depleted')),
    created_at TEXT,
    updated_at TEXT,
    version INTEGER NOT NULL CHECK (typeof(version) = 'integer' AND version > 0),
    PRIMARY KEY (account_id, user_id, device_id, batch_id)
);

CREATE INDEX inventory_batches_view_fefo
    ON inventory_batches_view (account_id, user_id, device_id, item_id, expires_at, batch_id);

CREATE TABLE inventory_movements_view (
    account_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    device_id TEXT NOT NULL,
    movement_id TEXT NOT NULL,
    item_id TEXT NOT NULL,
    batch_id TEXT,
    restock_order_id TEXT,
    movement_kind TEXT NOT NULL CHECK (movement_kind IN (
        'purchase_in', 'usage_out', 'cycle_count_adjustment', 'waste_expired', 'waste_damaged', 'return_in', 'instrument_status_change'
    )),
    qty_delta INTEGER NOT NULL CHECK (typeof(qty_delta) = 'integer'),
    qty_before INTEGER NOT NULL CHECK (typeof(qty_before) = 'integer' AND qty_before >= 0),
    qty_after INTEGER NOT NULL CHECK (typeof(qty_after) = 'integer' AND qty_after >= 0),
    unit_cost TEXT,
    cost_currency TEXT,
    reason TEXT,
    actor_user_id TEXT NOT NULL,
    operation_id TEXT,
    occurred_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (account_id, user_id, device_id, movement_id)
);

CREATE INDEX inventory_movements_view_item
    ON inventory_movements_view (account_id, user_id, device_id, item_id, occurred_at DESC, movement_id DESC);

CREATE TABLE inventory_restock_orders_view (
    account_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    device_id TEXT NOT NULL,
    order_id TEXT NOT NULL,
    supplier_id TEXT,
    status TEXT NOT NULL CHECK (status IN ('draft', 'sent', 'received', 'cancelled')),
    notes TEXT,
    ordered_at TEXT,
    received_at TEXT,
    created_by_user_id TEXT NOT NULL,
    lines_json TEXT NOT NULL CHECK (json_valid(lines_json) AND json_type(lines_json) = 'array'),
    created_at TEXT,
    updated_at TEXT,
    version INTEGER NOT NULL CHECK (typeof(version) = 'integer' AND version > 0),
    PRIMARY KEY (account_id, user_id, device_id, order_id)
);

CREATE TABLE inventory_local_intents (
    account_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    device_id TEXT NOT NULL,
    operation_id TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    action TEXT NOT NULL,
    expected_version INTEGER NOT NULL CHECK (typeof(expected_version) = 'integer' AND expected_version >= 0),
    payload_json TEXT NOT NULL CHECK (json_valid(payload_json) AND json_type(payload_json) = 'object'),
    created_at INTEGER NOT NULL CHECK (typeof(created_at) = 'integer'),
    PRIMARY KEY (account_id, user_id, device_id, operation_id)
);

CREATE INDEX inventory_local_intents_order
    ON inventory_local_intents (account_id, user_id, device_id, created_at, operation_id);

INSERT INTO schema_migrations (version, name)
VALUES (29, '0029_inventory');
PRAGMA user_version = 29;
