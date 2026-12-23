import { useCallback, useEffect, useRef, useState } from "react";
import {
  CheckCircle,
  CircleNotch,
  Gauge,
  Heartbeat,
  Info,
  Warning,
  Wind,
} from "@phosphor-icons/react";
import {
  computeLocalPediatricVitals,
  getPediatricVitals,
  type PediatricBpCategory,
  type PediatricVitalsResponse,
  type VitalBoundStatus,
} from "../../shared/api/clinical";
import { clinicalErrorMessage } from "./presentation";
import { shouldAcceptRemotePediatricVitals } from "./pediatric-helpers";
import { formatClinicalKnownDate } from "./record-helpers";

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

interface Props {
  patientId: string;
  zone: string;
}

const VITAL_STATUS_META: Record<
  VitalBoundStatus,
  { label: string; tone: "neutral" | "amber" }
> = {
  within_reference: { label: "Dentro de rango", tone: "neutral" },
  below_reference: { label: "Por debajo del rango", tone: "amber" },
  above_reference: { label: "Sobre el rango", tone: "amber" },
};

const BP_CATEGORY_META: Record<
  PediatricBpCategory,
  { label: string; tone: "neutral" | "amber" }
> = {
  normal: { label: "Normal (AAP 2017)", tone: "neutral" },
  elevated: { label: "Elevada (AAP 2017)", tone: "amber" },
  stage_1_range: { label: "Rango estadio 1 (AAP 2017)", tone: "amber" },
  stage_2_range: { label: "Rango estadio 2 (AAP 2017)", tone: "amber" },
  orientative_under_3y: { label: "Orientativo (<3 años)", tone: "neutral" },
  below_hypotension_threshold: {
    label: "Bajo umbral de hipotensión (informativo)",
    tone: "amber",
  },
  unavailable: { label: "Sin referencia AAP 2017", tone: "neutral" },
};

function StatusIcon({ tone }: { tone: "neutral" | "amber" }) {
  return tone === "amber" ? (
    <Warning size={14} aria-hidden="true" />
  ) : (
    <CheckCircle size={14} aria-hidden="true" />
  );
}

/** Signos vitales pediátricos por edad (FC, FR) y presión arterial AAP 2017. */
export default function ClinicalPediatricVitalsPanel({
  patientId,
  zone,
}: Props) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<PediatricVitalsResponse | null>(null);
  const generationRef = useRef(0);

  const loadVitals = useCallback(async () => {
    const gen = ++generationRef.current;
    setData(null);
    setLoading(true);
    setError(null);
    let localRes: PediatricVitalsResponse | null = null;
    try {
      localRes = await computeLocalPediatricVitals(patientId);
      if (gen !== generationRef.current) return;
      setData(localRes);
      setLoading(false);
    } catch {
      // Fallback to remote lookup when local data is unavailable.
    }

    try {
      const res = await getPediatricVitals(patientId);
      if (gen !== generationRef.current) return;
      if (shouldAcceptRemotePediatricVitals(localRes, res)) {
        setData(res);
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
  }, [patientId]);

  useEffect(() => {
    void loadVitals();
    return () => {
      generationRef.current += 1;
    };
  }, [loadVitals]);

  const hrMeta = data?.heartRate
    ? VITAL_STATUS_META[data.heartRate.status]
    : null;
  const rrMeta = data?.respiratoryRate
    ? VITAL_STATUS_META[data.respiratoryRate.status]
    : null;
  const bpMeta = data?.bloodPressure
    ? BP_CATEGORY_META[data.bloodPressure.category]
    : null;

  return (
    <section
      className="pediatric-vitals"
      aria-labelledby="pediatric-vitals-title"
      aria-busy={loading}
    >
      <div className="pediatric-growth-header">
        <div>
          <h3 id="pediatric-vitals-title" tabIndex={-1}>
            Signos vitales y presión arterial pediátrica
          </h3>
          <p className="muted">
            Rangos orientativos de FC/FR por edad y percentiles AAP 2017 de PA (3–17 años).
          </p>
        </div>
        {data && (
          <span className="badge" data-tone="neutral">
            <Info size={14} aria-hidden="true" />
            {data.referenceVersion}
          </span>
        )}
      </div>

      {loading ? (
        <p className="muted" role="status">
          <CircleNotch size={14} className="spin" aria-hidden="true" /> Evaluando signos vitales pediátricos...
        </p>
      ) : error ? (
        <p className="notice" role="alert">
          {error}
        </p>
      ) : !data || (!data.heartRate && !data.respiratoryRate && !data.bloodPressure) ? (
        <p className="muted">
          No hay tomas recientes de frecuencia cardíaca, respiratoria o presión arterial registradas para evaluar.
        </p>
      ) : (
        <div className="pediatric-vitals-grid">
          {data.heartRate && hrMeta && (
            <article className="pediatric-vital-card">
              <div className="pediatric-vital-head">
                <h4>
                  <Heartbeat size={16} aria-hidden="true" /> Frecuencia cardíaca
                </h4>
                <span className="badge" data-tone={hrMeta.tone}>
                  <StatusIcon tone={hrMeta.tone} />
                  {hrMeta.label}
                </span>
              </div>
              <p className="pediatric-vital-value tabular-nums">
                {data.heartRate.value} {data.heartRate.unit}
              </p>
              <p className="muted tabular-nums">
                Rango {data.heartRate.referenceMin}–{data.heartRate.referenceMax}{" "}
                {data.heartRate.unit} · {data.heartRate.ageGroup}
              </p>
              <p className="pediatric-vital-note">
                {data.heartRate.message}
              </p>
              <p className="muted small">
                Toma: {formatClinicalKnownDate(data.heartRate.measuredAt, zone)}
              </p>
            </article>
          )}

          {data.respiratoryRate && rrMeta && (
            <article className="pediatric-vital-card">
              <div className="pediatric-vital-head">
                <h4>
                  <Wind size={16} aria-hidden="true" /> Frecuencia respiratoria
                </h4>
                <span className="badge" data-tone={rrMeta.tone}>
                  <StatusIcon tone={rrMeta.tone} />
                  {rrMeta.label}
                </span>
              </div>
              <p className="pediatric-vital-value tabular-nums">
                {data.respiratoryRate.value} {data.respiratoryRate.unit}
              </p>
              <p className="muted tabular-nums">
                Rango {data.respiratoryRate.referenceMin}–
                {data.respiratoryRate.referenceMax} {data.respiratoryRate.unit} ·{" "}
                {data.respiratoryRate.ageGroup}
              </p>
              <p className="pediatric-vital-note">
                {data.respiratoryRate.message}
              </p>
              <p className="muted small">
                Toma:{" "}
                {formatClinicalKnownDate(data.respiratoryRate.measuredAt, zone)}
              </p>
            </article>
          )}

          {data.bloodPressure && bpMeta && (
            <article className="pediatric-vital-card">
              <div className="pediatric-vital-head">
                <h4>
                  <Gauge size={16} aria-hidden="true" /> Presión arterial
                </h4>
                <span className="badge" data-tone={bpMeta.tone}>
                  <StatusIcon tone={bpMeta.tone} />
                  {bpMeta.label}
                </span>
              </div>
              <p className="pediatric-vital-value tabular-nums">
                {data.bloodPressure.systolicMmhg ?? "—"} /{" "}
                {data.bloodPressure.diastolicMmhg ?? "—"} mmHg
              </p>
              {(data.bloodPressure.mapMmhg || data.bloodPressure.hypotensionThresholdSbp) && (
                <p className="muted tabular-nums">
                  {data.bloodPressure.mapMmhg
                    ? `PAM calculada: ${data.bloodPressure.mapMmhg} mmHg`
                    : ""}
                  {data.bloodPressure.mapMmhg && data.bloodPressure.hypotensionThresholdSbp
                    ? " · "
                    : ""}
                  {data.bloodPressure.hypotensionThresholdSbp
                    ? `Umbral hipotensión PALS/OMS-OPS: <${data.bloodPressure.hypotensionThresholdSbp} mmHg PAS`
                    : ""}
                </p>
              )}
              {data.bloodPressure.hypotensionSignal && (
                <p className="notice small" role="status">
                  <Warning size={14} aria-hidden="true" />{" "}
                  Señal informativa no bloqueante: PAS por debajo del umbral orientativo de hipotensión
                  {data.bloodPressure.hypotensionThresholdSbp
                    ? ` (<${data.bloodPressure.hypotensionThresholdSbp} mmHg)`
                    : ""}.
                </p>
              )}
              {data.bloodPressure.orientativeRangeSummary && (
                <p className="muted small tabular-nums">
                  {data.bloodPressure.orientativeRangeSummary}
                </p>
              )}
              {data.bloodPressure.p90Sbp && data.bloodPressure.p95Sbp && (
                <p className="muted tabular-nums">
                  Talla P{data.bloodPressure.heightPercentileUsed ?? "—"}
                  {data.bloodPressure.heightPercentileReference
                    ? ` (${data.bloodPressure.heightPercentileReference === "who2007" ? "OMS 2007" : "OMS 2006"})`
                    : ""}{" "}
                  · P90: {data.bloodPressure.p90Sbp}/{data.bloodPressure.p90Dbp} · P95:{" "}
                  {data.bloodPressure.p95Sbp}/{data.bloodPressure.p95Dbp} mmHg
                </p>
              )}
              {data.bloodPressure.referenceNote && (
                <p className="muted small">{data.bloodPressure.referenceNote}</p>
              )}
              <p className="pediatric-vital-note">
                {data.bloodPressure.message}
              </p>
              {data.bloodPressure.limitExplanation && (
                <p className="muted small">
                  {data.bloodPressure.limitExplanation}
                </p>
              )}
              <p className="muted small">
                Toma:{" "}
                {formatClinicalKnownDate(data.bloodPressure.measuredAt, zone)}
              </p>
            </article>
          )}
        </div>
      )}
    </section>
  );
}
