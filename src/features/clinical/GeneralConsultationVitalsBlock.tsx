import { useId } from "react";
import { Clock, Pulse } from "@phosphor-icons/react";
import {
  computeAdultBmi,
  type ConsultationVitalsDraft,
  type PreloadedTodayVitals,
  type PreloadedVitalValue,
} from "./consultation-helpers";

interface GeneralConsultationVitalsBlockProps {
  draft: ConsultationVitalsDraft;
  sources: PreloadedTodayVitals["sources"];
  showAdultBmi?: boolean;
  disabled?: boolean;
  onChange: (next: ConsultationVitalsDraft) => void;
}

function Stamp({ source }: { source?: PreloadedVitalValue }) {
  if (!source?.timeLabel) return null;
  const label = source.dateLabel
    ? `Registrado ${source.dateLabel} · ${source.timeLabel}`
    : `Registrado hoy · ${source.timeLabel}`;
  return (
    <span className="consultation-vitals-stamp tabular">
      <Clock size={14} aria-hidden="true" /> {label}
    </span>
  );
}

/**
 * T05 · Vitales de adulto en lote con precarga del día sin duplicar tomas
 * e IMC adulto estrictamente informativo (sin diagnóstico automático).
 */
export default function GeneralConsultationVitalsBlock({
  draft,
  sources,
  showAdultBmi = true,
  disabled = false,
  onChange,
}: GeneralConsultationVitalsBlockProps) {
  const baseId = useId();
  const bmi = showAdultBmi ? computeAdultBmi(draft.weight, draft.height) : null;
  const update = (field: keyof ConsultationVitalsDraft, value: string) =>
    onChange({ ...draft, [field]: value });

  return (
    <section
      id="consulta-vitales"
      className="consultation-card"
      aria-labelledby={`${baseId}-title`}
    >
      <div className="consultation-card__header">
        <h2 id={`${baseId}-title`} className="consultation-card__title">
          <Pulse size={18} aria-hidden="true" /> Signos vitales y antropometría
        </h2>
        {bmi && (
          <div className="consultation-bmi-pill tabular" role="status">
            <span>IMC adulto informativo:</span>
            <strong>{bmi.formatted} kg/m²</strong>
          </div>
        )}
      </div>

      <p className="small muted">
        Las mediciones registradas hoy se precargan automáticamente. Si no las modificas, no se duplicarán al guardar.
      </p>

      <div className="consultation-vitals-grid">
        <div className="consultation-vitals-field">
          <label htmlFor={`${baseId}-sys`}>Presión arterial (mmHg)</label>
          <div className="consultation-vitals-bp">
            <input
              id={`${baseId}-sys`}
              type="number"
              inputMode="decimal"
              min={20}
              max={300}
              className="tabular"
              placeholder="Sist."
              aria-label="Presión arterial sistólica (mmHg)"
              disabled={disabled}
              value={draft.systolic}
              onChange={(e) => update("systolic", e.target.value)}
            />
            <span aria-hidden="true">/</span>
            <input
              id={`${baseId}-dia`}
              type="number"
              inputMode="decimal"
              min={20}
              max={300}
              className="tabular"
              placeholder="Diast."
              aria-label="Presión arterial diastólica (mmHg)"
              disabled={disabled}
              value={draft.diastolic}
              onChange={(e) => update("diastolic", e.target.value)}
            />
          </div>
          <Stamp source={sources.blood_pressure} />
        </div>

        <div className="consultation-vitals-field">
          <label htmlFor={`${baseId}-hr`}>Frecuencia cardíaca (lpm)</label>
          <input
            id={`${baseId}-hr`}
            type="number"
            inputMode="decimal"
            min={1}
            max={300}
            className="tabular"
            placeholder="Ej. 72"
            disabled={disabled}
            value={draft.heartRate}
            onChange={(e) => update("heartRate", e.target.value)}
          />
          <Stamp source={sources.heart_rate} />
        </div>

        <div className="consultation-vitals-field">
          <label htmlFor={`${baseId}-rr`}>Frecuencia respiratoria (rpm)</label>
          <input
            id={`${baseId}-rr`}
            type="number"
            inputMode="decimal"
            min={4}
            max={120}
            className="tabular"
            placeholder="Ej. 16"
            disabled={disabled}
            value={draft.respiratoryRate}
            onChange={(e) => update("respiratoryRate", e.target.value)}
          />
          <Stamp source={sources.respiratory_rate} />
        </div>

        <div className="consultation-vitals-field">
          <label htmlFor={`${baseId}-temp`}>Temperatura (°C)</label>
          <input
            id={`${baseId}-temp`}
            type="number"
            inputMode="decimal"
            min={20}
            max={45}
            step="0.1"
            className="tabular"
            placeholder="Ej. 36.6"
            disabled={disabled}
            value={draft.temperature}
            onChange={(e) => update("temperature", e.target.value)}
          />
          <Stamp source={sources.temperature} />
        </div>

        <div className="consultation-vitals-field">
          <label htmlFor={`${baseId}-spo2`}>SpO₂ (%)</label>
          <input
            id={`${baseId}-spo2`}
            type="number"
            inputMode="decimal"
            min={0}
            max={100}
            className="tabular"
            placeholder="Ej. 98"
            disabled={disabled}
            value={draft.oxygenSaturation}
            onChange={(e) => update("oxygenSaturation", e.target.value)}
          />
          <Stamp source={sources.oxygen_saturation} />
        </div>

        <div className="consultation-vitals-field">
          <label htmlFor={`${baseId}-weight`}>Peso (kg)</label>
          <input
            id={`${baseId}-weight`}
            type="number"
            inputMode="decimal"
            min={0.01}
            max={1000}
            step="0.1"
            className="tabular"
            placeholder="Ej. 70.5"
            disabled={disabled}
            value={draft.weight}
            onChange={(e) => update("weight", e.target.value)}
          />
          <Stamp source={sources.weight} />
        </div>

        <div className="consultation-vitals-field">
          <label htmlFor={`${baseId}-height`}>Talla (cm)</label>
          <input
            id={`${baseId}-height`}
            type="number"
            inputMode="decimal"
            min={45}
            max={250}
            step="0.1"
            className="tabular"
            placeholder="Ej. 170"
            disabled={disabled}
            value={draft.height}
            onChange={(e) => update("height", e.target.value)}
          />
          <Stamp source={sources.height} />
        </div>
      </div>
    </section>
  );
}
