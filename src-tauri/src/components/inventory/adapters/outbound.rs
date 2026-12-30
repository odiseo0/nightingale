//! SQLite storage & outbox enqueueing for Practice Inventory (`D44`).

use super::{
    intents::{
        fold_items_and_batches, fold_locations, fold_orders, fold_provisional_movements,
        fold_suppliers, load_intents,
    },
    projector::prune_accepted_intents,
};
use crate::{
    components::{
        identity::{
            domain::AccountAccess,
            repository::{AccessStore, SqliteAccessStore},
        },
        inventory::{
            domain::{
                CatalogStatus, CountingUnit, InventoryError, InventoryResult, ItemKind,
                classify_expiry_band, compute_stock_status, compute_suggested_reorder_qty,
            },
            views::{
                InventoryBatchView, InventoryItemView, InventoryLocationView,
                InventoryMovementView, InventoryMutationResult, InventorySupplierView,
                RestockOrderLineView, RestockOrderView,
            },
        },
        sync::{
            adapters::outbound::SqliteOperationStore, application::record_operation,
            domain::NewOperation,
        },
    },
    shared_kernel::{
        Clock, IdGenerator,
        id::{OperationContext, OperationId},
    },
};
use chrono::NaiveDate;
use rusqlite::{Connection, TransactionBehavior, params};
use serde_json::Value;
use std::collections::BTreeSet;

pub struct SqliteInventoryRepository<'a> {
    pub connection: &'a mut Connection,
}

fn storage_error(error: impl std::fmt::Display) -> InventoryError {
    InventoryError::new("INTERNAL_ERROR", &error.to_string())
}

fn parse_json_enum<T: serde::de::DeserializeOwned>(raw: &str) -> rusqlite::Result<T> {
    serde_json::from_value(Value::String(raw.to_owned())).map_err(|e| {
        rusqlite::Error::FromSqlConversionFailure(0, rusqlite::types::Type::Text, Box::new(e))
    })
}

pub(crate) fn today_local_in_tz(clock: &impl Clock, time_zone: &str) -> NaiveDate {
    let millis = clock
        .now()
        .duration_since(std::time::UNIX_EPOCH)
        .ok()
        .and_then(|d| i64::try_from(d.as_millis()).ok())
        .unwrap_or(0);
    let ts = jiff::Timestamp::from_millisecond(millis).unwrap_or(jiff::Timestamp::UNIX_EPOCH);
    let tz = jiff::tz::TimeZone::get(time_zone).unwrap_or(jiff::tz::TimeZone::UTC);
    let d = ts.to_zoned(tz).date();
    NaiveDate::from_ymd_opt(i32::from(d.year()), d.month() as u32, d.day() as u32)
        .unwrap_or_default()
}

fn collect_referenced_ids(entity_id: &str, payload: &Value) -> BTreeSet<String> {
    let mut ids = BTreeSet::new();
    if !entity_id.trim().is_empty() {
        ids.insert(entity_id.trim().to_owned());
    }
    for key in [
        "locationId",
        "preferredSupplierId",
        "supplierId",
        "itemId",
        "batchId",
        "restockOrderId",
    ] {
        if let Some(value) = payload.get(key).and_then(Value::as_str)
            && !value.trim().is_empty()
        {
            ids.insert(value.trim().to_owned());
        }
    }
    for array_key in ["lines", "entries"] {
        if let Some(rows) = payload.get(array_key).and_then(Value::as_array) {
            for row in rows {
                if let Some(item_id) = row.get("itemId").and_then(Value::as_str)
                    && !item_id.trim().is_empty()
                {
                    ids.insert(item_id.trim().to_owned());
                }
            }
        }
    }
    ids
}

fn read_accepted_locations(
    c: &Connection,
    s: &OperationContext,
) -> InventoryResult<Vec<InventoryLocationView>> {
    let mut stmt = c
        .prepare(
            "SELECT location_id,name,description,status,created_at,updated_at,version
             FROM inventory_locations_view
             WHERE account_id=?1 AND user_id=?2 AND device_id=?3",
        )
        .map_err(storage_error)?;
    let rows = stmt
        .query_map(
            params![
                s.account_id.as_str(),
                s.user_id.as_str(),
                s.device_id.as_str()
            ],
            |r| {
                let status_raw: String = r.get(3)?;
                Ok(InventoryLocationView {
                    id: r.get(0)?,
                    account_id: s.account_id.as_str().to_owned(),
                    name: r.get(1)?,
                    description: r.get(2)?,
                    status: parse_json_enum(&status_raw)?,
                    created_at: r.get(4)?,
                    updated_at: r.get(5)?,
                    version: r.get(6)?,
                    is_provisional: false,
                    local_changes: vec![],
                })
            },
        )
        .map_err(storage_error)?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(storage_error)?;
    Ok(rows)
}

fn read_accepted_suppliers(
    c: &Connection,
    s: &OperationContext,
) -> InventoryResult<Vec<InventorySupplierView>> {
    let mut stmt = c
        .prepare(
            "SELECT supplier_id,name,phone_code,phone,email,notes,status,created_at,updated_at,version
             FROM inventory_suppliers_view
             WHERE account_id=?1 AND user_id=?2 AND device_id=?3",
        )
        .map_err(storage_error)?;
    let rows = stmt
        .query_map(
            params![
                s.account_id.as_str(),
                s.user_id.as_str(),
                s.device_id.as_str()
            ],
            |r| {
                let status_raw: String = r.get(6)?;
                Ok(InventorySupplierView {
                    id: r.get(0)?,
                    account_id: s.account_id.as_str().to_owned(),
                    name: r.get(1)?,
                    phone_code: r.get(2)?,
                    phone: r.get(3)?,
                    email: r.get(4)?,
                    notes: r.get(5)?,
                    status: parse_json_enum(&status_raw)?,
                    created_at: r.get(7)?,
                    updated_at: r.get(8)?,
                    version: r.get(9)?,
                    is_provisional: false,
                    local_changes: vec![],
                })
            },
        )
        .map_err(storage_error)?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(storage_error)?;
    Ok(rows)
}

fn read_accepted_batches(
    c: &Connection,
    s: &OperationContext,
    today: NaiveDate,
) -> InventoryResult<Vec<InventoryBatchView>> {
    let mut stmt = c
        .prepare(
            "SELECT batch_id,item_id,batch_code,expires_at,qty_remaining,status,quarantine_reason,created_at,updated_at,version
             FROM inventory_batches_view
             WHERE account_id=?1 AND user_id=?2 AND device_id=?3",
        )
        .map_err(storage_error)?;
    let rows = stmt
        .query_map(
            params![
                s.account_id.as_str(),
                s.user_id.as_str(),
                s.device_id.as_str()
            ],
            |r| {
                let expires_at: String = r.get(3)?;
                let status_raw: String = r.get(5)?;
                let band = NaiveDate::parse_from_str(&expires_at, "%Y-%m-%d")
                    .map_or(super::super::domain::ExpiryBand::Valid, |d| {
                        classify_expiry_band(d, today)
                    });
                Ok(InventoryBatchView {
                    id: r.get(0)?,
                    account_id: s.account_id.as_str().to_owned(),
                    item_id: r.get(1)?,
                    batch_code: r.get(2)?,
                    expires_at,
                    qty_remaining: r.get(4)?,
                    status: parse_json_enum(&status_raw)?,
                    expiry_band: band,
                    quarantine_reason: r.get(6)?,
                    created_at: r.get(7)?,
                    updated_at: r.get(8)?,
                    version: r.get(9)?,
                    is_provisional: false,
                })
            },
        )
        .map_err(storage_error)?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(storage_error)?;
    Ok(rows)
}

fn read_accepted_items(
    c: &Connection,
    s: &OperationContext,
) -> InventoryResult<Vec<InventoryItemView>> {
    let mut stmt = c
        .prepare(
            "SELECT item_id,name,sku,template_item_code,item_kind,category,counting_unit,
                    pack_size_note,location_id,preferred_supplier_id,current_qty,min_stock,
                    par_level,instrument_status,maintenance_notes,next_maintenance_date,
                    last_unit_cost,cost_currency,notes,status,created_at,updated_at,version
             FROM inventory_items_view
             WHERE account_id=?1 AND user_id=?2 AND device_id=?3",
        )
        .map_err(storage_error)?;
    let rows = stmt
        .query_map(
            params![
                s.account_id.as_str(),
                s.user_id.as_str(),
                s.device_id.as_str()
            ],
            |r| {
                let item_kind: ItemKind = parse_json_enum(&r.get::<_, String>(4)?)?;
                let category = parse_json_enum(&r.get::<_, String>(5)?)?;
                let counting_unit: CountingUnit = parse_json_enum(&r.get::<_, String>(6)?)?;
                let current_qty: i64 = r.get(10)?;
                let min_stock: i64 = r.get(11)?;
                let par_level: i64 = r.get(12)?;
                let inst_status = r
                    .get::<_, Option<String>>(13)?
                    .map(|s| parse_json_enum(&s))
                    .transpose()?;
                let cost_currency = r
                    .get::<_, Option<String>>(17)?
                    .map(|s| parse_json_enum(&s))
                    .transpose()?;
                let status: CatalogStatus = parse_json_enum(&r.get::<_, String>(19)?)?;
                Ok(InventoryItemView {
                    id: r.get(0)?,
                    account_id: s.account_id.as_str().to_owned(),
                    name: r.get(1)?,
                    sku: r.get(2)?,
                    template_item_code: r.get(3)?,
                    item_kind,
                    category,
                    counting_unit,
                    pack_size_note: r.get(7)?,
                    location_id: r.get(8)?,
                    preferred_supplier_id: r.get(9)?,
                    current_qty,
                    min_stock,
                    par_level,
                    stock_status: compute_stock_status(current_qty, min_stock),
                    suggested_reorder_qty: compute_suggested_reorder_qty(
                        current_qty,
                        min_stock,
                        par_level,
                    ),
                    instrument_status: inst_status,
                    maintenance_notes: r.get(14)?,
                    next_maintenance_date: r.get(15)?,
                    last_unit_cost: r.get(16)?,
                    cost_currency,
                    notes: r.get(18)?,
                    status,
                    batches: vec![],
                    created_at: r.get(20)?,
                    updated_at: r.get(21)?,
                    version: r.get(22)?,
                    is_provisional: false,
                    local_changes: vec![],
                })
            },
        )
        .map_err(storage_error)?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(storage_error)?;
    Ok(rows)
}

fn read_accepted_movements(
    c: &Connection,
    s: &OperationContext,
    item_id: &str,
) -> InventoryResult<Vec<InventoryMovementView>> {
    let mut stmt = c
        .prepare(
            "SELECT movement_id,item_id,batch_id,restock_order_id,movement_kind,qty_delta,
                    qty_before,qty_after,unit_cost,cost_currency,reason,actor_user_id,
                    occurred_at,created_at
             FROM inventory_movements_view
             WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND item_id=?4
             ORDER BY occurred_at DESC, movement_id DESC",
        )
        .map_err(storage_error)?;
    let rows = stmt
        .query_map(
            params![
                s.account_id.as_str(),
                s.user_id.as_str(),
                s.device_id.as_str(),
                item_id
            ],
            |r| {
                let kind = parse_json_enum(&r.get::<_, String>(4)?)?;
                let cost_currency = r
                    .get::<_, Option<String>>(9)?
                    .map(|s| parse_json_enum(&s))
                    .transpose()?;
                Ok(InventoryMovementView {
                    id: r.get(0)?,
                    account_id: s.account_id.as_str().to_owned(),
                    item_id: r.get(1)?,
                    batch_id: r.get(2)?,
                    restock_order_id: r.get(3)?,
                    movement_kind: kind,
                    qty_delta: r.get(5)?,
                    qty_before: r.get(6)?,
                    qty_after: r.get(7)?,
                    unit_cost: r.get(8)?,
                    cost_currency,
                    reason: r.get(10)?,
                    actor_user_id: r.get(11)?,
                    occurred_at: r.get(12)?,
                    created_at: r.get(13)?,
                    is_provisional: false,
                })
            },
        )
        .map_err(storage_error)?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(storage_error)?;
    Ok(rows)
}

fn read_accepted_orders(
    c: &Connection,
    s: &OperationContext,
) -> InventoryResult<Vec<RestockOrderView>> {
    let mut stmt = c
        .prepare(
            "SELECT order_id,supplier_id,status,notes,ordered_at,received_at,
                    created_by_user_id,lines_json,created_at,updated_at,version
             FROM inventory_restock_orders_view
             WHERE account_id=?1 AND user_id=?2 AND device_id=?3",
        )
        .map_err(storage_error)?;
    let rows = stmt
        .query_map(
            params![
                s.account_id.as_str(),
                s.user_id.as_str(),
                s.device_id.as_str()
            ],
            |r| {
                let status = parse_json_enum(&r.get::<_, String>(2)?)?;
                let lines_raw: String = r.get(7)?;
                let lines: Vec<RestockOrderLineView> =
                    serde_json::from_str(&lines_raw).unwrap_or_default();
                Ok(RestockOrderView {
                    id: r.get(0)?,
                    account_id: s.account_id.as_str().to_owned(),
                    supplier_id: r.get(1)?,
                    status,
                    notes: r.get(3)?,
                    ordered_at: r.get(4)?,
                    received_at: r.get(5)?,
                    created_by_user_id: r.get(6)?,
                    lines,
                    created_at: r.get(8)?,
                    updated_at: r.get(9)?,
                    version: r.get(10)?,
                    is_provisional: false,
                    local_changes: vec![],
                })
            },
        )
        .map_err(storage_error)?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(storage_error)?;
    Ok(rows)
}

impl SqliteInventoryRepository<'_> {
    pub fn today_local_for_account(&self, s: &OperationContext, clock: &impl Clock) -> NaiveDate {
        let tz: Option<String> = self
            .connection
            .query_row(
                "SELECT time_zone FROM account_view WHERE account_id=?1 AND user_id=?2 AND device_id=?3 LIMIT 1",
                params![s.account_id.as_str(), s.user_id.as_str(), s.device_id.as_str()],
                |row| row.get(0),
            )
            .ok();
        today_local_in_tz(clock, tz.as_deref().unwrap_or("UTC"))
    }

    pub fn list_locations(
        &self,
        s: &OperationContext,
    ) -> InventoryResult<Vec<InventoryLocationView>> {
        let intents = load_intents(self.connection, s).map_err(storage_error)?;
        let accepted = read_accepted_locations(self.connection, s)?;
        Ok(fold_locations(accepted, &intents, s.account_id.as_str()))
    }

    pub fn list_suppliers(
        &self,
        s: &OperationContext,
    ) -> InventoryResult<Vec<InventorySupplierView>> {
        let intents = load_intents(self.connection, s).map_err(storage_error)?;
        let accepted = read_accepted_suppliers(self.connection, s)?;
        Ok(fold_suppliers(accepted, &intents, s.account_id.as_str()))
    }

    pub fn list_items_and_batches(
        &self,
        s: &OperationContext,
        today: NaiveDate,
    ) -> InventoryResult<(Vec<InventoryItemView>, Vec<InventoryBatchView>)> {
        let intents = load_intents(self.connection, s).map_err(storage_error)?;
        let accepted_items = read_accepted_items(self.connection, s)?;
        let accepted_batches = read_accepted_batches(self.connection, s, today)?;
        Ok(fold_items_and_batches(
            accepted_items,
            accepted_batches,
            &intents,
            s.account_id.as_str(),
            today,
        ))
    }

    pub fn list_movements(
        &self,
        s: &OperationContext,
        item_id: &str,
    ) -> InventoryResult<Vec<InventoryMovementView>> {
        let intents = load_intents(self.connection, s).map_err(storage_error)?;
        let accepted = read_accepted_movements(self.connection, s, item_id)?;
        let accepted_qty: i64 = self
            .connection
            .query_row(
                "SELECT current_qty FROM inventory_items_view
                 WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND item_id=?4",
                params![
                    s.account_id.as_str(),
                    s.user_id.as_str(),
                    s.device_id.as_str(),
                    item_id
                ],
                |row| row.get(0),
            )
            .ok()
            .unwrap_or_else(|| accepted.first().map_or(0, |r| r.qty_after));
        Ok(fold_provisional_movements(
            accepted,
            &intents,
            s.account_id.as_str(),
            s.user_id.as_str(),
            item_id,
            accepted_qty,
        ))
    }

    pub fn list_orders(&self, s: &OperationContext) -> InventoryResult<Vec<RestockOrderView>> {
        let intents = load_intents(self.connection, s).map_err(storage_error)?;
        let accepted = read_accepted_orders(self.connection, s)?;
        Ok(fold_orders(
            accepted,
            &intents,
            s.account_id.as_str(),
            s.user_id.as_str(),
        ))
    }

    #[allow(clippy::too_many_arguments)]
    pub fn queue_operation_in_tx(
        tx: &rusqlite::Transaction<'_>,
        current: &AccountAccess,
        action: &str,
        entity_type: &str,
        entity_id: &str,
        expected_version: i64,
        payload: Value,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> InventoryResult<InventoryMutationResult> {
        let s = &current.context;
        let target_refs = collect_referenced_ids(entity_id, &payload);
        let unresolved = load_intents(tx, s).map_err(storage_error)?;
        let mut matched_deps: Vec<OperationId> = Vec::new();
        for prior in unresolved.into_iter().filter(|row| row.is_unresolved()) {
            let prior_refs = collect_referenced_ids(&prior.entity_id, &prior.payload);
            let same_or_referenced = target_refs.contains(&prior.entity_id);
            let prior_modifies_target = matches!(
                prior.action.as_str(),
                "SubmitInventoryCycleCount"
                    | "ReceiveInventoryRestockOrder"
                    | "RecordInventoryRestockIn"
            ) && prior_refs.iter().any(|id| target_refs.contains(id));
            let prior_template = prior.action == "ApplyInventoryTemplate"
                && matches!(
                    entity_type,
                    "inventory_location" | "inventory_item" | "inventory_restock_order"
                );
            if (same_or_referenced || prior_modifies_target || prior_template)
                && let Ok(parsed_op_id) = OperationId::try_from(prior.operation_id)
                && !matched_deps.contains(&parsed_op_id)
            {
                matched_deps.push(parsed_op_id);
            }
        }
        let tail_start = matched_deps.len().saturating_sub(8);
        let depends_on = matched_deps[tail_start..].to_vec();

        let now = clock
            .now()
            .duration_since(std::time::UNIX_EPOCH)
            .ok()
            .and_then(|v| i64::try_from(v.as_millis()).ok())
            .ok_or_else(|| InventoryError::new("INTERNAL_ERROR", "reloj local inválido"))?;
        let key_value = serde_json::json!(entity_id);
        let op_id = OperationId::try_from(
            record_operation(
                tx,
                &SqliteOperationStore,
                ids,
                clock,
                NewOperation {
                    context: s.clone(),
                    depends_on,
                    action: action.to_owned(),
                    entity_type: entity_type.to_owned(),
                    entity_key: key_value,
                    expected_version,
                    payload: payload.clone(),
                    occurred_at_local: None,
                },
            )?
            .to_string(),
        )?;

        tx.execute(
            "INSERT INTO inventory_local_intents
             (account_id,user_id,device_id,operation_id,entity_type,entity_id,action,expected_version,payload_json,created_at)
             VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)",
            params![
                s.account_id.as_str(),
                s.user_id.as_str(),
                s.device_id.as_str(),
                op_id.as_str(),
                entity_type,
                entity_id,
                action,
                expected_version,
                payload.to_string(),
                now,
            ],
        )
        .map_err(storage_error)?;

        Ok(InventoryMutationResult {
            operation_id: op_id.as_str().to_owned(),
            entity_type: entity_type.to_owned(),
            entity_key: entity_id.to_owned(),
            sync_status: "pending".to_owned(),
        })
    }

    pub fn load_items_state_in_tx(
        tx: &rusqlite::Transaction<'_>,
        s: &OperationContext,
        clock: &impl Clock,
    ) -> InventoryResult<(NaiveDate, Vec<InventoryItemView>)> {
        let tz: Option<String> = tx
            .query_row(
                "SELECT time_zone FROM account_view WHERE account_id=?1 AND user_id=?2 AND device_id=?3 LIMIT 1",
                params![s.account_id.as_str(), s.user_id.as_str(), s.device_id.as_str()],
                |row| row.get(0),
            )
            .ok();
        let today = today_local_in_tz(clock, tz.as_deref().unwrap_or("UTC"));
        let intents = load_intents(tx, s).map_err(storage_error)?;
        let accepted_items = read_accepted_items(tx, s)?;
        let accepted_batches = read_accepted_batches(tx, s, today)?;
        let (items, _) = fold_items_and_batches(
            accepted_items,
            accepted_batches,
            &intents,
            s.account_id.as_str(),
            today,
        );
        Ok((today, items))
    }

    pub fn run_atomic_batch<T>(
        &mut self,
        access: &AccountAccess,
        work: impl FnOnce(&rusqlite::Transaction<'_>, &AccountAccess) -> InventoryResult<T>,
    ) -> InventoryResult<T> {
        let s = &access.context;
        let tx = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(storage_error)?;
        let current = SqliteAccessStore
            .access(&tx, &s.account_id, &s.user_id, &s.device_id)?
            .ok_or_else(|| InventoryError::denied("no hay autorización local"))?;
        if current.context.permission_epoch != s.permission_epoch {
            return Err(InventoryError::denied(
                "no tiene permisos vigentes para esta acción de inventario",
            ));
        }
        prune_accepted_intents(&tx, s)?;
        let result = work(&tx, &current)?;
        tx.commit().map_err(storage_error)?;
        Ok(result)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn queue_operation(
        &mut self,
        access: &AccountAccess,
        action: &str,
        entity_type: &str,
        entity_id: &str,
        expected_version: i64,
        payload: Value,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> InventoryResult<InventoryMutationResult> {
        let s = &access.context;
        let tx = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(storage_error)?;
        let current = SqliteAccessStore
            .access(&tx, &s.account_id, &s.user_id, &s.device_id)?
            .ok_or_else(|| InventoryError::denied("no hay autorización local"))?;
        if current.context.permission_epoch != s.permission_epoch || !current.allows_offline(action)
        {
            return Err(InventoryError::denied(
                "no tiene permisos vigentes para esta acción de inventario",
            ));
        }
        prune_accepted_intents(&tx, s)?;
        let out = Self::queue_operation_in_tx(
            &tx,
            &current,
            action,
            entity_type,
            entity_id,
            expected_version,
            payload,
            ids,
            clock,
        )?;
        tx.commit().map_err(storage_error)?;
        Ok(out)
    }
}
