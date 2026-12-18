//! Load and fold unresolved local inventory intentions onto accepted SQLite views.

use super::super::{
    domain::{
        BatchStatus, CatalogStatus, CountingUnit, ExpiryBand, InstrumentStatus, ItemCategory,
        ItemKind, MovementKind, RestockOrderStatus, classify_expiry_band, compute_stock_status,
        compute_suggested_reorder_qty,
    },
    templates::STARTER_TEMPLATES,
    views::{
        InventoryBatchView, InventoryItemView, InventoryLocationView, InventoryMovementView,
        InventorySupplierView, LocalInventoryChange, RestockOrderLineView, RestockOrderView,
    },
};
use crate::shared_kernel::id::OperationContext;
use chrono::{DateTime, NaiveDate, Utc};
use rusqlite::{Connection, params};
use serde_json::Value;
use std::collections::{HashMap, HashSet};

pub(super) struct IntentRow {
    pub operation_id: String,
    pub entity_type: String,
    pub entity_id: String,
    pub action: String,
    pub expected_version: i64,
    pub payload: Value,
    pub sync_status: String,
    pub code: Option<String>,
    pub created_at: i64,
}

impl IntentRow {
    pub fn is_unresolved(&self) -> bool {
        matches!(
            self.sync_status.as_str(),
            "pending" | "in_flight" | "unknown" | "retryable"
        )
    }

    pub fn is_visible_local(&self) -> bool {
        self.sync_status != "accepted"
    }

    pub fn to_change(&self) -> LocalInventoryChange {
        LocalInventoryChange {
            operation_id: self.operation_id.clone(),
            action: self.action.clone(),
            expected_version: self.expected_version,
            sync_status: self.sync_status.clone(),
            code: self.code.clone(),
        }
    }
}

pub(super) fn load_intents(
    c: &Connection,
    s: &OperationContext,
) -> rusqlite::Result<Vec<IntentRow>> {
    let mut stmt = c.prepare(
        "SELECT i.operation_id, i.entity_type, i.entity_id, i.action, i.expected_version,
                i.payload_json, COALESCE(o.status, 'pending'), o.last_error, i.created_at
         FROM inventory_local_intents i
         LEFT JOIN sync_outbox o
           ON o.operation_id = i.operation_id
          AND o.account_id = i.account_id
          AND o.user_id = i.user_id
          AND o.device_id = i.device_id
         WHERE i.account_id = ?1 AND i.user_id = ?2 AND i.device_id = ?3
         ORDER BY i.created_at ASC, i.operation_id ASC",
    )?;
    let rows = stmt
        .query_map(
            params![
                s.account_id.as_str(),
                s.user_id.as_str(),
                s.device_id.as_str()
            ],
            |r| {
                let raw_payload: String = r.get(5)?;
                let raw_err: Option<String> = r.get(7)?;
                let payload = serde_json::from_str(&raw_payload).unwrap_or(Value::Null);
                let code = raw_err.and_then(|s| serde_json::from_str::<String>(&s).ok());
                Ok(IntentRow {
                    operation_id: r.get(0)?,
                    entity_type: r.get(1)?,
                    entity_id: r.get(2)?,
                    action: r.get(3)?,
                    expected_version: r.get(4)?,
                    payload,
                    sync_status: r.get(6)?,
                    code,
                    created_at: r.get(8)?,
                })
            },
        )?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows)
}

pub(super) fn fold_locations(
    mut rows: Vec<InventoryLocationView>,
    intents: &[IntentRow],
    account_id: &str,
) -> Vec<InventoryLocationView> {
    for intent in intents
        .iter()
        .filter(|i| i.is_visible_local() && i.entity_type == "inventory_location")
    {
        let change = intent.to_change();
        if let Some(pos) = rows.iter().position(|r| r.id == intent.entity_id) {
            if intent.is_unresolved() {
                apply_location_patch(&mut rows[pos], &intent.action, &intent.payload);
                rows[pos].version += 1;
                rows[pos].is_provisional = true;
            }
            rows[pos].local_changes.push(change);
        } else if intent.action == "CreateInventoryLocation" && intent.is_unresolved() {
            rows.push(InventoryLocationView {
                id: intent.entity_id.clone(),
                account_id: account_id.to_owned(),
                name: str_field(&intent.payload, "name").unwrap_or_default(),
                description: opt_str(&intent.payload, "description"),
                status: CatalogStatus::Active,
                created_at: None,
                updated_at: None,
                version: 1,
                is_provisional: true,
                local_changes: vec![change],
            });
        }
    }
    rows.sort_by(|a, b| {
        a.name
            .to_lowercase()
            .cmp(&b.name.to_lowercase())
            .then(a.id.cmp(&b.id))
    });
    rows
}

fn apply_location_patch(row: &mut InventoryLocationView, action: &str, payload: &Value) {
    match action {
        "UpdateInventoryLocation" => {
            if let Some(name) = str_field(payload, "name") {
                row.name = name;
            }
            if payload.get("description").is_some() {
                row.description = opt_str(payload, "description");
            }
        }
        "SetInventoryLocationStatus" => {
            if let Some(st) = payload
                .get("status")
                .and_then(|v| serde_json::from_value(v.clone()).ok())
            {
                row.status = st;
            }
        }
        _ => {}
    }
}

pub(super) fn fold_suppliers(
    mut rows: Vec<InventorySupplierView>,
    intents: &[IntentRow],
    account_id: &str,
) -> Vec<InventorySupplierView> {
    for intent in intents
        .iter()
        .filter(|i| i.is_visible_local() && i.entity_type == "inventory_supplier")
    {
        let change = intent.to_change();
        if let Some(pos) = rows.iter().position(|r| r.id == intent.entity_id) {
            if intent.is_unresolved() {
                apply_supplier_patch(&mut rows[pos], &intent.action, &intent.payload);
                rows[pos].version += 1;
                rows[pos].is_provisional = true;
            }
            rows[pos].local_changes.push(change);
        } else if intent.action == "CreateInventorySupplier" && intent.is_unresolved() {
            rows.push(InventorySupplierView {
                id: intent.entity_id.clone(),
                account_id: account_id.to_owned(),
                name: str_field(&intent.payload, "name").unwrap_or_default(),
                phone_code: opt_str(&intent.payload, "phoneCode"),
                phone: opt_str(&intent.payload, "phone"),
                email: opt_str(&intent.payload, "email"),
                notes: opt_str(&intent.payload, "notes"),
                status: CatalogStatus::Active,
                created_at: None,
                updated_at: None,
                version: 1,
                is_provisional: true,
                local_changes: vec![change],
            });
        }
    }
    rows.sort_by(|a, b| {
        a.name
            .to_lowercase()
            .cmp(&b.name.to_lowercase())
            .then(a.id.cmp(&b.id))
    });
    rows
}

fn apply_supplier_patch(row: &mut InventorySupplierView, action: &str, payload: &Value) {
    match action {
        "UpdateInventorySupplier" => {
            if let Some(name) = str_field(payload, "name") {
                row.name = name;
            }
            if payload.get("phoneCode").is_some() {
                row.phone_code = opt_str(payload, "phoneCode");
            }
            if payload.get("phone").is_some() {
                row.phone = opt_str(payload, "phone");
            }
            if payload.get("email").is_some() {
                row.email = opt_str(payload, "email");
            }
            if payload.get("notes").is_some() {
                row.notes = opt_str(payload, "notes");
            }
        }
        "SetInventorySupplierStatus" => {
            if let Some(st) = payload
                .get("status")
                .and_then(|v| serde_json::from_value(v.clone()).ok())
            {
                row.status = st;
            }
        }
        _ => {}
    }
}

pub(super) fn fold_items_and_batches(
    mut items: Vec<InventoryItemView>,
    mut batches: Vec<InventoryBatchView>,
    intents: &[IntentRow],
    account_id: &str,
    today_local: NaiveDate,
) -> (Vec<InventoryItemView>, Vec<InventoryBatchView>) {
    for intent in intents.iter().filter(|i| i.is_visible_local()) {
        match intent.action.as_str() {
            "ApplyInventoryTemplate" if intent.is_unresolved() => {
                apply_template_intent(&mut items, intent, account_id);
            }
            "CreateInventoryItem" => {
                if let Some(pos) = items.iter().position(|r| r.id == intent.entity_id) {
                    items[pos].local_changes.push(intent.to_change());
                } else if intent.is_unresolved() {
                    items.push(build_provisional_item(intent, account_id));
                }
            }
            "UpdateInventoryItem"
            | "SetInventoryItemStatus"
            | "UpdateInventoryInstrumentStatus" => {
                if let Some(pos) = items.iter().position(|r| r.id == intent.entity_id) {
                    if intent.is_unresolved() {
                        apply_item_metadata_patch(&mut items[pos], &intent.action, &intent.payload);
                        items[pos].version += 1;
                        items[pos].is_provisional = true;
                    }
                    items[pos].local_changes.push(intent.to_change());
                }
            }
            "RecordInventoryUsage" => {
                apply_usage_intent(&mut items, &mut batches, intent, today_local);
            }
            "RecordInventoryWaste" => {
                apply_waste_intent(&mut items, &mut batches, intent, today_local);
            }
            "RecordInventoryRestockIn" => {
                apply_restock_in_intent(&mut items, &mut batches, intent, account_id, today_local);
            }
            "SetInventoryBatchQuarantine" if intent.is_unresolved() => {
                if let Some(b) = batches.iter_mut().find(|b| b.id == intent.entity_id) {
                    let q = intent
                        .payload
                        .get("quarantined")
                        .and_then(Value::as_bool)
                        .unwrap_or(false);
                    b.status = if q {
                        BatchStatus::Quarantined
                    } else if b.qty_remaining == 0 {
                        BatchStatus::Depleted
                    } else {
                        BatchStatus::Active
                    };
                    b.quarantine_reason = if q {
                        opt_str(&intent.payload, "reason")
                    } else {
                        None
                    };
                    b.version += 1;
                    b.is_provisional = true;
                }
            }
            "SubmitInventoryCycleCount" => {
                apply_cycle_count_intent(&mut items, &mut batches, intent, today_local);
            }
            "ReceiveInventoryRestockOrder" if intent.is_unresolved() => {
                apply_receive_order_stock_intent(
                    &mut items,
                    &mut batches,
                    intent,
                    account_id,
                    today_local,
                );
            }
            _ => {}
        }
    }

    let mut by_item: HashMap<String, Vec<InventoryBatchView>> = HashMap::new();
    for batch in &mut batches {
        if let Ok(exp) = NaiveDate::parse_from_str(&batch.expires_at, "%Y-%m-%d") {
            batch.expiry_band = classify_expiry_band(exp, today_local);
        }
        by_item
            .entry(batch.item_id.clone())
            .or_default()
            .push(batch.clone());
    }
    for item in &mut items {
        item.stock_status = compute_stock_status(item.current_qty, item.min_stock);
        item.suggested_reorder_qty =
            compute_suggested_reorder_qty(item.current_qty, item.min_stock, item.par_level);
        if item.item_kind == ItemKind::ExpirableConsumable {
            let mut list = by_item.remove(&item.id).unwrap_or_default();
            list.sort_by(|a, b| a.expires_at.cmp(&b.expires_at).then(a.id.cmp(&b.id)));
            item.batches = list;
        }
    }
    items.sort_by(|a, b| {
        a.name
            .to_lowercase()
            .cmp(&b.name.to_lowercase())
            .then(a.id.cmp(&b.id))
    });
    (items, batches)
}

fn build_provisional_item(intent: &IntentRow, account_id: &str) -> InventoryItemView {
    let p = &intent.payload;
    let current_qty = p.get("initialQty").and_then(Value::as_i64).unwrap_or(0);
    let min_stock = p.get("minStock").and_then(Value::as_i64).unwrap_or(0);
    let par_level = p.get("parLevel").and_then(Value::as_i64).unwrap_or(0);
    let item_kind: ItemKind =
        serde_json::from_value(p.get("itemKind").cloned().unwrap_or(Value::Null))
            .unwrap_or(ItemKind::Consumable);
    let instrument_status = p
        .get("instrumentStatus")
        .and_then(|v| serde_json::from_value(v.clone()).ok())
        .or_else(|| {
            (item_kind == ItemKind::ReusableInstrument).then_some(InstrumentStatus::Operational)
        });
    InventoryItemView {
        id: intent.entity_id.clone(),
        account_id: account_id.to_owned(),
        name: str_field(p, "name").unwrap_or_default(),
        sku: opt_str(p, "sku"),
        template_item_code: None,
        item_kind,
        category: serde_json::from_value(p.get("category").cloned().unwrap_or(Value::Null))
            .unwrap_or(ItemCategory::WoundCareInjection),
        counting_unit: serde_json::from_value(
            p.get("countingUnit").cloned().unwrap_or(Value::Null),
        )
        .unwrap_or(CountingUnit::Unit),
        pack_size_note: opt_str(p, "packSizeNote"),
        location_id: opt_str(p, "locationId"),
        preferred_supplier_id: opt_str(p, "preferredSupplierId"),
        current_qty,
        min_stock,
        par_level,
        stock_status: compute_stock_status(current_qty, min_stock),
        suggested_reorder_qty: compute_suggested_reorder_qty(current_qty, min_stock, par_level),
        instrument_status,
        maintenance_notes: opt_str(p, "maintenanceNotes"),
        next_maintenance_date: opt_str(p, "nextMaintenanceDate"),
        last_unit_cost: opt_str(p, "lastUnitCost"),
        cost_currency: p
            .get("costCurrency")
            .and_then(|v| serde_json::from_value(v.clone()).ok()),
        notes: opt_str(p, "notes"),
        status: CatalogStatus::Active,
        batches: vec![],
        created_at: None,
        updated_at: None,
        version: 1,
        is_provisional: true,
        local_changes: vec![intent.to_change()],
    }
}

fn apply_template_intent(items: &mut Vec<InventoryItemView>, intent: &IntentRow, account_id: &str) {
    let profiles: Vec<String> = intent
        .payload
        .get("profiles")
        .and_then(|v| serde_json::from_value(v.clone()).ok())
        .unwrap_or_default();
    let existing: HashSet<String> = items
        .iter()
        .filter_map(|i| i.template_item_code.clone())
        .collect();
    for tpl in STARTER_TEMPLATES {
        let p_str = serde_json::to_value(tpl.profile)
            .ok()
            .and_then(|v| v.as_str().map(str::to_owned))
            .unwrap_or_default();
        if !profiles.contains(&p_str) || existing.contains(tpl.template_item_code) {
            continue;
        }
        let initial_qty = if tpl.item_kind == ItemKind::ReusableInstrument {
            1
        } else {
            0
        };
        items.push(InventoryItemView {
            id: format!("tpl-{}-{}", intent.operation_id, tpl.template_item_code),
            account_id: account_id.to_owned(),
            name: tpl.name.to_owned(),
            sku: None,
            template_item_code: Some(tpl.template_item_code.to_owned()),
            item_kind: tpl.item_kind,
            category: tpl.category,
            counting_unit: tpl.counting_unit,
            pack_size_note: tpl.pack_size_note.map(str::to_owned),
            location_id: None,
            preferred_supplier_id: None,
            current_qty: initial_qty,
            min_stock: tpl.default_min_stock,
            par_level: tpl.default_par_level,
            stock_status: compute_stock_status(initial_qty, tpl.default_min_stock),
            suggested_reorder_qty: compute_suggested_reorder_qty(
                initial_qty,
                tpl.default_min_stock,
                tpl.default_par_level,
            ),
            instrument_status: (tpl.item_kind == ItemKind::ReusableInstrument)
                .then_some(InstrumentStatus::Operational),
            maintenance_notes: None,
            next_maintenance_date: None,
            last_unit_cost: None,
            cost_currency: None,
            notes: None,
            status: CatalogStatus::Active,
            batches: vec![],
            created_at: None,
            updated_at: None,
            version: 1,
            is_provisional: true,
            local_changes: vec![intent.to_change()],
        });
    }
}

fn apply_item_metadata_patch(item: &mut InventoryItemView, action: &str, p: &Value) {
    match action {
        "SetInventoryItemStatus" => {
            if let Some(st) = p
                .get("status")
                .and_then(|v| serde_json::from_value(v.clone()).ok())
            {
                item.status = st;
            }
        }
        "UpdateInventoryInstrumentStatus" => {
            if let Some(st) = p
                .get("instrumentStatus")
                .and_then(|v| serde_json::from_value(v.clone()).ok())
            {
                item.instrument_status = Some(st);
            }
            if p.get("maintenanceNotes").is_some() {
                item.maintenance_notes = opt_str(p, "maintenanceNotes");
            }
            if p.get("nextMaintenanceDate").is_some() {
                item.next_maintenance_date = opt_str(p, "nextMaintenanceDate");
            }
        }
        "UpdateInventoryItem" => {
            if let Some(name) = str_field(p, "name") {
                item.name = name;
            }
            if p.get("sku").is_some() {
                item.sku = opt_str(p, "sku");
            }
            if let Some(cat) = p
                .get("category")
                .and_then(|v| serde_json::from_value(v.clone()).ok())
            {
                item.category = cat;
            }
            if let Some(unit) = p
                .get("countingUnit")
                .and_then(|v| serde_json::from_value(v.clone()).ok())
            {
                item.counting_unit = unit;
            }
            if p.get("packSizeNote").is_some() {
                item.pack_size_note = opt_str(p, "packSizeNote");
            }
            if let Some(min_stock) = p.get("minStock").and_then(Value::as_i64) {
                item.min_stock = min_stock;
            }
            if let Some(par_level) = p.get("parLevel").and_then(Value::as_i64) {
                item.par_level = par_level;
            }
            if p.get("locationId").is_some() {
                item.location_id = opt_str(p, "locationId");
            }
            if p.get("preferredSupplierId").is_some() {
                item.preferred_supplier_id = opt_str(p, "preferredSupplierId");
            }
            if p.get("maintenanceNotes").is_some() {
                item.maintenance_notes = opt_str(p, "maintenanceNotes");
            }
            if p.get("nextMaintenanceDate").is_some() {
                item.next_maintenance_date = opt_str(p, "nextMaintenanceDate");
            }
            if p.get("notes").is_some() {
                item.notes = opt_str(p, "notes");
            }
        }
        _ => {}
    }
}

fn apply_usage_intent(
    items: &mut [InventoryItemView],
    batches: &mut [InventoryBatchView],
    intent: &IntentRow,
    today_local: NaiveDate,
) {
    let Some(item) = items.iter_mut().find(|i| i.id == intent.entity_id) else {
        return;
    };
    if intent.is_unresolved() {
        let qty = intent
            .payload
            .get("qty")
            .and_then(Value::as_i64)
            .unwrap_or(0);
        item.current_qty = (item.current_qty - qty).max(0);
        item.version += 1;
        if item.item_kind == ItemKind::ExpirableConsumable {
            deduct_local_batches(
                batches,
                &item.id,
                qty,
                opt_str(&intent.payload, "batchId"),
                today_local,
            );
        }
        item.is_provisional = true;
    }
    item.local_changes.push(intent.to_change());
}

fn apply_waste_intent(
    items: &mut [InventoryItemView],
    batches: &mut [InventoryBatchView],
    intent: &IntentRow,
    today_local: NaiveDate,
) {
    let Some(item) = items.iter_mut().find(|i| i.id == intent.entity_id) else {
        return;
    };
    if intent.is_unresolved() {
        let qty = intent
            .payload
            .get("qty")
            .and_then(Value::as_i64)
            .unwrap_or(0);
        let kind = str_field(&intent.payload, "kind").unwrap_or_default();
        item.current_qty = (item.current_qty - qty).max(0);
        item.version += 1;
        if let Some(batch_id) = opt_str(&intent.payload, "batchId") {
            deduct_local_batches(batches, &item.id, qty, Some(batch_id), today_local);
        } else if item.item_kind == ItemKind::ExpirableConsumable {
            deduct_waste_local_batches(batches, &item.id, qty, &kind, today_local);
        }
        item.is_provisional = true;
    }
    item.local_changes.push(intent.to_change());
}

fn apply_restock_in_intent(
    items: &mut [InventoryItemView],
    batches: &mut Vec<InventoryBatchView>,
    intent: &IntentRow,
    account_id: &str,
    today_local: NaiveDate,
) {
    let Some(item) = items.iter_mut().find(|i| i.id == intent.entity_id) else {
        return;
    };
    if intent.is_unresolved() {
        let qty = intent
            .payload
            .get("qty")
            .and_then(Value::as_i64)
            .unwrap_or(0);
        item.current_qty += qty;
        item.version += 1;
        if let Some(cost) = opt_str(&intent.payload, "unitCost") {
            item.last_unit_cost = Some(cost);
            item.cost_currency = intent
                .payload
                .get("costCurrency")
                .and_then(|v| serde_json::from_value(v.clone()).ok());
        }
        if item.item_kind == ItemKind::ExpirableConsumable
            && let (Some(code), Some(exp)) = (
                opt_str(&intent.payload, "batchCode"),
                opt_str(&intent.payload, "expiresAt"),
            )
        {
            upsert_local_batch(
                batches,
                account_id,
                &item.id,
                &intent.operation_id,
                &code,
                &exp,
                qty,
                today_local,
            );
        }
        item.is_provisional = true;
    }
    item.local_changes.push(intent.to_change());
}

fn apply_cycle_count_intent(
    items: &mut [InventoryItemView],
    batches: &mut [InventoryBatchView],
    intent: &IntentRow,
    today_local: NaiveDate,
) {
    let Some(entries) = intent.payload.get("entries").and_then(Value::as_array) else {
        return;
    };
    for entry in entries {
        let Some(item_id) = str_field(entry, "itemId") else {
            continue;
        };
        let Some(counted) = entry.get("countedQty").and_then(Value::as_i64) else {
            continue;
        };
        if let Some(item) = items.iter_mut().find(|i| i.id == item_id) {
            if intent.is_unresolved() {
                if item.item_kind == ItemKind::ExpirableConsumable && counted < item.current_qty {
                    deduct_waste_local_batches(
                        batches,
                        &item.id,
                        item.current_qty - counted,
                        "cycle_count_shortage",
                        today_local,
                    );
                }
                item.current_qty = counted;
                item.version += 1;
                item.is_provisional = true;
            }
            item.local_changes.push(intent.to_change());
        }
    }
}

fn apply_receive_order_stock_intent(
    items: &mut [InventoryItemView],
    batches: &mut Vec<InventoryBatchView>,
    intent: &IntentRow,
    account_id: &str,
    today_local: NaiveDate,
) {
    let Some(lines) = intent.payload.get("lines").and_then(Value::as_array) else {
        return;
    };
    for line in lines {
        let Some(item_id) = str_field(line, "itemId") else {
            continue;
        };
        let received = line.get("receivedQty").and_then(Value::as_i64).unwrap_or(0);
        if let Some(item) = items.iter_mut().find(|i| i.id == item_id) {
            item.current_qty += received;
            item.version += 1;
            if let Some(cost) = opt_str(line, "unitCost") {
                item.last_unit_cost = Some(cost);
                item.cost_currency = line
                    .get("costCurrency")
                    .and_then(|v| serde_json::from_value(v.clone()).ok());
            }
            if item.item_kind == ItemKind::ExpirableConsumable
                && received > 0
                && let (Some(code), Some(exp)) =
                    (opt_str(line, "batchCode"), opt_str(line, "expiresAt"))
            {
                upsert_local_batch(
                    batches,
                    account_id,
                    &item.id,
                    &intent.operation_id,
                    &code,
                    &exp,
                    received,
                    today_local,
                );
            }
            item.is_provisional = true;
        }
    }
}

fn deduct_waste_local_batches(
    batches: &mut [InventoryBatchView],
    item_id: &str,
    qty: i64,
    mode: &str,
    today_local: NaiveDate,
) {
    let mut indices: Vec<usize> = batches
        .iter()
        .enumerate()
        .filter(|(_, b)| {
            if b.item_id != item_id || b.qty_remaining <= 0 {
                return false;
            }
            if mode == "waste_expired" {
                NaiveDate::parse_from_str(&b.expires_at, "%Y-%m-%d").is_ok_and(|d| d < today_local)
            } else {
                true
            }
        })
        .map(|(idx, _)| idx)
        .collect();
    indices.sort_by(|&a, &b| {
        let rank_a = if mode == "waste_damaged" {
            u8::from(batches[a].status != BatchStatus::Quarantined)
        } else {
            u8::from(batches[a].status != BatchStatus::Active)
        };
        let rank_b = if mode == "waste_damaged" {
            u8::from(batches[b].status != BatchStatus::Quarantined)
        } else {
            u8::from(batches[b].status != BatchStatus::Active)
        };
        rank_a
            .cmp(&rank_b)
            .then_with(|| batches[a].expires_at.cmp(&batches[b].expires_at))
            .then_with(|| batches[a].id.cmp(&batches[b].id))
    });
    let mut rem = qty;
    for idx in indices {
        if rem == 0 {
            break;
        }
        let take = rem.min(batches[idx].qty_remaining);
        batches[idx].qty_remaining -= take;
        if batches[idx].qty_remaining == 0 {
            batches[idx].status = BatchStatus::Depleted;
        }
        batches[idx].version += 1;
        batches[idx].is_provisional = true;
        rem -= take;
    }
}

fn deduct_local_batches(
    batches: &mut [InventoryBatchView],
    item_id: &str,
    qty: i64,
    explicit_batch_id: Option<String>,
    today_local: NaiveDate,
) {
    if let Some(bid) = explicit_batch_id {
        if let Some(b) = batches.iter_mut().find(|b| b.id == bid) {
            b.qty_remaining = (b.qty_remaining - qty).max(0);
            if b.qty_remaining == 0 {
                b.status = BatchStatus::Depleted;
            }
            b.is_provisional = true;
        }
        return;
    }
    let mut indices: Vec<usize> = batches
        .iter()
        .enumerate()
        .filter(|(_, b)| {
            b.item_id == item_id
                && b.status == BatchStatus::Active
                && b.qty_remaining > 0
                && NaiveDate::parse_from_str(&b.expires_at, "%Y-%m-%d")
                    .is_ok_and(|d| d >= today_local)
        })
        .map(|(idx, _)| idx)
        .collect();
    indices.sort_by(|&a, &b| batches[a].expires_at.cmp(&batches[b].expires_at));
    let mut rem = qty;
    for idx in indices {
        if rem == 0 {
            break;
        }
        let take = rem.min(batches[idx].qty_remaining);
        batches[idx].qty_remaining -= take;
        if batches[idx].qty_remaining == 0 {
            batches[idx].status = BatchStatus::Depleted;
        }
        batches[idx].is_provisional = true;
        rem -= take;
    }
}

#[allow(clippy::too_many_arguments)]
fn upsert_local_batch(
    batches: &mut Vec<InventoryBatchView>,
    account_id: &str,
    item_id: &str,
    op_id: &str,
    code: &str,
    expires_at: &str,
    qty: i64,
    today_local: NaiveDate,
) {
    if let Some(b) = batches
        .iter_mut()
        .find(|b| b.item_id == item_id && b.batch_code == code && b.expires_at == expires_at)
    {
        b.qty_remaining += qty;
        b.status = BatchStatus::Active;
        b.quarantine_reason = None;
        b.version += 1;
        b.is_provisional = true;
        return;
    }
    let band = NaiveDate::parse_from_str(expires_at, "%Y-%m-%d")
        .map_or(ExpiryBand::Valid, |d| classify_expiry_band(d, today_local));
    batches.push(InventoryBatchView {
        id: format!("loc-{op_id}-{code}"),
        account_id: account_id.to_owned(),
        item_id: item_id.to_owned(),
        batch_code: code.to_owned(),
        expires_at: expires_at.to_owned(),
        qty_remaining: qty,
        status: BatchStatus::Active,
        expiry_band: band,
        quarantine_reason: None,
        created_at: None,
        updated_at: None,
        version: 1,
        is_provisional: true,
    });
}

pub(super) fn fold_orders(
    mut rows: Vec<RestockOrderView>,
    intents: &[IntentRow],
    account_id: &str,
    user_id: &str,
) -> Vec<RestockOrderView> {
    for intent in intents
        .iter()
        .filter(|i| i.is_visible_local() && i.entity_type == "inventory_restock_order")
    {
        let change = intent.to_change();
        if let Some(pos) = rows.iter().position(|r| r.id == intent.entity_id) {
            if intent.is_unresolved() {
                apply_order_patch(
                    &mut rows[pos],
                    &intent.action,
                    &intent.payload,
                    &intent.operation_id,
                );
                rows[pos].version += 1;
                rows[pos].is_provisional = true;
            }
            rows[pos].local_changes.push(change);
        } else if intent.action == "CreateInventoryRestockOrder" && intent.is_unresolved() {
            let lines = intent
                .payload
                .get("lines")
                .and_then(Value::as_array)
                .map(|arr| {
                    arr.iter()
                        .enumerate()
                        .map(|(idx, line)| RestockOrderLineView {
                            id: format!("line-{}-{idx}", intent.operation_id),
                            item_id: str_field(line, "itemId").unwrap_or_default(),
                            requested_qty: line
                                .get("requestedQty")
                                .and_then(Value::as_i64)
                                .unwrap_or(1),
                            received_qty: 0,
                            unit_cost: None,
                            cost_currency: None,
                            batch_code: None,
                            expires_at: None,
                        })
                        .collect()
                })
                .unwrap_or_default();
            rows.push(RestockOrderView {
                id: intent.entity_id.clone(),
                account_id: account_id.to_owned(),
                supplier_id: opt_str(&intent.payload, "supplierId"),
                status: RestockOrderStatus::Draft,
                notes: opt_str(&intent.payload, "notes"),
                ordered_at: None,
                received_at: None,
                created_by_user_id: user_id.to_owned(),
                lines,
                created_at: None,
                updated_at: None,
                version: 1,
                is_provisional: true,
                local_changes: vec![change],
            });
        }
    }
    rows.sort_by(|a, b| b.id.cmp(&a.id));
    rows
}

fn apply_order_patch(
    order: &mut RestockOrderView,
    action: &str,
    payload: &Value,
    operation_id: &str,
) {
    match action {
        "MarkInventoryRestockOrderSent" => order.status = RestockOrderStatus::Sent,
        "CancelInventoryRestockOrder" => order.status = RestockOrderStatus::Cancelled,
        "ReceiveInventoryRestockOrder" => {
            order.status = RestockOrderStatus::Received;
            if let Some(lines) = payload.get("lines").and_then(Value::as_array) {
                for input in lines {
                    if let Some(item_id) = str_field(input, "itemId")
                        && let Some(target) = order.lines.iter_mut().find(|l| l.item_id == item_id)
                    {
                        target.received_qty = input
                            .get("receivedQty")
                            .and_then(Value::as_i64)
                            .unwrap_or(0);
                        target.unit_cost = opt_str(input, "unitCost");
                        target.cost_currency = input
                            .get("costCurrency")
                            .and_then(|v| serde_json::from_value(v.clone()).ok());
                        target.batch_code = opt_str(input, "batchCode");
                        target.expires_at = opt_str(input, "expiresAt");
                    }
                }
            }
        }
        "UpdateInventoryRestockOrder" => {
            if payload.get("supplierId").is_some() {
                order.supplier_id = opt_str(payload, "supplierId");
            }
            if payload.get("notes").is_some() {
                order.notes = opt_str(payload, "notes");
            }
            if let Some(lines) = payload.get("lines").and_then(Value::as_array) {
                order.lines = lines
                    .iter()
                    .enumerate()
                    .map(|(idx, line)| RestockOrderLineView {
                        id: format!("line-{operation_id}-{idx}"),
                        item_id: str_field(line, "itemId").unwrap_or_default(),
                        requested_qty: line
                            .get("requestedQty")
                            .and_then(Value::as_i64)
                            .unwrap_or(1),
                        received_qty: 0,
                        unit_cost: None,
                        cost_currency: None,
                        batch_code: None,
                        expires_at: None,
                    })
                    .collect();
            }
        }
        _ => {}
    }
}

pub(super) fn fold_provisional_movements(
    mut rows: Vec<InventoryMovementView>,
    intents: &[IntentRow],
    account_id: &str,
    user_id: &str,
    item_id: &str,
    accepted_qty: i64,
) -> Vec<InventoryMovementView> {
    let mut running_qty = accepted_qty;
    for intent in intents.iter().filter(|i| i.is_unresolved()) {
        let ts = DateTime::<Utc>::from_timestamp_millis(intent.created_at)
            .unwrap_or_default()
            .to_rfc3339();
        match intent.action.as_str() {
            "CreateInventoryItem" if intent.entity_id == item_id => {
                let init_qty = intent
                    .payload
                    .get("initialQty")
                    .and_then(Value::as_i64)
                    .unwrap_or(0);
                running_qty = init_qty;
                if init_qty > 0 {
                    rows.insert(
                        0,
                        InventoryMovementView {
                            id: intent.operation_id.clone(),
                            account_id: account_id.to_owned(),
                            item_id: item_id.to_owned(),
                            batch_id: None,
                            restock_order_id: None,
                            movement_kind: MovementKind::PurchaseIn,
                            qty_delta: init_qty,
                            qty_before: 0,
                            qty_after: init_qty,
                            unit_cost: opt_str(&intent.payload, "lastUnitCost"),
                            cost_currency: intent
                                .payload
                                .get("costCurrency")
                                .and_then(|v| serde_json::from_value(v.clone()).ok()),
                            reason: Some("Stock inicial".to_owned()),
                            actor_user_id: user_id.to_owned(),
                            occurred_at: ts.clone(),
                            created_at: ts,
                            is_provisional: true,
                        },
                    );
                }
            }
            "RecordInventoryUsage" if intent.entity_id == item_id => {
                let qty = intent
                    .payload
                    .get("qty")
                    .and_then(Value::as_i64)
                    .unwrap_or(0);
                let qty_before = running_qty;
                let qty_after = (running_qty - qty).max(0);
                running_qty = qty_after;
                rows.insert(
                    0,
                    InventoryMovementView {
                        id: intent.operation_id.clone(),
                        account_id: account_id.to_owned(),
                        item_id: item_id.to_owned(),
                        batch_id: opt_str(&intent.payload, "batchId"),
                        restock_order_id: None,
                        movement_kind: MovementKind::UsageOut,
                        qty_delta: -qty,
                        qty_before,
                        qty_after,
                        unit_cost: None,
                        cost_currency: None,
                        reason: opt_str(&intent.payload, "reason"),
                        actor_user_id: user_id.to_owned(),
                        occurred_at: ts.clone(),
                        created_at: ts,
                        is_provisional: true,
                    },
                );
            }
            "RecordInventoryRestockIn" if intent.entity_id == item_id => {
                let qty = intent
                    .payload
                    .get("qty")
                    .and_then(Value::as_i64)
                    .unwrap_or(0);
                let qty_before = running_qty;
                let qty_after = running_qty + qty;
                running_qty = qty_after;
                rows.insert(
                    0,
                    InventoryMovementView {
                        id: intent.operation_id.clone(),
                        account_id: account_id.to_owned(),
                        item_id: item_id.to_owned(),
                        batch_id: opt_str(&intent.payload, "batchId"),
                        restock_order_id: None,
                        movement_kind: MovementKind::PurchaseIn,
                        qty_delta: qty,
                        qty_before,
                        qty_after,
                        unit_cost: opt_str(&intent.payload, "unitCost"),
                        cost_currency: intent
                            .payload
                            .get("costCurrency")
                            .and_then(|v| serde_json::from_value(v.clone()).ok()),
                        reason: opt_str(&intent.payload, "reason"),
                        actor_user_id: user_id.to_owned(),
                        occurred_at: ts.clone(),
                        created_at: ts,
                        is_provisional: true,
                    },
                );
            }
            "RecordInventoryWaste" if intent.entity_id == item_id => {
                let kind = intent
                    .payload
                    .get("kind")
                    .and_then(|v| serde_json::from_value(v.clone()).ok())
                    .unwrap_or(MovementKind::WasteDamaged);
                let qty = intent
                    .payload
                    .get("qty")
                    .and_then(Value::as_i64)
                    .unwrap_or(0);
                let qty_before = running_qty;
                let qty_after = (running_qty - qty).max(0);
                running_qty = qty_after;
                rows.insert(
                    0,
                    InventoryMovementView {
                        id: intent.operation_id.clone(),
                        account_id: account_id.to_owned(),
                        item_id: item_id.to_owned(),
                        batch_id: opt_str(&intent.payload, "batchId"),
                        restock_order_id: None,
                        movement_kind: kind,
                        qty_delta: -qty,
                        qty_before,
                        qty_after,
                        unit_cost: None,
                        cost_currency: None,
                        reason: opt_str(&intent.payload, "reason"),
                        actor_user_id: user_id.to_owned(),
                        occurred_at: ts.clone(),
                        created_at: ts,
                        is_provisional: true,
                    },
                );
            }
            "UpdateInventoryInstrumentStatus" if intent.entity_id == item_id => {
                rows.insert(
                    0,
                    InventoryMovementView {
                        id: intent.operation_id.clone(),
                        account_id: account_id.to_owned(),
                        item_id: item_id.to_owned(),
                        batch_id: None,
                        restock_order_id: None,
                        movement_kind: MovementKind::InstrumentStatusChange,
                        qty_delta: 0,
                        qty_before: running_qty,
                        qty_after: running_qty,
                        unit_cost: None,
                        cost_currency: None,
                        reason: opt_str(&intent.payload, "maintenanceNotes"),
                        actor_user_id: user_id.to_owned(),
                        occurred_at: ts.clone(),
                        created_at: ts,
                        is_provisional: true,
                    },
                );
            }
            "SubmitInventoryCycleCount" => {
                if let Some(entries) = intent.payload.get("entries").and_then(Value::as_array)
                    && let Some(entry) = entries
                        .iter()
                        .find(|e| e.get("itemId").and_then(Value::as_str) == Some(item_id))
                    && let Some(counted) = entry.get("countedQty").and_then(Value::as_i64)
                {
                    let delta = counted - running_qty;
                    if delta != 0 {
                        let qty_before = running_qty;
                        running_qty = counted;
                        rows.insert(
                            0,
                            InventoryMovementView {
                                id: intent.operation_id.clone(),
                                account_id: account_id.to_owned(),
                                item_id: item_id.to_owned(),
                                batch_id: None,
                                restock_order_id: None,
                                movement_kind: MovementKind::CycleCountAdjustment,
                                qty_delta: delta,
                                qty_before,
                                qty_after: counted,
                                unit_cost: None,
                                cost_currency: None,
                                reason: opt_str(&intent.payload, "reason"),
                                actor_user_id: user_id.to_owned(),
                                occurred_at: ts.clone(),
                                created_at: ts,
                                is_provisional: true,
                            },
                        );
                    }
                }
            }
            "ReceiveInventoryRestockOrder" => {
                if let Some(lines) = intent.payload.get("lines").and_then(Value::as_array)
                    && let Some(line) = lines
                        .iter()
                        .find(|l| l.get("itemId").and_then(Value::as_str) == Some(item_id))
                    && let Some(qty) = line.get("receivedQty").and_then(Value::as_i64)
                    && qty > 0
                {
                    let qty_before = running_qty;
                    let qty_after = running_qty + qty;
                    running_qty = qty_after;
                    rows.insert(
                        0,
                        InventoryMovementView {
                            id: format!("{}-{}", intent.operation_id, item_id),
                            account_id: account_id.to_owned(),
                            item_id: item_id.to_owned(),
                            batch_id: None,
                            restock_order_id: Some(intent.entity_id.clone()),
                            movement_kind: MovementKind::PurchaseIn,
                            qty_delta: qty,
                            qty_before,
                            qty_after,
                            unit_cost: opt_str(line, "unitCost"),
                            cost_currency: line
                                .get("costCurrency")
                                .and_then(|v| serde_json::from_value(v.clone()).ok()),
                            reason: Some("Recepción de pedido".to_owned()),
                            actor_user_id: user_id.to_owned(),
                            occurred_at: ts.clone(),
                            created_at: ts,
                            is_provisional: true,
                        },
                    );
                }
            }
            _ => {}
        }
    }
    rows
}

fn str_field(value: &Value, key: &str) -> Option<String> {
    value.get(key).and_then(Value::as_str).map(str::to_owned)
}

fn opt_str(value: &Value, key: &str) -> Option<String> {
    value.get(key).and_then(Value::as_str).map(str::to_owned)
}
