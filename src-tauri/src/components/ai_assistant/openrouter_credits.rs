//! Option 2 adapter (`T29`): OpenRouter Zero Data Retention via `nightingale-api` `ai_credits`.
//! Matches `nightingale-api/src/api/ai_credits/` (`EVIDENCE_MAX_BYTES = 5 MiB`, exact decimal
//! temperature `<= 3` fractional digits, transparent provider preference `openai`/`google`/`deepseek`).

use super::domain::{
    AiBoxFuture, AiCompletionOutcome, AiCreditProviderPreference, AiError, AiProviderPort,
    AiRequest,
};
use crate::{
    platform::{
        http::{APICode, APIFailure, APITransport},
        secrets::Secret,
    },
    shared_kernel::id::{OperationContext, OperationId},
};
use reqwest::{Method, multipart};
use serde::{Deserialize, Serialize};
use serde_json::json;

pub const AI_EVIDENCE_MAX_BYTES: usize = 5 * 1024 * 1024;
pub const AI_EVIDENCE_UPLOAD_FIELD: &str = "file";

pub fn ai_credits_error_from_api(error: APIFailure) -> AiError {
    let code = serde_json::to_value(error.code)
        .ok()
        .and_then(|v| v.as_str().map(str::to_owned))
        .unwrap_or_else(|| "TEMPORARY_FAILURE".to_owned());
    let message = match error.code {
        APICode::InsufficientAiCredits => {
            "Saldo insuficiente de Créditos IA. Recarga tu saldo en Configuración → Inteligencia Artificial."
        }
        APICode::SubscriptionSuspended => {
            "La suscripción de la cuenta está suspendida. Regulariza el pago para usar Créditos IA."
        }
        APICode::PermissionDenied => {
            "No tienes permiso para realizar esta acción en Créditos IA."
        }
        APICode::AuthenticationRequired => "Inicia sesión nuevamente para continuar.",
        APICode::NotFound => "El recurso de Créditos IA no está disponible en esta cuenta.",
        APICode::IdempotencyConflict | APICode::RequestInFlight => {
            "Ya existe una solicitud con el mismo identificador en curso o con datos distintos."
        }
        APICode::ReportNotPending | APICode::InvalidStateTransition => {
            "Este reporte de recarga ya fue resuelto y no admite cambios."
        }
        APICode::EvidenceAlreadyPresent => "Este reporte ya tiene un comprobante adjunto.",
        APICode::RateUnavailable => {
            "La tasa BCV vigente no está disponible temporalmente. Intenta en unos minutos."
        }
        APICode::EvidenceTooLarge | APICode::PayloadTooLarge | APICode::RequestTooLarge => {
            "El comprobante supera el límite permitido de 5 MB."
        }
        APICode::UnsupportedMediaType => {
            "Solo se admiten comprobantes en formato JPEG, PNG o PDF."
        }
        APICode::StorageUnavailable => {
            "El almacenamiento temporal de comprobantes no está disponible. Intenta nuevamente en unos momentos."
        }
        APICode::ConnectionLimit | APICode::AiProviderRateLimited => {
            "Demasiadas solicitudes al proveedor de IA. Espera unos segundos e inténtalo de nuevo."
        }
        APICode::AiProviderNotConfigured => {
            "El servicio de Créditos IA aún no está configurado en Nightingale API."
        }
        APICode::AiProviderZdrUnavailable => {
            "Ningún nodo Zero Data Retention disponible para este proveedor en este momento."
        }
        APICode::AiProviderTimeout => {
            "El proveedor de IA tardó demasiado en responder. Tu texto local permanece intacto."
        }
        APICode::AiProviderError => {
            "El proveedor de IA devolvió un error temporal. Tu texto local permanece intacto."
        }
        APICode::ValidationError => "Revisa los datos ingresados e inténtalo de nuevo.",
        _ => "No se pudo completar la operación de Créditos IA. Revisa tu conexión.",
    };
    AiError::new(code, message).with_correlation(error.correlation_id.map(|id| id.as_str().to_owned()))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiCreditsBalanceView {
    pub account_id: String,
    pub balance_micro_usd: i64,
    pub reserved_micro_usd: i64,
    pub available_micro_usd: i64,
    pub balance_usd: String,
    pub available_usd: String,
    pub total_credited_micro_usd: i64,
    pub total_billed_micro_usd: i64,
    pub updated_at: Option<String>,
    #[serde(default)]
    pub bcv_rate_ves: Option<String>,
    #[serde(default)]
    pub bcv_rate_eur: Option<String>,
    #[serde(default)]
    pub bcv_rate_date: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiCreditLedgerEntryView {
    pub entry_id: String,
    pub entry_kind: String,
    pub status: String,
    pub request_id: Option<String>,
    pub topup_report_id: Option<String>,
    pub provider_preference: Option<String>,
    pub task_kind: Option<String>,
    pub prompt_tokens: u64,
    pub completion_tokens: u64,
    pub reserved_micro_usd: i64,
    pub billed_micro_usd: i64,
    pub billed_usd: String,
    pub credit_micro_usd: i64,
    pub credit_usd: String,
    pub payment_currency: Option<String>,
    pub paid_amount: Option<String>,
    pub bcv_rate_ves: Option<String>,
    pub effective_rate_ves: Option<String>,
    pub fx_spread_bps: Option<i64>,
    pub balance_after_micro_usd: i64,
    pub balance_after_usd: String,
    pub created_at: String,
    pub settled_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiCreditsPage<T> {
    pub items: Vec<T>,
    pub total: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiCreditsQuoteView {
    pub credit_usd: String,
    pub credit_micro_usd: i64,
    pub currency: String,
    pub amount_due: String,
    pub amount_usd: Option<String>,
    pub amount_ves: Option<String>,
    #[serde(default)]
    pub amount_eur: Option<String>,
    pub bcv_rate_id: Option<String>,
    pub bcv_rate_ves: Option<String>,
    #[serde(default)]
    pub bcv_rate_eur: Option<String>,
    pub bcv_rate_date: Option<String>,
    pub bcv_rate_source: Option<String>,
    pub bcv_rate_fetched_at: Option<String>,
    pub fx_spread_bps: i64,
    pub effective_rate_ves: Option<String>,
    pub quoted_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiCreditTopupEvidenceView {
    pub evidence_id: String,
    pub content_type: String,
    pub size_bytes: u64,
    pub sha256: String,
    pub uploaded_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiCreditTopupReportView {
    pub report_id: String,
    pub account_id: String,
    pub status: String,
    pub credit_usd: String,
    pub credit_micro_usd: i64,
    pub payment_currency: String,
    pub expected_amount: String,
    pub bcv_rate_id: Option<String>,
    pub bcv_rate_ves: Option<String>,
    pub bcv_rate_date: Option<String>,
    pub bcv_rate_fetched_at: Option<String>,
    pub fx_spread_bps: i64,
    pub effective_rate_ves: Option<String>,
    pub declared_paid_on: String,
    pub declared_amount: String,
    pub declared_method: String,
    pub declared_reference_last4: Option<String>,
    pub declared_note: Option<String>,
    pub evidence: Option<AiCreditTopupEvidenceView>,
    pub reviewed_at: Option<String>,
    pub verified_paid_on: Option<String>,
    pub verified_amount: Option<String>,
    pub rejection_reason: Option<String>,
    pub created_at: String,
    pub version: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiCreditsBinaryContent {
    pub bytes: Vec<u8>,
    pub content_type: String,
    pub file_name: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ApiCompletionResponse {
    content: Option<String>,
    prompt_tokens: u64,
    completion_tokens: u64,
    billed_micro_usd: i64,
    balance_after_micro_usd: i64,
}

pub struct SubmitTopupReportParams<'a> {
    pub operation_id: &'a OperationId,
    pub credit_usd: &'a str,
    pub payment_currency: &'a str,
    pub declared_paid_on: &'a str,
    pub declared_amount: &'a str,
    pub declared_method: &'a str,
    pub declared_reference_last4: Option<&'a str>,
    pub declared_note: Option<&'a str>,
}

/// Validates JPEG, PNG, or PDF magic bytes (`ai_credits` only accepts these 3 types, max 5 MiB).
pub fn sniff_ai_evidence_mime(bytes: &[u8]) -> Result<(&'static str, &'static str), AiError> {
    if bytes.is_empty() {
        return Err(AiError::validation("El comprobante está vacío."));
    }
    if bytes.len() > AI_EVIDENCE_MAX_BYTES {
        return Err(AiError::validation(
            "El comprobante supera el límite permitido de 5 MB.",
        ));
    }
    if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        return Ok(("image/jpeg", "jpg"));
    }
    if bytes.starts_with(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A]) {
        return Ok(("image/png", "png"));
    }
    if bytes.starts_with(b"%PDF-") {
        return Ok(("application/pdf", "pdf"));
    }
    Err(AiError::validation(
        "Solo se admiten comprobantes en formato JPEG, PNG o PDF.",
    ))
}

pub fn build_completion_payload(
    provider_preference: AiCreditProviderPreference,
    request: &AiRequest,
) -> Result<Vec<u8>, AiError> {
    let messages: Vec<_> = request
        .messages
        .iter()
        .map(|m| json!({ "role": m.role.as_str(), "content": m.content }))
        .collect();
    let temperature = super::domain::parse_temperature_json(request.temperature.as_deref());

    serde_json::to_vec(&json!({
        "requestId": request.request_id,
        "providerPreference": provider_preference.as_api_str(),
        "taskKind": request.task_kind.as_api_str(),
        "messages": messages,
        "maxTokens": request.max_tokens.clamp(1, 8192),
        "temperature": temperature,
    }))
    .map_err(|_| AiError::validation("No se pudo serializar la solicitud de IA."))
}

pub struct OnlineAiCredits<'a> {
    pub http: &'a APITransport,
    pub token: &'a Secret,
    pub scope: &'a OperationContext,
}

impl OnlineAiCredits<'_> {
    fn base(&self) -> String {
        format!("v1/accounts/{}/ai-credits", self.scope.account_id.as_str())
    }

    pub async fn get_balance(&self) -> Result<AiCreditsBalanceView, AiError> {
        let res = self
            .http
            .request::<AiCreditsBalanceView>(
                Method::GET,
                &format!("{}/balance", self.base()),
                Some(self.token),
                None,
            )
            .await
            .map_err(ai_credits_error_from_api)?;
        Ok(res.value)
    }

    pub async fn list_ledger(
        &self,
        page: u64,
        shows: u16,
        entry_kind: Option<&str>,
        status: Option<&str>,
    ) -> Result<AiCreditsPage<AiCreditLedgerEntryView>, AiError> {
        let page_s = page.max(1).to_string();
        let shows_s = shows.clamp(1, 500).to_string();
        let mut owned: Vec<(&'static str, String)> = vec![("page", page_s), ("shows", shows_s)];
        if let Some(kind) = entry_kind.map(str::trim).filter(|s| !s.is_empty() && *s != "all") {
            owned.push(("entryKind", kind.to_owned()));
        }
        if let Some(st) = status.map(str::trim).filter(|s| !s.is_empty() && *s != "all") {
            owned.push(("status", st.to_owned()));
        }
        let query: Vec<(&str, &str)> = owned.iter().map(|(k, v)| (*k, v.as_str())).collect();
        let res = self
            .http
            .request_with_query::<AiCreditsPage<AiCreditLedgerEntryView>>(
                Method::GET,
                &format!("{}/ledger", self.base()),
                Some(self.token),
                None,
                &query,
            )
            .await
            .map_err(ai_credits_error_from_api)?;
        Ok(res.value)
    }

    pub async fn get_quote(
        &self,
        credit_usd: &str,
        currency: &str,
    ) -> Result<AiCreditsQuoteView, AiError> {
        let res = self
            .http
            .request_with_query::<AiCreditsQuoteView>(
                Method::GET,
                &format!("{}/quote", self.base()),
                Some(self.token),
                None,
                &[("creditUsd", credit_usd.trim()), ("currency", currency.trim())],
            )
            .await
            .map_err(ai_credits_error_from_api)?;
        Ok(res.value)
    }

    pub async fn submit_topup_report(
        &self,
        params: SubmitTopupReportParams<'_>,
    ) -> Result<AiCreditTopupReportView, AiError> {
        let body = serde_json::to_vec(&json!({
            "operationId": params.operation_id.as_str(),
            "creditUsd": params.credit_usd.trim(),
            "paymentCurrency": params.payment_currency.trim(),
            "declaredPaidOn": params.declared_paid_on.trim(),
            "declaredAmount": params.declared_amount.trim(),
            "declaredMethod": params.declared_method.trim(),
            "declaredReferenceLast4": params.declared_reference_last4.map(str::trim).filter(|s| !s.is_empty()),
            "declaredNote": params.declared_note.map(str::trim).filter(|s| !s.is_empty()),
        }))
        .map_err(|_| AiError::validation("No se pudo serializar el reporte de recarga."))?;
        let res = self
            .http
            .request::<AiCreditTopupReportView>(
                Method::POST,
                &format!("{}/topup-reports", self.base()),
                Some(self.token),
                Some(body),
            )
            .await
            .map_err(ai_credits_error_from_api)?;
        Ok(res.value)
    }

    pub async fn list_topup_reports(
        &self,
        page: u64,
        shows: u16,
        status: Option<&str>,
    ) -> Result<AiCreditsPage<AiCreditTopupReportView>, AiError> {
        let page_s = page.max(1).to_string();
        let shows_s = shows.clamp(1, 500).to_string();
        let mut owned: Vec<(&'static str, String)> = vec![("page", page_s), ("shows", shows_s)];
        if let Some(st) = status.map(str::trim).filter(|s| !s.is_empty() && *s != "all") {
            owned.push(("status", st.to_owned()));
        }
        let query: Vec<(&str, &str)> = owned.iter().map(|(k, v)| (*k, v.as_str())).collect();
        let res = self
            .http
            .request_with_query::<AiCreditsPage<AiCreditTopupReportView>>(
                Method::GET,
                &format!("{}/topup-reports", self.base()),
                Some(self.token),
                None,
                &query,
            )
            .await
            .map_err(ai_credits_error_from_api)?;
        Ok(res.value)
    }

    pub async fn upload_topup_evidence(
        &self,
        report_id: &str,
        file_name: &str,
        bytes: Vec<u8>,
    ) -> Result<AiCreditTopupEvidenceView, AiError> {
        let (mime, ext) = sniff_ai_evidence_mime(&bytes)?;
        let cleaned: String = file_name
            .trim()
            .rsplit(['/', '\\'])
            .next()
            .unwrap_or("")
            .chars()
            .filter(|c| !c.is_control() && *c != '"')
            .take(120)
            .collect();
        let safe_name = match cleaned.trim() {
            "" | "." | ".." => format!("comprobante.{ext}"),
            valid => valid.to_owned(),
        };
        let part = multipart::Part::bytes(bytes)
            .file_name(safe_name)
            .mime_str(mime)
            .map_err(|_| AiError::validation("Tipo de comprobante inválido."))?;
        let form = multipart::Form::new().part(AI_EVIDENCE_UPLOAD_FIELD, part);
        let res = self
            .http
            .post_multipart::<AiCreditTopupEvidenceView>(
                &format!("{}/topup-reports/{}/evidence", self.base(), report_id.trim()),
                self.token,
                form,
            )
            .await
            .map_err(ai_credits_error_from_api)?;
        Ok(res.value)
    }

    pub async fn download_topup_evidence(
        &self,
        report_id: &str,
    ) -> Result<AiCreditsBinaryContent, AiError> {
        let content = self
            .http
            .attachment_content(
                &format!("{}/topup-reports/{}/evidence", self.base(), report_id.trim()),
                self.token,
            )
            .await
            .map_err(ai_credits_error_from_api)?;
        if content.value.bytes.len() > AI_EVIDENCE_MAX_BYTES {
            return Err(AiError::validation(
                "El comprobante descargado supera el límite permitido de 5 MB.",
            ));
        }
        let (mime, ext) = sniff_ai_evidence_mime(&content.value.bytes)?;
        Ok(AiCreditsBinaryContent {
            bytes: content.value.bytes,
            content_type: mime.to_owned(),
            file_name: format!("comprobante-ia-{}.{ext}", report_id.trim()),
        })
    }

    pub async fn complete(
        &self,
        provider_preference: AiCreditProviderPreference,
        request: &AiRequest,
    ) -> Result<AiCompletionOutcome, AiError> {
        let body = build_completion_payload(provider_preference, request)?;
        let res = self
            .http
            .request::<ApiCompletionResponse>(
                Method::POST,
                &format!("{}/completions", self.base()),
                Some(self.token),
                Some(body),
            )
            .await
            .map_err(ai_credits_error_from_api)?;
        Ok(AiCompletionOutcome {
            content: res.value.content.unwrap_or_default(),
            prompt_tokens: res.value.prompt_tokens,
            completion_tokens: res.value.completion_tokens,
            billed_micro_usd: Some(res.value.billed_micro_usd),
            balance_after_micro_usd: Some(res.value.balance_after_micro_usd),
        })
    }
}

pub struct OpenRouterCreditsAdapter {
    pub http: APITransport,
    pub token: Secret,
    pub scope: OperationContext,
    pub provider_preference: AiCreditProviderPreference,
}

impl AiProviderPort for OpenRouterCreditsAdapter {
    fn complete<'a>(&'a self, request: &'a AiRequest) -> AiBoxFuture<'a, Result<AiCompletionOutcome, AiError>> {
        Box::pin(async move {
            OnlineAiCredits {
                http: &self.http,
                token: &self.token,
                scope: &self.scope,
            }
            .complete(self.provider_preference, request)
            .await
        })
    }
}
