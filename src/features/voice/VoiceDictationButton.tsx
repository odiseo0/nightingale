import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { CircleNotch, Microphone, Stop } from "@phosphor-icons/react";
import { useOptionalSessionAccess } from "../../app/SessionAccessContext";
import {
  formatVoiceClock,
  getSharedVoiceSnapshot,
  getVoiceStatus,
  insertTextAtCursorWithLimit,
  isVoiceEventForScope,
  parseVoiceError,
  startVoiceSession,
  stopVoiceSession,
  subscribeVoiceErrors,
  subscribeVoiceSegments,
  subscribeVoiceState,
  type VoiceSessionScope,
  type VoiceSessionSnapshot,
  type VoiceSessionStatus,
  type VoiceTargetKind,
} from "../../shared/api/voice";
import { showToast } from "../../shared/ui/toast";
import VoiceSetupModal from "./VoiceSetupModal";

export interface VoiceDictationButtonProps {
  targetId: string;
  targetKind?: VoiceTargetKind;
  fieldLabel: string;
  value: string;
  onChangeValue: (nextValue: string) => void;
  inputRef?: RefObject<HTMLInputElement | HTMLTextAreaElement | null>;
  patientId?: string | null;
  encounterId?: string | null;
  disabled?: boolean;
}

interface ProjectedButtonState {
  isMine: boolean;
  isOtherActive: boolean;
  status: VoiceSessionStatus;
  elapsedSecs: number;
}

const INITIAL_BUTTON_STATE: ProjectedButtonState = {
  isMine: false,
  isOtherActive: false,
  status: "idle",
  elapsedSecs: 0,
};

function isActiveStatus(status: VoiceSessionStatus): boolean {
  return status === "listening" || status === "paused" || status === "transcribing";
}

function projectState(
  next: VoiceSessionSnapshot,
  currentScope: VoiceSessionScope,
  anchoredScope: VoiceSessionScope | null,
): ProjectedButtonState {
  const active = isActiveStatus(next.status);
  const isMine =
    active &&
    (isVoiceEventForScope(next.scope, currentScope) ||
      Boolean(anchoredScope && isVoiceEventForScope(next.scope, anchoredScope)));
  const isOtherActive = active && next.scope !== null && !isMine;
  return {
    isMine,
    isOtherActive,
    status: isMine ? next.status : "idle",
    elapsedSecs: isMine ? next.elapsedSecs : 0,
  };
}

function sameButtonState(a: ProjectedButtonState, b: ProjectedButtonState): boolean {
  return (
    a.isMine === b.isMine &&
    a.isOtherActive === b.isOtherActive &&
    a.status === b.status &&
    a.elapsedSecs === b.elapsedSecs
  );
}

/**
 * Push-to-talk local offline dictation button (Wispr Flow style).
 * Inserts transcribed Spanish text at the field cursor (`A02`).
 * Operates strictly offline over Tauri IPC and push events.
 */
export default function VoiceDictationButton({
  targetId,
  targetKind = "field",
  fieldLabel,
  value,
  onChangeValue,
  inputRef,
  patientId = null,
  encounterId = null,
  disabled = false,
}: VoiceDictationButtonProps) {
  const sessionAccess = useOptionalSessionAccess();
  const accountId = sessionAccess?.coreAccountId ?? "";

  const [uiState, setUiState] = useState<ProjectedButtonState>(INITIAL_BUTTON_STATE);
  const [starting, setStarting] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);

  const valueRef = useRef(value);
  valueRef.current = value;
  const onChangeRef = useRef(onChangeValue);
  onChangeRef.current = onChangeValue;
  const disabledRef = useRef(disabled);
  disabledRef.current = disabled;
  const isOtherActiveRef = useRef(false);
  isOtherActiveRef.current = uiState.isOtherActive;
  const ownsSessionRef = useRef(false);
  const opGenRef = useRef(0);
  const mountedRef = useRef(true);

  const scope = useMemo<VoiceSessionScope>(
    () => ({
      accountId,
      patientId,
      encounterId,
      targetId,
      targetKind,
    }),
    [accountId, patientId, encounterId, targetId, targetKind],
  );
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  const anchoredScopeRef = useRef<VoiceSessionScope | null>(null);
  const prevScopeRef = useRef<VoiceSessionScope>(scope);

  const matchesOwnScope = useCallback((eventScope: VoiceSessionScope | null | undefined) => {
    if (isVoiceEventForScope(eventScope, scopeRef.current)) return true;
    const anchored = anchoredScopeRef.current;
    return Boolean(
      anchored &&
        anchored.accountId === scopeRef.current.accountId &&
        (anchored.patientId ?? null) === (scopeRef.current.patientId ?? null) &&
        anchored.targetId === scopeRef.current.targetId &&
        anchored.targetKind === scopeRef.current.targetKind &&
        anchored.encounterId === null &&
        isVoiceEventForScope(eventScope, anchored),
    );
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void getSharedVoiceSnapshot().then((snap) => {
      if (!mountedRef.current || !snap) return;
      const projected = projectState(snap, scopeRef.current, anchoredScopeRef.current);
      setUiState((prev) => (sameButtonState(prev, projected) ? prev : projected));
    });

    const unsubState = subscribeVoiceState((next) => {
      if (!mountedRef.current) return;
      if (next.status === "idle") {
        ownsSessionRef.current = false;
        anchoredScopeRef.current = null;
      }
      const projected = projectState(next, scopeRef.current, anchoredScopeRef.current);
      // Skip re-rendering hidden/unrelated buttons on every 1 s consultation timer tick.
      setUiState((prev) => (sameButtonState(prev, projected) ? prev : projected));
    });
    const unsubSeg = subscribeVoiceSegments((seg) => {
      if (!matchesOwnScope(seg.scope)) return;
      const el = inputRef?.current ?? null;
      const start = el && typeof el.selectionStart === "number" ? el.selectionStart : null;
      const end = el && typeof el.selectionEnd === "number" ? el.selectionEnd : null;
      const limit = el && el.maxLength > 0 ? el.maxLength : null;
      const result = insertTextAtCursorWithLimit(valueRef.current, seg.text, start, end, limit);
      // Advance ref synchronously so rapid back-to-back segments never overwrite each other.
      if (result.value !== valueRef.current) {
        valueRef.current = result.value;
        onChangeRef.current(result.value);
      }
      if (result.truncated && limit !== null) {
        showToast(`Se alcanzó el límite de ${limit} caracteres en ${fieldLabel}.`, { tone: "info" });
      }
      if (el) {
        requestAnimationFrame(() => {
          try {
            el.setSelectionRange(result.caret, result.caret);
          } catch {
            /* input type search/text may disallow selectionRange */
          }
        });
      }
    });
    const unsubErr = subscribeVoiceErrors((err) => {
      if (err.scope && !matchesOwnScope(err.scope)) return;
      if (ownsSessionRef.current) {
        showToast(err.message, { tone: "error" });
      }
    });
    return () => {
      mountedRef.current = false;
      opGenRef.current += 1;
      unsubState();
      unsubSeg();
      unsubErr();
      if (ownsSessionRef.current) {
        ownsSessionRef.current = false;
        anchoredScopeRef.current = null;
        void stopVoiceSession({ discardPending: true }).catch(() => {});
      }
    };
  }, [inputRef, matchesOwnScope]);

  // Stop active dictation immediately if this control becomes disabled (D62).
  useEffect(() => {
    if (disabled) {
      opGenRef.current += 1;
      setSetupOpen(false);
      if (ownsSessionRef.current) {
        ownsSessionRef.current = false;
        anchoredScopeRef.current = null;
        void stopVoiceSession({ discardPending: true }).catch(() => {});
      }
    }
  }, [disabled]);

  // Stop dictation if scope changes, except `/consulta/nueva` promotion on same patient/field.
  useEffect(() => {
    const prev = prevScopeRef.current;
    prevScopeRef.current = scope;
    const promotedConsultationField =
      scope.targetKind === "consultation" &&
      prev.accountId === scope.accountId &&
      (prev.patientId ?? null) === (scope.patientId ?? null) &&
      prev.targetId === scope.targetId &&
      prev.targetKind === scope.targetKind &&
      (prev.encounterId ?? null) === null &&
      (scope.encounterId ?? null) !== null;

    if (promotedConsultationField) return;

    const changed =
      prev.accountId !== scope.accountId ||
      (prev.patientId ?? null) !== (scope.patientId ?? null) ||
      (prev.encounterId ?? null) !== (scope.encounterId ?? null) ||
      prev.targetId !== scope.targetId ||
      prev.targetKind !== scope.targetKind;

    if (changed) {
      opGenRef.current += 1;
      anchoredScopeRef.current = null;
      if (ownsSessionRef.current) {
        ownsSessionRef.current = false;
        void stopVoiceSession({ discardPending: true }).catch(() => {});
      }
      void getSharedVoiceSnapshot().then((snap) => {
        if (!mountedRef.current || !snap) return;
        const projected = projectState(snap, scopeRef.current, anchoredScopeRef.current);
        setUiState((prev) => (sameButtonState(prev, projected) ? prev : projected));
      });
    }
  }, [scope]);

  const startDictation = useCallback(async () => {
    if (disabledRef.current || starting || stopping || isOtherActiveRef.current) return;
    if (!accountId) {
      showToast("Inicia sesión con una cuenta activa para dictar.", { tone: "error" });
      return;
    }
    const gen = ++opGenRef.current;
    const startScope = scopeRef.current;
    setStarting(true);
    try {
      const status = await getVoiceStatus();
      if (!mountedRef.current || gen !== opGenRef.current || disabledRef.current) return;
      if (!status.ready) {
        setSetupOpen(true);
        return;
      }
      if (!status.microphoneAvailable) {
        showToast("No se detectó un micrófono disponible en este equipo.", { tone: "error" });
        return;
      }
      const next = await startVoiceSession({
        mode: "push_to_talk",
        scope: startScope,
      });
      if (!mountedRef.current || gen !== opGenRef.current || disabledRef.current) {
        // Control closed, disabled, or changed scope while start IPC was in flight: stop zombie mic.
        void stopVoiceSession({ discardPending: true }).catch(() => {});
        return;
      }
      ownsSessionRef.current = true;
      anchoredScopeRef.current = startScope;
      setUiState(projectState(next, scopeRef.current, anchoredScopeRef.current));
      inputRef?.current?.focus({ preventScroll: true });
    } catch (err: unknown) {
      if (!mountedRef.current || gen !== opGenRef.current) return;
      const parsed = parseVoiceError(err);
      if (parsed.code === "model_not_installed" || parsed.code === "sidecar_unavailable") {
        setSetupOpen(true);
      } else {
        showToast(parsed.message, { tone: "error" });
      }
    } finally {
      if (mountedRef.current && gen === opGenRef.current) setStarting(false);
    }
  }, [starting, stopping, accountId, inputRef]);

  const stopDictation = useCallback(async () => {
    if (stopping) return;
    const gen = ++opGenRef.current;
    setStopping(true);
    try {
      // Keep ownsSessionRef and anchoredScopeRef alive while Rust drains final buffered audio
      // so promoted `/consulta/nueva` sessions still receive trailing segments and errors.
      const next = await stopVoiceSession({ discardPending: false });
      if (mountedRef.current && gen === opGenRef.current) {
        setUiState(projectState(next, scopeRef.current, null));
      }
    } catch (err: unknown) {
      if (mountedRef.current && gen === opGenRef.current) {
        showToast(parseVoiceError(err).message, { tone: "error" });
      }
    } finally {
      if (gen === opGenRef.current) {
        ownsSessionRef.current = false;
        anchoredScopeRef.current = null;
      }
      if (mountedRef.current && gen === opGenRef.current) setStopping(false);
    }
  }, [stopping]);

  const handleToggle = useCallback(() => {
    if (uiState.isMine) {
      void stopDictation();
    } else {
      void startDictation();
    }
  }, [uiState.isMine, startDictation, stopDictation]);

  // Field-scoped shortcut: Alt+Shift+M toggles dictation when this field has focus.
  useEffect(() => {
    const el = inputRef?.current;
    if (!el) return;
    const onKeyDown = (event: Event) => {
      const ke = event as KeyboardEvent;
      if (
        ke.isComposing ||
        ke.keyCode === 229 ||
        ke.repeat ||
        ke.ctrlKey ||
        ke.metaKey ||
        !ke.altKey ||
        !ke.shiftKey ||
        ke.key.toLowerCase() !== "m"
      ) {
        return;
      }
      if (disabledRef.current || (isOtherActiveRef.current && !ownsSessionRef.current)) {
        return;
      }
      ke.preventDefault();
      handleToggle();
    };
    el.addEventListener("keydown", onKeyDown);
    return () => el.removeEventListener("keydown", onKeyDown);
  }, [inputRef, handleToggle]);

  const showSpinner = starting || stopping || (uiState.isMine && uiState.status === "transcribing");
  const buttonDisabled = disabled || uiState.isOtherActive || starting || stopping;
  const elapsedLabel = uiState.isMine ? ` ${formatVoiceClock(uiState.elapsedSecs)}` : "";
  const labelText = starting
    ? "Iniciando…"
    : stopping || (uiState.isMine && uiState.status === "transcribing")
      ? "Transcribiendo…"
      : uiState.isMine
        ? `Detener${elapsedLabel}`
        : "Dictar";

  const buttonTitle = uiState.isMine
    ? "Detener dictado (Alt+Shift+M)"
    : uiState.isOtherActive
      ? "Hay otra sesión de voz activa. Detén la sesión actual para dictar aquí."
      : "Dictar en español offline (Alt+Shift+M)";

  return (
    <>
      <button
        type="button"
        className={`btn btn--subtle voice-dictate-btn${uiState.isMine ? " is-active" : ""}`}
        aria-pressed={uiState.isMine}
        aria-label={uiState.isMine ? `Detener dictado en ${fieldLabel}` : `Dictar en ${fieldLabel}`}
        title={buttonTitle}
        disabled={buttonDisabled}
        onClick={handleToggle}
      >
        {showSpinner ? (
          <CircleNotch size={14} className="spin" aria-hidden="true" />
        ) : uiState.isMine ? (
          <Stop size={14} aria-hidden="true" />
        ) : (
          <Microphone size={14} aria-hidden="true" />
        )}
        <span className="voice-dictate-btn__label tabular">{labelText}</span>
      </button>

      {setupOpen && (
        <VoiceSetupModal
          open
          onClose={() => setSetupOpen(false)}
          onReady={() => {
            setSetupOpen(false);
            showToast("Voz local lista. Pulsa Dictar para comenzar.", { tone: "success" });
          }}
        />
      )}
    </>
  );
}

interface VoiceFieldHeaderProps {
  htmlFor?: string;
  label: ReactNode;
  targetId: string;
  targetKind?: VoiceTargetKind;
  fieldLabel: string;
  value: string;
  onChangeValue: (nextValue: string) => void;
  inputRef?: RefObject<HTMLInputElement | HTMLTextAreaElement | null>;
  patientId?: string | null;
  encounterId?: string | null;
  disabled?: boolean;
}

/** Compact label row pairing a field label with its local push-to-talk button. */
export function VoiceFieldHeader({
  htmlFor,
  label,
  targetId,
  targetKind = "field",
  fieldLabel,
  value,
  onChangeValue,
  inputRef,
  patientId = null,
  encounterId = null,
  disabled = false,
}: VoiceFieldHeaderProps) {
  return (
    <div className="voice-field-head">
      {htmlFor ? <label htmlFor={htmlFor}>{label}</label> : <span>{label}</span>}
      <VoiceDictationButton
        targetId={targetId}
        targetKind={targetKind}
        fieldLabel={fieldLabel}
        value={value}
        onChangeValue={onChangeValue}
        inputRef={inputRef}
        patientId={patientId}
        encounterId={encounterId}
        disabled={disabled}
      />
    </div>
  );
}
