//! Pure domain types, `AiProviderPort`, consent constants (`AI-O06`),
//! and `A02` / `R17` / `D62` draft sanitization for the hybrid AI assistant.

use crate::components::clinical_records::icd10::search_icd10;
use serde::{Deserialize, Serialize};
use std::future::Future;
use std::pin::Pin;

/// Approved `AI-O06` explicit consent notice shown before activating any external assistant.
pub const ACP_PRIVACY_CONSENT_NOTICE: &str = "Al conectar una aplicación externa, Nightingale oculta los datos que identifican al paciente y excluye los registros confidenciales (LOPNNA). Las cuentas personales pueden guardar o usar conversaciones según las condiciones de su proveedor; para mayor privacidad clínica te recomendamos usar Créditos de Nightingale o un asistente instalado en este equipo.";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiError {
    pub code: String,
    pub message: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub correlation_id: Option<String>,
}

impl AiError {
    pub fn new(code: impl Into<String>, message: impl Into<String>) -> Self {
        Self {
            code: code.into(),
            message: message.into(),
            correlation_id: None,
        }
    }

    pub fn with_correlation(mut self, correlation_id: Option<String>) -> Self {
        self.correlation_id = correlation_id;
        self
    }

    pub fn validation(message: impl Into<String>) -> Self {
        Self::new("VALIDATION_ERROR", message)
    }

    pub fn permission_denied(message: impl Into<String>) -> Self {
        Self::new("PERMISSION_DENIED", message)
    }

    pub fn not_configured(message: impl Into<String>) -> Self {
        Self::new("AI_NOT_CONFIGURED", message)
    }

    pub fn internal(message: impl Into<String>) -> Self {
        Self::new("INTERNAL_ERROR", message)
    }

    pub fn unavailable(message: impl Into<String>) -> Self {
        Self::new("SERVICE_UNAVAILABLE", message)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AiProviderKind {
    None,
    OpenrouterCredits,
    Acp,
    Byok,
    Ollama,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AiCreditProviderPreference {
    Openai,
    Google,
    Deepseek,
}

impl AiCreditProviderPreference {
    pub fn as_api_str(self) -> &'static str {
        match self {
            Self::Openai => "openai",
            Self::Google => "google",
            Self::Deepseek => "deepseek",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AiTaskKind {
    Fast,
    Deep,
}

impl AiTaskKind {
    pub fn as_api_str(self) -> &'static str {
        match self {
            Self::Fast => "fast",
            Self::Deep => "deep",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AcpAdapterId {
    Agy,
    GeminiCli,
    ClaudeCode,
    Codex,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ByokProviderId {
    Openai,
    Anthropic,
    Gemini,
    Openrouter,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AiPrivacyBadgeKind {
    #[default]
    None,
    Local,
    ZeroDataRetention,
    External,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AiDraftMode {
    #[default]
    Encounter,
    Addendum,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AiCommandAction {
    BookAppointment,
    OpenPatient,
    RecordVitals,
    #[default]
    Unknown,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AiMessageRole {
    System,
    User,
    Assistant,
}

impl AiMessageRole {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::System => "system",
            Self::User => "user",
            Self::Assistant => "assistant",
        }
    }
}

#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiMessage {
    pub role: AiMessageRole,
    pub content: String,
}

impl std::fmt::Debug for AiMessage {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("AiMessage")
            .field("role", &self.role)
            .field("content_len", &self.content.len())
            .finish()
    }
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiRequest {
    pub request_id: String,
    pub task_kind: AiTaskKind,
    pub messages: Vec<AiMessage>,
    pub max_tokens: u32,
    /// Exact decimal string with at most 3 fractional digits (e.g. `"0.1"`).
    #[serde(default)]
    pub temperature: Option<String>,
}

impl std::fmt::Debug for AiRequest {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("AiRequest")
            .field("request_id", &self.request_id)
            .field("task_kind", &self.task_kind)
            .field("messages_count", &self.messages.len())
            .field("max_tokens", &self.max_tokens)
            .finish()
    }
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiCompletionOutcome {
    pub content: String,
    pub prompt_tokens: u64,
    pub completion_tokens: u64,
    pub billed_micro_usd: Option<i64>,
    pub balance_after_micro_usd: Option<i64>,
}

impl std::fmt::Debug for AiCompletionOutcome {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("AiCompletionOutcome")
            .field("content_len", &self.content.len())
            .field("prompt_tokens", &self.prompt_tokens)
            .field("completion_tokens", &self.completion_tokens)
            .field("billed_micro_usd", &self.billed_micro_usd)
            .finish()
    }
}

pub type AiBoxFuture<'a, T> = Pin<Box<dyn Future<Output = T> + Send + 'a>>;

/// Hexagonal outbound port implemented by ACP, BYOK, Ollama, and OpenRouter Credits.
pub trait AiProviderPort: Send + Sync {
    fn complete<'a>(&'a self, request: &'a AiRequest) -> AiBoxFuture<'a, Result<AiCompletionOutcome, AiError>>;
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ByokKeysConfigured {
    pub openai: bool,
    pub anthropic: bool,
    pub gemini: bool,
    pub openrouter: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiConfigView {
    pub provider_kind: AiProviderKind,
    pub credits_provider: AiCreditProviderPreference,
    pub acp_adapter: AcpAdapterId,
    pub acp_custom_path: Option<String>,
    pub acp_privacy_consent_accepted: bool,
    pub byok_provider: ByokProviderId,
    pub byok_model: String,
    pub byok_has_key: bool,
    pub byok_keys_configured: ByokKeysConfigured,
    pub ollama_endpoint: String,
    pub ollama_model: String,
}

impl Default for AiConfigView {
    fn default() -> Self {
        Self {
            provider_kind: AiProviderKind::None,
            credits_provider: AiCreditProviderPreference::Openai,
            acp_adapter: AcpAdapterId::Agy,
            acp_custom_path: None,
            acp_privacy_consent_accepted: false,
            byok_provider: ByokProviderId::Openai,
            byok_model: "gpt-4o-mini".to_owned(),
            byok_has_key: false,
            byok_keys_configured: ByokKeysConfigured::default(),
            ollama_endpoint: "http://localhost:11434".to_owned(),
            ollama_model: String::new(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AcpAdapterStatus {
    pub adapter_id: AcpAdapterId,
    pub label: String,
    pub command_name: String,
    pub detected_path: Option<String>,
    pub available: bool,
    pub install_url: String,
    pub mcp_only_note: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AcpHandshakeResult {
    pub adapter_id: AcpAdapterId,
    pub executable_path: String,
    pub protocol_version: Option<String>,
    pub agent_name: Option<String>,
    pub agent_version: Option<String>,
    pub ok: bool,
    pub message: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OllamaModelInfo {
    pub name: String,
    #[serde(default)]
    pub size_bytes: Option<u64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiStatusView {
    pub ready: bool,
    pub privacy_badge: AiPrivacyBadgeKind,
    pub privacy_label: String,
    pub acp_consent_notice: String,
    pub config: AiConfigView,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiPrivacyReport {
    #[serde(default)]
    pub privacy_badge: AiPrivacyBadgeKind,
    #[serde(default)]
    pub pseudonymized_fields: usize,
    #[serde(default)]
    pub redacted_spans: usize,
    #[serde(default)]
    pub excluded_confidential_records: usize,
    #[serde(default)]
    pub best_effort_free_text_scrubbed: bool,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiEncounterDraft {
    #[serde(default)]
    pub reason: Option<String>,
    #[serde(default)]
    pub hpi: Option<String>,
    #[serde(default)]
    pub findings: Option<String>,
    #[serde(default)]
    pub assessment: Option<String>,
    #[serde(default)]
    pub indications: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiAddendumDraft {
    pub note: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiMeasurementDraft {
    pub kind: String,
    pub label: String,
    #[serde(default)]
    pub value: Option<f64>,
    #[serde(default)]
    pub systolic_value: Option<f64>,
    #[serde(default)]
    pub diastolic_value: Option<f64>,
    pub unit: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiDiagnosisDraft {
    #[serde(default)]
    pub icd10_code: String,
    #[serde(default)]
    pub display: String,
    #[serde(default)]
    pub mentioned_by_clinician: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiPrescriptionItemDraft {
    pub medication_name: String,
    #[serde(default)]
    pub presentation: Option<String>,
    #[serde(default)]
    pub dosage: Option<String>,
    #[serde(default)]
    pub frequency: Option<String>,
    #[serde(default)]
    pub duration: Option<String>,
    #[serde(default)]
    pub instructions: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiPrescriptionDraft {
    pub items: Vec<AiPrescriptionItemDraft>,
    #[serde(default)]
    pub general_indications: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiDiagnosticOrderItemDraft {
    pub exam_name: String,
    #[serde(default)]
    pub instructions: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiDiagnosticOrderDraft {
    pub items: Vec<AiDiagnosticOrderItemDraft>,
    #[serde(default)]
    pub clinical_indication: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiFollowUpDraft {
    #[serde(default)]
    pub suggested_days: Option<u16>,
    #[serde(default)]
    pub preferred_date: Option<String>,
    #[serde(default)]
    pub preferred_time: Option<String>,
    #[serde(default)]
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiDraftBundle {
    #[serde(default)]
    pub mode: AiDraftMode,
    #[serde(default)]
    pub encounter_closed: bool,
    #[serde(default)]
    pub encounter_draft: Option<AiEncounterDraft>,
    #[serde(default)]
    pub addendum_draft: Option<AiAddendumDraft>,
    #[serde(default)]
    pub measurements: Vec<AiMeasurementDraft>,
    #[serde(default)]
    pub diagnoses: Vec<AiDiagnosisDraft>,
    #[serde(default)]
    pub prescription_draft: Option<AiPrescriptionDraft>,
    #[serde(default)]
    pub diagnostic_order_draft: Option<AiDiagnosticOrderDraft>,
    #[serde(default)]
    pub follow_up_draft: Option<AiFollowUpDraft>,
    #[serde(default)]
    pub warnings: Vec<String>,
    #[serde(default)]
    pub raw_fallback_text: Option<String>,
    #[serde(default)]
    pub privacy_report: AiPrivacyReport,
    #[serde(default)]
    pub billed_micro_usd: Option<i64>,
    #[serde(default)]
    pub balance_after_micro_usd: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiBriefingSummary {
    pub summary_bullets: Vec<String>,
    pub active_alerts: Vec<String>,
    #[serde(default)]
    pub privacy_report: AiPrivacyReport,
    #[serde(default)]
    pub billed_micro_usd: Option<i64>,
    #[serde(default)]
    pub balance_after_micro_usd: Option<i64>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiCommandIntent {
    #[serde(default)]
    pub action: AiCommandAction,
    #[serde(default)]
    pub summary: String,
    #[serde(default)]
    pub patient_query: Option<String>,
    #[serde(default)]
    pub date: Option<String>,
    #[serde(default)]
    pub time: Option<String>,
    #[serde(default)]
    pub reason: Option<String>,
    #[serde(default)]
    pub measurements: Vec<AiMeasurementDraft>,
    #[serde(default)]
    pub warnings: Vec<String>,
    #[serde(default)]
    pub privacy_report: AiPrivacyReport,
}

pub fn privacy_badge_for(kind: AiProviderKind) -> (AiPrivacyBadgeKind, &'static str) {
    match kind {
        AiProviderKind::None => (AiPrivacyBadgeKind::None, "Desactivada"),
        AiProviderKind::Ollama => (AiPrivacyBadgeKind::Local, "En este equipo"),
        AiProviderKind::OpenrouterCredits => {
            (AiPrivacyBadgeKind::ZeroDataRetention, "Privacidad protegida")
        }
        AiProviderKind::Acp | AiProviderKind::Byok => {
            (AiPrivacyBadgeKind::External, "Tu propia IA")
        }
    }
}

pub(crate) fn fold_spanish_char(c: char) -> char {
    match c {
        'á' | 'à' | 'ä' | 'â' | 'Á' | 'À' | 'Ä' | 'Â' => 'a',
        'é' | 'è' | 'ë' | 'ê' | 'É' | 'È' | 'Ë' | 'Ê' => 'e',
        'í' | 'ì' | 'ï' | 'î' | 'Í' | 'Ì' | 'Ï' | 'Î' => 'i',
        'ó' | 'ò' | 'ö' | 'ô' | 'Ó' | 'Ò' | 'Ö' | 'Ô' => 'o',
        'ú' | 'ù' | 'ü' | 'û' | 'Ú' | 'Ù' | 'Ü' | 'Û' => 'u',
        'ñ' | 'Ñ' => 'n',
        other => other.to_ascii_lowercase(),
    }
}

pub(crate) fn fold_spanish_ascii(input: &str) -> String {
    input.chars().map(fold_spanish_char).collect()
}

pub(crate) fn parse_temperature_json(raw: Option<&str>) -> Option<serde_json::Value> {
    let trimmed = raw?.trim();
    if trimmed.is_empty() {
        return None;
    }
    serde_json::from_str::<serde_json::Value>(trimmed)
        .ok()
        .filter(serde_json::Value::is_number)
}

fn contains_fabricated_normal_boilerplate(text: &str) -> bool {
    let folded = fold_spanish_ascii(text);
    let patterns = [
        "examen fisico normal",
        "sin hallazgos patologicos",
        "dentro de limites normales",
        "normoconfigurado",
        "sin alteraciones aparentes",
    ];
    patterns.iter().any(|p| folded.contains(p))
}

fn clinician_explicitly_said_exam_normal(folded_input: &str) -> bool {
    [
        "examen fisico normal",
        "sin hallazgos patologicos",
        "sin hallazgos",
        "sin alteraciones aparentes",
        "dentro de limites normales",
        "normoconfigurado",
    ]
    .iter()
    .any(|p| folded_input.contains(p))
}

const SPANISH_STOPWORDS: &[&str] = &[
    "para", "pero", "como", "desde", "hace", "dias", "semanas", "meses", "anos", "paciente",
    "refiere", "presenta", "tiene", "leve", "moderado", "moderada", "severo", "severa", "agudo",
    "aguda", "cronico", "cronica", "dolor", "control", "consulta", "revision", "valoracion",
    "otra", "otro", "otros", "otras", "esta", "este", "estos", "estas", "todo", "toda", "todos",
];

fn is_clinical_term_mentioned(folded_input: &str, display: &str) -> bool {
    let folded_display = fold_spanish_ascii(display);
    folded_display
        .split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|w| w.len() >= 4 && !SPANISH_STOPWORDS.contains(w))
        .any(|w| {
            folded_input
                .split(|c: char| !c.is_ascii_alphanumeric())
                .any(|iw| iw == w)
        })
}

fn clean_opt_text(value: Option<String>, max_len: usize) -> Option<String> {
    value
        .map(|s| s.trim().to_owned())
        .filter(|s| !s.is_empty())
        .map(|s| s.chars().take(max_len).collect())
}

pub fn normalize_measurement_ucum(kind: &str, raw_unit: &str) -> Option<&'static str> {
    let clean = fold_spanish_ascii(raw_unit.trim());
    match kind.trim() {
        "weight" => matches!(clean.as_str(), "" | "kg" | "kgs" | "kilogramo" | "kilogramos")
            .then_some("kg"),
        "temperature" => matches!(
            clean.as_str(),
            "" | "cel" | "c" | "°c" | "ºc" | "celsius" | "grados c"
        )
        .then_some("Cel"),
        "oxygen_saturation" => {
            matches!(clean.as_str(), "" | "%" | "pct" | "spo2" | "%spo2").then_some("%")
        }
        "heart_rate" | "respiratory_rate" => matches!(
            clean.as_str(),
            "" | "/min" | "lpm" | "bpm" | "rpm" | "/m" | "min" | "lat/min" | "resp/min"
        )
        .then_some("/min"),
        "blood_pressure" => {
            matches!(clean.as_str(), "" | "mm[hg]" | "mmhg" | "mm hg").then_some("mm[Hg]")
        }
        "length"
        | "height"
        | "head_circumference"
        | "mid_upper_arm_circumference"
        | "abdominal_circumference"
        | "thoracic_circumference"
        | "anterior_fontanelle" => matches!(clean.as_str(), "" | "cm" | "cms").then_some("cm"),
        _ => None,
    }
}

pub fn sanitize_measurements(raw: Vec<AiMeasurementDraft>) -> Vec<AiMeasurementDraft> {
    raw.into_iter()
        .filter_map(|mut m| {
            let kind = m.kind.trim().to_owned();
            if kind.is_empty() {
                return None;
            }
            let normalized_unit = normalize_measurement_ucum(&kind, &m.unit)?;
            let valid_value = if kind == "blood_pressure" {
                m.value = None;
                m.systolic_value
                    .is_some_and(|s| s.is_finite() && (20.0..=300.0).contains(&s))
                    && m.diastolic_value
                        .is_some_and(|d| d.is_finite() && (20.0..=300.0).contains(&d))
            } else {
                m.systolic_value = None;
                m.diastolic_value = None;
                let range = match kind.as_str() {
                    "weight" => 0.01..=1000.0,
                    "temperature" => 20.0..=45.0,
                    "oxygen_saturation" => 0.0..=100.0,
                    "heart_rate" => 1.0..=300.0,
                    "length" => 20.0..=130.0,
                    "height" => 45.0..=250.0,
                    "head_circumference" => 15.0..=80.0,
                    "respiratory_rate" => 4.0..=120.0,
                    "mid_upper_arm_circumference" => 5.0..=60.0,
                    "abdominal_circumference" => 15.0..=200.0,
                    "thoracic_circumference" => 15.0..=180.0,
                    "anterior_fontanelle" => 0.0..=10.0,
                    _ => return None,
                };
                m.value.is_some_and(|v| v.is_finite() && range.contains(&v))
            };
            if !valid_value {
                return None;
            }
            m.kind = kind;
            m.unit = normalized_unit.to_owned();
            Some(m)
        })
        .collect()
}

/// Enforces `D62` (closed encounters only produce addendum drafts),
/// `R17` (never fabricate `normal` physical exam findings or invalid measurements),
/// and `A02` (ground ICD-10 diagnoses to clinician input & offline catalog).
pub fn sanitize_draft_bundle(
    mut bundle: AiDraftBundle,
    encounter_closed: bool,
    clinician_input: &str,
) -> AiDraftBundle {
    bundle.encounter_closed = encounter_closed;
    let folded_input = fold_spanish_ascii(clinician_input);

    if encounter_closed {
        bundle.mode = AiDraftMode::Addendum;
        bundle.encounter_draft = None;
        bundle.measurements.clear();
        bundle.diagnoses.clear();
        bundle.prescription_draft = None;
        bundle.diagnostic_order_draft = None;
        bundle.follow_up_draft = None;
        bundle.raw_fallback_text = clean_opt_text(bundle.raw_fallback_text.take(), 4000);
        if let Some(addendum) = bundle.addendum_draft.as_mut() {
            addendum.note = addendum.note.trim().chars().take(4000).collect();
            if addendum.note.is_empty() {
                bundle.addendum_draft = None;
            }
        }
        return bundle;
    }

    bundle.mode = AiDraftMode::Encounter;
    bundle.addendum_draft = None;

    if let Some(enc) = bundle.encounter_draft.as_mut() {
        enc.reason = clean_opt_text(enc.reason.take(), 500);
        enc.hpi = clean_opt_text(enc.hpi.take(), 4000);
        enc.findings = clean_opt_text(enc.findings.take(), 4000).filter(|f| {
            // R17: drop fabricated "normal" physical exam boilerplate unless clinician explicitly dictated exam-normal phrasing
            if contains_fabricated_normal_boilerplate(f)
                && !clinician_explicitly_said_exam_normal(&folded_input)
            {
                bundle.warnings.push(
                    "Se omitió texto genérico de examen físico normal no dictado (R17).".to_owned(),
                );
                false
            } else {
                true
            }
        });
        enc.assessment = clean_opt_text(enc.assessment.take(), 4000);
        enc.indications = clean_opt_text(enc.indications.take(), 4000);
        if enc.reason.is_none()
            && enc.hpi.is_none()
            && enc.findings.is_none()
            && enc.assessment.is_none()
            && enc.indications.is_none()
        {
            bundle.encounter_draft = None;
        }
    }

    bundle.measurements = sanitize_measurements(std::mem::take(&mut bundle.measurements));

    // A02: Keep only ICD-10 diagnoses grounded in offline catalog and explicitly mentioned by clinician.
    let mut grounded_dx = Vec::new();
    for mut dx in bundle.diagnoses.drain(..) {
        let code = dx.icd10_code.trim().to_ascii_uppercase();
        let display = dx.display.trim().to_owned();
        if code.is_empty() && display.is_empty() {
            continue;
        }
        let code_mentioned = !code.is_empty() && folded_input.contains(&code.to_ascii_lowercase());
        let display_mentioned =
            !display.is_empty() && is_clinical_term_mentioned(&folded_input, &display);
        if !code_mentioned && !display_mentioned {
            continue;
        }
        let query = if !code.is_empty() { &code } else { &display };
        let catalog_hit = search_icd10(query, 3);
        let folded_display = fold_spanish_ascii(&display);
        if let Some(matched) = catalog_hit.entries.into_iter().find(|e| {
            (!code.is_empty() && e.code.eq_ignore_ascii_case(&code))
                || (!folded_display.is_empty()
                    && fold_spanish_ascii(&e.display).contains(&folded_display))
        }) {
            dx.icd10_code = matched.code;
            dx.display = matched.display;
            dx.mentioned_by_clinician = true;
            grounded_dx.push(dx);
        }
    }
    bundle.diagnoses = grounded_dx;

    if let Some(rx) = bundle.prescription_draft.as_mut() {
        rx.items.retain(|i| !i.medication_name.trim().is_empty());
        rx.general_indications = clean_opt_text(rx.general_indications.take(), 1000);
        if rx.items.is_empty() {
            bundle.prescription_draft = None;
        }
    }

    if let Some(ord) = bundle.diagnostic_order_draft.as_mut() {
        ord.items.retain(|i| !i.exam_name.trim().is_empty());
        ord.clinical_indication = clean_opt_text(ord.clinical_indication.take(), 1000);
        if ord.items.is_empty() {
            bundle.diagnostic_order_draft = None;
        }
    }

    bundle
}
