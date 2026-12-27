import Select from "../../components/primitives/Select";
import type { BloodTypeRh, DeliveryMode } from "../../shared/api/clinical";
import { BLOOD_TYPE_RH_LABELS, DELIVERY_MODE_LABELS } from "./record-helpers";

export interface PerinatalDraftValues {
  gaWeeks: string;
  gaDays: string;
  birthWeightG: string;
  birthLengthCm: string;
  birthHeadCircumferenceCm: string;
  deliveryMode: "" | DeliveryMode;
  apgar1min: string;
  apgar5min: string;
  bloodTypeRh: "" | BloodTypeRh;
  prenatalVisitsCount: string;
  nicuStayDays: string;
  neonatalJaundice: "" | "yes" | "no";
  prenatalComplicationsNote: string;
  perinatalComplicationsNote: string;
}

export type PerinatalWizardStep = "birth" | "neonatal";

export const BIRTH_STEP_ERROR_KEYS = [
  "weeks",
  "days",
  "weight",
  "birthLength",
  "birthHc",
] as const;

export const NEONATAL_STEP_ERROR_KEYS = [
  "apgar1",
  "apgar5",
  "prenatalVisits",
  "nicuDays",
] as const;

export interface PerinatalFieldErrors {
  weeks?: string;
  days?: string;
  weight?: string;
  birthLength?: string;
  birthHc?: string;
  apgar1?: string;
  apgar5?: string;
  prenatalVisits?: string;
  nicuDays?: string;
}

export function validatePerinatalStep(
  values: PerinatalDraftValues,
  step: PerinatalWizardStep,
): { ok: boolean; errors: PerinatalFieldErrors } {
  const { errors } = validatePerinatalDraft(values);
  const keys: readonly (keyof PerinatalFieldErrors)[] =
    step === "birth" ? BIRTH_STEP_ERROR_KEYS : NEONATAL_STEP_ERROR_KEYS;
  const scoped: PerinatalFieldErrors = {};
  for (const key of keys) {
    if (errors[key]) scoped[key] = errors[key];
  }
  return { ok: Object.keys(scoped).length === 0, errors: scoped };
}

export function validatePerinatalDraft(values: PerinatalDraftValues): {
  ok: boolean;
  errors: PerinatalFieldErrors;
  parsed: {
    weeksVal: number | null;
    daysVal: number | null;
    weightVal: number | null;
    lengthStr: string | null;
    hcStr: string | null;
    apgar1Val: number | null;
    apgar5Val: number | null;
    prenatalVal: number | null;
    nicuVal: number | null;
    jaundiceVal: boolean | null;
  };
} {
  const errors: PerinatalFieldErrors = {};
  const parseIntOpt = (raw: string) => (raw.trim() ? Number(raw.trim()) : null);
  const parseDecOpt = (raw: string) => {
    const clean = raw.trim().replace(",", ".");
    return clean ? { raw: clean, num: Number(clean) } : null;
  };

  const weeksVal = parseIntOpt(values.gaWeeks);
  const daysVal = parseIntOpt(values.gaDays);
  const weightVal = parseIntOpt(values.birthWeightG);
  const lengthDec = parseDecOpt(values.birthLengthCm);
  const hcDec = parseDecOpt(values.birthHeadCircumferenceCm);
  const apgar1Val = parseIntOpt(values.apgar1min);
  const apgar5Val = parseIntOpt(values.apgar5min);
  const prenatalVal = parseIntOpt(values.prenatalVisitsCount);
  const nicuVal = parseIntOpt(values.nicuStayDays);

  if (weeksVal !== null && (!Number.isInteger(weeksVal) || weeksVal < 22 || weeksVal > 44)) {
    errors.weeks = "Las semanas de gestación deben ser un entero entre 22 y 44.";
  }
  if (daysVal !== null && (!Number.isInteger(daysVal) || daysVal < 0 || daysVal > 6)) {
    errors.days = "Los días de gestación deben ser un entero entre 0 y 6.";
  } else if (daysVal !== null && weeksVal === null) {
    errors.days = "Los días de edad gestacional requieren indicar semanas.";
  }
  if (weightVal !== null && (!Number.isInteger(weightVal) || weightVal < 200 || weightVal > 7000)) {
    errors.weight = "El peso al nacer debe estar entre 200 y 7000 g.";
  }
  if (
    lengthDec !== null &&
    (!/^\d+(?:\.\d{1,2})?$/.test(lengthDec.raw) || lengthDec.num < 20 || lengthDec.num > 70)
  ) {
    errors.birthLength = "La longitud al nacer debe estar entre 20 y 70 cm.";
  }
  if (
    hcDec !== null &&
    (!/^\d+(?:\.\d{1,2})?$/.test(hcDec.raw) || hcDec.num < 15 || hcDec.num > 55)
  ) {
    errors.birthHc = "El perímetro cefálico al nacer debe estar entre 15 y 55 cm.";
  }
  if (apgar1Val !== null && (!Number.isInteger(apgar1Val) || apgar1Val < 0 || apgar1Val > 10)) {
    errors.apgar1 = "APGAR 1 min debe ser un entero entre 0 y 10.";
  }
  if (apgar5Val !== null && (!Number.isInteger(apgar5Val) || apgar5Val < 0 || apgar5Val > 10)) {
    errors.apgar5 = "APGAR 5 min debe ser un entero entre 0 y 10.";
  }
  if (
    prenatalVal !== null &&
    (!Number.isInteger(prenatalVal) || prenatalVal < 0 || prenatalVal > 40)
  ) {
    errors.prenatalVisits = "Los controles prenatales deben estar entre 0 y 40.";
  }
  if (nicuVal !== null && (!Number.isInteger(nicuVal) || nicuVal < 0 || nicuVal > 365)) {
    errors.nicuDays = "Los días en UCIN deben estar entre 0 y 365.";
  }

  const jaundiceVal =
    values.neonatalJaundice === "yes"
      ? true
      : values.neonatalJaundice === "no"
        ? false
        : null;

  return {
    ok: Object.keys(errors).length === 0,
    errors,
    parsed: {
      weeksVal,
      daysVal,
      weightVal,
      lengthStr: lengthDec ? lengthDec.raw : null,
      hcStr: hcDec ? hcDec.raw : null,
      apgar1Val,
      apgar5Val,
      prenatalVal,
      nicuVal,
      jaundiceVal,
    },
  };
}

interface FieldsProps {
  step: PerinatalWizardStep;
  values: PerinatalDraftValues;
  errors: PerinatalFieldErrors;
  onChange: (patch: Partial<PerinatalDraftValues>) => void;
  showDay0OptIn: boolean;
  recordDay0Measurements: boolean;
  onToggleDay0: (checked: boolean) => void;
  weeksRef: React.RefObject<HTMLInputElement | null>;
  daysRef: React.RefObject<HTMLInputElement | null>;
  weightRef: React.RefObject<HTMLInputElement | null>;
}

/** T07 · Campos extendidos de historia perinatal por pasos y checkbox opt-in Día 0 (sin duplicación silenciosa). */
export function ClinicalPerinatalModalFields({
  step,
  values,
  errors,
  onChange,
  showDay0OptIn,
  recordDay0Measurements,
  onToggleDay0,
  weeksRef,
  daysRef,
  weightRef,
}: FieldsProps) {
  if (step === "birth") {
    return (
      <fieldset className="perinatal-fieldset" aria-describedby="perinatal-hint">
        <legend>Nacimiento y somatometría (opcional)</legend>
        <p id="perinatal-hint" className="small muted perinatal-hint">
          En prematuros (&lt; 37 sem) habilita edad corregida y curvas INTERGROWTH-21st.
        </p>

        <div className="perinatal-grid">
          <div className="field">
            <label htmlFor="perinatal-ga-weeks">Semanas de gestación</label>
            <input
              ref={weeksRef}
              id="perinatal-ga-weeks"
              type="number"
              inputMode="numeric"
              enterKeyHint="next"
              className="tabular-nums"
              min={22}
              max={44}
              step={1}
              value={values.gaWeeks}
              aria-invalid={Boolean(errors.weeks)}
              onChange={(e) => onChange({ gaWeeks: e.target.value })}
              placeholder="Ej. 38"
            />
            {errors.weeks && (
              <p className="field-error small" role="alert">
                {errors.weeks}
              </p>
            )}
          </div>
          <div className="field">
            <label htmlFor="perinatal-ga-days">Días</label>
            <input
              ref={daysRef}
              id="perinatal-ga-days"
              type="number"
              inputMode="numeric"
              enterKeyHint="next"
              className="tabular-nums"
              min={0}
              max={6}
              step={1}
              value={values.gaDays}
              aria-invalid={Boolean(errors.days)}
              onChange={(e) => onChange({ gaDays: e.target.value })}
              placeholder="0–6"
            />
            {errors.days && (
              <p className="field-error small" role="alert">
                {errors.days}
              </p>
            )}
          </div>
        </div>

        <div className="field-pair">
          <div className="field">
            <label htmlFor="perinatal-birth-weight">Peso al nacer (g)</label>
            <input
              ref={weightRef}
              id="perinatal-birth-weight"
              type="number"
              inputMode="numeric"
              enterKeyHint="next"
              className="tabular-nums"
              min={200}
              max={7000}
              step={1}
              value={values.birthWeightG}
              aria-invalid={Boolean(errors.weight)}
              onChange={(e) => onChange({ birthWeightG: e.target.value })}
              placeholder="Ej. 3250"
            />
            {errors.weight && (
              <p className="field-error small" role="alert">
                {errors.weight}
              </p>
            )}
          </div>

          <label className="field">
            <span>Vía del parto</span>
            <Select
              value={values.deliveryMode}
              onChange={(e) => onChange({ deliveryMode: e.target.value as "" | DeliveryMode })}
            >
              <option value="">Sin registrar</option>
              {(Object.entries(DELIVERY_MODE_LABELS) as [DeliveryMode, string][]).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </Select>
          </label>
        </div>

        <div className="field-pair">
          <div className="field">
            <label htmlFor="perinatal-birth-length">Longitud al nacer (cm)</label>
            <input
              id="perinatal-birth-length"
              type="text"
              inputMode="decimal"
              enterKeyHint="next"
              className="tabular-nums"
              value={values.birthLengthCm}
              aria-invalid={Boolean(errors.birthLength)}
              onChange={(e) => onChange({ birthLengthCm: e.target.value })}
              placeholder="Ej. 50.0"
            />
            {errors.birthLength && (
              <p className="field-error small" role="alert">
                {errors.birthLength}
              </p>
            )}
          </div>
          <div className="field">
            <label htmlFor="perinatal-birth-hc">PC al nacer (cm)</label>
            <input
              id="perinatal-birth-hc"
              type="text"
              inputMode="decimal"
              enterKeyHint="next"
              className="tabular-nums"
              value={values.birthHeadCircumferenceCm}
              aria-invalid={Boolean(errors.birthHc)}
              onChange={(e) => onChange({ birthHeadCircumferenceCm: e.target.value })}
              placeholder="Ej. 34.5"
            />
            {errors.birthHc && (
              <p className="field-error small" role="alert">
                {errors.birthHc}
              </p>
            )}
          </div>
        </div>

        {showDay0OptIn && (
          <label className="checkbox-row" htmlFor="perinatal-day0-optin">
            <input
              id="perinatal-day0-optin"
              type="checkbox"
              checked={recordDay0Measurements}
              onChange={(e) => onToggleDay0(e.target.checked)}
            />
            <span>Registrar también peso, longitud y PC como mediciones del Día 0</span>
          </label>
        )}
      </fieldset>
    );
  }

  return (
    <fieldset className="perinatal-fieldset">
      <legend>Evaluación neonatal y notas (opcional)</legend>

      <div className="field-pair">
        <div className="field">
          <label htmlFor="perinatal-apgar1">APGAR 1 min (0–10)</label>
          <input
            id="perinatal-apgar1"
            type="number"
            inputMode="numeric"
            className="tabular-nums"
            min={0}
            max={10}
            step={1}
            value={values.apgar1min}
            aria-invalid={Boolean(errors.apgar1)}
            onChange={(e) => onChange({ apgar1min: e.target.value })}
          />
          {errors.apgar1 && (
            <p className="field-error small" role="alert">
              {errors.apgar1}
            </p>
          )}
        </div>
        <div className="field">
          <label htmlFor="perinatal-apgar5">APGAR 5 min (0–10)</label>
          <input
            id="perinatal-apgar5"
            type="number"
            inputMode="numeric"
            className="tabular-nums"
            min={0}
            max={10}
            step={1}
            value={values.apgar5min}
            aria-invalid={Boolean(errors.apgar5)}
            onChange={(e) => onChange({ apgar5min: e.target.value })}
          />
          {errors.apgar5 && (
            <p className="field-error small" role="alert">
              {errors.apgar5}
            </p>
          )}
        </div>
      </div>

      <div className="field-pair">
        <label className="field">
          <span>Grupo sanguíneo y Rh</span>
          <Select
            value={values.bloodTypeRh}
            onChange={(e) => onChange({ bloodTypeRh: e.target.value as "" | BloodTypeRh })}
          >
            <option value="">Sin registrar</option>
            {(Object.entries(BLOOD_TYPE_RH_LABELS) as [BloodTypeRh, string][]).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </Select>
        </label>
        <div className="field">
          <label htmlFor="perinatal-prenatal-visits">Controles prenatales (0–40)</label>
          <input
            id="perinatal-prenatal-visits"
            type="number"
            inputMode="numeric"
            className="tabular-nums"
            min={0}
            max={40}
            step={1}
            value={values.prenatalVisitsCount}
            aria-invalid={Boolean(errors.prenatalVisits)}
            onChange={(e) => onChange({ prenatalVisitsCount: e.target.value })}
          />
          {errors.prenatalVisits && (
            <p className="field-error small" role="alert">
              {errors.prenatalVisits}
            </p>
          )}
        </div>
      </div>

      <div className="field-pair">
        <div className="field">
          <label htmlFor="perinatal-nicu">Días en UCIN (0–365)</label>
          <input
            id="perinatal-nicu"
            type="number"
            inputMode="numeric"
            className="tabular-nums"
            min={0}
            max={365}
            step={1}
            value={values.nicuStayDays}
            aria-invalid={Boolean(errors.nicuDays)}
            onChange={(e) => onChange({ nicuStayDays: e.target.value })}
          />
          {errors.nicuDays && (
            <p className="field-error small" role="alert">
              {errors.nicuDays}
            </p>
          )}
        </div>
        <label className="field">
          <span>Ictericia neonatal</span>
          <Select
            value={values.neonatalJaundice}
            onChange={(e) =>
              onChange({ neonatalJaundice: e.target.value as "" | "yes" | "no" })
            }
          >
            <option value="">Sin registrar</option>
            <option value="yes">Sí</option>
            <option value="no">No</option>
          </Select>
        </label>
      </div>

      <div className="field-pair">
        <label className="field">
          <span>
            Complicaciones prenatales <small>(opcional)</small>
          </span>
          <textarea
            rows={2}
            maxLength={1000}
            value={values.prenatalComplicationsNote}
            onChange={(e) => onChange({ prenatalComplicationsNote: e.target.value })}
          />
        </label>

        <label className="field">
          <span>
            Complicaciones perinatales <small>(opcional)</small>
          </span>
          <textarea
            rows={2}
            maxLength={1000}
            value={values.perinatalComplicationsNote}
            onChange={(e) => onChange({ perinatalComplicationsNote: e.target.value })}
          />
        </label>
      </div>
    </fieldset>
  );
}
