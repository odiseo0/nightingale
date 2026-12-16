import { avatarToneFor, initialsFor } from "../../app/navigation.ts";
import type { EntityRow, ProfileState } from "../../shared/api/patients";
import { formatPatientDisplayName } from "../../shared/ui/format.ts";

export interface PatientSearchItem {
  patientId: string;
  fullName: string;
  initials: string;
  avatarTone: 0 | 1 | 2 | 3 | 4;
  contactText: string;
  incomplete: boolean;
  to: string;
}

export function formatPhone(code: string | null, phone: string | null): string | null {
  const number = phone?.trim();
  if (!number) return null;
  const prefix = code?.trim();
  return prefix ? `${prefix} ${number}` : number;
}

export function toPatientSearchItem(
  row: EntityRow<ProfileState>,
  responsiblePhone?: string | null,
): PatientSearchItem | null {
  const state = row.provisional?.state ?? row.accepted?.state ?? null;
  if (!state) return null;

  const fullName = formatPatientDisplayName(state.fullName);
  const directPhone = formatPhone(state.phoneCode, state.phone);
  const responsible = responsiblePhone?.trim() || null;
  const contactText = directPhone
    ? directPhone
    : responsible
      ? `Responsable · ${responsible}`
      : "Sin teléfono";

  return {
    patientId: state.patientId,
    fullName,
    initials: initialsFor(fullName),
    avatarTone: avatarToneFor(state.patientId),
    contactText,
    incomplete: state.completionStatus !== "complete",
    to: `/paciente/${state.patientId}`,
  };
}

export function nextSearchIndex(
  current: number,
  count: number,
  key: "ArrowDown" | "ArrowUp",
): number {
  if (count <= 0) return -1;
  if (key === "ArrowDown") {
    return Math.min(count - 1, current < 0 ? 0 : current + 1);
  }
  return current <= 0 ? -1 : current - 1;
}
