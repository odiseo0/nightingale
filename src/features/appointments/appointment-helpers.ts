import type { AppointmentStatus } from "../../shared/api/appointments";
import type { EntityView } from "../../shared/api/clinical";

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
  canAttend: boolean;
  canMarkNoShow: boolean;
  canReschedule: boolean;
  canCancel: boolean;
  primaryAdmin: "confirm" | "attend" | null;
  clinicalAction: "view" | "record" | null;
  secondaryActions: SecondaryAppointmentAction[];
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

/** Calcula acciones administrativas y clínicas permitidas según estado, hora, margen y permisos. */
export function computeAppointmentActions(input: {
  status: AppointmentStatus;
  startsAt: string;
  noShowGraceMinutes: number;
  nowMs: number;
  canReadEncounters: boolean;
  canWriteEncounters: boolean;
  hasLinkedEncounter: boolean;
}): AppointmentActionSet {
  const active = input.status === "scheduled" || input.status === "confirmed";
  const startMs = Date.parse(input.startsAt);
  const hasStarted = Number.isFinite(startMs) && input.nowMs >= startMs;
  const canConfirm = input.status === "scheduled";
  const canAttend = active && hasStarted;
  const canMarkNoShow =
    active && Number.isFinite(startMs) && input.nowMs >= startMs + input.noShowGraceMinutes * 60_000;
  const clinicalVisitAllowed = input.status !== "cancelled" && input.status !== "no_show";

  const primaryAdmin: "confirm" | "attend" | null = canConfirm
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
  if (active) {
    secondaryActions.push("reschedule");
    if (canConfirm && canAttend) secondaryActions.push("attend");
    if (canMarkNoShow) secondaryActions.push("no_show");
    secondaryActions.push("cancel");
  }

  return {
    active,
    canConfirm,
    canAttend,
    canMarkNoShow,
    canReschedule: active,
    canCancel: active,
    primaryAdmin,
    clinicalAction,
    secondaryActions,
  };
}
