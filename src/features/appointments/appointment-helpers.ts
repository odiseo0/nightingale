import type { SpecialtyModule } from "../../shared/api/account";
import type { AppointmentStatus, ArrivalStatus } from "../../shared/api/appointments";
import type { ClinicalPermissions, EntityView } from "../../shared/api/clinical";

export interface ActiveAllergySummary {
  id: string;
  substance: string;
  confirmed: boolean;
}

export interface EncounterPreparation {
  hasLinkedEncounter: boolean;
  linkedEncounterId: string | null;
  previousEncounter: { date: string; summary: string } | null;
}

export type SecondaryAppointmentAction = "reschedule" | "attend" | "no_show" | "cancel";

export interface AppointmentActionSet {
  active: boolean;
  canConfirm: boolean;
  canStartConsultation: boolean;
  canAttend: boolean;
  canMarkNoShow: boolean;
  canReschedule: boolean;
  canCancel: boolean;
  primaryAdmin: "confirm" | "start_consultation" | "attend" | null;
  clinicalAction: "view" | "record" | null;
  secondaryActions: SecondaryAppointmentAction[];
}

export type QuickTimelineActionKind = "confirm" | "start_consultation" | "attend";

/** Acción rápida 1-clic permitida en DailyTimeline respetando la matriz cruzada D62. */
export function resolveQuickTimelineAction(input: {
  status: AppointmentStatus;
  arrivalStatus?: ArrivalStatus;
  startsAt: string;
  needsReview: boolean;
  nowMs: number;
}): QuickTimelineActionKind | null {
  if (input.needsReview) return null;
  const arrival = input.arrivalStatus ?? "not_arrived";
  const active = input.status === "scheduled" || input.status === "confirmed";
  if (!active) return null;
  if (arrival === "waiting") return "start_consultation";
  if (arrival === "in_consultation" || arrival === "checked_out") return "attend";
  if (input.status === "scheduled" && arrival === "not_arrived") return "confirm";
  const startMs = Date.parse(input.startsAt);
  if (Number.isFinite(startMs) && input.nowMs >= startMs) return "attend";
  return null;
}

function visibleStateOf(row: EntityView<unknown>): Record<string, unknown> | null {
  const raw = row.provisional?.state ?? row.accepted?.state ?? null;
  return raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
}

/** Alergias activas y no refutadas/anuladas para preparación segura de la cita. */
export function extractActiveAllergies(rows: EntityView<unknown>[]): ActiveAllergySummary[] {
  const items: ActiveAllergySummary[] = [];
  for (let index = 0; index < rows.length; index += 1) {
    const state = visibleStateOf(rows[index]);
    if (!state) continue;
    const recordStatus = state.recordStatus;
    const clinicalStatus = state.clinicalStatus;
    const verificationStatus = state.verificationStatus;
    if (recordStatus === "entered-in-error") continue;
    if (clinicalStatus !== "active") continue;
    if (verificationStatus === "refuted" || verificationStatus === "entered-in-error") continue;
    const substance = typeof state.substance === "string" && state.substance.trim()
      ? state.substance.trim()
      : typeof state.name === "string" && state.name.trim()
        ? state.name.trim()
        : "";
    if (!substance) continue;
    const id = typeof state.allergyId === "string" ? state.allergyId : `allergy-${index}`;
    items.push({
      id,
      substance,
      confirmed: verificationStatus === "confirmed",
    });
  }
  return items;
}

/** Detecta atención vinculada a la cita y la última atención previa documentada. */
export function extractEncounterPreparation(
  rows: EntityView<unknown>[],
  appointmentId: string,
  appointmentStartsAt: string,
): EncounterPreparation {
  let hasLinkedEncounter = false;
  let linkedEncounterId: string | null = null;
  let latestSortKey = "";
  let previousEncounter: { date: string; summary: string } | null = null;

  for (const row of rows) {
    const state = visibleStateOf(row);
    if (!state) continue;
    if (state.recordStatus === "entered-in-error") continue;

    if (state.appointmentId === appointmentId) {
      hasLinkedEncounter = true;
      if (typeof state.encounterId === "string") {
        linkedEncounterId = state.encounterId;
      }
      continue;
    }

    const occurredAt = typeof state.occurredAt === "string" ? state.occurredAt : "";
    const endedAt = typeof state.endedAt === "string" && state.endedAt ? state.endedAt : occurredAt;
    if (!occurredAt || !endedAt) continue;
    if (Date.parse(endedAt) >= Date.parse(appointmentStartsAt)) continue;

    if (endedAt > latestSortKey) {
      latestSortKey = endedAt;
      const reason = typeof state.reason === "string" && state.reason.trim()
        ? state.reason.trim()
        : typeof state.assessment === "string" && state.assessment.trim()
          ? state.assessment.trim()
          : "Atención clínica";
      previousEncounter = {
        date: occurredAt.slice(0, 10),
        summary: reason,
      };
    }
  }

  return { hasLinkedEncounter, linkedEncounterId, previousEncounter };
}

/** Calcula acciones administrativas y clínicas permitidas según estado, llegada, hora, margen y permisos. */
export function computeAppointmentActions(input: {
  status: AppointmentStatus;
  arrivalStatus?: ArrivalStatus;
  startsAt: string;
  noShowGraceMinutes: number;
  nowMs: number;
  canReadEncounters: boolean;
  canWriteEncounters: boolean;
  hasLinkedEncounter: boolean;
}): AppointmentActionSet {
  const arrival = input.arrivalStatus ?? "not_arrived";
  const active = input.status === "scheduled" || input.status === "confirmed";
  const startMs = Date.parse(input.startsAt);
  const hasStarted = Number.isFinite(startMs) && input.nowMs >= startMs;
  const canConfirm = input.status === "scheduled" && arrival === "not_arrived";
  const canStartConsultation = active && arrival === "waiting";
  const canAttend =
    active &&
    arrival !== "waiting" &&
    (hasStarted || arrival === "in_consultation" || arrival === "checked_out");
  const canMarkNoShow =
    active &&
    arrival === "not_arrived" &&
    Number.isFinite(startMs) &&
    input.nowMs >= startMs + input.noShowGraceMinutes * 60_000;
  const canReschedule = active && (arrival === "not_arrived" || arrival === "waiting");
  const canCancel = active && (arrival === "not_arrived" || arrival === "waiting");
  const clinicalVisitAllowed = input.status !== "cancelled" && input.status !== "no_show";

  const primaryAdmin: "confirm" | "start_consultation" | "attend" | null = canStartConsultation
    ? "start_consultation"
    : canConfirm
      ? "confirm"
      : canAttend
        ? "attend"
        : null;

  const clinicalAction: "view" | "record" | null =
    input.canReadEncounters && input.hasLinkedEncounter
      ? "view"
      : input.canWriteEncounters && clinicalVisitAllowed
        ? "record"
        : null;

  const secondaryActions: SecondaryAppointmentAction[] = [];
  if (canReschedule) secondaryActions.push("reschedule");
  if (canConfirm && canAttend) secondaryActions.push("attend");
  if (canMarkNoShow) secondaryActions.push("no_show");
  if (canCancel) secondaryActions.push("cancel");

  return {
    active,
    canConfirm,
    canStartConsultation,
    canAttend,
    canMarkNoShow,
    canReschedule,
    canCancel,
    primaryAdmin,
    clinicalAction,
    secondaryActions,
  };
}

function isMinorOn(birthDate: string | null | undefined, todayIso: string): boolean {
  if (!birthDate || !/^\d{4}-\d{2}-\d{2}/.test(birthDate) || !/^\d{4}-\d{2}-\d{2}/.test(todayIso)) {
    return false;
  }
  const by = Number(birthDate.slice(0, 4));
  const bm = Number(birthDate.slice(5, 7));
  const bd = Number(birthDate.slice(8, 10));
  const ty = Number(todayIso.slice(0, 4));
  const tm = Number(todayIso.slice(5, 7));
  const td = Number(todayIso.slice(8, 10));
  let years = ty - by;
  if (tm < bm || (tm === bm && td < bd)) years -= 1;
  return years >= 0 && years < 18;
}

/** Resuelve la ruta clínica inicial desde Agenda respetando módulos activos y permisos sin ocultar historial. */
export function resolveAppointmentClinicalSection(params: {
  enabledSpecialtyModules: SpecialtyModule[];
  permissions: ClinicalPermissions | null;
  hasLinkedEncounter: boolean;
  linkedEncounterId: string | null;
  patientBirthDate: string | null;
  todayIso: string;
}): string {
  if (params.hasLinkedEncounter && params.linkedEncounterId) {
    return `?seccion=encounters&registro=${params.linkedEncounterId}`;
  }
  const modules = new Set(params.enabledSpecialtyModules);
  const canDental =
    (modules.has("dentistry") || modules.has("pediatric_dentistry")) &&
    Boolean(params.permissions && params.permissions.specialtyTemplates !== "none");
  if (canDental) {
    return "?seccion=dental";
  }
  const canPediatric =
    (modules.has("pediatrics") || modules.has("pediatric_dentistry")) &&
    Boolean(params.permissions && params.permissions.encounters !== "none") &&
    isMinorOn(params.patientBirthDate, params.todayIso);
  if (canPediatric) {
    return "?seccion=pediatric";
  }
  return "?seccion=encounters";
}
