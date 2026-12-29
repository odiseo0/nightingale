import {
  visibleClinical,
  type AllergyState,
  type AntecedentState,
  type CarePlanState,
  type ClinicalProfileState,
  type ConditionState,
  type DiagnosticReportState,
  type DeclaredMedicationState,
  type EncounterAddendumState,
  type EncounterDiagnosisState,
  type EncounterState,
  type EntityView,
  type GeneralPhysicalExamState,
  type HistoryReference,
  type ImmunizationState,
  type MeasurementState,
  type NoteState,
  type SpecialtyRecordState,
  type SpecialtyTemplateState,
} from "../../shared/api/clinical.ts";
import type { ClinicalDocumentView } from "../../shared/api/clinical-documents.ts";
import { civilOfInstant } from "../appointments/presentation.ts";
import { CARE_PLAN_STATUS_LABELS, parseEncounterIndications } from "./care-helpers.ts";
import { GENERAL_EXAM_STATUS_LABELS, GENERAL_EXAM_SYSTEMS } from "./consultation-helpers.ts";
import { documentTitleOf, itemSummaryLabel } from "./document-helpers.ts";
import {
  ALLERGY_TYPE_LABELS,
  CONDITION_CLINICAL_STATUS_LABELS,
  HISTORY_SOURCE_LABELS,
  type ChartSectionId,
} from "./record-helpers.ts";
import { REPORT_KIND_LABELS } from "./report-helpers.ts";
import { formatMeasurementReading, MEASUREMENT_DEFINITIONS } from "./visit-helpers.ts";

export type HistoryIconKey =
  | "encounter"
  | "exam"
  | "diagnosis"
  | "note"
  | "measurement"
  | "condition"
  | "allergy"
  | "document"
  | "report"
  | "carePlan"
  | "medication"
  | "antecedent"
  | "immunization"
  | "profile"
  | "template";

export interface HistoryDetailField {
  label: string;
  value: string;
}

export interface ResolvedHistoryEntry {
  entityKindLabel: string;
  iconKey: HistoryIconKey;
  title: string;
  preview: string;
  details: HistoryDetailField[];
  targetSection: ChartSectionId;
  targetEntityId: string;
  openLabel: string;
  hasLocalDetail: boolean;
  canOpen: boolean;
  isConfidential?: boolean;
}

export interface HistoryLookupSources {
  encounters?: readonly EntityView<EncounterState>[];
  notes?: readonly EntityView<NoteState>[];
  conditions?: readonly EntityView<ConditionState>[];
  allergies?: readonly EntityView<AllergyState>[];
  measurements?: readonly EntityView<MeasurementState>[];
  antecedents?: readonly EntityView<AntecedentState>[];
  immunizations?: readonly EntityView<ImmunizationState>[];
  declaredMedications?: readonly EntityView<DeclaredMedicationState>[];
  carePlans?: readonly EntityView<CarePlanState>[];
  diagnosticReports?: readonly EntityView<DiagnosticReportState>[];
  clinicalDocuments?: readonly ClinicalDocumentView[];
  specialtyRecords?: readonly EntityView<SpecialtyRecordState>[];
  specialtyTemplates?: readonly EntityView<SpecialtyTemplateState>[];
  specialtyTemplateVersions?: readonly SpecialtyTemplateState[];
  clinicalProfile?: ClinicalProfileState | null;
  encounterDiagnoses?: readonly EntityView<EncounterDiagnosisState>[];
  encounterAddenda?: readonly EntityView<EncounterAddendumState>[];
  generalPhysicalExams?: readonly EntityView<GeneralPhysicalExamState>[];
}

const ENTITY_TYPE_ALIASES: Record<string, string> = {
  patient_note: "clinical_note",
  note: "clinical_note",
  clinical_note: "clinical_note",
  patient_condition: "condition",
  condition: "condition",
  patient_allergy_intolerance: "allergy",
  allergy_intolerance: "allergy",
  allergy: "allergy",
  patient_measurement: "measurement",
  measurement: "measurement",
  patient_immunization: "immunization",
  immunization: "immunization",
  patient_antecedent: "antecedent",
  antecedent: "antecedent",
  patient_clinical_profile: "clinical_profile",
  clinical_profile: "clinical_profile",
  clinical_encounter: "clinical_encounter",
  encounter: "clinical_encounter",
  clinical_encounter_addendum: "clinical_encounter_addendum",
};

const SOURCE_SECTION_ALIASES: Record<string, string> = {
  declared_medications: "declared_medication",
  care_plans: "care_plan",
  diagnostic_reports: "diagnostic_report",
  specialty_templates: "specialty_record",
  clinical_documents: "clinical_document",
};

/** Normaliza tipos de entidad locales (Rust `patient_*`), remotos (`nightingale-api`) y canónicos. */
export function normalizeHistoryEntityType(raw: string): string {
  return ENTITY_TYPE_ALIASES[raw] ?? raw;
}

/** Normaliza `sourceSection` plural/divergente del API a las claves de `HISTORY_SOURCE_LABELS`. */
export function normalizeHistorySourceSection(raw: string): string {
  return SOURCE_SECTION_ALIASES[raw] ?? raw;
}

/** Normaliza la respuesta cruda del historial remoto (`entryType`, `entryId`, `entityVersion`, `occurrenceDate`). */
export function normalizeRemoteHistoryItems(
  rawItems: readonly unknown[],
  defaultPatientId = "",
): HistoryReference[] {
  const normalized: HistoryReference[] = [];
  for (const raw of rawItems) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const entityType = String(r.entryType ?? r.entityType ?? "");
    const entityId = String(r.entryId ?? r.entityId ?? "");
    const patientId = typeof r.patientId === "string" && r.patientId ? r.patientId : defaultPatientId;
    const sourceSection = normalizeHistorySourceSection(String(r.sourceSection ?? ""));
    const occurredAt =
      typeof r.occurredAt === "string" && r.occurredAt
        ? r.occurredAt
        : typeof r.occurrenceDate === "string" && r.occurrenceDate
          ? r.occurrenceDate
          : typeof r.acceptedAt === "string" && r.acceptedAt
            ? r.acceptedAt
            : null;
    const datePrecision =
      typeof r.datePrecision === "string" && r.datePrecision
        ? r.datePrecision
        : occurredAt
          ? occurredAt.includes("T")
            ? "instant"
            : occurredAt.length === 4
              ? "year"
              : occurredAt.length === 7
                ? "month"
                : "day"
          : null;
    const version =
      typeof r.entityVersion === "number"
        ? r.entityVersion
        : typeof r.version === "number"
          ? r.version
          : 1;
    const recordStatus = String(r.recordStatus ?? "valid");
    normalized.push({
      entityType,
      entityId,
      patientId,
      sourceSection,
      occurredAt,
      datePrecision,
      version,
      recordStatus,
    });
  }
  normalized.sort((a, b) => (b.occurredAt ?? "").localeCompare(a.occurredAt ?? ""));
  return normalized;
}

export function statusLabelForHistoryReference(
  status: string,
): { label: string; tone: "green" | "neutral" | "amber" } {
  switch (status) {
    case "entered-in-error":
      return { label: "Anulada por error", tone: "neutral" };
    case "confirmed":
    case "valid":
      return { label: "Vigente", tone: "green" };
    case "refuted":
      return { label: "Descartada", tone: "neutral" };
    case "issued":
      return { label: "Emitido", tone: "green" };
    case "superseded":
      return { label: "Sustituido", tone: "amber" };
    case "voided":
      return { label: "Anulado", tone: "neutral" };
    case "draft":
      return { label: "Borrador", tone: "amber" };
    case "unconfirmed":
      return { label: "Sin confirmar", tone: "amber" };
    case "provisional":
      return { label: "Provisional", tone: "amber" };
    case "differential":
      return { label: "Diferencial", tone: "amber" };
    case "presumed":
      return { label: "Presunta", tone: "amber" };
    default:
      return { label: status, tone: "amber" };
  }
}

const ENTITY_META: Record<
  string,
  { label: string; iconKey: HistoryIconKey; targetSection: ChartSectionId; openLabel: string }
> = {
  clinical_encounter: { label: "Atención", iconKey: "encounter", targetSection: "encounters", openLabel: "Abrir en Atenciones" },
  clinical_encounter_addendum: { label: "Adenda clínica", iconKey: "encounter", targetSection: "encounters", openLabel: "Abrir en Atenciones" },
  general_physical_exam: { label: "Examen físico", iconKey: "exam", targetSection: "encounters", openLabel: "Abrir atención" },
  encounter_diagnosis: { label: "Diagnóstico", iconKey: "diagnosis", targetSection: "encounters", openLabel: "Abrir atención" },
  clinical_note: { label: "Nota clínica", iconKey: "note", targetSection: "notes", openLabel: "Abrir en Notas" },
  measurement: { label: "Signo vital", iconKey: "measurement", targetSection: "measurements", openLabel: "Abrir en Mediciones" },
  condition: { label: "Condición", iconKey: "condition", targetSection: "conditions", openLabel: "Abrir en Condiciones" },
  allergy: { label: "Alergia", iconKey: "allergy", targetSection: "allergies", openLabel: "Abrir en Alergias" },
  clinical_document: { label: "Documento", iconKey: "document", targetSection: "clinicalDocuments", openLabel: "Abrir en Documentos" },
  diagnostic_report: { label: "Informe diagnóstico", iconKey: "report", targetSection: "diagnosticReports", openLabel: "Abrir en Informes" },
  care_plan: { label: "Plan de cuidado", iconKey: "carePlan", targetSection: "carePlans", openLabel: "Abrir en Planes" },
  declared_medication: { label: "Medicación", iconKey: "medication", targetSection: "declaredMedications", openLabel: "Abrir en Medicación" },
  antecedent: { label: "Antecedente", iconKey: "antecedent", targetSection: "antecedents", openLabel: "Abrir en Antecedentes" },
  immunization: { label: "Vacuna", iconKey: "immunization", targetSection: "immunizations", openLabel: "Abrir en Vacunas" },
  specialty_record: { label: "Campos personalizados", iconKey: "template", targetSection: "specialtyTemplates", openLabel: "Abrir registro" },
  clinical_profile: { label: "Perfil clínico", iconKey: "profile", targetSection: "clinicalProfile", openLabel: "Abrir Perfil clínico" },
  pediatric_physical_exam: { label: "Examen pediátrico", iconKey: "exam", targetSection: "pediatric", openLabel: "Abrir en Pediatría" },
  pediatric_adolescent_assessment: { label: "Evaluación adolescente", iconKey: "exam", targetSection: "pediatric", openLabel: "Abrir en Pediatría" },
  pediatric_development_assessment: { label: "Desarrollo infantil", iconKey: "exam", targetSection: "pediatric", openLabel: "Abrir en Pediatría" },
  pediatric_screening: { label: "Tamizaje pediátrico", iconKey: "exam", targetSection: "pediatric", openLabel: "Abrir en Pediatría" },
};

const ENCOUNTER_KIND_LABELS: Record<string, string> = {
  general: "Medicina general",
  well_child: "Control de niño sano",
  morbidity: "Morbilidad",
};

function excerpt(raw: string | null | undefined, maxLen = 100): string {
  const clean = (raw ?? "").trim().replace(/\s+/g, " ");
  if (!clean) return "";
  return clean.length > maxLen ? `${clean.slice(0, maxLen - 1).trimEnd()}…` : clean;
}

function pushDetail(details: HistoryDetailField[], label: string, value: string | null | undefined) {
  const clean = (value ?? "").trim();
  if (clean) details.push({ label, value: clean });
}

export function resolveHistoryEntry(
  item: HistoryReference,
  sources: HistoryLookupSources,
): ResolvedHistoryEntry {
  const kind = normalizeHistoryEntityType(item.entityType);
  const normalizedSource = normalizeHistorySourceSection(item.sourceSection);
  const sourceMeta = HISTORY_SOURCE_LABELS[normalizedSource];
  const entityMeta = ENTITY_META[kind] ?? {
    label: sourceMeta?.label ?? normalizedSource,
    iconKey: "template" as HistoryIconKey,
    targetSection: sourceMeta?.targetSection ?? "overview",
    openLabel: sourceMeta ? `Abrir en ${sourceMeta.plural}` : "Abrir registro",
  };
  const omitEntityId =
    kind.startsWith("pediatric_") ||
    kind === "clinical_encounter_addendum" ||
    kind === "clinical_profile";

  const base: ResolvedHistoryEntry = {
    entityKindLabel: entityMeta.label,
    iconKey: entityMeta.iconKey,
    title: entityMeta.label,
    preview: "",
    details: [],
    targetSection: entityMeta.targetSection,
    targetEntityId: omitEntityId ? "" : item.entityId,
    openLabel: entityMeta.openLabel,
    hasLocalDetail: false,
    canOpen: true,
  };

  if (kind === "clinical_encounter") {
    const enc = (sources.encounters ?? [])
      .map((r) => visibleClinical(r))
      .find((e) => e?.encounterId === item.entityId);
    if (!enc) return base;
    const parsedInd = parseEncounterIndications(enc.indications);
    const medsText = parsedInd.medicationInstructions
      .map((m) => (m.instructions ? `${m.name} (${m.instructions})` : m.name))
      .join(" · ");
    const details: HistoryDetailField[] = [];
    if (enc.encounterKind && ENCOUNTER_KIND_LABELS[enc.encounterKind]) {
      pushDetail(details, "Tipo de atención", ENCOUNTER_KIND_LABELS[enc.encounterKind]);
    }
    pushDetail(details, "Historia actual", enc.historyPresentIllness);
    pushDetail(details, "Hallazgos", enc.findings);
    pushDetail(details, "Valoración", enc.assessment);
    pushDetail(details, "Indicaciones", parsedInd.generalIndications);
    pushDetail(details, "Medicación indicada", medsText);
    return {
      ...base,
      title: enc.reason?.trim() || "Atención clínica",
      preview: excerpt(
        enc.assessment ||
          enc.historyPresentIllness ||
          parsedInd.generalIndications ||
          medsText ||
          enc.findings,
      ),
      details,
      hasLocalDetail: true,
      isConfidential: Boolean(enc.isAdolescentConfidential),
    };
  }

  if (kind === "general_physical_exam") {
    const exam = (sources.generalPhysicalExams ?? [])
      .map((r) => visibleClinical(r))
      .find((e) => e?.examId === item.entityId);
    if (!exam) return { ...base, targetEntityId: "", canOpen: false };
    const evaluated = GENERAL_EXAM_SYSTEMS.filter((s) => exam[s.statusField] !== "not_examined");
    const systemSummary = evaluated.map((s) => {
      const statusText = GENERAL_EXAM_STATUS_LABELS[exam[s.statusField]];
      const note = exam[s.noteField]?.trim();
      return note ? `${s.label}: ${statusText} (${note})` : `${s.label}: ${statusText}`;
    });
    const details: HistoryDetailField[] = [];
    if (systemSummary.length > 0) {
      pushDetail(details, "Sistemas evaluados", systemSummary.join(" · "));
    }
    pushDetail(details, "Resumen general", exam.summaryNotes);
    return {
      ...base,
      title: "Examen físico adulto",
      preview: excerpt(
        evaluated.length > 0
          ? evaluated.map((s) => `${s.label}: ${GENERAL_EXAM_STATUS_LABELS[exam[s.statusField]]}`).join(" · ")
          : exam.summaryNotes,
      ),
      details,
      targetSection: "encounters",
      targetEntityId: exam.encounterId ?? "",
      openLabel: "Abrir atención",
      hasLocalDetail: true,
      canOpen: Boolean(exam.encounterId && exam.recordStatus === "valid"),
    };
  }

  if (kind === "encounter_diagnosis") {
    const dx = (sources.encounterDiagnoses ?? [])
      .map((r) => visibleClinical(r))
      .find((d) => d?.diagnosisId === item.entityId);
    if (!dx) return { ...base, targetEntityId: "", canOpen: false };
    const roleLabel = dx.diagnosisRole === "primary" ? "Diagnóstico principal" : "Diagnóstico secundario";
    const details: HistoryDetailField[] = [{ label: "Rol", value: roleLabel }];
    if (dx.icd10Code) {
      pushDetail(details, "Código CIE-10", dx.icd10Display ? `${dx.icd10Code} · ${dx.icd10Display}` : dx.icd10Code);
    }
    return {
      ...base,
      title: dx.icd10Code ? `${dx.icd10Code} · ${dx.label}` : dx.label,
      preview: roleLabel,
      details,
      targetSection: "encounters",
      targetEntityId: dx.encounterId,
      openLabel: "Abrir atención",
      hasLocalDetail: true,
      canOpen: Boolean(dx.encounterId && dx.recordStatus === "valid"),
      isConfidential: Boolean(dx.isAdolescentConfidential),
    };
  }

  if (kind === "clinical_encounter_addendum") {
    const addendum = (sources.encounterAddenda ?? [])
      .map((r) => visibleClinical(r))
      .find((a) => a?.addendumId === item.entityId);
    if (!addendum) return { ...base, targetEntityId: "", canOpen: false };
    const details: HistoryDetailField[] = [];
    pushDetail(details, "Texto de la adenda", addendum.body);
    return {
      ...base,
      title: "Adenda clínica",
      preview: excerpt(addendum.body),
      details,
      targetSection: "encounters",
      targetEntityId: addendum.encounterId,
      openLabel: "Abrir atención",
      hasLocalDetail: true,
      canOpen: Boolean(addendum.encounterId),
      isConfidential: Boolean(addendum.isAdolescentConfidential),
    };
  }

  if (kind === "clinical_note") {
    const note = (sources.notes ?? [])
      .map((r) => visibleClinical(r))
      .find((n) => n?.noteId === item.entityId);
    if (!note) return base;
    const details: HistoryDetailField[] = [];
    pushDetail(details, "Contenido", note.body);
    pushDetail(details, "Motivo de corrección", note.correctionReason);
    return {
      ...base,
      title: "Nota clínica",
      preview: excerpt(note.body),
      details,
      hasLocalDetail: true,
      isConfidential: Boolean(note.isAdolescentConfidential),
    };
  }

  if (kind === "condition") {
    const cond = (sources.conditions ?? [])
      .map((r) => visibleClinical(r))
      .find((c) => c?.conditionId === item.entityId);
    if (!cond) return base;
    const clinicalStatusLabel =
      CONDITION_CLINICAL_STATUS_LABELS[cond.clinicalStatus] ?? cond.clinicalStatus;
    const details: HistoryDetailField[] = [];
    if (cond.icd10Code) {
      pushDetail(details, "Código CIE-10", cond.icd10Display ? `${cond.icd10Code} · ${cond.icd10Display}` : cond.icd10Code);
    }
    pushDetail(details, "Estado clínico", clinicalStatusLabel);
    return {
      ...base,
      title: cond.icd10Code ? `${cond.icd10Code} · ${cond.name}` : cond.name,
      preview: cond.icd10Display || clinicalStatusLabel,
      details,
      hasLocalDetail: true,
    };
  }

  if (kind === "allergy") {
    const allergy = (sources.allergies ?? [])
      .map((r) => visibleClinical(r))
      .find((a) => a?.allergyId === item.entityId);
    if (!allergy) return base;
    const typeLabel = ALLERGY_TYPE_LABELS[allergy.type] ?? allergy.type;
    const details: HistoryDetailField[] = [];
    pushDetail(details, "Tipo", typeLabel);
    pushDetail(details, "Reacción", allergy.reactionDescription);
    return {
      ...base,
      title: allergy.substance,
      preview: excerpt(allergy.reactionDescription || typeLabel),
      details,
      hasLocalDetail: true,
    };
  }

  if (kind === "measurement") {
    const meas = (sources.measurements ?? [])
      .map((r) => visibleClinical(r))
      .find((m) => m?.measurementId === item.entityId);
    if (!meas) return base;
    const def = MEASUREMENT_DEFINITIONS[meas.kind];
    const reading = `${formatMeasurementReading(meas)} ${def.displayUnit}`;
    return {
      ...base,
      title: `${def.label} · ${reading}`,
      preview: def.label,
      details: [{ label: "Lectura", value: reading }],
      hasLocalDetail: true,
    };
  }

  if (kind === "clinical_document") {
    const doc = (sources.clinicalDocuments ?? []).find((d) => d.documentId === item.entityId);
    if (!doc) return base;
    const summary = itemSummaryLabel(doc.visible);
    const details: HistoryDetailField[] = [];
    pushDetail(details, "Resumen", summary);
    pushDetail(details, "Motivo clínico", doc.visible.clinicalReason);
    return {
      ...base,
      title: documentTitleOf(doc.visible),
      preview: excerpt(summary),
      details,
      hasLocalDetail: true,
    };
  }

  if (kind === "diagnostic_report") {
    const rep = (sources.diagnosticReports ?? [])
      .map((r) => visibleClinical(r))
      .find((d) => d?.reportId === item.entityId);
    if (!rep) return base;
    const kindLabel = REPORT_KIND_LABELS[rep.reportKind] ?? rep.reportKind;
    const details: HistoryDetailField[] = [];
    pushDetail(details, "Tipo de estudio", kindLabel);
    pushDetail(details, "Resumen clínico", rep.clinicalSummary);
    return {
      ...base,
      title: rep.sourceName,
      preview: excerpt(rep.clinicalSummary || kindLabel),
      details,
      hasLocalDetail: true,
    };
  }

  if (kind === "care_plan") {
    const plan = (sources.carePlans ?? [])
      .map((r) => visibleClinical(r))
      .find((p) => p?.planId === item.entityId);
    if (!plan) return base;
    const statusLabel = CARE_PLAN_STATUS_LABELS[plan.planStatus] ?? plan.planStatus;
    const details: HistoryDetailField[] = [];
    pushDetail(details, "Estado", statusLabel);
    pushDetail(details, "Propósito", plan.purpose);
    return {
      ...base,
      title: plan.title,
      preview: excerpt(plan.purpose || statusLabel),
      details,
      hasLocalDetail: true,
    };
  }

  if (kind === "declared_medication") {
    const med = (sources.declaredMedications ?? [])
      .map((r) => visibleClinical(r))
      .find((m) => m?.medicationId === item.entityId);
    if (!med) return base;
    const summary = [med.doseDescription, med.frequencyDescription, med.routeDescription]
      .filter(Boolean)
      .join(" · ");
    const details: HistoryDetailField[] = [];
    pushDetail(details, "Posología", summary);
    return {
      ...base,
      title: med.medicationName,
      preview: excerpt(summary),
      details,
      hasLocalDetail: true,
    };
  }

  if (kind === "antecedent") {
    const ant = (sources.antecedents ?? [])
      .map((r) => visibleClinical(r))
      .find((a) => a?.antecedentId === item.entityId);
    if (!ant) return base;
    return {
      ...base,
      title: excerpt(ant.content, 64) || "Antecedente",
      preview: excerpt(ant.relatedPersonDescription || ant.content),
      details: [{ label: "Detalle", value: ant.content }],
      hasLocalDetail: true,
    };
  }

  if (kind === "immunization") {
    const imm = (sources.immunizations ?? [])
      .map((r) => visibleClinical(r))
      .find((i) => i?.immunizationId === item.entityId);
    if (!imm) return base;
    const details: HistoryDetailField[] = [];
    pushDetail(details, "Vía", imm.route);
    pushDetail(details, "Sitio", imm.bodySite);
    return {
      ...base,
      title: imm.vaccineName,
      preview: excerpt(imm.route || imm.locationText),
      details,
      hasLocalDetail: true,
    };
  }

  if (kind === "specialty_record") {
    const rec = (sources.specialtyRecords ?? [])
      .map((r) => visibleClinical(r))
      .find((r) => r?.recordId === item.entityId);
    if (!rec) return base;
    const tpl =
      sources.specialtyTemplateVersions?.find(
        (t) => t.templateId === rec.templateId && t.version === rec.templateVersion,
      ) ??
      (sources.specialtyTemplates ?? [])
        .map((r) => visibleClinical(r))
        .find((t) => t?.templateId === rec.templateId);
    const tplName = tpl?.name?.trim() || "Campos personalizados";
    const fieldLabels = new Map<string, string>(
      (tpl?.fields ?? []).map((f) => [f.fieldKey, f.label]),
    );
    const details: HistoryDetailField[] = [];
    for (const v of rec.values) {
      let text = "";
      if (v.valueText !== null && v.valueText !== undefined && v.valueText.trim()) {
        text = v.valueText.trim();
      } else if (v.valueNumber !== null && v.valueNumber !== undefined) {
        text = String(v.valueNumber);
      } else if (v.valueBoolean !== null && v.valueBoolean !== undefined) {
        text = v.valueBoolean ? "Sí" : "No";
      } else if (v.valueDate !== null && v.valueDate !== undefined && v.valueDate.trim()) {
        text = v.valueDate.trim();
      }
      if (text) {
        details.push({ label: fieldLabels.get(v.fieldKey) ?? v.fieldKey, value: text });
        if (details.length >= 6) break;
      }
    }
    return {
      ...base,
      title: tplName,
      preview: excerpt(details.map((d) => `${d.label}: ${d.value}`).join(" · ")),
      details,
      hasLocalDetail: true,
    };
  }

  if (kind === "clinical_profile" && sources.clinicalProfile) {
    return {
      ...base,
      title: "Perfil clínico",
      preview: "Datos base del paciente",
      details: [],
      hasLocalDetail: true,
    };
  }

  return base;
}

export function matchesHistoryFilters(
  item: HistoryReference,
  entry: ResolvedHistoryEntry,
  filters: { query: string; sourceSection: string; from: string; to: string },
  zone = "UTC",
): boolean {
  const normalizedSource = normalizeHistorySourceSection(item.sourceSection);
  const normalizedType = normalizeHistoryEntityType(item.entityType);
  if (filters.sourceSection !== "all") {
    const matchesSource = normalizedSource === filters.sourceSection;
    const matchesPediatricType =
      filters.sourceSection.startsWith("pediatric_") &&
      normalizedType === filters.sourceSection;
    if (!matchesSource && !matchesPediatricType) return false;
  }

  let datePart = "";
  if (item.occurredAt) {
    const trimmed = item.occurredAt.trim();
    datePart = trimmed.includes("T")
      ? civilOfInstant(zone, trimmed) || trimmed.slice(0, 10)
      : trimmed.slice(0, 10);
  }
  if (filters.from && (!datePart || datePart < filters.from.slice(0, datePart.length))) {
    return false;
  }
  if (filters.to && (!datePart || datePart > filters.to.slice(0, datePart.length))) {
    return false;
  }

  const query = filters.query.trim().toLocaleLowerCase("es");
  if (!query) return true;
  const meta = HISTORY_SOURCE_LABELS[normalizedSource];
  const statusLabel = statusLabelForHistoryReference(item.recordStatus).label;
  const haystack = [
    entry.title,
    entry.entityKindLabel,
    entry.preview,
    ...entry.details.map((d) => `${d.label} ${d.value}`),
    statusLabel,
    meta?.label ?? normalizedSource,
    meta?.plural ?? "",
    item.occurredAt ?? "",
    item.recordStatus,
    `v${item.version}`,
  ]
    .join(" ")
    .toLocaleLowerCase("es");
  return query.split(/\s+/).every((word) => haystack.includes(word));
}
