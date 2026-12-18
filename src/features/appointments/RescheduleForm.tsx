import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { CircleNotch } from "@phosphor-icons/react";
import DatePicker from "../../components/primitives/DatePicker";
import TimePicker from "../../components/primitives/TimePicker";
import { formatDisplayTime24or12 } from "../../shared/ui/format";
import {
  createAppointment,
  discardAppointmentConflict,
  rescheduleAppointment,
  resolveAppointmentConflictReschedule,
  visibleOf,
  type AppointmentState,
  type EntityRow,
} from "../../shared/api/appointments";
import { getLocalAvailability, type AvailabilityEvaluation } from "../../shared/api/scheduling";
import { needsReviewOf } from "./schedule-view";
import {
  baseOf,
  civilOfInstant,
  dayRange,
  errorMessage,
  formatClock24,
  formatDateFull,
  formatTime,
  formatTimeEnd,
  getDisplayHourFormat,
  mutationErrorMessage,
} from "./presentation";
import {
  computeEndClock,
  parseClockMinute,
  resolveSlotForClock,
  suggestedStartClocks,
} from "./booking-helpers";
import type { AvailabilityState } from "./AvailabilityPicker";

interface Props {
  row: EntityRow<AppointmentState>;
  zone: string;
  patientName: string;
  onCancel: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  onSaved: (newCivil: string, newAppointmentId?: string) => void;
}

/** Formulario canónico de reprogramación (Open Design) para diálogo modal y ruta propia. */
export default function RescheduleForm({
  row,
  zone,
  patientName,
  onCancel,
  onDirtyChange,
  onSaved,
}: Props) {
  const isConflict = needsReviewOf(row) && row.accepted !== null;
  const isProvisionalConflict = needsReviewOf(row) && row.accepted === null;
  const state = isConflict ? row.accepted!.state : visibleOf(row);
  const currentCivil = state ? civilOfInstant(zone, state.startsAt) : "";
  const currentStartClock = state ? formatClock24(zone, state.startsAt) : "";
  const durationMinutes = state
    ? Math.round((Date.parse(state.endsAt) - Date.parse(state.startsAt)) / 60_000)
    : 0;

  const [civil, setCivil] = useState(currentCivil);
  const [startClock, setStartClock] = useState("");
  const [availability, setAvailability] = useState<AvailabilityState>({ status: "idle" });
  const [availabilityKey, setAvailabilityKey] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const generation = useRef(0);
  const savingRef = useRef(false);
  const errorRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    onDirtyChange?.(civil !== currentCivil || startClock !== "");
  }, [civil, currentCivil, startClock, onDirtyChange]);

  const expectedAvailabilityKey =
    state && civil && /^\d{4}-\d{2}-\d{2}$/.test(civil) && durationMinutes > 0
      ? `${state.professionalId}:${state.serviceId}:${civil}:${durationMinutes}`
      : "";

  const loadAvailability = useCallback(async () => {
    if (!state || !civil || !/^\d{4}-\d{2}-\d{2}$/.test(civil) || durationMinutes <= 0) return;
    const targetKey = `${state.professionalId}:${state.serviceId}:${civil}:${durationMinutes}`;
    const request = ++generation.current;
    setAvailability((prev) => (prev.status === "ready" ? prev : { status: "loading" }));
    try {
      const evaluation: AvailabilityEvaluation = await getLocalAvailability({
        professionalId: state.professionalId,
        serviceId: state.serviceId,
        ...dayRange(zone, civil),
        durationMinutes,
      });
      if (request !== generation.current) return;
      setAvailability({ status: "ready", evaluation });
      setAvailabilityKey(targetKey);
    } catch (loadError: unknown) {
      if (request !== generation.current) return;
      setAvailabilityKey("");
      setAvailability({ status: "error", message: errorMessage(loadError) });
    }
  }, [state, civil, zone, durationMinutes]);

  useEffect(() => {
    void loadAvailability();
  }, [loadAvailability]);

  const excludeCurrentClock = civil === currentCivil ? currentStartClock : null;

  const availabilityFresh =
    availability.status === "ready" &&
    expectedAvailabilityKey !== "" &&
    availabilityKey === expectedAvailabilityKey;

  const suggestedTimes = useMemo(() => {
    if (availability.status !== "ready" || durationMinutes <= 0) return [];
    return suggestedStartClocks(
      zone,
      civil,
      availability.evaluation.intervals,
      durationMinutes,
      excludeCurrentClock,
    );
  }, [availability, zone, civil, durationMinutes, excludeCurrentClock]);

  const resolvedSlot = useMemo(() => {
    if (!availabilityFresh || availability.status !== "ready" || !startClock || durationMinutes <= 0) return null;
    return resolveSlotForClock(
      zone,
      civil,
      availability.evaluation.intervals,
      startClock,
      durationMinutes,
    );
  }, [availabilityFresh, availability, startClock, zone, civil, durationMinutes]);

  if (!state) return null;

  const endClock = computeEndClock(startClock, durationMinutes);
  const hourFormat = getDisplayHourFormat();
  const formatClockLabel = (clock: string) => {
    if (!clock) return "—";
    if (clock === "24:00") return "24:00";
    const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(clock);
    if (!match) return clock;
    return formatDisplayTime24or12(Number(match[1]), Number(match[2]), hourFormat);
  };
  const sameAsCurrent = civil === currentCivil && startClock === currentStartClock;

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (savingRef.current || !state) return;

    if (!civil || !/^\d{4}-\d{2}-\d{2}$/.test(civil)) {
      setFormError("Elige una fecha válida.");
      return;
    }
    if (parseClockMinute(startClock) === null) {
      setFormError("Elige una hora de inicio válida.");
      return;
    }
    if (sameAsCurrent) {
      setFormError("Elige un horario distinto al actual.");
      return;
    }
    if (!availabilityFresh) {
      setFormError(
        availability.status === "error"
          ? "No se pudo evaluar la disponibilidad local para esta fecha. Reintenta antes de guardar."
          : "Actualizando disponibilidad para esta fecha. Intenta de nuevo en un momento.",
      );
      return;
    }
    if (!resolvedSlot) {
      setFormError("Ese intervalo está ocupado o queda fuera del horario. Elige otra hora.");
      return;
    }

    savingRef.current = true;
    setSaving(true);
    setFormError(null);
    try {
      let nextAppointmentId: string | undefined;
      if (isConflict && row.accepted) {
        await resolveAppointmentConflictReschedule({
          appointmentId: state.appointmentId,
          acceptedVersion: row.accepted.version,
          startsAt: resolvedSlot.startsAt,
          endsAt: resolvedSlot.endsAt,
        });
      } else if (isProvisionalConflict) {
        const created = await createAppointment({
          patientId: state.patientId,
          professionalId: state.professionalId,
          serviceId: state.serviceId,
          ...(state.responsibleContactId
            ? { responsibleContactId: state.responsibleContactId }
            : {}),
          ...(state.bookingReason ? { bookingReason: state.bookingReason } : {}),
          startsAt: resolvedSlot.startsAt,
          endsAt: resolvedSlot.endsAt,
        });
        nextAppointmentId =
          typeof created.entityKey === "string" ? created.entityKey : undefined;
        await discardAppointmentConflict(state.appointmentId);
      } else {
        await rescheduleAppointment({
          appointmentId: state.appointmentId,
          base: baseOf(row),
          startsAt: resolvedSlot.startsAt,
          endsAt: resolvedSlot.endsAt,
        });
      }
      onDirtyChange?.(false);
      onSaved(civil, nextAppointmentId);
    } catch (saveError: unknown) {
      setFormError(mutationErrorMessage(saveError));
      window.requestAnimationFrame(() => errorRef.current?.focus());
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return (
    <form className="booking-form" noValidate onSubmit={(event) => void handleSubmit(event)}>
      <div className="reschedule-current">
        <dl>
          <dt className="small">Horario actual</dt>
          <dd className="reschedule-current-time">
            <time dateTime={currentCivil}>{formatDateFull(zone, state.startsAt)}</time>
            <strong className="od-nowrap tabular">
              {formatTime(zone, state.startsAt)} – {formatTimeEnd(zone, state.endsAt)}
            </strong>
          </dd>
        </dl>
        <p className="small muted">
          {patientName} · {state.serviceName} · <span className="od-nowrap">{durationMinutes} min</span>
        </p>
      </div>

      <fieldset className="booking-fields">
        <legend>Nuevo horario</legend>

        <div className="field-label">
          <label htmlFor="reschedule-date">Fecha</label>
          <DatePicker
            id="reschedule-date"
            timeZone={zone}
            required
            value={civil}
            onChange={(next) => {
              setFormError(null);
              setCivil(next);
            }}
          />
        </div>

        <div className="booking-availability">
          {availability.status === "loading" && (
            <p className="small muted" role="status">
              <CircleNotch size={16} className="spin" aria-hidden="true" /> Consultando horarios disponibles…
            </p>
          )}

          {availability.status === "error" && (
            <div className="notice" role="alert">
              <p>No se pudo evaluar la disponibilidad local. {availability.message}</p>
              <button type="button" className="btn" onClick={() => void loadAvailability()}>
                Reintentar
              </button>
            </div>
          )}

          {availability.status === "ready" && suggestedTimes.length > 0 && (
            <>
              <p className="booking-suggestion-label small" id="reschedule-suggested-label">
                Horas sugeridas
              </p>
              <div
                className="booking-time-options"
                role="group"
                aria-labelledby="reschedule-suggested-label"
              >
                {suggestedTimes.map((clock) => (
                  <button
                    key={clock}
                    type="button"
                    className="btn booking-time-option tabular"
                    aria-pressed={clock === startClock}
                    onClick={() => {
                      setFormError(null);
                      setStartClock(clock);
                    }}
                  >
                    {formatClockLabel(clock)}
                  </button>
                ))}
              </div>
            </>
          )}

          {availability.status === "ready" && (
            <p
              className={`small muted${suggestedTimes.length > 0 ? " sr-only" : ""}`}
              role="status"
            >
              {suggestedTimes.length > 0
                ? `${suggestedTimes.length} ${suggestedTimes.length === 1 ? "hora sugerida." : "horas sugeridas."}`
                : "No hay otro horario disponible para esta cita en esta fecha. Elige una fecha distinta."}
            </p>
          )}
        </div>

        <div className="field-pair field-pair--clocks">
          <div className="field-label">
            <label htmlFor="reschedule-start">Desde</label>
            <TimePicker
              id="reschedule-start"
              required
              value={startClock}
              onChange={(next) => {
                setFormError(null);
                setStartClock(next);
              }}
            />
          </div>
          <div className="field-label">
            <label htmlFor="reschedule-end">Hasta</label>
            <TimePicker
              id="reschedule-end"
              disabled
              allowEndOfDay
              value={endClock === "24:00" ? "23:59" : endClock}
              onChange={() => {}}
            />
          </div>
        </div>

        {availability.status === "ready" &&
          suggestedTimes.length > 0 &&
          startClock &&
          !resolvedSlot && (
            <p className="small booking-time-message" role="status">
              No hay {durationMinutes} min libres desde las {formatClockLabel(startClock)}. Elige otra hora.
            </p>
          )}
      </fieldset>

      {state.status === "confirmed" && (
        <p className="small muted">
          Al guardar, la cita quedará como Programada y habrá que confirmarla de nuevo.
        </p>
      )}

      {formError && (
        <p ref={errorRef} className="form-error" role="alert" tabIndex={-1}>
          {formError}
        </p>
      )}

      <div className="form-actions">
        <button type="button" className="btn" disabled={saving} onClick={onCancel}>
          Cancelar
        </button>
        <button type="submit" className="btn btn--primary" disabled={saving}>
          {saving ? (
            <>
              <CircleNotch size={16} className="spin" aria-hidden="true" />
              Guardando…
            </>
          ) : (
            "Guardar nuevo horario"
          )}
        </button>
      </div>
    </form>
  );
}
