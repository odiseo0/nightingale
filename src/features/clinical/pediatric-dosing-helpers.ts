/**
 * Calculadora aritmética ponderal editable de 4 pasos (2D / SC-O02).
 * Estrictamente aislada de Vademecum: el profesional ingresa y confirma
 * todos los valores y conserva plena autoridad de edición.
 */

export interface PediatricDosingInput {
  medicationName?: string;
  weightKg: string;
  mgPerKgPerDay: string;
  dosesPerDay: string;
  concentrationMg: string;
  concentrationMl: string;
  durationDays: string;
  bottleVolumeMl?: string;
  adultMaxDailyMg?: string;
  patientAgeMonths?: number | null;
}

export interface PediatricDosingResult {
  dailyMg: number;
  effectiveDailyMg: number;
  doseMg: number;
  rawDoseMl: number;
  roundedDoseMl: number;
  totalVolumeMl: number;
  bottlesCount: number | null;
  adultCeilingExceeded: boolean;
  notices: string[];
}

function posNum(raw: string | undefined): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function computePediatricDosing(
  input: PediatricDosingInput,
): { ok: true; result: PediatricDosingResult } | { ok: false; error: string } {
  const weightKg = posNum(input.weightKg);
  if (weightKg === null || weightKg > 300) {
    return { ok: false, error: "Indica un peso válido (> 0 y <= 300 kg)." };
  }
  const mgPerKg = posNum(input.mgPerKgPerDay);
  if (mgPerKg === null) {
    return { ok: false, error: "Indica la dosis ponderal en mg/kg/día (> 0)." };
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

  const adultMaxDailyMg = posNum(input.adultMaxDailyMg);
  const bottleVolumeMl = posNum(input.bottleVolumeMl);

  // Step 1: Daily and per-dose mg
  const dailyMg = Number((weightKg * mgPerKg).toFixed(2));

  // Step 2: Adult ceiling check (non-blocking transparency)
  const adultCeilingExceeded =
    adultMaxDailyMg !== null && dailyMg > adultMaxDailyMg;
  const effectiveDailyMg = adultCeilingExceeded
    ? adultMaxDailyMg
    : dailyMg;
  const doseMg = Number((effectiveDailyMg / dosesPerDay).toFixed(2));

  // Step 3: Volume in ml and 0.5 ml syringe rounding
  const rawDoseMl = Number((doseMg * (concMl / concMg)).toFixed(2));
  const roundedDoseMl = Math.max(0.5, Math.round(rawDoseMl * 2) / 2);

  // Step 4: Total volume & bottles
  const totalVolumeMl = Number(
    (roundedDoseMl * dosesPerDay * durationDays).toFixed(1),
  );
  const bottlesCount =
    bottleVolumeMl !== null
      ? Math.min(99, Math.max(1, Math.ceil(totalVolumeMl / bottleVolumeMl)))
      : null;

  const notices: string[] = [];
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
  const med = medicationName.toLowerCase();
  const notices: string[] = [];
  if (ageMonths < 6 && med.includes("ibuprofeno")) {
    notices.push(
      "Aviso por edad (< 6 meses): verificar indicación y margen de seguridad de ibuprofeno en lactantes menores.",
    );
  }
  if (
    ageMonths < 216 &&
    (med.includes("aspirina") || med.includes("acetilsalic"))
  ) {
    notices.push(
      "Aviso por edad (< 18 años): riesgo de síndrome de Reye con ácido acetilsalicílico salvo indicación especializada.",
    );
  }
  if (
    ageMonths < 144 &&
    (med.includes("codeina") || med.includes("codeína") || med.includes("tramadol"))
  ) {
    notices.push(
      "Aviso por edad (< 12 años): evitar opioides como codeína o tramadol por riesgo respiratorio.",
    );
  }
  if (
    ageMonths < 96 &&
    (med.includes("tetraciclina") || med.includes("doxiciclina"))
  ) {
    notices.push(
      "Aviso por edad (< 8 años): las tetraciclinas pueden pigmentar el esmalte dental en desarrollo.",
    );
  }
  return notices;
}

export function formatPediatricDosageInstructions(
  roundedDoseMl: number,
  dosesPerDay: number,
  durationDays: number,
): string {
  const intervalHours = Math.max(1, Math.round(24 / dosesPerDay));
  return `Administrar ${roundedDoseMl} ml cada ${intervalHours} horas por ${durationDays} ${
    durationDays === 1 ? "día" : "días"
  } (jeringa dosificadora).`;
}
