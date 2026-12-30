import { FormEvent, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, Check, CircleNotch, Plus } from "@phosphor-icons/react";
import Modal from "../../components/primitives/Modal";
import {
  getRemoteDeclaredMedicationHistory,
  reviewDeclaredMedication,
  visibleClinical,
  type DeclaredMedicationState,
  type EncounterState,
  type EntityView,
} from "../../shared/api/clinical";
import type { ClinicalDocumentView } from "../../shared/api/clinical-documents";
import { DOCUMENT_STATUS_META, documentTitleOf } from "./document-helpers";
import {
  MEDICATION_CATEGORY_LABELS,
  MEDICATION_SOURCE_LABELS,
  parseEncounterIndications,
  partitionDeclaredMedications,
} from "./care-helpers";
import {
  DeclaredMedicationEditorModal,
  DeclaredMedicationInvalidateModal,
  DeclaredMedicationReviewModal,
} from "./ClinicalMedicationModals";
import { clinicalErrorMessage } from "./presentation";
import { baseOfClinical, formatClinicalKnownDate, type ChartSectionId } from "./record-helpers";
import Select from "../../components/primitives/Select";

interface Props {
  patientId: string;
  patientName: string;
  identityLine: string;
  birthDate?: string | null;
  zone: string;
  writable: boolean;
  canReadEncounters: boolean;
  canWriteEncounters: boolean;
  canReadDocuments?: boolean;
  rows: EntityView<DeclaredMedicationState>[];
  encounters: EntityView<EncounterState>[];
  clinicalDocuments?: ClinicalDocumentView[];
  error: string | null;
  selectedId: string | null;
  onSelectId: (id: string | null) => void;
  onJumpToRecord: (section: ChartSectionId, recordId: string) => void;
  onChanged: () => Promise<void>;
}

/** T25 & T26 · Medicación declarada (independiente), indicaciones del profesional y récipes emitidos. */
export default function ClinicalMedicationsSection({
  patientId,
  patientName,
  identityLine,
  birthDate,
  zone,
  writable,
  canReadEncounters,
  canWriteEncounters,
  canReadDocuments = false,
  rows,
  encounters,
  clinicalDocuments = [],
  error,
  selectedId,
  onSelectId,
  onJumpToRecord,
  onChanged,
}: Props) {
  const navigate = useNavigate();
  const [viewMode, setViewMode] = useState<"declared" | "professional" | "prescriptions">("declared");
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingRow, setEditingRow] = useState<EntityView<DeclaredMedicationState> | null>(null);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [invalidateOpen, setInvalidateOpen] = useState(false);
  const [inlineBusyId, setInlineBusyId] = useState<string | null>(null);
  const inlineBusyRef = useRef(false);
  const [inlineError, setInlineError] = useState<string | null>(null);

  const [chooseVisitOpen, setChooseVisitOpen] = useState(false);
  const [chosenEncounterId, setChosenEncounterId] = useState("");

  const [remoteHistory, setRemoteHistory] = useState<Record<string, unknown>[] | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);

  useEffect(() => {
    setRemoteHistory(null);
    setHistoryLoading(false);
    setHistoryError(null);
  }, [selectedId, patientId]);

  const selectedRow =
    rows.find((row) => visibleClinical(row)?.medicationId === selectedId) ?? null;
  const selectedState = selectedRow ? visibleClinical(selectedRow) : null;

  const { pending, reviewed } = partitionDeclaredMedications(rows);

  const validEncounters = encounters
    .map((row) => ({ row, state: visibleClinical(row) }))
    .filter(
      (item): item is { row: EntityView<EncounterState>; state: EncounterState } =>
        item.state !== null && item.state.recordStatus !== "entered-in-error",
    )
    .sort((a, b) => b.state.occurredAt.localeCompare(a.state.occurredAt));

  const editableEncounters = validEncounters.filter(
    (item) => item.state.clinicalLockStatus !== "closed",
  );

  const encountersWithInstructions = validEncounters
    .map(({ row, state }) => ({
      row,
      state,
      instructions: parseEncounterIndications(state.indications).medicationInstructions,
    }))
    .filter((item) => item.instructions.length > 0);

  async function loadHistory(open: boolean) {
    if (!open || !selectedId || remoteHistory !== null || historyLoading) return;
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const response = (await getRemoteDeclaredMedicationHistory(patientId, selectedId)) as
        | { items?: Record<string, unknown>[] }
        | Record<string, unknown>[];
      setRemoteHistory(Array.isArray(response) ? response : response.items ?? []);
    } catch (err: unknown) {
      setHistoryError(clinicalErrorMessage(err));
    } finally {
      setHistoryLoading(false);
    }
  }

  function handleChooseVisitSubmit(event: FormEvent) {
    event.preventDefault();
    setChooseVisitOpen(false);
    if (!chosenEncounterId || chosenEncounterId === "new") {
      navigate(`/paciente/${patientId}/clinica/encounters/nuevo`);
      return;
    }
    const target = editableEncounters.find((e) => e.state.encounterId === chosenEncounterId);
    navigate(`/paciente/${patientId}/clinica/encounters/${chosenEncounterId}/editar`, {
      state: target ? { row: target.row } : undefined,
    });
  }

  const emittedPrescriptions = clinicalDocuments
    .filter((doc) => doc.visible.documentType === "prescription" && doc.visible.status === "issued")
    .sort((a, b) =>
      (b.visible.issuedAt ?? b.visible.updatedAt ?? "").localeCompare(
        a.visible.issuedAt ?? a.visible.updatedAt ?? "",
      ),
    );

  async function handleInlineReview(row: EntityView<DeclaredMedicationState>, medicationId: string) {
    if (inlineBusyRef.current || inlineBusyId !== null) return;
    const base = baseOfClinical(row);
    if (!base) return;
    inlineBusyRef.current = true;
    setInlineBusyId(medicationId);
    setInlineError(null);
    try {
      await reviewDeclaredMedication(medicationId, base);
      await onChanged();
    } catch (err: unknown) {
      setInlineError(clinicalErrorMessage(err));
    } finally {
      inlineBusyRef.current = false;
      setInlineBusyId(null);
    }
  }

  function renderDeclaredGroup(heading: string, entries: EntityView<DeclaredMedicationState>[]) {
    if (entries.length === 0) return null;
    return (
      <section className="medication-list-group">
        <h3>{heading}</h3>
        <ul className="chart-record-list">
          {entries.map((row) => {
            const st = visibleClinical(row);
            if (!st) return null;
            const metaParts = [
              st.medicationCategory && st.medicationCategory !== "unknown"
                ? MEDICATION_CATEGORY_LABELS[st.medicationCategory]
                : "",
              `Fuente: ${MEDICATION_SOURCE_LABELS[st.sourceType] ?? "Sin indicar"}`,
              st.endDate ? `Fin informado: ${formatClinicalKnownDate(st.endDate, zone)}` : "",
            ].filter(Boolean);
            const canInlineReview =
              writable &&
              st.recordStatus !== "entered-in-error" &&
              st.reviewStatus !== "reviewed";
            return (
              <li
                key={st.medicationId}
                className={canInlineReview ? "chart-record-row" : undefined}
              >
                <button
                  type="button"
                  className="btn chart-record-button"
                  onClick={() => onSelectId(st.medicationId)}
                >
                  <span className="chart-record-meta">
                    <span className="group">
                      <strong>{st.medicationName}</strong>
                    </span>
                    <span className="small muted">{metaParts.join(" · ")}</span>
                  </span>
                  <ArrowRight size={14} aria-hidden="true" />
                </button>
                {canInlineReview && (
                  <button
                    type="button"
                    className="btn btn--subtle small-button chart-record-row-action"
                    aria-label={`Marcar ${st.medicationName} como revisada`}
                    disabled={inlineBusyId !== null}
                    onClick={() => void handleInlineReview(row, st.medicationId)}
                  >
                    <Check size={14} aria-hidden="true" />
                    {inlineBusyId === st.medicationId ? "Revisando…" : "Revisar"}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    );
  }

  return (
    <section className="chart-section-panel card" aria-labelledby="clinical-section-title">
      <div className="clinical-history-head">
        <h2 id="clinical-section-title" tabIndex={-1}>
          Medicación
        </h2>
        {viewMode === "prescriptions" ? null : viewMode === "professional" ? (
          canWriteEncounters && (
            <button
              type="button"
              className="btn btn--primary small-button"
              onClick={() => {
                setChosenEncounterId(editableEncounters.length > 0 ? editableEncounters[0].state.encounterId : "new");
                setChooseVisitOpen(true);
              }}
            >
              <Plus size={14} aria-hidden="true" />
              Añadir indicación
            </button>
          )
        ) : selectedRow ? (
          <button
            type="button"
            className="btn btn--subtle small-button"
            onClick={() => onSelectId(null)}
          >
            Volver a la lista
          </button>
        ) : (
          writable && (
            <button
              type="button"
              className="btn btn--primary small-button"
              onClick={() => {
                setEditingRow(null);
                setEditorOpen(true);
              }}
            >
              <Plus size={14} aria-hidden="true" />
              Añadir medicamento
            </button>
          )
        )}
      </div>

      <div className="clinical-filter" role="group" aria-label="Tipo de medicación registrada">
        <button
          type="button"
          className="btn btn--subtle small-button"
          aria-pressed={viewMode === "declared"}
          onClick={() => setViewMode("declared")}
        >
          Medicación declarada
        </button>
        {canReadEncounters && (
          <button
            type="button"
            className="btn btn--subtle small-button"
            aria-pressed={viewMode === "professional"}
            onClick={() => setViewMode("professional")}
          >
            Indicaciones del profesional
          </button>
        )}
        {canReadDocuments && (
          <button
            type="button"
            className="btn btn--subtle small-button"
            aria-pressed={viewMode === "prescriptions"}
            onClick={() => setViewMode("prescriptions")}
          >
            Récipes emitidos ({emittedPrescriptions.length})
          </button>
        )}
      </div>

      {(error || inlineError) && (
        <p className="notice" role="alert">
          {error ?? inlineError}
        </p>
      )}

      {viewMode === "prescriptions" ? (
        emittedPrescriptions.length === 0 ? (
          <p className="clinical-empty muted">
            No hay récipes emitidos registrados para este paciente.
          </p>
        ) : (
          <ul className="chart-record-list">
            {emittedPrescriptions.map((doc) => {
              const state = doc.visible;
              const statusMeta = DOCUMENT_STATUS_META[state.status];
              const medsSummary = state.prescriptionItems
                .map((item) => item.medicationName)
                .filter(Boolean)
                .join(", ");
              return (
                <li key={doc.documentId}>
                  <button
                    type="button"
                    className="btn chart-record-button"
                    onClick={() => onJumpToRecord("clinicalDocuments", doc.documentId)}
                  >
                    <span className="chart-record-meta">
                      <span className="group">
                        <strong className="tabular">{documentTitleOf(state)}</strong>
                        <span className="badge" data-tone={statusMeta.tone}>
                          {statusMeta.label}
                        </span>
                      </span>
                      <span className="small muted">
                        {[
                          state.issuedAt ? formatClinicalKnownDate(state.issuedAt, zone) : "",
                          medsSummary || `${state.prescriptionItems.length} ítem(s)`,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </span>
                    <ArrowRight size={14} aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
        )
      ) : viewMode === "professional" ? (
        encountersWithInstructions.length === 0 ? (
          <p className="clinical-empty muted">
            Aún no hay indicaciones de medicación registradas en las atenciones.
          </p>
        ) : (
          <div className="medication-instruction-history">
            {encountersWithInstructions.map(({ state, instructions }) => (
              <section key={state.encounterId} className="medication-details">
                <div className="clinical-history-head">
                  <div>
                    <h3>{state.reason || "Atención clínica"}</h3>
                    <time className="small muted" dateTime={state.occurredAt}>
                      {formatClinicalKnownDate(state.occurredAt, zone)}
                    </time>
                  </div>
                  <button
                    type="button"
                    className="btn btn--subtle small-button"
                    onClick={() => onJumpToRecord("encounters", state.encounterId)}
                  >
                    Ver atención
                    <ArrowRight size={14} aria-hidden="true" />
                  </button>
                </div>
                <ul className="medication-instruction-list">
                  {instructions.map((entry, idx) => (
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
            ))}
          </div>
        )
      ) : selectedRow && selectedState ? (
        <article
          id="clinical-detail"
          className="clinical-detail chart-section-detail"
          aria-labelledby="clinical-detail-title"
        >
          <div className="clinical-history-head">
            <div className="group">
              <h3 id="clinical-detail-title" tabIndex={-1}>
                {selectedState.medicationName}
              </h3>
            </div>
            <span
              className="badge"
              data-tone={selectedState.reviewStatus === "reviewed" ? "neutral" : "amber"}
            >
              {selectedState.reviewStatus === "reviewed"
                ? "Revisado"
                : "Pendiente de revisión"}
            </span>
          </div>

          <dl className="clinical-entry-fields">
            {selectedState.medicationCategory && (
              <div>
                <dt>Categoría</dt>
                <dd>{MEDICATION_CATEGORY_LABELS[selectedState.medicationCategory]}</dd>
              </div>
            )}
            <div>
              <dt>Fuente de la información</dt>
              <dd>{MEDICATION_SOURCE_LABELS[selectedState.sourceType] ?? "Sin indicar"}</dd>
            </div>
            <div>
              <dt>Inicio conocido</dt>
              <dd>
                {selectedState.startDate
                  ? formatClinicalKnownDate(selectedState.startDate, zone)
                  : "Sin indicar"}
              </dd>
            </div>
            <div>
              <dt>Fin conocido</dt>
              <dd>
                {selectedState.endDate
                  ? formatClinicalKnownDate(selectedState.endDate, zone)
                  : "Sin indicar"}
              </dd>
            </div>
            {selectedState.capturedAtLocal && (
              <div>
                <dt>Fecha de registro</dt>
                <dd>{formatClinicalKnownDate(selectedState.capturedAtLocal, zone)}</dd>
              </div>
            )}
          </dl>

          {(selectedState.doseDescription ||
            selectedState.frequencyDescription ||
            selectedState.routeDescription ||
            selectedState.prescriberName) && (
            <section className="medication-details" aria-labelledby="medication-declared-title">
              <h4 id="medication-declared-title">Datos informados</h4>
              <dl className="clinical-entry-fields">
                {selectedState.doseDescription && (
                  <div>
                    <dt>Dosis declarada</dt>
                    <dd>{selectedState.doseDescription}</dd>
                  </div>
                )}
                {selectedState.frequencyDescription && (
                  <div>
                    <dt>Frecuencia declarada</dt>
                    <dd>{selectedState.frequencyDescription}</dd>
                  </div>
                )}
                {selectedState.routeDescription && (
                  <div>
                    <dt>Vía declarada</dt>
                    <dd>{selectedState.routeDescription}</dd>
                  </div>
                )}
                {selectedState.prescriberName && (
                  <div>
                    <dt>Prescriptor informado</dt>
                    <dd>{selectedState.prescriberName}</dd>
                  </div>
                )}
              </dl>
            </section>
          )}

          {selectedState.encounterId && canReadEncounters && (
            <button
              type="button"
              className="btn btn--subtle small-button clinical-context-link"
              onClick={() => onJumpToRecord("encounters", selectedState.encounterId!)}
            >
              Ver atención vinculada
              <ArrowRight size={14} aria-hidden="true" />
            </button>
          )}

          {selectedState.reviewStatus === "reviewed" && selectedState.reviewedAt && (
            <section className="medication-details" aria-labelledby="medication-review-title">
              <h4 id="medication-review-title">Revisión registrada</h4>
              <p className="small muted">
                {formatClinicalKnownDate(selectedState.reviewedAt, zone)}
              </p>
            </section>
          )}

          {writable && selectedState.recordStatus !== "entered-in-error" && (
            <div className="clinical-detail-actions">
              <button
                type="button"
                className="btn small-button"
                onClick={() => {
                  setEditingRow(selectedRow);
                  setEditorOpen(true);
                }}
              >
                Editar registro
              </button>
              {selectedState.reviewStatus !== "reviewed" && (
                <button
                  type="button"
                  className="btn btn--primary small-button"
                  onClick={() => setReviewOpen(true)}
                >
                  Marcar como revisado
                </button>
              )}
              <button
                type="button"
                className="btn btn--danger small-button"
                onClick={() => setInvalidateOpen(true)}
              >
                Anular por error
              </button>
            </div>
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
                      {String(entry.reviewStatus ?? "")} ·{" "}
                      {String(entry.recordStatus ?? "valid")}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </details>
        </article>
      ) : pending.length === 0 && reviewed.length === 0 ? (
        <p className="clinical-empty muted">
          Aún no se ha registrado medicación declarada.
        </p>
      ) : (
        <>
          {renderDeclaredGroup("Pendiente de revisión", pending)}
          {renderDeclaredGroup("Revisada", reviewed)}
        </>
      )}

      <DeclaredMedicationEditorModal
        open={editorOpen}
        patientId={patientId}
        patientName={patientName}
        identityLine={identityLine}
        birthDate={birthDate}
        zone={zone}
        encounters={encounters}
        canReadEncounters={canReadEncounters}
        editingRow={editingRow}
        onClose={() => setEditorOpen(false)}
        onSaved={async (savedId) => {
          await onChanged();
          if (savedId) onSelectId(savedId);
        }}
      />

      <DeclaredMedicationReviewModal
        open={reviewOpen}
        row={selectedRow}
        onClose={() => setReviewOpen(false)}
        onReviewed={onChanged}
      />

      <DeclaredMedicationInvalidateModal
        open={invalidateOpen}
        row={selectedRow}
        onClose={() => setInvalidateOpen(false)}
        onInvalidated={async () => {
          onSelectId(null);
          await onChanged();
        }}
      />

      <Modal
        open={chooseVisitOpen}
        onClose={() => setChooseVisitOpen(false)}
        title="Vincular indicación a una atención"
      >
        <form className="fields" onSubmit={handleChooseVisitSubmit}>
          <p>
            <strong>{patientName}</strong>
          </p>
          <label className="field">
            <span>Atención</span>
            <Select
              value={chosenEncounterId}
              onChange={(e) => setChosenEncounterId(e.target.value)}
              required
            >
              {editableEncounters.map(({ state }) => (
                <option key={state.encounterId} value={state.encounterId}>
                  {formatClinicalKnownDate(state.occurredAt, zone)} ·{" "}
                  {state.reason || "Atención clínica"}
                </option>
              ))}
              <option value="new">Registrar una nueva atención</option>
            </Select>
          </label>
          {editableEncounters.length > 0 && (
            <p className="small muted">
              Si eliges una atención guardada, el cambio quedará en su historial de versiones.
            </p>
          )}
          <div className="form-actions">
            <button
              type="button"
              className="btn"
              onClick={() => setChooseVisitOpen(false)}
            >
              Cancelar
            </button>
            <button type="submit" className="btn btn--primary">
              Continuar
            </button>
          </div>
        </form>
      </Modal>
    </section>
  );
}
