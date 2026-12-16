//! Inventory view models returned to Tauri IPC commands.

use super::domain::{
    BatchStatus, CatalogStatus, CostCurrency, CountingUnit, ExpiryBand, InstrumentStatus,
    ItemCategory, ItemKind, MovementKind, RestockOrderStatus, StockStatus,
};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InventoryAccessView {
    pub can_read: bool,
    pub can_use: bool,
    pub can_manage: bool,
    pub is_owner: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalInventoryChange {
    pub operation_id: String,
    pub action: String,
    pub expected_version: i64,
    pub sync_status: String,
    pub code: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InventoryLocationView {
    pub id: String,
    pub account_id: String,
    pub name: String,
    pub description: Option<String>,
    pub status: CatalogStatus,
    pub created_at: Option<String>,
    pub updated_at: Option<String>,
    pub version: i64,
    pub is_provisional: bool,
    pub local_changes: Vec<LocalInventoryChange>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InventorySupplierView {
    pub id: String,
    pub account_id: String,
    pub name: String,
    pub phone_code: Option<String>,
    pub phone: Option<String>,
    pub email: Option<String>,
    pub notes: Option<String>,
    pub status: CatalogStatus,
    pub created_at: Option<String>,
    pub updated_at: Option<String>,
    pub version: i64,
    pub is_provisional: bool,
    pub local_changes: Vec<LocalInventoryChange>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InventoryBatchView {
    pub id: String,
    pub account_id: String,
    pub item_id: String,
    pub batch_code: String,
    pub expires_at: String,
    pub qty_remaining: i64,
    pub status: BatchStatus,
    pub expiry_band: ExpiryBand,
    pub quarantine_reason: Option<String>,
    pub created_at: Option<String>,
    pub updated_at: Option<String>,
    pub version: i64,
    pub is_provisional: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InventoryItemView {
    pub id: String,
    pub account_id: String,
    pub name: String,
    pub sku: Option<String>,
    pub template_item_code: Option<String>,
    pub item_kind: ItemKind,
    pub category: ItemCategory,
    pub counting_unit: CountingUnit,
    pub pack_size_note: Option<String>,
    pub location_id: Option<String>,
    pub preferred_supplier_id: Option<String>,
    pub current_qty: i64,
    pub min_stock: i64,
    pub par_level: i64,
    pub stock_status: StockStatus,
    pub suggested_reorder_qty: i64,
    pub instrument_status: Option<InstrumentStatus>,
    pub maintenance_notes: Option<String>,
    pub next_maintenance_date: Option<String>,
    pub last_unit_cost: Option<String>,
    pub cost_currency: Option<CostCurrency>,
    pub notes: Option<String>,
    pub status: CatalogStatus,
    pub batches: Vec<InventoryBatchView>,
    pub created_at: Option<String>,
    pub updated_at: Option<String>,
    pub version: i64,
    pub is_provisional: bool,
    pub local_changes: Vec<LocalInventoryChange>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InventoryMovementView {
    pub id: String,
    pub account_id: String,
    pub item_id: String,
    pub batch_id: Option<String>,
    pub restock_order_id: Option<String>,
    pub movement_kind: MovementKind,
    pub qty_delta: i64,
    pub qty_before: i64,
    pub qty_after: i64,
    pub unit_cost: Option<String>,
    pub cost_currency: Option<CostCurrency>,
    pub reason: Option<String>,
    pub actor_user_id: String,
    pub occurred_at: String,
    pub created_at: String,
    pub is_provisional: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InventorySummaryView {
    pub out_of_stock_count: i64,
    pub low_stock_count: i64,
    #[serde(rename = "expiring30DCount")]
    pub expiring_30d_count: i64,
    pub expired_count: i64,
    pub active_items_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExpiringBatchView {
    pub batch_id: String,
    pub item_id: String,
    pub item_name: String,
    pub counting_unit: CountingUnit,
    pub location_id: Option<String>,
    pub batch_code: String,
    pub expires_at: String,
    pub qty_remaining: i64,
    pub status: BatchStatus,
    pub expiry_band: ExpiryBand,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RestockSuggestionView {
    pub item_id: String,
    pub name: String,
    pub item_kind: ItemKind,
    pub counting_unit: CountingUnit,
    pub pack_size_note: Option<String>,
    pub preferred_supplier_id: Option<String>,
    pub current_qty: i64,
    pub min_stock: i64,
    pub par_level: i64,
    pub suggested_qty: i64,
    pub last_unit_cost: Option<String>,
    pub cost_currency: Option<CostCurrency>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RestockOrderLineView {
    pub id: String,
    pub item_id: String,
    pub requested_qty: i64,
    pub received_qty: i64,
    pub unit_cost: Option<String>,
    pub cost_currency: Option<CostCurrency>,
    pub batch_code: Option<String>,
    pub expires_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RestockOrderView {
    pub id: String,
    pub account_id: String,
    pub supplier_id: Option<String>,
    pub status: RestockOrderStatus,
    pub notes: Option<String>,
    pub ordered_at: Option<String>,
    pub received_at: Option<String>,
    pub created_by_user_id: String,
    pub lines: Vec<RestockOrderLineView>,
    pub created_at: Option<String>,
    pub updated_at: Option<String>,
    pub version: i64,
    pub is_provisional: bool,
    pub local_changes: Vec<LocalInventoryChange>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InventoryMutationResult {
    pub operation_id: String,
    pub entity_type: String,
    pub entity_key: String,
    pub sync_status: String,
}
