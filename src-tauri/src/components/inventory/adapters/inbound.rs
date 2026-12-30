//! Typed Tauri IPC commands for Practice Inventory. React never supplies scope/account.

use super::super::{
    application::{
        self, CreateItemInput, CreateSupplierInput, CycleCountEntryInput,
        InventoryBatchMovementEntry, OrderLineRequest, ReceiveLineRequest,
    },
    domain::{
        CatalogStatus, CostCurrency, ExpiryBand, InstrumentStatus, InventoryError, InventoryResult,
        MovementKind, TemplateProfile,
    },
    templates::StarterTemplateItem,
    views::{
        ExpiringBatchView, InventoryAccessView, InventoryItemView, InventoryLocationView,
        InventoryMovementView, InventoryMutationResult, InventorySummaryView,
        InventorySupplierView, RestockOrderView, RestockSuggestionView,
    },
};
use super::outbound::SqliteInventoryRepository;
use crate::{
    components::identity::{domain::AccountAccess, repository::SqliteAccessStore},
    shared_kernel::{SystemClock, UuidV7Generator},
};
use rusqlite::Connection;
use serde::Deserialize;
use serde_json::Value;
use std::sync::Mutex;
use tauri::State;

fn locked() -> InventoryError {
    InventoryError::new("INTERNAL_ERROR", "base local no disponible")
}

fn with_repo<T>(
    connection: &State<Mutex<Connection>>,
    work: impl FnOnce(&mut SqliteInventoryRepository<'_>, &AccountAccess) -> InventoryResult<T>,
) -> InventoryResult<T> {
    let mut guard = connection.lock().map_err(|_| locked())?;
    let access = SqliteAccessStore.selected_access(&guard)?.ok_or_else(|| {
        InventoryError::new(
            "AUTHENTICATION_REQUIRED",
            "inicie sesión y elija una cuenta",
        )
    })?;
    let mut repo = SqliteInventoryRepository {
        connection: &mut guard,
    };
    work(&mut repo, &access)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ItemIdRequest {
    pub item_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct OrderIdRequest {
    pub order_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ExpiringBatchesRequest {
    #[serde(default)]
    pub band: Option<ExpiryBand>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RestockSuggestionsRequest {
    #[serde(default)]
    pub supplier_id: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TemplatesQueryRequest {
    #[serde(default)]
    pub profile: Option<TemplateProfile>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CreateLocationRequest {
    pub name: String,
    #[serde(default)]
    pub description: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UpdateEntityPatchRequest {
    pub id: String,
    pub expected_version: i64,
    pub patch: Value,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SetEntityStatusRequest {
    pub id: String,
    pub expected_version: i64,
    pub status: CatalogStatus,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ApplyTemplateRequest {
    pub profiles: Vec<TemplateProfile>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RecordUsageRequest {
    pub item_id: String,
    pub qty: i64,
    #[serde(default)]
    pub batch_id: Option<String>,
    #[serde(default)]
    pub reason: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RecordWasteRequest {
    pub item_id: String,
    pub kind: MovementKind,
    pub qty: i64,
    #[serde(default)]
    pub batch_id: Option<String>,
    #[serde(default)]
    pub reason: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RecordRestockInRequest {
    pub item_id: String,
    pub qty: i64,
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

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SetBatchQuarantineRequest {
    pub batch_id: String,
    pub expected_version: i64,
    pub quarantined: bool,
    #[serde(default)]
    pub reason: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SubmitCycleCountRequest {
    pub entries: Vec<CycleCountEntryInput>,
    #[serde(default)]
    pub reason: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UpdateInstrumentStatusRequest {
    pub item_id: String,
    pub expected_version: i64,
    pub instrument_status: InstrumentStatus,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    pub maintenance_notes: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    pub next_maintenance_date: Option<Option<String>>,
    #[serde(default)]
    pub reason: Option<String>,
}

fn deserialize_double_option<'de, T, D>(deserializer: D) -> Result<Option<Option<T>>, D::Error>
where
    T: Deserialize<'de>,
    D: serde::Deserializer<'de>,
{
    Deserialize::deserialize(deserializer).map(Some)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CreateRestockOrderRequest {
    #[serde(default)]
    pub supplier_id: Option<String>,
    #[serde(default)]
    pub notes: Option<String>,
    pub lines: Vec<OrderLineRequest>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct OrderVersionRequest {
    pub order_id: String,
    pub expected_version: i64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ReceiveRestockOrderRequest {
    pub order_id: String,
    pub expected_version: i64,
    pub lines: Vec<ReceiveLineRequest>,
    #[serde(default)]
    pub notes: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CancelRestockOrderRequest {
    pub order_id: String,
    pub expected_version: i64,
    #[serde(default)]
    pub reason: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ApplyMovementsBatchRequest {
    pub entries: Vec<InventoryBatchMovementEntry>,
}

#[tauri::command]
pub fn inventory_get_access(c: State<Mutex<Connection>>) -> InventoryResult<InventoryAccessView> {
    with_repo(&c, |_, access| Ok(application::get_access(access)))
}

#[tauri::command]
pub fn inventory_get_summary(c: State<Mutex<Connection>>) -> InventoryResult<InventorySummaryView> {
    with_repo(&c, |repo, access| {
        application::get_summary(repo, access, &SystemClock)
    })
}

#[tauri::command]
pub fn inventory_list_locations(
    c: State<Mutex<Connection>>,
) -> InventoryResult<Vec<InventoryLocationView>> {
    with_repo(&c, |repo, access| application::list_locations(repo, access))
}

#[tauri::command]
pub fn inventory_list_suppliers(
    c: State<Mutex<Connection>>,
) -> InventoryResult<Vec<InventorySupplierView>> {
    with_repo(&c, |repo, access| application::list_suppliers(repo, access))
}

#[tauri::command]
pub fn inventory_list_items(
    c: State<Mutex<Connection>>,
) -> InventoryResult<Vec<InventoryItemView>> {
    with_repo(&c, |repo, access| {
        application::list_items(repo, access, &SystemClock)
    })
}

#[tauri::command]
pub fn inventory_get_item(
    c: State<Mutex<Connection>>,
    request: ItemIdRequest,
) -> InventoryResult<InventoryItemView> {
    with_repo(&c, |repo, access| {
        application::get_item(repo, access, &SystemClock, &request.item_id)
    })
}

#[tauri::command]
pub fn inventory_list_item_movements(
    c: State<Mutex<Connection>>,
    request: ItemIdRequest,
) -> InventoryResult<Vec<InventoryMovementView>> {
    with_repo(&c, |repo, access| {
        application::list_item_movements(repo, access, &SystemClock, &request.item_id)
    })
}

#[tauri::command]
pub fn inventory_list_expiring_batches(
    c: State<Mutex<Connection>>,
    request: Option<ExpiringBatchesRequest>,
) -> InventoryResult<Vec<ExpiringBatchView>> {
    with_repo(&c, |repo, access| {
        application::list_expiring_batches(repo, access, &SystemClock, request.and_then(|r| r.band))
    })
}

#[tauri::command]
pub fn inventory_list_restock_suggestions(
    c: State<Mutex<Connection>>,
    request: Option<RestockSuggestionsRequest>,
) -> InventoryResult<Vec<RestockSuggestionView>> {
    with_repo(&c, |repo, access| {
        let sup = request.as_ref().and_then(|r| r.supplier_id.as_deref());
        application::list_restock_suggestions(repo, access, &SystemClock, sup)
    })
}

#[tauri::command]
pub fn inventory_list_restock_orders(
    c: State<Mutex<Connection>>,
) -> InventoryResult<Vec<RestockOrderView>> {
    with_repo(&c, |repo, access| {
        application::list_restock_orders(repo, access)
    })
}

#[tauri::command]
pub fn inventory_get_restock_order(
    c: State<Mutex<Connection>>,
    request: OrderIdRequest,
) -> InventoryResult<RestockOrderView> {
    with_repo(&c, |repo, access| {
        application::get_restock_order(repo, access, &request.order_id)
    })
}

#[tauri::command]
pub fn inventory_list_templates(
    c: State<Mutex<Connection>>,
    request: Option<TemplatesQueryRequest>,
) -> InventoryResult<Vec<StarterTemplateItem>> {
    with_repo(&c, |_, access| {
        application::list_templates(access, request.and_then(|r| r.profile))
    })
}

#[tauri::command]
pub fn inventory_create_location(
    c: State<Mutex<Connection>>,
    request: CreateLocationRequest,
) -> InventoryResult<InventoryMutationResult> {
    with_repo(&c, |repo, access| {
        application::create_location(
            repo,
            access,
            &request.name,
            request.description.as_deref(),
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[tauri::command]
pub fn inventory_update_location(
    c: State<Mutex<Connection>>,
    request: UpdateEntityPatchRequest,
) -> InventoryResult<InventoryMutationResult> {
    with_repo(&c, |repo, access| {
        application::update_location(
            repo,
            access,
            &request.id,
            request.expected_version,
            request.patch,
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[tauri::command]
pub fn inventory_set_location_status(
    c: State<Mutex<Connection>>,
    request: SetEntityStatusRequest,
) -> InventoryResult<InventoryMutationResult> {
    with_repo(&c, |repo, access| {
        application::set_location_status(
            repo,
            access,
            &request.id,
            request.expected_version,
            request.status,
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[tauri::command]
pub fn inventory_create_supplier(
    c: State<Mutex<Connection>>,
    request: CreateSupplierInput,
) -> InventoryResult<InventoryMutationResult> {
    with_repo(&c, |repo, access| {
        application::create_supplier(repo, access, request, &UuidV7Generator, &SystemClock)
    })
}

#[tauri::command]
pub fn inventory_update_supplier(
    c: State<Mutex<Connection>>,
    request: UpdateEntityPatchRequest,
) -> InventoryResult<InventoryMutationResult> {
    with_repo(&c, |repo, access| {
        application::update_supplier(
            repo,
            access,
            &request.id,
            request.expected_version,
            request.patch,
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[tauri::command]
pub fn inventory_set_supplier_status(
    c: State<Mutex<Connection>>,
    request: SetEntityStatusRequest,
) -> InventoryResult<InventoryMutationResult> {
    with_repo(&c, |repo, access| {
        application::set_supplier_status(
            repo,
            access,
            &request.id,
            request.expected_version,
            request.status,
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[tauri::command]
pub fn inventory_create_item(
    c: State<Mutex<Connection>>,
    request: CreateItemInput,
) -> InventoryResult<InventoryMutationResult> {
    with_repo(&c, |repo, access| {
        application::create_item(repo, access, request, &UuidV7Generator, &SystemClock)
    })
}

#[tauri::command]
pub fn inventory_update_item(
    c: State<Mutex<Connection>>,
    request: UpdateEntityPatchRequest,
) -> InventoryResult<InventoryMutationResult> {
    with_repo(&c, |repo, access| {
        application::update_item(
            repo,
            access,
            &request.id,
            request.expected_version,
            request.patch,
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[tauri::command]
pub fn inventory_set_item_status(
    c: State<Mutex<Connection>>,
    request: SetEntityStatusRequest,
) -> InventoryResult<InventoryMutationResult> {
    with_repo(&c, |repo, access| {
        application::set_item_status(
            repo,
            access,
            &request.id,
            request.expected_version,
            request.status,
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[tauri::command]
pub fn inventory_apply_template(
    c: State<Mutex<Connection>>,
    request: ApplyTemplateRequest,
) -> InventoryResult<InventoryMutationResult> {
    with_repo(&c, |repo, access| {
        application::apply_template(
            repo,
            access,
            request.profiles,
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[tauri::command]
pub fn inventory_record_usage(
    c: State<Mutex<Connection>>,
    request: RecordUsageRequest,
) -> InventoryResult<InventoryMutationResult> {
    with_repo(&c, |repo, access| {
        application::record_usage(
            repo,
            access,
            &request.item_id,
            request.qty,
            request.batch_id.as_deref(),
            request.reason.as_deref(),
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[tauri::command]
pub fn inventory_record_waste(
    c: State<Mutex<Connection>>,
    request: RecordWasteRequest,
) -> InventoryResult<InventoryMutationResult> {
    with_repo(&c, |repo, access| {
        application::record_waste(
            repo,
            access,
            &request.item_id,
            request.kind,
            request.qty,
            request.batch_id.as_deref(),
            request.reason.as_deref(),
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[tauri::command]
pub fn inventory_record_restock_in(
    c: State<Mutex<Connection>>,
    request: RecordRestockInRequest,
) -> InventoryResult<InventoryMutationResult> {
    with_repo(&c, |repo, access| {
        application::record_restock_in(
            repo,
            access,
            &request.item_id,
            request.qty,
            request.batch_code.as_deref(),
            request.expires_at.as_deref(),
            request.unit_cost.as_deref(),
            request.cost_currency,
            request.reason.as_deref(),
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[tauri::command]
pub fn inventory_set_batch_quarantine(
    c: State<Mutex<Connection>>,
    request: SetBatchQuarantineRequest,
) -> InventoryResult<InventoryMutationResult> {
    with_repo(&c, |repo, access| {
        application::set_batch_quarantine(
            repo,
            access,
            &request.batch_id,
            request.expected_version,
            request.quarantined,
            request.reason.as_deref(),
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[tauri::command]
pub fn inventory_submit_cycle_count(
    c: State<Mutex<Connection>>,
    request: SubmitCycleCountRequest,
) -> InventoryResult<InventoryMutationResult> {
    with_repo(&c, |repo, access| {
        application::submit_cycle_count(
            repo,
            access,
            request.entries,
            request.reason.as_deref(),
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[tauri::command]
pub fn inventory_update_instrument_status(
    c: State<Mutex<Connection>>,
    request: UpdateInstrumentStatusRequest,
) -> InventoryResult<InventoryMutationResult> {
    with_repo(&c, |repo, access| {
        application::update_instrument_status(
            repo,
            access,
            &request.item_id,
            request.expected_version,
            request.instrument_status,
            request.maintenance_notes.as_ref().map(|v| v.as_deref()),
            request.next_maintenance_date.as_ref().map(|v| v.as_deref()),
            request.reason.as_deref(),
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[tauri::command]
pub fn inventory_create_restock_order(
    c: State<Mutex<Connection>>,
    request: CreateRestockOrderRequest,
) -> InventoryResult<InventoryMutationResult> {
    with_repo(&c, |repo, access| {
        application::create_restock_order(
            repo,
            access,
            request.supplier_id.as_deref(),
            request.notes.as_deref(),
            request.lines,
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[tauri::command]
pub fn inventory_update_restock_order(
    c: State<Mutex<Connection>>,
    request: UpdateEntityPatchRequest,
) -> InventoryResult<InventoryMutationResult> {
    with_repo(&c, |repo, access| {
        application::update_restock_order(
            repo,
            access,
            &request.id,
            request.expected_version,
            request.patch,
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[tauri::command]
pub fn inventory_mark_restock_order_sent(
    c: State<Mutex<Connection>>,
    request: OrderVersionRequest,
) -> InventoryResult<InventoryMutationResult> {
    with_repo(&c, |repo, access| {
        application::mark_restock_order_sent(
            repo,
            access,
            &request.order_id,
            request.expected_version,
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[tauri::command]
pub fn inventory_receive_restock_order(
    c: State<Mutex<Connection>>,
    request: ReceiveRestockOrderRequest,
) -> InventoryResult<InventoryMutationResult> {
    with_repo(&c, |repo, access| {
        application::receive_restock_order(
            repo,
            access,
            &request.order_id,
            request.expected_version,
            request.lines,
            request.notes.as_deref(),
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[tauri::command]
pub fn inventory_cancel_restock_order(
    c: State<Mutex<Connection>>,
    request: CancelRestockOrderRequest,
) -> InventoryResult<InventoryMutationResult> {
    with_repo(&c, |repo, access| {
        application::cancel_restock_order(
            repo,
            access,
            &request.order_id,
            request.expected_version,
            request.reason.as_deref(),
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[tauri::command]
pub fn inventory_apply_movements_batch(
    c: State<Mutex<Connection>>,
    request: ApplyMovementsBatchRequest,
) -> InventoryResult<Vec<InventoryMutationResult>> {
    with_repo(&c, |repo, access| {
        application::apply_movements_batch(
            repo,
            access,
            request.entries,
            &UuidV7Generator,
            &SystemClock,
        )
    })
}
