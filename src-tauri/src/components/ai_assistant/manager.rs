//! Runtime lifecycle & orchestration manager for `ai_assistant`.

use super::acp_client::{AcpProviderAdapter, resolve_adapter_executable};
use super::byok_local::{ByokAdapter, ByokSecretStore, LocalLlmAdapter, NativeByokSecretStore};
use super::config::{PersistedAiConfig, load_persisted_config};
use super::domain::{
    ACP_PRIVACY_CONSENT_NOTICE, AiBriefingSummary, AiCommandAction, AiCommandIntent,
    AiCompletionOutcome, AiDraftBundle, AiDraftMode, AiError, AiMessage, AiMessageRole,
    AiPrivacyReport, AiProviderKind, AiProviderPort, AiRequest, AiStatusView,
    ByokKeysConfigured, ByokProviderId, privacy_badge_for, sanitize_draft_bundle,
    sanitize_measurements,
};
use super::mcp_server::{McpToolRegistry, PatientContextBundle};
use super::openrouter_credits::OpenRouterCreditsAdapter;
use crate::components::devices::activation::DeviceCredential;
use crate::platform::{config::APIConfig, http::APITransport};
use crate::shared_kernel::id::OperationContext;
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::sync::{
    Arc, Mutex,
    atomic::{AtomicBool, Ordering},
};
use tauri::{AppHandle, Manager};

pub struct CancelGuard {
    flag: Arc<AtomicBool>,
    registry: Arc<Mutex<Vec<Arc<AtomicBool>>>>,
}

impl CancelGuard {
    pub fn flag(&self) -> Arc<AtomicBool> {
        Arc::clone(&self.flag)
    }
}

impl Drop for CancelGuard {
    fn drop(&mut self) {
        if let Ok(mut guard) = self.registry.lock() {
            guard.retain(|f| !Arc::ptr_eq(f, &self.flag));
        }
    }
}

#[derive(Clone, Default)]
pub struct AiManager {
    active_cancels: Arc<Mutex<Vec<Arc<AtomicBool>>>>,
}

impl AiManager {
    pub fn register_cancel_guard(&self) -> CancelGuard {
        let flag = Arc::new(AtomicBool::new(false));
        if let Ok(mut guard) = self.active_cancels.lock() {
            guard.retain(|f| !f.load(Ordering::Relaxed));
            guard.push(Arc::clone(&flag));
        }
        CancelGuard {
            flag,
            registry: Arc::clone(&self.active_cancels),
        }
    }

    pub fn cancel_all(&self) {
        if let Ok(mut guard) = self.active_cancels.lock() {
            for flag in guard.iter() {
                flag.store(true, Ordering::Relaxed);
            }
            guard.clear();
        }
    }
}

pub fn app_ai_dir(app: &AppHandle) -> Result<PathBuf, AiError> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|_| AiError::internal("No se pudo localizar app_data_dir."))?;
    Ok(base.join("ai"))
}

pub fn app_ai_sandbox_root(app: &AppHandle) -> Result<PathBuf, AiError> {
    Ok(app_ai_dir(app)?.join("sandbox"))
}

pub fn purge_sandbox_dir(sandbox_root: &Path) {
    if !sandbox_root.exists() {
        return;
    }
    if let Ok(entries) = std::fs::read_dir(sandbox_root) {
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_dir() {
                let _ = std::fs::remove_dir_all(path);
            } else {
                let _ = std::fs::remove_file(path);
            }
        }
    }
}

pub fn abort_and_cleanup(app: &AppHandle) {
    if let Some(manager) = app.try_state::<AiManager>() {
        manager.cancel_all();
    }
    if let Ok(root) = app_ai_sandbox_root(app) {
        purge_sandbox_dir(&root);
    }
}

pub async fn abort_and_cleanup_async(app: &AppHandle) {
    if let Some(manager) = app.try_state::<AiManager>() {
        manager.cancel_all();
    }
    if let Ok(root) = app_ai_sandbox_root(app) {
        let _ = tokio::task::spawn_blocking(move || purge_sandbox_dir(&root)).await;
    }
}

pub fn read_byok_keys_configured(account_id: &str) -> Result<ByokKeysConfigured, AiError> {
    let store = NativeByokSecretStore;
    Ok(ByokKeysConfigured {
        openai: store.read(account_id, ByokProviderId::Openai)?.is_some(),
        anthropic: store.read(account_id, ByokProviderId::Anthropic)?.is_some(),
        gemini: store.read(account_id, ByokProviderId::Gemini)?.is_some(),
        openrouter: store.read(account_id, ByokProviderId::Openrouter)?.is_some(),
    })
}

pub fn build_status_view(ai_dir: &Path, account_id: &str) -> Result<AiStatusView, AiError> {
    let persisted = load_persisted_config(ai_dir, account_id)?;
    let keys = read_byok_keys_configured(account_id)?;
    let view = persisted.into_view(keys);
    let (privacy_badge, privacy_label) = privacy_badge_for(view.provider_kind);
    let ready = match view.provider_kind {
        AiProviderKind::None => false,
        AiProviderKind::OpenrouterCredits => true,
        AiProviderKind::Acp => {
            view.acp_privacy_consent_accepted
                && resolve_adapter_executable(view.acp_adapter, view.acp_custom_path.as_deref())
                    .is_some()
        }
        AiProviderKind::Byok => view.byok_has_key && !view.byok_model.trim().is_empty(),
        AiProviderKind::Ollama => !view.ollama_model.trim().is_empty(),
    };
    Ok(AiStatusView {
        ready,
        privacy_badge,
        privacy_label: privacy_label.to_owned(),
        acp_consent_notice: ACP_PRIVACY_CONSENT_NOTICE.to_owned(),
        config: view,
    })
}

pub async fn execute_provider_completion(
    manager: &AiManager,
    sandbox_root: &Path,
    account_id: &str,
    config: &PersistedAiConfig,
    online: Option<(APIConfig, DeviceCredential, OperationContext)>,
    request: AiRequest,
    registry: Arc<McpToolRegistry>,
) -> Result<AiCompletionOutcome, AiError> {
    match config.provider_kind {
        AiProviderKind::None => Err(AiError::not_configured(
            "Configura un proveedor de IA en Configuración → Inteligencia Artificial para usar esta función.",
        )),
        AiProviderKind::OpenrouterCredits => {
            let Some((api_cfg, cred, scope)) = online else {
                return Err(AiError::unavailable(
                    "Los Créditos Nightingale requieren conexión con Nightingale API.",
                ));
            };
            let http = APITransport::with_timeout(api_cfg, std::time::Duration::from_secs(90))
                .map_err(|_| AiError::unavailable("No se pudo inicializar el transporte HTTPS."))?;
            let adapter = OpenRouterCreditsAdapter {
                http,
                token: cred.token,
                scope,
                provider_preference: config.credits_provider,
            };
            adapter.complete(&request).await
        }
        AiProviderKind::Byok => {
            let store = NativeByokSecretStore;
            let secret = store.read(account_id, config.byok_provider)?.ok_or_else(|| {
                AiError::not_configured(
                    "No hay clave API guardada para el proveedor BYOK seleccionado.",
                )
            })?;
            let adapter = ByokAdapter {
                provider: config.byok_provider,
                model: config.byok_model.clone(),
                api_key: secret,
            };
            adapter.complete(&request).await
        }
        AiProviderKind::Ollama => {
            let adapter = LocalLlmAdapter {
                endpoint: config.ollama_endpoint.clone(),
                model: config.ollama_model.clone(),
            };
            adapter.complete(&request).await
        }
        AiProviderKind::Acp => {
            let cancel_guard = manager.register_cancel_guard();
            let adapter = AcpProviderAdapter {
                sandbox_root: sandbox_root.to_path_buf(),
                adapter_id: config.acp_adapter,
                custom_path: config.acp_custom_path.clone(),
                privacy_consent_accepted: config.acp_privacy_consent_accepted,
                registry,
                cancel_flag: cancel_guard.flag(),
            };
            adapter.complete(&request).await
        }
    }
}

pub fn extract_json_object(raw: &str) -> Option<Value> {
    let trimmed = raw.trim();
    if let Ok(v) = serde_json::from_str::<Value>(trimmed)
        && v.is_object()
    {
        return Some(v);
    }
    if let Some(start) = trimmed.find('{')
        && let Some(end) = trimmed.rfind('}')
        && end > start
        && let Ok(v) = serde_json::from_str::<Value>(&trimmed[start..=end])
        && v.is_object()
    {
        return Some(v);
    }
    None
}

fn truncate_chars(text: &str, max_chars: usize) -> String {
    if text.chars().count() <= max_chars {
        return text.to_owned();
    }
    let mut out: String = text.chars().take(max_chars.saturating_sub(1)).collect();
    out.push('…');
    out
}

pub fn build_draft_prompt_messages(
    bundle: &PatientContextBundle,
    clinician_input: &str,
) -> Vec<AiMessage> {
    let lock_instruction = if bundle.encounter_closed {
        "LA CONSULTA ESTÁ CERRADA (D62). Solo puedes proponer `addendumDraft: { note }` con información clínica mencionada por el médico. Deja `encounterDraft`, `measurements`, `diagnoses`, `prescriptionDraft`, `diagnosticOrderDraft` y `followUpDraft` vacíos/null."
    } else {
        "La consulta está ABIERTA. Estructura únicamente lo dictado/anotado por el médico."
    };

    let system = format!(
        "Eres un asistente clínico estructurador para Nightingale EHR. Reglas estrictas:\n\
        1. NUNCA emitas diagnósticos médicos autónomos (A02); solo incluye códigos CIE-10 si el médico los mencionó explícitamente.\n\
        2. NUNCA fabriques hallazgos 'normales' ni inventes mediciones o dosis (R17).\n\
        3. {lock_instruction}\n\
        4. Tipos válidos de medición (`kind`) y unidades UCUM exactas: `weight` (`kg`), `height` (`cm`), `temperature` (`Cel`), `heart_rate` (`/min`), `respiratory_rate` (`/min`), `oxygen_saturation` (`%`), `blood_pressure` (`value: null`, `systolicValue`, `diastolicValue`, `unit: \"mm[Hg]\"`).\n\
        5. Responde ÚNICAMENTE con un objeto JSON válido con esta forma exacta:\n\
        {{\"encounterDraft\":{{\"reason\":null,\"hpi\":null,\"findings\":null,\"assessment\":null,\"indications\":null}},\"addendumDraft\":null,\"measurements\":[{{\"kind\":\"blood_pressure\",\"label\":\"Tensión arterial\",\"value\":null,\"systolicValue\":120,\"diastolicValue\":80,\"unit\":\"mm[Hg]\"}}],\"diagnoses\":[{{\"icd10Code\":\"\",\"display\":\"\",\"mentionedByClinician\":true}}],\"prescriptionDraft\":{{\"items\":[{{\"medicationName\":\"\",\"presentation\":null,\"dosage\":null,\"frequency\":null,\"duration\":null,\"instructions\":null}}],\"generalIndications\":null}},\"diagnosticOrderDraft\":{{\"items\":[{{\"examName\":\"\",\"instructions\":null}}],\"clinicalIndication\":null}},\"followUpDraft\":{{\"suggestedDays\":null,\"preferredDate\":null,\"preferredTime\":null,\"reason\":null}},\"warnings\":[]}}"
    );

    let ctx_str = truncate_chars(&bundle.context_json.to_string(), 40_000);
    let input_str = truncate_chars(clinician_input, 18_000);
    let user = format!(
        "Contexto clínico seudonimizado:\n{ctx_str}\n\nNotas y dictado del médico (seudonimizados):\n{input_str}"
    );

    vec![
        AiMessage {
            role: AiMessageRole::System,
            content: system,
        },
        AiMessage {
            role: AiMessageRole::User,
            content: user,
        },
    ]
}

pub fn parse_draft_outcome(
    outcome: AiCompletionOutcome,
    bundle: &PatientContextBundle,
    clinician_input: &str,
    acp_proposed: Option<AiDraftBundle>,
) -> AiDraftBundle {
    if let Some(mut proposed) = acp_proposed {
        proposed.privacy_report = bundle.privacy_report.clone();
        proposed.billed_micro_usd = outcome.billed_micro_usd;
        proposed.balance_after_micro_usd = outcome.balance_after_micro_usd;
        return sanitize_draft_bundle(proposed, bundle.encounter_closed, clinician_input);
    }

    if let Some(json_val) = extract_json_object(&outcome.content)
        && let Ok(mut parsed) = serde_json::from_value::<AiDraftBundle>(json_val)
    {
        parsed.privacy_report = bundle.privacy_report.clone();
        parsed.billed_micro_usd = outcome.billed_micro_usd;
        parsed.balance_after_micro_usd = outcome.balance_after_micro_usd;
        return sanitize_draft_bundle(parsed, bundle.encounter_closed, clinician_input);
    }

    let fallback_text = outcome.content.trim().chars().take(4000).collect::<String>();
    let fallback = AiDraftBundle {
        mode: if bundle.encounter_closed {
            AiDraftMode::Addendum
        } else {
            AiDraftMode::Encounter
        },
        encounter_closed: bundle.encounter_closed,
        encounter_draft: None,
        addendum_draft: if bundle.encounter_closed && !fallback_text.is_empty() {
            Some(super::domain::AiAddendumDraft {
                note: fallback_text.clone(),
            })
        } else {
            None
        },
        measurements: Vec::new(),
        diagnoses: Vec::new(),
        prescription_draft: None,
        diagnostic_order_draft: None,
        follow_up_draft: None,
        warnings: vec![
            "El modelo devolvió texto libre en lugar de estructura JSON; revisa el borrador antes de aplicar."
                .to_owned(),
        ],
        raw_fallback_text: if fallback_text.is_empty() {
            None
        } else {
            Some(fallback_text)
        },
        privacy_report: bundle.privacy_report.clone(),
        billed_micro_usd: outcome.billed_micro_usd,
        balance_after_micro_usd: outcome.balance_after_micro_usd,
    };
    sanitize_draft_bundle(fallback, bundle.encounter_closed, clinician_input)
}

pub fn build_briefing_prompt_messages(bundle: &PatientContextBundle) -> Vec<AiMessage> {
    let system = "Eres un asistente clínico para Nightingale EHR. Resume en 3 a 5 viñetas breves y objetivas los antecedentes, alergias, medicamentos y último control del paciente seudonimizado para lectura en 10 segundos antes de entrar a consulta. NO emitas diagnósticos ni recomendaciones terapéuticas propias (A02). Responde ÚNICAMENTE en JSON: {\"summaryBullets\":[\"...\"],\"activeAlerts\":[\"...\"]}.";
    let ctx_str = truncate_chars(&bundle.context_json.to_string(), 58_000);
    let user = format!("Contexto clínico seudonimizado:\n{ctx_str}");
    vec![
        AiMessage {
            role: AiMessageRole::System,
            content: system.to_owned(),
        },
        AiMessage {
            role: AiMessageRole::User,
            content: user,
        },
    ]
}

pub fn parse_briefing_outcome(
    outcome: AiCompletionOutcome,
    privacy_report: AiPrivacyReport,
) -> AiBriefingSummary {
    if let Some(val) = extract_json_object(&outcome.content) {
        let bullets = val["summaryBullets"]
            .as_array()
            .map(|arr| {
                arr.iter()
                    .filter_map(Value::as_str)
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(str::to_owned)
                    .take(6)
                    .collect::<Vec<_>>()
            })
            .unwrap_or_default();
        let alerts = val["activeAlerts"]
            .as_array()
            .map(|arr| {
                arr.iter()
                    .filter_map(Value::as_str)
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(str::to_owned)
                    .take(5)
                    .collect::<Vec<_>>()
            })
            .unwrap_or_default();
        if !bullets.is_empty() || !alerts.is_empty() {
            return AiBriefingSummary {
                summary_bullets: bullets,
                active_alerts: alerts,
                privacy_report,
                billed_micro_usd: outcome.billed_micro_usd,
                balance_after_micro_usd: outcome.balance_after_micro_usd,
            };
        }
    }
    let fallback_lines: Vec<String> = outcome
        .content
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty())
        .take(5)
        .map(str::to_owned)
        .collect();
    AiBriefingSummary {
        summary_bullets: fallback_lines,
        active_alerts: Vec::new(),
        privacy_report,
        billed_micro_usd: outcome.billed_micro_usd,
        balance_after_micro_usd: outcome.balance_after_micro_usd,
    }
}

pub fn build_command_prompt_messages(
    scrubbed_query: &str,
    today_civil: &str,
) -> Vec<AiMessage> {
    let clean_query = truncate_chars(scrubbed_query, 8_000);
    let system = format!(
        "Eres el intérprete de comandos de Nightingale. Fecha actual: {today_civil}. \
        Usa unidades UCUM exactas en `measurements` (`kg`, `cm`, `Cel`, `/min`, `%`, `mm[Hg]`). \
        Convierte la instrucción en una propuesta revisable JSON sin ejecutar nada automáticamente: \
        {{\"action\":\"book_appointment\"|\"open_patient\"|\"record_vitals\"|\"unknown\",\"summary\":\"...\",\"patientQuery\":null,\"date\":null,\"time\":null,\"reason\":null,\"measurements\":[{{\"kind\":\"weight\",\"label\":\"Peso\",\"value\":72,\"systolicValue\":null,\"diastolicValue\":null,\"unit\":\"kg\"}}],\"warnings\":[]}}."
    );
    vec![
        AiMessage {
            role: AiMessageRole::System,
            content: system,
        },
        AiMessage {
            role: AiMessageRole::User,
            content: clean_query,
        },
    ]
}

pub fn parse_command_outcome(
    outcome: AiCompletionOutcome,
    privacy_report: AiPrivacyReport,
    acp_proposed: Option<AiCommandIntent>,
) -> AiCommandIntent {
    if let Some(mut proposed) = acp_proposed {
        proposed.measurements = sanitize_measurements(proposed.measurements);
        proposed.privacy_report = privacy_report;
        return proposed;
    }
    if let Some(val) = extract_json_object(&outcome.content)
        && let Ok(mut parsed) = serde_json::from_value::<AiCommandIntent>(val)
    {
        parsed.measurements = sanitize_measurements(parsed.measurements);
        parsed.privacy_report = privacy_report;
        return parsed;
    }
    AiCommandIntent {
        action: AiCommandAction::Unknown,
        summary: outcome.content.trim().chars().take(400).collect(),
        patient_query: None,
        date: None,
        time: None,
        reason: None,
        measurements: Vec::new(),
        warnings: vec!["No se pudo estructurar la instrucción; revisa el texto o usa el buscador.".to_owned()],
        privacy_report,
    }
}
