import type { Form, MonographSummary, Posology, Product } from "../../shared/api/vademecum.ts";

export interface VademecumMedicationOption {
  key: string;
  kind: "monograph" | "product";
  label: string;
  subtitle: string;
  monographId: string | null;
  registrationNumber?: string;
}

export interface VademecumAutofillFields {
  doseDescription: string;
  frequencyDescription: string;
  routeDescription: string;
  strength?: string;
  dosageForm?: string;
}

export interface RankedPosologyOption {
  index: number;
  label: string;
  posology: Posology;
  fields: VademecumAutofillFields;
  matchesPatientAge: boolean;
}

const UPPERCASE_ABBREV_PATTERN =
  /\b(c\.a\.?|s\.a\.s\.?|s\.a\.?|s\.r\.l\.?|r\.l\.?|u\.i\.?|iv|im|sc)\b/gi;
const UNIT_ABBREV_PATTERN = /\b(mg|ml|mcg|kg|g)\b/gi;
const PEDIATRIC_POPULATION_PATTERN =
  /pediatr|niñ|lactant|neonat|infant|menor|adolescent/i;
const ADULT_POPULATION_PATTERN = /adult/i;

/** Formats uppercase registry strings into calm sentence case while preserving clinical units. */
export function formatMedicationText(raw: string): string {
  const collapsed = raw.trim().replace(/\s+/g, " ");
  if (!collapsed) return "";
  if (/[a-záéíóúñü]/.test(collapsed)) {
    return collapsed;
  }

  return collapsed
    .split(/\s+-\s+/)
    .map((segment) => {
      const lowered = segment.charAt(0) + segment.slice(1).toLowerCase();
      return lowered
        .replace(UPPERCASE_ABBREV_PATTERN, (match) => match.toUpperCase())
        .replace(UNIT_ABBREV_PATTERN, (match) => match.toLowerCase());
    })
    .filter(Boolean)
    .join(" · ");
}

/** Trims, collapses whitespace, and truncates cleanly at a word boundary within `max` chars. */
export function truncateClinicalField(raw: string, max = 180): string {
  const collapsed = raw.trim().replace(/\s+/g, " ");
  if (collapsed.length <= max) return collapsed;
  const slice = collapsed.slice(0, Math.max(1, max - 1));
  const lastSpace = slice.lastIndexOf(" ");
  const cut = lastSpace >= Math.floor(max * 0.6) ? slice.slice(0, lastSpace) : slice;
  return `${cut.replace(/[.,;:—-]+$/, "")}…`;
}

/** Builds combobox options from monographs and products preserving exact server order. */
export function buildVademecumMedicationOptions(
  monographs: MonographSummary[],
  products: Product[],
): VademecumMedicationOption[] {
  const options: VademecumMedicationOption[] = [];

  for (const m of monographs) {
    const label = truncateClinicalField(formatMedicationText(m.name));
    if (!label) continue;
    const distinctAlias = m.sismedAliases
      .map((a) => formatMedicationText(a))
      .find((a) => a && a.toLowerCase() !== label.toLowerCase());
    const atcDesc = m.atc?.description?.trim() ?? "";
    const subtitle = [atcDesc, distinctAlias].filter(Boolean).join(" · ");
    options.push({
      key: `m:${m.id}`,
      kind: "monograph",
      label,
      subtitle,
      monographId: m.id,
    });
  }

  for (const p of products) {
    const label = truncateClinicalField(formatMedicationText(p.name));
    if (!label) continue;
    const activeIngredient = formatMedicationText(p.activeIngredientText);
    const manufacturer = p.manufacturer ? formatMedicationText(p.manufacturer) : "";
    const subtitle = [activeIngredient, manufacturer].filter(Boolean).join(" · ");
    options.push({
      key: `p:${p.registrationNumber}`,
      kind: "product",
      label,
      subtitle,
      monographId: p.monographIds[0] ?? p.combinationMonographIds[0] ?? null,
      registrationNumber: p.registrationNumber,
    });
  }

  return options;
}

/** Returns true if patient is under 18, false if 18+, or null when birthDate is missing/invalid. */
export function isPediatricPatientByBirthDate(
  birthDate: string | null | undefined,
  now: Date = new Date(),
): boolean | null {
  if (!birthDate) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(birthDate.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!Number.isInteger(year) || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }

  const refYear = now.getFullYear();
  const refMonth = now.getMonth() + 1;
  const refDay = now.getDate();
  let age = refYear - year;
  if (refMonth < month || (refMonth === month && refDay < day)) {
    age -= 1;
  }
  if (age < 0) return null;
  return age < 18;
}

function normalizeRouteLabel(rawRoute: string): string {
  const clean = formatMedicationText(rawRoute);
  if (!clean) return "";
  return truncateClinicalField(clean, 180);
}

/** Extracts editable dose, frequency, route, and form strings from a monograph posology row. */
export function extractPosologyAutofill(posology: Posology): VademecumAutofillFields {
  return {
    doseDescription: truncateClinicalField(posology.usualDose ?? "", 180),
    frequencyDescription: truncateClinicalField(posology.maximumFrequency ?? "", 180),
    routeDescription: normalizeRouteLabel(posology.route ?? ""),
    dosageForm: posology.pharmaceuticalForm
      ? truncateClinicalField(formatMedicationText(posology.pharmaceuticalForm), 120)
      : "",
  };
}

/** Ranks monograph posologies so age-matching schemes appear first while preserving relative order. */
export function rankMonographPosologies(
  posologies: Posology[],
  isPediatric: boolean | null,
): RankedPosologyOption[] {
  const mapped: RankedPosologyOption[] = posologies.map((posology, index) => {
    const pop = posology.population?.trim() ?? "";
    const matchesPatientAge =
      isPediatric === true
        ? PEDIATRIC_POPULATION_PATTERN.test(pop)
        : isPediatric === false
          ? ADULT_POPULATION_PATTERN.test(pop)
          : false;
    const fields = extractPosologyAutofill(posology);
    const routePart = [
      fields.routeDescription,
      posology.pharmaceuticalForm ? formatMedicationText(posology.pharmaceuticalForm) : "",
    ]
      .filter(Boolean)
      .join(" · ");
    const shortDose = truncateClinicalField(fields.doseDescription, 46);
    const labelParts = [
      pop || "Referencia",
      routePart ? `(${routePart})` : "",
      shortDose ? `— ${shortDose}` : "",
    ].filter(Boolean);

    return {
      index,
      label: truncateClinicalField(labelParts.join(" "), 96),
      posology,
      fields,
      matchesPatientAge,
    };
  });

  if (isPediatric === null) {
    return mapped;
  }

  return [
    ...mapped.filter((item) => item.matchesPatientAge),
    ...mapped.filter((item) => !item.matchesPatientAge),
  ];
}

/** Formats concentration and pharmaceutical form for monographs without posology rows. */
export function extractFormPresentationAutofill(
  form: Form,
): Pick<VademecumAutofillFields, "doseDescription" | "strength" | "dosageForm"> {
  const strength = truncateClinicalField(formatMedicationText(form.concentration), 120);
  const dosageForm = truncateClinicalField(formatMedicationText(form.pharmaceuticalForm), 120);
  const combined = [strength, dosageForm].filter(Boolean).join(" · ");
  return {
    doseDescription: truncateClinicalField(combined, 180),
    strength,
    dosageForm,
  };
}
