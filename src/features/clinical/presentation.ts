import type { ClinicalLevel } from "../../shared/api/clinical";

export type ClinicalSectionKey = "clinicalProfile"|"conditions"|"allergies"|"encounters"|"notes"|"measurements"|"immunizations"|"antecedents";
export const sectionLabels: Record<ClinicalSectionKey,string> = { clinicalProfile:"Perfil clínico",conditions:"Condiciones",allergies:"Alergias e intolerancias",encounters:"Atenciones",notes:"Notas",measurements:"Mediciones",immunizations:"Vacunas",antecedents:"Antecedentes" };
export const canReadSection = (level: ClinicalLevel) => level !== "none";
export const canWriteSection = (level: ClinicalLevel) => level === "read_write";
export const clinicalErrorMessage = (error: unknown) => typeof error === "object" && error !== null && "message" in error && typeof error.message === "string" ? error.message : "No se pudo completar la acción clínica.";
export const informationStatusLabel: Record<string,string> = { not_recorded:"Sin revisión registrada",not_asked:"No preguntado",unknown:"Información desconocida",none_known:"Ninguna conocida",has_entries:"Con registros" };
export function clinicalRecordVersionStatusLabel(status: unknown): string {
  const value = String(status ?? "valid");
  if (value === "entered-in-error") return "Anulada por error";
  if (value === "valid" || !value) return "Vigente";
  return value;
}
