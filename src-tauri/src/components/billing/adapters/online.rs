//! Online HTTPS client for Nightingale API billing endpoints (D25–D28).
use super::super::domain::{
    AnnulPaymentInput, ApprovalResultView, ApproveReportInput, BillingError, BillingMetricsView,
    BillingPage, BillingRateView, BinaryContent, ChargeDetailView, ChargeMutationResult,
    ChargeView, DirectPaymentInput, GrantIssuedView, GrantView, IssueGrantInput, PaymentView,
    PriceResolutionView, RegisterRateInput, RejectReportInput, Result, ReviewDetailView,
    ReviewItemView, validate_currency, validate_decimal, validate_iso_date, validate_non_empty,
    validate_reference_last4, validate_uuid,
};
use crate::{
    components::sync::{
        adapters::api::{OriginalStatus, SyncAPI},
        domain::{CONTRACT_VERSION, OperationEnvelope},
    },
    platform::{
        http::{APICode, APIFailure, APITransport},
        secrets::Secret,
    },
    shared_kernel::id::{OperationContext, OperationId},
};
use reqwest::Method;
use serde_json::{Value, json};

pub(crate) fn billing_error_from_api(error: APIFailure) -> BillingError {
    let code = serde_json::to_value(error.code)
        .ok()
        .and_then(|v| v.as_str().map(str::to_owned))
        .unwrap_or_else(|| "TEMPORARY_FAILURE".to_owned());
    let message = match error.code {
        APICode::PriceNotDefined => {
            "El servicio no tiene precio definido. Ingresa un monto manual y su motivo."
        }
        APICode::ChargeNotDraft => "El cargo ya fue emitido o cancelado y no admite edición.",
        APICode::ChargeNotIssued => "Solo los cargos emitidos admiten esta acción.",
        APICode::ChargeHasActivePayments => {
            "No puedes cancelar un cargo con pagos activos. Anula los registros de pago primero."
        }
        APICode::PaymentExceedsBalance => "El monto excede el saldo pendiente del cargo.",
        APICode::PaymentMismatch => {
            "La moneda no coincide con el cargo, no existe tasa BCV aplicable o el monto convertido redondea a cero."
        }
        APICode::ReportNotPending => "Este reporte ya fue resuelto y no puede modificarse.",
        APICode::EvidenceAlreadyPresent => "El reporte ya tiene un comprobante adjunto.",
        APICode::RateDateExists => "Ya existe una tasa BCV registrada para esa fecha.",
        APICode::PaymentAlreadyAnnulled => "Este registro de pago ya fue anulado.",
        APICode::GrantAnchorExpired => {
            "La cita ancla superó su ventana de 30 días para emitir un enlace."
        }
        APICode::SubscriptionSuspended => {
            "La cuenta se encuentra suspendida comercialmente. Regulariza la suscripción para continuar."
        }
        APICode::DependencyUnavailable | APICode::ServiceUnavailable => {
            "El servidor o el almacenamiento de archivos no está disponible temporalmente. Inténtalo de nuevo en unos momentos."
        }
        APICode::AlreadyExists => "Ya existe un registro con ese identificador en esta cuenta.",
        APICode::RequestTooLarge | APICode::PayloadTooLarge => {
            "El archivo o la solicitud excede el tamaño permitido."
        }
        APICode::VersionConflict => {
            "El registro cambió en el servidor. Actualiza la vista e inténtalo de nuevo."
        }
        APICode::IdempotencyConflict => {
            "Ya existe una operación con el mismo identificador y datos distintos."
        }
        APICode::PermissionDenied => {
            "No tienes permisos para realizar esta acción de facturación."
        }
        APICode::AuthenticationRequired => "Inicia sesión nuevamente para continuar.",
        APICode::NotFound => "El registro solicitado no está disponible en esta cuenta.",
        APICode::ValidationError => "Revisa los campos obligatorios y los formatos ingresados.",
        _ => {
            "No se pudo completar la operación con Nightingale API. Revisa la conexión e inténtalo de nuevo."
        }
    };
    let mut out = BillingError::new(code, message);
    out.correlation_id = error.correlation_id.map(|id| id.as_str().to_owned());
    out
}

fn validate_status(raw: &str, allowed: &[&str], label: &str) -> Result<String> {
    let trimmed = raw.trim();
    if allowed.contains(&trimmed) {
        Ok(trimmed.to_owned())
    } else {
        Err(BillingError::validation(format!("{label} inválido.")))
    }
}

fn validate_rfc3339(raw: &str, label: &str) -> Result<(String, chrono::DateTime<chrono::FixedOffset>)> {
    let trimmed = raw.trim();
    let parsed = chrono::DateTime::parse_from_rfc3339(trimmed).map_err(|_| {
        BillingError::validation(format!("{label} debe ser una fecha/hora RFC 3339 con zona."))
    })?;
    Ok((trimmed.to_owned(), parsed))
}

fn normalize_mime(raw: Option<&str>) -> String {
    raw.unwrap_or("")
        .split(';')
        .next()
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase()
}

pub struct OnlineBilling<'a> {
    pub http: &'a APITransport,
    pub token: &'a Secret,
    pub scope: &'a OperationContext,
}

fn validate_page(page: u64, shows: u16) -> Result<()> {
    if page == 0 || !(1..=500).contains(&shows) {
        return Err(BillingError::validation("Parámetros de paginación inválidos."));
    }
    Ok(())
}

fn op_id_or_new(raw: Option<&str>, generated: &OperationId) -> Result<String> {
    match raw.map(str::trim).filter(|v| !v.is_empty()) {
        Some(value) => validate_uuid(value, "Identificador de operación"),
        None => Ok(generated.as_str().to_owned()),
    }
}

fn map_original_status(status: OriginalStatus) -> &'static str {
    match status {
        OriginalStatus::Accepted => "accepted",
        OriginalStatus::Conflict => "conflict",
        OriginalStatus::Rejected => "rejected",
        OriginalStatus::RetryableFailure => "retryable_failure",
    }
}

impl OnlineBilling<'_> {
    fn base(&self) -> String {
        format!("v1/accounts/{}/billing", self.scope.account_id.as_str())
    }

    pub async fn resolve_price(
        &self,
        service_id: &str,
        professional_id: &str,
    ) -> Result<PriceResolutionView> {
        let s_id = validate_uuid(service_id, "Servicio")?;
        let p_id = validate_uuid(professional_id, "Profesional")?;
        let response = self
            .http
            .request_with_query::<PriceResolutionView>(
                Method::GET,
                &format!("{}/price-resolution", self.base()),
                Some(self.token),
                None,
                &[("serviceId", &s_id), ("professionalId", &p_id)],
            )
            .await
            .map_err(billing_error_from_api)?;
        Ok(response.value)
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn list_charges(
        &self,
        page: u64,
        shows: u16,
        patient_id: Option<&str>,
        appointment_id: Option<&str>,
        status: Option<&str>,
        currency: Option<&str>,
        from: Option<&str>,
        until: Option<&str>,
    ) -> Result<BillingPage<ChargeView>> {
        validate_page(page, shows)?;
        let page_s = page.to_string();
        let shows_s = shows.to_string();
        let mut owned: Vec<(&'static str, String)> = vec![("page", page_s), ("shows", shows_s)];
        if let Some(v) = patient_id.filter(|s| !s.trim().is_empty()) {
            owned.push(("patientId", validate_uuid(v, "Paciente")?));
        }
        if let Some(v) = appointment_id.filter(|s| !s.trim().is_empty()) {
            owned.push(("appointmentId", validate_uuid(v, "Cita")?));
        }
        if let Some(v) = status.filter(|s| !s.trim().is_empty()) {
            owned.push((
                "status",
                validate_status(v, &["draft", "issued", "cancelled"], "Estado de cargo")?,
            ));
        }
        if let Some(v) = currency.filter(|s| !s.trim().is_empty()) {
            owned.push(("currency", validate_currency(v)?));
        }
        if let Some(v) = from.filter(|s| !s.trim().is_empty()) {
            owned.push(("from", validate_rfc3339(v, "Fecha inicial")?.0));
        }
        if let Some(v) = until.filter(|s| !s.trim().is_empty()) {
            owned.push(("until", validate_rfc3339(v, "Fecha final")?.0));
        }
        let query: Vec<(&str, &str)> = owned.iter().map(|(k, v)| (*k, v.as_str())).collect();
        let response = self
            .http
            .request_with_query::<BillingPage<ChargeView>>(
                Method::GET,
                &format!("{}/charges", self.base()),
                Some(self.token),
                None,
                &query,
            )
            .await
            .map_err(billing_error_from_api)?;
        Ok(response.value)
    }

    pub async fn get_charge(&self, charge_id: &str) -> Result<ChargeDetailView> {
        let c_id = validate_uuid(charge_id, "Cargo")?;
        let response = self
            .http
            .request::<ChargeDetailView>(
                Method::GET,
                &format!("{}/charges/{c_id}", self.base()),
                Some(self.token),
                None,
            )
            .await
            .map_err(billing_error_from_api)?;
        Ok(response.value)
    }

    pub async fn create_and_issue_charge(
        &self,
        charge_id: &str,
        payload: Value,
        operation_id: OperationId,
    ) -> Result<ChargeMutationResult> {
        self.send_charge_op_inner(
            "CreateAndIssuePatientCharge",
            charge_id,
            0,
            payload,
            operation_id,
            true,
        )
        .await
    }

    pub async fn send_charge_op(
        &self,
        action: &str,
        charge_id: &str,
        expected_version: i64,
        payload: Value,
        operation_id: OperationId,
    ) -> Result<ChargeMutationResult> {
        self.send_charge_op_inner(action, charge_id, expected_version, payload, operation_id, false)
            .await
    }

    async fn send_charge_op_inner(
        &self,
        action: &str,
        charge_id: &str,
        expected_version: i64,
        payload: Value,
        operation_id: OperationId,
        allow_zero_version: bool,
    ) -> Result<ChargeMutationResult> {
        let c_id = validate_uuid(charge_id, "Cargo")?;
        if allow_zero_version {
            if expected_version != 0 {
                return Err(BillingError::validation(
                    "CreateAndIssuePatientCharge requiere expectedVersion == 0.",
                ));
            }
        } else if expected_version < 1 {
            return Err(BillingError::validation(
                "Se requiere una versión aceptada mayor o igual a 1.",
            ));
        }
        let op = OperationEnvelope {
            operation_id: operation_id.clone(),
            contract_version: CONTRACT_VERSION,
            action: action.to_owned(),
            entity_key: json!(c_id),
            expected_version,
            payload,
            occurred_at_local: None,
            depends_on: vec![],
        };
        let op_id_s = operation_id.as_str().to_owned();
        let response = SyncAPI(self.http)
            .send_operations(self.token, &self.scope.account_id, std::slice::from_ref(&op))
            .await
            .map_err(|e| billing_error_from_api(e).with_operation_id(op_id_s.clone()))?;
        let item = response
            .value
            .results
            .into_iter()
            .next()
            .ok_or_else(|| BillingError::internal("respuesta de operación incompleta"))?;
        let original = item
            .original()
            .map_err(|e| billing_error_from_api(e).with_operation_id(op_id_s))?;
        Ok(ChargeMutationResult {
            operation_id: original.operation_id.as_str().to_owned(),
            status: map_original_status(original.status).to_owned(),
            entity_version: original.entity_version,
            code: original.error.and_then(|err| {
                serde_json::to_value(err.code)
                    .ok()
                    .and_then(|v| v.as_str().map(str::to_owned))
            }),
        })
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn list_payments(
        &self,
        page: u64,
        shows: u16,
        charge_id: Option<&str>,
        patient_id: Option<&str>,
        status: Option<&str>,
        origin: Option<&str>,
        from: Option<&str>,
        until: Option<&str>,
    ) -> Result<BillingPage<PaymentView>> {
        validate_page(page, shows)?;
        let page_s = page.to_string();
        let shows_s = shows.to_string();
        let mut owned: Vec<(&'static str, String)> = vec![("page", page_s), ("shows", shows_s)];
        if let Some(v) = charge_id.filter(|s| !s.trim().is_empty()) {
            owned.push(("chargeId", validate_uuid(v, "Cargo")?));
        }
        if let Some(v) = patient_id.filter(|s| !s.trim().is_empty()) {
            owned.push(("patientId", validate_uuid(v, "Paciente")?));
        }
        if let Some(v) = status.filter(|s| !s.trim().is_empty()) {
            owned.push((
                "status",
                validate_status(v, &["active", "annulled"], "Estado de pago")?,
            ));
        }
        if let Some(v) = origin.filter(|s| !s.trim().is_empty()) {
            owned.push((
                "origin",
                validate_status(v, &["patient_report", "staff_entry"], "Origen de pago")?,
            ));
        }
        if let Some(v) = from.filter(|s| !s.trim().is_empty()) {
            owned.push(("from", validate_iso_date(v, "Fecha inicial")?));
        }
        if let Some(v) = until.filter(|s| !s.trim().is_empty()) {
            owned.push(("until", validate_iso_date(v, "Fecha final")?));
        }
        let query: Vec<(&str, &str)> = owned.iter().map(|(k, v)| (*k, v.as_str())).collect();
        let response = self
            .http
            .request_with_query::<BillingPage<PaymentView>>(
                Method::GET,
                &format!("{}/payments", self.base()),
                Some(self.token),
                None,
                &query,
            )
            .await
            .map_err(billing_error_from_api)?;
        Ok(response.value)
    }

    pub async fn register_direct_payment(
        &self,
        input: &DirectPaymentInput,
        generated_op_id: &OperationId,
    ) -> Result<PaymentView> {
        let charge_id = validate_uuid(&input.charge_id, "Cargo")?;
        let op_id = op_id_or_new(input.operation_id.as_deref(), generated_op_id)?;
        let paid_on = validate_iso_date(&input.paid_on, "Fecha de pago")?;
        let amount = validate_decimal(&input.amount, false, 10, 2)?;
        let currency = validate_currency(&input.currency)?;
        let method = validate_non_empty(&input.method, "El método de pago")?;
        let reference_last4 = validate_reference_last4(input.reference_last4.as_deref())?;
        let evidence_note = validate_non_empty(&input.evidence_note, "La nota de soporte")?;
        if input.expected_version < 1 {
            return Err(BillingError::validation("Versión de cargo inválida."));
        }
        let body = serde_json::to_vec(&json!({
            "operationId": op_id,
            "expectedVersion": input.expected_version,
            "paidOn": paid_on,
            "amount": amount,
            "currency": currency,
            "method": method,
            "referenceLast4": reference_last4,
            "evidenceNote": evidence_note,
        }))
        .map_err(|_| BillingError::validation("No se pudo serializar el pago."))?;
        let response = self
            .http
            .request::<PaymentView>(
                Method::POST,
                &format!("{}/charges/{charge_id}/payments", self.base()),
                Some(self.token),
                Some(body),
            )
            .await
            .map_err(|e| billing_error_from_api(e).with_operation_id(op_id.clone()))?;
        Ok(response.value)
    }

    pub async fn annul_payment(
        &self,
        input: &AnnulPaymentInput,
        generated_op_id: &OperationId,
    ) -> Result<PaymentView> {
        let payment_id = validate_uuid(&input.payment_id, "Pago")?;
        let op_id = op_id_or_new(input.operation_id.as_deref(), generated_op_id)?;
        let reason = validate_non_empty(&input.reason, "El motivo de anulación")?;
        if input.expected_version < 1 {
            return Err(BillingError::validation("Versión de pago inválida."));
        }
        let body = serde_json::to_vec(&json!({
            "operationId": op_id,
            "expectedVersion": input.expected_version,
            "reason": reason,
        }))
        .map_err(|_| BillingError::validation("No se pudo serializar la anulación."))?;
        let response = self
            .http
            .request::<PaymentView>(
                Method::POST,
                &format!("{}/payments/{payment_id}/annulment", self.base()),
                Some(self.token),
                Some(body),
            )
            .await
            .map_err(|e| billing_error_from_api(e).with_operation_id(op_id.clone()))?;
        Ok(response.value)
    }

    pub async fn download_receipt(&self, payment_id: &str) -> Result<BinaryContent> {
        let p_id = validate_uuid(payment_id, "Pago")?;
        let response = self
            .http
            .attachment_content(&format!("{}/payments/{p_id}/receipt", self.base()), self.token)
            .await
            .map_err(billing_error_from_api)?;
        let mime = normalize_mime(response.value.content_type.as_deref());
        if mime != "application/pdf" {
            return Err(BillingError::new(
                "INVALID_RESPONSE",
                "El servidor no devolvió un comprobante PDF válido.",
            ));
        }
        Ok(BinaryContent {
            bytes: response.value.bytes,
            content_type: "application/pdf".to_owned(),
            file_name: format!("comprobante-{p_id}.pdf"),
        })
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn list_reports(
        &self,
        page: u64,
        shows: u16,
        status: Option<&str>,
        charge_id: Option<&str>,
        patient_id: Option<&str>,
        from: Option<&str>,
        until: Option<&str>,
    ) -> Result<BillingPage<ReviewItemView>> {
        validate_page(page, shows)?;
        let page_s = page.to_string();
        let shows_s = shows.to_string();
        let mut owned: Vec<(&'static str, String)> = vec![("page", page_s), ("shows", shows_s)];
        if let Some(v) = status.filter(|s| !s.trim().is_empty()) {
            owned.push((
                "status",
                validate_status(
                    v,
                    &["pending", "approved", "rejected", "all"],
                    "Estado de reporte",
                )?,
            ));
        }
        if let Some(v) = charge_id.filter(|s| !s.trim().is_empty()) {
            owned.push(("chargeId", validate_uuid(v, "Cargo")?));
        }
        if let Some(v) = patient_id.filter(|s| !s.trim().is_empty()) {
            owned.push(("patientId", validate_uuid(v, "Paciente")?));
        }
        if let Some(v) = from.filter(|s| !s.trim().is_empty()) {
            owned.push(("from", validate_rfc3339(v, "Fecha inicial")?.0));
        }
        if let Some(v) = until.filter(|s| !s.trim().is_empty()) {
            owned.push(("until", validate_rfc3339(v, "Fecha final")?.0));
        }
        let query: Vec<(&str, &str)> = owned.iter().map(|(k, v)| (*k, v.as_str())).collect();
        let response = self
            .http
            .request_with_query::<BillingPage<ReviewItemView>>(
                Method::GET,
                &format!("{}/reports", self.base()),
                Some(self.token),
                None,
                &query,
            )
            .await
            .map_err(billing_error_from_api)?;
        Ok(response.value)
    }

    pub async fn get_report(&self, report_id: &str) -> Result<ReviewDetailView> {
        let r_id = validate_uuid(report_id, "Reporte")?;
        let response = self
            .http
            .request::<ReviewDetailView>(
                Method::GET,
                &format!("{}/reports/{r_id}", self.base()),
                Some(self.token),
                None,
            )
            .await
            .map_err(billing_error_from_api)?;
        Ok(response.value)
    }

    pub async fn download_evidence(&self, report_id: &str) -> Result<BinaryContent> {
        let r_id = validate_uuid(report_id, "Reporte")?;
        let response = self
            .http
            .attachment_content(&format!("{}/reports/{r_id}/evidence", self.base()), self.token)
            .await
            .map_err(billing_error_from_api)?;
        let mime = normalize_mime(response.value.content_type.as_deref());
        let (content_type, ext) = match mime.as_str() {
            "image/png" => ("image/png", "png"),
            "image/jpeg" => ("image/jpeg", "jpg"),
            "application/pdf" => ("application/pdf", "pdf"),
            _ => {
                return Err(BillingError::new(
                    "INVALID_RESPONSE",
                    "El servidor devolvió un tipo de comprobante no permitido.",
                ));
            }
        };
        Ok(BinaryContent {
            bytes: response.value.bytes,
            content_type: content_type.to_owned(),
            file_name: format!("comprobante-reporte-{r_id}.{ext}"),
        })
    }

    pub async fn approve_report(
        &self,
        input: &ApproveReportInput,
        generated_op_id: &OperationId,
    ) -> Result<ApprovalResultView> {
        let report_id = validate_uuid(&input.report_id, "Reporte")?;
        let op_id = op_id_or_new(input.operation_id.as_deref(), generated_op_id)?;
        let paid_on = validate_iso_date(&input.verified_paid_on, "Fecha verificada")?;
        let amount = validate_decimal(&input.verified_amount, false, 10, 2)?;
        let currency = validate_currency(&input.verified_currency)?;
        let method = validate_non_empty(&input.method, "El método de pago")?;
        let reference_last4 = validate_reference_last4(input.reference_last4.as_deref())?;
        let internal_note = input
            .internal_note
            .as_deref()
            .map(str::trim)
            .filter(|v| !v.is_empty())
            .map(str::to_owned);
        if input.expected_version < 1 {
            return Err(BillingError::validation("Versión de reporte inválida."));
        }
        let body = serde_json::to_vec(&json!({
            "operationId": op_id,
            "expectedVersion": input.expected_version,
            "verifiedPaidOn": paid_on,
            "verifiedAmount": amount,
            "verifiedCurrency": currency,
            "method": method,
            "referenceLast4": reference_last4,
            "internalNote": internal_note,
        }))
        .map_err(|_| BillingError::validation("No se pudo serializar la aprobación."))?;
        let response = self
            .http
            .request::<ApprovalResultView>(
                Method::POST,
                &format!("{}/reports/{report_id}/approval", self.base()),
                Some(self.token),
                Some(body),
            )
            .await
            .map_err(|e| billing_error_from_api(e).with_operation_id(op_id.clone()))?;
        Ok(response.value)
    }

    pub async fn reject_report(
        &self,
        input: &RejectReportInput,
        generated_op_id: &OperationId,
    ) -> Result<ReviewItemView> {
        let report_id = validate_uuid(&input.report_id, "Reporte")?;
        let op_id = op_id_or_new(input.operation_id.as_deref(), generated_op_id)?;
        let reason = validate_non_empty(&input.reason, "El motivo de rechazo")?;
        let internal_note = input
            .internal_note
            .as_deref()
            .map(str::trim)
            .filter(|v| !v.is_empty())
            .map(str::to_owned);
        if input.expected_version < 1 {
            return Err(BillingError::validation("Versión de reporte inválida."));
        }
        let body = serde_json::to_vec(&json!({
            "operationId": op_id,
            "expectedVersion": input.expected_version,
            "reason": reason,
            "internalNote": internal_note,
        }))
        .map_err(|_| BillingError::validation("No se pudo serializar el rechazo."))?;
        let response = self
            .http
            .request::<ReviewItemView>(
                Method::POST,
                &format!("{}/reports/{report_id}/rejection", self.base()),
                Some(self.token),
                Some(body),
            )
            .await
            .map_err(|e| billing_error_from_api(e).with_operation_id(op_id.clone()))?;
        Ok(response.value)
    }

    pub async fn issue_grant(
        &self,
        input: &IssueGrantInput,
        generated_op_id: &OperationId,
    ) -> Result<GrantIssuedView> {
        let op_id = op_id_or_new(input.operation_id.as_deref(), generated_op_id)?;
        let patient_id = validate_uuid(&input.patient_id, "Paciente")?;
        let charge_id = input
            .charge_id
            .as_deref()
            .filter(|v| !v.trim().is_empty())
            .map(|v| validate_uuid(v, "Cargo"))
            .transpose()?;
        let appointment_id = input
            .appointment_id
            .as_deref()
            .filter(|v| !v.trim().is_empty())
            .map(|v| validate_uuid(v, "Cita"))
            .transpose()?;
        if charge_id.is_none() && appointment_id.is_none() {
            return Err(BillingError::validation(
                "El enlace debe estar asociado a un cargo o a una cita.",
            ));
        }
        if input.actions.is_empty() {
            return Err(BillingError::validation(
                "Selecciona al menos una acción permitida para el enlace.",
            ));
        }
        const VALID_ACTIONS: [&str; 4] = [
            "read_charge",
            "submit_report",
            "read_result",
            "read_receipt",
        ];
        if input
            .actions
            .iter()
            .any(|action| !VALID_ACTIONS.contains(&action.as_str()))
        {
            return Err(BillingError::validation(
                "El enlace contiene una acción no permitida.",
            ));
        }
        let body = serde_json::to_vec(&json!({
            "operationId": op_id,
            "patientId": patient_id,
            "chargeId": charge_id,
            "appointmentId": appointment_id,
            "actions": input.actions,
        }))
        .map_err(|_| BillingError::validation("No se pudo serializar el enlace."))?;
        let response = self
            .http
            .request::<GrantIssuedView>(
                Method::POST,
                &format!("{}/grants", self.base()),
                Some(self.token),
                Some(body),
            )
            .await
            .map_err(|e| billing_error_from_api(e).with_operation_id(op_id.clone()))?;
        Ok(response.value)
    }

    pub async fn list_grants(
        &self,
        page: u64,
        shows: u16,
        patient_id: Option<&str>,
        charge_id: Option<&str>,
        status: Option<&str>,
    ) -> Result<BillingPage<GrantView>> {
        validate_page(page, shows)?;
        let page_s = page.to_string();
        let shows_s = shows.to_string();
        let mut owned: Vec<(&'static str, String)> = vec![("page", page_s), ("shows", shows_s)];
        if let Some(v) = patient_id.filter(|s| !s.trim().is_empty()) {
            owned.push(("patientId", validate_uuid(v, "Paciente")?));
        }
        if let Some(v) = charge_id.filter(|s| !s.trim().is_empty()) {
            owned.push(("chargeId", validate_uuid(v, "Cargo")?));
        }
        if let Some(v) = status.filter(|s| !s.trim().is_empty()) {
            owned.push((
                "status",
                validate_status(v, &["active", "expired", "revoked"], "Estado de enlace")?,
            ));
        }
        let query: Vec<(&str, &str)> = owned.iter().map(|(k, v)| (*k, v.as_str())).collect();
        let response = self
            .http
            .request_with_query::<BillingPage<GrantView>>(
                Method::GET,
                &format!("{}/grants", self.base()),
                Some(self.token),
                None,
                &query,
            )
            .await
            .map_err(billing_error_from_api)?;
        Ok(response.value)
    }

    pub async fn revoke_grant(&self, grant_id: &str) -> Result<GrantView> {
        let g_id = validate_uuid(grant_id, "Enlace")?;
        let response = self
            .http
            .request::<GrantView>(
                Method::POST,
                &format!("{}/grants/{g_id}/revocation", self.base()),
                Some(self.token),
                None,
            )
            .await
            .map_err(billing_error_from_api)?;
        Ok(response.value)
    }

    pub async fn list_exchange_rates(
        &self,
        page: u64,
        shows: u16,
        from: Option<&str>,
        until: Option<&str>,
    ) -> Result<BillingPage<BillingRateView>> {
        validate_page(page, shows)?;
        let page_s = page.to_string();
        let shows_s = shows.to_string();
        let mut owned: Vec<(&'static str, String)> = vec![("page", page_s), ("shows", shows_s)];
        if let Some(v) = from.filter(|s| !s.trim().is_empty()) {
            owned.push(("from", validate_iso_date(v, "Fecha inicial")?));
        }
        if let Some(v) = until.filter(|s| !s.trim().is_empty()) {
            owned.push(("until", validate_iso_date(v, "Fecha final")?));
        }
        let query: Vec<(&str, &str)> = owned.iter().map(|(k, v)| (*k, v.as_str())).collect();
        let response = self
            .http
            .request_with_query::<BillingPage<BillingRateView>>(
                Method::GET,
                &format!("{}/exchange-rates", self.base()),
                Some(self.token),
                None,
                &query,
            )
            .await
            .map_err(billing_error_from_api)?;
        Ok(response.value)
    }

    pub async fn register_exchange_rate(
        &self,
        input: &RegisterRateInput,
        generated_op_id: &OperationId,
    ) -> Result<BillingRateView> {
        let op_id = op_id_or_new(input.operation_id.as_deref(), generated_op_id)?;
        let rate_date = validate_iso_date(&input.rate_date, "Fecha de la tasa")?;
        let rate_ves_per_usd = validate_decimal(&input.rate_ves_per_usd, false, 12, 6)?;
        let source = validate_non_empty(&input.source, "La fuente de la tasa")?;
        let body = serde_json::to_vec(&json!({
            "operationId": op_id,
            "rateDate": rate_date,
            "rateVesPerUsd": rate_ves_per_usd,
            "source": source,
        }))
        .map_err(|_| BillingError::validation("No se pudo serializar la tasa."))?;
        let response = self
            .http
            .request::<BillingRateView>(
                Method::POST,
                &format!("{}/exchange-rates", self.base()),
                Some(self.token),
                Some(body),
            )
            .await
            .map_err(|e| billing_error_from_api(e).with_operation_id(op_id.clone()))?;
        Ok(response.value)
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn get_metrics(
        &self,
        from: Option<&str>,
        until: Option<&str>,
        professional_id: Option<&str>,
        service_id: Option<&str>,
        patient_id: Option<&str>,
        currency: Option<&str>,
    ) -> Result<BillingMetricsView> {
        let mut owned: Vec<(&'static str, String)> = Vec::new();
        let mut from_dt = None;
        let mut until_dt = None;
        if let Some(v) = from.filter(|s| !s.trim().is_empty()) {
            let (raw, parsed) = validate_rfc3339(v, "Fecha inicial")?;
            from_dt = Some(parsed);
            owned.push(("from", raw));
        }
        if let Some(v) = until.filter(|s| !s.trim().is_empty()) {
            let (raw, parsed) = validate_rfc3339(v, "Fecha final")?;
            until_dt = Some(parsed);
            owned.push(("until", raw));
        }
        if let (Some(f), Some(u)) = (from_dt, until_dt)
            && f >= u
        {
            return Err(BillingError::validation(
                "La fecha inicial debe ser anterior a la fecha final.",
            ));
        }
        if let Some(v) = professional_id.filter(|s| !s.trim().is_empty()) {
            owned.push(("professionalId", validate_uuid(v, "Profesional")?));
        }
        if let Some(v) = service_id.filter(|s| !s.trim().is_empty()) {
            owned.push(("serviceId", validate_uuid(v, "Servicio")?));
        }
        if let Some(v) = patient_id.filter(|s| !s.trim().is_empty()) {
            owned.push(("patientId", validate_uuid(v, "Paciente")?));
        }
        if let Some(v) = currency.filter(|s| !s.trim().is_empty()) {
            owned.push(("currency", validate_currency(v)?));
        }
        let query: Vec<(&str, &str)> = owned.iter().map(|(k, v)| (*k, v.as_str())).collect();
        let response = self
            .http
            .request_with_query::<BillingMetricsView>(
                Method::GET,
                &format!("{}/metrics", self.base()),
                Some(self.token),
                None,
                &query,
            )
            .await
            .map_err(billing_error_from_api)?;
        Ok(response.value)
    }
}
