import type { SpecialtyModule } from "../../shared/api/account";
import type {
  AppointmentState,
  ArrivalStatus,
  EntityRow,
} from "../../shared/api/appointments";
import type {
  ChargeView,
  LocalChargeDraftView,
} from "../../shared/api/billing";

export type QueueFilter = "all" | ArrivalStatus;

export interface PassiveConfirmationEntry {
  label: string;
  channelHint?: string | null;
  status?: "confirmed" | "unconfirmed";
}

export interface PassiveConfirmationChip {
  status: "confirmed" | "unconfirmed";
  label: string;
  channelHint: string | null;
}

export type QueueBillingKind = "ready" | "draft" | "billed" | "paid";

export interface QueueBillingBadge {
  kind: QueueBillingKind;
  label: string;
  tone: "amber" | "neutral" | "blue" | "green";
}

export interface DailyQueueItem {
  row: EntityRow<AppointmentState>;
  state: AppointmentState;
  queueBucket: ArrivalStatus;
  isSoloCompleted: boolean;
  waitingMinutes: number | null;
  consultationMinutes: number | null;
}

export interface DailyQueueCounts {
  total: number;
  notArrived: number;
  waiting: number;
  inConsultation: number;
  checkedOut: number;
}

export interface DailyQueueSummary {
  items: DailyQueueItem[];
  counts: DailyQueueCounts;
}

const ARRIVAL_SORT_RANK: Record<ArrivalStatus, number> = {
  waiting: 0,
  in_consultation: 1,
  not_arrived: 2,
  checked_out: 3,
};

function isSoloDoctorCompleted(state: AppointmentState): boolean {
  return state.status === "completed" && state.arrivalStatus === "not_arrived";
}

function effectiveQueueBucket(state: AppointmentState): ArrivalStatus {
  return isSoloDoctorCompleted(state) ? "checked_out" : state.arrivalStatus;
}

function elapsedWholeMinutes(fromIso: string | null | undefined, nowMs: number): number | null {
  if (!fromIso) return null;
  const startedMs = Date.parse(fromIso);
  if (!Number.isFinite(startedMs)) return null;
  const diff = Math.floor((nowMs - startedMs) / 60_000);
  return Math.max(0, diff);
}

/** Formatea minutos de espera/atención para lectura compacta con `tabular-nums`. */
export function formatWaitMinutes(minutes: number | null): string {
  if (minutes === null || !Number.isFinite(minutes)) return "";
  if (minutes < 1) return "< 1 min";
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return `${hours} h ${String(rest).padStart(2, "0")} min`;
}

/**
 * Construye la cola operativa del día sin incluir citas canceladas ni ausencias.
 * No lee ni expone ningún dato clínico.
 */
export function buildDailyQueue(
  rows: EntityRow<AppointmentState>[],
  nowMs: number,
  filter: QueueFilter = "all",
): DailyQueueSummary {
  const counts: DailyQueueCounts = {
    total: 0,
    notArrived: 0,
    waiting: 0,
    inConsultation: 0,
    checkedOut: 0,
  };
  const allItems: DailyQueueItem[] = [];

  for (const row of rows) {
    const state = row.provisional?.state ?? row.accepted?.state ?? null;
    if (!state) continue;
    if (state.status === "cancelled" || state.status === "no_show") continue;

    const soloCompleted = isSoloDoctorCompleted(state);
    const queueBucket = effectiveQueueBucket(state);

    counts.total += 1;
    switch (queueBucket) {
      case "waiting":
        counts.waiting += 1;
        break;
      case "in_consultation":
        counts.inConsultation += 1;
        break;
      case "checked_out":
        counts.checkedOut += 1;
        break;
      default:
        counts.notArrived += 1;
        break;
    }

    if (filter !== "all" && queueBucket !== filter) continue;

    allItems.push({
      row,
      state,
      queueBucket,
      isSoloCompleted: soloCompleted,
      waitingMinutes:
        queueBucket === "waiting" ? elapsedWholeMinutes(state.arrivedAt, nowMs) : null,
      consultationMinutes:
        queueBucket === "in_consultation"
          ? elapsedWholeMinutes(state.consultationStartedAt, nowMs)
          : null,
    });
  }

  allItems.sort((a, b) => {
    const rankDiff =
      (ARRIVAL_SORT_RANK[a.queueBucket] ?? 9) -
      (ARRIVAL_SORT_RANK[b.queueBucket] ?? 9);
    if (rankDiff !== 0) return rankDiff;

    if (a.queueBucket === "waiting") {
      const waitA = a.waitingMinutes ?? -1;
      const waitB = b.waitingMinutes ?? -1;
      if (waitA !== waitB) return waitB - waitA;
    }

    if (a.queueBucket === "checked_out") {
      const outA = Date.parse(a.state.checkedOutAt ?? a.state.endsAt) || 0;
      const outB = Date.parse(b.state.checkedOutAt ?? b.state.endsAt) || 0;
      if (outA !== outB) return outB - outA;
    }

    const startA = Date.parse(a.state.startsAt) || 0;
    const startB = Date.parse(b.state.startsAt) || 0;
    if (startA !== startB) return startA - startB;
    return a.state.appointmentId.localeCompare(b.state.appointmentId);
  });

  return { items: allItems, counts };
}

/**
 * Relevo financiero local-first (D25): devuelve `null` estrictamente si el actor
 * no posee `billing_read = granted`.
 */
export function resolveQueueBillingStatus(input: {
  appointment: AppointmentState;
  billingRead: boolean;
  charges: ChargeView[];
  drafts: LocalChargeDraftView[];
}): QueueBillingBadge | null {
  if (!input.billingRead) return null;

  const apptId = input.appointment.appointmentId;
  const activeCharges = input.charges.filter(
    (c) => c.appointmentId === apptId && c.status !== "cancelled",
  );
  const issued = activeCharges.filter((c) => c.status === "issued");

  if (issued.length > 0) {
    const allPaid = issued.every((c) => c.balance.state === "paid");
    if (allPaid) {
      return { kind: "paid", label: "Facturado", tone: "green" };
    }
    return { kind: "billed", label: "Cargo emitido", tone: "blue" };
  }

  const draftCharge = activeCharges.find((c) => c.status === "draft");
  if (draftCharge) {
    return {
      kind: "draft",
      label: "Borrador de cobro",
      tone: "neutral",
    };
  }

  const localDraft = input.drafts.find((d) => d.appointmentId === apptId);
  if (localDraft) {
    return {
      kind: "draft",
      label: "Borrador de cobro",
      tone: "neutral",
    };
  }

  if (
    input.appointment.arrivalStatus === "checked_out" ||
    input.appointment.status === "completed"
  ) {
    return { kind: "ready", label: "Listo para cobro", tone: "amber" };
  }

  return null;
}

/**
 * Gancho pasivo D46: refleja el estado de confirmación de asistencia sin bloquear
 * la cola ni depender de módulos de comunicaciones.
 */
export function resolveConfirmationChip(
  appointment: AppointmentState,
  externalConfirmations?: ReadonlyMap<string, PassiveConfirmationEntry>,
): PassiveConfirmationChip {
  const external = externalConfirmations?.get(appointment.appointmentId);
  if (external && external.label.trim()) {
    return {
      status: external.status ?? (appointment.status === "confirmed" ? "confirmed" : "unconfirmed"),
      label: external.label.trim(),
      channelHint: external.channelHint?.trim() || null,
    };
  }

  if (appointment.status === "confirmed") {
    return { status: "confirmed", label: "Confirmada", channelHint: null };
  }
  return { status: "unconfirmed", label: "Sin confirmar", channelHint: null };
}

/** Resuelve la ruta clínica al pulsar "Atender" respetando el perfil de módulos. */
export function resolveAttendRoute(params: {
  patientId: string;
  appointmentId: string;
  enabledSpecialtyModules: SpecialtyModule[];
}): string {
  if (params.enabledSpecialtyModules.length === 0) {
    return `/paciente/${params.patientId}/clinica/consulta/nueva?cita=${encodeURIComponent(params.appointmentId)}`;
  }
  return `/paciente/${params.patientId}/clinica/encounters/nuevo?cita=${encodeURIComponent(params.appointmentId)}`;
}
