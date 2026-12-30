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
import { CaretDown, Check, X } from "@phosphor-icons/react";
import { filterComboboxOptions, type SearchableOption } from "./picker-utils";

export { filterComboboxOptions, normalizeSearchText } from "./picker-utils";

export interface ComboboxOption extends SearchableOption {
  value: string;
  label: string;
  description?: string;
  keywords?: string;
  disabled?: boolean;
}

export interface ComboboxProps {
  options: readonly ComboboxOption[];
  value: string;
  onChange: (value: string) => void;
  id?: string;
  name?: string;
  placeholder?: string;
  emptyText?: string;
  clearable?: boolean;
  disabled?: boolean;
  required?: boolean;
  className?: string;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  "aria-invalid"?: boolean | "true" | "false";
  "aria-describedby"?: string;
}

function findNextEnabledIndex(
  items: readonly ComboboxOption[],
  start: number,
  step: 1 | -1,
): number {
  if (items.length === 0) return -1;
  for (let i = 0; i < items.length; i += 1) {
    const idx = (start + step * i + items.length) % items.length;
    if (!items[idx]?.disabled) return idx;
  }
  return -1;
}

/**
 * Selector buscable WAI-ARIA tolerante a acentos, renderizado en capa superior
 * (`popover="manual"`) con navegación por teclado.
 */
const Combobox = forwardRef<HTMLInputElement, ComboboxProps>(function Combobox(
  {
    options,
    value,
    onChange,
    id,
    name,
    placeholder = "Buscar y seleccionar…",
    emptyText = "Sin coincidencias",
    clearable = false,
    disabled = false,
    required = false,
    className,
    "aria-label": ariaLabel,
    "aria-labelledby": ariaLabelledBy,
    "aria-invalid": ariaInvalid,
    "aria-describedby": ariaDescribedBy,
  },
  ref,
) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const listboxId = `ng-cb-list-${uid}`;
  const anchorName = `--ng-cb-${uid}`;
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const skipFocusOpenRef = useRef(false);
  const [nativeInvalid, setNativeInvalid] = useState(false);

  const setInputRef = (node: HTMLInputElement | null) => {
    inputRef.current = node;
    if (typeof ref === "function") ref(node);
    else if (ref) ref.current = node;
  };

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) ?? null,
    [options, value],
  );
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [dirtyQuery, setDirtyQuery] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  const filtered = useMemo(
    () => filterComboboxOptions(options, open && dirtyQuery ? query : ""),
    [options, open, dirtyQuery, query],
  );

  useEffect(() => {
    if (value) setNativeInvalid(false);
  }, [value]);

  useEffect(() => {
    const form = inputRef.current?.form;
    if (!form) return;
    const handleReset = () => setNativeInvalid(false);
    form.addEventListener("reset", handleReset);
    return () => form.removeEventListener("reset", handleReset);
  }, []);

  useEffect(() => {
    if (!open) return;
    setActiveIndex((prev) => {
      if (filtered.length === 0) return -1;
      if (prev >= 0 && prev < filtered.length && !filtered[prev]?.disabled) return prev;
      return findNextEnabledIndex(filtered, 0, 1);
    });
  }, [open, filtered]);

  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    if (required && !value && open && query.trim()) {
      input.setCustomValidity("Selecciona una opción de la lista");
    } else {
      input.setCustomValidity("");
    }
  }, [required, value, open, query]);

  useEffect(() => {
    if (!open || activeIndex < 0) return;
    const optionEl = listRef.current?.querySelector<HTMLElement>(
      `[id="${listboxId}-opt-${activeIndex}"]`,
    );
    optionEl?.scrollIntoView?.({ block: "nearest" });
  }, [open, activeIndex, listboxId]);

  useEffect(() => {
    const el = listRef.current;
    if (!el || typeof el.showPopover !== "function" || typeof el.hidePopover !== "function") {
      return;
    }
    try {
      if (open && !disabled) {
        if (!el.matches(":popover-open")) el.showPopover();
      } else if (el.matches(":popover-open")) {
        el.hidePopover();
      }
    } catch {
      /* ignorar si el nodo no está conectado */
    }
  }, [open, disabled]);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      const target = event.target as Node | null;
      if (wrapRef.current?.contains(target) || listRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
      setDirtyQuery(false);
      setQuery("");
    }
    window.addEventListener("pointerdown", onPointerDown);
    return () => window.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  function openList() {
    if (disabled) return;
    setQuery(selectedOption?.label ?? "");
    setDirtyQuery(false);
    setOpen(true);
    const selectedIdx = options.findIndex((opt) => opt.value === value && !opt.disabled);
    setActiveIndex(selectedIdx >= 0 ? selectedIdx : findNextEnabledIndex(options, 0, 1));
  }

  function closeList() {
    setOpen(false);
    setDirtyQuery(false);
    setQuery("");
  }

  function selectOption(opt: ComboboxOption) {
    if (opt.disabled) return;
    setNativeInvalid(false);
    onChange(opt.value);
    skipFocusOpenRef.current = document.activeElement !== inputRef.current;
    closeList();
    inputRef.current?.focus({ preventScroll: true });
  }

  function handleContainerKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
    if (event.key === "Escape" && open) {
      event.preventDefault();
      event.stopPropagation();
      closeList();
      inputRef.current?.focus({ preventScroll: true });
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!open) {
        openList();
        return;
      }
      setActiveIndex((prev) => findNextEnabledIndex(filtered, prev < 0 ? 0 : prev + 1, 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) {
        openList();
        return;
      }
      setActiveIndex((prev) =>
        findNextEnabledIndex(filtered, prev < 0 ? Math.max(0, filtered.length - 1) : prev - 1, -1),
      );
    } else if (event.key === "Home" && open) {
      event.preventDefault();
      setActiveIndex(findNextEnabledIndex(filtered, 0, 1));
    } else if (event.key === "End" && open) {
      event.preventDefault();
      setActiveIndex(findNextEnabledIndex(filtered, Math.max(0, filtered.length - 1), -1));
    } else if (event.key === "Enter" && open) {
      event.preventDefault();
      const target = filtered[activeIndex];
      if (target && !target.disabled) {
        selectOption(target);
      }
    }
  }

  const invalid = ariaInvalid ?? (nativeInvalid ? true : undefined);
  const isInvalid = invalid === true || invalid === "true";
  const activeOption = open && activeIndex >= 0 ? filtered[activeIndex] ?? null : null;
  const activeOptionId = activeOption ? `${listboxId}-opt-${activeIndex}` : undefined;
  const displayValue = open ? query : (selectedOption?.label ?? "");

  return (
    <div
      ref={wrapRef}
      className={["ng-date-field", "ng-combobox", className].filter(Boolean).join(" ")}
      style={{ anchorName } as CSSProperties}
      onKeyDown={handleContainerKeyDown}
      onBlur={(event) => {
        const next = event.relatedTarget as Node | null;
        if (next && (wrapRef.current?.contains(next) || listRef.current?.contains(next))) {
          return;
        }
        closeList();
      }}
    >
      {name && <input type="hidden" name={name} value={value} />}
      <div
        className="ng-date-hybrid"
        data-invalid={isInvalid ? "true" : undefined}
        data-disabled={disabled ? "true" : undefined}
      >
        <input
          ref={setInputRef}
          id={id}
          type="text"
          role="combobox"
          className="ng-date-input"
          autoComplete="off"
          placeholder={placeholder}
          disabled={disabled}
          required={required}
          value={displayValue}
          aria-expanded={open}
          aria-controls={listboxId}
          aria-autocomplete="list"
          aria-activedescendant={activeOptionId}
          aria-label={ariaLabel}
          aria-labelledby={ariaLabelledBy}
          aria-invalid={invalid}
          aria-describedby={ariaDescribedBy}
          onInvalid={() => {
            setNativeInvalid(true);
          }}
          onClick={() => {
            if (!disabled && !open) openList();
          }}
          onFocus={(event) => {
            if (skipFocusOpenRef.current) {
              skipFocusOpenRef.current = false;
              return;
            }
            if (!disabled) {
              openList();
              event.currentTarget.select();
            }
          }}
          onChange={(event) => {
            const nextQuery = event.target.value;
            setOpen(true);
            setDirtyQuery(true);
            setQuery(nextQuery);
            setActiveIndex(findNextEnabledIndex(filterComboboxOptions(options, nextQuery), 0, 1));
          }}
          onKeyDown={handleKeyDown}
        />
        {clearable && Boolean(value) && !disabled && (
          <button
            type="button"
            className="ng-date-cal-btn"
            aria-label="Limpiar selección"
            onClick={() => {
              onChange("");
              skipFocusOpenRef.current = document.activeElement !== inputRef.current;
              closeList();
              inputRef.current?.focus({ preventScroll: true });
            }}
          >
            <X size={14} aria-hidden="true" />
          </button>
        )}
        <button
          type="button"
          className="ng-date-cal-btn"
          disabled={disabled}
          tabIndex={-1}
          aria-label="Mostrar opciones"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            if (disabled) return;
            if (open) {
              skipFocusOpenRef.current = document.activeElement !== inputRef.current;
              closeList();
            } else {
              openList();
            }
            inputRef.current?.focus({ preventScroll: true });
          }}
        >
          <CaretDown size={14} aria-hidden="true" className="ng-date-icon" />
        </button>
      </div>

      <div
        ref={listRef}
        id={listboxId}
        popover="manual"
        role="listbox"
        aria-label={ariaLabel ?? (ariaLabelledBy ? undefined : "Opciones")}
        aria-labelledby={ariaLabel ? undefined : ariaLabelledBy}
        className="ng-combobox-popover"
        style={{ positionAnchor: anchorName } as CSSProperties}
        onMouseDown={(event) => event.preventDefault()}
      >
        {filtered.length === 0 ? (
          <p className="ng-combobox-empty small muted">{emptyText}</p>
        ) : (
          filtered.map((opt, idx) => {
            const selected = opt.value === value;
            const active = idx === activeIndex;
            return (
              <div
                key={opt.value}
                id={`${listboxId}-opt-${idx}`}
                role="option"
                aria-selected={selected}
                aria-disabled={opt.disabled || undefined}
                className={[
                  "ng-combobox-option",
                  active ? "is-active" : "",
                  selected ? "is-selected" : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
                onMouseEnter={() => {
                  if (!opt.disabled) setActiveIndex(idx);
                }}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => selectOption(opt)}
              >
                <span className="ng-combobox-option-copy">
                  <span className="ng-combobox-option-label">{opt.label}</span>
                  {opt.description && (
                    <span className="small muted">{opt.description}</span>
                  )}
                </span>
                {selected && <Check size={16} aria-hidden="true" />}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
});

export default Combobox;
