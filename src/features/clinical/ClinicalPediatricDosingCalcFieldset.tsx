import { Warning } from "@phosphor-icons/react";
import Select from "../../components/primitives/Select";
import {
  computePediatricDosing,
  formatPediatricDosageInstructions,
  formatPediatricFrequency,
  type DoseBasisMode,
} from "./pediatric-dosing-helpers";
import { formatClinicalKnownDate } from "./record-helpers";

export interface PediatricDosingCalcRow {
  medicationName: string;
  weightKgBasis: string;
  mgPerKgBasis: string;
  doseBasisMode: DoseBasisMode;
  calcDosesPerDay: string;
  calcConcMg: string;
  calcConcMl: string;
  calcDurationDays: string;
  calcBottleMl: string;
  calcAdultMaxMg: string;
  calcDropsPerMl?: string;
  bottlesCount: string;
  quantity: string;
}

export interface LatestWeightInfo {
  valueKg: string;
  measuredAt: string;
  stalenessNotice: string | null;
}

interface ClinicalPediatricDosingCalcFieldsetProps {
  formId: string;
  idx: number;
  row: PediatricDosingCalcRow;
  patientAgeMonths: number | null;
  latestWeight?: LatestWeightInfo | null;
  zone?: string;
  onUpdate: (patch: Partial<PediatricDosingCalcRow & {
    dosageInstructions: string;
    frequency: string;
    strength: string;
    duration: string;
  }>) => void;
}

export function ClinicalPediatricDosingCalcFieldset({
  formId,
  idx,
  row,
  patientAgeMonths,
  latestWeight = null,
  zone = "UTC",
  onUpdate,
}: ClinicalPediatricDosingCalcFieldsetProps) {
  const calc = computePediatricDosing({
    medicationName: row.medicationName,
    weightKg: row.weightKgBasis,
    mgPerKgPerDay: row.mgPerKgBasis,
    doseBasisMode: row.doseBasisMode,
    dosesPerDay: row.calcDosesPerDay,
    concentrationMg: row.calcConcMg,
    concentrationMl: row.calcConcMl,
    durationDays: row.calcDurationDays,
    bottleVolumeMl: row.calcBottleMl,
    adultMaxDailyMg: row.calcAdultMaxMg,
    dropsPerMl: row.calcDropsPerMl,
    patientAgeMonths,
  });

  const doseLabel =
    row.doseBasisMode === "per_dose"
      ? "Dosis (mg/kg/dosis)"
      : "Dosis (mg/kg/día)";

  return (
    <fieldset className="cd-dosing-calc">
      <legend>Cálculo aritmético ponderal (editable por el profesional)</legend>
      {latestWeight && (
        <div className="od-stack">
          <p className="small muted tabular-nums">
            Último peso registrado: <strong>{latestWeight.valueKg} kg</strong>{" "}
            ({formatClinicalKnownDate(latestWeight.measuredAt, zone)})
            {row.weightKgBasis !== latestWeight.valueKg && (
              <>
                {" · "}
                <button
                  type="button"
                  className="btn btn--subtle small-button"
                  onClick={() => onUpdate({ weightKgBasis: latestWeight.valueKg })}
                >
                  Usar peso registrado
                </button>
              </>
            )}
          </p>
          {latestWeight.stalenessNotice && (
            <p className="notice small" role="status">
              <Warning size={14} aria-hidden="true" />
              <span>{latestWeight.stalenessNotice}</span>
            </p>
          )}
        </div>
      )}
      <div className="cd-item-row-grid">
        <div className="field">
          <label htmlFor={`${formId}-w-${idx}`}>Peso (kg)</label>
          <input
            id={`${formId}-w-${idx}`}
            type="text"
            inputMode="decimal"
            className="tabular-nums"
            value={row.weightKgBasis}
            onChange={(e) => onUpdate({ weightKgBasis: e.target.value })}
          />
        </div>
        <div className="field">
          <label htmlFor={`${formId}-mode-${idx}`}>Base de cálculo</label>
          <Select
            id={`${formId}-mode-${idx}`}
            value={row.doseBasisMode}
            onChange={(e) =>
              onUpdate({ doseBasisMode: e.target.value as DoseBasisMode })
            }
          >
            <option value="per_day">mg/kg/día</option>
            <option value="per_dose">mg/kg/dosis</option>
          </Select>
        </div>
        <div className="field">
          <label htmlFor={`${formId}-mgkg-${idx}`}>{doseLabel}</label>
          <input
            id={`${formId}-mgkg-${idx}`}
            type="text"
            inputMode="decimal"
            className="tabular-nums"
            value={row.mgPerKgBasis}
            onChange={(e) => onUpdate({ mgPerKgBasis: e.target.value })}
          />
        </div>
        <div className="field">
          <label htmlFor={`${formId}-tomas-${idx}`}>Tomas / día</label>
          <input
            id={`${formId}-tomas-${idx}`}
            type="number"
            min={1}
            max={24}
            className="tabular-nums"
            value={row.calcDosesPerDay}
            onChange={(e) => onUpdate({ calcDosesPerDay: e.target.value })}
          />
        </div>
        <div className="field">
          <label htmlFor={`${formId}-cmg-${idx}`}>Concentración (mg)</label>
          <input
            id={`${formId}-cmg-${idx}`}
            type="text"
            inputMode="decimal"
            className="tabular-nums"
            value={row.calcConcMg}
            onChange={(e) => onUpdate({ calcConcMg: e.target.value })}
          />
        </div>
        <div className="field">
          <label htmlFor={`${formId}-cml-${idx}`}>Por cada (ml)</label>
          <input
            id={`${formId}-cml-${idx}`}
            type="text"
            inputMode="decimal"
            className="tabular-nums"
            value={row.calcConcMl}
            onChange={(e) => onUpdate({ calcConcMl: e.target.value })}
          />
        </div>
        <div className="field">
          <label htmlFor={`${formId}-cdur-${idx}`}>Duración (días)</label>
          <input
            id={`${formId}-cdur-${idx}`}
            type="number"
            min={1}
            max={365}
            className="tabular-nums"
            value={row.calcDurationDays}
            onChange={(e) => onUpdate({ calcDurationDays: e.target.value })}
          />
        </div>
        <div className="field">
          <label htmlFor={`${formId}-bvol-${idx}`}>Volumen frasco (ml)</label>
          <input
            id={`${formId}-bvol-${idx}`}
            type="text"
            inputMode="decimal"
            className="tabular-nums"
            value={row.calcBottleMl}
            onChange={(e) => onUpdate({ calcBottleMl: e.target.value })}
          />
        </div>
        <div className="field">
          <label htmlFor={`${formId}-amax-${idx}`}>Tope adulto (mg/día)</label>
          <input
            id={`${formId}-amax-${idx}`}
            type="text"
            inputMode="decimal"
            className="tabular-nums"
            value={row.calcAdultMaxMg}
            onChange={(e) => onUpdate({ calcAdultMaxMg: e.target.value })}
          />
        </div>
        <div className="field">
          <label htmlFor={`${formId}-drops-${idx}`}>Gotas / ml (opcional)</label>
          <input
            id={`${formId}-drops-${idx}`}
            type="text"
            inputMode="decimal"
            placeholder="Ej. 20"
            className="tabular-nums"
            value={row.calcDropsPerMl ?? ""}
            onChange={(e) => onUpdate({ calcDropsPerMl: e.target.value })}
          />
        </div>
      </div>
      {!calc.ok ? (
        <p className="small muted">{calc.error}</p>
      ) : (
        <div className="cd-dosing-steps">
          <p className="small tabular-nums">
            <strong>Paso 1:</strong>{" "}
            {calc.result.adultCeilingExceeded
              ? `${calc.result.effectiveDailyMg} mg/día (techo aplicado; sin tope: ${calc.result.dailyMg} mg/día)`
              : `${calc.result.dailyMg} mg/día`}{" "}
            · <strong>Paso 2:</strong> {calc.result.doseMg} mg/toma ·{" "}
            <strong>Paso 3:</strong> {calc.result.roundedDoseMl} ml/toma (redondeo{" "}
            {calc.result.rawDoseMl < 5 ? "0.1" : "0.5"} ml)
            {calc.result.dropsPerDose !== null ? ` · ≈ ${calc.result.dropsPerDose} gotas/toma` : ""} ·{" "}
            <strong>Paso 4:</strong> {calc.result.totalVolumeMl} ml totales
            {calc.result.bottlesCount !== null ? ` (${calc.result.bottlesCount} frasco(s))` : ""}
          </p>
          {calc.result.notices
            .filter((n) => !n.startsWith("Aviso por edad"))
            .map((n, ni) => (
              <p key={ni} className="notice small" role="status">
                <Warning size={14} aria-hidden="true" />
                <span>{n}</span>
              </p>
            ))}
          <div>
            <button
              type="button"
              className="btn small-button"
              onClick={() => {
                const dosesPerDay = Number(row.calcDosesPerDay.trim().replace(",", ".")) || 1;
                const durationDays = Number(row.calcDurationDays.trim().replace(",", ".")) || 1;
                onUpdate({
                  dosageInstructions: formatPediatricDosageInstructions(
                    calc.result.roundedDoseMl,
                    dosesPerDay,
                    durationDays,
                    calc.result.dropsPerDose,
                  ),
                  frequency: formatPediatricFrequency(dosesPerDay),
                  strength: `${row.calcConcMg.trim()} mg / ${row.calcConcMl.trim()} ml`,
                  duration: `${durationDays} ${durationDays === 1 ? "día" : "días"}`,
                  bottlesCount: calc.result.bottlesCount
                    ? String(calc.result.bottlesCount)
                    : row.bottlesCount,
                  quantity: calc.result.bottlesCount
                    ? `${calc.result.bottlesCount} frasco(s)`
                    : row.quantity,
                });
              }}
            >
              Aplicar al medicamento (editable)
            </button>
          </div>
        </div>
      )}
    </fieldset>
  );
}
