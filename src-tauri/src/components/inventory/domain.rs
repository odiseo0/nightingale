//! Pure domain types and rules for practice inventory (`D44`).

use crate::shared_kernel::{NightingaleError, id::canonical_uuid_v7};
use chrono::NaiveDate;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

pub type InventoryResult<T> = std::result::Result<T, InventoryError>;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InventoryError {
    pub code: String,
    pub message: String,
}

impl InventoryError {
    pub fn new(code: &str, message: &str) -> Self {
        Self {
            code: code.to_owned(),
            message: message.to_owned(),
        }
    }

    pub fn validation(message: &str) -> Self {
        Self::new("VALIDATION_ERROR", message)
    }

    pub fn denied(message: &str) -> Self {
        Self::new("PERMISSION_DENIED", message)
    }

    pub fn not_found(message: &str) -> Self {
        Self::new("NOT_FOUND", message)
    }
}

impl From<NightingaleError> for InventoryError {
    fn from(error: NightingaleError) -> Self {
        let code = serde_json::to_value(error.code)
            .ok()
            .and_then(|v| v.as_str().map(str::to_owned))
            .unwrap_or_else(|| "INTERNAL_ERROR".to_owned());
        Self::new(&code, &error.message)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CatalogStatus {
    Active,
    Inactive,
}

impl CatalogStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Active => "active",
            Self::Inactive => "inactive",
        }
    }
}

impl TryFrom<&str> for CatalogStatus {
    type Error = InventoryError;

    fn try_from(value: &str) -> InventoryResult<Self> {
        match value {
            "active" => Ok(Self::Active),
            "inactive" => Ok(Self::Inactive),
            _ => Err(InventoryError::validation("estado de catálogo inválido")),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ItemKind {
    Consumable,
    ExpirableConsumable,
    ReusableInstrument,
}

impl ItemKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Consumable => "consumable",
            Self::ExpirableConsumable => "expirable_consumable",
            Self::ReusableInstrument => "reusable_instrument",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ItemCategory {
    PpeBiosafety,
    WoundCareInjection,
    ReusableInstruments,
    DiagnosticEquipment,
    EmergencyKit,
    SpecialtySupplies,
    WasteAndOffice,
}

impl ItemCategory {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::PpeBiosafety => "ppe_biosafety",
            Self::WoundCareInjection => "wound_care_injection",
            Self::ReusableInstruments => "reusable_instruments",
            Self::DiagnosticEquipment => "diagnostic_equipment",
            Self::EmergencyKit => "emergency_kit",
            Self::SpecialtySupplies => "specialty_supplies",
            Self::WasteAndOffice => "waste_and_office",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CountingUnit {
    Unit,
    Box,
    Pack,
    Bottle,
    Roll,
    Kit,
    Set,
    Tray,
}

impl CountingUnit {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Unit => "unit",
            Self::Box => "box",
            Self::Pack => "pack",
            Self::Bottle => "bottle",
            Self::Roll => "roll",
            Self::Kit => "kit",
            Self::Set => "set",
            Self::Tray => "tray",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StockStatus {
    Ok,
    LowStock,
    OutOfStock,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ExpiryBand {
    Expired,
    #[serde(rename = "expiring_30d")]
    Expiring30d,
    #[serde(rename = "expiring_60d")]
    Expiring60d,
    #[serde(rename = "expiring_90d")]
    Expiring90d,
    Valid,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum InstrumentStatus {
    Operational,
    InSterilization,
    Maintenance,
    Damaged,
    Retired,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BatchStatus {
    Active,
    Quarantined,
    Depleted,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MovementKind {
    PurchaseIn,
    UsageOut,
    CycleCountAdjustment,
    WasteExpired,
    WasteDamaged,
    ReturnIn,
    InstrumentStatusChange,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RestockOrderStatus {
    Draft,
    Sent,
    Received,
    Cancelled,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TemplateProfile {
    General,
    Pediatrics,
    Dentistry,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum CostCurrency {
    #[serde(rename = "USD")]
    Usd,
    #[serde(rename = "VES")]
    Ves,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FefoCandidate {
    pub batch_id: String,
    pub expires_at: NaiveDate,
    pub qty_remaining: i64,
    pub status: BatchStatus,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FefoAllocation {
    pub batch_id: String,
    pub qty_taken: i64,
}

pub fn compute_stock_status(current_qty: i64, min_stock: i64) -> StockStatus {
    if current_qty <= 0 {
        StockStatus::OutOfStock
    } else if current_qty <= min_stock {
        StockStatus::LowStock
    } else {
        StockStatus::Ok
    }
}

pub fn compute_suggested_reorder_qty(current_qty: i64, min_stock: i64, par_level: i64) -> i64 {
    if current_qty <= min_stock {
        (par_level - current_qty).max(0)
    } else {
        0
    }
}

pub fn classify_expiry_band(expires_at: NaiveDate, today_local: NaiveDate) -> ExpiryBand {
    let days = (expires_at - today_local).num_days();
    if days < 0 {
        ExpiryBand::Expired
    } else if days <= 30 {
        ExpiryBand::Expiring30d
    } else if days <= 60 {
        ExpiryBand::Expiring60d
    } else if days <= 90 {
        ExpiryBand::Expiring90d
    } else {
        ExpiryBand::Valid
    }
}

pub fn validate_thresholds(min_stock: i64, par_level: i64) -> InventoryResult<()> {
    if min_stock < 0 || par_level < min_stock {
        return Err(InventoryError::validation(
            "el nivel objetivo (par) debe ser mayor o igual al stock mínimo",
        ));
    }
    Ok(())
}

pub fn validate_nonempty(value: &str, label: &str) -> InventoryResult<String> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return Err(InventoryError::validation(&format!(
            "{label} no puede estar vacío"
        )));
    }
    Ok(trimmed.to_owned())
}

pub fn validate_cost_pair(
    unit_cost: Option<&str>,
    currency: Option<CostCurrency>,
) -> InventoryResult<Option<String>> {
    match (unit_cost.map(str::trim).filter(|s| !s.is_empty()), currency) {
        (None, None) => Ok(None),
        (Some(_), None) | (None, Some(_)) => Err(InventoryError::validation(
            "costo unitario y moneda deben indicarse juntos",
        )),
        (Some(raw), Some(_)) => {
            if !is_valid_nonnegative_decimal(raw) {
                return Err(InventoryError::validation(
                    "el costo unitario debe ser decimal válido >= 0 con hasta 2 decimales",
                ));
            }
            Ok(Some(raw.to_owned()))
        }
    }
}

fn is_valid_nonnegative_decimal(raw: &str) -> bool {
    let mut parts = raw.split('.');
    let Some(whole) = parts.next() else {
        return false;
    };
    let frac = parts.next();
    if parts.next().is_some() || whole.is_empty() || whole.len() > 10 {
        return false;
    }
    if !whole.chars().all(|c| c.is_ascii_digit()) {
        return false;
    }
    match frac {
        None => true,
        Some(decimals) => {
            !decimals.is_empty()
                && decimals.len() <= 2
                && decimals.chars().all(|c| c.is_ascii_digit())
        }
    }
}

pub fn validate_uuid_v7(raw: &str) -> InventoryResult<String> {
    canonical_uuid_v7(raw)
        .map(|id| id.to_string())
        .map_err(InventoryError::from)
}

pub fn parse_iso_date(raw: &str) -> InventoryResult<NaiveDate> {
    NaiveDate::parse_from_str(raw.trim(), "%Y-%m-%d")
        .map_err(|_| InventoryError::validation("fecha inválida; use formato YYYY-MM-DD"))
}

pub fn plan_fefo_deduction(
    batches: &[FefoCandidate],
    qty: i64,
    today_local: NaiveDate,
) -> InventoryResult<Vec<FefoAllocation>> {
    if qty < 1 {
        return Err(InventoryError::validation(
            "la cantidad a descontar debe ser mayor a cero",
        ));
    }
    let mut usable: Vec<&FefoCandidate> = batches
        .iter()
        .filter(|b| {
            b.status == BatchStatus::Active && b.qty_remaining > 0 && b.expires_at >= today_local
        })
        .collect();
    usable.sort_by(|a, b| {
        a.expires_at
            .cmp(&b.expires_at)
            .then_with(|| a.batch_id.cmp(&b.batch_id))
    });

    let mut remaining = qty;
    let mut allocations = Vec::new();
    for batch in usable {
        if remaining == 0 {
            break;
        }
        let take = remaining.min(batch.qty_remaining);
        if take > 0 {
            allocations.push(FefoAllocation {
                batch_id: batch.batch_id.clone(),
                qty_taken: take,
            });
            remaining -= take;
        }
    }
    if remaining > 0 {
        return Err(InventoryError::new(
            "INSUFFICIENT_STOCK",
            "no hay existencia utilizable suficiente (o los lotes están vencidos o en cuarentena)",
        ));
    }
    Ok(allocations)
}

pub fn validate_unique_profiles(
    profiles: &[TemplateProfile],
) -> InventoryResult<Vec<TemplateProfile>> {
    if profiles.is_empty() || profiles.len() > 3 {
        return Err(InventoryError::validation(
            "seleccione entre 1 y 3 perfiles de plantilla",
        ));
    }
    let mut seen = HashSet::new();
    let mut unique = Vec::with_capacity(profiles.len());
    for &p in profiles {
        if seen.insert(p) {
            unique.push(p);
        }
    }
    Ok(unique)
}

pub fn validate_phone_pair(
    phone_code: Option<&str>,
    phone: Option<&str>,
) -> InventoryResult<(Option<String>, Option<String>)> {
    let clean_code = phone_code
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_owned);
    let clean_phone = phone
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_owned);
    match (clean_code, clean_phone) {
        (None, None) => Ok((None, None)),
        (Some(code), Some(number)) => {
            if !code.starts_with('+')
                || code.len() < 2
                || code.len() > 5
                || !code[1..].chars().all(|c| c.is_ascii_digit())
            {
                return Err(InventoryError::validation(
                    "el código telefónico debe tener el formato +58",
                ));
            }
            if number.len() < 7
                || number.len() > 14
                || !number.chars().all(|c| c.is_ascii_digit())
            {
                return Err(InventoryError::validation(
                    "el teléfono debe contener entre 7 y 14 dígitos",
                ));
            }
            Ok((Some(code), Some(number)))
        }
        _ => Err(InventoryError::validation(
            "el código telefónico y el teléfono deben indicarse juntos",
        )),
    }
}
