//! Local-first inventory use cases (`D44`). Zero direct HTTP calls.

use super::{
    adapters::outbound::SqliteInventoryRepository,
    domain::{
        BatchStatus, CatalogStatus, CostCurrency, CountingUnit, ExpiryBand, FefoCandidate,
        InstrumentStatus, InventoryError, InventoryResult, ItemCategory, ItemKind, MovementKind,
        RestockOrderStatus, TemplateProfile, parse_iso_date, plan_fefo_deduction,
        validate_cost_pair, validate_nonempty, validate_phone_pair, validate_thresholds,
        validate_unique_profiles, validate_uuid_v7,
    },
    templates::{StarterTemplateItem, templates_for_profile},
    views::{
        ExpiringBatchView, InventoryAccessView, InventoryItemView, InventoryLocationView,
        InventoryMovementView, InventoryMutationResult, InventorySummaryView,
        InventorySupplierView, RestockOrderView, RestockSuggestionView,
    },
};
use crate::{
    components::identity::domain::{AccessRole, AccountAccess},
    shared_kernel::{Clock, IdGenerator},
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::HashSet;

fn require_read(access: &AccountAccess) -> InventoryResult<()> {
    if !access.can_read_inventory() {
        return Err(InventoryError::denied(
            "sin permiso para consultar inventario",
        ));
    }
    Ok(())
}

fn require_use(access: &AccountAccess) -> InventoryResult<()> {
    if !access.can_use_inventory() {
        return Err(InventoryError::denied(
            "sin permiso para registrar uso o conteo de inventario",
        ));
    }
    Ok(())
}

fn require_manage(access: &AccountAccess) -> InventoryResult<()> {
    if !access.can_manage_inventory() {
        return Err(InventoryError::denied(
            "sin permiso para administrar inventario",
        ));
    }
    Ok(())
}

pub fn get_access(access: &AccountAccess) -> InventoryAccessView {
    InventoryAccessView {
        can_read: access.can_read_inventory(),
        can_use: access.can_use_inventory(),
        can_manage: access.can_manage_inventory(),
        is_owner: access.role == AccessRole::Owner,
    }
}

pub fn get_summary(
    repo: &SqliteInventoryRepository<'_>,
    access: &AccountAccess,
    clock: &impl Clock,
) -> InventoryResult<InventorySummaryView> {
    require_read(access)?;
    let today = repo.today_local_for_account(&access.context, clock);
    let (items, batches) = repo.list_items_and_batches(&access.context, today)?;
    let active_items: Vec<&InventoryItemView> = items
        .iter()
        .filter(|i| i.status == CatalogStatus::Active)
        .collect();
    let out_of_stock_count = active_items
        .iter()
        .filter(|i| i.item_kind != ItemKind::ReusableInstrument && i.current_qty == 0)
        .count() as i64;
    let low_stock_count = active_items
        .iter()
        .filter(|i| {
            i.item_kind != ItemKind::ReusableInstrument
                && i.current_qty > 0
                && i.current_qty <= i.min_stock
        })
        .count() as i64;
    let active_ids: HashSet<&str> = active_items.iter().map(|i| i.id.as_str()).collect();
    let mut expired_count = 0i64;
    let mut expiring_30d_count = 0i64;
    for batch in &batches {
        if batch.qty_remaining <= 0 || !active_ids.contains(batch.item_id.as_str()) {
            continue;
        }
        match batch.expiry_band {
            ExpiryBand::Expired => expired_count += 1,
            ExpiryBand::Expiring30d => expiring_30d_count += 1,
            _ => {}
        }
    }
    Ok(InventorySummaryView {
        out_of_stock_count,
        low_stock_count,
        expiring_30d_count,
        expired_count,
        active_items_count: active_items.len() as i64,
    })
}

pub fn list_locations(
    repo: &SqliteInventoryRepository<'_>,
    access: &AccountAccess,
) -> InventoryResult<Vec<InventoryLocationView>> {
    require_read(access)?;
    repo.list_locations(&access.context)
}

pub fn list_suppliers(
    repo: &SqliteInventoryRepository<'_>,
    access: &AccountAccess,
) -> InventoryResult<Vec<InventorySupplierView>> {
    require_read(access)?;
    repo.list_suppliers(&access.context)
}

pub fn list_items(
    repo: &SqliteInventoryRepository<'_>,
    access: &AccountAccess,
    clock: &impl Clock,
) -> InventoryResult<Vec<InventoryItemView>> {
    require_read(access)?;
    let today = repo.today_local_for_account(&access.context, clock);
    let (items, _) = repo.list_items_and_batches(&access.context, today)?;
    Ok(items)
}

pub fn get_item(
    repo: &SqliteInventoryRepository<'_>,
    access: &AccountAccess,
    clock: &impl Clock,
    item_id: &str,
) -> InventoryResult<InventoryItemView> {
    require_read(access)?;
    let today = repo.today_local_for_account(&access.context, clock);
    let (items, _) = repo.list_items_and_batches(&access.context, today)?;
    items
        .into_iter()
        .find(|i| i.id == item_id)
        .ok_or_else(|| InventoryError::not_found("artículo de inventario no encontrado"))
}

pub fn list_item_movements(
    repo: &SqliteInventoryRepository<'_>,
    access: &AccountAccess,
    clock: &impl Clock,
    item_id: &str,
) -> InventoryResult<Vec<InventoryMovementView>> {
    let _ = get_item(repo, access, clock, item_id)?;
    repo.list_movements(&access.context, item_id)
}

pub fn list_expiring_batches(
    repo: &SqliteInventoryRepository<'_>,
    access: &AccountAccess,
    clock: &impl Clock,
    band: Option<ExpiryBand>,
) -> InventoryResult<Vec<ExpiringBatchView>> {
    require_read(access)?;
    let today = repo.today_local_for_account(&access.context, clock);
    let (items, batches) = repo.list_items_and_batches(&access.context, today)?;
    let mut rows: Vec<ExpiringBatchView> = Vec::new();
    for batch in batches {
        if batch.qty_remaining <= 0 || batch.expiry_band == ExpiryBand::Valid {
            continue;
        }
        if let Some(wanted) = band
            && batch.expiry_band != wanted
        {
            continue;
        }
        let Some(item) = items
            .iter()
            .find(|i| i.id == batch.item_id && i.status == CatalogStatus::Active)
        else {
            continue;
        };
        rows.push(ExpiringBatchView {
            batch_id: batch.id,
            item_id: item.id.clone(),
            item_name: item.name.clone(),
            counting_unit: item.counting_unit,
            location_id: item.location_id.clone(),
            batch_code: batch.batch_code,
            expires_at: batch.expires_at,
            qty_remaining: batch.qty_remaining,
            status: batch.status,
            expiry_band: batch.expiry_band,
        });
    }
    Ok(rows)
}

pub fn list_restock_suggestions(
    repo: &SqliteInventoryRepository<'_>,
    access: &AccountAccess,
    clock: &impl Clock,
    supplier_id: Option<&str>,
) -> InventoryResult<Vec<RestockSuggestionView>> {
    require_read(access)?;
    let today = repo.today_local_for_account(&access.context, clock);
    let (items, _) = repo.list_items_and_batches(&access.context, today)?;
    let rows = items
        .into_iter()
        .filter(|i| {
            i.status == CatalogStatus::Active
                && i.current_qty <= i.min_stock
                && i.par_level > i.current_qty
                && supplier_id.is_none_or(|sup| i.preferred_supplier_id.as_deref() == Some(sup))
        })
        .map(|i| RestockSuggestionView {
            item_id: i.id,
            name: i.name,
            item_kind: i.item_kind,
            counting_unit: i.counting_unit,
            pack_size_note: i.pack_size_note,
            preferred_supplier_id: i.preferred_supplier_id,
            current_qty: i.current_qty,
            min_stock: i.min_stock,
            par_level: i.par_level,
            suggested_qty: i.suggested_reorder_qty,
            last_unit_cost: i.last_unit_cost,
            cost_currency: i.cost_currency,
        })
        .collect();
    Ok(rows)
}

pub fn list_restock_orders(
    repo: &SqliteInventoryRepository<'_>,
    access: &AccountAccess,
) -> InventoryResult<Vec<RestockOrderView>> {
    require_read(access)?;
    repo.list_orders(&access.context)
}

pub fn get_restock_order(
    repo: &SqliteInventoryRepository<'_>,
    access: &AccountAccess,
    order_id: &str,
) -> InventoryResult<RestockOrderView> {
    require_read(access)?;
    repo.list_orders(&access.context)?
        .into_iter()
        .find(|o| o.id == order_id)
        .ok_or_else(|| InventoryError::not_found("orden de reposición no encontrada"))
}

pub fn list_templates(
    access: &AccountAccess,
    profile: Option<TemplateProfile>,
) -> InventoryResult<Vec<StarterTemplateItem>> {
    require_read(access)?;
    Ok(templates_for_profile(profile))
}

// --- Catalog mutations ---

pub fn create_location(
    repo: &mut SqliteInventoryRepository<'_>,
    access: &AccountAccess,
    name: &str,
    description: Option<&str>,
    ids: &impl IdGenerator,
    clock: &impl Clock,
) -> InventoryResult<InventoryMutationResult> {
    require_manage(access)?;
    let clean_name = validate_nonempty(name, "el nombre de la ubicación")?;
    let existing = repo.list_locations(&access.context)?;
    if existing
        .iter()
        .any(|l| l.name.trim().eq_ignore_ascii_case(&clean_name))
    {
        return Err(InventoryError::new(
            "DUPLICATE_NAME",
            "ya existe una ubicación con ese nombre",
        ));
    }
    let id = ids.new_id().to_string();
    let payload = json!({
        "name": clean_name,
        "description": description.map(str::trim).filter(|s| !s.is_empty()),
    });
    repo.queue_operation(
        access,
        "CreateInventoryLocation",
        "inventory_location",
        &id,
        0,
        payload,
        ids,
        clock,
    )
}

pub fn update_location(
    repo: &mut SqliteInventoryRepository<'_>,
    access: &AccountAccess,
    location_id: &str,
    expected_version: i64,
    payload: Value,
    ids: &impl IdGenerator,
    clock: &impl Clock,
) -> InventoryResult<InventoryMutationResult> {
    require_manage(access)?;
    let id = validate_uuid_v7(location_id)?;
    let existing = repo.list_locations(&access.context)?;
    let current = existing
        .iter()
        .find(|l| l.id == id)
        .ok_or_else(|| InventoryError::not_found("ubicación no encontrada"))?;
    if current.version != expected_version {
        return Err(InventoryError::new(
            "VERSION_CONFLICT",
            "la ubicación cambió; actualice",
        ));
    }
    repo.queue_operation(
        access,
        "UpdateInventoryLocation",
        "inventory_location",
        &id,
        expected_version,
        payload,
        ids,
        clock,
    )
}

pub fn set_location_status(
    repo: &mut SqliteInventoryRepository<'_>,
    access: &AccountAccess,
    location_id: &str,
    expected_version: i64,
    status: CatalogStatus,
    ids: &impl IdGenerator,
    clock: &impl Clock,
) -> InventoryResult<InventoryMutationResult> {
    require_manage(access)?;
    let id = validate_uuid_v7(location_id)?;
    repo.queue_operation(
        access,
        "SetInventoryLocationStatus",
        "inventory_location",
        &id,
        expected_version,
        json!({"status": status}),
        ids,
        clock,
    )
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CreateSupplierInput {
    pub name: String,
    #[serde(default)]
    pub phone_code: Option<String>,
    #[serde(default)]
    pub phone: Option<String>,
    #[serde(default)]
    pub email: Option<String>,
    #[serde(default)]
    pub notes: Option<String>,
}

pub fn create_supplier(
    repo: &mut SqliteInventoryRepository<'_>,
    access: &AccountAccess,
    input: CreateSupplierInput,
    ids: &impl IdGenerator,
    clock: &impl Clock,
) -> InventoryResult<InventoryMutationResult> {
    require_manage(access)?;
    let name = validate_nonempty(&input.name, "el nombre del proveedor")?;
    let (phone_code, phone) =
        validate_phone_pair(input.phone_code.as_deref(), input.phone.as_deref())?;
    let id = ids.new_id().to_string();
    let payload = json!({
        "name": name,
        "phoneCode": phone_code,
        "phone": phone,
        "email": input.email.as_deref().map(str::trim).filter(|s| !s.is_empty()),
        "notes": input.notes.as_deref().map(str::trim).filter(|s| !s.is_empty()),
    });
    repo.queue_operation(
        access,
        "CreateInventorySupplier",
        "inventory_supplier",
        &id,
        0,
        payload,
        ids,
        clock,
    )
}

pub fn update_supplier(
    repo: &mut SqliteInventoryRepository<'_>,
    access: &AccountAccess,
    supplier_id: &str,
    expected_version: i64,
    payload: Value,
    ids: &impl IdGenerator,
    clock: &impl Clock,
) -> InventoryResult<InventoryMutationResult> {
    require_manage(access)?;
    let id = validate_uuid_v7(supplier_id)?;
    if let Some(name) = payload.get("name").and_then(Value::as_str) {
        validate_nonempty(name, "el nombre del proveedor")?;
    }
    if payload.get("phoneCode").is_some() || payload.get("phone").is_some() {
        let current = repo
            .list_suppliers(&access.context)?
            .into_iter()
            .find(|s| s.id == id);
        let merged_code = match payload.get("phoneCode") {
            Some(Value::String(s)) => Some(s.as_str()),
            Some(Value::Null) => None,
            _ => current.as_ref().and_then(|s| s.phone_code.as_deref()),
        };
        let merged_phone = match payload.get("phone") {
            Some(Value::String(s)) => Some(s.as_str()),
            Some(Value::Null) => None,
            _ => current.as_ref().and_then(|s| s.phone.as_deref()),
        };
        validate_phone_pair(merged_code, merged_phone)?;
    }
    repo.queue_operation(
        access,
        "UpdateInventorySupplier",
        "inventory_supplier",
        &id,
        expected_version,
        payload,
        ids,
        clock,
    )
}

pub fn set_supplier_status(
    repo: &mut SqliteInventoryRepository<'_>,
    access: &AccountAccess,
    supplier_id: &str,
    expected_version: i64,
    status: CatalogStatus,
    ids: &impl IdGenerator,
    clock: &impl Clock,
) -> InventoryResult<InventoryMutationResult> {
    require_manage(access)?;
    let id = validate_uuid_v7(supplier_id)?;
    repo.queue_operation(
        access,
        "SetInventorySupplierStatus",
        "inventory_supplier",
        &id,
        expected_version,
        json!({"status": status}),
        ids,
        clock,
    )
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CreateItemInput {
    pub name: String,
    #[serde(default)]
    pub sku: Option<String>,
    pub item_kind: ItemKind,
    pub category: ItemCategory,
    pub counting_unit: CountingUnit,
    #[serde(default)]
    pub pack_size_note: Option<String>,
    #[serde(default)]
    pub location_id: Option<String>,
    #[serde(default)]
    pub preferred_supplier_id: Option<String>,
    #[serde(default)]
    pub initial_qty: i64,
    #[serde(default)]
    pub min_stock: i64,
    #[serde(default)]
    pub par_level: i64,
    #[serde(default)]
    pub instrument_status: Option<InstrumentStatus>,
    #[serde(default)]
    pub maintenance_notes: Option<String>,
    #[serde(default)]
    pub next_maintenance_date: Option<String>,
    #[serde(default)]
    pub last_unit_cost: Option<String>,
    #[serde(default)]
    pub cost_currency: Option<CostCurrency>,
    #[serde(default)]
    pub notes: Option<String>,
}

pub fn create_item(
    repo: &mut SqliteInventoryRepository<'_>,
    access: &AccountAccess,
    input: CreateItemInput,
    ids: &impl IdGenerator,
    clock: &impl Clock,
) -> InventoryResult<InventoryMutationResult> {
    require_manage(access)?;
    validate_nonempty(&input.name, "el nombre del artículo")?;
    if input.initial_qty < 0 {
        return Err(InventoryError::validation(
            "la cantidad inicial no puede ser negativa",
        ));
    }
    if input.item_kind == ItemKind::ExpirableConsumable && input.initial_qty > 0 {
        return Err(InventoryError::validation(
            "los consumibles con caducidad deben crearse con cantidad inicial 0 y recibir stock mediante lote",
        ));
    }
    validate_thresholds(input.min_stock, input.par_level)?;
    validate_cost_pair(input.last_unit_cost.as_deref(), input.cost_currency)?;
    if input.item_kind != ItemKind::ReusableInstrument
        && (input.instrument_status.is_some()
            || input.maintenance_notes.is_some()
            || input.next_maintenance_date.is_some())
    {
        return Err(InventoryError::validation(
            "los campos de instrumental aplican solo a instrumental reutilizable",
        ));
    }
    let id = ids.new_id().to_string();
    let payload =
        serde_json::to_value(input).map_err(|e| InventoryError::validation(&e.to_string()))?;
    repo.queue_operation(
        access,
        "CreateInventoryItem",
        "inventory_item",
        &id,
        0,
        payload,
        ids,
        clock,
    )
}

pub fn update_item(
    repo: &mut SqliteInventoryRepository<'_>,
    access: &AccountAccess,
    item_id: &str,
    expected_version: i64,
    payload: Value,
    ids: &impl IdGenerator,
    clock: &impl Clock,
) -> InventoryResult<InventoryMutationResult> {
    require_manage(access)?;
    let id = validate_uuid_v7(item_id)?;
    if expected_version < 1 {
        return Err(InventoryError::validation(
            "expectedVersion debe ser al menos 1",
        ));
    }
    if payload.get("instrumentStatus").is_some() {
        return Err(InventoryError::validation(
            "el estado operativo del instrumental se cambia desde la acción operativa",
        ));
    }
    let existing = get_item(repo, access, clock, &id)?;
    let min_s = payload
        .get("minStock")
        .and_then(Value::as_i64)
        .unwrap_or(existing.min_stock);
    let par_l = payload
        .get("parLevel")
        .and_then(Value::as_i64)
        .unwrap_or(existing.par_level);
    validate_thresholds(min_s, par_l)?;
    repo.queue_operation(
        access,
        "UpdateInventoryItem",
        "inventory_item",
        &id,
        expected_version,
        payload,
        ids,
        clock,
    )
}

pub fn set_item_status(
    repo: &mut SqliteInventoryRepository<'_>,
    access: &AccountAccess,
    item_id: &str,
    expected_version: i64,
    status: CatalogStatus,
    ids: &impl IdGenerator,
    clock: &impl Clock,
) -> InventoryResult<InventoryMutationResult> {
    require_manage(access)?;
    let id = validate_uuid_v7(item_id)?;
    repo.queue_operation(
        access,
        "SetInventoryItemStatus",
        "inventory_item",
        &id,
        expected_version,
        json!({"status": status}),
        ids,
        clock,
    )
}

pub fn apply_template(
    repo: &mut SqliteInventoryRepository<'_>,
    access: &AccountAccess,
    profiles: Vec<TemplateProfile>,
    ids: &impl IdGenerator,
    clock: &impl Clock,
) -> InventoryResult<InventoryMutationResult> {
    require_manage(access)?;
    let unique = validate_unique_profiles(&profiles)?;
    let id = ids.new_id().to_string();
    repo.queue_operation(
        access,
        "ApplyInventoryTemplate",
        "inventory_item",
        &id,
        0,
        json!({"profiles": unique}),
        ids,
        clock,
    )
}

// --- Movements, FEFO, cycle counts & instruments ---

#[allow(clippy::too_many_arguments)]
pub fn record_usage(
    repo: &mut SqliteInventoryRepository<'_>,
    access: &AccountAccess,
    item_id: &str,
    qty: i64,
    batch_id: Option<&str>,
    reason: Option<&str>,
    ids: &impl IdGenerator,
    clock: &impl Clock,
) -> InventoryResult<InventoryMutationResult> {
    require_use(access)?;
    let id = validate_uuid_v7(item_id)?;
    if qty < 1 {
        return Err(InventoryError::validation(
            "la cantidad debe ser al menos 1",
        ));
    }
    let today = repo.today_local_for_account(&access.context, clock);
    let item = get_item(repo, access, clock, &id)?;
    if item.status != CatalogStatus::Active {
        return Err(InventoryError::new(
            "ITEM_INACTIVE",
            "el artículo está inactivo",
        ));
    }
    if item.item_kind == ItemKind::ReusableInstrument {
        return Err(InventoryError::validation(
            "el instrumental reutilizable usa estado operativo, no consumo descartable",
        ));
    }
    if item.current_qty < qty {
        return Err(InventoryError::new(
            "INSUFFICIENT_STOCK",
            "stock insuficiente para descontar",
        ));
    }
    if item.item_kind == ItemKind::ExpirableConsumable && batch_id.is_none() {
        let candidates: Vec<FefoCandidate> = item
            .batches
            .iter()
            .filter_map(|b| {
                Some(FefoCandidate {
                    batch_id: b.id.clone(),
                    expires_at: parse_iso_date(&b.expires_at).ok()?,
                    qty_remaining: b.qty_remaining,
                    status: b.status,
                })
            })
            .collect();
        plan_fefo_deduction(&candidates, qty, today)?;
    } else if let Some(bid) = batch_id {
        let b = item
            .batches
            .iter()
            .find(|b| b.id == bid)
            .ok_or_else(|| InventoryError::not_found("lote no encontrado"))?;
        if parse_iso_date(&b.expires_at).is_ok_and(|d| d < today) {
            return Err(InventoryError::new(
                "BATCH_EXPIRED",
                "el lote especificado está vencido",
            ));
        }
        if b.status != BatchStatus::Active {
            return Err(InventoryError::new(
                "BATCH_UNAVAILABLE",
                "el lote no está disponible para uso",
            ));
        }
        if b.qty_remaining < qty {
            return Err(InventoryError::new(
                "INSUFFICIENT_STOCK",
                "el lote no tiene stock suficiente",
            ));
        }
    }

    let mut map = serde_json::Map::new();
    map.insert("qty".into(), json!(qty));
    if let Some(bid) = batch_id {
        map.insert("batchId".into(), json!(validate_uuid_v7(bid)?));
    }
    if let Some(r) = reason.map(str::trim).filter(|s| !s.is_empty()) {
        map.insert("reason".into(), json!(r));
    }
    repo.queue_operation(
        access,
        "RecordInventoryUsage",
        "inventory_item",
        &id,
        0,
        Value::Object(map),
        ids,
        clock,
    )
}

#[allow(clippy::too_many_arguments)]
pub fn record_waste(
    repo: &mut SqliteInventoryRepository<'_>,
    access: &AccountAccess,
    item_id: &str,
    kind: MovementKind,
    qty: i64,
    batch_id: Option<&str>,
    reason: Option<&str>,
    ids: &impl IdGenerator,
    clock: &impl Clock,
) -> InventoryResult<InventoryMutationResult> {
    require_manage(access)?;
    if !matches!(
        kind,
        MovementKind::WasteExpired | MovementKind::WasteDamaged
    ) {
        return Err(InventoryError::validation("tipo de merma inválido"));
    }
    let id = validate_uuid_v7(item_id)?;
    if qty < 1 {
        return Err(InventoryError::validation(
            "la cantidad debe ser al menos 1",
        ));
    }
    let today = repo.today_local_for_account(&access.context, clock);
    let item = get_item(repo, access, clock, &id)?;
    if item.status != CatalogStatus::Active {
        return Err(InventoryError::new(
            "ITEM_INACTIVE",
            "el artículo está inactivo",
        ));
    }
    if item.item_kind == ItemKind::ReusableInstrument {
        return Err(InventoryError::new(
            "ITEM_KIND_MISMATCH",
            "el instrumental reutilizable no registra mermas descartables",
        ));
    }
    if item.current_qty < qty {
        return Err(InventoryError::new(
            "INSUFFICIENT_STOCK",
            "stock insuficiente para registrar merma",
        ));
    }
    if item.item_kind == ItemKind::ExpirableConsumable
        && kind == MovementKind::WasteExpired
        && batch_id.is_none()
    {
        let expired_qty: i64 = item
            .batches
            .iter()
            .filter(|b| {
                b.qty_remaining > 0 && parse_iso_date(&b.expires_at).is_ok_and(|d| d < today)
            })
            .map(|b| b.qty_remaining)
            .sum();
        if expired_qty < qty {
            return Err(InventoryError::new(
                "INSUFFICIENT_STOCK",
                "no hay suficiente stock vencido para esa merma",
            ));
        }
    }
    let mut map = serde_json::Map::new();
    map.insert("kind".into(), json!(kind));
    map.insert("qty".into(), json!(qty));
    if let Some(bid) = batch_id {
        map.insert("batchId".into(), json!(validate_uuid_v7(bid)?));
    }
    if let Some(r) = reason.map(str::trim).filter(|s| !s.is_empty()) {
        map.insert("reason".into(), json!(r));
    }
    repo.queue_operation(
        access,
        "RecordInventoryWaste",
        "inventory_item",
        &id,
        0,
        Value::Object(map),
        ids,
        clock,
    )
}

#[allow(clippy::too_many_arguments)]
pub fn record_restock_in(
    repo: &mut SqliteInventoryRepository<'_>,
    access: &AccountAccess,
    item_id: &str,
    qty: i64,
    batch_code: Option<&str>,
    expires_at: Option<&str>,
    unit_cost: Option<&str>,
    cost_currency: Option<CostCurrency>,
    reason: Option<&str>,
    ids: &impl IdGenerator,
    clock: &impl Clock,
) -> InventoryResult<InventoryMutationResult> {
    require_manage(access)?;
    let id = validate_uuid_v7(item_id)?;
    if qty < 1 {
        return Err(InventoryError::validation(
            "la cantidad recibida debe ser al menos 1",
        ));
    }
    let item = get_item(repo, access, clock, &id)?;
    if item.status != CatalogStatus::Active {
        return Err(InventoryError::new(
            "ITEM_INACTIVE",
            "el artículo está inactivo",
        ));
    }
    let clean_code = batch_code.map(str::trim).filter(|s| !s.is_empty());
    let clean_exp = expires_at.map(str::trim).filter(|s| !s.is_empty());
    if clean_code.is_some() != clean_exp.is_some() {
        return Err(InventoryError::validation(
            "lote y fecha de vencimiento van en pareja",
        ));
    }
    if item.item_kind != ItemKind::ExpirableConsumable && clean_code.is_some() {
        return Err(InventoryError::new(
            "ITEM_KIND_MISMATCH",
            "solo los consumibles con caducidad admiten código de lote y vencimiento",
        ));
    }
    if item.item_kind == ItemKind::ExpirableConsumable && clean_code.is_none() {
        return Err(InventoryError::validation(
            "los consumibles con caducidad requieren código de lote y vencimiento",
        ));
    }
    if let (Some(c), Some(e)) = (clean_code, clean_exp) {
        parse_iso_date(e)?;
        if item
            .batches
            .iter()
            .any(|b| b.batch_code == c && b.expires_at == e && b.status == BatchStatus::Quarantined)
        {
            return Err(InventoryError::new(
                "BATCH_UNAVAILABLE",
                "ese lote está en cuarentena y no puede reingresarse",
            ));
        }
    }
    let clean_cost = validate_cost_pair(unit_cost, cost_currency)?;
    let mut map = serde_json::Map::new();
    map.insert("qty".into(), json!(qty));
    if let (Some(c), Some(e)) = (clean_code, clean_exp) {
        map.insert("batchCode".into(), json!(c));
        map.insert("expiresAt".into(), json!(e));
    }
    if let (Some(cost), Some(cur)) = (clean_cost, cost_currency) {
        map.insert("unitCost".into(), json!(cost));
        map.insert("costCurrency".into(), json!(cur));
    }
    if let Some(r) = reason.map(str::trim).filter(|s| !s.is_empty()) {
        map.insert("reason".into(), json!(r));
    }
    repo.queue_operation(
        access,
        "RecordInventoryRestockIn",
        "inventory_item",
        &id,
        0,
        Value::Object(map),
        ids,
        clock,
    )
}

#[allow(clippy::too_many_arguments)]
pub fn set_batch_quarantine(
    repo: &mut SqliteInventoryRepository<'_>,
    access: &AccountAccess,
    batch_id: &str,
    expected_version: i64,
    quarantined: bool,
    reason: Option<&str>,
    ids: &impl IdGenerator,
    clock: &impl Clock,
) -> InventoryResult<InventoryMutationResult> {
    require_manage(access)?;
    let id = validate_uuid_v7(batch_id)?;
    let mut map = serde_json::Map::new();
    map.insert("quarantined".into(), json!(quarantined));
    if let Some(r) = reason.map(str::trim).filter(|s| !s.is_empty()) {
        map.insert("reason".into(), json!(r));
    }
    repo.queue_operation(
        access,
        "SetInventoryBatchQuarantine",
        "inventory_batch",
        &id,
        expected_version,
        Value::Object(map),
        ids,
        clock,
    )
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CycleCountEntryInput {
    pub item_id: String,
    pub counted_qty: i64,
}

pub fn submit_cycle_count(
    repo: &mut SqliteInventoryRepository<'_>,
    access: &AccountAccess,
    entries: Vec<CycleCountEntryInput>,
    reason: Option<&str>,
    ids: &impl IdGenerator,
    clock: &impl Clock,
) -> InventoryResult<InventoryMutationResult> {
    require_use(access)?;
    if entries.is_empty() || entries.len() > 500 {
        return Err(InventoryError::validation(
            "el conteo requiere entre 1 y 500 artículos",
        ));
    }
    let today = repo.today_local_for_account(&access.context, clock);
    let (items, _) = repo.list_items_and_batches(&access.context, today)?;
    let mut seen = HashSet::new();
    for entry in &entries {
        validate_uuid_v7(&entry.item_id)?;
        if entry.counted_qty < 0 || !seen.insert(entry.item_id.clone()) {
            return Err(InventoryError::validation(
                "cantidades válidas sin duplicados son obligatorias",
            ));
        }
        let item = items
            .iter()
            .find(|i| i.id == entry.item_id)
            .ok_or_else(|| InventoryError::not_found("artículo de inventario no encontrado"))?;
        if item.status != CatalogStatus::Active {
            return Err(InventoryError::new(
                "ITEM_INACTIVE",
                "el artículo está inactivo",
            ));
        }
        if item.item_kind == ItemKind::ExpirableConsumable && entry.counted_qty > item.current_qty {
            return Err(InventoryError::new(
                "BATCH_REQUIRED_FOR_EXPIRABLE",
                "los consumibles con caducidad requieren ingreso de lote para aumentar stock",
            ));
        }
    }
    let count_id = ids.new_id().to_string();
    let mut map = serde_json::Map::new();
    map.insert("entries".into(), json!(entries));
    if let Some(r) = reason.map(str::trim).filter(|s| !s.is_empty()) {
        map.insert("reason".into(), json!(r));
    }
    repo.queue_operation(
        access,
        "SubmitInventoryCycleCount",
        "inventory_item",
        &count_id,
        0,
        Value::Object(map),
        ids,
        clock,
    )
}

#[allow(clippy::too_many_arguments)]
pub fn update_instrument_status(
    repo: &mut SqliteInventoryRepository<'_>,
    access: &AccountAccess,
    item_id: &str,
    expected_version: i64,
    instrument_status: InstrumentStatus,
    maintenance_notes: Option<Option<&str>>,
    next_maintenance_date: Option<Option<&str>>,
    reason: Option<&str>,
    ids: &impl IdGenerator,
    clock: &impl Clock,
) -> InventoryResult<InventoryMutationResult> {
    require_manage(access)?;
    let id = validate_uuid_v7(item_id)?;
    let item = get_item(repo, access, clock, &id)?;
    if item.item_kind != ItemKind::ReusableInstrument {
        return Err(InventoryError::validation(
            "el estado operativo aplica solo a instrumental reutilizable",
        ));
    }
    let mut map = serde_json::Map::new();
    map.insert("instrumentStatus".into(), json!(instrument_status));
    match maintenance_notes {
        Some(Some(raw)) if !raw.trim().is_empty() => {
            map.insert("maintenanceNotes".into(), json!(raw.trim()));
        }
        Some(_) => {
            map.insert("maintenanceNotes".into(), Value::Null);
        }
        None => {}
    }
    match next_maintenance_date {
        Some(Some(raw)) if !raw.trim().is_empty() => {
            let clean = raw.trim();
            parse_iso_date(clean)?;
            map.insert("nextMaintenanceDate".into(), json!(clean));
        }
        Some(_) => {
            map.insert("nextMaintenanceDate".into(), Value::Null);
        }
        None => {}
    }
    if let Some(r) = reason.map(str::trim).filter(|s| !s.is_empty()) {
        map.insert("reason".into(), json!(r));
    }
    repo.queue_operation(
        access,
        "UpdateInventoryInstrumentStatus",
        "inventory_item",
        &id,
        expected_version,
        Value::Object(map),
        ids,
        clock,
    )
}

// --- Restock Orders ---

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct OrderLineRequest {
    pub item_id: String,
    pub requested_qty: i64,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ReceiveLineRequest {
    pub item_id: String,
    pub received_qty: i64,
    #[serde(default)]
    pub unit_cost: Option<String>,
    #[serde(default)]
    pub cost_currency: Option<CostCurrency>,
    #[serde(default)]
    pub batch_code: Option<String>,
    #[serde(default)]
    pub expires_at: Option<String>,
}

pub fn create_restock_order(
    repo: &mut SqliteInventoryRepository<'_>,
    access: &AccountAccess,
    supplier_id: Option<&str>,
    notes: Option<&str>,
    lines: Vec<OrderLineRequest>,
    ids: &impl IdGenerator,
    clock: &impl Clock,
) -> InventoryResult<InventoryMutationResult> {
    require_manage(access)?;
    if lines.is_empty() {
        return Err(InventoryError::validation(
            "la orden requiere al menos un artículo",
        ));
    }
    let mut seen = HashSet::new();
    for line in &lines {
        validate_uuid_v7(&line.item_id)?;
        if line.requested_qty < 1 || !seen.insert(line.item_id.clone()) {
            return Err(InventoryError::validation(
                "líneas únicas con cantidad >= 1",
            ));
        }
    }
    let id = ids.new_id().to_string();
    let mut map = serde_json::Map::new();
    if let Some(sup) = supplier_id {
        map.insert("supplierId".into(), json!(validate_uuid_v7(sup)?));
    }
    if let Some(n) = notes.map(str::trim).filter(|s| !s.is_empty()) {
        map.insert("notes".into(), json!(n));
    }
    map.insert("lines".into(), json!(lines));
    repo.queue_operation(
        access,
        "CreateInventoryRestockOrder",
        "inventory_restock_order",
        &id,
        0,
        Value::Object(map),
        ids,
        clock,
    )
}

pub fn update_restock_order(
    repo: &mut SqliteInventoryRepository<'_>,
    access: &AccountAccess,
    order_id: &str,
    expected_version: i64,
    payload: Value,
    ids: &impl IdGenerator,
    clock: &impl Clock,
) -> InventoryResult<InventoryMutationResult> {
    require_manage(access)?;
    let id = validate_uuid_v7(order_id)?;
    let order = get_restock_order(repo, access, &id)?;
    if order.status != RestockOrderStatus::Draft {
        return Err(InventoryError::new(
            "INVALID_STATE_TRANSITION",
            "solo se editan órdenes en borrador",
        ));
    }
    repo.queue_operation(
        access,
        "UpdateInventoryRestockOrder",
        "inventory_restock_order",
        &id,
        expected_version,
        payload,
        ids,
        clock,
    )
}

pub fn mark_restock_order_sent(
    repo: &mut SqliteInventoryRepository<'_>,
    access: &AccountAccess,
    order_id: &str,
    expected_version: i64,
    ids: &impl IdGenerator,
    clock: &impl Clock,
) -> InventoryResult<InventoryMutationResult> {
    require_manage(access)?;
    let id = validate_uuid_v7(order_id)?;
    let order = get_restock_order(repo, access, &id)?;
    if order.status != RestockOrderStatus::Draft {
        return Err(InventoryError::new(
            "INVALID_STATE_TRANSITION",
            "solo se marcan como enviadas órdenes en borrador",
        ));
    }
    repo.queue_operation(
        access,
        "MarkInventoryRestockOrderSent",
        "inventory_restock_order",
        &id,
        expected_version,
        json!({}),
        ids,
        clock,
    )
}

#[allow(clippy::too_many_arguments)]
pub fn receive_restock_order(
    repo: &mut SqliteInventoryRepository<'_>,
    access: &AccountAccess,
    order_id: &str,
    expected_version: i64,
    lines: Vec<ReceiveLineRequest>,
    notes: Option<&str>,
    ids: &impl IdGenerator,
    clock: &impl Clock,
) -> InventoryResult<InventoryMutationResult> {
    require_manage(access)?;
    let id = validate_uuid_v7(order_id)?;
    let order = get_restock_order(repo, access, &id)?;
    if !matches!(
        order.status,
        RestockOrderStatus::Draft | RestockOrderStatus::Sent
    ) {
        return Err(InventoryError::new(
            "INVALID_STATE_TRANSITION",
            "esta orden ya fue procesada",
        ));
    }
    if lines.is_empty() || lines.len() > 200 {
        return Err(InventoryError::validation(
            "la recepción requiere al menos una línea válida",
        ));
    }
    let today = repo.today_local_for_account(&access.context, clock);
    let (items, _) = repo.list_items_and_batches(&access.context, today)?;
    let order_line_ids: HashSet<&str> = order.lines.iter().map(|l| l.item_id.as_str()).collect();
    let mut seen_items = HashSet::new();
    for line in &lines {
        validate_uuid_v7(&line.item_id)?;
        if !seen_items.insert(line.item_id.as_str()) {
            return Err(InventoryError::validation(
                "no repitas el mismo artículo en líneas distintas",
            ));
        }
        if !order_line_ids.contains(line.item_id.as_str()) {
            return Err(InventoryError::validation(
                "el artículo recibido no pertenece a este pedido",
            ));
        }
        validate_cost_pair(line.unit_cost.as_deref(), line.cost_currency)?;
        if line.received_qty < 0 {
            return Err(InventoryError::validation(
                "la cantidad recibida no puede ser negativa",
            ));
        }
        let item = items
            .iter()
            .find(|i| i.id == line.item_id)
            .ok_or_else(|| InventoryError::not_found("artículo de inventario no encontrado"))?;
        if item.status != CatalogStatus::Active {
            return Err(InventoryError::new(
                "ITEM_INACTIVE",
                "el artículo está inactivo",
            ));
        }
        let clean_code = line
            .batch_code
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty());
        let clean_exp = line
            .expires_at
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty());
        if clean_code.is_some() != clean_exp.is_some() {
            return Err(InventoryError::validation(
                "lote y fecha de vencimiento van en pareja",
            ));
        }
        if item.item_kind != ItemKind::ExpirableConsumable && clean_code.is_some() {
            return Err(InventoryError::new(
                "ITEM_KIND_MISMATCH",
                "solo los consumibles con caducidad admiten código de lote y vencimiento",
            ));
        }
        if item.item_kind == ItemKind::ExpirableConsumable && line.received_qty > 0 {
            let (Some(code), Some(exp)) = (clean_code, clean_exp) else {
                return Err(InventoryError::validation(
                    "los consumibles con caducidad requieren código de lote y vencimiento",
                ));
            };
            parse_iso_date(exp)?;
            if item.batches.iter().any(|b| {
                b.batch_code == code && b.expires_at == exp && b.status == BatchStatus::Quarantined
            }) {
                return Err(InventoryError::new(
                    "BATCH_UNAVAILABLE",
                    "ese lote está en cuarentena y no puede reingresarse",
                ));
            }
        } else if let Some(exp) = clean_exp {
            parse_iso_date(exp)?;
        }
    }
    let mut map = serde_json::Map::new();
    map.insert("lines".into(), json!(lines));
    if let Some(n) = notes.map(str::trim).filter(|s| !s.is_empty()) {
        map.insert("notes".into(), json!(n));
    }
    repo.queue_operation(
        access,
        "ReceiveInventoryRestockOrder",
        "inventory_restock_order",
        &id,
        expected_version,
        Value::Object(map),
        ids,
        clock,
    )
}

pub fn cancel_restock_order(
    repo: &mut SqliteInventoryRepository<'_>,
    access: &AccountAccess,
    order_id: &str,
    expected_version: i64,
    reason: Option<&str>,
    ids: &impl IdGenerator,
    clock: &impl Clock,
) -> InventoryResult<InventoryMutationResult> {
    require_manage(access)?;
    let id = validate_uuid_v7(order_id)?;
    let order = get_restock_order(repo, access, &id)?;
    if !matches!(
        order.status,
        RestockOrderStatus::Draft | RestockOrderStatus::Sent
    ) {
        return Err(InventoryError::new(
            "INVALID_STATE_TRANSITION",
            "esta orden no puede cancelarse",
        ));
    }
    let mut map = serde_json::Map::new();
    if let Some(r) = reason.map(str::trim).filter(|s| !s.is_empty()) {
        map.insert("reason".into(), json!(r));
    }
    repo.queue_operation(
        access,
        "CancelInventoryRestockOrder",
        "inventory_restock_order",
        &id,
        expected_version,
        Value::Object(map),
        ids,
        clock,
    )
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum InventoryBatchMovementOp {
    Usage,
    Waste,
    RestockIn,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct InventoryBatchMovementEntry {
    pub op: InventoryBatchMovementOp,
    pub item_id: String,
    pub qty: i64,
    #[serde(default)]
    pub kind: Option<MovementKind>,
    #[serde(default)]
    pub batch_id: Option<String>,
    #[serde(default)]
    pub batch_code: Option<String>,
    #[serde(default)]
    pub expires_at: Option<String>,
    #[serde(default)]
    pub unit_cost: Option<String>,
    #[serde(default)]
    pub cost_currency: Option<CostCurrency>,
    #[serde(default)]
    pub reason: Option<String>,
}

pub fn apply_movements_batch(
    repo: &mut SqliteInventoryRepository<'_>,
    access: &AccountAccess,
    entries: Vec<InventoryBatchMovementEntry>,
    ids: &impl IdGenerator,
    clock: &impl Clock,
) -> InventoryResult<Vec<InventoryMutationResult>> {
    if entries.is_empty() || entries.len() > 50 {
        return Err(InventoryError::validation(
            "el lote de movimientos requiere entre 1 y 50 operaciones",
        ));
    }
    for entry in &entries {
        match entry.op {
            InventoryBatchMovementOp::Usage => require_use(access)?,
            InventoryBatchMovementOp::Waste | InventoryBatchMovementOp::RestockIn => {
                require_manage(access)?
            }
        }
    }

    repo.run_atomic_batch(access, |tx, current| {
        let (today, mut items_state) =
            SqliteInventoryRepository::load_items_state_in_tx(tx, &current.context, clock)?;
        let mut results = Vec::with_capacity(entries.len());

        for entry in entries {
            let item_id = validate_uuid_v7(&entry.item_id)?;
            if entry.qty < 1 {
                return Err(InventoryError::validation(
                    "la cantidad debe ser al menos 1",
                ));
            }
            let item_idx = items_state
                .iter()
                .position(|i| i.id == item_id)
                .ok_or_else(|| InventoryError::not_found("artículo de inventario no encontrado"))?;
            if items_state[item_idx].status != CatalogStatus::Active {
                return Err(InventoryError::new(
                    "ITEM_INACTIVE",
                    "el artículo está inactivo",
                ));
            }

            let action = match entry.op {
                InventoryBatchMovementOp::Usage => {
                    require_use(current)?;
                    "RecordInventoryUsage"
                }
                InventoryBatchMovementOp::Waste => {
                    require_manage(current)?;
                    "RecordInventoryWaste"
                }
                InventoryBatchMovementOp::RestockIn => {
                    require_manage(current)?;
                    "RecordInventoryRestockIn"
                }
            };
            if !current.allows_offline(action) {
                return Err(InventoryError::denied(
                    "no tiene permisos vigentes para esta acción de inventario",
                ));
            }

            let payload = match entry.op {
                InventoryBatchMovementOp::Usage => {
                    let item = &mut items_state[item_idx];
                    if item.item_kind == ItemKind::ReusableInstrument {
                        return Err(InventoryError::validation(
                            "el instrumental reutilizable usa estado operativo, no consumo descartable",
                        ));
                    }
                    if item.current_qty < entry.qty {
                        return Err(InventoryError::new(
                            "INSUFFICIENT_STOCK",
                            "stock insuficiente para descontar",
                        ));
                    }
                    let validated_batch_id = entry
                        .batch_id
                        .as_deref()
                        .map(validate_uuid_v7)
                        .transpose()?;
                    if item.item_kind != ItemKind::ExpirableConsumable
                        && validated_batch_id.is_some()
                    {
                        return Err(InventoryError::new(
                            "ITEM_KIND_MISMATCH",
                            "solo los consumibles con caducidad admiten lote específico",
                        ));
                    }
                    if item.item_kind == ItemKind::ExpirableConsumable
                        && validated_batch_id.is_none()
                    {
                        let candidates: Vec<FefoCandidate> = item
                            .batches
                            .iter()
                            .filter_map(|b| {
                                Some(FefoCandidate {
                                    batch_id: b.id.clone(),
                                    expires_at: parse_iso_date(&b.expires_at).ok()?,
                                    qty_remaining: b.qty_remaining,
                                    status: b.status,
                                })
                            })
                            .collect();
                        let plan = plan_fefo_deduction(&candidates, entry.qty, today)?;
                        for alloc in plan {
                            if let Some(b) = item.batches.iter_mut().find(|b| b.id == alloc.batch_id) {
                                b.qty_remaining -= alloc.qty_taken;
                                if b.qty_remaining == 0 {
                                    b.status = BatchStatus::Depleted;
                                }
                            }
                        }
                    } else if let Some(bid) = validated_batch_id.as_deref() {
                        let b = item
                            .batches
                            .iter_mut()
                            .find(|b| b.id == bid)
                            .ok_or_else(|| InventoryError::not_found("lote no encontrado"))?;
                        if parse_iso_date(&b.expires_at).is_ok_and(|d| d < today) {
                            return Err(InventoryError::new(
                                "BATCH_EXPIRED",
                                "el lote especificado está vencido",
                            ));
                        }
                        if b.status != BatchStatus::Active {
                            return Err(InventoryError::new(
                                "BATCH_UNAVAILABLE",
                                "el lote no está disponible para uso",
                            ));
                        }
                        if b.qty_remaining < entry.qty {
                            return Err(InventoryError::new(
                                "INSUFFICIENT_STOCK",
                                "el lote no tiene stock suficiente",
                            ));
                        }
                        b.qty_remaining -= entry.qty;
                        if b.qty_remaining == 0 {
                            b.status = BatchStatus::Depleted;
                        }
                    }
                    item.current_qty -= entry.qty;

                    let mut map = serde_json::Map::new();
                    map.insert("qty".into(), json!(entry.qty));
                    if let Some(bid) = validated_batch_id {
                        map.insert("batchId".into(), json!(bid));
                    }
                    if let Some(r) = entry.reason.as_deref().map(str::trim).filter(|s| !s.is_empty())
                    {
                        map.insert("reason".into(), json!(r));
                    }
                    Value::Object(map)
                }
                InventoryBatchMovementOp::Waste => {
                    let kind = entry
                        .kind
                        .ok_or_else(|| InventoryError::validation("tipo de merma inválido"))?;
                    if !matches!(
                        kind,
                        MovementKind::WasteExpired | MovementKind::WasteDamaged
                    ) {
                        return Err(InventoryError::validation("tipo de merma inválido"));
                    }
                    let item = &mut items_state[item_idx];
                    if item.item_kind == ItemKind::ReusableInstrument {
                        return Err(InventoryError::new(
                            "ITEM_KIND_MISMATCH",
                            "el instrumental reutilizable no registra mermas descartables",
                        ));
                    }
                    if item.current_qty < entry.qty {
                        return Err(InventoryError::new(
                            "INSUFFICIENT_STOCK",
                            "stock insuficiente para registrar merma",
                        ));
                    }
                    let validated_batch_id = entry
                        .batch_id
                        .as_deref()
                        .map(validate_uuid_v7)
                        .transpose()?;
                    if item.item_kind != ItemKind::ExpirableConsumable
                        && validated_batch_id.is_some()
                    {
                        return Err(InventoryError::new(
                            "ITEM_KIND_MISMATCH",
                            "solo los consumibles con caducidad admiten lote específico",
                        ));
                    }
                    if item.item_kind == ItemKind::ExpirableConsumable {
                        if let Some(bid) = validated_batch_id.as_deref() {
                            let b = item
                                .batches
                                .iter_mut()
                                .find(|b| b.id == bid)
                                .ok_or_else(|| InventoryError::not_found("lote no encontrado"))?;
                            if b.qty_remaining < entry.qty {
                                return Err(InventoryError::new(
                                    "INSUFFICIENT_STOCK",
                                    "el lote no tiene stock suficiente",
                                ));
                            }
                            b.qty_remaining -= entry.qty;
                            if b.qty_remaining == 0 {
                                b.status = BatchStatus::Depleted;
                            }
                        } else {
                            // Keep ordering identical to intents.rs::deduct_waste_local_batches.
                            let mut indices: Vec<usize> = item
                                .batches
                                .iter()
                                .enumerate()
                                .filter(|(_, b)| {
                                    if b.qty_remaining <= 0 {
                                        return false;
                                    }
                                    if kind == MovementKind::WasteExpired {
                                        parse_iso_date(&b.expires_at).is_ok_and(|d| d < today)
                                    } else {
                                        true
                                    }
                                })
                                .map(|(idx, _)| idx)
                                .collect();
                            if kind == MovementKind::WasteExpired {
                                let expired_qty = indices.iter().try_fold(0i64, |acc, &idx| {
                                    acc.checked_add(item.batches[idx].qty_remaining).ok_or_else(
                                        || InventoryError::validation("cantidad fuera de rango"),
                                    )
                                })?;
                                if expired_qty < entry.qty {
                                    return Err(InventoryError::new(
                                        "INSUFFICIENT_STOCK",
                                        "no hay suficiente stock vencido para esa merma",
                                    ));
                                }
                            }
                            indices.sort_by(|&a, &b| {
                                let rank_a = if kind == MovementKind::WasteDamaged {
                                    u8::from(item.batches[a].status != BatchStatus::Quarantined)
                                } else {
                                    u8::from(item.batches[a].status != BatchStatus::Active)
                                };
                                let rank_b = if kind == MovementKind::WasteDamaged {
                                    u8::from(item.batches[b].status != BatchStatus::Quarantined)
                                } else {
                                    u8::from(item.batches[b].status != BatchStatus::Active)
                                };
                                rank_a
                                    .cmp(&rank_b)
                                    .then_with(|| {
                                        item.batches[a]
                                            .expires_at
                                            .cmp(&item.batches[b].expires_at)
                                    })
                                    .then_with(|| item.batches[a].id.cmp(&item.batches[b].id))
                            });
                            let mut rem = entry.qty;
                            for idx in indices {
                                if rem == 0 {
                                    break;
                                }
                                let b = &mut item.batches[idx];
                                let take = rem.min(b.qty_remaining);
                                b.qty_remaining -= take;
                                rem -= take;
                                if b.qty_remaining == 0 {
                                    b.status = BatchStatus::Depleted;
                                }
                            }
                        }
                    }
                    item.current_qty -= entry.qty;

                    let mut map = serde_json::Map::new();
                    map.insert("kind".into(), json!(kind));
                    map.insert("qty".into(), json!(entry.qty));
                    if let Some(bid) = validated_batch_id {
                        map.insert("batchId".into(), json!(bid));
                    }
                    if let Some(r) = entry.reason.as_deref().map(str::trim).filter(|s| !s.is_empty())
                    {
                        map.insert("reason".into(), json!(r));
                    }
                    Value::Object(map)
                }
                InventoryBatchMovementOp::RestockIn => {
                    let clean_code = entry
                        .batch_code
                        .as_deref()
                        .map(str::trim)
                        .filter(|s| !s.is_empty());
                    let clean_exp = entry
                        .expires_at
                        .as_deref()
                        .map(str::trim)
                        .filter(|s| !s.is_empty());
                    if clean_code.is_some() != clean_exp.is_some() {
                        return Err(InventoryError::validation(
                            "lote y fecha de vencimiento van en pareja",
                        ));
                    }
                    let item = &mut items_state[item_idx];
                    if item.item_kind == ItemKind::ReusableInstrument {
                        return Err(InventoryError::new(
                            "ITEM_KIND_MISMATCH",
                            "el instrumental reutilizable no registra ingresos de stock consumible",
                        ));
                    }
                    if item.item_kind != ItemKind::ExpirableConsumable && clean_code.is_some() {
                        return Err(InventoryError::new(
                            "ITEM_KIND_MISMATCH",
                            "solo los consumibles con caducidad admiten código de lote y vencimiento",
                        ));
                    }
                    if item.item_kind == ItemKind::ExpirableConsumable && clean_code.is_none() {
                        return Err(InventoryError::validation(
                            "los consumibles con caducidad requieren código de lote y vencimiento",
                        ));
                    }
                    if let (Some(c), Some(e)) = (clean_code, clean_exp) {
                        parse_iso_date(e)?;
                        if item.batches.iter().any(|b| {
                            b.batch_code == c
                                && b.expires_at == e
                                && b.status == BatchStatus::Quarantined
                        }) {
                            return Err(InventoryError::new(
                                "BATCH_UNAVAILABLE",
                                "ese lote está en cuarentena y no puede reingresarse",
                            ));
                        }
                        if let Some(existing) = item
                            .batches
                            .iter_mut()
                            .find(|b| b.batch_code == c && b.expires_at == e)
                        {
                            existing.qty_remaining = existing
                                .qty_remaining
                                .checked_add(entry.qty)
                                .ok_or_else(|| InventoryError::validation("cantidad fuera de rango"))?;
                            existing.status = BatchStatus::Active;
                        } else {
                            item.batches.push(super::views::InventoryBatchView {
                                id: ids.new_id().to_string(),
                                account_id: current.context.account_id.as_str().to_owned(),
                                item_id: item.id.clone(),
                                batch_code: c.to_owned(),
                                expires_at: e.to_owned(),
                                qty_remaining: entry.qty,
                                status: BatchStatus::Active,
                                expiry_band: super::domain::classify_expiry_band(
                                    parse_iso_date(e)?,
                                    today,
                                ),
                                quarantine_reason: None,
                                created_at: None,
                                updated_at: None,
                                version: 1,
                                is_provisional: true,
                            });
                        }
                    }
                    let clean_cost =
                        validate_cost_pair(entry.unit_cost.as_deref(), entry.cost_currency)?;
                    item.current_qty = item
                        .current_qty
                        .checked_add(entry.qty)
                        .ok_or_else(|| InventoryError::validation("cantidad fuera de rango"))?;

                    let mut map = serde_json::Map::new();
                    map.insert("qty".into(), json!(entry.qty));
                    if let (Some(c), Some(e)) = (clean_code, clean_exp) {
                        map.insert("batchCode".into(), json!(c));
                        map.insert("expiresAt".into(), json!(e));
                    }
                    if let (Some(cost), Some(cur)) = (clean_cost, entry.cost_currency) {
                        map.insert("unitCost".into(), json!(cost));
                        map.insert("costCurrency".into(), json!(cur));
                    }
                    if let Some(r) = entry.reason.as_deref().map(str::trim).filter(|s| !s.is_empty())
                    {
                        map.insert("reason".into(), json!(r));
                    }
                    Value::Object(map)
                }
            };

            let res = SqliteInventoryRepository::queue_operation_in_tx(
                tx,
                current,
                action,
                "inventory_item",
                &item_id,
                0,
                payload,
                ids,
                clock,
            )?;
            results.push(res);
        }

        Ok(results)
    })
}
