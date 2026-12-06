import type {
  EncounterState,
  EntityView,
  GrowthIndicator,
  GrowthPoint,
} from "../../shared/api/clinical.ts";
import { isValidClinicalDate } from "./record-helpers.ts";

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
    axis: "Edad (meses)",
  },
  {
    id: "length_height_for_age",
    tab: "Longitud / talla",
    title: "Longitud o talla para la edad",
    unit: "cm",
    axis: "Edad (meses)",
  },
  {
    id: "weight_for_length",
    tab: "Peso / longitud",
    title: "Peso para la longitud",
    unit: "kg",
    axis: "Edad (meses)",
  },
  {
    id: "bmi_for_age",
    tab: "IMC para edad",
    title: "Índice de masa corporal para la edad",
    unit: "kg/m²",
    axis: "Edad (meses)",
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
  if (!birthDate || !/^\d{4}-\d{2}-\d{2}$/.test(birthDate)) return null;
  const day = asOfDate.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day < birthDate) return null;
  return Math.floor((Date.parse(day) - Date.parse(birthDate)) / 86_400_000);
}

/** First pediatric visit is eligible while the child is under 1 year old (ageYears === 0). */
export function isInfantEligibleForFirstPediatricVisit(
  birthDate: string | null,
  asOfDate: string,
): boolean {
  const days = ageDaysOn(birthDate, asOfDate);
  return days !== null && days < 366;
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
  if (!isValidClinicalDate(occDay)) {
    return {
      ok: false,
      field: "occurredAt",
      message: "Indique una fecha válida para el control.",
    };
  }
  if (
    input.isFirstVisit &&
    !isInfantEligibleForFirstPediatricVisit(input.birthDate, occDay)
  ) {
    return {
      ok: false,
      field: "occurredAt",
      message:
        "El primer control pediátrico requiere fecha de nacimiento registrada y edad menor a 1 año en la fecha del control.",
    };
  }

  const nextDate = input.details.nextDate.trim();
  if (nextDate && (!/^\d{4}-\d{2}-\d{2}$/.test(nextDate) || nextDate < occDay)) {
    return {
      ok: false,
      field: "nextDate",
      message: "Indique una fecha de próximo control igual o posterior a este control.",
    };
  }

  if (input.canWriteMeasurements && input.weightKg.trim()) {
    const w = input.weightKg.trim();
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
    .map((point) => ({ point, num: Number(point.value) }))
    .filter((entry) => Number.isFinite(entry.num));
  if (numeric.length === 0) return null;

  const ages = numeric.map((e) => e.point.ageMonths);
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

  const plotted = numeric.map(({ point, num }) => {
    const cx =
      left + ((point.ageMonths - minAge) / (maxAge - minAge)) * (right - left);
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
