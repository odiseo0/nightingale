import { useId } from "react";
import DatePicker from "../../components/primitives/DatePicker";
import Select from "../../components/primitives/Select";
import * as api from "../../shared/api/clinical";
import { type ClinicalSectionKey } from "./presentation";

export function LegacyFields({
  section,
  value,
  set,
  zone = "UTC",
}: {
  section: ClinicalSectionKey;
  value: (name: string, fallback?: string) => string;
  set: (name: string, value: string) => void;
  zone?: string;
}) {
  const legacyId = useId();
  return (
    <>
      {section === "clinicalProfile" && (
        <>
          <LegacySelect
            label="Sexo"
            name="sexAtBirth"
            value={value}
            set={set}
            options={["", "male", "female", "other", "unknown"]}
          />
          <LegacySelect
            label="Fuente"
            name="sourceType"
            value={value}
            set={set}
            options={["", "patient", "professional", "external_document", "unknown"]}
          />
        </>
      )}
      {section === "conditions" && (
        <>
          <LegacyField label="Nombre" name="name" value={value} set={set} required />
          <div className="field">
            <label htmlFor={`${legacyId}-onset-date`}>Inicio conocido</label>
            <DatePicker
              id={`${legacyId}-onset-date`}
              timeZone={zone}
              value={value("onsetDate")}
              onChange={(next) => set("onsetDate", next)}
            />
          </div>
        </>
      )}
      {section === "allergies" && (
        <>
          <LegacyField label="Sustancia" name="substance" value={value} set={set} required />
          <LegacyField label="Reacción" name="reactionDescription" value={value} set={set} />
          <LegacySelect
            label="Severidad de la reacción"
            name="reactionSeverity"
            value={value}
            set={set}
            options={["", "mild", "moderate", "severe", "anaphylaxis", "unknown"]}
          />
          <LegacySelect
            label="Tipo"
            name="type"
            value={value}
            set={set}
            options={["allergy", "intolerance", "unknown"]}
          />
        </>
      )}
      {section === "antecedents" && (
        <>
          <LegacySelect
            label="Categoría"
            name="category"
            value={value}
            set={set}
            options={[
              "personal",
              "family",
              "perinatal",
              "feeding_nutrition",
              "social_biopsychosocial",
              "gyneco_obstetric",
              "other",
            ]}
          />
          <LegacyArea label="Relato" name="content" value={value} set={set} />
          <LegacyField
            label="Persona relacionada (obligatoria si es familiar)"
            name="relatedPersonDescription"
            value={value}
            set={set}
          />
        </>
      )}
      {section === "measurements" && (
        <>
          <LegacySelect
            label="Tipo"
            name="kind"
            value={value}
            set={set}
            options={[
              "weight",
              "length",
              "height",
              "head_circumference",
              "temperature",
              "oxygen_saturation",
              "heart_rate",
              "respiratory_rate",
              "blood_pressure",
              "mid_upper_arm_circumference",
              "abdominal_circumference",
              "thoracic_circumference",
              "anterior_fontanelle",
            ]}
          />
          <LegacyField label="Valor" name="value" value={value} set={set} />
          <LegacyField label="Unidad fija" name="unit" value={value} set={set} required />
          <LegacyField label="Medido en (RFC 3339)" name="measuredAt" value={value} set={set} />
          <LegacyField label="Sistólica" name="systolicValue" value={value} set={set} />
          <LegacyField label="Diastólica" name="diastolicValue" value={value} set={set} />
        </>
      )}
      {section === "immunizations" && (
        <>
          <LegacyField label="Vacuna" name="vaccineName" value={value} set={set} required />
          <div className="field">
            <label htmlFor={`${legacyId}-occurrence-date`}>Fecha conocida</label>
            <DatePicker
              id={`${legacyId}-occurrence-date`}
              timeZone={zone}
              value={value("occurrenceDate")}
              onChange={(next) => set("occurrenceDate", next)}
              required
            />
          </div>
          <LegacySelect
            label="Registro"
            name="recordKind"
            value={value}
            set={set}
            options={["administered_here", "reported", "unknown"]}
          />
        </>
      )}
    </>
  );
}

function LegacyField({
  label,
  name,
  value,
  set,
  required = false,
}: {
  label: string;
  name: string;
  value: (n: string, f?: string) => string;
  set: (n: string, v: string) => void;
  required?: boolean;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <input
        name={name}
        value={value(name)}
        onChange={(e) => set(name, e.target.value)}
        required={required}
      />
    </label>
  );
}

function LegacyArea({
  label,
  name,
  value,
  set,
}: {
  label: string;
  name: string;
  value: (n: string, f?: string) => string;
  set: (n: string, v: string) => void;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <textarea
        name={name}
        value={value(name)}
        onChange={(e) => set(name, e.target.value)}
        required
        rows={5}
      />
    </label>
  );
}

function LegacySelect({
  label,
  name,
  value,
  set,
  options,
}: {
  label: string;
  name: string;
  value: (n: string, f?: string) => string;
  set: (n: string, v: string) => void;
  options: string[];
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <Select
        name={name}
        value={value(name, options[0])}
        onChange={(e) => set(name, e.target.value)}
      >
        {options.map((opt) => (
          <option key={opt} value={opt}>
            {opt || "No registrado"}
          </option>
        ))}
      </Select>
    </label>
  );
}

function parseLegacyDecimal(raw: string): number | null {
  const normalized = raw.trim().replace(",", ".");
  if (!normalized) return null;
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed)) {
    throw new Error(`Valor numérico inválido: "${raw}"`);
  }
  return parsed;
}

export async function createLegacyClinicalRecord(
  section: ClinicalSectionKey,
  patientId: string,
  v: (n: string, f?: string) => string,
) {
  const source = (v("sourceType") || "unknown") as api.SourceType;
  if (section === "conditions") {
    return api.createCondition({
      patientId,
      name: v("name"),
      clinicalStatus: "active",
      verificationStatus: "unconfirmed",
      sourceType: source,
      onsetDate: v("onsetDate") || null,
      abatementDate: null,
    });
  }
  if (section === "allergies") {
    return api.createAllergy({
      patientId,
      substance: v("substance"),
      kind: v("type", "unknown") as api.AllergyType,
      reactionDescription: v("reactionDescription") || null,
      reactionSeverity: (v("reactionSeverity") || null) as api.AllergyReactionSeverity | null,
      clinicalStatus: "active",
      verificationStatus: "unconfirmed",
      sourceType: source,
      onsetDate: null,
      lastOccurrenceDate: null,
    });
  }
  if (section === "antecedents") {
    return api.createAntecedent({
      patientId,
      category: v("category", "personal") as api.AntecedentCategory,
      content: v("content"),
      encounter: null,
      relatedPersonDescription: v("relatedPersonDescription") || null,
      occurrenceDate: null,
      sourceType: source,
      capturedAtLocal: null,
    });
  }
  if (section === "measurements") {
    return api.recordMeasurement({
      patientId,
      encounter: null,
      kind: v("kind", "weight") as api.MeasurementState["kind"],
      measuredAt: v("measuredAt") || null,
      capturedAtLocal: null,
      method: null,
      bodySite: null,
      value: v("value") ? parseLegacyDecimal(v("value")) : null,
      systolicValue: v("systolicValue") ? parseLegacyDecimal(v("systolicValue")) : null,
      diastolicValue: v("diastolicValue") ? parseLegacyDecimal(v("diastolicValue")) : null,
      unit: v("unit"),
    });
  }
  if (section === "immunizations") {
    return api.recordImmunization({
      patientId,
      vaccineName: v("vaccineName"),
      occurrenceDate: v("occurrenceDate"),
      encounter: null,
      recordKind: v("recordKind", "reported") as api.ImmunizationRecordKind,
      sourceType: source,
      productName: null,
      doseDescription: null,
      lotNumber: null,
      route: null,
      bodySite: null,
      locationText: null,
      administratorName: null,
      capturedAtLocal: null,
    });
  }
}

export async function updateLegacyClinicalRecord(
  section: ClinicalSectionKey,
  id: string,
  base: api.EditBase,
  v: (n: string, f?: string) => string,
) {
  const patch: Record<string, unknown> = {};
  for (const name of [
    "name",
    "onsetDate",
    "substance",
    "type",
    "reactionDescription",
    "reactionSeverity",
    "content",
    "relatedPersonDescription",
    "value",
    "systolicValue",
    "diastolicValue",
    "vaccineName",
    "occurrenceDate",
  ]) {
    const current = v(name);
    if (current) {
      patch[name] = ["value", "systolicValue", "diastolicValue"].includes(name)
        ? parseLegacyDecimal(current)
        : current;
    }
  }
  if (section === "conditions") return api.updateCondition(id, base, patch);
  if (section === "allergies") return api.updateAllergy(id, base, patch);
  if (section === "antecedents") return api.updateAntecedent(id, base, patch);
  if (section === "measurements") return api.correctMeasurement(id, base, patch);
  if (section === "immunizations") return api.updateImmunization(id, base, patch);
}
