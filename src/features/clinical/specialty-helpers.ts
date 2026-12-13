import type {
  DentalFindingKind,
  DentalFindingState,
  DentalFindingStatus,
  DentalSurface,
  DentalTreatmentKind,
  DentalTreatmentState,
  DentalTreatmentStatus,
  EntityView,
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
  dentistry: "Odontología",
  pediatrics: "Pediatría",
};

export const DENTAL_FINDING_KIND_LABELS: Record<DentalFindingKind, string> = {
  healthy: "Sana",
  caries: "Caries",
  missing: "Ausente",
  filling: "Restauración",
  crown: "Corona",
  fracture: "Fractura",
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
};

export const DENTAL_TREATMENT_KIND_LABELS: Record<DentalTreatmentKind, string> = {
  cleaning: "Limpieza",
  filling: "Restauración",
  crown: "Corona",
  extraction: "Extracción",
  other: "Otra",
};

export const DENTAL_TREATMENT_STATUS_LABELS: Record<DentalTreatmentStatus, string> = {
  planned: "Planificada",
  performed: "Realizada",
};

export type DentitionMode = "permanent" | "temporary";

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
    { quadrant: 5, label: "Superior derecha", size: 5, ascending: false },
    { quadrant: 6, label: "Superior izquierda", size: 5, ascending: true },
    { quadrant: 8, label: "Inferior derecha", size: 5, ascending: false },
    { quadrant: 7, label: "Inferior izquierda", size: 5, ascending: true },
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

export function validateTemplateDraft(input: {
  name: string;
  changeNote: string;
  fields: TemplateFieldDraft[];
}):
  | {
      ok: true;
      value: {
        name: string;
        specialty: "dentistry";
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
      specialty: "dentistry",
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

export function hasDuplicateActiveDentalFinding(
  rows: EntityView<DentalFindingState>[],
  candidate: {
    toothFdi: number;
    findingKind: DentalFindingKind;
    surface: DentalSurface | null;
  },
  excludeFindingId?: string,
): boolean {
  return rows.some((row) => {
    const s = visibleOf(row);
    if (!s) return false;
    return (
      s.findingId !== excludeFindingId &&
      s.recordStatus !== "entered-in-error" &&
      s.findingStatus === "active" &&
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
