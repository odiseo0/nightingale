import {
  formatMedicationInstructionsSummary,
  parseEncounterIndications,
  serializeEncounterIndications,
  type MedicationInstructionEntry,
} from "./care-helpers";
import type { CorrectionDiffItem } from "./visit-helpers";
import { formatClinicalKnownDate, SOURCE_TYPE_LABELS } from "./record-helpers";
import type { SourceType } from "../../shared/api/clinical";
import { buildCorrectionDiff } from "./visit-helpers";

/** Extraído de `ClinicalEditorPage` para mantener el editor por debajo del límite de líneas. */
export function buildEncounterEditPayload(args: {
  current: Record<string, unknown>;
  occurredIso: string;
  endedIso: string | null;
  correctionReason: string;
  value: (name: string, fallback?: string) => string;
  medicationInstructions: MedicationInstructionEntry[];
  zone: string;
}): { diff: CorrectionDiffItem[]; patch: Record<string, unknown> } {
  const { current, occurredIso, endedIso, correctionReason, value, medicationInstructions, zone } = args;
  const source = value("reasonSourceType", String(current.reasonSourceType ?? "unknown"));
  const parsedOrig = parseEncounterIndications(current.indications ? String(current.indications) : null);
  const generalIndicationsNext = value("indications", parsedOrig.generalIndications).trim();
  const combinedIndicationsNext = serializeEncounterIndications(generalIndicationsNext, medicationInstructions) ?? "";
  const origCombinedIndications = current.indications ? String(current.indications) : "";
  const nextMap: Record<string, string> = {
    occurredAt: occurredIso,
    endedAt: endedIso ?? "",
    reason: value("reason").trim(),
    reasonSourceType: source,
    historyPresentIllness: value("historyPresentIllness").trim(),
    findings: value("findings").trim(),
    assessment: value("assessment").trim(),
    generalIndications: generalIndicationsNext,
    medicationInstructions: formatMedicationInstructionsSummary(medicationInstructions),
    encounterKind: value("encounterKind").trim(),
    iceIdeas: value("iceIdeas").trim(),
    iceConcerns: value("iceConcerns").trim(),
    iceExpectations: value("iceExpectations").trim(),
    whyNowNote: value("whyNowNote").trim(),
    socratesSummary: value("socratesSummary").trim(),
    isAdolescentConfidential: value("isAdolescentConfidential") === "true" ? "true" : "false",
  };
  const origMap: Record<string, string> = {
    occurredAt: String(current.occurredAt ?? ""),
    endedAt: current.endedAt ? String(current.endedAt) : "",
    reason: current.reason ? String(current.reason) : "",
    reasonSourceType: String(current.reasonSourceType ?? "unknown"),
    historyPresentIllness: current.historyPresentIllness ? String(current.historyPresentIllness) : "",
    findings: current.findings ? String(current.findings) : "",
    assessment: current.assessment ? String(current.assessment) : "",
    generalIndications: parsedOrig.generalIndications,
    medicationInstructions: formatMedicationInstructionsSummary(parsedOrig.medicationInstructions),
    encounterKind: current.encounterKind ? String(current.encounterKind) : "",
    iceIdeas: current.iceIdeas ? String(current.iceIdeas) : "",
    iceConcerns: current.iceConcerns ? String(current.iceConcerns) : "",
    iceExpectations: current.iceExpectations ? String(current.iceExpectations) : "",
    whyNowNote: current.whyNowNote ? String(current.whyNowNote) : "",
    socratesSummary: current.socratesSummary ? String(current.socratesSummary) : "",
    isAdolescentConfidential: current.isAdolescentConfidential ? "true" : "false",
  };
  const diff = buildCorrectionDiff(origMap, nextMap, [
    { key: "occurredAt", label: "Fecha y hora", format: (v) => formatClinicalKnownDate(v, zone) },
    { key: "endedAt", label: "Fin de la atención", format: (v) => formatClinicalKnownDate(v, zone) },
    { key: "reason", label: "Motivo" },
    { key: "reasonSourceType", label: "Fuente del motivo", format: (v) => SOURCE_TYPE_LABELS[v as SourceType] ?? v },
    { key: "historyPresentIllness", label: "Historia actual" },
    { key: "findings", label: "Hallazgos" },
    { key: "assessment", label: "Valoración" },
    { key: "generalIndications", label: "Indicaciones" },
    { key: "medicationInstructions", label: "Indicaciones de medicación" },
    { key: "encounterKind", label: "Tipo de atención" },
    { key: "iceIdeas", label: "Ideas (ICE)" },
    { key: "iceConcerns", label: "Preocupaciones (ICE)" },
    { key: "iceExpectations", label: "Expectativas (ICE)" },
    { key: "whyNowNote", label: "¿Por qué hoy?" },
    { key: "socratesSummary", label: "Resumen SOCRATES" },
    { key: "isAdolescentConfidential", label: "Confidencial LOPNNA" },
  ]);
  const patch: Record<string, unknown> = { correctionReason };
  for (const item of diff) {
    if (item.key === "generalIndications" || item.key === "medicationInstructions") continue;
    if (item.key === "isAdolescentConfidential") {
      patch.isAdolescentConfidential = nextMap.isAdolescentConfidential === "true";
    } else if (item.key === "encounterKind") {
      patch.encounterKind = nextMap.encounterKind || "general";
    } else {
      patch[item.key] = nextMap[item.key] || null;
    }
  }
  if (combinedIndicationsNext !== origCombinedIndications) {
    patch.indications = combinedIndicationsNext || null;
  }
  return { diff, patch };
}
