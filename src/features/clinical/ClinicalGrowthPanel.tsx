import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, CircleNotch, Info } from "@phosphor-icons/react";
import Select from "../../components/primitives/Select";
import {
  computeLocalGrowth,
  getGrowth,
  type GrowthIndicator,
  type GrowthPoint,
  type GrowthReferenceCode,
  type GrowthResponse,
} from "../../shared/api/clinical";
import { clinicalErrorMessage } from "./presentation";
import { formatClinicalKnownDate, type ChartSectionId } from "./record-helpers";
import {
  buildGrowthChartGeometry,
  GROWTH_INDICATORS,
  selectPlotPointsForReference,
} from "./pediatric-helpers";

interface Props {
  patientId: string;
  zone: string;
  birthDate: string | null;
  onJumpToRecord: (section: ChartSectionId, recordId: string) => void;
}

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

/** Vistas de los cinco indicadores de crecimiento con bandas P3–P97 (en línea con respaldo local OMS / INTERGROWTH-21st SHA-256). */
export default function ClinicalGrowthPanel({
  patientId,
  zone,
  birthDate,
  onJumpToRecord,
}: Props) {
  const [indicator, setIndicator] = useState<GrowthIndicator>("weight_for_age");
  const [referenceFilter, setReferenceFilter] = useState<"" | GrowthReferenceCode>("");
  const [loading, setLoading] = useState(true);
  const [offlineFallback, setOfflineFallback] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<GrowthResponse | null>(null);
  const generationRef = useRef(0);

  const loadGrowth = useCallback(async () => {
    const gen = ++generationRef.current;
    const opts = {
      includeReferenceBands: true,
      referenceCode: referenceFilter || null,
    };
    setLoading(true);
    setData(null);
    setError(null);
    setOfflineFallback(false);
    try {
      const res = await getGrowth(patientId, indicator, opts);
      if (gen !== generationRef.current) return;
      setData(res);
    } catch (onlineErr: unknown) {
      if (gen !== generationRef.current) return;
      if (isAuthOrPermissionError(onlineErr)) {
        setData(null);
        setError(clinicalErrorMessage(onlineErr));
        return;
      }
      try {
        const localRes = await computeLocalGrowth(patientId, indicator, opts);
        if (gen !== generationRef.current) return;
        setData(localRes);
        setOfflineFallback(true);
      } catch {
        if (gen !== generationRef.current) return;
        setData(null);
        setError(clinicalErrorMessage(onlineErr));
      }
    } finally {
      if (gen === generationRef.current) {
        setLoading(false);
      }
    }
  }, [patientId, indicator, referenceFilter]);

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
    selectPlotPointsForReference(points, data?.referenceCode ?? null);
  const geometry = buildGrowthChartGeometry(plotPoints, 720, 240, referenceBands);
  const latestPoint = points.length > 0 ? points[points.length - 1] : null;
  const usesPma =
    plotReferenceCode === "intergrowth21_preterm" ||
    referenceFilter === "intergrowth21_preterm";
  const hasPmaWeeks = points.some((pt) => Boolean(pt.postmenstrualWeeks));
  const xUnitLabel =
    indicator === "weight_for_length" ? "cm" : usesPma ? "días PMA" : "días";
  const axisLabel =
    usesPma && indicator !== "weight_for_length"
      ? "Edad postmenstrual (días PMA / 27–64 sem)"
      : meta.axis;
  const refBadgeLabel =
    plotReferenceCode === "intergrowth21_preterm"
      ? "INTERGROWTH-21st SHA-256 verificada"
      : "OMS SHA-256 verificada";
  const noBandsForSelectedPreterm =
    referenceFilter === "intergrowth21_preterm" &&
    !loading &&
    !error &&
    referenceBands.length === 0;
  const formatPointAge = (pt: GrowthPoint) => {
    const base =
      pt.correctedAgeDays !== null
        ? `${pt.ageDays} d (corregida: ${pt.correctedAgeDays} d)`
        : `${pt.ageDays} d`;
    return pt.postmenstrualWeeks ? `${base} · PMA ${pt.postmenstrualWeeks} sem` : base;
  };

  return (
    <section
      className="pediatric-growth"
      aria-labelledby="pediatric-growth-title"
      aria-busy={loading}
    >
      <div className="pediatric-growth-header">
        <div>
          <h3 id="pediatric-growth-title" tabIndex={-1}>
            Curvas de crecimiento
          </h3>
          <p className="muted">
            {offlineFallback
              ? "Evaluación local offline con tablas OMS LMS verificadas (SHA-256). Las tomas siguen disponibles en Mediciones."
              : "Consulta en línea bajo permiso de mediciones, con respaldo local OMS verificado sin conexión."}
          </p>
        </div>
        <button
          type="button"
          className="btn small-button"
          onClick={() => onJumpToRecord("measurements", "")}
        >
          Ir a Mediciones
          <ArrowRight size={14} aria-hidden="true" />
        </button>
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
        <label className="field">
          <span>Referencia</span>
          <Select
            value={referenceFilter}
            onChange={(e) =>
              setReferenceFilter(e.target.value as "" | GrowthReferenceCode)
            }
          >
            <option value="">Automático</option>
            <option value="intergrowth21_preterm">
              INTERGROWTH-21st Preterm (27–64 sem)
            </option>
            <option value="who2006">OMS 2006 (0–5 años)</option>
            <option value="who2007">OMS 2007 (5–19 años)</option>
          </Select>
        </label>
      </div>

      <div className="pediatric-growth-heading">
        <div>
          <h4>{meta.title}</h4>
          <p className="muted">
            {data?.referenceCode
              ? `${REFERENCE_LABELS[data.referenceCode]} · ${data.referenceVersion ?? ""}`
              : data?.referenceVersion
                ? `Referencia ${data.referenceVersion}`
                : "Sin versión de referencia devuelta"}
          </p>
          {(offlineFallback || data?.usesCorrectedAge || data?.velocityGPerDay) && (
            <div className="pediatric-growth-badges">
              {offlineFallback && (
                <span className="badge">Cálculo local offline · {refBadgeLabel}</span>
              )}
              {data?.usesCorrectedAge && (
                <span className="badge">Edad gestacional corregida aplicada</span>
              )}
              {data?.velocityGPerDay && (
                <span className="badge tabular-nums" data-tone="neutral">
                  Velocidad ponderal: {data.velocityGPerDay} g/día
                </span>
              )}
            </div>
          )}
        </div>
        {latestPoint && (
          <div className="care-overview">
            <strong>
              {latestPoint.value} {meta.unit}
            </strong>
            <span className="muted">
              {formatClinicalKnownDate(latestPoint.measuredAt, zone)} ·{" "}
              {formatPointAge(latestPoint)}
            </span>
          </div>
        )}
      </div>

      {!birthDate && (
        <p className="notice">
          Falta la fecha de nacimiento en el perfil del paciente para calcular la edad exacta en la comparación de crecimiento.
        </p>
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
              <span>{signal.message}</span>
            </li>
          ))}
        </ul>
      )}

      {loading ? (
        <p className="muted">
          <CircleNotch size={14} className="spin" aria-hidden="true" /> Consultando indicador en línea...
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
              Reintentar consulta
            </button>
          </div>
        </div>
      ) : points.length === 0 ? (
        <p className="muted">
          {offlineFallback
            ? "No hay tomas locales suficientes para evaluar este indicador. Registra mediciones del paciente para calcularlo offline."
            : "No hay puntos devueltos por la API para este indicador. Registra tomas en Mediciones y sincroniza para ver la serie."}
        </p>
      ) : (
        <>
          {geometry && (
            <figure
              className="pediatric-figure"
              aria-label={
                offlineFallback
                  ? `${meta.title}: puntos evaluados localmente (${refBadgeLabel})`
                  : `${meta.title}: puntos devueltos por Nightingale API`
              }
            >
              <div className="measurement-plot">
                <div className="measurement-axis-y" aria-hidden="true">
                  <span>{geometry.maxVal.toFixed(1)}</span>
                  <span>{geometry.minVal.toFixed(1)}</span>
                </div>
                <svg
                  viewBox="44 0 660 220"
                  focusable="false"
                  role="img"
                  aria-label={`Gráfico de evolución: ${meta.title}`}
                >
                  <line className="growth-grid" x1={52} x2={696} y1={16} y2={16} />
                  <line className="growth-grid" x1={52} x2={696} y1={112} y2={112} />
                  <line className="growth-grid" x1={52} x2={696} y1={208} y2={208} />
                  {geometry.bandLines.map((band) => (
                    <polyline
                      key={band.key}
                      className={`growth-band growth-band--${band.key}`}
                      points={band.points}
                    />
                  ))}
                  {geometry.plotted.length > 1 && (
                    <polyline className="growth-trend" points={geometry.polyline} />
                  )}
                  {geometry.plotted.map((p) => (
                    <circle
                      key={`${p.point.sourceMeasurementId}-${p.point.sourceVersion}`}
                      cx={p.cx}
                      cy={p.cy}
                      r={4.5}
                      fill="var(--color-accent)"
                    />
                  ))}
                </svg>
                <div className="measurement-axis-x" aria-hidden="true">
                  <span>
                    {geometry.minAge} {xUnitLabel}
                  </span>
                  <span>
                    {geometry.maxAge} {xUnitLabel}
                  </span>
                </div>
              </div>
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
                    : "tomas devueltas por la API"}
                </span>
              </figcaption>
            </figure>
          )}

          <details className="care-disclosure" open>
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
                      <th scope="row" className="tabular-nums">{formatClinicalKnownDate(pt.measuredAt, zone)}</th>
                      <td data-label={hasPmaWeeks ? "Edad / PMA" : "Edad"} className="tabular-nums">{formatPointAge(pt)}</td>
                      {indicator === "weight_for_length" && (
                        <td data-label="Longitud / talla (cm)" className="tabular-nums">{pt.xValue} cm</td>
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
    </section>
  );
}
