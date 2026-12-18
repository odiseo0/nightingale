import { useEffect, useState } from "react";
import { CaretDown, CaretUp, Info, ShieldCheck, WarningCircle } from "@phosphor-icons/react";
import {
  evaluateLocalDentalSystemicCrossCheck,
  type DentalSystemicCrossCheckResult,
} from "../../shared/api/clinical";

interface Props {
  patientId: string;
  refreshSignal?: number;
  plannedProcedure?: string | null;
  plannedAnalgesic?: string | null;
  plannedDurationDays?: number | null;
}

const SECTION_LABELS: Record<string, string> = {
  allergies: "Alergias",
  declared_medications: "Medicamentos declarados",
  conditions: "Condiciones",
  antecedents: "Antecedentes",
  prescription_plan: "Plan analgésico",
};

/**
 * Informative, non-blocking local dental systemic cross-check banner (`SC-O03` / `D40`).
 * Never blocks odontogram, periodontogram, sessions, or document creation.
 */
export default function ClinicalDentalSystemicBanner({
  patientId,
  refreshSignal = 0,
  plannedProcedure = null,
  plannedAnalgesic = null,
  plannedDurationDays = null,
}: Props) {
  const [result, setResult] = useState<DentalSystemicCrossCheckResult | null>(null);
  const [expanded, setExpanded] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setResult(null);
    if (!patientId) return;
    const timer = window.setTimeout(() => {
      void evaluateLocalDentalSystemicCrossCheck(patientId, {
        plannedProcedure,
        plannedAnalgesic,
        plannedDurationDays,
      })
        .then((res) => {
          if (!cancelled) {
            setResult(res);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setResult(null);
          }
        });
    }, plannedAnalgesic || plannedProcedure ? 150 : 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [patientId, refreshSignal, plannedProcedure, plannedAnalgesic, plannedDurationDays]);

  if (!result) {
    return null;
  }

  const alertCount = result.alerts.length;
  const missingCount = result.missingReadSections.length;

  if (alertCount === 0 && missingCount === 0) {
    return (
      <div className="notice small" role="status" aria-label="Cruce sistémico odontológico">
        <ShieldCheck size={16} aria-hidden="true" />{" "}
        <span>
          Cruce sistémico local sin alertas activas en alergias, medicamentos, condiciones ni antecedentes.
        </span>
      </div>
    );
  }

  return (
    <section
      className="notice"
      aria-label="Cruce sistémico odontológico informativo"
    >
      <div className="cd-section-head">
        <div className="group">
          {alertCount > 0 ? (
            <WarningCircle size={18} aria-hidden="true" />
          ) : (
            <Info size={18} aria-hidden="true" />
          )}
          <div>
            <strong>
              Cruce sistémico local{" "}
              <span className="badge tabular-nums" data-tone={alertCount > 0 ? "amber" : "neutral"}>
                {alertCount} {alertCount === 1 ? "señal" : "señales"}
              </span>
            </strong>
            <p className="small muted">
              Aviso informativo no bloqueante: revise el contexto sistémico antes de procedimientos o prescripciones.
            </p>
          </div>
        </div>

        <button
          type="button"
          className="btn btn--subtle small-button"
          aria-expanded={expanded}
          onClick={() => setExpanded((prev) => !prev)}
        >
          {expanded ? <CaretUp size={14} aria-hidden="true" /> : <CaretDown size={14} aria-hidden="true" />}
          {expanded ? "Ocultar detalle" : "Ver detalle"}
        </button>
      </div>

      {expanded && (
        <div className="cd-panel-body">
          {alertCount > 0 && (
            <ul className="cd-rx-list">
              {result.alerts.map((alert) => (
                <li key={`${alert.code}-${alert.sourceSection}`} className="cd-rx-item">
                  <div className="group">
                    <span
                      className="badge"
                      data-tone={alert.severity === "warning" ? "amber" : "blue"}
                    >
                      {alert.severity === "warning" ? (
                        <WarningCircle size={14} aria-hidden="true" />
                      ) : (
                        <Info size={14} aria-hidden="true" />
                      )}
                      {alert.severity === "warning" ? "Precaución" : "Informativo"}
                    </span>
                    <span className="small muted">
                      Fuente: {SECTION_LABELS[alert.sourceSection] ?? alert.sourceSection}
                      {alert.matchedTerms.length > 0
                        ? ` (${alert.matchedTerms.join(", ")})`
                        : ""}
                    </span>
                  </div>
                  <p className="small">{alert.message}</p>
                </li>
              ))}
            </ul>
          )}

          {missingCount > 0 && (
            <p className="small muted" role="status">
              Secciones no evaluadas por permisos de lectura:{" "}
              {result.missingReadSections
                .map((sec) => SECTION_LABELS[sec] ?? sec)
                .join(", ")}
              .
            </p>
          )}
        </div>
      )}
    </section>
  );
}
