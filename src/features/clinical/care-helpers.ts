import type {
  AlternativeLabel,
  CarePlanActionState,
  CarePlanGoalKind,
  CarePlanReviewState,
  CarePlanState,
  CarePlanStatus,
  ClinicalLifecycleStatus,
  DeclaredMedicationState,
  EntityView,
  GoalEvaluationStatus,
  MedicationCategory,
  MedicationReviewStatus,
  MedicationSourceType,
  TreatmentPhase,
} from "../../shared/api/clinical.ts";
import { isValidClinicalDate } from "./record-helpers.ts";

export const MEDICATION_SOURCE_LABELS: Record<MedicationSourceType, string> = {
  patient: "Paciente",
  caregiver: "Persona cuidadora",
  other_professional: "Otro profesional",
  document: "Documento",
};

export const MEDICATION_REVIEW_LABELS: Record<MedicationReviewStatus, string> = {
  declared: "Pendiente de revisión",
  reviewed: "Revisado",
};

export const MEDICATION_CATEGORY_LABELS: Record<MedicationCategory, string> = {
  prescription: "Recetado",
  otc: "Venta libre (OTC)",
  herbal_supplement: "Herbal / suplemento",
  unknown: "Sin especificar",
};

export function validateMedicationDates(
  startDate: string,
  endDate: string,
): { ok: true; start: string | null; end: string | null } | { ok: false; error: string } {
  const start = startDate.trim();
  const end = endDate.trim();
  if (start && !isValidClinicalDate(start)) {
    return {
      ok: false,
      error: "Escribe una fecha de inicio válida: AAAA, AAAA-MM o AAAA-MM-DD.",
    };
  }
  if (end && !isValidClinicalDate(end)) {
    return {
      ok: false,
      error: "Escribe una fecha de fin válida: AAAA, AAAA-MM o AAAA-MM-DD.",
    };
  }
  if (start && end) {
    const precision = Math.min(start.length, end.length);
    if (start.slice(0, precision) > end.slice(0, precision)) {
      return {
        ok: false,
        error: "La fecha de fin debe ser igual o posterior a la de inicio.",
      };
    }
  }
  return { ok: true, start: start || null, end: end || null };
}

export function partitionDeclaredMedications(
  rows: EntityView<DeclaredMedicationState>[],
): {
  pending: EntityView<DeclaredMedicationState>[];
  reviewed: EntityView<DeclaredMedicationState>[];
} {
  const pending: EntityView<DeclaredMedicationState>[] = [];
  const reviewed: EntityView<DeclaredMedicationState>[] = [];
  for (const row of rows) {
    const state = row.provisional?.state ?? row.accepted?.state ?? null;
    if (!state || state.recordStatus === "entered-in-error") continue;
    if (state.reviewStatus === "reviewed") {
      reviewed.push(row);
    } else {
      pending.push(row);
    }
  }
  return { pending, reviewed };
}

export interface MedicationInstructionEntry {
  name: string;
  instructions: string;
  author?: string;
  recordedAt?: string;
}

const INSTRUCTIONS_MARKER = "[Indicaciones de medicación]";

export function parseEncounterIndications(raw: string | null | undefined): {
  generalIndications: string;
  medicationInstructions: MedicationInstructionEntry[];
} {
  if (!raw || !raw.trim()) {
    return { generalIndications: "", medicationInstructions: [] };
  }
  const idx = raw.indexOf(INSTRUCTIONS_MARKER);
  if (idx < 0) {
    return { generalIndications: raw.trim(), medicationInstructions: [] };
  }
  const generalIndications = raw.slice(0, idx).trim();
  const block = raw.slice(idx + INSTRUCTIONS_MARKER.length).trim();
  if (!block) {
    return { generalIndications, medicationInstructions: [] };
  }

  const entries: MedicationInstructionEntry[] = [];
  for (const line of block.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("- ")) continue;
    try {
      const parsed = JSON.parse(trimmed.slice(2)) as Partial<MedicationInstructionEntry>;
      if (
        typeof parsed.name === "string" &&
        parsed.name.trim() &&
        typeof parsed.instructions === "string" &&
        parsed.instructions.trim()
      ) {
        entries.push({
          name: parsed.name.trim(),
          instructions: parsed.instructions.trim(),
          ...(typeof parsed.author === "string" && parsed.author.trim()
            ? { author: parsed.author.trim() }
            : {}),
          ...(typeof parsed.recordedAt === "string" && parsed.recordedAt.trim()
            ? { recordedAt: parsed.recordedAt.trim() }
            : {}),
        });
      }
    } catch {
      /* ignore malformed line */
    }
  }
  return { generalIndications, medicationInstructions: entries };
}

export function serializeEncounterIndications(
  generalIndications: string,
  instructions: MedicationInstructionEntry[],
): string | null {
  const general = generalIndications.trim();
  const clean = instructions
    .map((entry) => ({
      name: entry.name.trim(),
      instructions: entry.instructions.trim(),
      ...(entry.author?.trim() ? { author: entry.author.trim() } : {}),
      ...(entry.recordedAt?.trim() ? { recordedAt: entry.recordedAt.trim() } : {}),
    }))
    .filter((entry) => entry.name && entry.instructions);

  if (!general && clean.length === 0) return null;
  if (clean.length === 0) return general;

  const serializedEntries = clean.map((entry) => `- ${JSON.stringify(entry)}`).join("\n");
  return [general, `${INSTRUCTIONS_MARKER}\n${serializedEntries}`]
    .filter(Boolean)
    .join("\n\n");
}

export function formatMedicationInstructionsSummary(
  entries: MedicationInstructionEntry[],
): string {
  return entries.map((item) => `${item.name}\n${item.instructions}`).join("\n\n");
}

export const CARE_PLAN_STATUS_LABELS: Record<CarePlanStatus, string> = {
  active: "Activo",
  suspended: "Suspendido",
  closed: "Cerrado",
  cancelled: "Cancelado",
};

export const CARE_GOAL_KIND_LABELS: Record<CarePlanGoalKind, string> = {
  narrative: "Narrativo",
  measurable: "Medible",
};

export const CARE_GOAL_EVALUATION_LABELS: Record<GoalEvaluationStatus, string> = {
  pending: "Pendiente de evaluación",
  achieved: "Alcanzado",
  not_achieved: "No alcanzado",
};

export function isCarePlanClosed(plan: CarePlanState): boolean {
  return (
    plan.recordStatus === "entered-in-error" ||
    plan.planStatus === "closed" ||
    plan.planStatus === "cancelled"
  );
}

export function partitionCarePlans(rows: EntityView<CarePlanState>[]): {
  open: EntityView<CarePlanState>[];
  past: EntityView<CarePlanState>[];
} {
  const open: EntityView<CarePlanState>[] = [];
  const past: EntityView<CarePlanState>[] = [];
  for (const row of rows) {
    const state = row.provisional?.state ?? row.accepted?.state ?? null;
    if (!state || state.recordStatus === "entered-in-error") continue;
    if (isCarePlanClosed(state)) {
      past.push(row);
    } else {
      open.push(row);
    }
  }
  return { open, past };
}

export function partitionCareActions(rows: EntityView<CarePlanActionState>[]): {
  pending: EntityView<CarePlanActionState>[];
  completed: EntityView<CarePlanActionState>[];
} {
  const pending: EntityView<CarePlanActionState>[] = [];
  const completed: EntityView<CarePlanActionState>[] = [];
  for (const row of rows) {
    const state = row.provisional?.state ?? row.accepted?.state ?? null;
    if (!state || state.recordStatus === "entered-in-error") continue;
    if (state.completionStatus === "completed") {
      completed.push(row);
    } else {
      pending.push(row);
    }
  }
  pending.sort((a, b) => {
    const sa = (a.provisional?.state ?? a.accepted?.state)?.dueDate ?? "\uffff";
    const sb = (b.provisional?.state ?? b.accepted?.state)?.dueDate ?? "\uffff";
    return sa.localeCompare(sb);
  });
  completed.sort((a, b) => {
    const sa = (a.provisional?.state ?? a.accepted?.state)?.completedAt ?? "";
    const sb = (b.provisional?.state ?? b.accepted?.state)?.completedAt ?? "";
    return sb.localeCompare(sa);
  });
  return { pending, completed };
}

export function sortCareReviews(
  rows: EntityView<CarePlanReviewState>[],
): EntityView<CarePlanReviewState>[] {
  return rows
    .filter((row) => {
      const state = row.provisional?.state ?? row.accepted?.state ?? null;
      return state !== null && state.recordStatus !== "entered-in-error";
    })
    .sort((a, b) => {
      const sa = (a.provisional?.state ?? a.accepted?.state)?.reviewedAt ?? "";
      const sb = (b.provisional?.state ?? b.accepted?.state)?.reviewedAt ?? "";
      return sb.localeCompare(sa);
    });
}

export const TREATMENT_PHASE_LABELS: Record<TreatmentPhase, string> = {
  "1_urgency": "Fase 1 · Urgencia",
  "2_hygienic_periodontal": "Fase 2 · Higiénica / Periodontal",
  "3_restorative_endodontic": "Fase 3 · Restauradora / Endodóntica",
  "4_rehabilitation_prosthetic_orthodontic": "Fase 4 · Rehabilitación / Ortodoncia",
  "5_maintenance": "Fase 5 · Mantenimiento",
};

export const CLINICAL_LIFECYCLE_LABELS: Record<ClinicalLifecycleStatus, string> = {
  proposed: "Propuesto",
  approved: "Aprobado",
  in_progress_provisional: "En curso (provisional)",
  completed: "Completado",
  interrupted: "Interrumpido",
};

export const ALTERNATIVE_LABEL_LABELS: Record<AlternativeLabel, string> = {
  plan_a: "Plan A",
  plan_b: "Plan B",
  plan_c: "Plan C",
};

function dueDateEndIso(value: string): string {
  const parts = value.split("-").map(Number);
  if (parts.length === 1 && Number.isInteger(parts[0])) {
    return `${String(parts[0]).padStart(4, "0")}-12-31`;
  }
  if (parts.length === 2 && Number.isInteger(parts[0]) && Number.isInteger(parts[1])) {
    const lastDay = new Date(Date.UTC(parts[0], parts[1], 0)).getUTCDate();
    return `${String(parts[0]).padStart(4, "0")}-${String(parts[1]).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
  }
  return value;
}

export function isProvisionalOverdueLocal(
  plan: Pick<
    CarePlanState,
    "clinicalLifecycleStatus" | "provisionalDueDate" | "isProvisionalOverdue"
  >,
  todayIso: string = new Date().toISOString().slice(0, 10),
): boolean {
  if (plan.clinicalLifecycleStatus !== "in_progress_provisional") return false;
  if (!plan.provisionalDueDate) return Boolean(plan.isProvisionalOverdue);
  return dueDateEndIso(plan.provisionalDueDate) < todayIso;
}

export function groupPlanAlternatives(
  rows: EntityView<CarePlanState>[],
  groupId: string | null | undefined,
): CarePlanState[] {
  if (!groupId) return [];
  const items: CarePlanState[] = [];
  for (const row of rows) {
    const state = row.provisional?.state ?? row.accepted?.state ?? null;
    if (
      state &&
      state.recordStatus !== "entered-in-error" &&
      state.alternativeGroupId === groupId
    ) {
      items.push(state);
    }
  }
  return items.sort((a, b) =>
    (a.alternativeLabel ?? "zzz").localeCompare(b.alternativeLabel ?? "zzz"),
  );
}
