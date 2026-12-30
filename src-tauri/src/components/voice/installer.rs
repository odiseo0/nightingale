//! Verified SHA-256 model & sidecar installer and safe binary resolver.
//! Only multilingual models from `VOICE_MODEL_CATALOG` are ever accepted.
//! Zero paths are accepted from the WebView JS layer.

use super::domain::{
    TINYASR_ES_ASR_SPEC, TINYASR_ES_TOTAL_COMPRESSED_BYTES, TINYASR_ES_VAD_SPEC,
    VOICE_MODEL_CATALOG, VoiceDownloadProgressEvent, VoiceEngine, VoiceError, VoiceModelId,
    VoiceModelInfo, WHISPER_CLI_WIN_X64_SPEC, validate_model_filename_multilingual,
};
use super::ephemeral::{
    voice_bin_dir, voice_models_dir, voice_root_dir, voice_tinyasr_dir, voice_tmp_dir,
    wipe_and_remove_file,
};
use super::tinyasr_adapter::TinyAsrCache;
use flate2::read::GzDecoder;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs::{self, File};
use std::io;
use std::path::{Path, PathBuf};
use std::time::Duration;
use uuid::Uuid;
use zip::ZipArchive;

const CONNECT_TIMEOUT: Duration = Duration::from_secs(30);
const READ_TIMEOUT: Duration = Duration::from_secs(60);
const MAX_EXTRACTED_ENTRY_BYTES: u64 = 64 * 1024 * 1024;
const MAX_TOTAL_EXTRACTED_BYTES: u64 = 256 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum WhisperBinaryLocation {
    BundledSidecar {
        sidecar_name: String,
        dir: Option<PathBuf>,
    },
    LocalPath(PathBuf),
}

impl WhisperBinaryLocation {
    pub fn source_label(&self) -> &'static str {
        match self {
            Self::BundledSidecar { .. } => "bundled_sidecar",
            Self::LocalPath(_) => "local_installed",
        }
    }
}

#[derive(Debug, Default, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceConfig {
    pub active_model_id: Option<VoiceModelId>,
}

fn config_path(app_data_dir: &Path) -> PathBuf {
    voice_root_dir(app_data_dir).join("config.json")
}

pub fn load_voice_config(app_data_dir: &Path) -> VoiceConfig {
    let Ok(raw) = fs::read_to_string(config_path(app_data_dir)) else {
        return VoiceConfig::default();
    };
    serde_json::from_str::<VoiceConfig>(&raw).unwrap_or_default()
}

pub fn save_voice_config(app_data_dir: &Path, config: &VoiceConfig) -> Result<(), VoiceError> {
    let root = voice_root_dir(app_data_dir);
    fs::create_dir_all(&root).map_err(|_| {
        VoiceError::internal("No se pudo crear el directorio de configuración de voz.")
    })?;
    let json = serde_json::to_string_pretty(config)
        .map_err(|_| VoiceError::internal("No se pudo serializar la configuración de voz."))?;
    let tmp = root.join(format!("config-{}.tmp", Uuid::now_v7()));
    fs::write(&tmp, json).map_err(|_| {
        VoiceError::internal("No se pudo escribir la configuración de voz.")
    })?;
    let dest = config_path(app_data_dir);
    fs::rename(&tmp, &dest).or_else(|_| {
        let _ = fs::remove_file(&dest);
        fs::rename(&tmp, &dest)
    }).map_err(|_| {
        let _ = fs::remove_file(&tmp);
        VoiceError::internal("No se pudo guardar la configuración de voz.")
    })
}

pub fn sidecar_binary_filename() -> &'static str {
    if cfg!(windows) {
        "whisper-cli.exe"
    } else {
        "whisper-cli"
    }
}

/// Verifies that the managed local binary directory contains `whisper-cli`
/// and (on Windows) at least one companion `.dll` so deleted runtime DLLs trigger repair.
pub fn has_required_local_whisper_files(bin_dir: &Path) -> bool {
    let local = bin_dir.join(sidecar_binary_filename());
    if !local.is_file() {
        return false;
    }
    if cfg!(windows) {
        let Ok(entries) = fs::read_dir(bin_dir) else {
            return false;
        };
        return entries.flatten().any(|entry| {
            entry
                .path()
                .extension()
                .and_then(|ext| ext.to_str())
                .is_some_and(|ext| ext.eq_ignore_ascii_case("dll"))
                && entry.path().is_file()
        });
    }
    true
}

/// Resolves `whisper-cli` purely in Rust in priority order:
/// 1. Bundled sidecar next to the application executable (`externalBin`).
/// 2. SHA-256-verified binary installed in `app_data_dir/voice/bin/`.
/// 3. Process env override `NIGHTINGALE_WHISPER_CLI_PATH` (dev/tests only).
pub fn resolve_whisper_cli(
    app_data_dir: &Path,
    exe_dir: Option<&Path>,
) -> Option<WhisperBinaryLocation> {
    let bin_name = sidecar_binary_filename();
    if let Some(dir) = exe_dir {
        let bundled = dir.join(bin_name);
        if bundled.is_file() {
            return Some(WhisperBinaryLocation::BundledSidecar {
                sidecar_name: "whisper-cli".to_owned(),
                dir: Some(dir.to_path_buf()),
            });
        }
    }

    let managed_bin_dir = voice_bin_dir(app_data_dir);
    if has_required_local_whisper_files(&managed_bin_dir) {
        return Some(WhisperBinaryLocation::LocalPath(
            managed_bin_dir.join(bin_name),
        ));
    }

    #[cfg(any(debug_assertions, test))]
    if let Ok(env_path) = std::env::var("NIGHTINGALE_WHISPER_CLI_PATH") {
        let candidate = PathBuf::from(env_path.trim());
        if candidate.is_file() {
            return Some(WhisperBinaryLocation::LocalPath(candidate));
        }
    }

    None
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TinyAsrModelPaths {
    pub asr_path: PathBuf,
    pub vad_path: PathBuf,
    pub bundled: bool,
}

fn has_valid_tzf_header(path: &Path, max_bytes: u64) -> bool {
    let Ok(meta) = fs::metadata(path) else {
        return false;
    };
    if !meta.is_file() || meta.len() < 16 || meta.len() > max_bytes {
        return false;
    }
    let Ok(mut f) = File::open(path) else {
        return false;
    };
    let mut magic = [0_u8; 4];
    io::Read::read_exact(&mut f, &mut magic).is_ok()
        && matches!(
            &magic,
            b"TZF1" | b"TZF2" | b"TZF3" | b"TZF4" | b"TZF5" | b"TZF6" | b"TZF7"
        )
}

fn has_valid_onnx_header(path: &Path, max_bytes: u64) -> bool {
    let Ok(meta) = fs::metadata(path) else {
        return false;
    };
    if !meta.is_file() || meta.len() < 16 || meta.len() > max_bytes {
        return false;
    }
    let Ok(mut f) = File::open(path) else {
        return false;
    };
    let mut first = [0_u8; 1];
    io::Read::read_exact(&mut f, &mut first).is_ok()
        && (1..=10).contains(&(first[0] >> 3))
        && matches!(first[0] & 0x07, 0 | 2)
}

fn valid_tinyasr_dir(dir: &Path) -> Option<(PathBuf, PathBuf)> {
    let asr_path = dir.join(TINYASR_ES_ASR_SPEC.extracted_name);
    let vad_path = dir.join(TINYASR_ES_VAD_SPEC.extracted_name);
    let asr_ok = has_valid_tzf_header(&asr_path, TINYASR_ES_ASR_SPEC.max_extracted_bytes);
    let vad_ok = has_valid_onnx_header(&vad_path, TINYASR_ES_VAD_SPEC.max_extracted_bytes);
    if asr_ok && vad_ok {
        Some((asr_path, vad_path))
    } else {
        None
    }
}

/// Removes orphaned `*.staging-*` and `*.old-*` directories left by hard crashes.
pub fn sweep_stale_staging_dirs(app_data_dir: &Path) {
    let parents = [voice_root_dir(app_data_dir), voice_models_dir(app_data_dir)];
    for parent in parents {
        let Ok(entries) = fs::read_dir(parent) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_dir() {
                continue;
            }
            if let Some(name) = path.file_name().and_then(|n| n.to_str())
                && (name.starts_with("tinyasr.staging-")
                    || name.starts_with("tinyasr.old-")
                    || name.starts_with("bin.staging-")
                    || name.starts_with("bin.old-")
                    || name.starts_with("whisper.staging-"))
            {
                let _ = fs::remove_dir_all(&path);
            }
        }
    }
}

/// Resolves TinyASR Spanish artifacts in priority order:
/// 1. Factory-bundled resources under `resource_dir/voice/tinyasr/`.
/// 2. User-installed verified files under `app_data_dir/voice/models/tinyasr/`.
/// 3. Process env override `NIGHTINGALE_TINYASR_DIR` (dev/tests only).
pub fn resolve_tinyasr_model_paths(
    app_data_dir: &Path,
    resource_dir: Option<&Path>,
) -> Option<TinyAsrModelPaths> {
    if let Some(res_dir) = resource_dir {
        let bundled_dir = res_dir.join("voice").join("tinyasr");
        if let Some((asr_path, vad_path)) = valid_tinyasr_dir(&bundled_dir) {
            return Some(TinyAsrModelPaths {
                asr_path,
                vad_path,
                bundled: true,
            });
        }
    }

    let local_dir = voice_tinyasr_dir(app_data_dir);
    if let Some((asr_path, vad_path)) = valid_tinyasr_dir(&local_dir) {
        return Some(TinyAsrModelPaths {
            asr_path,
            vad_path,
            bundled: false,
        });
    }

    #[cfg(any(debug_assertions, test))]
    if let Ok(env_dir) = std::env::var("NIGHTINGALE_TINYASR_DIR") {
        let candidate = PathBuf::from(env_dir.trim());
        if let Some((asr_path, vad_path)) = valid_tinyasr_dir(&candidate) {
            return Some(TinyAsrModelPaths {
                asr_path,
                vad_path,
                bundled: false,
            });
        }
    }

    None
}

/// Decompresses a `.gz` artifact enforcing a strict upper bound to block gzip bombs.
pub fn decompress_gzip_bounded(
    gz_path: &Path,
    dest_path: &Path,
    max_bytes: u64,
) -> Result<u64, VoiceError> {
    let gz_file = File::open(gz_path).map_err(|_| {
        VoiceError::integrity_mismatch("No se pudo abrir el archivo comprimido de voz.")
    })?;
    let mut decoder = GzDecoder::new(gz_file);
    let mut out = File::create(dest_path).map_err(|_| {
        VoiceError::internal("No se pudo crear el archivo local descomprimido de voz.")
    })?;
    let mut limited = io::Read::take(&mut decoder, max_bytes.saturating_add(1));
    let copied = match io::copy(&mut limited, &mut out) {
        Ok(n) => n,
        Err(_) => {
            drop(out);
            let _ = fs::remove_file(dest_path);
            return Err(VoiceError::integrity_mismatch(
                "El archivo comprimido de voz está corrupto o incompleto.",
            ));
        }
    };
    if copied == 0 || copied > max_bytes {
        drop(out);
        let _ = fs::remove_file(dest_path);
        return Err(VoiceError::integrity_mismatch(
            "El tamaño descomprimido del modelo TinyASR superó el límite de seguridad.",
        ));
    }
    if io::Write::flush(&mut out).is_err() {
        drop(out);
        let _ = fs::remove_file(dest_path);
        return Err(VoiceError::internal(
            "No se pudo finalizar la escritura del modelo descomprimido.",
        ));
    }
    Ok(copied)
}

pub fn is_model_installed(
    app_data_dir: &Path,
    resource_dir: Option<&Path>,
    model_id: VoiceModelId,
) -> bool {
    let spec = model_id.spec();
    match spec.engine {
        VoiceEngine::TinyAsr => resolve_tinyasr_model_paths(app_data_dir, resource_dir).is_some(),
        VoiceEngine::WhisperCpp => {
            let path = voice_models_dir(app_data_dir).join(spec.filename);
            fs::metadata(path)
                .map(|m| m.is_file() && m.len() == spec.size_bytes)
                .unwrap_or(false)
        }
    }
}

pub fn list_model_info(
    app_data_dir: &Path,
    resource_dir: Option<&Path>,
) -> (Vec<VoiceModelInfo>, Option<VoiceModelId>) {
    let cfg = load_voice_config(app_data_dir);
    let tinyasr_paths = resolve_tinyasr_model_paths(app_data_dir, resource_dir);
    let active = cfg
        .active_model_id
        .filter(|id| is_model_installed(app_data_dir, resource_dir, *id))
        .or_else(|| {
            VOICE_MODEL_CATALOG
                .iter()
                .map(|s| s.id)
                .find(|id| is_model_installed(app_data_dir, resource_dir, *id))
        });

    let models = VOICE_MODEL_CATALOG
        .iter()
        .map(|spec| {
            let (installed, bundled) = match spec.engine {
                VoiceEngine::TinyAsr => (
                    tinyasr_paths.is_some(),
                    tinyasr_paths.as_ref().is_some_and(|p| p.bundled),
                ),
                VoiceEngine::WhisperCpp => (
                    is_model_installed(app_data_dir, resource_dir, spec.id),
                    false,
                ),
            };
            VoiceModelInfo {
                id: spec.id,
                engine: spec.engine,
                bundled,
                label: spec.label.to_owned(),
                description: spec.description.to_owned(),
                filename: spec.filename.to_owned(),
                size_bytes: spec.size_bytes,
                recommended_ram_gb: spec.recommended_ram_gb,
                installed,
                active: active == Some(spec.id),
            }
        })
        .collect();
    (models, active)
}

pub fn remove_model_file(
    app_data_dir: &Path,
    resource_dir: Option<&Path>,
    model_id: VoiceModelId,
) -> Result<(), VoiceError> {
    let spec = model_id.spec();
    validate_model_filename_multilingual(spec.filename)?;
    match spec.engine {
        VoiceEngine::TinyAsr => {
            if resolve_tinyasr_model_paths(app_data_dir, resource_dir).is_some_and(|p| p.bundled)
            {
                return Err(VoiceError::validation(
                    "El modelo incluido de fábrica no puede eliminarse.",
                ));
            }
            let dir = voice_tinyasr_dir(app_data_dir);
            if dir.exists() {
                fs::remove_dir_all(&dir).map_err(|_| {
                    VoiceError::internal("No se pudo eliminar el modelo local TinyASR.")
                })?;
            }
        }
        VoiceEngine::WhisperCpp => {
            let path = voice_models_dir(app_data_dir).join(spec.filename);
            if path.is_file() {
                fs::remove_file(&path).map_err(|_| {
                    VoiceError::internal("No se pudo eliminar el modelo local de voz.")
                })?;
            }
        }
    }
    let mut cfg = load_voice_config(app_data_dir);
    if cfg.active_model_id == Some(model_id) {
        cfg.active_model_id = VOICE_MODEL_CATALOG
            .iter()
            .map(|s| s.id)
            .find(|id| *id != model_id && is_model_installed(app_data_dir, resource_dir, *id));
        save_voice_config(app_data_dir, &cfg)?;
    }
    Ok(())
}

/// Verifies exact byte size and SHA-256 hex digest of a local file.
pub fn verify_file_sha256(path: &Path, expected_size: u64, expected_sha256: &str) -> Result<(), VoiceError> {
    let meta = fs::metadata(path)
        .map_err(|_| VoiceError::integrity_mismatch("No se pudo verificar el archivo descargado."))?;
    if !meta.is_file() || meta.len() != expected_size {
        return Err(VoiceError::integrity_mismatch(
            "El tamaño del archivo descargado no coincide con el esperado.",
        ));
    }
    let mut file = File::open(path)
        .map_err(|_| VoiceError::integrity_mismatch("No se pudo abrir el archivo para verificación SHA-256."))?;
    let mut hasher = Sha256::new();
    let mut buf = [0_u8; 64 * 1024];
    loop {
        let n = io::Read::read(&mut file, &mut buf)
            .map_err(|_| VoiceError::integrity_mismatch("Error de lectura durante verificación SHA-256."))?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    let actual = format_hex_lower(&hasher.finalize());
    if actual != expected_sha256.to_ascii_lowercase() {
        return Err(VoiceError::integrity_mismatch(
            "La firma SHA-256 del archivo descargado no coincide. Se descartó por seguridad.",
        ));
    }
    Ok(())
}

fn format_hex_lower(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        use std::fmt::Write;
        let _ = write!(&mut out, "{b:02x}");
    }
    out
}

/// Streams an official artifact to `tmp_dir/.part`, verifies exact size and SHA-256,
/// and atomically moves it into `dest_path`. Deletes `.part` on any failure.
pub async fn download_and_verify_sha256<F>(
    url: &str,
    dest_path: &Path,
    tmp_dir: &Path,
    target_id: &str,
    expected_size: u64,
    expected_sha256: &str,
    mut on_progress: F,
) -> Result<(), VoiceError>
where
    F: FnMut(VoiceDownloadProgressEvent),
{
    fs::create_dir_all(tmp_dir)
        .map_err(|_| VoiceError::internal("No se pudo crear la carpeta temporal de descarga."))?;
    if let Some(parent) = dest_path.parent() {
        fs::create_dir_all(parent)
            .map_err(|_| VoiceError::internal("No se pudo crear la carpeta destino del modelo."))?;
    }

    let part_path = tmp_dir.join(format!("dl-{}.part", Uuid::now_v7()));
    let client = reqwest::Client::builder()
        .https_only(true)
        .connect_timeout(CONNECT_TIMEOUT)
        .read_timeout(READ_TIMEOUT)
        .build()
        .map_err(|_| VoiceError::internal("No se pudo preparar el cliente HTTPS de descarga."))?;

    let mut response = client
        .get(url)
        .send()
        .await
        .map_err(|_| VoiceError::internal("No se pudo conectar al origen oficial. Verifique su conexión a internet."))?;

    if !response.status().is_success() {
        return Err(VoiceError::internal(format!(
            "El servidor de descarga respondió HTTP {}.",
            response.status().as_u16()
        )));
    }

    let mut file = File::create(&part_path)
        .map_err(|_| VoiceError::internal("No se pudo crear el archivo temporal de descarga."))?;
    let mut hasher = Sha256::new();
    let mut downloaded: u64 = 0;
    let mut last_percent: u8 = 255;

    let download_res: Result<(), VoiceError> = async {
        while let Some(chunk) = response
            .chunk()
            .await
            .map_err(|_| VoiceError::internal("La descarga se interrumpió antes de completarse."))?
        {
            downloaded = downloaded.saturating_add(chunk.len() as u64);
            if downloaded > expected_size {
                return Err(VoiceError::integrity_mismatch(
                    "La descarga superó el tamaño oficial esperado y fue cancelada.",
                ));
            }
            io::Write::write_all(&mut file, &chunk)
                .map_err(|_| VoiceError::internal("No se pudo escribir el archivo en disco."))?;
            hasher.update(&chunk);

            let percent = ((downloaded.saturating_mul(100)) / expected_size.max(1)).min(100) as u8;
            if percent != last_percent {
                last_percent = percent;
                on_progress(VoiceDownloadProgressEvent {
                    target: target_id.to_owned(),
                    phase: "downloading".to_owned(),
                    downloaded_bytes: downloaded,
                    total_bytes: expected_size,
                    percent,
                });
            }
        }
        io::Write::flush(&mut file)
            .map_err(|_| VoiceError::internal("No se pudo finalizar la escritura del archivo."))?;
        Ok(())
    }
    .await;

    drop(file);
    if let Err(err) = download_res {
        wipe_and_remove_file(&part_path);
        return Err(err);
    }

    on_progress(VoiceDownloadProgressEvent {
        target: target_id.to_owned(),
        phase: "verifying".to_owned(),
        downloaded_bytes: downloaded,
        total_bytes: expected_size,
        percent: 100,
    });

    if downloaded != expected_size {
        wipe_and_remove_file(&part_path);
        return Err(VoiceError::integrity_mismatch(
            "El tamaño del archivo descargado no coincide con el esperado.",
        ));
    }
    let actual_hash = format_hex_lower(&hasher.finalize());
    if actual_hash != expected_sha256.to_ascii_lowercase() {
        wipe_and_remove_file(&part_path);
        return Err(VoiceError::integrity_mismatch(
            "La verificación SHA-256 falló. El archivo fue eliminado por seguridad.",
        ));
    }

    if fs::rename(&part_path, dest_path).is_err() {
        // On Windows `rename` fails if `dest_path` already exists; remove stale target
        // and retry `rename` before falling back to copying (avoids duplicating 574 MB).
        if dest_path.exists() {
            let _ = fs::remove_file(dest_path);
        }
        if fs::rename(&part_path, dest_path).is_err() {
            let dest_tmp = dest_path.with_extension("install.tmp");
            let promoted = fs::copy(&part_path, &dest_tmp)
                .and_then(|_| {
                    let _ = fs::remove_file(dest_path);
                    fs::rename(&dest_tmp, dest_path)
                });
            wipe_and_remove_file(&part_path);
            if promoted.is_err() {
                wipe_and_remove_file(&dest_tmp);
                return Err(VoiceError::internal(
                    "No se pudo instalar el archivo verificado en su carpeta local.",
                ));
            }
        }
    }

    Ok(())
}

/// Safely extracts allowlisted `whisper-cli.exe` and `*.dll` from a SHA-256-verified archive
/// into a sibling staging folder and swaps atomically into `bin_dir`, blocking Zip-Slip,
/// symlinks, oversized entries, and partial broken installs.
pub fn extract_verified_whisper_zip(zip_path: &Path, bin_dir: &Path) -> Result<usize, VoiceError> {
    let parent = bin_dir
        .parent()
        .ok_or_else(|| VoiceError::internal("No se pudo resolver el directorio padre de binarios."))?;
    fs::create_dir_all(parent)
        .map_err(|_| VoiceError::internal("No se pudo crear la carpeta local del motor whisper-cli."))?;
    let staging_dir = parent.join(format!("bin.staging-{}", Uuid::now_v7()));
    fs::create_dir_all(&staging_dir)
        .map_err(|_| VoiceError::internal("No se pudo crear el staging del motor whisper-cli."))?;

    struct StagingCleanup<'a>(&'a Path);
    impl Drop for StagingCleanup<'_> {
        fn drop(&mut self) {
            if self.0.exists() {
                let _ = fs::remove_dir_all(self.0);
            }
        }
    }
    let _cleanup = StagingCleanup(&staging_dir);

    let file = File::open(zip_path)
        .map_err(|_| VoiceError::internal("No se pudo abrir el paquete verificado de whisper-cli."))?;
    let mut archive = ZipArchive::new(file)
        .map_err(|_| VoiceError::integrity_mismatch("El paquete de whisper-cli no es un ZIP válido."))?;

    let mut extracted = 0usize;
    let mut total_extracted: u64 = 0;
    let mut found_cli = false;

    for idx in 0..archive.len() {
        let mut entry = archive
            .by_index(idx)
            .map_err(|_| VoiceError::integrity_mismatch("Entrada corrupta en el paquete whisper-cli."))?;
        if entry.is_symlink() || !entry.is_file() {
            continue;
        }
        let Some(safe_path) = entry.enclosed_name() else {
            return Err(VoiceError::integrity_mismatch(
                "El paquete ZIP contiene una ruta insegura (Zip-Slip bloqueado).",
            ));
        };
        let Some(raw_name) = safe_path.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        let lower = raw_name.to_ascii_lowercase();
        let is_cli = lower == "whisper-cli.exe";
        let is_dll = lower.ends_with(".dll");
        if !is_cli && !is_dll {
            continue;
        }
        if raw_name.contains('\0') || raw_name.contains('/') || raw_name.contains('\\') {
            return Err(VoiceError::integrity_mismatch("Nombre de binario inválido en el paquete."));
        }
        if entry.size() > MAX_EXTRACTED_ENTRY_BYTES {
            return Err(VoiceError::integrity_mismatch("Un archivo del paquete supera el límite permitido."));
        }

        let dest = staging_dir.join(raw_name);
        let mut out = File::create(&dest)
            .map_err(|_| VoiceError::internal("No se pudo extraer whisper-cli en el directorio local."))?;
        let mut limited = io::Read::take(&mut entry, MAX_EXTRACTED_ENTRY_BYTES + 1);
        let copied = io::copy(&mut limited, &mut out)
            .map_err(|_| VoiceError::internal("Error extrayendo los archivos del motor whisper-cli."))?;
        if copied > MAX_EXTRACTED_ENTRY_BYTES {
            drop(out);
            let _ = fs::remove_file(&dest);
            return Err(VoiceError::integrity_mismatch("Un archivo extraído superó el tamaño máximo."));
        }
        total_extracted = total_extracted.saturating_add(copied);
        if total_extracted > MAX_TOTAL_EXTRACTED_BYTES {
            return Err(VoiceError::integrity_mismatch("El paquete extraído superó el tamaño total permitido."));
        }
        if is_cli {
            found_cli = true;
        }
        extracted += 1;
    }

    if !found_cli {
        return Err(VoiceError::integrity_mismatch(
            "El paquete oficial no contenía whisper-cli.exe.",
        ));
    }

    // Atomic directory swap (backup previous if present).
    let backup_dir = parent.join(format!("bin.old-{}", Uuid::now_v7()));
    let had_old = bin_dir.exists();
    if had_old {
        fs::rename(bin_dir, &backup_dir).map_err(|_| {
            VoiceError::internal("No se pudo reemplazar la instalación previa de whisper-cli.")
        })?;
    }
    if fs::rename(&staging_dir, bin_dir).is_err() {
        if had_old {
            let _ = fs::rename(&backup_dir, bin_dir);
        }
        return Err(VoiceError::internal(
            "No se pudo activar la nueva instalación de whisper-cli.",
        ));
    }
    if had_old {
        let _ = fs::remove_dir_all(&backup_dir);
    }
    Ok(extracted)
}

/// Installs TinyASR Spanish artifacts (`.tzf.gz` + `silero_vad.onnx.gz`) verifying
/// exact compressed size + SHA-256, bounded gzip extraction, real model load validation,
/// and atomic staging directory swap.
async fn install_tinyasr_model<F>(
    app_data_dir: &Path,
    resource_dir: Option<&Path>,
    mut on_progress: F,
) -> Result<(), VoiceError>
where
    F: FnMut(VoiceDownloadProgressEvent),
{
    if resolve_tinyasr_model_paths(app_data_dir, resource_dir).is_none() {
        let tmp_dir = voice_tmp_dir(app_data_dir);
        let models_parent = voice_models_dir(app_data_dir);
        fs::create_dir_all(&models_parent)
            .map_err(|_| VoiceError::internal("No se pudo crear la carpeta local de modelos."))?;
        let staging_dir = models_parent.join(format!("tinyasr.staging-{}", Uuid::now_v7()));
        fs::create_dir_all(&staging_dir)
            .map_err(|_| VoiceError::internal("No se pudo crear el staging del modelo TinyASR."))?;

        struct StagingCleanup<'a>(&'a Path);
        impl Drop for StagingCleanup<'_> {
            fn drop(&mut self) {
                if self.0.exists() {
                    let _ = fs::remove_dir_all(self.0);
                }
            }
        }
        let _cleanup = StagingCleanup(&staging_dir);

        // Keep compressed archives inside `staging_dir` so `voice/tmp/` sweeps never
        // delete already-verified `.gz` files mid-install.
        let dl_dir = staging_dir.join("dl");
        fs::create_dir_all(&dl_dir)
            .map_err(|_| VoiceError::internal("No se pudo preparar el staging de descarga."))?;
        let asr_gz = dl_dir.join(TINYASR_ES_ASR_SPEC.archive_name);
        let vad_gz = dl_dir.join(TINYASR_ES_VAD_SPEC.archive_name);
        let total_bytes = TINYASR_ES_TOTAL_COMPRESSED_BYTES;
        let asr_size = TINYASR_ES_ASR_SPEC.compressed_size_bytes;

        let dl_asr = download_and_verify_sha256(
            TINYASR_ES_ASR_SPEC.url,
            &asr_gz,
            &dl_dir,
            VoiceModelId::TinyAsrEs.as_str(),
            TINYASR_ES_ASR_SPEC.compressed_size_bytes,
            TINYASR_ES_ASR_SPEC.compressed_sha256,
            |evt| {
                let agg = evt.downloaded_bytes.min(asr_size);
                let pct = ((agg.saturating_mul(100)) / total_bytes.max(1)).min(100) as u8;
                on_progress(VoiceDownloadProgressEvent {
                    target: VoiceModelId::TinyAsrEs.as_str().to_owned(),
                    phase: evt.phase,
                    downloaded_bytes: agg,
                    total_bytes,
                    percent: pct,
                });
            },
        )
        .await;
        if let Err(err) = dl_asr {
            wipe_and_remove_file(&asr_gz);
            return Err(err);
        }

        let dl_vad = download_and_verify_sha256(
            TINYASR_ES_VAD_SPEC.url,
            &vad_gz,
            &dl_dir,
            VoiceModelId::TinyAsrEs.as_str(),
            TINYASR_ES_VAD_SPEC.compressed_size_bytes,
            TINYASR_ES_VAD_SPEC.compressed_sha256,
            |evt| {
                let agg = asr_size.saturating_add(evt.downloaded_bytes).min(total_bytes);
                let pct = ((agg.saturating_mul(100)) / total_bytes.max(1)).min(100) as u8;
                on_progress(VoiceDownloadProgressEvent {
                    target: VoiceModelId::TinyAsrEs.as_str().to_owned(),
                    phase: evt.phase,
                    downloaded_bytes: agg,
                    total_bytes,
                    percent: pct,
                });
            },
        )
        .await;
        if let Err(err) = dl_vad {
            wipe_and_remove_file(&asr_gz);
            wipe_and_remove_file(&vad_gz);
            return Err(err);
        }

        on_progress(VoiceDownloadProgressEvent {
            target: VoiceModelId::TinyAsrEs.as_str().to_owned(),
            phase: "extracting".to_owned(),
            downloaded_bytes: total_bytes,
            total_bytes,
            percent: 100,
        });

        let staging_asr = staging_dir.join(TINYASR_ES_ASR_SPEC.extracted_name);
        let staging_vad = staging_dir.join(TINYASR_ES_VAD_SPEC.extracted_name);
        let extract_res = (|| -> Result<(), VoiceError> {
            decompress_gzip_bounded(
                &asr_gz,
                &staging_asr,
                TINYASR_ES_ASR_SPEC.max_extracted_bytes,
            )?;
            decompress_gzip_bounded(
                &vad_gz,
                &staging_vad,
                TINYASR_ES_VAD_SPEC.max_extracted_bytes,
            )?;
            Ok(())
        })();
        wipe_and_remove_file(&asr_gz);
        wipe_and_remove_file(&vad_gz);
        let _ = fs::remove_dir_all(&dl_dir);
        extract_res?;

        let check_asr = staging_asr.clone();
        let check_vad = staging_vad.clone();
        tokio::task::spawn_blocking(move || TinyAsrCache::validate_files(&check_asr, &check_vad))
            .await
            .map_err(|_| VoiceError::internal("No se pudo validar el modelo TinyASR instalado."))??;

        let dest_dir = voice_tinyasr_dir(app_data_dir);
        let backup_dir = models_parent.join(format!("tinyasr.old-{}", Uuid::now_v7()));
        let had_old = dest_dir.exists();
        if had_old {
            fs::rename(&dest_dir, &backup_dir).map_err(|_| {
                VoiceError::internal("No se pudo reemplazar la instalación previa de TinyASR.")
            })?;
        }
        if fs::rename(&staging_dir, &dest_dir).is_err() {
            if had_old {
                let _ = fs::rename(&backup_dir, &dest_dir);
            }
            return Err(VoiceError::internal(
                "No se pudo activar la nueva instalación del modelo TinyASR.",
            ));
        }
        if had_old {
            let _ = fs::remove_dir_all(&backup_dir);
        }
    }

    let mut cfg = load_voice_config(app_data_dir);
    cfg.active_model_id = Some(VoiceModelId::TinyAsrEs);
    save_voice_config(app_data_dir, &cfg)?;

    on_progress(VoiceDownloadProgressEvent {
        target: VoiceModelId::TinyAsrEs.as_str().to_owned(),
        phase: "ready".to_owned(),
        downloaded_bytes: TINYASR_ES_TOTAL_COMPRESSED_BYTES,
        total_bytes: TINYASR_ES_TOTAL_COMPRESSED_BYTES,
        percent: 100,
    });
    Ok(())
}

/// Ensures the selected multilingual model (and `whisper-cli` only for `WhisperCpp`)
/// is verified and installed locally.
pub async fn install_model_and_sidecar_if_missing<F>(
    app_data_dir: &Path,
    resource_dir: Option<&Path>,
    exe_dir: Option<&Path>,
    model_id: VoiceModelId,
    mut on_progress: F,
) -> Result<(), VoiceError>
where
    F: FnMut(VoiceDownloadProgressEvent),
{
    let spec = model_id.spec();
    validate_model_filename_multilingual(spec.filename)?;

    if spec.engine == VoiceEngine::TinyAsr {
        return install_tinyasr_model(app_data_dir, resource_dir, on_progress).await;
    }

    let tmp_dir = voice_tmp_dir(app_data_dir);
    if resolve_whisper_cli(app_data_dir, exe_dir).is_none() {
        if !cfg!(all(target_os = "windows", target_arch = "x86_64")) {
            return Err(VoiceError::sidecar_unavailable(
                "No se encontró el binario whisper-cli empaquetado para esta plataforma.",
            ));
        }
        let root_dir = voice_root_dir(app_data_dir);
        fs::create_dir_all(&root_dir)
            .map_err(|_| VoiceError::internal("No se pudo crear la carpeta local de voz."))?;
        let zip_staging = root_dir.join(format!("whisper.staging-{}", Uuid::now_v7()));
        fs::create_dir_all(&zip_staging)
            .map_err(|_| VoiceError::internal("No se pudo crear el staging de whisper-cli."))?;
        struct ZipStagingCleanup<'a>(&'a Path);
        impl Drop for ZipStagingCleanup<'_> {
            fn drop(&mut self) {
                if self.0.exists() {
                    let _ = fs::remove_dir_all(self.0);
                }
            }
        }
        let _zip_cleanup = ZipStagingCleanup(&zip_staging);
        let zip_dest = zip_staging.join(WHISPER_CLI_WIN_X64_SPEC.archive_name);
        download_and_verify_sha256(
            WHISPER_CLI_WIN_X64_SPEC.url,
            &zip_dest,
            &zip_staging,
            "whisper_cli",
            WHISPER_CLI_WIN_X64_SPEC.size_bytes,
            WHISPER_CLI_WIN_X64_SPEC.sha256,
            &mut on_progress,
        )
        .await?;
        let extract_res = extract_verified_whisper_zip(&zip_dest, &voice_bin_dir(app_data_dir));
        wipe_and_remove_file(&zip_dest);
        extract_res?;
    }

    let model_dest = voice_models_dir(app_data_dir).join(spec.filename);
    if !is_model_installed(app_data_dir, resource_dir, model_id) {
        download_and_verify_sha256(
            spec.url,
            &model_dest,
            &tmp_dir,
            model_id.as_str(),
            spec.size_bytes,
            spec.sha256,
            &mut on_progress,
        )
        .await?;
    }

    let mut cfg = load_voice_config(app_data_dir);
    cfg.active_model_id = Some(model_id);
    save_voice_config(app_data_dir, &cfg)?;

    on_progress(VoiceDownloadProgressEvent {
        target: model_id.as_str().to_owned(),
        phase: "ready".to_owned(),
        downloaded_bytes: spec.size_bytes,
        total_bytes: spec.size_bytes,
        percent: 100,
    });
    Ok(())
}
