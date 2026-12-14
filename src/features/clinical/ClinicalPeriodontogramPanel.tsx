import { FormEvent, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { ArrowsLeftRight, Plus } from "@phosphor-icons/react";
import {
  compareDentalPeriodontalCharts,
  invalidateDentalPeriodontalChart,
  listDentalPeriodontalCharts,
  recordDentalPeriodontalChart,
  updateDentalPeriodontalChart,
  visibleClinical,
  type DentalPeriodontalChartState,
  type DentalPeriodontalComparison,
  type EntityView,
  type PeriodontalSiteCode,
  type PeriodontalToothInput,
} from "../../shared/api/clinical";
import { clinicalErrorMessage } from "./presentation";
import { baseOfClinical, formatClinicalKnownDate } from "./record-helpers";
import {
  PERIODONTAL_QUADRANT_GROUPS,
  PERIODONTAL_SITE_ORDER,
  computeNicMm,
  nextPeriodontalSiteTarget,
  shouldAutoAdvanceProbing,
  summarizePeriodontalTeethLocal,
} from "./specialty-helpers";

interface Props {
  patientId: string;
  patientName: string;
  zone: string;
  writable: boolean;
  moduleInactive?: boolean;
  onChanged: () => Promise<void>;
}

const ALL_PERMANENT_FDIS: readonly number[] = PERIODONTAL_QUADRANT_GROUPS.flatMap(
  (g) => g.teeth,
);

function createEmptySites() {
  return PERIODONTAL_SITE_ORDER.map((siteCode) => ({
    siteCode,
    probingDepthMm: 2,
    gingivalMarginMm: 0,
    bleedingOnProbing: false,
    suppuration: false,
    plaque: false,
  }));
}

function createDefaultTeeth(): PeriodontalToothInput[] {
  return ALL_PERMANENT_FDIS.map((toothFdi) => ({
    toothFdi,
    isMissing: false,
    isImplant: false,
    mobilityGrade: null,
    furcationGrade: null,
    note: null,
    sites: createEmptySites(),
  }));
}

function cloneFromChart(chart: DentalPeriodontalChartState): PeriodontalToothInput[] {
  const byFdi = new Map(chart.teeth.map((t) => [t.toothFdi, t]));
  return ALL_PERMANENT_FDIS.map((toothFdi) => {
    const found = byFdi.get(toothFdi);
    if (!found) {
      return {
        toothFdi,
        isMissing: false,
        isImplant: false,
        mobilityGrade: null,
        furcationGrade: null,
        note: null,
        sites: createEmptySites(),
      };
    }
    return {
      toothFdi: found.toothFdi,
      isMissing: found.isMissing,
      isImplant: found.isImplant,
      mobilityGrade: found.mobilityGrade,
      furcationGrade: found.furcationGrade,
      note: found.note,
      sites: found.isMissing
        ? []
        : PERIODONTAL_SITE_ORDER.map((code) => {
            const s = found.sites.find((x) => x.siteCode === code);
            return {
              siteCode: code,
              probingDepthMm: s?.probingDepthMm ?? 2,
              gingivalMarginMm: s?.gingivalMarginMm ?? 0,
              bleedingOnProbing: s?.bleedingOnProbing ?? false,
              suppuration: s?.suppuration ?? false,
              plaque: s?.plaque ?? false,
            };
          }),
    };
  });
}

export default function ClinicalPeriodontogramPanel({
  patientId,
  patientName,
  zone,
  writable,
  moduleInactive = false,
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
  const [draftTeeth, setDraftTeeth] = useState<PeriodontalToothInput[]>(createDefaultTeeth);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  const [invalidateReason, setInvalidateReason] = useState("");
  const [invalidatingId, setInvalidatingId] = useState<string | null>(null);

  const [baselineId, setBaselineId] = useState<string>("");
  const [currentCompareId, setCurrentCompareId] = useState<string>("");
  const [comparison, setComparison] = useState<DentalPeriodontalComparison | null>(null);
  const [compareError, setCompareError] = useState<string | null>(null);

  const loadCharts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await listDentalPeriodontalCharts(patientId);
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
          setBaselineId((prev) => prev || valid[1].chartId);
          setCurrentCompareId((prev) => prev || valid[0].chartId);
        }
      } else {
        setSelectedChartId(null);
      }
    } catch (err: unknown) {
      setError(clinicalErrorMessage(err));
    } finally {
      setLoading(false);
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
    () => summarizePeriodontalTeethLocal(draftTeeth),
    [draftTeeth],
  );

  const visibleEditorTeeth = useMemo(() => {
    if (quadrantFilter === "ALL") return draftTeeth;
    const group = PERIODONTAL_QUADRANT_GROUPS.find((g) => g.id === quadrantFilter);
    if (!group) return draftTeeth;
    return draftTeeth.filter((t) => group.teeth.includes(t.toothFdi));
  }, [draftTeeth, quadrantFilter]);

  function openNewEditor() {
    setEditingChartRow(null);
    setChartedAt(new Date().toISOString().slice(0, 16));
    setNotes("");
    setDraftTeeth(createDefaultTeeth());
    setSaveMessage(null);
    setError(null);
    setEditorOpen(true);
  }

  function openEditEditor(entry: {
    row: EntityView<DentalPeriodontalChartState>;
    state: DentalPeriodontalChartState;
  }) {
    setEditingChartRow(entry.row);
    setChartedAt(entry.state.chartedAt.slice(0, 16));
    setNotes(entry.state.notes ?? "");
    setDraftTeeth(cloneFromChart(entry.state));
    setSaveMessage(null);
    setError(null);
    setEditorOpen(true);
  }

  function updateTooth(toothFdi: number, updater: (t: PeriodontalToothInput) => PeriodontalToothInput) {
    setDraftTeeth((prev) => prev.map((t) => (t.toothFdi === toothFdi ? updater(t) : t)));
  }

  function toggleMissing(toothFdi: number, isMissing: boolean) {
    updateTooth(toothFdi, (t) => ({
      ...t,
      isMissing,
      isImplant: isMissing ? false : t.isImplant,
      mobilityGrade: isMissing ? null : t.mobilityGrade,
      furcationGrade: isMissing ? null : t.furcationGrade,
      sites: isMissing ? [] : t.sites.length === 6 ? t.sites : createEmptySites(),
    }));
  }

  function updateSiteField(
    toothFdi: number,
    siteCode: PeriodontalSiteCode,
    patch: Partial<{
      probingDepthMm: number;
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
    const parsed = Number.parseInt(raw, 10);
    const clamped = Number.isNaN(parsed) ? 0 : Math.max(0, Math.min(15, parsed));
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
    if (saving) return;
    setSaving(true);
    setError(null);
    setSaveMessage(null);
    try {
      const isoChartedAt = chartedAt
        ? new Date(chartedAt).toISOString()
        : new Date().toISOString();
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
          teeth: draftTeeth,
        });
      } else {
        await recordDentalPeriodontalChart({
          patientId,
          encounterId: null,
          chartedAt: isoChartedAt,
          notes: trimmedNotes,
          capturedAtLocal: new Date().toISOString(),
          teeth: draftTeeth,
        });
      }
      setEditorOpen(false);
      setSaveMessage("Cambios guardados localmente.");
      await loadCharts();
      await onChanged();
    } catch (err: unknown) {
      setError(clinicalErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleInvalidate(entry: {
    row: EntityView<DentalPeriodontalChartState>;
    state: DentalPeriodontalChartState;
  }) {
    const reason = invalidateReason.trim();
    if (!reason) {
      setError("Indique el motivo para anular el periodontograma.");
      return;
    }
    const base = baseOfClinical(entry.row);
    if (!base) {
      setError("Base de edición no disponible.");
      return;
    }
    setError(null);
    try {
      await invalidateDentalPeriodontalChart(entry.state.chartId, base, reason);
      setInvalidatingId(null);
      setInvalidateReason("");
      await loadCharts();
      await onChanged();
    } catch (err: unknown) {
      setError(clinicalErrorMessage(err));
    }
  }

  async function handleCompare() {
    setCompareError(null);
    setComparison(null);
    if (!baselineId || !currentCompareId || baselineId === currentCompareId) {
      setCompareError("Seleccione dos sesiones distintas para comparar.");
      return;
    }
    try {
      const result = await compareDentalPeriodontalCharts(
        patientId,
        baselineId,
        currentCompareId,
      );
      setComparison(result);
    } catch (err: unknown) {
      setCompareError(clinicalErrorMessage(err));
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
              <input
                id={`${panelId}-charted-at`}
                type="datetime-local"
                value={chartedAt}
                onChange={(e) => setChartedAt(e.target.value)}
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

          <div
            ref={tableWrapperRef}
            tabIndex={0}
            role="region"
            aria-labelledby={`${panelId}-grid-caption`}
            className="perio-table-wrapper"
          >
            <table className="perio-table">
              <caption id={`${panelId}-grid-caption`} className="visually-hidden">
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
                    <td>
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
                              <label>
                                Mov.
                                <input
                                  type="number"
                                  min={0}
                                  max={3}
                                  aria-label={`Movilidad pieza ${tooth.toothFdi}`}
                                  value={tooth.mobilityGrade ?? ""}
                                  onChange={(e) =>
                                    updateTooth(tooth.toothFdi, (t) => ({
                                      ...t,
                                      mobilityGrade:
                                        e.target.value === ""
                                          ? null
                                          : Math.max(0, Math.min(3, Number(e.target.value))),
                                    }))
                                  }
                                />
                              </label>
                              <label>
                                Furca
                                <input
                                  type="number"
                                  min={0}
                                  max={3}
                                  aria-label={`Furca pieza ${tooth.toothFdi}`}
                                  value={tooth.furcationGrade ?? ""}
                                  onChange={(e) =>
                                    updateTooth(tooth.toothFdi, (t) => ({
                                      ...t,
                                      furcationGrade:
                                        e.target.value === ""
                                          ? null
                                          : Math.max(0, Math.min(3, Number(e.target.value))),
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
                      <td colSpan={6} className="muted">
                        Pieza ausente (sin registro de sitios)
                      </td>
                    ) : (
                      PERIODONTAL_SITE_ORDER.map((siteCode) => {
                        const site = tooth.sites.find((s) => s.siteCode === siteCode)!;
                        const nic = computeNicMm(site.probingDepthMm, site.gingivalMarginMm);
                        const isPocket = site.probingDepthMm >= 4;
                        return (
                          <td
                            key={siteCode}
                            className={isPocket ? "perio-cell perio-cell-pocket" : "perio-cell"}
                          >
                            <div className="perio-cell-inputs">
                              <label>
                                <span className="visually-hidden">
                                  Sondaje {tooth.toothFdi} {siteCode} (mm)
                                </span>
                                <input
                                  type="number"
                                  min={0}
                                  max={15}
                                  data-perio-pd={`${tooth.toothFdi}-${siteCode}`}
                                  className="tabular-nums"
                                  value={site.probingDepthMm}
                                  onChange={(e) =>
                                    handleProbingChange(tooth.toothFdi, siteCode, e.target.value)
                                  }
                                  title="Profundidad de sondaje (mm)"
                                />
                              </label>
                              <label>
                                <span className="visually-hidden">
                                  Margen gingival {tooth.toothFdi} {siteCode} (mm)
                                </span>
                                <input
                                  type="number"
                                  min={-10}
                                  max={15}
                                  className="tabular-nums"
                                  value={site.gingivalMarginMm}
                                  onChange={(e) => {
                                    const parsed = Number.parseInt(e.target.value, 10);
                                    const val = Number.isNaN(parsed)
                                      ? 0
                                      : Math.max(-10, Math.min(15, parsed));
                                    updateSiteField(tooth.toothFdi, siteCode, {
                                      gingivalMarginMm: val,
                                    });
                                  }}
                                  title="Margen gingival (mm, negativo si sobrecrecimiento)"
                                />
                              </label>
                            </div>
                            <div className="perio-cell-meta tabular-nums">
                              <span>NIC {nic}</span>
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
                                aria-pressed={site.bleedingOnProbing}
                                aria-label={`Sangrado ${tooth.toothFdi} ${siteCode}`}
                                onClick={() =>
                                  updateSiteField(tooth.toothFdi, siteCode, {
                                    bleedingOnProbing: !site.bleedingOnProbing,
                                  })
                                }
                              >
                                BOP
                              </button>
                              <button
                                type="button"
                                className="btn perio-flag-btn"
                                aria-pressed={site.suppuration}
                                aria-label={`Supuración ${tooth.toothFdi} ${siteCode}`}
                                onClick={() =>
                                  updateSiteField(tooth.toothFdi, siteCode, {
                                    suppuration: !site.suppuration,
                                  })
                                }
                              >
                                Sup
                              </button>
                              <button
                                type="button"
                                className="btn perio-flag-btn"
                                aria-pressed={site.plaque}
                                aria-label={`Placa ${tooth.toothFdi} ${siteCode}`}
                                onClick={() =>
                                  updateSiteField(tooth.toothFdi, siteCode, {
                                    plaque: !site.plaque,
                                  })
                                }
                              >
                                Pla
                              </button>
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
              {saving ? "Guardando..." : "Guardar periodontograma"}
            </button>
          </div>
        </form>
      ) : loading ? (
        <p className="muted">Cargando registros periodontales...</p>
      ) : validCharts.length === 0 ? (
        <p className="muted">No hay periodontogramas registrados para este paciente.</p>
      ) : (
        <>
          <div className="perio-sessions-bar">
            <div className="clinical-filter" role="group" aria-label="Sesiones periodontales">
              {validCharts.map(({ row, state }) => (
                <button
                  key={state.chartId}
                  type="button"
                  className="btn small-button tabular-nums"
                  aria-pressed={selectedEntry?.state.chartId === state.chartId}
                  onClick={() => setSelectedChartId(state.chartId)}
                >
                  {formatClinicalKnownDate(state.chartedAt, zone)}
                  {row.provisional ? " · Local" : ""}
                </button>
              ))}
            </div>
            {writable && selectedEntry && (
              <div className="group">
                <button
                  type="button"
                  className="btn small-button"
                  onClick={() => openEditEditor(selectedEntry)}
                >
                  Editar sesión
                </button>
                <button
                  type="button"
                  className="btn small-button"
                  onClick={() =>
                    setInvalidatingId((prev) =>
                      prev === selectedEntry.state.chartId ? null : selectedEntry.state.chartId,
                    )
                  }
                >
                  Anular
                </button>
              </div>
            )}
          </div>

          {selectedEntry && invalidatingId === selectedEntry.state.chartId && (
            <div className="care-block">
              <div className="field">
                <label htmlFor={`${panelId}-inv-reason`}>Motivo de anulación</label>
                <input
                  id={`${panelId}-inv-reason`}
                  type="text"
                  value={invalidateReason}
                  onChange={(e) => setInvalidateReason(e.target.value)}
                  placeholder="Explique el motivo"
                />
              </div>
              <div className="group">
                <button
                  type="button"
                  className="btn btn--danger small-button"
                  onClick={() => handleInvalidate(selectedEntry)}
                >
                  Confirmar anulación
                </button>
                <button
                  type="button"
                  className="btn small-button"
                  onClick={() => setInvalidatingId(null)}
                >
                  Cancelar
                </button>
              </div>
            </div>
          )}

          {selectedEntry && (
            <div
              tabIndex={0}
              role="region"
              aria-labelledby={`${panelId}-view-caption`}
              className="perio-table-wrapper"
            >
              <table className="perio-table">
                <caption id={`${panelId}-view-caption`} className="visually-hidden">
                  Detalle del periodontograma seleccionado
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Pieza FDI</th>
                    <th scope="col">Detalles</th>
                    {PERIODONTAL_SITE_ORDER.map((code) => (
                      <th key={code} scope="col">
                        {code}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {selectedEntry.state.teeth.map((tooth) => (
                    <tr key={tooth.toothFdi} className={tooth.isMissing ? "perio-row-missing" : ""}>
                      <th scope="row" className="tabular-nums">
                        {tooth.toothFdi}
                      </th>
                      <td className="tabular-nums">
                        {tooth.isMissing
                          ? "Ausente"
                          : [
                              tooth.isImplant ? "Implante" : "Natural",
                              tooth.mobilityGrade !== null ? `Mov ${tooth.mobilityGrade}` : null,
                              tooth.furcationGrade !== null ? `Furca ${tooth.furcationGrade}` : null,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                      </td>
                      {tooth.isMissing ? (
                        <td colSpan={6} className="muted">
                          Pieza ausente
                        </td>
                      ) : (
                        PERIODONTAL_SITE_ORDER.map((code) => {
                          const s = tooth.sites.find((x) => x.siteCode === code);
                          if (!s) return <td key={code}>—</td>;
                          return (
                            <td
                              key={code}
                              className={
                                s.isActivePocket
                                  ? "perio-cell perio-cell-pocket tabular-nums"
                                  : "perio-cell tabular-nums"
                              }
                            >
                              <div>
                                PS {s.probingDepthMm} · MG {s.gingivalMarginMm}
                              </div>
                              <div>
                                NIC {s.nicMm}
                                {s.isActivePocket ? " · Bolsa" : ""}
                              </div>
                              <div className="muted">
                                {[
                                  s.bleedingOnProbing ? "BOP" : null,
                                  s.suppuration ? "Sup" : null,
                                  s.plaque ? "Pla" : null,
                                ]
                                  .filter(Boolean)
                                  .join(" · ") || "Sin signos"}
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
          )}

          {validCharts.length >= 2 && (
            <section className="care-block" aria-labelledby={`${panelId}-cmp-title`}>
              <div className="clinical-history-head">
                <h4 id={`${panelId}-cmp-title`}>Comparativa longitudinal</h4>
                <button
                  type="button"
                  className="btn small-button"
                  onClick={handleCompare}
                >
                  <ArrowsLeftRight size={16} aria-hidden="true" />
                  Comparar sesiones
                </button>
              </div>
              <div className="clinical-editor-grid">
                <div className="field">
                  <label htmlFor={`${panelId}-baseline`}>Sesión base</label>
                  <select
                    id={`${panelId}-baseline`}
                    value={baselineId}
                    onChange={(e) => setBaselineId(e.target.value)}
                  >
                    {validCharts.map(({ state }) => (
                      <option key={state.chartId} value={state.chartId}>
                        {formatClinicalKnownDate(state.chartedAt, zone)}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor={`${panelId}-current`}>Sesión actual</label>
                  <select
                    id={`${panelId}-current`}
                    value={currentCompareId}
                    onChange={(e) => setCurrentCompareId(e.target.value)}
                  >
                    {validCharts.map(({ state }) => (
                      <option key={state.chartId} value={state.chartId}>
                        {formatClinicalKnownDate(state.chartedAt, zone)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              {compareError && (
                <p className="notice" role="alert">
                  {compareError}
                </p>
              )}
              {comparison && (
                <div className="perio-comparison-result tabular-nums">
                  <p>
                    Δ % BOP: <strong>{comparison.bopPercentDelta}%</strong> · Δ Bolsas ≥ 4 mm:{" "}
                    <strong>{comparison.pocketsGe4MmDelta}</strong> · Piezas comparadas:{" "}
                    <strong>{comparison.teeth.length}</strong>
                  </p>
                </div>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}
