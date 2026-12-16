//! Accepted remote inventory projection (`inventory` closed audience).

use super::super::domain::InventoryError;
use crate::{
    components::sync::{
        adapters::remote_models::{
            InventoryBatchResponse, InventoryItemResponse, InventoryLocationResponse,
            InventoryMovementResponse, InventorySupplierResponse, ProjectionId, RemoteState,
            RestockOrderResponse,
        },
        remote::{EntityType, RemoteChange, RemoteProjector},
    },
    shared_kernel::{NightingaleError, Result, id::OperationContext},
};
use rusqlite::{Transaction, params};

pub struct InventoryProjector;

fn id(value: &ProjectionId) -> String {
    value.clone().into()
}

fn opt_id(value: &Option<ProjectionId>) -> Option<String> {
    value.as_ref().map(id)
}

fn storage_error(error: impl std::fmt::Display) -> NightingaleError {
    NightingaleError::internal(error.to_string())
}

fn invalid() -> NightingaleError {
    NightingaleError::validation("proyección remota de inventario inválida")
}

fn json_str<T: serde::Serialize>(value: &T) -> Result<String> {
    serde_json::to_string(value).map_err(|_| invalid())
}

fn enum_str<T: serde::Serialize>(value: &T) -> Result<String> {
    serde_json::to_value(value)
        .ok()
        .and_then(|v| v.as_str().map(str::to_owned))
        .ok_or_else(invalid)
}

fn upsert_location(
    tx: &Transaction,
    s: &OperationContext,
    v: &InventoryLocationResponse,
) -> Result<()> {
    tx.execute(
        "INSERT INTO inventory_locations_view (account_id,user_id,device_id,location_id,name,description,status,created_at,updated_at,version)
         VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)
         ON CONFLICT(account_id,user_id,device_id,location_id) DO UPDATE SET
            name=excluded.name, description=excluded.description, status=excluded.status,
            created_at=excluded.created_at, updated_at=excluded.updated_at, version=excluded.version
         WHERE excluded.version > inventory_locations_view.version",
        params![
            s.account_id.as_str(),
            s.user_id.as_str(),
            s.device_id.as_str(),
            id(&v.id),
            v.name,
            v.description,
            enum_str(&v.status)?,
            v.created_at,
            v.updated_at,
            v.version,
        ],
    )
    .map_err(storage_error)?;
    Ok(())
}

fn upsert_supplier(
    tx: &Transaction,
    s: &OperationContext,
    v: &InventorySupplierResponse,
) -> Result<()> {
    tx.execute(
        "INSERT INTO inventory_suppliers_view (account_id,user_id,device_id,supplier_id,name,phone_code,phone,email,notes,status,created_at,updated_at,version)
         VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13)
         ON CONFLICT(account_id,user_id,device_id,supplier_id) DO UPDATE SET
            name=excluded.name, phone_code=excluded.phone_code, phone=excluded.phone,
            email=excluded.email, notes=excluded.notes, status=excluded.status,
            created_at=excluded.created_at, updated_at=excluded.updated_at, version=excluded.version
         WHERE excluded.version > inventory_suppliers_view.version",
        params![
            s.account_id.as_str(),
            s.user_id.as_str(),
            s.device_id.as_str(),
            id(&v.id),
            v.name,
            v.phone_code,
            v.phone,
            v.email,
            v.notes,
            enum_str(&v.status)?,
            v.created_at,
            v.updated_at,
            v.version,
        ],
    )
    .map_err(storage_error)?;
    Ok(())
}

fn upsert_batch(tx: &Transaction, s: &OperationContext, v: &InventoryBatchResponse) -> Result<()> {
    tx.execute(
        "INSERT INTO inventory_batches_view (account_id,user_id,device_id,batch_id,item_id,batch_code,expires_at,qty_remaining,status,quarantine_reason,created_at,updated_at,version)
         VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13)
         ON CONFLICT(account_id,user_id,device_id,batch_id) DO UPDATE SET
            item_id=excluded.item_id, batch_code=excluded.batch_code, expires_at=excluded.expires_at,
            qty_remaining=excluded.qty_remaining, status=excluded.status, quarantine_reason=excluded.quarantine_reason,
            created_at=excluded.created_at, updated_at=excluded.updated_at, version=excluded.version
         WHERE excluded.version > inventory_batches_view.version",
        params![
            s.account_id.as_str(),
            s.user_id.as_str(),
            s.device_id.as_str(),
            id(&v.id),
            id(&v.item_id),
            v.batch_code,
            v.expires_at,
            v.qty_remaining,
            enum_str(&v.status)?,
            v.quarantine_reason,
            v.created_at,
            v.updated_at,
            v.version,
        ],
    )
    .map_err(storage_error)?;
    Ok(())
}

fn upsert_item(tx: &Transaction, s: &OperationContext, v: &InventoryItemResponse) -> Result<()> {
    tx.execute(
        "INSERT INTO inventory_items_view (
            account_id,user_id,device_id,item_id,name,sku,template_item_code,item_kind,category,
            counting_unit,pack_size_note,location_id,preferred_supplier_id,current_qty,min_stock,
            par_level,instrument_status,maintenance_notes,next_maintenance_date,last_unit_cost,
            cost_currency,notes,status,created_at,updated_at,version
         ) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,?21,?22,?23,?24,?25,?26)
         ON CONFLICT(account_id,user_id,device_id,item_id) DO UPDATE SET
            name=excluded.name, sku=excluded.sku, template_item_code=excluded.template_item_code,
            item_kind=excluded.item_kind, category=excluded.category, counting_unit=excluded.counting_unit,
            pack_size_note=excluded.pack_size_note, location_id=excluded.location_id,
            preferred_supplier_id=excluded.preferred_supplier_id, current_qty=excluded.current_qty,
            min_stock=excluded.min_stock, par_level=excluded.par_level,
            instrument_status=excluded.instrument_status, maintenance_notes=excluded.maintenance_notes,
            next_maintenance_date=excluded.next_maintenance_date, last_unit_cost=excluded.last_unit_cost,
            cost_currency=excluded.cost_currency, notes=excluded.notes, status=excluded.status,
            created_at=excluded.created_at, updated_at=excluded.updated_at, version=excluded.version
         WHERE excluded.version > inventory_items_view.version",
        params![
            s.account_id.as_str(),
            s.user_id.as_str(),
            s.device_id.as_str(),
            id(&v.id),
            v.name,
            v.sku,
            v.template_item_code,
            enum_str(&v.item_kind)?,
            enum_str(&v.category)?,
            enum_str(&v.counting_unit)?,
            v.pack_size_note,
            opt_id(&v.location_id),
            opt_id(&v.preferred_supplier_id),
            v.current_qty,
            v.min_stock,
            v.par_level,
            v.instrument_status.as_ref().map(enum_str).transpose()?,
            v.maintenance_notes,
            v.next_maintenance_date,
            v.last_unit_cost,
            v.cost_currency.as_ref().map(enum_str).transpose()?,
            v.notes,
            enum_str(&v.status)?,
            v.created_at,
            v.updated_at,
            v.version,
        ],
    )
    .map_err(storage_error)?;
    for batch in &v.batches {
        upsert_batch(tx, s, batch)?;
    }
    Ok(())
}

fn upsert_movement(
    tx: &Transaction,
    s: &OperationContext,
    v: &InventoryMovementResponse,
) -> Result<()> {
    tx.execute(
        "INSERT INTO inventory_movements_view (
            account_id,user_id,device_id,movement_id,item_id,batch_id,restock_order_id,
            movement_kind,qty_delta,qty_before,qty_after,unit_cost,cost_currency,reason,
            actor_user_id,operation_id,occurred_at,created_at
         ) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,NULL,?16,?17)
         ON CONFLICT(account_id,user_id,device_id,movement_id) DO NOTHING",
        params![
            s.account_id.as_str(),
            s.user_id.as_str(),
            s.device_id.as_str(),
            id(&v.id),
            id(&v.item_id),
            opt_id(&v.batch_id),
            opt_id(&v.restock_order_id),
            enum_str(&v.movement_kind)?,
            v.qty_delta,
            v.qty_before,
            v.qty_after,
            v.unit_cost,
            v.cost_currency.as_ref().map(enum_str).transpose()?,
            v.reason,
            id(&v.actor_user_id),
            v.occurred_at,
            v.created_at,
        ],
    )
    .map_err(storage_error)?;
    Ok(())
}

fn upsert_order(tx: &Transaction, s: &OperationContext, v: &RestockOrderResponse) -> Result<()> {
    tx.execute(
        "INSERT INTO inventory_restock_orders_view (
            account_id,user_id,device_id,order_id,supplier_id,status,notes,ordered_at,
            received_at,created_by_user_id,lines_json,created_at,updated_at,version
         ) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14)
         ON CONFLICT(account_id,user_id,device_id,order_id) DO UPDATE SET
            supplier_id=excluded.supplier_id, status=excluded.status, notes=excluded.notes,
            ordered_at=excluded.ordered_at, received_at=excluded.received_at,
            lines_json=excluded.lines_json, created_at=excluded.created_at,
            updated_at=excluded.updated_at, version=excluded.version
         WHERE excluded.version > inventory_restock_orders_view.version",
        params![
            s.account_id.as_str(),
            s.user_id.as_str(),
            s.device_id.as_str(),
            id(&v.id),
            opt_id(&v.supplier_id),
            enum_str(&v.status)?,
            v.notes,
            v.ordered_at,
            v.received_at,
            id(&v.created_by_user_id),
            json_str(&v.lines)?,
            v.created_at,
            v.updated_at,
            v.version,
        ],
    )
    .map_err(storage_error)?;
    Ok(())
}

fn delete_accepted(
    tx: &Transaction,
    s: &OperationContext,
    table: &str,
    col: &str,
    key: &serde_json::Value,
) -> Result<()> {
    let raw = key.as_str().ok_or_else(invalid)?;
    tx.execute(
        &format!(
            "DELETE FROM {table} WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND {col}=?4"
        ),
        params![
            s.account_id.as_str(),
            s.user_id.as_str(),
            s.device_id.as_str(),
            raw
        ],
    )
    .map_err(storage_error)?;
    Ok(())
}

impl RemoteProjector for InventoryProjector {
    fn reset(&self, tx: &Transaction, s: &OperationContext) -> Result<()> {
        for table in [
            "inventory_locations_view",
            "inventory_suppliers_view",
            "inventory_items_view",
            "inventory_batches_view",
            "inventory_movements_view",
            "inventory_restock_orders_view",
        ] {
            tx.execute(
                &format!("DELETE FROM {table} WHERE account_id=?1 AND user_id=?2 AND device_id=?3"),
                params![
                    s.account_id.as_str(),
                    s.user_id.as_str(),
                    s.device_id.as_str()
                ],
            )
            .map_err(storage_error)?;
        }
        prune_accepted_intents(tx, s)
            .map_err(|e| crate::shared_kernel::NightingaleError::internal(e.message))?;
        Ok(())
    }

    fn project(&self, tx: &Transaction, s: &OperationContext, change: &RemoteChange) -> Result<()> {
        let result = match change {
            RemoteChange::Upsert { state, .. } => match state.as_ref() {
                RemoteState::InventoryLocation(v) => upsert_location(tx, s, v),
                RemoteState::InventorySupplier(v) => upsert_supplier(tx, s, v),
                RemoteState::InventoryItem(v) => upsert_item(tx, s, v),
                RemoteState::InventoryBatch(v) => upsert_batch(tx, s, v),
                RemoteState::InventoryMovement(v) => upsert_movement(tx, s, v),
                RemoteState::InventoryRestockOrder(v) => upsert_order(tx, s, v),
                _ => Ok(()),
            },
            RemoteChange::Remove { entity_type, key } => match entity_type {
                EntityType::InventoryLocation => {
                    delete_accepted(tx, s, "inventory_locations_view", "location_id", key)
                }
                EntityType::InventorySupplier => {
                    delete_accepted(tx, s, "inventory_suppliers_view", "supplier_id", key)
                }
                EntityType::InventoryItem => {
                    delete_accepted(tx, s, "inventory_items_view", "item_id", key)
                }
                EntityType::InventoryBatch => {
                    delete_accepted(tx, s, "inventory_batches_view", "batch_id", key)
                }
                EntityType::InventoryMovement => {
                    delete_accepted(tx, s, "inventory_movements_view", "movement_id", key)
                }
                EntityType::InventoryRestockOrder => {
                    delete_accepted(tx, s, "inventory_restock_orders_view", "order_id", key)
                }
                _ => Ok(()),
            },
        };
        result?;
        prune_accepted_intents(tx, s)
            .map_err(|e| crate::shared_kernel::NightingaleError::internal(e.message))?;
        Ok(())
    }
}

pub(crate) fn prune_accepted_intents(
    tx: &Transaction,
    s: &OperationContext,
) -> std::result::Result<(), InventoryError> {
    tx.execute(
        "DELETE FROM inventory_local_intents
         WHERE account_id = ?1 AND user_id = ?2 AND device_id = ?3
           AND EXISTS (
               SELECT 1 FROM sync_outbox o
               WHERE o.operation_id = inventory_local_intents.operation_id
                 AND o.account_id = inventory_local_intents.account_id
                 AND o.user_id = inventory_local_intents.user_id
                 AND o.device_id = inventory_local_intents.device_id
                 AND o.status = 'accepted'
           )",
        params![
            s.account_id.as_str(),
            s.user_id.as_str(),
            s.device_id.as_str()
        ],
    )
    .map_err(|e| InventoryError::new("INTERNAL_ERROR", &e.to_string()))?;
    Ok(())
}
