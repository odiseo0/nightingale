//! Option 1 adapters (`T28`):
//! - `ByokAdapter` with OS `keyring` secret storage (OpenAI, Anthropic, Gemini, OpenRouter ZDR).
//! - `LocalLlmAdapter` (Ollama / LM Studio) restricted strictly to loopback HTTP (`localhost`/`127.0.0.1`/`[::1]`).

use super::domain::{
    AiBoxFuture, AiCompletionOutcome, AiError, AiProviderPort, AiRequest, ByokProviderId,
    OllamaModelInfo, parse_temperature_json,
};
use reqwest::{Client, Url, header};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::time::Duration;

const BYOK_KEYRING_SERVICE: &str = "org.nightingale.desktop.ai-byok";

/// Secret wrapper without `Debug`, `Display`, or `Serialize`; zeroized on `Drop`.
pub struct ByokSecret(Vec<u8>);

impl ByokSecret {
    pub fn new(raw: String) -> Result<Self, AiError> {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            return Err(AiError::validation("La clave API no puede estar vacía."));
        }
        Ok(Self(trimmed.as_bytes().to_vec()))
    }

    pub fn expose(&self) -> &str {
        std::str::from_utf8(&self.0).unwrap_or("")
    }
}

impl Drop for ByokSecret {
    fn drop(&mut self) {
        self.0.fill(0);
    }
}

pub trait ByokSecretStore: Send + Sync {
    fn read(&self, account_id: &str, provider: ByokProviderId) -> Result<Option<ByokSecret>, AiError>;
    fn write(&self, account_id: &str, provider: ByokProviderId, secret: &ByokSecret) -> Result<(), AiError>;
    fn delete(&self, account_id: &str, provider: ByokProviderId) -> Result<(), AiError>;
}

pub struct NativeByokSecretStore;

fn byok_entry_username(account_id: &str, provider: ByokProviderId) -> String {
    let provider_tag = match provider {
        ByokProviderId::Openai => "openai",
        ByokProviderId::Anthropic => "anthropic",
        ByokProviderId::Gemini => "gemini",
        ByokProviderId::Openrouter => "openrouter",
    };
    let mut hasher = Sha256::new();
    hasher.update(account_id.as_bytes());
    hasher.update(b":");
    hasher.update(provider_tag.as_bytes());
    format!("{:x}", hasher.finalize())
}

impl NativeByokSecretStore {
    fn entry(account_id: &str, provider: ByokProviderId) -> Result<keyring::Entry, AiError> {
        let user = byok_entry_username(account_id, provider);
        keyring::Entry::new(BYOK_KEYRING_SERVICE, &user).map_err(|_| {
            AiError::unavailable("No se pudo acceder al almacén seguro de claves del sistema.")
        })
    }
}

impl ByokSecretStore for NativeByokSecretStore {
    fn read(&self, account_id: &str, provider: ByokProviderId) -> Result<Option<ByokSecret>, AiError> {
        match Self::entry(account_id, provider)?.get_password() {
            Ok(v) => ByokSecret::new(v).map(Some),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(_) => Err(AiError::unavailable(
                "No se pudo leer la clave API del almacén seguro del sistema.",
            )),
        }
    }

    fn write(
        &self,
        account_id: &str,
        provider: ByokProviderId,
        secret: &ByokSecret,
    ) -> Result<(), AiError> {
        Self::entry(account_id, provider)?
            .set_password(secret.expose())
            .map_err(|_| {
                AiError::unavailable(
                    "No se pudo guardar la clave API en el almacén seguro del sistema.",
                )
            })
    }

    fn delete(&self, account_id: &str, provider: ByokProviderId) -> Result<(), AiError> {
        match Self::entry(account_id, provider)?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(_) => Err(AiError::unavailable(
                "No se pudo eliminar la clave API del almacén seguro del sistema.",
            )),
        }
    }
}

#[cfg(test)]
#[derive(Default)]
pub struct MemoryByokSecretStore(std::sync::Mutex<std::collections::HashMap<String, String>>);

#[cfg(test)]
impl ByokSecretStore for MemoryByokSecretStore {
    fn read(&self, account_id: &str, provider: ByokProviderId) -> Result<Option<ByokSecret>, AiError> {
        let key = byok_entry_username(account_id, provider);
        let guard = self
            .0
            .lock()
            .map_err(|_| AiError::internal("almacén en memoria bloqueado"))?;
        guard.get(&key).cloned().map(ByokSecret::new).transpose()
    }

    fn write(
        &self,
        account_id: &str,
        provider: ByokProviderId,
        secret: &ByokSecret,
    ) -> Result<(), AiError> {
        let key = byok_entry_username(account_id, provider);
        self.0
            .lock()
            .map_err(|_| AiError::internal("almacén en memoria bloqueado"))?
            .insert(key, secret.expose().to_owned());
        Ok(())
    }

    fn delete(&self, account_id: &str, provider: ByokProviderId) -> Result<(), AiError> {
        let key = byok_entry_username(account_id, provider);
        self.0
            .lock()
            .map_err(|_| AiError::internal("almacén en memoria bloqueado"))?
            .remove(&key);
        Ok(())
    }
}

pub fn validate_ollama_loopback_url(raw: &str) -> Result<Url, AiError> {
    let trimmed = raw.trim();
    let parsed = Url::parse(trimmed).map_err(|_| {
        AiError::validation("La dirección de Ollama debe ser una URL local válida (ej. http://localhost:11434).")
    })?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err(AiError::validation(
            "La dirección de Ollama debe usar http:// o https://.",
        ));
    }
    let Some(host) = parsed.host_str() else {
        return Err(AiError::validation("La URL de Ollama debe incluir host."));
    };
    let is_loopback = host.eq_ignore_ascii_case("localhost")
        || host == "127.0.0.1"
        || host == "::1"
        || host == "[::1]";
    if !is_loopback {
        return Err(AiError::validation(
            "Por seguridad clínica, el LLM local solo se conecta a direcciones locales (localhost / 127.0.0.1).",
        ));
    }
    Ok(parsed)
}

/// Validates a model identifier before embedding it in a URL path segment (prevents `../`, `?`, `#`).
pub fn validate_model_segment(model: &str) -> Result<&str, AiError> {
    let trimmed = model.trim();
    if trimmed.is_empty()
        || trimmed.len() > 128
        || !trimmed
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
    {
        return Err(AiError::validation(
            "El identificador del modelo contiene caracteres no permitidos.",
        ));
    }
    Ok(trimmed)
}

fn build_http_client(timeout_secs: u64) -> Result<Client, AiError> {
    Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(timeout_secs))
        .user_agent(concat!("nightingale/", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|_| AiError::internal("No se pudo inicializar el cliente HTTP para IA."))
}

async fn parse_provider_json_response(
    resp: reqwest::Response,
    provider_label: &str,
) -> Result<Value, AiError> {
    let status = resp.status();
    let json_body: Value = resp
        .json()
        .await
        .map_err(|_| AiError::unavailable(format!("Respuesta inválida de {provider_label}.")))?;
    if !status.is_success() {
        return Err(AiError::new(
            "AI_PROVIDER_ERROR",
            format!("{provider_label} devolvió estado HTTP {}.", status.as_u16()),
        ));
    }
    Ok(json_body)
}

pub struct ByokAdapter {
    pub provider: ByokProviderId,
    pub model: String,
    pub api_key: ByokSecret,
}

impl AiProviderPort for ByokAdapter {
    fn complete<'a>(&'a self, request: &'a AiRequest) -> AiBoxFuture<'a, Result<AiCompletionOutcome, AiError>> {
        Box::pin(async move {
            let model = self.model.trim();
            if model.is_empty() {
                return Err(AiError::validation(
                    "Indica el identificador del modelo para tu proveedor BYOK.",
                ));
            }
            let client = build_http_client(60)?;

            match self.provider {
                ByokProviderId::Openai | ByokProviderId::Openrouter => {
                    let endpoint = match self.provider {
                        ByokProviderId::Openai => "https://api.openai.com/v1/chat/completions",
                        ByokProviderId::Openrouter => "https://openrouter.ai/api/v1/chat/completions",
                        _ => unreachable!(),
                    };
                    let messages: Vec<Value> = request
                        .messages
                        .iter()
                        .map(|m| json!({ "role": m.role.as_str(), "content": m.content }))
                        .collect();
                    let mut body = json!({
                        "model": model,
                        "messages": messages,
                        "max_tokens": request.max_tokens,
                    });
                    if let Some(temp_val) = parse_temperature_json(request.temperature.as_deref()) {
                        body["temperature"] = temp_val;
                    }
                    if self.provider == ByokProviderId::Openrouter {
                        body["provider"] = json!({
                            "data_collection": "deny",
                            "zdr": true,
                            "allow_fallbacks": false,
                        });
                    }

                    let mut auth = header::HeaderValue::from_str(&format!("Bearer {}", self.api_key.expose()))
                        .map_err(|_| AiError::validation("Clave API inválida."))?;
                    auth.set_sensitive(true);

                    let resp = client
                        .post(endpoint)
                        .header(header::AUTHORIZATION, auth)
                        .json(&body)
                        .send()
                        .await
                        .map_err(|_| AiError::unavailable("No se pudo conectar con el proveedor BYOK."))?;
                    let json_body =
                        parse_provider_json_response(resp, "El proveedor BYOK").await?;
                    let content = json_body["choices"][0]["message"]["content"]
                        .as_str()
                        .unwrap_or("")
                        .to_owned();
                    let prompt_tokens = json_body["usage"]["prompt_tokens"].as_u64().unwrap_or(0);
                    let completion_tokens = json_body["usage"]["completion_tokens"].as_u64().unwrap_or(0);
                    Ok(AiCompletionOutcome {
                        content,
                        prompt_tokens,
                        completion_tokens,
                        billed_micro_usd: None,
                        balance_after_micro_usd: None,
                    })
                }
                ByokProviderId::Anthropic => {
                    let system_text: String = request
                        .messages
                        .iter()
                        .filter(|m| m.role == super::domain::AiMessageRole::System)
                        .map(|m| m.content.as_str())
                        .collect::<Vec<_>>()
                        .join("\n\n");
                    let user_messages: Vec<Value> = request
                        .messages
                        .iter()
                        .filter(|m| m.role != super::domain::AiMessageRole::System)
                        .map(|m| json!({ "role": m.role.as_str(), "content": m.content }))
                        .collect();
                    let mut body = json!({
                        "model": model,
                        "max_tokens": request.max_tokens,
                        "messages": user_messages,
                    });
                    if let Some(temp_val) = parse_temperature_json(request.temperature.as_deref()) {
                        body["temperature"] = temp_val;
                    }
                    if !system_text.is_empty() {
                        body["system"] = json!(system_text);
                    }
                    let mut api_key_hdr = header::HeaderValue::from_str(self.api_key.expose())
                        .map_err(|_| AiError::validation("Clave API de Anthropic inválida."))?;
                    api_key_hdr.set_sensitive(true);

                    let resp = client
                        .post("https://api.anthropic.com/v1/messages")
                        .header("x-api-key", api_key_hdr)
                        .header("anthropic-version", "2023-06-01")
                        .json(&body)
                        .send()
                        .await
                        .map_err(|_| AiError::unavailable("No se pudo conectar con Anthropic."))?;
                    let json_body = parse_provider_json_response(resp, "Anthropic").await?;
                    let content = json_body["content"]
                        .as_array()
                        .and_then(|arr| arr.first())
                        .and_then(|item| item["text"].as_str())
                        .unwrap_or("")
                        .to_owned();
                    let prompt_tokens = json_body["usage"]["input_tokens"].as_u64().unwrap_or(0);
                    let completion_tokens = json_body["usage"]["output_tokens"].as_u64().unwrap_or(0);
                    Ok(AiCompletionOutcome {
                        content,
                        prompt_tokens,
                        completion_tokens,
                        billed_micro_usd: None,
                        balance_after_micro_usd: None,
                    })
                }
                ByokProviderId::Gemini => {
                    let safe_model = validate_model_segment(model)?;
                    let url = format!(
                        "https://generativelanguage.googleapis.com/v1beta/models/{safe_model}:generateContent"
                    );
                    let system_text: String = request
                        .messages
                        .iter()
                        .filter(|m| m.role == super::domain::AiMessageRole::System)
                        .map(|m| m.content.as_str())
                        .collect::<Vec<_>>()
                        .join("\n\n");
                    let contents: Vec<Value> = request
                        .messages
                        .iter()
                        .filter(|m| m.role != super::domain::AiMessageRole::System)
                        .map(|m| {
                            let role = if m.role == super::domain::AiMessageRole::Assistant {
                                "model"
                            } else {
                                "user"
                            };
                            json!({ "role": role, "parts": [{ "text": m.content }] })
                        })
                        .collect();
                    let mut gen_config = json!({ "maxOutputTokens": request.max_tokens });
                    if let Some(temp_val) = parse_temperature_json(request.temperature.as_deref()) {
                        gen_config["temperature"] = temp_val;
                    }
                    let mut body = json!({
                        "contents": contents,
                        "generationConfig": gen_config
                    });
                    if !system_text.is_empty() {
                        body["systemInstruction"] = json!({ "parts": [{ "text": system_text }] });
                    }
                    let mut key_hdr = header::HeaderValue::from_str(self.api_key.expose())
                        .map_err(|_| AiError::validation("Clave API de Gemini inválida."))?;
                    key_hdr.set_sensitive(true);

                    let resp = client
                        .post(url)
                        .header("x-goog-api-key", key_hdr)
                        .json(&body)
                        .send()
                        .await
                        .map_err(|_| AiError::unavailable("No se pudo conectar con Gemini API."))?;
                    let json_body = parse_provider_json_response(resp, "Gemini API").await?;
                    let content = json_body["candidates"][0]["content"]["parts"][0]["text"]
                        .as_str()
                        .unwrap_or("")
                        .to_owned();
                    let prompt_tokens = json_body["usageMetadata"]["promptTokenCount"]
                        .as_u64()
                        .unwrap_or(0);
                    let completion_tokens = json_body["usageMetadata"]["candidatesTokenCount"]
                        .as_u64()
                        .unwrap_or(0);
                    Ok(AiCompletionOutcome {
                        content,
                        prompt_tokens,
                        completion_tokens,
                        billed_micro_usd: None,
                        balance_after_micro_usd: None,
                    })
                }
            }
        })
    }
}

pub struct LocalLlmAdapter {
    pub endpoint: String,
    pub model: String,
}

impl LocalLlmAdapter {
    pub async fn list_models(endpoint: &str) -> Result<Vec<OllamaModelInfo>, AiError> {
        let base = validate_ollama_loopback_url(endpoint)?;
        let client = build_http_client(10)?;

        if let Ok(tags_url) = base.join("api/tags")
            && let Ok(resp) = client.get(tags_url).send().await
            && resp.status().is_success()
            && let Ok(json_body) = resp.json::<Value>().await
            && let Some(models) = json_body["models"].as_array()
        {
            return Ok(models
                .iter()
                .filter_map(|m| {
                    m["name"].as_str().map(|name| OllamaModelInfo {
                        name: name.to_owned(),
                        size_bytes: m["size"].as_u64(),
                    })
                })
                .collect());
        }

        if let Ok(v1_url) = base.join("v1/models")
            && let Ok(resp) = client.get(v1_url).send().await
            && resp.status().is_success()
            && let Ok(json_body) = resp.json::<Value>().await
            && let Some(models) = json_body["data"].as_array()
        {
            return Ok(models
                .iter()
                .filter_map(|m| {
                    m["id"].as_str().map(|name| OllamaModelInfo {
                        name: name.to_owned(),
                        size_bytes: None,
                    })
                })
                .collect());
        }

        Err(AiError::unavailable(
            "No se pudo conectar con Ollama o LM Studio en la dirección local indicada.",
        ))
    }
}

impl AiProviderPort for LocalLlmAdapter {
    fn complete<'a>(&'a self, request: &'a AiRequest) -> AiBoxFuture<'a, Result<AiCompletionOutcome, AiError>> {
        Box::pin(async move {
            let base = validate_ollama_loopback_url(&self.endpoint)?;
            let model = self.model.trim();
            if model.is_empty() {
                return Err(AiError::validation(
                    "Selecciona o escribe un modelo local (ej. qwen2.5:7b) antes de continuar.",
                ));
            }
            let client = build_http_client(90)?;
            let messages: Vec<Value> = request
                .messages
                .iter()
                .map(|m| json!({ "role": m.role.as_str(), "content": m.content }))
                .collect();

            let chat_url = base
                .join("api/chat")
                .map_err(|_| AiError::validation("URL local de Ollama inválida."))?;
            let body = json!({
                "model": model,
                "messages": messages,
                "stream": false,
                "options": {
                    "num_predict": request.max_tokens,
                }
            });

            if let Ok(resp) = client.post(chat_url).json(&body).send().await
                && resp.status().is_success()
            {
                let json_body: Value = resp
                    .json()
                    .await
                    .map_err(|_| AiError::unavailable("Respuesta inválida del modelo local."))?;
                let content = json_body["message"]["content"]
                    .as_str()
                    .unwrap_or("")
                    .to_owned();
                if !content.is_empty() {
                    return Ok(AiCompletionOutcome {
                        content,
                        prompt_tokens: json_body["prompt_eval_count"].as_u64().unwrap_or(0),
                        completion_tokens: json_body["eval_count"].as_u64().unwrap_or(0),
                        billed_micro_usd: None,
                        balance_after_micro_usd: None,
                    });
                }
            }

            let v1_url = base
                .join("v1/chat/completions")
                .map_err(|_| AiError::validation("URL local inválida."))?;
            let v1_body = json!({
                "model": model,
                "messages": messages,
                "max_tokens": request.max_tokens,
            });
            let resp = client
                .post(v1_url)
                .json(&v1_body)
                .send()
                .await
                .map_err(|_| {
                    AiError::unavailable("No se pudo conectar con el servidor local (Ollama/LM Studio).")
                })?;
            let status = resp.status();
            let json_body: Value = resp
                .json()
                .await
                .map_err(|_| AiError::unavailable("Respuesta inválida del modelo local."))?;
            if !status.is_success() {
                return Err(AiError::new(
                    "AI_PROVIDER_ERROR",
                    format!("El servidor local devolvió estado HTTP {}.", status.as_u16()),
                ));
            }
            let content = json_body["choices"][0]["message"]["content"]
                .as_str()
                .unwrap_or("")
                .to_owned();
            Ok(AiCompletionOutcome {
                content,
                prompt_tokens: json_body["usage"]["prompt_tokens"].as_u64().unwrap_or(0),
                completion_tokens: json_body["usage"]["completion_tokens"].as_u64().unwrap_or(0),
                billed_micro_usd: None,
                balance_after_micro_usd: None,
            })
        })
    }
}
