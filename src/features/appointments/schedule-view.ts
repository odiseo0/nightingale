import type {
  AppointmentState,
  AppointmentStatus,
  EntityRow as AppointmentRow,
} from "../../shared/api/appointments";
import type {
  BlockReasonCode,
  BlockState,
  EntityRow as ScheduleRow,
  ExceptionState,
  RuleState,
} from "../../shared/api/scheduling";
import {
  civilMidnightUtc,
  dayRange,
  formatClock24,
  shiftCivil,
} from "./presentation.ts";
import { safeFormatDateTime, safeTimeZone } from "../../shared/ui/format.ts";

export type AgendaView = "day" | "week" | "month";
export type AgendaStatusFilter = "active" | "all" | AppointmentStatus;
export type BadgeTone = "green" | "blue" | "amber" | "red" | "neutral";

export interface MinuteSpan {
  startMin: number;
  endMin: number;
}

export interface DayBlock {
  blockId: string;
  startMin: number;
  endMin: number;
  label: string;
  provisional: boolean;
}

export type TimelineItem =
  | {
      kind: "visit";
      startMin: number;
      endMin: number;
      row: AppointmentRow<AppointmentState>;
      state: AppointmentState;
      needsReview: boolean;
      localPending: boolean;
      tone: BadgeTone;
    }
  | {
      kind: "free";
      startMin: number;
      endMin: number;
    }
  | {
      kind: "break";
      startMin: number;
      endMin: number;
      label: "Fuera de horario";
    }
  | {
      kind: "block";
      blockId: string;
      startMin: number;
      endMin: number;
      label: string;
      provisional: boolean;
    };

export type TimelineEmptyKind = "filtered" | "closed" | "no_visits" | null;

export interface DailyTimelineResult {
  items: TimelineItem[];
  windows: MinuteSpan[];
  closedByException: boolean;
  emptyKind: TimelineEmptyKind;
}

const WEEKDAY_TO_ISO: Record<string, number> = {
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
  Sun: 7,
};

const BLOCK_REASON_LABELS: Record<BlockReasonCode, string> = {
  vacation: "Vacaciones",
  administrative: "Administrativo",
  unavailable: "No disponible",
};

function parseCivil(civil: string): [number, number, number] {
  const [y, m, d] = civil.split("-").map(Number);
  return [y, m, d];
}

function titleCase(text: string): string {
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : text;
}

export function isoWeekdayOf(zone: string, civil: string): number {
  const [y, m, d] = parseCivil(civil);
  const instant = new Date(civilMidnightUtc(zone, y, m, d));
  const short = safeFormatDateTime(
    instant,
    "en-US",
    {
      timeZone: safeTimeZone(zone),
      weekday: "short",
    },
    "Mon",
  );
  return WEEKDAY_TO_ISO[short] ?? 1;
}

export function mondayOfWeek(zone: string, civil: string): string {
  const iso = isoWeekdayOf(zone, civil);
  return shiftCivil(zone, civil, -(iso - 1));
}

export function weekDays(zone: string, civil: string): string[] {
  const mon = mondayOfWeek(zone, civil);
  return Array.from({ length: 7 }, (_, i) => shiftCivil(zone, mon, i));
}

export function shiftMonth(civil: string, deltaMonths: number): string {
  const [y, m, d] = parseCivil(civil);
  const targetZero = m - 1 + deltaMonths;
  const targetDate = new Date(Date.UTC(y, targetZero, 1));
  const targetYear = targetDate.getUTCFullYear();
  const targetMonthZero = targetDate.getUTCMonth();
  const daysInTarget = new Date(Date.UTC(targetYear, targetMonthZero + 1, 0)).getUTCDate();
  const clampedDay = Math.min(d, daysInTarget);
  return `${String(targetYear).padStart(4, "0")}-${String(targetMonthZero + 1).padStart(2, "0")}-${String(clampedDay).padStart(2, "0")}`;
}

export function monthGridDays(zone: string, civil: string): { monthKey: string; days: string[] } {
  const monthKey = civil.slice(0, 7);
  const first = `${monthKey}-01`;
  const [y, m] = parseCivil(first);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const leading = isoWeekdayOf(zone, first) - 1;
  const firstCell = shiftCivil(zone, first, -leading);
  const totalCells = 7 * Math.ceil((leading + daysInMonth) / 7);
  const days = Array.from({ length: totalCells }, (_, i) => shiftCivil(zone, firstCell, i));
  return { monthKey, days };
}

export function formatClockMinute(minute: number): string {
  const clamped = Math.max(0, Math.min(1440, Math.round(minute)));
  if (clamped === 1440) return "24:00";
  const hh = String(Math.floor(clamped / 60)).padStart(2, "0");
  const mm = String(clamped % 60).padStart(2, "0");
  return `${hh}:${mm}`;
}

export function minuteOfInstantInDay(zone: string, civil: string, iso: string): number {
  const { from, until } = dayRange(zone, civil);
  const fromMs = Date.parse(from);
  const untilMs = Date.parse(until);
  const instantMs = Date.parse(iso);
  if (!Number.isFinite(instantMs) || instantMs <= fromMs) return 0;
  if (instantMs >= untilMs) return 1440;
  const clock = formatClock24(zone, iso);
  const parts = /^(\d{2}):(\d{2})$/.exec(clock);
  if (!parts) {
    const raw = Math.round((instantMs - fromMs) / 60_000);
    return Math.max(0, Math.min(1440, raw));
  }
  return Number(parts[1]) * 60 + Number(parts[2]);
}

export function greetingForZone(zone: string, now: Date = new Date()): string {
  const hour = Number(
    safeFormatDateTime(
      now,
      "en-GB",
      {
        timeZone: safeTimeZone(zone),
        hour: "numeric",
        hourCycle: "h23",
      },
      "12",
    ),
  );
  if (hour >= 5 && hour < 12) return "Buenos días";
  if (hour >= 12 && hour < 19) return "Buenas tardes";
  return "Buenas noches";
}

export function formatAgendaHeading(
  view: AgendaView,
  zone: string,
  civil: string,
  today: string,
): string {
  const safeZone = safeTimeZone(zone);
  if (view === "day") {
    const [y, m, d] = parseCivil(civil);
    const formatted = safeFormatDateTime(
      new Date(civilMidnightUtc(safeZone, y, m, d)),
      "es",
      {
        timeZone: safeZone,
        weekday: "long",
        day: "numeric",
        month: "long",
      },
      civil,
    ).replace(",", "");
    return civil === today ? `Hoy, ${formatted}` : titleCase(formatted);
  }
  if (view === "month") {
    const [y, m, d] = parseCivil(civil);
    return titleCase(
      safeFormatDateTime(
        new Date(civilMidnightUtc(safeZone, y, m, d)),
        "es",
        {
          timeZone: safeZone,
          month: "long",
          year: "numeric",
        },
        civil,
      ),
    );
  }
  const dates = weekDays(safeZone, civil);
  const [y0, m0, d0] = parseCivil(dates[0]);
  const [y6, m6, d6] = parseCivil(dates[6]);
  const startLabel = safeFormatDateTime(
    new Date(civilMidnightUtc(safeZone, y0, m0, d0)),
    "es",
    {
      timeZone: safeZone,
      day: "numeric",
      month: "short",
    },
    dates[0],
  );
  const endLabel = safeFormatDateTime(
    new Date(civilMidnightUtc(safeZone, y6, m6, d6)),
    "es",
    {
      timeZone: safeZone,
      day: "numeric",
      month: "short",
      year: "numeric",
    },
    dates[6],
  );
  return `${startLabel} – ${endLabel}`;
}

export function needsReviewOf(row: AppointmentRow<AppointmentState>): boolean {
  return row.operations.some(
    (op) => op.status === "conflict" || op.status === "rejected" || op.status === "review_required",
  );
}

export function isLocalPendingOf(row: AppointmentRow<AppointmentState>): boolean {
  return row.provisional !== null && !needsReviewOf(row);
}

export function badgeToneForAppointment(
  status: AppointmentStatus,
  needsReview: boolean,
): BadgeTone {
  if (needsReview) return "amber";
  switch (status) {
    case "confirmed":
      return "green";
    case "scheduled":
      return "blue";
    case "completed":
      return "neutral";
    case "cancelled":
      return "red";
    case "no_show":
      return "amber";
  }
}

export function matchesStatusFilter(
  status: AppointmentStatus,
  filter: AgendaStatusFilter,
): boolean {
  if (filter === "active") return status !== "cancelled";
  if (filter === "all") return true;
  return status === filter;
}

function visibleScheduleOf<T>(row: ScheduleRow<T>): T | null {
  return row.provisional?.state ?? row.accepted?.state ?? null;
}

function mergeMinuteSpans(spans: MinuteSpan[]): MinuteSpan[] {
  const valid = spans
    .filter((s) => s.endMin > s.startMin)
    .sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin);
  if (!valid.length) return [];
  const merged: MinuteSpan[] = [{ ...valid[0] }];
  for (let i = 1; i < valid.length; i += 1) {
    const prev = merged[merged.length - 1];
    const curr = valid[i];
    if (curr.startMin <= prev.endMin) {
      prev.endMin = Math.max(prev.endMin, curr.endMin);
    } else {
      merged.push({ ...curr });
    }
  }
  return merged;
}

export function windowsForDay(
  zone: string,
  civil: string,
  rules: ScheduleRow<RuleState>[],
  exceptions: ScheduleRow<ExceptionState>[],
  professionalId?: string,
): { windows: MinuteSpan[]; closedByException: boolean } {
  const weekday = isoWeekdayOf(zone, civil);
  const activeRules = rules
    .map(visibleScheduleOf)
    .filter(
      (r): r is RuleState =>
        r !== null &&
        r.status === "active" &&
        (!professionalId || r.professionalId === professionalId),
    );
  const activeExceptions = exceptions
    .map(visibleScheduleOf)
    .filter(
      (e): e is ExceptionState =>
        e !== null &&
        e.status === "active" &&
        e.localDate === civil &&
        (!professionalId || e.professionalId === professionalId),
    );

  const profIds = new Set<string>();
  for (const r of activeRules) profIds.add(r.professionalId);
  for (const e of activeExceptions) profIds.add(e.professionalId);
  if (professionalId) profIds.add(professionalId);

  const collected: MinuteSpan[] = [];
  let closedCount = 0;

  for (const profId of profIds) {
    const profExceptions = activeExceptions.filter((e) => e.professionalId === profId);
    if (profExceptions.some((e) => e.kind === "closed")) {
      closedCount += 1;
      continue;
    }
    const replacements = profExceptions.filter((e) => e.kind === "replacement");
    if (replacements.length > 0) {
      for (const rep of replacements) {
        if (rep.localStartMinute !== null && rep.localEndMinute !== null) {
          collected.push({ startMin: rep.localStartMinute, endMin: rep.localEndMinute });
        }
      }
      continue;
    }
    for (const rule of activeRules) {
      if (rule.professionalId !== profId) continue;
      if (rule.isoWeekday !== weekday) continue;
      if (rule.validFrom > civil) continue;
      if (rule.validUntil && rule.validUntil < civil) continue;
      collected.push({ startMin: rule.localStartMinute, endMin: rule.localEndMinute });
    }
  }

  const windows = mergeMinuteSpans(collected);
  return {
    windows,
    closedByException: windows.length === 0 && closedCount > 0,
  };
}

export function blocksForDay(
  zone: string,
  civil: string,
  blocks: ScheduleRow<BlockState>[],
  professionalId?: string,
  viewerRole?: "owner" | "assistant" | null,
): DayBlock[] {
  const { from, until } = dayRange(zone, civil);
  const fromMs = Date.parse(from);
  const untilMs = Date.parse(until);
  const result: DayBlock[] = [];

  for (const row of blocks) {
    const block = visibleScheduleOf(row);
    if (!block || block.status !== "active") continue;
    if (professionalId && block.professionalId !== professionalId) continue;
    const startMs = Date.parse(block.startsAt);
    const endMs = Date.parse(block.endsAt);
    if (endMs <= fromMs || startMs >= untilMs) continue;
    const startMin = minuteOfInstantInDay(zone, civil, block.startsAt);
    let endMin = minuteOfInstantInDay(zone, civil, block.endsAt);
    if (endMin <= startMin && startMin < 1440) {
      const spanMin = Math.max(
        1,
        Math.round((Math.min(endMs, untilMs) - Math.max(startMs, fromMs)) / 60_000),
      );
      endMin = Math.min(1440, startMin + spanMin);
    }
    if (endMin <= startMin) continue;

    const hideReason = block.blockAccountId === null && viewerRole !== "owner";
    const label =
      hideReason || !block.reasonCode
        ? "Bloqueo de agenda"
        : (BLOCK_REASON_LABELS[block.reasonCode] ?? "Bloqueo de agenda");

    result.push({
      blockId: block.blockId,
      startMin,
      endMin,
      label,
      provisional: row.provisional !== null,
    });
  }

  return result.sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin);
}

export function freeIntervalsForDay(
  windows: MinuteSpan[],
  occupied: MinuteSpan[],
  minDuration: number | null,
): MinuteSpan[] {
  if (minDuration === null || minDuration <= 0) return [];
  const sortedOccupied = mergeMinuteSpans(occupied);
  const free: MinuteSpan[] = [];

  for (const win of windows) {
    let cursor = win.startMin;
    for (const item of sortedOccupied) {
      if (item.startMin >= win.endMin) break;
      if (item.endMin <= cursor) continue;
      if (item.startMin > cursor) {
        free.push({ startMin: cursor, endMin: Math.min(item.startMin, win.endMin) });
      }
      cursor = Math.max(cursor, item.endMin);
    }
    if (cursor < win.endMin) {
      free.push({ startMin: cursor, endMin: win.endMin });
    }
  }

  return free.filter((slot) => slot.endMin - slot.startMin >= minDuration);
}

export function buildDailyTimeline(params: {
  zone: string;
  civil: string;
  appointments: AppointmentRow<AppointmentState>[];
  rules: ScheduleRow<RuleState>[];
  exceptions: ScheduleRow<ExceptionState>[];
  blocks: ScheduleRow<BlockState>[];
  statusFilter: AgendaStatusFilter;
  minServiceDuration: number | null;
  canBook: boolean;
  professionalId?: string;
  viewerRole?: "owner" | "assistant" | null;
}): DailyTimelineResult {
  const {
    zone,
    civil,
    appointments,
    rules,
    exceptions,
    blocks,
    statusFilter,
    minServiceDuration,
    canBook,
    professionalId,
    viewerRole,
  } = params;
  const { from, until } = dayRange(zone, civil);
  const fromMs = Date.parse(from);
  const untilMs = Date.parse(until);

  const dayVisits: Extract<TimelineItem, { kind: "visit" }>[] = [];
  const occupiedVisits: MinuteSpan[] = [];

  for (const row of appointments) {
    const state = row.provisional?.state ?? row.accepted?.state ?? null;
    if (!state) continue;
    if (professionalId && state.professionalId !== professionalId) continue;
    const startMs = Date.parse(state.startsAt);
    const endMs = Date.parse(state.endsAt);
    if (endMs <= fromMs || startMs >= untilMs) continue;

    const startMin = minuteOfInstantInDay(zone, civil, state.startsAt);
    let endMin = minuteOfInstantInDay(zone, civil, state.endsAt);
    if (endMin <= startMin && startMin < 1440 && endMs > startMs) {
      const spanMin = Math.max(
        1,
        Math.round((Math.min(endMs, untilMs) - Math.max(startMs, fromMs)) / 60_000),
      );
      endMin = Math.min(1440, startMin + spanMin);
    }

    if (state.status !== "cancelled") {
      occupiedVisits.push({ startMin, endMin });
    }

    if (matchesStatusFilter(state.status, statusFilter)) {
      const needsReview = needsReviewOf(row);
      dayVisits.push({
        kind: "visit",
        startMin,
        endMin,
        row,
        state,
        needsReview,
        localPending: isLocalPendingOf(row),
        tone: badgeToneForAppointment(state.status, needsReview),
      });
    }
  }

  const { windows, closedByException } = windowsForDay(
    zone,
    civil,
    rules,
    exceptions,
    professionalId,
  );
  const dayBlocks = blocksForDay(zone, civil, blocks, professionalId, viewerRole);

  if (dayVisits.length === 0 && statusFilter !== "active" && statusFilter !== "all") {
    return { items: [], windows, closedByException, emptyKind: "filtered" };
  }
  if (dayVisits.length === 0 && windows.length === 0) {
    return { items: [], windows, closedByException, emptyKind: "closed" };
  }

  const breaks: TimelineItem[] = [];
  for (let i = 1; i < windows.length; i += 1) {
    const startMin = windows[i - 1].endMin;
    const endMin = windows[i].startMin;
    if (endMin > startMin) {
      breaks.push({ kind: "break", startMin, endMin, label: "Fuera de horario" });
    }
  }

  const occupied = occupiedVisits.concat(
    dayBlocks.map((b) => ({ startMin: b.startMin, endMin: b.endMin })),
  );
  const freeSlots: TimelineItem[] = canBook
    ? freeIntervalsForDay(windows, occupied, minServiceDuration).map((slot) => ({
        kind: "free",
        startMin: slot.startMin,
        endMin: slot.endMin,
      }))
    : [];

  const blockItems: TimelineItem[] = dayBlocks.map((b) => ({
    kind: "block",
    blockId: b.blockId,
    startMin: b.startMin,
    endMin: b.endMin,
    label: b.label,
    provisional: b.provisional,
  }));

  const items: TimelineItem[] = [...dayVisits, ...freeSlots, ...breaks, ...blockItems].sort(
    (a, b) => {
      if (a.startMin !== b.startMin) return a.startMin - b.startMin;
      if (a.kind === "visit" && b.kind !== "visit") return -1;
      if (a.kind !== "visit" && b.kind === "visit") return 1;
      return a.endMin - b.endMin;
    },
  );

  return {
    items,
    windows,
    closedByException,
    emptyKind: items.length === 0 ? "no_visits" : null,
  };
}

export async function collectAllPages<T>(
  fetchPage: (page: number, shows: number) => Promise<{ items: T[]; total: number }>,
  shows = 500,
  maxPages = 20,
): Promise<{ items: T[]; total: number }> {
  const items: T[] = [];
  let total = 0;

  for (let page = 1; page <= maxPages; page += 1) {
    const result = await fetchPage(page, shows);
    total = result.total;
    if (result.items.length === 0) break;
    items.push(...result.items);
    if (items.length >= total || result.items.length < shows) break;
  }

  return { items, total: Math.max(total, items.length) };
}
