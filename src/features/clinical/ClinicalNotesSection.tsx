import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  CircleNotch,
  Lock,
  NotePencil,
  PencilSimple,
  Plus,
} from "@phosphor-icons/react";
import {
  getRemoteNoteHistory,
  visibleClinical,
  type ClinicalPermissions,
  type EncounterState,
  type EntityView,
  type NoteState,
} from "../../shared/api/clinical";
import {
  clinicalErrorMessage,
  clinicalRecordVersionStatusLabel,
} from "./presentation";
import {
  canReadChartSection,
  formatClinicalKnownDate,
  type ChartSectionId,
} from "./record-helpers";

interface RemoteHistoryState {
  loading: boolean;
  error: string | null;
  items: Record<string, unknown>[] | null;
}

interface ClinicalNotesSectionProps {
  patientId: string;
  zone: string;
  writable: boolean;
  permissions: ClinicalPermissions;
  encounters: EntityView<EncounterState>[];
  noteRows: EntityView<NoteState>[];
  error: string | null;
  selectedId: string | null;
  onSelectId: (id: string | null) => void;
  onJumpToRecord: (section: ChartSectionId, recordId: string) => void;
  onOpenCreate?: () => void;
  onOpenEdit?: (row: EntityView<EncounterState | NoteState>) => void;
  onRequestInvalidate: (row: EntityView<NoteState>) => void;
  invalidateModal: ReactNode;
}

/** Subvista dedicada de Notas clínicas (extraída de `ClinicalVisitsSection`). */
export default function ClinicalNotesSection({
  patientId,
  zone,
  writable,
  permissions,
  encounters,
  noteRows,
  error,
  selectedId,
  onSelectId,
  onJumpToRecord,
  onOpenCreate,
  onOpenEdit,
  onRequestInvalidate,
  invalidateModal,
}: ClinicalNotesSectionProps) {
  const [noteHistories, setNoteHistories] = useState<Record<string, RemoteHistoryState>>({});
  const noteRefs = useRef<Map<string, HTMLLIElement>>(new Map());

  useEffect(() => {
    if (!selectedId) return;
    const node = noteRefs.current.get(selectedId);
    if (node) {
      const prefersReduced =
        typeof window !== "undefined" &&
        window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      node.scrollIntoView({ behavior: prefersReduced ? "auto" : "smooth", block: "center" });
    }
  }, [selectedId, noteRows.length]);

  useEffect(() => {
    setNoteHistories({});
  }, [patientId]);

  const encountersById = new Map<string, EncounterState>();
  if (canReadChartSection(permissions, "encounters")) {
    for (const encRow of encounters) {
      const enc = visibleClinical(encRow);
      if (enc) encountersById.set(enc.encounterId, enc);
    }
  }

  async function loadNoteHistory(noteId: string, open: boolean) {
    if (!open) return;
    const current = noteHistories[noteId];
    if (current?.loading || (current?.items !== null && current !== undefined)) return;
    setNoteHistories((prev) => ({
      ...prev,
      [noteId]: { loading: true, error: null, items: null },
    }));
    try {
      const response = (await getRemoteNoteHistory(patientId, noteId)) as
        | { items?: Record<string, unknown>[] }
        | Record<string, unknown>[];
      const items = Array.isArray(response) ? response : (response.items ?? []);
      setNoteHistories((prev) => ({
        ...prev,
        [noteId]: { loading: false, error: null, items },
      }));
    } catch (err: unknown) {
      setNoteHistories((prev) => ({
        ...prev,
        [noteId]: { loading: false, error: clinicalErrorMessage(err), items: null },
      }));
    }
  }

  return (
    <section
      className="chart-section-panel card clinical-notes-section"
      aria-labelledby="clinical-section-title"
    >
      <div className="clinical-notes-head">
        <div className="clinical-notes-title-group">
          <h2 id="clinical-section-title" tabIndex={-1}>
            Notas
          </h2>
          {noteRows.length > 0 && (
            <span className="small muted tabular">
              {noteRows.length} {noteRows.length === 1 ? "nota" : "notas"}
            </span>
          )}
        </div>
        {writable &&
          (onOpenCreate ? (
            <button
              type="button"
              className="btn btn--primary small-button"
              onClick={onOpenCreate}
            >
              <Plus size={14} aria-hidden="true" />
              Nueva nota
            </button>
          ) : (
            <Link
              className="btn btn--primary small-button"
              to={`/paciente/${patientId}/clinica/notes/nuevo`}
            >
              <Plus size={14} aria-hidden="true" />
              Nueva nota
            </Link>
          ))}
      </div>

      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}

      {noteRows.length === 0 ? (
        <div className="clinical-notes-empty">
          <NotePencil size={24} aria-hidden="true" />
          <p className="muted">
            No hay notas clínicas registradas para este paciente todavía.
          </p>
        </div>
      ) : (
        <ol className="clinical-notes-thread" role="list">
          {noteRows.map((row) => {
            const note = visibleClinical(row);
            if (!note) return null;
            const isSelected = note.noteId === selectedId;
            const isInvalidated = note.recordStatus === "entered-in-error";
            const linkedEnc = note.encounterId
              ? (encountersById.get(note.encounterId) ?? null)
              : null;
            const historyState = noteHistories[note.noteId];

            return (
              <li
                key={note.noteId}
                ref={(el) => {
                  if (el) noteRefs.current.set(note.noteId, el);
                  else noteRefs.current.delete(note.noteId);
                }}
                className="clinical-note-item"
                data-selected={isSelected || undefined}
                data-invalidated={isInvalidated || undefined}
              >
                <div className="clinical-note-rail" aria-hidden="true">
                  <span className="clinical-note-avatar">
                    <NotePencil size={14} />
                  </span>
                  <span className="clinical-note-line" />
                </div>

                <article className="clinical-note-card">
                  <header className="clinical-note-meta">
                    <div className="clinical-note-meta-left">
                      <time
                        className="clinical-note-time tabular"
                        dateTime={note.capturedAtLocal ?? undefined}
                      >
                        {formatClinicalKnownDate(note.capturedAtLocal, zone)}
                      </time>
                      {note.isAdolescentConfidential && (
                        <span className="badge" data-tone="amber">
                          <Lock size={14} aria-hidden="true" />
                          Confidencial (LOPNNA)
                        </span>
                      )}
                      {isInvalidated && (
                        <span className="badge" data-tone="neutral">
                          Anulada por error
                        </span>
                      )}
                      {note.version > 1 && (
                        <span className="small muted tabular">Editada · v{note.version}</span>
                      )}
                    </div>

                    {linkedEnc && (
                      <button
                        type="button"
                        className="clinical-note-encounter"
                        onClick={() => onJumpToRecord("encounters", linkedEnc.encounterId)}
                      >
                        <span>
                          Atención ·{" "}
                          {linkedEnc.reason || formatClinicalKnownDate(linkedEnc.occurredAt, zone)}
                        </span>
                        <ArrowRight size={14} aria-hidden="true" />
                      </button>
                    )}
                  </header>

                  <div className="clinical-note-body">
                    <p className="clinical-prose">{note.body}</p>
                    {note.correctionReason && (
                      <p className="small muted clinical-note-correction">
                        Motivo de corrección: {note.correctionReason}
                      </p>
                    )}
                  </div>

                  {((writable && !isInvalidated) || isSelected) && (
                    <footer className="clinical-note-footer">
                      {writable && !isInvalidated && (
                        <div className="clinical-note-actions">
                          {onOpenEdit ? (
                            <button
                              type="button"
                              className="btn btn--subtle small-button"
                              onClick={() => onOpenEdit(row)}
                            >
                              <PencilSimple size={14} aria-hidden="true" />
                              Corregir
                            </button>
                          ) : (
                            <Link
                              className="btn btn--subtle small-button"
                              to={`/paciente/${patientId}/clinica/notes/${note.noteId}/editar`}
                              state={{ row }}
                            >
                              <PencilSimple size={14} aria-hidden="true" />
                              Corregir
                            </Link>
                          )}
                          <button
                            type="button"
                            className="btn btn--subtle clinical-note-danger small-button"
                            onClick={() => onRequestInvalidate(row)}
                          >
                            Anular por error
                          </button>
                        </div>
                      )}
                      {isSelected && (
                        <button
                          type="button"
                          className="btn btn--subtle small-button"
                          onClick={() => onSelectId(null)}
                        >
                          Quitar resaltado
                        </button>
                      )}
                    </footer>
                  )}

                  <details
                    className="clinical-note-history"
                    onToggle={(e) => void loadNoteHistory(note.noteId, e.currentTarget.open)}
                  >
                    <summary>Historial en línea</summary>
                    <div className="clinical-version-content">
                      {historyState?.loading && (
                        <p className="small muted" role="status">
                          <CircleNotch size={14} className="spin" aria-hidden="true" /> Consultando
                          historial…
                        </p>
                      )}
                      {historyState?.error && (
                        <p className="small muted" role="alert">
                          {historyState.error}
                        </p>
                      )}
                      {historyState?.items && historyState.items.length === 0 && (
                        <p className="small muted">Sin cambios remotos registrados.</p>
                      )}
                      {historyState?.items && historyState.items.length > 0 && (
                        <ol>
                          {historyState.items.map((entry, idx) => (
                            <li key={idx} className="small">
                              <span className="tabular">
                                Versión {String(entry.version ?? idx + 1)}
                              </span>{" "}
                              · {clinicalRecordVersionStatusLabel(entry.recordStatus)}
                              {entry.correctionReason ? ` · ${String(entry.correctionReason)}` : ""}
                            </li>
                          ))}
                        </ol>
                      )}
                    </div>
                  </details>
                </article>
              </li>
            );
          })}
        </ol>
      )}

      {invalidateModal}
    </section>
  );
}
