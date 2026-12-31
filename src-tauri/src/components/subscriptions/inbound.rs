//! Owner-only Tauri IPC commands for commercial subscriptions.

use super::{
    domain::{
        PaymentReportDetailResponse, PaymentReportResponse, PlatformPaymentConfigView,
        QuoteResponse, Result, SubscriptionBinaryContent, SubscriptionError, SubscriptionPage,
        SubscriptionResponse,
    },
    online::{OnlineSubscriptions, subscription_error_from_api},
};
use crate::{
    components::{
        devices::activation::DeviceCredential,
        identity::{
            desktop::{DesktopSession, credential},
            domain::{AccessRole, AccessStatus, AccountAccess},
            repository::{AccessStore, SqliteAccessStore},
        },
    },
    platform::{config::APIConfig, http::APITransport},
    shared_kernel::{IdGenerator, UuidV7Generator, id::OperationId},
};
use rusqlite::Connection;
use serde::Deserialize;
use std::sync::Mutex;
use tauri::{AppHandle, Manager};

fn require_owner(access: &AccountAccess) -> Result<()> {
    if access.status != AccessStatus::Active || access.role != AccessRole::Owner {
        return Err(SubscriptionError::permission_denied(
            "Solo la persona propietaria de la cuenta puede gestionar la suscripción.",
        ));
    }
    Ok(())
}

fn load_owner_online(
    app: &AppHandle,
    large_transfer: bool,
) -> Result<(APITransport, DeviceCredential, AccountAccess)> {
    let database = app.state::<Mutex<Connection>>();
    let config = APIConfig::from_environment().map_err(|_| {
        SubscriptionError::service_unavailable("Configura la conexión con Nightingale API.")
    })?;
    let cred = credential(&config, &database).map_err(|_| {
        SubscriptionError::authentication_required("Inicia sesión con un dispositivo autorizado.")
    })?;
    let access = {
        let guard = database
            .lock()
            .map_err(|_| SubscriptionError::internal("base local no disponible"))?;
        let account = SqliteAccessStore
            .context(&guard)
            .map_err(|e| SubscriptionError::internal(e.message))?
            .and_then(|ctx| ctx.selected_account_id)
            .ok_or_else(|| SubscriptionError::authentication_required("Elige una cuenta activa."))?;
        SqliteAccessStore
            .access(&guard, &account, &cred.user_id, &cred.device_id)
            .map_err(|e| SubscriptionError::internal(e.message))?
            .ok_or_else(|| SubscriptionError::permission_denied("Acceso local no disponible."))?
    };
    require_owner(&access)?;
    let http = if large_transfer {
        APITransport::for_large_transfer(config)
    } else {
        APITransport::new(config)
    }
    .map_err(subscription_error_from_api)?;
    Ok((http, cred, access))
}

fn parse_or_new_op_id(raw: Option<&str>) -> Result<OperationId> {
    match raw.map(str::trim).filter(|s| !s.is_empty()) {
        Some(value) => OperationId::try_from(value.to_owned())
            .map_err(|_| SubscriptionError::validation("Identificador de operación inválido.")),
        None => OperationId::try_from(UuidV7Generator.new_id().to_string())
            .map_err(|_| SubscriptionError::internal("no se pudo generar operationId")),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct QuoteInputRequest {
    #[serde(default)]
    pub operation_id: Option<String>,
    pub plan_code: String,
    pub periodicity: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ListReportsRequest {
    #[serde(default = "default_page")]
    pub page: u64,
    #[serde(default = "default_shows")]
    pub shows: u16,
    #[serde(default)]
    pub status: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ReportIdRequest {
    pub report_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SubmitReportRequest {
    #[serde(default)]
    pub operation_id: Option<String>,
    pub plan_code: String,
    pub periodicity: String,
    pub declared_paid_on: String,
    pub declared_amount: String,
    #[serde(default = "default_ves")]
    pub declared_currency: String,
    pub declared_method: String,
    #[serde(default)]
    pub declared_reference_last4: Option<String>,
    #[serde(default)]
    pub declared_note: Option<String>,
    #[serde(default)]
    pub previous_report_id: Option<String>,
}

fn default_ves() -> String {
    "VES".to_owned()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UploadEvidenceRequest {
    pub report_id: String,
    pub file_name: String,
    pub bytes: Vec<u8>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ChangePlanRequest {
    #[serde(default)]
    pub operation_id: Option<String>,
    pub expected_version: i64,
    pub plan_code: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CancelSubscriptionRequest {
    #[serde(default)]
    pub operation_id: Option<String>,
    pub expected_version: i64,
}

fn default_page() -> u64 {
    1
}

fn default_shows() -> u16 {
    25
}

#[tauri::command]
pub async fn subscriptions_get_status(app: AppHandle) -> Result<SubscriptionResponse> {
    let session = app.state::<DesktopSession>();
    let _gate = session.gate.read().await;
    let (http, cred, access) = load_owner_online(&app, false)?;
    OnlineSubscriptions {
        http: &http,
        token: &cred.token,
        scope: &access.context,
    }
    .get_status()
    .await
}

#[tauri::command]
pub async fn subscriptions_get_payment_config(
    app: AppHandle,
) -> Result<PlatformPaymentConfigView> {
    let session = app.state::<DesktopSession>();
    let _gate = session.gate.read().await;
    let (http, cred, access) = load_owner_online(&app, false)?;
    OnlineSubscriptions {
        http: &http,
        token: &cred.token,
        scope: &access.context,
    }
    .get_payment_config()
    .await
}

#[tauri::command]
pub async fn subscriptions_create_quote(
    app: AppHandle,
    request: QuoteInputRequest,
) -> Result<QuoteResponse> {
    let session = app.state::<DesktopSession>();
    let _gate = session.gate.read().await;
    let (http, cred, access) = load_owner_online(&app, false)?;
    let op_id = parse_or_new_op_id(request.operation_id.as_deref())?;
    OnlineSubscriptions {
        http: &http,
        token: &cred.token,
        scope: &access.context,
    }
    .create_quote(&op_id, &request.plan_code, &request.periodicity)
    .await
}

#[tauri::command]
pub async fn subscriptions_list_reports(
    app: AppHandle,
    request: Option<ListReportsRequest>,
) -> Result<SubscriptionPage<PaymentReportResponse>> {
    let session = app.state::<DesktopSession>();
    let _gate = session.gate.read().await;
    let (http, cred, access) = load_owner_online(&app, false)?;
    let filter = request.unwrap_or(ListReportsRequest {
        page: 1,
        shows: 25,
        status: None,
    });
    OnlineSubscriptions {
        http: &http,
        token: &cred.token,
        scope: &access.context,
    }
    .list_reports(filter.page, filter.shows, filter.status.as_deref())
    .await
}

#[tauri::command]
pub async fn subscriptions_get_report(
    app: AppHandle,
    request: ReportIdRequest,
) -> Result<PaymentReportDetailResponse> {
    let session = app.state::<DesktopSession>();
    let _gate = session.gate.read().await;
    let (http, cred, access) = load_owner_online(&app, false)?;
    OnlineSubscriptions {
        http: &http,
        token: &cred.token,
        scope: &access.context,
    }
    .get_report(&request.report_id)
    .await
}

#[tauri::command]
pub async fn subscriptions_submit_report(
    app: AppHandle,
    request: SubmitReportRequest,
) -> Result<PaymentReportResponse> {
    let session = app.state::<DesktopSession>();
    let _gate = session.gate.read().await;
    let (http, cred, access) = load_owner_online(&app, false)?;
    let op_id = parse_or_new_op_id(request.operation_id.as_deref())?;
    OnlineSubscriptions {
        http: &http,
        token: &cred.token,
        scope: &access.context,
    }
    .submit_report(
        &op_id,
        &request.plan_code,
        &request.periodicity,
        &request.declared_paid_on,
        &request.declared_amount,
        &request.declared_currency,
        &request.declared_method,
        request.declared_reference_last4.as_deref(),
        request.declared_note.as_deref(),
        request.previous_report_id.as_deref(),
    )
    .await
}

#[tauri::command]
pub async fn subscriptions_upload_report_evidence(
    app: AppHandle,
    request: UploadEvidenceRequest,
) -> Result<()> {
    let session = app.state::<DesktopSession>();
    let _gate = session.gate.read().await;
    let (http, cred, access) = load_owner_online(&app, true)?;
    OnlineSubscriptions {
        http: &http,
        token: &cred.token,
        scope: &access.context,
    }
    .upload_report_evidence(&request.report_id, &request.file_name, request.bytes)
    .await
}

#[tauri::command]
pub async fn subscriptions_download_report_evidence(
    app: AppHandle,
    request: ReportIdRequest,
) -> Result<SubscriptionBinaryContent> {
    let session = app.state::<DesktopSession>();
    let _gate = session.gate.read().await;
    let (http, cred, access) = load_owner_online(&app, true)?;
    OnlineSubscriptions {
        http: &http,
        token: &cred.token,
        scope: &access.context,
    }
    .download_report_evidence(&request.report_id)
    .await
}

#[tauri::command]
pub async fn subscriptions_change_plan(
    app: AppHandle,
    request: ChangePlanRequest,
) -> Result<SubscriptionResponse> {
    let session = app.state::<DesktopSession>();
    let _gate = session.gate.read().await;
    let (http, cred, access) = load_owner_online(&app, false)?;
    let op_id = parse_or_new_op_id(request.operation_id.as_deref())?;
    OnlineSubscriptions {
        http: &http,
        token: &cred.token,
        scope: &access.context,
    }
    .change_plan(&op_id, request.expected_version, &request.plan_code)
    .await
}

#[tauri::command]
pub async fn subscriptions_cancel(
    app: AppHandle,
    request: CancelSubscriptionRequest,
) -> Result<SubscriptionResponse> {
    let session = app.state::<DesktopSession>();
    let _gate = session.gate.read().await;
    let (http, cred, access) = load_owner_online(&app, false)?;
    let op_id = parse_or_new_op_id(request.operation_id.as_deref())?;
    OnlineSubscriptions {
        http: &http,
        token: &cred.token,
        scope: &access.context,
    }
    .cancel(&op_id, request.expected_version)
    .await
}
