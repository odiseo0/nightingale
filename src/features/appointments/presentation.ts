import type {
  BookingContext, EditBase, EntityRow, ProfileState,
} from "../../shared/api/appointments";
import {
  formatPatientDisplayName,
  isStrictCivilDate,
  safeFormatDateTime,
  safeFormatToParts,
  safeTimeZone,
} from "../../shared/ui/format.ts";

export const statusLabel: Record<string, string> = {
  scheduled: "Programada",
  confirmed: "Confirmada",
  cancelled: "Cancelada",
  completed: "Atendida",
  no_show: "Ausencia",
};

export const arrivalStatusLabel: Record<string, string> = {
  not_arrived: "Por llegar",
  waiting: "En espera",
  in_consultation: "En consulta",
  checked_out: "Atención finalizada",
};

export function arrivalBadgeTone(
  arrivalStatus: string,
): "neutral" | "amber" | "blue" | "green" {
  switch (arrivalStatus) {
    case "waiting":
      return "amber";
    case "in_consultation":
      return "blue";
    case "checked_out":
      return "green";
    default:
      return "neutral";
  }
}

/** Ventana de consulta de citas (±180 días) compatible con `MAX_LIST_RANGE_DAYS = 366`. */
export function appointmentListWindow(nowMs = Date.now()): { from: string; until: string } {
  const halfYearMs = 180 * 86_400_000;
  return {
    from: new Date(nowMs - halfYearMs).toISOString(),
    until: new Date(nowMs + halfYearMs).toISOString(),
  };
}

export const syncLabel: Record<string, string> = {
  pending: "Guardada en este equipo · Pendiente de aceptación",
  in_flight: "Enviando cambio",
  unknown: "Resultado por comprobar",
  retryable: "Pendiente de reintento",
  accepted: "Aceptada; actualizando la vista local",
  conflict: "Necesita revisión por un cambio compartido",
  rejected: "No aceptada; requiere revisión",
  review_required: "Requiere revisión",
};

export function errorMessage(error: unknown): string {
  const code = typeof error === "object" && error !== null && "code" in error
    ? String((error as { code: string }).code)
    : "TEMPORARY_FAILURE";
  if (code === "AUTHENTICATION_REQUIRED" || code === "PERMISSION_DENIED") {
    return "Tu acceso no permite leer estos datos; inicia sesión con una cuenta autorizada.";
  }
  // No se interpolan mensajes arbitrarios (p. ej. errores internos de JS);
  // los códigos conocidos ya tienen texto útil y seguro.
  return `No se pudo completar la lectura local (${code}).`;
}

function zonedWallMs(zone: string, instantMs: number): number | null {
  const safeZone = safeTimeZone(zone);
  const parts = safeFormatToParts(new Date(instantMs), "en-US", {
    timeZone: safeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  if (!parts) return null;
  const val = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return Date.UTC(
    val("year"),
    val("month") - 1,
    val("day"),
    val("hour") % 24,
    val("minute"),
    val("second"),
  );
}

/** Medianoche civil de un día en una zona, como instante UTC (solo
 * presentación; Rust sigue siendo la autoridad en reglas de tiempo). */
export function civilMidnightUtc(zone: string, y: number, m: number, d: number): number {
  const safeZone = safeTimeZone(zone);
  const targetWall = Date.UTC(y, m - 1, d, 0, 0, 0);
  let guess = targetWall;
  for (let i = 0; i < 3; i += 1) {
    const wall = zonedWallMs(safeZone, guess);
    if (wall === null) return guess;
    const diff = targetWall - wall;
    if (diff === 0) break;
    guess += diff;
  }
  const settledWall = zonedWallMs(safeZone, guess);
  if (settledWall === targetWall) {
    const earlier = guess - 3_600_000;
    if (zonedWallMs(safeZone, earlier) === targetWall) {
      return earlier;
    }
    return guess;
  }
  // Transición DST exactamente a medianoche (p. ej. America/Santiago, America/Havana):
  // 00:00 no existe y salta directo a 01:00; buscar el primer minuto del día civil.
  let low = settledWall !== null && settledWall < targetWall ? guess : guess - 4 * 3_600_000;
  let high = low + 6 * 3_600_000;
  while (high - low > 60_000) {
    const mid = Math.floor((low + high) / 120_000) * 60_000;
    const midWall = zonedWallMs(safeZone, mid);
    if (midWall !== null && midWall >= targetWall) {
      high = mid;
    } else {
      low = mid + 60_000;
    }
  }
  return high;
}

export function civilToday(zone: string): string {
  return civilToDateParts(zone, new Date());
}

/** Fecha civil (YYYY-MM-DD) de un instante en la zona indicada. */
export function civilOfInstant(zone: string, iso: string): string {
  return civilToDateParts(zone, new Date(iso));
}

function civilToDateParts(zone: string, instant: Date): string {
  const parts = safeFormatToParts(instant, "en-CA", {
    timeZone: safeTimeZone(zone),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  if (!parts) return "";
  const value = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${value("year")}-${value("month")}-${value("day")}`;
}

export function shiftCivil(_zone: string, civil: string, deltaDays: number): string {
  const [y, m, d] = civil.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = String(dt.getUTCFullYear()).padStart(4, "0");
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

export function dayRange(zone: string, civil: string): { from: string; until: string } {
  const [y, m, d] = civil.split("-").map(Number);
  const start = civilMidnightUtc(zone, y, m, d);
  const nextCivil = shiftCivil(zone, civil, 1);
  const [ny, nm, nd] = nextCivil.split("-").map(Number);
  const until = civilMidnightUtc(zone, ny, nm, nd);
  return {
    from: new Date(start).toISOString(),
    until: new Date(until).toISOString(),
  };
}

/** Hora de reloj garantizada en formato 24h (`HH:mm`), independiente de preferencias de UI. */
export function formatClock24(zone: string, iso: string): string {
  const raw = safeFormatDateTime(
    iso,
    "en-GB",
    {
      timeZone: safeTimeZone(zone),
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    },
    "",
  );
  return raw === "24:00" ? "00:00" : raw;
}

/** Resuelve todos los instantes UTC exactos que coinciden con `(civil, HH:mm)` en `zone`. */
export function resolveWallClockCandidatesUtcMs(
  zone: string,
  civil: string,
  clockHHmm: string,
): number[] {
  if (!isStrictCivilDate(civil)) return [];
  const clockMatch = /^(\d{2}):(\d{2})$/.exec(clockHHmm.trim());
  if (!clockMatch) return [];
  const hh = Number(clockMatch[1]);
  const mm = Number(clockMatch[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return [];

  const [y, m, d] = civil.split("-").map(Number);
  const safeZone = safeTimeZone(zone);
  const targetWall = Date.UTC(y, m - 1, d, hh, mm, 0);
  let guess = targetWall;
  for (let i = 0; i < 3; i += 1) {
    const wall = zonedWallMs(safeZone, guess);
    if (wall === null) return [];
    const diff = targetWall - wall;
    if (diff === 0) break;
    guess += diff;
  }

  const probeOffsets = [-3_600_000, -2_700_000, -1_800_000, 0, 1_800_000, 2_700_000, 3_600_000];
  const matches = new Set<number>();
  for (const offset of probeOffsets) {
    const candidate = guess + offset;
    if (zonedWallMs(safeZone, candidate) === targetWall) {
      matches.add(candidate);
    }
  }
  return Array.from(matches).sort((a, b) => a - b);
}

let activeDisplayHourFormat: "24" | "12" = "24";

export function setDisplayHourFormat(format: "24" | "12"): void {
  activeDisplayHourFormat = format === "12" ? "12" : "24";
}

export function getDisplayHourFormat(): "24" | "12" {
  return activeDisplayHourFormat;
}

export function formatTime(zone: string, iso: string): string {
  const safeZone = safeTimeZone(zone);
  return activeDisplayHourFormat === "12"
    ? safeFormatDateTime(iso, "es", {
        timeZone: safeZone,
        hour: "numeric",
        minute: "2-digit",
        hour12: true,
      })
    : safeFormatDateTime(iso, "es", {
        timeZone: safeZone,
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      });
}

/** Hora de fin de intervalo: una medianoche como final se presenta 24:00
 * en formato de 24 h (fin del día anterior), nunca 00:00. */
export function formatTimeEnd(zone: string, iso: string): string {
  const safeZone = safeTimeZone(zone);
  if (activeDisplayHourFormat === "12") {
    return safeFormatDateTime(iso, "es", {
      timeZone: safeZone,
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    });
  }
  const formatted = safeFormatDateTime(iso, "es", {
    timeZone: safeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  return formatted === "00:00" ? "24:00" : formatted;
}

export function formatDateLong(zone: string, civil: string): string {
  const [y, m, d] = civil.split("-").map(Number);
  return safeFormatDateTime(new Date(civilMidnightUtc(zone, y, m, d)), "es", {
    timeZone: safeTimeZone(zone),
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

export function formatDateFull(zone: string, iso: string): string {
  return safeFormatDateTime(iso, "es", {
    timeZone: safeTimeZone(zone),
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

export function formatDateShort(zone: string, iso: string): string {
  return safeFormatDateTime(iso, "es", {
    timeZone: safeTimeZone(zone),
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export function formatDateTime(zone: string, iso: string): string {
  const datePart = formatDateShort(zone, iso);
  if (datePart === "—") return "—";
  const timePart = formatTime(zone, iso);
  return `${datePart} · ${timePart}`;
}

export function baseOf<T>(row: EntityRow<T>): EditBase {
  return row.provisional
    ? { operationId: row.provisional.operationId }
    : { acceptedVersion: row.accepted!.version };
}

export function mutationErrorMessage(error: unknown): string {
  const code = typeof error === "object" && error !== null && "code" in error
    ? String((error as { code: string }).code)
    : "TEMPORARY_FAILURE";
  // Textos estables y orientados a la acción; nunca se interpolan objetos
  // arbitrarios de error en la interfaz.
  switch (code) {
    case "SLOT_UNAVAILABLE":
      return "El intervalo queda fuera del horario disponible o dentro de una ocupación; no se guardó. Elige otro intervalo.";
    case "INSUFFICIENT_COVERAGE":
      return "La ventana de ocupación descargada no cubre el intervalo; sincroniza antes de reservar.";
    case "INVALID_STATE_TRANSITION":
      return "La acción no está permitida desde el estado actual de la cita.";
    case "VERSION_CONFLICT":
      return "La base local cambió; vuelve a cargar la cita e inténtalo de nuevo.";
    case "DEPENDENCY_FAILED":
      return "Hay resultados previos que requieren revisión antes de editar.";
    case "NO_CHANGES":
      return "El cambio no modifica el estado actual.";
    case "PERMISSION_DENIED":
    case "AUTHENTICATION_REQUIRED":
      return "Tu acceso no permite esta acción; inicia sesión con una cuenta autorizada.";
    default:
      return `No se pudo completar la acción (${code}). Inténtalo de nuevo.`;
  }
}

export const coverageLabel: Record<string, string> = {
  within_synced_window: "Dentro de la ventana de ocupación descargada.",
  no_synced_window: "Sin ventana descargada: se usan solo los datos locales conocidos.",
  insufficient_coverage:
    "Cobertura insuficiente: la ausencia de intervalos no prueba que no haya huecos.",
};

export function patientNameOf(context: BookingContext | null, patientId: string): string {
  const row = context?.patients.find((p) =>
    (p.provisional?.state ?? p.accepted?.state)?.patientId === patientId,
  );
  const profile: ProfileState | null = row?.provisional?.state ?? row?.accepted?.state ?? null;
  return formatPatientDisplayName(profile?.fullName);
}

export function patientPhoneOf(context: BookingContext | null, patientId: string): string | null {
  const row = context?.patients.find((p) =>
    (p.provisional?.state ?? p.accepted?.state)?.patientId === patientId,
  );
  const profile = row?.provisional?.state ?? row?.accepted?.state;
  if (!profile) return null;
  if (profile.phoneCode && profile.phone) return `${profile.phoneCode} ${profile.phone}`;
  return profile.phone ?? null;
}

/** La columna y el filtro Profesional se ocultan solo para el dueño con un
 * único profesional disponible; asistentes y cuentas con varios profesionales
 * lo conservan. El rol nulo (contexto no disponible) nunca oculta. */
export function showsProfessionalColumn(
  viewerRole: "owner" | "assistant" | null,
  professionalCount: number,
): boolean {
  return viewerRole !== "owner" || professionalCount > 1;
}

/** Dirección de lectura: termina en ciudad y estado, sin país ni separadores
 * vacíos cuando falta un dato. El país almacenado se conserva fuera de esta
 * lectura. */
export function formatAddressLine(parts: {
  address?: string | null;
  city?: string | null;
  state?: string | null;
}): string {
  return [parts.address, parts.city, parts.state]
    .filter((part): part is string => typeof part === "string" && part.trim().length > 0)
    .join(", ");
}

/** Actividad traducida a acciones comprensibles; códigos desconocidos se
 * muestran tal cual (son cadenas contractuales estables y seguras). */
export const historyActionLabel: Record<string, string> = {
  created: "Cita creada",
  confirmed: "Cita confirmada",
  rescheduled: "Cita reprogramada",
  cancelled: "Cita cancelada",
  completed: "Atención registrada",
  no_show: "Ausencia registrada",
  checked_in: "Llegada registrada",
  consultation_started: "Consulta iniciada",
  checked_out: "Salida registrada",
};
