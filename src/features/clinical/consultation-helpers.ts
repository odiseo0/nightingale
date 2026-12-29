import type { SpecialtyModule } from "../../shared/api/account.ts";
import type {
  GeneralPhysicalExamState,
  GeneralSystemExamStatus,
  MeasurementState,
} from "../../shared/api/clinical.ts";
import { formatAdministrativeExactAge } from "../patients/directory-helpers.ts";
import { civilDateInZone } from "./history-print-helpers.ts";
import { MEASUREMENT_DEFINITIONS } from "./visit-helpers.ts";

export function isGeneralMedicineMode(
  enabledSpecialtyModules: readonly SpecialtyModule[] | null | undefined,
): boolean {
  return !enabledSpecialtyModules || enabledSpecialtyModules.length === 0;
}

/**
 * Regla "Cero datos ocultos": cualquier grupo de Nivel 2 se expande
 * automáticamente si alguno de sus campos contiene un valor guardado.
 */
export function shouldAutoExpandLevel2(
  values: Record<string, unknown> | readonly unknown[],
): boolean {
  const entries = Array.isArray(values) ? values : Object.values(values);
  return entries.some((value) => {
    if (value === null || value === undefined || value === false) return false;
    if (typeof value === "string") return value.trim().length > 0;
    if (typeof value === "number") return Number.isFinite(value);
    if (Array.isArray(value)) return value.length > 0;
    return true;
  });
}

export interface AdultBmiResult {
  value: number;
  formatted: string;
}

/**
 * Cálculo informativo de IMC adulto (kg/m²). Nunca emite diagnóstico ni
 * etiquetas automáticas de patología.
 */
export function computeAdultBmi(
  weightKgRaw: string | number | null | undefined,
  heightCmRaw: string | number | null | undefined,
): AdultBmiResult | null {
  const weightKg = Number(weightKgRaw);
  const heightCm = Number(heightCmRaw);
  if (
    !Number.isFinite(weightKg) ||
    !Number.isFinite(heightCm) ||
    weightKg <= 0 ||
    weightKg > 500 ||
    heightCm < 50 ||
    heightCm > 260
  ) {
    return null;
  }
  const heightM = heightCm / 100;
  const bmi = weightKg / (heightM * heightM);
  if (!Number.isFinite(bmi) || bmi <= 0 || bmi > 150) return null;
  const rounded = Math.round(bmi * 10) / 10;
  return {
    value: rounded,
    formatted: rounded.toFixed(1),
  };
}

export interface PreloadedVitalValue {
  measurementId: string;
  kind: MeasurementState["kind"];
  measuredAt: string;
  timeLabel: string;
  dateLabel?: string;
  value?: string;
  systolic?: string;
  diastolic?: string;
}

export interface ConsultationVitalsDraft {
  systolic: string;
  diastolic: string;
  heartRate: string;
  respiratoryRate: string;
  temperature: string;
  oxygenSaturation: string;
  weight: string;
  height: string;
}

export const EMPTY_CONSULTATION_VITALS: ConsultationVitalsDraft = {
  systolic: "",
  diastolic: "",
  heartRate: "",
  respiratoryRate: "",
  temperature: "",
  oxygenSaturation: "",
  weight: "",
  height: "",
};

export function formatTimeHhMm(iso: string, zone: string): string {
  try {
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return iso.slice(11, 16);
    return new Intl.DateTimeFormat("es-VE", {
      timeZone: zone || "UTC",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(dt);
  } catch {
    return iso.slice(11, 16);
  }
}

export interface PreloadedTodayVitals {
  draft: ConsultationVitalsDraft;
  sources: Partial<Record<"blood_pressure" | "heart_rate" | "respiratory_rate" | "temperature" | "oxygen_saturation" | "weight" | "height", PreloadedVitalValue>>;
}

/**
 * Precarga automática de mediciones válidas capturadas hoy (ej. por asistente
 * en triaje). Conserva referencia exacta para no duplicar tomas si no cambian.
 */
export function preloadTodayVitals(
  measurements: readonly MeasurementState[],
  todayIso: string,
  zone: string,
): PreloadedTodayVitals {
  const draft: ConsultationVitalsDraft = { ...EMPTY_CONSULTATION_VITALS };
  const sources: PreloadedTodayVitals["sources"] = {};
  const validToday = measurements
    .filter(
      (m) =>
        m.recordStatus === "valid" &&
        civilDateInZone(m.measuredAt, zone) === todayIso,
    )
    .sort((a, b) => b.measuredAt.localeCompare(a.measuredAt));

  for (const m of validToday) {
    const timeLabel = formatTimeHhMm(m.measuredAt, zone);
    if (m.kind === "blood_pressure" && !sources.blood_pressure) {
      const sys = m.systolicValue !== null && m.systolicValue !== undefined ? String(m.systolicValue) : "";
      const dia = m.diastolicValue !== null && m.diastolicValue !== undefined ? String(m.diastolicValue) : "";
      if (sys || dia) {
        draft.systolic = sys;
        draft.diastolic = dia;
        sources.blood_pressure = {
          measurementId: m.measurementId,
          kind: "blood_pressure",
          measuredAt: m.measuredAt,
          timeLabel,
          systolic: sys,
          diastolic: dia,
        };
      }
    } else if (m.kind === "heart_rate" && !sources.heart_rate && m.value !== null) {
      const val = String(m.value);
      draft.heartRate = val;
      sources.heart_rate = { measurementId: m.measurementId, kind: m.kind, measuredAt: m.measuredAt, timeLabel, value: val };
    } else if (m.kind === "respiratory_rate" && !sources.respiratory_rate && m.value !== null) {
      const val = String(m.value);
      draft.respiratoryRate = val;
      sources.respiratory_rate = { measurementId: m.measurementId, kind: m.kind, measuredAt: m.measuredAt, timeLabel, value: val };
    } else if (m.kind === "temperature" && !sources.temperature && m.value !== null) {
      const val = String(m.value);
      draft.temperature = val;
      sources.temperature = { measurementId: m.measurementId, kind: m.kind, measuredAt: m.measuredAt, timeLabel, value: val };
    } else if (m.kind === "oxygen_saturation" && !sources.oxygen_saturation && m.value !== null) {
      const val = String(m.value);
      draft.oxygenSaturation = val;
      sources.oxygen_saturation = { measurementId: m.measurementId, kind: m.kind, measuredAt: m.measuredAt, timeLabel, value: val };
    } else if (m.kind === "weight" && !sources.weight && m.value !== null) {
      const val = String(m.value);
      draft.weight = val;
      sources.weight = { measurementId: m.measurementId, kind: m.kind, measuredAt: m.measuredAt, timeLabel, value: val };
    } else if ((m.kind === "height" || m.kind === "length") && !sources.height && m.value !== null) {
      const val = String(m.value);
      draft.height = val;
      sources.height = { measurementId: m.measurementId, kind: "height", measuredAt: m.measuredAt, timeLabel, value: val };
    }
  }
  return { draft, sources };
}

export interface ChangedVitalMeasurement {
  kind: "blood_pressure" | "heart_rate" | "respiratory_rate" | "temperature" | "oxygen_saturation" | "weight" | "height";
  unit: string;
  value: number | null;
  systolicValue: number | null;
  diastolicValue: number | null;
}

/**
 * Valida rangos numéricos contra `MEASUREMENT_DEFINITIONS` antes de enviar a Rust.
 */
export function validateConsultationVitals(draft: ConsultationVitalsDraft): string | null {
  const checkScalar = (
    raw: string,
    kind: keyof typeof MEASUREMENT_DEFINITIONS,
    label: string,
  ): string | null => {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const def = MEASUREMENT_DEFINITIONS[kind];
    const num = Number(trimmed);
    if (!Number.isFinite(num) || num < def.min || num > def.max) {
      return `${label} debe estar entre ${def.min} y ${def.max} ${def.displayUnit}.`;
    }
    return null;
  };
  const bpDef = MEASUREMENT_DEFINITIONS.blood_pressure;
  for (const [raw, part] of [
    [draft.systolic, "Presión sistólica"],
    [draft.diastolic, "Presión diastólica"],
  ] as const) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const num = Number(trimmed);
    if (!Number.isFinite(num) || num < bpDef.min || num > bpDef.max) {
      return `${part} debe estar entre ${bpDef.min} y ${bpDef.max} ${bpDef.displayUnit}.`;
    }
  }
  return (
    checkScalar(draft.heartRate, "heart_rate", "Frecuencia cardíaca") ??
    checkScalar(draft.respiratoryRate, "respiratory_rate", "Frecuencia respiratoria") ??
    checkScalar(draft.temperature, "temperature", "Temperatura") ??
    checkScalar(draft.oxygenSaturation, "oxygen_saturation", "Saturación (SpO₂)") ??
    checkScalar(draft.weight, "weight", "Peso") ??
    checkScalar(draft.height, "height", "Talla")
  );
}

function parseStrictCivilDate(raw: string | null | undefined): { year: number; month: number; day: number; ms: number } | null {
  const trimmed = raw?.trim() ?? "";
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const ms = Date.UTC(year, month - 1, day);
  const dt = new Date(ms);
  if (dt.getUTCFullYear() !== year || dt.getUTCMonth() !== month - 1 || dt.getUTCDate() !== day) {
    return null;
  }
  return { year, month, day, ms };
}

function completedYearsOn(
  birthDate: string | null | undefined,
  todayIso: string,
): number | null {
  const birth = parseStrictCivilDate(birthDate);
  const now = parseStrictCivilDate(todayIso);
  if (!birth || !now || birth.ms > now.ms) return null;
  let years = now.year - birth.year;
  if (now.month < birth.month || (now.month === birth.month && now.day < birth.day)) {
    years -= 1;
  }
  return years >= 0 ? years : null;
}

export function isAdultPatientOn(
  birthDate: string | null | undefined,
  todayIso: string,
): boolean {
  const years = completedYearsOn(birthDate, todayIso);
  return years !== null && years >= 18;
}

export function formatGeneralPatientAge(
  birthDate: string | null | undefined,
  todayIso: string,
): string | null {
  const years = completedYearsOn(birthDate, todayIso);
  if (years === null) return null;
  if (years < 2) {
    return formatAdministrativeExactAge(birthDate, todayIso);
  }
  return `${years} años`;
}

/**
 * Devuelve únicamente los vitales nuevos o modificados respecto a la precarga
 * del día, usando las unidades UCUM canónicas requeridas por Rust.
 */
export function changedVitalsToRecord(
  current: ConsultationVitalsDraft,
  sources: PreloadedTodayVitals["sources"],
): ChangedVitalMeasurement[] {
  const sameNumeric = (a: string, b: string): boolean => {
    if (a === b) return true;
    if (!a || !b) return false;
    const na = Number(a);
    const nb = Number(b);
    return Number.isFinite(na) && Number.isFinite(nb) && na === nb;
  };
  const out: ChangedVitalMeasurement[] = [];
  const sys = current.systolic.trim();
  const dia = current.diastolic.trim();
  const bpSrc = sources.blood_pressure;
  if (
    (sys || dia) &&
    (!sameNumeric(sys, bpSrc?.systolic ?? "") || !sameNumeric(dia, bpSrc?.diastolic ?? ""))
  ) {
    const sNum = sys ? Number(sys) : null;
    const dNum = dia ? Number(dia) : null;
    if ((sNum !== null && Number.isFinite(sNum)) || (dNum !== null && Number.isFinite(dNum))) {
      out.push({
        kind: "blood_pressure",
        unit: MEASUREMENT_DEFINITIONS.blood_pressure.ucumUnit,
        value: null,
        systolicValue: sNum,
        diastolicValue: dNum,
      });
    }
  }
  const scalars: Array<{
    key: keyof Omit<ConsultationVitalsDraft, "systolic" | "diastolic">;
    kind: Exclude<ChangedVitalMeasurement["kind"], "blood_pressure">;
  }> = [
    { key: "heartRate", kind: "heart_rate" },
    { key: "respiratoryRate", kind: "respiratory_rate" },
    { key: "temperature", kind: "temperature" },
    { key: "oxygenSaturation", kind: "oxygen_saturation" },
    { key: "weight", kind: "weight" },
    { key: "height", kind: "height" },
  ];
  for (const s of scalars) {
    const raw = current[s.key].trim();
    if (!raw) continue;
    if (sameNumeric(raw, sources[s.kind]?.value ?? "")) continue;
    const num = Number(raw);
    if (!Number.isFinite(num)) continue;
    out.push({
      kind: s.kind,
      unit: MEASUREMENT_DEFINITIONS[s.kind].ucumUnit,
      value: num,
      systolicValue: null,
      diastolicValue: null,
    });
  }
  return out;
}

export type GeneralExamSystemKey =
  | "generalAppearance"
  | "headEnt"
  | "neckThyroid"
  | "cardiopulmonary"
  | "abdomen"
  | "genitourinary"
  | "musculoskeletalExtremities"
  | "neurologicalSkin";

export interface GeneralExamSystemMeta {
  key: GeneralExamSystemKey;
  label: string;
  statusField: `${GeneralExamSystemKey}Status`;
  noteField: `${GeneralExamSystemKey}Note`;
}

export const GENERAL_EXAM_SYSTEMS: readonly GeneralExamSystemMeta[] = [
  { key: "generalAppearance", label: "Aspecto general", statusField: "generalAppearanceStatus", noteField: "generalAppearanceNote" },
  { key: "headEnt", label: "Cabeza y ORL", statusField: "headEntStatus", noteField: "headEntNote" },
  { key: "neckThyroid", label: "Cuello y tiroides", statusField: "neckThyroidStatus", noteField: "neckThyroidNote" },
  { key: "cardiopulmonary", label: "Cardiopulmonar", statusField: "cardiopulmonaryStatus", noteField: "cardiopulmonaryNote" },
  { key: "abdomen", label: "Abdomen", statusField: "abdomenStatus", noteField: "abdomenNote" },
  { key: "genitourinary", label: "Genitourinario", statusField: "genitourinaryStatus", noteField: "genitourinaryNote" },
  { key: "musculoskeletalExtremities", label: "Osteomuscular y extremidades", statusField: "musculoskeletalExtremitiesStatus", noteField: "musculoskeletalExtremitiesNote" },
  { key: "neurologicalSkin", label: "Neurológico y piel", statusField: "neurologicalSkinStatus", noteField: "neurologicalSkinNote" },
];

export const GENERAL_EXAM_STATUS_LABELS: Record<GeneralSystemExamStatus, string> = {
  not_examined: "No examinado",
  normal: "Normal",
  abnormal: "Hallazgo",
};

export interface GeneralExamDraft {
  generalAppearanceStatus: GeneralSystemExamStatus;
  generalAppearanceNote: string;
  headEntStatus: GeneralSystemExamStatus;
  headEntNote: string;
  neckThyroidStatus: GeneralSystemExamStatus;
  neckThyroidNote: string;
  cardiopulmonaryStatus: GeneralSystemExamStatus;
  cardiopulmonaryNote: string;
  abdomenStatus: GeneralSystemExamStatus;
  abdomenNote: string;
  genitourinaryStatus: GeneralSystemExamStatus;
  genitourinaryNote: string;
  musculoskeletalExtremitiesStatus: GeneralSystemExamStatus;
  musculoskeletalExtremitiesNote: string;
  neurologicalSkinStatus: GeneralSystemExamStatus;
  neurologicalSkinNote: string;
  summaryNotes: string;
}

export function createDefaultGeneralExamDraft(): GeneralExamDraft {
  return {
    generalAppearanceStatus: "not_examined",
    generalAppearanceNote: "",
    headEntStatus: "not_examined",
    headEntNote: "",
    neckThyroidStatus: "not_examined",
    neckThyroidNote: "",
    cardiopulmonaryStatus: "not_examined",
    cardiopulmonaryNote: "",
    abdomenStatus: "not_examined",
    abdomenNote: "",
    genitourinaryStatus: "not_examined",
    genitourinaryNote: "",
    musculoskeletalExtremitiesStatus: "not_examined",
    musculoskeletalExtremitiesNote: "",
    neurologicalSkinStatus: "not_examined",
    neurologicalSkinNote: "",
    summaryNotes: "",
  };
}

export function generalExamDraftFromState(
  state: GeneralPhysicalExamState | null | undefined,
): GeneralExamDraft {
  if (!state) return createDefaultGeneralExamDraft();
  return {
    generalAppearanceStatus: state.generalAppearanceStatus,
    generalAppearanceNote: state.generalAppearanceNote ?? "",
    headEntStatus: state.headEntStatus,
    headEntNote: state.headEntNote ?? "",
    neckThyroidStatus: state.neckThyroidStatus,
    neckThyroidNote: state.neckThyroidNote ?? "",
    cardiopulmonaryStatus: state.cardiopulmonaryStatus,
    cardiopulmonaryNote: state.cardiopulmonaryNote ?? "",
    abdomenStatus: state.abdomenStatus,
    abdomenNote: state.abdomenNote ?? "",
    genitourinaryStatus: state.genitourinaryStatus,
    genitourinaryNote: state.genitourinaryNote ?? "",
    musculoskeletalExtremitiesStatus: state.musculoskeletalExtremitiesStatus,
    musculoskeletalExtremitiesNote: state.musculoskeletalExtremitiesNote ?? "",
    neurologicalSkinStatus: state.neurologicalSkinStatus,
    neurologicalSkinNote: state.neurologicalSkinNote ?? "",
    summaryNotes: state.summaryNotes ?? "",
  };
}

export function hasAnyGeneralExamFinding(draft: GeneralExamDraft): boolean {
  if (draft.summaryNotes.trim().length > 0) return true;
  return GENERAL_EXAM_SYSTEMS.some(
    (sys) =>
      draft[sys.statusField] !== "not_examined" ||
      draft[sys.noteField].trim().length > 0,
  );
}

export function computeInclusiveRestDays(startDate: string, endDate: string): number | null {
  const start = parseStrictCivilDate(startDate);
  const end = parseStrictCivilDate(endDate);
  if (!start || !end || end.ms < start.ms) return null;
  const days = Math.round((end.ms - start.ms) / 86_400_000) + 1;
  return days >= 1 && days <= 365 ? days : null;
}

export function addDaysIso(dateIso: string, days: number): string {
  const base = /^\d{4}-\d{2}-\d{2}$/.test(dateIso)
    ? Date.parse(`${dateIso}T00:00:00Z`)
    : Date.now();
  return new Date(base + days * 86_400_000).toISOString().slice(0, 10);
}
