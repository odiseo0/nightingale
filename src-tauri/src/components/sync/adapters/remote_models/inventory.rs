// Practice Inventory transport models for fixed api-v1.3 copy (`D44`).

use super::{ProjectionId, required_nullable};
use crate::components::inventory::domain::{
    BatchStatus, CatalogStatus, CostCurrency, CountingUnit, ExpiryBand, InstrumentStatus,
    ItemCategory, ItemKind, MovementKind, RestockOrderStatus, StockStatus,
};
use serde::{Deserialize, Serialize};

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct InventoryLocationResponse {
    pub id: ProjectionId,
    pub account_id: ProjectionId,
    pub name: String,
    #[serde(deserialize_with = "required_nullable")]
    pub description: Option<String>,
    pub status: CatalogStatus,
    pub created_at: String,
    pub updated_at: String,
    pub version: i64,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct InventorySupplierResponse {
    pub id: ProjectionId,
    pub account_id: ProjectionId,
    pub name: String,
    #[serde(deserialize_with = "required_nullable")]
    pub phone_code: Option<String>,
    #[serde(deserialize_with = "required_nullable")]
    pub phone: Option<String>,
    #[serde(deserialize_with = "required_nullable")]
    pub email: Option<String>,
    #[serde(deserialize_with = "required_nullable")]
    pub notes: Option<String>,
    pub status: CatalogStatus,
    pub created_at: String,
    pub updated_at: String,
    pub version: i64,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct InventoryBatchResponse {
    pub id: ProjectionId,
    pub account_id: ProjectionId,
    pub item_id: ProjectionId,
    pub batch_code: String,
    pub expires_at: String,
    pub qty_remaining: i64,
    pub status: BatchStatus,
    pub expiry_band: ExpiryBand,
    pub quarantine_reason: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub version: i64,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct InventoryItemResponse {
    pub id: ProjectionId,
    pub account_id: ProjectionId,
    pub name: String,
    #[serde(deserialize_with = "required_nullable")]
    pub sku: Option<String>,
    #[serde(deserialize_with = "required_nullable")]
    pub template_item_code: Option<String>,
    pub item_kind: ItemKind,
    pub category: ItemCategory,
    pub counting_unit: CountingUnit,
    #[serde(deserialize_with = "required_nullable")]
    pub pack_size_note: Option<String>,
    #[serde(deserialize_with = "required_nullable")]
    pub location_id: Option<ProjectionId>,
    #[serde(deserialize_with = "required_nullable")]
    pub preferred_supplier_id: Option<ProjectionId>,
    pub current_qty: i64,
    pub min_stock: i64,
    pub par_level: i64,
    pub stock_status: StockStatus,
    pub suggested_reorder_qty: i64,
    #[serde(deserialize_with = "required_nullable")]
    pub instrument_status: Option<InstrumentStatus>,
    #[serde(deserialize_with = "required_nullable")]
    pub maintenance_notes: Option<String>,
    #[serde(deserialize_with = "required_nullable")]
    pub next_maintenance_date: Option<String>,
    #[serde(deserialize_with = "required_nullable")]
    pub last_unit_cost: Option<String>,
    #[serde(deserialize_with = "required_nullable")]
    pub cost_currency: Option<CostCurrency>,
    #[serde(deserialize_with = "required_nullable")]
    pub notes: Option<String>,
    pub status: CatalogStatus,
    #[serde(default)]
    pub batches: Vec<InventoryBatchResponse>,
    pub created_at: String,
    pub updated_at: String,
    pub version: i64,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct InventoryMovementResponse {
    pub id: ProjectionId,
    pub account_id: ProjectionId,
    pub item_id: ProjectionId,
    #[serde(deserialize_with = "required_nullable")]
    pub batch_id: Option<ProjectionId>,
    #[serde(deserialize_with = "required_nullable")]
    pub restock_order_id: Option<ProjectionId>,
    pub movement_kind: MovementKind,
    pub qty_delta: i64,
    pub qty_before: i64,
    pub qty_after: i64,
    #[serde(deserialize_with = "required_nullable")]
    pub unit_cost: Option<String>,
    #[serde(deserialize_with = "required_nullable")]
    pub cost_currency: Option<CostCurrency>,
    #[serde(deserialize_with = "required_nullable")]
    pub reason: Option<String>,
    pub actor_user_id: ProjectionId,
    pub occurred_at: String,
    pub created_at: String,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RestockOrderLineResponse {
    pub id: ProjectionId,
    pub item_id: ProjectionId,
    pub requested_qty: i64,
    pub received_qty: i64,
    #[serde(deserialize_with = "required_nullable")]
    pub unit_cost: Option<String>,
    #[serde(deserialize_with = "required_nullable")]
    pub cost_currency: Option<CostCurrency>,
    #[serde(deserialize_with = "required_nullable")]
    pub batch_code: Option<String>,
    #[serde(deserialize_with = "required_nullable")]
    pub expires_at: Option<String>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RestockOrderResponse {
    pub id: ProjectionId,
    pub account_id: ProjectionId,
    #[serde(deserialize_with = "required_nullable")]
    pub supplier_id: Option<ProjectionId>,
    pub status: RestockOrderStatus,
    #[serde(deserialize_with = "required_nullable")]
    pub notes: Option<String>,
    #[serde(deserialize_with = "required_nullable")]
    pub ordered_at: Option<String>,
    #[serde(deserialize_with = "required_nullable")]
    pub received_at: Option<String>,
    pub created_by_user_id: ProjectionId,
    #[serde(default)]
    pub lines: Vec<RestockOrderLineResponse>,
    pub created_at: String,
    pub updated_at: String,
    pub version: i64,
}
