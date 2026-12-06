import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, CircleNotch, Plus } from "@phosphor-icons/react";
import Modal from "../../components/primitives/Modal";
import type { AppointmentState, EntityRow as AppointmentRow } from "../../shared/api/appointments";
import {
  getRemoteEncounterHistory,
  getRemoteNoteHistory,
  invalidateEncounter,
  invalidateNote,
  visibleClinical,
  type AntecedentState,
  type ClinicalPermissions,
  type EncounterState,
  type EntityView,
  type ImmunizationState,
  type MeasurementState,
  type NoteState,
} from "../../shared/api/clinical";
import { parseEncounterIndications } from "./care-helpers";
import { clinicalErrorMessage } from "./presentation";
import {
  baseOfClinical,
  canReadChartSection,
  formatClinicalKnownDate,
  SOURCE_TYPE_LABELS,
  type ChartSectionId,
} from "./record-helpers";
import { formatMeasurementReading, MEASUREMENT_DEFINITIONS } from "./visit-helpers";

interface Props {
  section: "encounters" | "notes";
  patientId: string;
  zone: string;
  writable: boolean;
  permissions: ClinicalPermissions;
  encounters: EntityView<EncounterState>[];
  notes: EntityView<NoteState>[];
  measurements: EntityView<MeasurementState>[];
  antecedents: EntityView<AntecedentState>[];
  immunizations: EntityView<ImmunizationState>[];
  appointments: AppointmentRow<AppointmentState>[];
  error: string | null;
  selectedId: string | null;
  onSelectId: (id: string | null) => void;
  onJumpToRecord: (section: ChartSectionId, recordId: string) => void;
  onChanged: () => Promise<void>;
}

interface LinkedChildRecord {
  id: string;
  section: ChartSectionId;
  title: string;
  meta: string;
}

/** T22 · Secciones de atenciones clínicas y notas con detalle, vínculos y anulación segura. */
export default function ClinicalVisitsSection({
  section,
  patientId,
  zone,
  writable,
  permissions,
  encounters,
  notes,
  measurements,
  antecedents,
  immunizations,
  appointments,
  error,
  selectedId,
  onSelectId,
  onJumpToRecord,
  onChanged,
}: Props) {
  const isNote = section === "notes";
  const rows = (isNote ? notes : encounters) as EntityView<EncounterState | NoteState>[];

  const [invalidateOpen, setInvalidateOpen] = useState(false);
  const [invalidateReason, setInvalidateReason] = useState("");
  const [invalidateError, setInvalidateError] = useState<string | null>(null);
  const [invalidating, setInvalidating] = useState(false);
  const busyRef = useRef(false);
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);

  const [remoteHistory, setRemoteHistory] = useState<Record<string, unknown>[] | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);

  useEffect(() => {
    setRemoteHistory(null);
    setHistoryLoading(false);
    setHistoryError(null);
  }, [section, selectedId, patientId]);

  const idOf = (state: EncounterState | NoteState): string =>
    "noteId" in state ? state.noteId : state.encounterId;

  const sortedRows = [...rows].sort((a, b) => {
    const sa = visibleClinical(a);
    const sb = visibleClinical(b);
    const da = sa ? ("occurredAt" in sa ? sa.occurredAt : sa.capturedAtLocal ?? "") : "";
    const db = sb ? ("occurredAt" in sb ? sb.occurredAt : sb.capturedAtLocal ?? "") : "";
    return db.localeCompare(da);
  });

  const selectedRow =
    sortedRows.find((row) => {
      const state = visibleClinical(row);
      return state !== null && idOf(state) === selectedId;
    }) ?? null;
  const selectedState = selectedRow ? visibleClinical(selectedRow) : null;

  async function handleInvalidate() {
    if (!selectedRow || !selectedState || busyRef.current) return;
    const base = baseOfClinical(selectedRow);
    if (!base) return;
    busyRef.current = true;
    setInvalidating(true);
    setInvalidateError(null);
    try {
      const reason = invalidateReason.trim() || undefined;
      if ("noteId" in selectedState) {
        await invalidateNote(selectedState.noteId, base, reason);
      } else {
        await invalidateEncounter(selectedState.encounterId, base, reason);
      }
      setInvalidateOpen(false);
      onSelectId(null);
      await onChanged();
    } catch (err: unknown) {
      setInvalidateError(clinicalErrorMessage(err));
    } finally {
      busyRef.current = false;
      setInvalidating(false);
    }
  }

  async function loadHistory(open: boolean) {
    if (!open || !selectedId || remoteHistory !== null || historyLoading) return;
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const response = (await (isNote
        ? getRemoteNoteHistory(patientId, selectedId)
        : getRemoteEncounterHistory(patientId, selectedId))) as
        | { items?: Record<string, unknown>[] }
        | Record<string, unknown>[];
      setRemoteHistory(Array.isArray(response) ? response : response.items ?? []);
    } catch (err: unknown) {
      setHistoryError(clinicalErrorMessage(err));
    } finally {
      setHistoryLoading(false);
    }
  }

  const linkedAppointment =
    selectedState && !("noteId" in selectedState) && selectedState.appointmentId
      ? appointments
          .map((row) => row.provisional?.state ?? row.accepted?.state ?? null)
          .find((appt) => appt?.appointmentId === selectedState.appointmentId) ?? null
      : null;

  const relatedEncounter =
    selectedState &&
    "noteId" in selectedState &&
    selectedState.encounterId &&
    canReadChartSection(permissions, "encounters")
      ? encounters
          .map((row) => visibleClinical(row))
          .find((enc) => enc?.encounterId === selectedState.encounterId) ?? null
      : null;

  const linkedChildren: LinkedChildRecord[] = [];
  if (selectedState && !("noteId" in selectedState)) {
    const encId = selectedState.encounterId;
    if (canReadChartSection(permissions, "notes")) {
      for (const row of notes) {
        const note = visibleClinical(row);
        if (!note || note.encounterId !== encId || note.recordStatus === "entered-in-error") continue;
        linkedChildren.push({
          id: note.noteId,
          section: "notes",
          title: "Nota clínica",
          meta: note.capturedAtLocal ? formatClinicalKnownDate(note.capturedAtLocal, zone) : "Sin fecha",
        });
      }
    }
    if (canReadChartSection(permissions, "measurements")) {
      for (const row of measurements) {
        const meas = visibleClinical(row);
        if (!meas || meas.encounterId !== encId || meas.recordStatus === "entered-in-error") continue;
        const def = MEASUREMENT_DEFINITIONS[meas.kind];
        linkedChildren.push({
          id: meas.measurementId,
          section: "measurements",
          title: `${def.label} · ${formatMeasurementReading(meas)} ${def.displayUnit}`,
          meta: formatClinicalKnownDate(meas.measuredAt, zone),
        });
      }
    }
    if (canReadChartSection(permissions, "antecedents")) {
      for (const row of antecedents) {
        const ant = visibleClinical(row);
        if (!ant || ant.encounterId !== encId || ant.recordStatus === "entered-in-error") continue;
        linkedChildren.push({
          id: ant.antecedentId,
          section: "antecedents",
          title: ant.content,
          meta: formatClinicalKnownDate(ant.occurrenceDate ?? ant.capturedAtLocal, zone),
        });
      }
    }
    if (canReadChartSection(permissions, "immunizations")) {
      for (const row of immunizations) {
        const imm = visibleClinical(row);
        if (!imm || imm.encounterId !== encId || imm.recordStatus === "entered-in-error") continue;
        linkedChildren.push({
          id: imm.immunizationId,
          section: "immunizations",
          title: imm.vaccineName,
          meta: formatClinicalKnownDate(imm.occurrenceDate, zone),
        });
      }
    }
  }

  return (
    <section className="chart-section-panel card" aria-labelledby="clinical-section-title">
      <div className="clinical-history-head">
        <h2 id="clinical-section-title" tabIndex={-1}>
          {isNote ? "Notas" : "Atenciones"}
        </h2>
        {selectedRow ? (
          <button
            type="button"
            className="btn btn--subtle small-button"
            onClick={() => onSelectId(null)}
          >
            Volver a la lista
          </button>
        ) : (
          writable && (
            <Link
              className="btn btn--primary small-button"
              to={`/paciente/${patientId}/clinica/${section}/nuevo`}
            >
              <Plus size={14} aria-hidden="true" />
              {isNote ? "Nueva nota" : "Registrar atención"}
            </Link>
          )
        )}
      </div>

      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}

      {selectedRow && selectedState ? (
        <article
          id="clinical-detail"
          className="clinical-detail chart-section-detail"
          aria-labelledby="clinical-detail-title"
        >
          <p className="small muted">{isNote ? "Nota clínica" : "Atención clínica"}</p>
          <div className="clinical-history-head">
            <div className="group">
              <h3 id="clinical-detail-title" tabIndex={-1}>
                {"noteId" in selectedState
                  ? "Nota clínica"
                  : selectedState.reason || "Atención clínica"}
              </h3>
              {selectedRow.provisional && (
                <span className="badge" data-tone="amber">
                  Guardado localmente
                </span>
              )}
              {selectedState.recordStatus === "entered-in-error" && (
                <span className="badge" data-tone="neutral">
                  Anulada por error
                </span>
              )}
            </div>
          </div>

          <p className="small muted">
            <time
              dateTime={
                "noteId" in selectedState
                  ? selectedState.capturedAtLocal ?? undefined
                  : selectedState.occurredAt
              }
            >
              {formatClinicalKnownDate(
                "noteId" in selectedState
                  ? selectedState.capturedAtLocal
                  : selectedState.occurredAt,
                zone,
              )}
            </time>
          </p>

          {!("noteId" in selectedState) && selectedState.endedAt && (
            <p className="small muted">
              Fin · {formatClinicalKnownDate(selectedState.endedAt, zone)}
            </p>
          )}

          {linkedAppointment && (
            <p className="small clinical-linked-visit">
              Cita vinculada · {linkedAppointment.serviceName} ·{" "}
              {formatClinicalKnownDate(linkedAppointment.startsAt, zone)}
            </p>
          )}

          {relatedEncounter && (
            <button
              type="button"
              className="btn btn--subtle small-button clinical-context-link"
              onClick={() => onJumpToRecord("encounters", relatedEncounter.encounterId)}
            >
              Ver atención vinculada
              <ArrowRight size={14} aria-hidden="true" />
            </button>
          )}

          {"noteId" in selectedState ? (
            <p className="clinical-prose">{selectedState.body}</p>
          ) : (
            (() => {
              const parsedIndications = parseEncounterIndications(selectedState.indications);
              const fields = [
                ["Motivo", selectedState.reason],
                ["Historia actual", selectedState.historyPresentIllness],
                ["Hallazgos", selectedState.findings],
                ["Valoración", selectedState.assessment],
                ["Indicaciones", parsedIndications.generalIndications || null],
                ["Motivo de corrección", selectedState.correctionReason],
              ].filter(([, val]) => Boolean(val && val.trim())) as [string, string][];

              return (
                <>
                  {fields.length > 0 ? (
                    <dl className="clinical-entry-fields">
                      {fields.map(([label, val]) => (
                        <div key={label}>
                          <dt>{label}</dt>
                          <dd>{val}</dd>
                        </div>
                      ))}
                    </dl>
                  ) : parsedIndications.medicationInstructions.length === 0 ? (
                    <p className="muted">Sin texto clínico registrado.</p>
                  ) : null}

                  {parsedIndications.medicationInstructions.length > 0 && (
                    <section className="medication-details">
                      <h4>Indicaciones de medicación</h4>
                      <ul className="medication-instruction-list">
                        {parsedIndications.medicationInstructions.map((entry, idx) => (
                          <li key={idx}>
                            <div className="medication-instruction-content">
                              <strong>{entry.name}</strong>
                              <p className="clinical-prose">{entry.instructions}</p>
                              {(entry.author || entry.recordedAt) && (
                                <p className="small muted">
                                  {[
                                    entry.author,
                                    entry.recordedAt
                                      ? formatClinicalKnownDate(entry.recordedAt, zone)
                                      : "",
                                  ]
                                    .filter(Boolean)
                                    .join(" · ")}
                                </p>
                              )}
                            </div>
                          </li>
                        ))}
                      </ul>
                    </section>
                  )}
                </>
              );
            })()
          )}

          {!("noteId" in selectedState) && (
            <p className="small muted">
              Fuente del motivo · {SOURCE_TYPE_LABELS[selectedState.reasonSourceType]}
            </p>
          )}

          {linkedChildren.length > 0 && (
            <section className="care-block">
              <h4>Registros vinculados</h4>
              <ul className="chart-record-list">
                {linkedChildren.map((child) => (
                  <li key={`${child.section}-${child.id}`}>
                    <button
                      type="button"
                      className="btn chart-record-button"
                      onClick={() => onJumpToRecord(child.section, child.id)}
                    >
                      <span className="chart-record-meta">
                        <strong>{child.title}</strong>
                        <span className="small muted">{child.meta}</span>
                      </span>
                      <ArrowRight size={14} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div className="clinical-detail-actions">
            {writable && selectedState.recordStatus !== "entered-in-error" && (
              <>
                <Link
                  className="btn small-button"
                  to={`/paciente/${patientId}/clinica/${section}/${idOf(selectedState)}/editar`}
                  state={{ row: selectedRow }}
                >
                  {isNote ? "Corregir nota" : "Corregir atención"}
                </Link>
                <button
                  type="button"
                  className="btn btn--danger small-button"
                  onClick={() => {
                    setInvalidateReason("");
                    setInvalidateError(null);
                    setInvalidateOpen(true);
                  }}
                >
                  Anular por error
                </button>
              </>
            )}
            {selectedState.version > 1 && (
              <span className="small muted">Versión {selectedState.version} vigente</span>
            )}
          </div>

          <details
            className="clinical-version-history"
            onToggle={(e) => void loadHistory(e.currentTarget.open)}
          >
            <summary>Historial de versiones en línea</summary>
            <div className="clinical-version-content">
              {historyLoading && (
                <p className="small muted" role="status">
                  <CircleNotch size={14} aria-hidden="true" /> Consultando historial…
                </p>
              )}
              {historyError && (
                <p className="small muted" role="alert">
                  {historyError}
                </p>
              )}
              {remoteHistory && remoteHistory.length === 0 && (
                <p className="small muted">Sin cambios remotos registrados.</p>
              )}
              {remoteHistory && remoteHistory.length > 0 && (
                <ol>
                  {remoteHistory.map((entry, idx) => (
                    <li key={idx} className="small">
                      Versión {String(entry.version ?? idx + 1)} ·{" "}
                      {String(entry.recordStatus ?? "valid")}
                      {entry.correctionReason ? ` · ${String(entry.correctionReason)}` : ""}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </details>
        </article>
      ) : sortedRows.length === 0 ? (
        <p className="clinical-empty muted">
          No hay datos clínicos descargados o guardados en esta sección.
        </p>
      ) : (
        <ul className="chart-record-list">
          {sortedRows.map((row) => {
            const state = visibleClinical(row);
            if (!state) return null;
            const id = idOf(state);
            const title = "noteId" in state
              ? "Nota clínica"
              : state.reason || "Atención clínica";
            const dateIso = "noteId" in state ? state.capturedAtLocal : state.occurredAt;
            return (
              <li key={id}>
                <button
                  type="button"
                  className="btn chart-record-button"
                  onClick={() => onSelectId(id)}
                >
                  <span className="chart-record-meta">
                    <span className="group">
                      <strong>{title}</strong>
                      {row.provisional && (
                        <span className="badge" data-tone="amber">
                          Guardado localmente
                        </span>
                      )}
                      {state.recordStatus === "entered-in-error" && (
                        <span className="badge" data-tone="neutral">
                          Anulada por error
                        </span>
                      )}
                    </span>
                    <span className="small muted">
                      {formatClinicalKnownDate(dateIso, zone)}
                    </span>
                  </span>
                  <ArrowRight size={14} aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <Modal
        open={invalidateOpen}
        onClose={() => {
          if (!invalidating) setInvalidateOpen(false);
        }}
        title="¿Anular este registro por error?"
        alert
        initialFocusRef={cancelBtnRef}
      >
        <div className="fields">
          <p className="muted">
            El registro quedará marcado como «Anulada por error» y no podrá volver a editarse.
          </p>
          <label className="field">
            <span>
              Motivo de anulación <small>(opcional)</small>
            </span>
            <input
              type="text"
              maxLength={300}
              value={invalidateReason}
              onChange={(e) => setInvalidateReason(e.target.value)}
            />
          </label>
          {invalidateError && (
            <p className="field-error small" role="alert">
              {invalidateError}
            </p>
          )}
          <div className="form-actions">
            <button
              ref={cancelBtnRef}
              type="button"
              className="btn"
              disabled={invalidating}
              onClick={() => setInvalidateOpen(false)}
            >
              Conservar registro
            </button>
            <button
              type="button"
              className="btn btn--danger"
              disabled={invalidating}
              onClick={() => void handleInvalidate()}
            >
              {invalidating ? "Anulando…" : "Anular por error"}
            </button>
          </div>
        </div>
      </Modal>
    </section>
  );
}
