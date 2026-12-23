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

export type PediatricAgeStage =
  | "neonate"
  | "infant"
  | "toddler"
  | "preschool"
  | "school"
  | "adolescent"
  | "adult"
  | "unknown";

export const PEDIATRIC_AGE_STAGE_LABELS: Record<PediatricAgeStage, string> = {
  neonate: "Neonato (0–27 d)",
  infant: "Lactante menor (1–11 m)",
  toddler: "Lactante mayor (12–23 m)",
  preschool: "Preescolar (2–5 a)",
  school: "Escolar (6–11 a)",
  adolescent: "Adolescente (12–17 a)",
  adult: "Adulto (≥18 a)",
  unknown: "Sin fecha",
};

function parseCivilParts(value: string | null | undefined): [number, number, number] | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    return null;
  }
  return [y, m, d];
}

function completedYears(
  [by, bm, bd]: [number, number, number],
  [ty, tm, td]: [number, number, number],
): number {
  return ty - by - (tm < bm || (tm === bm && td < bd) ? 1 : 0);
}

function completedMonths(
  [by, bm, bd]: [number, number, number],
  [ty, tm, td]: [number, number, number],
): number {
  return (ty - by) * 12 + (tm - bm) - (td < bd ? 1 : 0);
}

/** Etapa etaria administrativa (sin datos clínicos). */
export function pediatricAgeStageOf(
  birthDate: string | null | undefined,
  todayCivil: string,
): PediatricAgeStage {
  const birth = parseCivilParts(birthDate);
  const today = parseCivilParts(todayCivil);
  if (!birth || !today) return "unknown";
  const birthUtc = Date.UTC(birth[0], birth[1] - 1, birth[2]);
  const todayUtc = Date.UTC(today[0], today[1] - 1, today[2]);
  const days = Math.floor((todayUtc - birthUtc) / 86_400_000);
  if (days < 0) return "unknown";
  if (days < 28) return "neonate";
  const years = completedYears(birth, today);
  if (years < 1) return "infant";
  if (years < 2) return "toddler";
  if (years < 6) return "preschool";
  if (years < 12) return "school";
  if (years < 18) return "adolescent";
  return "adult";
}

/** Edad exacta administrativa para directorio y ficha de paciente (sin datos clínicos). */
export function formatAdministrativeExactAge(
  birthDate: string | null | undefined,
  todayCivil: string,
): string {
  const birth = parseCivilParts(birthDate);
  const today = parseCivilParts(todayCivil);
  if (!birth || !today) return "Sin fecha";
  const birthUtc = Date.UTC(birth[0], birth[1] - 1, birth[2]);
  const todayUtc = Date.UTC(today[0], today[1] - 1, today[2]);
  const days = Math.floor((todayUtc - birthUtc) / 86_400_000);
  if (days < 0) return "Sin fecha";
  if (days < 28) return `${days} ${days === 1 ? "día" : "días"}`;
  const years = completedYears(birth, today);
  if (years < 1) {
    const months = completedMonths(birth, today);
    if (months <= 0) return `${days} ${days === 1 ? "día" : "días"}`;
    return `${months} ${months === 1 ? "mes" : "meses"}`;
  }
  if (years < 6) {
    const months = completedMonths(birth, today) - years * 12;
    const yearLabel = `${years} ${years === 1 ? "año" : "años"}`;
    if (months <= 0) return yearLabel;
    return `${yearLabel} ${months} ${months === 1 ? "mes" : "meses"}`;
  }
  return `${years} ${years === 1 ? "año" : "años"}`;
}

/** Formato de número de expediente (D48): asignado por servidor, pendiente si está offline. */
export function formatMedicalRecordNumber(
  mrn: string | null | undefined,
): { text: string; pending: boolean } {
  const clean = mrn?.trim() ?? "";
  if (!clean) {
    return { text: "Pendiente de sincronizar", pending: true };
  }
  return { text: clean, pending: false };
}
