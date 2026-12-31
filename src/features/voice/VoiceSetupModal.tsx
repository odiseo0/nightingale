import { useEffect, useRef, useState } from "react";
import { CheckCircle, CircleNotch, DownloadSimple, Trash } from "@phosphor-icons/react";
import Modal from "../../components/primitives/Modal";
import {
  formatMegabytes,
  getVoiceStatus,
  installVoiceModel,
  parseVoiceError,
  removeVoiceModel,
  selectVoiceModel,
  subscribeVoiceDownloadProgress,
  type VoiceDownloadProgressEvent,
  type VoiceModelId,
  type VoiceStatusView,
} from "../../shared/api/voice";
import { showToast } from "../../shared/ui/toast";

interface VoiceSetupModalProps {
  open: boolean;
  onClose: () => void;
  onReady?: (status: VoiceStatusView) => void;
}

/**
 * Guided 1-click setup for local offline whisper.cpp multilingual models.
 * Only SHA-256-verified Spanish-capable models are offered (`*.en` forbidden).
 */
export default function VoiceSetupModal({ open, onClose, onReady }: VoiceSetupModalProps) {
  const [status, setStatus] = useState<VoiceStatusView | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyModel, setBusyModel] = useState<VoiceModelId | null>(null);
  const [progress, setProgress] = useState<VoiceDownloadProgressEvent | null>(null);
  const [error, setError] = useState<string | null>(null);
  const openRef = useRef(open);
  openRef.current = open;
  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;
  const mountedRef = useRef(true);
  const busyModelRef = useRef<VoiceModelId | null>(null);
  busyModelRef.current = busyModel;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true);
    setError(null);
    if (busyModelRef.current === null) {
      setProgress(null);
    }
    void getVoiceStatus()
      .then((view) => {
        if (active) setStatus(view);
      })
      .catch((err: unknown) => {
        if (active) setError(parseVoiceError(err).message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    const unsub = subscribeVoiceDownloadProgress((evt) => {
      if (!active) return;
      if (evt.phase === "ready") {
        setProgress(null);
        void getVoiceStatus()
          .then((view) => {
            if (!active) return;
            setStatus(view);
            if (view.ready && openRef.current && busyModelRef.current === null) {
              onReadyRef.current?.(view);
            }
          })
          .catch(() => {});
        return;
      }
      setProgress(evt);
    });
    return () => {
      active = false;
      unsub();
    };
  }, [open]);

  async function handleInstall(modelId: VoiceModelId) {
    busyModelRef.current = modelId;
    setBusyModel(modelId);
    setError(null);
    try {
      const updated = await installVoiceModel(modelId);
      if (mountedRef.current) {
        setStatus(updated);
        setProgress(null);
      }
      if (updated.ready) {
        if (mountedRef.current && openRef.current) {
          onReadyRef.current?.(updated);
        } else {
          showToast("Voz local lista para usar.", { tone: "success" });
        }
      }
    } catch (err: unknown) {
      if (mountedRef.current) setError(parseVoiceError(err).message);
    } finally {
      busyModelRef.current = null;
      if (mountedRef.current) setBusyModel(null);
    }
  }

  async function handleSelect(modelId: VoiceModelId) {
    busyModelRef.current = modelId;
    setBusyModel(modelId);
    setError(null);
    try {
      const updated = await selectVoiceModel(modelId);
      if (mountedRef.current) setStatus(updated);
      if (updated.ready && mountedRef.current && openRef.current) {
        onReadyRef.current?.(updated);
      }
    } catch (err: unknown) {
      if (mountedRef.current) setError(parseVoiceError(err).message);
    } finally {
      busyModelRef.current = null;
      if (mountedRef.current) setBusyModel(null);
    }
  }

  async function handleRemove(modelId: VoiceModelId) {
    busyModelRef.current = modelId;
    setBusyModel(modelId);
    setError(null);
    try {
      const updated = await removeVoiceModel(modelId);
      if (mountedRef.current) setStatus(updated);
    } catch (err: unknown) {
      if (mountedRef.current) setError(parseVoiceError(err).message);
    } finally {
      busyModelRef.current = null;
      if (mountedRef.current) setBusyModel(null);
    }
  }

  const anyBusy = busyModel !== null || Boolean(status?.installing);
  const tinyAsrModels = status?.models.filter((m) => m.engine === "tiny_asr") ?? [];
  const whisperModels = status?.models.filter((m) => m.engine === "whisper_cpp") ?? [];
  const showMissingWhisperSidecar =
    Boolean(status && !status.sidecarAvailable) &&
    (status?.activeEngine === "whisper_cpp" ||
      busyModel === "small_q5_1" ||
      busyModel === "large_v3_turbo_q5_0");

  const phaseLabel =
    progress?.phase === "extracting"
      ? "Descomprimiendo y verificando modelo TinyASR…"
      : progress?.phase === "verifying"
        ? "Verificando firma SHA-256…"
        : progress?.target === "whisper_cli"
          ? "Descargando motor local whisper-cli…"
          : progress?.target === "tinyasr_es"
            ? "Descargando TinyASR Español (~33 MB)…"
            : "Descargando modelo multilingüe en español…";

  function renderModelCard(model: VoiceStatusView["models"][number]) {
    const isBusy = busyModel === model.id;
    const isTinyAsr = model.engine === "tiny_asr";
    return (
      <article
        key={model.id}
        className={`voice-model-card${model.active ? " is-active" : ""}`}
      >
        <div className="voice-model-card__head">
          <div>
            <h4 className="voice-model-card__title">{model.label}</h4>
            <p className="small muted">{model.description}</p>
            <p className="small muted tabular">
              {isTinyAsr
                ? `${formatMegabytes(model.sizeBytes)} comprimido · RAM sugerida ≥ ${model.recommendedRamGb} GB · 0 archivos temporales en disco`
                : `${model.filename} · ${formatMegabytes(model.sizeBytes)} · RAM sugerida ≥ ${model.recommendedRamGb} GB`}
            </p>
          </div>
          <div className="voice-model-card__badges">
            {isTinyAsr && (
              <span className="badge" data-tone={model.bundled ? "accent" : "neutral"}>
                {model.bundled ? "De fábrica" : "Recomendado"}
              </span>
            )}
            {model.active && (
              <span className="badge" data-tone="green">
                <CheckCircle size={14} aria-hidden="true" />
                Activo
              </span>
            )}
          </div>
        </div>

        <div className="voice-model-card__actions">
          {!model.installed ? (
            <button
              type="button"
              className="btn btn--primary small-button"
              disabled={anyBusy}
              onClick={() => void handleInstall(model.id)}
            >
              {isBusy ? (
                <CircleNotch size={14} className="spin" aria-hidden="true" />
              ) : (
                <DownloadSimple size={14} aria-hidden="true" />
              )}
              {isBusy ? "Instalando…" : "Instalar en 1 clic"}
            </button>
          ) : (
            <>
              {!model.active && (
                <button
                  type="button"
                  className="btn btn--primary small-button"
                  disabled={anyBusy}
                  onClick={() => void handleSelect(model.id)}
                >
                  Usar este modelo
                </button>
              )}
              {!model.bundled && (
                <button
                  type="button"
                  className="btn btn--subtle small-button"
                  disabled={anyBusy}
                  onClick={() => void handleRemove(model.id)}
                >
                  <Trash size={14} aria-hidden="true" />
                  Eliminar
                </button>
              )}
            </>
          )}
        </div>
      </article>
    );
  }

  return (
    <Modal open={open} onClose={onClose} title="Configurar voz local offline" maxWidth={560}>
      <div className="voice-setup-body">
        <p className="small muted">
          La transcripción ocurre 100% en este equipo con modelos multilingües verificados por
          SHA-256 (en español). No se envía audio a servidores ni se guarda en la base de datos.
        </p>

        {loading && (
          <p className="muted voice-setup-loading" role="status">
            <CircleNotch size={16} className="spin" aria-hidden="true" />
            Consultando disponibilidad local…
          </p>
        )}

        {status && !status.microphoneAvailable && (
          <p className="notice small" role="alert">
            No se detectó un micrófono predeterminado. Conecta uno antes de dictar.
          </p>
        )}

        {status?.installing && busyModel === null && !progress && (
          <p className="muted voice-setup-loading" role="status">
            <CircleNotch size={16} className="spin" aria-hidden="true" />
            Instalación de voz en curso en segundo plano…
          </p>
        )}

        {progress && (
          <div className="voice-setup-progress">
            <div className="voice-setup-progress__row">
              <span className="small" role="status" aria-live="polite">
                <CircleNotch size={14} className="spin" aria-hidden="true" /> {phaseLabel}
              </span>
              <span className="small tabular" aria-live="off">
                {progress.percent}%
              </span>
            </div>
            <progress
              max={100}
              value={progress.percent}
              aria-label={phaseLabel}
              className="voice-progress-bar"
            />
          </div>
        )}

        {error && (
          <p className="field-error small" role="alert">
            {error}
          </p>
        )}

        {status && (
          <>
            {tinyAsrModels.length > 0 && (
              <section className="voice-engine-section" aria-label="Motor principal TinyASR">
                <h3 className="voice-engine-section__title">Motor principal · TinyASR (Rust puro)</h3>
                <div className="voice-model-list">{tinyAsrModels.map(renderModelCard)}</div>
              </section>
            )}

            {whisperModels.length > 0 && (
              <section className="voice-engine-section" aria-label="Alternativa opcional whisper.cpp">
                <h3 className="voice-engine-section__title">Alternativa opcional · whisper.cpp</h3>
                <p className="small muted">
                  Recomendado en equipos con ≥8 GB RAM que prioricen mayor vocabulario médico y
                  farmacológico sin usar LLM.
                </p>
                {showMissingWhisperSidecar && (
                  <div className="notice voice-alert-row" role="status">
                    <span className="small">
                      Falta el motor local whisper-cli para los modelos whisper.cpp.
                    </span>
                    <button
                      type="button"
                      className="btn btn--primary small-button"
                      disabled={anyBusy}
                      onClick={() => {
                        const target =
                          whisperModels.find((m) => m.active)?.id ??
                          whisperModels.find((m) => m.installed)?.id ??
                          whisperModels[0].id;
                        void handleInstall(target);
                      }}
                    >
                      <DownloadSimple size={14} aria-hidden="true" />
                      Instalar motor local
                    </button>
                  </div>
                )}
                <div className="voice-model-list">{whisperModels.map(renderModelCard)}</div>
              </section>
            )}
          </>
        )}

        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose}>
            Cerrar
          </button>
        </div>
      </div>
    </Modal>
  );
}
