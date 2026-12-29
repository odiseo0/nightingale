import type {
  AgeGuidanceBand,
  CariesRiskLevel,
  CementType,
  ClinicalFollowUpSuggestion,
  DentalBranch,
  DentalFindingKind,
  DentalFindingState,
  DentalFindingStatus,
  DentalPeriodontalChartState,
  DentalSurface,
  DentalTreatmentKind,
  DentalTreatmentState,
  DentalTreatmentStatus,
  EntityView,
  EruptionStage,
  ExtractionComplexity,
  FollowUpUrgency,
  IsolationKind,
  LabClinicalStage,
  LabOrderStatus,
  OdontogramLayer,
  PediatricDentalPreventiveState,
  PeriodontalChartSummary,
  PeriodontalSiteCode,
  PeriodontalToothInput,
  SpecialtyFieldKind,
  SpecialtyRecordState,
  SpecialtyRecordValue,
  SpecialtyTemplateField,
  SpecialtyTemplateState,
  SpecialtyTemplateStatus,
} from "../../shared/api/clinical.ts";
import { formatClinicalKnownDate, isValidClinicalDate } from "./record-helpers.ts";

export const SPECIALTY_FIELD_KIND_LABELS: Record<SpecialtyFieldKind, string> = {
  text: "Texto",
  number: "Número",
  boolean: "Sí / No",
  date_partial: "Fecha (parcial o completa)",
};

export const SPECIALTY_TEMPLATE_STATUS_LABELS: Record<SpecialtyTemplateStatus, string> = {
  active: "Activa",
  retired: "Retirada",
};

export const SPECIALTY_NAME_LABELS: Record<string, string> = {
  general: "Campos personalizados",
  dentistry: "Odontología",
  pediatrics: "Pediatría",
};

export const ODONTOGRAM_LAYER_LABELS: Record<OdontogramLayer, string> = {
  preexisting: "Preexistencias",
  active_finding: "Hallazgos activos",
  performed_treatment: "Tratamientos realizados",
};

export const ODONTOGRAM_LAYER_BADGE_CODES: Record<OdontogramLayer, string> = {
  preexisting: "P",
  active_finding: "H",
  performed_treatment: "T",
};

export const DENTAL_FINDING_KIND_LABELS: Record<DentalFindingKind, string> = {
  healthy: "Sana",
  caries: "Caries",
  missing: "Ausente",
  filling: "Restauración",
  crown: "Corona",
  fracture: "Fractura",
  amalgam: "Amalgama",
  implant: "Implante",
  root_remnant: "Resto radicular",
  fistula: "Fístula",
  mobility: "Movilidad",
  periapical_lesion: "Lesión periapical",
  leaking_restoration: "Restauración filtrada",
  sealant: "Sellante",
  endodontic_treatment: "Endodoncia",
  other: "Otro",
};

export const DENTAL_FINDING_STATUS_LABELS: Record<DentalFindingStatus, string> = {
  active: "Activo",
  resolved: "Resuelto",
};

export const DENTAL_SURFACE_LABELS: Record<DentalSurface, string> = {
  vestibular: "Vestibular",
  palatina: "Palatina",
  lingual: "Lingual",
  mesial: "Mesial",
  distal: "Distal",
  oclusal: "Oclusal",
  incisal: "Incisal",
  cervical: "Cervical",
  radicular: "Radicular",
};

export const DENTAL_TREATMENT_KIND_LABELS: Record<DentalTreatmentKind, string> = {
  cleaning: "Limpieza",
  filling: "Restauración",
  crown: "Corona",
  extraction: "Extracción",
  endodontics: "Endodoncia",
  implant: "Implante",
  prophylaxis: "Profilaxis",
  periodontal_therapy: "Terapia periodontal",
  prosthesis: "Prótesis",
  sealant: "Sellante",
  orthodontics: "Ortodoncia",
  other: "Otra",
};

export const DENTAL_TREATMENT_STATUS_LABELS: Record<DentalTreatmentStatus, string> = {
  planned: "Planificada",
  performed: "Realizada",
};

export type DentitionMode = "permanent" | "temporary" | "mixed";

export interface DentalQuadrantSpec {
  quadrant: number;
  label: string;
  size: number;
  ascending: boolean;
}

export const DENTAL_QUADRANTS: Record<DentitionMode, DentalQuadrantSpec[]> = {
  permanent: [
    { quadrant: 1, label: "Superior derecha", size: 8, ascending: false },
    { quadrant: 2, label: "Superior izquierda", size: 8, ascending: true },
    { quadrant: 4, label: "Inferior derecha", size: 8, ascending: false },
    { quadrant: 3, label: "Inferior izquierda", size: 8, ascending: true },
  ],
  temporary: [
    { quadrant: 5, label: "Superior derecha (temporal)", size: 5, ascending: false },
    { quadrant: 6, label: "Superior izquierda (temporal)", size: 5, ascending: true },
    { quadrant: 8, label: "Inferior derecha (temporal)", size: 5, ascending: false },
    { quadrant: 7, label: "Inferior izquierda (temporal)", size: 5, ascending: true },
  ],
  mixed: [
    { quadrant: 1, label: "Superior derecha (permanente)", size: 8, ascending: false },
    { quadrant: 2, label: "Superior izquierda (permanente)", size: 8, ascending: true },
    { quadrant: 5, label: "Superior derecha (temporal)", size: 5, ascending: false },
    { quadrant: 6, label: "Superior izquierda (temporal)", size: 5, ascending: true },
    { quadrant: 8, label: "Inferior derecha (temporal)", size: 5, ascending: false },
    { quadrant: 7, label: "Inferior izquierda (temporal)", size: 5, ascending: true },
    { quadrant: 4, label: "Inferior derecha (permanente)", size: 8, ascending: false },
    { quadrant: 3, label: "Inferior izquierda (permanente)", size: 8, ascending: true },
  ],
};

function visibleOf<T>(row: EntityView<T>): T | null {
  return row.provisional?.state ?? row.accepted?.state ?? null;
}

export function quadrantTeeth(quadrant: number, size: number, ascending: boolean): number[] {
  return Array.from({ length: size }, (_, idx) =>
    quadrant * 10 + (ascending ? idx + 1 : size - idx),
  );
}

/** Validates FDI tooth numbers: permanent 11-18/21-28/31-38/41-48, primary 51-55/61-65/71-75/81-85. */
export function isValidToothFdi(toothFdi: number): boolean {
  if (!Number.isInteger(toothFdi)) return false;
  const quadrant = Math.floor(toothFdi / 10);
  const tooth = toothFdi % 10;
  if (quadrant >= 1 && quadrant <= 4) return tooth >= 1 && tooth <= 8;
  if (quadrant >= 5 && quadrant <= 8) return tooth >= 1 && tooth <= 5;
  return false;
}

export function dentitionForTooth(toothFdi: number): DentitionMode {
  return Math.floor(toothFdi / 10) >= 5 ? "temporary" : "permanent";
}

export function sortTemplateFields(fields: SpecialtyTemplateField[]): SpecialtyTemplateField[] {
  return [...fields].sort((a, b) => a.displayOrder - b.displayOrder);
}

export function partitionSpecialtyTemplates(rows: EntityView<SpecialtyTemplateState>[]): {
  active: EntityView<SpecialtyTemplateState>[];
  retired: EntityView<SpecialtyTemplateState>[];
} {
  const active: EntityView<SpecialtyTemplateState>[] = [];
  const retired: EntityView<SpecialtyTemplateState>[] = [];
  for (const row of rows) {
    const state = visibleOf(row);
    if (!state) continue;
    if (state.templateStatus === "retired") {
      retired.push(row);
    } else {
      active.push(row);
    }
  }
  const byName = (
    a: EntityView<SpecialtyTemplateState>,
    b: EntityView<SpecialtyTemplateState>,
  ) => (visibleOf(a)?.name ?? "").localeCompare(visibleOf(b)?.name ?? "", "es");
  active.sort(byName);
  retired.sort(byName);
  return { active, retired };
}

export function indexTemplateVersions(
  versions: SpecialtyTemplateState[],
  latestRows: EntityView<SpecialtyTemplateState>[],
): (templateId: string, templateVersion: number) => SpecialtyTemplateState | null {
  const map = new Map<string, SpecialtyTemplateState>();
  for (const v of versions) {
    map.set(`${v.templateId}:${v.version}`, v);
  }
  for (const row of latestRows) {
    const state = visibleOf(row);
    if (state) {
      const key = `${state.templateId}:${state.version}`;
      if (!map.has(key)) map.set(key, state);
    }
  }
  return (templateId: string, templateVersion: number) =>
    map.get(`${templateId}:${templateVersion}`) ?? null;
}

export interface CatalogUpdateInfo {
  templateId: string;
  installedVersion: number | null;
  remoteVersion: number;
  hasUpdate: boolean;
  remoteOnly: boolean;
}

export function findCatalogUpdates(
  localRows: EntityView<SpecialtyTemplateState>[],
  remoteItems: SpecialtyTemplateState[],
): Map<string, CatalogUpdateInfo> {
  const localById = new Map<string, number>();
  for (const row of localRows) {
    const state = visibleOf(row);
    if (state) localById.set(state.templateId, state.version);
  }
  const result = new Map<string, CatalogUpdateInfo>();
  for (const remote of remoteItems) {
    const installedVersion = localById.get(remote.templateId) ?? null;
    result.set(remote.templateId, {
      templateId: remote.templateId,
      installedVersion,
      remoteVersion: remote.version,
      hasUpdate: installedVersion !== null && remote.version > installedVersion,
      remoteOnly: installedVersion === null,
    });
  }
  return result;
}

export interface TemplateFieldDraft {
  fieldKey: string;
  label: string;
  fieldKind: SpecialtyFieldKind;
  required: boolean;
  options: string;
}

export function normalizeFieldKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

export type TemplateSpecialtyScope = "general" | "dentistry" | "pediatrics";

export function validateTemplateDraft(input: {
  name: string;
  specialty?: TemplateSpecialtyScope;
  changeNote: string;
  fields: TemplateFieldDraft[];
}):
  | {
      ok: true;
      value: {
        name: string;
        specialty: TemplateSpecialtyScope;
        changeNote: string | null;
        fields: SpecialtyTemplateField[];
      };
    }
  | { ok: false; field: string; message: string } {
  const name = input.name.trim();
  if (!name) {
    return { ok: false, field: "name", message: "Indique el nombre de la plantilla." };
  }
  if (input.fields.length === 0) {
    return {
      ok: false,
      field: "fields",
      message: "La plantilla debe incluir al menos un campo.",
    };
  }
  const keys = new Set<string>();
  const normalized: SpecialtyTemplateField[] = [];
  for (let i = 0; i < input.fields.length; i += 1) {
    const f = input.fields[i];
    const label = f.label.trim();
    if (!label) {
      return {
        ok: false,
        field: `field-${i}-label`,
        message: `El campo ${i + 1} requiere una etiqueta.`,
      };
    }
    const key = normalizeFieldKey(f.fieldKey || label);
    if (!key) {
      return {
        ok: false,
        field: `field-${i}-key`,
        message: `El campo ${i + 1} requiere una clave válida.`,
      };
    }
    if (keys.has(key)) {
      return {
        ok: false,
        field: `field-${i}-key`,
        message: `La clave "${key}" está duplicada.`,
      };
    }
    keys.add(key);
    normalized.push({
      fieldKey: key,
      label,
      fieldKind: f.fieldKind,
      displayOrder: i + 1,
      required: f.required,
      options: f.options.trim() || null,
    });
  }
  return {
    ok: true,
    value: {
      name,
      specialty: input.specialty ?? "dentistry",
      changeNote: input.changeNote.trim() || null,
      fields: normalized,
    },
  };
}

export function validateSpecialtyRecordValues(
  fields: SpecialtyTemplateField[],
  rawValues: Record<string, string>,
):
  | { ok: true; values: SpecialtyRecordValue[] }
  | { ok: false; fieldKey: string; message: string } {
  const sorted = sortTemplateFields(fields);
  const values: SpecialtyRecordValue[] = [];

  for (const field of sorted) {
    const raw = rawValues[field.fieldKey] ?? "";
    const trimmed = raw.trim();

    if (!trimmed) {
      if (field.required) {
        return {
          ok: false,
          fieldKey: field.fieldKey,
          message: `Complete el campo obligatorio "${field.label}".`,
        };
      }
      continue;
    }

    if (field.fieldKind === "text") {
      values.push({ fieldKey: field.fieldKey, valueText: trimmed });
    } else if (field.fieldKind === "number") {
      if (!/^-?\d+(?:\.\d+)?$/.test(trimmed)) {
        return {
          ok: false,
          fieldKey: field.fieldKey,
          message: `"${field.label}" debe ser un número válido (use punto decimal).`,
        };
      }
      values.push({ fieldKey: field.fieldKey, valueNumber: trimmed });
    } else if (field.fieldKind === "boolean") {
      if (trimmed !== "true" && trimmed !== "false") {
        return {
          ok: false,
          fieldKey: field.fieldKey,
          message: `Seleccione Sí o No en "${field.label}".`,
        };
      }
      values.push({ fieldKey: field.fieldKey, valueBoolean: trimmed === "true" });
    } else if (field.fieldKind === "date_partial") {
      if (!isValidClinicalDate(trimmed)) {
        return {
          ok: false,
          fieldKey: field.fieldKey,
          message: `"${field.label}" debe tener formato AAAA, AAAA-MM o AAAA-MM-DD.`,
        };
      }
      values.push({ fieldKey: field.fieldKey, valueDate: trimmed });
    }
  }

  if (values.length === 0) {
    return {
      ok: false,
      fieldKey: sorted[0]?.fieldKey ?? "values",
      message: "Registre al menos un valor en la plantilla.",
    };
  }

  return { ok: true, values };
}

export function formatSpecialtyRecordValue(
  field: SpecialtyTemplateField | undefined,
  value: SpecialtyRecordValue,
  zone: string,
): string {
  if (value.valueText !== null && value.valueText !== undefined && value.valueText !== "") {
    return value.valueText;
  }
  if (value.valueNumber !== null && value.valueNumber !== undefined && String(value.valueNumber) !== "") {
    return String(value.valueNumber);
  }
  if (value.valueBoolean === true) return "Sí";
  if (value.valueBoolean === false) return "No";
  if (value.valueDate) {
    return formatClinicalKnownDate(value.valueDate, zone);
  }
  if (field?.fieldKind === "boolean") return "Sin registrar";
  return "—";
}

export function partitionSpecialtyRecords(rows: EntityView<SpecialtyRecordState>[]): {
  valid: EntityView<SpecialtyRecordState>[];
  invalidated: EntityView<SpecialtyRecordState>[];
} {
  const valid: EntityView<SpecialtyRecordState>[] = [];
  const invalidated: EntityView<SpecialtyRecordState>[] = [];
  for (const row of rows) {
    const state = visibleOf(row);
    if (!state) continue;
    if (state.recordStatus === "entered-in-error") invalidated.push(row);
    else valid.push(row);
  }
  const byDateDesc = (
    a: EntityView<SpecialtyRecordState>,
    b: EntityView<SpecialtyRecordState>,
  ) => (visibleOf(b)?.recordedAt ?? "").localeCompare(visibleOf(a)?.recordedAt ?? "");
  valid.sort(byDateDesc);
  invalidated.sort(byDateDesc);
  return { valid, invalidated };
}

export function partitionDentalFindings(rows: EntityView<DentalFindingState>[]): {
  valid: EntityView<DentalFindingState>[];
  invalidated: EntityView<DentalFindingState>[];
} {
  const valid: EntityView<DentalFindingState>[] = [];
  const invalidated: EntityView<DentalFindingState>[] = [];
  for (const row of rows) {
    const state = visibleOf(row);
    if (!state) continue;
    if (state.recordStatus === "entered-in-error") invalidated.push(row);
    else valid.push(row);
  }
  const byStatusAndDate = (
    a: EntityView<DentalFindingState>,
    b: EntityView<DentalFindingState>,
  ) => {
    const sa = visibleOf(a);
    const sb = visibleOf(b);
    if (sa?.findingStatus !== sb?.findingStatus) {
      return sa?.findingStatus === "active" ? -1 : 1;
    }
    const da = sa?.recordedDate ?? sa?.capturedAtLocal ?? "";
    const db = sb?.recordedDate ?? sb?.capturedAtLocal ?? "";
    return db.localeCompare(da);
  };
  valid.sort(byStatusAndDate);
  invalidated.sort(byStatusAndDate);
  return { valid, invalidated };
}

export function effectiveOdontogramLayer(
  finding: Pick<DentalFindingState, "layer">,
): OdontogramLayer {
  return finding.layer ?? "active_finding";
}

export function isPreexistingFinding(
  finding: Pick<DentalFindingState, "layer">,
): boolean {
  return effectiveOdontogramLayer(finding) === "preexisting";
}

export function hasDuplicateActiveDentalFinding(
  rows: EntityView<DentalFindingState>[],
  candidate: {
    layer?: OdontogramLayer;
    toothFdi: number;
    findingKind: DentalFindingKind;
    surface: DentalSurface | null;
  },
  excludeFindingId?: string,
): boolean {
  const targetLayer = candidate.layer ?? "active_finding";
  return rows.some((row) => {
    const s = visibleOf(row);
    if (!s) return false;
    return (
      s.findingId !== excludeFindingId &&
      s.recordStatus !== "entered-in-error" &&
      s.findingStatus === "active" &&
      effectiveOdontogramLayer(s) === targetLayer &&
      s.toothFdi === candidate.toothFdi &&
      (s.surface ?? null) === candidate.surface &&
      s.findingKind === candidate.findingKind
    );
  });
}

export function partitionDentalTreatments(rows: EntityView<DentalTreatmentState>[]): {
  valid: EntityView<DentalTreatmentState>[];
  invalidated: EntityView<DentalTreatmentState>[];
} {
  const valid: EntityView<DentalTreatmentState>[] = [];
  const invalidated: EntityView<DentalTreatmentState>[] = [];
  for (const row of rows) {
    const state = visibleOf(row);
    if (!state) continue;
    if (state.recordStatus === "entered-in-error") invalidated.push(row);
    else valid.push(row);
  }
  const byOrder = (
    a: EntityView<DentalTreatmentState>,
    b: EntityView<DentalTreatmentState>,
  ) => {
    const sa = visibleOf(a);
    const sb = visibleOf(b);
    if (sa?.treatmentStatus !== sb?.treatmentStatus) {
      return sa?.treatmentStatus === "planned" ? -1 : 1;
    }
    return (sb?.performedDate ?? "").localeCompare(sa?.performedDate ?? "");
  };
  valid.sort(byOrder);
  invalidated.sort(byOrder);
  return { valid, invalidated };
}

export type SpatialDirection = "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown";

export interface SpatialRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/**
 * Modern Web Guidance `spatial-navigation` geometry selector:
 * - Edge-based direction filter (with 2px sub-pixel tolerance)
 * - Prefers candidates overlapping on the perpendicular axis
 * - Falls back to weighted `gap + 2.5 * perpendicularCenterOffset`
 * - Returns null at grid boundary so native viewport scrolling is preserved.
 */
export function pickSpatialNeighbor(
  current: SpatialRect,
  candidates: SpatialRect[],
  direction: SpatialDirection,
): number | null {
  const tol = 2;
  const curCx = (current.left + current.right) / 2;
  const curCy = (current.top + current.bottom) / 2;
  const horizontal = direction === "ArrowLeft" || direction === "ArrowRight";

  let bestAlignedIdx: number | null = null;
  let bestAlignedScore = Infinity;
  let bestAlignedPerp = Infinity;

  let bestFallbackIdx: number | null = null;
  let bestFallbackScore = Infinity;

  for (let i = 0; i < candidates.length; i += 1) {
    const cand = candidates[i];
    if (
      cand.left === current.left &&
      cand.right === current.right &&
      cand.top === current.top &&
      cand.bottom === current.bottom
    ) {
      continue;
    }

    let gap = -1;
    if (direction === "ArrowRight" && cand.left >= current.right - tol) {
      gap = Math.max(0, cand.left - current.right);
    } else if (direction === "ArrowLeft" && cand.right <= current.left + tol) {
      gap = Math.max(0, current.left - cand.right);
    } else if (direction === "ArrowDown" && cand.top >= current.bottom - tol) {
      gap = Math.max(0, cand.top - current.bottom);
    } else if (direction === "ArrowUp" && cand.bottom <= current.top + tol) {
      gap = Math.max(0, current.top - cand.bottom);
    }

    if (gap < 0) continue;

    const candCx = (cand.left + cand.right) / 2;
    const candCy = (cand.top + cand.bottom) / 2;
    const perpOffset = horizontal ? Math.abs(candCy - curCy) : Math.abs(candCx - curCx);
    const overlapsPerp = horizontal
      ? cand.bottom > current.top + tol && cand.top < current.bottom - tol
      : cand.right > current.left + tol && cand.left < current.right - tol;

    if (overlapsPerp) {
      if (
        gap < bestAlignedScore ||
        (gap === bestAlignedScore && perpOffset < bestAlignedPerp)
      ) {
        bestAlignedScore = gap;
        bestAlignedPerp = perpOffset;
        bestAlignedIdx = i;
      }
    } else {
      const score = gap + 2.5 * perpOffset;
      if (score < bestFallbackScore) {
        bestFallbackScore = score;
        bestFallbackIdx = i;
      }
    }
  }

  return bestAlignedIdx ?? bestFallbackIdx;
}

export const PERIODONTAL_SITE_ORDER: readonly PeriodontalSiteCode[] = [
  "MB",
  "B",
  "DB",
  "ML",
  "L",
  "DL",
];

export const PERIODONTAL_SITE_LABELS: Record<PeriodontalSiteCode, string> = {
  MB: "Mesio-vestibular",
  B: "Vestibular",
  DB: "Disto-vestibular",
  ML: "Mesio-lingual/palatino",
  L: "Lingual/palatino",
  DL: "Disto-lingual/palatino",
};

export const PERIODONTAL_QUADRANT_GROUPS: ReadonlyArray<{
  id: "Q1" | "Q2" | "Q4" | "Q3";
  label: string;
  teeth: readonly number[];
}> = [
  { id: "Q1", label: "C1 (18–11)", teeth: [18, 17, 16, 15, 14, 13, 12, 11] },
  { id: "Q2", label: "C2 (21–28)", teeth: [21, 22, 23, 24, 25, 26, 27, 28] },
  { id: "Q4", label: "C4 (48–41)", teeth: [48, 47, 46, 45, 44, 43, 42, 41] },
  { id: "Q3", label: "C3 (31–38)", teeth: [31, 32, 33, 34, 35, 36, 37, 38] },
];

export function computeNicMm(probingDepthMm: number, gingivalMarginMm: number): number {
  return probingDepthMm + gingivalMarginMm;
}

function roundHalfUp2(numerator: number, denominator: number): string {
  const scaled = Math.floor((Math.abs(numerator) * 200 + denominator) / (2 * denominator));
  const intPart = Math.floor(scaled / 100);
  const fracPart = String(scaled % 100).padStart(2, "0");
  return `${numerator < 0 && scaled > 0 ? "-" : ""}${intPart}.${fracPart}`;
}

export interface PeriodontalSiteDraft {
  siteCode: PeriodontalSiteCode;
  probingDepthMm: number | null;
  gingivalMarginMm: number;
  bleedingOnProbing: boolean;
  suppuration: boolean;
  plaque: boolean;
}

export interface PeriodontalToothDraft {
  toothFdi: number;
  isMissing: boolean;
  isImplant: boolean;
  mobilityGrade: number | null;
  furcationGrade: number | null;
  note: string | null;
  sites: PeriodontalSiteDraft[];
}

export function createUnprobedPeriodontalSites(): PeriodontalSiteDraft[] {
  return PERIODONTAL_SITE_ORDER.map((siteCode) => ({
    siteCode,
    probingDepthMm: null,
    gingivalMarginMm: 0,
    bleedingOnProbing: false,
    suppuration: false,
    plaque: false,
  }));
}

export function createUnprobedPeriodontalTeeth(): PeriodontalToothDraft[] {
  return PERIODONTAL_QUADRANT_GROUPS.flatMap((g) => g.teeth).map((toothFdi) => ({
    toothFdi,
    isMissing: false,
    isImplant: false,
    mobilityGrade: null,
    furcationGrade: null,
    note: null,
    sites: createUnprobedPeriodontalSites(),
  }));
}

export function cloneFromPeriodontalChart(
  chart: DentalPeriodontalChartState,
): PeriodontalToothDraft[] {
  const byFdi = new Map(chart.teeth.map((t) => [t.toothFdi, t]));
  return PERIODONTAL_QUADRANT_GROUPS.flatMap((g) => g.teeth).map((toothFdi) => {
    const found = byFdi.get(toothFdi);
    if (!found) {
      return {
        toothFdi,
        isMissing: false,
        isImplant: false,
        mobilityGrade: null,
        furcationGrade: null,
        note: null,
        sites: createUnprobedPeriodontalSites(),
      };
    }
    return {
      toothFdi: found.toothFdi,
      isMissing: found.isMissing,
      isImplant: found.isImplant,
      mobilityGrade: found.mobilityGrade,
      furcationGrade: found.furcationGrade,
      note: found.note,
      sites: found.isMissing
        ? []
        : PERIODONTAL_SITE_ORDER.map((code) => {
            const s = found.sites.find((x) => x.siteCode === code);
            return {
              siteCode: code,
              probingDepthMm: s?.probingDepthMm ?? null,
              gingivalMarginMm: s?.gingivalMarginMm ?? 0,
              bleedingOnProbing: s?.bleedingOnProbing ?? false,
              suppuration: s?.suppuration ?? false,
              plaque: s?.plaque ?? false,
            };
          }),
    };
  });
}

export function summarizePeriodontalTeethLocal(
  teeth: readonly PeriodontalToothInput[],
): PeriodontalChartSummary {
  return summarizePeriodontalDraftLocal(teeth);
}

/** Calcula el resumen periodontal en vivo solo sobre piezas ausentes o sitios sondeados (R17). */
export function summarizePeriodontalDraftLocal(
  teeth: readonly PeriodontalToothDraft[],
): PeriodontalChartSummary {
  const missingTeethCount = teeth.filter((t) => t.isMissing).length;
  const probedSites = teeth
    .filter((t) => !t.isMissing)
    .flatMap((t) => t.sites)
    .filter((s): s is PeriodontalSiteDraft & { probingDepthMm: number } => s.probingDepthMm !== null);
  const chartedTeethCount = teeth.filter(
    (t) => t.isMissing || t.sites.some((s) => s.probingDepthMm !== null),
  ).length;
  const totalSites = probedSites.length;
  const bopSitesCount = probedSites.filter((s) => s.bleedingOnProbing).length;
  const suppurationSitesCount = probedSites.filter((s) => s.suppuration).length;
  const plaqueSitesCount = probedSites.filter((s) => s.plaque).length;
  const pocketsGe4MmCount = probedSites.filter((s) => s.probingDepthMm >= 4).length;

  if (totalSites === 0) {
    return {
      chartedTeethCount,
      missingTeethCount,
      totalSites: 0,
      bopSitesCount: 0,
      bopPercent: "0.00",
      suppurationSitesCount: 0,
      plaqueSitesCount: 0,
      pocketsGe4MmCount: 0,
      maxProbingDepthMm: null,
      meanProbingDepthMm: null,
      maxNicMm: null,
      meanNicMm: null,
    };
  }

  let maxProbing = -Infinity;
  let sumProbing = 0;
  let maxNic = -Infinity;
  let sumNic = 0;
  for (const s of probedSites) {
    const nic = computeNicMm(s.probingDepthMm, s.gingivalMarginMm);
    if (s.probingDepthMm > maxProbing) maxProbing = s.probingDepthMm;
    if (nic > maxNic) maxNic = nic;
    sumProbing += s.probingDepthMm;
    sumNic += nic;
  }

  return {
    chartedTeethCount,
    missingTeethCount,
    totalSites,
    bopSitesCount,
    bopPercent: roundHalfUp2(bopSitesCount * 100, totalSites),
    suppurationSitesCount,
    plaqueSitesCount,
    pocketsGe4MmCount,
    maxProbingDepthMm: maxProbing,
    meanProbingDepthMm: roundHalfUp2(sumProbing, totalSites),
    maxNicMm: maxNic,
    meanNicMm: roundHalfUp2(sumNic, totalSites),
  };
}

/** Filtra el borrador periodontal antes de enviar: omite piezas no sondeadas (R17) y exige 6 sitios completos por pieza presente incluida. */
export function buildPeriodontalPayloadTeeth(
  teeth: readonly PeriodontalToothDraft[],
):
  | { ok: true; teeth: PeriodontalToothInput[] }
  | { ok: false; error: string; incompleteTeeth: number[] } {
  const out: PeriodontalToothInput[] = [];
  const incompleteTeeth: number[] = [];

  for (const tooth of teeth) {
    if (tooth.isMissing) {
      out.push({
        toothFdi: tooth.toothFdi,
        isMissing: true,
        isImplant: false,
        mobilityGrade: null,
        furcationGrade: null,
        note: tooth.note,
        sites: [],
      });
      continue;
    }

    const probedCount = tooth.sites.filter((s) => s.probingDepthMm !== null).length;
    const hasAnnotation =
      tooth.isImplant ||
      tooth.mobilityGrade !== null ||
      tooth.furcationGrade !== null ||
      Boolean(tooth.note?.trim()) ||
      tooth.sites.some(
        (s) => s.bleedingOnProbing || s.suppuration || s.plaque || s.gingivalMarginMm !== 0,
      );

    if (probedCount === 0 && !hasAnnotation) {
      continue;
    }
    if (probedCount !== 6) {
      incompleteTeeth.push(tooth.toothFdi);
      continue;
    }
    const orderedSites = PERIODONTAL_SITE_ORDER.map((code) => {
      const s = tooth.sites.find((item) => item.siteCode === code);
      return {
        siteCode: code,
        probingDepthMm: s!.probingDepthMm!,
        gingivalMarginMm: s!.gingivalMarginMm,
        bleedingOnProbing: s!.bleedingOnProbing,
        suppuration: s!.suppuration,
        plaque: s!.plaque,
      };
    });
    out.push({
      toothFdi: tooth.toothFdi,
      isMissing: false,
      isImplant: tooth.isImplant,
      mobilityGrade: tooth.mobilityGrade,
      furcationGrade: tooth.furcationGrade,
      note: tooth.note,
      sites: orderedSites,
    });
  }

  if (incompleteTeeth.length > 0) {
    return {
      ok: false,
      incompleteTeeth,
      error: `Completa los 6 sitios de sondaje (PS) en las piezas iniciadas: ${incompleteTeeth.join(", ")} (o quita sus marcas / márcalas como ausentes).`,
    };
  }
  if (out.length === 0) {
    return {
      ok: false,
      incompleteTeeth: [],
      error: "Sondea los 6 sitios de al menos una pieza o marca piezas ausentes antes de guardar.",
    };
  }
  return { ok: true, teeth: out };
}

/** Detecta piezas permanentes (11–48) marcadas como ausentes o implantes activos en el odontograma. */
export function extractOdontogramPerioSuggestions(
  rows: readonly EntityView<DentalFindingState>[],
): { missingFdis: number[]; implantFdis: number[] } {
  const missing = new Set<number>();
  const implants = new Set<number>();
  for (const row of rows) {
    const f = visibleOf(row);
    if (!f || f.recordStatus === "entered-in-error" || f.findingStatus !== "active") continue;
    if (dentitionForTooth(f.toothFdi) !== "permanent") continue;
    if (f.findingKind === "missing") missing.add(f.toothFdi);
    else if (f.findingKind === "implant") implants.add(f.toothFdi);
  }
  for (const fdi of missing) implants.delete(fdi);
  return {
    missingFdis: [...missing].sort((a, b) => a - b),
    implantFdis: [...implants].sort((a, b) => a - b),
  };
}

export function isFdiInListInput(raw: string, toothFdi: number): boolean {
  if (!isValidToothFdi(toothFdi)) return false;
  return raw
    .split(/[,\s;]+/)
    .some((token) => {
      const trimmed = token.trim();
      if (!trimmed) return false;
      const num = Number(trimmed);
      return Number.isInteger(num) && num === toothFdi;
    });
}

export function toggleFdiInListInput(raw: string, toothFdi: number): string {
  const tokens = raw
    .split(/[,\s;]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  const parsed = new Set<number>();
  const extra: string[] = [];
  for (const token of tokens) {
    const num = Number(token);
    if (Number.isInteger(num) && isValidToothFdi(num)) {
      parsed.add(num);
    } else {
      extra.push(token);
    }
  }
  if (parsed.has(toothFdi)) parsed.delete(toothFdi);
  else parsed.add(toothFdi);
  const ordered = [...parsed].sort((a, b) => a - b).map(String);
  return [...ordered, ...extra].join(", ");
}

/**
 * Keyboard auto-advance oracle for 6-site probing capture:
 * - Single digit `0` or `2`..`9` is unambiguous (max probing depth is 15mm),
 *   so advance immediately to the next site.
 * - `1` waits for a possible second digit (`10`..`15`), advancing only when
 *   a 2-digit value (`10`..`15`) has been typed.
 */
export function shouldAutoAdvanceProbing(rawValue: string): boolean {
  const trimmed = rawValue.trim();
  if (!/^\d{1,2}$/.test(trimmed)) return false;
  const num = Number(trimmed);
  if (num < 0 || num > 15) return false;
  if (trimmed.length === 1) {
    return trimmed !== "1";
  }
  return trimmed.length === 2;
}

export function nextPeriodontalSiteTarget(
  teeth: readonly Pick<PeriodontalToothInput, "toothFdi" | "isMissing">[],
  currentToothFdi: number,
  currentSiteCode: PeriodontalSiteCode,
): { toothFdi: number; siteCode: PeriodontalSiteCode } | null {
  const siteIdx = PERIODONTAL_SITE_ORDER.indexOf(currentSiteCode);
  if (siteIdx === -1) return null;
  if (siteIdx + 1 < PERIODONTAL_SITE_ORDER.length) {
    return {
      toothFdi: currentToothFdi,
      siteCode: PERIODONTAL_SITE_ORDER[siteIdx + 1],
    };
  }
  const toothIdx = teeth.findIndex((t) => t.toothFdi === currentToothFdi);
  if (toothIdx === -1) return null;
  for (let i = toothIdx + 1; i < teeth.length; i += 1) {
    if (!teeth[i].isMissing) {
      return {
        toothFdi: teeth[i].toothFdi,
        siteCode: PERIODONTAL_SITE_ORDER[0],
      };
    }
  }
  return null;
}

export const DENTAL_BRANCH_LABELS: Record<DentalBranch, string> = {
  operative: "Operatoria",
  endodontics: "Endodoncia",
  surgery_extraction: "Cirugía / Exodoncia",
  rehabilitation_implants: "Rehabilitación / Implantes",
  periodontics: "Periodoncia",
  orthodontics: "Ortodoncia",
  general: "General",
};

export const ISOLATION_KIND_LABELS: Record<IsolationKind, string> = {
  absolute_rubber_dam: "Absoluto (dique de goma)",
  relative: "Relativo",
  none: "Sin aislamiento",
};

export const EXTRACTION_COMPLEXITY_LABELS: Record<ExtractionComplexity, string> = {
  simple: "Simple",
  complex: "Compleja",
};

export const CEMENT_TYPE_LABELS: Record<CementType, string> = {
  provisional: "Provisional",
  definitive: "Definitivo",
};

export const LAB_CLINICAL_STAGE_LABELS: Record<LabClinicalStage, string> = {
  structure_try_in: "Prueba de estructura",
  esthetic_try_in: "Prueba estética",
  final_cementation: "Cementado final",
};

export const LAB_ORDER_STATUS_LABELS: Record<LabOrderStatus, string> = {
  ordered: "Solicitada",
  sent_to_lab: "Enviada a laboratorio",
  received_from_lab: "Recibida del laboratorio",
  try_in_completed: "Prueba realizada",
  cemented: "Cementada",
  cancelled: "Cancelada",
};

export function parseFdiListInput(raw: string): number[] | null {
  const tokens = raw
    .split(/[,\s;]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  if (tokens.length === 0) return null;
  const out: number[] = [];
  const seen = new Set<number>();
  for (const token of tokens) {
    const num = Number(token);
    if (!Number.isInteger(num) || !isValidToothFdi(num) || seen.has(num)) {
      return null;
    }
    seen.add(num);
    out.push(num);
  }
  return out;
}

export const CARIES_RISK_LABELS: Record<CariesRiskLevel, string> = {
  low: "Bajo",
  moderate: "Moderado",
  high: "Alto",
};

export const ERUPTION_STAGE_LABELS: Record<EruptionStage, string> = {
  pre_eruption: "Pre-erupción",
  primary: "Temporal",
  mixed: "Mixta",
  permanent: "Permanente",
};

export const AGE_GUIDANCE_BAND_LABELS: Record<AgeGuidanceBand, string> = {
  "0_12m": "0–12 meses",
  "1_3y": "1–3 años",
  "3_6y": "3–6 años",
  "6_12y": "6–12 años",
  "12_18y": "12–18 años",
};

export function isValidPrimaryToothFdi(toothFdi: number): boolean {
  if (!Number.isInteger(toothFdi)) return false;
  const quadrant = Math.trunc(toothFdi / 10);
  const tooth = toothFdi % 10;
  return quadrant >= 5 && quadrant <= 8 && tooth >= 1 && tooth <= 5;
}

export function parseFdiTeethInput(
  raw: string,
  primaryOnly = false,
): { ok: true; teeth: number[] } | { ok: false; invalidToken: string } {
  const tokens = raw
    .split(/[,\s;]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  if (tokens.length === 0) {
    return { ok: true, teeth: [] };
  }
  const teeth: number[] = [];
  const seen = new Set<number>();
  for (const token of tokens) {
    const num = Number(token);
    const valid = primaryOnly ? isValidPrimaryToothFdi(num) : isValidToothFdi(num);
    if (!Number.isInteger(num) || !valid || seen.has(num)) {
      return { ok: false, invalidToken: token };
    }
    seen.add(num);
    teeth.push(num);
  }
  return { ok: true, teeth };
}

export function partitionPediatricDentalPreventive(
  rows: EntityView<PediatricDentalPreventiveState>[],
): {
  valid: EntityView<PediatricDentalPreventiveState>[];
  invalidated: EntityView<PediatricDentalPreventiveState>[];
} {
  const valid: EntityView<PediatricDentalPreventiveState>[] = [];
  const invalidated: EntityView<PediatricDentalPreventiveState>[] = [];
  for (const row of rows) {
    const state = visibleOf(row);
    if (!state) continue;
    if (state.recordStatus === "entered-in-error") invalidated.push(row);
    else valid.push(row);
  }
  const byNewest = (
    a: EntityView<PediatricDentalPreventiveState>,
    b: EntityView<PediatricDentalPreventiveState>,
  ) => (visibleOf(b)?.recordedAt ?? "").localeCompare(visibleOf(a)?.recordedAt ?? "");
  valid.sort(byNewest);
  invalidated.sort(byNewest);
  return { valid, invalidated };
}

export const FOLLOW_UP_URGENCY_META: Record<
  FollowUpUrgency,
  { label: string; tone: "red" | "amber" | "blue" }
> = {
  overdue: { label: "Atrasado", tone: "red" },
  upcoming: { label: "Próximo", tone: "amber" },
  routine: { label: "Control", tone: "blue" },
};

/** Construye un enlace a borrador editable en Agenda usando únicamente etiqueta neutra y fecha tentativa. */
export function buildFollowUpBookingHref(
  patientId: string,
  suggestion: Pick<ClinicalFollowUpSuggestion, "suggestedDate" | "neutralBookingLabel">,
): string {
  const params = new URLSearchParams({
    paciente: patientId,
    fecha: suggestion.suggestedDate,
    motivo: suggestion.neutralBookingLabel,
    origen: "clinica",
  });
  return `/cita/nueva?${params.toString()}`;
}

export interface DentalSessionFormDraft {
  patientId: string;
  encounterId: string | null;
  carePlanId: string | null;
  sessionAt: string;
  branch: DentalBranch;
  teethFdi: number[];
  anestheticDrug: string;
  anesthesiaCarpules: string;
  isolationKind: IsolationKind | "";
  adhesiveSystem: string;
  resinShade: string;
  canalCount: string;
  workingLengthMm: string;
  irrigant: string;
  extractionComplexity: ExtractionComplexity | "";
  sutureMaterial: string;
  implantBrand: string;
  cementType: CementType | "";
  postOpBitePrecaution: boolean;
  postOpExtractionCare: boolean;
  postOpWhiteDiet: boolean;
  postOpNotes: string;
  capturedAtLocal: string;
}

export function buildDentalSessionPayload(draft: DentalSessionFormDraft) {
  const isOperative = draft.branch === "operative";
  const isEndo = draft.branch === "endodontics";
  const isSurgery = draft.branch === "surgery_extraction";
  const isRehab = draft.branch === "rehabilitation_implants";
  const canalNum = draft.canalCount.trim() ? Number(draft.canalCount.trim()) : null;
  return {
    patientId: draft.patientId,
    encounterId: draft.encounterId,
    carePlanId: draft.carePlanId,
    sessionAt: draft.sessionAt,
    branch: draft.branch,
    teethFdi: draft.teethFdi,
    anestheticDrug: draft.anestheticDrug.trim() || null,
    anesthesiaCarpules: draft.anesthesiaCarpules.trim() || null,
    isolationKind: draft.isolationKind || null,
    adhesiveSystem: isOperative ? draft.adhesiveSystem.trim() || null : null,
    resinShade: isOperative ? draft.resinShade.trim() || null : null,
    canalCount: isEndo && canalNum !== null && Number.isFinite(canalNum) ? canalNum : null,
    workingLengthMm: isEndo ? draft.workingLengthMm.trim() || null : null,
    irrigant: isEndo ? draft.irrigant.trim() || null : null,
    extractionComplexity: isSurgery ? draft.extractionComplexity || null : null,
    sutureMaterial: isSurgery ? draft.sutureMaterial.trim() || null : null,
    implantBrand: isRehab ? draft.implantBrand.trim() || null : null,
    cementType: isRehab ? draft.cementType || null : null,
    postOpBitePrecaution: draft.postOpBitePrecaution,
    postOpExtractionCare: draft.postOpExtractionCare,
    postOpWhiteDiet: draft.postOpWhiteDiet,
    postOpNotes: draft.postOpNotes.trim() || null,
    capturedAtLocal: draft.capturedAtLocal,
  };
}
