import type { ClinicalDocumentView, CopyKind } from "../../shared/api/clinical-documents";
import {
  COPY_KIND_LABELS,
  documentDateOf,
  documentTitleOf,
} from "./document-helpers.ts";

export interface BundleCandidate {
  key: string;
  documentId: string;
  copyKind: CopyKind;
  title: string;
  copyLabel: string;
  issuedDate: string | null;
  status: "ready" | "pending" | "failed";
}

export const DISCHARGE_COPY_ORDER: ReadonlyArray<CopyKind> = [
  "pharmacy",
  "patient",
  "diagnostic_order",
  "medical_leave",
  "medical_certificate",
  "specialist_referral",
  "parent_guidance",
  "vaccination_certificate",
  "informed_consent",
];

/** Extrae las copias oficiales imprimibles de documentos emitidos en orden clínico de egreso. */
export function buildDischargeBundleCandidates(rows: ClinicalDocumentView[]): BundleCandidate[] {
  const issued = rows
    .filter((row) => row.visible.status === "issued")
    .sort((a, b) => (documentDateOf(b.visible) ?? "").localeCompare(documentDateOf(a.visible) ?? ""));

  const out: BundleCandidate[] = [];
  for (const row of issued) {
    const doc = row.visible;
    const expectedCopies: CopyKind[] =
      doc.documentType === "prescription"
        ? ["pharmacy", "patient"]
        : [doc.documentType as CopyKind];

    for (const copyKind of DISCHARGE_COPY_ORDER) {
      if (!expectedCopies.includes(copyKind)) continue;
      const artifact = doc.artifacts.find((a) => a.copyKind === copyKind);
      out.push({
        key: `${doc.id}:${copyKind}`,
        documentId: doc.id,
        copyKind,
        title: documentTitleOf(doc),
        copyLabel: COPY_KIND_LABELS[copyKind],
        issuedDate: doc.issuedDate ?? doc.issuedAt ?? null,
        status: artifact?.status ?? "pending",
      });
    }
  }
  return out;
}
