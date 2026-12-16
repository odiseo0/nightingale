import { FormEvent, useCallback, useEffect, useId, useRef, useState } from "react";
import { CheckCircle, Info, Plus, ShieldCheck, WarningCircle } from "@phosphor-icons/react";
import Modal from "../../components/primitives/Modal";
import {
  evaluateLocalDentalAnestheticCeiling,
  invalidatePediatricDentalPreventive,
  listPediatricDentalPreventive,
  recordPediatricDentalPreventive,
  updatePediatricDentalPreventive,
  visibleClinical,
  type AgeGuidanceBand,
  type CariesRiskLevel,
  type DentalAnestheticCeilingResult,
  type EntityView,
  type EruptionStage,
  type PediatricDentalPreventiveState,
} from "../../shared/api/clinical";
import { clinicalErrorMessage } from "./presentation";
import { baseOfClinical, formatClinicalKnownDate, isValidClinicalDate } from "./record-helpers";
import {
  AGE_GUIDANCE_BAND_LABELS,
  CARIES_RISK_LABELS,
  ERUPTION_STAGE_LABELS,
  parseFdiTeethInput,
  partitionPediatricDentalPreventive,
} from "./specialty-helpers";

interface Props {
  patientId: string;
  patientName: string;
  zone: string;
  writable: boolean;
  moduleInactive?: boolean;
  onChanged: () => Promise<void>;
}

type PreventiveFieldErrorKey =
  | "fluorideProduct"
  | "fluorideNextDueDate"
  | "sealants"
  | "erupting"
  | "exfoliating";

const WEIGHT_SOURCE_LABELS: Record<DentalAnestheticCeilingResult["weightSource"], string> = {
  measured: "Peso medido local",
  override: "Peso manual de referencia",
  missing: "Sin peso disponible",
};

/**
 * Panel unificado de Odontopediatría (`4A` tope ponderal AAPD de anestésicos locales +
 * `4B` protocolos preventivos odontopediátricos tipados).
 */
export default function ClinicalPediatricDentistryPanel({
  patientId,
  patientName,
  zone,
  writable,
  moduleInactive = false,
  onChanged,
}: Props) {
  const formId = useId();
  const [weightOverride, setWeightOverride] = useState("");
  const [cartridgeVolume, setCartridgeVolume] = useState("1.8");
  const [ceiling, setCeiling] = useState<DentalAnestheticCeilingResult | null>(null);
  const [ceilingError, setCeilingError] = useState<string | null>(null);

  const [rows, setRows] = useState<EntityView<PediatricDentalPreventiveState>[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFeedback, setStatusFeedback] = useState<string | null>(null);
  const [showInvalidated, setShowInvalidated] = useState(false);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingRow, setEditingRow] = useState<EntityView<PediatricDentalPreventiveState> | null>(
    null,
  );
  const [cariesRiskLevel, setCariesRiskLevel] = useState<CariesRiskLevel>("moderate");
  const [eruptionStage, setEruptionStage] = useState<EruptionStage>("mixed");
  const [fluorideApplied, setFluorideApplied] = useState(false);
  const [fluorideProduct, setFluorideProduct] = useState("");
  const [fluorideNextDueDate, setFluorideNextDueDate] = useState("");
  const [sealantsInput, setSealantsInput] = useState("");
  const [eruptingInput, setEruptingInput] = useState("");
  const [exfoliatingInput, setExfoliatingInput] = useState("");
  const [hygieneGuidance, setHygieneGuidance] = useState(true);
  const [dietCounseling, setDietCounseling] = useState(true);
  const [ageGuidanceBand, setAgeGuidanceBand] = useState<AgeGuidanceBand | "">("6_12y");
  const [notes, setNotes] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<PreventiveFieldErrorKey, string>>>(
    {},
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [invalidatingRow, setInvalidatingRow] =
    useState<EntityView<PediatricDentalPreventiveState> | null>(null);
  const [invalidateReason, setInvalidateReason] = useState("");
  const [invalidateError, setInvalidateError] = useState<string | null>(null);
  const [invalidating, setInvalidating] = useState(false);

  const busyRef = useRef(false);
  const ceilingGenRef = useRef(0);
  const preventiveGenRef = useRef(0);
  const activePatientIdRef = useRef(patientId);
  activePatientIdRef.current = patientId;
  const fluorideProductRef = useRef<HTMLInputElement>(null);
  const fluorideDueRef = useRef<HTMLInputElement>(null);
  const sealantsRef = useRef<HTMLInputElement>(null);
  const eruptingRef = useRef<HTMLInputElement>(null);
  const exfoliatingRef = useRef<HTMLInputElement>(null);
  const invalidateReasonRef = useRef<HTMLTextAreaElement>(null);
  const cancelInvalidateBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setWeightOverride("");
    setCartridgeVolume("1.8");
    setCeiling(null);
    setCeilingError(null);
    setRows([]);
    setError(null);
    setStatusFeedback(null);
    setEditorOpen(false);
    setEditingRow(null);
    setInvalidatingRow(null);
    setInvalidateReason("");
    setInvalidateError(null);
  }, [patientId]);

  const loadCeiling = useCallback(async () => {
    const targetPatient = patientId;
    const gen = ++ceilingGenRef.current;
    setCeilingError(null);
    try {
      const res = await evaluateLocalDentalAnestheticCeiling(targetPatient, {
        weightKgOverride: weightOverride.trim() || null,
        cartridgeVolumeMl: cartridgeVolume.trim() || "1.8",
      });
      if (gen !== ceilingGenRef.current || activePatientIdRef.current !== targetPatient) return;
      setCeiling(res);
    } catch (err: unknown) {
      if (gen !== ceilingGenRef.current || activePatientIdRef.current !== targetPatient) return;
      setCeiling(null);
      setCeilingError(clinicalErrorMessage(err));
    }
  }, [patientId, weightOverride, cartridgeVolume]);

  const loadPreventive = useCallback(async () => {
    const targetPatient = patientId;
    const gen = ++preventiveGenRef.current;
    setLoading(true);
    setError(null);
    try {
      const list = await listPediatricDentalPreventive(targetPatient);
      if (gen !== preventiveGenRef.current || activePatientIdRef.current !== targetPatient) return;
      setRows(list);
    } catch (err: unknown) {
      if (gen !== preventiveGenRef.current || activePatientIdRef.current !== targetPatient) return;
      setError(clinicalErrorMessage(err));
    } finally {
      if (gen === preventiveGenRef.current && activePatientIdRef.current === targetPatient) {
        setLoading(false);
      }
    }
  }, [patientId]);

  useEffect(() => {
    void loadCeiling();
  }, [loadCeiling]);

  useEffect(() => {
    void loadPreventive();
  }, [loadPreventive]);

  function clearFieldError(key: PreventiveFieldErrorKey) {
    setFieldErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
    setFormError(null);
  }

  function openNewForm() {
    setEditingRow(null);
    setCariesRiskLevel("moderate");
    setEruptionStage("mixed");
    setFluorideApplied(false);
    setFluorideProduct("");
    setFluorideNextDueDate("");
    setSealantsInput("");
    setEruptingInput("");
    setExfoliatingInput("");
    setHygieneGuidance(true);
    setDietCounseling(true);
    setAgeGuidanceBand("6_12y");
    setNotes("");
    setFieldErrors({});
    setFormError(null);
    setStatusFeedback(null);
    setEditorOpen(true);
  }

  function openEditForm(row: EntityView<PediatricDentalPreventiveState>) {
    const state = visibleClinical(row);
    if (!state) return;
    setEditingRow(row);
    setCariesRiskLevel(state.cariesRiskLevel);
    setEruptionStage(state.eruptionStage);
    setFluorideApplied(state.fluorideVarnishApplied);
    setFluorideProduct(state.fluorideVarnishProduct ?? "");
    setFluorideNextDueDate(state.fluorideNextDueDate ?? "");
    setSealantsInput(state.sealantTeethFdi.join(", "));
    setEruptingInput(state.eruptingTeethFdi.join(", "));
    setExfoliatingInput(state.exfoliatingTeethFdi.join(", "));
    setHygieneGuidance(state.hygieneGuidanceGiven);
    setDietCounseling(state.dietCounselingGiven);
    setAgeGuidanceBand(state.ageGuidanceBand ?? "");
    setNotes(state.notes ?? "");
    setFieldErrors({});
    setFormError(null);
    setStatusFeedback(null);
    setEditorOpen(true);
  }

  async function handleSavePreventive(event: FormEvent) {
    event.preventDefault();
    if (busyRef.current || saving) return;

    const nextFieldErrors: Partial<Record<PreventiveFieldErrorKey, string>> = {};
    let firstInvalidRef: HTMLInputElement | null = null;

    if (!fluorideApplied && fluorideProduct.trim()) {
      nextFieldErrors.fluorideProduct =
        "Active «Barniz de flúor aplicado» antes de indicar un producto.";
      firstInvalidRef ??= fluorideProductRef.current;
    }

    const dueTrimmed = fluorideNextDueDate.trim();
    if (dueTrimmed && !isValidClinicalDate(dueTrimmed)) {
      nextFieldErrors.fluorideNextDueDate =
        "Use formato de fecha clínica AAAA, AAAA-MM o AAAA-MM-DD.";
      firstInvalidRef ??= fluorideDueRef.current;
    }

    const sealants = parseFdiTeethInput(sealantsInput, false);
    if (!sealants.ok) {
      nextFieldErrors.sealants =
        "Piezas FDI inválidas: indique códigos 11–48 o 51–85 separados por coma sin duplicados.";
      firstInvalidRef ??= sealantsRef.current;
    }

    const erupting = parseFdiTeethInput(eruptingInput, false);
    if (!erupting.ok) {
      nextFieldErrors.erupting =
        "Piezas en erupción inválidas: indique códigos FDI válidos sin duplicados.";
      firstInvalidRef ??= eruptingRef.current;
    }

    const exfoliating = parseFdiTeethInput(exfoliatingInput, true);
    if (!exfoliating.ok) {
      nextFieldErrors.exfoliating =
        "Piezas en recambio inválidas: solo se admiten temporales 51–85 sin duplicados.";
      firstInvalidRef ??= exfoliatingRef.current;
    }

    if (
      Object.keys(nextFieldErrors).length > 0 ||
      !sealants.ok ||
      !erupting.ok ||
      !exfoliating.ok
    ) {
      setFieldErrors(nextFieldErrors);
      setFormError("Revise los campos marcados antes de guardar el protocolo.");
      firstInvalidRef?.focus();
      return;
    }

    setFieldErrors({});
    setFormError(null);
    busyRef.current = true;
    setSaving(true);
    try {
      const normalizedProduct =
        fluorideApplied && fluorideProduct.trim() ? fluorideProduct.trim() : null;
      const normalizedDue = dueTrimmed || null;
      const normalizedBand = ageGuidanceBand || null;
      const normalizedNotes = notes.trim() || null;

      if (editingRow) {
        const state = visibleClinical(editingRow);
        const base = baseOfClinical(editingRow);
        if (!state || !base) {
          setFormError("No se encontró una base editable válida.");
          return;
        }
        await updatePediatricDentalPreventive(state.recordId, base, {
          cariesRiskLevel,
          eruptionStage,
          fluorideVarnishApplied: fluorideApplied,
          fluorideVarnishProduct: normalizedProduct,
          fluorideNextDueDate: normalizedDue,
          sealantTeethFdi: sealants.teeth,
          eruptingTeethFdi: erupting.teeth,
          exfoliatingTeethFdi: exfoliating.teeth,
          hygieneGuidanceGiven: hygieneGuidance,
          dietCounselingGiven: dietCounseling,
          ageGuidanceBand: normalizedBand,
          notes: normalizedNotes,
        });
        setStatusFeedback("Cambios guardados.");
      } else {
        await recordPediatricDentalPreventive({
          patientId,
          encounterId: null,
          recordedAt: new Date().toISOString(),
          cariesRiskLevel,
          fluorideVarnishApplied: fluorideApplied,
          fluorideVarnishProduct: normalizedProduct,
          fluorideNextDueDate: normalizedDue,
          sealantTeethFdi: sealants.teeth,
          eruptionStage,
          eruptingTeethFdi: erupting.teeth,
          exfoliatingTeethFdi: exfoliating.teeth,
          hygieneGuidanceGiven: hygieneGuidance,
          dietCounselingGiven: dietCounseling,
          ageGuidanceBand: normalizedBand,
          notes: normalizedNotes,
        });
        setStatusFeedback("Protocolo guardado.");
      }
      setEditorOpen(false);
      setEditingRow(null);
      await loadPreventive();
      await onChanged();
    } catch (err: unknown) {
      setFormError(clinicalErrorMessage(err));
    } finally {
      busyRef.current = false;
      setSaving(false);
    }
  }

  function openInvalidateDialog(row: EntityView<PediatricDentalPreventiveState>) {
    setInvalidatingRow(row);
    setInvalidateReason("");
    setInvalidateError(null);
    setStatusFeedback(null);
  }

  async function handleConfirmInvalidate(event: FormEvent) {
    event.preventDefault();
    if (!invalidatingRow || busyRef.current || invalidating) return;
    const trimmedReason = invalidateReason.trim();
    if (!trimmedReason) {
      setInvalidateError("Indique el motivo de anulación para registrar la corrección.");
      invalidateReasonRef.current?.focus();
      return;
    }

    const state = visibleClinical(invalidatingRow);
    const base = baseOfClinical(invalidatingRow);
    if (!state || !base) return;

    busyRef.current = true;
    setInvalidating(true);
    setInvalidateError(null);
    try {
      await invalidatePediatricDentalPreventive(state.recordId, base, trimmedReason);
      setInvalidatingRow(null);
      setInvalidateReason("");
      setStatusFeedback("Protocolo anulado.");
      await loadPreventive();
      await onChanged();
    } catch (err: unknown) {
      setInvalidateError(clinicalErrorMessage(err));
    } finally {
      busyRef.current = false;
      setInvalidating(false);
    }
  }

  const { valid, invalidated } = partitionPediatricDentalPreventive(rows);

  return (
    <div className="perio-panel">
      {moduleInactive ? (
        <p className="notice ped-dental-prose" role="status">
          El módulo de Odontopediatría está desactivado en esta cuenta. El historial preventivo se
          conserva en solo lectura.
        </p>
      ) : null}

      <section aria-labelledby={`${formId}-aapd-title`}>
        <div className="clinical-history-head">
          <div>
            <h3 id={`${formId}-aapd-title`}>Tope ponderal AAPD de anestésicos locales</h3>
            <p className="small muted ped-dental-prose">
              Referencia informativa no bloqueante calculada 100% offline para {patientName}. No
              sustituye el criterio del odontopediatra.
            </p>
          </div>
          {ceiling ? (
            <span className="badge tabular-nums" data-tone="neutral">
              {WEIGHT_SOURCE_LABELS[ceiling.weightSource]}
              {ceiling.weightKgUsed ? ` · ${ceiling.weightKgUsed} kg` : ""}
            </span>
          ) : null}
        </div>

        <div className="clinical-editor-grid">
          <div className="field">
            <label htmlFor={`${formId}-weight-override`}>Peso manual de referencia (kg)</label>
            <input
              id={`${formId}-weight-override`}
              name="weightKgOverride"
              type="text"
              inputMode="decimal"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              className="tabular-nums"
              value={weightOverride}
              onChange={(e) => setWeightOverride(e.target.value)}
              placeholder={ceiling?.weightKgUsed ?? "Ej. 22"}
              aria-describedby={`${formId}-weight-hint`}
            />
            <span id={`${formId}-weight-hint`} className="small muted">
              Opcional: si se deja vacío usa el último peso válido registrado en Mediciones.
            </span>
          </div>
          <div className="field">
            <label htmlFor={`${formId}-cartridge-ml`}>Volumen de cartucho (ml)</label>
            <input
              id={`${formId}-cartridge-ml`}
              name="cartridgeVolumeMl"
              type="text"
              inputMode="decimal"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              className="tabular-nums"
              value={cartridgeVolume}
              onChange={(e) => setCartridgeVolume(e.target.value)}
              aria-describedby={`${formId}-cartridge-hint`}
            />
            <span id={`${formId}-cartridge-hint`} className="small muted">
              Estándar dental habitual: 1.8 ml (admitido de 0.5 a 5.0 ml).
            </span>
          </div>
        </div>

        {ceilingError ? (
          <p className="field-error" role="alert">
            {ceilingError}
          </p>
        ) : null}

        {ceiling?.warnings.map((warn, idx) => (
          <div key={idx} className="notice ped-dental-status-feedback ped-dental-prose" role="status">
            <WarningCircle size={16} aria-hidden="true" />
            <span>{warn}</span>
          </div>
        ))}

        {ceiling && ceiling.agents.length > 0 ? (
          <div
            className="ped-aapd-table-wrap"
            tabIndex={0}
            role="region"
            aria-labelledby={`${formId}-aapd-caption`}
          >
            <table className="ped-aapd-table">
              <caption id={`${formId}-aapd-caption`}>
                Dosis máxima estimada AAPD ({ceiling.referenceVersion}, cartucho de{" "}
                <span className="tabular-nums">{ceiling.cartridgeVolumeMl}</span> ml)
              </caption>
              <thead>
                <tr>
                  <th scope="col">Anestésico</th>
                  <th scope="col" className="ped-aapd-num">
                    mg/kg
                  </th>
                  <th scope="col" className="ped-aapd-num">
                    Techo abs.
                  </th>
                  <th scope="col" className="ped-aapd-num">
                    mg máx.
                  </th>
                  <th scope="col" className="ped-aapd-num">
                    Cartuchos exactos
                  </th>
                  <th scope="col" className="ped-aapd-num">
                    Tope seguro
                  </th>
                  <th scope="col">Precaución etaria</th>
                </tr>
              </thead>
              <tbody>
                {ceiling.agents.map((agent) => (
                  <tr key={agent.agentCode}>
                    <th scope="row">
                      <div>{agent.displayName}</div>
                      <div className="small muted tabular-nums">
                        {agent.mgPerCartridge} mg / cartucho
                      </div>
                    </th>
                    <td className="ped-aapd-num" data-label="mg/kg">
                      {agent.maxMgPerKg}
                    </td>
                    <td className="ped-aapd-num" data-label="Techo abs.">
                      {agent.absoluteMaxMg} mg
                    </td>
                    <td className="ped-aapd-num" data-label="mg máx.">
                      <strong>{agent.effectiveMaxMg} mg</strong>
                    </td>
                    <td className="ped-aapd-num" data-label="Cartuchos exactos">
                      {agent.maxCartridgesExact}
                    </td>
                    <td className="ped-aapd-num ped-aapd-safe" data-label="Tope seguro">
                      {agent.maxCartridgesSafeFloor}
                    </td>
                    <td data-label="Precaución etaria">
                      {agent.agePrecaution ? (
                        <span className="badge ped-dental-badge-inline" data-tone="amber">
                          <WarningCircle size={14} aria-hidden="true" />
                          <span>{agent.agePrecaution}</span>
                        </span>
                      ) : (
                        <span className="small muted">Sin aviso etario</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : ceiling ? (
          <p className="small muted ped-dental-status-feedback ped-dental-prose">
            <Info size={16} aria-hidden="true" />
            <span>
              Ingrese un peso manual de referencia o registre el peso del paciente en Mediciones
              para calcular el tope por carpule.
            </span>
          </p>
        ) : null}
      </section>

      <section className="care-block" aria-labelledby={`${formId}-prev-title`}>
        <div className="clinical-history-head">
          <div>
            <h3 id={`${formId}-prev-title`}>Protocolos preventivos odontopediátricos</h3>
            <p className="small muted ped-dental-prose">
              Riesgo de caries, barniz de flúor, sellantes FDI, erupción y guías preventivas por
              edad.
            </p>
          </div>
          {writable && !moduleInactive && !editorOpen ? (
            <button
              type="button"
              className="btn btn--primary small-button"
              onClick={openNewForm}
            >
              <Plus size={16} aria-hidden="true" /> Registrar protocolo
            </button>
          ) : null}
        </div>

        {statusFeedback ? (
          <p className="notice ped-dental-status-feedback" role="status">
            <CheckCircle size={16} aria-hidden="true" />
            <span>{statusFeedback}</span>
          </p>
        ) : null}

        {editorOpen ? (
          <form
            className="clinical-editor-form"
            aria-labelledby={`${formId}-editor-title`}
            onSubmit={handleSavePreventive}
            noValidate
          >
            <h4 id={`${formId}-editor-title`}>
              {editingRow ? "Editar protocolo preventivo" : "Nuevo protocolo preventivo"}
            </h4>

            <fieldset className="ped-dental-fieldset">
              <legend>Evaluación clínica</legend>
              <div className="clinical-editor-grid">
                <div className="field">
                  <label htmlFor={`${formId}-risk`}>Riesgo de caries</label>
                  <select
                    id={`${formId}-risk`}
                    name="cariesRiskLevel"
                    value={cariesRiskLevel}
                    onChange={(e) => setCariesRiskLevel(e.target.value as CariesRiskLevel)}
                  >
                    {(Object.keys(CARIES_RISK_LABELS) as CariesRiskLevel[]).map((key) => (
                      <option key={key} value={key}>
                        {CARIES_RISK_LABELS[key]}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor={`${formId}-stage`}>Etapa de erupción</label>
                  <select
                    id={`${formId}-stage`}
                    name="eruptionStage"
                    value={eruptionStage}
                    onChange={(e) => setEruptionStage(e.target.value as EruptionStage)}
                  >
                    {(Object.keys(ERUPTION_STAGE_LABELS) as EruptionStage[]).map((key) => (
                      <option key={key} value={key}>
                        {ERUPTION_STAGE_LABELS[key]}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor={`${formId}-band`}>Banda preventiva por edad</label>
                  <select
                    id={`${formId}-band`}
                    name="ageGuidanceBand"
                    value={ageGuidanceBand}
                    onChange={(e) => setAgeGuidanceBand(e.target.value as AgeGuidanceBand | "")}
                  >
                    <option value="">Sin banda específica</option>
                    {(Object.keys(AGE_GUIDANCE_BAND_LABELS) as AgeGuidanceBand[]).map((key) => (
                      <option key={key} value={key}>
                        {AGE_GUIDANCE_BAND_LABELS[key]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </fieldset>

            <fieldset className="ped-dental-fieldset">
              <legend>Barniz de flúor y refuerzo</legend>
              <label className="perio-check" htmlFor={`${formId}-fluoride-applied`}>
                <input
                  id={`${formId}-fluoride-applied`}
                  name="fluorideVarnishApplied"
                  type="checkbox"
                  checked={fluorideApplied}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setFluorideApplied(checked);
                    if (!checked) {
                      setFluorideProduct("");
                    }
                    clearFieldError("fluorideProduct");
                  }}
                />
                Barniz de flúor aplicado en la sesión
              </label>
              <div className="clinical-editor-grid">
                <div className="field">
                  <label htmlFor={`${formId}-fluoride-product`}>Producto de barniz (opcional)</label>
                  <input
                    ref={fluorideProductRef}
                    id={`${formId}-fluoride-product`}
                    name="fluorideVarnishProduct"
                    type="text"
                    value={fluorideProduct}
                    onChange={(e) => {
                      setFluorideProduct(e.target.value);
                      clearFieldError("fluorideProduct");
                    }}
                    disabled={!fluorideApplied}
                    aria-invalid={Boolean(fieldErrors.fluorideProduct)}
                    aria-describedby={
                      fieldErrors.fluorideProduct
                        ? `${formId}-fluoride-product-err`
                        : `${formId}-fluoride-product-hint`
                    }
                    placeholder="Ej. NaF 5% Duraphat"
                  />
                  <span id={`${formId}-fluoride-product-hint`} className="small muted">
                    Habilitado cuando se aplica barniz en la sesión.
                  </span>
                  {fieldErrors.fluorideProduct ? (
                    <span id={`${formId}-fluoride-product-err`} className="field-error" role="alert">
                      {fieldErrors.fluorideProduct}
                    </span>
                  ) : null}
                </div>
                <div className="field">
                  <label htmlFor={`${formId}-fluoride-due`}>Próximo refuerzo de flúor</label>
                  <input
                    ref={fluorideDueRef}
                    id={`${formId}-fluoride-due`}
                    name="fluorideNextDueDate"
                    type="text"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    className="tabular-nums"
                    value={fluorideNextDueDate}
                    onChange={(e) => {
                      setFluorideNextDueDate(e.target.value);
                      clearFieldError("fluorideNextDueDate");
                    }}
                    aria-invalid={Boolean(fieldErrors.fluorideNextDueDate)}
                    aria-describedby={
                      fieldErrors.fluorideNextDueDate
                        ? `${formId}-fluoride-due-err`
                        : `${formId}-fluoride-due-hint`
                    }
                    placeholder="2027-06-15"
                  />
                  <span id={`${formId}-fluoride-due-hint`} className="small muted">
                    Formato: AAAA-MM-DD, AAAA-MM o AAAA.
                  </span>
                  {fieldErrors.fluorideNextDueDate ? (
                    <span id={`${formId}-fluoride-due-err`} className="field-error" role="alert">
                      {fieldErrors.fluorideNextDueDate}
                    </span>
                  ) : null}
                </div>
              </div>
            </fieldset>

            <fieldset className="ped-dental-fieldset">
              <legend>Piezas FDI</legend>
              <div className="clinical-editor-grid">
                <div className="field">
                  <label htmlFor={`${formId}-sealants`}>Sellantes aplicados (FDI)</label>
                  <input
                    ref={sealantsRef}
                    id={`${formId}-sealants`}
                    name="sealantTeethFdi"
                    type="text"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    className="tabular-nums"
                    value={sealantsInput}
                    onChange={(e) => {
                      setSealantsInput(e.target.value);
                      clearFieldError("sealants");
                    }}
                    aria-invalid={Boolean(fieldErrors.sealants)}
                    aria-describedby={
                      fieldErrors.sealants ? `${formId}-sealants-err` : `${formId}-sealants-hint`
                    }
                    placeholder="16, 26, 36, 46"
                  />
                  <span id={`${formId}-sealants-hint`} className="small muted">
                    Códigos 11–48 o 51–85 separados por coma.
                  </span>
                  {fieldErrors.sealants ? (
                    <span id={`${formId}-sealants-err`} className="field-error" role="alert">
                      {fieldErrors.sealants}
                    </span>
                  ) : null}
                </div>
                <div className="field">
                  <label htmlFor={`${formId}-erupting`}>Piezas en erupción (FDI)</label>
                  <input
                    ref={eruptingRef}
                    id={`${formId}-erupting`}
                    name="eruptingTeethFdi"
                    type="text"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    className="tabular-nums"
                    value={eruptingInput}
                    onChange={(e) => {
                      setEruptingInput(e.target.value);
                      clearFieldError("erupting");
                    }}
                    aria-invalid={Boolean(fieldErrors.erupting)}
                    aria-describedby={
                      fieldErrors.erupting ? `${formId}-erupting-err` : `${formId}-erupting-hint`
                    }
                    placeholder="16, 46"
                  />
                  <span id={`${formId}-erupting-hint`} className="small muted">
                    Dentición mixta o permanente separada por coma.
                  </span>
                  {fieldErrors.erupting ? (
                    <span id={`${formId}-erupting-err`} className="field-error" role="alert">
                      {fieldErrors.erupting}
                    </span>
                  ) : null}
                </div>
                <div className="field">
                  <label htmlFor={`${formId}-exfoliating`}>Piezas en recambio (51–85)</label>
                  <input
                    ref={exfoliatingRef}
                    id={`${formId}-exfoliating`}
                    name="exfoliatingTeethFdi"
                    type="text"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    className="tabular-nums"
                    value={exfoliatingInput}
                    onChange={(e) => {
                      setExfoliatingInput(e.target.value);
                      clearFieldError("exfoliating");
                    }}
                    aria-invalid={Boolean(fieldErrors.exfoliating)}
                    aria-describedby={
                      fieldErrors.exfoliating
                        ? `${formId}-exfoliating-err`
                        : `${formId}-exfoliating-hint`
                    }
                    placeholder="51, 61"
                  />
                  <span id={`${formId}-exfoliating-hint`} className="small muted">
                    Solo temporales FDI 51–85 separados por coma.
                  </span>
                  {fieldErrors.exfoliating ? (
                    <span id={`${formId}-exfoliating-err`} className="field-error" role="alert">
                      {fieldErrors.exfoliating}
                    </span>
                  ) : null}
                </div>
              </div>
            </fieldset>

            <fieldset className="ped-dental-fieldset">
              <legend>Guías preventivas y notas</legend>
              <div className="group">
                <label className="perio-check" htmlFor={`${formId}-hygiene`}>
                  <input
                    id={`${formId}-hygiene`}
                    name="hygieneGuidanceGiven"
                    type="checkbox"
                    checked={hygieneGuidance}
                    onChange={(e) => setHygieneGuidance(e.target.checked)}
                  />
                  Guía de higiene bucal entregada
                </label>
                <label className="perio-check" htmlFor={`${formId}-diet`}>
                  <input
                    id={`${formId}-diet`}
                    name="dietCounselingGiven"
                    type="checkbox"
                    checked={dietCounseling}
                    onChange={(e) => setDietCounseling(e.target.checked)}
                  />
                  Consejería dietética anticariogénica
                </label>
              </div>
              <div className="field">
                <label htmlFor={`${formId}-notes`}>Notas preventivas (opcional)</label>
                <textarea
                  id={`${formId}-notes`}
                  name="notes"
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </div>
            </fieldset>

            {formError ? (
              <p className="field-error" role="alert">
                {formError}
              </p>
            ) : null}

            <div className="dialog-actions">
              <button
                type="button"
                className="btn small-button"
                onClick={() => {
                  setEditorOpen(false);
                  setEditingRow(null);
                  setFieldErrors({});
                  setFormError(null);
                }}
              >
                Cancelar
              </button>
              <button type="submit" className="btn btn--primary small-button" disabled={saving}>
                {saving ? "Guardando..." : editingRow ? "Guardar cambios" : "Guardar protocolo"}
              </button>
            </div>
          </form>
        ) : null}

        {error ? (
          <p className="field-error" role="alert">
            {error}
          </p>
        ) : null}

        {loading ? (
          <p className="small muted">Cargando protocolos preventivos...</p>
        ) : valid.length === 0 ? (
          <p className="small muted ped-dental-status-feedback ped-dental-prose">
            <ShieldCheck size={16} aria-hidden="true" />
            <span>Sin protocolos preventivos registrados aún.</span>
          </p>
        ) : (
          <ul className="care-entries">
            {valid.map((row) => {
              const state = visibleClinical(row);
              if (!state) return null;
              return (
                <li key={state.recordId}>
                  <div>
                    <strong>
                      Riesgo {CARIES_RISK_LABELS[state.cariesRiskLevel]} ·{" "}
                      {ERUPTION_STAGE_LABELS[state.eruptionStage]}
                    </strong>
                    <div className="small muted tabular-nums">
                      {formatClinicalKnownDate(state.recordedAt, zone)}
                      {state.ageGuidanceBand
                        ? ` · ${AGE_GUIDANCE_BAND_LABELS[state.ageGuidanceBand]}`
                        : ""}
                    </div>
                    <div className="small">
                      Flúor:{" "}
                      {state.fluorideVarnishApplied
                        ? `Aplicado${state.fluorideVarnishProduct ? ` (${state.fluorideVarnishProduct})` : ""}`
                        : "No aplicado"}
                      {state.fluorideNextDueDate ? (
                        <span className="tabular-nums"> · Próximo: {state.fluorideNextDueDate}</span>
                      ) : null}
                    </div>
                    {state.sealantTeethFdi.length > 0 ? (
                      <div className="small tabular-nums">
                        Sellantes FDI: {state.sealantTeethFdi.join(", ")}
                      </div>
                    ) : null}
                    {state.eruptingTeethFdi.length > 0 || state.exfoliatingTeethFdi.length > 0 ? (
                      <div className="small tabular-nums">
                        {state.eruptingTeethFdi.length > 0
                          ? `Erupción: ${state.eruptingTeethFdi.join(", ")}`
                          : ""}
                        {state.eruptingTeethFdi.length > 0 && state.exfoliatingTeethFdi.length > 0
                          ? " · "
                          : ""}
                        {state.exfoliatingTeethFdi.length > 0
                          ? `Recambio: ${state.exfoliatingTeethFdi.join(", ")}`
                          : ""}
                      </div>
                    ) : null}
                    {state.notes ? <p className="small muted ped-dental-prose">{state.notes}</p> : null}
                  </div>
                  <div className="group">
                    {writable && !moduleInactive ? (
                      <>
                        <button
                          type="button"
                          className="btn small-button"
                          onClick={() => openEditForm(row)}
                        >
                          Editar
                        </button>
                        <button
                          type="button"
                          className="btn small-button"
                          onClick={() => openInvalidateDialog(row)}
                        >
                          Anular
                        </button>
                      </>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {invalidated.length > 0 ? (
          <div>
            <button
              type="button"
              className="btn small-button"
              aria-expanded={showInvalidated}
              aria-controls={`${formId}-invalidated-list`}
              onClick={() => setShowInvalidated((v) => !v)}
            >
              {showInvalidated ? "Ocultar anulados" : `Ver anulados (${invalidated.length})`}
            </button>
            {showInvalidated ? (
              <ul id={`${formId}-invalidated-list`} className="care-entries">
                {invalidated.map((row) => {
                  const state = visibleClinical(row);
                  if (!state) return null;
                  return (
                    <li key={state.recordId}>
                      <div>
                        <span className="badge" data-tone="neutral">
                          Anulado
                        </span>{" "}
                        <span className="small">
                          Riesgo {CARIES_RISK_LABELS[state.cariesRiskLevel]} ·{" "}
                          {state.correctionReason ?? "Sin motivo"}
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : null}
          </div>
        ) : null}
      </section>

      <Modal
        open={Boolean(invalidatingRow)}
        title="Anular protocolo preventivo"
        onClose={() => {
          if (!invalidating) {
            setInvalidatingRow(null);
            setInvalidateReason("");
            setInvalidateError(null);
          }
        }}
        alert
        initialFocusRef={cancelInvalidateBtnRef}
        maxWidth={500}
      >
        <p className="small muted ped-dental-prose">
          Esta acción es irreversible: el protocolo quedará anulado por error y solo se conservará en
          el historial de auditoría. No se puede reactivar después.
        </p>
        <form className="clinical-editor-form" onSubmit={handleConfirmInvalidate} noValidate>
          {invalidateError ? (
            <p className="field-error" role="alert">
              {invalidateError}
            </p>
          ) : null}
          <div className="field">
            <label htmlFor={`${formId}-invalidate-reason`}>
              Motivo de anulación <span aria-hidden="true">*</span>
            </label>
            <textarea
              ref={invalidateReasonRef}
              id={`${formId}-invalidate-reason`}
              name="correctionReason"
              rows={3}
              required
              aria-invalid={Boolean(invalidateError)}
              value={invalidateReason}
              onChange={(e) => {
                setInvalidateReason(e.target.value);
                setInvalidateError(null);
              }}
              placeholder="Ej. Error de captura en paciente o piezas registradas"
            />
          </div>
          <div className="dialog-actions">
            <button
              ref={cancelInvalidateBtnRef}
              type="button"
              className="btn"
              disabled={invalidating}
              onClick={() => {
                setInvalidatingRow(null);
                setInvalidateReason("");
                setInvalidateError(null);
              }}
            >
              Cancelar
            </button>
            <button type="submit" className="btn btn--danger" disabled={invalidating}>
              {invalidating ? "Anulando..." : "Anular por error"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
