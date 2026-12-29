import type {
  AccountHeaderSnapshot,
  ArtifactStatus,
  ClinicalDocumentCommandError,
  ClinicalDocumentState,
  ClinicalDocumentView,
  CopyKind,
  DocumentStatus,
  DocumentType,
} from "../../shared/api/clinical-documents";

export const DOCUMENT_TYPE_LABELS: Record<DocumentType, string> = {
  prescription: "Récipe médico",
  diagnostic_order: "Orden de diagnóstico",
  parent_guidance: "Guía para padres y signos de alarma",
  informed_consent: "Consentimiento informado",
  vaccination_certificate: "Certificado de vacunación",
  medical_leave: "Reposo médico",
  medical_certificate: "Constancia médica",
  specialist_referral: "Referencia a especialista",
};

export const DOCUMENT_TYPE_SHORT_LABELS: Record<DocumentType, string> = {
  prescription: "Récipe",
  diagnostic_order: "Orden",
  parent_guidance: "Guía padres",
  informed_consent: "Consentimiento",
  vaccination_certificate: "Cert. vacunación",
  medical_leave: "Reposo",
  medical_certificate: "Constancia",
  specialist_referral: "Referencia",
};

export function parseInitialCreateDocumentType(raw: string | null): DocumentType | null {
  return raw && Object.prototype.hasOwnProperty.call(DOCUMENT_TYPE_LABELS, raw)
    ? (raw as DocumentType)
    : null;
}

export interface DocumentStatusMeta {
  label: string;
  tone: "neutral" | "amber" | "success" | "danger";
  description: string;
}

export const DOCUMENT_STATUS_META: Record<DocumentStatus, DocumentStatusMeta> = {
  draft: {
    label: "Borrador",
    tone: "amber",
    description: "Documento en preparación, aún no emitido.",
  },
  issued: {
    label: "Emitido",
    tone: "success",
    description: "Documento emitido con número oficial.",
  },
  superseded: {
    label: "Sustituido",
    tone: "neutral",
    description: "Documento reemplazado por una versión posterior.",
  },
  voided: {
    label: "Anulado",
    tone: "danger",
    description: "Documento anulado y sin validez clínica.",
  },
};

export const COPY_KIND_LABELS: Record<CopyKind, string> = {
  pharmacy: "Copia farmacia",
  patient: "Copia paciente",
  diagnostic_order: "Orden de diagnóstico",
  parent_guidance: "Guía para padres",
  informed_consent: "Copia de consentimiento informado",
  vaccination_certificate: "Certificado privado de vacunación",
  medical_leave: "Reposo médico",
  medical_certificate: "Constancia médica",
  specialist_referral: "Referencia a especialista",
};

export function canShareDocumentInHub(documentType: DocumentType): boolean {
  return (
    documentType !== "informed_consent" &&
    documentType !== "vaccination_certificate" &&
    documentType !== "parent_guidance" &&
    documentType !== "medical_leave" &&
    documentType !== "medical_certificate" &&
    documentType !== "specialist_referral"
  );
}

export const ARTIFACT_STATUS_LABELS: Record<ArtifactStatus, string> = {
  ready: "PDF listo",
  pending: "Generando PDF",
  failed: "Error al generar PDF",
};

export interface DocumentFilterState {
  documentType: "all" | DocumentType;
  status: "all" | DocumentStatus;
}

export function itemCountOf(doc: ClinicalDocumentState): number {
  if (doc.documentType === "prescription") return doc.prescriptionItems.length;
  if (doc.documentType === "diagnostic_order") return doc.diagnosticOrderItems.length;
  return 0;
}

export function itemSummaryLabel(doc: ClinicalDocumentState): string {
  if (doc.documentType === "vaccination_certificate") {
    const doseCount = doc.vaccinationSnapshot?.doses.length ?? null;
    if (doseCount !== null) {
      return doseCount === 1 ? "1 dosis certificada" : `${doseCount} dosis certificadas`;
    }
    return doc.scheduleProfile === "cdc_cdsi"
      ? "Esquema CDC CDSi"
      : "Esquema PAI Venezuela / SVPP";
  }
  if (doc.documentType === "informed_consent") {
    return doc.procedureName?.trim() || "Consentimiento privado";
  }
  if (doc.documentType === "parent_guidance") {
    const sections = [
      doc.safetyNettingNotes ? "signos de alarma" : "",
      doc.anticipatoryGuidanceNotes ? "guías anticipatorias" : "",
    ].filter(Boolean);
    return sections.length > 0
      ? `Guía para padres (${sections.join(" y ")})`
      : "Guía para padres";
  }
  if (doc.documentType === "medical_leave") {
    const days = doc.medicalLeave?.restDays;
    return days ? `${days} ${days === 1 ? "día" : "días"} de reposo` : "Reposo médico";
  }
  if (doc.documentType === "medical_certificate") {
    return doc.medicalCertificate?.purpose?.trim() || "Constancia médica";
  }
  if (doc.documentType === "specialist_referral") {
    return doc.specialistReferral?.targetSpecialty?.trim()
      ? `Referencia a ${doc.specialistReferral.targetSpecialty.trim()}`
      : "Referencia a especialista";
  }
  const count = itemCountOf(doc);
  if (doc.documentType === "prescription") {
    return count === 1 ? "1 medicamento" : `${count} medicamentos`;
  }
  return count === 1 ? "1 examen" : `${count} exámenes`;
}

export function documentTitleOf(doc: ClinicalDocumentState): string {
  if (doc.documentNumber) {
    return doc.documentNumber;
  }
  if (doc.documentType === "prescription") return "Borrador de récipe";
  if (doc.documentType === "parent_guidance") return "Borrador de guía para padres";
  if (doc.documentType === "informed_consent") return "Borrador de consentimiento";
  if (doc.documentType === "vaccination_certificate") return "Borrador de certificado vacunal";
  if (doc.documentType === "medical_leave") return "Borrador de reposo médico";
  if (doc.documentType === "medical_certificate") return "Borrador de constancia médica";
  if (doc.documentType === "specialist_referral") return "Borrador de referencia";
  return "Borrador de orden";
}

export function documentDateOf(doc: ClinicalDocumentState): string | null {
  return doc.issuedDate ?? doc.issuedAt ?? doc.updatedAt ?? doc.createdAt ?? null;
}

export function filterClinicalDocuments(
  rows: ClinicalDocumentView[],
  filter: DocumentFilterState,
): ClinicalDocumentView[] {
  return rows.filter((row) => {
    if (
      filter.documentType !== "all" &&
      row.visible.documentType !== filter.documentType
    ) {
      return false;
    }
    if (filter.status !== "all" && row.visible.status !== filter.status) {
      return false;
    }
    return true;
  });
}

export function formatHeaderAddress(header: AccountHeaderSnapshot): string {
  const cityState = [header.locationCity, header.locationState]
    .map((part) => part.trim())
    .filter(Boolean)
    .join(", ");
  return [header.locationName, header.locationAddress, cityState]
    .map((part) => part.trim())
    .filter(Boolean)
    .join(" · ");
}

export function formatDocumentError(err: unknown): string {
  if (err && typeof err === "object") {
    const candidate = err as Partial<ClinicalDocumentCommandError>;
    switch (candidate.code) {
      case "PERMISSION_DENIED":
        return "No tiene permiso para realizar esta acción sobre documentos clínicos.";
      case "SERVICE_UNAVAILABLE":
        return "Esta acción requiere conexión con Nightingale API.";
      case "AUTHENTICATION_REQUIRED":
        return "Inicie sesión nuevamente para continuar.";
      case "NOT_FOUND":
        return "El documento clínico solicitado no está disponible.";
      case "VERSION_CONFLICT":
        return "El documento cambió en otro dispositivo. Actualice antes de continuar.";
      case "INVALID_STATE_TRANSITION":
        return "El estado actual del documento no permite esta operación.";
      case "DEPENDENCY_FAILED":
        return "Una operación previa del documento requiere revisión antes de continuar.";
      default:
        if (typeof candidate.message === "string" && candidate.message.trim()) {
          return candidate.message;
        }
    }
  }
  if (err instanceof Error && err.message.trim()) {
    return err.message;
  }
  return "No se pudo completar la operación sobre el documento clínico.";
}

export function extractPlannedAnalgesicQuery(
  rows: ReadonlyArray<{ medicationName: string; duration: string }>,
): { plannedAnalgesic: string | null; plannedDurationDays: number | null } {
  let fallbackName: string | null = null;
  let worstName: string | null = null;
  let worstDays: number | null = null;
  for (const row of rows) {
    const name = row.medicationName.trim();
    if (!name) continue;
    const norm = name
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
    if (norm.includes("ketorolaco") || norm.includes("ketorolac")) {
      fallbackName ??= name;
      const dur = row.duration.trim();
      const match = dur.match(/^(\d+)(?:\s*d[ií]as?)?$/i) ?? dur.match(/(\d+)\s*d[ií]as?/i);
      const rawDays = match ? Number(match[1]) : null;
      const clampedDays =
        rawDays !== null && Number.isInteger(rawDays) && rawDays >= 1
          ? Math.min(60, rawDays)
          : null;
      if (clampedDays !== null && (worstDays === null || clampedDays > worstDays)) {
        worstDays = clampedDays;
        worstName = name;
      }
    }
  }
  return {
    plannedAnalgesic: worstName ?? fallbackName,
    plannedDurationDays: worstDays,
  };
}
