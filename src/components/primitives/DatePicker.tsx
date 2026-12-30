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
  formatDisplayTime24or12,
} from "../../shared/ui/format";
import {
  formatCivilToTypedDate,
  isUnambiguousTypedDateTime,
  parseTypedDateInput,
} from "./picker-utils";
import Select from "./Select";

export { parseTypedDateInput } from "./picker-utils";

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

function shiftYmdDays(
  ymd: string,
  deltaDays: number,
  fallback: { year: number; month: number },
): { ymd: string; year: number; month: number } {
  const parsed = parseValidYmd(ymd);
  if (!parsed) return { ymd, year: fallback.year, month: fallback.month };
  const dt = new Date(Date.UTC(parsed.year, parsed.month, parsed.day + deltaDays));
  const year = dt.getUTCFullYear();
  const month = dt.getUTCMonth();
  const day = dt.getUTCDate();
  return {
    ymd: `${String(year).padStart(4, "0")}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
    year,
    month,
  };
}

/**
 * Selector híbrido de fecha y fecha/hora: permite teclear directamente
 * (`DD/MM/YYYY`, `YYYY-MM-DD`, `DDMMYYYY`) y abrir el calendario en capa superior.
 */
const DatePicker = forwardRef<HTMLInputElement, DatePickerProps>(function DatePicker(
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
  const inputRef = useRef<HTMLInputElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const pendingFocusYmdRef = useRef<string | null>(null);
  const focusedRef = useRef(false);

  const setInputRef = (node: HTMLInputElement | null) => {
    inputRef.current = node;
    if (typeof ref === "function") ref(node);
    else if (ref) ref.current = node;
  };

  const hourFormat = getDisplayHourFormat();
  const today = todayPartsInZone(timeZone);
  const parsed = parseValueParts(value, mode, today);
  const [isOpen, setIsOpen] = useState(false);
  const [nativeInvalid, setNativeInvalid] = useState(false);
  const [typedText, setTypedText] = useState<string>(() =>
    formatCivilToTypedDate(value, mode, hourFormat),
  );
  const formattedRef = useRef("");
  formattedRef.current = formatCivilToTypedDate(value, mode, hourFormat);
  const [viewYear, setViewYear] = useState<number>(parsed.year ?? today.year);
  const [viewMonth, setViewMonth] = useState<number>(parsed.month ?? today.month);

  useEffect(() => {
    if (!focusedRef.current) {
      setNativeInvalid(false);
      setTypedText(formatCivilToTypedDate(value, mode, hourFormat));
      inputRef.current?.setCustomValidity("");
      if (inputRef.current) delete inputRef.current.dataset.pendingCommit;
    } else if (value) {
      setNativeInvalid(false);
    }
  }, [value, mode, hourFormat]);

  useEffect(() => {
    const form = inputRef.current?.form;
    if (!form) return;
    const handleReset = () => {
      setNativeInvalid(false);
      setTypedText(formattedRef.current);
      inputRef.current?.setCustomValidity("");
      if (inputRef.current) delete inputRef.current.dataset.pendingCommit;
    };
    const handleSubmitGuard = (event: SubmitEvent) => {
      const input = inputRef.current;
      if (!input || input.disabled) return;
      if (input.dataset.pendingCommit === "true") {
        input.setCustomValidity("Confirma la fecha y hora con Enter antes de enviar");
      }
      if (input.validity.customError) {
        event.preventDefault();
        event.stopImmediatePropagation();
        setNativeInvalid(true);
        input.focus({ preventScroll: true });
        input.reportValidity();
      }
    };
    form.addEventListener("reset", handleReset);
    form.addEventListener("submit", handleSubmitGuard, true);
    return () => {
      form.removeEventListener("reset", handleReset);
      form.removeEventListener("submit", handleSubmitGuard, true);
    };
  }, []);

  useEffect(() => {
    if (disabled) {
      popoverRef.current?.hidePopover?.();
      focusedRef.current = false;
      setNativeInvalid(false);
      setTypedText(formattedRef.current);
      if (inputRef.current) {
        inputRef.current.setCustomValidity("");
        delete inputRef.current.dataset.pendingCommit;
      }
    }
  }, [disabled]);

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
      if (nextOpen) {
        syncViewFromValue();
      } else if (document.activeElement === document.body) {
        inputRef.current?.focus({ preventScroll: true });
      }
    };
    el.addEventListener("toggle", handleToggle);
    return () => el.removeEventListener("toggle", handleToggle);
  }, [syncViewFromValue]);

  useEffect(() => {
    const targetYmd = pendingFocusYmdRef.current;
    if (!targetYmd) return;
    pendingFocusYmdRef.current = null;
    window.requestAnimationFrame(() => {
      gridRef.current
        ?.querySelector<HTMLButtonElement>(`button[data-ymd="${targetYmd}"]`)
        ?.focus({ preventScroll: true });
    });
  }, [viewYear, viewMonth]);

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

  function showPopover() {
    if (disabled) return;
    popoverRef.current?.showPopover?.();
  }

  function hidePopover(restoreFocus = false) {
    popoverRef.current?.hidePopover?.();
    if (restoreFocus) {
      window.requestAnimationFrame(() => {
        inputRef.current?.focus({ preventScroll: true });
      });
    }
  }

  function shiftViewMonth(delta: number) {
    const d = new Date(Date.UTC(viewYear, viewMonth + delta, 1));
    setViewYear(d.getUTCFullYear());
    setViewMonth(d.getUTCMonth());
  }

  function setValidity(message: string) {
    inputRef.current?.setCustomValidity(message);
  }

  function emitDate(ymd: string, hour = parsed.hour, minute = parsed.minute) {
    if (inputRef.current) delete inputRef.current.dataset.pendingCommit;
    const next =
      mode === "datetime"
        ? `${ymd}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`
        : ymd;
    setValidity("");
    setNativeInvalid(false);
    onChange(next);
    setTypedText(formatCivilToTypedDate(next, mode, hourFormat));
  }

  function commitTyped(raw: string): boolean {
    if (inputRef.current) delete inputRef.current.dataset.pendingCommit;
    const trimmed = raw.trim();
    if (!trimmed) {
      setValidity("");
      setNativeInvalid(false);
      if (value) onChange("");
      setTypedText("");
      return true;
    }
    const parsedInput = parseTypedDateInput(
      trimmed,
      mode,
      { hour: parsed.hour, minute: parsed.minute },
      minYmd || undefined,
      maxYmd || undefined,
    );
    if (parsedInput) {
      setValidity("");
      setNativeInvalid(false);
      onChange(parsedInput);
      const ymdParts = parseValidYmd(parsedInput);
      if (ymdParts) {
        setViewYear(ymdParts.year);
        setViewMonth(ymdParts.month);
      }
      setTypedText(formatCivilToTypedDate(parsedInput, mode, hourFormat));
      return true;
    }
    // Preserve invalid typed text with customValidity so users see what to fix
    // and never silently submit a stale prior value.
    setValidity("Fecha inválida");
    setNativeInvalid(true);
    return false;
  }

  function handleDayPick(ymd: string) {
    if (disabled) return;
    emitDate(ymd);
    if (mode === "date") {
      hidePopover(true);
    }
  }

  function handleTodayPick() {
    if (disabled) return;
    const now = todayPartsInZone(timeZone);
    if ((minYmd && now.ymd < minYmd) || (maxYmd && now.ymd > maxYmd)) return;
    setViewYear(now.year);
    setViewMonth(now.month);
    if (mode === "datetime") {
      emitDate(now.ymd, now.hour, now.minute);
    } else {
      if (inputRef.current) delete inputRef.current.dataset.pendingCommit;
      setValidity("");
      setNativeInvalid(false);
      onChange(now.ymd);
      setTypedText(formatCivilToTypedDate(now.ymd, mode, hourFormat));
      hidePopover(true);
    }
  }

  const fallbackPlaceholder =
    placeholder ?? (mode === "datetime" ? "DD/MM/AAAA HH:MM" : "DD/MM/AAAA");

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
    if (disabled || !fallbackYmd) return;
    if (!parsed.ymd) {
      const target = parseValidYmd(fallbackYmd);
      if (target) {
        setViewYear(target.year);
        setViewMonth(target.month);
      }
    }
    emitDate(fallbackYmd, nextHour, nextMinute);
  }

  function handleInputKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
    if (event.key === "ArrowDown" && (event.altKey || !isOpen)) {
      event.preventDefault();
      showPopover();
    } else if (event.key === "Enter") {
      const hadPending = event.currentTarget.dataset.pendingCommit === "true";
      if (isOpen) {
        event.preventDefault();
        if (commitTyped(typedText)) {
          hidePopover(false);
        } else {
          inputRef.current?.reportValidity();
        }
      } else if (typedText.trim()) {
        if (!commitTyped(typedText)) {
          event.preventDefault();
          inputRef.current?.reportValidity();
        } else if (hadPending) {
          event.preventDefault();
        }
      }
    }
  }

  function handleGridKeyDown(event: KeyboardEvent<HTMLButtonElement>, cellYmd: string, idx: number) {
    let delta = 0;
    if (event.key === "ArrowLeft") delta = -1;
    else if (event.key === "ArrowRight") delta = 1;
    else if (event.key === "ArrowUp") delta = -7;
    else if (event.key === "ArrowDown") delta = 7;
    else if (event.key === "Home") {
      event.preventDefault();
      gridRef.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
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
      return;
    }
    const next = shiftYmdDays(cellYmd, delta, today);
    if ((minYmd && next.ymd < minYmd) || (maxYmd && next.ymd > maxYmd)) return;
    if (next.year === viewYear && next.month === viewMonth) {
      pendingFocusYmdRef.current = null;
      return;
    }
    pendingFocusYmdRef.current = next.ymd;
    setViewYear(next.year);
    setViewMonth(next.month);
  }

  const invalid = ariaInvalid ?? (nativeInvalid ? true : undefined);
  const isInvalid = invalid === true || invalid === "true";

  return (
    <div
      className={["ng-date-field", className].filter(Boolean).join(" ")}
      style={{ anchorName } as CSSProperties}
    >
      {name && <input type="hidden" name={name} value={value} />}
      <div className="ng-date-hybrid" data-invalid={isInvalid ? "true" : undefined} data-disabled={disabled ? "true" : undefined}>
        <input
          ref={setInputRef}
          id={id}
          type="text"
          className="ng-date-input tabular"
          inputMode={mode === "datetime" ? "text" : "numeric"}
          autoComplete="off"
          placeholder={fallbackPlaceholder}
          disabled={disabled}
          required={required}
          value={typedText}
          aria-label={ariaLabel}
          aria-labelledby={ariaLabelledBy}
          aria-invalid={invalid}
          aria-describedby={ariaDescribedBy}
          onInvalid={() => {
            setNativeInvalid(true);
          }}
          onFocus={() => {
            focusedRef.current = true;
          }}
          onChange={(event) => {
            const raw = event.target.value;
            setTypedText(raw);
            if (!raw.trim()) {
              delete event.currentTarget.dataset.pendingCommit;
              setValidity("");
              setNativeInvalid(false);
              onChange("");
              return;
            }
            const parsedInput = parseTypedDateInput(
              raw,
              mode,
              { hour: parsed.hour, minute: parsed.minute },
              minYmd || undefined,
              maxYmd || undefined,
            );
            if (parsedInput) {
              setValidity("");
              setNativeInvalid(false);
              if (mode === "datetime" && !isUnambiguousTypedDateTime(raw, hourFormat === "12")) {
                event.currentTarget.dataset.pendingCommit = "true";
              } else {
                delete event.currentTarget.dataset.pendingCommit;
                onChange(parsedInput);
                const ymdParts = parseValidYmd(parsedInput);
                if (ymdParts) {
                  setViewYear(ymdParts.year);
                  setViewMonth(ymdParts.month);
                }
              }
            } else {
              delete event.currentTarget.dataset.pendingCommit;
              setValidity("Fecha inválida");
            }
          }}
          onBlur={() => {
            focusedRef.current = false;
            commitTyped(typedText);
          }}
          onKeyDown={handleInputKeyDown}
        />
        <button
          type="button"
          className="ng-date-cal-btn"
          disabled={disabled}
          popoverTarget={popoverId}
          aria-haspopup="dialog"
          aria-expanded={isOpen}
          aria-label="Abrir calendario"
        >
          <CalendarBlank size={16} aria-hidden="true" className="ng-date-icon" />
        </button>
      </div>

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
                data-ymd={cell.ymd}
                className={classes}
                disabled={cell.disabled}
                aria-label={formatDisplayDate(cell.ymd)}
                aria-current={isToday ? "date" : undefined}
                aria-pressed={isSelected}
                onKeyDown={(e) => handleGridKeyDown(e, cell.ymd, cellIdx)}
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
                disabled={disabled}
                onClick={() => {
                  if (disabled) return;
                  if (inputRef.current) delete inputRef.current.dataset.pendingCommit;
                  setValidity("");
                  setNativeInvalid(false);
                  onChange("");
                  setTypedText("");
                  hidePopover(true);
                }}
              >
                Limpiar
              </button>
            )}
            {mode === "datetime" && (
              <button
                type="button"
                className="btn btn--primary small-button"
                onClick={() => hidePopover(true)}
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
