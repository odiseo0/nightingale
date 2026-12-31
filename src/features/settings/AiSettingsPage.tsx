import { useCallback, useEffect, useId, useRef, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  ArrowSquareOut,
  CheckCircle,
  CircleNotch,
  Cpu,
  Key,
  Power,
  ShieldCheck,
  SlidersHorizontal,
  Sparkle,
  TerminalWindow,
  Trash,
  Warning,
} from "@phosphor-icons/react";
import { useOptionalSessionAccess } from "../../app/SessionAccessContext";
import Select from "../../components/primitives/Select";
import {
  detectAcpAdapters,
  getAiStatus,
  listOllamaModels,
  parseAiError,
  privacyBadgeMeta,
  saveAiConfig,
  setByokKey,
  testAcpAdapter,
  type AcpAdapterId,
  type AcpAdapterStatus,
  type AcpHandshakeResult,
  type AiConfigView,
  type AiProviderKind,
  type AiStatusView,
  type ByokProviderId,
  type OllamaModelInfo,
} from "../../shared/api/ai";
import { subscribeAccountChanges } from "../../shared/api/sync-events";
import { showToast } from "../../shared/ui/toast";
import AiCreditsPanel from "./AiCreditsPanel";

type OwnAiMode = "acp" | "byok" | "ollama";

export default function AiSettingsPage() {
  const baseId = useId();
  const session = useOptionalSessionAccess();
  const isOwner = session?.accountScreen?.viewerRole === "owner";
  const timeZone = session?.accountScreen?.account?.timeZone ?? "UTC";

  const [status, setStatus] = useState<AiStatusView | null>(null);
  const [config, setConfig] = useState<AiConfigView | null>(null);
  const [ownMode, setOwnMode] = useState<OwnAiMode>("acp");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // ACP state
  const [adapters, setAdapters] = useState<AcpAdapterStatus[]>([]);
  const [detectingAcp, setDetectingAcp] = useState(false);
  const [testingAcp, setTestingAcp] = useState(false);
  const [handshake, setHandshake] = useState<AcpHandshakeResult | null>(null);

  // BYOK state (never displays raw saved key)
  const [byokInput, setByokInput] = useState("");
  const [savingKey, setSavingKey] = useState(false);
  const [confirmDeleteKey, setConfirmDeleteKey] = useState(false);

  // Ollama state
  const [ollamaModels, setOllamaModels] = useState<OllamaModelInfo[]>([]);
  const [detectingOllama, setDetectingOllama] = useState(false);
  const genRef = useRef(0);
  const radioRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const loadStatus = useCallback(async () => {
    const req = ++genRef.current;
    setLoading(true);
    setError(null);
    try {
      const view = await getAiStatus();
      if (req !== genRef.current) return;
      setStatus(view);
      setConfig(view.config);
      if (
        view.config.providerKind === "acp" ||
        view.config.providerKind === "byok" ||
        view.config.providerKind === "ollama"
      ) {
        setOwnMode(view.config.providerKind);
      }
      const detected = await detectAcpAdapters({
        adapterId: view.config.acpAdapter,
        customPath: view.config.acpCustomPath,
      }).catch(() => []);
      if (req !== genRef.current) return;
      setAdapters(detected);
    } catch (err: unknown) {
      if (req !== genRef.current) return;
      setError(parseAiError(err).message);
    } finally {
      if (req === genRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStatus();
    const unsub = subscribeAccountChanges(() => {
      setHandshake(null);
      setByokInput("");
      setOllamaModels([]);
      void loadStatus();
    });
    return () => {
      genRef.current += 1;
      unsub();
    };
  }, [loadStatus]);

  async function persistConfig(next: AiConfigView) {
    setSaving(true);
    setError(null);
    try {
      const updated = await saveAiConfig({
        providerKind: next.providerKind,
        creditsProvider: next.creditsProvider,
        acpAdapter: next.acpAdapter,
        acpCustomPath: next.acpCustomPath,
        acpPrivacyConsentAccepted: next.acpPrivacyConsentAccepted,
        byokProvider: next.byokProvider,
        byokModel: next.byokModel,
        ollamaEndpoint: next.ollamaEndpoint,
        ollamaModel: next.ollamaModel,
      });
      setStatus(updated);
      setConfig(updated.config);
      showToast("Configuración de IA guardada.", { tone: "success" });
    } catch (err: unknown) {
      setError(parseAiError(err).message);
    } finally {
      setSaving(false);
    }
  }

  async function handleDetectAcp() {
    if (!config) return;
    setDetectingAcp(true);
    setError(null);
    try {
      const found = await detectAcpAdapters({
        adapterId: config.acpAdapter,
        customPath: config.acpCustomPath,
      });
      setAdapters(found);
    } catch (err: unknown) {
      setError(parseAiError(err).message);
    } finally {
      setDetectingAcp(false);
    }
  }

  async function handleTestAcp() {
    if (!config || !config.acpPrivacyConsentAccepted) return;
    setTestingAcp(true);
    setHandshake(null);
    setError(null);
    try {
      const res = await testAcpAdapter({
        adapterId: config.acpAdapter,
        customPath: config.acpCustomPath,
        privacyConsentAccepted: config.acpPrivacyConsentAccepted,
      });
      setHandshake(res);
    } catch (err: unknown) {
      setError(parseAiError(err).message);
    } finally {
      setTestingAcp(false);
    }
  }

  async function handleSaveByokKey(clear: boolean) {
    if (!config) return;
    setSavingKey(true);
    setError(null);
    try {
      const updated = await setByokKey({
        provider: config.byokProvider,
        apiKey: clear ? null : byokInput,
      });
      setStatus(updated);
      setConfig((prev) =>
        prev
          ? {
              ...prev,
              byokHasKey: updated.config.byokKeysConfigured[prev.byokProvider],
              byokKeysConfigured: updated.config.byokKeysConfigured,
            }
          : updated.config,
      );
      setByokInput("");
      showToast(
        clear
          ? "Clave API eliminada del almacén seguro."
          : "Clave API guardada en el almacén seguro del sistema.",
        { tone: "success" },
      );
    } catch (err: unknown) {
      setError(parseAiError(err).message);
    } finally {
      setSavingKey(false);
    }
  }

  async function handleDetectOllama() {
    if (!config) return;
    setDetectingOllama(true);
    setError(null);
    try {
      const models = await listOllamaModels(config.ollamaEndpoint);
      setOllamaModels(models);
      if (models.length > 0 && !config.ollamaModel.trim()) {
        setConfig({ ...config, ollamaModel: models[0].name });
      }
      showToast(`${models.length} modelo(s) locales detectados.`, { tone: "success" });
    } catch (err: unknown) {
      setError(parseAiError(err).message);
    } finally {
      setDetectingOllama(false);
    }
  }

  if (loading || !config || !status) {
    return (
      <div className="settings-stack">
        <section className="settings-panel">
          <div className="state-block" role="status">
            <CircleNotch size={24} className="spin" aria-hidden="true" />
            <p className="muted">Cargando opciones de inteligencia artificial…</p>
          </div>
        </section>
      </div>
    );
  }

  const badgeMeta = privacyBadgeMeta(status.privacyBadge);
  const topMode: "none" | "openrouter_credits" | "own" =
    config.providerKind === "none"
      ? "none"
      : config.providerKind === "openrouter_credits"
        ? "openrouter_credits"
        : "own";
  const selectedByokHasKey = config.byokKeysConfigured[config.byokProvider];

  function selectTopMode(mode: "none" | "openrouter_credits" | "own") {
    if (!config) return;
    const nextKind: AiProviderKind = mode === "own" ? ownMode : mode;
    setConfig({ ...config, providerKind: nextKind });
  }

  async function handleOpenGuide(url: string) {
    try {
      if ("__TAURI_INTERNALS__" in window) {
        await openUrl(url);
      } else {
        window.open(url, "_blank", "noopener,noreferrer");
      }
    } catch {
      showToast("No se pudo abrir la guía en el navegador.", { tone: "error" });
    }
  }

  function selectOwnMode(mode: OwnAiMode) {
    if (!config) return;
    setOwnMode(mode);
    setConfig({ ...config, providerKind: mode });
  }

  function handleRadioKeyDown(event: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    const modes: Array<"openrouter_credits" | "own" | "none"> = [
      "openrouter_credits",
      "own",
      "none",
    ];
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      nextIndex = (index + 1) % modes.length;
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      nextIndex = (index - 1 + modes.length) % modes.length;
    }
    if (nextIndex === null) return;
    event.preventDefault();
    selectTopMode(modes[nextIndex]);
    radioRefs.current[nextIndex]?.focus();
  }

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-heading">Inteligencia artificial</h1>
          <p className="muted">
            Organiza notas dictadas, prepara resúmenes antes de la consulta y agiliza tareas cotidianas. Tú siempre revisas antes de guardar.
          </p>
        </div>
        <span className="badge" data-tone={badgeMeta.tone}>
          <ShieldCheck size={14} aria-hidden="true" />
          {status.privacyLabel}
        </span>
      </div>

      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}

      <div className="settings-stack">
        <section className="settings-panel" aria-labelledby={`${baseId}-mode-title`}>
          <div className="settings-block-head">
            <div className="settings-block-head-copy">
              <h2 id={`${baseId}-mode-title`}>Cómo quieres usar la IA</h2>
              <p>Elige la opción más cómoda para tu consultorio. Puedes cambiarla cuando quieras.</p>
            </div>
          </div>

          <div className="ai-mode-grid" role="radiogroup" aria-label="Modo de Inteligencia Artificial">
            <button
              ref={(el) => {
                radioRefs.current[0] = el;
              }}
              type="button"
              role="radio"
              aria-checked={topMode === "openrouter_credits"}
              tabIndex={topMode === "openrouter_credits" ? 0 : -1}
              className="ai-mode-option"
              onClick={() => selectTopMode("openrouter_credits")}
              onKeyDown={(e) => handleRadioKeyDown(e, 0)}
            >
              <span className="ai-mode-option__head">
                <Sparkle size={18} aria-hidden="true" />
                <span>Créditos</span>
              </span>
              <span className="ai-mode-option__desc">
                Listo para usar, sin configuraciones técnicas.
              </span>
            </button>
            <button
              ref={(el) => {
                radioRefs.current[1] = el;
              }}
              type="button"
              role="radio"
              aria-checked={topMode === "own"}
              tabIndex={topMode === "own" ? 0 : -1}
              className="ai-mode-option"
              onClick={() => selectTopMode("own")}
              onKeyDown={(e) => handleRadioKeyDown(e, 1)}
            >
              <span className="ai-mode-option__head">
                <SlidersHorizontal size={18} aria-hidden="true" />
                <span>Tu propia IA</span>
              </span>
              <span className="ai-mode-option__desc">
                Conecta tu cuenta, clave personal o este equipo.
              </span>
            </button>
            <button
              ref={(el) => {
                radioRefs.current[2] = el;
              }}
              type="button"
              role="radio"
              aria-checked={topMode === "none"}
              tabIndex={topMode === "none" ? 0 : -1}
              className="ai-mode-option"
              onClick={() => selectTopMode("none")}
              onKeyDown={(e) => handleRadioKeyDown(e, 2)}
            >
              <span className="ai-mode-option__head">
                <Power size={18} aria-hidden="true" />
                <span>Desactivada</span>
              </span>
              <span className="ai-mode-option__desc">
                Solo dictado por voz sin conexión.
              </span>
            </button>
          </div>

          {topMode === "none" && (
            <div className="ai-subpanel">
              <p className="muted">
                El dictado por voz sigue funcionando en este equipo sin necesidad de internet ni inteligencia artificial.
              </p>
              <div className="settings-form-footer">
                <p className="muted">Se guarda para todo el consultorio.</p>
                <button
                  type="button"
                  className="btn btn--primary"
                  disabled={saving}
                  onClick={() => void persistConfig({ ...config, providerKind: "none" })}
                >
                  {saving ? <CircleNotch size={14} className="spin" aria-hidden="true" /> : null}
                  Guardar cambios
                </button>
              </div>
            </div>
          )}

          {topMode === "openrouter_credits" && (
            <div className="ai-subpanel">
              <AiCreditsPanel
                isOwner={isOwner}
                timeZone={timeZone}
                creditsProvider={config.creditsProvider}
                onChangeProvider={(creditsProvider) => setConfig({ ...config, creditsProvider })}
                onSavePreferences={() =>
                  void persistConfig({ ...config, providerKind: "openrouter_credits" })
                }
                savingConfig={saving}
              />
            </div>
          )}

          {topMode === "own" && (
            <div className="ai-subpanel">
              <div className="ai-own-subtabs">
                <button
                  type="button"
                  aria-pressed={ownMode === "acp"}
                  className={`btn small-button${ownMode === "acp" ? " btn--primary" : " btn--subtle"}`}
                  onClick={() => selectOwnMode("acp")}
                >
                  <TerminalWindow size={14} aria-hidden="true" />
                  Aplicación instalada
                </button>
                <button
                  type="button"
                  aria-pressed={ownMode === "byok"}
                  className={`btn small-button${ownMode === "byok" ? " btn--primary" : " btn--subtle"}`}
                  onClick={() => selectOwnMode("byok")}
                >
                  <Key size={14} aria-hidden="true" />
                  Clave propia
                </button>
                <button
                  type="button"
                  aria-pressed={ownMode === "ollama"}
                  className={`btn small-button${ownMode === "ollama" ? " btn--primary" : " btn--subtle"}`}
                  onClick={() => selectOwnMode("ollama")}
                >
                  <Cpu size={14} aria-hidden="true" />
                  En este equipo
                </button>
              </div>

              {ownMode === "acp" && (
                <div className="ai-acp-section">
                  <p className="small muted">
                    Conecta una aplicación de IA que ya tengas instalada en este equipo.
                  </p>

                  <div className="field settings-field-compact">
                    <label htmlFor={`${baseId}-acp-adapter`}>Aplicación</label>
                    <Select
                      id={`${baseId}-acp-adapter`}
                      value={config.acpAdapter}
                      onChange={(e) =>
                        setConfig({ ...config, acpAdapter: e.target.value as AcpAdapterId })
                      }
                      options={[
                        { value: "agy", label: "Antigravity" },
                        { value: "gemini_cli", label: "Gemini" },
                        { value: "claude_code", label: "Claude" },
                        { value: "codex", label: "Codex" },
                      ]}
                    />
                  </div>

                  <details className="settings-disclosure">
                    <summary>Opciones avanzadas</summary>
                    <label className="field">
                      <span>Ubicación personalizada (opcional)</span>
                      <input
                        type="text"
                        className="input-text"
                        value={config.acpCustomPath ?? ""}
                        onChange={(e) =>
                          setConfig({ ...config, acpCustomPath: e.target.value || null })
                        }
                        placeholder="Detección automática"
                      />
                    </label>
                  </details>

                  <div className="ai-consent-box">
                    <p className="small">{status.acpConsentNotice}</p>
                    <label className="checkbox-row">
                      <input
                        type="checkbox"
                        checked={config.acpPrivacyConsentAccepted}
                        onChange={(e) =>
                          setConfig({
                            ...config,
                            acpPrivacyConsentAccepted: e.target.checked,
                          })
                        }
                      />
                      <span>
                        Entiendo y acepto las condiciones de privacidad de la aplicación elegida.
                      </span>
                    </label>
                  </div>

                  <div className="settings-form-footer">
                    <div className="group">
                      <button
                        type="button"
                        className="btn"
                        disabled={detectingAcp}
                        onClick={() => void handleDetectAcp()}
                      >
                        {detectingAcp ? <CircleNotch size={14} className="spin" aria-hidden="true" /> : null}
                        Buscar aplicaciones
                      </button>
                      <button
                        type="button"
                        className="btn"
                        disabled={testingAcp || !config.acpPrivacyConsentAccepted}
                        onClick={() => void handleTestAcp()}
                      >
                        {testingAcp ? <CircleNotch size={14} className="spin" aria-hidden="true" /> : null}
                        Probar conexión
                      </button>
                    </div>
                    <button
                      type="button"
                      className="btn btn--primary"
                      disabled={saving || !config.acpPrivacyConsentAccepted}
                      onClick={() => void persistConfig({ ...config, providerKind: "acp" })}
                    >
                      {saving ? <CircleNotch size={14} className="spin" aria-hidden="true" /> : null}
                      Guardar y activar
                    </button>
                  </div>

                  {handshake && (
                    <p className={handshake.ok ? "notice small" : "field-error small"} role="status">
                      {handshake.ok ? (
                        <CheckCircle size={14} aria-hidden="true" />
                      ) : (
                        <Warning size={14} aria-hidden="true" />
                      )}{" "}
                      {handshake.message}
                      {handshake.agentName ? ` · ${handshake.agentName}` : ""}
                    </p>
                  )}

                  {adapters.length > 0 && (
                    <div className="table-scroll" tabIndex={0} role="region" aria-label="Aplicaciones detectadas">
                      <table className="data-table data-table--cards">
                        <thead>
                          <tr>
                            <th>Aplicación</th>
                            <th>Estado</th>
                            <th>Guía</th>
                          </tr>
                        </thead>
                        <tbody>
                          {adapters.map((item) => (
                            <tr key={item.adapterId}>
                              <td data-label="Aplicación">
                                <strong>{item.label}</strong>
                              </td>
                              <td data-label="Estado">
                                <span
                                  className="badge"
                                  data-tone={item.available ? "green" : "neutral"}
                                >
                                  {item.available ? "Disponible" : "No instalada"}
                                </span>
                              </td>
                              <td data-label="Guía">
                                <button
                                  type="button"
                                  className="btn btn--subtle small-button"
                                  onClick={() => void handleOpenGuide(item.installUrl)}
                                >
                                  Ver guía <ArrowSquareOut size={14} aria-hidden="true" />
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {ownMode === "byok" && (
                <div className="ai-byok-section">
                  <p className="notice small" role="status">
                    <Warning size={14} aria-hidden="true" /> Usa una clave de un plan de pago que no utilice tus datos para entrenar modelos. Se guarda de forma segura en este equipo.
                  </p>

                  <div className="ai-credits-selector-grid">
                    <div className="field">
                      <label htmlFor={`${baseId}-byok-provider`}>Proveedor</label>
                      <Select
                        id={`${baseId}-byok-provider`}
                        value={config.byokProvider}
                        onChange={(e) => {
                          const nextProvider = e.target.value as ByokProviderId;
                          setConfig({
                            ...config,
                            byokProvider: nextProvider,
                            byokHasKey: config.byokKeysConfigured[nextProvider],
                          });
                          setByokInput("");
                          setConfirmDeleteKey(false);
                        }}
                        options={[
                          { value: "openai", label: "OpenAI" },
                          { value: "anthropic", label: "Anthropic" },
                          { value: "gemini", label: "Google Gemini" },
                          { value: "openrouter", label: "OpenRouter" },
                        ]}
                      />
                    </div>
                    <label className="field">
                      <span>Modelo</span>
                      <input
                        type="text"
                        className="input-text"
                        value={config.byokModel}
                        onChange={(e) => setConfig({ ...config, byokModel: e.target.value })}
                        placeholder="gpt-4o-mini"
                      />
                    </label>
                  </div>

                  <div className="ai-credits-selector-grid">
                    <label className="field">
                      <span>
                        Clave de acceso ({selectedByokHasKey ? "guardada en este equipo" : "sin clave"})
                      </span>
                      <input
                        type="password"
                        className="input-text"
                        autoComplete="off"
                        value={byokInput}
                        onChange={(e) => setByokInput(e.target.value)}
                        placeholder={selectedByokHasKey ? "••••••••••••••••••••" : "sk-..."}
                      />
                    </label>
                    <div className="ai-key-actions">
                      <button
                        type="button"
                        className="btn"
                        disabled={savingKey || !byokInput.trim()}
                        onClick={() => void handleSaveByokKey(false)}
                      >
                        {savingKey ? <CircleNotch size={14} className="spin" aria-hidden="true" /> : null}
                        Guardar clave
                      </button>
                      {selectedByokHasKey &&
                        (confirmDeleteKey ? (
                          <>
                            <button
                              type="button"
                              className="btn btn--danger"
                              disabled={savingKey}
                              onClick={() => {
                                setConfirmDeleteKey(false);
                                void handleSaveByokKey(true);
                              }}
                            >
                              Confirmar eliminación
                            </button>
                            <button
                              type="button"
                              className="btn btn--subtle"
                              disabled={savingKey}
                              onClick={() => setConfirmDeleteKey(false)}
                            >
                              Cancelar
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="btn btn--subtle"
                            disabled={savingKey}
                            onClick={() => setConfirmDeleteKey(true)}
                          >
                            <Trash size={14} aria-hidden="true" /> Eliminar clave
                          </button>
                        ))}
                    </div>
                  </div>

                  <div className="settings-form-footer">
                    <p className="muted">Se guarda para todo el consultorio.</p>
                    <button
                      type="button"
                      className="btn btn--primary"
                      disabled={saving}
                      onClick={() => void persistConfig({ ...config, providerKind: "byok" })}
                    >
                      {saving ? <CircleNotch size={14} className="spin" aria-hidden="true" /> : null}
                      Guardar y activar
                    </button>
                  </div>
                </div>
              )}

              {ownMode === "ollama" && (
                <div className="ai-ollama-section">
                  <p className="notice small" role="status">
                    <ShieldCheck size={14} aria-hidden="true" /> Funciona 100% en este equipo, sin enviar información por internet.
                  </p>

                  <div className="ai-credits-selector-grid">
                    <label className="field">
                      <span>Dirección local</span>
                      <input
                        type="url"
                        className="input-text"
                        value={config.ollamaEndpoint}
                        onChange={(e) => setConfig({ ...config, ollamaEndpoint: e.target.value })}
                        placeholder="http://localhost:11434"
                      />
                    </label>
                    <label className="field">
                      <span>Modelo instalado</span>
                      <input
                        type="text"
                        className="input-text"
                        value={config.ollamaModel}
                        onChange={(e) => setConfig({ ...config, ollamaModel: e.target.value })}
                        placeholder="qwen2.5:7b"
                      />
                    </label>
                  </div>

                  <div className="settings-form-footer">
                    <button
                      type="button"
                      className="btn"
                      disabled={detectingOllama}
                      onClick={() => void handleDetectOllama()}
                    >
                      {detectingOllama ? <CircleNotch size={14} className="spin" aria-hidden="true" /> : null}
                      Buscar modelos
                    </button>
                    <button
                      type="button"
                      className="btn btn--primary"
                      disabled={saving}
                      onClick={() => void persistConfig({ ...config, providerKind: "ollama" })}
                    >
                      {saving ? <CircleNotch size={14} className="spin" aria-hidden="true" /> : null}
                      Guardar y activar
                    </button>
                  </div>

                  {ollamaModels.length > 0 && (
                    <div className="ai-topup-presets">
                      {ollamaModels.map((m) => (
                        <button
                          key={m.name}
                          type="button"
                          aria-pressed={config.ollamaModel === m.name}
                          className={`btn small-button${config.ollamaModel === m.name ? " btn--primary" : " btn--subtle"}`}
                          onClick={() => setConfig({ ...config, ollamaModel: m.name })}
                        >
                          {m.name}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </>
  );
}
