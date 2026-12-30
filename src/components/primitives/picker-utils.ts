/** Pure parsing and search helpers shared by DatePicker, TimePicker, and Combobox. */

export function normalizeSearchText(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export interface SearchableOption {
  value: string;
  label: string;
  description?: string;
  keywords?: string;
  disabled?: boolean;
}

export function filterComboboxOptions<T extends SearchableOption>(
  options: readonly T[],
  query: string,
): T[] {
  const needle = normalizeSearchText(query);
  if (!needle) return [...options];
  return options.filter((opt) => {
    const haystack = normalizeSearchText(
      [opt.label, opt.description ?? "", opt.keywords ?? ""].join(" "),
    );
    return haystack.includes(needle);
  });
}

function isValidCivilParts(year: number, month1: number, day: number): boolean {
  if (year < 1000 || year > 9999 || month1 < 1 || month1 > 12 || day < 1 || day > 31) {
    return false;
  }
  const dt = new Date(Date.UTC(year, month1 - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month1 - 1 &&
    dt.getUTCDate() === day
  );
}

function toYmd(year: number, month1: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${String(month1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function formatCivilToTypedDate(
  value: string,
  mode: "date" | "datetime",
  hourFormat: "24" | "12" = "24",
): string {
  const trimmed = value.trim();
  const match = /^([1-9]\d{3})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(trimmed);
  if (!match) return "";
  const datePart = `${match[3]}/${match[2]}/${match[1]}`;
  if (mode === "datetime" && match[4] && match[5]) {
    if (hourFormat === "12") {
      const hour24 = Number(match[4]);
      const period = hour24 >= 12 ? "p. m." : "a. m.";
      const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
      return `${datePart} ${String(hour12).padStart(2, "0")}:${match[5]} ${period}`;
    }
    return `${datePart} ${match[4]}:${match[5]}`;
  }
  return datePart;
}

/**
 * Parses direct keyboard date entry:
 * - `DD/MM/YYYY`, `DD-MM-YYYY`, `YYYY-MM-DD`, `DDMMYYYY`
 * - In `datetime` mode, optional ` HH:MM` / `THH:MM` / ` HHMM` / ` H:MM am|pm` suffix
 */
export function parseTypedDateInput(
  raw: string,
  mode: "date" | "datetime",
  fallbackTime: { hour: number; minute: number } = { hour: 9, minute: 0 },
  minYmd?: string,
  maxYmd?: string,
): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let datePart = trimmed;
  let timePart = "";
  if (mode === "datetime") {
    const sepMatch = /^([^\sT]+)[\sT]+(.+)$/i.exec(trimmed);
    if (sepMatch) {
      datePart = sepMatch[1];
      timePart = sepMatch[2].trim();
    }
  }

  let year = 0;
  let month1 = 0;
  let day = 0;
  let match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(datePart);
  if (match) {
    year = Number(match[1]);
    month1 = Number(match[2]);
    day = Number(match[3]);
  } else if ((match = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(datePart))) {
    day = Number(match[1]);
    month1 = Number(match[2]);
    year = Number(match[3]);
  } else if ((match = /^(\d{2})(\d{2})(\d{4})$/.exec(datePart))) {
    day = Number(match[1]);
    month1 = Number(match[2]);
    year = Number(match[3]);
  } else {
    return null;
  }

  if (!isValidCivilParts(year, month1, day)) return null;
  const ymd = toYmd(year, month1, day);
  if ((minYmd && ymd < minYmd) || (maxYmd && ymd > maxYmd)) return null;

  if (mode === "date") return ymd;

  if (timePart) {
    const parsedTime = parseTypedTimeInput(timePart);
    if (!parsedTime) return null;
    return `${ymd}T${parsedTime}`;
  }
  const hh = String(Math.min(23, Math.max(0, fallbackTime.hour))).padStart(2, "0");
  const mm = String(Math.min(59, Math.max(0, fallbackTime.minute))).padStart(2, "0");
  return `${ymd}T${hh}:${mm}`;
}

/**
 * Parses direct keyboard time entry into canonical 24h `HH:MM`:
 * supports `HH:MM`, `H:MM`, `HHMM` (`0930`), `HMM` (`930`), `HH` (`9`),
 * and optional `am`/`pm` (`2:15 pm`, `12am`, `12:00 p. m.`).
 */
export function parseTypedTimeInput(raw: string): string | null {
  const cleaned = raw.trim().toLowerCase().replace(/\s+/g, " ");
  if (!cleaned) return null;

  const meridianMatch = /^(.*?)\s*([ap])\.?\s*m\.?$/.exec(cleaned);
  const meridian = meridianMatch ? (meridianMatch[2] as "a" | "p") : null;
  const core = (meridianMatch ? meridianMatch[1] : cleaned).trim();

  let hour = 0;
  let minute = 0;
  let match = /^(\d{1,2}):(\d{2})$/.exec(core);
  if (match) {
    hour = Number(match[1]);
    minute = Number(match[2]);
  } else if ((match = /^(\d{2})(\d{2})$/.exec(core))) {
    hour = Number(match[1]);
    minute = Number(match[2]);
  } else if ((match = /^(\d)(\d{2})$/.exec(core))) {
    hour = Number(match[1]);
    minute = Number(match[2]);
  } else if ((match = /^(\d{1,2})$/.exec(core))) {
    hour = Number(match[1]);
    minute = 0;
  } else {
    return null;
  }

  if (minute < 0 || minute > 59) return null;
  if (meridian) {
    if (hour < 1 || hour > 12) return null;
    if (meridian === "a") {
      hour = hour === 12 ? 0 : hour;
    } else {
      hour = hour === 12 ? 12 : hour + 12;
    }
  } else if (hour < 0 || hour > 23) {
    return null;
  }

  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

/**
 * Returns true only when `raw` is an unambiguous complete clock string suitable
 * for live controlled `onChange` updates without corrupting dependent fields mid-keystroke.
 */
export function isUnambiguousTypedTime(raw: string, is12h: boolean): boolean {
  const cleaned = raw.trim().toLowerCase().replace(/\s+/g, " ");
  if (!cleaned) return false;
  if (is12h) {
    return /^(0?[1-9]|1[0-2]):[0-5]\d\s*[ap]\.?\s*m\.?$/.test(cleaned);
  }
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(cleaned);
}

/**
 * Returns true only when `raw` contains both a valid civil date and an
 * unambiguous complete clock string suitable for live `datetime` `onChange`.
 */
export function isUnambiguousTypedDateTime(raw: string, is12h: boolean): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  const sepMatch = /^([^\sT]+)[\sT]+(.+)$/i.exec(trimmed);
  if (!sepMatch) return false;
  const [, datePart, timePart] = sepMatch;
  return parseTypedDateInput(datePart, "date") !== null && isUnambiguousTypedTime(timePart, is12h);
}
