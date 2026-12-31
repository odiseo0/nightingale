import type {
  AgeGuidanceBand,
  EncounterKind,
  EncounterState,
  EntityView,
  EruptionStage,
  GrowthIndicator,
  GrowthPoint,
  GrowthReferenceBandPoint,
  GrowthResponse,
  ImmunizationScheduleEvaluationResponse,
  MeasurementState,
  PediatricVitalsResponse,
  ScreeningInstrumentCode,
  ScreeningRiskBand,
  SphereStatus,
} from "../../shared/api/clinical.ts";
import { isValidClinicalDate } from "./record-helpers.ts";
import { isStrictCivilDate } from "../../shared/ui/format.ts";
import {
  PEDIATRIC_AGE_STAGE_LABELS,
  pediatricAgeStageOf,
  type PediatricAgeStage,
} from "../patients/directory-helpers.ts";

export type { PediatricAgeStage };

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

export interface PediatricVisitProfile {
  stage: PediatricAgeStage;
  stageShortLabel: string | null;
  years: number | null;
  days: number | null;
  defaultHeightMode: "length" | "height";
  showHeadCircumferencePrimary: boolean;
  showBloodPressurePrimary: boolean;
  showEarlyChildhoodPrimary: boolean;
  showConfidentialPrimary: boolean;
  feedingPlaceholder: string;
  developmentPlaceholder: string;
}

/** Perfil adaptativo para la consulta pediátrica según la etapa etaria conocida del paciente. */
export function resolvePediatricVisitProfile(
  birthDate: string | null | undefined,
  asOfDate: string,
): PediatricVisitProfile {
  const stage = pediatricAgeStageOf(birthDate, asOfDate);
  const years = civilAgeYearsOn(birthDate ?? null, asOfDate);
  const days = ageDaysOn(birthDate ?? null, asOfDate);
  const stageShortLabel =
    stage === "unknown"
      ? null
      : PEDIATRIC_AGE_STAGE_LABELS[stage].replace(/\s*\([^)]*\)\s*$/, "");

  const defaultHeightMode: "length" | "height" =
    days !== null && days < 730 ? "length" : "height";

  const showHeadCircumferencePrimary =
    stage === "unknown" ||
    stage === "neonate" ||
    stage === "infant" ||
    stage === "toddler" ||
    (years !== null && years < 3);

  const showBloodPressurePrimary =
    stage === "unknown" ||
    stage === "school" ||
    stage === "adolescent" ||
    stage === "adult" ||
    (years !== null && years >= 3);

  const showEarlyChildhoodPrimary =
    stage === "unknown" ||
    stage === "neonate" ||
    stage === "infant" ||
    stage === "toddler" ||
    stage === "preschool";

  const showConfidentialPrimary =
    stage === "unknown" ||
    stage === "adolescent" ||
    stage === "adult" ||
    (years !== null && years >= 10);

  const feedingPlaceholder =
    stage === "neonate" || stage === "infant"
      ? "Ej. Lactancia materna exclusiva, fórmula, inicio de ablactación"
      : stage === "toddler" || stage === "preschool"
        ? "Ej. Dieta familiar, lácteos, apetito y hábitos"
        : "Ej. Hábitos alimentarios e hidratación";

  const developmentPlaceholder =
    stage === "neonate" || stage === "infant"
      ? "Ej. Sostén cefálico, sonrisa social, sedestación"
      : stage === "toddler" || stage === "preschool"
        ? "Ej. Marcha, lenguaje, control de esfínteres"
        : "Ej. Rendimiento escolar, sueño, actividad física";

  return {
    stage,
    stageShortLabel,
    years,
    days,
    defaultHeightMode,
    showHeadCircumferencePrimary,
    showBloodPressurePrimary,
    showEarlyChildhoodPrimary,
    showConfidentialPrimary,
    feedingPlaceholder,
    developmentPlaceholder,
  };
}

export interface PediatricBatchMeasurementsDraft {
  weightKg: string;
  heightOrLengthCm: string;
  heightMode: "length" | "height";
  headCircumferenceCm: string;
  temperatureC: string;
  heartRateBpm: string;
  respiratoryRateRpm: string;
  systolicMmhg: string;
  diastolicMmhg: string;
}

export interface ValidatedBatchMeasurement {
  stepKey: string;
  kind:
    | "weight"
    | "length"
    | "height"
    | "head_circumference"
    | "temperature"
    | "heart_rate"
    | "respiratory_rate"
    | "blood_pressure";
  unit: string;
  value: number | null;
  systolicValue: number | null;
  diastolicValue: number | null;
}

function parsePositiveDecimal(raw: string): number | null {
  const clean = raw.trim().replace(",", ".");
  if (!clean) return null;
  if (!/^\d+(?:\.\d+)?$/.test(clean)) return Number.NaN;
  const num = Number(clean);
  return Number.isFinite(num) ? num : Number.NaN;
}

/**
 * Computes a safe Day-0 timestamp on `birthDate` that never falls in the future
 * (e.g., for newborns registered in UTC-4 before 08:00 AM local time).
 */
export function safeDay0MeasuredAtIso(
  birthDate: string,
  nowIso: string = new Date().toISOString(),
): string {
  const candidate = `${birthDate.slice(0, 10)}T12:00:00.000Z`;
  const candMs = Date.parse(candidate);
  const nowMs = Date.parse(nowIso);
  if (!Number.isFinite(candMs)) return nowIso;
  if (Number.isFinite(nowMs) && candMs > nowMs) {
    return nowIso;
  }
  return candidate;
}

/**
 * Prevents mixing incompatible X-axes in the SVG chart (e.g., INTERGROWTH-21st
 * Preterm PMA days vs. WHO corrected/chronological age days).
 */
export function selectPlotPointsForReference(
  points: GrowthPoint[],
  responseReferenceCode: "who2006" | "who2007" | "intergrowth21_preterm" | null,
  indicator?: GrowthIndicator,
): {
  plotPoints: GrowthPoint[];
  plotReferenceCode: "who2006" | "who2007" | "intergrowth21_preterm" | null;
  mixedReferences: boolean;
} {
  // AUD-06: never mix incompatible xUnit values (e.g. days) onto weight_for_length cm axis,
  // and exclude out-of-range limit points without a referenceCode from plotted curves.
  const compatible = points.filter((p) => {
    if (indicator === "weight_for_length" && p.xUnit !== "cm") return false;
    if (p.zScore === null && !p.referenceCode) return false;
    return true;
  });
  if (responseReferenceCode !== null) {
    return {
      plotPoints: compatible.filter(
        (p) => !p.referenceCode || p.referenceCode === responseReferenceCode,
      ),
      plotReferenceCode: responseReferenceCode,
      mixedReferences: false,
    };
  }
  const refs = new Set(
    compatible
      .map((p) => p.referenceCode)
      .filter(
        (r): r is "who2006" | "who2007" | "intergrowth21_preterm" =>
          r === "who2006" || r === "who2007" || r === "intergrowth21_preterm",
      ),
  );
  if (refs.size <= 1) {
    const only = refs.size === 1 ? [...refs][0] : null;
    return { plotPoints: compatible, plotReferenceCode: only, mixedReferences: false };
  }
  const hasPreterm = refs.has("intergrowth21_preterm");
  if (!hasPreterm) {
    // WHO 2006 and WHO 2007 share the exact same age-days X axis.
    return { plotPoints: compatible, plotReferenceCode: null, mixedReferences: false };
  }
  // Pick the latest point's reference so PMA days never collide with corrected age days.
  const latestRef =
    [...compatible]
      .reverse()
      .find(
        (p) =>
          p.referenceCode === "who2006" ||
          p.referenceCode === "who2007" ||
          p.referenceCode === "intergrowth21_preterm",
      )?.referenceCode ?? "who2006";
  return {
    plotPoints: compatible.filter((p) => p.referenceCode === latestRef),
    plotReferenceCode: latestRef,
    mixedReferences: true,
  };
}

export function validatePediatricBatchMeasurements(
  draft: PediatricBatchMeasurementsDraft,
):
  | { ok: true; items: ValidatedBatchMeasurement[] }
  | { ok: false; field: string; message: string } {
  const items: ValidatedBatchMeasurement[] = [];
  const checkSingle = (
    raw: string,
    field: string,
    kind: ValidatedBatchMeasurement["kind"],
    unit: string,
    min: number,
    max: number,
    label: string,
  ): string | null => {
    const val = parsePositiveDecimal(raw);
    if (val === null) return null;
    if (Number.isNaN(val) || val < min || val > max) {
      return `Revisa ${label} (${min}–${max} ${unit}).`;
    }
    items.push({
      stepKey: `m:${kind}`,
      kind,
      unit,
      value: val,
      systolicValue: null,
      diastolicValue: null,
    });
    void field;
    return null;
  };

  const singleChecks: Array<[string, string, ValidatedBatchMeasurement["kind"], string, number, number, string]> = [
    [draft.weightKg, "weightKg", "weight", "kg", 0.01, 1000, "el peso"],
    [
      draft.heightOrLengthCm,
      "heightOrLengthCm",
      draft.heightMode,
      "cm",
      draft.heightMode === "length" ? 20 : 45,
      draft.heightMode === "length" ? 130 : 250,
      draft.heightMode === "length" ? "la longitud" : "la talla",
    ],
    [draft.headCircumferenceCm, "headCircumferenceCm", "head_circumference", "cm", 15, 80, "el perímetro cefálico"],
    [draft.temperatureC, "temperatureC", "temperature", "Cel", 20, 45, "la temperatura"],
    [draft.heartRateBpm, "heartRateBpm", "heart_rate", "/min", 1, 300, "la frecuencia cardíaca"],
    [draft.respiratoryRateRpm, "respiratoryRateRpm", "respiratory_rate", "/min", 4, 120, "la frecuencia respiratoria"],
  ];

  for (const [raw, field, kind, unit, min, max, label] of singleChecks) {
    const err = checkSingle(raw, field, kind, unit, min, max, label);
    if (err) return { ok: false, field, message: err };
  }

  const sys = parsePositiveDecimal(draft.systolicMmhg);
  const dia = parsePositiveDecimal(draft.diastolicMmhg);
  if (sys !== null || dia !== null) {
    if (
      (sys !== null && (Number.isNaN(sys) || sys < 20 || sys > 300)) ||
      (dia !== null && (Number.isNaN(dia) || dia < 20 || dia > 300))
    ) {
      return {
        ok: false,
        field: "bloodPressure",
        message: "Revisa la presión arterial (20–300 mmHg).",
      };
    }
    items.push({
      stepKey: "m:blood_pressure",
      kind: "blood_pressure",
      unit: "mm[Hg]",
      value: null,
      systolicValue: sys,
      diastolicValue: dia,
    });
  }

  return { ok: true, items };
}

/** Builds structured API v1 payload for new pediatric visits (never writes PEDIATRIC_MARKER). */
export function buildPediatricEncounterPayload(input: {
  patientId: string;
  attendingProfessionalId: string;
  occurredAt: string;
  capturedAtLocal: string;
  encounterKind: "well_child" | "morbidity";
  informantContactId: string | null;
  reason: string;
  historyPresentIllness: string;
  findings: string;
  assessment: string;
  indications: string;
  nextDate?: string;
  nextAction?: string;
  feeding?: string;
  development?: string;
  vaccineReview?: string;
  iceIdeas?: string;
  iceConcerns?: string;
  iceExpectations?: string;
  whyNowNote?: string;
  socratesSummary?: string;
  isAdolescentConfidential?: boolean;
}) {
  const hpiParts: string[] = [];
  if (input.historyPresentIllness.trim()) hpiParts.push(input.historyPresentIllness.trim());
  if (input.feeding?.trim()) hpiParts.push(`Alimentación: ${input.feeding.trim()}`);

  const findingsParts: string[] = [];
  if (input.findings.trim()) findingsParts.push(input.findings.trim());
  if (input.development?.trim()) findingsParts.push(`Desarrollo: ${input.development.trim()}`);
  if (input.vaccineReview?.trim()) findingsParts.push(`Revisión de vacunas: ${input.vaccineReview.trim()}`);

  const indParts: string[] = [];
  if (input.indications.trim()) indParts.push(input.indications.trim());
  if (input.nextDate?.trim()) indParts.push(`Próximo control: ${input.nextDate.trim()}`);
  if (input.nextAction?.trim()) indParts.push(`Acuerdo: ${input.nextAction.trim()}`);

  const defaultReason =
    input.encounterKind === "morbidity" ? "Consulta de morbilidad" : "Control de niño sano";

  return {
    patientId: input.patientId,
    appointmentId: null,
    attendingProfessionalId: input.attendingProfessionalId,
    occurredAt: input.occurredAt,
    endedAt: null,
    capturedAtLocal: input.capturedAtLocal,
    reason: input.reason.trim() || defaultReason,
    reasonSourceType: "professional" as const,
    historyPresentIllness: hpiParts.length > 0 ? hpiParts.join("\n") : null,
    findings: findingsParts.length > 0 ? findingsParts.join("\n") : null,
    assessment: input.assessment.trim() || null,
    indications: indParts.length > 0 ? indParts.join("\n") : null,
    encounterKind: input.encounterKind,
    informantContactId: input.informantContactId || null,
    iceIdeas: input.iceIdeas?.trim() || null,
    iceConcerns: input.iceConcerns?.trim() || null,
    iceExpectations: input.iceExpectations?.trim() || null,
    whyNowNote: input.whyNowNote?.trim() || null,
    socratesSummary: input.socratesSummary?.trim() || null,
    ...(input.isAdolescentConfidential ? { isAdolescentConfidential: true } : {}),
  };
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

/** Exact clinical age label (days/months/years) for pediatric safety strip & headers. */
export function formatExactClinicalAge(
  birthDate: string | null | undefined,
  todayIso: string,
): string {
  const days = ageDaysOn(birthDate ?? null, todayIso);
  if (days === null || days < 0) return "Edad sin registrar";
  if (days < 28) return `${days} ${days === 1 ? "día" : "días"}`;
  const years = civilAgeYearsOn(birthDate ?? null, todayIso);
  if (years === null) return "Edad sin registrar";
  const b = (birthDate ?? "").slice(0, 10);
  const t = todayIso.slice(0, 10);
  const totalMonths =
    (Number(t.slice(0, 4)) - Number(b.slice(0, 4))) * 12 +
    (Number(t.slice(5, 7)) - Number(b.slice(5, 7))) -
    (Number(t.slice(8, 10)) < Number(b.slice(8, 10)) ? 1 : 0);
  if (years < 1) {
    if (totalMonths <= 0) return `${days} ${days === 1 ? "día" : "días"}`;
    return `${totalMonths} ${totalMonths === 1 ? "mes" : "meses"}`;
  }
  if (years < 6) {
    const remMonths = totalMonths - years * 12;
    const yearText = `${years} ${years === 1 ? "año" : "años"}`;
    if (remMonths <= 0) return yearText;
    return `${yearText} ${remMonths} ${remMonths === 1 ? "mes" : "meses"}`;
  }
  return `${years} ${years === 1 ? "año" : "años"}`;
}

/**
 * Corrected age badge for preterm infants (parity with D51 / who_lms.rs).
 * Shown ONLY when gestationalAgeWeeks < 37 AND chronological age <= 730 days (<= 24 months).
 */
export function formatCorrectedAgeBadge(
  birthDate: string | null | undefined,
  gestationalAgeWeeks: number | null | undefined,
  todayIso: string,
  gestationalAgeDays: number | null | undefined = 0,
): string | null {
  if (
    gestationalAgeWeeks === null ||
    gestationalAgeWeeks === undefined ||
    !Number.isFinite(gestationalAgeWeeks) ||
    gestationalAgeWeeks >= 37
  ) {
    return null;
  }
  const days = ageDaysOn(birthDate ?? null, todayIso);
  if (days === null || days < 0 || days > 730) return null;
  const gaDays =
    typeof gestationalAgeDays === "number" &&
    Number.isInteger(gestationalAgeDays) &&
    gestationalAgeDays >= 0 &&
    gestationalAgeDays <= 6
      ? gestationalAgeDays
      : 0;
  const totalGaDays = gestationalAgeWeeks * 7 + gaDays;
  const gaLabel =
    gaDays > 0 ? `${gestationalAgeWeeks}+${gaDays} sem` : `${gestationalAgeWeeks} sem`;
  const correctedDays = days - (280 - totalGaDays);
  if (correctedDays < 0) {
    const pmaDays = totalGaDays + days;
    const pmaWeeks = Math.floor(pmaDays / 7);
    const pmaRemDays = pmaDays % 7;
    return `Edad corregida: PMA ${pmaWeeks}+${pmaRemDays} sem (EG ${gaLabel})`;
  }
  const months = Math.floor(correctedDays / 30.4375);
  const remWeeks = Math.floor((correctedDays - months * 30.4375) / 7);
  if (months === 0) {
    const weeks = Math.floor(correctedDays / 7);
    return `Edad corregida: ${weeks} sem (EG ${gaLabel})`;
  }
  if (remWeeks > 0) {
    return `Edad corregida: ${months} m ${remWeeks} sem (EG ${gaLabel})`;
  }
  return `Edad corregida: ${months} m (EG ${gaLabel})`;
}

/** Resolves structured encounterKind with backward-compatible fallback for legacy PEDIATRIC_MARKER rows. */
export function resolveEncounterKind(encounter: EncounterState): EncounterKind {
  if (
    encounter.encounterKind === "well_child" ||
    encounter.encounterKind === "morbidity" ||
    encounter.encounterKind === "general"
  ) {
    return encounter.encounterKind;
  }
  if (
    (encounter.assessment?.includes(PEDIATRIC_MARKER) ?? false) ||
    encounter.reason === "Control pediátrico"
  ) {
    return "well_child";
  }
  return "general";
}

export function parsePediatricEncounter(
  encounter: EncounterState,
): PediatricVisitDetails | null {
  const kind = resolveEncounterKind(encounter);
  const isPediatric = kind === "well_child" || kind === "morbidity";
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
  encounterKind?: "well_child" | "morbidity";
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
  const kind = input.encounterKind ?? "well_child";
  if (kind === "well_child" && input.isFirstVisit) {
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

export type GrowthXAxisMode = "age_days" | "cm" | "pma_days";

export function formatGrowthXAxisValue(x: number, mode: GrowthXAxisMode): string {
  if (!Number.isFinite(x)) return "";
  if (mode === "cm") {
    return `${Number(x.toFixed(1))} cm`;
  }
  if (mode === "pma_days") {
    return `${Math.round(x / 7)} sem`;
  }
  if (x < 60) {
    return `${Math.round(x)} d`;
  }
  if (x < 730) {
    const months = x / 30.4375;
    return `${Number(months.toFixed(x < 365 ? 1 : 0)).toString().replace(/\.0$/, "")} m`;
  }
  const years = x / 365.25;
  return `${Number(years.toFixed(1)).toString().replace(/\.0$/, "")} a`;
}

export function provisionalMeasurementKinds(
  measurements: readonly EntityView<MeasurementState>[] = [],
): Set<MeasurementState["kind"]> {
  const kinds = new Set<MeasurementState["kind"]>();
  for (const row of measurements) {
    if (!row.provisional) continue;
    const kind = row.provisional.state.kind ?? row.accepted?.state.kind;
    if (kind) kinds.add(kind);
  }
  return kinds;
}

export function hasProvisionalGrowthMeasurements(
  indicator: GrowthIndicator,
  measurements: readonly EntityView<MeasurementState>[] = [],
): boolean {
  const kinds = provisionalMeasurementKinds(measurements);
  if (kinds.size === 0) return false;
  switch (indicator) {
    case "weight_for_age":
      return kinds.has("weight");
    case "length_height_for_age":
      return kinds.has("length") || kinds.has("height");
    case "weight_for_length":
    case "bmi_for_age":
      return kinds.has("weight") || kinds.has("length") || kinds.has("height");
    case "head_circumference_for_age":
      return kinds.has("head_circumference");
  }
}

export function mergeRemotePediatricVitals(
  local: PediatricVitalsResponse | null,
  remote: PediatricVitalsResponse,
  provisionalKinds?: ReadonlySet<MeasurementState["kind"]>,
  hasProvisionalProfile = false,
): PediatricVitalsResponse {
  if (
    !local ||
    (!hasProvisionalProfile && (!provisionalKinds || provisionalKinds.size === 0))
  ) {
    return remote;
  }
  const keepHr = Boolean(provisionalKinds?.has("heart_rate"));
  const keepRr = Boolean(provisionalKinds?.has("respiratory_rate"));
  const keepBp =
    hasProvisionalProfile ||
    Boolean(
      provisionalKinds?.has("blood_pressure") ||
        provisionalKinds?.has("height") ||
        provisionalKinds?.has("length"),
    );
  if (!keepHr && !keepRr && !keepBp) {
    return remote;
  }
  return {
    ...remote,
    heartRate: keepHr ? local.heartRate : remote.heartRate,
    respiratoryRate: keepRr ? local.respiratoryRate : remote.respiratoryRate,
    bloodPressure: keepBp ? local.bloodPressure : remote.bloodPressure,
  };
}

export function shouldAcceptRemoteGrowth(
  local: GrowthResponse | null,
  remote: GrowthResponse,
  hasProvisionalMeasurements = false,
): boolean {
  // AUD-39: accept authoritative remote responses even when count decreases (entered-in-error).
  if (!remote) return false;
  if (!local) return true;
  if (hasProvisionalMeasurements) return false;
  if (
    remote.points.length === 0 &&
    (remote.referenceBands?.length ?? 0) === 0 &&
    (local.referenceBands?.length ?? 0) > 0 &&
    local.points.length === 0
  ) {
    return false;
  }
  return true;
}

export function shouldAcceptRemoteImmunizationSchedule(
  local: ImmunizationScheduleEvaluationResponse | null,
  remote: ImmunizationScheduleEvaluationResponse,
  hasProvisionalImmunizations = false,
): boolean {
  // AUD-39: accept authoritative remote responses even when valid dose counts decrease (entered-in-error).
  if (!local) return true;
  if (hasProvisionalImmunizations) return false;
  return remote.series.length > 0 || local.series.length === 0;
}

export function shouldAcceptRemotePediatricVitals(
  _local: PediatricVitalsResponse | null,
  _remote: PediatricVitalsResponse,
): boolean {
  // AUD-39: accept authoritative remote vitals even when invalidated records reduce count.
  return true;
}

export function dedupeGrowthAxisTicks(
  ticks: { value: number; x: number }[],
  mode: GrowthXAxisMode,
): { value: number; x: number; label: string }[] {
  const out: { value: number; x: number; label: string }[] = [];
  for (const tick of ticks) {
    const label = formatGrowthXAxisValue(tick.value, mode);
    if (out.length === 0 || out[out.length - 1].label !== label) {
      out.push({ value: tick.value, x: tick.x, label });
    }
  }
  return out;
}

export interface GrowthBandPolyline {
  key: "p3" | "p15" | "p50" | "p85" | "p97";
  label: string;
  points: string;
  endX: number;
  endY: number;
  labelY: number;
}

export interface GrowthAxisTick {
  value: number;
  pos: number;
}

export interface GrowthChartGeometry {
  minAge: number;
  maxAge: number;
  minVal: number;
  maxVal: number;
  plotted: GrowthPlotPoint[];
  polyline: string;
  bandLines: GrowthBandPolyline[];
  viewBoxWidth: number;
  viewBoxHeight: number;
  plotLeft: number;
  plotRight: number;
  plotTop: number;
  plotBottom: number;
  yTicks: { value: number; y: number }[];
  xTicks: { value: number; x: number }[];
  corridors: { outerPolygon: string; innerPolygon: string } | null;
}

const BAND_KEYS: Array<{ key: GrowthBandPolyline["key"]; label: string }> = [
  { key: "p97", label: "P97" },
  { key: "p85", label: "P85" },
  { key: "p50", label: "P50" },
  { key: "p15", label: "P15" },
  { key: "p3", label: "P3" },
];

/**
 * Pure SVG coordinate mapping directly from API/local-verified points and
 * sampled percentile reference bands. Never fabricates percentiles or curves.
 */
export function buildGrowthChartGeometry(
  points: GrowthPoint[],
  width = 760,
  height = 320,
  referenceBands: GrowthReferenceBandPoint[] = [],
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

  const parsedBands = referenceBands
    .map((band) => ({
      x: Number(band.xValue),
      p3: Number(band.p3),
      p15: Number(band.p15),
      p50: Number(band.p50),
      p85: Number(band.p85),
      p97: Number(band.p97),
    }))
    .filter(
      (b) =>
        Number.isFinite(b.x) &&
        Number.isFinite(b.p3) &&
        Number.isFinite(b.p15) &&
        Number.isFinite(b.p50) &&
        Number.isFinite(b.p85) &&
        Number.isFinite(b.p97),
    )
    .sort((a, b) => a.x - b.x);

  if (numeric.length === 0 && parsedBands.length === 0) return null;

  const ages = [
    ...numeric.map((e) => e.xNum),
    ...parsedBands.map((b) => b.x),
  ];
  const vals = [
    ...numeric.map((e) => e.num),
    ...parsedBands.flatMap((b) => [b.p3, b.p97]),
  ];

  let minAge = Math.min(...ages);
  let maxAge = Math.max(...ages);
  if (minAge === maxAge) {
    // AUD-16: avoid inverting domain when single point has negative corrected age (e.g. -14 d).
    minAge = minAge - 1;
    maxAge = maxAge + 1;
  }

  let minVal = Math.min(...vals);
  let maxVal = Math.max(...vals);
  if (minVal === maxVal) {
    minVal = Math.max(0, minVal - 1);
    maxVal = maxVal + 1;
  } else {
    const pad = (maxVal - minVal) * 0.08;
    minVal = Math.max(0, minVal - pad);
    maxVal = maxVal + pad;
  }

  const plotLeft = 56;
  const plotRight = width - 48;
  const plotTop = 20;
  const plotBottom = height - 40;
  const toX = (x: number) =>
    plotLeft + ((x - minAge) / (maxAge - minAge)) * (plotRight - plotLeft);
  const toY = (v: number) =>
    plotBottom - ((v - minVal) / (maxVal - minVal)) * (plotBottom - plotTop);

  const plotted = numeric.map(({ point, num, xNum }) => {
    const cx = toX(xNum);
    const cy = toY(num);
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

  const bandLines: GrowthBandPolyline[] =
    parsedBands.length > 1
      ? (() => {
          const last = parsedBands[parsedBands.length - 1];
          const minGap = 13;
          const minY = plotTop + 10;
          const maxY = plotBottom - 2;
          const raw = BAND_KEYS.map(({ key, label }) => ({
            key,
            label,
            points: parsedBands
              .map((b) => `${toX(b.x).toFixed(1)},${toY(b[key]).toFixed(1)}`)
              .join(" "),
            endX: toX(last.x),
            endY: toY(last[key]),
          }));
          const labelYs = raw.map((item) => Math.max(minY, Math.min(maxY, item.endY)));
          for (let i = 1; i < labelYs.length; i += 1) {
            labelYs[i] = Math.max(labelYs[i], labelYs[i - 1] + minGap);
          }
          if (labelYs[labelYs.length - 1] > maxY) {
            labelYs[labelYs.length - 1] = maxY;
            for (let i = labelYs.length - 2; i >= 0; i -= 1) {
              labelYs[i] = Math.max(minY, Math.min(labelYs[i], labelYs[i + 1] - minGap));
            }
          }
          return raw.map((item, i) => ({ ...item, labelY: labelYs[i] }));
        })()
      : [];

  const corridors =
    parsedBands.length > 1
      ? {
          outerPolygon: [
            ...parsedBands.map((b) => `${toX(b.x).toFixed(1)},${toY(b.p97).toFixed(1)}`),
            ...[...parsedBands].reverse().map((b) => `${toX(b.x).toFixed(1)},${toY(b.p3).toFixed(1)}`),
          ].join(" "),
          innerPolygon: [
            ...parsedBands.map((b) => `${toX(b.x).toFixed(1)},${toY(b.p85).toFixed(1)}`),
            ...[...parsedBands].reverse().map((b) => `${toX(b.x).toFixed(1)},${toY(b.p15).toFixed(1)}`),
          ].join(" "),
        }
      : null;

  const yTickCount = 4;
  const yTicks = Array.from({ length: yTickCount + 1 }, (_, i) => {
    const value = minVal + ((maxVal - minVal) * i) / yTickCount;
    return { value: Number(value.toFixed(1)), y: toY(value) };
  });

  const xTickCount = 4;
  const xTicks = Array.from({ length: xTickCount + 1 }, (_, i) => {
    const value = minAge + ((maxAge - minAge) * i) / xTickCount;
    return { value, x: toX(value) };
  });

  return {
    minAge,
    maxAge,
    minVal,
    maxVal,
    plotted,
    polyline,
    bandLines,
    viewBoxWidth: width,
    viewBoxHeight: height,
    plotLeft,
    plotRight,
    plotTop,
    plotBottom,
    yTicks,
    xTicks,
    corridors,
  };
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
    code: "denver_ii",
    label: "Denver II (Tamizaje del desarrollo)",
    maxScore: null,
    recommendedAge: "0–6 años",
    note: "Evaluación estructurada de 4 áreas del desarrollo.",
  },
  {
    code: "peds",
    label: "PEDS (Evaluación de inquietudes parentales)",
    maxScore: null,
    recommendedAge: "0–8 años",
    note: "Tamizaje estructurado basado en preocupaciones de cuidadores.",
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
  {
    code: "rop_screening",
    label: "Tamizaje de retinopatía del prematuro (ROP)",
    maxScore: null,
    recommendedAge: "Recién nacido prematuro (<34 sem / <1500 g)",
    note: "Evaluación oftalmológica neonatal según criterio y edad postmenstrual.",
  },
];

/** Etiquetas históricas para registros previos que no deben crearse desde Tamizajes (D52). */
export const LEGACY_SCREENING_INSTRUMENT_LABELS: Record<string, string> = {
  headsss: "Evaluación psicosocial HEADSSS (histórico)",
};

export function screeningInstrumentLabel(code: string): string {
  return (
    SCREENING_INSTRUMENTS.find((item) => item.code === code)?.label ??
    LEGACY_SCREENING_INSTRUMENT_LABELS[code] ??
    code
  );
}

/** Banda orientativa según puntaje bruto para instrumentos estandarizados; nunca auto-selecciona (R17). */
export function suggestScreeningRiskBand(
  instrumentCode: ScreeningInstrumentCode,
  rawScoreText: string,
): { band: ScreeningRiskBand; rationale: string } | null {
  const clean = rawScoreText.trim().replace(",", ".");
  if (!clean || !/^\d+(?:\.\d+)?$/.test(clean)) return null;
  const num = Number(clean);
  if (!Number.isInteger(num) || num < 0) return null;
  if (instrumentCode === "mchat_rf" && num <= 20) {
    if (num <= 2) return { band: "low", rationale: "0–2: riesgo bajo" };
    if (num <= 7) return { band: "medium", rationale: "3–7: seguimiento / entrevista" };
    return { band: "high", rationale: "≥8: riesgo alto" };
  }
  if (instrumentCode === "phq9a" && num <= 27) {
    if (num <= 4) return { band: "low", rationale: "0–4: síntomas mínimos" };
    if (num <= 9) return { band: "medium", rationale: "5–9: leve / seguimiento" };
    return { band: "high", rationale: "≥10: moderado a severo" };
  }
  if (instrumentCode === "epds" && num <= 30) {
    if (num <= 9) return { band: "low", rationale: "0–9: riesgo bajo" };
    if (num <= 12) return { band: "medium", rationale: "10–12: seguimiento / repetir" };
    return { band: "high", rationale: "≥13: riesgo alto / derivación" };
  }
  return null;
}

/** Deriva banda preventiva y etapa de erupción orientativas desde birthDate (sin pre-marcar consejerías, R17). */
export function derivePediatricDentistryDefaults(
  birthDate: string | null | undefined,
  todayIso: string,
): { ageGuidanceBand: AgeGuidanceBand | ""; eruptionStage: EruptionStage | "" } {
  const ageDays = ageDaysOn(birthDate ?? null, todayIso);
  if (ageDays === null || !Number.isFinite(ageDays) || ageDays < 0) {
    return { ageGuidanceBand: "", eruptionStage: "" };
  }
  if (ageDays <= 182) return { ageGuidanceBand: "0_12m", eruptionStage: "pre_eruption" };
  if (ageDays <= 365) return { ageGuidanceBand: "0_12m", eruptionStage: "primary" };
  if (ageDays < 1096) return { ageGuidanceBand: "1_3y", eruptionStage: "primary" };
  if (ageDays < 2191) return { ageGuidanceBand: "3_6y", eruptionStage: "primary" };
  if (ageDays < 4383) return { ageGuidanceBand: "6_12y", eruptionStage: "mixed" };
  if (ageDays < 6575) return { ageGuidanceBand: "12_18y", eruptionStage: "permanent" };
  return { ageGuidanceBand: "", eruptionStage: "permanent" };
}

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
  if (ageDays <= 27) {
    return {
      stageLabel: "Recién nacido (0–27 días)",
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
  if (ageDays <= 729) {
    return {
      stageLabel: "Lactante mayor (12–23 meses)",
      focus: "Marcha independiente, primeras palabras, señalamiento y refuerzos de 12–18 meses.",
      recommendedScreenings: "M-CHAT-R/F a los 18 y 24 meses + ASQ-3.",
    };
  }
  if (ageDays <= 2189) {
    return {
      stageLabel: "Preescolar (2–5 años)",
      focus: "Lenguaje en frases, motricidad fina, control de esfínteres y presión arterial desde los 3 años.",
      recommendedScreenings: "ASQ-3, agudeza visual (>=3 a) y audiometría (>=4 a).",
    };
  }
  if (ageDays <= 4382) {
    return {
      stageLabel: "Escolar (6–11 años)",
      focus: "Rendimiento escolar, socialización, hábitos de sueño/alimentación y PA AAP 2017.",
      recommendedScreenings: "Agudeza visual, audición y seguimiento vacunal (VPH / Tdap).",
    };
  }
  if (ageDays <= 6574) {
    return {
      stageLabel: "Adolescente (12–17 años)",
      focus: "Autonomía, salud emocional, desarrollo puberal y prevención de riesgos.",
      recommendedScreenings: "PHQ-9A, agudeza visual y refuerzos adolescentes.",
    };
  }
  return {
    stageLabel: "Adulto (≥18 años)",
    focus: "Seguimiento general de adulto.",
    recommendedScreenings: "Sin tamizajes pediátricos por edad.",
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
  if (input.instrumentCode === "headsss") {
    return {
      ok: false,
      error:
        "HEADSSS debe registrarse en Medicina del Adolescente bajo resguardo LOPNNA (D52).",
    };
  }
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

export interface VpcdCalendarStep {
  id: string;
  label: string;
  minDays: number;
  maxDays: number;
  focus: string;
}

export const VPCD_CONTROL_CALENDAR: VpcdCalendarStep[] = [
  { id: "rn", label: "RN (3–5 d)", minDays: 0, maxDays: 27, focus: "Lactancia, pico de pérdida fisiológica/ictericia, cordón umbilical y reflejo rojo." },
  { id: "1m", label: "1 mes", minDays: 28, maxDays: 52, focus: "Sostén cefálico inicial, vínculo visual, lactancia y peso/talla/PC." },
  { id: "2m", label: "2 meses", minDays: 53, maxDays: 104, focus: "Sonrisa social, seguimiento visual y primeras dosis PAI/SVPP." },
  { id: "4m", label: "4 meses", minDays: 105, maxDays: 164, focus: "Control cefálico completo, gorgoritos, alcance de objetos y 2da serie vacunal." },
  { id: "6m", label: "6 meses", minDays: 165, maxDays: 254, focus: "Sedestación con apoyo, alimentación complementaria, 3ra serie vacunal e influenza." },
  { id: "9m", label: "9 meses", minDays: 255, maxDays: 334, focus: "Sedestación estable, pinza inferior, balbuceo reduplicado y tamizaje de anemia." },
  { id: "12m", label: "12 meses", minDays: 335, maxDays: 425, focus: "Bipedestación/primeros pasos, 1–2 palabras, SRP, Fiebre Amarilla y PCV." },
  { id: "15m", label: "15 meses", minDays: 426, maxDays: 515, focus: "Marcha independiente, señalamiento protoimperativo y vocabulario creciente." },
  { id: "18m", label: "18 meses", minDays: 516, maxDays: 639, focus: "M-CHAT-R/F, juego simbólico simple, cuchara y refuerzos de 18 meses." },
  { id: "24m", label: "24 meses", minDays: 640, maxDays: 820, focus: "M-CHAT-R/F seguimiento, frases de 2 palabras, carrera y control de esfínteres inicial." },
  { id: "30m", label: "30 meses", minDays: 821, maxDays: 1004, focus: "Juego cooperativo inicial, lenguaje de 50+ palabras, motricidad fina y seguimiento conductual." },
  { id: "3y", label: "3 años", minDays: 1005, maxDays: 1277, focus: "Agudeza visual, primera toma de PA AAP 2017, lenguaje en oraciones y motricidad fina." },
  { id: "4y", label: "4 años", minDays: 1278, maxDays: 1642, focus: "Audiometría, refuerzos preescolares (polio/DPT/varicela) y juego cooperativo." },
  { id: "5y", label: "5 años", minDays: 1643, maxDays: 2189, focus: "Apresto escolar, autonomía básica, salud bucal y hábitos de sueño." },
  { id: "6_9y", label: "6–9 años", minDays: 2190, maxDays: 3651, focus: "Funciones ejecutivas, lectoescritura, rendimiento escolar, pirámide de actividad física y PA anual." },
  { id: "10_11y", label: "10–11 años", minDays: 3652, maxDays: 4382, focus: "Transición puberal, autonomía progresiva, vacunación VPH/Tdap y hábitos de sueño/actividad." },
  { id: "12_17y", label: "12–17 años", minDays: 4383, maxDays: 6574, focus: "Salud integral adolescente, salud mental (PHQ-9A), desarrollo puberal y espacio confidencial LOPNNA." },
];

export interface VpcdMilestoneStage {
  id: string;
  label: string;
  minDays: number;
  maxDays: number;
  milestones: Array<{ id: string; label: string }>;
}

export const VPCD_MILESTONES_BY_STAGE: VpcdMilestoneStage[] = [
  {
    id: "0_27d",
    label: "Recién nacido (0–27 días)",
    minDays: 0,
    maxDays: 27,
    milestones: [
      { id: "rn_suction", label: "Succión y deglución vigorosas" },
      { id: "rn_tone", label: "Tono flexor fisiológico y reflejos primitivos simétricos" },
      { id: "rn_voice", label: "Reacción a sonidos fuertes / voz del cuidador" },
      { id: "rn_fixation", label: "Fijación visual breve a corta distancia" },
    ],
  },
  {
    id: "1_5m",
    label: "Lactante menor (1–5 meses)",
    minDays: 28,
    maxDays: 180,
    milestones: [
      { id: "lm_head", label: "Sostén cefálico progresivo" },
      { id: "lm_smile", label: "Sonrisa social recíproca" },
      { id: "lm_track", label: "Seguimiento visual 180° y orientación a la voz" },
      { id: "lm_reach", label: "Lleva manos a la boca / alcanza objetos" },
    ],
  },
  {
    id: "6_11m",
    label: "Lactante mayor temprano (6–11 meses)",
    minDays: 181,
    maxDays: 364,
    milestones: [
      { id: "lmt_sit", label: "Sedestación sin apoyo" },
      { id: "lmt_babble", label: "Balbuceo silábico (ma-ma / pa-pa inespecífico)" },
      { id: "lmt_pincer", label: "Transfiere objetos y desarrolla pinza" },
      { id: "lmt_stranger", label: "Reconoce cuidadores y responde a su nombre" },
    ],
  },
  {
    id: "12_23m",
    label: "12–23 meses",
    minDays: 365,
    maxDays: 730,
    milestones: [
      { id: "t1_walk", label: "Marcha independiente estable" },
      { id: "t1_point", label: "Señala para mostrar interés (atención conjunta)" },
      { id: "t1_words", label: "Dice palabras con significado y comprende órdenes simples" },
      { id: "t1_play", label: "Juego funcional / simbólico sencillo" },
    ],
  },
  {
    id: "2_5y",
    label: "Preescolar (2–5 años)",
    minDays: 731,
    maxDays: 2189,
    milestones: [
      { id: "pre_phrases", label: "Construye frases claras inteligibles para terceros" },
      { id: "pre_motor", label: "Salta, sube escaleras alternando pies y sostiene lápiz" },
      { id: "pre_social", label: "Juega en grupo, comparte turnos y muestra empatía básica" },
      { id: "pre_autonomy", label: "Avanza en control de esfínteres e higiene personal" },
    ],
  },
  {
    id: "6_9y",
    label: "Escolar (6–9 años)",
    minDays: 2190,
    maxDays: 3650,
    milestones: [
      { id: "sch_reading", label: "Lectoescritura y comprensión acorde al grado escolar" },
      { id: "sch_exec", label: "Funciones ejecutivas: atención sostenida y planificación de tareas" },
      { id: "sch_rules", label: "Autorregulación emocional y seguimiento de normas grupales" },
      { id: "sch_habits", label: "Actividad física diaria (>=60 min), sueño 9–11 h y hábitos saludables" },
    ],
  },
];

export function buildVpcdSummaryNote(
  stageLabel: string,
  checkedLabels: string[],
  executiveNote: string,
): string {
  const parts: string[] = [];
  if (checkedLabels.length > 0) {
    parts.push(`VPCD (${stageLabel}) — hitos observados: ${checkedLabels.join("; ")}.`);
  }
  const cleanExec = executiveNote.trim();
  if (cleanExec) {
    parts.push(`Funciones ejecutivas / escolaridad: ${cleanExec}`);
  }
  return parts.join(" ");
}

export interface ParentGuidancePreset {
  id:
    | "newborn"
    | "infant"
    | "toddler"
    | "preschool"
    | "school_age"
    | "adolescent";
  label: string;
  ageRange: string;
  safetyNettingNotes: string;
  anticipatoryGuidanceNotes: string;
  generalInstructions: string;
}

export const PARENT_GUIDANCE_PRESETS: ParentGuidancePreset[] = [
  {
    id: "newborn",
    label: "Recién nacido",
    ageRange: "0–27 días",
    safetyNettingNotes:
      "Acudir de inmediato ante temperatura >=38 °C o <36 °C, dificultad para respirar, rechazo total al pecho/toma, decaimiento marcado, ictericia que avanza a abdomen o extremidades, manchas moradas (petequias) que no desaparecen al presionar, abombamiento de fontanela o rigidez de cuello, o enrojecimiento/secreción con mal olor en el ombligo.",
    anticipatoryGuidanceNotes:
      "Lactancia materna exclusiva a libre demanda. Sueño seguro boca arriba en superficie firme, sin almohadas ni peluches. Usar silla de auto a contramarcha correctamente instalada. Cuidados del muñón umbilical limpios y secos. Evitar humo de tabaco y exposición a personas con infección respiratoria.",
    generalInstructions:
      "Acudir al primer control pediátrico entre los 3 y 5 días de vida con resultados de tamizaje neonatal y carné de vacunación.",
  },
  {
    id: "infant",
    label: "Lactante",
    ageRange: "1–11 meses",
    safetyNettingNotes:
      "Acudir de inmediato ante respiración rápida o tiraje costal, fiebre persistente >=38 °C (en <3 meses cualquier fiebre es urgencia), vómitos repetidos, diarrea con signos de deshidratación (llanto sin lágrimas, menos pañales mojados), petequias o signos meníngeos (rigidez de cuello, fontanela abombada, llanto agudo inconsolable) o somnolencia excesiva.",
    anticipatoryGuidanceNotes:
      "Mantener sueño seguro boca arriba en cuna firme y despejada (sin almohadas, cobijas sueltas ni peluches). Usar silla de auto a contramarcha. Mantener lactancia materna; iniciar alimentación complementaria segura a los 6 meses sin sal, azúcar ni miel (<12 meses). Estimular tiempo boca abajo despierto bajo supervisión. Completar esquema PAI MPPS y SVPP según edad.",
    generalInstructions:
      "Vigilar prevención de caídas al girar o sentarse. No administrar medicamentos ni infusiones sin indicación médica.",
  },
  {
    id: "toddler",
    label: "Lactante mayor",
    ageRange: "12–23 meses",
    safetyNettingNotes:
      "Acudir de inmediato ante dificultad respiratoria, fiebre >38.5 °C persistente >48–72 h, rechazo a líquidos, convulsiones, irritabilidad inconsolable, petequias/erupción que no cede a la presión o rigidez de nuca, o sospecha de ingesta de cuerpos extraños/productos tóxicos.",
    anticipatoryGuidanceNotes:
      "Mantener silla de auto a contramarcha mientras lo permita el límite de peso/talla del fabricante. Integrar a la comida familiar saludable en porciones acordes a su edad, priorizando agua y limitando bebidas azucaradas. Prevención de accidentes domésticos (enchufes, medicamentos, líquidos calientes). Higiene bucal dos veces al día. Evitar pantallas recreativas.",
    generalInstructions:
      "Promover lectura diaria, juego simbólico y rutinas predecibles de sueño. Llevar carné de vacunación al control.",
  },
  {
    id: "preschool",
    label: "Preescolar",
    ageRange: "2–5 años",
    safetyNettingNotes:
      "Acudir de inmediato ante dificultad para respirar, decaimiento importante, fiebre persistente >72 h, signos de deshidratación, dolor abdominal intenso o erupción con manchas moradas que no desaparecen al presionar.",
    anticipatoryGuidanceNotes:
      "Fomentar juego activo diario, alimentación variada en familia y sueño de 10–13 horas. Limitar pantallas recreativas a <=1 hora al día con supervisión. Reforzar lavado de manos, cepillado dental supervisado y uso de silla/cinturón en vehículos.",
    generalInstructions:
      "Acompañar control de esfínteres sin presión. Verificar refuerzos preescolares (4 años) y tamizaje visual/auditivo.",
  },
  {
    id: "school_age",
    label: "Escolar",
    ageRange: "6–9 años",
    safetyNettingNotes:
      "Acudir de inmediato ante fiebre alta persistente con mal estado general, dificultad respiratoria, dolor intenso de cabeza con rigidez de nuca o vómitos, deshidratación o cambios bruscos de conducta/ánimo.",
    anticipatoryGuidanceNotes:
      "Pirámide de actividad física: >=60 min/día de juego activo o deporte moderado-vigoroso, actividades de fuerza/flexibilidad 2–3 veces por semana y reducir el sedentarismo. Pantallas recreativas <2 h/día. Sueño reparador de 9–11 h/noche. Lonchera y alimentación saludable (frutas, verduras, agua; evitar ultraprocesados diarios).",
    generalInstructions:
      "Acompañar hábitos de estudio y funciones ejecutivas con rutinas claras, fomentar lectura por placer y seguridad vial/digital. Control anual de talla, peso, PA y salud bucal.",
  },
  {
    id: "adolescent",
    label: "Adolescente",
    ageRange: "10–18 años",
    safetyNettingNotes:
      "Acudir de inmediato ante signos de dificultad respiratoria, fiebre persistente, desmayo, dolor torácico/abdominal intenso, ideas de autolesión o cambios súbitos graves del estado de ánimo o conciencia.",
    anticipatoryGuidanceNotes:
      "Fomentar sueño de 8–10 h/noche, actividad física regular (>=60 min/día), alimentación balanceada y uso responsable de pantallas y redes. Promover comunicación abierta, autocuidado, salud mental y esquemas de vacunación adolescente (Tdap, VPH, MenACWY).",
    generalInstructions:
      "Recordar el derecho a espacio de escucha confidencial en consulta según normativa LOPNNA cuando corresponda.",
  },
];

export function recommendedGuidancePresetId(
  ageDays: number | null,
): ParentGuidancePreset["id"] {
  if (ageDays === null || !Number.isFinite(ageDays) || ageDays < 0) return "school_age";
  if (ageDays <= 27) return "newborn";
  if (ageDays <= 364) return "infant";
  if (ageDays <= 729) return "toddler";
  if (ageDays <= 2189) return "preschool";
  if (ageDays <= 3651) return "school_age";
  return "adolescent";
}

export interface PediatricAdolescentDraftInput {
  tannerBreastGenital: string;
  tannerPubicHair: string;
  tannerTesticularVolumeMl: string;
  thelarcheAgeYears: string;
  pubarcheAgeYears: string;
  menarcheAgeYears: string;
  lastMenstrualPeriodDate: string;
}

export interface PediatricAdolescentDraftParsed {
  tannerBreastGenital: number | null;
  tannerPubicHair: number | null;
  tannerTesticularVolumeMl: number | null;
  thelarcheAgeYears: number | null;
  pubarcheAgeYears: number | null;
  menarcheAgeYears: number | null;
  lastMenstrualPeriodDate: string | null;
}

export function validatePediatricAdolescentDraft(
  draft: PediatricAdolescentDraftInput,
): { ok: true; value: PediatricAdolescentDraftParsed } | { ok: false; error: string } {
  const parseOptInt = (
    raw: string,
    min: number,
    max: number,
    label: string,
  ): { ok: true; val: number | null } | { ok: false; error: string } => {
    const clean = raw.trim();
    if (!clean) return { ok: true, val: null };
    if (!/^\d+$/.test(clean)) return { ok: false, error: `Revisa ${label} (${min}–${max}).` };
    const n = Number(clean);
    if (!Number.isInteger(n) || n < min || n > max) {
      return { ok: false, error: `Revisa ${label} (${min}–${max}).` };
    }
    return { ok: true, val: n };
  };

  const parseOptDec = (
    raw: string,
    min: number,
    max: number,
    label: string,
  ): { ok: true; val: number | null } | { ok: false; error: string } => {
    const clean = raw.trim().replace(",", ".");
    if (!clean) return { ok: true, val: null };
    if (!/^\d+(?:\.\d+)?$/.test(clean)) {
      return { ok: false, error: `Revisa ${label} (${min}–${max} años).` };
    }
    const n = Number(clean);
    if (!Number.isFinite(n) || n < min || n > max) {
      return { ok: false, error: `Revisa ${label} (${min}–${max} años).` };
    }
    return { ok: true, val: Number(n.toFixed(2)) };
  };

  const tbg = parseOptInt(draft.tannerBreastGenital, 1, 5, "Tanner mamario/genital");
  if (!tbg.ok) return tbg;
  const tph = parseOptInt(draft.tannerPubicHair, 1, 5, "Tanner vello púbico");
  if (!tph.ok) return tph;
  const ttv = parseOptInt(draft.tannerTesticularVolumeMl, 1, 30, "volumen testicular (ml)");
  if (!ttv.ok) return ttv;
  const thel = parseOptDec(draft.thelarcheAgeYears, 4, 20, "edad de telarquia");
  if (!thel.ok) return thel;
  const pub = parseOptDec(draft.pubarcheAgeYears, 4, 20, "edad de pubarquia");
  if (!pub.ok) return pub;
  const men = parseOptDec(draft.menarcheAgeYears, 7, 20, "edad de menarquia");
  if (!men.ok) return men;

  const lmp = draft.lastMenstrualPeriodDate.trim();
  if (lmp && !isStrictCivilDate(lmp)) {
    return { ok: false, error: "Indica una fecha válida para la última menstruación (FUM)." };
  }

  return {
    ok: true,
    value: {
      tannerBreastGenital: tbg.val,
      tannerPubicHair: tph.val,
      tannerTesticularVolumeMl: ttv.val,
      thelarcheAgeYears: thel.val,
      pubarcheAgeYears: pub.val,
      menarcheAgeYears: men.val,
      lastMenstrualPeriodDate: lmp || null,
    },
  };
}

export const PEDIATRIC_CUSTOM_REASON_VALUE = "__custom__";

/** Presets de motivo de consulta adaptados al tipo de consulta y etapa etaria del paciente. */
export function getPediatricReasonPresets(
  encounterKind: "well_child" | "morbidity",
  ageStage: PediatricAgeStage,
): string[] {
  if (encounterKind === "morbidity") {
    return [
      "Consulta de morbilidad",
      "Fiebre",
      "Infección respiratoria / tos / congestión",
      "Otalgia / dolor de oído",
      "Dolor de garganta / odinofagia",
      "Diarrea / vómitos / gastroenteritis",
      "Dolor abdominal",
      "Erupción cutánea / dermatitis",
      "Traumatismo / caída",
      "Control de evolución / reevaluación",
    ];
  }

  let stageSpecific: string[];
  switch (ageStage) {
    case "neonate":
      stageSpecific = [
        "Control neonatal (primeros 28 días)",
        "Evaluación de lactancia y peso",
        "Control post-alta hospitalaria",
      ];
      break;
    case "infant":
      stageSpecific = [
        "Control de crecimiento y desarrollo",
        "Control de alimentación complementaria",
        "Control de vacunación",
      ];
      break;
    case "toddler":
    case "preschool":
      stageSpecific = [
        "Control de crecimiento y desarrollo",
        "Control de vacunación",
        "Evaluación preescolar / aptitud",
      ];
      break;
    case "school":
      stageSpecific = [
        "Control de crecimiento y desarrollo",
        "Control escolar / aptitud deportiva",
        "Control de vacunación",
      ];
      break;
    case "adolescent":
      stageSpecific = [
        "Control integral del adolescente",
        "Control de crecimiento y desarrollo",
        "Aptitud deportiva / escolar",
      ];
      break;
    default:
      stageSpecific = [
        "Control de crecimiento y desarrollo",
        "Control de vacunación",
      ];
      break;
  }

  return [
    "Control de niño sano",
    ...stageSpecific,
    "Seguimiento de control previo",
  ];
}

export interface PediatricVisitContentDraft {
  historyPresentIllness?: string | null;
  findings?: string | null;
  assessment?: string | null;
  indications?: string | null;
  feeding?: string | null;
  development?: string | null;
  nextDate?: string | null;
  nextAction?: string | null;
  vaccineReview?: string | null;
  vaccineName?: string | null;
  vaccineDate?: string | null;
  iceIdeas?: string | null;
  iceConcerns?: string | null;
  iceExpectations?: string | null;
  whyNowNote?: string | null;
  socratesSummary?: string | null;
  measurementsCount?: number;
}

/** Verifica que el control pediátrico tenga al menos un dato clínico real (sin contar fecha, acompañante ni motivo preseleccionado). */
export function hasPediatricVisitClinicalContent(
  draft: PediatricVisitContentDraft,
): boolean {
  if ((draft.measurementsCount ?? 0) > 0) return true;
  const fields = [
    draft.historyPresentIllness,
    draft.findings,
    draft.assessment,
    draft.indications,
    draft.feeding,
    draft.development,
    draft.nextDate,
    draft.nextAction,
    draft.vaccineReview,
    draft.vaccineName,
    draft.vaccineDate,
    draft.iceIdeas,
    draft.iceConcerns,
    draft.iceExpectations,
    draft.whyNowNote,
    draft.socratesSummary,
  ];
  return fields.some((val) => typeof val === "string" && val.trim().length > 0);
}

