import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { CaretRight, CheckCircle, Circle, Stethoscope, WarningCircle } from "@phosphor-icons/react";
import type { GeneralSystemExamStatus } from "../../shared/api/clinical";
import {
  GENERAL_EXAM_STATUS_LABELS,
  GENERAL_EXAM_SYSTEMS,
  hasAnyGeneralExamFinding,
  type GeneralExamDraft,
  type GeneralExamSystemMeta,
} from "./consultation-helpers";

interface GeneralPhysicalExamBlockProps {
  draft: GeneralExamDraft;
  disabled?: boolean;
  defaultExpanded?: boolean;
  onChange: (next: GeneralExamDraft) => void;
}

const STATUS_OPTIONS: readonly GeneralSystemExamStatus[] = [
  "not_examined",
  "normal",
  "abnormal",
];

function StatusGlyph({ status }: { status: GeneralSystemExamStatus }) {
  if (status === "normal") return <CheckCircle size={14} aria-hidden="true" />;
  if (status === "abnormal") return <WarningCircle size={14} aria-hidden="true" />;
  return <Circle size={14} aria-hidden="true" />;
}

/**
 * T05 · Examen físico adulto por 8 sistemas (plegable por defecto en Nivel 2;
 * auto-expandido siempre que exista cualquier hallazgo o nota guardada).
 */
export default function GeneralPhysicalExamBlock({
  draft,
  disabled = false,
  defaultExpanded = false,
  onChange,
}: GeneralPhysicalExamBlockProps) {
  const baseId = useId();
  const hasFindings = hasAnyGeneralExamFinding(draft);
  const [expanded, setExpanded] = useState(defaultExpanded || hasFindings);
  const [confirmClearKey, setConfirmClearKey] = useState<string | null>(null);
  const chipRefs = useRef<Map<string, HTMLButtonElement | null>>(new Map());
  const examinedCount = GENERAL_EXAM_SYSTEMS.filter(
    (sys) => draft[sys.statusField] !== "not_examined",
  ).length;

  useEffect(() => {
    if (hasFindings) setExpanded(true);
  }, [hasFindings]);

  function setSystemStatus(
    sysKey: string,
    statusField: GeneralExamSystemMeta["statusField"],
    noteField: GeneralExamSystemMeta["noteField"],
    status: GeneralSystemExamStatus,
  ): boolean {
    if (status === "not_examined" && draft[noteField].trim().length > 0 && confirmClearKey !== sysKey) {
      setConfirmClearKey(sysKey);
      return false;
    }
    setConfirmClearKey(null);
    onChange({
      ...draft,
      [statusField]: status,
      ...(status === "not_examined" ? { [noteField]: "" } : {}),
    });
    return true;
  }

  function handleChipKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    sys: GeneralExamSystemMeta,
    currentOption: GeneralSystemExamStatus,
  ) {
    const idx = STATUS_OPTIONS.indexOf(currentOption);
    let nextIdx: number | null = null;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      nextIdx = (idx + 1) % STATUS_OPTIONS.length;
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      nextIdx = (idx - 1 + STATUS_OPTIONS.length) % STATUS_OPTIONS.length;
    } else if (event.key === "Home") {
      nextIdx = 0;
    } else if (event.key === "End") {
      nextIdx = STATUS_OPTIONS.length - 1;
    }
    if (nextIdx === null) return;
    event.preventDefault();
    const nextOpt = STATUS_OPTIONS[nextIdx];
    if (!disabled) {
      const committed = setSystemStatus(sys.key, sys.statusField, sys.noteField, nextOpt);
      if (committed) {
        chipRefs.current.get(`${sys.key}:${nextOpt}`)?.focus();
      }
    }
  }

  return (
    <section
      id="consulta-examen"
      className="consultation-card"
      aria-labelledby={`${baseId}-title`}
    >
      <div className="consultation-card__header">
        <h2 id={`${baseId}-title`} className="consultation-card__title">
          <Stethoscope size={18} aria-hidden="true" /> Examen físico adulto
        </h2>
        <span className="badge tabular" data-tone="neutral">
          {examinedCount} de 8 sistemas evaluados
        </span>
      </div>

      <details
        className="consultation-disclosure"
        open={expanded}
        onToggle={(event) => setExpanded(event.currentTarget.open)}
      >
        <summary className="consultation-disclosure__summary">
          <CaretRight size={14} aria-hidden="true" className="consultation-disclosure__caret" />
          <span>
            {expanded ? "Ocultar evaluación por sistemas" : "Evaluar sistemas (8 sistemas, opcional)"}
          </span>
        </summary>

        <div className="consultation-disclosure__content">
          <p className="small muted">
            Todo sistema inicia en «No examinado». Marca «Normal» o «Hallazgo» solo para lo evaluado en esta consulta.
          </p>

          <div className="general-exam-list">
            {GENERAL_EXAM_SYSTEMS.map((sys) => {
              const status = draft[sys.statusField];
              const note = draft[sys.noteField];
              const showNote = status === "abnormal" || note.trim().length > 0;
              const noteId = `${baseId}-${sys.key}-note`;
              return (
                <div key={sys.key} className="general-exam-row">
                  <div className="general-exam-row__top">
                    <span className="general-exam-row__label">{sys.label}</span>
                    <div
                      className="general-exam-chips"
                      role="radiogroup"
                      aria-label={`Estado de ${sys.label}`}
                    >
                      {STATUS_OPTIONS.map((option) => {
                        const checked = status === option;
                        return (
                          <button
                            key={option}
                            ref={(el) => {
                              chipRefs.current.set(`${sys.key}:${option}`, el);
                            }}
                            type="button"
                            role="radio"
                            className="general-exam-chip"
                            data-state={option}
                            aria-checked={checked}
                            tabIndex={checked ? 0 : -1}
                            disabled={disabled}
                            onClick={() => setSystemStatus(sys.key, sys.statusField, sys.noteField, option)}
                            onKeyDown={(e) => handleChipKeyDown(e, sys, option)}
                          >
                            <StatusGlyph status={option} />
                            <span>{GENERAL_EXAM_STATUS_LABELS[option]}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {confirmClearKey === sys.key && (
                    <div className="group" role="status">
                      <span className="small muted">¿Borrar la nota y marcar como «No examinado»?</span>
                      <button
                        type="button"
                        className="btn btn--danger small-button"
                        disabled={disabled}
                        onClick={() => setSystemStatus(sys.key, sys.statusField, sys.noteField, "not_examined")}
                      >
                        Borrar nota
                      </button>
                      <button
                        type="button"
                        className="btn btn--subtle small-button"
                        onClick={() => setConfirmClearKey(null)}
                      >
                        Conservar
                      </button>
                    </div>
                  )}

                  {showNote && (
                    <div className="field">
                      <label htmlFor={noteId}>Nota de {sys.label}</label>
                      <textarea
                        id={noteId}
                        rows={2}
                        maxLength={1000}
                        disabled={disabled}
                        placeholder="Describe el hallazgo observado…"
                        value={note}
                        onChange={(e) => onChange({ ...draft, [sys.noteField]: e.target.value })}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="field">
            <label htmlFor={`${baseId}-summary`}>Resumen general del examen físico (opcional)</label>
            <textarea
              id={`${baseId}-summary`}
              rows={2}
              maxLength={2000}
              disabled={disabled}
              placeholder="Observaciones integrales del examen físico…"
              value={draft.summaryNotes}
              onChange={(e) => onChange({ ...draft, summaryNotes: e.target.value })}
            />
          </div>
        </div>
      </details>
    </section>
  );
}
