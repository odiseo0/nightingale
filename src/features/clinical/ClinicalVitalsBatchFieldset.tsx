import {
  EMPTY_BATCH_VITALS,
  buildBatchVitalsInputs,
  hasAnyBatchVital,
  type BatchVitalsDraft,
} from "./vitals-batch-helpers";

export {
  EMPTY_BATCH_VITALS,
  buildBatchVitalsInputs,
  hasAnyBatchVital,
  type BatchVitalsDraft,
};

interface Props {
  draft: BatchVitalsDraft;
  disabled?: boolean;
  onChange: (next: BatchVitalsDraft) => void;
}

/** Captura en lote de signos vitales vacíos por defecto (R17) en una sola transacción SQLite. */
export default function ClinicalVitalsBatchFieldset({
  draft,
  disabled = false,
  onChange,
}: Props) {
  function patch(key: keyof BatchVitalsDraft, value: string) {
    onChange({ ...draft, [key]: value });
  }

  return (
    <fieldset className="clinical-editor-group" disabled={disabled}>
      <legend>Signos vitales en lote (opcional)</legend>
      <div className="field-pair">
        <label className="field">
          <span>PA Sistólica (mmHg)</span>
          <input
            type="text"
            inputMode="decimal"
            className="tabular"
            placeholder="—"
            value={draft.systolic}
            onChange={(e) => patch("systolic", e.target.value)}
          />
        </label>
        <label className="field">
          <span>PA Diastólica (mmHg)</span>
          <input
            type="text"
            inputMode="decimal"
            className="tabular"
            placeholder="—"
            value={draft.diastolic}
            onChange={(e) => patch("diastolic", e.target.value)}
          />
        </label>
      </div>
      <div className="field-pair">
        <label className="field">
          <span>FC (lpm)</span>
          <input
            type="text"
            inputMode="decimal"
            className="tabular"
            placeholder="—"
            value={draft.heartRate}
            onChange={(e) => patch("heartRate", e.target.value)}
          />
        </label>
        <label className="field">
          <span>FR (rpm)</span>
          <input
            type="text"
            inputMode="decimal"
            className="tabular"
            placeholder="—"
            value={draft.respiratoryRate}
            onChange={(e) => patch("respiratoryRate", e.target.value)}
          />
        </label>
      </div>
      <div className="field-pair">
        <label className="field">
          <span>Temperatura (°C)</span>
          <input
            type="text"
            inputMode="decimal"
            className="tabular"
            placeholder="—"
            value={draft.temperature}
            onChange={(e) => patch("temperature", e.target.value)}
          />
        </label>
        <label className="field">
          <span>SpO₂ (%)</span>
          <input
            type="text"
            inputMode="decimal"
            className="tabular"
            placeholder="—"
            value={draft.oxygenSaturation}
            onChange={(e) => patch("oxygenSaturation", e.target.value)}
          />
        </label>
      </div>
      <div className="field-pair">
        <label className="field">
          <span>Peso (kg)</span>
          <input
            type="text"
            inputMode="decimal"
            className="tabular"
            placeholder="—"
            value={draft.weight}
            onChange={(e) => patch("weight", e.target.value)}
          />
        </label>
        <label className="field">
          <span>Talla (cm)</span>
          <input
            type="text"
            inputMode="decimal"
            className="tabular"
            placeholder="—"
            value={draft.height}
            onChange={(e) => patch("height", e.target.value)}
          />
        </label>
      </div>
    </fieldset>
  );
}
