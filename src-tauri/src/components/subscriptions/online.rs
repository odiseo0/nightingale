//! Online HTTPS adapter for Nightingale API subscription endpoints.

use super::domain::{
    EVIDENCE_MAX_BYTES, EVIDENCE_UPLOAD_FIELD, PaymentReportDetailResponse, PaymentReportResponse,
    PlatformPaymentConfigView, QuoteResponse, Result, SubscriptionBinaryContent, SubscriptionError,
    SubscriptionPage, SubscriptionResponse, sniff_evidence_mime, validate_currency, validate_iso_date,
    validate_money, validate_periodicity, validate_plan_code, validate_reference_last4,
    validate_report_status, validate_uuid,
};
use crate::{
    platform::{
        http::{APICode, APIFailure, APITransport},
        secrets::Secret,
    },
    shared_kernel::id::{OperationContext, OperationId},
};
use reqwest::{Method, multipart};
use serde_json::json;

pub(crate) fn subscription_error_from_api(error: APIFailure) -> SubscriptionError {
    let code = serde_json::to_value(error.code)
        .ok()
        .and_then(|v| v.as_str().map(str::to_owned))
        .unwrap_or_else(|| "TEMPORARY_FAILURE".to_owned());
    let message = match error.code {
        APICode::PermissionDenied => {
            "Solo la persona propietaria de la cuenta puede gestionar la suscripción."
        }
        APICode::AuthenticationRequired => "Inicia sesión nuevamente para continuar.",
        APICode::NotFound => "El recurso de suscripción no está disponible en esta cuenta.",
        APICode::VersionConflict => {
            "La suscripción cambió en el servidor. Recarga la vista e inténtalo de nuevo."
        }
        APICode::IdempotencyConflict => {
            "Ya existe una operación con el mismo identificador y datos distintos."
        }
        APICode::EvidenceAlreadyPresent => "Este reporte ya tiene un comprobante adjunto.",
        APICode::ReportNotPending | APICode::InvalidStateTransition => {
            "Este reporte ya fue resuelto y no admite cambios."
        }
        APICode::RateUnavailable => {
            "La tasa BCV vigente no está disponible temporalmente. Intenta en unos minutos."
        }
        APICode::StorageUnavailable => {
            "El almacenamiento temporal de comprobantes no está disponible. Inténtalo de nuevo en unos momentos."
        }
        APICode::SubscriptionSuspended => {
            "La suscripción se encuentra suspendida. Regulariza el pago para reactivarla."
        }
        APICode::ConnectionLimit => {
            "Demasiadas solicitudes en poco tiempo. Espera unos segundos e inténtalo de nuevo."
        }
        APICode::ResponseTooLarge => {
            "El comprobante descargado supera el límite permitido de 6 MB."
        }
        APICode::UnsupportedMediaType => {
            "Solo se admiten comprobantes en formato PNG, JPEG, WebP o PDF."
        }
        APICode::PayloadTooLarge | APICode::RequestTooLarge => {
            "El comprobante supera el límite permitido de 6 MB."
        }
        APICode::ValidationError => "Revisa los datos ingresados e inténtalo de nuevo.",
        APICode::DependencyUnavailable | APICode::ServiceUnavailable => {
            "El servicio no está disponible temporalmente. Inténtalo de nuevo en unos momentos."
        }
        _ => "No se pudo completar la operación de suscripción. Revisa tu conexión.",
    };
    let mut out = SubscriptionError::new(code, message);
    out.correlation_id = error.correlation_id.map(|id| id.as_str().to_owned());
    out
}

pub struct OnlineSubscriptions<'a> {
    pub http: &'a APITransport,
    pub token: &'a Secret,
    pub scope: &'a OperationContext,
}

impl OnlineSubscriptions<'_> {
    fn base(&self) -> String {
        format!("v1/accounts/{}/subscription", self.scope.account_id.as_str())
    }

    pub async fn get_status(&self) -> Result<SubscriptionResponse> {
        let res = self
            .http
            .request::<SubscriptionResponse>(Method::GET, &self.base(), Some(self.token), None)
            .await
            .map_err(subscription_error_from_api)?;
        Ok(res.value)
    }

    pub async fn get_payment_config(&self) -> Result<PlatformPaymentConfigView> {
        let res = self
            .http
            .request::<PlatformPaymentConfigView>(
                Method::GET,
                &format!("{}/payment-methods", self.base()),
                Some(self.token),
                None,
            )
            .await
            .map_err(subscription_error_from_api)?;
        Ok(res.value)
    }

    pub async fn create_quote(
        &self,
        operation_id: &OperationId,
        plan_code: &str,
        periodicity: &str,
    ) -> Result<QuoteResponse> {
        let plan = validate_plan_code(plan_code)?;
        let period = validate_periodicity(periodicity)?;
        let body = serde_json::to_vec(&json!({
            "operationId": operation_id.as_str(),
            "planCode": plan,
            "periodicity": period,
        }))
        .map_err(|_| SubscriptionError::validation("No se pudo serializar la cotización."))?;
        let res = self
            .http
            .request::<QuoteResponse>(
                Method::POST,
                &format!("{}/quotes", self.base()),
                Some(self.token),
                Some(body),
            )
            .await
            .map_err(subscription_error_from_api)?;
        Ok(res.value)
    }

    pub async fn list_reports(
        &self,
        page: u64,
        shows: u16,
        status: Option<&str>,
    ) -> Result<SubscriptionPage<PaymentReportResponse>> {
        if page == 0 || !(1..=500).contains(&shows) {
            return Err(SubscriptionError::validation(
                "Parámetros de paginación inválidos.",
            ));
        }
        let page_s = page.to_string();
        let shows_s = shows.to_string();
        let mut owned: Vec<(&'static str, String)> = vec![("page", page_s), ("shows", shows_s)];
        if let Some(st) = status.map(str::trim).filter(|s| !s.is_empty() && *s != "all") {
            owned.push(("status", validate_report_status(st)?));
        }
        let query: Vec<(&str, &str)> = owned.iter().map(|(k, v)| (*k, v.as_str())).collect();
        let res = self
            .http
            .request_with_query::<SubscriptionPage<PaymentReportResponse>>(
                Method::GET,
                &format!("{}/reports", self.base()),
                Some(self.token),
                None,
                &query,
            )
            .await
            .map_err(subscription_error_from_api)?;
        Ok(res.value)
    }

    pub async fn get_report(&self, report_id: &str) -> Result<PaymentReportDetailResponse> {
        let rid = validate_uuid(report_id, "Reporte")?;
        let res = self
            .http
            .request::<PaymentReportDetailResponse>(
                Method::GET,
                &format!("{}/reports/{rid}", self.base()),
                Some(self.token),
                None,
            )
            .await
            .map_err(subscription_error_from_api)?;
        Ok(res.value)
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn submit_report(
        &self,
        operation_id: &OperationId,
        plan_code: &str,
        periodicity: &str,
        declared_paid_on: &str,
        declared_amount: &str,
        declared_currency: &str,
        declared_method: &str,
        declared_reference_last4: Option<&str>,
        declared_note: Option<&str>,
        previous_report_id: Option<&str>,
    ) -> Result<PaymentReportResponse> {
        let plan = validate_plan_code(plan_code)?;
        let period = validate_periodicity(periodicity)?;
        let paid_on = validate_iso_date(declared_paid_on, "Fecha de pago")?;
        let amount = validate_money(declared_amount)?;
        let currency = validate_currency(declared_currency)?;
        let method = declared_method.trim();
        if method.is_empty() || method.chars().count() > 64 {
            return Err(SubscriptionError::validation(
                "Indica un método de pago válido (máximo 64 caracteres).",
            ));
        }
        let ref4 = validate_reference_last4(declared_reference_last4)?;
        let note = declared_note
            .map(str::trim)
            .filter(|s| !s.is_empty());
        if note.is_some_and(|s| s.chars().count() > 500) {
            return Err(SubscriptionError::validation(
                "La nota no puede superar los 500 caracteres.",
            ));
        }
        let prev = match previous_report_id
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            Some(id) => Some(validate_uuid(id, "Reporte anterior")?),
            None => None,
        };
        let body = serde_json::to_vec(&json!({
            "operationId": operation_id.as_str(),
            "planCode": plan,
            "periodicity": period,
            "declaredPaidOn": paid_on,
            "declaredAmount": {
                "amount": amount,
                "currency": currency,
            },
            "declaredMethod": method,
            "declaredReferenceLast4": ref4,
            "declaredNote": note,
            "previousReportId": prev,
        }))
        .map_err(|_| SubscriptionError::validation("No se pudo serializar el reporte."))?;
        let res = self
            .http
            .request::<PaymentReportResponse>(
                Method::POST,
                &format!("{}/reports", self.base()),
                Some(self.token),
                Some(body),
            )
            .await
            .map_err(subscription_error_from_api)?;
        Ok(res.value)
    }

    pub async fn upload_report_evidence(
        &self,
        report_id: &str,
        file_name: &str,
        bytes: Vec<u8>,
    ) -> Result<()> {
        let rid = validate_uuid(report_id, "Reporte")?;
        let (mime, ext) = sniff_evidence_mime(&bytes)?;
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
            .map_err(|_| SubscriptionError::validation("Tipo de comprobante inválido."))?;
        let form = multipart::Form::new().part(EVIDENCE_UPLOAD_FIELD, part);
        self.http
            .post_multipart_empty(
                &format!("{}/reports/{rid}/evidence", self.base()),
                self.token,
                form,
            )
            .await
            .map_err(subscription_error_from_api)?;
        Ok(())
    }

    pub async fn download_report_evidence(
        &self,
        report_id: &str,
    ) -> Result<SubscriptionBinaryContent> {
        let rid = validate_uuid(report_id, "Reporte")?;
        let content = self
            .http
            .attachment_content(
                &format!("{}/reports/{rid}/evidence", self.base()),
                self.token,
            )
            .await
            .map_err(subscription_error_from_api)?;
        if content.value.bytes.len() > EVIDENCE_MAX_BYTES {
            return Err(SubscriptionError::new(
                "RESPONSE_TOO_LARGE",
                "El comprobante descargado supera el límite permitido de 6 MB.",
            ));
        }
        let (sniffed_mime, ext) = sniff_evidence_mime(&content.value.bytes)?;
        Ok(SubscriptionBinaryContent {
            bytes: content.value.bytes,
            content_type: sniffed_mime.to_owned(),
            file_name: format!("comprobante-suscripcion-{rid}.{ext}"),
        })
    }

    pub async fn change_plan(
        &self,
        operation_id: &OperationId,
        expected_version: i64,
        plan_code: &str,
    ) -> Result<SubscriptionResponse> {
        if expected_version < 1 {
            return Err(SubscriptionError::validation("Versión de suscripción inválida."));
        }
        let plan = validate_plan_code(plan_code)?;
        let body = serde_json::to_vec(&json!({
            "operationId": operation_id.as_str(),
            "expectedVersion": expected_version,
            "planCode": plan,
        }))
        .map_err(|_| SubscriptionError::validation("No se pudo serializar el cambio de plan."))?;
        let res = self
            .http
            .request::<SubscriptionResponse>(
                Method::POST,
                &format!("{}/plan-changes", self.base()),
                Some(self.token),
                Some(body),
            )
            .await
            .map_err(subscription_error_from_api)?;
        Ok(res.value)
    }

    pub async fn cancel(
        &self,
        operation_id: &OperationId,
        expected_version: i64,
    ) -> Result<SubscriptionResponse> {
        if expected_version < 1 {
            return Err(SubscriptionError::validation("Versión de suscripción inválida."));
        }
        let body = serde_json::to_vec(&json!({
            "operationId": operation_id.as_str(),
            "expectedVersion": expected_version,
        }))
        .map_err(|_| SubscriptionError::validation("No se pudo serializar la cancelación."))?;
        let res = self
            .http
            .request::<SubscriptionResponse>(
                Method::POST,
                &format!("{}/cancellation", self.base()),
                Some(self.token),
                Some(body),
            )
            .await
            .map_err(subscription_error_from_api)?;
        Ok(res.value)
    }
}
