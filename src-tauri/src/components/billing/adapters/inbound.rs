//! Tauri IPC commands for Patient Billing (`billing`).
use super::super::{
    application,
    domain::{
        AnnulPaymentInput, ApprovalResultView, ApproveReportInput, BillingAccessView, BillingError,
        BillingMetricsView, BillingPage, BillingRateView, BinaryContent, ChargeDetailView,
        ChargeMutationResult, ChargeView, CreateChargeDraftInput, DirectPaymentInput,
        GrantIssuedView, GrantView, IssueGrantInput, LocalChargeDraftView, LocalDraftSaved,
        LocalPaymentView, PaymentView, PriceResolutionView, RegisterRateInput, RejectReportInput,
        Result, ReviewDetailView, ReviewItemView, UpdateChargeDraftInput, validate_uuid,
    },
};
use super::{
    online::{OnlineBilling, billing_error_from_api},
    outbound::SqliteBillingRepository,
};
use crate::{
    components::{
        devices::activation::DeviceCredential,
        identity::{
            desktop::{DesktopSession, credential, sync_now},
            domain::AccountAccess,
            repository::{AccessStore, SqliteAccessStore},
        },
    },
    platform::{config::APIConfig, http::APITransport},
    shared_kernel::{IdGenerator, SystemClock, UuidV7Generator, id::OperationId},
};
use rusqlite::Connection;
use serde::Deserialize;
use serde_json::json;
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State};

fn lock_db<'a>(database: &'a Mutex<Connection>) -> Result<std::sync::MutexGuard<'a, Connection>> {
    database
        .lock()
        .map_err(|_| BillingError::internal("base local no disponible"))
}

fn with_repo<T>(
    connection: &State<Mutex<Connection>>,
    work: impl FnOnce(&mut SqliteBillingRepository<'_>, &AccountAccess) -> Result<T>,
) -> Result<T> {
    let mut guard = lock_db(connection)?;
    let access = SqliteAccessStore
        .selected_access(&guard)
        .map_err(|e| BillingError::internal(e.message))?
        .ok_or_else(|| BillingError::authentication_required("Inicia sesión y elige una cuenta."))?;
    let mut repo = SqliteBillingRepository {
        connection: &mut guard,
    };
    work(&mut repo, &access)
}

fn load_online(app: &AppHandle) -> Result<(APITransport, DeviceCredential, AccountAccess)> {
    let database = app.state::<Mutex<Connection>>();
    let config = APIConfig::from_environment()
        .map_err(|_| BillingError::service_unavailable("Configura la conexión con Nightingale API."))?;
    let cred = credential(&config, &database)
        .map_err(|_| BillingError::authentication_required("Inicia sesión con un dispositivo autorizado."))?;
    let access = {
        let guard = lock_db(&database)?;
        let account = SqliteAccessStore
            .context(&guard)
            .map_err(|e| BillingError::internal(e.message))?
            .and_then(|ctx| ctx.selected_account_id)
            .ok_or_else(|| BillingError::authentication_required("Elige una cuenta activa."))?;
        SqliteAccessStore
            .access(&guard, &account, &cred.user_id, &cred.device_id)
            .map_err(|e| BillingError::internal(e.message))?
            .ok_or_else(|| BillingError::permission_denied("Acceso local no disponible."))?
    };
    let http = APITransport::new(config).map_err(billing_error_from_api)?;
    Ok((http, cred, access))
}

fn new_op_id() -> Result<OperationId> {
    OperationId::try_from(UuidV7Generator.new_id().to_string())
        .map_err(|_| BillingError::internal("no se pudo generar operationId"))
}

fn parse_or_new_op_id(raw: Option<&str>) -> Result<OperationId> {
    match raw.map(str::trim).filter(|v| !v.is_empty()) {
        Some(value) => OperationId::try_from(value.to_owned())
            .map_err(|_| BillingError::validation("Identificador de operación inválido.")),
        None => new_op_id(),
    }
}

fn optional_uuid(raw: Option<&str>, label: &str) -> Result<Option<String>> {
    match raw.map(str::trim).filter(|v| !v.is_empty()) {
        Some(value) => Ok(Some(validate_uuid(value, label)?)),
        None => Ok(None),
    }
}

fn persist_confirmed_payment_locally(app: &AppHandle, access: &AccountAccess, payment: &PaymentView) {
    if !access.can_read_billing() {
        return;
    }
    let database = app.state::<Mutex<Connection>>();
    if let Ok(mut guard) = lock_db(&database) {
        let mut repo = SqliteBillingRepository {
            connection: &mut guard,
        };
        let _ = repo.apply_confirmed_payment(&access.context, payment);
    }
}

fn persist_confirmed_approval_locally(
    app: &AppHandle,
    access: &AccountAccess,
    approval: &ApprovalResultView,
) {
    if !access.can_read_billing() {
        return;
    }
    let database = app.state::<Mutex<Connection>>();
    if let Ok(mut guard) = lock_db(&database) {
        let mut repo = SqliteBillingRepository {
            connection: &mut guard,
        };
        let _ = repo.apply_confirmed_approval(&access.context, approval);
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PatientOptionalRequest {
    #[serde(default)]
    pub patient_id: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ChargeIdRequest {
    pub charge_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PaymentIdRequest {
    pub payment_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ReportIdRequest {
    pub report_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GrantIdRequest {
    pub grant_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ChargeActionRequest {
    pub charge_id: String,
    #[serde(default)]
    pub operation_id: Option<String>,
    pub expected_version: i64,
    #[serde(default)]
    pub reason: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SyncAndIssueChargeRequest {
    pub charge_id: String,
    #[serde(default)]
    pub operation_id: Option<String>,
    #[serde(default)]
    pub expected_version: Option<i64>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CreateAndIssueChargeRequest {
    #[serde(default)]
    pub operation_id: Option<String>,
    #[serde(default)]
    pub charge_id: Option<String>,
    pub patient_id: String,
    #[serde(default)]
    pub appointment_id: Option<String>,
    #[serde(default)]
    pub encounter_id: Option<String>,
    #[serde(default)]
    pub service_id: Option<String>,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub amount: Option<String>,
    #[serde(default)]
    pub currency: Option<String>,
    #[serde(default)]
    pub adjust_reason: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ChargeOptionalRequest {
    #[serde(default)]
    pub charge_id: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PriceResolutionRequest {
    pub service_id: String,
    pub professional_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RemoteChargesFilter {
    #[serde(default = "default_page")]
    pub page: u64,
    #[serde(default = "default_shows")]
    pub shows: u16,
    #[serde(default)]
    pub patient_id: Option<String>,
    #[serde(default)]
    pub appointment_id: Option<String>,
    #[serde(default)]
    pub status: Option<String>,
    #[serde(default)]
    pub currency: Option<String>,
    #[serde(default)]
    pub from: Option<String>,
    #[serde(default)]
    pub until: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RemotePaymentsFilter {
    #[serde(default = "default_page")]
    pub page: u64,
    #[serde(default = "default_shows")]
    pub shows: u16,
    #[serde(default)]
    pub charge_id: Option<String>,
    #[serde(default)]
    pub patient_id: Option<String>,
    #[serde(default)]
    pub status: Option<String>,
    #[serde(default)]
    pub origin: Option<String>,
    #[serde(default)]
    pub from: Option<String>,
    #[serde(default)]
    pub until: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ReportsFilter {
    #[serde(default = "default_page")]
    pub page: u64,
    #[serde(default = "default_shows")]
    pub shows: u16,
    #[serde(default)]
    pub status: Option<String>,
    #[serde(default)]
    pub charge_id: Option<String>,
    #[serde(default)]
    pub patient_id: Option<String>,
    #[serde(default)]
    pub from: Option<String>,
    #[serde(default)]
    pub until: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GrantsFilter {
    #[serde(default = "default_page")]
    pub page: u64,
    #[serde(default = "default_shows")]
    pub shows: u16,
    #[serde(default)]
    pub patient_id: Option<String>,
    #[serde(default)]
    pub charge_id: Option<String>,
    #[serde(default)]
    pub status: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RatesFilter {
    #[serde(default = "default_page")]
    pub page: u64,
    #[serde(default = "default_shows")]
    pub shows: u16,
    #[serde(default)]
    pub from: Option<String>,
    #[serde(default)]
    pub until: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MetricsFilter {
    #[serde(default)]
    pub from: Option<String>,
    #[serde(default)]
    pub until: Option<String>,
    #[serde(default)]
    pub professional_id: Option<String>,
    #[serde(default)]
    pub service_id: Option<String>,
    #[serde(default)]
    pub patient_id: Option<String>,
    #[serde(default)]
    pub currency: Option<String>,
}

fn default_page() -> u64 {
    1
}

fn default_shows() -> u16 {
    50
}

#[tauri::command]
pub fn billing_get_access(connection: State<Mutex<Connection>>) -> Result<BillingAccessView> {
    with_repo(&connection, |_, access| Ok(application::get_access(access)))
}

#[tauri::command]
pub fn billing_list_local_charges(
    connection: State<Mutex<Connection>>,
    request: Option<PatientOptionalRequest>,
) -> Result<Vec<ChargeView>> {
    with_repo(&connection, |repo, access| {
        application::require_read(access)?;
        let patient_id = optional_uuid(
            request.as_ref().and_then(|r| r.patient_id.as_deref()),
            "Paciente",
        )?;
        repo.list_accepted_charges(&access.context, patient_id.as_deref())
    })
}

#[tauri::command]
pub fn billing_list_local_drafts(
    connection: State<Mutex<Connection>>,
    request: Option<PatientOptionalRequest>,
) -> Result<Vec<LocalChargeDraftView>> {
    with_repo(&connection, |repo, access| {
        application::require_read_or_charges(access)?;
        let patient_id = optional_uuid(
            request.as_ref().and_then(|r| r.patient_id.as_deref()),
            "Paciente",
        )?;
        repo.list_local_drafts(&access.context, patient_id.as_deref())
    })
}

#[tauri::command]
pub fn billing_discard_local_draft(
    connection: State<Mutex<Connection>>,
    request: ChargeIdRequest,
) -> Result<bool> {
    with_repo(&connection, |repo, access| {
        application::require_charges(access)?;
        let charge_id = validate_uuid(&request.charge_id, "Cargo")?;
        repo.discard_local_draft(&access.context, &charge_id)
    })
}

#[tauri::command]
pub fn billing_get_local_charge(
    connection: State<Mutex<Connection>>,
    request: ChargeIdRequest,
) -> Result<Option<ChargeView>> {
    with_repo(&connection, |repo, access| {
        application::require_read(access)?;
        let charge_id = validate_uuid(&request.charge_id, "Cargo")?;
        repo.get_local_charge(&access.context, &charge_id)
    })
}

#[tauri::command]
pub fn billing_list_local_payments(
    connection: State<Mutex<Connection>>,
    request: Option<ChargeOptionalRequest>,
) -> Result<Vec<LocalPaymentView>> {
    with_repo(&connection, |repo, access| {
        application::require_read(access)?;
        let charge_id = optional_uuid(
            request.as_ref().and_then(|r| r.charge_id.as_deref()),
            "Cargo",
        )?;
        repo.list_local_payments(&access.context, charge_id.as_deref())
    })
}

#[tauri::command]
pub fn billing_create_charge_draft(
    connection: State<Mutex<Connection>>,
    request: CreateChargeDraftInput,
) -> Result<LocalDraftSaved> {
    with_repo(&connection, |repo, access| {
        application::create_charge_draft(repo, access, request, &UuidV7Generator, &SystemClock)
    })
}

#[tauri::command]
pub fn billing_update_charge_draft(
    connection: State<Mutex<Connection>>,
    request: UpdateChargeDraftInput,
) -> Result<LocalDraftSaved> {
    with_repo(&connection, |repo, access| {
        application::update_charge_draft(repo, access, request, &UuidV7Generator, &SystemClock)
    })
}

#[tauri::command]
pub async fn billing_resolve_price(
    app: AppHandle,
    request: PriceResolutionRequest,
) -> Result<PriceResolutionView> {
    let session = app.state::<DesktopSession>();
    let _gate = session.gate.read().await;
    let (http, cred, access) = load_online(&app)?;
    application::require_read_or_charges(&access)?;
    OnlineBilling {
        http: &http,
        token: &cred.token,
        scope: &access.context,
    }
    .resolve_price(&request.service_id, &request.professional_id)
    .await
}

#[tauri::command]
pub async fn billing_list_remote_charges(
    app: AppHandle,
    request: Option<RemoteChargesFilter>,
) -> Result<BillingPage<ChargeView>> {
    let session = app.state::<DesktopSession>();
    let _gate = session.gate.read().await;
    let (http, cred, access) = load_online(&app)?;
    application::require_read(&access)?;
    let filter = request.unwrap_or(RemoteChargesFilter {
        page: 1,
        shows: 50,
        patient_id: None,
        appointment_id: None,
        status: None,
        currency: None,
        from: None,
        until: None,
    });
    OnlineBilling {
        http: &http,
        token: &cred.token,
        scope: &access.context,
    }
    .list_charges(
        filter.page,
        filter.shows,
        filter.patient_id.as_deref(),
        filter.appointment_id.as_deref(),
        filter.status.as_deref(),
        filter.currency.as_deref(),
        filter.from.as_deref(),
        filter.until.as_deref(),
    )
    .await
}

#[tauri::command]
pub async fn billing_get_remote_charge(
    app: AppHandle,
    request: ChargeIdRequest,
) -> Result<ChargeDetailView> {
    let session = app.state::<DesktopSession>();
    let _gate = session.gate.read().await;
    let (http, cred, access) = load_online(&app)?;
    application::require_read_or_review(&access)?;
    OnlineBilling {
        http: &http,
        token: &cred.token,
        scope: &access.context,
    }
    .get_charge(&request.charge_id)
    .await
}

#[tauri::command]
pub async fn billing_issue_charge(
    app: AppHandle,
    request: ChargeActionRequest,
) -> Result<ChargeMutationResult> {
    let charge_id = validate_uuid(&request.charge_id, "Cargo")?;
    let (result, scope, can_read) = {
        let session = app.state::<DesktopSession>();
        let _gate = session.gate.read().await;
        let (http, cred, access) = load_online(&app)?;
        application::require_charges(&access)?;
        let op_id = parse_or_new_op_id(request.operation_id.as_deref())?;
        let res = OnlineBilling {
            http: &http,
            token: &cred.token,
            scope: &access.context,
        }
        .send_charge_op(
            "IssuePatientCharge",
            &charge_id,
            request.expected_version,
            json!({}),
            op_id,
        )
        .await?;
        let can_read = access.can_read_billing();
        (res, access.context, can_read)
    };
    if result.status == "accepted" {
        if let Ok(mut guard) = lock_db(&app.state::<Mutex<Connection>>()) {
            let mut repo = SqliteBillingRepository {
                connection: &mut guard,
            };
            let _ = repo.retire_accepted_local_draft(&scope, &charge_id);
        }
        if can_read {
            let _ = sync_now(app).await;
        }
    }
    Ok(result)
}

#[tauri::command]
pub async fn billing_sync_and_issue_charge(
    app: AppHandle,
    request: SyncAndIssueChargeRequest,
) -> Result<ChargeMutationResult> {
    let charge_id = validate_uuid(&request.charge_id, "Cargo")?;
    let (expected_scope, needs_sync) = {
        let database = app.state::<Mutex<Connection>>();
        let mut guard = lock_db(&database)?;
        let access = SqliteAccessStore
            .selected_access(&guard)
            .map_err(|e| BillingError::internal(e.message))?
            .ok_or_else(|| BillingError::authentication_required("Inicia sesión y elige una cuenta."))?;
        application::require_charges(&access)?;
        let repo = SqliteBillingRepository {
            connection: &mut guard,
        };
        let draft = repo
            .list_local_drafts(&access.context, None)?
            .into_iter()
            .find(|d| d.charge_id == charge_id);
        let sync_needed = match draft.as_ref() {
            Some(d) => d.sync_status != "accepted" || d.accepted_version.filter(|v| *v >= 1).is_none(),
            None => request.expected_version.filter(|v| *v >= 1).is_none(),
        };
        (access.context, sync_needed)
    };

    let mut sync_incomplete = false;
    if needs_sync {
        let cycle = sync_now(app.clone()).await.map_err(|_| {
            BillingError::service_unavailable(
                "No se pudo sincronizar el borrador. Verifica tu conexión; el borrador sigue guardado localmente.",
            )
        })?;
        if cycle.outcome == crate::components::sync::coordinator::CycleOutcome::AccessDenied {
            return Err(BillingError::permission_denied(
                "Tu acceso fue revocado o actualizado. Inicia sesión de nuevo.",
            ));
        }
        sync_incomplete = cycle.outcome != crate::components::sync::coordinator::CycleOutcome::Complete;
    }

    let (result, scope, can_read) = {
        let session = app.state::<DesktopSession>();
        let _gate = session.gate.read().await;
        let (http, cred, access) = load_online(&app)?;
        if access.context.account_id != expected_scope.account_id
            || access.context.user_id != expected_scope.user_id
            || access.context.device_id != expected_scope.device_id
        {
            return Err(BillingError::permission_denied(
                "La cuenta activa cambió durante la sincronización. Vuelve a intentarlo en la cuenta correcta.",
            ));
        }
        application::require_charges(&access)?;
        let (draft, synced_draft_version) = {
            let database = app.state::<Mutex<Connection>>();
            let mut guard = lock_db(&database)?;
            let repo = SqliteBillingRepository {
                connection: &mut guard,
            };
            let found_draft = repo
                .list_local_drafts(&access.context, None)?
                .into_iter()
                .find(|d| d.charge_id == charge_id);
            let mut synced_ver = None;
            if found_draft.is_none()
                && request.expected_version.is_none()
                && let Some(local_charge) = repo.get_local_charge(&access.context, &charge_id)?
            {
                if matches!(local_charge.status.as_str(), "issued" | "cancelled") {
                    return Err(BillingError::new(
                        "CHARGE_NOT_DRAFT",
                        "El cargo ya fue emitido o cancelado.",
                    ));
                }
                if local_charge.status == "draft" {
                    synced_ver = Some(local_charge.version);
                }
            }
            (found_draft, synced_ver)
        };
        if draft.is_none()
            && request.expected_version.is_none()
            && synced_draft_version.is_none()
            && sync_incomplete
        {
            return Err(BillingError::service_unavailable(
                "No se pudo completar la sincronización para confirmar la versión del cargo. Verifica tu conexión.",
            ));
        }
        let expected_version = application::resolve_sync_and_issue_version(
            draft.as_ref(),
            request.expected_version.or(synced_draft_version),
        )?;
        let op_id = parse_or_new_op_id(request.operation_id.as_deref())?;
        let res = OnlineBilling {
            http: &http,
            token: &cred.token,
            scope: &access.context,
        }
        .send_charge_op(
            "IssuePatientCharge",
            &charge_id,
            expected_version,
            json!({}),
            op_id,
        )
        .await?;
        let can_read = access.can_read_billing();
        (res, access.context, can_read)
    };
    if result.status == "accepted" {
        if let Ok(mut guard) = lock_db(&app.state::<Mutex<Connection>>()) {
            let mut repo = SqliteBillingRepository {
                connection: &mut guard,
            };
            let _ = repo.retire_accepted_local_draft(&scope, &charge_id);
        }
        if can_read {
            let _ = sync_now(app).await;
        }
    }
    Ok(result)
}

#[tauri::command]
pub async fn billing_create_and_issue_charge(
    app: AppHandle,
    request: CreateAndIssueChargeRequest,
) -> Result<ChargeMutationResult> {
    let charge_id = match request.charge_id.as_deref().map(str::trim).filter(|v| !v.is_empty()) {
        Some(value) => validate_uuid(value, "Cargo")?,
        None => UuidV7Generator.new_id().to_string(),
    };
    let draft_input = CreateChargeDraftInput {
        patient_id: request.patient_id,
        appointment_id: request.appointment_id,
        encounter_id: request.encounter_id,
        service_id: request.service_id,
        description: request.description,
        amount: request.amount,
        currency: request.currency,
        adjust_reason: request.adjust_reason,
    };
    let validated = application::validate_create_charge(&draft_input)?;
    let (result, can_read) = {
        let session = app.state::<DesktopSession>();
        let _gate = session.gate.read().await;
        let (http, cred, access) = load_online(&app)?;
        application::require_charges(&access)?;
        let op_id = parse_or_new_op_id(request.operation_id.as_deref())?;
        let res = OnlineBilling {
            http: &http,
            token: &cred.token,
            scope: &access.context,
        }
        .create_and_issue_charge(&charge_id, validated.payload, op_id)
        .await?;
        (res, access.can_read_billing())
    };
    if result.status == "accepted" && can_read {
        let _ = sync_now(app).await;
    }
    Ok(result)
}

#[tauri::command]
pub async fn billing_cancel_charge(
    app: AppHandle,
    request: ChargeActionRequest,
) -> Result<ChargeMutationResult> {
    let charge_id = validate_uuid(&request.charge_id, "Cargo")?;
    let (result, scope, can_read) = {
        let session = app.state::<DesktopSession>();
        let _gate = session.gate.read().await;
        let (http, cred, access) = load_online(&app)?;
        application::require_charges(&access)?;
        let reason = request
            .reason
            .as_deref()
            .map(str::trim)
            .filter(|v| !v.is_empty())
            .ok_or_else(|| BillingError::validation("Indica el motivo de cancelación del cargo."))?;
        let op_id = parse_or_new_op_id(request.operation_id.as_deref())?;
        let res = OnlineBilling {
            http: &http,
            token: &cred.token,
            scope: &access.context,
        }
        .send_charge_op(
            "CancelPatientCharge",
            &charge_id,
            request.expected_version,
            json!({ "reason": reason }),
            op_id,
        )
        .await?;
        let can_read = access.can_read_billing();
        (res, access.context, can_read)
    };
    if result.status == "accepted" {
        if let Ok(mut guard) = lock_db(&app.state::<Mutex<Connection>>()) {
            let mut repo = SqliteBillingRepository {
                connection: &mut guard,
            };
            let _ = repo.retire_accepted_local_draft(&scope, &charge_id);
        }
        if can_read {
            let _ = sync_now(app).await;
        }
    }
    Ok(result)
}

#[tauri::command]
pub async fn billing_list_remote_payments(
    app: AppHandle,
    request: Option<RemotePaymentsFilter>,
) -> Result<BillingPage<PaymentView>> {
    let session = app.state::<DesktopSession>();
    let _gate = session.gate.read().await;
    let (http, cred, access) = load_online(&app)?;
    application::require_read_or_review(&access)?;
    let filter = request.unwrap_or(RemotePaymentsFilter {
        page: 1,
        shows: 50,
        charge_id: None,
        patient_id: None,
        status: None,
        origin: None,
        from: None,
        until: None,
    });
    OnlineBilling {
        http: &http,
        token: &cred.token,
        scope: &access.context,
    }
    .list_payments(
        filter.page,
        filter.shows,
        filter.charge_id.as_deref(),
        filter.patient_id.as_deref(),
        filter.status.as_deref(),
        filter.origin.as_deref(),
        filter.from.as_deref(),
        filter.until.as_deref(),
    )
    .await
}

#[tauri::command]
pub async fn billing_register_direct_payment(
    app: AppHandle,
    request: DirectPaymentInput,
) -> Result<PaymentView> {
    let value = {
        let session = app.state::<DesktopSession>();
        let _gate = session.gate.read().await;
        let (http, cred, access) = load_online(&app)?;
        application::require_review(&access)?;
        let payment = OnlineBilling {
            http: &http,
            token: &cred.token,
            scope: &access.context,
        }
        .register_direct_payment(&request, &new_op_id()?)
        .await?;
        persist_confirmed_payment_locally(&app, &access, &payment);
        payment
    };
    Ok(value)
}

#[tauri::command]
pub async fn billing_annul_payment(
    app: AppHandle,
    request: AnnulPaymentInput,
) -> Result<PaymentView> {
    let value = {
        let session = app.state::<DesktopSession>();
        let _gate = session.gate.read().await;
        let (http, cred, access) = load_online(&app)?;
        application::require_review(&access)?;
        let payment = OnlineBilling {
            http: &http,
            token: &cred.token,
            scope: &access.context,
        }
        .annul_payment(&request, &new_op_id()?)
        .await?;
        persist_confirmed_payment_locally(&app, &access, &payment);
        payment
    };
    Ok(value)
}

#[tauri::command]
pub async fn billing_download_payment_receipt(
    app: AppHandle,
    request: PaymentIdRequest,
) -> Result<BinaryContent> {
    let session = app.state::<DesktopSession>();
    let _gate = session.gate.read().await;
    let (http, cred, access) = load_online(&app)?;
    application::require_read_or_review(&access)?;
    OnlineBilling {
        http: &http,
        token: &cred.token,
        scope: &access.context,
    }
    .download_receipt(&request.payment_id)
    .await
}

#[tauri::command]
pub async fn billing_list_reports(
    app: AppHandle,
    request: Option<ReportsFilter>,
) -> Result<BillingPage<ReviewItemView>> {
    let session = app.state::<DesktopSession>();
    let _gate = session.gate.read().await;
    let (http, cred, access) = load_online(&app)?;
    application::require_read_or_review(&access)?;
    let filter = request.unwrap_or(ReportsFilter {
        page: 1,
        shows: 50,
        status: Some("pending".to_owned()),
        charge_id: None,
        patient_id: None,
        from: None,
        until: None,
    });
    OnlineBilling {
        http: &http,
        token: &cred.token,
        scope: &access.context,
    }
    .list_reports(
        filter.page,
        filter.shows,
        filter.status.as_deref(),
        filter.charge_id.as_deref(),
        filter.patient_id.as_deref(),
        filter.from.as_deref(),
        filter.until.as_deref(),
    )
    .await
}

#[tauri::command]
pub async fn billing_get_report(
    app: AppHandle,
    request: ReportIdRequest,
) -> Result<ReviewDetailView> {
    let session = app.state::<DesktopSession>();
    let _gate = session.gate.read().await;
    let (http, cred, access) = load_online(&app)?;
    application::require_read_or_review(&access)?;
    OnlineBilling {
        http: &http,
        token: &cred.token,
        scope: &access.context,
    }
    .get_report(&request.report_id)
    .await
}

#[tauri::command]
pub async fn billing_download_report_evidence(
    app: AppHandle,
    request: ReportIdRequest,
) -> Result<BinaryContent> {
    let session = app.state::<DesktopSession>();
    let _gate = session.gate.read().await;
    let (http, cred, access) = load_online(&app)?;
    application::require_read_or_review(&access)?;
    OnlineBilling {
        http: &http,
        token: &cred.token,
        scope: &access.context,
    }
    .download_evidence(&request.report_id)
    .await
}

#[tauri::command]
pub async fn billing_approve_report(
    app: AppHandle,
    request: ApproveReportInput,
) -> Result<ApprovalResultView> {
    let value = {
        let session = app.state::<DesktopSession>();
        let _gate = session.gate.read().await;
        let (http, cred, access) = load_online(&app)?;
        application::require_review(&access)?;
        let approval = OnlineBilling {
            http: &http,
            token: &cred.token,
            scope: &access.context,
        }
        .approve_report(&request, &new_op_id()?)
        .await?;
        persist_confirmed_approval_locally(&app, &access, &approval);
        approval
    };
    Ok(value)
}

#[tauri::command]
pub async fn billing_reject_report(
    app: AppHandle,
    request: RejectReportInput,
) -> Result<ReviewItemView> {
    let session = app.state::<DesktopSession>();
    let _gate = session.gate.read().await;
    let (http, cred, access) = load_online(&app)?;
    application::require_review(&access)?;
    OnlineBilling {
        http: &http,
        token: &cred.token,
        scope: &access.context,
    }
    .reject_report(&request, &new_op_id()?)
    .await
}

#[tauri::command]
pub async fn billing_issue_grant(
    app: AppHandle,
    request: IssueGrantInput,
) -> Result<GrantIssuedView> {
    let session = app.state::<DesktopSession>();
    let _gate = session.gate.read().await;
    let (http, cred, access) = load_online(&app)?;
    application::require_review(&access)?;
    OnlineBilling {
        http: &http,
        token: &cred.token,
        scope: &access.context,
    }
    .issue_grant(&request, &new_op_id()?)
    .await
}

#[tauri::command]
pub async fn billing_list_grants(
    app: AppHandle,
    request: Option<GrantsFilter>,
) -> Result<BillingPage<GrantView>> {
    let session = app.state::<DesktopSession>();
    let _gate = session.gate.read().await;
    let (http, cred, access) = load_online(&app)?;
    application::require_read_or_review(&access)?;
    let filter = request.unwrap_or(GrantsFilter {
        page: 1,
        shows: 50,
        patient_id: None,
        charge_id: None,
        status: None,
    });
    OnlineBilling {
        http: &http,
        token: &cred.token,
        scope: &access.context,
    }
    .list_grants(
        filter.page,
        filter.shows,
        filter.patient_id.as_deref(),
        filter.charge_id.as_deref(),
        filter.status.as_deref(),
    )
    .await
}

#[tauri::command]
pub async fn billing_revoke_grant(
    app: AppHandle,
    request: GrantIdRequest,
) -> Result<GrantView> {
    let session = app.state::<DesktopSession>();
    let _gate = session.gate.read().await;
    let (http, cred, access) = load_online(&app)?;
    application::require_review(&access)?;
    OnlineBilling {
        http: &http,
        token: &cred.token,
        scope: &access.context,
    }
    .revoke_grant(&request.grant_id)
    .await
}

#[tauri::command]
pub async fn billing_list_exchange_rates(
    app: AppHandle,
    request: Option<RatesFilter>,
) -> Result<BillingPage<BillingRateView>> {
    let session = app.state::<DesktopSession>();
    let _gate = session.gate.read().await;
    let (http, cred, access) = load_online(&app)?;
    application::require_read_or_review(&access)?;
    let filter = request.unwrap_or(RatesFilter {
        page: 1,
        shows: 50,
        from: None,
        until: None,
    });
    OnlineBilling {
        http: &http,
        token: &cred.token,
        scope: &access.context,
    }
    .list_exchange_rates(
        filter.page,
        filter.shows,
        filter.from.as_deref(),
        filter.until.as_deref(),
    )
    .await
}

#[tauri::command]
pub async fn billing_register_exchange_rate(
    app: AppHandle,
    request: RegisterRateInput,
) -> Result<BillingRateView> {
    let session = app.state::<DesktopSession>();
    let _gate = session.gate.read().await;
    let (http, cred, access) = load_online(&app)?;
    application::require_review(&access)?;
    OnlineBilling {
        http: &http,
        token: &cred.token,
        scope: &access.context,
    }
    .register_exchange_rate(&request, &new_op_id()?)
    .await
}

#[tauri::command]
pub async fn billing_get_metrics(
    app: AppHandle,
    request: Option<MetricsFilter>,
) -> Result<BillingMetricsView> {
    let session = app.state::<DesktopSession>();
    let _gate = session.gate.read().await;
    let (http, cred, access) = load_online(&app)?;
    application::require_read(&access)?;
    let filter = request.unwrap_or(MetricsFilter {
        from: None,
        until: None,
        professional_id: None,
        service_id: None,
        patient_id: None,
        currency: None,
    });
    OnlineBilling {
        http: &http,
        token: &cred.token,
        scope: &access.context,
    }
    .get_metrics(
        filter.from.as_deref(),
        filter.until.as_deref(),
        filter.professional_id.as_deref(),
        filter.service_id.as_deref(),
        filter.patient_id.as_deref(),
        filter.currency.as_deref(),
    )
    .await
}
