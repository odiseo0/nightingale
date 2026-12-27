import { useCallback, useEffect, useId, useRef, useState } from "react";
import { ArrowRight, CircleNotch, Info, Plus } from "@phosphor-icons/react";
import Select from "../../components/primitives/Select";
import {
  computeLocalGrowth,
  getGrowth,
  type EncounterState,
  type EntityView,
  type GrowthIndicator,
  type GrowthPoint,
  type GrowthReferenceCode,
  type GrowthResponse,
  type MeasurementState,
  type SexAtBirth,
} from "../../shared/api/clinical";
import { ClinicalMeasurementEditorModal } from "./ClinicalMeasurementModals";
import { civilToday } from "../appointments/presentation";
import { clinicalErrorMessage } from "./presentation";
import {
  formatClinicalShortDate,
  type ChartSectionId,
} from "./record-helpers";
import {
  buildGrowthChartGeometry,
  dedupeGrowthAxisTicks,
  GROWTH_INDICATORS,
  hasProvisionalGrowthMeasurements,
  resolvePediatricVisitProfile,
  selectPlotPointsForReference,
  shouldAcceptRemoteGrowth,
  type GrowthXAxisMode,
} from "./pediatric-helpers";
import type { MeasurementKind } from "./visit-helpers";

interface Props {
  patientId: string;
  zone: string;
  birthDate: string | null;
  sexAtBirth?: SexAtBirth | null;
  canWriteMeasurements?: boolean;
  canReadEncounters?: boolean;
  encounters?: EntityView<EncounterState>[];
  measurements?: EntityView<MeasurementState>[];
  hasProvisionalProfile?: boolean;
  onChanged?: () => Promise<void>;
  onJumpToRecord: (section: ChartSectionId, recordId: string) => void;
}

const RELEVANT_GROWTH_KINDS = new Set<MeasurementState["kind"]>([
  "weight",
  "length",
  "height",
  "head_circumference",
]);

function isAuthOrPermissionError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const record = error as { code?: unknown; status?: unknown };
  if (record.status === 401 || record.status === 403) return true;
  if (typeof record.code === "string") {
    const c = record.code.toUpperCase();
    return (
      c === "PERMISSION_DENIED" ||
      c === "ACCESS_DENIED" ||
      c === "UNAUTHORIZED" ||
      c === "FORBIDDEN"
    );
  }
  return false;
}

const REFERENCE_LABELS: Record<GrowthReferenceCode, string> = {
  who2006: "OMS 2006 (0–5 años)",
  who2007: "OMS 2007 (5–19 años)",
  intergrowth21_preterm: "INTERGROWTH-21st Preterm (27–64 sem PMA)",
};

const SHORT_REFERENCE_LABELS: Record<GrowthReferenceCode, string> = {
  who2006: "OMS 2006",
  who2007: "OMS 2007",
  intergrowth21_preterm: "INTERGROWTH-21st",
};

/** Curvas de crecimiento OMS / INTERGROWTH-21st con carga local-first instantánea y bandas P3–P97. */
export default function ClinicalGrowthPanel({
  patientId,
  zone,
  birthDate,
  sexAtBirth = null,
  canWriteMeasurements = false,
  canReadEncounters = false,
  encounters = [],
  measurements = [],
  hasProvisionalProfile = false,
  onChanged,
  onJumpToRecord,
}: Props) {
  const [indicator, setIndicator] = useState<GrowthIndicator>("weight_for_age");
  const [referenceFilter, setReferenceFilter] = useState<"" | GrowthReferenceCode>("");
  const [loading, setLoading] = useState(true);
  const [offlineFallback, setOfflineFallback] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<GrowthResponse | null>(null);
  const [hoveredPointKey, setHoveredPointKey] = useState<string | null>(null);
  const [selectedPointKey, setSelectedPointKey] = useState<string | null>(null);
  const [quickModalOpen, setQuickModalOpen] = useState(false);
  const [quickKind, setQuickKind] = useState<MeasurementKind>("weight");
  const generationRef = useRef(0);
  const prevPatientIdRef = useRef(patientId);
  const refSelectId = useId();
  const visitProfile = resolvePediatricVisitProfile(birthDate, civilToday(zone));
  const hasProvisional =
    hasProvisionalProfile || hasProvisionalGrowthMeasurements(indicator, measurements);
  const growthRevisionKey = measurements
    .filter((row) => {
      const kind = row.provisional?.state.kind ?? row.accepted?.state.kind;
      return Boolean(kind && RELEVANT_GROWTH_KINDS.has(kind));
    })
    .map((row) => {
      const id = row.provisional?.state.measurementId ?? row.accepted?.state.measurementId ?? "";
      return `${id}:${row.accepted?.version ?? ""}:${row.provisional?.operationId ?? ""}`;
    })
    .sort()
    .join("|");

  function openQuickMeasurement(kind: MeasurementKind) {
    setQuickKind(kind);
    setQuickModalOpen(true);
  }

  async function handleQuickSaved(savedKind: MeasurementKind) {
    if (onChanged) {
      await onChanged();
    }

    let nextIndicator = indicator;
    if (
      savedKind === "weight" &&
      (indicator === "length_height_for_age" || indicator === "head_circumference_for_age")
    ) {
      nextIndicator = "weight_for_age";
    } else if (
      (savedKind === "length" || savedKind === "height") &&
      (indicator === "weight_for_age" || indicator === "head_circumference_for_age")
    ) {
      nextIndicator = "length_height_for_age";
    } else if (
      savedKind === "head_circumference" &&
      indicator !== "head_circumference_for_age"
    ) {
      nextIndicator = "head_circumference_for_age";
    }

    if (nextIndicator !== indicator) {
      setIndicator(nextIndicator);
    } else if (!onChanged) {
      await loadGrowth();
    }
  }

  const loadGrowth = useCallback(async () => {
    const gen = ++generationRef.current;
    const switchedPatient = prevPatientIdRef.current !== patientId;
    prevPatientIdRef.current = patientId;
    const opts = {
      includeReferenceBands: true,
      referenceCode: referenceFilter || null,
    };
    setError(null);
    setHoveredPointKey(null);
    setSelectedPointKey(null);
    if (switchedPatient) {
      setData(null);
      setLoading(true);
    }
    let localRes: GrowthResponse | null = null;
    try {
      localRes = await computeLocalGrowth(patientId, indicator, opts);
      if (gen !== generationRef.current) return;
      setData(localRes);
      setOfflineFallback(true);
      setLoading(false);
    } catch {
      // Fallback to remote lookup when local data is unavailable.
    }

    if (!localRes) {
      setLoading(true);
    }

    try {
      const res = await getGrowth(patientId, indicator, opts);
      if (gen !== generationRef.current) return;
      if (shouldAcceptRemoteGrowth(localRes, res, hasProvisional)) {
        setData(res);
        setOfflineFallback(false);
      }
      setError(null);
    } catch (onlineErr: unknown) {
      if (gen !== generationRef.current) return;
      if (isAuthOrPermissionError(onlineErr)) {
        setData(null);
        setError(clinicalErrorMessage(onlineErr));
        return;
      }
      if (!localRes) {
        setData(null);
        setError(clinicalErrorMessage(onlineErr));
      }
    } finally {
      if (gen === generationRef.current) {
        setLoading(false);
      }
    }
  }, [patientId, indicator, referenceFilter, hasProvisional, growthRevisionKey]);

  useEffect(() => {
    void loadGrowth();
    return () => {
      generationRef.current += 1;
    };
  }, [loadGrowth]);

  const meta =
    GROWTH_INDICATORS.find((item) => item.id === indicator) ??
    GROWTH_INDICATORS[0];
  const points = data?.points ?? [];
  const referenceBands = data?.referenceBands ?? [];
  const { plotPoints, plotReferenceCode, mixedReferences } =
    selectPlotPointsForReference(points, data?.referenceCode ?? null, indicator);
  const geometry = buildGrowthChartGeometry(plotPoints, 760, 320, referenceBands);
  const latestPoint = points.length > 0 ? points[points.length - 1] : null;
  const usesPma =
    plotReferenceCode === "intergrowth21_preterm" ||
    referenceFilter === "intergrowth21_preterm";
  const hasPmaWeeks = points.some((pt) => Boolean(pt.postmenstrualWeeks));
  const xAxisMode: GrowthXAxisMode =
    indicator === "weight_for_length" ? "cm" : usesPma ? "pma_days" : "age_days";
  const axisLabel =
    usesPma && indicator !== "weight_for_length"
      ? "Edad postmenstrual (27–64 sem PMA)"
      : meta.axis;
  const refBadgeLabel =
    plotReferenceCode === "intergrowth21_preterm"
      ? "INTERGROWTH-21st"
      : "OMS LMS";
  const noBandsForSelectedPreterm =
    referenceFilter === "intergrowth21_preterm" &&
    !loading &&
    !error &&
    referenceBands.length === 0;
  const missingSex =
    sexAtBirth === null ||
    sexAtBirth === "unknown" ||
    sexAtBirth === "other" ||
    points.some((pt) => /sexo/i.test(pt.limitExplanation ?? ""));
  const showProfileCta =
    !loading && !error && (!birthDate || (missingSex && referenceBands.length === 0));

  const formatPointAge = (pt: GrowthPoint) => {
    const base =
      pt.correctedAgeDays !== null
        ? `${pt.ageDays} d (corregida: ${pt.correctedAgeDays} d)`
        : `${pt.ageDays} d`;
    return pt.postmenstrualWeeks ? `${base} · PMA ${pt.postmenstrualWeeks} sem` : base;
  };

  const activePointKey = hoveredPointKey ?? selectedPointKey;
  const activePoint =
    (activePointKey
      ? plotPoints.find(
          (pt) => `${pt.sourceMeasurementId}-${pt.sourceVersion}` === activePointKey,
        )
      : null) ?? latestPoint;
  const xTicks = geometry ? dedupeGrowthAxisTicks(geometry.xTicks, xAxisMode) : [];
  const hasSummaryMeta = Boolean(
    latestPoint || data?.usesCorrectedAge || data?.velocityGPerDay,
  );

  return (
    <section
      className="pediatric-growth"
      aria-labelledby="pediatric-growth-title"
      aria-busy={loading}
    >
      <div className="pediatric-growth-header">
        <h3 id="pediatric-growth-title" tabIndex={-1}>
          Curvas de crecimiento
        </h3>
        <div className="growth-header-actions">
          {canWriteMeasurements && (
            <div
              className="growth-quick-actions"
              role="group"
              aria-label="Registrar medición rápida"
            >
              <button
                type="button"
                className="btn small-button"
                onClick={() => openQuickMeasurement("weight")}
              >
                <Plus size={14} aria-hidden="true" />
                Peso
              </button>
              <button
                type="button"
                className="btn small-button"
                onClick={() => openQuickMeasurement(visitProfile.defaultHeightMode)}
              >
                <Plus size={14} aria-hidden="true" />
                {visitProfile.defaultHeightMode === "length" ? "Longitud" : "Talla"}
              </button>
              {visitProfile.showHeadCircumferencePrimary && (
                <button
                  type="button"
                  className="btn small-button"
                  onClick={() => openQuickMeasurement("head_circumference")}
                >
                  <Plus size={14} aria-hidden="true" />
                  Perímetro cefálico
                </button>
              )}
              <button
                type="button"
                className="btn small-button"
                title="Registrar temperatura, FC, FR, PA u otra medición"
                aria-label="Registrar otra medición"
                onClick={() =>
                  openQuickMeasurement(
                    visitProfile.showBloodPressurePrimary ? "blood_pressure" : "temperature",
                  )
                }
              >
                <Plus size={14} aria-hidden="true" />
                Otra
              </button>
            </div>
          )}
          <button
            type="button"
            className={canWriteMeasurements ? "btn btn--subtle small-button" : "btn small-button"}
            onClick={() => onJumpToRecord("measurements", "")}
          >
            Ir a Mediciones
            <ArrowRight size={14} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="growth-ref-controls">
        <div
          className="clinical-filter pediatric-tabs"
          role="group"
          aria-label="Indicador de crecimiento"
        >
          {GROWTH_INDICATORS.map((item) => (
            <button
              key={item.id}
              type="button"
              className="btn small-button"
              aria-pressed={item.id === indicator}
              onClick={() => setIndicator(item.id)}
            >
              {item.tab}
            </button>
          ))}
        </div>
        <div className="growth-ref-select">
          <label htmlFor={refSelectId} className="growth-ref-select__label">
            Referencia
          </label>
          <Select
            id={refSelectId}
            className="select"
            value={referenceFilter}
            onChange={(e) =>
              setReferenceFilter(e.target.value as "" | GrowthReferenceCode)
            }
          >
            <option value="">
              {data?.referenceCode
                ? `Automático · ${SHORT_REFERENCE_LABELS[data.referenceCode]}`
                : "Automático"}
            </option>
            <option value="intergrowth21_preterm">
              INTERGROWTH-21st Preterm (27–64 sem)
            </option>
            <option value="who2006">OMS 2006 (0–5 años)</option>
            <option value="who2007">OMS 2007 (5–19 años)</option>
          </Select>
        </div>
      </div>

      {hasSummaryMeta && (
        <div className="pediatric-growth-heading">
          {(data?.usesCorrectedAge || data?.velocityGPerDay) && (
            <div className="pediatric-growth-badges">
              {data.usesCorrectedAge && (
                <span className="badge">Edad gestacional corregida aplicada</span>
              )}
              {data.velocityGPerDay && (
                <span className="badge tabular-nums" data-tone="neutral">
                  Velocidad ponderal: {data.velocityGPerDay} g/día
                </span>
              )}
            </div>
          )}
          {latestPoint && (
            <div className="care-overview">
              <strong>
                {latestPoint.value} {meta.unit}
              </strong>
              <span className="muted">
                {formatClinicalShortDate(latestPoint.measuredAt, zone)} ·{" "}
                {formatPointAge(latestPoint)}
              </span>
            </div>
          )}
        </div>
      )}

      {showProfileCta && (
        <div className="notice growth-cta-notice" role="status">
          <Info size={14} aria-hidden="true" />
          <span>
            {!birthDate && missingSex
              ? "Registra la fecha de nacimiento y el sexo al nacer en Perfil clínico para mostrar las bandas de referencia."
              : !birthDate
                ? "Falta la fecha de nacimiento en el perfil del paciente para calcular la edad exacta y las bandas de referencia."
                : "Registra el sexo al nacer en Perfil clínico para superponer las bandas percentiles OMS."}
          </span>
          <button
            type="button"
            className="btn small-button"
            onClick={() => onJumpToRecord("clinicalProfile", "")}
          >
            Completar Perfil clínico
          </button>
        </div>
      )}

      {noBandsForSelectedPreterm && (
        <p className="notice" role="status">
          INTERGROWTH-21st Preterm aplica únicamente a nacidos prematuros (&lt;37 semanas) en Peso, Longitud y Perímetro cefálico.
        </p>
      )}

      {mixedReferences && plotReferenceCode && (
        <p className="notice" role="status">
          El gráfico muestra solo las tomas de {REFERENCE_LABELS[plotReferenceCode]} para no mezclar días PMA con edad corregida. Todas las tomas permanecen en la tabla.
        </p>
      )}

      {data?.signals && data.signals.length > 0 && (
        <ul className="pediatric-signals" aria-label="Señales informativas de crecimiento">
          {data.signals.map((signal, idx) => (
            <li key={`${signal.code}-${signal.measuredAt ?? idx}`} className="notice" role="status">
              <Info size={14} aria-hidden="true" />
              <span>
                {signal.measuredAt ? (
                  <strong className="tabular-nums">
                    {formatClinicalShortDate(signal.measuredAt, zone)} ·{" "}
                  </strong>
                ) : null}
                {signal.message}
              </span>
            </li>
          ))}
        </ul>
      )}

      {loading ? (
        <p className="muted" role="status">
          <CircleNotch size={14} className="spin" aria-hidden="true" /> Cargando curva…
        </p>
      ) : error ? (
        <div className="od-stack">
          <p className="notice" role="alert">
            {error}
          </p>
          <div>
            <button
              type="button"
              className="btn small-button"
              onClick={() => void loadGrowth()}
            >
              Reintentar
            </button>
          </div>
        </div>
      ) : points.length === 0 && !geometry ? (
        <p className="muted">
          No hay tomas suficientes para graficar este indicador. Registra mediciones del paciente para ver la evolución.
        </p>
      ) : (
        <>
          {points.length === 0 && (
            <p className="muted small">
              Aún no hay mediciones del paciente. Se muestran las bandas de referencia para contextualizar futuras tomas.
            </p>
          )}
          {geometry && (
            <figure
              className="pediatric-figure"
              aria-label={
                offlineFallback
                  ? `${meta.title}: tomas evaluadas localmente (OMS / INTERGROWTH-21st LMS)`
                  : `${meta.title}: curva de crecimiento (${refBadgeLabel})`
              }
            >
              <div className="measurement-plot growth-chart-wrap">
                <svg
                  viewBox="0 0 760 320"
                  focusable="false"
                  role="group"
                  aria-label={`Gráfico de evolución: ${meta.title}`}
                >
                  {geometry.corridors && (
                    <>
                      <polygon
                        className="growth-corridor--outer"
                        points={geometry.corridors.outerPolygon}
                      />
                      <polygon
                        className="growth-corridor--inner"
                        points={geometry.corridors.innerPolygon}
                      />
                    </>
                  )}
                  {geometry.yTicks.map((tick, idx) => (
                    <g key={`y-${idx}`}>
                      <line
                        className="growth-grid"
                        x1={geometry.plotLeft}
                        x2={geometry.plotRight}
                        y1={tick.y}
                        y2={tick.y}
                      />
                      <text
                        className="growth-axis"
                        x={geometry.plotLeft - 8}
                        y={tick.y + 4}
                        textAnchor="end"
                      >
                        {tick.value.toFixed(1)}
                      </text>
                    </g>
                  ))}
                  {xTicks.map((tick, idx) => (
                    <g key={`x-${idx}`}>
                      <line
                        className="growth-grid"
                        x1={tick.x}
                        x2={tick.x}
                        y1={geometry.plotBottom}
                        y2={geometry.plotBottom + 5}
                      />
                      <text
                        className="growth-axis"
                        x={tick.x}
                        y={geometry.plotBottom + 22}
                        textAnchor="middle"
                      >
                        {tick.label}
                      </text>
                    </g>
                  ))}
                  {geometry.bandLines.map((band) => (
                    <g key={band.key}>
                      <polyline
                        className={`growth-band growth-band--${band.key}`}
                        points={band.points}
                      />
                      <text
                        className={`growth-band-label growth-band-label--${band.key}`}
                        x={band.endX + 6}
                        y={band.labelY}
                      >
                        {band.label}
                      </text>
                    </g>
                  ))}
                  {geometry.plotted.length > 1 && (
                    <polyline className="growth-trend" points={geometry.polyline} />
                  )}
                  {geometry.plotted.map((p) => {
                    const key = `${p.point.sourceMeasurementId}-${p.point.sourceVersion}`;
                    const isActive =
                      activePoint &&
                      `${activePoint.sourceMeasurementId}-${activePoint.sourceVersion}` === key;
                    const label = `${formatClinicalShortDate(p.point.measuredAt, zone)}: ${p.point.value} ${meta.unit}${p.point.percentile ? `, percentil ${p.point.percentile}` : ""}`;
                    return (
                      <g
                        key={key}
                        className={`growth-point${isActive ? " is-active" : ""}`}
                        tabIndex={0}
                        aria-label={label}
                        onClick={() => setSelectedPointKey(key)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            setSelectedPointKey(key);
                          }
                        }}
                        onFocus={() => setSelectedPointKey(key)}
                        onMouseEnter={() => setHoveredPointKey(key)}
                        onMouseLeave={() => setHoveredPointKey(null)}
                      >
                        <title>{label}</title>
                        <circle
                          className="growth-point-halo"
                          cx={p.cx}
                          cy={p.cy}
                          r={isActive ? 10 : 7}
                        />
                        <circle
                          cx={p.cx}
                          cy={p.cy}
                          r={isActive ? 5.5 : 4.5}
                          fill="var(--color-accent)"
                        />
                      </g>
                    );
                  })}
                </svg>
              </div>
              {activePoint && (
                <div className="growth-point-detail tabular-nums" aria-live="polite">
                  <strong>
                    {activePoint.value} {meta.unit}
                  </strong>
                  <span>{formatClinicalShortDate(activePoint.measuredAt, zone)}</span>
                  <span className="muted">{formatPointAge(activePoint)}</span>
                  {activePoint.zScore !== null && (
                    <span>
                      Z: {activePoint.zScore}
                      {activePoint.percentile ? ` · P${activePoint.percentile}` : ""}
                    </span>
                  )}
                </div>
              )}
              {geometry.bandLines.length > 0 && (
                <div className="growth-band-legend" role="list" aria-label="Leyenda de curvas de referencia">
                  <span className="growth-band-legend__item" role="listitem">
                    <span className="growth-band-swatch growth-band-swatch--patient" aria-hidden="true" />
                    Paciente
                  </span>
                  <span className="growth-band-legend__item" role="listitem">
                    <span className="growth-band-swatch growth-band-swatch--p50" aria-hidden="true" />
                    P50 (mediana continua)
                  </span>
                  <span className="growth-band-legend__item" role="listitem">
                    <span className="growth-band-swatch growth-band-swatch--inner" aria-hidden="true" />
                    P15 / P85 (guiones)
                  </span>
                  <span className="growth-band-legend__item" role="listitem">
                    <span className="growth-band-swatch growth-band-swatch--outer" aria-hidden="true" />
                    P3 / P97 (punteada)
                  </span>
                </div>
              )}
              <figcaption>
                <span>
                  {axisLabel} · Unidad: {meta.unit}
                </span>
                <span>
                  {points.length}{" "}
                  {offlineFallback
                    ? "tomas evaluadas localmente (OMS / INTERGROWTH-21st LMS)"
                    : "tomas evaluadas"}
                </span>
              </figcaption>
            </figure>
          )}

          <details className="care-disclosure">
            <summary>
              Tabla de puntos y referencias ({points.length})
            </summary>
            <div
              className="pediatric-table-wrap"
              tabIndex={0}
              role="region"
              aria-labelledby="pediatric-growth-table-caption"
            >
              <table className="measurement-table data-table--cards">
                <caption id="pediatric-growth-table-caption" className="sr-only">
                  {meta.title}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Fecha de toma</th>
                    <th scope="col">{hasPmaWeeks ? "Edad / PMA" : "Edad"}</th>
                    {indicator === "weight_for_length" && (
                      <th scope="col">Longitud / talla (cm)</th>
                    )}
                    <th scope="col">Valor ({meta.unit})</th>
                    <th scope="col">Puntaje Z / Referencia</th>
                    <th scope="col">Toma origen</th>
                  </tr>
                </thead>
                <tbody>
                  {points.map((pt) => (
                    <tr key={`${pt.sourceMeasurementId}-${pt.sourceVersion}`}>
                      <th scope="row" className="tabular-nums">{formatClinicalShortDate(pt.measuredAt, zone)}</th>
                      <td data-label={hasPmaWeeks ? "Edad / PMA" : "Edad"} className="tabular-nums">{formatPointAge(pt)}</td>
                      {indicator === "weight_for_length" && (
                        <td data-label="Longitud / talla (cm)" className="tabular-nums">
                          {pt.xUnit === "cm"
                            ? `${pt.xValue} cm`
                            : `${pt.xValue} d (sin talla)`}
                        </td>
                      )}
                      <td data-label={`Valor (${meta.unit})`} className="tabular-nums">
                        <span>
                          {pt.value} {meta.unit}
                          {pt.lengthHeightAdjustmentCm && (
                            <span className="small muted">
                              {" "}
                              (ajuste {Number(pt.lengthHeightAdjustmentCm) > 0 ? "+" : ""}
                              {pt.lengthHeightAdjustmentCm} cm)
                            </span>
                          )}
                        </span>
                      </td>
                      <td data-label="Puntaje Z / Referencia">
                        {pt.zScore !== null
                          ? `Z: ${pt.zScore}${pt.percentile ? ` · P${pt.percentile}` : ""}`
                          : pt.limitExplanation || "Referencia no disponible"}
                      </td>
                      <td data-label="Toma origen">
                        <button
                          type="button"
                          className="btn small-button"
                          onClick={() =>
                            onJumpToRecord("measurements", pt.sourceMeasurementId)
                          }
                        >
                          v{pt.sourceVersion} · Ver toma
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      )}

      {canWriteMeasurements && (
        <ClinicalMeasurementEditorModal
          open={quickModalOpen}
          patientId={patientId}
          zone={zone}
          defaultKind={quickKind}
          encounters={encounters}
          canReadEncounters={canReadEncounters}
          editingRow={null}
          onClose={() => setQuickModalOpen(false)}
          onSaved={handleQuickSaved}
        />
      )}
    </section>
  );
}
