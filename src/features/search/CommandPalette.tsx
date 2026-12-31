import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CircleNotch, ArrowRight, Sparkle, UserPlus } from "@phosphor-icons/react";
import { useOptionalSessionAccess } from "../../app/SessionAccessContext";
import Modal from "../../components/primitives/Modal";
import { listPatientsDirectory } from "../../shared/api/patients";
import { civilToday, errorMessage } from "../appointments/presentation";
import AiCommandAssistPanel from "../ai/AiCommandAssistPanel";
import { VoiceFieldHeader } from "../voice/VoiceDictationButton";
import {
  filterQuickActions,
  nextSearchIndex,
  toDirectorySearchItem,
  type PaletteQuickAction,
  type PatientSearchItem,
} from "./patient-search";

const MAX_RECENT_PATIENTS = 5;
const RECENTS_PREFIX = "nightingale:palette:recents:";

function recentsStorageKey(userId: string | null, accountId: string | null): string | null {
  if (!userId || !accountId) return null;
  return `${RECENTS_PREFIX}${userId}:${accountId}`;
}

function clearAllRecentPatients(): void {
  try {
    for (let i = sessionStorage.length - 1; i >= 0; i -= 1) {
      const key = sessionStorage.key(i);
      if (key?.startsWith(RECENTS_PREFIX)) {
        sessionStorage.removeItem(key);
      }
    }
  } catch {
    /* sessionStorage no disponible */
  }
}

function readRecentPatients(userId: string | null, accountId: string | null): PatientSearchItem[] {
  const key = recentsStorageKey(userId, accountId);
  if (!key) return [];
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (entry): entry is PatientSearchItem =>
          Boolean(entry) &&
          typeof entry === "object" &&
          typeof (entry as PatientSearchItem).patientId === "string" &&
          typeof (entry as PatientSearchItem).fullName === "string" &&
          typeof (entry as PatientSearchItem).to === "string" &&
          (entry as PatientSearchItem).to.startsWith("/paciente/"),
      )
      .slice(0, MAX_RECENT_PATIENTS);
  } catch {
    return [];
  }
}

function saveRecentPatient(
  userId: string | null,
  accountId: string | null,
  item: PatientSearchItem,
): PatientSearchItem[] {
  const key = recentsStorageKey(userId, accountId);
  if (!key) return [];
  const current = readRecentPatients(userId, accountId);
  const next = [item, ...current.filter((entry) => entry.patientId !== item.patientId)].slice(
    0,
    MAX_RECENT_PATIENTS,
  );
  try {
    sessionStorage.setItem(key, JSON.stringify(next));
  } catch {
    /* sessionStorage lleno o no disponible */
  }
  return next;
}

type PaletteEntry =
  | { kind: "action"; key: string; action: PaletteQuickAction }
  | { kind: "patient"; key: string; patient: PatientSearchItem; isRecent: boolean }
  | { kind: "create-cta"; key: string; label: string; to: string }
  | { kind: "ai-command"; key: string; query: string };

interface Props {
  open: boolean;
  onClose: () => void;
  canSearch?: boolean;
  canCreate?: boolean;
  quickActions?: readonly PaletteQuickAction[];
}

/** Buscar paciente: consulta únicamente el directorio local permitido y
 * acciones administrativas rápidas, sin mezclar citas ni datos restringidos. */
export default function CommandPalette({
  open,
  onClose,
  canSearch = true,
  canCreate = false,
  quickActions = [],
}: Props) {
  const navigate = useNavigate();
  const session = useOptionalSessionAccess();
  const signedIn = session?.signedIn ?? false;
  const userId = session?.coreStatus?.userId ?? null;
  const accountId = session?.coreAccountId ?? null;
  const timeZone = session?.accountScreen?.account?.timeZone ?? "UTC";

  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PatientSearchItem[] | null>(null);
  const [recents, setRecents] = useState<PatientSearchItem[]>([]);
  const [state, setState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [navigating, setNavigating] = useState(false);
  const [aiAssistQuery, setAiAssistQuery] = useState<string | null>(null);
  const generation = useRef(0);
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const trimmedQuery = query.trim();

  const matchingActions = useMemo(
    () => (canSearch ? filterQuickActions(quickActions, trimmedQuery) : []),
    [canSearch, quickActions, trimmedQuery],
  );

  const entries = useMemo<PaletteEntry[]>(() => {
    if (!canSearch) return [];
    const list: PaletteEntry[] = [];
    if (!trimmedQuery) {
      for (const action of matchingActions) {
        list.push({ kind: "action", key: `action:${action.id}`, action });
      }
      for (const patient of recents) {
        list.push({ kind: "patient", key: `recent:${patient.patientId}`, patient, isRecent: true });
      }
      return list;
    }

    // For non-empty queries, surface patient matches ahead of quick actions.
    if (results) {
      for (const patient of results) {
        list.push({ kind: "patient", key: `patient:${patient.patientId}`, patient, isRecent: false });
      }
    }
    if (state === "ready" && results !== null && results.length === 0 && canCreate) {
      list.push({
        kind: "create-cta",
        key: "create-patient-cta",
        label: `Registrar paciente «${trimmedQuery}»`,
        to: `/pacientes?registrar=1&nombre=${encodeURIComponent(trimmedQuery)}`,
      });
    }
    for (const action of matchingActions) {
      list.push({ kind: "action", key: `action:${action.id}`, action });
    }
    if (trimmedQuery.length >= 6) {
      list.push({ kind: "ai-command", key: "ai-command-assist", query: trimmedQuery });
    }
    return list;
  }, [canSearch, trimmedQuery, matchingActions, recents, results, state, canCreate]);

  useEffect(() => {
    if (!signedIn) {
      clearAllRecentPatients();
      setRecents([]);
      setResults(null);
    }
  }, [signedIn]);

  useEffect(() => {
    if (open) {
      setQuery("");
      setResults(null);
      setRecents(readRecentPatients(userId, accountId));
      setState("idle");
      setError(null);
      setNavigating(false);
      setAiAssistQuery(null);
    }
  }, [open, userId, accountId]);

  useEffect(() => {
    if (!open) return;
    setActiveIndex(entries.length > 0 ? 0 : -1);
  }, [open, trimmedQuery, state, results, recents, matchingActions, entries.length]);

  const search = useCallback(
    async (q: string) => {
      const request = ++generation.current;
      try {
        const page = await listPatientsDirectory({
          q: q.trim(),
          todayCivil: civilToday(timeZone),
          timeZone,
          shows: 8,
        });
        if (request !== generation.current) return;
        const found: PatientSearchItem[] = [];
        for (const row of page.items) {
          const item = toDirectorySearchItem(row);
          if (item) found.push(item);
        }
        setResults(found);
        setState("ready");
      } catch (searchError: unknown) {
        if (request !== generation.current) return;
        setState("error");
        setError(errorMessage(searchError));
      }
    },
    [timeZone],
  );

  useEffect(() => {
    if (!open || !canSearch) return;
    if (!trimmedQuery) {
      generation.current += 1;
      setResults(null);
      setState("idle");
      setError(null);
      return;
    }
    // Clear stale results immediately before the 180 ms debounce so Enter never opens old rows.
    generation.current += 1;
    setResults(null);
    setError(null);
    setState("loading");
    const timer = window.setTimeout(() => void search(trimmedQuery), 180);
    return () => {
      generation.current += 1;
      window.clearTimeout(timer);
    };
  }, [trimmedQuery, open, canSearch, search]);

  function openEntry(entry: PaletteEntry) {
    if (entry.kind === "ai-command") {
      setAiAssistQuery(entry.query);
      return;
    }
    setNavigating(true);
    if (entry.kind === "patient") {
      setRecents(saveRecentPatient(userId, accountId, entry.patient));
      onClose();
      navigate(entry.patient.to);
      return;
    }
    onClose();
    if (entry.kind === "action") {
      navigate(entry.action.to);
    } else {
      navigate(entry.to);
    }
  }

  function onPaletteKeyDown(event: React.KeyboardEvent) {
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
    if (event.key === "Enter" && event.target === inputRef.current) {
      if (trimmedQuery && state === "loading") return;
      if (entries.length === 0 || activeIndex < 0 || activeIndex >= entries.length) return;
      event.preventDefault();
      openEntry(entries[activeIndex]);
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    if (entries.length === 0) return;
    event.preventDefault();
    const buttons = listRef.current?.querySelectorAll("button") ?? [];
    if (buttons.length === 0) return;
    const active = document.activeElement;
    const current =
      active instanceof HTMLButtonElement
        ? [...buttons].indexOf(active)
        : -1;
    const rawNext = nextSearchIndex(current, entries.length, event.key);
    if (rawNext < 0) {
      setActiveIndex(0);
      inputRef.current?.focus({ preventScroll: true });
      return;
    }
    setActiveIndex(rawNext);
    const btn = buttons[rawNext] as HTMLButtonElement | undefined;
    btn?.focus();
    btn?.scrollIntoView?.({ block: "nearest" });
  }

  const actionEntries = entries.filter((entry) => entry.kind === "action");
  const patientEntries = entries.filter((entry) => entry.kind === "patient");
  const ctaEntry = entries.find((entry) => entry.kind === "create-cta") ?? null;
  const aiEntry = entries.find((entry) => entry.kind === "ai-command") ?? null;

  let renderIdx = 0;

  const renderPatientSection = () =>
    patientEntries.length > 0 ? (
      <>
        <p className="palette-section-title">
          {trimmedQuery ? "Pacientes" : "Pacientes recientes"}
        </p>
        {patientEntries.map((entry) => {
          const idx = renderIdx++;
          const isActive = idx === activeIndex;
          const result = entry.patient;
          return (
            <button
              key={entry.key}
              type="button"
              className={`btn btn--subtle palette-item${isActive ? " is-active" : ""}`}
              data-active={isActive ? "true" : undefined}
              onClick={() => openEntry(entry)}
              onFocus={() => setActiveIndex(idx)}
            >
              <span className="avatar" data-tone={result.avatarTone} aria-hidden="true">
                {result.initials}
              </span>
              <span className="palette-item-copy">
                <strong>{result.fullName}</strong>
                <span className="small muted block-text num">
                  {result.contactText}
                </span>
              </span>
              {result.incomplete && <span className="badge">Por completar</span>}
            </button>
          );
        })}
      </>
    ) : null;

  const renderActionSection = () =>
    actionEntries.length > 0 ? (
      <>
        <p className="palette-section-title">Acciones rápidas</p>
        {actionEntries.map((entry) => {
          const idx = renderIdx++;
          const isActive = idx === activeIndex;
          return (
            <button
              key={entry.key}
              type="button"
              className={`btn btn--subtle palette-item${isActive ? " is-active" : ""}`}
              data-active={isActive ? "true" : undefined}
              onClick={() => openEntry(entry)}
              onFocus={() => setActiveIndex(idx)}
            >
              <span className="palette-item-copy">
                <strong>{entry.action.label}</strong>
                <span className="small muted block-text">{entry.action.description}</span>
              </span>
              <ArrowRight size={14} aria-hidden="true" />
            </button>
          );
        })}
      </>
    ) : null;

  const renderCtaSection = () =>
    trimmedQuery && state === "ready" && results !== null && results.length === 0 ? (
      <>
        <p className="muted">No hay coincidencias en los datos locales de este equipo.</p>
        {ctaEntry && (() => {
          const idx = renderIdx++;
          const isActive = idx === activeIndex;
          return (
            <button
              key={ctaEntry.key}
              type="button"
              className={`btn btn--primary palette-item${isActive ? " is-active" : ""}`}
              data-active={isActive ? "true" : undefined}
              onClick={() => openEntry(ctaEntry)}
              onFocus={() => setActiveIndex(idx)}
            >
              <UserPlus size={16} aria-hidden="true" />
              <span className="palette-item-copy">{ctaEntry.label}</span>
            </button>
          );
        })()}
      </>
    ) : null;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Buscar paciente"
      maxWidth={576}
      initialFocusRef={inputRef}
      restoreFocus={!navigating}
    >
      {aiAssistQuery !== null ? (
        <AiCommandAssistPanel
          open
          query={aiAssistQuery}
          timeZone={timeZone}
          onBack={() => setAiAssistQuery(null)}
          onClosePalette={onClose}
        />
      ) : (
        <div onKeyDown={onPaletteKeyDown} className="palette-shell">
          <div className="field-label">
            <VoiceFieldHeader
              htmlFor={inputId}
              label="Nombre, teléfono, documento o acción"
              targetId="command-palette-search"
              targetKind="command_palette"
              fieldLabel="Búsqueda rápida"
              value={query}
              onChangeValue={setQuery}
              inputRef={inputRef}
              disabled={!canSearch || !open}
            />
            <input
              id={inputId}
              ref={inputRef}
              type="search"
              className="input-text"
              autoComplete="off"
              placeholder="Nombre, teléfono, documento o acción"
              value={query}
              disabled={!canSearch}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
          <div
            ref={listRef}
            className="callback-list palette-list"
            aria-live="polite"
          >
            {!canSearch && (
              <p className="muted">Inicia sesión con una cuenta activa para buscar pacientes.</p>
            )}
            {canSearch && state === "loading" && (
              <p className="muted" role="status">
                <CircleNotch size={16} className="spin" aria-hidden="true" /> Buscando…
              </p>
            )}
            {canSearch && state === "error" && (
              <p className="notice" role="alert">
                No se pudo buscar. {error}
              </p>
            )}

            {canSearch && !trimmedQuery && (
              <>
                {renderActionSection()}
                {renderPatientSection()}
              </>
            )}
            {canSearch && Boolean(trimmedQuery) && (
              <>
                {renderPatientSection()}
                {renderCtaSection()}
                {renderActionSection()}
                {aiEntry && (() => {
                  const idx = renderIdx++;
                  const isActive = idx === activeIndex;
                  return (
                    <button
                      key={aiEntry.key}
                      type="button"
                      className={`btn btn--subtle palette-item${isActive ? " is-active" : ""}`}
                      data-active={isActive ? "true" : undefined}
                      onClick={() => openEntry(aiEntry)}
                      onFocus={() => setActiveIndex(idx)}
                    >
                      <Sparkle size={16} aria-hidden="true" />
                      <span className="palette-item-copy">
                        <strong>Interpretar con IA: «{aiEntry.query}»</strong>
                        <span className="small muted block-text">
                          Prepara una propuesta revisable antes de abrir o agendar.
                        </span>
                      </span>
                    </button>
                  );
                })()}
              </>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
