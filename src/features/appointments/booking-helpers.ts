import type { ProfileState, ServiceOfferView } from "../../shared/api/appointments";
import type { AvailabilityEvaluation } from "../../shared/api/scheduling";
import { formatClock24, resolveWallClockCandidatesUtcMs } from "./presentation.ts";
import { formatClockMinute } from "./schedule-view.ts";

export const AGENDA_STATE_KEY = "agenda:estado";
export const AGENDA_MESSAGE_KEY = "agenda:mensaje";
export const EDITOR_MESSAGE_KEY = "cita:mensaje";

export type AvailabilityState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; evaluation: AvailabilityEvaluation };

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
  if (end > 1440) return "";
  return formatClockMinute(end);
}

/** Calcula el fin inicial desde un hueco libre: usa `inicio + duración` acotado al fin del hueco. */
export function computeInitialSlotEndClock(
  startClock: string | null | undefined,
  slotEndClock: string | null | undefined,
  durationMinutes: number,
): string {
  const normalizedSlotEnd = slotEndClock === "24:00" ? "23:59" : (slotEndClock ?? "");
  const startMin = parseClockMinute(startClock ?? "");
  if (startMin === null || durationMinutes <= 0) return normalizedSlotEnd;

  const serviceEndMin = startMin + durationMinutes;
  const slotEndMin =
    slotEndClock === "24:00"
      ? 1440
      : slotEndClock
        ? parseClockMinute(slotEndClock)
        : null;
  const targetEndMin =
    slotEndMin !== null && slotEndMin > startMin
      ? Math.min(serviceEndMin, slotEndMin)
      : serviceEndMin;
  return targetEndMin >= 1440 ? "23:59" : formatClockMinute(targetEndMin);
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
  const durationMs = durationMinutes * 60_000;
  const candidates: string[] = [];
  const seen = new Set<string>();

  for (const interval of intervals) {
    const startMs = Date.parse(interval.startsAt);
    const endMs = Date.parse(interval.endsAt);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) continue;
    const lastMs = endMs - durationMs;
    if (startMs > lastMs) continue;

    const stepMs = 15 * 60_000;
    const starts: number[] = [];
    for (let t = startMs; t <= lastMs; t += stepMs) {
      starts.push(t);
    }
    if (starts[starts.length - 1] !== lastMs) {
      starts.push(lastMs);
    }
    for (const ms of starts) {
      const clock = formatClock24(zone, new Date(ms).toISOString());
      if (!clock) continue;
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

  const durationMs = durationMinutes * 60_000;
  const candidateStarts = resolveWallClockCandidatesUtcMs(zone, civil, startClock);
  if (candidateStarts.length === 0) return null;

  for (const interval of intervals) {
    const intervalStartMs = Date.parse(interval.startsAt);
    const intervalEndMs = Date.parse(interval.endsAt);
    if (!Number.isFinite(intervalStartMs) || !Number.isFinite(intervalEndMs)) continue;
    for (const startMs of candidateStarts) {
      const endMs = startMs + durationMs;
      if (startMs >= intervalStartMs && endMs <= intervalEndMs) {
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
    const end = slotEndClock === "24:00" ? 1440 : parseClockMinute(slotEndClock);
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
