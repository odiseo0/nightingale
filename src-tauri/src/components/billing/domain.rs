//! Patient billing domain types, exact decimal validation, and error mapping (D25–D28).
use crate::shared_kernel::{NightingaleError, id::canonical_uuid_v7};
use serde::{Deserialize, Serialize};

pub type Result<T> = std::result::Result<T, BillingError>;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BillingError {
    pub code: String,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub correlation_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub operation_id: Option<String>,
}

impl BillingError {
    pub fn new(code: impl Into<String>, message: impl Into<String>) -> Self {
        Self {
            code: code.into(),
            message: message.into(),
            correlation_id: None,
            operation_id: None,
        }
    }

    pub fn with_operation_id(mut self, operation_id: impl Into<String>) -> Self {
        self.operation_id = Some(operation_id.into());
        self
    }

    pub fn validation(message: impl Into<String>) -> Self {
        Self::new("VALIDATION_ERROR", message)
    }

    pub fn internal(message: impl Into<String>) -> Self {
        Self::new("INTERNAL_ERROR", message)
    }

    pub fn permission_denied(message: impl Into<String>) -> Self {
        Self::new("PERMISSION_DENIED", message)
    }

    pub fn authentication_required(message: impl Into<String>) -> Self {
        Self::new("AUTHENTICATION_REQUIRED", message)
    }

    pub fn service_unavailable(message: impl Into<String>) -> Self {
        Self::new("SERVICE_UNAVAILABLE", message)
    }
}

impl From<NightingaleError> for BillingError {
    fn from(error: NightingaleError) -> Self {
        let code = serde_json::to_value(error.code)
            .ok()
            .and_then(|v| v.as_str().map(str::to_owned))
            .unwrap_or_else(|| "INTERNAL_ERROR".to_owned());
        Self::new(code, error.message)
    }
}

pub fn validate_uuid(raw: &str, label: &str) -> Result<String> {
    let trimmed = raw.trim();
    canonical_uuid_v7(trimmed).map_err(|_| BillingError::validation(format!("{label} inválido")))?;
    Ok(trimmed.to_owned())
}

pub fn validate_currency(raw: &str) -> Result<String> {
    let trimmed = raw.trim().to_ascii_uppercase();
    if trimmed == "USD" || trimmed == "VES" {
        Ok(trimmed)
    } else {
        Err(BillingError::validation("La moneda debe ser USD o VES."))
    }
}

/// Validates non-negative (or strictly positive) exact decimal strings with up to `max_decimals`.
/// Never converts through IEEE-754 floats.
pub fn validate_decimal(raw: &str, allow_zero: bool, max_whole: usize, max_decimals: usize) -> Result<String> {
    let trimmed = raw.trim().replace(',', ".");
    if trimmed.is_empty() || trimmed.starts_with('-') || trimmed.starts_with('+') {
        return Err(BillingError::validation("El monto debe ser un número válido."));
    }
    let (whole_raw, frac_raw) = match trimmed.split_once('.') {
        Some((w, f)) => {
            if f.is_empty() || f.len() > max_decimals || !f.bytes().all(|b| b.is_ascii_digit()) {
                return Err(BillingError::validation(format!(
                    "Se admiten como máximo {max_decimals} decimales."
                )));
            }
            (w, f)
        }
        None => (trimmed.as_str(), ""),
    };
    if whole_raw.is_empty() || !whole_raw.bytes().all(|b| b.is_ascii_digit()) {
        return Err(BillingError::validation("El monto está fuera de rango."));
    }
    let whole_trimmed = whole_raw.trim_start_matches('0');
    if whole_trimmed.len() > max_whole {
        return Err(BillingError::validation("El monto está fuera de rango."));
    }
    let whole = if whole_trimmed.is_empty() { "0" } else { whole_trimmed };
    let is_zero = whole == "0" && frac_raw.bytes().all(|b| b == b'0');
    if !allow_zero && is_zero {
        return Err(BillingError::validation("El monto debe ser mayor que cero."));
    }
    let frac = if max_decimals == 2 {
        format!("{frac_raw:0<2}")
    } else if frac_raw.is_empty() {
        "0".repeat(max_decimals)
    } else {
        frac_raw.to_owned()
    };
    Ok(format!("{whole}.{frac}"))
}

pub fn validate_non_empty(raw: &str, label: &str) -> Result<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(BillingError::validation(format!("{label} es obligatorio.")));
    }
    Ok(trimmed.to_owned())
}

pub fn validate_reference_last4(raw: Option<&str>) -> Result<Option<String>> {
    let Some(value) = raw else { return Ok(None) };
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }
    if trimmed.len() != 4 || !trimmed.bytes().all(|b| b.is_ascii_digit()) {
        return Err(BillingError::validation(
            "La referencia debe contener exactamente los últimos 4 dígitos.",
        ));
    }
    Ok(Some(trimmed.to_owned()))
}

pub fn validate_iso_date(raw: &str, label: &str) -> Result<String> {
    let trimmed = raw.trim();
    let bytes = trimmed.as_bytes();
    let canonical_shape = bytes.len() == 10
        && bytes[4] == b'-'
        && bytes[7] == b'-'
        && bytes
            .iter()
            .enumerate()
            .all(|(i, b)| i == 4 || i == 7 || b.is_ascii_digit());
    if !canonical_shape {
        return Err(BillingError::validation(format!(
            "{label} debe tener formato AAAA-MM-DD."
        )));
    }
    let parsed = chrono::NaiveDate::parse_from_str(trimmed, "%Y-%m-%d").map_err(|_| {
        BillingError::validation(format!("{label} debe tener formato AAAA-MM-DD."))
    })?;
    if parsed.format("%Y-%m-%d").to_string() != trimmed {
        return Err(BillingError::validation(format!(
            "{label} debe tener formato AAAA-MM-DD."
        )));
    }
    Ok(trimmed.to_owned())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BillingAccessView {
    pub is_owner: bool,
    pub billing_read: bool,
    pub billing_charges: bool,
    pub billing_review: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BillingPage<T> {
    pub items: Vec<T>,
    pub total: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BillingBalanceView {
    pub paid: String,
    pub outstanding: String,
    pub state: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChargeView {
    pub charge_id: String,
    pub patient_id: String,
    pub appointment_id: Option<String>,
    pub encounter_id: Option<String>,
    pub service_id: Option<String>,
    pub description: String,
    pub amount: String,
    pub currency: String,
    pub price_source: String,
    pub status: String,
    pub balance: BillingBalanceView,
    pub issued_at: Option<String>,
    pub cancelled_at: Option<String>,
    pub created_at: String,
    pub version: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChargeHistoryEntry {
    pub entry_id: String,
    pub action: String,
    pub charge_version: i64,
    pub actor_id: String,
    pub reason: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChargePaymentEntry {
    pub payment_id: String,
    pub origin: String,
    pub amount: String,
    pub currency: String,
    #[serde(default)]
    pub source_amount: Option<String>,
    pub exchange_rate: Option<String>,
    pub exchange_rate_date: Option<String>,
    pub exchange_rate_source: Option<String>,
    pub paid_on: String,
    pub method: String,
    pub reference_last4: Option<String>,
    pub evidence_note: Option<String>,
    pub status: String,
    pub registered_by: String,
    pub annulled_at: Option<String>,
    pub annulment_reason: Option<String>,
    pub created_at: String,
    pub version: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChargeDetailView {
    pub charge_id: String,
    pub patient_id: String,
    pub appointment_id: Option<String>,
    pub encounter_id: Option<String>,
    pub service_id: Option<String>,
    pub description: String,
    pub amount: String,
    pub currency: String,
    pub price_source: String,
    pub status: String,
    pub balance: BillingBalanceView,
    pub issued_at: Option<String>,
    pub cancelled_at: Option<String>,
    pub created_at: String,
    pub version: i64,
    pub history: Vec<ChargeHistoryEntry>,
    pub payments: Vec<ChargePaymentEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalChargeDraftView {
    pub charge_id: String,
    pub operation_id: String,
    pub patient_id: String,
    pub appointment_id: Option<String>,
    pub encounter_id: Option<String>,
    pub service_id: Option<String>,
    pub description: Option<String>,
    pub amount: Option<String>,
    pub currency: Option<String>,
    pub adjust_reason: Option<String>,
    pub expected_version: i64,
    pub next_expected_version: i64,
    pub action: String,
    pub sync_status: String,
    pub accepted_version: Option<i64>,
    pub review_code: Option<String>,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalPaymentView {
    pub payment_id: String,
    pub charge_id: String,
    pub patient_id: String,
    pub origin: String,
    pub amount: String,
    pub currency: String,
    pub status: String,
    pub paid_on: String,
    pub registered_by: String,
    pub updated_at: String,
    pub version: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalDraftSaved {
    pub charge_id: String,
    pub operation_id: String,
    pub sync_status: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CreateChargeDraftInput {
    pub patient_id: String,
    pub appointment_id: Option<String>,
    pub encounter_id: Option<String>,
    pub service_id: Option<String>,
    pub description: Option<String>,
    pub amount: Option<String>,
    pub currency: Option<String>,
    pub adjust_reason: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UpdateChargeDraftInput {
    pub charge_id: String,
    #[serde(default)]
    pub patient_id: Option<String>,
    pub expected_version: i64,
    pub description: Option<String>,
    pub amount: Option<String>,
    pub currency: Option<String>,
    pub adjust_reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChargeMutationResult {
    pub operation_id: String,
    pub status: String,
    pub entity_version: Option<i64>,
    pub code: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PriceResolutionView {
    pub service_id: String,
    pub source: String,
    pub amount: String,
    pub currency: String,
    pub resolved_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PaymentView {
    pub payment_id: String,
    pub charge_id: String,
    pub patient_id: String,
    pub origin: String,
    pub amount: String,
    pub currency: String,
    #[serde(default)]
    pub source_amount: Option<String>,
    pub exchange_rate: Option<String>,
    pub exchange_rate_date: Option<String>,
    pub exchange_rate_source: Option<String>,
    pub paid_on: String,
    pub method: String,
    pub reference_last4: Option<String>,
    pub evidence_note: Option<String>,
    pub status: String,
    pub registered_by: String,
    pub created_at: String,
    pub updated_at: String,
    pub version: i64,
    #[serde(default)]
    pub balance: Option<BillingBalanceView>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DirectPaymentInput {
    pub charge_id: String,
    pub operation_id: Option<String>,
    pub expected_version: i64,
    pub paid_on: String,
    pub amount: String,
    pub currency: String,
    pub method: String,
    pub reference_last4: Option<String>,
    pub evidence_note: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AnnulPaymentInput {
    pub payment_id: String,
    pub operation_id: Option<String>,
    pub expected_version: i64,
    pub reason: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BinaryContent {
    pub bytes: Vec<u8>,
    pub content_type: String,
    pub file_name: String,
}

impl std::fmt::Debug for BinaryContent {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("BinaryContent")
            .field("byte_len", &self.bytes.len())
            .field("content_type", &self.content_type)
            .field("file_name", &self.file_name)
            .finish()
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeclaredPaymentView {
    pub paid_on: String,
    pub amount: String,
    pub currency: String,
    pub method: String,
    pub reference_last4: Option<String>,
    pub note: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EvidenceMetaView {
    pub content_type: String,
    pub size_bytes: i64,
    pub sha256: String,
    pub uploaded_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReferenceWarningView {
    pub report_id: String,
    pub status: String,
    pub declared_paid_on: String,
    pub declared_amount: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReviewOutcomeView {
    pub decision: String,
    pub reviewer_id: String,
    #[serde(default)]
    pub verified_paid_on: Option<String>,
    #[serde(default)]
    pub verified_amount: Option<String>,
    #[serde(default)]
    pub verified_currency: Option<String>,
    pub reason: Option<String>,
    pub internal_note: Option<String>,
    pub decided_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReviewItemView {
    pub report_id: String,
    pub charge_id: String,
    pub patient_id: String,
    pub status: String,
    pub declared: DeclaredPaymentView,
    pub evidence: Option<EvidenceMetaView>,
    pub previous_report_id: Option<String>,
    pub created_at: String,
    pub version: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReviewDetailView {
    pub report_id: String,
    pub charge_id: String,
    pub patient_id: String,
    pub status: String,
    pub declared: DeclaredPaymentView,
    pub evidence: Option<EvidenceMetaView>,
    pub previous_report_id: Option<String>,
    #[serde(default)]
    pub resubmissions: Vec<String>,
    #[serde(default)]
    pub reference_warnings: Vec<ReferenceWarningView>,
    pub review: Option<ReviewOutcomeView>,
    pub created_at: String,
    pub version: i64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ApproveReportInput {
    pub report_id: String,
    pub operation_id: Option<String>,
    pub expected_version: i64,
    pub verified_paid_on: String,
    pub verified_amount: String,
    pub verified_currency: String,
    pub method: String,
    pub reference_last4: Option<String>,
    pub internal_note: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RejectReportInput {
    pub report_id: String,
    pub operation_id: Option<String>,
    pub expected_version: i64,
    pub reason: String,
    pub internal_note: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApprovalResultView {
    pub report_id: String,
    pub decision: String,
    pub payment_id: String,
    pub charge_id: String,
    pub patient_id: String,
    pub amount: String,
    pub currency: String,
    #[serde(default)]
    pub source_amount: Option<String>,
    #[serde(default = "default_active_status")]
    pub status: String,
    pub paid_on: String,
    pub registered_by: String,
    pub updated_at: String,
    pub version: i64,
    pub balance: BillingBalanceView,
    #[serde(default)]
    pub duplicate: bool,
}

fn default_active_status() -> String {
    "active".to_owned()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GrantView {
    pub grant_id: String,
    pub patient_id: String,
    pub charge_id: Option<String>,
    pub appointment_id: Option<String>,
    pub actions: Vec<String>,
    pub expires_at: String,
    pub revoked_at: Option<String>,
    pub status: String,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GrantIssuedView {
    pub grant_id: String,
    pub secret: Option<String>,
    pub actions: Vec<String>,
    pub expires_at: String,
    #[serde(default)]
    pub duplicate: bool,
}

impl std::fmt::Debug for GrantIssuedView {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("GrantIssuedView")
            .field("grant_id", &self.grant_id)
            .field("has_secret", &self.secret.is_some())
            .field("actions", &self.actions)
            .field("expires_at", &self.expires_at)
            .field("duplicate", &self.duplicate)
            .finish()
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct IssueGrantInput {
    pub operation_id: Option<String>,
    pub patient_id: String,
    pub charge_id: Option<String>,
    pub appointment_id: Option<String>,
    pub actions: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BillingRateView {
    pub rate_id: String,
    pub rate_date: String,
    pub rate_ves_per_usd: String,
    pub source: String,
    pub registered_at: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RegisterRateInput {
    pub operation_id: Option<String>,
    pub rate_date: String,
    pub rate_ves_per_usd: String,
    pub source: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CurrencyAmountView {
    pub currency: String,
    pub amount: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BillingMetricsView {
    pub charged: Vec<CurrencyAmountView>,
    pub collected: Vec<CurrencyAmountView>,
    pub outstanding: Vec<CurrencyAmountView>,
    pub annulments: Vec<CurrencyAmountView>,
    pub pending_review: u64,
    pub partially_paid: u64,
    pub paid_charges: u64,
    #[serde(default = "default_charged_basis")]
    pub basis_charged_by: String,
    #[serde(default = "default_collected_basis")]
    pub basis_collected_by: String,
    pub from: String,
    pub until: String,
}

fn default_charged_basis() -> String {
    "issueDate".to_owned()
}

fn default_collected_basis() -> String {
    "approvalDate".to_owned()
}
