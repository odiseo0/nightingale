import { useEffect, useRef, useState } from "react";
import { CheckCircle, CircleNotch, DownloadSimple, Trash } from "@phosphor-icons/react";
import Modal from "../../components/primitives/Modal";
import {
  evaluateVoiceModelFit,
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
 * Guided 1-click setup for local offline Spanish dictation.
 * Shows plain-language options and hardware suitability without technical jargon.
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
  const allModels = status?.models ?? [];
  const whisperModels = allModels.filter((m) => m.engine === "whisper_cpp");
  const showMissingWhisperSidecar =
    Boolean(status && !status.sidecarAvailable) &&
    (status?.activeEngine === "whisper_cpp" ||
      busyModel === "small_q5_1" ||
      busyModel === "large_v3_turbo_q5_0");

  const phaseLabel =
    progress?.phase === "extracting"
      ? "Preparando el paquete de voz…"
      : progress?.phase === "verifying"
        ? "Verificando la descarga…"
        : progress?.target === "whisper_cli"
          ? "Descargando componente de voz…"
          : progress?.target === "tinyasr_es"
            ? "Descargando opción Pequeño (~33 MB)…"
            : "Descargando paquete de voz en español…";

  function renderModelCard(model: VoiceStatusView["models"][number]) {
    const isBusy = busyModel === model.id;
    const fit = evaluateVoiceModelFit(model, allModels, status?.systemRamGb);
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
              {`${formatMegabytes(model.sizeBytes)} de descarga · RAM sugerida ≥ ${model.recommendedRamGb} GB`}
            </p>
          </div>
          <div className="voice-model-card__badges">
            {fit && (
              <span className="badge" data-tone={fit.tone}>
                {fit.label}
              </span>
            )}
            {model.bundled && (
              <span className="badge" data-tone="neutral">
                Incluido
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
                  Usar esta opción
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
    <Modal open={open} onClose={onClose} title="Configurar voz local" maxWidth={560}>
      <div className="voice-setup-body">
        <p className="small muted">
          La transcripción ocurre 100% en este equipo, sin conexión a internet. El audio no se
          envía a servidores ni se guarda.
        </p>

        {typeof status?.systemRamGb === "number" && status.systemRamGb > 0 && (
          <p className="small muted tabular">
            Memoria detectada en este equipo: {status.systemRamGb} GB de RAM.
          </p>
        )}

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
            {showMissingWhisperSidecar && (
              <div className="notice voice-alert-row" role="status">
                <span className="small">
                  Falta completar la instalación de voz para esta opción.
                </span>
                <button
                  type="button"
                  className="btn btn--primary small-button"
                  disabled={anyBusy}
                  onClick={() => {
                    const target =
                      whisperModels.find((m) => m.active)?.id ??
                      whisperModels.find((m) => m.installed)?.id ??
                      whisperModels[0]?.id;
                    if (target) void handleInstall(target);
                  }}
                >
                  <DownloadSimple size={14} aria-hidden="true" />
                  Completar instalación
                </button>
              </div>
            )}

            <div className="voice-model-list">{allModels.map(renderModelCard)}</div>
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
