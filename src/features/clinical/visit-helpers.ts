import type { AppointmentState, EntityRow as AppointmentRow } from "../../shared/api/appointments.ts";
import { safeFormatToParts, safeTimeZone } from "../../shared/ui/format.ts";
import type {
  AntecedentCategory,
  EncounterLinkInput,
  EncounterState,
  EntityView,
  ImmunizationRecordKind,
  MeasurementState,
} from "../../shared/api/clinical.ts";

export type MeasurementKind = MeasurementState["kind"];
export type MeasurementWindow = "all" | "30" | "90";

export interface MeasurementDefinition {
  label: string;
  displayUnit: string;
  ucumUnit: string;
  min: number;
  max: number;
  paired: boolean;
}

export const MEASUREMENT_DEFINITIONS: Record<MeasurementKind, MeasurementDefinition> = {
  blood_pressure: {
    label: "Presión arterial",
    displayUnit: "mmHg",
    ucumUnit: "mm[Hg]",
    min: 20,
    max: 300,
    paired: true,
  },
  heart_rate: {
    label: "Frecuencia cardíaca",
    displayUnit: "lpm",
    ucumUnit: "/min",
    min: 1,
    max: 300,
    paired: false,
  },
  weight: {
    label: "Peso",
    displayUnit: "kg",
    ucumUnit: "kg",
    min: 0.01,
    max: 1000,
    paired: false,
  },
  temperature: {
    label: "Temperatura",
    displayUnit: "°C",
    ucumUnit: "Cel",
    min: 20,
    max: 45,
    paired: false,
  },
  oxygen_saturation: {
    label: "Saturación",
    displayUnit: "%",
    ucumUnit: "%",
    min: 0,
    max: 100,
    paired: false,
  },
  length: {
    label: "Longitud",
    displayUnit: "cm",
    ucumUnit: "cm",
    min: 20,
    max: 130,
    paired: false,
  },
  height: {
    label: "Talla (de pie)",
    displayUnit: "cm",
    ucumUnit: "cm",
    min: 45,
    max: 250,
    paired: false,
  },
  head_circumference: {
    label: "Perímetro cefálico",
    displayUnit: "cm",
    ucumUnit: "cm",
    min: 15,
    max: 80,
    paired: false,
  },
  respiratory_rate: {
    label: "Frecuencia respiratoria",
    displayUnit: "rpm",
    ucumUnit: "/min",
    min: 4,
    max: 120,
    paired: false,
  },
  mid_upper_arm_circumference: {
    label: "Circunferencia braquial (MUAC)",
    displayUnit: "cm",
    ucumUnit: "cm",
    min: 5,
    max: 60,
    paired: false,
  },
  abdominal_circumference: {
    label: "Perímetro abdominal",
    displayUnit: "cm",
    ucumUnit: "cm",
    min: 15,
    max: 200,
    paired: false,
  },
  thoracic_circumference: {
    label: "Perímetro torácico",
    displayUnit: "cm",
    ucumUnit: "cm",
    min: 15,
    max: 180,
    paired: false,
  },
  anterior_fontanelle: {
    label: "Fontanela anterior",
    displayUnit: "cm",
    ucumUnit: "cm",
    min: 0,
    max: 10,
    paired: false,
  },
};

export const MEASUREMENT_WINDOW_LABELS: Record<MeasurementWindow, string> = {
  all: "Todas las fechas",
  30: "Últimos 30 días",
  90: "Últimos 90 días",
};

export const ANTECEDENT_CATEGORY_LABELS: Record<AntecedentCategory, string> = {
  personal: "Personal",
  family: "Familiar",
  perinatal: "Perinatal",
  feeding_nutrition: "Alimentación y nutrición",
  social_biopsychosocial: "Social / biopsicosocial",
  gyneco_obstetric: "Gineco-obstétrico",
  other: "Otro",
};

export const IMMUNIZATION_KIND_LABELS: Record<ImmunizationRecordKind, string> = {
  reported: "Declarada",
  administered_here: "Administrada aquí",
  unknown: "Desconocido",
};

export interface MeasurementDraftInput {
  kind: MeasurementKind;
  valueText?: string;
  systolicText?: string;
  diastolicText?: string;
}

export interface ValidatedMeasurementValues {
  kind: MeasurementKind;
  unit: string;
  value: number | null;
  systolicValue: number | null;
  diastolicValue: number | null;
}

function parseMeasurementNumber(raw: string | undefined): number | null | "invalid" {
  const trimmed = (raw ?? "").trim().replace(",", ".");
  if (!trimmed) return null;
  if (!/^\d+(?:\.\d+)?$/.test(trimmed)) return "invalid";
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : "invalid";
}

export function validateMeasurementDraft(
  input: MeasurementDraftInput,
): { ok: true; values: ValidatedMeasurementValues } | { ok: false; error: string } {
  const def = MEASUREMENT_DEFINITIONS[input.kind];
  if (!def) {
    return { ok: false, error: "Selecciona un tipo de medición válido." };
  }
  if (def.paired) {
    const sys = parseMeasurementNumber(input.systolicText);
    const dia = parseMeasurementNumber(input.diastolicText);
    if (sys === "invalid" || dia === "invalid") {
      return { ok: false, error: "Revisa el valor y la unidad de esta medición." };
    }
    if (sys === null && dia === null) {
      return { ok: false, error: "Escribe al menos uno de los dos valores." };
    }
    if (
      (sys !== null && (sys < def.min || sys > def.max)) ||
      (dia !== null && (dia < def.min || dia > def.max))
    ) {
      return { ok: false, error: "Revisa el valor y la unidad de esta medición." };
    }
    return {
      ok: true,
      values: {
        kind: input.kind,
        unit: def.ucumUnit,
        value: null,
        systolicValue: sys,
        diastolicValue: dia,
      },
    };
  }

  const val = parseMeasurementNumber(input.valueText);
  if (val === "invalid" || val === null || val < def.min || val > def.max) {
    return { ok: false, error: "Revisa el valor y la unidad de esta medición." };
  }
  return {
    ok: true,
    values: {
      kind: input.kind,
      unit: def.ucumUnit,
      value: val,
      systolicValue: null,
      diastolicValue: null,
    },
  };
}

export function formatMeasurementReading(item: {
  kind: MeasurementKind;
  value: number | null;
  systolicValue: number | null;
  diastolicValue: number | null;
}): string {
  if (item.kind !== "blood_pressure") {
    return item.value !== null && item.value !== undefined ? String(item.value) : "";
  }
  if (item.systolicValue !== null && item.diastolicValue !== null) {
    return `${item.systolicValue}/${item.diastolicValue}`;
  }
  if (item.systolicValue !== null) return `Sistólica ${item.systolicValue}`;
  if (item.diastolicValue !== null) return `Diastólica ${item.diastolicValue}`;
  return "";
}

function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.slice(0, 10).split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

export function filterMeasurementsByKindAndWindow(
  rows: EntityView<MeasurementState>[],
  kind: MeasurementKind,
  window: MeasurementWindow,
  todayIso: string,
): { newestFirst: EntityView<MeasurementState>[]; oldestFirst: MeasurementState[] } {
  const fromDay = window === "all" ? "" : shiftIsoDate(todayIso, 1 - Number(window));
  const matching = rows.filter((row) => {
    const state = row.provisional?.state ?? row.accepted?.state ?? null;
    if (!state || state.recordStatus === "entered-in-error") return false;
    if (state.kind !== kind) return false;
    if (formatMeasurementReading(state) === "") return false;
    if (!fromDay) return true;
    const day = state.measuredAt.slice(0, 10);
    return day >= fromDay && day <= todayIso.slice(0, 10);
  });

  const newestFirst = [...matching].sort((a, b) => {
    const sa = a.provisional?.state ?? a.accepted?.state;
    const sb = b.provisional?.state ?? b.accepted?.state;
    return (sb?.measuredAt ?? "").localeCompare(sa?.measuredAt ?? "");
  });

  const oldestFirst = [...newestFirst]
    .reverse()
    .map((row) => row.provisional?.state ?? row.accepted?.state)
    .filter((state): state is MeasurementState => Boolean(state));

  return { newestFirst, oldestFirst };
}

export interface MeasurementPlotPoint {
  x: number;
  y: number;
  value: number;
}

export interface MeasurementPlotSeries {
  key: "value" | "systolic" | "diastolic";
  label: string;
  segments: MeasurementPlotPoint[][];
  points: MeasurementPlotPoint[];
}

export interface MeasurementSeriesPlot {
  ticks: number[];
  tickYs: number[];
  firstIso: string;
  lastIso: string;
  sameDay: boolean;
  series: MeasurementPlotSeries[];
}

export function buildMeasurementSeriesPlot(
  items: MeasurementState[],
  isPressure: boolean,
): MeasurementSeriesPlot | null {
  const dated = items
    .map((item) => ({ item, stamp: Date.parse(item.measuredAt) }))
    .filter((entry) => Number.isFinite(entry.stamp))
    .sort((a, b) => a.stamp - b.stamp);

  if (dated.length < 2) return null;
  const first = dated[0];
  const last = dated[dated.length - 1];
  if (first.stamp === last.stamp) return null;

  const definitions: { key: "value" | "systolic" | "diastolic"; label: string }[] = isPressure
    ? [
        { key: "systolic", label: "Sistólica" },
        { key: "diastolic", label: "Diastólica" },
      ]
    : [{ key: "value", label: "" }];

  const rawSeries = definitions
    .map((def) => ({
      ...def,
      values: dated.map(({ item }) =>
        def.key === "systolic"
          ? item.systolicValue
          : def.key === "diastolic"
            ? item.diastolicValue
            : item.value,
      ),
    }))
    .filter((entry) => entry.values.some((v) => v !== null && v !== undefined));

  const allValues = rawSeries.flatMap((entry) =>
    entry.values.filter((v): v is number => v !== null && v !== undefined && Number.isFinite(v)),
  );
  if (allValues.length === 0) return null;

  const min = Math.min(...allValues);
  const max = Math.max(...allValues);
  const roughStep = Math.max(max - min, Math.abs(max) * 0.04, 0.001) / 3;
  const magnitude = 10 ** Math.floor(Math.log10(roughStep));
  const multiplier = [1, 2, 2.5, 5, 10].find((m) => m * magnitude >= roughStep) ?? 10;
  const step = multiplier * magnitude;
  const low = Math.floor(min / step) * step;
  const high = Math.max(Math.ceil(max / step) * step, low + step);
  const count = Math.max(2, Math.round((high - low) / step) + 1);
  const ticks = Array.from({ length: count }, (_, idx) => Number((high - idx * step).toFixed(4)));

  const xOf = (stamp: number) => 8 + (584 * (stamp - first.stamp)) / (last.stamp - first.stamp);
  const yOf = (value: number) => 8 + (156 * (high - value)) / (high - low);

  const series: MeasurementPlotSeries[] = rawSeries.map((entry) => {
    const segments: MeasurementPlotPoint[][] = [];
    const points: MeasurementPlotPoint[] = [];
    let currentSegment: MeasurementPlotPoint[] = [];

    entry.values.forEach((val, idx) => {
      if (val === null || val === undefined || !Number.isFinite(val)) {
        if (currentSegment.length > 0) {
          segments.push(currentSegment);
          currentSegment = [];
        }
        return;
      }
      const pt: MeasurementPlotPoint = {
        x: xOf(dated[idx].stamp),
        y: yOf(val),
        value: val,
      };
      points.push(pt);
      currentSegment.push(pt);
    });
    if (currentSegment.length > 0) {
      segments.push(currentSegment);
    }

    return {
      key: entry.key,
      label: entry.label,
      segments,
      points,
    };
  });

  return {
    ticks,
    tickYs: ticks.map(yOf),
    firstIso: first.item.measuredAt,
    lastIso: last.item.measuredAt,
    sameDay: first.item.measuredAt.slice(0, 10) === last.item.measuredAt.slice(0, 10),
    series,
  };
}

export function encounterLinkFromRow(
  row: EntityView<EncounterState> | null | undefined,
): EncounterLinkInput | null {
  if (!row) return null;
  const state = row.provisional?.state ?? row.accepted?.state ?? null;
  if (!state) return null;
  return {
    encounterId: state.encounterId,
    operationId: row.accepted ? null : row.provisional?.operationId ?? null,
  };
}

export function eligibleAppointmentsForEncounter(
  rows: AppointmentRow<AppointmentState>[],
  nowMs = Date.now(),
): AppointmentState[] {
  return rows
    .filter((row) => row.accepted !== null)
    .map((row) => row.provisional?.state ?? row.accepted?.state ?? null)
    .filter(
      (state): state is AppointmentState =>
        state !== null &&
        state.status !== "cancelled" &&
        state.status !== "no_show" &&
        Date.parse(state.startsAt) <= nowMs,
    )
    .sort((a, b) => b.startsAt.localeCompare(a.startsAt));
}

export interface CorrectionDiffItem {
  key: string;
  label: string;
  before: string;
  after: string;
}

export function buildCorrectionDiff(
  original: Record<string, string>,
  next: Record<string, string>,
  fieldSpecs: { key: string; label: string; format?: (value: string) => string }[],
): CorrectionDiffItem[] {
  const items: CorrectionDiffItem[] = [];
  for (const spec of fieldSpecs) {
    const beforeRaw = original[spec.key] ?? "";
    const afterRaw = next[spec.key] ?? "";
    if (beforeRaw === afterRaw) continue;
    const fmt = spec.format ?? ((v: string) => v || "Sin registro");
    items.push({
      key: spec.key,
      label: spec.label,
      before: beforeRaw ? fmt(beforeRaw) : "Sin registro",
      after: afterRaw ? fmt(afterRaw) : "Sin registro",
    });
  }
  return items;
}

export function toLocalDateTimeInput(iso: string | null | undefined, zone = "UTC"): string {
  if (!iso) return "";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "";
  const parts = safeFormatToParts(parsed, "en-CA", {
    timeZone: safeTimeZone(zone),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  if (!parts) return "";
  const val = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const hour = String(Number(val("hour")) % 24).padStart(2, "0");
  return `${val("year")}-${val("month")}-${val("day")}T${hour}:${val("minute")}`;
}

export function fromLocalDateTimeInput(localValue: string, zone = "UTC"): string | null {
  const trimmed = localValue.trim();
  const match = /^([1-9]\d{3})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(trimmed);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) {
    return null;
  }
  const check = new Date(Date.UTC(year, month - 1, day, hour, minute));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  const safeZone = safeTimeZone(zone);
  if (safeZone === "UTC") return check.toISOString();

  const targetWall = check.getTime();
  let guess = targetWall;
  for (let i = 0; i < 3; i += 1) {
    const parts = safeFormatToParts(new Date(guess), "en-US", {
      timeZone: safeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    if (!parts) return null;
    const val = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
    const zoneWall = Date.UTC(
      val("year"),
      val("month") - 1,
      val("day"),
      val("hour") % 24,
      val("minute"),
    );
    const diff = targetWall - zoneWall;
    if (diff === 0) break;
    guess += diff;
  }
  return new Date(guess).toISOString();
}

export interface EncounterContentDraft {
  reason?: string | null;
  historyPresentIllness?: string | null;
  findings?: string | null;
  assessment?: string | null;
  indications?: string | null;
  iceIdeas?: string | null;
  iceConcerns?: string | null;
  iceExpectations?: string | null;
  whyNowNote?: string | null;
  socratesSummary?: string | null;
  hasMeasurements?: boolean;
  hasExtraClinicalData?: boolean;
}

/** Verifica que una atención clínica nueva tenga al menos un dato clínico antes de guardarse. */
export function hasEncounterClinicalContent(draft: EncounterContentDraft): boolean {
  if (draft.hasMeasurements || draft.hasExtraClinicalData) return true;
  const fields = [
    draft.reason,
    draft.historyPresentIllness,
    draft.findings,
    draft.assessment,
    draft.indications,
    draft.iceIdeas,
    draft.iceConcerns,
    draft.iceExpectations,
    draft.whyNowNote,
    draft.socratesSummary,
  ];
  return fields.some((val) => typeof val === "string" && val.trim().length > 0);
}

