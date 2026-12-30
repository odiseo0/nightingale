import type { EncounterLinkInput, NewMeasurementInput } from "../../shared/api/clinical";

export interface BatchVitalsDraft {
  systolic: string;
  diastolic: string;
  heartRate: string;
  respiratoryRate: string;
  temperature: string;
  oxygenSaturation: string;
  weight: string;
  height: string;
}

/** R17: todos los signos vitales inician estrictamente vacíos (nunca pre-llenados como normales). */
export const EMPTY_BATCH_VITALS: BatchVitalsDraft = {
  systolic: "",
  diastolic: "",
  heartRate: "",
  respiratoryRate: "",
  temperature: "",
  oxygenSaturation: "",
  weight: "",
  height: "",
};

/** Cotas fisiológicas alineadas con `src-tauri/src/components/clinical_records/domain.rs`. */
export const BATCH_VITALS_BOUNDS = {
  bloodPressure: { min: 20, max: 300 },
  heartRate: { min: 1, max: 300 },
  respiratoryRate: { min: 4, max: 120 },
  temperature: { min: 20, max: 45 },
  oxygenSaturation: { min: 0, max: 100 },
  weight: { min: 0.01, max: 1000 },
  height: { min: 45, max: 250 },
} as const;

function parseNum(raw: string): number | null {
  const clean = raw.trim().replace(",", ".");
  if (!clean) return null;
  const n = Number(clean);
  return Number.isFinite(n) ? n : Number.NaN;
}

export function hasAnyBatchVital(draft: BatchVitalsDraft): boolean {
  return Object.values(draft).some((v) => v.trim().length > 0);
}

/** Valida (con cotas fisiológicas de Rust) y convierte los signos vitales ingresados para `recordMeasurementsBatch`. */
export function buildBatchVitalsInputs(params: {
  draft: BatchVitalsDraft;
  patientId: string;
  measuredAtIso: string;
  encounter?: EncounterLinkInput | null;
}): { inputs: NewMeasurementInput[]; error: string | null } {
  const { draft, patientId, measuredAtIso, encounter = null } = params;
  const capturedAtLocal = new Date().toISOString();
  const inputs: NewMeasurementInput[] = [];

  const sys = parseNum(draft.systolic);
  const dia = parseNum(draft.diastolic);
  if (sys !== null || dia !== null) {
    if (sys === null || dia === null || Number.isNaN(sys) || Number.isNaN(dia)) {
      return {
        inputs: [],
        error: "Indica tanto la presión sistólica como la diastólica con valores numéricos.",
      };
    }
    const { min, max } = BATCH_VITALS_BOUNDS.bloodPressure;
    if (sys < min || sys > max || dia < min || dia > max) {
      return {
        inputs: [],
        error: `La presión arterial debe estar entre ${min} y ${max} mmHg.`,
      };
    }
    if (sys <= dia) {
      return {
        inputs: [],
        error: "La presión sistólica debe ser mayor que la diastólica.",
      };
    }
    inputs.push({
      patientId,
      encounter,
      kind: "blood_pressure",
      measuredAt: measuredAtIso,
      capturedAtLocal,
      method: null,
      bodySite: null,
      value: null,
      systolicValue: sys,
      diastolicValue: dia,
      unit: "mm[Hg]",
    });
  }

  const singleSpecs: ReadonlyArray<{
    field: keyof Omit<BatchVitalsDraft, "systolic" | "diastolic">;
    kind: NewMeasurementInput["kind"];
    unit: string;
    label: string;
    min: number;
    max: number;
  }> = [
    {
      field: "heartRate",
      kind: "heart_rate",
      unit: "/min",
      label: "Frecuencia cardíaca",
      ...BATCH_VITALS_BOUNDS.heartRate,
    },
    {
      field: "respiratoryRate",
      kind: "respiratory_rate",
      unit: "/min",
      label: "Frecuencia respiratoria",
      ...BATCH_VITALS_BOUNDS.respiratoryRate,
    },
    {
      field: "temperature",
      kind: "temperature",
      unit: "Cel",
      label: "Temperatura",
      ...BATCH_VITALS_BOUNDS.temperature,
    },
    {
      field: "oxygenSaturation",
      kind: "oxygen_saturation",
      unit: "%",
      label: "SpO₂",
      ...BATCH_VITALS_BOUNDS.oxygenSaturation,
    },
    {
      field: "weight",
      kind: "weight",
      unit: "kg",
      label: "Peso",
      ...BATCH_VITALS_BOUNDS.weight,
    },
    {
      field: "height",
      kind: "height",
      unit: "cm",
      label: "Talla",
      ...BATCH_VITALS_BOUNDS.height,
    },
  ];

  for (const spec of singleSpecs) {
    const val = parseNum(draft[spec.field]);
    if (val === null) continue;
    if (Number.isNaN(val) || val < spec.min || val > spec.max) {
      return {
        inputs: [],
        error: `${spec.label} debe estar entre ${spec.min} y ${spec.max}.`,
      };
    }
    inputs.push({
      patientId,
      encounter,
      kind: spec.kind,
      measuredAt: measuredAtIso,
      capturedAtLocal,
      method: null,
      bodySite: null,
      value: val,
      systolicValue: null,
      diastolicValue: null,
      unit: spec.unit,
    });
  }

  return { inputs, error: null };
}
