/**
 * Calculadora aritmética ponderal editable de 4 pasos (2D / SC-O02).
 * Estrictamente aislada de Vademecum: el profesional ingresa y confirma
 * todos los valores y conserva plena autoridad de edición.
 */

export type DoseBasisMode = "per_day" | "per_dose";

export interface PediatricDosingInput {
  medicationName?: string;
  weightKg: string;
  mgPerKgPerDay: string;
  doseBasisMode?: DoseBasisMode;
  dosesPerDay: string;
  concentrationMg: string;
  concentrationMl: string;
  durationDays: string;
  bottleVolumeMl?: string;
  adultMaxDailyMg?: string;
  dropsPerMl?: string;
  patientAgeMonths?: number | null;
}

export interface LatestWeightSnapshot {
  valueKg: string;
  measuredAt: string;
}

export function extractLatestValidWeight(
  measurements: ReadonlyArray<{
    accepted?: { state?: { kind?: string; recordStatus?: string; value?: number | string | null; measuredAt?: string | null } | null } | null;
    provisional?: { state?: { kind?: string; recordStatus?: string; value?: number | string | null; measuredAt?: string | null } | null } | null;
  }>,
): LatestWeightSnapshot | null {
  let best: LatestWeightSnapshot | null = null;
  for (const row of measurements) {
    const state = row.provisional?.state ?? row.accepted?.state ?? null;
    if (
      !state ||
      state.recordStatus === "entered-in-error" ||
      state.kind !== "weight" ||
      !state.measuredAt
    ) {
      continue;
    }
    const rawVal = state.value;
    if (rawVal === null || rawVal === undefined) continue;
    const num = Number(String(rawVal).replace(",", "."));
    if (!Number.isFinite(num) || num <= 0 || num > 300) continue;
    if (!best || state.measuredAt > best.measuredAt) {
      best = { valueKg: String(num), measuredAt: state.measuredAt };
    }
  }
  return best;
}

export function weightStalenessNotice(
  measuredAtIso: string,
  todayIso: string,
  ageMonths: number | null | undefined,
  timeZone?: string,
): string | null {
  let mDay = measuredAtIso.slice(0, 10);
  if (timeZone && measuredAtIso.includes("T")) {
    try {
      const dt = new Date(measuredAtIso);
      if (Number.isFinite(dt.getTime())) {
        mDay = new Intl.DateTimeFormat("en-CA", {
          timeZone,
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        }).format(dt);
      }
    } catch {
      // keep ISO slice fallback
    }
  }
  const tDay = todayIso.slice(0, 10);
  const m = parseStrictDate(mDay);
  const t = parseStrictDate(tDay);
  if (!m || !t) return null;
  const diffMs =
    Date.UTC(t[0], t[1] - 1, t[2]) - Date.UTC(m[0], m[1] - 1, m[2]);
  const days = Math.floor(diffMs / 86_400_000);
  if (days < 0) return null;
  const threshold =
    ageMonths !== null && ageMonths !== undefined && ageMonths < 12
      ? 30
      : ageMonths !== null && ageMonths !== undefined && ageMonths < 60
        ? 90
        : 180;
  if (days <= threshold) return null;
  return `Peso registrado hace ${days} días (umbral sugerido: ${threshold} días). Confirma el peso actual antes de dosificar.`;
}

export interface PediatricDosingResult {
  dailyMg: number;
  effectiveDailyMg: number;
  doseMg: number;
  rawDoseMl: number;
  roundedDoseMl: number;
  dropsPerDose: number | null;
  totalVolumeMl: number;
  bottlesCount: number | null;
  adultCeilingExceeded: boolean;
  notices: string[];
}

function posNum(raw: string | undefined): number | null {
  if (!raw) return null;
  const trimmed = raw.trim().replace(",", ".");
  if (!trimmed || !/^\d+(?:\.\d+)?$/.test(trimmed)) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) && n > 0 ? n : null;
}

const STRICT_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function parseStrictDate(raw: string | null | undefined): [number, number, number] | null {
  if (!raw) return null;
  const m = STRICT_DATE_RE.exec(raw.trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const check = new Date(Date.UTC(y, mo - 1, d));
  if (
    check.getUTCFullYear() !== y ||
    check.getUTCMonth() !== mo - 1 ||
    check.getUTCDate() !== d
  ) {
    return null;
  }
  return [y, mo, d];
}

export function ageMonthsOn(
  birthDate: string | null | undefined,
  asOfDate: string | null | undefined,
): number | null {
  const b = parseStrictDate(birthDate);
  const a = parseStrictDate(asOfDate);
  if (!b || !a) return null;
  if (
    a[0] < b[0] ||
    (a[0] === b[0] && (a[1] < b[1] || (a[1] === b[1] && a[2] < b[2])))
  ) {
    return null;
  }
  const months = (a[0] - b[0]) * 12 + (a[1] - b[1]) - (a[2] < b[2] ? 1 : 0);
  return months >= 0 ? months : null;
}

export function computePediatricDosing(
  input: PediatricDosingInput,
): { ok: true; result: PediatricDosingResult } | { ok: false; error: string } {
  const weightKg = posNum(input.weightKg);
  if (weightKg === null || weightKg > 300) {
    return { ok: false, error: "Indica un peso válido (> 0 y <= 300 kg)." };
  }
  const mode: DoseBasisMode = input.doseBasisMode === "per_dose" ? "per_dose" : "per_day";
  const mgPerKg = posNum(input.mgPerKgPerDay);
  if (mgPerKg === null) {
    return {
      ok: false,
      error:
        mode === "per_dose"
          ? "Indica la dosis ponderal en mg/kg/dosis (> 0)."
          : "Indica la dosis ponderal en mg/kg/día (> 0).",
    };
  }
  const dosesPerDay = posNum(input.dosesPerDay);
  if (dosesPerDay === null || !Number.isInteger(dosesPerDay) || dosesPerDay > 24) {
    return { ok: false, error: "Indica un número entero de tomas al día (1–24)." };
  }
  const concMg = posNum(input.concentrationMg);
  const concMl = posNum(input.concentrationMl);
  if (concMg === null || concMl === null) {
    return { ok: false, error: "Indica la concentración del preparado (mg y ml > 0)." };
  }
  const durationDays = posNum(input.durationDays);
  if (durationDays === null || !Number.isInteger(durationDays) || durationDays > 365) {
    return { ok: false, error: "Indica una duración entera en días (1–365)." };
  }

  const hasAdultMax =
    input.adultMaxDailyMg !== undefined && input.adultMaxDailyMg.trim() !== "";
  const adultMaxDailyMg = hasAdultMax ? posNum(input.adultMaxDailyMg) : null;
  if (hasAdultMax && adultMaxDailyMg === null) {
    return {
      ok: false,
      error: "Indica un tope adulto diario válido (> 0 mg/día) o déjalo vacío.",
    };
  }

  const hasBottleVol =
    input.bottleVolumeMl !== undefined && input.bottleVolumeMl.trim() !== "";
  const bottleVolumeMl = hasBottleVol ? posNum(input.bottleVolumeMl) : null;
  if (hasBottleVol && bottleVolumeMl === null) {
    return {
      ok: false,
      error: "Indica un volumen de frasco válido (> 0 ml) o déjalo vacío.",
    };
  }

  // Step 1: Daily and per-dose mg (supports mg/kg/día and mg/kg/dosis)
  const rawDaily =
    mode === "per_dose"
      ? weightKg * mgPerKg * dosesPerDay
      : weightKg * mgPerKg;
  const dailyMg = Number(rawDaily.toFixed(2));
  if (!Number.isFinite(rawDaily) || !Number.isFinite(dailyMg)) {
    return { ok: false, error: "Los valores ingresados exceden el rango calculable." };
  }

  // Step 2: Adult ceiling check (non-blocking transparency)
  const adultCeilingExceeded =
    adultMaxDailyMg !== null && dailyMg > adultMaxDailyMg;
  const effectiveDailyMg = adultCeilingExceeded
    ? adultMaxDailyMg
    : dailyMg;
  const rawPerDose =
    mode === "per_dose" && !adultCeilingExceeded
      ? weightKg * mgPerKg
      : effectiveDailyMg / dosesPerDay;
  const doseMg = Number(rawPerDose.toFixed(2));
  if (!Number.isFinite(rawPerDose) || !Number.isFinite(doseMg)) {
    return { ok: false, error: "Los valores ingresados exceden el rango calculable." };
  }

  // Step 3: Volume in ml (0.1 ml precision below 5 ml to avoid ±33% rounding error; 0.5 ml at/above 5 ml)
  const ratioMlPerMg = concMl / concMg;
  const rawDoseUnrounded = doseMg * ratioMlPerMg;
  const rawDoseMl = Number(rawDoseUnrounded.toFixed(2));
  if (rawDoseMl < 0.05) {
    return {
      ok: false,
      error:
        "Dosis calculada menor a 0.05 ml (debajo del incremento medible seguro de 0.1 ml); ajuste concentración o peso.",
    };
  }
  const roundedDoseMl =
    rawDoseMl < 5
      ? Math.round(rawDoseMl * 10) / 10
      : Math.round(rawDoseMl * 2) / 2;
  const dropsRate =
    input.dropsPerMl !== undefined && input.dropsPerMl.trim() !== ""
      ? posNum(input.dropsPerMl)
      : null;
  if (input.dropsPerMl !== undefined && input.dropsPerMl.trim() !== "" && dropsRate === null) {
    return { ok: false, error: "Indica gotas/ml válido (> 0) o déjalo vacío." };
  }
  const dropsPerDose = dropsRate !== null ? Math.round(rawDoseUnrounded * dropsRate) : null;
  if (
    !Number.isFinite(ratioMlPerMg) ||
    !Number.isFinite(rawDoseUnrounded) ||
    !Number.isFinite(rawDoseMl) ||
    !Number.isFinite(roundedDoseMl)
  ) {
    return { ok: false, error: "Los valores ingresados exceden el rango calculable." };
  }

  // Step 4: Total volume & bottles
  const rawTotalVolume = roundedDoseMl * dosesPerDay * durationDays;
  const totalVolumeMl = Number(rawTotalVolume.toFixed(1));
  const bottlesCount =
    bottleVolumeMl !== null
      ? Math.min(99, Math.max(1, Math.ceil(totalVolumeMl / bottleVolumeMl)))
      : null;
  if (
    !Number.isFinite(rawTotalVolume) ||
    !Number.isFinite(totalVolumeMl) ||
    (bottlesCount !== null && !Number.isFinite(bottlesCount))
  ) {
    return { ok: false, error: "Los valores ingresados exceden el rango calculable." };
  }

  const notices: string[] = [];
  if (rawDoseMl < 0.5) {
    notices.push(
      "Dosis menor a 0.5 ml: utilizar jeringa graduada de 1 ml (incrementos de 0.1 ml).",
    );
  }
  if (adultCeilingExceeded && adultMaxDailyMg !== null) {
    notices.push(
      `Dosis calculada (${dailyMg} mg/día) supera el techo adulto indicado (${adultMaxDailyMg} mg/día); volumen ajustado al techo como referencia editable.`,
    );
  }
  notices.push(...pediatricAgeSafetyNotices(input.medicationName, input.patientAgeMonths));

  return {
    ok: true,
    result: {
      dailyMg,
      effectiveDailyMg,
      doseMg,
      rawDoseMl,
      roundedDoseMl,
      dropsPerDose,
      totalVolumeMl,
      bottlesCount,
      adultCeilingExceeded,
      notices,
    },
  };
}

export function pediatricAgeSafetyNotices(
  medicationName: string | undefined,
  ageMonths: number | null | undefined,
): string[] {
  if (!medicationName || ageMonths === null || ageMonths === undefined) {
    return [];
  }
  const med = medicationName
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  const notices: string[] = [];
  if (ageMonths < 6 && (med.includes("ibuprofeno") || med.includes("ibuprofen"))) {
    notices.push(
      "Aviso por edad (< 6 meses): verificar indicación y margen de seguridad de ibuprofeno en lactantes menores.",
    );
  }
  if (
    ageMonths < 216 &&
    (med.includes("aspirin") ||
      med.includes("acetilsalic") ||
      med.includes("subsalicilato") ||
      med.includes("bismuto") ||
      /(?:^|[^a-z])aas(?:$|[^a-z])/.test(med))
  ) {
    notices.push(
      "Aviso por edad (< 18 años): riesgo de síndrome de Reye con salicilatos / subsalicilato de bismuto salvo indicación especializada.",
    );
  }
  if (
    ageMonths < 144 &&
    (med.includes("codeina") || med.includes("tramadol"))
  ) {
    notices.push(
      "Aviso por edad (< 12 años): evitar opioides como codeína o tramadol por riesgo respiratorio.",
    );
  }
  if (
    ageMonths < 12 &&
    /(?:^|[^a-z])(miel|honey)(?:$|[^a-z])/.test(med)
  ) {
    notices.push(
      "Aviso por edad (< 12 meses): no administrar miel por riesgo de botulismo del lactante.",
    );
  }
  if (
    ageMonths < 24 &&
    (med.includes("loperamida") || med.includes("loperamide"))
  ) {
    notices.push(
      "Aviso por edad (< 24 meses): la loperamida está contraindicada en menores de 2 años.",
    );
  }
  if (
    ageMonths < 24 &&
    (med.includes("prometazina") || med.includes("promethazine"))
  ) {
    notices.push(
      "Aviso por edad (< 24 meses): la prometazina está contraindicada por riesgo de depresión respiratoria.",
    );
  }
  if (
    ageMonths < 12 &&
    (med.includes("metoclopramida") || med.includes("metoclopramide"))
  ) {
    notices.push(
      "Aviso por edad (< 12 meses): evitar metoclopramida por alto riesgo de efectos extrapiramidales.",
    );
  }
  if (
    ageMonths < 96 &&
    (med.includes("tetraciclina") ||
      med.includes("doxiciclina") ||
      med.includes("minociclina") ||
      med.includes("oxitetraciclina"))
  ) {
    notices.push(
      "Aviso por edad (< 8 años): las tetraciclinas pueden pigmentar el esmalte dental en desarrollo.",
    );
  }
  return Array.from(new Set(notices));
}

export function formatPediatricFrequency(dosesPerDay: number): string {
  if (!Number.isFinite(dosesPerDay) || dosesPerDay <= 0) return "";
  if (dosesPerDay === 1) return "una vez al día";
  if (24 % dosesPerDay === 0) return `cada ${24 / dosesPerDay} horas`;
  return `${dosesPerDay} veces al día`;
}

export function formatPediatricDosageInstructions(
  roundedDoseMl: number,
  dosesPerDay: number,
  durationDays: number,
  dropsPerDose?: number | null,
): string {
  const freq = formatPediatricFrequency(dosesPerDay) || "según indicación";
  const dur = `${durationDays} ${durationDays === 1 ? "día" : "días"}`;
  if (dropsPerDose !== null && dropsPerDose !== undefined && dropsPerDose > 0) {
    return `Administrar ${dropsPerDose} gotas (≈ ${roundedDoseMl} ml) ${freq} por ${dur} (gotero calibrado).`;
  }
  return `Administrar ${roundedDoseMl} ml ${freq} por ${dur} (jeringa dosificadora).`;
}
