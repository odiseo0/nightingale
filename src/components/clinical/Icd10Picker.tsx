import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { MagnifyingGlass, X } from "@phosphor-icons/react";
import { searchIcd10Codes, type Icd10Entry } from "../../shared/api/clinical";
import {
  canPickIcd10Query,
  clearIcd10Selection,
  freeTextIcd10Selection,
  moveActiveOptionIndex,
  selectIcd10Entry,
  type Icd10Selection,
} from "./icd10-picker-helpers";

interface Icd10PickerProps {
  id?: string;
  label?: string;
  placeholder?: string;
  value: Icd10Selection;
  disabled?: boolean;
  autoFocus?: boolean;
  onChange: (next: Icd10Selection) => void;
  onCommit?: (next: Icd10Selection) => void;
}

/**
 * Buscador CIE-10 ambulatorio offline (combobox ARIA accesible por teclado).
 * Nunca bloquea al médico: permite seleccionar un código o conservar texto libre.
 */
export default function Icd10Picker({
  id,
  label = "Diagnóstico (CIE-10 o texto libre)",
  placeholder = "Ej. I10, hipertensión, faringitis…",
  value,
  disabled = false,
  autoFocus = false,
  onChange,
  onCommit,
}: Icd10PickerProps) {
  const generatedId = useId();
  const inputId = id ?? `${generatedId}-input`;
  const listboxId = `${generatedId}-listbox`;

  const [query, setQuery] = useState(value.label);
  const [results, setResults] = useState<Icd10Entry[]>([]);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const optionRefs = useRef<Array<HTMLLIElement | null>>([]);
  const reqSeqRef = useRef(0);

  useEffect(() => {
    setQuery(value.label);
  }, [value.label, value.icd10Code]);

  useEffect(() => {
    if (!open || !canPickIcd10Query(query)) {
      setResults([]);
      setSearching(false);
      setActiveIndex(-1);
      return;
    }
    const seq = ++reqSeqRef.current;
    setSearching(true);
    setSearchError(null);
    const timer = window.setTimeout(() => {
      void searchIcd10Codes(query.trim(), 15)
        .then((res) => {
          if (reqSeqRef.current !== seq) return;
          setResults(res.entries);
          setActiveIndex(res.entries.length > 0 ? 0 : -1);
        })
        .catch(() => {
          if (reqSeqRef.current !== seq) return;
          setResults([]);
          setActiveIndex(-1);
          setSearchError("No se pudo consultar el catálogo CIE-10 local. Puedes guardar el texto libre.");
        })
        .finally(() => {
          if (reqSeqRef.current === seq) setSearching(false);
        });
    }, 80);
    return () => {
      window.clearTimeout(timer);
      reqSeqRef.current += 1;
    };
  }, [open, query]);

  useEffect(() => {
    if (!open || activeIndex < 0) return;
    optionRefs.current[activeIndex]?.scrollIntoView({ block: "nearest" });
  }, [open, activeIndex, results]);

  useEffect(() => {
    function handleOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  function commitEntry(entry: Icd10Entry) {
    const next = selectIcd10Entry(entry);
    setQuery(next.label);
    setOpen(false);
    setActiveIndex(-1);
    onChange(next);
    onCommit?.(next);
  }

  function handleClear() {
    const cleared = clearIcd10Selection();
    setQuery("");
    setResults([]);
    setOpen(false);
    setActiveIndex(-1);
    onChange(cleared);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      if (open) {
        event.preventDefault();
        setOpen(false);
        setActiveIndex(-1);
      }
      return;
    }
    if (
      event.key === "ArrowDown" ||
      event.key === "ArrowUp" ||
      event.key === "Home" ||
      event.key === "End"
    ) {
      if (!open && canPickIcd10Query(query)) {
        event.preventDefault();
        setOpen(true);
        return;
      }
      if (results.length > 0) {
        event.preventDefault();
        setActiveIndex((prev) => moveActiveOptionIndex(prev, event.key as "ArrowDown" | "ArrowUp" | "Home" | "End", results.length));
      }
      return;
    }
    if (event.key === "Enter") {
      if (open && activeIndex >= 0 && results[activeIndex]) {
        event.preventDefault();
        commitEntry(results[activeIndex]);
      } else if (open && query.trim() && !value.icd10Code) {
        event.preventDefault();
        const free = freeTextIcd10Selection(query);
        setOpen(false);
        onChange(free);
        onCommit?.(free);
      } else if (!open && value.label.trim() && onCommit) {
        event.preventDefault();
        onCommit(value);
      }
    }
  }

  const showDropdown = open && canPickIcd10Query(query);
  const activeOptionId =
    showDropdown && activeIndex >= 0 && results[activeIndex]
      ? `${listboxId}-opt-${activeIndex}`
      : undefined;

  return (
    <div
      ref={containerRef}
      className="icd10-picker"
      onBlur={(event) => {
        if (!containerRef.current?.contains(event.relatedTarget as Node | null)) {
          setOpen(false);
          setActiveIndex(-1);
        }
      }}
    >
      <div className="icd10-picker__header">
        <label htmlFor={inputId}>{label}</label>
        {value.icd10Code && (
          <span className="badge tabular" data-tone="blue">
            CIE-10 · {value.icd10Code}
          </span>
        )}
      </div>

      <div className="icd10-picker__control">
        <MagnifyingGlass size={16} aria-hidden="true" className="icd10-picker__icon" />
        <input
          id={inputId}
          type="text"
          role="combobox"
          autoComplete="off"
          autoFocus={autoFocus}
          disabled={disabled}
          maxLength={300}
          aria-expanded={showDropdown}
          aria-controls={listboxId}
          aria-autocomplete="list"
          aria-activedescendant={activeOptionId}
          className="icd10-picker__input"
          placeholder={placeholder}
          value={query}
          onFocus={() => {
            if (!value.icd10Code && canPickIcd10Query(query)) setOpen(true);
          }}
          onChange={(event) => {
            const raw = event.target.value;
            setQuery(raw);
            setOpen(canPickIcd10Query(raw));
            onChange({
              icd10Code: null,
              icd10Display: null,
              label: raw,
            });
          }}
          onKeyDown={handleKeyDown}
        />
        {(query || value.icd10Code) && !disabled && (
          <button
            type="button"
            className="icd10-picker__clear"
            aria-label="Limpiar diagnóstico"
            title="Limpiar"
            onClick={handleClear}
          >
            <X size={14} aria-hidden="true" />
          </button>
        )}
      </div>

      {showDropdown && (
        <ul
          id={listboxId}
          role="listbox"
          aria-label="Sugerencias CIE-10"
          className="icd10-picker__listbox"
        >
          {searching && (
            <li className="icd10-picker__status" role="presentation">
              Buscando en catálogo local…
            </li>
          )}
          {!searching && searchError && (
            <li className="icd10-picker__status" role="presentation">
              {searchError}
            </li>
          )}
          {!searching && !searchError && results.length === 0 && (
            <li className="icd10-picker__status" role="presentation">
              Sin coincidencias en CIE-10. Presiona Enter para usar «{query.trim()}» como texto libre.
            </li>
          )}
          {!searching &&
            results.map((entry, idx) => {
              const selected = idx === activeIndex;
              return (
                <li
                  key={entry.code}
                  ref={(el) => {
                    optionRefs.current[idx] = el;
                  }}
                  id={`${listboxId}-opt-${idx}`}
                  role="option"
                  aria-selected={selected}
                  className={`icd10-picker__option${selected ? " is-active" : ""}`}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onMouseDown={(event) => {
                    event.preventDefault();
                    commitEntry(entry);
                  }}
                >
                  <span className="icd10-picker__option-code tabular">{entry.code}</span>
                  <span className="icd10-picker__option-display">{entry.display}</span>
                </li>
              );
            })}
        </ul>
      )}
    </div>
  );
}
