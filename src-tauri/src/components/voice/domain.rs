//! Pure domain types, multilingual model allowlist, VAD silence compressor,
//! «Modo consulta» timer state machine (`AI-O04`/`AI-O05`), DSP resampler,
//! and `SpeechToTextPort`. Zero framework, storage, network, or audio-device deps.

use serde::{Deserialize, Serialize};
use std::collections::VecDeque;
use std::fmt;

pub const SAMPLE_RATE_HZ: u32 = 16_000;
/// 16 ms frame at 16 kHz — matches `earshot::FRAME_SIZE`.
pub const FRAME_SAMPLES: usize = 256;
pub const FRAME_DURATION_MS: u64 = 16;

/// «Modo consulta» base duration: 60 minutes.
pub const CONSULTATION_BASE_SECS: u64 = 3_600;
/// Explicit UI extension step per click: +15 minutes.
pub const CONSULTATION_EXTENSION_STEP_SECS: u64 = 900;
/// Safety hard cap for a single «Modo consulta» session: 180 minutes (3 h).
pub const CONSULTATION_HARD_MAX_SECS: u64 = 10_800;
/// Soft warning threshold before reaching the active limit: 5 minutes.
pub const CONSULTATION_NEAR_LIMIT_WARN_SECS: u64 = 300;
/// Auto-pause after 5 minutes of continuous silence (never interrupts normal pauses).
pub const CONSULTATION_SILENCE_AUTO_PAUSE_SECS: u64 = 300;

/// Independent push-to-talk dictation safety cap: 5 minutes.
pub const PTT_MAX_SECS: u64 = 300;
/// Independent push-to-talk silence auto-pause: 30 seconds.
pub const PTT_SILENCE_AUTO_PAUSE_SECS: u64 = 30;

/// Consent copy closed in `AI-O04` (2026-12-30).
pub const CONSULTATION_CONSENT_NOTICE: &str =
    "Modo consulta (transcripción local): informe al paciente antes de iniciar la escucha. El audio se procesa únicamente en este equipo y cada segmento se elimina al instante tras transcribirse.";

/// Fixed Spanish clinical prompt to bias whisper.cpp spelling for medical terms.
pub const CLINICAL_SPANISH_PROMPT: &str =
    "Consulta médica en español. Motivo de consulta, enfermedad actual, antecedentes, alergias, signos vitales, tensión arterial mmHg, frecuencia cardíaca lpm, frecuencia respiratoria rpm, temperatura °C, saturación SpO2, peso kg, talla cm, examen físico, valoración clínica, diagnóstico CIE-10, indicaciones, récipe, posología, mg, mL, cada 8 horas, cada 12 horas, amoxicilina, acetaminofén, ibuprofeno, losartán, omeprazol, metformina, adenda.";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum VoiceErrorCode {
    Validation,
    PermissionDenied,
    ModelNotInstalled,
    SidecarUnavailable,
    IntegrityMismatch,
    AudioDevice,
    TranscriptionFailed,
    SessionConflict,
    SessionClosedEncounter,
    Internal,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceError {
    pub code: VoiceErrorCode,
    pub message: String,
}

impl VoiceError {
    pub fn new(code: VoiceErrorCode, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
        }
    }

    pub fn validation(message: impl Into<String>) -> Self {
        Self::new(VoiceErrorCode::Validation, message)
    }

    pub fn permission_denied(message: impl Into<String>) -> Self {
        Self::new(VoiceErrorCode::PermissionDenied, message)
    }

    pub fn model_not_installed(message: impl Into<String>) -> Self {
        Self::new(VoiceErrorCode::ModelNotInstalled, message)
    }

    pub fn sidecar_unavailable(message: impl Into<String>) -> Self {
        Self::new(VoiceErrorCode::SidecarUnavailable, message)
    }

    pub fn integrity_mismatch(message: impl Into<String>) -> Self {
        Self::new(VoiceErrorCode::IntegrityMismatch, message)
    }

    pub fn audio_device(message: impl Into<String>) -> Self {
        Self::new(VoiceErrorCode::AudioDevice, message)
    }

    pub fn transcription_failed(message: impl Into<String>) -> Self {
        Self::new(VoiceErrorCode::TranscriptionFailed, message)
    }

    pub fn session_conflict(message: impl Into<String>) -> Self {
        Self::new(VoiceErrorCode::SessionConflict, message)
    }

    pub fn closed_encounter(message: impl Into<String>) -> Self {
        Self::new(VoiceErrorCode::SessionClosedEncounter, message)
    }

    pub fn internal(message: impl Into<String>) -> Self {
        Self::new(VoiceErrorCode::Internal, message)
    }
}

impl fmt::Display for VoiceError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.message)
    }
}

impl std::error::Error for VoiceError {}

/// Local speech-to-text engine behind `SpeechToTextPort`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum VoiceEngine {
    TinyAsr,
    WhisperCpp,
}

/// Closed allowlist of multilingual local speech-to-text models (Spanish-capable).
/// English-only `*.en` variants are strictly forbidden.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum VoiceModelId {
    #[serde(rename = "tinyasr_es")]
    TinyAsrEs,
    #[serde(rename = "small_q5_1")]
    SmallQ5_1,
    #[serde(rename = "large_v3_turbo_q5_0")]
    LargeV3TurboQ5_0,
}

impl VoiceModelId {
    pub const fn spec(self) -> &'static VoiceModelSpec {
        match self {
            Self::TinyAsrEs => &VOICE_MODEL_CATALOG[0],
            Self::SmallQ5_1 => &VOICE_MODEL_CATALOG[1],
            Self::LargeV3TurboQ5_0 => &VOICE_MODEL_CATALOG[2],
        }
    }

    pub const fn as_str(self) -> &'static str {
        match self {
            Self::TinyAsrEs => "tinyasr_es",
            Self::SmallQ5_1 => "small_q5_1",
            Self::LargeV3TurboQ5_0 => "large_v3_turbo_q5_0",
        }
    }

    pub fn parse_id(raw: &str) -> Result<Self, VoiceError> {
        match raw.trim() {
            "tinyasr_es" => Ok(Self::TinyAsrEs),
            "small_q5_1" => Ok(Self::SmallQ5_1),
            "large_v3_turbo_q5_0" => Ok(Self::LargeV3TurboQ5_0),
            other => {
                if looks_like_english_only_model(other) {
                    return Err(VoiceError::validation(
                        "Los modelos solo en inglés (*.en) están prohibidos. Use un modelo multilingüe para español.",
                    ));
                }
                Err(VoiceError::validation(
                    "Modelo de voz no permitido por el catálogo local multilingüe.",
                ))
            }
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct VoiceModelSpec {
    pub id: VoiceModelId,
    pub engine: VoiceEngine,
    pub label: &'static str,
    pub description: &'static str,
    pub filename: &'static str,
    pub url: &'static str,
    pub size_bytes: u64,
    pub sha256: &'static str,
    pub recommended_ram_gb: u16,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct TinyAsrArtifactSpec {
    pub archive_name: &'static str,
    pub extracted_name: &'static str,
    pub url: &'static str,
    pub compressed_size_bytes: u64,
    pub compressed_sha256: &'static str,
    pub max_extracted_bytes: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct WhisperCliSpec {
    pub tag: &'static str,
    pub archive_name: &'static str,
    pub url: &'static str,
    pub size_bytes: u64,
    pub sha256: &'static str,
}

/// Verified against Hugging Face API (`TelegramMessenger/TinyASR`) on 2026-12-30.
pub const TINYASR_ES_ASR_SPEC: TinyAsrArtifactSpec = TinyAsrArtifactSpec {
    archive_name: "en-es-it-pt.tzf.gz",
    extracted_name: "en-es-it-pt.tzf",
    url: "https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/en-es-it-pt.tzf.gz",
    compressed_size_bytes: 32_201_841,
    compressed_sha256: "7f2dcfcf16abd076769291aff538afa48ae08697c1ec69b90c7b9896f28b2e20",
    max_extracted_bytes: 128 * 1024 * 1024,
};

pub const TINYASR_ES_VAD_SPEC: TinyAsrArtifactSpec = TinyAsrArtifactSpec {
    archive_name: "silero_vad.onnx.gz",
    extracted_name: "silero_vad.onnx",
    url: "https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/silero_vad.onnx.gz",
    compressed_size_bytes: 1_936_861,
    compressed_sha256: "4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13",
    max_extracted_bytes: 16 * 1024 * 1024,
};

pub const TINYASR_ES_TOTAL_COMPRESSED_BYTES: u64 =
    TINYASR_ES_ASR_SPEC.compressed_size_bytes + TINYASR_ES_VAD_SPEC.compressed_size_bytes;

/// Verified against Hugging Face API and raw Git LFS pointers on 2026-12-30.
pub const VOICE_MODEL_CATALOG: [VoiceModelSpec; 3] = [
    VoiceModelSpec {
        id: VoiceModelId::TinyAsrEs,
        engine: VoiceEngine::TinyAsr,
        label: "TinyASR Español",
        description: "Motor puro en Rust en memoria RAM (~33 MiB comprimido, 0 archivos temporales en disco). Rápido e ideal para cualquier equipo.",
        filename: "en-es-it-pt.tzf",
        url: TINYASR_ES_ASR_SPEC.url,
        size_bytes: TINYASR_ES_TOTAL_COMPRESSED_BYTES,
        sha256: TINYASR_ES_ASR_SPEC.compressed_sha256,
        recommended_ram_gb: 2,
    },
    VoiceModelSpec {
        id: VoiceModelId::SmallQ5_1,
        engine: VoiceEngine::WhisperCpp,
        label: "Ligero (whisper.cpp)",
        description: "Alternativa multilingüe con soporte de español (~190 MB). Usa el motor local whisper-cli.",
        filename: "ggml-small-q5_1.bin",
        url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small-q5_1.bin",
        size_bytes: 190_085_487,
        sha256: "ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb",
        recommended_ram_gb: 4,
    },
    VoiceModelSpec {
        id: VoiceModelId::LargeV3TurboQ5_0,
        engine: VoiceEngine::WhisperCpp,
        label: "Preciso (terminología médica · whisper.cpp)",
        description: "Alternativa multilingüe con mayor precisión en fármacos y términos clínicos (~574 MB, ≥8 GB RAM).",
        filename: "ggml-large-v3-turbo-q5_0.bin",
        url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo-q5_0.bin",
        size_bytes: 574_041_195,
        sha256: "394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2",
        recommended_ram_gb: 8,
    },
];

/// Computes whether local voice transcription is ready without requiring `whisper-cli`
/// when an in-process TinyASR model is active.
pub const fn compute_voice_ready(
    active_model_id: Option<VoiceModelId>,
    sidecar_available: bool,
) -> bool {
    match active_model_id {
        Some(id) => match id.spec().engine {
            VoiceEngine::TinyAsr => true,
            VoiceEngine::WhisperCpp => sidecar_available,
        },
        None => false,
    }
}

/// Verified against GitHub Releases API (`ggml-org/whisper.cpp` tag `b5907`) on 2026-12-30.
pub const WHISPER_CLI_WIN_X64_SPEC: WhisperCliSpec = WhisperCliSpec {
    tag: "b5907",
    archive_name: "whisper-bin-x64.zip",
    url: "https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-x64.zip",
    size_bytes: 9_168_428,
    sha256: "ecca07b277d943e9b9f4712856a144b857271a6b333104e511e1988e80db582b",
};

fn looks_like_english_only_model(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    lower.ends_with(".en")
        || lower.ends_with(".en.bin")
        || lower.ends_with(".en.gguf")
        || lower.contains(".en-")
        || lower.contains(".en_")
}

/// Validates that a model filename has no traversal characters, is not an English-only
/// `*.en` variant, and matches one of the approved multilingual models exactly.
pub fn validate_model_filename_multilingual(filename: &str) -> Result<VoiceModelId, VoiceError> {
    if filename.is_empty()
        || filename.contains('\0')
        || filename.contains('/')
        || filename.contains('\\')
        || filename.contains("..")
    {
        return Err(VoiceError::validation("Nombre de modelo inválido."));
    }
    if looks_like_english_only_model(filename) {
        return Err(VoiceError::validation(
            "Los modelos solo en inglés (*.en) están prohibidos. Use un modelo multilingüe para español.",
        ));
    }
    VOICE_MODEL_CATALOG
        .iter()
        .find(|spec| spec.filename == filename)
        .map(|spec| spec.id)
        .ok_or_else(|| {
            VoiceError::validation(
                "Solo se admiten los modelos multilingües verificados del catálogo.",
            )
        })
}

fn extract_basename(path: &str) -> &str {
    path.rsplit(['/', '\\']).next().unwrap_or(path)
}

/// Builds the fixed, shell-free allowlist of arguments passed to `whisper-cli`.
/// Enforces Spanish language (`-l es`), clinical prompt, and multilingual-only model check.
pub fn build_whisper_cli_args(
    model_path: &str,
    wav_path: &str,
    prompt: &str,
) -> Result<Vec<String>, VoiceError> {
    if model_path.trim().is_empty() || model_path.contains('\0') {
        return Err(VoiceError::validation("Ruta de modelo inválida."));
    }
    if wav_path.trim().is_empty() || wav_path.contains('\0') {
        return Err(VoiceError::validation("Ruta de audio temporal inválida."));
    }
    let model_name = extract_basename(model_path);
    let model_id = validate_model_filename_multilingual(model_name)?;
    if model_id.spec().engine != VoiceEngine::WhisperCpp {
        return Err(VoiceError::validation(
            "El motor whisper-cli solo admite modelos de la familia whisper.cpp.",
        ));
    }
    let wav_lower = wav_path.to_ascii_lowercase();
    if !wav_lower.ends_with(".wav") {
        return Err(VoiceError::validation("El segmento temporal debe ser WAV."));
    }
    let effective_prompt = if prompt.trim().is_empty() {
        CLINICAL_SPANISH_PROMPT
    } else {
        prompt.trim()
    };
    if effective_prompt.contains('\0') {
        return Err(VoiceError::validation("Prompt clínico inválido."));
    }
    Ok(vec![
        "-m".to_owned(),
        model_path.to_owned(),
        "-f".to_owned(),
        wav_path.to_owned(),
        "-l".to_owned(),
        "es".to_owned(),
        "--prompt".to_owned(),
        effective_prompt.to_owned(),
        "-nt".to_owned(),
        "-np".to_owned(),
    ])
}

/// Removes well-known whisper.cpp silence hallucinations and normalizes whitespace.
pub fn sanitize_whisper_output(raw: &str) -> String {
    let mut cleaned = raw.to_owned();
    let artifacts = [
        "[BLANK_AUDIO]",
        "[blank_audio]",
        "[SILENCE]",
        "[Silence]",
        "[silence]",
        "(silencio)",
        "(Silencio)",
        "[silencio]",
        "[Silencio]",
        "(música)",
        "(Música)",
        "[música]",
        "[Música]",
        "[MUSIC]",
        "[Music]",
        "(music)",
        "(risas)",
        "[risas]",
        "(aplausos)",
        "[aplausos]",
        "♪",
    ];
    for token in artifacts {
        cleaned = cleaned.replace(token, " ");
    }
    let collapsed = cleaned.split_whitespace().collect::<Vec<_>>().join(" ");
    let trimmed_punct = collapsed.trim_matches(|c: char| matches!(c, ' ' | '\t' | '\r' | '\n'));
    if matches!(trimmed_punct, "." | "..." | "…" | "-" | "—") {
        return String::new();
    }
    trimmed_punct.to_owned()
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum VoiceMode {
    PushToTalk,
    Consultation,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum VoiceSessionStatus {
    Idle,
    Listening,
    Paused,
    Transcribing,
    Stopped,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum VoicePauseReason {
    Manual,
    SilenceTimeout,
    DurationLimitReached,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum VoiceTargetKind {
    Field,
    Consultation,
    Addendum,
    CommandPalette,
}

/// Anchors every voice session strictly to the active clinical/account context
/// so transcribed text can never spill into another patient or account.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceSessionScope {
    pub account_id: String,
    #[serde(default)]
    pub patient_id: Option<String>,
    #[serde(default)]
    pub encounter_id: Option<String>,
    #[serde(default)]
    pub target_id: Option<String>,
    pub target_kind: VoiceTargetKind,
}

impl VoiceSessionScope {
    pub fn validate_for_mode(&self, mode: VoiceMode) -> Result<(), VoiceError> {
        if self.account_id.trim().is_empty() {
            return Err(VoiceError::validation(
                "No hay cuenta activa para iniciar el dictado.",
            ));
        }
        if mode == VoiceMode::Consultation && self.target_kind != VoiceTargetKind::Consultation {
            return Err(VoiceError::validation(
                "«Modo consulta» solo puede iniciarse sobre una consulta clínica.",
            ));
        }
        if mode == VoiceMode::Consultation {
            let patient_ok = self
                .patient_id
                .as_deref()
                .is_some_and(|p| !p.trim().is_empty());
            if !patient_ok {
                return Err(VoiceError::validation(
                    "Modo consulta requiere un paciente activo.",
                ));
            }
        }
        if self.target_kind == VoiceTargetKind::CommandPalette {
            let has_patient = self
                .patient_id
                .as_deref()
                .is_some_and(|p| !p.trim().is_empty());
            let has_encounter = self
                .encounter_id
                .as_deref()
                .is_some_and(|e| !e.trim().is_empty());
            if has_patient || has_encounter {
                return Err(VoiceError::validation(
                    "La búsqueda rápida no debe vincularse a un paciente o atención específica.",
                ));
            }
        }
        if self.target_kind == VoiceTargetKind::Addendum {
            let enc_ok = self
                .encounter_id
                .as_deref()
                .is_some_and(|e| !e.trim().is_empty());
            if !enc_ok {
                return Err(VoiceError::validation(
                    "El dictado en adenda requiere una atención cerrada válida.",
                ));
            }
        }
        Ok(())
    }

    pub fn matches_scope(&self, other: &Self) -> bool {
        self.account_id == other.account_id
            && self.patient_id == other.patient_id
            && self.encounter_id == other.encounter_id
            && self.target_id == other.target_id
            && self.target_kind == other.target_kind
    }

    pub fn matches_encounter(&self, account_id: &str, encounter_id: &str) -> bool {
        self.account_id == account_id
            && self.encounter_id.as_deref() == Some(encounter_id)
            && self.target_kind != VoiceTargetKind::Addendum
    }

    pub fn matches_encounter_or_patient(
        &self,
        account_id: &str,
        patient_id: Option<&str>,
        encounter_id: &str,
        include_addenda: bool,
    ) -> bool {
        if self.account_id != account_id
            || (!include_addenda && self.target_kind == VoiceTargetKind::Addendum)
        {
            return false;
        }
        if self.encounter_id.as_deref() == Some(encounter_id) {
            return true;
        }
        self.encounter_id.is_none()
            && patient_id.is_some_and(|pid| !pid.trim().is_empty() && self.patient_id.as_deref() == Some(pid))
    }
}

/// Pure timer state machine enforcing `AI-O05`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceTimerState {
    pub mode: VoiceMode,
    pub elapsed_secs: u64,
    pub limit_secs: u64,
    pub hard_max_secs: u64,
    pub extension_step_secs: u64,
    pub near_limit_warn_secs: u64,
    pub consecutive_silence_secs: u64,
    pub silence_auto_pause_secs: u64,
    pub extensions_used: u32,
}

impl VoiceTimerState {
    pub fn new(mode: VoiceMode) -> Self {
        match mode {
            VoiceMode::Consultation => Self {
                mode,
                elapsed_secs: 0,
                limit_secs: CONSULTATION_BASE_SECS,
                hard_max_secs: CONSULTATION_HARD_MAX_SECS,
                extension_step_secs: CONSULTATION_EXTENSION_STEP_SECS,
                near_limit_warn_secs: CONSULTATION_NEAR_LIMIT_WARN_SECS,
                consecutive_silence_secs: 0,
                silence_auto_pause_secs: CONSULTATION_SILENCE_AUTO_PAUSE_SECS,
                extensions_used: 0,
            },
            VoiceMode::PushToTalk => Self {
                mode,
                elapsed_secs: 0,
                limit_secs: PTT_MAX_SECS,
                hard_max_secs: PTT_MAX_SECS,
                extension_step_secs: 0,
                near_limit_warn_secs: 30,
                consecutive_silence_secs: 0,
                silence_auto_pause_secs: PTT_SILENCE_AUTO_PAUSE_SECS,
                extensions_used: 0,
            },
        }
    }

    pub fn advance_elapsed_secs(&mut self, delta: u64) {
        self.elapsed_secs = self.elapsed_secs.saturating_add(delta).min(self.limit_secs);
    }

    pub fn record_silence_secs(&mut self, delta: u64) {
        self.consecutive_silence_secs = self.consecutive_silence_secs.saturating_add(delta);
    }

    pub fn reset_consecutive_silence(&mut self) {
        self.consecutive_silence_secs = 0;
    }

    pub fn can_extend(&self) -> bool {
        self.mode == VoiceMode::Consultation && self.limit_secs < self.hard_max_secs
    }

    pub fn extend(&mut self) -> Result<u64, VoiceError> {
        if self.mode != VoiceMode::Consultation {
            return Err(VoiceError::validation(
                "Solo «Modo consulta» admite extender la duración de la sesión.",
            ));
        }
        if self.limit_secs >= self.hard_max_secs {
            return Err(VoiceError::validation(
                "Se alcanzó el tope máximo de seguridad de 180 minutos para esta sesión.",
            ));
        }
        self.limit_secs = self
            .limit_secs
            .saturating_add(self.extension_step_secs)
            .min(self.hard_max_secs);
        self.extensions_used = self.extensions_used.saturating_add(1);
        Ok(self.limit_secs)
    }

    pub fn remaining_secs(&self) -> u64 {
        self.limit_secs.saturating_sub(self.elapsed_secs)
    }

    pub fn is_near_limit(&self) -> bool {
        self.mode == VoiceMode::Consultation
            && self.elapsed_secs < self.limit_secs
            && self.remaining_secs() <= self.near_limit_warn_secs
    }

    pub fn has_reached_limit(&self) -> bool {
        self.elapsed_secs >= self.limit_secs
    }

    pub fn should_auto_pause_silence(&self) -> bool {
        self.consecutive_silence_secs >= self.silence_auto_pause_secs
    }
}

/// Pure classifier trait decoupling VAD algorithm from the silence compressor.
pub trait VoiceActivityClassifier {
    fn is_voice_frame(&mut self, frame: &[i16; FRAME_SAMPLES]) -> bool;
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct VadCompressionConfig {
    /// Fixed ring-buffer pre-roll kept before speech onset (~240 ms).
    pub pre_roll_frames: usize,
    /// Trailing hangover frames kept after speech ends (~288 ms).
    pub hangover_frames: usize,
    /// Once this much compacted speech is buffered (~15 s), flush on a natural pause.
    pub min_speech_frames_for_pause_flush: usize,
    /// Natural pause duration (~1.2 s) used to cut a chunk when enough speech is buffered.
    pub pause_flush_silence_frames: usize,
    /// Prolonged pause (~4.0 s) flushes any valid utterance so short phrases appear quickly.
    pub long_pause_flush_silence_frames: usize,
    /// Hard cap per compacted chunk (~25 s, always <= 30 s).
    pub max_chunk_speech_frames: usize,
    /// Minimum voiced frames required to send a flushed utterance to whisper (~192 ms).
    pub min_utterance_frames: usize,
}

impl Default for VadCompressionConfig {
    fn default() -> Self {
        Self {
            pre_roll_frames: 15,                   // 240 ms
            hangover_frames: 18,                   // 288 ms
            min_speech_frames_for_pause_flush: 937, // ~14.99 s
            pause_flush_silence_frames: 75,         // 1.20 s
            long_pause_flush_silence_frames: 250,   // 4.00 s
            max_chunk_speech_frames: 1_562,         // ~24.99 s (ceiling <= 30 s)
            min_utterance_frames: 12,               // 192 ms
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CompactedSpeechChunk {
    pub samples: Vec<i16>,
    pub speech_frames: usize,
    pub kept_frames: usize,
    pub discarded_silence_frames: usize,
}

impl CompactedSpeechChunk {
    pub fn speech_ms(&self) -> u64 {
        (self.speech_frames as u64) * FRAME_DURATION_MS
    }

    pub fn discarded_silence_ms(&self) -> u64 {
        (self.discarded_silence_frames as u64) * FRAME_DURATION_MS
    }
}

/// Streaming silence-compressing VAD chunker.
/// Actively drops silence/non-voice frames while keeping bounded pre-roll/hangover
/// so 60+ minute consultations never accumulate audio in RAM or on disk.
pub struct SpeechChunker {
    config: VadCompressionConfig,
    pre_roll: VecDeque<[i16; FRAME_SAMPLES]>,
    active_samples: Vec<i16>,
    active_speech_frames: usize,
    active_kept_frames: usize,
    active_discarded_silence_frames: usize,
    hangover_remaining: usize,
    silence_since_voice_frames: usize,
    in_speech_burst: bool,
    pub total_speech_frames: u64,
    pub total_discarded_silence_frames: u64,
    pub consecutive_silence_frames: u64,
}

impl SpeechChunker {
    pub fn new(config: VadCompressionConfig) -> Self {
        let pre_roll_cap = config.pre_roll_frames;
        let max_samples = config.max_chunk_speech_frames * FRAME_SAMPLES;
        Self {
            config,
            pre_roll: VecDeque::with_capacity(pre_roll_cap),
            active_samples: Vec::with_capacity(max_samples.min(64 * 1024)),
            active_speech_frames: 0,
            active_kept_frames: 0,
            active_discarded_silence_frames: 0,
            hangover_remaining: 0,
            silence_since_voice_frames: 0,
            in_speech_burst: false,
            total_speech_frames: 0,
            total_discarded_silence_frames: 0,
            consecutive_silence_frames: 0,
        }
    }

    pub fn reset_consecutive_silence(&mut self) {
        self.consecutive_silence_frames = 0;
    }

    pub fn clear_pending_and_pre_roll(&mut self) {
        self.pre_roll.clear();
        self.active_samples.clear();
        self.active_speech_frames = 0;
        self.active_kept_frames = 0;
        self.active_discarded_silence_frames = 0;
        self.hangover_remaining = 0;
        self.silence_since_voice_frames = 0;
        self.in_speech_burst = false;
    }

    pub fn push_frame(
        &mut self,
        frame: &[i16; FRAME_SAMPLES],
        vad: &mut dyn VoiceActivityClassifier,
    ) -> Option<CompactedSpeechChunk> {
        let is_voice = vad.is_voice_frame(frame);
        if is_voice {
            self.total_speech_frames = self.total_speech_frames.saturating_add(1);
            self.consecutive_silence_frames = 0;
            self.silence_since_voice_frames = 0;
            self.hangover_remaining = self.config.hangover_frames;

            if !self.in_speech_burst {
                let reclaimed = self.pre_roll.len() as u64;
                if reclaimed > 0 {
                    self.total_discarded_silence_frames =
                        self.total_discarded_silence_frames.saturating_sub(reclaimed);
                    self.active_discarded_silence_frames =
                        self.active_discarded_silence_frames.saturating_sub(reclaimed as usize);
                }
                while let Some(pr) = self.pre_roll.pop_front() {
                    self.active_samples.extend_from_slice(&pr);
                    self.active_kept_frames += 1;
                }
                self.in_speech_burst = true;
            }
            self.active_samples.extend_from_slice(frame);
            self.active_speech_frames += 1;
            self.active_kept_frames += 1;

            if self.active_kept_frames >= self.config.max_chunk_speech_frames {
                return self.take_chunk();
            }
            return None;
        }

        // Non-voice / silence frame.
        self.consecutive_silence_frames = self.consecutive_silence_frames.saturating_add(1);
        self.silence_since_voice_frames = self.silence_since_voice_frames.saturating_add(1);

        if self.in_speech_burst && self.hangover_remaining > 0 {
            self.hangover_remaining -= 1;
            self.active_samples.extend_from_slice(frame);
            self.active_kept_frames += 1;
            if self.hangover_remaining == 0 {
                self.in_speech_burst = false;
                // Drop isolated sub-threshold clicks/pops immediately so repeated noise bursts
                // can never accumulate into a full 25 s chunk.
                if self.active_speech_frames < self.config.min_utterance_frames {
                    let dropped = self.active_kept_frames;
                    self.active_samples.clear();
                    self.total_discarded_silence_frames = self
                        .total_discarded_silence_frames
                        .saturating_add(dropped as u64);
                    self.active_discarded_silence_frames =
                        self.active_discarded_silence_frames.saturating_add(dropped);
                    self.active_speech_frames = 0;
                    self.active_kept_frames = 0;
                    return None;
                }
            }
            if self.active_kept_frames >= self.config.max_chunk_speech_frames {
                return self.take_chunk();
            }
            return None;
        }

        self.in_speech_burst = false;
        self.total_discarded_silence_frames = self.total_discarded_silence_frames.saturating_add(1);
        self.active_discarded_silence_frames += 1;

        if self.config.pre_roll_frames > 0 {
            if self.pre_roll.len() == self.config.pre_roll_frames {
                self.pre_roll.pop_front();
            }
            self.pre_roll.push_back(*frame);
        }

        let natural_pause_flush = self.active_speech_frames
            >= self.config.min_speech_frames_for_pause_flush
            && self.silence_since_voice_frames >= self.config.pause_flush_silence_frames;
        let long_pause_flush = self.active_speech_frames >= self.config.min_utterance_frames
            && self.silence_since_voice_frames >= self.config.long_pause_flush_silence_frames;
        if natural_pause_flush || long_pause_flush {
            return self.take_chunk();
        }

        None
    }

    /// Flushes any remaining voiced audio when stopping or pausing.
    /// Returns `None` for pure silence or sub-threshold noise bursts.
    pub fn flush_remaining(&mut self) -> Option<CompactedSpeechChunk> {
        self.pre_roll.clear();
        self.hangover_remaining = 0;
        self.in_speech_burst = false;
        self.silence_since_voice_frames = 0;
        if self.active_speech_frames < self.config.min_utterance_frames {
            self.active_samples.clear();
            self.active_speech_frames = 0;
            self.active_kept_frames = 0;
            self.active_discarded_silence_frames = 0;
            return None;
        }
        self.take_chunk()
    }

    fn take_chunk(&mut self) -> Option<CompactedSpeechChunk> {
        if self.active_speech_frames == 0 || self.active_samples.is_empty() {
            return None;
        }
        let samples = std::mem::take(&mut self.active_samples);
        let chunk = CompactedSpeechChunk {
            samples,
            speech_frames: self.active_speech_frames,
            kept_frames: self.active_kept_frames,
            discarded_silence_frames: self.active_discarded_silence_frames,
        };
        self.active_speech_frames = 0;
        self.active_kept_frames = 0;
        self.active_discarded_silence_frames = 0;
        self.hangover_remaining = 0;
        self.in_speech_burst = false;
        Some(chunk)
    }
}

/// Hexagonal port for local speech-to-text transcription.
pub trait SpeechToTextPort: Send + Sync {
    fn transcribe_pcm16_mono(
        &self,
        samples: &[i16],
        model_id: VoiceModelId,
        prompt: &str,
    ) -> Result<String, VoiceError>;
}

/// Stateful linear resampler preserving phase continuity across audio callbacks.
#[derive(Debug, Default, Clone)]
pub struct ResamplerState {
    fractional_pos: f64,
    prev_sample: Option<f32>,
}

impl ResamplerState {
    pub fn reset(&mut self) {
        self.fractional_pos = 0.0;
        self.prev_sample = None;
    }
}

/// Downmixes interleaved `f32` samples to mono and resamples to 16 kHz `i16` PCM.
pub fn downmix_and_resample_to_16khz_mono_i16(
    interleaved_f32: &[f32],
    channels: usize,
    input_sample_rate: u32,
    state: &mut ResamplerState,
    out: &mut Vec<i16>,
) {
    if interleaved_f32.is_empty() || channels == 0 || input_sample_rate == 0 {
        return;
    }
    let frames = interleaved_f32.len() / channels;
    if frames == 0 {
        return;
    }
    let mut mono = Vec::with_capacity(frames);
    let inv_ch = 1.0_f32 / (channels as f32);
    for chunk in interleaved_f32.chunks_exact(channels) {
        let sum: f32 = chunk.iter().copied().sum();
        mono.push((sum * inv_ch).clamp(-1.0, 1.0));
    }
    if input_sample_rate == SAMPLE_RATE_HZ {
        out.extend(mono.into_iter().map(f32_to_i16));
        return;
    }

    let step = (input_sample_rate as f64) / (SAMPLE_RATE_HZ as f64);
    let mut pos = state.fractional_pos;
    let total = mono.len() as f64;
    while pos < total {
        let idx = pos.floor() as isize;
        let frac = (pos - idx as f64) as f32;
        let s0 = if idx < 0 {
            state.prev_sample.unwrap_or(mono[0])
        } else {
            mono[idx as usize]
        };
        let next_idx = idx + 1;
        let s1 = if next_idx as usize >= mono.len() {
            mono[mono.len() - 1]
        } else if next_idx < 0 {
            state.prev_sample.unwrap_or(mono[0])
        } else {
            mono[next_idx as usize]
        };
        out.push(f32_to_i16(s0 + (s1 - s0) * frac));
        pos += step;
    }
    state.fractional_pos = pos - total;
    state.prev_sample = mono.last().copied();
}

#[inline]
fn f32_to_i16(sample: f32) -> i16 {
    (sample.clamp(-1.0, 1.0) * (i16::MAX as f32)).round() as i16
}

/// Encodes mono 16 kHz signed 16-bit PCM samples as a canonical RIFF/WAVE payload.
pub fn encode_wav_pcm16_mono_16khz(samples: &[i16]) -> Vec<u8> {
    let data_bytes = (samples.len() as u32).saturating_mul(2);
    let riff_size = 36_u32.saturating_add(data_bytes);
    let mut out = Vec::with_capacity(44 + data_bytes as usize);
    out.extend_from_slice(b"RIFF");
    out.extend_from_slice(&riff_size.to_le_bytes());
    out.extend_from_slice(b"WAVE");
    out.extend_from_slice(b"fmt ");
    out.extend_from_slice(&16_u32.to_le_bytes()); // PCM fmt chunk size
    out.extend_from_slice(&1_u16.to_le_bytes()); // PCM uncompressed
    out.extend_from_slice(&1_u16.to_le_bytes()); // Mono
    out.extend_from_slice(&SAMPLE_RATE_HZ.to_le_bytes());
    out.extend_from_slice(&(SAMPLE_RATE_HZ * 2).to_le_bytes()); // byte rate
    out.extend_from_slice(&2_u16.to_le_bytes()); // block align
    out.extend_from_slice(&16_u16.to_le_bytes()); // bits per sample
    out.extend_from_slice(b"data");
    out.extend_from_slice(&data_bytes.to_le_bytes());
    for &sample in samples {
        out.extend_from_slice(&sample.to_le_bytes());
    }
    out
}

/// Snapshot of active or paused voice session pushed over `nightingale:voice-state`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceSessionSnapshot {
    pub session_id: Option<String>,
    pub mode: Option<VoiceMode>,
    pub status: VoiceSessionStatus,
    pub pause_reason: Option<VoicePauseReason>,
    pub scope: Option<VoiceSessionScope>,
    pub model_id: Option<VoiceModelId>,
    pub elapsed_secs: u64,
    pub limit_secs: u64,
    pub hard_max_secs: u64,
    pub extension_step_secs: u64,
    pub extensions_used: u32,
    pub can_extend: bool,
    pub is_near_limit: bool,
    pub consecutive_silence_secs: u64,
    pub silence_auto_pause_secs: u64,
    pub speech_ms_total: u64,
    pub discarded_silence_ms_total: u64,
    pub segments_emitted: u64,
    pub pending_chunks: usize,
}

impl VoiceSessionSnapshot {
    pub fn idle() -> Self {
        Self {
            session_id: None,
            mode: None,
            status: VoiceSessionStatus::Idle,
            pause_reason: None,
            scope: None,
            model_id: None,
            elapsed_secs: 0,
            limit_secs: CONSULTATION_BASE_SECS,
            hard_max_secs: CONSULTATION_HARD_MAX_SECS,
            extension_step_secs: CONSULTATION_EXTENSION_STEP_SECS,
            extensions_used: 0,
            can_extend: false,
            is_near_limit: false,
            consecutive_silence_secs: 0,
            silence_auto_pause_secs: CONSULTATION_SILENCE_AUTO_PAUSE_SECS,
            speech_ms_total: 0,
            discarded_silence_ms_total: 0,
            segments_emitted: 0,
            pending_chunks: 0,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceTranscriptSegmentEvent {
    pub session_id: String,
    pub sequence: u64,
    pub scope: VoiceSessionScope,
    pub text: String,
    pub speech_ms: u64,
    pub compressed_silence_ms: u64,
    pub emitted_at_ms: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceDownloadProgressEvent {
    pub target: String,
    pub phase: String,
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
    pub percent: u8,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceErrorEvent {
    pub session_id: Option<String>,
    pub scope: Option<VoiceSessionScope>,
    pub code: VoiceErrorCode,
    pub message: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceModelInfo {
    pub id: VoiceModelId,
    pub engine: VoiceEngine,
    pub bundled: bool,
    pub label: String,
    pub description: String,
    pub filename: String,
    pub size_bytes: u64,
    pub recommended_ram_gb: u16,
    pub installed: bool,
    pub active: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceStatusView {
    pub ready: bool,
    pub installing: bool,
    pub active_engine: Option<VoiceEngine>,
    pub sidecar_available: bool,
    pub sidecar_source: Option<String>,
    pub microphone_available: bool,
    pub active_model_id: Option<VoiceModelId>,
    pub models: Vec<VoiceModelInfo>,
    pub session: VoiceSessionSnapshot,
    pub consent_notice: String,
}
