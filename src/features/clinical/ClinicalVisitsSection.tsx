import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, CalendarBlank, CircleNotch, Clock, Lock, PencilSimple, Plus } from "@phosphor-icons/react";
import type { ProfessionalProfileView } from "../../shared/api/account";
import type { AppointmentState, EntityRow as AppointmentRow } from "../../shared/api/appointments";
import {
  closeEncounter,
  getRemoteEncounterHistory,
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
import { showToast } from "../../shared/ui/toast";
import { parseEncounterIndications } from "./care-helpers";
import ClinicalNotesSection from "./ClinicalNotesSection";
import EncounterClinicalDetails from "./EncounterClinicalDetails";
import { EncounterClosureModal } from "./EncounterClosureModal";
import { EncounterInvalidateModal } from "./EncounterInvalidateModal";
import {
  clinicalErrorMessage,
  clinicalRecordVersionStatusLabel,
} from "./presentation";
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
  isOwner?: boolean;
  professional?: ProfessionalProfileView | null;
  permissions: ClinicalPermissions;
  encounters: EntityView<EncounterState>[];
  notes: EntityView<NoteState>[];
  measurements: EntityView<MeasurementState>[];
  antecedents: EntityView<AntecedentState>[];
  immunizations: EntityView<ImmunizationState>[];
  appointments: AppointmentRow<AppointmentState>[];
  informantLabels?: Record<string, string>;
  error: string | null;
  selectedId: string | null;
  onSelectId: (id: string | null) => void;
  onJumpToRecord: (section: ChartSectionId, recordId: string) => void;
  onChanged: () => Promise<void>;
  onOpenCreate?: () => void;
  onOpenEdit?: (row: EntityView<EncounterState | NoteState>) => void;
}

interface LinkedChildRecord {
  id: string;
  section: ChartSectionId;
  title: string;
  meta: string;
}

function noteExcerpt(body: string, maxLen = 96): string {
  const collapsed = body.trim().replace(/\s+/g, " ");
  if (!collapsed) return "Nota clínica";
  return collapsed.length > maxLen ? `${collapsed.slice(0, maxLen - 1).trimEnd()}…` : collapsed;
}

function encounterPreview(enc: EncounterState): string {
  const parsed = parseEncounterIndications(enc.indications);
  const raw =
    enc.assessment?.trim() ||
    enc.historyPresentIllness?.trim() ||
    parsed.generalIndications?.trim() ||
    enc.findings?.trim() ||
    "";
  return raw ? noteExcerpt(raw, 110) : "";
}

function encounterKindLabel(kind: EncounterState["encounterKind"]): string | null {
  if (kind === "well_child") return "Control de niño sano";
  if (kind === "morbidity") return "Morbilidad";
  if (kind === "general") return "Medicina general";
  return null;
}

/** T22 · Secciones de atenciones clínicas y notas con detalle, vínculos y anulación segura. */
export default function ClinicalVisitsSection({
  section,
  patientId,
  zone,
  writable,
  isOwner = false,
  professional = null,
  permissions,
  encounters,
  notes,
  measurements,
  antecedents,
  immunizations,
  appointments,
  informantLabels,
  error,
  selectedId,
  onSelectId,
  onJumpToRecord,
  onChanged,
  onOpenCreate,
  onOpenEdit,
}: Props) {
  const isNote = section === "notes";
  const rows = (isNote ? notes : encounters) as EntityView<EncounterState | NoteState>[];

  const [invalidateOpen, setInvalidateOpen] = useState(false);
  const [invalidateTargetRow, setInvalidateTargetRow] =
    useState<EntityView<EncounterState | NoteState> | null>(null);
  const [invalidateReason, setInvalidateReason] = useState("");
  const [invalidateError, setInvalidateError] = useState<string | null>(null);
  const [invalidating, setInvalidating] = useState(false);
  const [closureOpen, setClosureOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const [closureError, setClosureError] = useState<string | null>(null);
  const busyRef = useRef(false);

  const [remoteHistory, setRemoteHistory] = useState<Record<string, unknown>[] | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);

  useEffect(() => {
    setRemoteHistory(null);
    setHistoryLoading(false);
    setHistoryError(null);
    setClosureOpen(false);
    setClosureError(null);
    setInvalidateOpen(false);
    setInvalidateTargetRow(null);
    setInvalidateReason("");
    setInvalidateError(null);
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
    const targetRow = invalidateTargetRow ?? selectedRow;
    const targetState = targetRow ? visibleClinical(targetRow) : null;
    if (!targetRow || !targetState || busyRef.current) return;
    const isClosedTarget =
      !("noteId" in targetState) && targetState.clinicalLockStatus === "closed";
    if (isClosedTarget && !invalidateReason.trim()) {
      setInvalidateError("Escribe el motivo obligatorio para anular una atención cerrada.");
      return;
    }
    const base = baseOfClinical(targetRow);
    if (!base) return;
    busyRef.current = true;
    setInvalidating(true);
    setInvalidateError(null);
    try {
      const reason = invalidateReason.trim() || undefined;
      if ("noteId" in targetState) {
        await invalidateNote(targetState.noteId, base, reason);
      } else {
        await invalidateEncounter(targetState.encounterId, base, reason);
      }
      setInvalidateOpen(false);
      setInvalidateTargetRow(null);
      if (!isNote || selectedId === idOf(targetState)) {
        onSelectId(null);
      }
      await onChanged();
    } catch (err: unknown) {
      setInvalidateError(clinicalErrorMessage(err));
    } finally {
      busyRef.current = false;
      setInvalidating(false);
    }
  }

  async function handleCloseEncounter() {
    if (!selectedRow || isNote || busyRef.current) return;
    const targetState = visibleClinical(selectedRow);
    const base = baseOfClinical(selectedRow);
    if (!targetState || "noteId" in targetState || !base) return;
    busyRef.current = true;
    setClosing(true);
    setClosureError(null);
    try {
      await closeEncounter(targetState.encounterId, base);
      setClosureOpen(false);
      showToast("Consulta cerrada en este equipo", { tone: "success" });
      await onChanged();
    } catch (err: unknown) {
      setClosureError(clinicalErrorMessage(err));
    } finally {
      busyRef.current = false;
      setClosing(false);
    }
  }

  async function loadHistory(open: boolean) {
    if (!open || !selectedId || remoteHistory !== null || historyLoading) return;
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const response = (await getRemoteEncounterHistory(patientId, selectedId)) as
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
          title: noteExcerpt(note.body),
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

  const invalidateTargetState = (invalidateTargetRow ?? selectedRow)
    ? visibleClinical((invalidateTargetRow ?? selectedRow)!)
    : null;
  const invalidateIsClosedEncounter = Boolean(
    invalidateTargetState &&
      !("noteId" in invalidateTargetState) &&
      invalidateTargetState.clinicalLockStatus === "closed",
  );

  const invalidateModal = (
    <EncounterInvalidateModal
      open={invalidateOpen}
      isClosedEncounter={invalidateIsClosedEncounter}
      reason={invalidateReason}
      error={invalidateError}
      busy={invalidating}
      onReasonChange={setInvalidateReason}
      onClose={() => {
        setInvalidateOpen(false);
        setInvalidateTargetRow(null);
      }}
      onConfirm={() => handleInvalidate()}
    />
  );

  if (isNote) {
    return (
      <ClinicalNotesSection
        patientId={patientId}
        zone={zone}
        writable={writable}
        permissions={permissions}
        encounters={encounters}
        noteRows={sortedRows as EntityView<NoteState>[]}
        error={error}
        selectedId={selectedId}
        onSelectId={onSelectId}
        onJumpToRecord={onJumpToRecord}
        onOpenCreate={onOpenCreate}
        onOpenEdit={onOpenEdit}
        onRequestInvalidate={(row) => {
          setInvalidateTargetRow(row);
          setInvalidateReason("");
          setInvalidateError(null);
          setInvalidateOpen(true);
        }}
        invalidateModal={invalidateModal}
      />
    );
  }

  const encounterRows = sortedRows as EntityView<EncounterState>[];
  const selectedEncounterRow = selectedRow as EntityView<EncounterState> | null;
  const selectedEncounterState =
    selectedState && !("noteId" in selectedState) ? selectedState : null;
  const canEditSelectedEncounter = Boolean(
    writable &&
      selectedEncounterState &&
      selectedEncounterState.recordStatus !== "entered-in-error" &&
      selectedEncounterState.clinicalLockStatus !== "closed",
  );
  const canCloseSelectedEncounter = Boolean(
    isOwner && professional?.status === "active" && canEditSelectedEncounter,
  );
  const canInvalidateSelectedEncounter = Boolean(
    writable &&
      selectedEncounterState &&
      selectedEncounterState.recordStatus !== "entered-in-error" &&
      (selectedEncounterState.clinicalLockStatus !== "closed" || isOwner),
  );

  return (
    <section className="chart-section-panel card" aria-labelledby="clinical-section-title">
      <div className="clinical-history-head">
        <h2 id="clinical-section-title" tabIndex={-1}>
          Atenciones
        </h2>
        {selectedEncounterRow ? (
          <button
            type="button"
            className="btn btn--subtle small-button"
            onClick={() => onSelectId(null)}
          >
            Volver a la lista
          </button>
        ) : (
          writable &&
          (onOpenCreate ? (
            <button
              type="button"
              className="btn btn--primary small-button"
              onClick={onOpenCreate}
            >
              <Plus size={14} aria-hidden="true" />
              Registrar atención
            </button>
          ) : (
            <Link
              className="btn btn--primary small-button"
              to={`/paciente/${patientId}/clinica/${section}/nuevo`}
            >
              <Plus size={14} aria-hidden="true" />
              Registrar atención
            </Link>
          ))
        )}
      </div>

      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}

      {selectedEncounterRow && selectedEncounterState ? (
        <article
          id="clinical-detail"
          className="visit-detail"
          aria-labelledby="clinical-detail-title"
        >
          <header className="visit-detail-head">
            <div className="visit-detail-head__top">
              <div className="visit-detail-head__title-group">
                <p className="visit-detail-head__eyebrow">Atención clínica</p>
                <h3 id="clinical-detail-title" tabIndex={-1}>
                  {selectedEncounterState.reason || "Atención clínica"}
                </h3>
              </div>
              <div className="visit-detail-head__badges">
                {encounterKindLabel(selectedEncounterState.encounterKind) && (
                  <span className="badge badge--plain" data-tone="blue">
                    {encounterKindLabel(selectedEncounterState.encounterKind)}
                  </span>
                )}
                {selectedEncounterState.isAdolescentConfidential && (
                  <span className="badge" data-tone="amber">
                    <Lock size={14} aria-hidden="true" />
                    Confidencial (LOPNNA)
                  </span>
                )}
                {selectedEncounterState.clinicalLockStatus === "closed" && (
                  <span className="badge" data-tone="neutral">
                    <Lock size={14} aria-hidden="true" />
                    Cerrada
                  </span>
                )}
                {selectedEncounterState.recordStatus === "entered-in-error" && (
                  <span className="badge" data-tone="neutral">
                    Anulada por error
                  </span>
                )}
                {selectedEncounterState.version > 1 && (
                  <span className="badge badge--plain tabular" data-tone="neutral">
                    v{selectedEncounterState.version}
                  </span>
                )}
              </div>
            </div>

            <div className="visit-detail-meta">
              <span className="visit-meta-pill tabular">
                <Clock size={14} aria-hidden="true" />
                <time dateTime={selectedEncounterState.occurredAt}>
                  {formatClinicalKnownDate(selectedEncounterState.occurredAt, zone)}
                </time>
                {selectedEncounterState.endedAt && (
                  <> — {formatClinicalKnownDate(selectedEncounterState.endedAt, zone)}</>
                )}
              </span>

              <span className="visit-meta-pill">
                Fuente · {SOURCE_TYPE_LABELS[selectedEncounterState.reasonSourceType]}
              </span>

              {linkedAppointment && (
                <span className="visit-meta-pill tabular">
                  <CalendarBlank size={14} aria-hidden="true" />
                  Cita · {linkedAppointment.serviceName} ·{" "}
                  {formatClinicalKnownDate(linkedAppointment.startsAt, zone)}
                </span>
              )}
            </div>
          </header>

          {(() => {
            const parsedIndications = parseEncounterIndications(selectedEncounterState.indications);
            const contextFields = [
              [
                "Informante",
                selectedEncounterState.informantContactId
                  ? informantLabels?.[selectedEncounterState.informantContactId] ?? "Contacto registrado"
                  : null,
              ],
              ["Historia actual", selectedEncounterState.historyPresentIllness],
              ["ICE — Ideas", selectedEncounterState.iceIdeas ?? null],
              ["ICE — Preocupaciones", selectedEncounterState.iceConcerns ?? null],
              ["ICE — Expectativas", selectedEncounterState.iceExpectations ?? null],
              ["¿Por qué acude hoy?", selectedEncounterState.whyNowNote ?? null],
              ["Resumen SOCRATES", selectedEncounterState.socratesSummary ?? null],
            ].filter(([, val]) => Boolean(val && val.trim())) as [string, string][];

            const planFields = [
              ["Hallazgos", selectedEncounterState.findings],
              ["Valoración", selectedEncounterState.assessment],
              ["Indicaciones", parsedIndications.generalIndications || null],
              ["Motivo de corrección", selectedEncounterState.correctionReason],
            ].filter(([, val]) => Boolean(val && val.trim())) as [string, string][];

            const hasContext = contextFields.length > 0;
            const hasPlan = planFields.length > 0 || parsedIndications.medicationInstructions.length > 0;

            return (
              <>
                {hasContext || hasPlan ? (
                  <div
                    className={`visit-soap-grid${hasContext && hasPlan ? "" : " visit-soap-grid--single"}`}
                  >
                    {hasContext && (
                      <section className="visit-soap-card" aria-label="Historia y contexto">
                        <h4 className="visit-soap-card__title">Historia y contexto</h4>
                        <dl className="visit-field-list">
                          {contextFields.map(([label, val]) => (
                            <div key={label} className="visit-field">
                              <dt className="visit-field__label">{label}</dt>
                              <dd className="visit-field__value">{val}</dd>
                            </div>
                          ))}
                        </dl>
                      </section>
                    )}

                    {hasPlan && (
                      <section className="visit-soap-card" aria-label="Evaluación y plan">
                        <h4 className="visit-soap-card__title">Evaluación y plan</h4>
                        {planFields.length > 0 && (
                          <dl className="visit-field-list">
                            {planFields.map(([label, val]) => (
                              <div key={label} className="visit-field">
                                <dt className="visit-field__label">{label}</dt>
                                <dd className="visit-field__value">{val}</dd>
                              </div>
                            ))}
                          </dl>
                        )}
                        {parsedIndications.medicationInstructions.length > 0 && (
                          <div className="visit-meds-subblock">
                            <span className="visit-field__label">Indicaciones de medicación</span>
                            <ul className="medication-instruction-list">
                              {parsedIndications.medicationInstructions.map((entry, idx) => (
                                <li key={idx}>
                                  <div className="medication-instruction-content">
                                    <strong>{entry.name}</strong>
                                    <p className="clinical-prose">{entry.instructions}</p>
                                    {(entry.author || entry.recordedAt) && (
                                      <p className="small muted tabular">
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
                          </div>
                        )}
                      </section>
                    )}
                  </div>
                ) : (
                  <p className="muted">Sin texto clínico registrado.</p>
                )}
              </>
            );
          })()}

          <EncounterClinicalDetails
            patientId={patientId}
            encounterId={selectedEncounterState.encounterId}
            encounter={selectedEncounterState}
            zone={zone}
            canWriteEncounters={writable}
            isOwner={isOwner}
            professional={professional}
            onChanged={onChanged}
          />

          {linkedChildren.length > 0 && (
            <section className="visit-subblock">
              <h4 className="visit-subblock__title">Registros vinculados</h4>
              <ul className="visit-linked-grid">
                {linkedChildren.map((child) => (
                  <li key={`${child.section}-${child.id}`}>
                    <button
                      type="button"
                      className="btn visit-linked-card"
                      onClick={() => onJumpToRecord(child.section, child.id)}
                    >
                      <span className="chart-record-meta">
                        <strong>{child.title}</strong>
                        <span className="small muted tabular">{child.meta}</span>
                      </span>
                      <ArrowRight size={14} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {(canEditSelectedEncounter || canInvalidateSelectedEncounter) && (
            <footer className="visit-detail-actions">
              {canEditSelectedEncounter &&
                (onOpenEdit ? (
                  <button
                    type="button"
                    className="btn small-button"
                    onClick={() => onOpenEdit(selectedEncounterRow)}
                  >
                    <PencilSimple size={14} aria-hidden="true" />
                    Corregir atención
                  </button>
                ) : (
                  <Link
                    className="btn small-button"
                    to={`/paciente/${patientId}/clinica/${section}/${selectedEncounterState.encounterId}/editar`}
                    state={{ row: selectedEncounterRow }}
                  >
                    <PencilSimple size={14} aria-hidden="true" />
                    Corregir atención
                  </Link>
                ))}
              {canCloseSelectedEncounter && (
                <button
                  type="button"
                  className="btn small-button"
                  onClick={() => {
                    setClosureError(null);
                    setClosureOpen(true);
                  }}
                >
                  <Lock size={14} aria-hidden="true" />
                  Cerrar consulta
                </button>
              )}
              {canInvalidateSelectedEncounter && (
                <button
                  type="button"
                  className="btn btn--subtle clinical-note-danger small-button"
                  onClick={() => {
                    setInvalidateTargetRow(selectedEncounterRow);
                    setInvalidateReason("");
                    setInvalidateError(null);
                    setInvalidateOpen(true);
                  }}
                >
                  Anular por error
                </button>
              )}
            </footer>
          )}

          <details
            className="clinical-version-history"
            onToggle={(e) => void loadHistory(e.currentTarget.open)}
          >
            <summary>Historial de versiones en línea</summary>
            <div className="clinical-version-content">
              {historyLoading && (
                <p className="small muted" role="status">
                  <CircleNotch size={14} className="spin" aria-hidden="true" /> Consultando historial…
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
                      {clinicalRecordVersionStatusLabel(entry.recordStatus)}
                      {entry.correctionReason ? ` · ${String(entry.correctionReason)}` : ""}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </details>
        </article>
      ) : encounterRows.length === 0 ? (
        <p className="clinical-empty muted">
          No hay datos clínicos descargados o guardados en esta sección.
        </p>
      ) : (
        <ul className="visit-list">
          {encounterRows.map((row) => {
            const state = visibleClinical(row);
            if (!state) return null;
            const id = state.encounterId;
            const title = state.reason || "Atención clínica";
            const preview = encounterPreview(state);
            const kindText = encounterKindLabel(state.encounterKind);
            return (
              <li key={id}>
                <button type="button" className="btn visit-list-card" onClick={() => onSelectId(id)}>
                  <span className="visit-list-card__main">
                    <span className="visit-list-card__head">
                      <strong className="visit-list-card__title">{title}</strong>
                      <span className="visit-list-card__badges">
                        {kindText && <span className="badge badge--plain" data-tone="blue">{kindText}</span>}
                        {state.isAdolescentConfidential && <span className="badge" data-tone="amber"><Lock size={14} aria-hidden="true" />Confidencial (LOPNNA)</span>}
                        {state.clinicalLockStatus === "closed" && (
                          <span className="badge" data-tone="neutral">
                            <Lock size={14} aria-hidden="true" />
                            Cerrada
                          </span>
                        )}
                        {state.recordStatus === "entered-in-error" && <span className="badge" data-tone="neutral">Anulada por error</span>}
                      </span>
                    </span>
                    {preview && <span className="visit-list-card__preview">{preview}</span>}
                  </span>
                  <span className="visit-list-card__side">
                    <span className="small muted tabular">{formatClinicalKnownDate(state.occurredAt, zone)}</span>
                    <ArrowRight size={14} aria-hidden="true" />
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <EncounterClosureModal
        open={closureOpen}
        busy={closing}
        error={closureError}
        onClose={() => setClosureOpen(false)}
        onConfirm={() => handleCloseEncounter()}
      />

      {invalidateModal}
    </section>
  );
}
