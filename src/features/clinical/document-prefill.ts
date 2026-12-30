/**
 * Puente explícito A02 entre indicaciones de una atención y el borrador de récipe/orden,
 * más saneamiento compartido D52 de vínculos a atenciones confidenciales o anuladas.
 * Nunca auto-emite documentos: solo pre-llena campos editables del borrador.
 */
const DOC_PREFILL_KEY = "nightingale:clinical:doc-prefill";

export interface EncounterLinkCandidate {
  accepted?: {
    state?: {
      encounterId: string;
      recordStatus?: string;
      isAdolescentConfidential?: boolean;
    } | null;
  } | null;
  provisional?: {
    state?: {
      encounterId: string;
      recordStatus?: string;
      isAdolescentConfidential?: boolean;
    } | null;
  } | null;
}

/**
 * D52 / integridad de vínculos: devuelve `""` si `rawId` está vacío, corresponde a una
 * atención confidencial de adolescencia o anulada (`entered-in-error`), o no figura entre
 * las atenciones cargadas/visibles del usuario (p. ej. atención confidencial oculta para
 * asistentes vía `is_hidden_confidential`). Cuando el usuario no tiene permiso para leer
 * atenciones (`encountersLoaded === false` y lista vacía), preserva `rawId` y el respaldo
 * D52 de Rust bloquea cualquier retención indebida.
 */
export function sanitizeDocumentEncounterId(
  rawId: string | null | undefined,
  encounters: ReadonlyArray<EncounterLinkCandidate>,
  encountersLoaded = false,
): string {
  const trimmed = rawId?.trim() ?? "";
  if (!trimmed) return "";
  let matchedValid = false;
  for (const row of encounters) {
    const enc = row.provisional?.state ?? row.accepted?.state ?? null;
    if (!enc || enc.encounterId !== trimmed) continue;
    if (
      (enc.recordStatus !== undefined && enc.recordStatus !== "valid") ||
      enc.isAdolescentConfidential === true
    ) {
      return "";
    }
    matchedValid = true;
  }
  if (matchedValid) return trimmed;
  return encountersLoaded || encounters.length > 0 ? "" : trimmed;
}

export interface ClinicalDocumentPrefill {
  patientId: string;
  kind: "prescription" | "diagnostic_order";
  indications: string;
  encounterId?: string | null;
}

export function saveClinicalDocumentPrefill(prefill: ClinicalDocumentPrefill): void {
  try {
    sessionStorage.setItem(DOC_PREFILL_KEY, JSON.stringify(prefill));
  } catch {
    /* almacenamiento no disponible */
  }
}

export function consumeClinicalDocumentPrefill(
  patientId: string,
  kind: "prescription" | "diagnostic_order",
): ClinicalDocumentPrefill | null {
  try {
    const raw = sessionStorage.getItem(DOC_PREFILL_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ClinicalDocumentPrefill>;
    if (
      parsed.patientId === patientId &&
      parsed.kind === kind &&
      typeof parsed.indications === "string"
    ) {
      sessionStorage.removeItem(DOC_PREFILL_KEY);
      return {
        patientId: parsed.patientId,
        kind: parsed.kind,
        indications: parsed.indications,
        encounterId: typeof parsed.encounterId === "string" ? parsed.encounterId : null,
      };
    }
  } catch {
    /* valor previo ilegible */
  }
  return null;
}
