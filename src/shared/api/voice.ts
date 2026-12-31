import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { subscribeAccountChanges } from "./sync-events.ts";

export const VOICE_STATE_EVENT = "nightingale:voice-state";
export const VOICE_SEGMENT_EVENT = "nightingale:voice-segment";
export const VOICE_DOWNLOAD_PROGRESS_EVENT = "nightingale:voice-download-progress";
export const VOICE_ERROR_EVENT = "nightingale:voice-error";

export const VOICE_CONSULTATION_BASE_SECS = 3600;
export const VOICE_CONSULTATION_EXTENSION_STEP_SECS = 900;
export const VOICE_CONSULTATION_HARD_MAX_SECS = 10800;
export const VOICE_CONSULTATION_SILENCE_AUTO_PAUSE_SECS = 300;

export const VOICE_CONSULTATION_CONSENT_NOTICE =
  "Modo consulta (transcripción local): informe al paciente antes de iniciar la escucha. El audio se procesa únicamente en este equipo y cada segmento se elimina al instante tras transcribirse.";

export type VoiceEngine = "tiny_asr" | "whisper_cpp";
export type VoiceModelId = "tinyasr_es" | "small_q5_1" | "large_v3_turbo_q5_0";
export type VoiceMode = "push_to_talk" | "consultation";
export type VoiceSessionStatus = "idle" | "listening" | "paused" | "transcribing" | "stopped";
export type VoicePauseReason = "manual" | "silence_timeout" | "duration_limit_reached";
export type VoiceTargetKind = "field" | "consultation" | "addendum" | "command_palette";

export type VoiceErrorCode =
  | "validation"
  | "permission_denied"
  | "model_not_installed"
  | "sidecar_unavailable"
  | "integrity_mismatch"
  | "audio_device"
  | "transcription_failed"
  | "session_conflict"
  | "session_closed_encounter"
  | "internal";

export interface VoiceErrorPayload {
  code: VoiceErrorCode;
  message: string;
}

export interface VoiceSessionScope {
  accountId: string;
  patientId?: string | null;
  encounterId?: string | null;
  targetId?: string | null;
  targetKind: VoiceTargetKind;
}

export interface VoiceSessionSnapshot {
  sessionId: string | null;
  mode: VoiceMode | null;
  status: VoiceSessionStatus;
  pauseReason: VoicePauseReason | null;
  scope: VoiceSessionScope | null;
  modelId: VoiceModelId | null;
  elapsedSecs: number;
  limitSecs: number;
  hardMaxSecs: number;
  extensionStepSecs: number;
  extensionsUsed: number;
  canExtend: boolean;
  isNearLimit: boolean;
  consecutiveSilenceSecs: number;
  silenceAutoPauseSecs: number;
  speechMsTotal: number;
  discardedSilenceMsTotal: number;
  segmentsEmitted: number;
  pendingChunks: number;
}

export interface VoiceTranscriptSegmentEvent {
  sessionId: string;
  sequence: number;
  scope: VoiceSessionScope;
  text: string;
  speechMs: number;
  compressedSilenceMs: number;
  emittedAtMs: number;
}

export interface VoiceDownloadProgressEvent {
  target: string;
  phase: string;
  downloadedBytes: number;
  totalBytes: number;
  percent: number;
}

export interface VoiceErrorEvent {
  sessionId: string | null;
  scope: VoiceSessionScope | null;
  code: VoiceErrorCode;
  message: string;
}

export interface VoiceModelInfo {
  id: VoiceModelId;
  engine: VoiceEngine;
  bundled: boolean;
  label: string;
  description: string;
  filename: string;
  sizeBytes: number;
  recommendedRamGb: number;
  installed: boolean;
  active: boolean;
}

export interface VoiceStatusView {
  ready: boolean;
  installing: boolean;
  activeEngine: VoiceEngine | null;
  sidecarAvailable: boolean;
  sidecarSource: string | null;
  microphoneAvailable: boolean;
  systemRamGb: number | null;
  activeModelId: VoiceModelId | null;
  models: VoiceModelInfo[];
  session: VoiceSessionSnapshot;
  consentNotice: string;
}

function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

function subscribePayload<T>(eventName: string, handler: (payload: T) => void): () => void {
  if (!isTauriRuntime()) return () => {};
  let disposed = false;
  let unlisten: (() => void) | null = null;
  void listen<T>(eventName, (event) => {
    if (!disposed) handler(event.payload);
  })
    .then((fn) => {
      if (disposed) {
        fn();
      } else {
        unlisten = fn;
      }
    })
    .catch(() => {
      /* canal de eventos no disponible fuera del runtime desktop */
    });
  return () => {
    disposed = true;
    if (unlisten) {
      unlisten();
      unlisten = null;
    }
  };
}

export function subscribeVoiceState(
  handler: (snapshot: VoiceSessionSnapshot) => void,
): () => void {
  return subscribePayload<VoiceSessionSnapshot>(VOICE_STATE_EVENT, handler);
}

export function subscribeVoiceSegments(
  handler: (segment: VoiceTranscriptSegmentEvent) => void,
): () => void {
  return subscribePayload<VoiceTranscriptSegmentEvent>(VOICE_SEGMENT_EVENT, handler);
}

export function subscribeVoiceDownloadProgress(
  handler: (progress: VoiceDownloadProgressEvent) => void,
): () => void {
  return subscribePayload<VoiceDownloadProgressEvent>(VOICE_DOWNLOAD_PROGRESS_EVENT, handler);
}

export function subscribeVoiceErrors(handler: (error: VoiceErrorEvent) => void): () => void {
  return subscribePayload<VoiceErrorEvent>(VOICE_ERROR_EVENT, handler);
}

let sharedStatusInflight: Promise<VoiceStatusView> | null = null;
let lastKnownSnapshot: VoiceSessionSnapshot | null = null;
let snapshotCacheSubscribed = false;
let cacheEpoch = 0;

function ensureSnapshotCacheSubscribed(): void {
  if (snapshotCacheSubscribed || !isTauriRuntime()) return;
  snapshotCacheSubscribed = true;
  subscribeVoiceState((next) => {
    lastKnownSnapshot = next;
  });
  subscribeAccountChanges(() => {
    cacheEpoch += 1;
    lastKnownSnapshot = null;
    sharedStatusInflight = null;
  });
}

/** Deduplicated status lookup so multiple mounted dictation buttons share one IPC call. */
export function getSharedVoiceSnapshot(): Promise<VoiceSessionSnapshot | null> {
  if (!isTauriRuntime()) return Promise.resolve(null);
  ensureSnapshotCacheSubscribed();
  if (lastKnownSnapshot !== null) {
    return Promise.resolve(lastKnownSnapshot);
  }
  const epoch = cacheEpoch;
  if (!sharedStatusInflight) {
    const req = getVoiceStatus()
      .then((view) => {
        if (epoch === cacheEpoch) {
          lastKnownSnapshot = view.session;
        }
        return view;
      })
      .finally(() => {
        if (sharedStatusInflight === req) {
          sharedStatusInflight = null;
        }
      });
    sharedStatusInflight = req;
  }
  return sharedStatusInflight.then((view) => view.session).catch(() => null);
}

export async function getVoiceStatus(): Promise<VoiceStatusView> {
  ensureSnapshotCacheSubscribed();
  const epoch = cacheEpoch;
  const view = await invoke<VoiceStatusView>("voice_get_status");
  if (epoch === cacheEpoch) {
    lastKnownSnapshot = view.session;
  }
  return view;
}

export async function installVoiceModel(modelId: VoiceModelId): Promise<VoiceStatusView> {
  return invoke<VoiceStatusView>("voice_install_model", { request: { modelId } });
}

export async function selectVoiceModel(modelId: VoiceModelId): Promise<VoiceStatusView> {
  return invoke<VoiceStatusView>("voice_select_model", { request: { modelId } });
}

export async function removeVoiceModel(modelId: VoiceModelId): Promise<VoiceStatusView> {
  return invoke<VoiceStatusView>("voice_remove_model", { request: { modelId } });
}

export async function startVoiceSession(params: {
  mode: VoiceMode;
  scope: VoiceSessionScope;
  modelId?: VoiceModelId;
}): Promise<VoiceSessionSnapshot> {
  ensureSnapshotCacheSubscribed();
  const snap = await invoke<VoiceSessionSnapshot>("voice_start_session", {
    request: {
      mode: params.mode,
      scope: params.scope,
      ...(params.modelId ? { modelId: params.modelId } : {}),
    },
  });
  lastKnownSnapshot = snap;
  return snap;
}

export async function pauseVoiceSession(): Promise<VoiceSessionSnapshot> {
  ensureSnapshotCacheSubscribed();
  const snap = await invoke<VoiceSessionSnapshot>("voice_pause_session");
  lastKnownSnapshot = snap;
  return snap;
}

export async function resumeVoiceSession(): Promise<VoiceSessionSnapshot> {
  ensureSnapshotCacheSubscribed();
  const snap = await invoke<VoiceSessionSnapshot>("voice_resume_session");
  lastKnownSnapshot = snap;
  return snap;
}

export async function extendVoiceSession(
  resumeIfPausedAtLimit = true,
): Promise<VoiceSessionSnapshot> {
  ensureSnapshotCacheSubscribed();
  const snap = await invoke<VoiceSessionSnapshot>("voice_extend_session", {
    request: { resumeIfPausedAtLimit },
  });
  lastKnownSnapshot = snap;
  return snap;
}

export async function stopVoiceSession(options?: {
  discardPending?: boolean;
}): Promise<VoiceSessionSnapshot> {
  ensureSnapshotCacheSubscribed();
  const snap = await invoke<VoiceSessionSnapshot>("voice_stop_session", {
    request: { discardPending: Boolean(options?.discardPending) },
  });
  lastKnownSnapshot = snap;
  return snap;
}

export function parseVoiceError(error: unknown): { code: VoiceErrorCode | null; message: string } {
  if (error && typeof error === "object") {
    const record = error as { code?: unknown; message?: unknown };
    if (typeof record.message === "string") {
      return {
        code: typeof record.code === "string" ? (record.code as VoiceErrorCode) : null,
        message: record.message,
      };
    }
  }
  if (typeof error === "string" && error.trim()) {
    return { code: null, message: error.trim() };
  }
  return { code: null, message: "No se pudo completar la operación de voz local." };
}

/**
 * Formats seconds as `MM:SS` (keeps minutes contiguous beyond 60 min: `60:00`, `75:00`, `180:00`).
 */
export function formatVoiceClock(totalSecs: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalSecs) ? totalSecs : 0));
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

/**
 * Inserts transcribed text at the caret selection range with natural spacing,
 * preserving surrounding clinician text (`A02`).
 */
export function insertTextAtCursor(
  current: string,
  snippet: string,
  selectionStart: number | null | undefined,
  selectionEnd: number | null | undefined,
): { value: string; caret: number } {
  const clean = snippet.trim();
  if (!clean) {
    const fallbackCaret = Math.min(Math.max(selectionEnd ?? current.length, 0), current.length);
    return { value: current, caret: fallbackCaret };
  }

  const start =
    typeof selectionStart === "number" && Number.isFinite(selectionStart)
      ? Math.min(Math.max(Math.floor(selectionStart), 0), current.length)
      : current.length;
  const end =
    typeof selectionEnd === "number" && Number.isFinite(selectionEnd)
      ? Math.min(Math.max(Math.floor(selectionEnd), start), current.length)
      : start;

  const before = current.slice(0, start);
  const after = current.slice(end);
  const needsLeadingSpace = before.length > 0 && !/[\s(\n]$/.test(before);
  const needsTrailingSpace = after.length > 0 && !/^[\s,.;:)!?\n]/.test(after);
  const inserted = `${needsLeadingSpace ? " " : ""}${clean}${needsTrailingSpace ? " " : ""}`;
  return {
    value: `${before}${inserted}${after}`,
    caret: before.length + (needsLeadingSpace ? 1 : 0) + clean.length,
  };
}

function clipUtf16Safe(value: string, maxUnits: number): string {
  if (maxUnits <= 0) return "";
  if (value.length <= maxUnits) return value;
  let end = maxUnits;
  const last = value.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) {
    end -= 1;
  }
  return value.slice(0, end);
}

/**
 * Inserts transcribed text at the caret while respecting a field's `maxLength`
 * (HTML `maxLength` does not constrain programmatic React state updates).
 */
export function insertTextAtCursorWithLimit(
  current: string,
  snippet: string,
  selectionStart: number | null | undefined,
  selectionEnd: number | null | undefined,
  maxLength?: number | null,
): { value: string; caret: number; truncated: boolean } {
  const clean = snippet.trim();
  if (!clean) {
    return {
      value: current,
      caret: Math.min(Math.max(selectionEnd ?? current.length, 0), current.length),
      truncated: false,
    };
  }
  const full = insertTextAtCursor(current, snippet, selectionStart, selectionEnd);
  if (typeof maxLength !== "number" || !Number.isFinite(maxLength) || maxLength <= 0) {
    return { ...full, truncated: false };
  }
  const limit = Math.floor(maxLength);
  if (full.value.length <= limit) {
    return { ...full, truncated: false };
  }
  const start =
    typeof selectionStart === "number" && Number.isFinite(selectionStart)
      ? Math.min(Math.max(Math.floor(selectionStart), 0), current.length)
      : current.length;
  const end =
    typeof selectionEnd === "number" && Number.isFinite(selectionEnd)
      ? Math.min(Math.max(Math.floor(selectionEnd), start), current.length)
      : start;
  const before = current.slice(0, start);
  const after = current.slice(end);
  const baseLen = before.length + after.length;
  if (baseLen >= limit) {
    return {
      value: current,
      caret: Math.min(start, current.length),
      truncated: true,
    };
  }
  const needsLeadingSpace = before.length > 0 && !/[\s(\n]$/.test(before);
  const needsTrailingSpace = after.length > 0 && !/^[\s,.;:)!?\n]/.test(after);
  const available = limit - baseLen;
  const leading = needsLeadingSpace ? " " : "";
  const trailing = needsTrailingSpace ? " " : "";
  if (available <= leading.length) {
    return {
      value: current,
      caret: Math.min(start, current.length),
      truncated: true,
    };
  }
  const roomWithTrailing = available - leading.length - trailing.length;
  const useTrailing = roomWithTrailing >= 1 ? trailing : "";
  const clipped = clipUtf16Safe(clean, Math.max(0, available - leading.length - useTrailing.length));
  if (!clipped) {
    return {
      value: current,
      caret: Math.min(start, current.length),
      truncated: true,
    };
  }
  return {
    value: `${before}${leading}${clipped}${useTrailing}${after}`,
    caret: before.length + leading.length + clipped.length,
    truncated: true,
  };
}

/**
 * Strict session-scope matcher preventing transcript leakage across accounts,
 * patients, encounters, or target fields.
 */
export function isVoiceEventForScope(
  eventScope: VoiceSessionScope | null | undefined,
  expected: VoiceSessionScope,
): boolean {
  if (!eventScope) return false;
  return (
    eventScope.accountId === expected.accountId &&
    (eventScope.patientId ?? null) === (expected.patientId ?? null) &&
    (eventScope.encounterId ?? null) === (expected.encounterId ?? null) &&
    (eventScope.targetId ?? null) === (expected.targetId ?? null) &&
    eventScope.targetKind === expected.targetKind
  );
}

export function formatMegabytes(bytes: number): string {
  return `${Math.round(bytes / (1024 * 1024))} MB`;
}

export type VoiceModelFitKind = "recommended" | "compatible" | "low_ram";

export interface VoiceModelFit {
  kind: VoiceModelFitKind;
  label: string;
  tone: "blue" | "neutral" | "amber";
}

/** Selects the best-fitting voice model for the detected system RAM, falling back to the smallest option. */
export function recommendedVoiceModelId(
  models: readonly Pick<VoiceModelInfo, "id" | "recommendedRamGb">[],
  systemRamGb: number | null | undefined,
): VoiceModelId | null {
  if (models.length === 0) return null;
  if (typeof systemRamGb !== "number" || !Number.isFinite(systemRamGb) || systemRamGb <= 0) {
    return models[0].id;
  }
  let best: Pick<VoiceModelInfo, "id" | "recommendedRamGb"> | null = null;
  for (const model of models) {
    if (systemRamGb >= model.recommendedRamGb) {
      if (!best || model.recommendedRamGb > best.recommendedRamGb) {
        best = model;
      }
    }
  }
  return best ? best.id : models[0].id;
}

/** Evaluates hardware suitability badge for a voice option without exposing technical internals. */
export function evaluateVoiceModelFit(
  model: Pick<VoiceModelInfo, "id" | "recommendedRamGb">,
  models: readonly Pick<VoiceModelInfo, "id" | "recommendedRamGb">[],
  systemRamGb: number | null | undefined,
): VoiceModelFit | null {
  const hasRam = typeof systemRamGb === "number" && Number.isFinite(systemRamGb) && systemRamGb > 0;
  const recId = recommendedVoiceModelId(models, systemRamGb);
  if (recId === model.id) {
    return {
      kind: "recommended",
      label: hasRam ? "Recomendado para tu equipo" : "Recomendado",
      tone: "blue",
    };
  }
  if (!hasRam) {
    return null;
  }
  if (systemRamGb < model.recommendedRamGb) {
    return {
      kind: "low_ram",
      label: "Requiere más RAM",
      tone: "amber",
    };
  }
  return {
    kind: "compatible",
    label: "Apto para tu equipo",
    tone: "neutral",
  };
}
