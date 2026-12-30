//! `WhisperSidecarAdapter` invoking `whisper-cli` via `tauri-plugin-shell 2.6.0`
//! purely from Rust (zero `shell:*` capabilities exposed to the WebView).
//! Every audio segment is written to an RAII `EphemeralWavGuard` and wiped on drop.

use super::domain::{
    CLINICAL_SPANISH_PROMPT, SpeechToTextPort, VoiceError, VoiceModelId,
    build_whisper_cli_args, sanitize_whisper_output,
};
use super::ephemeral::{EphemeralWavGuard, voice_models_dir, voice_tmp_dir};
use super::installer::{WhisperBinaryLocation, resolve_whisper_cli};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};
use tauri_plugin_shell::ShellExt;
use tauri_plugin_shell::process::CommandEvent;

/// Maximum time allowed for transcribing a single compacted <=30 s speech chunk.
const TRANSCRIBE_TIMEOUT: Duration = Duration::from_secs(90);
/// Hard cap on stdout bytes retained from a single chunk to bound memory.
const MAX_STDOUT_BYTES: usize = 1024 * 1024;
/// Brief wait after killing a sidecar process so Windows releases file locks before WAV wipe.
const KILL_WAIT_TIMEOUT: Duration = Duration::from_millis(500);

pub struct WhisperSidecarAdapter {
    app: AppHandle,
    cancel_flag: Arc<AtomicBool>,
}

impl WhisperSidecarAdapter {
    pub fn new(app: AppHandle, cancel_flag: Arc<AtomicBool>) -> Self {
        Self { app, cancel_flag }
    }

    /// Transcribes one compacted 16 kHz mono PCM16 speech chunk offline.
    /// Removes the ephemeral WAV immediately via RAII drop guard even on error or cancel.
    pub fn transcribe_chunk(
        &self,
        samples: &[i16],
        model_id: VoiceModelId,
        prompt: &str,
    ) -> Result<String, VoiceError> {
        if samples.is_empty() {
            return Ok(String::new());
        }
        if self.cancel_flag.load(Ordering::Relaxed) {
            return Ok(String::new());
        }

        let app_data_dir = self
            .app
            .path()
            .app_data_dir()
            .map_err(|_| VoiceError::internal("No se pudo resolver el directorio local de la app."))?;
        let model_path = voice_models_dir(&app_data_dir).join(model_id.spec().filename);
        if !model_path.is_file() {
            return Err(VoiceError::model_not_installed(
                "El modelo local de voz aún no está instalado. Actívelo desde la configuración de voz.",
            ));
        }
        let exe_dir = std::env::current_exe()
            .ok()
            .and_then(|p| p.parent().map(Path::to_path_buf));
        let Some(binary) = resolve_whisper_cli(&app_data_dir, exe_dir.as_deref()) else {
            return Err(VoiceError::sidecar_unavailable(
                "El motor local whisper-cli no está instalado todavía. Complete la activación en 1 clic.",
            ));
        };

        let tmp_dir = voice_tmp_dir(&app_data_dir);
        let wav_guard = EphemeralWavGuard::write_pcm16_wav(&tmp_dir, samples)?;
        let effective_prompt = if prompt.trim().is_empty() {
            CLINICAL_SPANISH_PROMPT
        } else {
            prompt
        };
        let model_str = path_to_utf8(&model_path)?;
        let wav_str = path_to_utf8(wav_guard.path())?;
        let args = build_whisper_cli_args(&model_str, &wav_str, effective_prompt)?;

        let result = tauri::async_runtime::block_on(self.run_sidecar_async(&binary, &args));
        // Explicitly drop guard before returning so the temp WAV is wiped immediately.
        drop(wav_guard);
        result
    }

    async fn run_sidecar_async(
        &self,
        binary: &WhisperBinaryLocation,
        args: &[String],
    ) -> Result<String, VoiceError> {
        let shell = self.app.shell();
        let command = match binary {
            WhisperBinaryLocation::BundledSidecar { sidecar_name, dir } => {
                let mut cmd = shell
                    .sidecar(sidecar_name)
                    .map_err(|_| VoiceError::sidecar_unavailable("No se pudo preparar el sidecar whisper-cli."))?;
                if let Some(d) = dir {
                    cmd = cmd.current_dir(d);
                }
                cmd
            }
            WhisperBinaryLocation::LocalPath(path) => {
                let mut cmd = shell.command(path);
                if let Some(parent) = path.parent() {
                    cmd = cmd.current_dir(parent);
                }
                cmd
            }
        };

        let (mut rx, child) = command
            .args(args)
            .kill_on_drop(true)
            .spawn()
            .map_err(|_| {
                VoiceError::sidecar_unavailable(
                    "No se pudo iniciar el motor local whisper-cli.",
                )
            })?;

        let started = Instant::now();
        let mut stdout_bytes: Vec<u8> = Vec::new();
        let mut exit_code: Option<i32> = None;
        let mut terminated = false;
        let mut child_opt = Some(child);

        while !terminated {
            if self.cancel_flag.load(Ordering::Relaxed) {
                if let Some(c) = child_opt.take() {
                    let _ = c.kill();
                    await_child_termination(&mut rx).await;
                }
                return Ok(String::new());
            }
            if started.elapsed() >= TRANSCRIBE_TIMEOUT {
                if let Some(c) = child_opt.take() {
                    let _ = c.kill();
                    await_child_termination(&mut rx).await;
                }
                return Err(VoiceError::transcription_failed(
                    "La transcripción local excedió el tiempo máximo de espera.",
                ));
            }
            match tokio::time::timeout(Duration::from_millis(120), rx.recv()).await {
                Ok(Some(CommandEvent::Stdout(line))) => {
                    if stdout_bytes.len().saturating_add(line.len()).saturating_add(1) <= MAX_STDOUT_BYTES {
                        stdout_bytes.extend_from_slice(&line);
                        stdout_bytes.push(b'\n');
                    }
                }
                Ok(Some(CommandEvent::Stderr(_))) => {
                    // Intentionally ignored to avoid leaking paths or clinical content to logs.
                }
                Ok(Some(CommandEvent::Error(_))) => {
                    if let Some(c) = child_opt.take() {
                        let _ = c.kill();
                        await_child_termination(&mut rx).await;
                    }
                    return Err(VoiceError::transcription_failed(
                        "Error al leer la salida de transcripción local.",
                    ));
                }
                Ok(Some(CommandEvent::Terminated(payload))) => {
                    exit_code = payload.code;
                    terminated = true;
                }
                Ok(None) => {
                    terminated = true;
                }
                Ok(Some(_)) => {}
                Err(_) => {
                    // Poll timeout: loop checks cancellation and TRANSCRIBE_TIMEOUT.
                }
            }
        }

        // Wait cleanly if child wasn't killed.
        drop(child_opt);

        if exit_code != Some(0) {
            return Err(VoiceError::transcription_failed(
                "El motor whisper-cli no pudo transcribir este fragmento de audio.",
            ));
        }

        let raw = String::from_utf8_lossy(&stdout_bytes);
        Ok(sanitize_whisper_output(&raw))
    }
}

impl SpeechToTextPort for WhisperSidecarAdapter {
    fn transcribe_pcm16_mono(
        &self,
        samples: &[i16],
        model_id: VoiceModelId,
        prompt: &str,
    ) -> Result<String, VoiceError> {
        self.transcribe_chunk(samples, model_id, prompt)
    }
}

fn path_to_utf8(path: &Path) -> Result<String, VoiceError> {
    path.to_str()
        .map(str::to_owned)
        .ok_or_else(|| VoiceError::validation("La ruta local contiene caracteres no compatibles."))
}

async fn await_child_termination(rx: &mut tauri::async_runtime::Receiver<CommandEvent>) {
    let deadline = Instant::now() + KILL_WAIT_TIMEOUT;
    while Instant::now() < deadline {
        match tokio::time::timeout(Duration::from_millis(50), rx.recv()).await {
            Ok(Some(CommandEvent::Terminated(_))) | Ok(None) => return,
            Ok(Some(_)) => {}
            Err(_) => {}
        }
    }
}

pub fn model_file_path(app_data_dir: &Path, model_id: VoiceModelId) -> PathBuf {
    voice_models_dir(app_data_dir).join(model_id.spec().filename)
}
