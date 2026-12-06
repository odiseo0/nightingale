import type { ProfileState, ServiceOfferView } from "../../shared/api/appointments";
import { formatClockMinute, minuteOfInstantInDay } from "./schedule-view.ts";

export const BOOKING_DRAFT_KEY = "cita:borrador";
export const AGENDA_STATE_KEY = "agenda:estado";
export const AGENDA_MESSAGE_KEY = "agenda:mensaje";
export const EDITOR_MESSAGE_KEY = "cita:mensaje";

export interface BookingDraft {
  offerKey?: string | null;
  civil?: string | null;
  startClock?: string | null;
  slot?: { startsAt: string; endsAt: string } | null;
  responsibleId?: string | null;
  bookingReason?: string;
  fromAgenda?: boolean;
}

export interface AvailabilityInterval {
  startsAt: string;
  endsAt: string;
}

/** Convierte una hora HH:MM en minutos desde medianoche, o null si no es válida. */
export function parseClockMinute(hhmm: string): number | null {
  const match = /^(\d{2}):(\d{2})$/.exec(hhmm.trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return null;
  }
  return h * 60 + m;
}

/** Calcula HH:MM de fin para una hora de inicio y duración, o "" si excede el día. */
export function computeEndClock(startClock: string, durationMinutes: number): string {
  const start = parseClockMinute(startClock);
  if (start === null || durationMinutes <= 0) return "";
  const end = start + durationMinutes;
  if (end >= 1440) return "";
  return formatClockMinute(end);
}

/** Genera hasta 6 horas sugeridas cada 15 min dentro de los intervalos disponibles. */
export function suggestedStartClocks(
  zone: string,
  civil: string,
  intervals: AvailabilityInterval[],
  durationMinutes: number,
  excludeStartClock?: string | null,
): string[] {
  if (durationMinutes <= 0 || intervals.length === 0 || !civil) return [];
  const candidates: string[] = [];
  const seen = new Set<string>();

  for (const interval of intervals) {
    const first = minuteOfInstantInDay(zone, civil, interval.startsAt);
    const rawEnd = minuteOfInstantInDay(zone, civil, interval.endsAt);
    const last = rawEnd - durationMinutes;
    if (first > last) continue;

    const starts: number[] = [];
    const steps = Math.floor((last - first) / 15) + 1;
    for (let i = 0; i < steps; i += 1) {
      starts.push(first + i * 15);
    }
    if (starts[starts.length - 1] !== last) {
      starts.push(last);
    }
    for (const minute of starts) {
      if (minute >= 1440) continue;
      const clock = formatClockMinute(minute);
      if (excludeStartClock && clock === excludeStartClock) continue;
      if (!seen.has(clock)) {
        seen.add(clock);
        candidates.push(clock);
      }
    }
  }

  if (candidates.length <= 6) return candidates;
  return Array.from({ length: 6 }, (_, index) =>
    candidates[Math.round((index * (candidates.length - 1)) / 5)],
  );
}

/** Resuelve el intervalo UTC exacto para una hora de inicio y duración dentro de los
 * intervalos devueltos por Rust, o null si no cabe en ninguno. */
export function resolveSlotForClock(
  zone: string,
  civil: string,
  intervals: AvailabilityInterval[],
  startClock: string,
  durationMinutes: number,
): AvailabilityInterval | null {
  const startMin = parseClockMinute(startClock);
  if (startMin === null || durationMinutes <= 0 || !civil) return null;
  const endMin = startMin + durationMinutes;
  if (endMin > 1440) return null;

  for (const interval of intervals) {
    const intervalStartMin = minuteOfInstantInDay(zone, civil, interval.startsAt);
    const intervalEndMin = minuteOfInstantInDay(zone, civil, interval.endsAt);
    if (startMin >= intervalStartMin && endMin <= intervalEndMin) {
      const baseMs = Date.parse(interval.startsAt);
      const startMs = baseMs + (startMin - intervalStartMin) * 60_000;
      const endMs = startMs + durationMinutes * 60_000;
      if (endMs <= Date.parse(interval.endsAt)) {
        return {
          startsAt: new Date(startMs).toISOString(),
          endsAt: new Date(endMs).toISOString(),
        };
      }
    }
  }
  return null;
}

/** Elige la primera oferta activa cuya duración cabe en el hueco inicial, o la primera. */
export function pickInitialOffer(
  offers: ServiceOfferView[],
  slotStartClock?: string | null,
  slotEndClock?: string | null,
): ServiceOfferView | null {
  if (offers.length === 0) return null;
  if (slotStartClock && slotEndClock) {
    const start = parseClockMinute(slotStartClock);
    const end = parseClockMinute(slotEndClock);
    if (start !== null && end !== null && end > start) {
      const span = end - start;
      const fitting = offers.find((o) => o.effectiveDurationMinutes <= span);
      if (fitting) return fitting;
    }
  }
  return offers[0];
}

/** Resumen de identidad del paciente para cabecera de detalle o selector de cita. */
export function patientIdentityLine(
  profile: Pick<ProfileState, "birthDate">,
  documentNumber?: string | null,
): string {
  const doc = documentNumber?.trim();
  if (doc) return `Documento · …${doc.slice(-4)}`;
  if (profile.birthDate && /^\d{4}-\d{2}-\d{2}$/.test(profile.birthDate)) {
    const [y, m, d] = profile.birthDate.split("-");
    return `Nacimiento · ${d}/${m}/${y}`;
  }
  return "";
}
