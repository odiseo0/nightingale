import { useEffect, useId, useMemo, useRef, useState } from "react";
import { BookOpenText, CircleNotch, MagnifyingGlass, Package, X } from "@phosphor-icons/react";
import Select from "../../components/primitives/Select";
import {
  getVademecumMonograph,
  listVademecumMonographs,
  listVademecumProducts,
  type Monograph,
} from "../../shared/api/vademecum";
import {
  buildVademecumMedicationOptions,
  extractFormPresentationAutofill,
  formatMedicationText,
  isPediatricPatientByBirthDate,
  rankMonographPosologies,
  truncateClinicalField,
  type VademecumAutofillFields,
  type VademecumMedicationOption,
} from "./vademecum-medication-helpers";

interface Props {
  inputId: string;
  value: string;
  birthDate?: string | null;
  disabled?: boolean;
  requiredMark?: boolean;
  invalid?: boolean;
  describedBy?: string;
  onBlur?: (value: string) => void;
  onValueChange: (nextName: string) => void;
  onApplyAutofill: (
    fields: Partial<VademecumAutofillFields>,
    mode: "fill_empty" | "replace",
  ) => void;
}

const SEARCH_DEBOUNCE_MS = 280;

/** Combobox de medicamento con búsqueda online en Vademécum, respaldo de texto libre y autorrelleno. */
export default function ClinicalVademecumMedicationField({
  inputId,
  value,
  birthDate,
  disabled = false,
  requiredMark = false,
  invalid = false,
  describedBy,
  onBlur,
  onValueChange,
  onApplyAutofill,
}: Props) {
  const listboxId = useId();
  const [options, setOptions] = useState<VademecumMedicationOption[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchDone, setSearchDone] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  const [selectedOption, setSelectedOption] = useState<VademecumMedicationOption | null>(null);
  const [monograph, setMonograph] = useState<Monograph | null>(null);
  const [loadingMonograph, setLoadingMonograph] = useState(false);
  const [selectedPosologyIdx, setSelectedPosologyIdx] = useState<string>("0");
  const [selectedFormIdx, setSelectedFormIdx] = useState<string>("0");

  const searchGenRef = useRef(0);
  const monographGenRef = useRef(0);
  const userEditedRef = useRef(false);
  const onApplyAutofillRef = useRef(onApplyAutofill);
  onApplyAutofillRef.current = onApplyAutofill;

  const isPediatric = useMemo(
    () => isPediatricPatientByBirthDate(birthDate),
    [birthDate],
  );

  const rankedPosologies = useMemo(
    () => (monograph ? rankMonographPosologies(monograph.posology, isPediatric) : []),
    [monograph, isPediatric],
  );

  useEffect(() => {
    const trimmed = value.trim();
    if (!userEditedRef.current) {
      return;
    }

    if (trimmed.length < 2) {
      searchGenRef.current += 1;
      setOptions([]);
      setSearching(false);
      setSearchDone(false);
      setUnavailable(false);
      setActiveIndex(-1);
      return;
    }

    const gen = ++searchGenRef.current;
    setSearching(true);
    setUnavailable(false);

    const timer = window.setTimeout(async () => {
      const [monographRes, productRes] = await Promise.allSettled([
        listVademecumMonographs({ q: trimmed, page: 1, shows: 6 }),
        listVademecumProducts({ q: trimmed, page: 1, shows: 6 }),
      ]);

      if (gen !== searchGenRef.current) return;

      const monographs = monographRes.status === "fulfilled" ? monographRes.value.items : [];
      const products = productRes.status === "fulfilled" ? productRes.value.items : [];
      const bothFailed = monographRes.status === "rejected" && productRes.status === "rejected";

      setSearching(false);
      setSearchDone(true);
      setUnavailable(bothFailed);
      setOptions(bothFailed ? [] : buildVademecumMedicationOptions(monographs, products));
      setActiveIndex(-1);
    }, SEARCH_DEBOUNCE_MS);

    return () => window.clearTimeout(timer);
  }, [value]);

  async function loadMonographForOption(option: VademecumMedicationOption) {
    const gen = ++monographGenRef.current;
    setMonograph(null);
    setSelectedPosologyIdx("0");
    setSelectedFormIdx("0");

    if (!option.monographId) {
      setLoadingMonograph(false);
      return;
    }

    setLoadingMonograph(true);
    try {
      const res = await getVademecumMonograph({ monographId: option.monographId });
      if (gen !== monographGenRef.current) return;
      setMonograph(res.monograph);

      const ranked = rankMonographPosologies(res.monograph.posology, isPediatric);
      const firstForm = res.monograph.forms[0]
        ? extractFormPresentationAutofill(res.monograph.forms[0])
        : null;
      if (ranked.length > 0) {
        setSelectedPosologyIdx(String(ranked[0].index));
        onApplyAutofillRef.current(
          {
            ...ranked[0].fields,
            strength: ranked[0].fields.strength || firstForm?.strength || "",
            dosageForm: ranked[0].fields.dosageForm || firstForm?.dosageForm || "",
          },
          "fill_empty",
        );
      } else if (firstForm) {
        setSelectedFormIdx("0");
        onApplyAutofillRef.current(firstForm, "fill_empty");
      }
    } catch {
      if (gen !== monographGenRef.current) return;
      setMonograph(null);
    } finally {
      if (gen === monographGenRef.current) {
        setLoadingMonograph(false);
      }
    }
  }

  function handleSelectOption(option: VademecumMedicationOption) {
    userEditedRef.current = false;
    onValueChange(option.label);
    setSelectedOption(option);
    setIsOpen(false);
    setActiveIndex(-1);
    void loadMonographForOption(option);
  }

  function handleClearSelection() {
    monographGenRef.current += 1;
    setSelectedOption(null);
    setMonograph(null);
    setLoadingMonograph(false);
  }

  const showListbox =
    isOpen &&
    !disabled &&
    value.trim().length >= 2 &&
    !unavailable &&
    (searching || options.length > 0 || searchDone);

  const monographOptions = options.filter((o) => o.kind === "monograph");
  const productOptions = options.filter((o) => o.kind === "product");
  const activeOption = activeIndex >= 0 && activeIndex < options.length ? options[activeIndex] : null;
  const currentPosology = rankedPosologies.find(
    (item) => String(item.index) === selectedPosologyIdx,
  );

  return (
    <div className="field">
      <label htmlFor={inputId}>
        Medicamento {requiredMark && <span aria-hidden="true">*</span>}
      </label>
      <div className="med-vademecum-combobox">
        <div className="med-vademecum-input-wrap">
          <input
            id={inputId}
            type="text"
            maxLength={240}
            required
            disabled={disabled}
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={showListbox}
            aria-controls={listboxId}
            aria-invalid={invalid ? true : undefined}
            aria-describedby={describedBy}
            aria-activedescendant={
              showListbox && activeOption ? `${listboxId}-${activeOption.key}` : undefined
            }
            placeholder="Busca en el Vademécum o escribe el nombre…"
            value={value}
            onFocus={() => setIsOpen(true)}
            onBlur={(e) => {
              setIsOpen(false);
              onBlur?.(e.target.value);
            }}
            onChange={(e) => {
              const next = e.target.value;
              userEditedRef.current = true;
              onValueChange(next);
              setIsOpen(true);
              if (selectedOption && next !== selectedOption.label) {
                handleClearSelection();
              }
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                if (options.length === 0) return;
                e.preventDefault();
                setIsOpen(true);
                setActiveIndex((prev) => (prev + 1) % options.length);
              } else if (e.key === "ArrowUp") {
                if (options.length === 0) return;
                e.preventDefault();
                setIsOpen(true);
                setActiveIndex((prev) => (prev <= 0 ? options.length - 1 : prev - 1));
              } else if (e.key === "Enter" && showListbox && activeOption) {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                e.preventDefault();
                handleSelectOption(activeOption);
              } else if (e.key === "Escape" && showListbox) {
                e.preventDefault();
                e.stopPropagation();
                setIsOpen(false);
                setActiveIndex(-1);
              }
            }}
          />
          <span className="med-vademecum-input-icon" aria-hidden="true">
            {searching ? (
              <CircleNotch size={16} className="spin" aria-hidden="true" />
            ) : (
              <MagnifyingGlass size={16} aria-hidden="true" />
            )}
          </span>
        </div>

        {showListbox && (
          <div id={listboxId} role="listbox" className="med-vademecum-listbox">
            {searching && options.length === 0 ? (
              <p className="med-vademecum-empty">Buscando en el Vademécum…</p>
            ) : options.length === 0 ? (
              <p className="med-vademecum-empty">
                Sin coincidencias en el Vademécum — se guardará como texto libre.
              </p>
            ) : (
              <>
                {monographOptions.length > 0 && (
                  <>
                    <div className="med-vademecum-group-label">
                      <BookOpenText size={14} aria-hidden="true" />
                      <span>Monografías</span>
                    </div>
                    {monographOptions.map((opt) => {
                      const idx = options.indexOf(opt);
                      const isActive = idx === activeIndex;
                      return (
                        <button
                          key={opt.key}
                          id={`${listboxId}-${opt.key}`}
                          type="button"
                          role="option"
                          aria-selected={isActive}
                          className={`med-vademecum-option${isActive ? " is-active" : ""}`}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => handleSelectOption(opt)}
                        >
                          <span className="med-vademecum-option-title">{opt.label}</span>
                          {opt.subtitle && (
                            <span className="med-vademecum-option-sub">{opt.subtitle}</span>
                          )}
                        </button>
                      );
                    })}
                  </>
                )}

                {productOptions.length > 0 && (
                  <>
                    <div className="med-vademecum-group-label">
                      <Package size={14} aria-hidden="true" />
                      <span>Productos registrados</span>
                    </div>
                    {productOptions.map((opt) => {
                      const idx = options.indexOf(opt);
                      const isActive = idx === activeIndex;
                      return (
                        <button
                          key={opt.key}
                          id={`${listboxId}-${opt.key}`}
                          type="button"
                          role="option"
                          aria-selected={isActive}
                          className={`med-vademecum-option${isActive ? " is-active" : ""}`}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => handleSelectOption(opt)}
                        >
                          <span className="med-vademecum-option-title">{opt.label}</span>
                          {opt.subtitle && (
                            <span className="med-vademecum-option-sub">{opt.subtitle}</span>
                          )}
                        </button>
                      );
                    })}
                  </>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {unavailable && (
        <small className="muted">
          Vademécum no disponible ahora; escribe el medicamento manualmente.
        </small>
      )}

      {selectedOption && (
        <div className="med-vademecum-ref">
          <div className="med-vademecum-ref-head">
            <span className="med-vademecum-ref-title">
              <BookOpenText size={14} aria-hidden="true" />
              <span>Vademécum: {selectedOption.label}</span>
            </span>
            <button
              type="button"
              className="btn btn--subtle small-button"
              onClick={handleClearSelection}
            >
              <X size={14} aria-hidden="true" />
              Quitar
            </button>
          </div>

          {selectedOption.subtitle && (
            <p className="small muted">{selectedOption.subtitle}</p>
          )}

          {loadingMonograph ? (
            <p className="small muted" role="status">
              <CircleNotch size={14} className="spin" aria-hidden="true" /> Cargando referencia posológica…
            </p>
          ) : rankedPosologies.length > 0 ? (
            <div className="med-vademecum-ref-controls">
              {rankedPosologies.length > 1 ? (
                <Select
                  aria-label="Esquema de referencia"
                  value={selectedPosologyIdx}
                  onChange={(e) => {
                    const nextIdx = e.target.value;
                    setSelectedPosologyIdx(nextIdx);
                    const found = rankedPosologies.find((item) => String(item.index) === nextIdx);
                    if (found) {
                      onApplyAutofill(found.fields, "replace");
                    }
                  }}
                >
                  {rankedPosologies.map((item) => (
                    <option key={item.index} value={String(item.index)}>
                      {item.label}
                    </option>
                  ))}
                </Select>
              ) : (
                <span className="small muted">{rankedPosologies[0].label}</span>
              )}
              <button
                type="button"
                className="btn btn--subtle small-button"
                onClick={() => {
                  const chosen = currentPosology ?? rankedPosologies[0];
                  if (chosen) {
                    onApplyAutofill(chosen.fields, "replace");
                  }
                }}
              >
                Autorellenar
              </button>
            </div>
          ) : monograph && monograph.forms.length > 0 ? (
            <div className="med-vademecum-ref-controls">
              <Select
                aria-label="Presentación de referencia"
                value={selectedFormIdx}
                onChange={(e) => {
                  const nextIdx = e.target.value;
                  setSelectedFormIdx(nextIdx);
                  const chosen = monograph.forms[Number(nextIdx)];
                  if (chosen) {
                    onApplyAutofill(extractFormPresentationAutofill(chosen), "replace");
                  }
                }}
              >
                {monograph.forms.map((form, idx) => (
                  <option key={idx} value={String(idx)}>
                    {truncateClinicalField(
                      [
                        formatMedicationText(form.concentration),
                        formatMedicationText(form.pharmaceuticalForm),
                      ]
                        .filter(Boolean)
                        .join(" · "),
                      88,
                    )}
                  </option>
                ))}
              </Select>
              <button
                type="button"
                className="btn btn--subtle small-button"
                onClick={() => {
                  const chosen = monograph.forms[Number(selectedFormIdx)] ?? monograph.forms[0];
                  if (chosen) {
                    onApplyAutofill(extractFormPresentationAutofill(chosen), "replace");
                  }
                }}
              >
                Usar presentación
              </button>
            </div>
          ) : null}

          {(rankedPosologies.length > 0 || (monograph && monograph.forms.length > 0)) && (
            <p className="small muted">
              Referencia del Vademécum; puedes editar dosis, frecuencia y vía.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
