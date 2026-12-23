import { useEffect, useId, useState } from "react";
import { Link } from "react-router-dom";
import { CalendarPlus, Clock, Info, WarningCircle } from "@phosphor-icons/react";
import {
  evaluateLocalClinicalFollowUpSuggestions,
  type ClinicalFollowUpSuggestion,
} from "../../shared/api/clinical";
import { formatClinicalKnownDate } from "./record-helpers";
import { buildFollowUpBookingHref, FOLLOW_UP_URGENCY_META } from "./specialty-helpers";

interface Props {
  patientId: string;
  zone: string;
  refreshSignal?: number;
}

/**
 * Sugerencias locales de seguimiento Clínica -> Agenda (`4C` / `D43`).
 * Solo genera borradores editables que exigen confirmación explícita en Agenda;
 * no crea citas automáticamente ni expone motivos/diagnósticos clínicos fuera de la ficha.
 */
export default function ClinicalFollowUpSuggestionsPanel({
  patientId,
  zone,
  refreshSignal = 0,
}: Props) {
  const headingId = useId();
  const [suggestions, setSuggestions] = useState<ClinicalFollowUpSuggestion[]>([]);

  useEffect(() => {
    let cancelled = false;
    setSuggestions([]);
    void evaluateLocalClinicalFollowUpSuggestions(patientId)
      .then((res) => {
        if (!cancelled) {
          setSuggestions(Array.isArray(res.suggestions) ? res.suggestions : []);
        }
      })
      .catch(() => {
        if (!cancelled) setSuggestions([]);
      });
    return () => {
      cancelled = true;
    };
  }, [patientId, refreshSignal]);

  if (suggestions.length === 0) {
    return null;
  }

  return (
    <section
      className="clinical-context-group care-overview"
      aria-labelledby={headingId}
    >
      <div className="clinical-history-head">
        <div>
          <h3 id={headingId}>Seguimientos sugeridos para Agenda</h3>
          <p className="small muted ped-dental-prose">
            Sugerencia informativa: abrirá un borrador editable en Agenda y exige confirmación
            explícita.
          </p>
        </div>
      </div>

      <ul className="care-entries">
        {suggestions.map((item) => {
          const meta = FOLLOW_UP_URGENCY_META[item.urgency];
          const UrgencyIcon = item.urgency === "overdue" ? WarningCircle : item.urgency === "upcoming" ? Clock : Info;
          return (
            <li key={item.suggestionKey}>
              <div>
                <div className="group">
                  <span className="badge ped-dental-badge-inline" data-tone={meta.tone}>
                    <UrgencyIcon size={14} aria-hidden="true" />
                    <span>{meta.label}</span>
                  </span>
                  <strong>{item.neutralBookingLabel}</strong>
                </div>
                <div className="small muted tabular-nums">
                  Fecha sugerida: {formatClinicalKnownDate(item.suggestedDate, zone)}
                  {item.suggestedDurationMinutes
                    ? ` · ${item.suggestedDurationMinutes} min`
                    : ""}
                </div>
                <p className="small muted ped-dental-prose">{item.clinicalRationale}</p>
              </div>
              <div className="group">
                <Link
                  className="btn small-button ped-dental-badge-inline"
                  to={buildFollowUpBookingHref(patientId, item)}
                >
                  <CalendarPlus size={14} aria-hidden="true" />
                  <span>Preparar cita en Agenda</span>
                </Link>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
