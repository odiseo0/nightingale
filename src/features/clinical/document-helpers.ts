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
};

export const DOCUMENT_TYPE_SHORT_LABELS: Record<DocumentType, string> = {
  prescription: "Récipe",
  diagnostic_order: "Orden",
  parent_guidance: "Guía padres",
  informed_consent: "Consentimiento",
};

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
};

export function canShareDocumentInHub(documentType: DocumentType): boolean {
  return documentType !== "informed_consent";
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
  return doc.documentType === "prescription"
    ? doc.prescriptionItems.length
    : doc.diagnosticOrderItems.length;
}

export function itemSummaryLabel(doc: ClinicalDocumentState): string {
  if (doc.documentType === "informed_consent") {
    return doc.procedureName?.trim() || "Consentimiento privado";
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
  if (doc.documentType === "informed_consent") return "Borrador de consentimiento";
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
