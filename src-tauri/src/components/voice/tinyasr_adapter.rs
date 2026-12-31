//! In-process pure-Rust `TinyAsrAdapter` backed by `dkaraush/tinyasr`
//! (pinned rev `c2e03f26442ab2e4b9e14c3919a85eede2f86d84`).
//! Runs 100% in RAM with zero temporary WAV files on disk and wipes the
//! transient `f32` audio buffer immediately after feeding `Transcription::push`.

use super::domain::{
    CLINICAL_SPANISH_PROMPT, SpeechToTextPort, VoiceEngine, VoiceError, VoiceModelId,
    sanitize_whisper_output,
};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

struct CachedTinyAsr {
    asr_path: PathBuf,
    vad_path: PathBuf,
    models: Arc<tinyasr::Models>,
}

#[derive(Default)]
struct CacheState {
    generation: u64,
    entry: Option<CachedTinyAsr>,
}

/// Process-wide cache keeping the loaded INT4 Zipformer + Silero VAD model in RAM
/// until explicitly evicted on model removal, reinstall, or engine switch.
#[derive(Default)]
pub struct TinyAsrCache {
    cached: Mutex<CacheState>,
}

impl TinyAsrCache {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn get_or_load(
        &self,
        asr_path: &Path,
        vad_path: &Path,
    ) -> Result<Arc<tinyasr::Models>, VoiceError> {
        let captured_gen = {
            let guard = self
                .cached
                .lock()
                .map_err(|_| VoiceError::internal("Caché local de voz no disponible."))?;
            if let Some(entry) = guard.entry.as_ref()
                && entry.asr_path == asr_path
                && entry.vad_path == vad_path
            {
                return Ok(Arc::clone(&entry.models));
            }
            guard.generation
        };

        // Load outside the mutex so status queries or eviction never stall on disk I/O.
        let mut models = tinyasr::Models::load_file(asr_path, vad_path).map_err(|_| {
            VoiceError::integrity_mismatch(
                "No se pudieron cargar los archivos locales de voz.",
            )
        })?;
        let threads = std::thread::available_parallelism()
            .map(|n| n.get() / 2)
            .unwrap_or(2)
            .clamp(1, 4);
        models.set_threads(threads);
        let arc = Arc::new(models);

        let mut guard = self
            .cached
            .lock()
            .map_err(|_| VoiceError::internal("Caché local de voz no disponible."))?;
        // Never resurrect an entry if `evict()` ran while loading from disk.
        if guard.generation == captured_gen {
            guard.entry = Some(CachedTinyAsr {
                asr_path: asr_path.to_path_buf(),
                vad_path: vad_path.to_path_buf(),
                models: Arc::clone(&arc),
            });
        }
        Ok(arc)
    }

    pub fn evict(&self) {
        if let Ok(mut guard) = self.cached.lock() {
            guard.generation = guard.generation.wrapping_add(1);
            guard.entry = None;
        }
    }

    /// Validates that downloaded files load cleanly and expose Spanish (`"es"`).
    pub fn validate_files(asr_path: &Path, vad_path: &Path) -> Result<(), VoiceError> {
        let models = tinyasr::Models::load_file(asr_path, vad_path).map_err(|_| {
            VoiceError::integrity_mismatch(
                "Los archivos de voz descargados no son válidos.",
            )
        })?;
        tinyasr::Transcription::new(&models, "es", tinyasr::DEFAULT_BEAM).map_err(|_| {
            VoiceError::integrity_mismatch(
                "El paquete de voz instalado no incluye soporte de español.",
            )
        })?;
        Ok(())
    }
}

pub struct TinyAsrAdapter {
    cache: Arc<TinyAsrCache>,
    asr_path: PathBuf,
    vad_path: PathBuf,
    cancel_flag: Arc<AtomicBool>,
}

impl TinyAsrAdapter {
    pub fn new(
        cache: Arc<TinyAsrCache>,
        asr_path: PathBuf,
        vad_path: PathBuf,
        cancel_flag: Arc<AtomicBool>,
    ) -> Self {
        Self {
            cache,
            asr_path,
            vad_path,
            cancel_flag,
        }
    }
}

impl SpeechToTextPort for TinyAsrAdapter {
    fn warm_up(&self) {
        if !self.cancel_flag.load(Ordering::Relaxed) {
            let _ = self.cache.get_or_load(&self.asr_path, &self.vad_path);
        }
    }

    fn transcribe_pcm16_mono(
        &self,
        samples: &[i16],
        model_id: VoiceModelId,
        prompt: &str,
    ) -> Result<String, VoiceError> {
        if model_id.spec().engine != VoiceEngine::TinyAsr {
            return Err(VoiceError::validation(
                "Esta opción no es compatible con el modo seleccionado.",
            ));
        }
        if samples.is_empty() || self.cancel_flag.load(Ordering::Relaxed) {
            return Ok(String::new());
        }

        let models = self.cache.get_or_load(&self.asr_path, &self.vad_path)?;
        if self.cancel_flag.load(Ordering::Relaxed) {
            return Ok(String::new());
        }

        let mut tx =
            tinyasr::Transcription::new(&models, "es", tinyasr::DEFAULT_BEAM).map_err(|_| {
                VoiceError::transcription_failed(
                    "No se pudo iniciar la transcripción en español.",
                )
            })?;
        let effective_prompt = if prompt.trim().is_empty() {
            CLINICAL_SPANISH_PROMPT
        } else {
            prompt.trim()
        };
        tx.set_context(&[(effective_prompt, 1.5)], tinyasr::DEFAULT_CONTEXT_SCORE);

        let mut audio_f32: Vec<f32> = samples.iter().map(|&s| (s as f32) / 32768.0).collect();
        tx.push(&audio_f32);
        // Zero out transient audio PHI in RAM immediately after handing it to the decoder.
        audio_f32.fill(0.0);
        drop(audio_f32);
        tx.finish();

        let mut raw = String::new();
        for piece in tx {
            if self.cancel_flag.load(Ordering::Relaxed) {
                return Ok(String::new());
            }
            for word in piece {
                let text = word.text.trim();
                if text.is_empty() {
                    continue;
                }
                if !raw.is_empty() && !word.join {
                    raw.push(' ');
                }
                raw.push_str(text);
            }
        }

        Ok(sanitize_whisper_output(&raw))
    }
}
