import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, CircleNotch, Plus } from "@phosphor-icons/react";
import {
  getReportAttachment,
  listDiagnosticReportResults,
  listReportAttachments,
  visibleClinical,
  type DiagnosticReportState,
  type DiagnosticResultState,
  type EncounterState,
  type EntityView,
  type ReportAttachmentState,
} from "../../shared/api/clinical";
import {
  DiagnosticInvalidateModal,
  DiagnosticReportEditorModal,
  DiagnosticResultEditorModal,
  type DiagnosticInvalidateTarget,
} from "./ClinicalDiagnosticReportModals";
import ClinicalReportAttachmentsPanel from "./ClinicalReportAttachmentsPanel";
import ClinicalReportCorrectionModal from "./ClinicalReportCorrectionModal";
import { clinicalErrorMessage } from "./presentation";
import { formatClinicalKnownDate, type ChartSectionId } from "./record-helpers";
import {
  DENTAL_IMAGING_MODALITY_LABELS,
  formatDiagnosticReference,
  formatDiagnosticResultValue,
  partitionDiagnosticReports,
  partitionDiagnosticResults,
  REPORT_KIND_LABELS,
  REPORT_SOURCE_TYPE_LABELS,
  REPORT_STATUS_LABELS,
} from "./report-helpers";

interface Props {
  patientId: string;
  patientName: string;
  zone: string;
  writable: boolean;
  dentistryModuleActive?: boolean;
  canReadEncounters: boolean;
  encounters: EntityView<EncounterState>[];
  rows: EntityView<DiagnosticReportState>[];
  error: string | null;
  selectedId: string | null;
  onSelectId: (id: string | null, options?: { replace?: boolean }) => void;
  onJumpToRecord: (section: ChartSectionId, recordId: string) => void;
  onChanged: () => Promise<void>;
}

function reportBadgeTone(
  status: DiagnosticReportState["reportStatus"],
): "blue" | "amber" {
  return status === "final" ? "blue" : "amber";
}

/** T28–T30 · Estudios e informes diagnósticos, corrección atómica y adjuntos privados. */
export default function ClinicalDiagnosticReportsSection({
  patientId,
  patientName,
  zone,
  writable,
  dentistryModuleActive = true,
  canReadEncounters,
  encounters,
  rows,
  error,
  selectedId,
  onSelectId,
  onJumpToRecord,
  onChanged,
}: Props) {
  const [results, setResults] = useState<EntityView<DiagnosticResultState>[]>([]);
  const [attachments, setAttachments] = useState<EntityView<ReportAttachmentState>[]>([]);
  const [fallbackAttachment, setFallbackAttachment] =
    useState<EntityView<ReportAttachmentState> | null>(null);
  const [childrenLoading, setChildrenLoading] = useState(false);
  const [childrenError, setChildrenError] = useState<string | null>(null);

  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [editingReportRow, setEditingReportRow] =
    useState<EntityView<DiagnosticReportState> | null>(null);

  const [resultModalOpen, setResultModalOpen] = useState(false);
  const [editingResultRow, setEditingResultRow] =
    useState<EntityView<DiagnosticResultState> | null>(null);

  const [correctionModalOpen, setCorrectionModalOpen] = useState(false);
  const [invalidateTarget, setInvalidateTarget] =
    useState<DiagnosticInvalidateTarget | null>(null);

  const selectedRow =
    rows.find((r) => visibleClinical(r)?.reportId === selectedId) ?? null;
  const selectedReport = selectedRow ? visibleClinical(selectedRow) : null;
  const selectedAttachmentId = selectedReport?.attachmentId ?? null;
  const activePatientIdRef = useRef(patientId);
  activePatientIdRef.current = patientId;
  const childrenGenRef = useRef(0);

  const loadChildren = useCallback(async () => {
    const targetPatient = patientId;
    const gen = ++childrenGenRef.current;
    if (!targetPatient || !selectedId) {
      setResults([]);
      setAttachments([]);
      setFallbackAttachment(null);
      return;
    }
    setChildrenLoading(true);
    setChildrenError(null);
    try {
      const [resRows, attRows, linkedAtt] = await Promise.all([
        listDiagnosticReportResults(targetPatient, selectedId) as Promise<
          EntityView<DiagnosticResultState>[]
        >,
        listReportAttachments(targetPatient, selectedId) as Promise<
          EntityView<ReportAttachmentState>[]
        >,
        selectedAttachmentId
          ? (getReportAttachment(targetPatient, selectedAttachmentId).catch(
              () => null,
            ) as Promise<EntityView<ReportAttachmentState> | null>)
          : Promise.resolve(null),
      ]);
      if (gen !== childrenGenRef.current || activePatientIdRef.current !== targetPatient) return;
      setResults(resRows);
      setAttachments(attRows);
      setFallbackAttachment(linkedAtt);
    } catch (err: unknown) {
      if (gen !== childrenGenRef.current || activePatientIdRef.current !== targetPatient) return;
      setChildrenError(clinicalErrorMessage(err));
    } finally {
      if (gen === childrenGenRef.current && activePatientIdRef.current === targetPatient) {
        setChildrenLoading(false);
      }
    }
  }, [patientId, selectedId, selectedAttachmentId]);

  useEffect(() => {
    void loadChildren();
  }, [loadChildren]);

  const { valid: validReports, invalidated: invalidatedReports } =
    partitionDiagnosticReports(rows);

  useEffect(() => {
    if (selectedId && selectedReport) return;
    const first = validReports[0] ? visibleClinical(validReports[0]) : null;
    if (first) {
      onSelectId(first.reportId, { replace: true });
    }
  }, [selectedId, selectedReport, validReports, onSelectId]);

  const { valid: validResults, invalidated: invalidatedResults } =
    partitionDiagnosticResults(results);

  const reportValid =
    selectedReport !== null && selectedReport.recordStatus !== "entered-in-error";

  const linkedEncounter = selectedReport?.encounterId
    ? encounters
        .map((e) => visibleClinical(e))
        .find((e) => e?.encounterId === selectedReport.encounterId) ?? null
    : null;

  return (
    <section
      className="chart-section-panel card"
      aria-labelledby="clinical-section-title"
    >
      <div className="clinical-history-head">
        <h2 id="clinical-section-title" tabIndex={-1}>
          Estudios e informes
        </h2>
        {writable && (
          <button
            type="button"
            className="btn btn--primary small-button"
            onClick={() => {
              setEditingReportRow(null);
              setReportModalOpen(true);
            }}
          >
            <Plus size={14} aria-hidden="true" />
            Registrar estudio
          </button>
        )}
      </div>

      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}

      {validReports.length === 0 && invalidatedReports.length === 0 ? (
        <p className="clinical-empty muted">
          No hay estudios o informes diagnósticos registrados para este paciente.
        </p>
      ) : (
        <div className="clinical-split">
          <div className="clinical-split-list">
            <ul className="chart-record-list">
              {validReports.map((row) => {
                const state = visibleClinical(row);
                if (!state) return null;
                const active = state.reportId === selectedId;
                const dateLabel = state.issuedDate ?? state.sampleDate;
                return (
                  <li key={state.reportId}>
                    <button
                      type="button"
                      className="btn chart-record-button"
                      aria-current={active ? "true" : undefined}
                      onClick={() => onSelectId(state.reportId)}
                    >
                      <span className="chart-record-meta">
                        <span className="group">
                          <strong>{state.sourceName}</strong>
                          <span
                            className="badge"
                            data-tone={reportBadgeTone(state.reportStatus)}
                          >
                            {REPORT_STATUS_LABELS[state.reportStatus]}
                          </span>
                        </span>
                        <span className="muted">
                          {REPORT_KIND_LABELS[state.reportKind]}
                          {dateLabel
                            ? ` · ${formatClinicalKnownDate(dateLabel, zone)}`
                            : ""}
                        </span>
                      </span>
                      <ArrowRight size={14} aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>

            {invalidatedReports.length > 0 && (
              <details className="care-disclosure">
                <summary>
                  Estudios anulados ({invalidatedReports.length})
                </summary>
                <ul className="chart-record-list">
                  {invalidatedReports.map((row) => {
                    const state = visibleClinical(row);
                    if (!state) return null;
                    const active = state.reportId === selectedId;
                    return (
                      <li key={state.reportId}>
                        <button
                          type="button"
                          className="btn chart-record-button"
                          aria-current={active ? "true" : undefined}
                          onClick={() => onSelectId(state.reportId)}
                        >
                          <span className="chart-record-meta">
                            <span className="group">
                              <strong>{state.sourceName}</strong>
                              <span className="badge" data-tone="neutral">
                                Anulado
                              </span>
                            </span>
                            {state.correctionReason && (
                              <span className="muted">
                                Motivo: {state.correctionReason}
                              </span>
                            )}
                          </span>
                          <ArrowRight size={14} aria-hidden="true" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </details>
            )}
          </div>

          <div className="clinical-split-detail">
            {selectedReport && selectedRow ? (
              <div className="diagnostic-report-detail">
                <div className="clinical-history-head">
                  <div className="care-overview">
                    <h3>{selectedReport.sourceName}</h3>
                    <div className="group">
                      <span
                        className="badge"
                        data-tone={reportBadgeTone(selectedReport.reportStatus)}
                      >
                        {REPORT_STATUS_LABELS[selectedReport.reportStatus]}
                      </span>
                      <span className="badge" data-tone="neutral">
                        {REPORT_KIND_LABELS[selectedReport.reportKind]}
                      </span>
                      {!reportValid && (
                        <span className="badge" data-tone="neutral">
                          Anulado
                        </span>
                      )}
                    </div>
                  </div>

                  {writable && reportValid && (
                    <div className="care-management group">
                      <button
                        type="button"
                        className="btn small-button"
                        onClick={() => {
                          setEditingReportRow(selectedRow);
                          setReportModalOpen(true);
                        }}
                      >
                        Editar metadatos
                      </button>
                      <button
                        type="button"
                        className="btn small-button"
                        onClick={() => {
                          setEditingResultRow(null);
                          setResultModalOpen(true);
                        }}
                      >
                        <Plus size={14} aria-hidden="true" />
                        Añadir resultado
                      </button>
                      <button
                        type="button"
                        className="btn small-button"
                        onClick={() => setCorrectionModalOpen(true)}
                      >
                        Corregir estudio
                      </button>
                      <button
                        type="button"
                        className="btn small-button"
                        onClick={() =>
                          setInvalidateTarget({
                            kind: "report",
                            row: selectedRow,
                            title: selectedReport.sourceName,
                          })
                        }
                      >
                        Anular estudio
                      </button>
                    </div>
                  )}
                </div>

                {selectedRow.provisional && (
                  <p className="notice">
                    Este estudio tiene cambios guardados localmente. Si aplicó una corrección atómica, el conjunto final de resultados se conciliará al sincronizar.
                  </p>
                )}

                {!reportValid && selectedReport.correctionReason && (
                  <p className="notice">
                    Estudio anulado: {selectedReport.correctionReason}
                  </p>
                )}

                <dl className="clinical-entry-fields">
                  <div>
                    <dt>Tipo</dt>
                    <dd>{REPORT_KIND_LABELS[selectedReport.reportKind]}</dd>
                  </div>
                  <div>
                    <dt>Estado</dt>
                    <dd>{REPORT_STATUS_LABELS[selectedReport.reportStatus]}</dd>
                  </div>
                  {selectedReport.imagingModality && (
                    <div>
                      <dt>Modalidad odontológica</dt>
                      <dd>{DENTAL_IMAGING_MODALITY_LABELS[selectedReport.imagingModality]}</dd>
                    </div>
                  )}
                  {selectedReport.teethFdi && selectedReport.teethFdi.length > 0 && (
                    <div>
                      <dt>Piezas FDI</dt>
                      <dd className="tabular-nums">{selectedReport.teethFdi.join(", ")}</dd>
                    </div>
                  )}
                  {selectedReport.sourceType && (
                    <div>
                      <dt>Origen</dt>
                      <dd>{REPORT_SOURCE_TYPE_LABELS[selectedReport.sourceType]}</dd>
                    </div>
                  )}
                  {selectedReport.sampleDate && (
                    <div>
                      <dt>Fecha de toma</dt>
                      <dd>{formatClinicalKnownDate(selectedReport.sampleDate, zone)}</dd>
                    </div>
                  )}
                  {selectedReport.issuedDate && (
                    <div>
                      <dt>Fecha de emisión</dt>
                      <dd>{formatClinicalKnownDate(selectedReport.issuedDate, zone)}</dd>
                    </div>
                  )}
                  {selectedReport.encounterId && canReadEncounters && (
                    <div>
                      <dt>Consulta asociada</dt>
                      <dd>
                        <button
                          type="button"
                          className="btn small-button"
                          onClick={() =>
                            onJumpToRecord("encounters", selectedReport.encounterId!)
                          }
                        >
                          {linkedEncounter
                            ? formatClinicalKnownDate(linkedEncounter.occurredAt, zone)
                            : "Ver consulta"}
                          <ArrowRight size={14} aria-hidden="true" />
                        </button>
                      </dd>
                    </div>
                  )}
                </dl>

                {selectedReport.clinicalSummary && (
                  <div className="care-text">
                    <h4>Resumen clínico</h4>
                    <p>{selectedReport.clinicalSummary}</p>
                  </div>
                )}

                {childrenError && (
                  <p className="notice" role="alert">
                    {childrenError}
                  </p>
                )}

                {childrenLoading ? (
                  <p className="muted">
                    <CircleNotch size={14} className="spin" aria-hidden="true" /> Cargando resultados y adjuntos...
                  </p>
                ) : (
                  <>
                    <section
                      className="diagnostic-results"
                      aria-label="Resultados del estudio"
                    >
                      <div className="clinical-history-head">
                        <h4>Resultados ({validResults.length})</h4>
                      </div>

                      {validResults.length === 0 ? (
                        <p className="muted">
                          No hay resultados registrados en este estudio.
                        </p>
                      ) : (
                        <dl className="diagnostic-result-list">
                          {validResults.map((row) => {
                            const state = visibleClinical(row);
                            if (!state) return null;
                            const refText = formatDiagnosticReference(state);
                            return (
                              <div key={state.resultId}>
                                <div className="diagnostic-result-main">
                                  <dt>
                                    <span className="group">
                                      <span>{state.analyteName}</span>
                                      {row.provisional && (
                                        <span className="badge" data-tone="amber">
                                          Local
                                        </span>
                                      )}
                                    </span>
                                  </dt>
                                  <dd>
                                    <strong>{formatDiagnosticResultValue(state)}</strong>
                                    {refText && (
                                      <p className="muted">Referencia: {refText}</p>
                                    )}
                                  </dd>
                                </div>

                                {writable && reportValid && (
                                  <div className="care-row-end">
                                    <button
                                      type="button"
                                      className="btn small-button"
                                      onClick={() => {
                                        setEditingResultRow(row);
                                        setResultModalOpen(true);
                                      }}
                                    >
                                      Editar
                                    </button>
                                    <button
                                      type="button"
                                      className="btn small-button"
                                      onClick={() =>
                                        setInvalidateTarget({
                                          kind: "result",
                                          row,
                                          title: state.analyteName,
                                        })
                                      }
                                    >
                                      Anular
                                    </button>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </dl>
                      )}

                      {invalidatedResults.length > 0 && (
                        <details className="care-disclosure">
                          <summary>
                            Resultados anulados ({invalidatedResults.length})
                          </summary>
                          <dl className="diagnostic-result-list">
                            {invalidatedResults.map((row) => {
                              const state = visibleClinical(row);
                              if (!state) return null;
                              return (
                                <div key={state.resultId}>
                                  <div className="diagnostic-result-main">
                                    <dt>{state.analyteName}</dt>
                                    <dd>
                                      <span>{formatDiagnosticResultValue(state)}</span>
                                      {state.correctionReason && (
                                        <p className="muted">
                                          Motivo: {state.correctionReason}
                                        </p>
                                      )}
                                    </dd>
                                  </div>
                                  <span className="badge" data-tone="neutral">
                                    Anulado
                                  </span>
                                </div>
                              );
                            })}
                          </dl>
                        </details>
                      )}
                    </section>

                    <ClinicalReportAttachmentsPanel
                      patientId={patientId}
                      reportId={selectedReport.reportId}
                      reportValid={reportValid}
                      writable={writable}
                      rows={attachments}
                      fallbackRow={fallbackAttachment}
                      onInvalidate={(target) => setInvalidateTarget(target)}
                      onChanged={async () => {
                        await loadChildren();
                        await onChanged();
                      }}
                    />
                  </>
                )}
              </div>
            ) : (
              <p className="clinical-empty muted">
                Seleccione un estudio de la lista para ver sus resultados y adjuntos.
              </p>
            )}
          </div>
        </div>
      )}

      <DiagnosticReportEditorModal
        open={reportModalOpen}
        patientId={patientId}
        patientName={patientName}
        zone={zone}
        encounters={encounters}
        canReadEncounters={canReadEncounters}
        dentistryModuleActive={dentistryModuleActive}
        editingRow={editingReportRow}
        onClose={() => setReportModalOpen(false)}
        onSaved={async (newId) => {
          await onChanged();
          if (newId) onSelectId(newId);
          await loadChildren();
        }}
      />

      {selectedReport && (
        <>
          <DiagnosticResultEditorModal
            open={resultModalOpen}
            patientId={patientId}
            reportId={selectedReport.reportId}
            patientName={patientName}
            editingRow={editingResultRow}
            onClose={() => setResultModalOpen(false)}
            onSaved={async () => {
              await loadChildren();
              await onChanged();
            }}
          />

          <ClinicalReportCorrectionModal
            open={correctionModalOpen}
            patientName={patientName}
            reportRow={selectedRow}
            validResultRows={validResults}
            onClose={() => setCorrectionModalOpen(false)}
            onSaved={async () => {
              await onChanged();
              await loadChildren();
            }}
          />
        </>
      )}

      <DiagnosticInvalidateModal
        target={invalidateTarget}
        patientName={patientName}
        onClose={() => setInvalidateTarget(null)}
        onInvalidated={async () => {
          await onChanged();
          await loadChildren();
        }}
      />
    </section>
  );
}
