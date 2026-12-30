import {
  forwardRef,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from "react";
import { Clock } from "@phosphor-icons/react";
import { getDisplayHourFormat } from "../../features/appointments/presentation";
import { formatDisplayTime24or12 } from "../../shared/ui/format";
import { isUnambiguousTypedTime, parseTypedTimeInput } from "./picker-utils";

export { parseTypedTimeInput } from "./picker-utils";

export interface TimePickerProps {
  value: string;
  onChange: (value: string) => void;
  id?: string;
  name?: string;
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  minuteStep?: number;
  allowEndOfDay?: boolean;
  className?: string;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  "aria-invalid"?: boolean | "true" | "false";
  "aria-describedby"?: string;
}

const CLOCK_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function parseTimeValue(raw: string): { hour: number; minute: number } | null {
  const match = CLOCK_RE.exec(raw.trim());
  if (!match) return null;
  return { hour: Number(match[1]), minute: Number(match[2]) };
}

function formatClock24Value(hour: number, minute: number): string {
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

/**
 * Selector híbrido de hora: permite teclear directamente (`HH:MM`, `0930`, `2:15 pm`)
 * y abrir el popover en capa superior con cierre automático al completar la selección.
 */
const TimePicker = forwardRef<HTMLInputElement, TimePickerProps>(function TimePicker(
  {
    value,
    onChange,
    id,
    name,
    placeholder,
    disabled = false,
    required = false,
    minuteStep = 5,
    allowEndOfDay = false,
    className,
    "aria-label": ariaLabel,
    "aria-labelledby": ariaLabelledBy,
    "aria-invalid": ariaInvalid,
    "aria-describedby": ariaDescribedBy,
  },
  ref,
) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const popoverId = `ng-tp-pop-${uid}`;
  const anchorName = `--ng-tp-${uid}`;
  const popoverRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const hourListRef = useRef<HTMLDivElement>(null);
  const minuteListRef = useRef<HTMLDivElement>(null);
  const periodListRef = useRef<HTMLDivElement>(null);
  const focusedRef = useRef(false);
  const pickedHourRef = useRef(false);
  const pickedMinuteRef = useRef(false);
  const pickedPeriodRef = useRef(false);

  const setInputRef = (node: HTMLInputElement | null) => {
    inputRef.current = node;
    if (typeof ref === "function") ref(node);
    else if (ref) ref.current = node;
  };

  const parsed = parseTimeValue(value);
  const hourFormat = getDisplayHourFormat();
  const is12h = hourFormat === "12";
  const formattedValue = parsed ? formatDisplayTime24or12(parsed.hour, parsed.minute, hourFormat) : "";
  const formattedValueRef = useRef(formattedValue);
  formattedValueRef.current = formattedValue;

  const [isOpen, setIsOpen] = useState(false);
  const [nativeInvalid, setNativeInvalid] = useState(false);
  const [typedText, setTypedText] = useState<string>(() => formattedValue);

  const currentPeriod: "am" | "pm" = parsed ? (parsed.hour >= 12 ? "pm" : "am") : "am";
  const currentHour12 = parsed ? parsed.hour % 12 : null;

  useEffect(() => {
    if (!focusedRef.current) {
      setNativeInvalid(false);
      setTypedText(formattedValue);
      inputRef.current?.setCustomValidity("");
      if (inputRef.current) delete inputRef.current.dataset.pendingCommit;
    } else if (value) {
      setNativeInvalid(false);
    }
  }, [value, formattedValue]);

  useEffect(() => {
    const form = inputRef.current?.form;
    if (!form) return;
    const handleReset = () => {
      setNativeInvalid(false);
      setTypedText(formattedValueRef.current);
      inputRef.current?.setCustomValidity("");
      if (inputRef.current) delete inputRef.current.dataset.pendingCommit;
    };
    const handleSubmitGuard = (event: SubmitEvent) => {
      const input = inputRef.current;
      if (!input || input.disabled) return;
      if (input.dataset.pendingCommit === "true") {
        input.setCustomValidity("Confirma la hora con Enter antes de enviar");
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
      setTypedText(formattedValueRef.current);
      if (inputRef.current) {
        inputRef.current.setCustomValidity("");
        delete inputRef.current.dataset.pendingCommit;
      }
    }
  }, [disabled]);

  useEffect(() => {
    const el = popoverRef.current;
    if (!el) return;
    const handleToggle = (event: Event) => {
      const nextOpen = (event as ToggleEvent).newState === "open";
      setIsOpen(nextOpen);
      if (nextOpen) {
        // Require explicit picks in the current open session before auto-closing.
        pickedHourRef.current = false;
        pickedMinuteRef.current = false;
        pickedPeriodRef.current = false;
        window.requestAnimationFrame(() => {
          hourListRef.current
            ?.querySelector<HTMLElement>("[aria-pressed='true']")
            ?.scrollIntoView({ block: "nearest" });
          minuteListRef.current
            ?.querySelector<HTMLElement>("[aria-pressed='true']")
            ?.scrollIntoView({ block: "nearest" });
        });
      } else if (document.activeElement === document.body) {
        inputRef.current?.focus({ preventScroll: true });
      }
    };
    el.addEventListener("toggle", handleToggle);
    return () => el.removeEventListener("toggle", handleToggle);
  }, []);

  const hourItems = useMemo(() => {
    if (is12h) {
      return [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((h12) => ({
        key: h12,
        label: String(h12 === 0 ? 12 : h12).padStart(2, "0"),
      }));
    }
    return Array.from({ length: 24 }, (_, h24) => ({
      key: h24,
      label: String(h24).padStart(2, "0"),
    }));
  }, [is12h]);

  const minuteItems = useMemo(() => {
    const safeStep = Number.isInteger(minuteStep) && minuteStep > 0 && minuteStep <= 30 ? minuteStep : 5;
    const set = new Set<number>();
    for (let m = 0; m < 60; m += safeStep) {
      set.add(m);
    }
    if (parsed) {
      set.add(parsed.minute);
    }
    if (allowEndOfDay && (parsed?.hour ?? 8) === 23) {
      set.add(59);
    }
    return Array.from(set)
      .sort((a, b) => a - b)
      .map((m) => ({
        key: m,
        label: String(m).padStart(2, "0"),
      }));
  }, [minuteStep, parsed, allowEndOfDay]);

  const fallbackPlaceholder = placeholder ?? "HH:MM";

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

  function commitValue(nextValue: string) {
    if (inputRef.current) delete inputRef.current.dataset.pendingCommit;
    inputRef.current?.setCustomValidity("");
    setNativeInvalid(false);
    onChange(nextValue);
    const nextParsed = parseTimeValue(nextValue);
    setTypedText(
      nextParsed ? formatDisplayTime24or12(nextParsed.hour, nextParsed.minute, hourFormat) : "",
    );
  }

  function maybeAutoClose() {
    if (pickedHourRef.current && pickedMinuteRef.current && (!is12h || pickedPeriodRef.current)) {
      hidePopover(true);
    }
  }

  function handleSelectHour(hourKey: number) {
    if (disabled) return;
    pickedHourRef.current = true;
    const nextMinute = parsed?.minute ?? 0;
    const nextHour24 = is12h ? (currentPeriod === "pm" ? (hourKey % 12) + 12 : hourKey % 12) : hourKey;
    commitValue(formatClock24Value(nextHour24, nextMinute));
    maybeAutoClose();
  }

  function handleSelectMinute(minute: number) {
    if (disabled) return;
    pickedMinuteRef.current = true;
    const fallbackHour = parsed ? parsed.hour : 8;
    commitValue(formatClock24Value(fallbackHour, minute));
    maybeAutoClose();
  }

  function handleSelectPeriod(period: "am" | "pm") {
    if (disabled) return;
    pickedPeriodRef.current = true;
    const baseHour12 = parsed ? parsed.hour % 12 : period === "am" ? 8 : 2;
    const nextMinute = parsed?.minute ?? 0;
    const nextHour24 = period === "pm" ? baseHour12 + 12 : baseHour12;
    commitValue(formatClock24Value(nextHour24, nextMinute));
    maybeAutoClose();
  }

  function handleColumnKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    containerRef: React.RefObject<HTMLDivElement | null>,
    idx: number,
  ) {
    let targetIdx: number | null = null;
    const buttons = Array.from(
      containerRef.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? [],
    );
    if (buttons.length === 0) return;
    if (event.key === "ArrowDown") targetIdx = Math.min(buttons.length - 1, idx + 1);
    else if (event.key === "ArrowUp") targetIdx = Math.max(0, idx - 1);
    else if (event.key === "Home") targetIdx = 0;
    else if (event.key === "End") targetIdx = buttons.length - 1;
    else return;

    event.preventDefault();
    buttons[targetIdx]?.focus();
  }

  function commitTyped(raw: string): boolean {
    if (inputRef.current) delete inputRef.current.dataset.pendingCommit;
    const trimmed = raw.trim();
    if (!trimmed) {
      inputRef.current?.setCustomValidity("");
      setNativeInvalid(false);
      if (value) onChange("");
      setTypedText("");
      return true;
    }
    const parsedClock = parseTypedTimeInput(trimmed);
    if (parsedClock) {
      commitValue(parsedClock);
      return true;
    }
    // Preserve invalid typed text with customValidity so users see what to fix
    // and never silently submit a stale prior value.
    inputRef.current?.setCustomValidity("Hora inválida");
    setNativeInvalid(true);
    return false;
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
              inputRef.current?.setCustomValidity("");
              setNativeInvalid(false);
              onChange("");
              return;
            }
            const parsedClock = parseTypedTimeInput(raw);
            if (parsedClock) {
              inputRef.current?.setCustomValidity("");
              setNativeInvalid(false);
              if (isUnambiguousTypedTime(raw, is12h)) {
                delete event.currentTarget.dataset.pendingCommit;
                onChange(parsedClock);
              } else {
                event.currentTarget.dataset.pendingCommit = "true";
              }
            } else {
              delete event.currentTarget.dataset.pendingCommit;
              inputRef.current?.setCustomValidity("Hora inválida");
            }
          }}
          onBlur={() => {
            focusedRef.current = false;
            commitTyped(typedText);
          }}
          onKeyDown={(event) => {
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
          }}
        />
        <button
          type="button"
          className="ng-date-cal-btn"
          disabled={disabled}
          popoverTarget={popoverId}
          aria-haspopup="dialog"
          aria-expanded={isOpen}
          aria-label="Abrir selector de hora"
        >
          <Clock size={16} aria-hidden="true" className="ng-date-icon" />
        </button>
      </div>

      <div
        ref={popoverRef}
        id={popoverId}
        popover="auto"
        role="dialog"
        aria-modal="false"
        aria-label="Selector de hora"
        className={`ng-time-popover${is12h ? " ng-time-popover--12h" : ""}`}
        style={{ positionAnchor: anchorName } as CSSProperties}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="ng-time-header">
          <Clock size={16} aria-hidden="true" className="ng-date-icon" />
          <strong className="tabular">{formattedValue || "--:--"}</strong>
        </div>

        <div className={`ng-time-columns${is12h ? " ng-time-columns--12h" : ""}`}>
          <div className="ng-time-column">
            <span className="ng-time-col-label" id={`${popoverId}-hour-lbl`}>
              Hora
            </span>
            <div
              ref={hourListRef}
              className="ng-time-list"
              role="group"
              aria-labelledby={`${popoverId}-hour-lbl`}
            >
              {hourItems.map((item, idx) => {
                const selected = is12h
                  ? currentHour12 === item.key
                  : parsed?.hour === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    className={`ng-time-option${selected ? " is-selected" : ""}`}
                    aria-pressed={selected}
                    onKeyDown={(e) => handleColumnKeyDown(e, hourListRef, idx)}
                    onClick={() => handleSelectHour(item.key)}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="ng-time-column">
            <span className="ng-time-col-label" id={`${popoverId}-min-lbl`}>
              Min
            </span>
            <div
              ref={minuteListRef}
              className="ng-time-list"
              role="group"
              aria-labelledby={`${popoverId}-min-lbl`}
            >
              {minuteItems.map((item, idx) => {
                const selected = parsed?.minute === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    className={`ng-time-option${selected ? " is-selected" : ""}`}
                    aria-pressed={selected}
                    onKeyDown={(e) => handleColumnKeyDown(e, minuteListRef, idx)}
                    onClick={() => handleSelectMinute(item.key)}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>

          {is12h && (
            <div className="ng-time-column">
              <span className="ng-time-col-label" id={`${popoverId}-period-lbl`}>
                Período
              </span>
              <div
                ref={periodListRef}
                className="ng-time-list ng-time-list--period"
                role="group"
                aria-labelledby={`${popoverId}-period-lbl`}
              >
                {(["am", "pm"] as const).map((period, idx) => {
                  const selected = parsed !== null && currentPeriod === period;
                  return (
                    <button
                      key={period}
                      type="button"
                      className={`ng-time-option${selected ? " is-selected" : ""}`}
                      aria-pressed={selected}
                      onKeyDown={(e) => handleColumnKeyDown(e, periodListRef, idx)}
                      onClick={() => handleSelectPeriod(period)}
                    >
                      {period === "am" ? "a. m." : "p. m."}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="ng-date-footer">
          <div>
            {!required && Boolean(value) && (
              <button
                type="button"
                className="btn btn--subtle small-button"
                disabled={disabled}
                onClick={() => {
                  if (disabled) return;
                  commitValue("");
                  hidePopover(true);
                }}
              >
                Limpiar
              </button>
            )}
          </div>
          <button
            type="button"
            className="btn btn--primary small-button"
            onClick={() => hidePopover(true)}
          >
            Listo
          </button>
        </div>
      </div>
    </div>
  );
});

export default TimePicker;
