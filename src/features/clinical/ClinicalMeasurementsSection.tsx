import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowRight, CaretLeft, CaretRight, CircleNotch, CloudArrowDown, Plus } from "@phosphor-icons/react";
import Modal from "../../components/primitives/Modal";
import {
  getMeasurementSeries,
  getRemoteMeasurementHistory,
  recordMeasurementsBatch,
  visibleClinical,
  type EncounterState,
  type EntityView,
  type MeasurementState,
} from "../../shared/api/clinical";
import {
  ClinicalMeasurementEditorModal,
  ClinicalMeasurementInvalidateModal,
} from "./ClinicalMeasurementModals";
import ClinicalVitalsBatchFieldset, {
  buildBatchVitalsInputs,
  EMPTY_BATCH_VITALS,
  hasAnyBatchVital,
  type BatchVitalsDraft,
} from "./ClinicalVitalsBatchFieldset";
import { civilToday } from "../appointments/presentation";
import { clinicalErrorMessage } from "./presentation";
import { formatClinicalKnownDate, type ChartSectionId } from "./record-helpers";
import {
  buildMeasurementSeriesPlot,
  filterMeasurementsByKindAndWindow,
  formatMeasurementReading,
  MEASUREMENT_DEFINITIONS,
  MEASUREMENT_WINDOW_LABELS,
  type MeasurementKind,
  type MeasurementWindow,
} from "./visit-helpers";
import Select from "../../components/primitives/Select";

interface Props {
  patientId: string;
  patientName: string;
  identityLine: string;
  zone: string;
  writable: boolean;
  canReadEncounters: boolean;
  encounters: EntityView<EncounterState>[];
  rows: EntityView<MeasurementState>[];
  error: string | null;
  selectedId: string | null;
  onSelectId: (id: string | null) => void;
  onJumpToRecord: (section: ChartSectionId, recordId: string) => void;
  onChanged: () => Promise<void>;
}

const MEASUREMENT_PAGE_SIZE = 8;

/** T24 · Mediciones clínicas con gráfico de evolución, tabla paginada, serie remota y detalle editable. */
export default function ClinicalMeasurementsSection({
  patientId,
  patientName,
  identityLine,
  zone,
  writable,
  canReadEncounters,
  encounters,
  rows,
  error,
  selectedId,
  onSelectId,
  onJumpToRecord,
  onChanged,
}: Props) {
  const [kind, setKind] = useState<MeasurementKind>(() => {
    const firstValid = rows
      .map((r) => visibleClinical(r))
      .find((m): m is MeasurementState => m !== null && m.recordStatus !== "entered-in-error");
    return (firstValid?.kind as MeasurementKind | undefined) ?? "blood_pressure";
  });
  const [windowFilter, setWindowFilter] = useState<MeasurementWindow>("all");
  const [page, setPage] = useState(1);

  const [editorOpen, setEditorOpen] = useState(false);
  const [batchOpen, setBatchOpen] = useState(false);
  const [batchDraft, setBatchDraft] = useState<BatchVitalsDraft>(EMPTY_BATCH_VITALS);
  const [batchSaving, setBatchSaving] = useState(false);
  const [batchError, setBatchError] = useState<string | null>(null);
  const batchBusyRef = useRef(false);
  const [editingRow, setEditingRow] = useState<EntityView<MeasurementState> | null>(null);
  const [invalidateOpen, setInvalidateOpen] = useState(false);

  const [remoteSeries, setRemoteSeries] = useState<MeasurementState[] | null>(null);
  const [remoteLoading, setRemoteLoading] = useState(false);
  const [remoteError, setRemoteError] = useState<string | null>(null);

  const [recordHistory, setRecordHistory] = useState<Record<string, unknown>[] | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);

  const selectedRow =
    rows.find((row) => visibleClinical(row)?.measurementId === selectedId) ?? null;
  const selectedState = selectedRow ? visibleClinical(selectedRow) : null;

  useEffect(() => {
    setBatchOpen(false);
    setBatchError(null);
    setBatchDraft(EMPTY_BATCH_VITALS);
    setEditorOpen(false);
    setInvalidateOpen(false);
  }, [patientId]);

  useEffect(() => {
    setRecordHistory(null);
    setHistoryLoading(false);
    setHistoryError(null);
  }, [selectedId, patientId]);

  useEffect(() => {
    setRemoteSeries(null);
    setRemoteError(null);
  }, [kind, patientId]);

  const todayIso = civilToday(zone);
  const { newestFirst, oldestFirst } = filterMeasurementsByKindAndWindow(
    rows,
    kind,
    windowFilter,
    todayIso,
  );

  const seriesForPlot =
    remoteSeries !== null
      ? [...remoteSeries].sort((a, b) => a.measuredAt.localeCompare(b.measuredAt))
      : oldestFirst;

  const def = MEASUREMENT_DEFINITIONS[kind];
  const isPressure = def.paired;
  const plot = buildMeasurementSeriesPlot(seriesForPlot, isPressure);
  const totalPages = Math.max(1, Math.ceil(newestFirst.length / MEASUREMENT_PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const visibleTableRows = newestFirst.slice(
    (safePage - 1) * MEASUREMENT_PAGE_SIZE,
    safePage * MEASUREMENT_PAGE_SIZE,
  );
  const latestRowState = newestFirst[0] ? visibleClinical(newestFirst[0]) : null;
  const formatTick = new Intl.NumberFormat("es-VE", { maximumFractionDigits: 4 }).format;

  async function loadRemoteSeries() {
    if (remoteLoading) return;
    setRemoteLoading(true);
    setRemoteError(null);
    try {
      const response = (await getMeasurementSeries(patientId, kind, 1, 100)) as
        | { items?: MeasurementState[] }
        | MeasurementState[];
      setRemoteSeries(Array.isArray(response) ? response : response.items ?? []);
    } catch (err: unknown) {
      setRemoteError(clinicalErrorMessage(err));
    } finally {
      setRemoteLoading(false);
    }
  }

  async function loadRecordHistory(open: boolean) {
    if (!open || !selectedId || recordHistory !== null || historyLoading) return;
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const response = (await getRemoteMeasurementHistory(patientId, selectedId)) as
        | { items?: Record<string, unknown>[] }
        | Record<string, unknown>[];
      setRecordHistory(Array.isArray(response) ? response : response.items ?? []);
    } catch (err: unknown) {
      setHistoryError(clinicalErrorMessage(err));
    } finally {
      setHistoryLoading(false);
    }
  }

  async function handleSaveBatch(event: FormEvent) {
    event.preventDefault();
    if (batchBusyRef.current) return;
    setBatchError(null);
    if (!hasAnyBatchVital(batchDraft)) {
      setBatchError("Ingresa al menos un signo vital antes de guardar.");
      return;
    }
    const { inputs, error: validationErr } = buildBatchVitalsInputs({
      draft: batchDraft,
      patientId,
      measuredAtIso: new Date().toISOString(),
    });
    if (validationErr || inputs.length === 0) {
      setBatchError(validationErr ?? "Revisa los valores ingresados.");
      return;
    }
    batchBusyRef.current = true;
    setBatchSaving(true);
    try {
      await recordMeasurementsBatch(inputs);
      setBatchOpen(false);
      setBatchDraft(EMPTY_BATCH_VITALS);
      setKind(inputs[0].kind as MeasurementKind);
      setWindowFilter("all");
      setPage(1);
      await onChanged();
    } catch (err: unknown) {
      setBatchError(clinicalErrorMessage(err));
    } finally {
      batchBusyRef.current = false;
      setBatchSaving(false);
    }
  }

  return (
    <section className="chart-section-panel card" aria-labelledby="clinical-section-title">
      <div className="clinical-history-head">
        <h2 id="clinical-section-title" tabIndex={-1}>
          Mediciones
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
            <div className="group">
              <button
                type="button"
                className="btn small-button"
                onClick={() => {
                  setBatchDraft(EMPTY_BATCH_VITALS);
                  setBatchError(null);
                  setBatchOpen(true);
                }}
              >
                <Plus size={14} aria-hidden="true" />
                Signos vitales en lote
              </button>
              <button
                type="button"
                className="btn btn--primary small-button"
                onClick={() => {
                  setEditingRow(null);
                  setEditorOpen(true);
                }}
              >
                <Plus size={14} aria-hidden="true" />
                Registrar medición
              </button>
            </div>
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
          <div className="clinical-history-head">
            <div className="group">
              <h3 id="clinical-detail-title" tabIndex={-1}>
                {MEASUREMENT_DEFINITIONS[selectedState.kind].label}
              </h3>
              {selectedState.recordStatus === "entered-in-error" && (
                <span className="badge" data-tone="neutral">
                  Anulada por error
                </span>
              )}
            </div>
            {writable && selectedState.recordStatus !== "entered-in-error" && (
              <div className="group">
                <button
                  type="button"
                  className="btn small-button"
                  onClick={() => {
                    setEditingRow(selectedRow);
                    setEditorOpen(true);
                  }}
                >
                  Corregir medición
                </button>
                <button
                  type="button"
                  className="btn btn--danger small-button"
                  onClick={() => setInvalidateOpen(true)}
                >
                  Anular por error
                </button>
              </div>
            )}
          </div>

          <dl className="clinical-entry-fields">
            <div>
              <dt>Toma</dt>
              <dd>{formatClinicalKnownDate(selectedState.measuredAt, zone)}</dd>
            </div>
            <div>
              <dt>{MEASUREMENT_DEFINITIONS[selectedState.kind].label}</dt>
              <dd>
                {formatMeasurementReading(selectedState)}{" "}
                {MEASUREMENT_DEFINITIONS[selectedState.kind].displayUnit}
              </dd>
            </div>
            {selectedState.method && (
              <div>
                <dt>Método</dt>
                <dd>{selectedState.method}</dd>
              </div>
            )}
            {selectedState.bodySite && (
              <div>
                <dt>Sitio anatómico</dt>
                <dd>{selectedState.bodySite}</dd>
              </div>
            )}
            {selectedState.correctionReason && (
              <div>
                <dt>Motivo de corrección</dt>
                <dd>{selectedState.correctionReason}</dd>
              </div>
            )}
          </dl>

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

          <details
            className="clinical-version-history"
            onToggle={(e) => void loadRecordHistory(e.currentTarget.open)}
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
              {recordHistory && recordHistory.length === 0 && (
                <p className="small muted">Sin cambios remotos registrados.</p>
              )}
              {recordHistory && recordHistory.length > 0 && (
                <ol>
                  {recordHistory.map((entry, idx) => (
                    <li key={idx} className="small">
                      Versión {String(entry.version ?? idx + 1)} ·{" "}
                      {String(entry.recordStatus ?? "valid")}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </details>
        </article>
      ) : (
        <div className="measurement-workspace">
          <div className="measurement-controls">
            <label className="field">
              <span>Medición</span>
              <Select
                value={kind}
                onChange={(e) => {
                  setKind(e.target.value as MeasurementKind);
                  setPage(1);
                }}
              >
                {(Object.entries(MEASUREMENT_DEFINITIONS) as [MeasurementKind, typeof def][]).map(
                  ([k, item]) => (
                    <option key={k} value={k}>
                      {item.label}
                    </option>
                  ),
                )}
              </Select>
            </label>

            <label className="field">
              <span>Período</span>
              <Select
                value={windowFilter}
                onChange={(e) => {
                  setWindowFilter(e.target.value as MeasurementWindow);
                  setPage(1);
                }}
              >
                {(Object.entries(MEASUREMENT_WINDOW_LABELS) as [MeasurementWindow, string][]).map(
                  ([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ),
                )}
              </Select>
            </label>

            <button
              type="button"
              className="btn small-button"
              disabled={remoteLoading}
              onClick={() => void loadRemoteSeries()}
            >
              {remoteLoading ? (
                <CircleNotch size={14} className="spin" aria-hidden="true" />
              ) : (
                <CloudArrowDown size={14} aria-hidden="true" />
              )}
              {remoteLoading ? "Cargando…" : "Cargar historial completo"}
            </button>
          </div>

          {remoteSeries !== null && (
            <p className="small muted">
              Historial completo cargado ({remoteSeries.length} tomas).
            </p>
          )}

          {remoteError && (
            <p className="notice" role="alert">
              {remoteError}
            </p>
          )}

          {latestRowState ? (
            <>
              <div className="measurement-latest">
                <div>
                  <span className="small muted">Última toma del período</span>
                  <div>
                    <strong className="tabular">
                      {formatMeasurementReading(latestRowState)}{" "}
                      <span className="small">{def.displayUnit}</span>
                    </strong>
                  </div>
                </div>
                <time className="small muted" dateTime={latestRowState.measuredAt}>
                  {formatClinicalKnownDate(latestRowState.measuredAt, zone)}
                </time>
              </div>

              {plot ? (
                <figure className="measurement-figure">
                  <figcaption className="measurement-caption">
                    <strong>
                      Evolución <small>({def.displayUnit})</small>
                    </strong>
                    {isPressure && (
                      <ul className="measurement-legend">
                        {plot.series.map((s) => (
                          <li key={s.key} className={`measurement-key-${s.key}`}>
                            {s.label}
                          </li>
                        ))}
                      </ul>
                    )}
                  </figcaption>
                  <div className="measurement-plot">
                    <div className="measurement-axis-y" aria-hidden="true">
                      {plot.ticks.map((tick, idx) => (
                        <span key={idx}>{formatTick(tick)}</span>
                      ))}
                    </div>
                    <svg
                      viewBox="0 0 600 172"
                      focusable="false"
                      role="img"
                      aria-label={`Gráfico de evolución de ${def.label}`}
                    >
                      <g className="measurement-grid-lines">
                        {plot.tickYs.map((yVal, idx) => (
                          <path key={idx} d={`M 0 ${yVal} H 600`} />
                        ))}
                      </g>
                      {plot.series.map((s) => (
                        <g key={s.key} className={`measurement-series measurement-series-${s.key}`}>
                          {s.segments.map((seg, segIdx) => {
                            if (seg.length < 2) return null;
                            const d = seg
                              .map((pt, i) => `${i === 0 ? "M" : "L"}${pt.x} ${pt.y}`)
                              .join(" ");
                            return <path key={segIdx} d={d} />;
                          })}
                          {s.points.map((pt, ptIdx) =>
                            s.key === "diastolic" ? (
                              <rect
                                key={ptIdx}
                                x={pt.x - 4}
                                y={pt.y - 4}
                                width={8}
                                height={8}
                              />
                            ) : (
                              <circle key={ptIdx} cx={pt.x} cy={pt.y} r={5} />
                            ),
                          )}
                        </g>
                      ))}
                    </svg>
                    <div className="measurement-axis-x" aria-hidden="true">
                      <span>{formatClinicalKnownDate(plot.firstIso, zone)}</span>
                      <span>{formatClinicalKnownDate(plot.lastIso, zone)}</span>
                    </div>
                  </div>
                </figure>
              ) : (
                <p className="small muted">
                  Hace falta una toma en otra fecha u hora para mostrar la evolución.
                </p>
              )}

              <div
                className="table-scroll"
                tabIndex={0}
                role="region"
                aria-labelledby="measurement-table-caption"
              >
                <table className="measurement-table data-table--cards">
                  <caption id="measurement-table-caption">Historial de mediciones</caption>
                  <thead>
                    <tr>
                      <th scope="col">Fecha y hora</th>
                      {isPressure ? (
                        <>
                          <th scope="col">
                            Sistólica <small>mmHg</small>
                          </th>
                          <th scope="col">
                            Diastólica <small>mmHg</small>
                          </th>
                        </>
                      ) : (
                        <th scope="col">
                          {def.label} <small>{def.displayUnit}</small>
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {visibleTableRows.map((row) => {
                      const st = visibleClinical(row);
                      if (!st) return null;
                      return (
                        <tr key={st.measurementId}>
                          <th scope="row">
                            <button
                              type="button"
                              className="btn btn--subtle small-button"
                              onClick={() => onSelectId(st.measurementId)}
                            >
                              {formatClinicalKnownDate(st.measuredAt, zone)}
                            </button>
                            {row.provisional && (
                              <span className="badge" data-tone="amber">
                                Local
                              </span>
                            )}
                          </th>
                          {isPressure ? (
                            <>
                              <td className="tabular" data-label="Sistólica (mmHg)">
                                {st.systolicValue ?? "—"}
                              </td>
                              <td className="tabular" data-label="Diastólica (mmHg)">
                                {st.diastolicValue ?? "—"}
                              </td>
                            </>
                          ) : (
                            <td className="tabular" data-label={`${def.label} (${def.displayUnit})`}>
                              {st.value ?? "—"}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {isPressure &&
                visibleTableRows.some((r) => {
                  const st = visibleClinical(r);
                  return st && (st.systolicValue === null || st.diastolicValue === null);
                }) && <p className="small muted">— Sin valor registrado</p>}

              {totalPages > 1 && (
                <nav
                  id="measurement-pager"
                  className="directory-pager"
                  aria-label="Páginas de mediciones"
                >
                  <button
                    type="button"
                    className="btn btn--subtle small-button"
                    disabled={safePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    <CaretLeft size={14} aria-hidden="true" />
                    Anterior
                  </button>
                  <span className="small muted">
                    Página {safePage} de {totalPages}
                  </span>
                  <button
                    type="button"
                    className="btn btn--subtle small-button"
                    disabled={safePage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  >
                    Siguiente
                    <CaretRight size={14} aria-hidden="true" />
                  </button>
                </nav>
              )}
            </>
          ) : (
            <p className="clinical-empty muted">
              Sin mediciones registradas para este tipo y período.
            </p>
          )}
        </div>
      )}

      <ClinicalMeasurementEditorModal
        open={editorOpen}
        patientId={patientId}
        patientName={patientName}
        identityLine={identityLine}
        zone={zone}
        defaultKind={kind}
        encounters={encounters}
        canReadEncounters={canReadEncounters}
        editingRow={editingRow}
        onClose={() => setEditorOpen(false)}
        onSaved={async (savedKind, savedId) => {
          setKind(savedKind);
          setWindowFilter("all");
          setPage(1);
          await onChanged();
          if (savedId) onSelectId(savedId);
        }}
      />

      <Modal
        open={batchOpen}
        onClose={() => {
          if (!batchSaving) setBatchOpen(false);
        }}
        title="Signos vitales en lote"
        maxWidth={560}
      >
        <form className="fields" onSubmit={(e) => void handleSaveBatch(e)}>
          <ClinicalVitalsBatchFieldset
            draft={batchDraft}
            disabled={batchSaving}
            onChange={setBatchDraft}
          />
          {batchError && (
            <p className="field-error small" role="alert">
              {batchError}
            </p>
          )}
          <div className="form-actions">
            <button
              type="button"
              className="btn"
              disabled={batchSaving}
              onClick={() => setBatchOpen(false)}
            >
              Cancelar
            </button>
            <button type="submit" className="btn btn--primary" disabled={batchSaving}>
              {batchSaving ? "Guardando…" : "Guardar signos vitales"}
            </button>
          </div>
        </form>
      </Modal>

      <ClinicalMeasurementInvalidateModal
        open={invalidateOpen}
        row={selectedRow}
        onClose={() => setInvalidateOpen(false)}
        onInvalidated={async () => {
          onSelectId(null);
          await onChanged();
        }}
      />
    </section>
  );
}
