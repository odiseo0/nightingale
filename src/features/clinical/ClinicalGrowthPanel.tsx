import { useCallback, useEffect, useState } from "react";
import { ArrowRight, CircleNotch } from "@phosphor-icons/react";
import {
  getGrowth,
  type GrowthIndicator,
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

/** T36 · Vistas en línea de los cuatro indicadores de crecimiento (sin fabricar percentiles ni curvas locales). */
export default function ClinicalGrowthPanel({
  patientId,
  zone,
  birthDate,
  onJumpToRecord,
}: Props) {
  const [indicator, setIndicator] = useState<GrowthIndicator>("weight_for_age");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<GrowthResponse | null>(null);

  const loadGrowth = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await getGrowth(patientId, indicator);
      setData(res);
    } catch (err: unknown) {
      setData(null);
      setError(clinicalErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [patientId, indicator]);

  useEffect(() => {
    void loadGrowth();
  }, [loadGrowth]);

  const meta =
    GROWTH_INDICATORS.find((item) => item.id === indicator) ??
    GROWTH_INDICATORS[0];
  const points = data?.points ?? [];
  const geometry = buildGrowthChartGeometry(points);
  const latestPoint = points.length > 0 ? points[points.length - 1] : null;

  return (
    <section className="pediatric-growth" aria-labelledby="pediatric-growth-title">
      <div className="pediatric-growth-header">
        <div>
          <h3 id="pediatric-growth-title" tabIndex={-1}>
            Crecimiento en línea
          </h3>
          <p className="muted">
            Consulta remota bajo permiso de mediciones. Sin conexión las tomas locales siguen disponibles en Mediciones.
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
              : "Sin versión de referencia devuelta por la API"}
          </p>
        </div>
        {latestPoint && (
          <div className="care-overview">
            <strong>
              {latestPoint.value} {meta.unit}
            </strong>
            <span className="muted">
              {formatClinicalKnownDate(latestPoint.measuredAt, zone)} ·{" "}
              {latestPoint.ageMonths} meses
            </span>
          </div>
        )}
      </div>

      {!birthDate && (
        <p className="notice">
          Falta la fecha de nacimiento en el perfil del paciente para calcular la edad exacta en la comparación de crecimiento.
        </p>
      )}

      {loading ? (
        <p className="muted">
          <CircleNotch size={14} aria-hidden="true" /> Consultando indicador en línea...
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
          No hay puntos devueltos por la API para este indicador. Registra tomas en Mediciones y sincroniza para ver la serie en línea.
        </p>
      ) : (
        <>
          {geometry && (
            <figure
              className="pediatric-figure"
              aria-label={`${meta.title}: puntos devueltos por Nightingale API`}
            >
              <div className="pediatric-plot">
                <svg viewBox="0 0 720 240" aria-hidden="true">
                  <line className="growth-grid" x1={52} x2={696} y1={16} y2={16} />
                  <line className="growth-grid" x1={52} x2={696} y1={112} y2={112} />
                  <line className="growth-grid" x1={52} x2={696} y1={208} y2={208} />
                  <text className="growth-axis" x={44} y={20} textAnchor="end">
                    {geometry.maxVal.toFixed(1)}
                  </text>
                  <text className="growth-axis" x={44} y={208} textAnchor="end">
                    {geometry.minVal.toFixed(1)}
                  </text>
                  <text className="growth-axis" x={52} y={228} textAnchor="start">
                    {geometry.minAge} m
                  </text>
                  <text className="growth-axis" x={696} y={228} textAnchor="end">
                    {geometry.maxAge} m
                  </text>
                  {geometry.plotted.length > 1 && (
                    <polyline className="growth-trend" points={geometry.polyline} />
                  )}
                  {geometry.plotted.map((p) => (
                    <circle
                      key={`${p.point.sourceMeasurementId}-${p.point.sourceVersion}`}
                      cx={p.cx}
                      cy={p.cy}
                      r={4.5}
                      fill="var(--color-accent-primary)"
                    />
                  ))}
                </svg>
              </div>
              <figcaption>
                <span>
                  {meta.axis} · Unidad: {meta.unit}
                </span>
                <span>{points.length} tomas devueltas por la API</span>
              </figcaption>
            </figure>
          )}

          <details className="care-disclosure" open>
            <summary>
              Tabla de puntos y referencias ({points.length})
            </summary>
            <div className="pediatric-table-wrap">
              <table className="measurement-table">
                <caption className="sr-only">{meta.title}</caption>
                <thead>
                  <tr>
                    <th scope="col">Fecha de toma</th>
                    <th scope="col">Edad</th>
                    <th scope="col">Valor ({meta.unit})</th>
                    <th scope="col">Puntaje Z / Referencia</th>
                    <th scope="col">Toma origen</th>
                  </tr>
                </thead>
                <tbody>
                  {points.map((pt) => (
                    <tr key={`${pt.sourceMeasurementId}-${pt.sourceVersion}`}>
                      <td>{formatClinicalKnownDate(pt.measuredAt, zone)}</td>
                      <td>{pt.ageMonths} meses</td>
                      <td>
                        {pt.value} {meta.unit}
                      </td>
                      <td>
                        {pt.zScore !== null
                          ? `Z: ${pt.zScore}`
                          : pt.limitExplanation || "Referencia no disponible"}
                      </td>
                      <td>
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
