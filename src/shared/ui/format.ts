export type HourFormat = "24" | "12";

const DATE_PART_RE = /^([1-9]\d{3})-(\d{2})-(\d{2})$/;
const DATETIME_PART_RE = /^([1-9]\d{3})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/;

const displayDateFormatter = new Intl.DateTimeFormat("es", {
  timeZone: "UTC",
  day: "numeric",
  month: "short",
  year: "numeric",
});

const time24Formatter = new Intl.DateTimeFormat("es", {
  timeZone: "UTC",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

const time12Formatter = new Intl.DateTimeFormat("es", {
  timeZone: "UTC",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});

function isValidYmd(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

const validatedTimeZones = new Set<string>(["UTC"]);

/** Valida un identificador IANA de zona horaria; devuelve `"UTC"` si no es válido. */
export function safeTimeZone(zone: string | null | undefined): string {
  const candidate = typeof zone === "string" ? zone.trim() : "";
  if (!candidate) return "UTC";
  if (validatedTimeZones.has(candidate)) return candidate;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: candidate });
    validatedTimeZones.add(candidate);
    return candidate;
  } catch {
    return "UTC";
  }
}

/** Formatea una fecha/hora de forma segura sin lanzar por fechas o zonas inválidas. */
export function safeFormatDateTime(
  instant: string | Date | number | null | undefined,
  locale: string,
  options: Intl.DateTimeFormatOptions,
  fallback = "—",
): string {
  if (instant === null || instant === undefined || instant === "") return fallback;
  const date = instant instanceof Date ? instant : new Date(instant);
  if (Number.isNaN(date.getTime())) return fallback;
  const normalizedOptions =
    options.timeZone !== undefined
      ? { ...options, timeZone: safeTimeZone(options.timeZone) }
      : options;
  try {
    return new Intl.DateTimeFormat(locale, normalizedOptions).format(date);
  } catch {
    return fallback;
  }
}

/** Obtiene `formatToParts` de forma segura sin lanzar por fechas o zonas inválidas. */
export function safeFormatToParts(
  instant: Date,
  locale: string,
  options: Intl.DateTimeFormatOptions,
): Intl.DateTimeFormatPart[] | null {
  if (Number.isNaN(instant.getTime())) return null;
  const normalizedOptions =
    options.timeZone !== undefined
      ? { ...options, timeZone: safeTimeZone(options.timeZone) }
      : options;
  try {
    return new Intl.DateTimeFormat(locale, normalizedOptions).formatToParts(instant);
  } catch {
    return null;
  }
}

/** Comprueba que una cadena tenga formato `AAAA-MM-DD` y corresponda a un día real. */
export function isStrictCivilDate(civil: unknown): civil is string {
  if (typeof civil !== "string") return false;
  const match = DATE_PART_RE.exec(civil.trim());
  if (!match) return false;
  return isValidYmd(Number(match[1]), Number(match[2]), Number(match[3]));
}

/**
 * Formatea una fecha civil `AAAA-MM-DD` de manera consistente en toda la app
 * (p. ej. `15 dic 2026`). Devuelve `""` si la cadena no es válida.
 */
export function formatDisplayDate(civil: string | null | undefined): string {
  if (!civil) return "";
  const match = DATE_PART_RE.exec(civil.trim());
  if (!match) return "";
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!isValidYmd(year, month, day)) return "";
  return displayDateFormatter.format(new Date(Date.UTC(year, month - 1, day)));
}

/**
 * Formatea una hora civil `(hour, minute)` respetando la preferencia 24h o 12h.
 */
export function formatDisplayTime24or12(
  hour: number,
  minute: number,
  hourFormat: HourFormat = "24",
): string {
  const safeHour = ((Math.trunc(hour) % 24) + 24) % 24;
  const safeMinute = ((Math.trunc(minute) % 60) + 60) % 60;
  const sample = new Date(Date.UTC(2026, 0, 1, safeHour, safeMinute));
  return hourFormat === "12"
    ? time12Formatter.format(sample)
    : time24Formatter.format(sample);
}

/**
 * Formatea una fecha y hora local `AAAA-MM-DDTHH:mm` de forma consistente
 * (`15 dic 2026 · 08:00` o `15 dic 2026 · 8:00 a. m.`).
 */
export function formatDisplayDateTime(
  civilDateTime: string | null | undefined,
  hourFormat: HourFormat = "24",
): string {
  if (!civilDateTime) return "";
  const match = DATETIME_PART_RE.exec(civilDateTime.trim());
  if (!match) return "";
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  if (!isValidYmd(year, month, day) || hour > 23 || minute > 59) return "";
  const datePart = displayDateFormatter.format(new Date(Date.UTC(year, month - 1, day)));
  const timePart = formatDisplayTime24or12(hour, minute, hourFormat);
  return `${datePart} · ${timePart}`;
}

/**
 * Normaliza espacios en el nombre del paciente y unifica el texto de respaldo.
 */
export function formatPatientDisplayName(fullName: string | null | undefined): string {
  if (!fullName) return "Paciente sin nombre registrado";
  const normalized = fullName.trim().replace(/\s+/g, " ");
  return normalized || "Paciente sin nombre registrado";
}
