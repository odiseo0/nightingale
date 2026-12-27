import { useEffect, useState } from "react";
import DatePicker from "../../components/primitives/DatePicker";
import Select from "../../components/primitives/Select";
import type { ImmunizationState } from "../../shared/api/clinical";
import {
  getPediatricReasonPresets,
  PEDIATRIC_CUSTOM_REASON_VALUE,
  type PediatricAgeStage,
  type PediatricVisitProfile,
} from "./pediatric-helpers";
import { formatClinicalKnownDate } from "./record-helpers";

interface ReasonFieldProps {
  formId: string;
  encounterKind: "well_child" | "morbidity";
  ageStage: PediatricAgeStage;
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
  resetKey?: boolean | number | string;
}

/** Selector de motivo de consulta adaptado a la etapa etaria con opción de texto libre. */
export function PediatricReasonField({
  formId,
  encounterKind,
  ageStage,
  value,
  onChange,
  disabled = false,
  resetKey,
}: ReasonFieldProps) {
  const presets = getPediatricReasonPresets(encounterKind, ageStage);
  const [customMode, setCustomMode] = useState(false);

  useEffect(() => {
    setCustomMode(false);
  }, [encounterKind, resetKey]);

  const isPresetValue = value === "" || presets.includes(value);
  const isCustom = customMode || !isPresetValue;
  const selectValue = isCustom ? PEDIATRIC_CUSTOM_REASON_VALUE : value || presets[0];

  return (
    <div className="field">
      <label htmlFor={`${formId}-reason-select`}>Motivo de consulta</label>
      <Select
        id={`${formId}-reason-select`}
        value={selectValue}
        disabled={disabled}
        onChange={(e) => {
          const next = e.target.value;
          if (next === PEDIATRIC_CUSTOM_REASON_VALUE) {
            setCustomMode(true);
            if (isPresetValue) {
              onChange("");
            }
          } else {
            setCustomMode(false);
            onChange(next);
          }
        }}
      >
        {presets.map((preset) => (
          <option key={preset} value={preset}>
            {preset}
          </option>
        ))}
        <option value={PEDIATRIC_CUSTOM_REASON_VALUE}>Otro motivo…</option>
      </Select>
      {isCustom && (
        <input
          id={`${formId}-reason`}
          type="text"
          maxLength={300}
          disabled={disabled}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Especifica el motivo de consulta…"
          aria-label="Motivo de consulta personalizado"
        />
      )}
    </div>
  );
}

interface VitalsStepProps {
  formId: string;
  visitProfile: PediatricVisitProfile;
  weightKg: string;
  onWeightKgChange: (v: string) => void;
  heightOrLengthCm: string;
  onHeightOrLengthCmChange: (v: string) => void;
  heightMode: "length" | "height";
  onHeightModeChange: (v: "length" | "height") => void;
  headCircumferenceCm: string;
  onHeadCircumferenceCmChange: (v: string) => void;
  temperatureC: string;
  onTemperatureCChange: (v: string) => void;
  heartRateBpm: string;
  onHeartRateBpmChange: (v: string) => void;
  respiratoryRateRpm: string;
  onRespiratoryRateRpmChange: (v: string) => void;
  systolicMmhg: string;
  onSystolicMmhgChange: (v: string) => void;
  diastolicMmhg: string;
  onDiastolicMmhgChange: (v: string) => void;
}

/** Paso 2 del wizard pediátrico: somatometría y signos vitales adaptados por etapa etaria. */
export function PediatricVisitVitalsStep({
  formId,
  visitProfile,
  weightKg,
  onWeightKgChange,
  heightOrLengthCm,
  onHeightOrLengthCmChange,
  heightMode,
  onHeightModeChange,
  headCircumferenceCm,
  onHeadCircumferenceCmChange,
  temperatureC,
  onTemperatureCChange,
  heartRateBpm,
  onHeartRateBpmChange,
  respiratoryRateRpm,
  onRespiratoryRateRpmChange,
  systolicMmhg,
  onSystolicMmhgChange,
  diastolicMmhg,
  onDiastolicMmhgChange,
}: VitalsStepProps) {
  const showAdvancedVitals =
    !visitProfile.showHeadCircumferencePrimary || !visitProfile.showBloodPressurePrimary;
  const hasAdvancedVitalsValue = Boolean(
    (!visitProfile.showHeadCircumferencePrimary && headCircumferenceCm.trim()) ||
      (!visitProfile.showBloodPressurePrimary && (systolicMmhg.trim() || diastolicMmhg.trim())),
  );

  const headCircumferenceField = (
    <div className="field">
      <label htmlFor={`${formId}-hc`}>Perímetro cefálico (cm)</label>
      <input
        id={`${formId}-hc`}
        type="text"
        inputMode="decimal"
        className="tabular-nums"
        value={headCircumferenceCm}
        onChange={(e) => onHeadCircumferenceCmChange(e.target.value)}
        placeholder="Ej. 43.2"
      />
    </div>
  );

  const bloodPressureFields = (
    <>
      <div className="field">
        <label htmlFor={`${formId}-sbp`}>PA sistólica (mmHg)</label>
        <input
          id={`${formId}-sbp`}
          type="text"
          inputMode="decimal"
          className="tabular-nums"
          value={systolicMmhg}
          onChange={(e) => onSystolicMmhgChange(e.target.value)}
          placeholder="Ej. 95"
        />
      </div>
      <div className="field">
        <label htmlFor={`${formId}-dbp`}>PA diastólica (mmHg)</label>
        <input
          id={`${formId}-dbp`}
          type="text"
          inputMode="decimal"
          className="tabular-nums"
          value={diastolicMmhg}
          onChange={(e) => onDiastolicMmhgChange(e.target.value)}
          placeholder="Ej. 60"
        />
      </div>
    </>
  );

  return (
    <>
      <fieldset className="clinical-editor-group">
        <legend>Somatometría (opcional)</legend>
        <div className="pediatric-visit-vitals-grid">
          <div className="field">
            <label htmlFor={`${formId}-weight`}>Peso (kg)</label>
            <input
              id={`${formId}-weight`}
              type="text"
              inputMode="decimal"
              className="tabular-nums"
              value={weightKg}
              onChange={(e) => onWeightKgChange(e.target.value)}
              placeholder="Ej. 8.4"
            />
          </div>
          <div className="field">
            <label htmlFor={`${formId}-height`}>
              {heightMode === "length" ? "Longitud (cm)" : "Talla de pie (cm)"}
            </label>
            <div className="pediatric-height-row">
              <input
                id={`${formId}-height`}
                type="text"
                inputMode="decimal"
                className="tabular-nums"
                value={heightOrLengthCm}
                onChange={(e) => onHeightOrLengthCmChange(e.target.value)}
                placeholder={heightMode === "length" ? "Ej. 68.5" : "Ej. 102.0"}
              />
              <Select
                aria-label="Modalidad de longitud o talla"
                value={heightMode}
                onChange={(e) => onHeightModeChange(e.target.value as "length" | "height")}
              >
                <option value="length">Longitud</option>
                <option value="height">Talla</option>
              </Select>
            </div>
          </div>
          {visitProfile.showHeadCircumferencePrimary && headCircumferenceField}
        </div>
      </fieldset>

      <fieldset className="clinical-editor-group">
        <legend>Signos vitales (opcional)</legend>
        <div className="pediatric-visit-vitals-grid">
          <div className="field">
            <label htmlFor={`${formId}-temp`}>Temperatura (°C)</label>
            <input
              id={`${formId}-temp`}
              type="text"
              inputMode="decimal"
              className="tabular-nums"
              value={temperatureC}
              onChange={(e) => onTemperatureCChange(e.target.value)}
              placeholder="Ej. 36.8"
            />
          </div>
          <div className="field">
            <label htmlFor={`${formId}-hr`}>FC (lpm)</label>
            <input
              id={`${formId}-hr`}
              type="text"
              inputMode="decimal"
              className="tabular-nums"
              value={heartRateBpm}
              onChange={(e) => onHeartRateBpmChange(e.target.value)}
              placeholder="Ej. 110"
            />
          </div>
          <div className="field">
            <label htmlFor={`${formId}-rr`}>FR (rpm)</label>
            <input
              id={`${formId}-rr`}
              type="text"
              inputMode="decimal"
              className="tabular-nums"
              value={respiratoryRateRpm}
              onChange={(e) => onRespiratoryRateRpmChange(e.target.value)}
              placeholder="Ej. 28"
            />
          </div>
          {visitProfile.showBloodPressurePrimary && bloodPressureFields}
        </div>
      </fieldset>

      {showAdvancedVitals && (
        <details className="care-disclosure" open={hasAdvancedVitalsValue || undefined}>
          <summary>Más mediciones (opcional)</summary>
          <div className="pediatric-visit-vitals-grid">
            {!visitProfile.showHeadCircumferencePrimary && headCircumferenceField}
            {!visitProfile.showBloodPressurePrimary && bloodPressureFields}
          </div>
        </details>
      )}
    </>
  );
}

interface FollowUpStepProps {
  formId: string;
  zone: string;
  encounterLocked: boolean;
  saving: boolean;
  nextDate: string;
  onNextDateChange: (v: string) => void;
  nextAction: string;
  onNextActionChange: (v: string) => void;
  canReadImmunizations: boolean;
  canWriteImmunizations: boolean;
  validVaccines: ImmunizationState[];
  vaccineReview: string;
  onVaccineReviewChange: (v: string) => void;
  vaccineName: string;
  onVaccineNameChange: (v: string) => void;
  vaccineDate: string;
  onVaccineDateChange: (v: string) => void;
  iceIdeas: string;
  onIceIdeasChange: (v: string) => void;
  iceConcerns: string;
  onIceConcernsChange: (v: string) => void;
  iceExpectations: string;
  onIceExpectationsChange: (v: string) => void;
  whyNowNote: string;
  onWhyNowNoteChange: (v: string) => void;
  socratesSummary: string;
  onSocratesSummaryChange: (v: string) => void;
}

/** Paso 3 del wizard pediátrico: seguimiento, revisión de vacunas y ayudas clínicas opcionales. */
export function PediatricVisitFollowUpStep({
  formId,
  zone,
  encounterLocked,
  saving,
  nextDate,
  onNextDateChange,
  nextAction,
  onNextActionChange,
  canReadImmunizations,
  canWriteImmunizations,
  validVaccines,
  vaccineReview,
  onVaccineReviewChange,
  vaccineName,
  onVaccineNameChange,
  vaccineDate,
  onVaccineDateChange,
  iceIdeas,
  onIceIdeasChange,
  iceConcerns,
  onIceConcernsChange,
  iceExpectations,
  onIceExpectationsChange,
  whyNowNote,
  onWhyNowNoteChange,
  socratesSummary,
  onSocratesSummaryChange,
}: FollowUpStepProps) {
  return (
    <>
      <fieldset className="clinical-editor-group" disabled={encounterLocked || saving}>
        <legend>Seguimiento</legend>
        <div className="clinical-editor-grid">
          <div className="field">
            <label htmlFor={`${formId}-next-date`}>Fecha del próximo control (opcional)</label>
            <DatePicker
              id={`${formId}-next-date`}
              timeZone={zone}
              value={nextDate}
              onChange={onNextDateChange}
            />
          </div>
          <div className="field">
            <label htmlFor={`${formId}-next-action`}>Acuerdo o acción pendiente (opcional)</label>
            <input
              id={`${formId}-next-action`}
              type="text"
              maxLength={300}
              value={nextAction}
              onChange={(e) => onNextActionChange(e.target.value)}
            />
          </div>
        </div>
      </fieldset>

      {canReadImmunizations && (
        <fieldset className="clinical-editor-group">
          <legend>Revisión de vacunas</legend>
          {validVaccines.length > 0 ? (
            <ul className="muted pediatric-visit-vaccines">
              {validVaccines.map((v) => (
                <li key={v.immunizationId}>
                  {v.vaccineName} · {formatClinicalKnownDate(v.occurrenceDate, zone)}
                </li>
              ))}
            </ul>
          ) : (
            <p className="small muted">Sin vacunas registradas.</p>
          )}
          <div className="field">
            <label htmlFor={`${formId}-vax-review`}>Observaciones de la revisión (opcional)</label>
            <textarea
              id={`${formId}-vax-review`}
              rows={2}
              value={vaccineReview}
              disabled={encounterLocked || saving}
              onChange={(e) => onVaccineReviewChange(e.target.value)}
            />
          </div>
          {canWriteImmunizations && (
            <div className="clinical-editor-grid">
              <div className="field">
                <label htmlFor={`${formId}-vax-name`}>Vacuna declarada (opcional)</label>
                <input
                  id={`${formId}-vax-name`}
                  type="text"
                  maxLength={120}
                  value={vaccineName}
                  onChange={(e) => onVaccineNameChange(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor={`${formId}-vax-date`}>Fecha de la dosis</label>
                <DatePicker
                  id={`${formId}-vax-date`}
                  timeZone={zone}
                  value={vaccineDate}
                  onChange={onVaccineDateChange}
                />
              </div>
            </div>
          )}
        </fieldset>
      )}

      <details className="care-disclosure">
        <summary>Ayudas clínicas ICE y SOCRATES / OLDCARTS (opcional)</summary>
        <div className="fields">
          <div className="clinical-editor-grid">
            <div className="field">
              <label htmlFor={`${formId}-ice-ideas`}>Ideas (ICE)</label>
              <input
                id={`${formId}-ice-ideas`}
                type="text"
                maxLength={500}
                value={iceIdeas}
                disabled={encounterLocked || saving}
                onChange={(e) => onIceIdeasChange(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor={`${formId}-ice-concerns`}>Preocupaciones (ICE)</label>
              <input
                id={`${formId}-ice-concerns`}
                type="text"
                maxLength={500}
                value={iceConcerns}
                disabled={encounterLocked || saving}
                onChange={(e) => onIceConcernsChange(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor={`${formId}-ice-exp`}>Expectativas (ICE)</label>
              <input
                id={`${formId}-ice-exp`}
                type="text"
                maxLength={500}
                value={iceExpectations}
                disabled={encounterLocked || saving}
                onChange={(e) => onIceExpectationsChange(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor={`${formId}-why-now`}>¿Por qué hoy?</label>
              <input
                id={`${formId}-why-now`}
                type="text"
                maxLength={500}
                value={whyNowNote}
                disabled={encounterLocked || saving}
                onChange={(e) => onWhyNowNoteChange(e.target.value)}
              />
            </div>
          </div>
          <div className="field">
            <label htmlFor={`${formId}-socrates`}>Resumen SOCRATES / OLDCARTS</label>
            <textarea
              id={`${formId}-socrates`}
              rows={2}
              maxLength={1500}
              value={socratesSummary}
              disabled={encounterLocked || saving}
              onChange={(e) => onSocratesSummaryChange(e.target.value)}
              placeholder="Inicio, localización, carácter, irradiación, agravantes/atenuantes, tiempo, severidad"
            />
          </div>
        </div>
      </details>
    </>
  );
}
