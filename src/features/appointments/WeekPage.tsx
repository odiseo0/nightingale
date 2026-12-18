import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { safeFormatDateTime } from "../../shared/ui/format";
import { CircleNotch, Plus } from "@phosphor-icons/react";
import {
  listAppointments,
  type AppointmentState,
  type BookingContext,
  type EntityRow,
  visibleOf,
} from "../../shared/api/appointments";
import type {
  BlockState,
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
  assignColumns,
  eventBox,
  visibleMinuteRange,
  WEEK_BASE_END_MINUTE,
  WEEK_BASE_START_MINUTE,
  WEEK_HOUR_HEIGHT,
} from "./week-layout";
import {
  badgeToneForAppointment,
  blocksForDay,
  buildDailyTimeline,
  collectAllPages,
  formatClockMinute,
  freeIntervalsForDay,
  matchesStatusFilter,
  minuteOfInstantInDay,
  needsReviewOf,
  weekDays,
  windowsForDay,
  type AgendaStatusFilter,
  type BadgeTone,
} from "./schedule-view";
import DailyTimeline from "./DailyTimeline";

type WeekColumnItem =
  | {
      kind: "visit";
      key: string;
      startMin: number;
      endMin: number;
      patientName: string;
      serviceName: string;
      statusText: string;
      detail: string;
      tone: BadgeTone;
      provisional: boolean;
      needsReview: boolean;
      appointmentId: string;
    }
  | {
      kind: "free";
      key: string;
      startMin: number;
      endMin: number;
      startLabel: string;
      endLabel: string;
      dateLabel: string;
    };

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
  blocks: ScheduleRow<BlockState>[];
  minServiceDuration: number | null;
  canBook: boolean;
  showProfessional: boolean;
  viewerRole: "owner" | "assistant" | null;
  selectedId: string | null;
  refreshNonce?: number;
  onOpenDay: (civil: string) => void;
  onSelectDate: (civil: string) => void;
  onOpenAppointment: (appointmentId: string) => void;
  onBookSlot: (date: string, start: string, end: string) => void;
  onResetFilter: () => void;
}

const PX_PER_MINUTE = WEEK_HOUR_HEIGHT / 60;
const PHONE_QUERY = "(max-width: 44rem)";
const SCROLL_KEY = "semana:scroll";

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

/** Vista Semana: escala 96 px/hora, bandas de cierre/bloqueo, huecos libres,
 * columnas sin solapamiento en escritorio y selector diario en ancho estrecho. */
export default function WeekPage({
  zone,
  civil,
  today,
  statusFilter,
  professionalId,
  serviceId,
  context,
  rules,
  exceptions,
  blocks,
  minServiceDuration,
  canBook,
  showProfessional,
  viewerRole,
  selectedId,
  refreshNonce = 0,
  onOpenDay,
  onSelectDate,
  onOpenAppointment,
  onBookSlot,
  onResetFilter,
}: Props) {
  const [rows, setRows] = useState<EntityRow<AppointmentState>[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPhone, setIsPhone] = useState(() => window.matchMedia(PHONE_QUERY).matches);
  const generation = useRef(0);
  const scrollRef = useRef<HTMLDivElement>(null);

  const days = useMemo(() => weekDays(zone, civil), [zone, civil]);

  useEffect(() => {
    const media = window.matchMedia(PHONE_QUERY);
    const onChange = () => setIsPhone(media.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    return () => {
      const element = scrollRef.current;
      if (element) sessionStorage.setItem(SCROLL_KEY, String(element.scrollTop));
    };
  }, []);

  useEffect(() => {
    const element = scrollRef.current;
    if (!element || rows === null) return;
    const saved = sessionStorage.getItem(SCROLL_KEY);
    if (saved !== null) {
      sessionStorage.removeItem(SCROLL_KEY);
      element.scrollTop = Number(saved) || 0;
    }
  }, [rows]);

  useEffect(() => {
    const viewport = scrollRef.current;
    if (!viewport || viewport.scrollWidth <= viewport.clientWidth) return;
    const selected = viewport.querySelector<HTMLElement>(".week-heading[data-selected]");
    const corner = viewport.querySelector<HTMLElement>(".week-corner");
    if (!selected || !corner) return;
    const bounds = viewport.getBoundingClientRect();
    const heading = selected.getBoundingClientRect();
    const gutter = corner.offsetWidth;
    if (heading.left < bounds.left + gutter || heading.right > bounds.right) {
      viewport.scrollLeft += heading.left - bounds.left - gutter;
    }
  }, [civil, rows, isPhone]);

  const load = useCallback(async () => {
    const request = ++generation.current;
    try {
      const from = dayRange(zone, days[0]).from;
      const until = dayRange(zone, days[6]).until;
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

  const dayData = useMemo(() => {
    const profFilter = professionalId || undefined;
    return days.map((day) => {
      const { from, until } = dayRange(zone, day);
      const fromMs = Date.parse(from);
      const untilMs = Date.parse(until);
      const dateLabel = formatDateLong(zone, day);

      const { windows } = windowsForDay(zone, day, rules, exceptions, profFilter);
      const dayBlocks = blocksForDay(zone, day, blocks, profFilter, viewerRole);
      const occupiedSpans = dayBlocks.map((b) => ({ startMin: b.startMin, endMin: b.endMin }));
      const items: WeekColumnItem[] = [];
      let displayedCount = 0;

      for (const row of rows ?? []) {
        const state = visibleOf(row);
        if (!state) continue;
        const startMs = Date.parse(state.startsAt);
        const endMs = Date.parse(state.endsAt);
        if (endMs <= fromMs || startMs >= untilMs) continue;

        const startMin = minuteOfInstantInDay(zone, day, state.startsAt);
        const endMin = minuteOfInstantInDay(zone, day, state.endsAt);

        if (state.status !== "cancelled") {
          occupiedSpans.push({ startMin, endMin });
        }
        if (!matchesStatusFilter(state.status, statusFilter)) continue;

        displayedCount += 1;
        const patientName = patientNameOf(context, state.patientId);
        const needsReview = needsReviewOf(row);
        const statusText = needsReview
          ? "Revisar horario"
          : (statusLabel[state.status] ?? state.status);
        const timeRange = `${formatTime(zone, state.startsAt)}–${formatTimeEnd(zone, state.endsAt)}`;
        const detail = `${patientName}, ${dateLabel}, ${timeRange}, ${state.serviceName}, ${statusText}`;

        items.push({
          kind: "visit",
          key: `visit:${state.appointmentId}`,
          startMin,
          endMin,
          patientName,
          serviceName: state.serviceName,
          statusText,
          detail,
          tone: badgeToneForAppointment(state.status, needsReview),
          provisional: false,
          needsReview,
          appointmentId: state.appointmentId,
        });
      }

      const freeSlots = canBook
        ? freeIntervalsForDay(windows, occupiedSpans, minServiceDuration)
        : [];
      for (const slot of freeSlots) {
        const startLabel = formatClockMinute(slot.startMin);
        const endLabel = formatClockMinute(slot.endMin);
        items.push({
          kind: "free",
          key: `free:${day}:${startLabel}-${endLabel}`,
          startMin: slot.startMin,
          endMin: slot.endMin,
          startLabel,
          endLabel,
          dateLabel,
        });
      }

      return { day, dateLabel, windows, dayBlocks, items, displayedCount };
    });
  }, [
    days,
    zone,
    rules,
    exceptions,
    blocks,
    rows,
    statusFilter,
    professionalId,
    viewerRole,
    context,
    canBook,
    minServiceDuration,
  ]);

  const range = useMemo(() => {
    const spans: { startMin: number; endMin: number }[] = [];
    let earliestWindow = Infinity;
    let latestWindow = -Infinity;
    for (const d of dayData) {
      for (const w of d.windows) {
        spans.push(w);
        earliestWindow = Math.min(earliestWindow, w.startMin);
        latestWindow = Math.max(latestWindow, w.endMin);
      }
      for (const b of d.dayBlocks) spans.push({ startMin: b.startMin, endMin: b.endMin });
      for (const item of d.items) spans.push({ startMin: item.startMin, endMin: item.endMin });
    }
    const baseStart = Number.isFinite(earliestWindow)
      ? Math.floor(earliestWindow / 60) * 60
      : WEEK_BASE_START_MINUTE;
    const baseEnd = Number.isFinite(latestWindow)
      ? Math.max(baseStart + 60, Math.ceil(latestWindow / 60) * 60)
      : WEEK_BASE_END_MINUTE;
    return visibleMinuteRange(spans, baseStart, baseEnd);
  }, [dayData]);

  const bodyHeight = (range.endMinute - range.startMinute) * PX_PER_MINUTE;
  const hours = Array.from(
    { length: (range.endMinute - range.startMinute) / 60 },
    (_, i) => range.startMinute / 60 + i,
  );

  const phoneTimeline = useMemo(() => {
    if (!isPhone) return null;
    return buildDailyTimeline({
      zone,
      civil,
      appointments: rows ?? [],
      rules,
      exceptions,
      blocks,
      statusFilter,
      minServiceDuration,
      canBook,
      professionalId: professionalId || undefined,
      viewerRole,
    });
  }, [
    isPhone,
    zone,
    civil,
    rows,
    rules,
    exceptions,
    blocks,
    statusFilter,
    minServiceDuration,
    canBook,
    professionalId,
    viewerRole,
  ]);

  if (error) {
    return (
      <div className="notice" role="alert">
        <p>No se pudo leer la semana. {error}</p>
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
        <p>Cargando la semana…</p>
      </div>
    );
  }

  if (isPhone && phoneTimeline) {
    return (
      <section className="phone-week" aria-labelledby="phone-week-title">
        <div className="phone-week-days" role="group" aria-label="Días de la semana">
          {dayData.map((d) => {
            const countLabel = `${d.dateLabel} · ${d.displayedCount} ${d.displayedCount === 1 ? "cita" : "citas"}`;
            return (
              <button
                key={d.day}
                type="button"
                className="btn btn--subtle phone-week-day"
                aria-label={countLabel}
                aria-pressed={d.day === civil}
                aria-current={d.day === today ? "date" : undefined}
                onClick={() => onSelectDate(d.day)}
              >
                <span>{formatShortWeekday(zone, d.day)}</span>
                <strong>{Number(d.day.slice(-2))}</strong>
                <span className="phone-week-count">{d.displayedCount || ""}</span>
              </button>
            );
          })}
        </div>
        <h2 id="phone-week-title" className="phone-week-title">
          {formatDateLong(zone, civil)}
        </h2>
        <DailyTimeline
          timeline={phoneTimeline}
          context={context}
          selectedId={selectedId}
          showProfessional={showProfessional}
          onOpenAppointment={onOpenAppointment}
          onBookSlot={(start, end) => onBookSlot(civil, start, end)}
          onResetFilter={onResetFilter}
        />
      </section>
    );
  }

  return (
    <div
      className="table-scroll table-scroll--week"
      role="region"
      aria-label="Agenda semanal"
      tabIndex={0}
      ref={scrollRef}
    >
      <div className="week-grid">
        <div className="week-corner">Hora</div>
        {dayData.map((d) => (
          <button
            key={d.day}
            type="button"
            className="week-heading"
            aria-label={`Abrir agenda del ${d.dateLabel}`}
            aria-current={d.day === today ? "date" : undefined}
            data-selected={d.day === civil || undefined}
            onClick={() => onOpenDay(d.day)}
          >
            <span>{formatShortWeekday(zone, d.day)}</span>
            <strong>{Number(d.day.slice(-2))}</strong>
          </button>
        ))}

        <div className="week-hours" style={{ height: bodyHeight }} aria-hidden="true">
          {hours.map((hour) => (
            <span
              key={hour}
              className="week-hour-label num"
              style={{ top: (hour * 60 - range.startMinute) * PX_PER_MINUTE }}
            >
              {String(hour).padStart(2, "0")}:00
            </span>
          ))}
        </div>

        {dayData.map((d) => {
          const closedBands: { startMin: number; endMin: number; label: string }[] = [];
          let cursor = range.startMinute;
          for (const win of d.windows) {
            if (win.endMin <= range.startMinute) continue;
            if (win.startMin >= range.endMinute) break;
            if (cursor < win.startMin) {
              closedBands.push({
                startMin: cursor,
                endMin: Math.min(win.startMin, range.endMinute),
                label: d.windows.length ? "Fuera de horario" : "Cerrado",
              });
            }
            cursor = Math.max(cursor, Math.min(win.endMin, range.endMinute));
          }
          if (cursor < range.endMinute) {
            closedBands.push({
              startMin: cursor,
              endMin: range.endMinute,
              label: d.windows.length ? "Fuera de horario" : "Cerrado",
            });
          }

          const placed = assignColumns(d.items);

          return (
            <div
              key={d.day}
              className="week-day-body"
              style={{ height: bodyHeight }}
              role="group"
              aria-label={d.dateLabel}
            >
              {closedBands.map((band) => {
                const box = eventBox(band.startMin, band.endMin, range);
                if (box.height <= 0) return null;
                return (
                  <div
                    key={`closed:${d.day}:${band.startMin}`}
                    className="week-closed"
                    style={{ top: box.top, height: box.height }}
                  >
                    <span>{band.label}</span>
                  </div>
                );
              })}

              {d.dayBlocks.map((block) => {
                const box = eventBox(block.startMin, block.endMin, range);
                if (box.height <= 0) return null;
                return (
                  <div
                    key={`block:${block.blockId}:${block.startMin}`}
                    className="week-closed week-blocked"
                    style={{ top: box.top, height: box.height }}
                    title={block.label}
                  >
                    <span>{block.label}</span>
                  </div>
                );
              })}

              {placed.map(({ item, column, columns }) => {
                const box = eventBox(item.startMin, item.endMin, range);
                const width = 100 / columns;
                const inset = box.height < 18 ? 0 : box.height < 28 ? 1 : 2;
                const style = {
                  top: box.top + inset,
                  height: Math.max(box.height - inset * 2, Math.min(box.height, 16)),
                  left: `calc(${width * column}% + 2px)`,
                  width: `calc(${width}% - 4px)`,
                };

                if (item.kind === "free") {
                  return (
                    <button
                      key={item.key}
                      type="button"
                      className="week-slot"
                      style={style}
                      aria-label={`Reservar el ${item.dateLabel} de ${item.startLabel} a ${item.endLabel}`}
                      onClick={() => onBookSlot(d.day, item.startLabel, item.endLabel)}
                    >
                      <span className="week-slot-title">
                        <Plus size={14} aria-hidden="true" />
                        <span>Libre</span>
                      </span>
                      <span className="week-event-text">{item.startLabel}</span>
                    </button>
                  );
                }

                const duration = item.endMin - item.startMin;
                const isBrief = duration < 25;
                return (
                  <button
                    key={item.key}
                    type="button"
                    className={isBrief ? "week-event week-event--brief" : "week-event"}
                    data-tone={item.tone}
                    style={style}
                    aria-label={item.detail}
                    title={item.detail}
                    onClick={() => onOpenAppointment(item.appointmentId)}
                  >
                    <span className="week-card-name">{item.patientName}</span>
                    {isBrief ? (
                      <time className="week-event-time" dateTime={formatClockMinute(item.startMin)}>
                        {formatClockMinute(item.startMin)}
                      </time>
                    ) : (
                      <span className="week-event-text">
                        {formatClockMinute(item.startMin)} – {formatClockMinute(item.endMin)}
                      </span>
                    )}
                    {duration >= 45 && (
                      <span className="week-event-status">{item.statusText}</span>
                    )}
                  </button>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}
