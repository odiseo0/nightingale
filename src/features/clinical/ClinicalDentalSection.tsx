import { KeyboardEvent, useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, Plus } from "@phosphor-icons/react";
import type { AppointmentState, EntityRow as AppointmentRow } from "../../shared/api/appointments";
import {
  getRemoteDentalFindingHistory,
  listDentalTreatments,
  listPediatricDentalPreventive,
  visibleClinical,
  type DentalFindingState,
  type DentalTreatmentState,
  type EncounterState,
  type EntityView,
  type OdontogramLayer,
} from "../../shared/api/clinical";
import {
  DentalFindingEditorModal,
  DentalFindingResolveModal,
  DentalInvalidateModal,
  DentalTreatmentEditorModal,
  type DentalInvalidateTarget,
} from "./ClinicalDentalModals";
import ClinicalDentalSystemicBanner from "./ClinicalDentalSystemicBanner";
import ClinicalPediatricDentistryPanel from "./ClinicalPediatricDentistryPanel";
import ClinicalPeriodontogramPanel from "./ClinicalPeriodontogramPanel";
import {
  ClinicalDentalLabPanel,
  ClinicalDentalSessionsPanel,
} from "./ClinicalDentalSessionsAndLabPanel";
import { formatClinicalKnownDate, type ChartSectionId } from "./record-helpers";
import {
  DENTAL_FINDING_KIND_LABELS,
  DENTAL_FINDING_STATUS_LABELS,
  DENTAL_QUADRANTS,
  DENTAL_SURFACE_LABELS,
  DENTAL_TREATMENT_KIND_LABELS,
  DENTAL_TREATMENT_STATUS_LABELS,
  ODONTOGRAM_LAYER_BADGE_CODES,
  ODONTOGRAM_LAYER_LABELS,
  dentitionForTooth,
  effectiveOdontogramLayer,
  isPreexistingFinding,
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
  patientBirthDate?: string | null;
  pediatricDentistryActive?: boolean;
  zone: string;
  writable: boolean;
  moduleInactive?: boolean;
  canReadEncounters: boolean;
  appointments?: AppointmentRow<AppointmentState>[];
  encounters: EntityView<EncounterState>[];
  rows: EntityView<DentalFindingState>[];
  error: string | null;
  selectedFindingId: string | null;
  onSelectFindingId: (id: string | null) => void;
  onJumpToRecord: (section: ChartSectionId, recordId: string) => void;
  onChanged: () => Promise<void>;
}

function isPediatricPatient(birthDate: string | null | undefined): boolean {
  if (!birthDate) return false;
  const parsed = new Date(`${birthDate.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return false;
  const today = new Date();
  let age = today.getFullYear() - parsed.getFullYear();
  const m = today.getMonth() - parsed.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < parsed.getDate())) age -= 1;
  return age >= 0 && age < 18;
}

/** T33 · Odontograma FDI (permanente y temporal) con navegación espacial por teclado, hallazgos y actuaciones. */
export default function ClinicalDentalSection({
  patientId,
  patientName,
  patientBirthDate = null,
  pediatricDentistryActive = false,
  zone,
  writable,
  moduleInactive = false,
  canReadEncounters,
  appointments = [],
  encounters,
  rows,
  error,
  selectedFindingId,
  onSelectFindingId,
  onJumpToRecord,
  onChanged,
}: Props) {
  const [activeTab, setActiveTab] = useState<
    "odontogram" | "periodontogram" | "sessions" | "lab" | "pediatric_dentistry"
  >("odontogram");
  const [dentition, setDentition] = useState<DentitionMode>("permanent");
  const [layerFilter, setLayerFilter] = useState<"all" | OdontogramLayer>("all");
  const [selectedTooth, setSelectedTooth] = useState<number>(11);
  const [focusedTooth, setFocusedTooth] = useState<number>(11);
  const [hasHistoricalPreventive, setHasHistoricalPreventive] = useState(false);
  const tabOdontogramRef = useRef<HTMLButtonElement>(null);
  const tabPerioRef = useRef<HTMLButtonElement>(null);
  const tabSessionsRef = useRef<HTMLButtonElement>(null);
  const tabLabRef = useRef<HTMLButtonElement>(null);
  const tabPediatricRef = useRef<HTMLButtonElement>(null);
  const activePatientIdRef = useRef(patientId);
  activePatientIdRef.current = patientId;
  const userTouchedDentitionRef = useRef(false);
  const showPediatricDentistryTab = pediatricDentistryActive || hasHistoricalPreventive;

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

  // Detect historical pediatric dental preventive records so read-only history stays visible (`D31`/`D42`).
  useEffect(() => {
    let cancelled = false;
    void listPediatricDentalPreventive(patientId)
      .then((list) => {
        if (!cancelled) {
          setHasHistoricalPreventive(Array.isArray(list) && list.length > 0);
        }
      })
      .catch(() => {
        if (!cancelled) setHasHistoricalPreventive(false);
      });
    return () => {
      cancelled = true;
    };
  }, [patientId, rows.length]);

  useEffect(() => {
    if (!showPediatricDentistryTab && activeTab === "pediatric_dentistry") {
      setActiveTab("odontogram");
    }
  }, [showPediatricDentistryTab, activeTab]);

  // Reset patient-scoped state and pick default dentition when switching patients.
  useEffect(() => {
    userTouchedDentitionRef.current = false;
    setHasHistoricalPreventive(false);
    setLayerFilter("all");
    setTreatmentsByFinding({});
    setHistoryByFinding({});
    setFindingModalOpen(false);
    setEditingFindingRow(null);
    setResolvingFindingRow(null);
    setTreatmentModal(null);
    setInvalidateTarget(null);
    if (!selectedFindingId) {
      if (pediatricDentistryActive && isPediatricPatient(patientBirthDate)) {
        setDentition("mixed");
        setSelectedTooth(51);
        setFocusedTooth(51);
      } else {
        setDentition("permanent");
        setSelectedTooth(11);
        setFocusedTooth(11);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patientId]);

  useEffect(() => {
    if (selectedFindingId || userTouchedDentitionRef.current) return;
    if (pediatricDentistryActive && isPediatricPatient(patientBirthDate)) {
      setDentition("mixed");
      setSelectedTooth(51);
      setFocusedTooth(51);
    } else {
      setDentition("permanent");
      setSelectedTooth(11);
      setFocusedTooth(11);
    }
  }, [pediatricDentistryActive, patientBirthDate, selectedFindingId]);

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
    userTouchedDentitionRef.current = true;
    setDentition(next);
    if (next !== "mixed" && dentitionForTooth(selectedTooth) !== next) {
      const fallbackTooth = next === "permanent" ? 11 : 51;
      setSelectedTooth(fallbackTooth);
      setFocusedTooth(fallbackTooth);
      onSelectFindingId(null);
    }
  }

  function handleTabListKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (
      event.key !== "ArrowLeft" &&
      event.key !== "ArrowRight" &&
      event.key !== "Home" &&
      event.key !== "End"
    ) {
      return;
    }
    event.preventDefault();
    const order: Array<
      "odontogram" | "periodontogram" | "sessions" | "lab" | "pediatric_dentistry"
    > = showPediatricDentistryTab
      ? ["odontogram", "periodontogram", "sessions", "lab", "pediatric_dentistry"]
      : ["odontogram", "periodontogram", "sessions", "lab"];
    const refs = {
      odontogram: tabOdontogramRef,
      periodontogram: tabPerioRef,
      sessions: tabSessionsRef,
      lab: tabLabRef,
      pediatric_dentistry: tabPediatricRef,
    };
    const idx = order.indexOf(activeTab);
    const safeIdx = idx >= 0 ? idx : 0;
    const nextTab =
      event.key === "Home"
        ? order[0]
        : event.key === "End"
          ? order[order.length - 1]
          : event.key === "ArrowRight"
            ? order[(safeIdx + 1) % order.length]
            : order[(safeIdx - 1 + order.length) % order.length];
    setActiveTab(nextTab);
    refs[nextTab].current?.focus();
    refs[nextTab].current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  const filteredValidFindings =
    layerFilter === "all"
      ? validFindings
      : validFindings.filter((r) => {
          const f = visibleClinical(r);
          return f ? effectiveOdontogramLayer(f) === layerFilter : false;
        });

  const toothValidFindings = filteredValidFindings.filter(
    (r) => visibleClinical(r)?.toothFdi === selectedTooth,
  );
  const toothInvalidatedFindings = invalidatedFindings.filter(
    (r) => visibleClinical(r)?.toothFdi === selectedTooth,
  );

  const toothFindingIds = toothValidFindings
    .map((r) => visibleClinical(r)?.findingId)
    .filter((id): id is string => Boolean(id));
  const toothFindingIdsKey = toothFindingIds.join("|");

  const loadTreatmentsForTooth = useCallback(async () => {
    const targetPatient = patientId;
    const ids = toothFindingIdsKey ? toothFindingIdsKey.split("|") : [];
    if (ids.length === 0) return;

    const entries = await Promise.all(
      ids.map(async (findingId) => {
        const list = (await listDentalTreatments(targetPatient, findingId).catch(
          () => [],
        )) as EntityView<DentalTreatmentState>[];
        return [findingId, list] as const;
      }),
    );
    if (activePatientIdRef.current !== targetPatient) return;
    setTreatmentsByFinding((prev) => {
      const next = { ...prev };
      for (const [id, list] of entries) next[id] = list;
      return next;
    });
  }, [patientId, toothFindingIdsKey]);

  useEffect(() => {
    let cancelled = false;
    const targetPatient = patientId;
    const ids = toothFindingIdsKey ? toothFindingIdsKey.split("|") : [];
    if (ids.length === 0) return () => { cancelled = true; };

    void Promise.all(
      ids.map(async (findingId) => {
        const list = (await listDentalTreatments(targetPatient, findingId).catch(
          () => [],
        )) as EntityView<DentalTreatmentState>[];
        return [findingId, list] as const;
      }),
    ).then((entries) => {
      if (cancelled || activePatientIdRef.current !== targetPatient) return;
      setTreatmentsByFinding((prev) => {
        const next = { ...prev };
        for (const [id, list] of entries) next[id] = list;
        return next;
      });
    });

    return () => {
      cancelled = true;
    };
  }, [patientId, toothFindingIdsKey]);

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
    const targetPatient = patientId;
    try {
      const res = (await getRemoteDentalFindingHistory(targetPatient, findingId)) as {
        items?: Record<string, unknown>[];
      };
      if (activePatientIdRef.current !== targetPatient) return;
      setHistoryByFinding((prev) => ({
        ...prev,
        [findingId]: Array.isArray(res?.items) ? res.items : [],
      }));
    } catch {
      if (activePatientIdRef.current !== targetPatient) return;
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
          Odontología
        </h2>
        <div
          className="dental-tablist"
          role="tablist"
          aria-label="Submódulos de odontología"
          onKeyDown={handleTabListKeyDown}
        >
          <button
            ref={tabOdontogramRef}
            id="dental-tab-odontogram"
            type="button"
            role="tab"
            className="btn small-button"
            aria-selected={activeTab === "odontogram"}
            tabIndex={activeTab === "odontogram" ? 0 : -1}
            onClick={() => setActiveTab("odontogram")}
          >
            Odontograma
          </button>
          <button
            ref={tabPerioRef}
            id="dental-tab-periodontogram"
            type="button"
            role="tab"
            className="btn small-button"
            aria-selected={activeTab === "periodontogram"}
            tabIndex={activeTab === "periodontogram" ? 0 : -1}
            onClick={() => setActiveTab("periodontogram")}
          >
            Periodontograma
          </button>
          <button
            ref={tabSessionsRef}
            id="dental-tab-sessions"
            type="button"
            role="tab"
            className="btn small-button"
            aria-selected={activeTab === "sessions"}
            tabIndex={activeTab === "sessions" ? 0 : -1}
            onClick={() => setActiveTab("sessions")}
          >
            Sesiones técnicas
          </button>
          <button
            ref={tabLabRef}
            id="dental-tab-lab"
            type="button"
            role="tab"
            className="btn small-button"
            aria-selected={activeTab === "lab"}
            tabIndex={activeTab === "lab" ? 0 : -1}
            onClick={() => setActiveTab("lab")}
          >
            Laboratorio
          </button>
          {showPediatricDentistryTab ? (
            <button
              ref={tabPediatricRef}
              id="dental-tab-pediatric"
              type="button"
              role="tab"
              className="btn small-button"
              aria-selected={activeTab === "pediatric_dentistry"}
              tabIndex={activeTab === "pediatric_dentistry" ? 0 : -1}
              onClick={() => setActiveTab("pediatric_dentistry")}
            >
              Odontopediatría
            </button>
          ) : null}
        </div>
      </div>

      <ClinicalDentalSystemicBanner patientId={patientId} refreshSignal={rows.length} />

      {activeTab === "periodontogram" ? (
        <div role="tabpanel" aria-labelledby="dental-tab-periodontogram" tabIndex={0}>
          <ClinicalPeriodontogramPanel
            patientId={patientId}
            patientName={patientName}
            zone={zone}
            writable={writable}
            moduleInactive={moduleInactive}
            onChanged={onChanged}
          />
        </div>
      ) : activeTab === "sessions" ? (
        <div role="tabpanel" aria-labelledby="dental-tab-sessions" tabIndex={0}>
          <ClinicalDentalSessionsPanel
            patientId={patientId}
            patientName={patientName}
            zone={zone}
            writable={writable}
            moduleInactive={moduleInactive}
            onChanged={onChanged}
          />
        </div>
      ) : activeTab === "lab" ? (
        <div role="tabpanel" aria-labelledby="dental-tab-lab" tabIndex={0}>
          <ClinicalDentalLabPanel
            patientId={patientId}
            patientName={patientName}
            zone={zone}
            writable={writable}
            moduleInactive={moduleInactive}
            appointments={appointments}
            onChanged={onChanged}
          />
        </div>
      ) : activeTab === "pediatric_dentistry" && showPediatricDentistryTab ? (
        <div role="tabpanel" aria-labelledby="dental-tab-pediatric" tabIndex={0}>
          <ClinicalPediatricDentistryPanel
            patientId={patientId}
            patientName={patientName}
            zone={zone}
            writable={writable && pediatricDentistryActive}
            moduleInactive={moduleInactive || !pediatricDentistryActive}
            onChanged={onChanged}
          />
        </div>
      ) : (
        <div role="tabpanel" aria-labelledby="dental-tab-odontogram" tabIndex={0}>
          <div className="dental-odontogram-controls">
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
              <button
                type="button"
                className="btn small-button"
                aria-pressed={dentition === "mixed"}
                onClick={() => handleDentitionChange("mixed")}
              >
                Mixta
              </button>
            </div>
            <div className="clinical-filter" role="group" aria-label="Capa del odontograma">
              <button
                type="button"
                className="btn small-button"
                aria-pressed={layerFilter === "all"}
                onClick={() => setLayerFilter("all")}
              >
                Todas las capas
              </button>
              {(Object.keys(ODONTOGRAM_LAYER_LABELS) as OdontogramLayer[]).map((layerKey) => (
                <button
                  key={layerKey}
                  type="button"
                  className="btn small-button"
                  aria-pressed={layerFilter === layerKey}
                  onClick={() => setLayerFilter(layerKey)}
                >
                  {ODONTOGRAM_LAYER_LABELS[layerKey]}
                </button>
              ))}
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
                    const toothFindings = filteredValidFindings.filter(
                      (r) => visibleClinical(r)?.toothFdi === code,
                    );
                    const hasActive = toothFindings.some(
                      (r) => visibleClinical(r)?.findingStatus === "active",
                    );
                    const layerCodes = Array.from(
                      new Set(
                        toothFindings
                          .map((r) => visibleClinical(r))
                          .filter((f): f is DentalFindingState => f !== null)
                          .map((f) => ODONTOGRAM_LAYER_BADGE_CODES[effectiveOdontogramLayer(f)]),
                      ),
                    );
                    const statusText = hasActive
                      ? `Con hallazgo activo (${layerCodes.join(", ")})`
                      : toothFindings.length > 0
                        ? `Con historial resuelto (${layerCodes.join(", ")})`
                        : "Sin hallazgos registrados";
                    const isSelected = code === selectedTooth;
                    const isTabStop = code === focusedTooth;
                    return (
                      <li key={code}>
                        <button
                          type="button"
                          data-tooth-fdi={code}
                          tabIndex={isTabStop ? 0 : -1}
                          className={`btn tabular-nums${hasActive ? " chart-tooth-found" : ""}`}
                          aria-label={`Pieza ${code}. ${statusText}`}
                          aria-pressed={isSelected}
                          onFocus={() => setFocusedTooth(code)}
                          onClick={() => {
                            setSelectedTooth(code);
                            setFocusedTooth(code);
                            onSelectFindingId(null);
                          }}
                        >
                          <span>{code}</span>
                          {hasActive && (
                            <span className="chart-tooth-active-mark" aria-hidden="true">
                              *
                            </span>
                          )}
                          {layerCodes.length > 0 && (
                            <span className="chart-tooth-layers" aria-hidden="true">
                              {layerCodes.join("")}
                            </span>
                          )}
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
          Selecciona una pieza FDI (también con las teclas de flecha). El color azul y el indicador * muestran un hallazgo activo.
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
                      <span className="badge" data-tone="neutral">
                        {ODONTOGRAM_LAYER_LABELS[effectiveOdontogramLayer(finding)]}
                      </span>
                      {isPreexistingFinding(finding) && (
                        <span className="badge" data-tone="neutral">
                          Inmutable (preexistencia)
                        </span>
                      )}
                      <span
                        className="badge"
                        data-tone={isActive ? "blue" : "neutral"}
                      >
                        {DENTAL_FINDING_STATUS_LABELS[finding.findingStatus]}
                      </span>
                    </div>

                    {writable && (
                      <div className="group">
                        {isActive && !isPreexistingFinding(finding) && (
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
          zone={zone}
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
        </div>
      )}
    </section>
  );
}
