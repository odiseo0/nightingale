//! Ephemeral WAV temporary file guard (RAII) and directory sweeper.
//! Ensures zero voice audio persists on disk after transcription, error,
//! cancellation, logout, account switch, or crash recovery.

use super::domain::{VoiceError, encode_wav_pcm16_mono_16khz};
use std::fs::{self, OpenOptions};
use std::io::{Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use uuid::Uuid;

/// Dedicated temporary directory inside `app_data_dir/voice/tmp`.
pub fn voice_root_dir(app_data_dir: &Path) -> PathBuf {
    app_data_dir.join("voice")
}

pub fn voice_models_dir(app_data_dir: &Path) -> PathBuf {
    voice_root_dir(app_data_dir).join("models")
}

pub fn voice_tinyasr_dir(app_data_dir: &Path) -> PathBuf {
    voice_models_dir(app_data_dir).join("tinyasr")
}

pub fn voice_bin_dir(app_data_dir: &Path) -> PathBuf {
    voice_root_dir(app_data_dir).join("bin")
}

pub fn voice_tmp_dir(app_data_dir: &Path) -> PathBuf {
    voice_root_dir(app_data_dir).join("tmp")
}

/// RAII guard for a single ephemeral WAV segment file.
/// Dropping the guard overwrites the file with zeroes (best-effort) and deletes it.
pub struct EphemeralWavGuard {
    path: PathBuf,
}

impl EphemeralWavGuard {
    pub fn write_pcm16_wav(tmp_dir: &Path, samples: &[i16]) -> Result<Self, VoiceError> {
        fs::create_dir_all(tmp_dir).map_err(|_| {
            VoiceError::internal("No se pudo crear la carpeta temporal efímera de audio.")
        })?;
        let filename = format!("seg-{}.wav", Uuid::now_v7());
        let path = tmp_dir.join(filename);
        let bytes = encode_wav_pcm16_mono_16khz(samples);

        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&path)
            .map_err(|_| VoiceError::internal("No se pudo preparar el segmento temporal de audio."))?;
        if file.write_all(&bytes).is_err() || file.flush().is_err() {
            drop(file);
            wipe_and_remove_file(&path);
            return Err(VoiceError::internal(
                "No se pudo escribir el segmento temporal de audio.",
            ));
        }
        Ok(Self { path })
    }

    pub fn path(&self) -> &Path {
        &self.path
    }
}

impl Drop for EphemeralWavGuard {
    fn drop(&mut self) {
        wipe_and_remove_file(&self.path);
    }
}

/// Overwrites a temporary regular file with zeros (capped at 4 MiB) and removes it.
/// Refuses to follow symlinks and retries briefly on Windows sharing violations.
pub fn wipe_and_remove_file(path: &Path) {
    let Ok(meta) = fs::symlink_metadata(path) else {
        return;
    };
    if meta.file_type().is_symlink() {
        let _ = fs::remove_file(path);
        return;
    }
    if !meta.file_type().is_file() {
        return;
    }

    let len = meta.len().min(4 * 1024 * 1024) as usize;
    for attempt in 0..5 {
        if len > 0
            && let Ok(mut file) = OpenOptions::new().write(true).open(path)
        {
            let _ = file.seek(SeekFrom::Start(0));
            let zeros = [0_u8; 8192];
            let mut remaining = len;
            while remaining > 0 {
                let n = remaining.min(zeros.len());
                if file.write_all(&zeros[..n]).is_err() {
                    break;
                }
                remaining -= n;
            }
            let _ = file.flush();
        }
        if fs::remove_file(path).is_ok() || !path.exists() {
            return;
        }
        if attempt < 4 {
            std::thread::sleep(std::time::Duration::from_millis(60));
        }
    }
}

/// Removes all leftover ephemeral audio segments and partial downloads in `voice/tmp`.
/// Called at app startup, session stop, logout, account switch, and account activation.
pub fn purge_ephemeral_voice_dir(tmp_dir: &Path) -> usize {
    purge_ephemeral_voice_dir_with_options(tmp_dir, false)
}

/// Removes ephemeral files in `voice/tmp`, optionally preserving in-flight `dl-*.part`
/// public model downloads so logout/account-switch does not corrupt active downloads.
pub fn purge_ephemeral_voice_dir_with_options(
    tmp_dir: &Path,
    skip_active_downloads: bool,
) -> usize {
    let Ok(entries) = fs::read_dir(tmp_dir) else {
        return 0;
    };
    let mut removed = 0;
    for entry in entries.flatten() {
        let path = entry.path();
        if skip_active_downloads
            && let Some(name) = path.file_name().and_then(|n| n.to_str())
            && name.starts_with("dl-")
            && name.ends_with(".part")
        {
            continue;
        }
        let Ok(meta) = fs::symlink_metadata(&path) else {
            continue;
        };
        if meta.file_type().is_symlink() || meta.file_type().is_file() {
            wipe_and_remove_file(&path);
            removed += 1;
        } else if meta.file_type().is_dir() {
            let _ = fs::remove_dir_all(&path);
            removed += 1;
        }
    }
    removed
}
