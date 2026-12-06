import type { AppointmentState, EntityRow } from "../../shared/api/appointments";
import type { ProfileState } from "../../shared/api/patients";
import { civilOfInstant } from "../appointments/presentation.ts";

export interface PartitionedAppointments {
  nextUpcoming: AppointmentState | null;
  followingUpcoming: AppointmentState[];
  latestCompleted: AppointmentState | null;
  history: AppointmentState[];
}

const CLOSED_STATUSES = new Set(["cancelled", "completed", "no_show"]);

/** Etiqueta de conteo del directorio de pacientes (Open Design). */
export function patientResultLabel(
  shownCount: number,
  total: number,
  startIndex: number,
): string {
  if (!total) return "0 pacientes";
  if (total === 1) return "1 paciente";
  if (shownCount === total) return `${total} pacientes`;
  return `${startIndex + 1}–${startIndex + shownCount} de ${total} pacientes`;
}

/** Números de página y saltos para paginación compacta (Open Design). */
export function pagerChoices(page: number, totalPages: number): (number | "gap")[] {
  if (totalPages <= 1) return [];
  const raw =
    totalPages <= 7
      ? Array.from({ length: totalPages }, (_, index) => index + 1)
      : [...new Set([1, page - 1, page, page + 1, totalPages])]
          .filter((value) => value >= 1 && value <= totalPages)
          .sort((a, b) => a - b);

  const out: (number | "gap")[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    if (i > 0 && raw[i] > raw[i - 1] + 1) out.push("gap");
    out.push(raw[i]);
  }
  return out;
}

/** Separa citas próximas activas (ascendente), última atendida e historial (descendente). */
export function partitionPatientAppointments(
  rows: EntityRow<AppointmentState>[],
  zone: string,
  todayCivil: string,
): PartitionedAppointments {
  const visible = rows
    .map((row) => row.provisional?.state ?? row.accepted?.state ?? null)
    .filter((s): s is AppointmentState => s !== null);

  const upcoming: AppointmentState[] = [];
  const history: AppointmentState[] = [];
  let latestCompleted: AppointmentState | null = null;

  for (const visit of visible) {
    const visitCivil = civilOfInstant(zone, visit.startsAt);
    if (visitCivil >= todayCivil && !CLOSED_STATUSES.has(visit.status)) {
      upcoming.push(visit);
    } else {
      history.push(visit);
    }
    if (visit.status === "completed") {
      if (!latestCompleted || visit.startsAt > latestCompleted.startsAt) {
        latestCompleted = visit;
      }
    }
  }

  upcoming.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  history.sort((a, b) => b.startsAt.localeCompare(a.startsAt));

  return {
    nextUpcoming: upcoming[0] ?? null,
    followingUpcoming: upcoming.slice(1),
    latestCompleted,
    history,
  };
}

/** Teléfono directo formateado, o cadena vacía si no hay teléfono registrado. */
export function formatPatientPhone(
  profile: Pick<ProfileState, "phoneCode" | "phone">,
): string {
  const num = profile.phone?.trim() ?? "";
  if (!num) return "";
  const code = profile.phoneCode?.trim() ?? "";
  return code ? `${code} ${num}` : num;
}

/** Estado de retorno a Agenda para "Ver en agenda" desde la ficha del paciente. */
export function buildAgendaReturnState(
  zone: string,
  appointment: Pick<AppointmentState, "appointmentId" | "startsAt">,
): { civil: string; selectedId: string; view: "day" } {
  return {
    civil: civilOfInstant(zone, appointment.startsAt),
    selectedId: appointment.appointmentId,
    view: "day",
  };
}
