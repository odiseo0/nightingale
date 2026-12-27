import {
  forwardRef,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from "react";
import { CalendarBlank, CaretLeft, CaretRight, Clock } from "@phosphor-icons/react";
import { getDisplayHourFormat } from "../../features/appointments/presentation";
import {
  formatDisplayDate,
  formatDisplayDateTime,
  formatDisplayTime24or12,
} from "../../shared/ui/format";
import Select from "./Select";

export interface DatePickerProps {
  value: string;
  onChange: (value: string) => void;
  mode?: "date" | "datetime";
  timeZone?: string;
  id?: string;
  name?: string;
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  min?: string;
  max?: string;
  className?: string;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  "aria-invalid"?: boolean | "true" | "false";
  "aria-describedby"?: string;
}

const MONTH_OPTIONS = [
  { value: "0", label: "Enero" },
  { value: "1", label: "Febrero" },
  { value: "2", label: "Marzo" },
  { value: "3", label: "Abril" },
  { value: "4", label: "Mayo" },
  { value: "5", label: "Junio" },
  { value: "6", label: "Julio" },
  { value: "7", label: "Agosto" },
  { value: "8", label: "Septiembre" },
  { value: "9", label: "Octubre" },
  { value: "10", label: "Noviembre" },
  { value: "11", label: "Diciembre" },
];

const WEEKDAY_LABELS = ["Lu", "Ma", "Mi", "Ju", "Vi", "Sá", "Do"];

interface TodayParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  ymd: string;
}

function todayPartsInZone(timeZone?: string): TodayParts {
  const now = new Date();
  if (timeZone) {
    try {
      const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }).formatToParts(now);
      const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
      const year = get("year");
      const month1 = get("month");
      const day = get("day");
      const hourRaw = get("hour");
      const minute = get("minute");
      if (
        Number.isFinite(year) &&
        Number.isFinite(month1) &&
        Number.isFinite(day) &&
        Number.isFinite(hourRaw) &&
        Number.isFinite(minute)
      ) {
        const hour = hourRaw % 24;
        const ymd = `${String(year).padStart(4, "0")}-${String(month1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
        return { year, month: month1 - 1, day, hour, minute, ymd };
      }
    } catch {
      // Fallback to local OS time if timeZone is invalid.
    }
  }
  const year = now.getFullYear();
  const month = now.getMonth();
  const day = now.getDate();
  const hour = now.getHours();
  const minute = now.getMinutes();
  const ymd = `${String(year).padStart(4, "0")}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return { year, month, day, hour, minute, ymd };
}

function parseValidYmd(raw?: string): { ymd: string; year: number; month: number; day: number } | null {
  if (!raw) return null;
  const dateMatch = /^([1-9]\d{3})-(\d{2})-(\d{2})/.exec(raw.trim());
  if (!dateMatch) return null;
  const year = Number(dateMatch[1]);
  const month1 = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  if (month1 < 1 || month1 > 12 || day < 1 || day > 31) return null;
  const check = new Date(Date.UTC(year, month1 - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month1 - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return {
    ymd: `${dateMatch[1]}-${dateMatch[2]}-${dateMatch[3]}`,
    year,
    month: month1 - 1,
    day,
  };
}

function formatPartialOrCivilDate(raw: string): string {
  const full = formatDisplayDate(raw);
  if (full) return full;
  const trimmed = raw.trim();
  const partial = /^([1-9]\d{3})(?:-(\d{2}))?$/.exec(trimmed);
  if (!partial) return "";
  if (partial[2]) {
    const month1 = Number(partial[2]);
    if (month1 < 1 || month1 > 12) return "";
    return `${MONTH_OPTIONS[month1 - 1].label.slice(0, 3).toLowerCase()} ${partial[1]}`;
  }
  return partial[1];
}

function parseValueParts(value: string, mode: "date" | "datetime", nowParts: TodayParts) {
  const trimmed = value.trim();
  const validDate = parseValidYmd(trimmed);
  const partial = validDate ? null : /^([1-9]\d{3})(?:-(\d{2}))?$/.exec(trimmed);
  const partialMonth1 = partial?.[2] ? Number(partial[2]) : null;
  const validPartialMonth =
    partialMonth1 !== null && partialMonth1 >= 1 && partialMonth1 <= 12
      ? partialMonth1 - 1
      : null;
  const ymd = validDate?.ymd ?? "";
  const year = validDate?.year ?? (partial ? Number(partial[1]) : null);
  const month = validDate?.month ?? validPartialMonth;
  let hour = 9;
  let minute = 0;
  if (mode === "datetime") {
    const timeMatch = /T(\d{2}):(\d{2})/.exec(trimmed);
    if (timeMatch) {
      hour = Math.min(23, Math.max(0, Number(timeMatch[1])));
      minute = Math.min(59, Math.max(0, Number(timeMatch[2])));
    } else {
      hour = nowParts.hour;
      minute = nowParts.minute;
    }
  }
  return { ymd, year, month, hour, minute };
}

/**
 * Selector general de fecha y fecha/hora en capa superior (`popover="auto"` + CSS Anchor Positioning),
 * con cuadrícula lunes–domingo, navegación por mes/año y soporte de hora 24h/12h.
 */
const DatePicker = forwardRef<HTMLButtonElement, DatePickerProps>(function DatePicker(
  {
    value,
    onChange,
    mode = "date",
    timeZone,
    id,
    name,
    placeholder,
    disabled = false,
    required = false,
    min,
    max,
    className,
    "aria-label": ariaLabel,
    "aria-labelledby": ariaLabelledBy,
    "aria-invalid": ariaInvalid,
    "aria-describedby": ariaDescribedBy,
  },
  ref,
) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const popoverId = `ng-dp-pop-${uid}`;
  const anchorName = `--ng-dp-${uid}`;
  const popoverRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const validityInputRef = useRef<HTMLInputElement>(null);

  const today = todayPartsInZone(timeZone);
  const parsed = parseValueParts(value, mode, today);
  const [isOpen, setIsOpen] = useState(false);
  const [nativeInvalid, setNativeInvalid] = useState(false);
  const [viewYear, setViewYear] = useState<number>(parsed.year ?? today.year);
  const [viewMonth, setViewMonth] = useState<number>(parsed.month ?? today.month);

  const hourFormat = getDisplayHourFormat();

  useEffect(() => {
    if (value) setNativeInvalid(false);
  }, [value]);

  useEffect(() => {
    const form = validityInputRef.current?.form;
    if (!form) return;
    const handleReset = () => setNativeInvalid(false);
    form.addEventListener("reset", handleReset);
    return () => form.removeEventListener("reset", handleReset);
  }, [required]);

  const syncViewFromValue = useCallback(() => {
    const now = todayPartsInZone(timeZone);
    const current = parseValueParts(value, mode, now);
    setViewYear(current.year ?? now.year);
    setViewMonth(current.month ?? now.month);
  }, [value, mode, timeZone]);

  useEffect(() => {
    const el = popoverRef.current;
    if (!el) return;
    const handleToggle = (event: Event) => {
      const nextOpen = (event as ToggleEvent).newState === "open";
      setIsOpen(nextOpen);
      if (nextOpen) syncViewFromValue();
    };
    el.addEventListener("toggle", handleToggle);
    return () => el.removeEventListener("toggle", handleToggle);
  }, [syncViewFromValue]);

  const parsedMin = parseValidYmd(min);
  const parsedMax = parseValidYmd(max);
  const minYmd = parsedMin?.ymd ?? "";
  const maxYmd = parsedMax?.ymd ?? "";

  const yearOptions = useMemo(() => {
    const minY = parsedMin?.year ?? 1900;
    const maxY = parsedMax?.year ?? Math.max(today.year + 10, (parsed.year ?? today.year) + 5);
    const safeViewYear = Number.isInteger(viewYear) ? viewYear : today.year;
    const start = Math.min(minY, maxY, safeViewYear);
    const end = Math.max(minY, maxY, safeViewYear);
    const opts: { value: string; label: string }[] = [];
    for (let y = end; y >= start; y -= 1) {
      opts.push({ value: String(y), label: String(y) });
    }
    return opts;
  }, [parsedMin?.year, parsedMax?.year, today.year, parsed.year, viewYear]);

  const hourOptions = useMemo(() => {
    const opts: { value: string; label: string }[] = [];
    for (let h = 0; h < 24; h += 1) {
      const valueStr = String(h).padStart(2, "0");
      const label =
        hourFormat === "12"
          ? formatDisplayTime24or12(h, 0, "12").replace(/:00\s*/, " ")
          : valueStr;
      opts.push({ value: valueStr, label });
    }
    return opts;
  }, [hourFormat]);

  const minuteOptions = useMemo(() => {
    const opts: { value: string; label: string }[] = [];
    for (let m = 0; m < 60; m += 1) {
      const valueStr = String(m).padStart(2, "0");
      opts.push({ value: valueStr, label: valueStr });
    }
    return opts;
  }, []);

  const gridDays = useMemo(() => {
    const firstUtcDay = new Date(Date.UTC(viewYear, viewMonth, 1)).getUTCDay();
    const mondayOffset = (firstUtcDay + 6) % 7;
    const startMs = Date.UTC(viewYear, viewMonth, 1 - mondayOffset);
    const cells: { ymd: string; dayNum: number; inMonth: boolean; disabled: boolean }[] = [];
    for (let i = 0; i < 42; i += 1) {
      const d = new Date(startMs + i * 86_400_000);
      const y = d.getUTCFullYear();
      const m = d.getUTCMonth();
      const dayNum = d.getUTCDate();
      const ymd = `${String(y).padStart(4, "0")}-${String(m + 1).padStart(2, "0")}-${String(dayNum).padStart(2, "0")}`;
      const outOfBounds =
        (Boolean(minYmd) && ymd < minYmd) || (Boolean(maxYmd) && ymd > maxYmd);
      cells.push({
        ymd,
        dayNum,
        inMonth: m === viewMonth && y === viewYear,
        disabled: outOfBounds,
      });
    }
    return cells;
  }, [viewYear, viewMonth, minYmd, maxYmd]);

  function hidePopover() {
    popoverRef.current?.hidePopover?.();
  }

  function shiftViewMonth(delta: number) {
    const d = new Date(Date.UTC(viewYear, viewMonth + delta, 1));
    setViewYear(d.getUTCFullYear());
    setViewMonth(d.getUTCMonth());
  }

  function emitDate(ymd: string, hour = parsed.hour, minute = parsed.minute) {
    if (mode === "datetime") {
      onChange(`${ymd}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`);
      return;
    }
    onChange(ymd);
  }

  function handleDayPick(ymd: string) {
    emitDate(ymd);
    if (mode === "date") {
      hidePopover();
    }
  }

  function handleTodayPick() {
    const now = todayPartsInZone(timeZone);
    if ((minYmd && now.ymd < minYmd) || (maxYmd && now.ymd > maxYmd)) return;
    setViewYear(now.year);
    setViewMonth(now.month);
    if (mode === "datetime") {
      emitDate(now.ymd, now.hour, now.minute);
    } else {
      onChange(now.ymd);
      hidePopover();
    }
  }

  const formattedValue =
    mode === "datetime"
      ? formatDisplayDateTime(value, hourFormat)
      : formatPartialOrCivilDate(value);

  const fallbackPlaceholder =
    placeholder ?? (mode === "datetime" ? "Seleccionar fecha y hora" : "Seleccionar fecha");

  const monthYearHeading = `${MONTH_OPTIONS[viewMonth]?.label ?? ""} de ${viewYear}`;
  const todayDisabled =
    (Boolean(minYmd) && today.ymd < minYmd) || (Boolean(maxYmd) && today.ymd > maxYmd);
  const rangeInverted = Boolean(minYmd && maxYmd && minYmd > maxYmd);
  const fallbackYmd = parsed.ymd
    ? parsed.ymd
    : rangeInverted
      ? ""
      : !todayDisabled
        ? today.ymd
        : minYmd && today.ymd < minYmd
          ? minYmd
          : maxYmd && today.ymd > maxYmd
            ? maxYmd
            : today.ymd;
  const timeDisabled = disabled || !fallbackYmd;

  function emitTimeChange(nextHour: number, nextMinute: number) {
    if (!fallbackYmd) return;
    if (!parsed.ymd) {
      const target = parseValidYmd(fallbackYmd);
      if (target) {
        setViewYear(target.year);
        setViewMonth(target.month);
      }
    }
    emitDate(fallbackYmd, nextHour, nextMinute);
  }

  function handleGridKeyDown(event: KeyboardEvent<HTMLButtonElement>, idx: number) {
    let delta = 0;
    if (event.key === "ArrowLeft") delta = -1;
    else if (event.key === "ArrowRight") delta = 1;
    else if (event.key === "ArrowUp") delta = -7;
    else if (event.key === "ArrowDown") delta = 7;
    else if (event.key === "Home") {
      event.preventDefault();
      const first = gridRef.current?.querySelector<HTMLButtonElement>("button:not(:disabled)");
      first?.focus();
      return;
    } else if (event.key === "End") {
      event.preventDefault();
      const all = gridRef.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)");
      all?.[all.length - 1]?.focus();
      return;
    } else {
      return;
    }
    event.preventDefault();
    const buttons = Array.from(gridRef.current?.querySelectorAll<HTMLButtonElement>("button") ?? []);
    let target = idx + delta;
    while (target >= 0 && target < buttons.length && buttons[target]?.disabled) {
      target += delta > 0 ? 1 : -1;
    }
    if (target >= 0 && target < buttons.length && !buttons[target]?.disabled) {
      buttons[target].focus();
    } else if (delta < 0 && target < 0) {
      shiftViewMonth(-1);
    } else if (delta > 0 && target >= buttons.length) {
      shiftViewMonth(1);
    }
  }

  return (
    <div className={["ng-date-field", className].filter(Boolean).join(" ")}>
      {name && <input type="hidden" name={name} value={value} />}
      <button
        ref={ref}
        id={id}
        type="button"
        className="ng-date-trigger"
        disabled={disabled}
        popoverTarget={popoverId}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        aria-required={required || undefined}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-invalid={ariaInvalid ?? (nativeInvalid ? true : undefined)}
        aria-describedby={ariaDescribedBy}
        style={{ anchorName } as CSSProperties}
      >
        <span className={formattedValue ? "ng-date-value" : "ng-date-placeholder"}>
          {formattedValue || fallbackPlaceholder}
        </span>
        <CalendarBlank size={16} aria-hidden="true" className="ng-date-icon" />
      </button>
      {required && (
        <input
          ref={validityInputRef}
          type="text"
          className="ng-date-validity"
          tabIndex={-1}
          aria-hidden="true"
          required
          disabled={disabled}
          value={value}
          onChange={() => {}}
          onInvalid={() => setNativeInvalid(true)}
        />
      )}

      <div
        ref={popoverRef}
        id={popoverId}
        popover="auto"
        role="dialog"
        aria-modal="false"
        aria-label={`Calendario: ${monthYearHeading}`}
        className="ng-date-popover"
        style={{ positionAnchor: anchorName } as CSSProperties}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="ng-date-header">
          <button
            type="button"
            className="icon-btn ng-date-nav"
            aria-label="Mes anterior"
            onClick={() => shiftViewMonth(-1)}
          >
            <CaretLeft size={16} aria-hidden="true" />
          </button>

          <div className="ng-date-selectors">
            <Select
              aria-label="Mes"
              className="ng-date-select"
              value={String(viewMonth)}
              onChange={(e) => setViewMonth(Number(e.target.value))}
              options={MONTH_OPTIONS}
            />
            <Select
              aria-label="Año"
              className="ng-date-select ng-date-select--year"
              value={String(viewYear)}
              onChange={(e) => setViewYear(Number(e.target.value))}
              options={yearOptions}
            />
          </div>

          <button
            type="button"
            className="icon-btn ng-date-nav"
            aria-label="Mes siguiente"
            onClick={() => shiftViewMonth(1)}
          >
            <CaretRight size={16} aria-hidden="true" />
          </button>
        </div>

        <div className="ng-date-weekdays" aria-hidden="true">
          {WEEKDAY_LABELS.map((day) => (
            <span key={day}>{day}</span>
          ))}
        </div>

        <div ref={gridRef} className="ng-date-grid" role="group" aria-label={monthYearHeading}>
          {gridDays.map((cell, cellIdx) => {
            const isSelected = cell.ymd === parsed.ymd;
            const isToday = cell.ymd === today.ymd;
            const classes = [
              "ng-date-day",
              !cell.inMonth ? "is-outside" : "",
              isToday ? "is-today" : "",
              isSelected ? "is-selected" : "",
            ]
              .filter(Boolean)
              .join(" ");

            return (
              <button
                key={cell.ymd}
                type="button"
                className={classes}
                disabled={cell.disabled}
                aria-label={formatDisplayDate(cell.ymd)}
                aria-current={isToday ? "date" : undefined}
                aria-pressed={isSelected}
                onKeyDown={(e) => handleGridKeyDown(e, cellIdx)}
                onClick={() => handleDayPick(cell.ymd)}
              >
                {cell.dayNum}
              </button>
            );
          })}
        </div>

        {mode === "datetime" && (
          <div className="ng-date-time">
            <span className="ng-date-time-label">
              <Clock size={14} aria-hidden="true" />
              <span>Hora</span>
            </span>
            <div className="ng-date-time-controls">
              <Select
                aria-label="Hora"
                className="ng-date-select"
                disabled={timeDisabled}
                value={String(parsed.hour).padStart(2, "0")}
                onChange={(e) => emitTimeChange(Number(e.target.value), parsed.minute)}
                options={hourOptions}
              />
              <span className="ng-date-time-sep" aria-hidden="true">:</span>
              <Select
                aria-label="Minutos"
                className="ng-date-select"
                disabled={timeDisabled}
                value={String(parsed.minute).padStart(2, "0")}
                onChange={(e) => emitTimeChange(parsed.hour, Number(e.target.value))}
                options={minuteOptions}
              />
            </div>
          </div>
        )}

        <div className="ng-date-footer">
          <button
            type="button"
            className="btn btn--subtle small-button"
            disabled={todayDisabled}
            onClick={handleTodayPick}
          >
            {mode === "datetime" ? "Ahora" : "Hoy"}
          </button>
          <div className="ng-date-footer-right">
            {!required && Boolean(value) && (
              <button
                type="button"
                className="btn btn--subtle small-button"
                onClick={() => {
                  onChange("");
                  hidePopover();
                }}
              >
                Limpiar
              </button>
            )}
            {mode === "datetime" && (
              <button
                type="button"
                className="btn btn--primary small-button"
                onClick={hidePopover}
              >
                Listo
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
});

export default DatePicker;
