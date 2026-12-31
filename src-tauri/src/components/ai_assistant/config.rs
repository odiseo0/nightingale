//! Non-secret per-account AI configuration persistence (`app_data_dir/ai/`).
//! Never stores BYOK API keys, prompts, transcripts, or patient PHI.

use super::domain::{
    AcpAdapterId, AiConfigView, AiCreditProviderPreference, AiError, AiProviderKind,
    ByokKeysConfigured, ByokProviderId,
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PersistedAiConfig {
    pub provider_kind: AiProviderKind,
    pub credits_provider: AiCreditProviderPreference,
    pub acp_adapter: AcpAdapterId,
    #[serde(default)]
    pub acp_custom_path: Option<String>,
    #[serde(default)]
    pub acp_privacy_consent_accepted: bool,
    pub byok_provider: ByokProviderId,
    pub byok_model: String,
    pub ollama_endpoint: String,
    pub ollama_model: String,
}

impl Default for PersistedAiConfig {
    fn default() -> Self {
        let def = AiConfigView::default();
        Self {
            provider_kind: def.provider_kind,
            credits_provider: def.credits_provider,
            acp_adapter: def.acp_adapter,
            acp_custom_path: def.acp_custom_path,
            acp_privacy_consent_accepted: def.acp_privacy_consent_accepted,
            byok_provider: def.byok_provider,
            byok_model: def.byok_model,
            ollama_endpoint: def.ollama_endpoint,
            ollama_model: def.ollama_model,
        }
    }
}

impl PersistedAiConfig {
    pub fn into_view(self, keys: ByokKeysConfigured) -> AiConfigView {
        let byok_has_key = match self.byok_provider {
            ByokProviderId::Openai => keys.openai,
            ByokProviderId::Anthropic => keys.anthropic,
            ByokProviderId::Gemini => keys.gemini,
            ByokProviderId::Openrouter => keys.openrouter,
        };
        AiConfigView {
            provider_kind: self.provider_kind,
            credits_provider: self.credits_provider,
            acp_adapter: self.acp_adapter,
            acp_custom_path: self.acp_custom_path,
            acp_privacy_consent_accepted: self.acp_privacy_consent_accepted,
            byok_provider: self.byok_provider,
            byok_model: self.byok_model,
            byok_has_key,
            byok_keys_configured: keys,
            ollama_endpoint: self.ollama_endpoint,
            ollama_model: self.ollama_model,
        }
    }
}

pub fn config_file_path(ai_dir: &Path, account_id: &str) -> PathBuf {
    let mut hasher = Sha256::new();
    hasher.update(account_id.as_bytes());
    let digest = format!("{:x}", hasher.finalize());
    ai_dir.join(format!("config-{}.json", &digest[..16]))
}

pub fn load_persisted_config(ai_dir: &Path, account_id: &str) -> Result<PersistedAiConfig, AiError> {
    let path = config_file_path(ai_dir, account_id);
    match std::fs::read_to_string(&path) {
        Ok(raw) => serde_json::from_str::<PersistedAiConfig>(&raw)
            .map_err(|_| AiError::internal("La configuración local de IA está dañada.")),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(PersistedAiConfig::default()),
        Err(_) => Err(AiError::internal(
            "No se pudo leer la configuración local de IA.",
        )),
    }
}

pub fn save_persisted_config(
    ai_dir: &Path,
    account_id: &str,
    config: &PersistedAiConfig,
) -> Result<(), AiError> {
    std::fs::create_dir_all(ai_dir).map_err(|_| {
        AiError::internal("No se pudo crear el directorio de configuración de IA.")
    })?;
    let path = config_file_path(ai_dir, account_id);
    let tmp = path.with_extension(format!("tmp-{}", uuid::Uuid::now_v7()));
    let bytes = serde_json::to_vec_pretty(config)
        .map_err(|_| AiError::internal("No se pudo serializar la configuración de IA."))?;
    std::fs::write(&tmp, bytes)
        .map_err(|_| AiError::internal("No se pudo guardar la configuración de IA."))?;
    if let Err(err) = std::fs::rename(&tmp, &path) {
        let _ = std::fs::remove_file(&tmp);
        return Err(AiError::internal(format!(
            "No se pudo actualizar la configuración de IA: {err}"
        )));
    }
    Ok(())
}
