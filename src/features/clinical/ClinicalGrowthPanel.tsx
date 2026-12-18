import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, CircleNotch, Info } from "@phosphor-icons/react";
import {
  computeLocalGrowth,
  getGrowth,
  type GrowthIndicator,
  type GrowthPoint,
  type GrowthResponse,
} from "../../shared/api/clinical";
import { clinicalErrorMessage } from "./presentation";
import { formatClinicalKnownDate, type ChartSectionId } from "./record-helpers";
import {
  buildGrowthChartGeometry,
  GROWTH_INDICATORS,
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

/** Vistas de los cinco indicadores de crecimiento (en línea con respaldo local OMS SHA-256). */
export default function ClinicalGrowthPanel({
  patientId,
  zone,
  birthDate,
  onJumpToRecord,
}: Props) {
  const [indicator, setIndicator] = useState<GrowthIndicator>("weight_for_age");
  const [loading, setLoading] = useState(true);
  const [offlineFallback, setOfflineFallback] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<GrowthResponse | null>(null);
  const generationRef = useRef(0);

  const loadGrowth = useCallback(async () => {
    const gen = ++generationRef.current;
    setLoading(true);
    setData(null);
    setError(null);
    setOfflineFallback(false);
    try {
      const res = await getGrowth(patientId, indicator);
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
        const localRes = await computeLocalGrowth(patientId, indicator);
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
  }, [patientId, indicator]);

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
  const geometry = buildGrowthChartGeometry(points);
  const latestPoint = points.length > 0 ? points[points.length - 1] : null;
  const xUnitLabel = indicator === "weight_for_length" ? "cm" : "días";
  const formatPointAge = (pt: GrowthPoint) =>
    pt.correctedAgeDays !== null
      ? `${pt.ageDays} d (corregida: ${pt.correctedAgeDays} d)`
      : `${pt.ageDays} d`;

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

      <div className="pediatric-growth-heading">
        <div>
          <h4>{meta.title}</h4>
          <p className="muted">
            {data?.referenceVersion
              ? `Referencia ${data.referenceVersion}`
              : "Sin versión de referencia devuelta"}
          </p>
          {(offlineFallback || data?.usesCorrectedAge || data?.velocityGPerDay) && (
            <div className="pediatric-growth-badges">
              {offlineFallback && (
                <span className="badge">Cálculo local offline · OMS SHA-256 verificada</span>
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
                  ? `${meta.title}: puntos evaluados localmente (OMS LMS)`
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
              <figcaption>
                <span>
                  {meta.axis} · Unidad: {meta.unit}
                </span>
                <span>
                  {points.length}{" "}
                  {offlineFallback
                    ? "tomas evaluadas localmente (OMS LMS)"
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
                    <th scope="col">Edad</th>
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
                      <th scope="row">{formatClinicalKnownDate(pt.measuredAt, zone)}</th>
                      <td data-label="Edad">{formatPointAge(pt)}</td>
                      {indicator === "weight_for_length" && (
                        <td data-label="Longitud / talla (cm)">{pt.xValue} cm</td>
                      )}
                      <td data-label={`Valor (${meta.unit})`}>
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
