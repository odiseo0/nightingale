import { FormEvent, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, Plus } from "@phosphor-icons/react";
import DatePicker from "../../components/primitives/DatePicker";
import {
  compareDentalPeriodontalCharts,
  invalidateDentalPeriodontalChart,
  listDentalPeriodontalCharts,
  recordDentalPeriodontalChart,
  updateDentalPeriodontalChart,
  visibleClinical,
  type DentalFindingState,
  type DentalPeriodontalChartState,
  type DentalPeriodontalComparison,
  type EntityView,
  type PeriodontalSiteCode,
} from "../../shared/api/clinical";
import { ClinicalPeriodontogramHistoryView } from "./ClinicalPeriodontogramHistoryView";
import { clinicalErrorMessage } from "./presentation";
import { baseOfClinical } from "./record-helpers";
import {
  PERIODONTAL_QUADRANT_GROUPS,
  PERIODONTAL_SITE_ORDER,
  buildPeriodontalPayloadTeeth,
  cloneFromPeriodontalChart,
  computeNicMm,
  createUnprobedPeriodontalSites,
  createUnprobedPeriodontalTeeth,
  extractOdontogramPerioSuggestions,
  nextPeriodontalSiteTarget,
  shouldAutoAdvanceProbing,
  summarizePeriodontalDraftLocal,
  type PeriodontalToothDraft,
} from "./specialty-helpers";
import { fromLocalDateTimeInput, toLocalDateTimeInput } from "./visit-helpers";

function parseGrade(raw: string): number | null {
  if (raw.trim() === "") return null;
  const n = Number.parseInt(raw, 10);
  return Number.isNaN(n) ? null : Math.max(0, Math.min(3, n));
}

interface Props {
  patientId: string;
  patientName: string;
  zone: string;
  writable: boolean;
  moduleInactive?: boolean;
  dentalFindings?: EntityView<DentalFindingState>[];
  onChanged: () => Promise<void>;
}

export default function ClinicalPeriodontogramPanel({
  patientId,
  patientName,
  zone,
  writable,
  moduleInactive = false,
  dentalFindings = [],
  onChanged,
}: Props) {
  const panelId = useId();
  const tableWrapperRef = useRef<HTMLDivElement>(null);

  const [rows, setRows] = useState<EntityView<DentalPeriodontalChartState>[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedChartId, setSelectedChartId] = useState<string | null>(null);
  const [editingChartRow, setEditingChartRow] =
    useState<EntityView<DentalPeriodontalChartState> | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);

  const [quadrantFilter, setQuadrantFilter] = useState<"Q1" | "Q2" | "Q4" | "Q3" | "ALL">("Q1");
  const [chartedAt, setChartedAt] = useState("");
  const [notes, setNotes] = useState("");
  const [draftTeeth, setDraftTeeth] = useState<PeriodontalToothDraft[]>(createUnprobedPeriodontalTeeth);
  const [marginDrafts, setMarginDrafts] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const savingRef = useRef(false);

  const [invalidateReason, setInvalidateReason] = useState("");
  const [invalidatingId, setInvalidatingId] = useState<string | null>(null);
  const [invalidateModalError, setInvalidateModalError] = useState<string | null>(null);
  const [invalidating, setInvalidating] = useState(false);
  const invalidatingRef = useRef(false);
  const invalidateReasonRef = useRef<HTMLTextAreaElement>(null);
  const cancelInvalidateBtnRef = useRef<HTMLButtonElement>(null);

  const [baselineId, setBaselineId] = useState<string>("");
  const [currentCompareId, setCurrentCompareId] = useState<string>("");
  const [comparison, setComparison] = useState<DentalPeriodontalComparison | null>(null);
  const [compareError, setCompareError] = useState<string | null>(null);
  const [comparing, setComparing] = useState(false);
  const loadGenRef = useRef(0);
  const compareGenRef = useRef(0);
  const activePatientIdRef = useRef(patientId);
  activePatientIdRef.current = patientId;

  useEffect(() => {
    setRows([]);
    setSelectedChartId(null);
    setEditingChartRow(null);
    setEditorOpen(false);
    setDraftTeeth(createUnprobedPeriodontalTeeth());
    setMarginDrafts({});
    setBaselineId("");
    setCurrentCompareId("");
    setComparison(null);
    setCompareError(null);
    setComparing(false);
    setSaveMessage(null);
    setError(null);
    setInvalidatingId(null);
    setInvalidateReason("");
    setInvalidateModalError(null);
  }, [patientId]);

  const loadCharts = useCallback(async () => {
    const targetPatient = patientId;
    const gen = ++loadGenRef.current;
    setLoading(true);
    setError(null);
    try {
      const list = await listDentalPeriodontalCharts(targetPatient);
      if (gen !== loadGenRef.current || activePatientIdRef.current !== targetPatient) return;
      setRows(list);
      const valid = list
        .map((r) => visibleClinical(r))
        .filter(
          (c): c is DentalPeriodontalChartState =>
            c !== null && c.recordStatus !== "entered-in-error",
        )
        .sort((a, b) => b.chartedAt.localeCompare(a.chartedAt));

      if (valid.length > 0) {
        setSelectedChartId((prev) =>
          prev && valid.some((c) => c.chartId === prev) ? prev : valid[0].chartId,
        );
        if (valid.length >= 2) {
          setBaselineId((prev) =>
            prev && valid.some((c) => c.chartId === prev) ? prev : valid[1].chartId,
          );
          setCurrentCompareId((prev) =>
            prev && valid.some((c) => c.chartId === prev) ? prev : valid[0].chartId,
          );
        } else {
          setBaselineId("");
          setCurrentCompareId("");
        }
      } else {
        setSelectedChartId(null);
        setBaselineId("");
        setCurrentCompareId("");
      }
    } catch (err: unknown) {
      if (gen !== loadGenRef.current || activePatientIdRef.current !== targetPatient) return;
      setError(clinicalErrorMessage(err));
    } finally {
      if (gen === loadGenRef.current && activePatientIdRef.current === targetPatient) {
        setLoading(false);
      }
    }
  }, [patientId]);

  useEffect(() => {
    void loadCharts();
  }, [loadCharts]);

  const validCharts = useMemo(
    () =>
      rows
        .map((r) => ({ row: r, state: visibleClinical(r) }))
        .filter(
          (x): x is { row: EntityView<DentalPeriodontalChartState>; state: DentalPeriodontalChartState } =>
            x.state !== null && x.state.recordStatus !== "entered-in-error",
        )
        .sort((a, b) => b.state.chartedAt.localeCompare(a.state.chartedAt)),
    [rows],
  );

  const selectedEntry =
    validCharts.find((c) => c.state.chartId === selectedChartId) ?? validCharts[0] ?? null;

  const liveSummary = useMemo(
    () => summarizePeriodontalDraftLocal(draftTeeth),
    [draftTeeth],
  );
  const odontogramSuggestions = useMemo(
    () => extractOdontogramPerioSuggestions(dentalFindings),
    [dentalFindings],
  );
  const pendingMissingSuggestions = useMemo(
    () =>
      odontogramSuggestions.missingFdis.filter((fdi) =>
        draftTeeth.some((t) => t.toothFdi === fdi && !t.isMissing),
      ),
    [odontogramSuggestions.missingFdis, draftTeeth],
  );
  const pendingImplantSuggestions = useMemo(
    () =>
      odontogramSuggestions.implantFdis.filter((fdi) =>
        draftTeeth.some((t) => t.toothFdi === fdi && !t.isImplant && !t.isMissing),
      ),
    [odontogramSuggestions.implantFdis, draftTeeth],
  );

  const visibleEditorTeeth = useMemo(() => {
    if (quadrantFilter === "ALL") return draftTeeth;
    const group = PERIODONTAL_QUADRANT_GROUPS.find((g) => g.id === quadrantFilter);
    if (!group) return draftTeeth;
    return draftTeeth.filter((t) => group.teeth.includes(t.toothFdi));
  }, [draftTeeth, quadrantFilter]);

  function openNewEditor() {
    setEditingChartRow(null);
    setChartedAt(toLocalDateTimeInput(new Date().toISOString(), zone));
    setNotes("");
    setDraftTeeth(createUnprobedPeriodontalTeeth());
    setMarginDrafts({});
    setSaveMessage(null);
    setError(null);
    setEditorOpen(true);
  }

  function openEditEditor(entry: {
    row: EntityView<DentalPeriodontalChartState>;
    state: DentalPeriodontalChartState;
  }) {
    setEditingChartRow(entry.row);
    setChartedAt(toLocalDateTimeInput(entry.state.chartedAt, zone));
    setNotes(entry.state.notes ?? "");
    setDraftTeeth(cloneFromPeriodontalChart(entry.state));
    setMarginDrafts({});
    setSaveMessage(null);
    setError(null);
    setEditorOpen(true);
  }

  function updateTooth(toothFdi: number, updater: (t: PeriodontalToothDraft) => PeriodontalToothDraft) {
    setDraftTeeth((prev) => prev.map((t) => (t.toothFdi === toothFdi ? updater(t) : t)));
  }

  function dropToothMarginDrafts(fdis: Iterable<number>) {
    const prefixes = [...fdis].map((fdi) => `${fdi}-`);
    if (!prefixes.length) return;
    setMarginDrafts((prev) =>
      Object.fromEntries(Object.entries(prev).filter(([k]) => !prefixes.some((p) => k.startsWith(p)))),
    );
  }

  function applyMissingOdontogramSuggestions() {
    const missingSet = new Set(pendingMissingSuggestions);
    if (missingSet.size === 0) return;
    dropToothMarginDrafts(missingSet);
    setDraftTeeth((prev) =>
      prev.map((t) =>
        missingSet.has(t.toothFdi)
          ? { ...t, isMissing: true, isImplant: false, mobilityGrade: null, furcationGrade: null, sites: [] }
          : t,
      ),
    );
  }

  function applyImplantOdontogramSuggestions() {
    const implantSet = new Set(pendingImplantSuggestions);
    if (implantSet.size === 0) return;
    setDraftTeeth((prev) =>
      prev.map((t) =>
        implantSet.has(t.toothFdi) && !t.isMissing ? { ...t, isImplant: true } : t,
      ),
    );
  }

  function toggleMissing(toothFdi: number, isMissing: boolean) {
    if (isMissing) dropToothMarginDrafts([toothFdi]);
    updateTooth(toothFdi, (t) => ({
      ...t,
      isMissing,
      isImplant: isMissing ? false : t.isImplant,
      mobilityGrade: isMissing ? null : t.mobilityGrade,
      furcationGrade: isMissing ? null : t.furcationGrade,
      sites: isMissing ? [] : t.sites.length === 6 ? t.sites : createUnprobedPeriodontalSites(),
    }));
  }

  function updateSiteField(
    toothFdi: number,
    siteCode: PeriodontalSiteCode,
    patch: Partial<{
      probingDepthMm: number | null;
      gingivalMarginMm: number;
      bleedingOnProbing: boolean;
      suppuration: boolean;
      plaque: boolean;
    }>,
  ) {
    updateTooth(toothFdi, (t) => ({
      ...t,
      sites: t.sites.map((s) => (s.siteCode === siteCode ? { ...s, ...patch } : s)),
    }));
  }

  function focusProbingTarget(toothFdi: number, siteCode: PeriodontalSiteCode) {
    const container = tableWrapperRef.current;
    if (!container) return;
    const selector = `input[data-perio-pd="${toothFdi}-${siteCode}"]`;
    const nextInput = container.querySelector<HTMLInputElement>(selector);
    if (nextInput) {
      nextInput.focus();
      nextInput.select();
    }
  }

  function handleProbingChange(
    toothFdi: number,
    siteCode: PeriodontalSiteCode,
    raw: string,
  ) {
    if (raw.trim() === "") {
      updateSiteField(toothFdi, siteCode, { probingDepthMm: null });
      return;
    }
    const parsed = Number.parseInt(raw, 10);
    if (Number.isNaN(parsed)) {
      updateSiteField(toothFdi, siteCode, { probingDepthMm: null });
      return;
    }
    const clamped = Math.max(0, Math.min(15, parsed));
    updateSiteField(toothFdi, siteCode, { probingDepthMm: clamped });

    if (shouldAutoAdvanceProbing(raw)) {
      const next = nextPeriodontalSiteTarget(visibleEditorTeeth, toothFdi, siteCode);
      if (next) {
        queueMicrotask(() => focusProbingTarget(next.toothFdi, next.siteCode));
      }
    }
  }

  async function handleSaveChart(event: FormEvent) {
    event.preventDefault();
    if (savingRef.current || saving) return;
    const isoChartedAt = chartedAt.trim()
      ? fromLocalDateTimeInput(chartedAt, zone)
      : new Date().toISOString();
    if (!isoChartedAt) {
      setError("Indique una fecha y hora válida para el periodontograma.");
      return;
    }
    const flushedTeeth = draftTeeth.map((tooth) => ({
      ...tooth,
      sites: tooth.sites.map((site) => {
        const draftKey = `${tooth.toothFdi}-${site.siteCode}`;
        const rawDraft = marginDrafts[draftKey];
        if (rawDraft === undefined) return site;
        const trimmedDraft = rawDraft.trim();
        if (trimmedDraft === "" || trimmedDraft === "-") {
          return { ...site, gingivalMarginMm: 0 };
        }
        const parsed = Number.parseInt(trimmedDraft, 10);
        if (Number.isNaN(parsed)) return site;
        return {
          ...site,
          gingivalMarginMm: Math.max(-10, Math.min(15, parsed)),
        };
      }),
    }));
    const payloadCheck = buildPeriodontalPayloadTeeth(flushedTeeth);
    if (!payloadCheck.ok) {
      setError(payloadCheck.error);
      return;
    }
    const targetPatient = patientId;
    savingRef.current = true;
    setSaving(true);
    setError(null);
    setSaveMessage(null);
    setDraftTeeth(flushedTeeth);
    setMarginDrafts({});
    try {
      const trimmedNotes = notes.trim() || null;

      if (editingChartRow) {
        const current = visibleClinical(editingChartRow);
        const base = baseOfClinical(editingChartRow);
        if (!current || !base) {
          setError("Base de edición no disponible.");
          return;
        }
        await updateDentalPeriodontalChart(current.chartId, base, {
          chartedAt: isoChartedAt,
          notes: trimmedNotes,
          teeth: payloadCheck.teeth,
        });
      } else {
        await recordDentalPeriodontalChart({
          patientId: targetPatient,
          encounterId: null,
          chartedAt: isoChartedAt,
          notes: trimmedNotes,
          capturedAtLocal: new Date().toISOString(),
          teeth: payloadCheck.teeth,
        });
      }
      if (activePatientIdRef.current !== targetPatient) return;
      setEditorOpen(false);
      setSaveMessage("Periodontograma guardado.");
      await loadCharts();
      await onChanged();
    } catch (err: unknown) {
      if (activePatientIdRef.current === targetPatient) {
        setError(clinicalErrorMessage(err));
      }
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  async function handleInvalidate(
    entry: {
      row: EntityView<DentalPeriodontalChartState>;
      state: DentalPeriodontalChartState;
    },
  ) {
    if (invalidatingRef.current || invalidating) return;
    const reason = invalidateReason.trim();
    if (!reason) {
      setInvalidateModalError("Indique el motivo para anular el periodontograma.");
      invalidateReasonRef.current?.focus();
      return;
    }
    const base = baseOfClinical(entry.row);
    if (!base) {
      setInvalidateModalError("Base de edición no disponible.");
      return;
    }
    invalidatingRef.current = true;
    setInvalidating(true);
    setInvalidateModalError(null);
    setError(null);
    try {
      await invalidateDentalPeriodontalChart(entry.state.chartId, base, reason);
      setInvalidatingId(null);
      setInvalidateReason("");
      await loadCharts();
      await onChanged();
    } catch (err: unknown) {
      setInvalidateModalError(clinicalErrorMessage(err));
    } finally {
      invalidatingRef.current = false;
      setInvalidating(false);
    }
  }

  async function handleCompare() {
    if (comparing) return;
    const targetPatient = patientId;
    const gen = ++compareGenRef.current;
    setCompareError(null);
    setComparison(null);
    if (!baselineId || !currentCompareId || baselineId === currentCompareId) {
      setCompareError("Seleccione dos sesiones distintas para comparar.");
      return;
    }
    setComparing(true);
    try {
      const result = await compareDentalPeriodontalCharts(
        targetPatient,
        baselineId,
        currentCompareId,
      );
      if (gen !== compareGenRef.current || activePatientIdRef.current !== targetPatient) return;
      setComparison(result);
    } catch (err: unknown) {
      if (gen !== compareGenRef.current || activePatientIdRef.current !== targetPatient) return;
      setCompareError(clinicalErrorMessage(err));
    } finally {
      if (gen === compareGenRef.current && activePatientIdRef.current === targetPatient) {
        setComparing(false);
      }
    }
  }

  const displayedSummary = editorOpen ? liveSummary : selectedEntry?.state.summary ?? null;

  return (
    <div className="perio-panel" aria-labelledby={`${panelId}-title`}>
      <div className="clinical-history-head">
        <div>
          <h3 id={`${panelId}-title`}>Periodontograma de 6 puntos</h3>
          <p className="muted">
            {patientName} · Captura continua por teclado con cálculo local de NIC y % BOP.
          </p>
        </div>
        {writable && !editorOpen && (
          <button
            type="button"
            className="btn btn--primary small-button"
            onClick={openNewEditor}
          >
            <Plus size={16} aria-hidden="true" />
            Nuevo periodontograma
          </button>
        )}
      </div>

      {moduleInactive && (
        <p className="notice" role="status">
          El módulo de Odontología está desactivado en esta cuenta. El periodontograma se conserva en solo lectura.
        </p>
      )}
      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}
      {saveMessage && (
        <p className="notice" role="status">
          {saveMessage}
        </p>
      )}

      {displayedSummary && (
        <dl className="perio-summary-grid" aria-label="Resumen periodontal">
          <div className="perio-kpi">
            <dt>Sangrado al sondaje (% BOP)</dt>
            <dd className="tabular-nums">
              {displayedSummary.bopPercent}% ({displayedSummary.bopSitesCount}/{displayedSummary.totalSites})
            </dd>
          </div>
          <div className="perio-kpi">
            <dt>Bolsas ≥ 4 mm</dt>
            <dd className="tabular-nums">{displayedSummary.pocketsGe4MmCount}</dd>
          </div>
          <div className="perio-kpi">
            <dt>Sondaje máx. / prom.</dt>
            <dd className="tabular-nums">
              {displayedSummary.maxProbingDepthMm ?? "—"} mm /{" "}
              {displayedSummary.meanProbingDepthMm ?? "—"} mm
            </dd>
          </div>
          <div className="perio-kpi">
            <dt>NIC máx. / prom.</dt>
            <dd className="tabular-nums">
              {displayedSummary.maxNicMm ?? "—"} mm / {displayedSummary.meanNicMm ?? "—"} mm
            </dd>
          </div>
          <div className="perio-kpi">
            <dt>Piezas registradas / ausentes</dt>
            <dd className="tabular-nums">
              {displayedSummary.chartedTeethCount} / {displayedSummary.missingTeethCount}
            </dd>
          </div>
        </dl>
      )}

      {editorOpen ? (
        <form className="perio-editor" onSubmit={handleSaveChart}>
          <div className="clinical-editor-grid">
            <div className="field">
              <label htmlFor={`${panelId}-charted-at`}>Fecha y hora de registro</label>
              <DatePicker
                id={`${panelId}-charted-at`}
                mode="datetime"
                timeZone={zone}
                value={chartedAt}
                onChange={setChartedAt}
                required
              />
            </div>
            <div className="field">
              <label htmlFor={`${panelId}-notes`}>Notas clínicas (opcional)</label>
              <input
                id={`${panelId}-notes`}
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Observaciones periodontales"
              />
            </div>
          </div>

          <div className="perio-toolbar">
            <div className="clinical-filter" role="group" aria-label="Cuadrante de captura">
              {PERIODONTAL_QUADRANT_GROUPS.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  className="btn small-button"
                  aria-pressed={quadrantFilter === g.id}
                  onClick={() => setQuadrantFilter(g.id)}
                >
                  {g.label}
                </button>
              ))}
              <button
                type="button"
                className="btn small-button"
                aria-pressed={quadrantFilter === "ALL"}
                onClick={() => setQuadrantFilter("ALL")}
              >
                Arcada completa (32)
              </button>
            </div>
            <p className="perio-legend muted">
              Solo se guardan piezas sondeadas (6 sitios) o marcadas como ausentes · NIC = PS + MG · Bolsa ≥ 4 mm
            </p>
          </div>

          {(pendingMissingSuggestions.length > 0 || pendingImplantSuggestions.length > 0) && (
            <div className="notice" role="status">
              <div className="group">
                {pendingMissingSuggestions.length > 0 && (
                  <span>
                    Ausentes en odontograma ({pendingMissingSuggestions.join(", ")}).{" "}
                    <button
                      type="button"
                      className="btn small-button"
                      onClick={applyMissingOdontogramSuggestions}
                    >
                      Aplicar ausentes
                    </button>
                  </span>
                )}
                {pendingImplantSuggestions.length > 0 && (
                  <span>
                    Implantes en odontograma (requieren 6 sitios sondeados al guardar):{" "}
                    {pendingImplantSuggestions.join(", ")}.{" "}
                    <button
                      type="button"
                      className="btn small-button"
                      onClick={applyImplantOdontogramSuggestions}
                    >
                      Marcar implantes
                    </button>
                  </span>
                )}
              </div>
            </div>
          )}

          <div
            ref={tableWrapperRef}
            tabIndex={0}
            role="region"
            aria-labelledby={`${panelId}-grid-caption`}
            className="perio-table-wrapper"
          >
            <table className="perio-table">
              <caption id={`${panelId}-grid-caption`} className="sr-only">
                Matriz periodontal de 6 puntos por pieza FDI
              </caption>
              <thead>
                <tr>
                  <th scope="col">Pieza FDI</th>
                  <th scope="col">Estado</th>
                  {PERIODONTAL_SITE_ORDER.map((code) => (
                    <th key={code} scope="col">
                      {code}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visibleEditorTeeth.map((tooth) => (
                  <tr key={tooth.toothFdi} className={tooth.isMissing ? "perio-row-missing" : ""}>
                    <th scope="row" className="tabular-nums">
                      {tooth.toothFdi}
                    </th>
                    <td data-label="Estado y movilidad">
                      <div className="perio-tooth-flags">
                        <label className="perio-check">
                          <input
                            type="checkbox"
                            checked={tooth.isMissing}
                            onChange={(e) => toggleMissing(tooth.toothFdi, e.target.checked)}
                          />
                          Ausente
                        </label>
                        {!tooth.isMissing && (
                          <>
                            <label className="perio-check">
                              <input
                                type="checkbox"
                                checked={tooth.isImplant}
                                onChange={(e) =>
                                  updateTooth(tooth.toothFdi, (t) => ({
                                    ...t,
                                    isImplant: e.target.checked,
                                  }))
                                }
                              />
                              Implante
                            </label>
                            <div className="perio-grades">
                              <label className="perio-grade-field">
                                <span className="perio-mini-label">Mov.</span>
                                <input
                                  type="number"
                                  min={0}
                                  max={3}
                                  step={1}
                                  className="tabular-nums"
                                  aria-label={`Movilidad pieza ${tooth.toothFdi}`}
                                  value={tooth.mobilityGrade ?? ""}
                                  onChange={(e) =>
                                    updateTooth(tooth.toothFdi, (t) => ({
                                      ...t,
                                      mobilityGrade: parseGrade(e.target.value),
                                    }))
                                  }
                                />
                              </label>
                              <label className="perio-grade-field">
                                <span className="perio-mini-label">Furca</span>
                                <input
                                  type="number"
                                  min={0}
                                  max={3}
                                  step={1}
                                  className="tabular-nums"
                                  aria-label={`Furca pieza ${tooth.toothFdi}`}
                                  value={tooth.furcationGrade ?? ""}
                                  onChange={(e) =>
                                    updateTooth(tooth.toothFdi, (t) => ({
                                      ...t,
                                      furcationGrade: parseGrade(e.target.value),
                                    }))
                                  }
                                />
                              </label>
                            </div>
                          </>
                        )}
                      </div>
                    </td>
                    {tooth.isMissing ? (
                      <td colSpan={6} className="perio-missing-cell muted">
                        Pieza ausente (sin registro de sitios)
                      </td>
                    ) : (
                      PERIODONTAL_SITE_ORDER.map((siteCode) => {
                        const site = tooth.sites.find((s) => s.siteCode === siteCode)!;
                        const probed = site.probingDepthMm !== null;
                        const nic = probed
                          ? computeNicMm(site.probingDepthMm!, site.gingivalMarginMm)
                          : null;
                        const isPocket = probed && site.probingDepthMm! >= 4;
                        return (
                          <td
                            key={siteCode}
                            data-site={siteCode}
                            className={isPocket ? "perio-cell perio-cell-pocket" : "perio-cell"}
                          >
                            <div className="perio-cell-body">
                              <div className="perio-cell-inputs">
                                <label className="perio-num-field">
                                  <span className="perio-mini-label" aria-hidden="true">
                                    PS
                                  </span>
                                  <span className="sr-only">
                                    Sondaje {tooth.toothFdi} {siteCode} (mm)
                                  </span>
                                  <input
                                    type="number"
                                    min={0}
                                    max={15}
                                    placeholder="—"
                                    data-perio-pd={`${tooth.toothFdi}-${siteCode}`}
                                    className="tabular-nums"
                                    value={site.probingDepthMm ?? ""}
                                    onChange={(e) =>
                                      handleProbingChange(tooth.toothFdi, siteCode, e.target.value)
                                    }
                                    title="Profundidad de sondaje (mm)"
                                  />
                                </label>
                                <label className="perio-num-field">
                                  <span className="perio-mini-label" aria-hidden="true">
                                    MG
                                  </span>
                                  <span className="sr-only">
                                    Margen gingival {tooth.toothFdi} {siteCode} (mm)
                                  </span>
                                  {(() => {
                                    const draftKey = `${tooth.toothFdi}-${siteCode}`;
                                    const displayValue =
                                      marginDrafts[draftKey] ?? String(site.gingivalMarginMm);
                                    return (
                                      <input
                                        type="text"
                                        inputMode="numeric"
                                        className="tabular-nums"
                                        value={displayValue}
                                        onChange={(e) => {
                                          const raw = e.target.value.trim();
                                          if (raw !== "" && !/^-?\d*$/.test(raw)) return;
                                          setMarginDrafts((prev) => ({ ...prev, [draftKey]: raw }));
                                          if (raw !== "" && raw !== "-") {
                                            const parsed = Number.parseInt(raw, 10);
                                            if (!Number.isNaN(parsed)) {
                                              const clamped = Math.max(-10, Math.min(15, parsed));
                                              updateSiteField(tooth.toothFdi, siteCode, {
                                                gingivalMarginMm: clamped,
                                              });
                                            }
                                          }
                                        }}
                                        onBlur={() => {
                                          if (!(draftKey in marginDrafts)) return;
                                          const raw = (marginDrafts[draftKey] ?? "").trim();
                                          const parsed =
                                            raw === "" || raw === "-" ? 0 : Number.parseInt(raw, 10);
                                          const clamped = Number.isNaN(parsed)
                                            ? 0
                                            : Math.max(-10, Math.min(15, parsed));
                                          updateSiteField(tooth.toothFdi, siteCode, {
                                            gingivalMarginMm: clamped,
                                          });
                                          setMarginDrafts((prev) => {
                                            if (!(draftKey in prev)) return prev;
                                            const next = { ...prev };
                                            delete next[draftKey];
                                            return next;
                                          });
                                        }}
                                        title="Margen gingival (mm; positivo en recesión: NIC = PD + MG)"
                                      />
                                    );
                                  })()}
                                </label>
                              </div>
                              <div className="perio-cell-meta tabular-nums">
                                <span>{nic !== null ? `NIC ${nic} mm` : "NIC —"}</span>
                                {isPocket && (
                                  <span className="badge" data-tone="amber">
                                    Bolsa
                                  </span>
                                )}
                              </div>
                              <div className="perio-cell-flags">
                                <button
                                  type="button"
                                  className="btn perio-flag-btn"
                                  data-flag="bop"
                                  aria-pressed={site.bleedingOnProbing}
                                  aria-label={`Sangrado ${tooth.toothFdi} ${siteCode}`}
                                  onClick={() =>
                                    updateSiteField(tooth.toothFdi, siteCode, {
                                      bleedingOnProbing: !site.bleedingOnProbing,
                                    })
                                  }
                                >
                                  {site.bleedingOnProbing && <Check size={14} aria-hidden="true" />}
                                  <span>BOP</span>
                                </button>
                                <button
                                  type="button"
                                  className="btn perio-flag-btn"
                                  data-flag="sup"
                                  aria-pressed={site.suppuration}
                                  aria-label={`Supuración ${tooth.toothFdi} ${siteCode}`}
                                  onClick={() =>
                                    updateSiteField(tooth.toothFdi, siteCode, {
                                      suppuration: !site.suppuration,
                                    })
                                  }
                                >
                                  {site.suppuration && <Check size={14} aria-hidden="true" />}
                                  <span>Sup</span>
                                </button>
                                <button
                                  type="button"
                                  className="btn perio-flag-btn"
                                  data-flag="pla"
                                  aria-pressed={site.plaque}
                                  aria-label={`Placa ${tooth.toothFdi} ${siteCode}`}
                                  onClick={() =>
                                    updateSiteField(tooth.toothFdi, siteCode, {
                                      plaque: !site.plaque,
                                    })
                                  }
                                >
                                  {site.plaque && <Check size={14} aria-hidden="true" />}
                                  <span>Pla</span>
                                </button>
                              </div>
                            </div>
                          </td>
                        );
                      })
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="dialog-actions">
            <button
              type="button"
              className="btn"
              onClick={() => setEditorOpen(false)}
              disabled={saving}
            >
              Cancelar
            </button>
            <button type="submit" className="btn btn--primary" disabled={saving}>
              {saving ? "Guardando..." : "Guardar"}
            </button>
          </div>
        </form>
      ) : loading ? (
        <p className="muted">Cargando registros periodontales...</p>
      ) : validCharts.length === 0 ? (
        <p className="muted">No hay periodontogramas registrados para este paciente.</p>
      ) : (
        <ClinicalPeriodontogramHistoryView
          panelId={panelId}
          zone={zone}
          writable={writable}
          validCharts={validCharts}
          selectedEntry={selectedEntry}
          onSelectChartId={setSelectedChartId}
          onEditSession={openEditEditor}
          invalidatingId={invalidatingId}
          invalidating={invalidating}
          invalidateReason={invalidateReason}
          invalidateModalError={invalidateModalError}
          invalidateReasonRef={invalidateReasonRef}
          cancelInvalidateBtnRef={cancelInvalidateBtnRef}
          onOpenInvalidate={(chartId) => {
            setInvalidateReason("");
            setInvalidateModalError(null);
            setInvalidatingId(chartId);
          }}
          onCloseInvalidate={() => {
            setInvalidatingId(null);
            setInvalidateReason("");
            setInvalidateModalError(null);
          }}
          onChangeInvalidateReason={(nextReason) => {
            setInvalidateReason(nextReason);
            setInvalidateModalError(null);
          }}
          onConfirmInvalidate={handleInvalidate}
          baselineId={baselineId}
          currentCompareId={currentCompareId}
          comparison={comparison}
          compareError={compareError}
          comparing={comparing}
          onChangeBaselineId={setBaselineId}
          onChangeCurrentCompareId={setCurrentCompareId}
          onCompare={() => void handleCompare()}
        />
      )}
    </div>
  );
}
