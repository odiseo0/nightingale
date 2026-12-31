//! Tauri IPC commands (`ai_*`) for hybrid AI (`T27`–`T30`).
//! Enforces `DesktopSession.gate` consistency against account switches, active account,
//! owner-only top-up rules (`AI-O07` without per-role quotas), all 12 `ClinicalPermissions`,
//! `D52` confidentiality exclusion, and `D62` closed-encounter lock.

use super::acp_client::{detect_acp_adapters, test_acp_adapter};
use super::byok_local::{ByokSecret, ByokSecretStore, LocalLlmAdapter, NativeByokSecretStore};
use super::config::{PersistedAiConfig, load_persisted_config, save_persisted_config};
use super::domain::{
    AcpAdapterId, AcpAdapterStatus, AcpHandshakeResult, AiBriefingSummary, AiCommandIntent,
    AiCreditProviderPreference, AiDraftBundle, AiError, AiPrivacyReport, AiProviderKind,
    AiRequest, AiStatusView, AiTaskKind, ByokProviderId, OllamaModelInfo, privacy_badge_for,
};
use super::manager::{
    AiManager, app_ai_dir, app_ai_sandbox_root, build_briefing_prompt_messages,
    build_command_prompt_messages, build_draft_prompt_messages, build_status_view,
    execute_provider_completion, parse_briefing_outcome, parse_command_outcome,
    parse_draft_outcome,
};
use super::mcp_server::{McpToolRegistry, build_patient_context_bundle};
use super::openrouter_credits::{
    AiCreditLedgerEntryView, AiCreditTopupEvidenceView, AiCreditTopupReportView,
    AiCreditsBalanceView, AiCreditsBinaryContent, AiCreditsPage, AiCreditsQuoteView,
    OnlineAiCredits, SubmitTopupReportParams,
};
use super::pseudonymizer::{PatientIdentityHints, Pseudonymizer};
use crate::components::devices::activation::DeviceCredential;
use crate::components::identity::{
    desktop::{DesktopSession, credential},
    domain::{AccessRole, AccessStatus, AccountAccess, ClinicalLevel, ClinicalSection},
    repository::SqliteAccessStore,
};
use crate::platform::{config::APIConfig, http::APITransport};
use crate::shared_kernel::{
    IdGenerator, UuidV7Generator,
    id::{OperationContext, OperationId},
};
use rusqlite::Connection;
use serde::Deserialize;
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Manager, State};

const ALL_CLINICAL_SECTIONS: [ClinicalSection; 12] = [
    ClinicalSection::ClinicalProfile,
    ClinicalSection::Conditions,
    ClinicalSection::Allergies,
    ClinicalSection::Encounters,
    ClinicalSection::Notes,
    ClinicalSection::Measurements,
    ClinicalSection::Immunizations,
    ClinicalSection::Antecedents,
    ClinicalSection::CarePlans,
    ClinicalSection::DeclaredMedications,
    ClinicalSection::DiagnosticReports,
    ClinicalSection::SpecialtyTemplates,
];

fn load_active_access(app: &AppHandle) -> Result<AccountAccess, AiError> {
    let db = app.state::<Mutex<Connection>>();
    let conn = db
        .lock()
        .map_err(|_| AiError::internal("Estado local no disponible."))?;
    let access = SqliteAccessStore
        .selected_access(&conn)
        .map_err(|_| AiError::internal("No se pudo verificar la sesión activa."))?
        .ok_or_else(|| AiError::permission_denied("Inicia sesión con una cuenta activa."))?;
    if access.status != AccessStatus::Active {
        return Err(AiError::permission_denied(
            "La cuenta activa no tiene acceso habilitado en este equipo.",
        ));
    }
    Ok(access)
}

fn load_online_context(
    app: &AppHandle,
    large_transfer: bool,
    require_owner: bool,
) -> Result<(APITransport, DeviceCredential, AccountAccess), AiError> {
    let access = load_active_access(app)?;
    if require_owner && access.role != AccessRole::Owner {
        return Err(AiError::permission_denied(
            "Solo la persona propietaria de la cuenta puede gestionar recargas de Créditos IA.",
        ));
    }
    let config = APIConfig::from_environment()
        .map_err(|_| AiError::unavailable("Configura la conexión con Nightingale API."))?;
    let db = app.state::<Mutex<Connection>>();
    let cred = credential(&config, &db).map_err(|_| {
        AiError::permission_denied("Inicia sesión con un dispositivo autorizado.")
    })?;
    if cred.user_id != access.context.user_id {
        return Err(AiError::permission_denied(
            "La credencial del dispositivo no coincide con la sesión activa.",
        ));
    }
    let http = if large_transfer {
        APITransport::for_large_transfer(config)
    } else {
        APITransport::new(config)
    }
    .map_err(|_| AiError::unavailable("No se pudo inicializar el transporte HTTPS."))?;
    Ok((http, cred, access))
}

type OnlineSnapshot = (APIConfig, DeviceCredential, OperationContext);

/// Loads `AccountAccess` and optional matching `DeviceCredential` under the same `DesktopSession.gate`
/// read guard so an in-flight account switch can never pair Account A data with Account B token.
fn load_access_and_online_snapshot(
    app: &AppHandle,
) -> Result<(AccountAccess, Option<OnlineSnapshot>), AiError> {
    let access = load_active_access(app)?;
    let online = APIConfig::from_environment().ok().and_then(|config| {
        let db = app.state::<Mutex<Connection>>();
        let cred = credential(&config, &db).ok()?;
        if cred.user_id != access.context.user_id {
            return None;
        }
        Some((config, cred, access.context.clone()))
    });
    Ok((access, online))
}

fn parse_or_new_op_id(raw: Option<&str>) -> Result<OperationId, AiError> {
    match raw.map(str::trim).filter(|s| !s.is_empty()) {
        Some(value) => OperationId::try_from(value.to_owned())
            .map_err(|_| AiError::validation("Identificador de operación inválido.")),
        None => OperationId::try_from(UuidV7Generator.new_id().to_string())
            .map_err(|_| AiError::internal("No se pudo generar operationId.")),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SaveAiConfigRequest {
    pub provider_kind: AiProviderKind,
    pub credits_provider: AiCreditProviderPreference,
    pub acp_adapter: AcpAdapterId,
    #[serde(default)]
    pub acp_custom_path: Option<String>,
    pub acp_privacy_consent_accepted: bool,
    pub byok_provider: ByokProviderId,
    pub byok_model: String,
    pub ollama_endpoint: String,
    pub ollama_model: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SetByokKeyRequest {
    pub provider: ByokProviderId,
    #[serde(default)]
    pub api_key: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DetectAcpRequest {
    #[serde(default)]
    pub adapter_id: Option<AcpAdapterId>,
    #[serde(default)]
    pub custom_path: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TestAcpRequest {
    pub adapter_id: AcpAdapterId,
    #[serde(default)]
    pub custom_path: Option<String>,
    #[serde(default)]
    pub privacy_consent_accepted: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ListOllamaModelsRequest {
    pub endpoint: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ListLedgerRequest {
    #[serde(default = "default_page")]
    pub page: u64,
    #[serde(default = "default_shows")]
    pub shows: u16,
    #[serde(default)]
    pub entry_kind: Option<String>,
    #[serde(default)]
    pub status: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct QuoteCreditsRequest {
    pub credit_usd: String,
    pub currency: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SubmitTopupReportRequest {
    #[serde(default)]
    pub operation_id: Option<String>,
    pub credit_usd: String,
    pub payment_currency: String,
    pub declared_paid_on: String,
    pub declared_amount: String,
    pub declared_method: String,
    #[serde(default)]
    pub declared_reference_last4: Option<String>,
    #[serde(default)]
    pub declared_note: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ListTopupReportsRequest {
    #[serde(default = "default_page")]
    pub page: u64,
    #[serde(default = "default_shows")]
    pub shows: u16,
    #[serde(default)]
    pub status: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UploadTopupEvidenceRequest {
    pub report_id: String,
    pub file_name: String,
    pub bytes: Vec<u8>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ReportIdRequest {
    pub report_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GenerateDraftRequest {
    pub patient_id: String,
    #[serde(default)]
    pub encounter_id: Option<String>,
    pub clinician_input: String,
    #[serde(default)]
    pub task_kind: Option<AiTaskKind>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GenerateBriefingRequest {
    pub patient_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct InterpretCommandRequest {
    pub query: String,
    pub today_civil: String,
}

fn default_page() -> u64 {
    1
}

fn default_shows() -> u16 {
    25
}

#[tauri::command]
pub fn ai_get_status(app: AppHandle) -> Result<AiStatusView, AiError> {
    let access = load_active_access(&app)?;
    let ai_dir = app_ai_dir(&app)?;
    build_status_view(&ai_dir, access.context.account_id.as_str())
}

#[tauri::command]
pub fn ai_save_config(app: AppHandle, request: SaveAiConfigRequest) -> Result<AiStatusView, AiError> {
    let access = load_active_access(&app)?;
    if request.provider_kind == AiProviderKind::Acp && !request.acp_privacy_consent_accepted {
        return Err(AiError::validation(
            "Debes confirmar el aviso de privacidad y aislamiento ACP antes de activar este modo.",
        ));
    }
    if request.provider_kind == AiProviderKind::Ollama {
        super::byok_local::validate_ollama_loopback_url(&request.ollama_endpoint)?;
    }

    let persisted = PersistedAiConfig {
        provider_kind: request.provider_kind,
        credits_provider: request.credits_provider,
        acp_adapter: request.acp_adapter,
        acp_custom_path: request
            .acp_custom_path
            .map(|s| s.trim().to_owned())
            .filter(|s| !s.is_empty()),
        acp_privacy_consent_accepted: request.acp_privacy_consent_accepted,
        byok_provider: request.byok_provider,
        byok_model: request.byok_model.trim().to_owned(),
        ollama_endpoint: request.ollama_endpoint.trim().to_owned(),
        ollama_model: request.ollama_model.trim().to_owned(),
    };

    let ai_dir = app_ai_dir(&app)?;
    save_persisted_config(&ai_dir, access.context.account_id.as_str(), &persisted)?;
    build_status_view(&ai_dir, access.context.account_id.as_str())
}

#[tauri::command]
pub fn ai_set_byok_key(app: AppHandle, request: SetByokKeyRequest) -> Result<AiStatusView, AiError> {
    let access = load_active_access(&app)?;
    let store = NativeByokSecretStore;
    match request.api_key.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(raw) => {
            let secret = ByokSecret::new(raw.to_owned())?;
            store.write(access.context.account_id.as_str(), request.provider, &secret)?;
        }
        None => {
            store.delete(access.context.account_id.as_str(), request.provider)?;
        }
    }
    let ai_dir = app_ai_dir(&app)?;
    build_status_view(&ai_dir, access.context.account_id.as_str())
}

#[tauri::command]
pub fn ai_detect_acp_adapters(
    app: AppHandle,
    request: Option<DetectAcpRequest>,
) -> Result<Vec<AcpAdapterStatus>, AiError> {
    let access = load_active_access(&app)?;
    let ai_dir = app_ai_dir(&app)?;
    let persisted = load_persisted_config(&ai_dir, access.context.account_id.as_str())?;
    let req = request.unwrap_or(DetectAcpRequest {
        adapter_id: None,
        custom_path: None,
    });
    let adapter_id = req.adapter_id.unwrap_or(persisted.acp_adapter);
    let custom_path = req.custom_path.or(persisted.acp_custom_path);
    Ok(detect_acp_adapters(adapter_id, custom_path.as_deref()))
}

#[tauri::command]
pub async fn ai_test_acp_adapter(
    app: AppHandle,
    request: TestAcpRequest,
) -> Result<AcpHandshakeResult, AiError> {
    let (consent, sandbox_root) = {
        let session = app.state::<DesktopSession>();
        let _gate = session.gate.read().await;
        let access = load_active_access(&app)?;
        let ai_dir = app_ai_dir(&app)?;
        let persisted = load_persisted_config(&ai_dir, access.context.account_id.as_str())?;
        let consent = request.privacy_consent_accepted || persisted.acp_privacy_consent_accepted;
        let sandbox_root = app_ai_sandbox_root(&app)?;
        (consent, sandbox_root)
    };
    tokio::task::spawn_blocking(move || {
        test_acp_adapter(
            &sandbox_root,
            request.adapter_id,
            request.custom_path.as_deref(),
            consent,
        )
    })
    .await
    .map_err(|_| AiError::internal("No se pudo ejecutar la verificación ACP."))?
}

#[tauri::command]
pub async fn ai_list_ollama_models(
    app: AppHandle,
    request: ListOllamaModelsRequest,
) -> Result<Vec<OllamaModelInfo>, AiError> {
    {
        let session = app.state::<DesktopSession>();
        let _gate = session.gate.read().await;
        let _access = load_active_access(&app)?;
    }
    LocalLlmAdapter::list_models(&request.endpoint).await
}

#[tauri::command]
pub async fn ai_credits_get_balance(app: AppHandle) -> Result<AiCreditsBalanceView, AiError> {
    let (http, cred, access) = {
        let session = app.state::<DesktopSession>();
        let _gate = session.gate.read().await;
        load_online_context(&app, false, false)?
    };
    OnlineAiCredits {
        http: &http,
        token: &cred.token,
        scope: &access.context,
    }
    .get_balance()
    .await
}

#[tauri::command]
pub async fn ai_credits_list_ledger(
    app: AppHandle,
    request: Option<ListLedgerRequest>,
) -> Result<AiCreditsPage<AiCreditLedgerEntryView>, AiError> {
    let (http, cred, access) = {
        let session = app.state::<DesktopSession>();
        let _gate = session.gate.read().await;
        load_online_context(&app, false, false)?
    };
    let filter = request.unwrap_or(ListLedgerRequest {
        page: 1,
        shows: 25,
        entry_kind: None,
        status: None,
    });
    OnlineAiCredits {
        http: &http,
        token: &cred.token,
        scope: &access.context,
    }
    .list_ledger(
        filter.page,
        filter.shows,
        filter.entry_kind.as_deref(),
        filter.status.as_deref(),
    )
    .await
}

#[tauri::command]
pub async fn ai_credits_get_quote(
    app: AppHandle,
    request: QuoteCreditsRequest,
) -> Result<AiCreditsQuoteView, AiError> {
    let (http, cred, access) = {
        let session = app.state::<DesktopSession>();
        let _gate = session.gate.read().await;
        load_online_context(&app, false, true)?
    };
    OnlineAiCredits {
        http: &http,
        token: &cred.token,
        scope: &access.context,
    }
    .get_quote(&request.credit_usd, &request.currency)
    .await
}

#[tauri::command]
pub async fn ai_credits_submit_topup_report(
    app: AppHandle,
    request: SubmitTopupReportRequest,
) -> Result<AiCreditTopupReportView, AiError> {
    let (http, cred, access, op_id) = {
        let session = app.state::<DesktopSession>();
        let _gate = session.gate.read().await;
        let (http, cred, access) = load_online_context(&app, false, true)?;
        let op_id = parse_or_new_op_id(request.operation_id.as_deref())?;
        (http, cred, access, op_id)
    };
    OnlineAiCredits {
        http: &http,
        token: &cred.token,
        scope: &access.context,
    }
    .submit_topup_report(SubmitTopupReportParams {
        operation_id: &op_id,
        credit_usd: &request.credit_usd,
        payment_currency: &request.payment_currency,
        declared_paid_on: &request.declared_paid_on,
        declared_amount: &request.declared_amount,
        declared_method: &request.declared_method,
        declared_reference_last4: request.declared_reference_last4.as_deref(),
        declared_note: request.declared_note.as_deref(),
    })
    .await
}

#[tauri::command]
pub async fn ai_credits_list_topup_reports(
    app: AppHandle,
    request: Option<ListTopupReportsRequest>,
) -> Result<AiCreditsPage<AiCreditTopupReportView>, AiError> {
    let (http, cred, access) = {
        let session = app.state::<DesktopSession>();
        let _gate = session.gate.read().await;
        load_online_context(&app, false, true)?
    };
    let filter = request.unwrap_or(ListTopupReportsRequest {
        page: 1,
        shows: 25,
        status: None,
    });
    OnlineAiCredits {
        http: &http,
        token: &cred.token,
        scope: &access.context,
    }
    .list_topup_reports(filter.page, filter.shows, filter.status.as_deref())
    .await
}

#[tauri::command]
pub async fn ai_credits_upload_topup_evidence(
    app: AppHandle,
    request: UploadTopupEvidenceRequest,
) -> Result<AiCreditTopupEvidenceView, AiError> {
    let (http, cred, access) = {
        let session = app.state::<DesktopSession>();
        let _gate = session.gate.read().await;
        load_online_context(&app, true, true)?
    };
    OnlineAiCredits {
        http: &http,
        token: &cred.token,
        scope: &access.context,
    }
    .upload_topup_evidence(&request.report_id, &request.file_name, request.bytes)
    .await
}

#[tauri::command]
pub async fn ai_credits_download_topup_evidence(
    app: AppHandle,
    request: ReportIdRequest,
) -> Result<AiCreditsBinaryContent, AiError> {
    let (http, cred, access) = {
        let session = app.state::<DesktopSession>();
        let _gate = session.gate.read().await;
        load_online_context(&app, true, true)?
    };
    OnlineAiCredits {
        http: &http,
        token: &cred.token,
        scope: &access.context,
    }
    .download_topup_evidence(&request.report_id)
    .await
}

#[tauri::command]
pub async fn ai_generate_consultation_draft(
    app: AppHandle,
    manager: State<'_, AiManager>,
    request: GenerateDraftRequest,
) -> Result<AiDraftBundle, AiError> {
    let clean_input = request.clinician_input.trim();
    if clean_input.is_empty() {
        return Err(AiError::validation(
            "Escribe o dicta tus apuntes clínicos antes de estructurar con IA.",
        ));
    }

    let (online, sandbox_root, account_id, config, mut bundle, mut scrubber) = {
        let session = app.state::<DesktopSession>();
        let _gate = session.gate.read().await;
        let (access, online) = load_access_and_online_snapshot(&app)?;
        if access.clinical_level(ClinicalSection::Encounters) != ClinicalLevel::ReadWrite {
            return Err(AiError::permission_denied(
                "Necesitas permiso de escritura en atenciones para estructurar borradores clínicos.",
            ));
        }

        let ai_dir = app_ai_dir(&app)?;
        let sandbox_root = app_ai_sandbox_root(&app)?;
        let account_id = access.context.account_id.as_str().to_owned();
        let config = load_persisted_config(&ai_dir, &account_id)?;
        let (privacy_badge, _) = privacy_badge_for(config.provider_kind);

        let (bundle, scrubber) = {
            let db = app.state::<Mutex<Connection>>();
            let mut conn = db
                .lock()
                .map_err(|_| AiError::internal("Estado local no disponible."))?;
            build_patient_context_bundle(
                &mut conn,
                &access,
                request.patient_id.trim(),
                request.encounter_id.as_deref(),
                privacy_badge,
            )?
        };
        (online, sandbox_root, account_id, config, bundle, scrubber)
    };

    let scrubbed_input = scrubber.scrub_text(clean_input);
    bundle.privacy_report.redacted_spans = scrubber.redacted_spans;

    let messages = build_draft_prompt_messages(&bundle, &scrubbed_input);
    let task_kind = request.task_kind.unwrap_or_else(|| {
        if clean_input.chars().count() >= 1200 {
            AiTaskKind::Deep
        } else {
            AiTaskKind::Fast
        }
    });
    let ai_req = AiRequest {
        request_id: UuidV7Generator.new_id().to_string(),
        task_kind,
        messages,
        max_tokens: 2048,
        temperature: Some("0.1".to_owned()),
    };

    let registry = Arc::new(McpToolRegistry {
        context_bundle: Some(bundle.clone()),
        clinician_input: scrubbed_input.clone(),
        proposed_draft: Mutex::new(None),
        proposed_command: Mutex::new(None),
    });

    let outcome = execute_provider_completion(
        manager.inner(),
        &sandbox_root,
        &account_id,
        &config,
        online,
        ai_req,
        Arc::clone(&registry),
    )
    .await?;

    let acp_proposed = registry.proposed_draft.lock().ok().and_then(|g| g.clone());
    Ok(parse_draft_outcome(
        outcome,
        &bundle,
        &scrubbed_input,
        acp_proposed,
    ))
}

#[tauri::command]
pub async fn ai_generate_pre_visit_briefing(
    app: AppHandle,
    manager: State<'_, AiManager>,
    request: GenerateBriefingRequest,
) -> Result<AiBriefingSummary, AiError> {
    let (online, sandbox_root, account_id, config, bundle) = {
        let session = app.state::<DesktopSession>();
        let _gate = session.gate.read().await;
        let (access, online) = load_access_and_online_snapshot(&app)?;
        let has_clinical_read = ALL_CLINICAL_SECTIONS
            .iter()
            .any(|sec| access.clinical_level(*sec) != ClinicalLevel::None);
        if !has_clinical_read {
            return Err(AiError::permission_denied(
                "No tienes permisos de lectura clínica para generar el resumen pre-consulta.",
            ));
        }

        let ai_dir = app_ai_dir(&app)?;
        let sandbox_root = app_ai_sandbox_root(&app)?;
        let account_id = access.context.account_id.as_str().to_owned();
        let config = load_persisted_config(&ai_dir, &account_id)?;
        let (privacy_badge, _) = privacy_badge_for(config.provider_kind);

        let (bundle, _) = {
            let db = app.state::<Mutex<Connection>>();
            let mut conn = db
                .lock()
                .map_err(|_| AiError::internal("Estado local no disponible."))?;
            build_patient_context_bundle(
                &mut conn,
                &access,
                request.patient_id.trim(),
                None,
                privacy_badge,
            )?
        };
        (online, sandbox_root, account_id, config, bundle)
    };

    let messages = build_briefing_prompt_messages(&bundle);
    let ai_req = AiRequest {
        request_id: UuidV7Generator.new_id().to_string(),
        task_kind: AiTaskKind::Fast,
        messages,
        max_tokens: 768,
        temperature: Some("0.1".to_owned()),
    };

    let registry = Arc::new(McpToolRegistry {
        context_bundle: Some(bundle.clone()),
        clinician_input: String::new(),
        proposed_draft: Mutex::new(None),
        proposed_command: Mutex::new(None),
    });

    let outcome = execute_provider_completion(
        manager.inner(),
        &sandbox_root,
        &account_id,
        &config,
        online,
        ai_req,
        registry,
    )
    .await?;

    Ok(parse_briefing_outcome(outcome, bundle.privacy_report))
}

#[tauri::command]
pub async fn ai_interpret_command(
    app: AppHandle,
    manager: State<'_, AiManager>,
    request: InterpretCommandRequest,
) -> Result<AiCommandIntent, AiError> {
    let clean_query = request.query.trim();
    if clean_query.is_empty() {
        return Err(AiError::validation("Escribe o dicta una instrucción primero."));
    }

    let (online, sandbox_root, account_id, config, privacy_badge) = {
        let session = app.state::<DesktopSession>();
        let _gate = session.gate.read().await;
        let (access, online) = load_access_and_online_snapshot(&app)?;
        let ai_dir = app_ai_dir(&app)?;
        let sandbox_root = app_ai_sandbox_root(&app)?;
        let account_id = access.context.account_id.as_str().to_owned();
        let config = load_persisted_config(&ai_dir, &account_id)?;
        let (privacy_badge, _) = privacy_badge_for(config.provider_kind);
        (online, sandbox_root, account_id, config, privacy_badge)
    };

    let mut scrubber = Pseudonymizer::new(&PatientIdentityHints::default());
    let scrubbed_query = scrubber.scrub_text(clean_query);
    let privacy_report = AiPrivacyReport {
        privacy_badge,
        pseudonymized_fields: 0,
        redacted_spans: scrubber.redacted_spans,
        excluded_confidential_records: 0,
        best_effort_free_text_scrubbed: true,
    };

    let messages = build_command_prompt_messages(&scrubbed_query, request.today_civil.trim());
    let ai_req = AiRequest {
        request_id: UuidV7Generator.new_id().to_string(),
        task_kind: AiTaskKind::Fast,
        messages,
        max_tokens: 512,
        temperature: Some("0.1".to_owned()),
    };

    let registry = Arc::new(McpToolRegistry {
        context_bundle: None,
        clinician_input: scrubbed_query,
        proposed_draft: Mutex::new(None),
        proposed_command: Mutex::new(None),
    });

    let outcome = execute_provider_completion(
        manager.inner(),
        &sandbox_root,
        &account_id,
        &config,
        online,
        ai_req,
        Arc::clone(&registry),
    )
    .await?;

    let acp_proposed = registry.proposed_command.lock().ok().and_then(|g| g.clone());
    Ok(parse_command_outcome(outcome, privacy_report, acp_proposed))
}
