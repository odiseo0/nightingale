//! Managed Tauri voice session orchestrator.
//! Coordinates native capture (`cpal`), real-time silence-compressing VAD (`earshot`),
//! bounded background transcription (`whisper-cli`), «Modo consulta» timer/extensions
//! (`AI-O04`/`AI-O05`), push events (`nightingale:voice-*`), and guaranteed temp cleanup.

use super::capture::{AudioCaptureHandle, CaptureEvent, is_microphone_available};
use super::domain::{
    CLINICAL_SPANISH_PROMPT, CONSULTATION_CONSENT_NOTICE, CompactedSpeechChunk, FRAME_DURATION_MS,
    SpeechChunker, SpeechToTextPort, VadCompressionConfig, VoiceDownloadProgressEvent, VoiceEngine,
    VoiceError, VoiceErrorCode, VoiceErrorEvent, VoiceMode, VoiceModelId, VoicePauseReason,
    VoiceSessionScope, VoiceSessionSnapshot, VoiceSessionStatus, VoiceStatusView,
    VoiceTimerState, VoiceTranscriptSegmentEvent, compute_voice_ready,
};
use super::ephemeral::{
    purge_ephemeral_voice_dir, purge_ephemeral_voice_dir_with_options, voice_tmp_dir,
};
use super::installer::{
    install_model_and_sidecar_if_missing, list_model_info, load_voice_config, remove_model_file,
    resolve_tinyasr_model_paths, resolve_whisper_cli, save_voice_config, sweep_stale_staging_dirs,
};
use super::tinyasr_adapter::{TinyAsrAdapter, TinyAsrCache};
use super::vad::EarshotVad;
use super::whisper_sidecar::WhisperSidecarAdapter;
use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::mpsc::{self, RecvTimeoutError, TryRecvError};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager};
use uuid::Uuid;

pub const VOICE_STATE_EVENT: &str = "nightingale:voice-state";
pub const VOICE_SEGMENT_EVENT: &str = "nightingale:voice-segment";
pub const VOICE_DOWNLOAD_PROGRESS_EVENT: &str = "nightingale:voice-download-progress";
pub const VOICE_ERROR_EVENT: &str = "nightingale:voice-error";

/// Bounded chunk queue between VAD thread and Whisper worker (~4 compacted chunks max).
const CHUNK_QUEUE_CAPACITY: usize = 4;

struct ActiveSessionInner {
    session_id: String,
    scope: VoiceSessionScope,
    model_id: VoiceModelId,
    status: VoiceSessionStatus,
    pause_reason: Option<VoicePauseReason>,
    timer: VoiceTimerState,
    speech_ms_total: u64,
    discarded_silence_ms_total: u64,
    segments_emitted: u64,
    pending_chunks: Arc<AtomicUsize>,
    stop_flag: Arc<AtomicBool>,
    cancel_flag: Arc<AtomicBool>,
    paused_flag: Arc<AtomicBool>,
    flush_flag: Arc<AtomicBool>,
    reset_silence_flag: Arc<AtomicBool>,
    capture: Option<AudioCaptureHandle>,
    vad_thread: Option<JoinHandle<()>>,
    worker_thread: Option<JoinHandle<()>>,
    timer_thread: Option<JoinHandle<()>>,
}

impl ActiveSessionInner {
    fn snapshot(&self) -> VoiceSessionSnapshot {
        let pending = self.pending_chunks.load(Ordering::Relaxed);
        let status = match self.status {
            VoiceSessionStatus::Stopped if pending > 0 => VoiceSessionStatus::Transcribing,
            other => other,
        };
        VoiceSessionSnapshot {
            session_id: Some(self.session_id.clone()),
            mode: Some(self.timer.mode),
            status,
            pause_reason: self.pause_reason,
            scope: Some(self.scope.clone()),
            model_id: Some(self.model_id),
            elapsed_secs: self.timer.elapsed_secs,
            limit_secs: self.timer.limit_secs,
            hard_max_secs: self.timer.hard_max_secs,
            extension_step_secs: self.timer.extension_step_secs,
            extensions_used: self.timer.extensions_used,
            can_extend: self.timer.can_extend(),
            is_near_limit: self.timer.is_near_limit(),
            consecutive_silence_secs: self.timer.consecutive_silence_secs,
            silence_auto_pause_secs: self.timer.silence_auto_pause_secs,
            speech_ms_total: self.speech_ms_total,
            discarded_silence_ms_total: self.discarded_silence_ms_total,
            segments_emitted: self.segments_emitted,
            pending_chunks: pending,
        }
    }
}

struct DrainingEntry {
    session_id: String,
    scope: VoiceSessionScope,
    snapshot: VoiceSessionSnapshot,
    cancel_flag: Arc<AtomicBool>,
}

#[derive(Default)]
struct ManagerState {
    session: Option<ActiveSessionInner>,
    /// Tracks detached draining sessions so logout/switch/close/invalidate can always cancel them.
    draining: Vec<DrainingEntry>,
    installing: bool,
    starting: bool,
    stopping_count: usize,
    abort_epoch: u64,
}

#[derive(Clone, Default)]
pub struct VoiceManager {
    state: Arc<Mutex<ManagerState>>,
    tinyasr_cache: Arc<TinyAsrCache>,
}

struct ResetBool<'a> {
    state: &'a Arc<Mutex<ManagerState>>,
    field: fn(&mut ManagerState) -> &mut bool,
}

impl Drop for ResetBool<'_> {
    fn drop(&mut self) {
        if let Ok(mut g) = self.state.lock() {
            *(self.field)(&mut g) = false;
        }
    }
}

struct FinishDraining {
    state: Arc<Mutex<ManagerState>>,
    session_id: Option<String>,
    decrement_stopping: bool,
}

impl Drop for FinishDraining {
    fn drop(&mut self) {
        if let Ok(mut g) = self.state.lock() {
            if let Some(id) = self.session_id.as_deref() {
                g.draining.retain(|entry| entry.session_id != id);
            }
            if self.decrement_stopping {
                g.stopping_count = g.stopping_count.saturating_sub(1);
            }
        }
    }
}

impl VoiceManager {
    pub fn current_session_info(&self) -> Result<Option<(VoiceMode, VoiceSessionScope)>, VoiceError> {
        let guard = self
            .state
            .lock()
            .map_err(|_| VoiceError::internal("Estado de voz no disponible."))?;
        Ok(guard
            .session
            .as_ref()
            .map(|s| (s.timer.mode, s.scope.clone())))
    }

    pub fn get_status(
        &self,
        app: &AppHandle,
        active_account_id: Option<&str>,
    ) -> Result<VoiceStatusView, VoiceError> {
        let app_data_dir = app
            .path()
            .app_data_dir()
            .map_err(|_| VoiceError::internal("No se pudo resolver el directorio local de la app."))?;
        let resource_dir = app.path().resource_dir().ok();
        let exe_dir = std::env::current_exe()
            .ok()
            .and_then(|p| p.parent().map(Path::to_path_buf));
        let sidecar = resolve_whisper_cli(&app_data_dir, exe_dir.as_deref());
        let (models, active_model_id) = list_model_info(&app_data_dir, resource_dir.as_deref());
        let mic = is_microphone_available();
        let (installing, session) = {
            let guard = self
                .state
                .lock()
                .map_err(|_| VoiceError::internal("Estado de voz no disponible."))?;
            let snap = guard
                .session
                .as_ref()
                .filter(|s| active_account_id.is_some_and(|acc| acc == s.scope.account_id))
                .map(ActiveSessionInner::snapshot)
                .or_else(|| {
                    guard
                        .draining
                        .iter()
                        .rev()
                        .find(|entry| {
                            !entry.cancel_flag.load(Ordering::Relaxed)
                                && active_account_id.is_some_and(|acc| acc == entry.scope.account_id)
                        })
                        .map(|entry| entry.snapshot.clone())
                })
                .unwrap_or_else(VoiceSessionSnapshot::idle);
            (guard.installing, snap)
        };

        Ok(VoiceStatusView {
            ready: compute_voice_ready(active_model_id, sidecar.is_some()),
            installing,
            active_engine: active_model_id.map(|id| id.spec().engine),
            sidecar_available: sidecar.is_some(),
            sidecar_source: sidecar.as_ref().map(|s| s.source_label().to_owned()),
            microphone_available: mic,
            system_ram_gb: detect_system_ram_gb(),
            active_model_id,
            models,
            session,
            consent_notice: CONSULTATION_CONSENT_NOTICE.to_owned(),
        })
    }

    pub fn select_model(
        &self,
        app: &AppHandle,
        model_id: VoiceModelId,
        active_account_id: Option<&str>,
    ) -> Result<VoiceStatusView, VoiceError> {
        {
            let guard = self
                .state
                .lock()
                .map_err(|_| VoiceError::internal("Estado de voz no disponible."))?;
            if guard.installing || guard.starting || guard.stopping_count > 0 {
                return Err(VoiceError::session_conflict(
                    "Espera a que finalice la operación de voz en curso antes de cambiar de modelo.",
                ));
            }
            let busy = guard.session.as_ref().is_some_and(|s| {
                matches!(
                    s.status,
                    VoiceSessionStatus::Listening
                        | VoiceSessionStatus::Paused
                        | VoiceSessionStatus::Transcribing
                )
            });
            if busy {
                return Err(VoiceError::session_conflict(
                    "Detén la sesión de voz activa antes de cambiar de modelo.",
                ));
            }
        }
        let app_data_dir = app
            .path()
            .app_data_dir()
            .map_err(|_| VoiceError::internal("No se pudo resolver el directorio local de la app."))?;
        let resource_dir = app.path().resource_dir().ok();
        let (models, _) = list_model_info(&app_data_dir, resource_dir.as_deref());
        let installed = models.iter().any(|m| m.id == model_id && m.installed);
        if !installed {
            return Err(VoiceError::model_not_installed(
                "El modelo seleccionado todavía no está descargado.",
            ));
        }
        let mut cfg = load_voice_config(&app_data_dir);
        cfg.active_model_id = Some(model_id);
        save_voice_config(&app_data_dir, &cfg)?;
        if model_id.spec().engine == VoiceEngine::WhisperCpp {
            self.tinyasr_cache.evict();
        }
        self.get_status(app, active_account_id)
    }

    pub fn remove_model(
        &self,
        app: &AppHandle,
        model_id: VoiceModelId,
        active_account_id: Option<&str>,
    ) -> Result<VoiceStatusView, VoiceError> {
        {
            let guard = self
                .state
                .lock()
                .map_err(|_| VoiceError::internal("Estado de voz no disponible."))?;
            if guard.installing || guard.starting || guard.stopping_count > 0 {
                return Err(VoiceError::session_conflict(
                    "Espera a que finalice la operación de voz en curso antes de eliminar este modelo.",
                ));
            }
            let busy = guard.session.as_ref().is_some_and(|s| {
                s.model_id == model_id
                    && matches!(
                        s.status,
                        VoiceSessionStatus::Listening
                            | VoiceSessionStatus::Paused
                            | VoiceSessionStatus::Transcribing
                    )
            });
            if busy {
                return Err(VoiceError::session_conflict(
                    "Detén la sesión de voz activa antes de eliminar este modelo.",
                ));
            }
        }
        let app_data_dir = app
            .path()
            .app_data_dir()
            .map_err(|_| VoiceError::internal("No se pudo resolver el directorio local de la app."))?;
        let resource_dir = app.path().resource_dir().ok();
        remove_model_file(&app_data_dir, resource_dir.as_deref(), model_id)?;
        if model_id.spec().engine == VoiceEngine::TinyAsr {
            self.tinyasr_cache.evict();
        }
        self.get_status(app, active_account_id)
    }

    pub async fn install_model(
        &self,
        app: &AppHandle,
        model_id: VoiceModelId,
    ) -> Result<(), VoiceError> {
        {
            let mut guard = self
                .state
                .lock()
                .map_err(|_| VoiceError::internal("Estado de voz no disponible."))?;
            if guard.installing || guard.starting || guard.stopping_count > 0 {
                return Err(VoiceError::session_conflict(
                    "Espera a que finalice la operación de voz en curso antes de instalar otro modelo.",
                ));
            }
            let busy = guard.session.as_ref().is_some_and(|s| {
                matches!(
                    s.status,
                    VoiceSessionStatus::Listening
                        | VoiceSessionStatus::Paused
                        | VoiceSessionStatus::Transcribing
                )
            });
            if busy {
                return Err(VoiceError::session_conflict(
                    "Detén la sesión de voz activa antes de instalar o reparar un modelo.",
                ));
            }
            guard.installing = true;
        }
        let _reset = ResetBool {
            state: &self.state,
            field: |g| &mut g.installing,
        };

        let app_data_dir = app
            .path()
            .app_data_dir()
            .map_err(|_| VoiceError::internal("No se pudo resolver el directorio local de la app."))?;
        let resource_dir = app.path().resource_dir().ok();
        let exe_dir = std::env::current_exe()
            .ok()
            .and_then(|p| p.parent().map(Path::to_path_buf));
        let app_for_emit = app.clone();
        let result = install_model_and_sidecar_if_missing(
            &app_data_dir,
            resource_dir.as_deref(),
            exe_dir.as_deref(),
            model_id,
            move |progress: VoiceDownloadProgressEvent| {
                let _ = app_for_emit.emit(VOICE_DOWNLOAD_PROGRESS_EVENT, progress);
            },
        )
        .await;
        if result.is_ok() && model_id.spec().engine == VoiceEngine::TinyAsr {
            // Ensure subsequent sessions load newly installed/repaired weights from disk.
            self.tinyasr_cache.evict();
        }
        result
    }

    pub fn start_session(
        &self,
        app: &AppHandle,
        mode: VoiceMode,
        scope: VoiceSessionScope,
        requested_model_id: Option<VoiceModelId>,
    ) -> Result<VoiceSessionSnapshot, VoiceError> {
        scope.validate_for_mode(mode)?;

        let start_epoch = {
            let mut guard = self
                .state
                .lock()
                .map_err(|_| VoiceError::internal("Estado de voz no disponible."))?;
            if guard.installing {
                return Err(VoiceError::session_conflict(
                    "Espera a que finalice la instalación del modelo de voz.",
                ));
            }
            if guard.starting || guard.stopping_count > 0 {
                return Err(VoiceError::session_conflict(
                    "Otra operación de voz está iniciando o finalizando. Intenta en un instante.",
                ));
            }
            if let Some(existing) = &guard.session
                && matches!(
                    existing.status,
                    VoiceSessionStatus::Listening
                        | VoiceSessionStatus::Paused
                        | VoiceSessionStatus::Transcribing
                )
            {
                return Err(VoiceError::session_conflict(
                    "Ya existe una sesión de voz activa o en pausa. Detén la sesión actual antes de iniciar otra.",
                ));
            }
            guard.starting = true;
            guard.abort_epoch
        };
        let _reset_starting = ResetBool {
            state: &self.state,
            field: |g| &mut g.starting,
        };

        let app_data_dir = app
            .path()
            .app_data_dir()
            .map_err(|_| VoiceError::internal("No se pudo resolver el directorio local de la app."))?;
        let resource_dir = app.path().resource_dir().ok();
        let exe_dir = std::env::current_exe()
            .ok()
            .and_then(|p| p.parent().map(Path::to_path_buf));

        let (models, default_model) = list_model_info(&app_data_dir, resource_dir.as_deref());
        let model_id = match requested_model_id {
            Some(id) => {
                if !models.iter().any(|m| m.id == id && m.installed) {
                    return Err(VoiceError::model_not_installed(
                        "El modelo solicitado no está instalado en este equipo.",
                    ));
                }
                id
            }
            None => default_model.ok_or_else(|| {
                VoiceError::model_not_installed(
                    "Instala un modelo multilingüe de voz antes de comenzar a dictar.",
                )
            })?,
        };

        let session_id = Uuid::now_v7().to_string();
        let stop_flag = Arc::new(AtomicBool::new(false));
        let cancel_flag = Arc::new(AtomicBool::new(false));
        let paused_flag = Arc::new(AtomicBool::new(false));
        let flush_flag = Arc::new(AtomicBool::new(false));
        let reset_silence_flag = Arc::new(AtomicBool::new(false));
        let pending_chunks = Arc::new(AtomicUsize::new(0));
        let next_sequence = Arc::new(AtomicU64::new(1));

        let stt: Box<dyn SpeechToTextPort + Send> = match model_id.spec().engine {
            VoiceEngine::TinyAsr => {
                let paths = resolve_tinyasr_model_paths(&app_data_dir, resource_dir.as_deref())
                    .ok_or_else(|| {
                        VoiceError::model_not_installed(
                            "El dictado por voz aún no está disponible. Actívalo desde la configuración de voz.",
                        )
                    })?;
                Box::new(TinyAsrAdapter::new(
                    Arc::clone(&self.tinyasr_cache),
                    paths.asr_path,
                    paths.vad_path,
                    Arc::clone(&cancel_flag),
                ))
            }
            VoiceEngine::WhisperCpp => {
                if resolve_whisper_cli(&app_data_dir, exe_dir.as_deref()).is_none() {
                    return Err(VoiceError::sidecar_unavailable(
                        "Falta completar la instalación de voz para esta opción. Actívala en 1 clic.",
                    ));
                }
                Box::new(WhisperSidecarAdapter::new(
                    app.clone(),
                    Arc::clone(&cancel_flag),
                ))
            }
        };

        // Sweep any orphaned temp files before starting a new session.
        purge_temp_preserving_active_download(app, &self.state);

        let (capture, frame_rx) = AudioCaptureHandle::start()?;
        let (chunk_tx, chunk_rx) = mpsc::sync_channel::<CompactedSpeechChunk>(CHUNK_QUEUE_CAPACITY);

        let shared_state = Arc::clone(&self.state);
        let vad_thread = match spawn_vad_thread(
            app.clone(),
            Arc::clone(&shared_state),
            session_id.clone(),
            frame_rx,
            chunk_tx,
            Arc::clone(&stop_flag),
            Arc::clone(&cancel_flag),
            Arc::clone(&paused_flag),
            Arc::clone(&flush_flag),
            Arc::clone(&reset_silence_flag),
            Arc::clone(&pending_chunks),
        ) {
            Ok(h) => h,
            Err(err) => {
                capture.stop();
                return Err(err);
            }
        };

        let worker_thread = match spawn_stt_worker_thread(
            app.clone(),
            Arc::clone(&shared_state),
            session_id.clone(),
            scope.clone(),
            model_id,
            stt,
            chunk_rx,
            Arc::clone(&cancel_flag),
            Arc::clone(&pending_chunks),
            Arc::clone(&next_sequence),
        ) {
            Ok(h) => h,
            Err(err) => {
                cancel_flag.store(true, Ordering::Relaxed);
                stop_flag.store(true, Ordering::Relaxed);
                capture.stop();
                let _ = vad_thread.join();
                return Err(err);
            }
        };

        let timer_thread = match spawn_timer_thread(
            app.clone(),
            Arc::clone(&shared_state),
            session_id.clone(),
            Arc::clone(&stop_flag),
            Arc::clone(&paused_flag),
            Arc::clone(&flush_flag),
        ) {
            Ok(h) => h,
            Err(err) => {
                cancel_flag.store(true, Ordering::Relaxed);
                stop_flag.store(true, Ordering::Relaxed);
                capture.stop();
                let _ = vad_thread.join();
                let _ = worker_thread.join();
                return Err(err);
            }
        };

        let inner = ActiveSessionInner {
            session_id: session_id.clone(),
            scope,
            model_id,
            status: VoiceSessionStatus::Listening,
            pause_reason: None,
            timer: VoiceTimerState::new(mode),
            speech_ms_total: 0,
            discarded_silence_ms_total: 0,
            segments_emitted: 0,
            pending_chunks,
            stop_flag,
            cancel_flag,
            paused_flag,
            flush_flag,
            reset_silence_flag,
            capture: Some(capture),
            vad_thread: Some(vad_thread),
            worker_thread: Some(worker_thread),
            timer_thread: Some(timer_thread),
        };
        let snapshot = inner.snapshot();

        let aborted = {
            let mut guard = self
                .state
                .lock()
                .map_err(|_| VoiceError::internal("Estado de voz no disponible."))?;
            if guard.abort_epoch != start_epoch {
                Some(inner)
            } else {
                guard.session = Some(inner);
                None
            }
        };

        if let Some(stale) = aborted {
            abort_session_threads(stale);
            purge_orphaned_voice_temp_dir(app);
            return Err(VoiceError::session_conflict(
                "La sesión de voz fue cancelada por un cambio de estado.",
            ));
        }

        emit_state(app, &snapshot);
        Ok(snapshot)
    }

    pub fn pause_session(&self, app: &AppHandle, reason: VoicePauseReason) -> Result<VoiceSessionSnapshot, VoiceError> {
        let snapshot = {
            let mut guard = self
                .state
                .lock()
                .map_err(|_| VoiceError::internal("Estado de voz no disponible."))?;
            let Some(session) = guard.session.as_mut() else {
                return Err(VoiceError::validation("No hay sesión de voz activa."));
            };
            if session.status != VoiceSessionStatus::Listening {
                return Ok(session.snapshot());
            }
            session.status = VoiceSessionStatus::Paused;
            session.pause_reason = Some(reason);
            if let Some(capture) = session.capture.as_ref() {
                capture.set_paused(true);
            }
            session.paused_flag.store(true, Ordering::Relaxed);
            session.flush_flag.store(true, Ordering::Relaxed);
            session.snapshot()
        };
        emit_state(app, &snapshot);
        Ok(snapshot)
    }

    pub fn resume_session(&self, app: &AppHandle) -> Result<VoiceSessionSnapshot, VoiceError> {
        let snapshot = {
            let mut guard = self
                .state
                .lock()
                .map_err(|_| VoiceError::internal("Estado de voz no disponible."))?;
            let Some(session) = guard.session.as_mut() else {
                return Err(VoiceError::validation("No hay sesión de voz en pausa."));
            };
            if session.status != VoiceSessionStatus::Paused {
                return Ok(session.snapshot());
            }
            if session.timer.has_reached_limit() {
                return Err(VoiceError::validation(
                    "Se alcanzó el tiempo configurado. Añade +15 min para continuar.",
                ));
            }
            session.status = VoiceSessionStatus::Listening;
            session.pause_reason = None;
            session.timer.reset_consecutive_silence();
            session.reset_silence_flag.store(true, Ordering::Relaxed);
            session.paused_flag.store(false, Ordering::Relaxed);
            if let Some(capture) = session.capture.as_ref() {
                capture.set_paused(false);
            }
            session.snapshot()
        };
        emit_state(app, &snapshot);
        Ok(snapshot)
    }

    pub fn extend_session(
        &self,
        app: &AppHandle,
        resume_if_paused_at_limit: bool,
    ) -> Result<VoiceSessionSnapshot, VoiceError> {
        let snapshot = {
            let mut guard = self
                .state
                .lock()
                .map_err(|_| VoiceError::internal("Estado de voz no disponible."))?;
            let Some(session) = guard.session.as_mut() else {
                return Err(VoiceError::validation("No hay sesión de «Modo consulta» activa."));
            };
            if !matches!(
                session.status,
                VoiceSessionStatus::Listening | VoiceSessionStatus::Paused
            ) {
                return Err(VoiceError::validation(
                    "Solo se puede extender una sesión activa o en pausa.",
                ));
            }
            session.timer.extend()?;
            if resume_if_paused_at_limit
                && session.status == VoiceSessionStatus::Paused
                && session.pause_reason == Some(VoicePauseReason::DurationLimitReached)
            {
                session.status = VoiceSessionStatus::Listening;
                session.pause_reason = None;
                session.timer.reset_consecutive_silence();
                session.reset_silence_flag.store(true, Ordering::Relaxed);
                session.paused_flag.store(false, Ordering::Relaxed);
                if let Some(capture) = session.capture.as_ref() {
                    capture.set_paused(false);
                }
            }
            session.snapshot()
        };
        emit_state(app, &snapshot);
        Ok(snapshot)
    }

    /// Stops capture. When `discard_pending == false` (user clicked Stop), drains
    /// remaining buffered frames cleanly through VAD + Whisper while keeping the
    /// session registered in `draining` so logout/switch/close/invalidate can still cancel it.
    pub async fn stop_session(
        &self,
        app: &AppHandle,
        discard_pending: bool,
    ) -> Result<VoiceSessionSnapshot, VoiceError> {
        let detached = {
            let mut guard = self
                .state
                .lock()
                .map_err(|_| VoiceError::internal("Estado de voz no disponible."))?;
            if discard_pending {
                guard.abort_epoch = guard.abort_epoch.wrapping_add(1);
                for entry in &guard.draining {
                    entry.cancel_flag.store(true, Ordering::Relaxed);
                }
            }
            let taken = guard.session.take();
            if let Some(ref s) = taken {
                guard.stopping_count = guard.stopping_count.saturating_add(1);
                let mut drain_snap = s.snapshot();
                drain_snap.status = VoiceSessionStatus::Transcribing;
                guard.draining.push(DrainingEntry {
                    session_id: s.session_id.clone(),
                    scope: s.scope.clone(),
                    snapshot: drain_snap,
                    cancel_flag: Arc::clone(&s.cancel_flag),
                });
            }
            taken
        };
        let Some(mut session) = detached else {
            emit_idle_if_no_session(app, &self.state);
            return Ok(VoiceSessionSnapshot::idle());
        };
        let finish_guard = FinishDraining {
            state: Arc::clone(&self.state),
            session_id: Some(session.session_id.clone()),
            decrement_stopping: true,
        };

        if discard_pending {
            session.cancel_flag.store(true, Ordering::Relaxed);
            session.paused_flag.store(true, Ordering::Relaxed);
        } else {
            session.status = VoiceSessionStatus::Transcribing;
            emit_state(app, &session.snapshot());
        }

        let app_clone = app.clone();
        let state_clone = Arc::clone(&self.state);
        let final_snapshot = tokio::task::spawn_blocking(move || {
            let _finish = finish_guard;
            session.stop_flag.store(true, Ordering::Relaxed);
            if let Some(capture) = session.capture.take() {
                capture.stop();
            }
            if let Some(t) = session.timer_thread.take() {
                let _ = t.join();
            }
            if let Some(v) = session.vad_thread.take() {
                let _ = v.join();
            }
            if let Some(w) = session.worker_thread.take() {
                let _ = w.join();
            }
            purge_temp_preserving_active_download(&app_clone, &state_clone);
            VoiceSessionSnapshot::idle()
        })
        .await
        .map_err(|_| VoiceError::internal("No se pudo finalizar la sesión de voz."))?;

        emit_idle_if_no_session(app, &self.state);
        Ok(final_snapshot)
    }

    /// Immediate synchronous abort & wipe (for `RunEvent::Exit`).
    pub fn abort_and_purge(&self, app: &AppHandle) {
        let (detached, finish_guard) = self.take_for_abort();
        if let Some(session) = detached {
            abort_session_threads(session);
        }
        purge_orphaned_voice_temp_dir(app);
        drop(finish_guard);
        emit_idle_if_no_session(app, &self.state);
    }

    /// Immediate async abort & wipe off Tokio worker threads (for logout/switch/revocation).
    pub async fn abort_and_purge_async(&self, app: &AppHandle) {
        let (detached, finish_guard) = self.take_for_abort();
        let app_clone = app.clone();
        let state_clone = Arc::clone(&self.state);
        let _ = tokio::task::spawn_blocking(move || {
            let _finish = finish_guard;
            if let Some(session) = detached {
                abort_session_threads(session);
            }
            purge_temp_preserving_active_download(&app_clone, &state_clone);
        })
        .await;
        emit_idle_if_no_session(app, &self.state);
    }

    /// Atomically bumps `abort_epoch`, cancels ALL draining sessions, and detaches active session.
    fn take_for_abort(&self) -> (Option<ActiveSessionInner>, FinishDraining) {
        let Ok(mut guard) = self.state.lock() else {
            return (
                None,
                FinishDraining {
                    state: Arc::clone(&self.state),
                    session_id: None,
                    decrement_stopping: false,
                },
            );
        };
        guard.abort_epoch = guard.abort_epoch.wrapping_add(1);
        for entry in &guard.draining {
            entry.cancel_flag.store(true, Ordering::Relaxed);
        }
        let session = guard.session.take();
        let session_id = session.as_ref().map(|s| s.session_id.clone());
        let decrement_stopping = session.is_some();
        if decrement_stopping {
            guard.stopping_count = guard.stopping_count.saturating_add(1);
        }
        (
            session,
            FinishDraining {
                state: Arc::clone(&self.state),
                session_id,
                decrement_stopping,
            },
        )
    }

    pub fn abort_if_encounter(
        &self,
        app: &AppHandle,
        account_id: &str,
        patient_id: Option<&str>,
        encounter_id: &str,
        include_addenda: bool,
    ) {
        let (detached, finish_guard, cancelled_draining) = {
            let Ok(mut guard) = self.state.lock() else {
                return;
            };
            let mut cancelled_any = false;
            for entry in &guard.draining {
                if entry.scope.matches_encounter_or_patient(
                    account_id,
                    patient_id,
                    encounter_id,
                    include_addenda,
                ) {
                    entry.cancel_flag.store(true, Ordering::Relaxed);
                    cancelled_any = true;
                }
            }
            let matches_active = guard.session.as_ref().is_some_and(|s| {
                s.scope.matches_encounter_or_patient(
                    account_id,
                    patient_id,
                    encounter_id,
                    include_addenda,
                )
            });
            if matches_active {
                guard.abort_epoch = guard.abort_epoch.wrapping_add(1);
                let session = guard.session.take();
                guard.stopping_count = guard.stopping_count.saturating_add(1);
                let fg = FinishDraining {
                    state: Arc::clone(&self.state),
                    session_id: session.as_ref().map(|s| s.session_id.clone()),
                    decrement_stopping: true,
                };
                (session, Some(fg), cancelled_any)
            } else {
                (None, None, cancelled_any)
            }
        };

        if let Some(session) = detached {
            abort_session_threads(session);
            purge_temp_preserving_active_download(app, &self.state);
            drop(finish_guard);
            emit_idle_if_no_session(app, &self.state);
        } else if cancelled_draining {
            purge_temp_preserving_active_download(app, &self.state);
        }
    }
}

fn abort_session_threads(mut session: ActiveSessionInner) {
    session.cancel_flag.store(true, Ordering::Relaxed);
    session.stop_flag.store(true, Ordering::Relaxed);
    session.paused_flag.store(true, Ordering::Relaxed);
    if let Some(capture) = session.capture.take() {
        capture.stop();
    }
    if let Some(t) = session.timer_thread.take() {
        let _ = t.join();
    }
    if let Some(v) = session.vad_thread.take() {
        let _ = v.join();
    }
    if let Some(w) = session.worker_thread.take() {
        let _ = w.join();
    }
}

#[allow(clippy::too_many_arguments)]
fn spawn_vad_thread(
    app: AppHandle,
    state: Arc<Mutex<ManagerState>>,
    session_id: String,
    frame_rx: mpsc::Receiver<CaptureEvent>,
    chunk_tx: mpsc::SyncSender<CompactedSpeechChunk>,
    stop_flag: Arc<AtomicBool>,
    cancel_flag: Arc<AtomicBool>,
    paused_flag: Arc<AtomicBool>,
    flush_flag: Arc<AtomicBool>,
    reset_silence_flag: Arc<AtomicBool>,
    pending_chunks: Arc<AtomicUsize>,
) -> Result<JoinHandle<()>, VoiceError> {
    thread::Builder::new()
        .name("ng-voice-vad".to_owned())
        .spawn(move || {
            let mut vad = EarshotVad::new();
            let mut chunker = SpeechChunker::new(VadCompressionConfig::default());

            let enqueue_chunk = |chunk: CompactedSpeechChunk| {
                if cancel_flag.load(Ordering::Relaxed) {
                    return;
                }
                let speech_ms = chunk.speech_ms();
                pending_chunks.fetch_add(1, Ordering::Relaxed);
                let mut pending_chunk = chunk;
                loop {
                    if cancel_flag.load(Ordering::Relaxed) {
                        pending_chunks.fetch_sub(1, Ordering::Relaxed);
                        return;
                    }
                    match chunk_tx.try_send(pending_chunk) {
                        Ok(()) => {
                            if let Ok(mut guard) = state.lock()
                                && let Some(s) = guard.session.as_mut()
                                && s.session_id == session_id
                            {
                                s.speech_ms_total = s.speech_ms_total.saturating_add(speech_ms);
                            }
                            return;
                        }
                        Err(mpsc::TrySendError::Full(returned)) => {
                            if cancel_flag.load(Ordering::Relaxed) {
                                pending_chunks.fetch_sub(1, Ordering::Relaxed);
                                return;
                            }
                            pending_chunk = returned;
                            thread::sleep(Duration::from_millis(25));
                        }
                        Err(mpsc::TrySendError::Disconnected(_)) => {
                            pending_chunks.fetch_sub(1, Ordering::Relaxed);
                            return;
                        }
                    }
                }
            };

            let sync_silence_counters = |chunker: &SpeechChunker, update_consecutive: bool| {
                let silence_secs =
                    (chunker.consecutive_silence_frames.saturating_mul(FRAME_DURATION_MS)) / 1000;
                let discarded_ms =
                    chunker.total_discarded_silence_frames.saturating_mul(FRAME_DURATION_MS);
                if let Ok(mut guard) = state.lock()
                    && let Some(s) = guard.session.as_mut()
                    && s.session_id == session_id
                {
                    if update_consecutive {
                        s.timer.consecutive_silence_secs = silence_secs;
                    }
                    s.discarded_silence_ms_total = discarded_ms;
                }
            };

            let drain_buffered_frames =
                |chunker: &mut SpeechChunker, vad: &mut EarshotVad| -> Option<String> {
                    loop {
                        match frame_rx.try_recv() {
                            Ok(CaptureEvent::Frame(frame)) => {
                                if let Some(chunk) = chunker.push_frame(&frame, vad) {
                                    enqueue_chunk(chunk);
                                }
                            }
                            Ok(CaptureEvent::DeviceError(msg)) => return Some(msg),
                            Err(TryRecvError::Empty) | Err(TryRecvError::Disconnected) => {
                                return None;
                            }
                        }
                    }
                };

            // On unrecoverable device failure/disconnect, stop cleanly and track the
            // detached session in `draining`/`stopping_count` until timer/worker finish
            // and temp audio is purged (never leave resumable dead threads or uncancelable workers).
            let end_on_device_error = |message: &str| {
                stop_flag.store(true, Ordering::Relaxed);
                paused_flag.store(true, Ordering::Relaxed);
                let drained = {
                    let Ok(mut guard) = state.lock() else {
                        return;
                    };
                    if let Some(s) = guard.session.as_ref()
                        && s.session_id == session_id
                    {
                        let taken = guard.session.take();
                        let fg = if let Some(ref inner) = taken {
                            guard.stopping_count = guard.stopping_count.saturating_add(1);
                            let mut drain_snap = inner.snapshot();
                            drain_snap.status = VoiceSessionStatus::Transcribing;
                            guard.draining.push(DrainingEntry {
                                session_id: inner.session_id.clone(),
                                scope: inner.scope.clone(),
                                snapshot: drain_snap,
                                cancel_flag: Arc::clone(&inner.cancel_flag),
                            });
                            Some(FinishDraining {
                                state: Arc::clone(&state),
                                session_id: Some(inner.session_id.clone()),
                                decrement_stopping: true,
                            })
                        } else {
                            None
                        };
                        let sc = taken.as_ref().map(|s| s.scope.clone());
                        Some((taken, fg, sc))
                    } else {
                        None
                    }
                };
                if let Some((Some(s), fg, scope)) = drained {
                    let app_err = app.clone();
                    emit_error(
                        &app_err,
                        Some(session_id.clone()),
                        scope,
                        VoiceErrorCode::AudioDevice,
                        message,
                    );
                    type ErrDrainPayload =
                        Arc<Mutex<Option<(ActiveSessionInner, Option<FinishDraining>)>>>;
                    let drain_payload: ErrDrainPayload = Arc::new(Mutex::new(Some((s, fg))));
                    let drain_for_thread = Arc::clone(&drain_payload);
                    let app_for_thread = app_err.clone();
                    let state_for_thread = Arc::clone(&state);
                    let state_for_inline = Arc::clone(&state);
                    let run_cleanup = move |app_target: &AppHandle, state_target: &Arc<Mutex<ManagerState>>, payload: &ErrDrainPayload| {
                        let maybe = payload.lock().ok().and_then(|mut opt| opt.take());
                        if let Some((mut inner, finish_guard)) = maybe {
                            // Drop our own handle without self-joining.
                            let _ = inner.vad_thread.take();
                            if let Some(capture) = inner.capture.take() {
                                capture.stop();
                            }
                            if let Some(t) = inner.timer_thread.take() {
                                let _ = t.join();
                            }
                            if let Some(w) = inner.worker_thread.take() {
                                let _ = w.join();
                            }
                            purge_temp_preserving_active_download(app_target, state_target);
                            // Release `stopping_count`/`draining` BEFORE advertising `idle`.
                            drop(finish_guard);
                            emit_idle_if_no_session(app_target, state_target);
                        }
                    };
                    let cleanup_fn = run_cleanup;
                    if thread::Builder::new()
                        .name("ng-voice-err-drain".to_owned())
                        .spawn(move || cleanup_fn(&app_for_thread, &state_for_thread, &drain_for_thread))
                        .is_err()
                    {
                        cleanup_fn(&app_err, &state_for_inline, &drain_payload);
                    }
                }
            };

            let mut pending_device_error: Option<&'static str> = None;
            loop {
                if cancel_flag.load(Ordering::Relaxed) {
                    chunker.clear_pending_and_pre_roll();
                    break;
                }

                if reset_silence_flag.swap(false, Ordering::Relaxed) {
                    chunker.reset_consecutive_silence();
                    sync_silence_counters(&chunker, true);
                }

                if flush_flag.swap(false, Ordering::Relaxed) {
                    let dev_err = drain_buffered_frames(&mut chunker, &mut vad);
                    if let Some(chunk) = chunker.flush_remaining() {
                        enqueue_chunk(chunk);
                    }
                    sync_silence_counters(&chunker, false);
                    chunker.clear_pending_and_pre_roll();
                    chunker.reset_consecutive_silence();
                    vad.reset();
                    if dev_err.is_some() {
                        pending_device_error = Some(
                            "El micrófono dejó de responder durante la captura. La transcripción previa se conserva en pantalla.",
                        );
                        break;
                    }
                }

                if stop_flag.load(Ordering::Relaxed) {
                    if !cancel_flag.load(Ordering::Relaxed) {
                        let _ = drain_buffered_frames(&mut chunker, &mut vad);
                        if let Some(chunk) = chunker.flush_remaining() {
                            enqueue_chunk(chunk);
                        }
                        sync_silence_counters(&chunker, false);
                    }
                    break;
                }

                match frame_rx.recv_timeout(Duration::from_millis(50)) {
                    Ok(CaptureEvent::Frame(frame)) => {
                        if paused_flag.load(Ordering::Relaxed) {
                            continue;
                        }
                        if reset_silence_flag.swap(false, Ordering::Relaxed) {
                            chunker.reset_consecutive_silence();
                            sync_silence_counters(&chunker, true);
                        }
                        if let Some(chunk) = chunker.push_frame(&frame, &mut vad) {
                            enqueue_chunk(chunk);
                        }
                        sync_silence_counters(&chunker, true);
                    }
                    Ok(CaptureEvent::DeviceError(_)) => {
                        if let Some(chunk) = chunker.flush_remaining() {
                            enqueue_chunk(chunk);
                        }
                        sync_silence_counters(&chunker, false);
                        pending_device_error = Some(
                            "El micrófono dejó de responder durante la captura. La transcripción previa se conserva en pantalla.",
                        );
                        break;
                    }
                    Err(RecvTimeoutError::Timeout) => {}
                    Err(RecvTimeoutError::Disconnected) => {
                        if !cancel_flag.load(Ordering::Relaxed) {
                            if let Some(chunk) = chunker.flush_remaining() {
                                enqueue_chunk(chunk);
                            }
                            sync_silence_counters(&chunker, false);
                        }
                        if !stop_flag.load(Ordering::Relaxed) && !cancel_flag.load(Ordering::Relaxed) {
                            pending_device_error = Some(
                                "Se desconectó el micrófono durante la sesión. La transcripción previa se conserva en pantalla.",
                            );
                        }
                        break;
                    }
                }
            }
            // Drop `chunk_tx` BEFORE running `end_on_device_error` so worker EOF is guaranteed
            // even if `ng-voice-err-drain` thread spawn fails and cleanup runs inline.
            drop(chunk_tx);
            if let Some(msg) = pending_device_error {
                end_on_device_error(msg);
            }
        })
        .map_err(|_| VoiceError::internal("No se pudo iniciar el procesador local VAD."))
}

#[allow(clippy::too_many_arguments)]
fn spawn_stt_worker_thread(
    app: AppHandle,
    state: Arc<Mutex<ManagerState>>,
    session_id: String,
    scope: VoiceSessionScope,
    model_id: VoiceModelId,
    stt: Box<dyn SpeechToTextPort + Send>,
    chunk_rx: mpsc::Receiver<CompactedSpeechChunk>,
    cancel_flag: Arc<AtomicBool>,
    pending_chunks: Arc<AtomicUsize>,
    next_sequence: Arc<AtomicU64>,
) -> Result<JoinHandle<()>, VoiceError> {
    thread::Builder::new()
        .name("ng-voice-stt".to_owned())
        .spawn(move || {
            stt.warm_up();
            while let Ok(mut chunk) = chunk_rx.recv() {
                if cancel_flag.load(Ordering::Relaxed) {
                    chunk.samples.fill(0);
                    pending_chunks.fetch_sub(1, Ordering::Relaxed);
                    continue;
                }
                let speech_ms = chunk.speech_ms();
                let compressed_silence_ms = chunk.discarded_silence_ms();
                let result =
                    stt.transcribe_pcm16_mono(&chunk.samples, model_id, CLINICAL_SPANISH_PROMPT);
                chunk.samples.fill(0);
                pending_chunks.fetch_sub(1, Ordering::Relaxed);

                if cancel_flag.load(Ordering::Relaxed) {
                    continue;
                }

                match result {
                    Ok(text) if !text.is_empty() => {
                        let sequence = next_sequence.fetch_add(1, Ordering::Relaxed);
                        if let Ok(mut guard) = state.lock()
                            && let Some(s) = guard.session.as_mut()
                            && s.session_id == session_id
                        {
                            s.segments_emitted = s.segments_emitted.saturating_add(1);
                        }
                        let emitted_at_ms = SystemTime::now()
                            .duration_since(UNIX_EPOCH)
                            .map(|d| d.as_millis() as i64)
                            .unwrap_or(0);
                        let _ = app.emit(
                            VOICE_SEGMENT_EVENT,
                            VoiceTranscriptSegmentEvent {
                                session_id: session_id.clone(),
                                sequence,
                                scope: scope.clone(),
                                text,
                                speech_ms,
                                compressed_silence_ms,
                                emitted_at_ms,
                            },
                        );
                    }
                    Ok(_) => {}
                    Err(err) => {
                        emit_error(
                            &app,
                            Some(session_id.clone()),
                            Some(scope.clone()),
                            err.code,
                            &err.message,
                        );
                    }
                }
            }
        })
        .map_err(|_| VoiceError::internal("No se pudo iniciar el trabajador local de transcripción."))
}

fn spawn_timer_thread(
    app: AppHandle,
    state: Arc<Mutex<ManagerState>>,
    session_id: String,
    stop_flag: Arc<AtomicBool>,
    paused_flag: Arc<AtomicBool>,
    flush_flag: Arc<AtomicBool>,
) -> Result<JoinHandle<()>, VoiceError> {
    thread::Builder::new()
        .name("ng-voice-timer".to_owned())
        .spawn(move || {
            while !stop_flag.load(Ordering::Relaxed) {
                for _ in 0..10 {
                    if stop_flag.load(Ordering::Relaxed) {
                        return;
                    }
                    thread::sleep(Duration::from_millis(100));
                }
                let maybe_snapshot = {
                    let Ok(mut guard) = state.lock() else {
                        return;
                    };
                    let Some(session) = guard.session.as_mut() else {
                        return;
                    };
                    if session.session_id != session_id {
                        return;
                    }
                    if session.status != VoiceSessionStatus::Listening {
                        None
                    } else {
                        session.timer.advance_elapsed_secs(1);
                        if session.timer.has_reached_limit() {
                            session.status = VoiceSessionStatus::Paused;
                            session.pause_reason = Some(VoicePauseReason::DurationLimitReached);
                            if let Some(capture) = session.capture.as_ref() {
                                capture.set_paused(true);
                            }
                            paused_flag.store(true, Ordering::Relaxed);
                            flush_flag.store(true, Ordering::Relaxed);
                        } else if session.timer.should_auto_pause_silence() {
                            session.status = VoiceSessionStatus::Paused;
                            session.pause_reason = Some(VoicePauseReason::SilenceTimeout);
                            if let Some(capture) = session.capture.as_ref() {
                                capture.set_paused(true);
                            }
                            paused_flag.store(true, Ordering::Relaxed);
                            flush_flag.store(true, Ordering::Relaxed);
                        }
                        Some(session.snapshot())
                    }
                };
                if let Some(snap) = maybe_snapshot {
                    emit_state(&app, &snap);
                }
            }
        })
        .map_err(|_| VoiceError::internal("No se pudo iniciar el temporizador de sesión de voz."))
}

fn emit_state(app: &AppHandle, snapshot: &VoiceSessionSnapshot) {
    let _ = app.emit(VOICE_STATE_EVENT, snapshot);
}

fn emit_idle_if_no_session(app: &AppHandle, state: &Arc<Mutex<ManagerState>>) {
    let no_session = state.lock().map(|g| g.session.is_none()).unwrap_or(true);
    if no_session {
        emit_state(app, &VoiceSessionSnapshot::idle());
    }
}

fn purge_temp_preserving_active_download(app: &AppHandle, state: &Arc<Mutex<ManagerState>>) {
    let installing = state.lock().map(|g| g.installing).unwrap_or(false);
    if let Ok(app_data_dir) = app.path().app_data_dir() {
        purge_ephemeral_voice_dir_with_options(&voice_tmp_dir(&app_data_dir), installing);
    }
}

fn emit_error(
    app: &AppHandle,
    session_id: Option<String>,
    scope: Option<VoiceSessionScope>,
    code: VoiceErrorCode,
    message: &str,
) {
    let _ = app.emit(
        VOICE_ERROR_EVENT,
        VoiceErrorEvent {
            session_id,
            scope,
            code,
            message: message.to_owned(),
        },
    );
}

pub fn purge_orphaned_voice_temp_dir(app: &AppHandle) {
    if let Ok(app_data_dir) = app.path().app_data_dir() {
        purge_ephemeral_voice_dir(&voice_tmp_dir(&app_data_dir));
        sweep_stale_staging_dirs(&app_data_dir);
    }
}

pub fn stop_and_purge_ephemeral_audio(app: &AppHandle) {
    if let Some(manager) = app.try_state::<VoiceManager>() {
        manager.abort_and_purge(app);
    } else {
        purge_orphaned_voice_temp_dir(app);
    }
}

pub async fn stop_and_purge_ephemeral_audio_async(app: &AppHandle) {
    if let Some(manager) = app.try_state::<VoiceManager>() {
        manager.abort_and_purge_async(app).await;
    } else {
        purge_orphaned_voice_temp_dir(app);
    }
}

pub fn stop_session_for_encounter(
    app: &AppHandle,
    account_id: &str,
    patient_id: Option<&str>,
    encounter_id: &str,
    include_addenda: bool,
) {
    if let Some(manager) = app.try_state::<VoiceManager>() {
        manager.abort_if_encounter(app, account_id, patient_id, encounter_id, include_addenda);
    }
}

fn detect_system_ram_gb() -> Option<u16> {
    #[cfg(target_os = "windows")]
    {
        #[repr(C)]
        struct MemoryStatusEx {
            dw_length: u32,
            dw_memory_load: u32,
            ull_total_phys: u64,
            ull_avail_phys: u64,
            ull_total_page_file: u64,
            ull_avail_page_file: u64,
            ull_total_virtual: u64,
            ull_avail_virtual: u64,
            ull_avail_extended_virtual: u64,
        }
        #[link(name = "kernel32")]
        unsafe extern "system" {
            fn GlobalMemoryStatusEx(lp_buffer: *mut MemoryStatusEx) -> i32;
        }
        let mut status = MemoryStatusEx {
            dw_length: std::mem::size_of::<MemoryStatusEx>() as u32,
            dw_memory_load: 0,
            ull_total_phys: 0,
            ull_avail_phys: 0,
            ull_total_page_file: 0,
            ull_avail_page_file: 0,
            ull_total_virtual: 0,
            ull_avail_virtual: 0,
            ull_avail_extended_virtual: 0,
        };
        // SAFETY: `status` is initialized with its exact `dw_length` before calling Win32 API.
        let ok = unsafe { GlobalMemoryStatusEx(&mut status) };
        if ok != 0 && status.ull_total_phys > 0 {
            let gb = ((status.ull_total_phys as f64) / (1024.0 * 1024.0 * 1024.0)).round();
            return Some((gb.max(1.0) as u64).min(u16::MAX as u64) as u16);
        }
        None
    }
    #[cfg(target_os = "linux")]
    {
        let meminfo = std::fs::read_to_string("/proc/meminfo").ok()?;
        let line = meminfo.lines().find(|l| l.starts_with("MemTotal:"))?;
        let kb: u64 = line.split_whitespace().nth(1)?.parse().ok()?;
        if kb == 0 {
            return None;
        }
        let gb = ((kb as f64) / (1024.0 * 1024.0)).round();
        Some((gb.max(1.0) as u64).min(u16::MAX as u64) as u16)
    }
    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    {
        None
    }
}
