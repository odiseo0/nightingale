import { useRef, useState, type MutableRefObject } from "react";
import { CircleNotch, Clock, Plus } from "@phosphor-icons/react";
import {
  completeAppointment,
  confirmAppointment,
  startAppointmentConsultation,
  type BookingContext,
} from "../../shared/api/appointments";
import { avatarToneFor, initialsFor } from "../../app/navigation";
import {
  resolveQuickTimelineAction,
  type QuickTimelineActionKind,
} from "./appointment-helpers";
import {
  arrivalBadgeTone,
  arrivalStatusLabel,
  baseOf,
  mutationErrorMessage,
  patientNameOf,
  statusLabel,
} from "./presentation";
import { formatClockMinute, type DailyTimelineResult } from "./schedule-view";

interface Props {
  timeline: DailyTimelineResult;
  context: BookingContext | null;
  selectedId: string | null;
  showProfessional: boolean;
  rowRefs?: MutableRefObject<Map<string, HTMLButtonElement>>;
  onOpenAppointment: (appointmentId: string) => void;
  onBookSlot: (start: string, end: string) => void;
  onResetFilter: () => void;
  onQuickMutated?: (message: string) => void;
  onQuickError?: (message: string) => void;
}

const QUICK_ACTION_LABELS: Record<QuickTimelineActionKind, string> = {
  confirm: "Confirmar",
  start_consultation: "Iniciar",
  attend: "Atendida",
};

export default function DailyTimeline({
  timeline,
  context,
  selectedId,
  showProfessional,
  rowRefs,
  onOpenAppointment,
  onBookSlot,
  onResetFilter,
  onQuickMutated,
  onQuickError,
}: Props) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const busyRef = useRef(false);

  if (timeline.emptyKind === "filtered") {
    return (
      <div className="empty">
        <h3>No hay citas con este estado</h3>
        <p className="muted">Cambia el filtro para ver el resto de la agenda.</p>
        <button type="button" className="btn" onClick={onResetFilter}>
          Ver citas activas
        </button>
      </div>
    );
  }

  if (timeline.emptyKind === "closed") {
    return (
      <div className="empty">
        <h3>Consulta cerrada</h3>
        <p className="muted">
          {timeline.closedByException
            ? "Este día figura como cerrado en las excepciones de horario."
            : "Este día queda fuera del horario de atención."}
        </p>
      </div>
    );
  }

  if (timeline.emptyKind === "no_visits") {
    return (
      <div className="empty">
        <h3>Día sin citas</h3>
        <p className="muted">No hay citas en la fecha elegida.</p>
      </div>
    );
  }

  const nowMs = Date.now();

  async function runQuickAction(
    appointmentId: string,
    action: QuickTimelineActionKind,
    row: Extract<DailyTimelineResult["items"][number], { kind: "visit" }>["row"],
  ) {
    if (busyRef.current || busyId !== null) return;
    busyRef.current = true;
    setBusyId(appointmentId);
    try {
      const base = baseOf(row);
      if (action === "confirm") {
        await confirmAppointment(appointmentId, base);
      } else if (action === "start_consultation") {
        await startAppointmentConsultation(appointmentId, base);
      } else {
        await completeAppointment({ appointmentId, base });
      }
      onQuickMutated?.("Cita guardada.");
    } catch (error: unknown) {
      onQuickError?.(mutationErrorMessage(error));
    } finally {
      busyRef.current = false;
      setBusyId(null);
    }
  }

  return (
    <ol className="timeline" role="list" aria-label="Citas e intervalos por hora">
      {timeline.items.map((item) => {
        const startLabel = formatClockMinute(item.startMin);
        const endLabel = formatClockMinute(item.endMin);

        if (item.kind === "visit") {
          const { row, state, needsReview, tone } = item;
          const patientName = patientNameOf(context, state.patientId);
          const initials = initialsFor(patientName);
          const avatarTone = avatarToneFor(state.patientId);
          const badgeText = needsReview
            ? "Revisar horario"
            : (statusLabel[state.status] ?? state.status);
          const isSelected = selectedId === state.appointmentId;
          const quickAction = onQuickMutated
            ? resolveQuickTimelineAction({
                status: state.status,
                arrivalStatus: state.arrivalStatus,
                startsAt: state.startsAt,
                needsReview,
                nowMs,
              })
            : null;
          const isBusy = busyId === state.appointmentId;

          return (
            <li key={`visit:${state.appointmentId}`} className="time-row">
              <time className="time-label" dateTime={startLabel}>
                {startLabel}
              </time>
              <div className="time-row-visit">
                <button
                  type="button"
                  id={`visit-${state.appointmentId}`}
                  ref={(element) => {
                    if (!rowRefs) return;
                    if (element) rowRefs.current.set(state.appointmentId, element);
                    else rowRefs.current.delete(state.appointmentId);
                  }}
                  className={`event${isSelected ? " is-selected" : ""}`}
                  aria-current={isSelected ? "true" : undefined}
                  onClick={() => onOpenAppointment(state.appointmentId)}
                >
                  <span className="avatar" data-tone={avatarTone} aria-hidden="true">
                    {initials}
                  </span>
                  <span>
                    <span className="event-title">{patientName}</span>
                    <span className="event-meta">
                      <span>{state.serviceName}</span>
                      <span>· Hasta {endLabel}</span>
                      {showProfessional && <span>· {state.professionalName}</span>}
                    </span>
                  </span>
                  <span className="event-badges">
                    <span className="badge" data-tone={tone}>
                      {badgeText}
                    </span>
                    {!needsReview && state.arrivalStatus !== "not_arrived" && (
                      <span
                        className="badge"
                        data-tone={arrivalBadgeTone(state.arrivalStatus)}
                      >
                        {arrivalStatusLabel[state.arrivalStatus] ?? state.arrivalStatus}
                      </span>
                    )}
                  </span>
                </button>
                {quickAction && (
                  <button
                    type="button"
                    className="btn btn--subtle small-button event-quick-action"
                    disabled={busyId !== null}
                    aria-label={`${QUICK_ACTION_LABELS[quickAction]} cita de ${patientName}`}
                    onClick={() => void runQuickAction(state.appointmentId, quickAction, row)}
                  >
                    {isBusy ? (
                      <CircleNotch size={14} className="spin" aria-hidden="true" />
                    ) : (
                      QUICK_ACTION_LABELS[quickAction]
                    )}
                  </button>
                )}
              </div>
            </li>
          );
        }

        if (item.kind === "free") {
          return (
            <li key={`free:${startLabel}-${endLabel}`} className="time-row">
              <time className="time-label" dateTime={startLabel}>
                {startLabel}
              </time>
              <button
                type="button"
                className="slot"
                aria-label={`Reservar de ${startLabel} a ${endLabel}`}
                onClick={() => onBookSlot(startLabel, endLabel)}
              >
                <span className="slot-label">
                  <Plus size={16} aria-hidden="true" />
                  Horario libre
                </span>
                <span className="from">Hasta {endLabel}</span>
              </button>
            </li>
          );
        }

        return (
          <li key={`${item.kind}:${startLabel}-${endLabel}`} className="time-row">
            <time className="time-label" dateTime={startLabel}>
              {startLabel}
            </time>
            <div className="blocked">
              <span className="blocked-label">
                <Clock size={16} aria-hidden="true" />
                {item.label}
              </span>
              <span className="muted">Hasta {endLabel}</span>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
