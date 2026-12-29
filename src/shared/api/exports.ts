import { invoke } from "@tauri-apps/api/core";

export type ExportOrigin = "remote" | "local_offline";

export interface ExportPatientsCsvOutput {
  filename: string;
  content: string;
  origin: ExportOrigin;
  rowCount: number;
  exportedAt: string;
}

export interface ExportPatientClinicalCounts {
  encounters: number;
  diagnoses: number;
  addenda: number;
  documents: number;
  attachments: number;
}

export interface ExportPatientClinicalJsonOutput {
  filename: string;
  content: string;
  origin: ExportOrigin;
  exportedAt: string;
  counts: ExportPatientClinicalCounts;
}

export const exportPatientsCsv = (request?: { preferOffline?: boolean }) =>
  invoke<ExportPatientsCsvOutput>("exports_patients_csv", {
    request: request ?? null,
  });

export const exportPatientClinicalJson = (request: {
  patientId: string;
  includeEnteredInError?: boolean;
  preferOffline?: boolean;
}) =>
  invoke<ExportPatientClinicalJsonOutput>("exports_patient_clinical_json", {
    request,
  });

export function exportOriginLabel(origin: ExportOrigin): string {
  return origin === "remote"
    ? "Exportado desde Nightingale API"
    : "Exportado desde los datos guardados en este equipo (sin conexión)";
}

export function triggerTextFileDownload(
  filename: string,
  content: string,
  mimeType: string,
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
