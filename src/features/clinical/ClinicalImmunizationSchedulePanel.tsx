import { useCallback, useEffect, useRef, useState } from "react";
import {
  CheckCircle,
  CircleNotch,
  Clock,
  Info,
  Syringe,
  Warning,
} from "@phosphor-icons/react";
import {
  evaluateImmunizationSchedule,
  evaluateLocalImmunizationSchedule,
  type ImmunizationScheduleEvaluationResponse,
  type ImmunizationSeriesStatus,
} from "../../shared/api/clinical";
import { clinicalErrorMessage } from "./presentation";

interface Props {
  patientId: string;
}

const SERIES_STATUS_META: Record<
  ImmunizationSeriesStatus,
  { label: string; tone: "neutral" | "amber"; kind: "done" | "warn" | "wait" }
> = {
  complete: { label: "Completo", tone: "neutral", kind: "done" },
  due_now: { label: "Corresponde ahora", tone: "amber", kind: "warn" },
  catch_up_due: { label: "Catch-up (sin reiniciar)", tone: "amber", kind: "warn" },
  upcoming: { label: "Próxima dosis", tone: "neutral", kind: "wait" },
  aged_out: { label: "Fuera de ventana", tone: "neutral", kind: "wait" },
  contraindicated: { label: "Contraindicada", tone: "amber", kind: "warn" },
};

function SeriesIcon({ kind }: { kind: "done" | "warn" | "wait" }) {
  if (kind === "done") return <CheckCircle size={14} aria-hidden="true" />;
  if (kind === "warn") return <Warning size={14} aria-hidden="true" />;
  return <Clock size={14} aria-hidden="true" />;
}

/** Evaluación orientativa del esquema pediátrico de vacunación (CDC CDSi en línea/offline). */
export default function ClinicalImmunizationSchedulePanel({ patientId }: Props) {
  const [loading, setLoading] = useState(true);
  const [offlineFallback, setOfflineFallback] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] =
    useState<ImmunizationScheduleEvaluationResponse | null>(null);
  const generationRef = useRef(0);

  const loadSchedule = useCallback(async () => {
    const gen = ++generationRef.current;
    setLoading(true);
    setError(null);
    setOfflineFallback(false);
    try {
      const res = await evaluateImmunizationSchedule(patientId);
      if (gen !== generationRef.current) return;
      setData(res);
    } catch (onlineErr: unknown) {
      if (gen !== generationRef.current) return;
      try {
        const localRes = await evaluateLocalImmunizationSchedule(patientId);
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
  }, [patientId]);

  useEffect(() => {
    void loadSchedule();
    return () => {
      generationRef.current += 1;
    };
  }, [loadSchedule]);

  return (
    <section
      className="pediatric-immunization-schedule"
      aria-labelledby="pediatric-immunization-schedule-title"
      aria-busy={loading}
    >
      <div className="pediatric-growth-header">
        <div>
          <h3 id="pediatric-immunization-schedule-title" tabIndex={-1}>
            <Syringe size={16} aria-hidden="true" /> Esquema de vacunación (CDC CDSi)
          </h3>
          <p className="muted">
            {offlineFallback
              ? "Evaluación local offline con reglas CDC CDSi (sin reinicio de esquemas, separación de vivas atenuadas y ventana de rotavirus)."
              : "Evaluación orientativa de dosis pendientes y alertas de farmacovigilancia."}
          </p>
        </div>
        {offlineFallback && (
          <span className="badge" data-tone="neutral">
            <Info size={14} aria-hidden="true" />
            Evaluación local offline
          </span>
        )}
      </div>

      {loading ? (
        <p className="muted">
          <CircleNotch size={14} className="spin" aria-hidden="true" /> Evaluando esquema de vacunación...
        </p>
      ) : error ? (
        <p className="notice" role="alert">
          {error}
        </p>
      ) : !data ? (
        <p className="muted">Sin datos de esquema de vacunación.</p>
      ) : (
        <>
          {data.signals.length > 0 && (
            <ul
              className="pediatric-signals"
              aria-label="Avisos de vacunación y farmacovigilancia"
            >
              {data.signals.map((sig, idx) => (
                <li
                  key={`${sig.code}-${sig.antigen ?? idx}`}
                  className="notice"
                  role="status"
                >
                  <Warning size={14} aria-hidden="true" />
                  <span>{sig.message}</span>
                </li>
              ))}
            </ul>
          )}

          <div
            className="pediatric-table-wrap"
            tabIndex={0}
            role="region"
            aria-labelledby="pediatric-immunization-table-caption"
          >
            <table className="measurement-table data-table--cards">
              <caption
                id="pediatric-immunization-table-caption"
                className="sr-only"
              >
                Evaluación orientativa por antígeno del esquema pediátrico
              </caption>
              <thead>
                <tr>
                  <th scope="col">Antígeno</th>
                  <th scope="col">Dosis</th>
                  <th scope="col">Estado</th>
                  <th scope="col">Orientación</th>
                </tr>
              </thead>
              <tbody>
                {data.series.map((item) => {
                  const meta = SERIES_STATUS_META[item.status] ?? {
                    label: item.status || "Pendiente",
                    tone: "neutral" as const,
                    kind: "wait" as const,
                  };
                  return (
                    <tr key={item.antigen}>
                      <th scope="row">{item.label}</th>
                      <td className="tabular-nums" data-label="Dosis">
                        {item.validDosesRecorded}/{item.targetDoses}
                      </td>
                      <td data-label="Estado">
                        <span className="badge" data-tone={meta.tone}>
                          <SeriesIcon kind={meta.kind} />
                          {meta.label}
                        </span>
                      </td>
                      <td data-label="Orientación">{item.note}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
