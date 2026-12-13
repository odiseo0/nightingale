import { KeyboardEvent, useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, Plus } from "@phosphor-icons/react";
import {
  getRemoteDentalFindingHistory,
  listDentalTreatments,
  visibleClinical,
  type DentalFindingState,
  type DentalTreatmentState,
  type EncounterState,
  type EntityView,
} from "../../shared/api/clinical";
import {
  DentalFindingEditorModal,
  DentalFindingResolveModal,
  DentalInvalidateModal,
  DentalTreatmentEditorModal,
  type DentalInvalidateTarget,
} from "./ClinicalDentalModals";
import { formatClinicalKnownDate, type ChartSectionId } from "./record-helpers";
import {
  DENTAL_FINDING_KIND_LABELS,
  DENTAL_FINDING_STATUS_LABELS,
  DENTAL_QUADRANTS,
  DENTAL_SURFACE_LABELS,
  DENTAL_TREATMENT_KIND_LABELS,
  DENTAL_TREATMENT_STATUS_LABELS,
  dentitionForTooth,
  isValidToothFdi,
  partitionDentalFindings,
  partitionDentalTreatments,
  pickSpatialNeighbor,
  quadrantTeeth,
  type DentitionMode,
  type SpatialDirection,
} from "./specialty-helpers";

interface Props {
  patientId: string;
  patientName: string;
  zone: string;
  writable: boolean;
  moduleInactive?: boolean;
  canReadEncounters: boolean;
  encounters: EntityView<EncounterState>[];
  rows: EntityView<DentalFindingState>[];
  error: string | null;
  selectedFindingId: string | null;
  onSelectFindingId: (id: string | null) => void;
  onJumpToRecord: (section: ChartSectionId, recordId: string) => void;
  onChanged: () => Promise<void>;
}

/** T33 · Odontograma FDI (permanente y temporal) con navegación espacial por teclado, hallazgos y actuaciones. */
export default function ClinicalDentalSection({
  patientId,
  patientName,
  zone,
  writable,
  moduleInactive = false,
  canReadEncounters,
  encounters,
  rows,
  error,
  selectedFindingId,
  onSelectFindingId,
  onJumpToRecord,
  onChanged,
}: Props) {
  const [dentition, setDentition] = useState<DentitionMode>("permanent");
  const [selectedTooth, setSelectedTooth] = useState<number>(11);
  const [focusedTooth, setFocusedTooth] = useState<number>(11);

  const [treatmentsByFinding, setTreatmentsByFinding] = useState<
    Record<string, EntityView<DentalTreatmentState>[]>
  >({});
  const [historyByFinding, setHistoryByFinding] = useState<
    Record<string, Record<string, unknown>[]>
  >({});

  const [findingModalOpen, setFindingModalOpen] = useState(false);
  const [editingFindingRow, setEditingFindingRow] =
    useState<EntityView<DentalFindingState> | null>(null);
  const [resolvingFindingRow, setResolvingFindingRow] =
    useState<EntityView<DentalFindingState> | null>(null);

  const [treatmentModal, setTreatmentModal] = useState<{
    findingId: string;
    editingRow: EntityView<DentalTreatmentState> | null;
    forcePerform: boolean;
  } | null>(null);
  const [invalidateTarget, setInvalidateTarget] =
    useState<DentalInvalidateTarget | null>(null);

  const gridRef = useRef<HTMLDivElement>(null);

  const { valid: validFindings, invalidated: invalidatedFindings } =
    partitionDentalFindings(rows);

  // Sync dentition & tooth when jumping from clinical history or overview to a specific findingId.
  useEffect(() => {
    if (!selectedFindingId) return;
    const match = rows.find((r) => visibleClinical(r)?.findingId === selectedFindingId);
    const state = match ? visibleClinical(match) : null;
    if (state && isValidToothFdi(state.toothFdi)) {
      const mode = dentitionForTooth(state.toothFdi);
      setDentition(mode);
      setSelectedTooth(state.toothFdi);
      setFocusedTooth(state.toothFdi);
    }
  }, [selectedFindingId, rows]);

  function handleDentitionChange(next: DentitionMode) {
    setDentition(next);
    if (dentitionForTooth(selectedTooth) !== next) {
      const fallbackTooth = next === "permanent" ? 11 : 51;
      setSelectedTooth(fallbackTooth);
      setFocusedTooth(fallbackTooth);
      onSelectFindingId(null);
    }
  }

  const toothValidFindings = validFindings.filter(
    (r) => visibleClinical(r)?.toothFdi === selectedTooth,
  );
  const toothInvalidatedFindings = invalidatedFindings.filter(
    (r) => visibleClinical(r)?.toothFdi === selectedTooth,
  );

  const loadTreatmentsForTooth = useCallback(async () => {
    const findingIds = toothValidFindings
      .map((r) => visibleClinical(r)?.findingId)
      .filter((id): id is string => Boolean(id));
    if (findingIds.length === 0) return;

    const entries = await Promise.all(
      findingIds.map(async (findingId) => {
        const list = (await listDentalTreatments(patientId, findingId).catch(
          () => [],
        )) as EntityView<DentalTreatmentState>[];
        return [findingId, list] as const;
      }),
    );
    setTreatmentsByFinding((prev) => {
      const next = { ...prev };
      for (const [id, list] of entries) next[id] = list;
      return next;
    });
  }, [patientId, toothValidFindings]);

  useEffect(() => {
    void loadTreatmentsForTooth();
  }, [loadTreatmentsForTooth]);

  /** Modern Web Guidance spatial-navigation over live tooth button geometries. */
  function handleGridKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const dir = event.key as SpatialDirection;
    if (
      dir !== "ArrowLeft" &&
      dir !== "ArrowRight" &&
      dir !== "ArrowUp" &&
      dir !== "ArrowDown"
    ) {
      return;
    }
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const container = gridRef.current;
    const active = document.activeElement as HTMLElement | null;
    if (!container || !active || !container.contains(active)) return;
    if (!active.dataset.toothFdi) return;

    const buttons = Array.from(
      container.querySelectorAll<HTMLButtonElement>("button[data-tooth-fdi]"),
    ).filter((btn) => btn.checkVisibility());
    const currentIdx = buttons.indexOf(active as HTMLButtonElement);
    if (currentIdx === -1) return;

    const rects = buttons.map((btn) => {
      const r = btn.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
    });
    const nextIdx = pickSpatialNeighbor(rects[currentIdx], rects, dir);
    if (nextIdx === null) {
      // Preserve native viewport scrolling at grid boundaries.
      return;
    }

    event.preventDefault();
    const target = buttons[nextIdx];
    const nextTooth = Number(target.dataset.toothFdi);
    if (isValidToothFdi(nextTooth)) {
      setFocusedTooth(nextTooth);
    }
    target.focus();
    target.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  const quadrants = DENTAL_QUADRANTS[dentition];
  const affectedTeeth = Array.from(
    new Set(
      validFindings
        .filter((r) => visibleClinical(r)?.findingStatus === "active")
        .map((r) => visibleClinical(r)!.toothFdi),
    ),
  ).sort((a, b) => a - b);

  async function loadFindingHistory(findingId: string) {
    try {
      const res = (await getRemoteDentalFindingHistory(patientId, findingId)) as {
        items?: Record<string, unknown>[];
      };
      setHistoryByFinding((prev) => ({
        ...prev,
        [findingId]: Array.isArray(res?.items) ? res.items : [],
      }));
    } catch {
      setHistoryByFinding((prev) => ({ ...prev, [findingId]: [] }));
    }
  }

  return (
    <section
      className="chart-section-panel card"
      aria-labelledby="clinical-section-title"
    >
      <div className="clinical-history-head">
        <h2 id="clinical-section-title" tabIndex={-1}>
          Odontograma
        </h2>
        <div className="clinical-filter" role="group" aria-label="Dentición">
          <button
            type="button"
            className="btn small-button"
            aria-pressed={dentition === "permanent"}
            onClick={() => handleDentitionChange("permanent")}
          >
            Permanente
          </button>
          <button
            type="button"
            className="btn small-button"
            aria-pressed={dentition === "temporary"}
            onClick={() => handleDentitionChange("temporary")}
          >
            Temporal
          </button>
        </div>
      </div>

      {moduleInactive && (
        <p className="notice" role="status">
          El módulo de Odontología está desactivado en esta cuenta. Los registros históricos se conservan en solo lectura.
        </p>
      )}
      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}

      <div className="chart-dental">
        <div
          ref={gridRef}
          className="chart-dental-grid"
          role="group"
          aria-label="Piezas dentales FDI"
          onKeyDown={handleGridKeyDown}
        >
          {quadrants.map((q) => {
            const teeth = quadrantTeeth(q.quadrant, q.size, q.ascending);
            return (
              <section key={q.quadrant}>
                <h3>{q.label}</h3>
                <ol className="chart-teeth">
                  {teeth.map((code) => {
                    const toothFindings = validFindings.filter(
                      (r) => visibleClinical(r)?.toothFdi === code,
                    );
                    const hasActive = toothFindings.some(
                      (r) => visibleClinical(r)?.findingStatus === "active",
                    );
                    const statusText = hasActive
                      ? "Con hallazgo activo"
                      : toothFindings.length > 0
                        ? "Con historial resuelto"
                        : "Sin hallazgos registrados";
                    const isSelected = code === selectedTooth;
                    const isTabStop = code === focusedTooth;
                    return (
                      <li key={code}>
                        <button
                          type="button"
                          data-tooth-fdi={code}
                          tabIndex={isTabStop ? 0 : -1}
                          className={`btn${hasActive ? " chart-tooth-found" : ""}`}
                          aria-label={`Pieza ${code}. ${statusText}`}
                          aria-pressed={isSelected}
                          onFocus={() => setFocusedTooth(code)}
                          onClick={() => {
                            setSelectedTooth(code);
                            setFocusedTooth(code);
                            onSelectFindingId(null);
                          }}
                        >
                          {code}
                        </button>
                      </li>
                    );
                  })}
                </ol>
              </section>
            );
          })}
        </div>

        <p className="muted">
          Selecciona una pieza FDI (también con las teclas de flecha). El color azul indica un hallazgo activo.
        </p>

        {affectedTeeth.length > 0 && (
          <div className="group" aria-label="Piezas con hallazgos activos">
            <span className="muted">Piezas activas:</span>
            {affectedTeeth.map((code) => (
              <button
                key={code}
                type="button"
                className="btn small-button"
                onClick={() => {
                  setDentition(dentitionForTooth(code));
                  setSelectedTooth(code);
                  setFocusedTooth(code);
                }}
              >
                {code}
              </button>
            ))}
          </div>
        )}

        <section className="care-block" aria-labelledby="clinical-detail-title">
          <div className="clinical-history-head">
            <h3 id="clinical-detail-title" tabIndex={-1}>
              Pieza {selectedTooth}
            </h3>
            {writable && (
              <button
                type="button"
                className="btn btn--primary small-button"
                onClick={() => {
                  setEditingFindingRow(null);
                  setFindingModalOpen(true);
                }}
              >
                <Plus size={14} aria-hidden="true" />
                Registrar hallazgo
              </button>
            )}
          </div>

          {toothValidFindings.length === 0 ? (
            <p className="muted">Sin hallazgos registrados para esta pieza.</p>
          ) : (
            toothValidFindings.map((row) => {
              const finding = visibleClinical(row);
              if (!finding) return null;
              const isActive = finding.findingStatus === "active";
              const { valid: validTreatments, invalidated: invTreatments } =
                partitionDentalTreatments(
                  treatmentsByFinding[finding.findingId] ?? [],
                );
              const linkedEncounter = finding.encounterId
                ? encounters
                    .map((e) => visibleClinical(e))
                    .find((e) => e?.encounterId === finding.encounterId) ?? null
                : null;
              const history = historyByFinding[finding.findingId];

              return (
                <article
                  key={finding.findingId}
                  className="chart-section-detail clinical-detail"
                >
                  <div className="clinical-history-head">
                    <div className="group">
                      <h4>{DENTAL_FINDING_KIND_LABELS[finding.findingKind]}</h4>
                      <span
                        className="badge"
                        data-tone={isActive ? "blue" : "neutral"}
                      >
                        {DENTAL_FINDING_STATUS_LABELS[finding.findingStatus]}
                      </span>
                      {row.provisional && (
                        <span className="badge" data-tone="amber">
                          Guardado localmente
                        </span>
                      )}
                    </div>

                    {writable && (
                      <div className="group">
                        {isActive && (
                          <>
                            <button
                              type="button"
                              className="btn small-button"
                              onClick={() => {
                                setEditingFindingRow(row);
                                setFindingModalOpen(true);
                              }}
                            >
                              Editar hallazgo
                            </button>
                            <button
                              type="button"
                              className="btn small-button"
                              onClick={() => setResolvingFindingRow(row)}
                            >
                              Resolver hallazgo
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          className="btn small-button"
                          onClick={() =>
                            setTreatmentModal({
                              findingId: finding.findingId,
                              editingRow: null,
                              forcePerform: false,
                            })
                          }
                        >
                          Añadir actuación
                        </button>
                        <button
                          type="button"
                          className="btn small-button"
                          onClick={() =>
                            setInvalidateTarget({
                              kind: "finding",
                              row,
                              title: `${DENTAL_FINDING_KIND_LABELS[finding.findingKind]} (pieza ${finding.toothFdi})`,
                            })
                          }
                        >
                          Anular
                        </button>
                      </div>
                    )}
                  </div>

                  <dl className="clinical-entry-fields">
                    <div>
                      <dt>Superficie</dt>
                      <dd>
                        {finding.surface
                          ? DENTAL_SURFACE_LABELS[finding.surface]
                          : "Sin especificar"}
                      </dd>
                    </div>
                    {finding.recordedDate && (
                      <div>
                        <dt>Fecha registrada</dt>
                        <dd>{formatClinicalKnownDate(finding.recordedDate, zone)}</dd>
                      </div>
                    )}
                    {finding.note && (
                      <div>
                        <dt>Nota</dt>
                        <dd>{finding.note}</dd>
                      </div>
                    )}
                    {finding.encounterId && canReadEncounters && (
                      <div>
                        <dt>Consulta vinculada</dt>
                        <dd>
                          <button
                            type="button"
                            className="btn small-button"
                            onClick={() =>
                              onJumpToRecord("encounters", finding.encounterId!)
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

                  {validTreatments.length > 0 && (
                    <section className="care-block">
                      <h4>Actuaciones vinculadas ({validTreatments.length})</h4>
                      <ul className="care-entries">
                        {validTreatments.map((tRow) => {
                          const tr = visibleClinical(tRow);
                          if (!tr) return null;
                          return (
                            <li key={tr.treatmentId}>
                              <div className="od-field">
                                <strong>
                                  {DENTAL_TREATMENT_KIND_LABELS[tr.treatmentKind]}
                                </strong>
                                <span className="muted">
                                  {" "}
                                  · {DENTAL_TREATMENT_STATUS_LABELS[tr.treatmentStatus]}
                                  {tr.performedDate
                                    ? ` · ${formatClinicalKnownDate(tr.performedDate, zone)}`
                                    : ""}
                                </span>
                                {tr.note && <p className="clinical-prose">{tr.note}</p>}
                              </div>
                              {writable && (
                                <div className="care-row-end">
                                  {tr.treatmentStatus === "planned" && (
                                    <button
                                      type="button"
                                      className="btn small-button"
                                      onClick={() =>
                                        setTreatmentModal({
                                          findingId: finding.findingId,
                                          editingRow: tRow,
                                          forcePerform: true,
                                        })
                                      }
                                    >
                                      Registrar realización
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    className="btn small-button"
                                    onClick={() =>
                                      setTreatmentModal({
                                        findingId: finding.findingId,
                                        editingRow: tRow,
                                        forcePerform: false,
                                      })
                                    }
                                  >
                                    Editar
                                  </button>
                                  <button
                                    type="button"
                                    className="btn small-button"
                                    onClick={() =>
                                      setInvalidateTarget({
                                        kind: "treatment",
                                        row: tRow,
                                        title: DENTAL_TREATMENT_KIND_LABELS[tr.treatmentKind],
                                      })
                                    }
                                  >
                                    Anular
                                  </button>
                                </div>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    </section>
                  )}

                  {invTreatments.length > 0 && (
                    <details className="care-disclosure">
                      <summary>Actuaciones anuladas ({invTreatments.length})</summary>
                      <ul className="care-entries">
                        {invTreatments.map((tRow) => {
                          const tr = visibleClinical(tRow);
                          if (!tr) return null;
                          return (
                            <li key={tr.treatmentId}>
                              <span>
                                {DENTAL_TREATMENT_KIND_LABELS[tr.treatmentKind]}
                                {tr.correctionReason ? ` · ${tr.correctionReason}` : ""}
                              </span>
                              <span className="badge" data-tone="neutral">
                                Anulada
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                    </details>
                  )}

                  <details
                    className="clinical-version-history"
                    onToggle={(e) => {
                      if ((e.currentTarget as HTMLDetailsElement).open && !history) {
                        void loadFindingHistory(finding.findingId);
                      }
                    }}
                  >
                    <summary>Historial remoto del hallazgo</summary>
                    {!history ? (
                      <p className="muted">Consultando historial...</p>
                    ) : history.length === 0 ? (
                      <p className="muted">Sin versiones remotas registradas.</p>
                    ) : (
                      <ol>
                        {history.map((entry, idx) => (
                          <li key={idx}>
                            Versión {String(entry.version ?? idx + 1)} ·{" "}
                            {String(entry.findingStatus ?? "")}
                          </li>
                        ))}
                      </ol>
                    )}
                  </details>
                </article>
              );
            })
          )}

          {toothInvalidatedFindings.length > 0 && (
            <details className="care-disclosure">
              <summary>
                Hallazgos anulados en esta pieza ({toothInvalidatedFindings.length})
              </summary>
              <ul className="care-entries">
                {toothInvalidatedFindings.map((row) => {
                  const f = visibleClinical(row);
                  if (!f) return null;
                  return (
                    <li key={f.findingId}>
                      <span>
                        {DENTAL_FINDING_KIND_LABELS[f.findingKind]}
                        {f.correctionReason ? ` · ${f.correctionReason}` : ""}
                      </span>
                      <span className="badge" data-tone="neutral">
                        Anulado
                      </span>
                    </li>
                  );
                })}
              </ul>
            </details>
          )}
        </section>
      </div>

      <DentalFindingEditorModal
        open={findingModalOpen}
        patientId={patientId}
        patientName={patientName}
        zone={zone}
        toothFdi={selectedTooth}
        allFindings={rows}
        encounters={encounters}
        canReadEncounters={canReadEncounters}
        editingRow={editingFindingRow}
        onClose={() => setFindingModalOpen(false)}
        onSaved={async () => {
          await onChanged();
          await loadTreatmentsForTooth();
        }}
      />

      <DentalFindingResolveModal
        row={resolvingFindingRow}
        patientName={patientName}
        onClose={() => setResolvingFindingRow(null)}
        onResolved={async () => {
          await onChanged();
        }}
      />

      {treatmentModal && (
        <DentalTreatmentEditorModal
          open={Boolean(treatmentModal)}
          patientId={patientId}
          patientName={patientName}
          findingId={treatmentModal.findingId}
          toothFdi={selectedTooth}
          editingRow={treatmentModal.editingRow}
          forcePerform={treatmentModal.forcePerform}
          onClose={() => setTreatmentModal(null)}
          onSaved={async () => {
            await loadTreatmentsForTooth();
            await onChanged();
          }}
        />
      )}

      <DentalInvalidateModal
        target={invalidateTarget}
        patientName={patientName}
        onClose={() => setInvalidateTarget(null)}
        onInvalidated={async () => {
          await loadTreatmentsForTooth();
          await onChanged();
        }}
      />
    </section>
  );
}
