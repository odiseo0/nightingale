import type {
  EncounterState,
  EntityView,
  GrowthIndicator,
  GrowthPoint,
  ScreeningInstrumentCode,
  ScreeningRiskBand,
  SphereStatus,
} from "../../shared/api/clinical.ts";
import { isValidClinicalDate } from "./record-helpers.ts";
import { isStrictCivilDate } from "../../shared/ui/format.ts";

export interface GrowthIndicatorMeta {
  id: GrowthIndicator;
  tab: string;
  title: string;
  unit: string;
  axis: string;
}

export const GROWTH_INDICATORS: GrowthIndicatorMeta[] = [
  {
    id: "weight_for_age",
    tab: "Peso para edad",
    title: "Peso para la edad",
    unit: "kg",
    axis: "Edad (días)",
  },
  {
    id: "length_height_for_age",
    tab: "Longitud / talla",
    title: "Longitud o talla para la edad",
    unit: "cm",
    axis: "Edad (días)",
  },
  {
    id: "weight_for_length",
    tab: "Peso / longitud",
    title: "Peso para la longitud o talla",
    unit: "kg",
    axis: "Longitud / talla (cm)",
  },
  {
    id: "bmi_for_age",
    tab: "IMC para edad",
    title: "Índice de masa corporal para la edad",
    unit: "kg/m²",
    axis: "Edad (días)",
  },
  {
    id: "head_circumference_for_age",
    tab: "Perímetro cefálico",
    title: "Perímetro cefálico para la edad",
    unit: "cm",
    axis: "Edad (días)",
  },
];

export const PEDIATRIC_MARKER = "[Control pediátrico]";

export interface PediatricVisitDetails {
  companion: string;
  feeding: string;
  development: string;
  vaccineReview: string;
  nextDate: string;
  nextAction: string;
}

export function ageDaysOn(
  birthDate: string | null,
  asOfDate: string,
): number | null {
  if (!isStrictCivilDate(birthDate)) return null;
  const day = asOfDate.slice(0, 10);
  if (!isStrictCivilDate(day) || day < birthDate) return null;
  return Math.floor((Date.parse(day) - Date.parse(birthDate)) / 86_400_000);
}

export function civilAgeYearsOn(
  birthDate: string | null,
  asOfDate: string,
): number | null {
  const b = birthDate?.slice(0, 10) ?? "";
  const d = asOfDate.slice(0, 10);
  if (!isStrictCivilDate(b) || !isStrictCivilDate(d) || d < b) return null;
  const by = Number(b.slice(0, 4));
  const bm = Number(b.slice(5, 7));
  const bd = Number(b.slice(8, 10));
  const ty = Number(d.slice(0, 4));
  const tm = Number(d.slice(5, 7));
  const td = Number(d.slice(8, 10));
  return ty - by - (tm < bm || (tm === bm && td < bd) ? 1 : 0);
}

/** First pediatric visit is eligible while the child is under 1 year old (ageYears === 0). */
export function isInfantEligibleForFirstPediatricVisit(
  birthDate: string | null,
  asOfDate: string,
): boolean {
  return civilAgeYearsOn(birthDate, asOfDate) === 0;
}

export function serializePediatricEncounterFields(
  details: PediatricVisitDetails,
  concern: string,
): {
  reason: string | null;
  historyPresentIllness: string | null;
  findings: string | null;
  assessment: string;
  indications: string | null;
} {
  const companion = details.companion.trim();
  const feeding = details.feeding.trim();
  const development = details.development.trim();
  const vaccineReview = details.vaccineReview.trim();
  const nextDate = details.nextDate.trim();
  const nextAction = details.nextAction.trim();

  const hpiParts: string[] = [];
  if (companion) hpiParts.push(`Acompañante: ${companion}`);
  if (feeding) hpiParts.push(`Alimentación: ${feeding}`);

  const findingsParts: string[] = [];
  if (development) findingsParts.push(`Desarrollo: ${development}`);
  if (vaccineReview) findingsParts.push(`Revisión de vacunas: ${vaccineReview}`);

  const indParts: string[] = [];
  if (nextDate) indParts.push(`Próximo control: ${nextDate}`);
  if (nextAction) indParts.push(`Acuerdo: ${nextAction}`);

  return {
    reason: concern.trim() || "Control pediátrico",
    historyPresentIllness: hpiParts.length > 0 ? hpiParts.join("\n") : null,
    findings: findingsParts.length > 0 ? findingsParts.join("\n") : null,
    assessment: PEDIATRIC_MARKER,
    indications: indParts.length > 0 ? indParts.join("\n") : null,
  };
}

function extractLineValue(text: string | null, prefix: string): string {
  if (!text) return "";
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith(prefix)) {
      return line.slice(prefix.length).trim();
    }
  }
  return "";
}

export function parsePediatricEncounter(
  encounter: EncounterState,
): PediatricVisitDetails | null {
  const isPediatric =
    (encounter.assessment?.includes(PEDIATRIC_MARKER) ?? false) ||
    encounter.reason === "Control pediátrico";
  if (!isPediatric) return null;

  return {
    companion: extractLineValue(encounter.historyPresentIllness, "Acompañante:"),
    feeding: extractLineValue(encounter.historyPresentIllness, "Alimentación:"),
    development: extractLineValue(encounter.findings, "Desarrollo:"),
    vaccineReview: extractLineValue(encounter.findings, "Revisión de vacunas:"),
    nextDate: extractLineValue(encounter.indications, "Próximo control:"),
    nextAction: extractLineValue(encounter.indications, "Acuerdo:"),
  };
}

export function findPediatricEncounters(
  rows: EntityView<EncounterState>[],
): Array<{ row: EntityView<EncounterState>; state: EncounterState; details: PediatricVisitDetails }> {
  const list: Array<{
    row: EntityView<EncounterState>;
    state: EncounterState;
    details: PediatricVisitDetails;
  }> = [];
  for (const row of rows) {
    const state = row.provisional?.state ?? row.accepted?.state ?? null;
    if (!state || state.recordStatus === "entered-in-error") continue;
    const details = parsePediatricEncounter(state);
    if (details) list.push({ row, state, details });
  }
  list.sort((a, b) => b.state.occurredAt.localeCompare(a.state.occurredAt));
  return list;
}

export function validatePediatricVisitDraft(input: {
  occurredAt: string;
  birthDate: string | null;
  isFirstVisit: boolean;
  details: PediatricVisitDetails;
  weightKg: string;
  vaccineName: string;
  vaccineDate: string;
  canWriteMeasurements: boolean;
  canWriteImmunizations: boolean;
}): { ok: true } | { ok: false; field: string; message: string } {
  const occDay = input.occurredAt.slice(0, 10);
  if (!isStrictCivilDate(occDay)) {
    return {
      ok: false,
      field: "occurredAt",
      message: "Indique una fecha válida para el control.",
    };
  }
  if (input.isFirstVisit) {
    const years = civilAgeYearsOn(input.birthDate, occDay);
    if (years === null || years < 0 || years >= 18) {
      return {
        ok: false,
        field: "occurredAt",
        message:
          "El primer control pediátrico requiere fecha de nacimiento registrada y edad pediátrica (menor de 18 años) en la fecha del control.",
      };
    }
  }

  const nextDate = input.details.nextDate.trim();
  if (nextDate && (!isStrictCivilDate(nextDate) || nextDate < occDay)) {
    return {
      ok: false,
      field: "nextDate",
      message: "Indique una fecha de próximo control igual o posterior a este control.",
    };
  }

  if (input.canWriteMeasurements && input.weightKg.trim()) {
    const w = input.weightKg.trim().replace(",", ".");
    if (!/^\d+(?:\.\d+)?$/.test(w) || Number(w) <= 0 || Number(w) > 250) {
      return {
        ok: false,
        field: "weightKg",
        message: "Indique un peso válido en kilogramos (ej. 4.25).",
      };
    }
  }

  if (
    input.canWriteImmunizations &&
    (input.vaccineName.trim() || input.vaccineDate.trim())
  ) {
    if (!input.vaccineName.trim()) {
      return {
        ok: false,
        field: "vaccineName",
        message: "Indique el nombre de la vacuna declarada.",
      };
    }
    const vDate = input.vaccineDate.trim();
    if (!isValidClinicalDate(vDate)) {
      return {
        ok: false,
        field: "vaccineDate",
        message: "Indique una fecha válida para la dosis.",
      };
    }
    if (input.birthDate && vDate < input.birthDate) {
      return {
        ok: false,
        field: "vaccineDate",
        message: "La fecha de la vacuna no puede ser anterior al nacimiento.",
      };
    }
    if (vDate > occDay) {
      return {
        ok: false,
        field: "vaccineDate",
        message: "La fecha de la vacuna no puede ser posterior al control.",
      };
    }
  }

  return { ok: true };
}

export interface GrowthPlotPoint {
  point: GrowthPoint;
  cx: number;
  cy: number;
  xPct: number;
  yPct: number;
}

export interface GrowthChartGeometry {
  minAge: number;
  maxAge: number;
  minVal: number;
  maxVal: number;
  plotted: GrowthPlotPoint[];
  polyline: string;
}

/**
 * Pure SVG coordinate mapping directly from API-returned points.
 * Never fabricates percentiles, WHO curves, or missing values.
 */
export function buildGrowthChartGeometry(
  points: GrowthPoint[],
  width = 720,
  height = 240,
): GrowthChartGeometry | null {
  const numeric = points
    .map((point) => {
      const valRaw =
        point.value === null || point.value === undefined || String(point.value).trim() === ""
          ? Number.NaN
          : Number(point.value);
      const xParsed =
        point.xValue === null || point.xValue === undefined || String(point.xValue).trim() === ""
          ? Number.NaN
          : Number(point.xValue);
      const xNum = Number.isFinite(xParsed)
        ? xParsed
        : (point.correctedAgeDays ?? point.ageDays);
      return { point, num: valRaw, xNum };
    })
    .filter(
      (entry) =>
        Number.isFinite(entry.num) &&
        entry.xNum !== null &&
        entry.xNum !== undefined &&
        Number.isFinite(entry.xNum),
    )
    .sort((a, b) => a.xNum - b.xNum);
  if (numeric.length === 0) return null;

  const ages = numeric.map((e) => e.xNum);
  const vals = numeric.map((e) => e.num);

  let minAge = Math.min(...ages);
  let maxAge = Math.max(...ages);
  if (minAge === maxAge) {
    minAge = Math.max(0, minAge - 1);
    maxAge = maxAge + 1;
  }

  let minVal = Math.min(...vals);
  let maxVal = Math.max(...vals);
  if (minVal === maxVal) {
    minVal = Math.max(0, minVal - 1);
    maxVal = maxVal + 1;
  } else {
    const pad = (maxVal - minVal) * 0.12;
    minVal = Math.max(0, minVal - pad);
    maxVal = maxVal + pad;
  }

  const left = 52;
  const right = width - 24;
  const top = 16;
  const bottom = height - 32;

  const plotted = numeric.map(({ point, num, xNum }) => {
    const cx =
      left + ((xNum - minAge) / (maxAge - minAge)) * (right - left);
    const cy = bottom - ((num - minVal) / (maxVal - minVal)) * (bottom - top);
    return {
      point,
      cx,
      cy,
      xPct: (cx / width) * 100,
      yPct: (cy / height) * 100,
    };
  });

  const polyline = plotted
    .map((p) => `${p.cx.toFixed(1)},${p.cy.toFixed(1)}`)
    .join(" ");

  return { minAge, maxAge, minVal, maxVal, plotted, polyline };
}

export const SPHERE_STATUS_LABELS: Record<SphereStatus, string> = {
  expected: "Acorde a la edad",
  monitor: "En observación",
  concern: "Signo de alerta",
  not_evaluated: "No evaluado",
};

export interface ScreeningInstrumentMeta {
  code: ScreeningInstrumentCode;
  label: string;
  maxScore: number | null;
  recommendedAge: string;
  note: string;
}

export const SCREENING_INSTRUMENTS: ScreeningInstrumentMeta[] = [
  {
    code: "mchat_rf",
    label: "M-CHAT-R/F (Autismo)",
    maxScore: 20,
    recommendedAge: "18 y 24 meses",
    note: "Puntaje 0–20 (0–2 bajo, 3–7 seguimiento, >=8 alto riesgo).",
  },
  {
    code: "asq3",
    label: "ASQ-3 (Desarrollo)",
    maxScore: null,
    recommendedAge: "2–60 meses",
    note: "Cuestionario por edades y 5 dominios del desarrollo.",
  },
  {
    code: "phq9a",
    label: "PHQ-9A (Salud mental adolescente)",
    maxScore: 27,
    recommendedAge: "12–18 años",
    note: "Puntaje 0–27 para tamizaje de síntomas depresivos en adolescentes.",
  },
  {
    code: "epds",
    label: "EPDS (Depresión posparto cuidador)",
    maxScore: 30,
    recommendedAge: "Controles 1–6 meses",
    note: "Puntaje 0–30 orientativo para bienestar materno/cuidador.",
  },
  {
    code: "newborn_metabolic",
    label: "Tamizaje metabólico neonatal",
    maxScore: null,
    recommendedAge: "Recién nacido (48 h–7 d)",
    note: "Pesquisa neonatal endocrino-metabólica.",
  },
  {
    code: "newborn_hearing",
    label: "Tamizaje auditivo neonatal",
    maxScore: null,
    recommendedAge: "Recién nacido (< 1 mes)",
    note: "Emisiones otoacústicas o potenciales evocados.",
  },
  {
    code: "newborn_pulse_ox",
    label: "Oximetría de pulso neonatal",
    maxScore: null,
    recommendedAge: "Recién nacido (24–48 h)",
    note: "Tamizaje de cardiopatías congénitas críticas.",
  },
  {
    code: "red_reflex",
    label: "Reflejo rojo ocular (Bruckner)",
    maxScore: null,
    recommendedAge: "Recién nacido y lactante",
    note: "Descarte precoz de leucocoria u opacidad de medios.",
  },
  {
    code: "visual_acuity",
    label: "Agudeza visual",
    maxScore: null,
    recommendedAge: ">= 3 años",
    note: "Tamizaje visual periódico en preescolar y escolar.",
  },
  {
    code: "audiometry",
    label: "Audiometría / tamizaje auditivo",
    maxScore: null,
    recommendedAge: ">= 4 años",
    note: "Control auditivo escolar o ante retraso del lenguaje.",
  },
  {
    code: "hemoglobin_12m",
    label: "Hemoglobina / tamizaje de anemia",
    maxScore: null,
    recommendedAge: "9–12 meses",
    note: "Pesquisa de anemia ferropénica en el primer año.",
  },
];

export const SCREENING_RISK_BAND_LABELS: Record<ScreeningRiskBand, string> = {
  low: "Riesgo bajo",
  medium: "Riesgo medio / seguimiento",
  high: "Riesgo alto",
  pass: "Pasa / adecuado",
  refer: "Referir / ampliar estudio",
  not_applicable: "No aplica",
};

export interface WellChildStageInfo {
  stageLabel: string;
  focus: string;
  recommendedScreenings: string;
}

export function wellChildAgeStage(ageDays: number | null): WellChildStageInfo {
  if (ageDays === null || !Number.isFinite(ageDays) || ageDays < 0) {
    return {
      stageLabel: "Edad sin registrar",
      focus: "Registra la fecha de nacimiento para orientar hitos y tamizajes por edad.",
      recommendedScreenings: "Sin sugerencias automáticas por edad.",
    };
  }
  if (ageDays <= 28) {
    return {
      stageLabel: "Recién nacido (0–28 días)",
      focus: "Vínculo, lactancia, pérdida/recuperación ponderal, reflejo rojo y signos de alarma.",
      recommendedScreenings: "Tamizaje metabólico, auditivo, oximetría neonatal y reflejo rojo.",
    };
  }
  if (ageDays <= 364) {
    return {
      stageLabel: "Lactante menor (1–11 meses)",
      focus: "Sostén cefálico, sedestación, sonrisa social, balbuceo y esquema inicial de vacunas.",
      recommendedScreenings: "ASQ-3, EPDS (cuidador) y hemoglobina hacia los 9–12 meses.",
    };
  }
  if (ageDays <= 730) {
    return {
      stageLabel: "Lactante mayor (12–24 meses)",
      focus: "Marcha independiente, primeras palabras, señalamiento y refuerzos de 12–18 meses.",
      recommendedScreenings: "M-CHAT-R/F a los 18 y 24 meses + ASQ-3.",
    };
  }
  if (ageDays <= 1825) {
    return {
      stageLabel: "Preescolar (2–5 años)",
      focus: "Lenguaje en frases, motricidad fina, control de esfínteres y presión arterial desde los 3 años.",
      recommendedScreenings: "ASQ-3, agudeza visual (>=3 a) y audiometría (>=4 a).",
    };
  }
  if (ageDays <= 4379) {
    return {
      stageLabel: "Escolar (6–11 años)",
      focus: "Rendimiento escolar, socialización, hábitos de sueño/alimentación y PA AAP 2017.",
      recommendedScreenings: "Agudeza visual, audición y seguimiento vacunal (VPH / Tdap).",
    };
  }
  return {
    stageLabel: "Adolescente (12–18 años)",
    focus: "Autonomía, salud emocional, desarrollo puberal y prevención de riesgos.",
    recommendedScreenings: "PHQ-9A, agudeza visual y refuerzos adolescentes.",
  };
}

export function validatePediatricDevelopmentDraft(input: {
  ageMonthsText: string;
  regressionDetected: boolean;
  regressionNotes: string;
}): { ok: true; ageMonths: number } | { ok: false; error: string } {
  const clean = input.ageMonthsText.trim();
  if (!/^\d+$/.test(clean)) {
    return { ok: false, error: "Indica la edad en meses como número entero." };
  }
  const ageMonths = Number(clean);
  if (!Number.isInteger(ageMonths) || ageMonths < 0 || ageMonths > 240) {
    return { ok: false, error: "La edad en meses debe estar entre 0 y 240." };
  }
  if (input.regressionDetected && input.regressionNotes.trim().length > 1000) {
    return { ok: false, error: "Las notas de regresión no pueden superar 1000 caracteres." };
  }
  return { ok: true, ageMonths };
}

export function validatePediatricScreeningDraft(input: {
  instrumentCode: ScreeningInstrumentCode;
  rawScoreText: string;
}): { ok: true; rawScore: string | null } | { ok: false; error: string } {
  const clean = input.rawScoreText.trim();
  if (!clean) {
    return { ok: true, rawScore: null };
  }
  const normalized = clean.replace(",", ".");
  if (!/^\d+(?:\.\d+)?$/.test(normalized)) {
    return { ok: false, error: "El puntaje debe ser un número mayor o igual a 0." };
  }
  const num = Number(normalized);
  if (!Number.isFinite(num) || num < 0) {
    return { ok: false, error: "El puntaje debe ser un número mayor o igual a 0." };
  }
  const meta = SCREENING_INSTRUMENTS.find((i) => i.code === input.instrumentCode);
  if (meta?.maxScore !== null && meta?.maxScore !== undefined && num > meta.maxScore) {
    return {
      ok: false,
      error: `El puntaje de ${meta.label} no puede exceder ${meta.maxScore}.`,
    };
  }
  return { ok: true, rawScore: normalized };
}
