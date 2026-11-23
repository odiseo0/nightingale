import { invoke } from "@tauri-apps/api/core";

export type ClinicalLevel = "none" | "read" | "read_write";
export type EditBase = { acceptedVersion: number; operationId?: never } | { acceptedVersion?: never; operationId: string };
export type MutationOutcome = { saved: { operationId: string } } | "noChanges";
export interface EntityView<T> {
  accepted: { state: T; version: number } | null;
  provisional: { state: T; operationId: string; expectedVersion: number } | null;
  operations: { operationId: string; status: string; error: string | null; dependsOn: string[] }[];
}

const create = <T>(command: string, input: T) => invoke<MutationOutcome>(command, { request: { input } });
const update = (command: string, entityId: string, base: EditBase, patch: Record<string, unknown>) => invoke<MutationOutcome>(command, { request: { entityId, base, patch } });
const invalidate = (command: string, entityId: string, base: EditBase, correctionReason: string | null = null) => invoke<MutationOutcome>(command, { request: { entityId, base, correctionReason } });
const list = <T>(command: string, patientId: string) => invoke<EntityView<T>[]>(command, { request: { patientId, entityId: null } });

export const setSexAtBirth = (input: unknown, base?: EditBase) => invoke<MutationOutcome>("clinical_set_sex_at_birth", { request: { input, base: base ?? null } });
export const setSectionReview = (input: unknown, base?: EditBase) => invoke<MutationOutcome>("clinical_set_section_review", { request: { input, base: base ?? null } });
export const createCondition = (input: unknown) => create("clinical_create_condition", input);
export const updateCondition = (id: string, base: EditBase, patch: Record<string, unknown>) => update("clinical_update_condition", id, base, patch);
export const invalidateCondition = (id: string, base: EditBase, reason?: string) => invalidate("clinical_invalidate_condition", id, base, reason ?? null);
export const createAllergy = (input: unknown) => create("clinical_create_allergy", input);
export const updateAllergy = (id: string, base: EditBase, patch: Record<string, unknown>) => update("clinical_update_allergy", id, base, patch);
export const invalidateAllergy = (id: string, base: EditBase, reason?: string) => invalidate("clinical_invalidate_allergy", id, base, reason ?? null);
export const createEncounter = (input: unknown) => create("clinical_create_encounter", input);
export const updateEncounter = (id: string, base: EditBase, patch: Record<string, unknown>) => update("clinical_update_encounter", id, base, patch);
export const invalidateEncounter = (id: string, base: EditBase, reason?: string) => invalidate("clinical_invalidate_encounter", id, base, reason ?? null);
export const createNote = (input: unknown) => create("clinical_create_note", input);
export const updateNote = (id: string, base: EditBase, patch: Record<string, unknown>) => update("clinical_update_note", id, base, patch);
export const invalidateNote = (id: string, base: EditBase, reason?: string) => invalidate("clinical_invalidate_note", id, base, reason ?? null);
export const createAntecedent = (input: unknown) => create("clinical_create_antecedent", input);
export const updateAntecedent = (id: string, base: EditBase, patch: Record<string, unknown>) => update("clinical_update_antecedent", id, base, patch);
export const invalidateAntecedent = (id: string, base: EditBase, reason?: string) => invalidate("clinical_invalidate_antecedent", id, base, reason ?? null);
export const recordMeasurement = (input: unknown) => create("clinical_record_measurement", input);
export const correctMeasurement = (id: string, base: EditBase, patch: Record<string, unknown>) => update("clinical_correct_measurement", id, base, patch);
export const invalidateMeasurement = (id: string, base: EditBase, reason?: string) => invalidate("clinical_invalidate_measurement", id, base, reason ?? null);
export const recordImmunization = (input: unknown) => create("clinical_record_immunization", input);
export const updateImmunization = (id: string, base: EditBase, patch: Record<string, unknown>) => update("clinical_update_immunization", id, base, patch);
export const invalidateImmunization = (id: string, base: EditBase, reason?: string) => invalidate("clinical_invalidate_immunization", id, base, reason ?? null);
export const declareMedication = (input: unknown) => create("clinical_declare_medication", input);
export const updateDeclaredMedication = (id: string, base: EditBase, patch: Record<string, unknown>) => update("clinical_update_declared_medication", id, base, patch);
export const invalidateDeclaredMedication = (id: string, base: EditBase, reason?: string) => invalidate("clinical_invalidate_declared_medication", id, base, reason ?? null);
export const createCarePlan = (input: unknown) => create("clinical_create_care_plan", input);
export const updateCarePlan = (id: string, base: EditBase, patch: Record<string, unknown>) => update("clinical_update_care_plan", id, base, patch);
export const invalidateCarePlan = (id: string, base: EditBase, reason?: string) => invalidate("clinical_invalidate_care_plan", id, base, reason ?? null);
export const listCarePlans = (patientId: string) => list("clinical_list_care_plans", patientId);
export const getCarePlan = (patientId: string, entityId: string) => invoke<EntityView<unknown>>("clinical_get_care_plan", { request: { patientId, entityId } });
export const addCarePlanGoal = (input: unknown) => create("clinical_add_care_plan_goal", input);
export const updateCarePlanGoal = (id: string, base: EditBase, patch: Record<string, unknown>) => update("clinical_update_care_plan_goal", id, base, patch);
export const evaluateCarePlanGoal = (id: string, base: EditBase, evaluationStatus: string, note: string | null = null) => invoke<MutationOutcome>("clinical_evaluate_care_plan_goal", { request: { entityId: id, base, evaluationStatus, note } });
export const invalidateCarePlanGoal = (id: string, base: EditBase, reason?: string) => invalidate("clinical_invalidate_care_plan_goal", id, base, reason ?? null);
export const addCarePlanAction = (input: unknown) => create("clinical_add_care_plan_action", input);
export const updateCarePlanAction = (id: string, base: EditBase, patch: Record<string, unknown>) => update("clinical_update_care_plan_action", id, base, patch);
export const completeCarePlanAction = (id: string, base: EditBase, completedAt: string | null = null, completionNote: string | null = null) => invoke<MutationOutcome>("clinical_complete_care_plan_action", { request: { entityId: id, base, completedAt, completionNote } });
export const invalidateCarePlanAction = (id: string, base: EditBase, reason?: string) => invalidate("clinical_invalidate_care_plan_action", id, base, reason ?? null);
export const addCarePlanReview = (input: unknown) => create("clinical_add_care_plan_review", input);
export const invalidateCarePlanReview = (id: string, base: EditBase, reason?: string) => invalidate("clinical_invalidate_care_plan_review", id, base, reason ?? null);
const careChildren = (command: string, patientId: string, planId: string) => invoke<EntityView<unknown>[]>(command, { request: { patientId, planId } });
export const listCarePlanGoals = (patientId: string, planId: string) => careChildren("clinical_list_care_plan_goals", patientId, planId);
export const listCarePlanActions = (patientId: string, planId: string) => careChildren("clinical_list_care_plan_actions", patientId, planId);
export const listCarePlanReviews = (patientId: string, planId: string) => careChildren("clinical_list_care_plan_reviews", patientId, planId);
const careChild = (command: string, patientId: string, entityId: string) => invoke<EntityView<unknown>>(command, { request: { patientId, entityId } });
export const getCarePlanGoal = (patientId: string, goalId: string) => careChild("clinical_get_care_plan_goal", patientId, goalId);
export const getCarePlanAction = (patientId: string, actionId: string) => careChild("clinical_get_care_plan_action", patientId, actionId);
export const getCarePlanReview = (patientId: string, reviewId: string) => careChild("clinical_get_care_plan_review", patientId, reviewId);
export const createDiagnosticReport = (input: unknown) => create("clinical_create_diagnostic_report", input);
export const updateDiagnosticReport = (id: string, base: EditBase, patch: Record<string, unknown>) => update("clinical_update_diagnostic_report", id, base, patch);
export const correctDiagnosticReport = (id: string, base: EditBase, correction: { correctionReason: string; results: Record<string, unknown>[] }) => invoke<MutationOutcome>("clinical_correct_diagnostic_report", { request: { entityId: id, base, correction } });
export const invalidateDiagnosticReport = (id: string, base: EditBase, reason?: string) => invalidate("clinical_invalidate_diagnostic_report", id, base, reason ?? null);
export const listDiagnosticReports = (patientId: string) => list("clinical_list_diagnostic_reports", patientId);
export const getDiagnosticReport = (patientId: string, reportId: string) => invoke<EntityView<unknown>>("clinical_get_diagnostic_report", { request: { patientId, entityId: reportId } });
export const addDiagnosticReportResult = (input: unknown) => create("clinical_add_diagnostic_report_result", input);
export const updateDiagnosticReportResult = (id: string, base: EditBase, patch: Record<string, unknown>) => update("clinical_update_diagnostic_report_result", id, base, patch);
export const invalidateDiagnosticReportResult = (id: string, base: EditBase, reason?: string) => invalidate("clinical_invalidate_diagnostic_report_result", id, base, reason ?? null);
export const listDiagnosticReportResults = (patientId: string, reportId: string) => invoke<EntityView<unknown>[]>("clinical_list_diagnostic_report_results", { request: { patientId, reportId } });
export const uploadReportAttachment = (input: { patientId: string; reportId?: string; fileName: string; contentType: string; byteSize: number; sha256: string; contentBase64: string }) => create("clinical_upload_report_attachment", input);
export const invalidateReportAttachment = (id: string, base: EditBase, reason?: string) => invalidate("clinical_invalidate_report_attachment", id, base, reason ?? null);
export const getReportAttachment = (patientId: string, attachmentId: string) => invoke<EntityView<unknown>>("clinical_get_report_attachment", { request: { patientId, entityId: attachmentId } });
export interface AttachmentContent { bytes: number[]; contentType: string | null; fileName: string; byteSize: number; sha256: string }
export const downloadReportAttachmentContent = (patientId: string, attachmentId: string) => invoke<AttachmentContent>("clinical_download_report_attachment_content", { request: { patientId, entityId: attachmentId } });
export const getRemoteDiagnosticReports = (patientId: string, page?: number, shows?: number) => invoke("clinical_get_remote_diagnostic_reports", { request: { patientId, entityId: null, page, shows } });
export const getRemoteDiagnosticReportResults = (patientId: string, reportId: string, page?: number, shows?: number) => invoke("clinical_get_remote_diagnostic_report_results", { request: { patientId, entityId: reportId, page, shows } });
export const getRemoteReportAttachment = (patientId: string, attachmentId: string) => invoke("clinical_get_remote_report_attachment", { request: { patientId, entityId: attachmentId } });
export const reviewDeclaredMedication = (id: string, base: EditBase) => invoke<MutationOutcome>("clinical_review_declared_medication", { request: { entityId: id, base } });
export const listDeclaredMedications = (patientId: string, filters: { recordStatus?: string; reviewStatus?: string; sourceType?: string } = {}) =>
  invoke<EntityView<unknown>[]>("clinical_list_declared_medications", { request: { patientId, ...filters } });
export const getClinicalProfile = (patientId: string, asOf: string) => invoke("clinical_get_profile", { request: { patientId, asOf } });
export const listConditions = (patientId: string) => list("clinical_list_conditions", patientId);
export const listAllergies = (patientId: string) => list("clinical_list_allergies", patientId);
export const listEncounters = (patientId: string) => list("clinical_list_encounters", patientId);
export const listNotes = (patientId: string) => list("clinical_list_notes", patientId);
export const listAntecedents = (patientId: string) => list("clinical_list_antecedents", patientId);
export const listImmunizations = (patientId: string) => list("clinical_list_immunizations", patientId);
export const getLastVisit = (patientId: string) => invoke("clinical_get_last_visit", { request: { patientId, entityId: null } });
export const getMeasurementSummary = (patientId: string) => invoke("clinical_get_measurement_summary", { request: { patientId, entityId: null } });
export const getClinicalHistory = (request: { patientId: string; sources?: string[]; page: number; shows: number }) => invoke("clinical_get_history", { request });

export const getCondition = (patientId: string, entityId: string) => invoke<EntityView<unknown>>("clinical_get_condition", { request: { patientId, entityId } });
export const getAllergy = (patientId: string, entityId: string) => invoke<EntityView<unknown>>("clinical_get_allergy", { request: { patientId, entityId } });
export const getEncounter = (patientId: string, entityId: string) => invoke<EntityView<unknown>>("clinical_get_encounter", { request: { patientId, entityId } });
export const getNote = (patientId: string, entityId: string) => invoke<EntityView<unknown>>("clinical_get_note", { request: { patientId, entityId } });
export const getAntecedent = (patientId: string, entityId: string) => invoke<EntityView<unknown>>("clinical_get_antecedent", { request: { patientId, entityId } });
export const getImmunization = (patientId: string, entityId: string) => invoke<EntityView<unknown>>("clinical_get_immunization", { request: { patientId, entityId } });
export const getDeclaredMedication = (patientId: string, entityId: string) => invoke<EntityView<unknown>>("clinical_get_declared_medication", { request: { patientId, entityId } });
export const listMeasurements = (patientId: string, kind: string) => invoke("clinical_list_measurements", { request: { patientId, kind } });

const remote = (command: string, patientId: string, entityId: string | null = null) => invoke(command, { request: { patientId, entityId } });
export const getRemoteConditionHistory = (patientId: string, id: string) => remote("clinical_get_remote_condition_history", patientId, id);
export const getRemoteAllergyHistory = (patientId: string, id: string) => remote("clinical_get_remote_allergy_history", patientId, id);
export const getRemoteEncounterHistory = (patientId: string, id: string) => remote("clinical_get_remote_encounter_history", patientId, id);
export const getRemoteNoteHistory = (patientId: string, id: string) => remote("clinical_get_remote_note_history", patientId, id);
export const getRemoteAntecedentHistory = (patientId: string, id: string) => remote("clinical_get_remote_antecedent_history", patientId, id);
export const getRemoteMeasurementHistory = (patientId: string, id: string) => remote("clinical_get_remote_measurement_history", patientId, id);
export const getRemoteImmunizationHistory = (patientId: string, id: string) => remote("clinical_get_remote_immunization_history", patientId, id);
export const getRemoteProfileHistory = (patientId: string) => remote("clinical_get_remote_profile_history", patientId);
export const getRemoteBirthDateChanges = (patientId: string) => remote("clinical_get_remote_birth_date_changes", patientId);
export const getRemoteLastVisit = (patientId: string) => remote("clinical_get_remote_last_visit", patientId);
export const getRemoteMeasurementSummary = (patientId: string) => remote("clinical_get_remote_measurement_summary", patientId);
export const getRemoteClinicalHistory = (patientId: string) => remote("clinical_get_remote_clinical_history", patientId);
export const getRemoteDeclaredMedicationHistory = (patientId: string, id: string) => remote("clinical_get_remote_declared_medication_history", patientId, id);
const remoteCare = (command: string, patientId: string, planId: string | null = null, entityId: string | null = null, page?: number, shows?: number) =>
  invoke(command, { request: { patientId, planId, entityId, page, shows } });
export const getRemoteCarePlans = (patientId: string, page?: number, shows?: number) => invoke("clinical_get_remote_care_plans", { request: { patientId, entityId: null, page, shows } });
export const getRemoteCarePlanHistory = (patientId: string, planId: string) => remoteCare("clinical_get_remote_care_plan_history", patientId, planId);
export const getRemoteCarePlanGoals = (patientId: string, planId: string, page?: number, shows?: number) => remoteCare("clinical_get_remote_care_plan_goals", patientId, planId, null, page, shows);
export const getRemoteCarePlanGoal = (patientId: string, planId: string, goalId: string) => remoteCare("clinical_get_remote_care_plan_goal", patientId, planId, goalId);
export const getRemoteCarePlanGoalHistory = (patientId: string, planId: string, goalId: string) => remoteCare("clinical_get_remote_care_plan_goal_history", patientId, planId, goalId);
export const getRemoteCarePlanActions = (patientId: string, planId: string, page?: number, shows?: number) => remoteCare("clinical_get_remote_care_plan_actions", patientId, planId, null, page, shows);
export const getRemoteCarePlanAction = (patientId: string, planId: string, actionId: string) => remoteCare("clinical_get_remote_care_plan_action", patientId, planId, actionId);
export const getRemoteCarePlanActionHistory = (patientId: string, planId: string, actionId: string) => remoteCare("clinical_get_remote_care_plan_action_history", patientId, planId, actionId);
export const getRemoteCarePlanReviews = (patientId: string, planId: string, page?: number, shows?: number) => remoteCare("clinical_get_remote_care_plan_reviews", patientId, planId, null, page, shows);
export const getRemoteCarePlanReview = (patientId: string, planId: string, reviewId: string) => remoteCare("clinical_get_remote_care_plan_review", patientId, planId, reviewId);
export const getRemoteCarePlanReviewHistory = (patientId: string, planId: string, reviewId: string) => remoteCare("clinical_get_remote_care_plan_review_history", patientId, planId, reviewId);
export const getRemoteDeclaredMedications = (patientId: string, filters: { recordStatus?: string; reviewStatus?: string; sourceType?: string; page?: number; shows?: number } = {}) =>
  invoke("clinical_get_remote_declared_medications", { request: { patientId, entityId: null, ...filters } });

export const listSpecialtyTemplates = () => invoke<EntityView<unknown>[]>("clinical_list_specialty_templates", { request: {} });
export const getSpecialtyTemplate = (templateId: string) => invoke<EntityView<unknown>>("clinical_get_specialty_template", { request: { patientId: "", entityId: templateId } });
export const createSpecialtyTemplate = (input: unknown) => create("clinical_create_specialty_template", input);
export const updateSpecialtyTemplate = (id: string, base: EditBase, patch: Record<string, unknown>) => update("clinical_update_specialty_template", id, base, patch);
export const retireSpecialtyTemplate = (id: string, base: EditBase) => invoke<MutationOutcome>("clinical_retire_specialty_template", { request: { entityId: id, base } });
export const listSpecialtyRecords = (patientId: string, templateId?: string) =>
  invoke<EntityView<unknown>[]>("clinical_list_specialty_records", { request: { patientId, templateId: templateId ?? null } });
export const getSpecialtyRecord = (recordId: string) => invoke<EntityView<unknown>>("clinical_get_specialty_record", { request: { patientId: "", entityId: recordId } });
export const captureSpecialtyRecord = (input: unknown) => create("clinical_capture_specialty_record", input);
export const updateSpecialtyRecord = (id: string, base: EditBase, patch: Record<string, unknown>) => update("clinical_update_specialty_record", id, base, patch);
export const invalidateSpecialtyRecord = (id: string, base: EditBase, reason?: string) => invalidate("clinical_invalidate_specialty_record", id, base, reason ?? null);
export const getRemoteSpecialtyTemplates = (filters: { templateStatus?: string; page?: number; shows?: number } = {}) =>
  invoke("clinical_get_remote_specialty_templates", { request: { patientId: "", ...filters } });
export const getRemoteSpecialtyTemplate = (templateId: string) =>
  invoke("clinical_get_remote_specialty_template", { request: { patientId: "", templateId } });
export const getRemoteSpecialtyTemplateHistory = (templateId: string) =>
  invoke("clinical_get_remote_specialty_template_history", { request: { patientId: "", templateId } });
export const getRemoteSpecialtyRecords = (patientId: string, filters: { templateId?: string; page?: number; shows?: number } = {}) =>
  invoke("clinical_get_remote_specialty_records", { request: { patientId, entityId: null, ...filters } });
export const getRemoteSpecialtyRecord = (patientId: string, recordId: string) =>
  invoke("clinical_get_remote_specialty_record", { request: { patientId, entityId: recordId } });
export const getRemoteSpecialtyRecordHistory = (patientId: string, recordId: string) =>
  invoke("clinical_get_remote_specialty_record_history", { request: { patientId, entityId: recordId } });

export const listDentalFindings = (patientId: string, filters: { toothFdi?: number; findingKind?: string; findingStatus?: string; recordStatus?: string } = {}) =>
  invoke<EntityView<unknown>[]>("clinical_list_dental_findings", { request: { patientId, ...filters } });
export const getDentalFinding = (findingId: string) => invoke<EntityView<unknown>>("clinical_get_dental_finding", { request: { patientId: "", entityId: findingId } });
export const recordDentalFinding = (input: unknown) => create("clinical_record_dental_finding", input);
export const updateDentalFinding = (id: string, base: EditBase, patch: Record<string, unknown>) => update("clinical_update_dental_finding", id, base, patch);
export const resolveDentalFinding = (id: string, base: EditBase) => invoke<MutationOutcome>("clinical_resolve_dental_finding", { request: { entityId: id, base } });
export const invalidateDentalFinding = (id: string, base: EditBase, reason?: string) => invalidate("clinical_invalidate_dental_finding", id, base, reason ?? null);
export const listDentalTreatments = (patientId: string, findingId: string) =>
  invoke<EntityView<unknown>[]>("clinical_list_dental_treatments", { request: { patientId, findingId } });
export const getDentalTreatment = (treatmentId: string) => invoke<EntityView<unknown>>("clinical_get_dental_treatment", { request: { patientId: "", entityId: treatmentId } });
export const addDentalTreatment = (input: unknown) => create("clinical_add_dental_treatment", input);
export const updateDentalTreatment = (id: string, base: EditBase, patch: Record<string, unknown>) => update("clinical_update_dental_treatment", id, base, patch);
export const invalidateDentalTreatment = (id: string, base: EditBase, reason?: string) => invalidate("clinical_invalidate_dental_treatment", id, base, reason ?? null);
export const getRemoteDentalFindings = (patientId: string, filters: { toothFdi?: number; findingKind?: string; findingStatus?: string; recordStatus?: string; page?: number; shows?: number } = {}) =>
  invoke("clinical_get_remote_dental_findings", { request: { patientId, entityId: null, ...filters } });
export const getRemoteDentalFinding = (patientId: string, findingId: string) =>
  invoke("clinical_get_remote_dental_finding", { request: { patientId, entityId: findingId } });
export const getRemoteDentalFindingHistory = (patientId: string, findingId: string) =>
  invoke("clinical_get_remote_dental_finding_history", { request: { patientId, entityId: findingId } });
export const getRemoteDentalTreatments = (patientId: string, findingId: string, page?: number, shows?: number) =>
  invoke("clinical_get_remote_dental_treatments", { request: { patientId, planId: findingId, entityId: null, page, shows } });
export const getRemoteDentalTreatment = (patientId: string, treatmentId: string) =>
  invoke("clinical_get_remote_dental_treatment", { request: { patientId, entityId: treatmentId } });
export const getRemoteDentalTreatmentHistory = (patientId: string, treatmentId: string) =>
  invoke("clinical_get_remote_dental_treatment_history", { request: { patientId, entityId: treatmentId } });
export const getMeasurementSeries = (patientId: string, kind: string, page?: number, shows?: number) =>
  invoke("clinical_get_measurement_series", { request: { patientId, kind, page, shows } });
export const getGrowth = (patientId: string, indicator: string) =>
  invoke("clinical_get_growth", { request: { patientId, indicator } });

export interface ClinicalPermissions { clinicalProfile: ClinicalLevel; conditions: ClinicalLevel; allergies: ClinicalLevel; encounters: ClinicalLevel; notes: ClinicalLevel; measurements: ClinicalLevel; immunizations: ClinicalLevel; antecedents: ClinicalLevel; carePlans: ClinicalLevel; declaredMedications: ClinicalLevel; diagnosticReports: ClinicalLevel; specialtyTemplates: ClinicalLevel }
export const getClinicalAccess = () => invoke<{ clinicalPermissions: ClinicalPermissions }>("clinical_get_access");
export const visibleClinical = <T,>(row: EntityView<T>): T | null => row.provisional?.state ?? row.accepted?.state ?? null;
