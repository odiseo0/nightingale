import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { safeFormatDateTime } from "../../shared/ui/format";
import { CircleNotch } from "@phosphor-icons/react";
import {
  listAppointments,
  type AppointmentState,
  type BookingContext,
  type EntityRow,
  visibleOf,
} from "../../shared/api/appointments";
import type {
  EntityRow as ScheduleRow,
  ExceptionState,
  RuleState,
} from "../../shared/api/scheduling";
import {
  civilMidnightUtc,
  dayRange,
  errorMessage,
  formatDateLong,
  formatTime,
  formatTimeEnd,
  patientNameOf,
  statusLabel,
} from "./presentation";
import {
  badgeToneForAppointment,
  collectAllPages,
  matchesStatusFilter,
  monthGridDays,
  needsReviewOf,
  windowsForDay,
  type AgendaStatusFilter,
} from "./schedule-view";

interface Props {
  zone: string;
  civil: string;
  today: string;
  statusFilter: AgendaStatusFilter;
  professionalId: string;
  serviceId: string;
  context: BookingContext | null;
  rules: ScheduleRow<RuleState>[];
  exceptions: ScheduleRow<ExceptionState>[];
  refreshNonce?: number;
  onOpenDay: (civil: string) => void;
  onOpenAppointment: (appointmentId: string) => void;
}

function formatShortWeekday(zone: string, civil: string): string {
  const [y, m, d] = civil.split("-").map(Number);
  const raw = safeFormatDateTime(
    new Date(civilMidnightUtc(zone, y, m, d)),
    "es",
    {
      timeZone: zone,
      weekday: "short",
    },
    "",
  ).replace(".", "");
  return raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : raw;
}

export default function MonthPage({
  zone,
  civil,
  today,
  statusFilter,
  professionalId,
  serviceId,
  context,
  rules,
  exceptions,
  refreshNonce = 0,
  onOpenDay,
  onOpenAppointment,
}: Props) {
  const [rows, setRows] = useState<EntityRow<AppointmentState>[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const generation = useRef(0);

  const { monthKey, days } = useMemo(() => monthGridDays(zone, civil), [zone, civil]);

  const load = useCallback(async () => {
    const request = ++generation.current;
    try {
      const from = dayRange(zone, days[0]).from;
      const until = dayRange(zone, days[days.length - 1]).until;
      const page = await collectAllPages((pageNumber, shows) =>
        listAppointments({
          from,
          until,
          page: pageNumber,
          shows,
          ...(professionalId ? { professionalId } : {}),
          ...(serviceId ? { serviceId } : {}),
        }),
      );
      if (request !== generation.current) return;
      setRows(page.items);
      setError(null);
    } catch (loadError: unknown) {
      if (request !== generation.current) return;
      setError(errorMessage(loadError));
    }
  }, [zone, days, professionalId, serviceId, refreshNonce]);

  useEffect(() => {
    void load();
  }, [load]);

  const cells = useMemo(() => {
    const profFilter = professionalId || undefined;
    return days.map((day) => {
      const { from, until } = dayRange(zone, day);
      const fromMs = Date.parse(from);
      const untilMs = Date.parse(until);
      const dateLabel = formatDateLong(zone, day);

      const visits = (rows ?? [])
        .map((row) => ({ row, state: visibleOf(row) }))
        .filter((item): item is { row: EntityRow<AppointmentState>; state: AppointmentState } => {
          if (!item.state) return false;
          if (!matchesStatusFilter(item.state.status, statusFilter)) return false;
          const startMs = Date.parse(item.state.startsAt);
          const endMs = Date.parse(item.state.endsAt);
          return endMs > fromMs && startMs < untilMs;
        })
        .sort((a, b) => a.state.startsAt.localeCompare(b.state.startsAt));

      const isClosed = windowsForDay(zone, day, rules, exceptions, profFilter).windows.length === 0;
      return {
        day,
        dateLabel,
        inMonth: day.startsWith(monthKey),
        isSelected: day === civil,
        isToday: day === today,
        isClosed,
        visits,
      };
    });
  }, [days, zone, rows, statusFilter, professionalId, rules, exceptions, monthKey, civil, today]);

  if (error) {
    return (
      <div className="notice" role="alert">
        <p>No se pudo leer el mes. {error}</p>
        <button type="button" className="btn" onClick={() => void load()}>
          Reintentar
        </button>
      </div>
    );
  }

  if (rows === null) {
    return (
      <div className="state-block" role="status">
        <CircleNotch size={24} className="spin" aria-hidden="true" />
        <p>Cargando el mes…</p>
      </div>
    );
  }

  const weekdayHeaders = days.slice(0, 7).map((day) => formatShortWeekday(zone, day));

  return (
    <div className="month-board" role="group" aria-label="Calendario mensual">
      {weekdayHeaders.map((label, idx) => (
        <div key={idx} className="month-weekday">
          <span className="small">{label}</span>
        </div>
      ))}

      {cells.map((cell) => {
        const count = cell.visits.length;
        const dayLabel = `${cell.dateLabel}, ${count} ${count === 1 ? "cita" : "citas"}. Abrir agenda del día.`;
        const shown = cell.visits.slice(0, 2);
        const remaining = count - shown.length;

        return (
          <div
            key={cell.day}
            className={[
              "month-cell",
              cell.inMonth ? "" : "out-month",
              cell.isSelected ? "selected-day" : "",
            ]
              .filter(Boolean)
              .join(" ")}
          >
            <button
              type="button"
              className="month-date"
              aria-label={dayLabel}
              aria-current={cell.isToday ? "date" : undefined}
              onClick={() => onOpenDay(cell.day)}
            >
              <strong>{Number(cell.day.slice(-2))}</strong>
              {count > 0 && (
                <span className="month-count" aria-hidden="true">
                  {count}
                </span>
              )}
            </button>

            {shown.length > 0 ? (
              <>
                <ul className="month-events" role="list">
                  {shown.map(({ row, state }) => {
                    const patientName = patientNameOf(context, state.patientId);
                    const needsReview = needsReviewOf(row);
                    const tone = badgeToneForAppointment(state.status, needsReview);
                    const startText = formatTime(zone, state.startsAt);
                    const endText = formatTimeEnd(zone, state.endsAt);
                    const statusText = needsReview
                      ? "Revisar horario"
                      : (statusLabel[state.status] ?? state.status);
                    const label = `${patientName}, ${cell.dateLabel}, ${startText} a ${endText}, ${state.serviceName}, ${statusText}`;

                    return (
                      <li key={state.appointmentId}>
                        <button
                          type="button"
                          className="month-appointment"
                          data-tone={tone}
                          aria-label={label}
                          title={label}
                          onClick={() => onOpenAppointment(state.appointmentId)}
                        >
                          <time dateTime={state.startsAt}>{startText}</time>
                          <span className="month-appointment-name">{patientName}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
                {remaining > 0 && (
                  <button
                    type="button"
                    className="btn btn--subtle month-more"
                    onClick={() => onOpenDay(cell.day)}
                  >
                    Ver {remaining} más
                  </button>
                )}
              </>
            ) : (
              cell.isClosed && <small className="month-closed">Cerrado</small>
            )}
          </div>
        );
      })}
    </div>
  );
}
