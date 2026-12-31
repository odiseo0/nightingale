//! Domain DTOs, strict validation, and magic-byte sniffing for `subscriptions`.

use crate::shared_kernel::NightingaleError;
use serde::{Deserialize, Serialize};

pub const EVIDENCE_MAX_BYTES: usize = 6 * 1024 * 1024;
pub const EVIDENCE_UPLOAD_FIELD: &str = "file";

pub type Result<T> = std::result::Result<T, SubscriptionError>;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SubscriptionError {
    pub code: String,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub correlation_id: Option<String>,
}

impl SubscriptionError {
    pub fn new(code: impl Into<String>, message: impl Into<String>) -> Self {
        Self {
            code: code.into(),
            message: message.into(),
            correlation_id: None,
        }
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

impl From<NightingaleError> for SubscriptionError {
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
    uuid::Uuid::parse_str(trimmed)
        .map(|u| u.hyphenated().to_string())
        .map_err(|_| SubscriptionError::validation(format!("{label} inválido.")))
}

pub fn validate_plan_code(raw: &str) -> Result<String> {
    match raw.trim() {
        "independent" | "small_practice" | "medical_center" => Ok(raw.trim().to_owned()),
        _ => Err(SubscriptionError::validation("Plan de suscripción inválido.")),
    }
}

pub fn validate_periodicity(raw: &str) -> Result<String> {
    match raw.trim() {
        "days_30" | "year_1" => Ok(raw.trim().to_owned()),
        _ => Err(SubscriptionError::validation("Periodicidad inválida.")),
    }
}

pub fn validate_report_status(raw: &str) -> Result<String> {
    match raw.trim() {
        "pending" | "approved" | "rejected" => Ok(raw.trim().to_owned()),
        _ => Err(SubscriptionError::validation("Estado de reporte inválido.")),
    }
}

pub fn validate_iso_date(raw: &str, label: &str) -> Result<String> {
    let trimmed = raw.trim();
    let parsed = chrono::NaiveDate::parse_from_str(trimmed, "%Y-%m-%d").map_err(|_| {
        SubscriptionError::validation(format!("{label} debe tener formato AAAA-MM-DD."))
    })?;
    if parsed.format("%Y-%m-%d").to_string() != trimmed {
        return Err(SubscriptionError::validation(format!(
            "{label} debe tener formato AAAA-MM-DD."
        )));
    }
    Ok(trimmed.to_owned())
}

pub fn validate_currency(raw: &str) -> Result<String> {
    match raw.trim() {
        "USD" | "VES" => Ok(raw.trim().to_owned()),
        _ => Err(SubscriptionError::validation("Moneda inválida (usa USD o VES).")),
    }
}

pub fn validate_money(raw: &str) -> Result<String> {
    let trimmed = raw.trim().replace(',', ".");
    if trimmed.is_empty() || trimmed.starts_with('-') || trimmed.starts_with('+') {
        return Err(SubscriptionError::validation("El monto debe ser un número válido."));
    }
    let (whole_raw, frac_raw) = match trimmed.split_once('.') {
        Some((w, f)) => {
            if f.is_empty() || f.len() > 2 || !f.bytes().all(|b| b.is_ascii_digit()) {
                return Err(SubscriptionError::validation(
                    "El monto admite hasta 2 decimales.",
                ));
            }
            (w, f)
        }
        None => (trimmed.as_str(), ""),
    };
    if whole_raw.is_empty() || !whole_raw.bytes().all(|b| b.is_ascii_digit()) {
        return Err(SubscriptionError::validation("El monto está fuera de rango."));
    }
    let whole_trimmed = whole_raw.trim_start_matches('0');
    if whole_trimmed.len() > 10 {
        return Err(SubscriptionError::validation("El monto está fuera de rango."));
    }
    let whole = if whole_trimmed.is_empty() {
        "0"
    } else {
        whole_trimmed
    };
    if whole == "0" && frac_raw.bytes().all(|b| b == b'0') {
        return Err(SubscriptionError::validation(
            "El monto debe ser mayor que cero.",
        ));
    }
    Ok(format!("{whole}.{frac_raw:0<2}"))
}

pub fn validate_reference_last4(raw: Option<&str>) -> Result<Option<String>> {
    let Some(value) = raw else { return Ok(None) };
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }
    if trimmed.len() != 4 || !trimmed.bytes().all(|b| b.is_ascii_digit()) {
        return Err(SubscriptionError::validation(
            "La referencia debe tener exactamente los últimos 4 dígitos.",
        ));
    }
    Ok(Some(trimmed.to_owned()))
}

/// Validates upload size (<= 6 MiB) and sniffs magic bytes (PNG, JPEG, WebP, PDF).
pub fn sniff_evidence_mime(bytes: &[u8]) -> Result<(&'static str, &'static str)> {
    if bytes.is_empty() {
        return Err(SubscriptionError::validation(
            "El archivo de comprobante está vacío.",
        ));
    }
    if bytes.len() > EVIDENCE_MAX_BYTES {
        return Err(SubscriptionError::new(
            "PAYLOAD_TOO_LARGE",
            "El comprobante supera el límite permitido de 6 MB.",
        ));
    }
    if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        return Ok(("image/png", "png"));
    }
    if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        return Ok(("image/jpeg", "jpg"));
    }
    if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        return Ok(("image/webp", "webp"));
    }
    if bytes.starts_with(b"%PDF-") {
        return Ok(("application/pdf", "pdf"));
    }
    Err(SubscriptionError::new(
        "UNSUPPORTED_MEDIA_TYPE",
        "Solo se admiten comprobantes en formato PNG, JPEG, WebP o PDF.",
    ))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubscriptionPage<T> {
    pub items: Vec<T>,
    pub total: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CurrentPeriodView {
    pub starts_at: String,
    pub ends_at: String,
    pub periodicity: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlanSummaryView {
    pub code: String,
    pub name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlanVersionSummaryView {
    pub version: i64,
    pub seat_limit: i64,
    #[serde(rename = "price30DUsd")]
    pub price_30d_usd: String,
    pub price_year_usd: String,
    pub currency: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SeatUsageView {
    pub used: i64,
    pub limit: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubscriptionResponse {
    pub plan: PlanSummaryView,
    pub plan_version: PlanVersionSummaryView,
    pub status: String,
    #[serde(default)]
    pub current_period: Option<CurrentPeriodView>,
    #[serde(default)]
    pub grace_ends_at: Option<String>,
    pub seats: SeatUsageView,
    pub subscription_version: i64,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuoteResponse {
    pub quote_id: String,
    pub plan_code: String,
    pub plan_version: i64,
    pub periodicity: String,
    pub amount_usd: String,
    pub bcv_rate: String,
    #[serde(default)]
    pub bcv_rate_eur: Option<String>,
    pub bcv_rate_date: String,
    pub bcv_rate_source: String,
    pub bcv_rate_fetched_at: String,
    pub amount_ves: String,
    #[serde(default)]
    pub amount_eur: Option<String>,
    pub quoted_at: String,
    #[serde(default)]
    pub rounding_rule: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlatformPaymentField {
    pub key: String,
    pub label: String,
    pub value: String,
    #[serde(default)]
    pub copyable: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlatformPaymentMethodView {
    pub code: String,
    pub label: String,
    pub currency: String,
    pub display_order: i64,
    pub is_active: bool,
    pub is_test_data: bool,
    pub fields: Vec<PlatformPaymentField>,
    #[serde(default)]
    pub instructions: Option<String>,
    pub version: i64,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlatformExchangeRateView {
    pub rate_date: String,
    pub rate_ves_per_usd: String,
    #[serde(default)]
    pub rate_ves_per_eur: Option<String>,
    pub source: String,
    pub fetched_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlatformPaymentConfigView {
    pub methods: Vec<PlatformPaymentMethodView>,
    #[serde(default)]
    pub exchange_rate: Option<PlatformExchangeRateView>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubscriptionMoney {
    pub amount: String,
    pub currency: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubscriptionDeclaredPayment {
    pub paid_on: String,
    pub amount: SubscriptionMoney,
    pub method: String,
    #[serde(default)]
    pub reference_last4: Option<String>,
    #[serde(default)]
    pub note: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubscriptionEvidenceView {
    pub content_type: String,
    pub size_bytes: u64,
    #[serde(default)]
    pub sha256: Option<String>,
    pub uploaded_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GrantedPeriodView {
    pub sequence: i64,
    pub starts_at: String,
    pub ends_at: String,
    pub periodicity: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubscriptionReviewOutcome {
    pub decision: String,
    #[serde(default)]
    pub reason: Option<String>,
    #[serde(default)]
    pub granted_period: Option<GrantedPeriodView>,
    pub decided_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PaymentReportResponse {
    pub report_id: String,
    pub plan_code: String,
    pub periodicity: String,
    pub status: String,
    pub declared: SubscriptionDeclaredPayment,
    #[serde(default)]
    pub evidence: Option<SubscriptionEvidenceView>,
    #[serde(default)]
    pub previous_report_id: Option<String>,
    pub created_at: String,
    pub version: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PaymentReportDetailResponse {
    pub report_id: String,
    pub plan_code: String,
    pub periodicity: String,
    pub status: String,
    pub declared: SubscriptionDeclaredPayment,
    #[serde(default)]
    pub evidence: Option<SubscriptionEvidenceView>,
    #[serde(default)]
    pub previous_report_id: Option<String>,
    #[serde(default)]
    pub review: Option<SubscriptionReviewOutcome>,
    pub created_at: String,
    pub version: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubscriptionBinaryContent {
    pub bytes: Vec<u8>,
    pub content_type: String,
    pub file_name: String,
}
