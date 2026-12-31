import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  CircleNotch,
  Clock,
  Microphone,
  Pause,
  Play,
  Plus,
  ShieldCheck,
  SlidersHorizontal,
  Sparkle,
  Stop,
  Warning,
} from "@phosphor-icons/react";
import Modal from "../../components/primitives/Modal";
import { subscribeAccountChanges } from "../../shared/api/sync-events";
import {
  getAiStatus,
  privacyBadgeMeta,
  type AiPrivacyBadgeKind,
} from "../../shared/api/ai";
import {
  VOICE_CONSULTATION_CONSENT_NOTICE,
  extendVoiceSession,
  formatVoiceClock,
  getVoiceStatus,
  insertTextAtCursor,
  isVoiceEventForScope,
  parseVoiceError,
  pauseVoiceSession,
  resumeVoiceSession,
  startVoiceSession,
  stopVoiceSession,
  subscribeVoiceErrors,
  subscribeVoiceSegments,
  subscribeVoiceState,
  type VoiceSessionScope,
  type VoiceSessionSnapshot,
} from "../../shared/api/voice";
import { showToast } from "../../shared/ui/toast";
import VoiceSetupModal from "./VoiceSetupModal";

interface ConsultationCaptureBarProps {
  accountId: string;
  patientId: string;
  encounterId: string | null;
  isConfidentialEncounter?: boolean;
  disabled?: boolean;
  onUnsavedCaptureChange?: (hasUnsaved: boolean) => void;
  onInsertHpi: (text: string) => boolean | { changed: boolean; truncated: boolean } | void;
  onInsertAssessment: (text: string) => boolean | { changed: boolean; truncated: boolean } | void;
  onInsertIndications: (text: string) => boolean | { changed: boolean; truncated: boolean } | void;
  onRequestAiStructure?: (combinedText: string) => void | Promise<void>;
  aiStructuring?: boolean;
}

/**
 * Hybrid voice capture panel inside `ClinicalConsultationWorkspace` (Granola/Anarlog style):
 * - Quick clinician anchor notes + post-consultation dictation (default), OR
 * - «Modo consulta» (60 min base, +15 min explicit extension up to 180 min,
 *   VAD silence compression via `earshot`, persistent indicator + `AI-O04` consent reminder,
 *   auto-pause after 5 min continuous silence `AI-O05`).
 * Zero LLM dependency; driven purely by Tauri IPC and Rust push events.
 */
export default function ConsultationCaptureBar({
  accountId,
  patientId,
  encounterId,
  isConfidentialEncounter = false,
  disabled = false,
  onUnsavedCaptureChange,
  onInsertHpi,
  onInsertAssessment,
  onInsertIndications,
  onRequestAiStructure,
  aiStructuring = false,
}: ConsultationCaptureBarProps) {
  const baseId = useId();
  const [snapshot, setSnapshot] = useState<VoiceSessionSnapshot | null>(null);
  const [transcript, setTranscript] = useState("");
  const [quickNotes, setQuickNotes] = useState("");
  const [lastInsertedPayload, setLastInsertedPayload] = useState("");
  const [consentOpen, setConsentOpen] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showHybridPanel, setShowHybridPanel] = useState(false);
  const [aiPrivacyBadge, setAiPrivacyBadge] = useState<AiPrivacyBadgeKind>("none");

  const ownsConsultationRef = useRef(false);
  const setupReturnToConsentRef = useRef(false);
  const opGenRef = useRef(0);
  const mountedRef = useRef(true);
  const transcriptRef = useRef(transcript);
  transcriptRef.current = transcript;
  const onUnsavedRef = useRef(onUnsavedCaptureChange);
  onUnsavedRef.current = onUnsavedCaptureChange;

  const scope = useMemo<VoiceSessionScope>(
    () => ({
      accountId,
      patientId,
      encounterId: encounterId ?? null,
      targetId: "consultation-mode",
      targetKind: "consultation",
    }),
    [accountId, patientId, encounterId],
  );
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  const activeSessionScopeRef = useRef<VoiceSessionScope | null>(null);
  const prevScopeRef = useRef<{ accountId: string; patientId: string; encounterId: string | null }>({
    accountId,
    patientId,
    encounterId: encounterId ?? null,
  });

  useEffect(() => {
    const refreshAiStatus = () => {
      void getAiStatus()
        .then((status) => {
          if (mountedRef.current) setAiPrivacyBadge(status.privacyBadge);
        })
        .catch(() => {});
    };
    refreshAiStatus();
    return subscribeAccountChanges(refreshAiStatus);
  }, []);

  // Strictly reset/abort when switching account, patient, or another saved encounter.
  // Preserve active recording and draft when `/consulta/nueva` promotes to a saved encounterId.
  useEffect(() => {
    const prev = prevScopeRef.current;
    const nextEnc = encounterId ?? null;
    const promotedSameConsultation =
      prev.accountId === accountId &&
      prev.patientId === patientId &&
      prev.encounterId === null &&
      nextEnc !== null;
    prevScopeRef.current = { accountId, patientId, encounterId: nextEnc };

    if (promotedSameConsultation) {
      return;
    }

    if (
      prev.accountId !== accountId ||
      prev.patientId !== patientId ||
      prev.encounterId !== nextEnc
    ) {
      opGenRef.current += 1;
      transcriptRef.current = "";
      setTranscript("");
      setQuickNotes("");
      setLastInsertedPayload("");
      setError(null);
      setConsentOpen(false);
      activeSessionScopeRef.current = null;
      if (ownsConsultationRef.current) {
        ownsConsultationRef.current = false;
        void stopVoiceSession({ discardPending: true }).catch(() => {});
      }
    }
  }, [accountId, patientId, encounterId]);

  useEffect(() => {
    mountedRef.current = true;
    let disposed = false;

    const matchesCurrentOrPromoted = (eventScope: VoiceSessionScope | null | undefined) => {
      if (isVoiceEventForScope(eventScope, scopeRef.current)) return true;
      const anchored = activeSessionScopeRef.current;
      return Boolean(
        anchored &&
          anchored.accountId === scopeRef.current.accountId &&
          (anchored.patientId ?? null) === (scopeRef.current.patientId ?? null) &&
          anchored.encounterId === null &&
          isVoiceEventForScope(eventScope, anchored),
      );
    };

    void getVoiceStatus()
      .then((view) => {
        if (disposed) return;
        setSnapshot(view.session);
        // Adopt ONLY when the running session strictly matches this exact mounted scope.
        if (
          view.session.scope &&
          isVoiceEventForScope(view.session.scope, scopeRef.current) &&
          (view.session.status === "listening" ||
            view.session.status === "paused" ||
            view.session.status === "transcribing")
        ) {
          activeSessionScopeRef.current = view.session.scope;
          ownsConsultationRef.current = true;
          setShowHybridPanel(true);
        }
      })
      .catch(() => {});

    const unsubState = subscribeVoiceState((next) => {
      if (disposed) return;
      setSnapshot(next);
      if (next.status === "idle") {
        ownsConsultationRef.current = false;
        activeSessionScopeRef.current = null;
      } else if (next.scope && matchesCurrentOrPromoted(next.scope)) {
        activeSessionScopeRef.current = next.scope;
      }
    });
    const unsubSeg = subscribeVoiceSegments((seg) => {
      if (disposed || !matchesCurrentOrPromoted(seg.scope)) return;
      const inserted = insertTextAtCursor(transcriptRef.current, seg.text, null, null);
      transcriptRef.current = inserted.value;
      setTranscript(inserted.value);
      setShowHybridPanel(true);
    });
    const unsubErr = subscribeVoiceErrors((err) => {
      if (disposed) return;
      if (err.scope && !matchesCurrentOrPromoted(err.scope)) return;
      if (ownsConsultationRef.current) {
        setError(err.message);
      }
    });

    return () => {
      disposed = true;
      mountedRef.current = false;
      opGenRef.current += 1;
      unsubState();
      unsubSeg();
      unsubErr();
      onUnsavedRef.current?.(false);
      if (ownsConsultationRef.current) {
        ownsConsultationRef.current = false;
        activeSessionScopeRef.current = null;
        void stopVoiceSession({ discardPending: true }).catch(() => {});
      }
    };
  }, []);

  const anchoredScope =
    activeSessionScopeRef.current &&
    activeSessionScopeRef.current.accountId === scope.accountId &&
    (activeSessionScopeRef.current.patientId ?? null) === (scope.patientId ?? null) &&
    activeSessionScopeRef.current.encounterId === null
      ? activeSessionScopeRef.current
      : scope;

  const isOurSession =
    snapshot !== null &&
    (isVoiceEventForScope(snapshot.scope, scope) ||
      isVoiceEventForScope(snapshot.scope, anchoredScope)) &&
    (snapshot.status === "listening" ||
      snapshot.status === "paused" ||
      snapshot.status === "transcribing");

  const isOtherSessionActive =
    snapshot !== null &&
    snapshot.scope !== null &&
    !isVoiceEventForScope(snapshot.scope, scope) &&
    !isVoiceEventForScope(snapshot.scope, anchoredScope) &&
    (snapshot.status === "listening" ||
      snapshot.status === "paused" ||
      snapshot.status === "transcribing");

  const combinedPayload = combinedTextForInsert();
  const hasUninsertedDraft =
    combinedPayload.length > 0 && combinedPayload !== lastInsertedPayload;

  // Report unsaved recording/uninserted draft so workspace navigation blocker protects against accidental loss.
  useEffect(() => {
    const hasUnsaved = isOurSession || hasUninsertedDraft;
    onUnsavedRef.current?.(hasUnsaved);
  }, [isOurSession, hasUninsertedDraft]);

  async function requestStartConsultationMode() {
    if (disabled || busy) return;
    const gen = ++opGenRef.current;
    setError(null);
    try {
      const status = await getVoiceStatus();
      if (!mountedRef.current || gen !== opGenRef.current) return;
      if (!status.ready) {
        setupReturnToConsentRef.current = true;
        setSetupOpen(true);
        return;
      }
      if (!status.microphoneAvailable) {
        setError("No se detectó un micrófono disponible en este equipo.");
        return;
      }
      setConsentOpen(true);
    } catch (err: unknown) {
      if (!mountedRef.current || gen !== opGenRef.current) return;
      const parsed = parseVoiceError(err);
      if (parsed.code === "model_not_installed" || parsed.code === "sidecar_unavailable") {
        setupReturnToConsentRef.current = true;
        setSetupOpen(true);
      } else {
        setError(parsed.message);
      }
    }
  }

  async function confirmStartConsultationMode() {
    const gen = ++opGenRef.current;
    const startScope = scopeRef.current;
    setBusy(true);
    setError(null);
    try {
      const next = await startVoiceSession({
        mode: "consultation",
        scope: startScope,
      });
      if (!mountedRef.current || gen !== opGenRef.current) {
        void stopVoiceSession({ discardPending: true }).catch(() => {});
        return;
      }
      ownsConsultationRef.current = true;
      activeSessionScopeRef.current = startScope;
      setSnapshot(next);
      setConsentOpen(false);
      setShowHybridPanel(true);
    } catch (err: unknown) {
      if (!mountedRef.current || gen !== opGenRef.current) return;
      const parsed = parseVoiceError(err);
      setConsentOpen(false);
      if (parsed.code === "model_not_installed" || parsed.code === "sidecar_unavailable") {
        setupReturnToConsentRef.current = true;
        setSetupOpen(true);
      } else {
        setError(parsed.message);
      }
    } finally {
      if (mountedRef.current && gen === opGenRef.current) setBusy(false);
    }
  }

  async function handlePauseOrResume() {
    if (!isOurSession || !snapshot || busy) return;
    setBusy(true);
    setError(null);
    try {
      const next =
        snapshot.status === "listening"
          ? await pauseVoiceSession()
          : await resumeVoiceSession();
      if (mountedRef.current) setSnapshot(next);
    } catch (err: unknown) {
      if (mountedRef.current) setError(parseVoiceError(err).message);
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  }

  async function handleExtend(resumeIfPausedAtLimit: boolean) {
    if (!isOurSession || busy) return;
    setBusy(true);
    setError(null);
    try {
      const next = await extendVoiceSession(resumeIfPausedAtLimit);
      if (!mountedRef.current) return;
      setSnapshot(next);
      showToast(`Modo consulta extendido a ${formatVoiceClock(next.limitSecs)}.`, {
        tone: "success",
      });
    } catch (err: unknown) {
      if (mountedRef.current) setError(parseVoiceError(err).message);
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  }

  async function handleStop() {
    if (!isOurSession || busy) return;
    const gen = ++opGenRef.current;
    setBusy(true);
    setError(null);
    try {
      // Keep ownsConsultationRef and activeSessionScopeRef alive while Rust drains final chunks
      // so promoted `/consulta/nueva` sessions never drop trailing words or flush errors.
      const next = await stopVoiceSession({ discardPending: false });
      if (mountedRef.current && gen === opGenRef.current) setSnapshot(next);
    } catch (err: unknown) {
      if (mountedRef.current && gen === opGenRef.current) {
        setError(parseVoiceError(err).message);
      }
    } finally {
      if (gen === opGenRef.current) {
        ownsConsultationRef.current = false;
        activeSessionScopeRef.current = null;
      }
      if (mountedRef.current && gen === opGenRef.current) setBusy(false);
    }
  }

  function combinedTextForInsert(): string {
    const cleanTranscript = transcript.trim();
    const cleanNotes = quickNotes.trim();
    if (cleanNotes && cleanTranscript) {
      return `${cleanNotes}\n\n${cleanTranscript}`;
    }
    return cleanTranscript || cleanNotes;
  }

  function insertIntoField(
    label: string,
    callback: (text: string) => boolean | { changed: boolean; truncated: boolean } | void,
  ) {
    const payload = combinedTextForInsert();
    if (!payload || disabled) return;
    const outcome = callback(payload);
    const truncated = typeof outcome === "boolean" ? outcome : Boolean(outcome?.truncated);
    const changed = typeof outcome === "object" && outcome !== null ? outcome.changed : true;
    if (!truncated) {
      setLastInsertedPayload(payload);
      if (changed) {
        showToast(`Texto insertado en ${label} (pendiente por guardar).`, { tone: "success" });
      }
    }
  }

  function clearDraft() {
    if (isOurSession || (!transcript && !quickNotes)) return;
    transcriptRef.current = "";
    setTranscript("");
    setQuickNotes("");
    setLastInsertedPayload("");
  }

  const limitReached =
    isOurSession &&
    snapshot?.status === "paused" &&
    snapshot.pauseReason === "duration_limit_reached";
  const silencePaused =
    isOurSession &&
    snapshot?.status === "paused" &&
    snapshot.pauseReason === "silence_timeout";
  const discardedSecs = Math.floor((snapshot?.discardedSilenceMsTotal ?? 0) / 1000);
  const canInsert = combinedTextForInsert().length > 0 && !disabled;

  const liveStatusLabel = snapshot
    ? snapshot.status === "transcribing"
      ? "Modo consulta · Transcribiendo último bloque…"
      : snapshot.status === "paused"
        ? "Modo consulta en pausa"
        : "Modo consulta activo"
    : "Modo consulta";

  return (
    <section
      className="consultation-card consultation-voice-card"
      aria-labelledby={`${baseId}-voice-title`}
    >
      <div className="consultation-voice-head">
        <div>
          <h2 id={`${baseId}-voice-title`} className="consultation-card__title">
            <Microphone size={18} aria-hidden="true" />
            Voz local y apuntes rápidos
          </h2>
          <p className="small muted">
            Dictado post-consulta por defecto en cada campo SOAP, o activa «Modo consulta» (60 min
            extensibles) con compresión de silencio local.
          </p>
          {isConfidentialEncounter && (
            <p className="small muted">
              Atención confidencial (D52): el audio y la transcripción permanecen 100% locales en
              este equipo.
            </p>
          )}
          <span className="badge" data-tone={privacyBadgeMeta(aiPrivacyBadge).tone}>
            <ShieldCheck size={14} aria-hidden="true" />
            {privacyBadgeMeta(aiPrivacyBadge).label}
          </span>
        </div>

        <div className="consultation-voice-head__actions">
          {!isOurSession && (
            <button
              type="button"
              className="btn btn--primary small-button"
              disabled={disabled || busy || isOtherSessionActive}
              title={
                isOtherSessionActive
                  ? "Hay otro dictado activo. Detén la sesión actual para activar Modo consulta."
                  : undefined
              }
              onClick={() => void requestStartConsultationMode()}
            >
              <Microphone size={14} aria-hidden="true" />
              Activar Modo consulta
            </button>
          )}
          <button
            type="button"
            className="btn btn--subtle small-button"
            disabled={busy || isOurSession || isOtherSessionActive}
            onClick={() => {
              setupReturnToConsentRef.current = false;
              setSetupOpen(true);
            }}
          >
            <SlidersHorizontal size={14} aria-hidden="true" />
            Opciones de voz
          </button>
          <button
            type="button"
            className="btn btn--subtle small-button"
            aria-expanded={showHybridPanel}
            onClick={() => setShowHybridPanel((v) => !v)}
          >
            {showHybridPanel ? "Ocultar apuntes" : "Apuntes y transcripción"}
          </button>
        </div>
      </div>

      {isOurSession && snapshot && (
        <div className={`voice-live-banner${snapshot.status === "paused" ? " is-paused" : ""}`}>
          <div className="voice-live-banner__info">
            <span className="voice-live-banner__status">
              {snapshot.status === "transcribing" ? (
                <CircleNotch size={16} className="spin" aria-hidden="true" />
              ) : snapshot.status === "paused" ? (
                <Pause size={16} aria-hidden="true" />
              ) : (
                <Microphone size={16} aria-hidden="true" />
              )}
              <strong role="status" aria-live="polite">
                {liveStatusLabel}
              </strong>
            </span>

            <span className="voice-live-banner__clock tabular" aria-live="off">
              <Clock size={14} aria-hidden="true" />
              {formatVoiceClock(snapshot.elapsedSecs)} / {formatVoiceClock(snapshot.limitSecs)}
            </span>

            <span className="small muted">
              Audio local efímero · Recuerde informar al paciente
              {discardedSecs > 0 && (
                <>
                  {" · "}
                  <span className="tabular">{discardedSecs} s</span> de silencio descartado
                </>
              )}
            </span>
          </div>

          <div
            className="voice-live-banner__controls"
            role="toolbar"
            aria-label="Controles de Modo consulta"
          >
            {!limitReached && (
              <button
                type="button"
                className="btn btn--subtle small-button"
                disabled={busy || snapshot.status === "transcribing"}
                onClick={() => void handlePauseOrResume()}
              >
                {snapshot.status === "listening" ? (
                  <>
                    <Pause size={14} aria-hidden="true" />
                    Pausar
                  </>
                ) : (
                  <>
                    <Play size={14} aria-hidden="true" />
                    Reanudar
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              className="btn btn--subtle small-button"
              disabled={busy || !snapshot.canExtend}
              onClick={() => void handleExtend(limitReached)}
            >
              <Plus size={14} aria-hidden="true" />
              {snapshot.canExtend ? "+15 min" : "Tope 180 min"}
            </button>

            <button
              type="button"
              className="btn btn--subtle small-button"
              disabled={busy}
              onClick={() => void handleStop()}
            >
              <Stop size={14} aria-hidden="true" />
              Detener
            </button>
          </div>
        </div>
      )}

      {isOurSession && snapshot?.isNearLimit && !limitReached && (
        <div className="notice voice-alert-row" role="status">
          <span className="small">
            <Warning size={14} aria-hidden="true" /> Quedan menos de 5 min para el tope actual (
            <span className="tabular">{formatVoiceClock(snapshot.limitSecs)}</span>).
          </span>
          {snapshot.canExtend && (
            <button
              type="button"
              className="btn btn--primary small-button"
              disabled={busy}
              onClick={() => void handleExtend(false)}
            >
              <Plus size={14} aria-hidden="true" />
              +15 min
            </button>
          )}
        </div>
      )}

      {limitReached && snapshot && (
        <div className="notice voice-alert-row" role="alert">
          <span className="small">
            <Warning size={14} aria-hidden="true" /> Se alcanzó el límite de{" "}
            <span className="tabular">{formatVoiceClock(snapshot.limitSecs)}</span>. Tu
            transcripción permanece intacta en pantalla.
          </span>
          {snapshot.canExtend ? (
            <button
              type="button"
              className="btn btn--primary small-button"
              disabled={busy}
              onClick={() => void handleExtend(true)}
            >
              <Plus size={14} aria-hidden="true" />
              Añadir +15 min y continuar
            </button>
          ) : (
            <span className="small muted">Se alcanzó el tope máximo de seguridad (180 min).</span>
          )}
        </div>
      )}

      {silencePaused && (
        <div className="notice voice-alert-row" role="status">
          <span className="small">
            <Pause size={14} aria-hidden="true" /> Pausa automática tras 5 min de silencio continuo.
            La transcripción previa se conserva intacta.
          </span>
          <button
            type="button"
            className="btn btn--primary small-button"
            disabled={busy}
            onClick={() => void handlePauseOrResume()}
          >
            <Play size={14} aria-hidden="true" />
            Reanudar Modo consulta
          </button>
        </div>
      )}

      {error && (
        <p className="field-error small" role="alert">
          {error}
        </p>
      )}

      {showHybridPanel && (
        <div className="voice-hybrid-panel">
          <div className="voice-hybrid-grid">
            <div className="field">
              <label htmlFor={`${baseId}-quick-notes`}>Apuntes rápidos (ancla del médico)</label>
              <textarea
                id={`${baseId}-quick-notes`}
                rows={4}
                disabled={disabled}
                placeholder="Cifras exactas, dosis, hallazgos clave…"
                value={quickNotes}
                onChange={(e) => setQuickNotes(e.target.value)}
              />
            </div>

            <div className="field">
              <label htmlFor={`${baseId}-transcript`}>Transcripción local (editable)</label>
              <textarea
                id={`${baseId}-transcript`}
                rows={4}
                disabled={disabled}
                placeholder="El texto transcrito en español aparecerá aquí sin audio persistido…"
                value={transcript}
                onChange={(e) => {
                  transcriptRef.current = e.target.value;
                  setTranscript(e.target.value);
                }}
              />
            </div>
          </div>

          <div className="voice-hybrid-actions">
            <button
              type="button"
              className="btn btn--subtle small-button"
              disabled={!canInsert}
              onClick={() => insertIntoField("Enfermedad actual", onInsertHpi)}
            >
              Insertar en Enfermedad actual
            </button>
            <button
              type="button"
              className="btn btn--subtle small-button"
              disabled={!canInsert}
              onClick={() => insertIntoField("Valoración", onInsertAssessment)}
            >
              Insertar en Valoración
            </button>
            <button
              type="button"
              className="btn btn--subtle small-button"
              disabled={!canInsert}
              onClick={() => insertIntoField("Plan e indicaciones", onInsertIndications)}
            >
              Insertar en Plan e indicaciones
            </button>
            {onRequestAiStructure && !isConfidentialEncounter && (
              <button
                type="button"
                className="btn btn--primary small-button"
                disabled={!canInsert || aiStructuring}
                onClick={() => void onRequestAiStructure(combinedTextForInsert())}
              >
                {aiStructuring ? (
                  <CircleNotch size={14} className="spin" aria-hidden="true" />
                ) : (
                  <Sparkle size={14} aria-hidden="true" />
                )}
                Estructurar con IA
              </button>
            )}
            <button
              type="button"
              className="btn btn--subtle small-button"
              disabled={isOurSession || (!transcript && !quickNotes)}
              onClick={clearDraft}
            >
              Limpiar borrador
            </button>
          </div>
        </div>
      )}

      <Modal
        open={consentOpen}
        onClose={() => setConsentOpen(false)}
        title="Confirmar Modo consulta"
        maxWidth={480}
      >
        <div className="voice-consent-modal">
          <p className="clinical-prose">{VOICE_CONSULTATION_CONSENT_NOTICE}</p>
          <p className="small muted tabular">
            Duración inicial: 60:00 (extensible +15 min hasta 180:00). Pausa automática tras 5 min
            de silencio continuo.
          </p>
          <div className="dialog-actions">
            <button type="button" className="btn" onClick={() => setConsentOpen(false)}>
              Cancelar
            </button>
            <button
              type="button"
              className="btn btn--primary"
              disabled={busy}
              onClick={() => void confirmStartConsultationMode()}
            >
              {busy ? (
                <CircleNotch size={14} className="spin" aria-hidden="true" />
              ) : (
                <Microphone size={14} aria-hidden="true" />
              )}
              Confirmar e iniciar Modo consulta
            </button>
          </div>
        </div>
      </Modal>

      {setupOpen && (
        <VoiceSetupModal
          open
          onClose={() => {
            setupReturnToConsentRef.current = false;
            setSetupOpen(false);
          }}
          onReady={() => {
            const openConsent = setupReturnToConsentRef.current;
            setupReturnToConsentRef.current = false;
            setSetupOpen(false);
            if (openConsent) {
              setConsentOpen(true);
            } else {
              showToast("Opciones de voz actualizadas.", { tone: "success" });
            }
          }}
        />
      )}
    </section>
  );
}
