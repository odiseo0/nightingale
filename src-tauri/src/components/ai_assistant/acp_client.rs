//! Sandboxed ACP (Agent Client Protocol) JSON-RPC 2.0 client over `stdio` (`T28`).
//! Enforces `AI-O03` (local detection + handshake verification) and `AI-O06`
//! (mandatory explicit consent, empty sandboxed `cwd`, MCP-only CLI flags,
//! allowlisted binary names, and strict denial of `fs/*`, `terminal/*`, and non-MCP tools).

use super::domain::{
    AcpAdapterId, AcpAdapterStatus, AcpHandshakeResult, AiBoxFuture, AiCompletionOutcome, AiError,
    AiProviderPort, AiRequest,
};
use super::mcp_server::{
    ALLOWED_MCP_TOOLS, LoopbackMcpBridge, MAX_ACP_LINE_BYTES, McpToolRegistry, read_bounded_line,
};
use serde_json::{Value, json};
use std::io::{BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::{
    Arc,
    atomic::{AtomicBool, Ordering},
    mpsc::Receiver,
};
use std::time::{Duration, Instant};

#[derive(Debug, Clone, Copy)]
pub struct AcpAdapterSpec {
    pub id: AcpAdapterId,
    pub label: &'static str,
    pub command_name: &'static str,
    pub allowed_stems: &'static [&'static str],
    pub install_url: &'static str,
    pub mcp_only_note: &'static str,
}

pub const ACP_ADAPTER_CATALOG: [AcpAdapterSpec; 4] = [
    AcpAdapterSpec {
        id: AcpAdapterId::Agy,
        label: "Antigravity (Google)",
        command_name: "agy",
        allowed_stems: &["agy"],
        install_url: "https://antigravity.google/docs",
        mcp_only_note: "Ejecuta agy acp en carpeta vacía con fs/* y terminal/* denegados en el cliente.",
    },
    AcpAdapterSpec {
        id: AcpAdapterId::GeminiCli,
        label: "Gemini CLI (Google)",
        command_name: "gemini",
        allowed_stems: &["gemini"],
        install_url: "https://github.com/google-gemini/gemini-cli",
        mcp_only_note: "Desactiva herramientas nativas (--allowed-tools= solo-MCP) en carpeta vacía.",
    },
    AcpAdapterSpec {
        id: AcpAdapterId::ClaudeCode,
        label: "Claude Code (Anthropic)",
        command_name: "claude",
        allowed_stems: &["claude", "claude-agent-acp"],
        install_url: "https://docs.anthropic.com/en/docs/claude-code",
        mcp_only_note: "Desactiva herramientas nativas (--disallowedTools Bash,Edit,Write,Read,MultiEdit,Glob,Grep) en carpeta vacía.",
    },
    AcpAdapterSpec {
        id: AcpAdapterId::Codex,
        label: "Codex CLI (OpenAI)",
        command_name: "codex",
        allowed_stems: &["codex", "codex-acp"],
        install_url: "https://github.com/openai/codex",
        mcp_only_note: "Ejecuta en modo solo-lectura aislado (--sandbox read-only) en carpeta vacía.",
    },
];

pub fn spec_for(id: AcpAdapterId) -> AcpAdapterSpec {
    ACP_ADAPTER_CATALOG
        .iter()
        .find(|s| s.id == id)
        .copied()
        .unwrap_or(ACP_ADAPTER_CATALOG[0])
}

/// Strict MCP-only CLI arguments per adapter (defense-in-depth alongside `cwd` and JSON-RPC denial).
pub fn build_mcp_only_args(id: AcpAdapterId) -> Vec<String> {
    match id {
        AcpAdapterId::Agy => vec!["acp".to_owned()],
        AcpAdapterId::GeminiCli => vec![
            "--experimental-acp".to_owned(),
            "--allowed-tools".to_owned(),
            "mcp".to_owned(),
        ],
        AcpAdapterId::ClaudeCode => vec![
            "--acp".to_owned(),
            "--disallowedTools".to_owned(),
            "Bash,Edit,Write,Read,MultiEdit,Glob,Grep,WebFetch,WebSearch".to_owned(),
        ],
        AcpAdapterId::Codex => vec![
            "acp".to_owned(),
            "--sandbox".to_owned(),
            "read-only".to_owned(),
        ],
    }
}

/// Guardrail evaluator for incoming ACP agent->client JSON-RPC requests.
/// Always denies `fs/*`, `terminal/*`, and non-MCP `session/request_permission`.
pub fn evaluate_agent_rpc_request(req: &Value) -> Value {
    let id = req.get("id").cloned().unwrap_or(Value::Null);
    let method = req.get("method").and_then(Value::as_str).unwrap_or("");
    if method.starts_with("fs/") || method.starts_with("terminal/") {
        return json!({
            "jsonrpc": "2.0",
            "id": id,
            "error": {
                "code": -32001,
                "message": "Acceso a archivos locales y terminal denegado por Nightingale (ACP Sandbox)."
            }
        });
    }
    if method == "session/request_permission" {
        let tool_name = req["params"]["tool"]["name"]
            .as_str()
            .or_else(|| req["params"]["toolCall"]["name"].as_str())
            .unwrap_or("");
        if ALLOWED_MCP_TOOLS.contains(&tool_name) {
            return json!({
                "jsonrpc": "2.0",
                "id": id,
                "result": { "outcome": { "outcome": "selected", "optionId": "allow_once" } }
            });
        }
        return json!({
            "jsonrpc": "2.0",
            "id": id,
            "error": {
                "code": -32001,
                "message": "Permiso denegado: solo se permiten herramientas MCP internas de Nightingale."
            }
        });
    }
    json!({
        "jsonrpc": "2.0",
        "id": id,
        "error": {
            "code": -32601,
            "message": "Operación de cliente no soportada en el sandbox clínico de Nightingale."
        }
    })
}

pub fn is_allowed_custom_binary(id: AcpAdapterId, path: &Path) -> bool {
    let Some(stem) = path.file_stem().and_then(|s| s.to_str()) else {
        return false;
    };
    let lower = stem.to_ascii_lowercase();
    spec_for(id).allowed_stems.contains(&lower.as_str())
}

pub fn resolve_adapter_executable(
    id: AcpAdapterId,
    custom_path: Option<&str>,
) -> Option<PathBuf> {
    if let Some(custom) = custom_path.map(str::trim).filter(|s| !s.is_empty()) {
        let candidate = PathBuf::from(custom);
        if candidate.is_file() && is_allowed_custom_binary(id, &candidate) {
            return Some(candidate);
        }
        return None;
    }
    let cmd = spec_for(id).command_name;
    let exts: &[&str] = if cfg!(windows) {
        &[".exe", ".cmd", ".bat", ""]
    } else {
        &[""]
    };

    if let Some(path_var) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path_var) {
            for ext in exts {
                let candidate = dir.join(format!("{cmd}{ext}"));
                if candidate.is_file() {
                    return Some(candidate);
                }
            }
        }
    }

    let mut extra_dirs = Vec::new();
    #[cfg(windows)]
    {
        if let Some(local) = std::env::var_os("LOCALAPPDATA") {
            extra_dirs.push(PathBuf::from(&local).join("Programs").join("Antigravity").join("bin"));
            extra_dirs.push(PathBuf::from(&local).join("Programs").join("Antigravity"));
        }
        if let Some(appdata) = std::env::var_os("APPDATA") {
            extra_dirs.push(PathBuf::from(appdata).join("npm"));
        }
    }
    #[cfg(not(windows))]
    {
        if let Some(home) = std::env::var_os("HOME") {
            extra_dirs.push(PathBuf::from(&home).join(".local").join("bin"));
            extra_dirs.push(PathBuf::from(&home).join(".npm-global").join("bin"));
        }
        extra_dirs.push(PathBuf::from("/usr/local/bin"));
        extra_dirs.push(PathBuf::from("/opt/homebrew/bin"));
    }

    for dir in extra_dirs {
        for ext in exts {
            let candidate = dir.join(format!("{cmd}{ext}"));
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }

    None
}

pub fn detect_acp_adapters(
    selected_id: AcpAdapterId,
    custom_path: Option<&str>,
) -> Vec<AcpAdapterStatus> {
    ACP_ADAPTER_CATALOG
        .iter()
        .map(|spec| {
            let override_path = if spec.id == selected_id {
                custom_path
            } else {
                None
            };
            let detected = resolve_adapter_executable(spec.id, override_path);
            AcpAdapterStatus {
                adapter_id: spec.id,
                label: spec.label.to_owned(),
                command_name: spec.command_name.to_owned(),
                detected_path: detected.as_ref().map(|p| p.display().to_string()),
                available: detected.is_some(),
                install_url: spec.install_url.to_owned(),
                mcp_only_note: spec.mcp_only_note.to_owned(),
            }
        })
        .collect()
}

struct SandboxGuard {
    dir: PathBuf,
    child: Option<Child>,
}

impl Drop for SandboxGuard {
    fn drop(&mut self) {
        if let Some(mut child) = self.child.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

struct SpawnedAcp {
    exe_str: String,
    guard: SandboxGuard,
    stdin: ChildStdin,
    rx: Receiver<String>,
}

fn send_acp_json(stdin: &mut ChildStdin, val: &Value) -> Result<(), AiError> {
    writeln!(stdin, "{val}")
        .and_then(|_| stdin.flush())
        .map_err(|_| AiError::unavailable("Se interrumpió la comunicación con el adaptador ACP."))
}

fn spawn_sandboxed_acp(
    sandbox_root: &Path,
    adapter_id: AcpAdapterId,
    custom_path: Option<&str>,
) -> Result<SpawnedAcp, AiError> {
    if let Some(custom) = custom_path.map(str::trim).filter(|s| !s.is_empty())
        && !is_allowed_custom_binary(adapter_id, Path::new(custom))
    {
        return Err(AiError::validation(format!(
            "La ruta personalizada debe apuntar al ejecutable oficial de {}.",
            spec_for(adapter_id).command_name
        )));
    }

    let exe = resolve_adapter_executable(adapter_id, custom_path).ok_or_else(|| {
        AiError::not_configured(format!(
            "No se encontró el adaptador `{}` en PATH ni en la ruta personalizada.",
            spec_for(adapter_id).command_name
        ))
    })?;
    let exe_str = exe.display().to_string();
    let sandbox_dir = sandbox_root.join(format!("acp-sandbox-{}", uuid::Uuid::now_v7()));
    std::fs::create_dir_all(&sandbox_dir)
        .map_err(|_| AiError::internal("No se pudo crear el directorio sandbox para ACP."))?;
    let mut guard = SandboxGuard {
        dir: sandbox_dir.clone(),
        child: None,
    };

    let args = build_mcp_only_args(adapter_id);
    let mut cmd = Command::new(&exe);
    cmd.args(&args)
        .current_dir(&sandbox_dir)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let mut child = cmd.spawn().map_err(|_| {
        AiError::unavailable("No se pudo iniciar el subproceso del adaptador ACP.")
    })?;
    let mut stdin = child
        .stdin
        .take()
        .ok_or_else(|| AiError::internal("No se pudo abrir stdin del adaptador ACP."))?;
    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| AiError::internal("No se pudo abrir stdout del adaptador ACP."))?;
    guard.child = Some(child);

    let (tx, rx) = std::sync::mpsc::sync_channel::<String>(64);
    std::thread::spawn(move || {
        let mut reader = BufReader::new(stdout);
        let mut line = String::new();
        while let Ok(n) = read_bounded_line(&mut reader, &mut line, MAX_ACP_LINE_BYTES) {
            if n == 0 {
                break;
            }
            if tx.send(line.trim().to_owned()).is_err() {
                break;
            }
        }
    });

    send_acp_json(
        &mut stdin,
        &json!({
            "jsonrpc": "2.0",
            "id": 1,
            "method": "initialize",
            "params": {
                "protocolVersion": 1,
                "clientCapabilities": {
                    "fs": { "readTextFile": false, "writeTextFile": false },
                    "terminal": false
                },
                "clientInfo": { "name": "nightingale-desktop", "version": env!("CARGO_PKG_VERSION") }
            }
        }),
    )?;

    Ok(SpawnedAcp {
        exe_str,
        guard,
        stdin,
        rx,
    })
}

pub fn test_acp_adapter(
    sandbox_root: &Path,
    adapter_id: AcpAdapterId,
    custom_path: Option<&str>,
    privacy_consent_accepted: bool,
) -> Result<AcpHandshakeResult, AiError> {
    if !privacy_consent_accepted {
        return Err(AiError::permission_denied(
            "Debes confirmar el aviso de privacidad y aislamiento ACP (AI-O06) antes de verificar la conexión.",
        ));
    }

    let spawned = spawn_sandboxed_acp(sandbox_root, adapter_id, custom_path)?;
    let _guard = spawned.guard;
    let deadline = Instant::now() + Duration::from_secs(10);

    while Instant::now() < deadline {
        match spawned.rx.recv_timeout(Duration::from_millis(150)) {
            Ok(line) if !line.is_empty() => {
                if let Ok(msg) = serde_json::from_str::<Value>(&line)
                    && msg.get("id").and_then(Value::as_i64) == Some(1)
                {
                    if let Some(err) = msg.get("error") {
                        return Ok(AcpHandshakeResult {
                            adapter_id,
                            executable_path: spawned.exe_str,
                            protocol_version: None,
                            agent_name: None,
                            agent_version: None,
                            ok: false,
                            message: err["message"]
                                .as_str()
                                .unwrap_or("El adaptador rechazó initialize.")
                                .to_owned(),
                        });
                    }
                    let res = &msg["result"];
                    return Ok(AcpHandshakeResult {
                        adapter_id,
                        executable_path: spawned.exe_str,
                        protocol_version: res["protocolVersion"]
                            .as_u64()
                            .map(|v| v.to_string())
                            .or_else(|| res["protocolVersion"].as_str().map(str::to_owned)),
                        agent_name: res["agentInfo"]["name"].as_str().map(str::to_owned),
                        agent_version: res["agentInfo"]["version"].as_str().map(str::to_owned),
                        ok: true,
                        message: "Handshake ACP verificado en sandbox aislado.".to_owned(),
                    });
                }
            }
            Ok(_) => continue,
            Err(std::sync::mpsc::RecvTimeoutError::Timeout) => continue,
            _ => break,
        }
    }

    Ok(AcpHandshakeResult {
        adapter_id,
        executable_path: spawned.exe_str,
        protocol_version: None,
        agent_name: None,
        agent_version: None,
        ok: false,
        message: "Tiempo de espera agotado (10 s) esperando respuesta ACP.".to_owned(),
    })
}

pub fn run_acp_prompt_sync(
    sandbox_root: &Path,
    adapter_id: AcpAdapterId,
    custom_path: Option<&str>,
    privacy_consent_accepted: bool,
    request: &AiRequest,
    registry: Arc<McpToolRegistry>,
    cancel_flag: &AtomicBool,
) -> Result<AiCompletionOutcome, AiError> {
    if !privacy_consent_accepted {
        return Err(AiError::permission_denied(
            "Debes aceptar el aviso de privacidad y aislamiento ACP en Configuración → Inteligencia Artificial.",
        ));
    }
    let current_exe = std::env::current_exe().map_err(|_| {
        AiError::internal("No se pudo localizar el ejecutable de Nightingale para el puente MCP.")
    })?;

    let bridge = LoopbackMcpBridge::start(registry)?;
    let mut spawned = spawn_sandboxed_acp(sandbox_root, adapter_id, custom_path)?;

    let deadline = Instant::now() + Duration::from_secs(90);
    let mut initialized = false;
    let mut session_id: Option<String> = None;
    let mut prompt_sent = false;
    let mut collected_text = String::new();

    while Instant::now() < deadline {
        if cancel_flag.load(Ordering::Relaxed) {
            return Err(AiError::new("CANCELLED", "La solicitud de IA fue cancelada."));
        }
        match spawned.rx.recv_timeout(Duration::from_millis(120)) {
            Ok(line) if !line.is_empty() => {
                let Ok(msg) = serde_json::from_str::<Value>(&line) else {
                    continue;
                };
                if msg.get("method").is_some() && msg.get("id").is_some() {
                    let reply = evaluate_agent_rpc_request(&msg);
                    send_acp_json(&mut spawned.stdin, &reply)?;
                    continue;
                }
                if msg.get("method").and_then(Value::as_str) == Some("session/update") {
                    if let Some(chunk) = msg["params"]["update"]["content"]["text"].as_str() {
                        collected_text.push_str(chunk);
                    } else if let Some(chunk) = msg["params"]["delta"]["text"].as_str() {
                        collected_text.push_str(chunk);
                    }
                    continue;
                }
                let msg_id = msg.get("id").and_then(Value::as_i64);
                if let Some(err) = msg.get("error") {
                    let detail = err["message"]
                        .as_str()
                        .unwrap_or("Error del adaptador ACP.");
                    return Err(AiError::new("AI_PROVIDER_ERROR", detail));
                }
                if msg_id == Some(1) && !initialized {
                    initialized = true;
                    send_acp_json(
                        &mut spawned.stdin,
                        &json!({
                            "jsonrpc": "2.0",
                            "id": 2,
                            "method": "session/new",
                            "params": {
                                "cwd": spawned.guard.dir.display().to_string(),
                                "mcpServers": [{
                                    "name": "nightingale",
                                    "command": current_exe.display().to_string(),
                                    "args": [
                                        "--nightingale-mcp-stdio",
                                        bridge.addr.to_string()
                                    ],
                                    "env": [
                                        { "name": "NIGHTINGALE_MCP_TOKEN", "value": bridge.token }
                                    ]
                                }]
                            }
                        }),
                    )?;
                } else if msg_id == Some(2) && session_id.is_none() {
                    let sid = msg["result"]["sessionId"]
                        .as_str()
                        .unwrap_or("default")
                        .to_owned();
                    session_id = Some(sid.clone());
                    let combined_prompt = request
                        .messages
                        .iter()
                        .map(|m| format!("[{}]\n{}", m.role.as_str(), m.content))
                        .collect::<Vec<_>>()
                        .join("\n\n");
                    prompt_sent = true;
                    send_acp_json(
                        &mut spawned.stdin,
                        &json!({
                            "jsonrpc": "2.0",
                            "id": 3,
                            "method": "session/prompt",
                            "params": {
                                "sessionId": sid,
                                "prompt": [{ "type": "text", "text": combined_prompt }]
                            }
                        }),
                    )?;
                } else if msg_id == Some(3) && prompt_sent {
                    if collected_text.is_empty()
                        && let Some(text) = msg["result"]["content"]
                            .as_array()
                            .and_then(|arr| arr.first())
                            .and_then(|c| c["text"].as_str())
                    {
                        collected_text.push_str(text);
                    }
                    return Ok(AiCompletionOutcome {
                        content: collected_text,
                        prompt_tokens: 0,
                        completion_tokens: 0,
                        billed_micro_usd: None,
                        balance_after_micro_usd: None,
                    });
                }
            }
            Ok(_) => continue,
            Err(std::sync::mpsc::RecvTimeoutError::Timeout) => continue,
            Err(_) => break,
        }
    }

    Err(AiError::unavailable(
        "El adaptador ACP no completó la respuesta dentro del tiempo límite.",
    ))
}

pub struct AcpProviderAdapter {
    pub sandbox_root: PathBuf,
    pub adapter_id: AcpAdapterId,
    pub custom_path: Option<String>,
    pub privacy_consent_accepted: bool,
    pub registry: Arc<McpToolRegistry>,
    pub cancel_flag: Arc<AtomicBool>,
}

impl AiProviderPort for AcpProviderAdapter {
    fn complete<'a>(
        &'a self,
        request: &'a AiRequest,
    ) -> AiBoxFuture<'a, Result<AiCompletionOutcome, AiError>> {
        let root = self.sandbox_root.clone();
        let adapter_id = self.adapter_id;
        let custom_path = self.custom_path.clone();
        let consent = self.privacy_consent_accepted;
        let registry = Arc::clone(&self.registry);
        let cancel_flag = Arc::clone(&self.cancel_flag);
        let req_cloned = request.clone();
        Box::pin(async move {
            tokio::task::spawn_blocking(move || {
                run_acp_prompt_sync(
                    &root,
                    adapter_id,
                    custom_path.as_deref(),
                    consent,
                    &req_cloned,
                    registry,
                    &cancel_flag,
                )
            })
            .await
            .map_err(|_| AiError::internal("Falló la ejecución del subproceso ACP."))?
        })
    }
}
