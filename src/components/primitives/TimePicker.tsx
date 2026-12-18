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
 * Selector de hora en capa superior (`popover="auto"` + CSS Anchor Positioning)
 * alineado con el sistema de diseño de Nightingale y soporte de formato 24h/12h.
 */
const TimePicker = forwardRef<HTMLButtonElement, TimePickerProps>(function TimePicker(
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
  const triggerRef = useRef<HTMLButtonElement>(null);
  const hourListRef = useRef<HTMLDivElement>(null);
  const minuteListRef = useRef<HTMLDivElement>(null);
  const periodListRef = useRef<HTMLDivElement>(null);
  const validityInputRef = useRef<HTMLInputElement>(null);

  const setTriggerRef = (node: HTMLButtonElement | null) => {
    triggerRef.current = node;
    if (typeof ref === "function") ref(node);
    else if (ref) ref.current = node;
  };

  const parsed = parseTimeValue(value);
  const [isOpen, setIsOpen] = useState(false);
  const [nativeInvalid, setNativeInvalid] = useState(false);

  const hourFormat = getDisplayHourFormat();
  const is12h = hourFormat === "12";
  const currentPeriod: "am" | "pm" = parsed ? (parsed.hour >= 12 ? "pm" : "am") : "am";
  const currentHour12 = parsed ? parsed.hour % 12 : null;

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

  useEffect(() => {
    const el = popoverRef.current;
    if (!el) return;
    const handleToggle = (event: Event) => {
      const nextOpen = (event as ToggleEvent).newState === "open";
      setIsOpen(nextOpen);
      if (nextOpen) {
        window.requestAnimationFrame(() => {
          hourListRef.current
            ?.querySelector<HTMLElement>("[aria-pressed='true']")
            ?.scrollIntoView({ block: "nearest" });
          minuteListRef.current
            ?.querySelector<HTMLElement>("[aria-pressed='true']")
            ?.scrollIntoView({ block: "nearest" });
        });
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

  const formattedValue = parsed ? formatDisplayTime24or12(parsed.hour, parsed.minute, hourFormat) : "";
  const fallbackPlaceholder = placeholder ?? "Seleccionar hora";

  function hidePopover(restoreTriggerFocus = false) {
    popoverRef.current?.hidePopover?.();
    if (restoreTriggerFocus) {
      window.requestAnimationFrame(() => {
        triggerRef.current?.focus({ preventScroll: true });
      });
    }
  }

  function handleSelectHour(hourKey: number) {
    const nextMinute = parsed?.minute ?? 0;
    const nextHour24 = is12h ? (currentPeriod === "pm" ? (hourKey % 12) + 12 : hourKey % 12) : hourKey;
    onChange(formatClock24Value(nextHour24, nextMinute));
  }

  function handleSelectMinute(minute: number) {
    const fallbackHour = parsed ? parsed.hour : 8;
    onChange(formatClock24Value(fallbackHour, minute));
  }

  function handleSelectPeriod(period: "am" | "pm") {
    const baseHour12 = parsed ? parsed.hour % 12 : period === "am" ? 8 : 2;
    const nextMinute = parsed?.minute ?? 0;
    const nextHour24 = period === "pm" ? baseHour12 + 12 : baseHour12;
    onChange(formatClock24Value(nextHour24, nextMinute));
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

  return (
    <div className={["ng-date-field", className].filter(Boolean).join(" ")}>
      {name && <input type="hidden" name={name} value={value} />}
      <button
        ref={setTriggerRef}
        id={id}
        type="button"
        className="ng-date-trigger ng-time-trigger"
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
        <Clock size={16} aria-hidden="true" className="ng-date-icon" />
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
                onClick={() => {
                  onChange("");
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
