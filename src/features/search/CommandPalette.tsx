import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CircleNotch } from "@phosphor-icons/react";
import Modal from "../../components/primitives/Modal";
import {
  listPatientContacts,
  listPatients,
  visibleOf,
  type EntityRow,
  type ProfileState,
} from "../../shared/api/patients";
import { errorMessage } from "../appointments/presentation";
import {
  formatPhone,
  nextSearchIndex,
  toPatientSearchItem,
  type PatientSearchItem,
} from "./patient-search";

interface Props {
  open: boolean;
  onClose: () => void;
  canSearch?: boolean;
}

/** Buscar paciente: consulta únicamente el directorio local permitido
 * (nombre, teléfono o documento) sin mezclar citas ni datos clínicos. */
export default function CommandPalette({ open, onClose, canSearch = true }: Props) {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PatientSearchItem[] | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [navigating, setNavigating] = useState(false);
  const generation = useRef(0);
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setQuery("");
      setResults(null);
      setState("idle");
      setError(null);
      setActiveIndex(-1);
      setNavigating(false);
    }
  }, [open]);

  const search = useCallback(async (q: string) => {
    const request = ++generation.current;
    setState("loading");
    setError(null);
    try {
      const trimmed = q.trim();
      const page = await listPatients({ q: trimmed, shows: 8 });
      if (request !== generation.current) return;

      const rows = page.items as EntityRow<ProfileState>[];
      const missingPhoneIds = rows
        .map((row) => visibleOf(row))
        .filter((profile): profile is ProfileState => Boolean(profile && !profile.phone?.trim()))
        .map((profile) => profile.patientId);

      const responsiblePhones = new Map<string, string>();
      if (missingPhoneIds.length > 0) {
        const contactLookups = await Promise.allSettled(
          missingPhoneIds.map(async (patientId) => {
            const rels = await listPatientContacts({ patientId, status: "active" });
            for (const rel of rels) {
              const view = visibleOf(rel);
              if (!view) continue;
              const phone = formatPhone(view.contactPhoneCode, view.contactPhone);
              if (phone && view.relationship.isResponsibleContact) {
                return { patientId, phone };
              }
            }
            for (const rel of rels) {
              const view = visibleOf(rel);
              const phone = view ? formatPhone(view.contactPhoneCode, view.contactPhone) : null;
              if (phone) return { patientId, phone };
            }
            return { patientId, phone: null };
          }),
        );
        if (request !== generation.current) return;
        for (const outcome of contactLookups) {
          if (outcome.status === "fulfilled" && outcome.value.phone) {
            responsiblePhones.set(outcome.value.patientId, outcome.value.phone);
          }
        }
      }

      const found: PatientSearchItem[] = [];
      for (const row of rows) {
        const profile = visibleOf(row);
        const item = toPatientSearchItem(
          row,
          profile ? responsiblePhones.get(profile.patientId) : null,
        );
        if (item) found.push(item);
      }

      setResults(found);
      setState("ready");
      setActiveIndex(-1);
    } catch (searchError: unknown) {
      if (request !== generation.current) return;
      setState("error");
      setError(errorMessage(searchError));
    }
  }, []);

  useEffect(() => {
    if (!open || !canSearch) return;
    if (!query.trim()) {
      generation.current += 1;
      setResults(null);
      setState("idle");
      setActiveIndex(-1);
      return;
    }
    const timer = window.setTimeout(() => void search(query), 180);
    return () => {
      generation.current += 1;
      window.clearTimeout(timer);
    };
  }, [query, open, canSearch, search]);

  function openResult(to: string) {
    setNavigating(true);
    onClose();
    navigate(to);
  }

  function onPaletteKeyDown(event: React.KeyboardEvent) {
    const items = results ?? [];
    if (event.key === "Enter" && event.target === inputRef.current && items.length > 0) {
      event.preventDefault();
      openResult(items[Math.max(0, activeIndex)].to);
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    if (!items.length) return;
    event.preventDefault();
    const buttons = listRef.current?.querySelectorAll("button") ?? [];
    if (!buttons.length) return;
    const active = document.activeElement;
    const current = active instanceof HTMLButtonElement ? [...buttons].indexOf(active) : -1;
    const nextIndex = nextSearchIndex(current, items.length, event.key);
    setActiveIndex(nextIndex);
    if (nextIndex < 0) {
      inputRef.current?.focus();
    } else {
      (buttons[nextIndex] as HTMLButtonElement).focus();
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Buscar paciente"
      maxWidth={576}
      initialFocusRef={inputRef}
      restoreFocus={!navigating}
    >
      <div onKeyDown={onPaletteKeyDown} style={{ display: "grid", gap: 12 }}>
        <label className="field-label" htmlFor={inputId}>
          <span>Nombre, teléfono o documento</span>
          <input
            id={inputId}
            ref={inputRef}
            type="search"
            className="input-text"
            autoComplete="off"
            placeholder="Nombre, teléfono o documento"
            value={query}
            disabled={!canSearch}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <div
          ref={listRef}
          className="callback-list"
          aria-live="polite"
          style={{ maxHeight: 320, overflowY: "auto", marginBlockStart: 0 }}
        >
          {!canSearch && (
            <p className="muted">Inicia sesión con una cuenta activa para buscar pacientes.</p>
          )}
          {canSearch && state === "idle" && (
            <p className="muted">Escribe para buscar en el directorio local de la consulta.</p>
          )}
          {canSearch && state === "loading" && (
            <p className="muted" role="status">
              <CircleNotch size={16} aria-hidden="true" /> Buscando…
            </p>
          )}
          {canSearch && state === "error" && (
            <p className="notice" role="alert">
              No se pudo buscar. {error}
            </p>
          )}
          {canSearch && state === "ready" && results !== null && results.length === 0 && (
            <p className="muted">No hay coincidencias en los datos locales de este equipo.</p>
          )}
          {canSearch &&
            results?.map((result, index) => (
              <button
                key={result.patientId}
                type="button"
                className="btn btn--subtle"
                style={{ justifyContent: "flex-start", textAlign: "left" }}
                onClick={() => openResult(result.to)}
                onFocus={() => setActiveIndex(index)}
              >
                <span className="avatar" data-tone={result.avatarTone} aria-hidden="true">
                  {result.initials}
                </span>
                <span style={{ flex: "1 1 auto", minWidth: 0 }}>
                  <strong>{result.fullName}</strong>
                  <span className="muted" style={{ fontSize: "var(--type-small)", lineHeight: 1.67, display: "block" }}>
                    {result.contactText}
                  </span>
                </span>
                {result.incomplete && <span className="badge">Por completar</span>}
              </button>
            ))}
        </div>
      </div>
    </Modal>
  );
}
