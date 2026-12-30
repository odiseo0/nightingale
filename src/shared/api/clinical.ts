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

export interface SexAtBirthWriteInput {
  patientId: string;
  sex: SexAtBirth | null;
  source?: SourceType | null;
  asOf: string;
}

export interface PerinatalProfileWriteInput {
  patientId: string;
  gestationalAgeWeeks?: number | null;
  gestationalAgeDays?: number | null;
  birthWeightG?: number | null;
  deliveryMode?: DeliveryMode | null;
  apgar1min?: number | null;
  apgar5min?: number | null;
  birthLengthCm?: string | null;
  birthHeadCircumferenceCm?: string | null;
  bloodTypeRh?: BloodTypeRh | null;
  prenatalVisitsCount?: number | null;
  prenatalComplicationsNote?: string | null;
  perinatalComplicationsNote?: string | null;
  nicuStayDays?: number | null;
  neonatalJaundice?: boolean | null;
  source?: SourceType | null;
  asOf: string;
}

export interface SectionReviewWriteInput {
  patientId: string;
  section: "conditions" | "allergies";
  status: InformationStatus;
  source?: SourceType | null;
}

export interface NewConditionInput {
  patientId: string;
  name: string;
  clinicalStatus: ConditionClinicalStatus;
  verificationStatus: ConditionVerificationStatus;
  sourceType: SourceType;
  onsetDate: string | null;
  abatementDate: string | null;
  icd10Code?: string | null;
  icd10Display?: string | null;
}

export interface NewAllergyInput {
  patientId: string;
  substance: string;
  kind: AllergyType;
  reactionDescription: string | null;
  reactionSeverity?: AllergyReactionSeverity | null;
  clinicalStatus: AllergyClinicalStatus;
  verificationStatus: AllergyVerificationStatus;
  sourceType: SourceType;
  onsetDate: string | null;
  lastOccurrenceDate: string | null;
}

export interface NewEncounterInput {
  patientId: string;
  appointmentId: string | null;
  attendingProfessionalId: string;
  assistantUserId?: string | null;
  occurredAt: string | null;
  endedAt: string | null;
  capturedAtLocal: string | null;
  reason: string | null;
  reasonSourceType: SourceType;
  historyPresentIllness: string | null;
  findings: string | null;
  assessment: string | null;
  indications: string | null;
  encounterKind?: EncounterKind | null;
  informantContactId?: string | null;
  iceIdeas?: string | null;
  iceConcerns?: string | null;
  iceExpectations?: string | null;
  whyNowNote?: string | null;
  socratesSummary?: string | null;
  isAdolescentConfidential?: boolean;
}

export interface NewNoteInput {
  patientId: string;
  body: string;
  encounter: EncounterLinkInput | null;
  capturedAtLocal: string | null;
  isAdolescentConfidential?: boolean;
}

export interface NewAntecedentInput {
  patientId: string;
  category: AntecedentCategory;
  content: string;
  encounter: EncounterLinkInput | null;
  relatedPersonDescription: string | null;
  occurrenceDate: string | null;
  sourceType: SourceType;
  capturedAtLocal: string | null;
}

export interface NewMeasurementInput {
  patientId: string;
  encounter: EncounterLinkInput | null;
  kind: MeasurementState["kind"];
  measuredAt: string | null;
  capturedAtLocal: string | null;
  method: string | null;
  bodySite: string | null;
  value: number | null;
  systolicValue: number | null;
  diastolicValue: number | null;
  unit: string;
}

export interface NewImmunizationInput {
  patientId: string;
  vaccineName: string;
  occurrenceDate: string;
  encounter: EncounterLinkInput | null;
  recordKind: ImmunizationRecordKind;
  sourceType: SourceType;
  productName?: string | null;
  doseDescription?: string | null;
  lotNumber?: string | null;
  route?: string | null;
  bodySite?: string | null;
  locationText?: string | null;
  administratorName?: string | null;
  cvxCode?: string | null;
  manufacturer?: string | null;
  expirationDate?: string | null;
  fundingSource?: ImmunizationFundingSource | null;
  adverseEventNote?: string | null;
  contraindicationNote?: string | null;
  capturedAtLocal: string | null;
}

export interface NewDeclaredMedicationInput {
  patientId: string;
  medicationName: string;
  sourceType: MedicationSourceType;
  encounterId: string | null;
  doseDescription: string | null;
  frequencyDescription: string | null;
  routeDescription: string | null;
  prescriberName: string | null;
  medicationCategory?: MedicationCategory | null;
  startDate: string | null;
  endDate: string | null;
  capturedAtLocal: string | null;
}

export const setSexAtBirth = (input: SexAtBirthWriteInput, base?: EditBase) => invoke<MutationOutcome>("clinical_set_sex_at_birth", { request: { input, base: base ?? null } });
export const setPerinatalProfile = (input: PerinatalProfileWriteInput, base?: EditBase) => invoke<MutationOutcome>("clinical_set_perinatal_profile", { request: { input, base: base ?? null } });
export const setSectionReview = (input: SectionReviewWriteInput, base?: EditBase) => invoke<MutationOutcome>("clinical_set_section_review", { request: { input, base: base ?? null } });
export const createCondition = (input: NewConditionInput) => create("clinical_create_condition", input);
export const updateCondition = (id: string, base: EditBase, patch: Record<string, unknown>) => update("clinical_update_condition", id, base, patch);
export const invalidateCondition = (id: string, base: EditBase, reason?: string) => invalidate("clinical_invalidate_condition", id, base, reason ?? null);
export const createAllergy = (input: NewAllergyInput) => create("clinical_create_allergy", input);
export const updateAllergy = (id: string, base: EditBase, patch: Record<string, unknown>) => update("clinical_update_allergy", id, base, patch);
export const invalidateAllergy = (id: string, base: EditBase, reason?: string) => invalidate("clinical_invalidate_allergy", id, base, reason ?? null);
export const createEncounter = (input: NewEncounterInput) => create("clinical_create_encounter", input);
export const updateEncounter = (id: string, base: EditBase, patch: Record<string, unknown>) => update("clinical_update_encounter", id, base, patch);
export const invalidateEncounter = (id: string, base: EditBase, reason?: string) => invalidate("clinical_invalidate_encounter", id, base, reason ?? null);
export const closeEncounter = (id: string, base: EditBase) => invoke<MutationOutcome>("clinical_close_encounter", { request: { entityId: id, base } });
export interface NewEncounterAddendumInput {
  patientId: string;
  encounterId: string;
  body: string;
  capturedAtLocal?: string | null;
}
export interface EncounterAddendumState {
  addendumId: string;
  patientId: string;
  encounterId: string;
  body: string;
  authorUserId: string;
  capturedAtLocal?: string | null;
  isAdolescentConfidential?: boolean;
  createdAt: string;
  version: number;
}
export const addEncounterAddendum = (input: NewEncounterAddendumInput) => create("clinical_add_encounter_addendum", input);
export const listEncounterAddenda = (patientId: string, encounterId: string | null = null, includeInvalidated = false) =>
  invoke<EntityView<EncounterAddendumState>[]>("clinical_list_encounter_addenda", { request: { patientId, encounterId, includeInvalidated } });
export const getEncounterAddendum = (patientId: string, addendumId: string) =>
  invoke<EntityView<EncounterAddendumState>>("clinical_get_encounter_addendum", { request: { patientId, entityId: addendumId } });
export const createNote = (input: NewNoteInput) => create("clinical_create_note", input);
export const updateNote = (id: string, base: EditBase, patch: Record<string, unknown>) => update("clinical_update_note", id, base, patch);
export const invalidateNote = (id: string, base: EditBase, reason?: string) => invalidate("clinical_invalidate_note", id, base, reason ?? null);
export const createAntecedent = (input: NewAntecedentInput) => create("clinical_create_antecedent", input);
export const updateAntecedent = (id: string, base: EditBase, patch: Record<string, unknown>) => update("clinical_update_antecedent", id, base, patch);
export const invalidateAntecedent = (id: string, base: EditBase, reason?: string) => invalidate("clinical_invalidate_antecedent", id, base, reason ?? null);
export const recordMeasurement = (input: NewMeasurementInput) => create("clinical_record_measurement", input);
export const recordMeasurementsBatch = (inputs: NewMeasurementInput[]) => invoke<MutationOutcome[]>("clinical_record_measurements_batch", { request: { inputs } });
export const correctMeasurement = (id: string, base: EditBase, patch: Record<string, unknown>) => update("clinical_correct_measurement", id, base, patch);
export const invalidateMeasurement = (id: string, base: EditBase, reason?: string) => invalidate("clinical_invalidate_measurement", id, base, reason ?? null);
export const recordImmunization = (input: NewImmunizationInput) => create("clinical_record_immunization", input);
export const recordImmunizationsBatch = (inputs: NewImmunizationInput[]) => invoke<MutationOutcome[]>("clinical_record_immunizations_batch", { request: { inputs } });
export const updateImmunization = (id: string, base: EditBase, patch: Record<string, unknown>) => update("clinical_update_immunization", id, base, patch);
export const invalidateImmunization = (id: string, base: EditBase, reason?: string) => invalidate("clinical_invalidate_immunization", id, base, reason ?? null);
export const declareMedication = (input: NewDeclaredMedicationInput) => create("clinical_declare_medication", input);
export const updateDeclaredMedication = (id: string, base: EditBase, patch: Record<string, unknown>) => update("clinical_update_declared_medication", id, base, patch);
export const invalidateDeclaredMedication = (id: string, base: EditBase, reason?: string) => invalidate("clinical_invalidate_declared_medication", id, base, reason ?? null);
export interface NewCarePlanInput {
  patientId: string;
  title: string;
  encounterId: string | null;
  conditionId: string | null;
  purpose: string | null;
  startDate: string | null;
  expectedEndDate: string | null;
  treatmentPhase?: string | null;
  clinicalLifecycleStatus?: string | null;
  alternativeGroupId?: string | null;
  alternativeLabel?: string | null;
  isSelectedAlternative?: boolean | null;
  provisionalDueDate?: string | null;
  capturedAtLocal: string | null;
}

export interface NewCarePlanGoalInput {
  planId: string;
  patientId: string;
  description: string;
  goalKind: string;
  measurementKind: string | null;
  targetValue: string | number | null;
  unit: string | null;
  expectedResult: string | null;
  referenceDescription: string | null;
  dueDate: string | null;
}

export interface NewCarePlanActionInput {
  planId: string;
  patientId: string;
  description: string;
  goalId: string | null;
  dueDate: string | null;
  responsibleUserId: string | null;
}

export interface NewCarePlanReviewInput {
  planId: string;
  patientId: string;
  summary: string;
  findings: string | null;
  reviewedAt: string;
  nextReviewDate: string | null;
}

export interface NewDiagnosticReportInput {
  patientId: string;
  sourceName: string | null;
  sourceType: SourceType | null;
  reportKind: string;
  reportStatus: string;
  imagingModality?: string | null;
  teethFdi?: number[] | null;
  encounterId: string | null;
  sampleDate: string | null;
  issuedDate: string | null;
  clinicalSummary: string | null;
  capturedAtLocal: string | null;
}

export interface NewDiagnosticReportResultInput {
  reportId: string;
  patientId: string;
  analyteName: string;
  resultKind: string;
  value: string | number | null;
  unit: string | null;
  referenceLow: string | number | null;
  referenceHigh: string | number | null;
  referenceText: string | null;
  textValue: string | null;
}

export interface NewSpecialtyTemplateInput {
  name: string;
  specialty: string;
  changeNote: string | null;
  fields: SpecialtyTemplateField[];
}

export interface NewSpecialtyRecordInput {
  templateId: string;
  patientId: string;
  encounterId: string | null;
  recordedAt: string;
  values: SpecialtyRecordValue[];
}

export interface NewDentalFindingInput {
  layer: OdontogramLayer;
  toothFdi: number;
  findingKind: string;
  surface: string | null;
  patientId: string;
  encounterId: string | null;
  recordedDate: string | null;
  capturedAtLocal: string | null;
  note: string | null;
}

export interface NewDentalTreatmentInput {
  treatmentKind: string;
  findingId: string;
  patientId: string;
  performedDate: string | null;
  note: string | null;
}

export const createCarePlan = (input: NewCarePlanInput) => create("clinical_create_care_plan", input);
export const updateCarePlan = (id: string, base: EditBase, patch: Record<string, unknown>) => update("clinical_update_care_plan", id, base, patch);
export const invalidateCarePlan = (id: string, base: EditBase, reason?: string) => invalidate("clinical_invalidate_care_plan", id, base, reason ?? null);
export const listCarePlans = (patientId: string) => list("clinical_list_care_plans", patientId);
export const getCarePlan = (patientId: string, entityId: string) => invoke<EntityView<unknown>>("clinical_get_care_plan", { request: { patientId, entityId } });
export const addCarePlanGoal = (input: NewCarePlanGoalInput) => create("clinical_add_care_plan_goal", input);
export const updateCarePlanGoal = (id: string, base: EditBase, patch: Record<string, unknown>) => update("clinical_update_care_plan_goal", id, base, patch);
export const evaluateCarePlanGoal = (id: string, base: EditBase, evaluationStatus: string, note: string | null = null) => invoke<MutationOutcome>("clinical_evaluate_care_plan_goal", { request: { entityId: id, base, evaluationStatus, note } });
export const invalidateCarePlanGoal = (id: string, base: EditBase, reason?: string) => invalidate("clinical_invalidate_care_plan_goal", id, base, reason ?? null);
export const addCarePlanAction = (input: NewCarePlanActionInput) => create("clinical_add_care_plan_action", input);
export const updateCarePlanAction = (id: string, base: EditBase, patch: Record<string, unknown>) => update("clinical_update_care_plan_action", id, base, patch);
export const completeCarePlanAction = (id: string, base: EditBase, completedAt: string | null = null, completionNote: string | null = null) => invoke<MutationOutcome>("clinical_complete_care_plan_action", { request: { entityId: id, base, completedAt, completionNote } });
export const invalidateCarePlanAction = (id: string, base: EditBase, reason?: string) => invalidate("clinical_invalidate_care_plan_action", id, base, reason ?? null);
export const addCarePlanReview = (input: NewCarePlanReviewInput) => create("clinical_add_care_plan_review", input);
export const invalidateCarePlanReview = (id: string, base: EditBase, reason?: string) => invalidate("clinical_invalidate_care_plan_review", id, base, reason ?? null);
const careChildren = (command: string, patientId: string, planId: string) => invoke<EntityView<unknown>[]>(command, { request: { patientId, planId } });
export const listCarePlanGoals = (patientId: string, planId: string) => careChildren("clinical_list_care_plan_goals", patientId, planId);
export const listCarePlanActions = (patientId: string, planId: string) => careChildren("clinical_list_care_plan_actions", patientId, planId);
export const listCarePlanReviews = (patientId: string, planId: string) => careChildren("clinical_list_care_plan_reviews", patientId, planId);
const careChild = (command: string, patientId: string, entityId: string) => invoke<EntityView<unknown>>(command, { request: { patientId, entityId } });
export const getCarePlanGoal = (patientId: string, goalId: string) => careChild("clinical_get_care_plan_goal", patientId, goalId);
export const getCarePlanAction = (patientId: string, actionId: string) => careChild("clinical_get_care_plan_action", patientId, actionId);
export const getCarePlanReview = (patientId: string, reviewId: string) => careChild("clinical_get_care_plan_review", patientId, reviewId);
export const createDiagnosticReport = (input: NewDiagnosticReportInput) => create("clinical_create_diagnostic_report", input);
export const updateDiagnosticReport = (id: string, base: EditBase, patch: Record<string, unknown>) => update("clinical_update_diagnostic_report", id, base, patch);
export const correctDiagnosticReport = (id: string, base: EditBase, correction: CorrectionInput | { correctionReason: string; results: Record<string, unknown>[] }) => invoke<MutationOutcome>("clinical_correct_diagnostic_report", { request: { entityId: id, base, correction } });
export const invalidateDiagnosticReport = (id: string, base: EditBase, reason?: string) => invalidate("clinical_invalidate_diagnostic_report", id, base, reason ?? null);
export const listDiagnosticReports = (patientId: string) => list("clinical_list_diagnostic_reports", patientId);
export const getDiagnosticReport = (patientId: string, reportId: string) => invoke<EntityView<unknown>>("clinical_get_diagnostic_report", { request: { patientId, entityId: reportId } });
export const addDiagnosticReportResult = (input: NewDiagnosticReportResultInput) => create("clinical_add_diagnostic_report_result", input);
export const addDiagnosticReportResultsBatch = (inputs: NewDiagnosticReportResultInput[]) => invoke<MutationOutcome[]>("clinical_add_diagnostic_report_results_batch", { request: { inputs } });
export const updateDiagnosticReportResult = (id: string, base: EditBase, patch: Record<string, unknown>) => update("clinical_update_diagnostic_report_result", id, base, patch);
export const invalidateDiagnosticReportResult = (id: string, base: EditBase, reason?: string) => invalidate("clinical_invalidate_diagnostic_report_result", id, base, reason ?? null);
export const listDiagnosticReportResults = (patientId: string, reportId: string) => invoke<EntityView<unknown>[]>("clinical_list_diagnostic_report_results", { request: { patientId, reportId } });
export const uploadReportAttachment = (input: { patientId: string; reportId?: string; fileName: string; contentType: string; byteSize: number; sha256: string; contentBase64: string }) => create("clinical_upload_report_attachment", input);
export const invalidateReportAttachment = (id: string, base: EditBase, reason?: string) => invalidate("clinical_invalidate_report_attachment", id, base, reason ?? null);
export const getReportAttachment = (patientId: string, attachmentId: string) => invoke<EntityView<unknown>>("clinical_get_report_attachment", { request: { patientId, entityId: attachmentId } });
export const listReportAttachments = (patientId: string, reportId: string) => invoke<EntityView<unknown>[]>("clinical_list_report_attachments", { request: { patientId, reportId } });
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
export const listSpecialtyTemplateVersions = () => invoke<SpecialtyTemplateState[]>("clinical_list_specialty_template_versions");
export const getSpecialtyTemplate = (templateId: string) => invoke<EntityView<unknown>>("clinical_get_specialty_template", { request: { patientId: "", entityId: templateId } });
export const createSpecialtyTemplate = (input: NewSpecialtyTemplateInput) => create("clinical_create_specialty_template", input);
export const updateSpecialtyTemplate = (id: string, base: EditBase, patch: Record<string, unknown>) => update("clinical_update_specialty_template", id, base, patch);
export const retireSpecialtyTemplate = (id: string, base: EditBase) => invoke<MutationOutcome>("clinical_retire_specialty_template", { request: { entityId: id, base } });
export const listSpecialtyRecords = (patientId: string, templateId?: string) =>
  invoke<EntityView<unknown>[]>("clinical_list_specialty_records", { request: { patientId, templateId: templateId ?? null } });
export const getSpecialtyRecord = (recordId: string) => invoke<EntityView<unknown>>("clinical_get_specialty_record", { request: { patientId: "", entityId: recordId } });
export const captureSpecialtyRecord = (input: NewSpecialtyRecordInput) => create("clinical_capture_specialty_record", input);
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

export const listDentalFindings = (patientId: string, filters: { layer?: OdontogramLayer; toothFdi?: number; findingKind?: string; findingStatus?: string; recordStatus?: string } = {}) =>
  invoke<EntityView<unknown>[]>("clinical_list_dental_findings", { request: { patientId, ...filters } });
export const getDentalFinding = (findingId: string) => invoke<EntityView<unknown>>("clinical_get_dental_finding", { request: { patientId: "", entityId: findingId } });
export const recordDentalFinding = (input: NewDentalFindingInput) => create("clinical_record_dental_finding", input);
export const updateDentalFinding = (id: string, base: EditBase, patch: Record<string, unknown>) => update("clinical_update_dental_finding", id, base, patch);
export const resolveDentalFinding = (id: string, base: EditBase) => invoke<MutationOutcome>("clinical_resolve_dental_finding", { request: { entityId: id, base } });
export const invalidateDentalFinding = (id: string, base: EditBase, reason?: string) => invalidate("clinical_invalidate_dental_finding", id, base, reason ?? null);
export const listDentalTreatments = (patientId: string, findingId: string) =>
  invoke<EntityView<unknown>[]>("clinical_list_dental_treatments", { request: { patientId, findingId } });
export const getDentalTreatment = (treatmentId: string) => invoke<EntityView<unknown>>("clinical_get_dental_treatment", { request: { patientId: "", entityId: treatmentId } });
export const addDentalTreatment = (input: NewDentalTreatmentInput) => create("clinical_add_dental_treatment", input);
export const updateDentalTreatment = (id: string, base: EditBase, patch: Record<string, unknown>) => update("clinical_update_dental_treatment", id, base, patch);
export const invalidateDentalTreatment = (id: string, base: EditBase, reason?: string) => invalidate("clinical_invalidate_dental_treatment", id, base, reason ?? null);
export const listDentalPeriodontalCharts = (patientId: string, recordStatus?: "valid" | "entered-in-error") =>
  invoke<EntityView<DentalPeriodontalChartState>[]>("clinical_list_dental_periodontal_charts", {
    request: { patientId, recordStatus: recordStatus ?? null },
  });
export const getDentalPeriodontalChart = (chartId: string) =>
  invoke<EntityView<DentalPeriodontalChartState>>("clinical_get_dental_periodontal_chart", {
    request: { patientId: "", entityId: chartId },
  });
export const recordDentalPeriodontalChart = (input: NewDentalPeriodontalChartInput) =>
  create("clinical_record_dental_periodontal_chart", input);
export const updateDentalPeriodontalChart = (id: string, base: EditBase, patch: Record<string, unknown>) =>
  update("clinical_update_dental_periodontal_chart", id, base, patch);
export const invalidateDentalPeriodontalChart = (id: string, base: EditBase, reason: string) =>
  invalidate("clinical_invalidate_dental_periodontal_chart", id, base, reason);
export const compareDentalPeriodontalCharts = (
  patientId: string,
  baselineChartId: string,
  currentChartId: string,
) =>
  invoke<DentalPeriodontalComparison>("clinical_compare_dental_periodontal_charts", {
    request: { patientId, baselineChartId, currentChartId },
  });
export const evaluateLocalDentalSystemicCrossCheck = (
  patientId: string,
  query: {
    plannedProcedure?: string | null;
    plannedAnalgesic?: string | null;
    plannedDurationDays?: number | null;
  } = {},
) =>
  invoke<DentalSystemicCrossCheckResult>("clinical_evaluate_local_dental_systemic_crosscheck", {
    request: { patientId, ...query },
  });
export const evaluateLocalDentalAnestheticCeiling = (
  patientId: string,
  query: {
    weightKgOverride?: string | null;
    cartridgeVolumeMl?: string | null;
  } = {},
) =>
  invoke<DentalAnestheticCeilingResult>("clinical_evaluate_local_dental_anesthetic_ceiling", {
    request: {
      patientId,
      weightKgOverride: query.weightKgOverride ?? null,
      cartridgeVolumeMl: query.cartridgeVolumeMl ?? null,
    },
  });
export const listPediatricDentalPreventive = (
  patientId: string,
  filters: {
    cariesRiskLevel?: CariesRiskLevel;
    eruptionStage?: EruptionStage;
    recordStatus?: "valid" | "entered-in-error";
  } = {},
) =>
  invoke<EntityView<PediatricDentalPreventiveState>[]>("clinical_list_pediatric_dental_preventive", {
    request: {
      patientId,
      cariesRiskLevel: filters.cariesRiskLevel ?? null,
      eruptionStage: filters.eruptionStage ?? null,
      recordStatus: filters.recordStatus ?? null,
    },
  });
export const getPediatricDentalPreventive = (recordId: string) =>
  invoke<EntityView<PediatricDentalPreventiveState>>("clinical_get_pediatric_dental_preventive", {
    request: { patientId: "", entityId: recordId },
  });
export const recordPediatricDentalPreventive = (input: NewPediatricDentalPreventiveInput) =>
  create("clinical_record_pediatric_dental_preventive", input);
export const updatePediatricDentalPreventive = (
  id: string,
  base: EditBase,
  patch: Record<string, unknown>,
) => update("clinical_update_pediatric_dental_preventive", id, base, patch);
export const invalidatePediatricDentalPreventive = (id: string, base: EditBase, reason: string) =>
  invalidate("clinical_invalidate_pediatric_dental_preventive", id, base, reason);
export const evaluateLocalClinicalFollowUpSuggestions = (patientId: string) =>
  invoke<ClinicalFollowUpSuggestionsResponse>("clinical_evaluate_local_follow_up_suggestions", {
    patientId,
  });
export const listDentalSessionNotes = (
  patientId: string,
  filters: { branch?: DentalBranch; recordStatus?: "valid" | "entered-in-error" } = {},
) =>
  invoke<EntityView<DentalSessionNoteState>[]>("clinical_list_dental_session_notes", {
    request: { patientId, branch: filters.branch ?? null, recordStatus: filters.recordStatus ?? null },
  });
export const getDentalSessionNote = (sessionId: string) =>
  invoke<EntityView<DentalSessionNoteState>>("clinical_get_dental_session_note", {
    request: { patientId: "", entityId: sessionId },
  });
export const recordDentalSessionNote = (input: NewDentalSessionNoteInput) =>
  create("clinical_record_dental_session_note", input);
export const updateDentalSessionNote = (id: string, base: EditBase, patch: Record<string, unknown>) =>
  update("clinical_update_dental_session_note", id, base, patch);
export const invalidateDentalSessionNote = (id: string, base: EditBase, reason: string) =>
  invalidate("clinical_invalidate_dental_session_note", id, base, reason);
export const listDentalLabOrders = (
  patientId: string,
  filters: {
    orderStatus?: LabOrderStatus;
    clinicalStage?: LabClinicalStage;
    recordStatus?: "valid" | "entered-in-error";
  } = {},
) =>
  invoke<EntityView<DentalLabOrderState>[]>("clinical_list_dental_lab_orders", {
    request: {
      patientId,
      orderStatus: filters.orderStatus ?? null,
      clinicalStage: filters.clinicalStage ?? null,
      recordStatus: filters.recordStatus ?? null,
    },
  });
export const getDentalLabOrder = (orderId: string) =>
  invoke<EntityView<DentalLabOrderState>>("clinical_get_dental_lab_order", {
    request: { patientId: "", entityId: orderId },
  });
export const createDentalLabOrder = (input: NewDentalLabOrderInput) =>
  create("clinical_create_dental_lab_order", input);
export const updateDentalLabOrder = (id: string, base: EditBase, patch: Record<string, unknown>) =>
  update("clinical_update_dental_lab_order", id, base, patch);
export const invalidateDentalLabOrder = (id: string, base: EditBase, reason: string) =>
  invalidate("clinical_invalidate_dental_lab_order", id, base, reason);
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
export const getGrowth = (
  patientId: string,
  indicator: GrowthIndicator,
  options: { includeReferenceBands?: boolean; referenceCode?: GrowthReferenceCode | null } = {},
) =>
  invoke<GrowthResponse>("clinical_get_growth", {
    request: {
      patientId,
      indicator,
      includeReferenceBands: options.includeReferenceBands ?? true,
      referenceCode: options.referenceCode ?? null,
    },
  });
export const computeLocalGrowth = (
  patientId: string,
  indicator: GrowthIndicator,
  options: { includeReferenceBands?: boolean; referenceCode?: GrowthReferenceCode | null } = {},
) =>
  invoke<GrowthResponse>("clinical_compute_local_growth", {
    request: {
      patientId,
      indicator,
      includeReferenceBands: options.includeReferenceBands ?? true,
      referenceCode: options.referenceCode ?? null,
    },
  });
export const getPediatricVitals = (patientId: string) =>
  invoke<PediatricVitalsResponse>("clinical_get_pediatric_vitals", { request: { patientId } });
export const computeLocalPediatricVitals = (patientId: string) =>
  invoke<PediatricVitalsResponse>("clinical_compute_local_pediatric_vitals", {
    request: { patientId },
  });
export const evaluateImmunizationSchedule = (
  patientId: string,
  scheduleProfile?: ImmunizationScheduleProfile | null,
) =>
  invoke<ImmunizationScheduleEvaluationResponse>(
    "clinical_evaluate_immunization_schedule",
    {
      request: {
        patientId,
        ...(scheduleProfile ? { scheduleProfile } : {}),
      },
    },
  );
export const evaluateLocalImmunizationSchedule = (
  patientId: string,
  scheduleProfile?: ImmunizationScheduleProfile | null,
) =>
  invoke<ImmunizationScheduleEvaluationResponse>(
    "clinical_evaluate_local_immunization_schedule",
    {
      request: {
        patientId,
        ...(scheduleProfile ? { scheduleProfile } : {}),
      },
    },
  );

export const listPediatricDevelopment = (
  patientId: string,
  includeInvalidated = false,
) =>
  invoke<EntityView<PediatricDevelopmentState>[]>(
    "clinical_list_pediatric_development",
    { request: { patientId, includeInvalidated } },
  );
export const recordPediatricDevelopment = (
  input: NewPediatricDevelopmentInput,
) =>
  invoke<MutationOutcome>("clinical_record_pediatric_development", {
    request: { input },
  });
export const updatePediatricDevelopment = (
  entityId: string,
  base: EditBase,
  patch: Record<string, unknown>,
) =>
  invoke<MutationOutcome>("clinical_update_pediatric_development", {
    request: { entityId, base, patch },
  });
export const invalidatePediatricDevelopment = (
  entityId: string,
  base: EditBase,
  correctionReason?: string,
) =>
  invoke<MutationOutcome>("clinical_invalidate_pediatric_development", {
    request: { entityId, base, correctionReason: correctionReason ?? null },
  });

export const listPediatricScreenings = (
  patientId: string,
  includeInvalidated = false,
) =>
  invoke<EntityView<PediatricScreeningState>[]>(
    "clinical_list_pediatric_screenings",
    { request: { patientId, includeInvalidated } },
  );
export const recordPediatricScreening = (input: NewPediatricScreeningInput) =>
  invoke<MutationOutcome>("clinical_record_pediatric_screening", {
    request: { input },
  });
export const updatePediatricScreening = (
  entityId: string,
  base: EditBase,
  patch: Record<string, unknown>,
) =>
  invoke<MutationOutcome>("clinical_update_pediatric_screening", {
    request: { entityId, base, patch },
  });
export const invalidatePediatricScreening = (
  entityId: string,
  base: EditBase,
  correctionReason?: string,
) =>
  invoke<MutationOutcome>("clinical_invalidate_pediatric_screening", {
    request: { entityId, base, correctionReason: correctionReason ?? null },
  });

export type PhysicalExamAgeStage =
  | "newborn_0_2m"
  | "infant_2_24m"
  | "preschool_2_5y"
  | "school_6_11y"
  | "adolescent_12_18y";
export type SystemExamStatus = "not_examined" | "normal" | "abnormal";
export type AnteriorFontanelleStatus =
  | "not_examined"
  | "normotensive"
  | "bulging"
  | "sunken"
  | "closed";
export type OrtolaniBarlowStatus =
  | "not_examined"
  | "negative"
  | "positive_right"
  | "positive_left"
  | "positive_bilateral"
  | "not_applicable";
export type MeningealSignsStatus = "not_examined" | "absent" | "present";
export type PrimitiveReflexStatus =
  | "not_examined"
  | "present_symmetric"
  | "asymmetric"
  | "absent"
  | "not_applicable";

export interface PediatricPhysicalExamState {
  examId: string;
  patientId: string;
  encounterId: string | null;
  examinedAt: string;
  capturedAtLocal: string | null;
  ageStage: PhysicalExamAgeStage | null;
  generalAppearanceStatus: SystemExamStatus;
  generalAppearanceNote: string | null;
  skinStatus: SystemExamStatus;
  skinNote: string | null;
  headEntStatus: SystemExamStatus;
  headEntNote: string | null;
  cardiopulmonaryStatus: SystemExamStatus;
  cardiopulmonaryNote: string | null;
  abdomenStatus: SystemExamStatus;
  abdomenNote: string | null;
  genitourinaryStatus: SystemExamStatus;
  genitourinaryNote: string | null;
  musculoskeletalStatus: SystemExamStatus;
  musculoskeletalNote: string | null;
  neurologicalStatus: SystemExamStatus;
  neurologicalNote: string | null;
  anteriorFontanelleStatus: AnteriorFontanelleStatus;
  ortolaniBarlowStatus: OrtolaniBarlowStatus;
  meningealSignsStatus: MeningealSignsStatus;
  reflexRootingStatus: PrimitiveReflexStatus;
  reflexSuckingStatus: PrimitiveReflexStatus;
  reflexMoroStatus: PrimitiveReflexStatus;
  reflexPalmarGraspStatus: PrimitiveReflexStatus;
  summaryNotes: string | null;
  recordStatus: "valid" | "entered-in-error";
  correctionReason: string | null;
  version: number;
}

export interface NewPediatricPhysicalExamInput {
  patientId: string;
  encounterId: string | null;
  examinedAt: string | null;
  capturedAtLocal: string | null;
  ageStage: PhysicalExamAgeStage | null;
  generalAppearanceStatus: SystemExamStatus;
  generalAppearanceNote: string | null;
  skinStatus: SystemExamStatus;
  skinNote: string | null;
  headEntStatus: SystemExamStatus;
  headEntNote: string | null;
  cardiopulmonaryStatus: SystemExamStatus;
  cardiopulmonaryNote: string | null;
  abdomenStatus: SystemExamStatus;
  abdomenNote: string | null;
  genitourinaryStatus: SystemExamStatus;
  genitourinaryNote: string | null;
  musculoskeletalStatus: SystemExamStatus;
  musculoskeletalNote: string | null;
  neurologicalStatus: SystemExamStatus;
  neurologicalNote: string | null;
  anteriorFontanelleStatus: AnteriorFontanelleStatus;
  ortolaniBarlowStatus: OrtolaniBarlowStatus;
  meningealSignsStatus: MeningealSignsStatus;
  reflexRootingStatus: PrimitiveReflexStatus;
  reflexSuckingStatus: PrimitiveReflexStatus;
  reflexMoroStatus: PrimitiveReflexStatus;
  reflexPalmarGraspStatus: PrimitiveReflexStatus;
  summaryNotes: string | null;
}

export const listPediatricPhysicalExams = (
  patientId: string,
  includeInvalidated = false,
) =>
  invoke<EntityView<PediatricPhysicalExamState>[]>(
    "clinical_list_pediatric_physical_exams",
    { request: { patientId, includeInvalidated } },
  );
export const getPediatricPhysicalExam = (patientId: string, examId: string) =>
  invoke<EntityView<PediatricPhysicalExamState>>(
    "clinical_get_pediatric_physical_exam",
    { request: { patientId, entityId: examId } },
  );
export const recordPediatricPhysicalExam = (input: NewPediatricPhysicalExamInput) =>
  invoke<MutationOutcome>("clinical_record_pediatric_physical_exam", {
    request: { input },
  });
export const updatePediatricPhysicalExam = (
  entityId: string,
  base: EditBase,
  patch: Record<string, unknown>,
) =>
  invoke<MutationOutcome>("clinical_update_pediatric_physical_exam", {
    request: { entityId, base, patch },
  });
export const invalidatePediatricPhysicalExam = (
  entityId: string,
  base: EditBase,
  correctionReason?: string,
) =>
  invoke<MutationOutcome>("clinical_invalidate_pediatric_physical_exam", {
    request: { entityId, base, correctionReason: correctionReason ?? null },
  });

export type DiagnosisRole = "primary" | "secondary";
export type GeneralSystemExamStatus = "not_examined" | "normal" | "abnormal";

export interface EncounterDiagnosisState {
  diagnosisId: string;
  patientId: string;
  encounterId: string;
  conditionId: string | null;
  icd10Code: string | null;
  icd10Display: string | null;
  label: string;
  diagnosisRole: DiagnosisRole;
  isAdolescentConfidential: boolean;
  recordStatus: "valid" | "entered-in-error";
  correctionReason: string | null;
  createdAt: string;
  updatedAt: string;
  version: number;
}

export interface NewEncounterDiagnosisInput {
  patientId: string;
  encounterId: string;
  conditionId?: string | null;
  icd10Code?: string | null;
  icd10Display?: string | null;
  label: string;
  diagnosisRole?: DiagnosisRole;
}

export const listEncounterDiagnoses = (
  patientId: string,
  encounterId?: string | null,
  includeInvalidated = false,
) =>
  invoke<EntityView<EncounterDiagnosisState>[]>(
    "clinical_list_encounter_diagnoses",
    {
      request: {
        patientId,
        encounterId: encounterId ?? null,
        includeInvalidated,
      },
    },
  );
export const getEncounterDiagnosis = (patientId: string, diagnosisId: string) =>
  invoke<EntityView<EncounterDiagnosisState>>(
    "clinical_get_encounter_diagnosis",
    { request: { patientId, entityId: diagnosisId } },
  );
export const addEncounterDiagnosis = (input: NewEncounterDiagnosisInput) =>
  invoke<MutationOutcome>("clinical_add_encounter_diagnosis", {
    request: { input },
  });
export const updateEncounterDiagnosis = (
  entityId: string,
  base: EditBase,
  patch: Record<string, unknown>,
) =>
  invoke<MutationOutcome>("clinical_update_encounter_diagnosis", {
    request: { entityId, base, patch },
  });
export const invalidateEncounterDiagnosis = (
  entityId: string,
  base: EditBase,
  correctionReason?: string,
) =>
  invoke<MutationOutcome>("clinical_invalidate_encounter_diagnosis", {
    request: { entityId, base, correctionReason: correctionReason ?? null },
  });

export interface GeneralPhysicalExamState {
  examId: string;
  patientId: string;
  encounterId: string | null;
  examinedAt: string;
  capturedAtLocal: string | null;
  generalAppearanceStatus: GeneralSystemExamStatus;
  generalAppearanceNote: string | null;
  headEntStatus: GeneralSystemExamStatus;
  headEntNote: string | null;
  neckThyroidStatus: GeneralSystemExamStatus;
  neckThyroidNote: string | null;
  cardiopulmonaryStatus: GeneralSystemExamStatus;
  cardiopulmonaryNote: string | null;
  abdomenStatus: GeneralSystemExamStatus;
  abdomenNote: string | null;
  genitourinaryStatus: GeneralSystemExamStatus;
  genitourinaryNote: string | null;
  musculoskeletalExtremitiesStatus: GeneralSystemExamStatus;
  musculoskeletalExtremitiesNote: string | null;
  neurologicalSkinStatus: GeneralSystemExamStatus;
  neurologicalSkinNote: string | null;
  summaryNotes: string | null;
  recordStatus: "valid" | "entered-in-error";
  correctionReason: string | null;
  createdAt: string;
  updatedAt: string;
  version: number;
}

export interface NewGeneralPhysicalExamInput {
  patientId: string;
  encounterId?: string | null;
  examinedAt?: string | null;
  capturedAtLocal?: string | null;
  generalAppearanceStatus?: GeneralSystemExamStatus;
  generalAppearanceNote?: string | null;
  headEntStatus?: GeneralSystemExamStatus;
  headEntNote?: string | null;
  neckThyroidStatus?: GeneralSystemExamStatus;
  neckThyroidNote?: string | null;
  cardiopulmonaryStatus?: GeneralSystemExamStatus;
  cardiopulmonaryNote?: string | null;
  abdomenStatus?: GeneralSystemExamStatus;
  abdomenNote?: string | null;
  genitourinaryStatus?: GeneralSystemExamStatus;
  genitourinaryNote?: string | null;
  musculoskeletalExtremitiesStatus?: GeneralSystemExamStatus;
  musculoskeletalExtremitiesNote?: string | null;
  neurologicalSkinStatus?: GeneralSystemExamStatus;
  neurologicalSkinNote?: string | null;
  summaryNotes?: string | null;
}

export const listGeneralPhysicalExams = (
  patientId: string,
  includeInvalidated = false,
) =>
  invoke<EntityView<GeneralPhysicalExamState>[]>(
    "clinical_list_general_physical_exams",
    { request: { patientId, includeInvalidated } },
  );
export const getGeneralPhysicalExam = (patientId: string, examId: string) =>
  invoke<EntityView<GeneralPhysicalExamState>>(
    "clinical_get_general_physical_exam",
    { request: { patientId, entityId: examId } },
  );
export const captureGeneralPhysicalExam = (input: NewGeneralPhysicalExamInput) =>
  invoke<MutationOutcome>("clinical_capture_general_physical_exam", {
    request: { input },
  });
export const updateGeneralPhysicalExam = (
  entityId: string,
  base: EditBase,
  patch: Record<string, unknown>,
) =>
  invoke<MutationOutcome>("clinical_update_general_physical_exam", {
    request: { entityId, base, patch },
  });
export interface Icd10Entry {
  code: string;
  display: string;
}

export interface Icd10SearchResult {
  catalogVersion: string;
  source: string;
  entries: Icd10Entry[];
}

export const searchIcd10Codes = (query: string, limit = 15) =>
  invoke<Icd10SearchResult>("clinical_search_icd10_codes", {
    request: { query, limit },
  });

export const invalidateGeneralPhysicalExam = (
  entityId: string,
  base: EditBase,
  correctionReason?: string,
) =>
  invoke<MutationOutcome>("clinical_invalidate_general_physical_exam", {
    request: { entityId, base, correctionReason: correctionReason ?? null },
  });

export type ClinicalDocumentAccess = "none" | "granted";
export interface ClinicalDocumentPermissions {
  clinicalDocumentsRead: ClinicalDocumentAccess;
  clinicalDocumentsDraft: ClinicalDocumentAccess;
}
export interface ClinicalPermissions { clinicalProfile: ClinicalLevel; conditions: ClinicalLevel; allergies: ClinicalLevel; encounters: ClinicalLevel; notes: ClinicalLevel; measurements: ClinicalLevel; immunizations: ClinicalLevel; antecedents: ClinicalLevel; carePlans: ClinicalLevel; declaredMedications: ClinicalLevel; diagnosticReports: ClinicalLevel; specialtyTemplates: ClinicalLevel }
export const getClinicalAccess = () => invoke<{ clinicalPermissions: ClinicalPermissions; clinicalDocumentPermissions?: ClinicalDocumentPermissions }>("clinical_get_access");
export const visibleClinical = <T,>(row: EntityView<T>): T | null => row.provisional?.state ?? row.accepted?.state ?? null;

export type SourceType = "patient" | "related_person" | "professional" | "external_document" | "unknown";
export type SexAtBirth = "female" | "male" | "other" | "unknown";
export type ConditionClinicalStatus = "active" | "recurrence" | "relapse" | "inactive" | "remission" | "resolved" | "unknown";
export type ConditionVerificationStatus = "unconfirmed" | "provisional" | "differential" | "confirmed" | "refuted" | "entered-in-error";
export type AllergyClinicalStatus = "active" | "inactive" | "resolved";
export type AllergyVerificationStatus = "unconfirmed" | "presumed" | "confirmed" | "refuted" | "entered-in-error";
export type AllergyType = "allergy" | "intolerance" | "unknown";
export type AllergyReactionSeverity = "mild" | "moderate" | "severe" | "anaphylaxis" | "unknown";
export type MedicationCategory = "prescription" | "otc" | "herbal_supplement" | "unknown";
export type InformationStatus = "not_recorded" | "not_asked" | "unknown" | "none_known" | "has_entries";

export type EncounterKind = "general" | "well_child" | "morbidity";
export type DeliveryMode = "vaginal" | "cesarean" | "assisted" | "unknown";
export type BloodTypeRh = "A+" | "A-" | "B+" | "B-" | "AB+" | "AB-" | "O+" | "O-" | "unknown";

export interface ClinicalProfileState {
  patientId: string;
  sexAtBirth: SexAtBirth | null;
  sourceType: SourceType | null;
  birthDate: string | null;
  version: number;
  patientVersion: number;
  ageAsOf: string;
  ageYears: number | null;
  gestationalAgeWeeks?: number | null;
  gestationalAgeDays?: number | null;
  birthWeightG?: number | null;
  deliveryMode?: DeliveryMode | null;
  apgar1min?: number | null;
  apgar5min?: number | null;
  birthLengthCm?: string | null;
  birthHeadCircumferenceCm?: string | null;
  bloodTypeRh?: BloodTypeRh | null;
  prenatalVisitsCount?: number | null;
  prenatalComplicationsNote?: string | null;
  perinatalComplicationsNote?: string | null;
  nicuStayDays?: number | null;
  neonatalJaundice?: boolean | null;
}

export interface ConditionState {
  conditionId: string;
  patientId: string;
  name: string;
  clinicalStatus: ConditionClinicalStatus;
  verificationStatus: ConditionVerificationStatus;
  sourceType: SourceType;
  onsetDate: string | null;
  abatementDate: string | null;
  icd10Code?: string | null;
  icd10Display?: string | null;
  correctionReason: string | null;
  version: number;
}

export interface AllergyState {
  allergyId: string;
  patientId: string;
  substance: string;
  type: AllergyType;
  reactionDescription: string | null;
  reactionSeverity?: AllergyReactionSeverity | null;
  clinicalStatus: AllergyClinicalStatus;
  verificationStatus: AllergyVerificationStatus;
  sourceType: SourceType;
  onsetDate: string | null;
  lastOccurrenceDate: string | null;
  correctionReason: string | null;
  version: number;
}

export interface SectionReviewState {
  patientId: string;
  section: "conditions" | "allergies";
  informationStatus: InformationStatus;
  sourceType: SourceType | null;
  reviewedByUserId: string | null;
  reviewedAt: string | null;
  activeCount: number;
  version: number;
}

export interface SectionReviewView {
  review: SectionReviewState;
  view: EntityView<SectionReviewState>;
}

export interface EncounterState {
  encounterId: string;
  patientId: string;
  appointmentId: string | null;
  attendingProfessionalId: string;
  assistantUserId: string | null;
  occurredAt: string;
  endedAt: string | null;
  capturedAtLocal: string;
  reason: string | null;
  reasonSourceType: SourceType;
  historyPresentIllness: string | null;
  findings: string | null;
  assessment: string | null;
  indications: string | null;
  encounterKind?: EncounterKind | null;
  informantContactId?: string | null;
  iceIdeas?: string | null;
  iceConcerns?: string | null;
  iceExpectations?: string | null;
  whyNowNote?: string | null;
  socratesSummary?: string | null;
  isAdolescentConfidential?: boolean;
  clinicalLockStatus?: "open" | "closed" | null;
  closedAt?: string | null;
  closedByUserId?: string | null;
  recordStatus: "valid" | "entered-in-error";
  correctionReason: string | null;
  version: number;
}

export interface NoteState {
  noteId: string;
  patientId: string;
  encounterId: string | null;
  body: string;
  capturedAtLocal: string;
  isAdolescentConfidential?: boolean;
  recordStatus: "valid" | "entered-in-error";
  correctionReason: string | null;
  version: number;
}

export interface MeasurementState {
  measurementId: string;
  patientId: string;
  encounterId: string | null;
  kind:
    | "weight"
    | "temperature"
    | "oxygen_saturation"
    | "heart_rate"
    | "blood_pressure"
    | "length"
    | "height"
    | "head_circumference"
    | "respiratory_rate"
    | "mid_upper_arm_circumference"
    | "abdominal_circumference"
    | "thoracic_circumference"
    | "anterior_fontanelle";
  measuredAt: string;
  capturedAtLocal: string | null;
  method: string | null;
  bodySite: string | null;
  value: number | null;
  systolicValue: number | null;
  diastolicValue: number | null;
  unit: string;
  recordStatus: "valid" | "entered-in-error";
  correctionReason: string | null;
  ageYears: number | null;
  ageAsOf: string;
  patientVersion: number;
  version: number;
}

export interface HistoryReference {
  entityType: string;
  entityId: string;
  patientId: string;
  sourceSection: string;
  occurredAt: string | null;
  datePrecision: string | null;
  version: number;
  recordStatus: string;
}

export interface HistoryPage {
  items: HistoryReference[];
  total: number;
  coverage: string;
}

export interface LastVisitState {
  acceptedAt: string | null;
  provisionalAt: string | null;
}

export type AntecedentCategory =
  | "personal"
  | "family"
  | "other"
  | "perinatal"
  | "feeding_nutrition"
  | "social_biopsychosocial"
  | "gyneco_obstetric";

export interface AntecedentState {
  antecedentId: string;
  patientId: string;
  category: AntecedentCategory;
  content: string;
  encounterId: string | null;
  relatedPersonDescription: string | null;
  occurrenceDate: string | null;
  sourceType: SourceType;
  capturedAtLocal?: string | null;
  recordStatus: "valid" | "entered-in-error";
  correctionReason: string | null;
  version: number;
}

export type ImmunizationRecordKind = "administered_here" | "reported" | "unknown";
export type ImmunizationFundingSource = "public" | "private" | "unknown";

export interface ImmunizationState {
  immunizationId: string;
  patientId: string;
  vaccineName: string;
  occurrenceDate: string;
  encounterId: string | null;
  recordKind: ImmunizationRecordKind;
  sourceType: SourceType;
  productName: string | null;
  doseDescription: string | null;
  lotNumber: string | null;
  route: string | null;
  bodySite: string | null;
  locationText: string | null;
  administratorName: string | null;
  cvxCode?: string | null;
  manufacturer?: string | null;
  expirationDate?: string | null;
  fundingSource?: ImmunizationFundingSource | null;
  adverseEventNote?: string | null;
  contraindicationNote?: string | null;
  capturedAtLocal: string;
  recordStatus: "valid" | "entered-in-error";
  correctionReason: string | null;
  version: number;
}

export interface EncounterLinkInput {
  encounterId: string;
  operationId: string | null;
}

export const getClinicalProfileView = (patientId: string) =>
  invoke<EntityView<ClinicalProfileState>>("clinical_get_profile_view", {
    request: { patientId, entityId: patientId },
  });

export const getSectionReview = (patientId: string, section: "conditions" | "allergies") =>
  invoke<SectionReviewView>("clinical_get_section_review", {
    request: { patientId, section },
  });

export const listMeasurementViews = (patientId: string) =>
  invoke<EntityView<MeasurementState>[]>("clinical_list_measurement_views", {
    request: { patientId, entityId: null },
  });

export const getMeasurement = (patientId: string, entityId: string) =>
  invoke<EntityView<MeasurementState>>("clinical_get_measurement", {
    request: { patientId, entityId },
  });

export type MedicationSourceType = "patient" | "caregiver" | "other_professional" | "document";
export type MedicationReviewStatus = "declared" | "reviewed";

export interface DeclaredMedicationState {
  medicationId: string;
  patientId: string;
  medicationName: string;
  sourceType: MedicationSourceType;
  medicationCategory?: MedicationCategory | null;
  encounterId: string | null;
  reviewStatus: MedicationReviewStatus;
  reviewedAt: string | null;
  reviewedByUserId: string | null;
  recordStatus: "valid" | "entered-in-error";
  correctionReason: string | null;
  doseDescription: string | null;
  frequencyDescription: string | null;
  routeDescription: string | null;
  prescriberName: string | null;
  startDate: string | null;
  endDate: string | null;
  capturedAtLocal: string | null;
  version: number;
}

export type CarePlanStatus = "active" | "suspended" | "closed" | "cancelled";
export type TreatmentPhase =
  | "1_urgency"
  | "2_hygienic_periodontal"
  | "3_restorative_endodontic"
  | "4_rehabilitation_prosthetic_orthodontic"
  | "5_maintenance";
export type ClinicalLifecycleStatus =
  | "proposed"
  | "approved"
  | "in_progress_provisional"
  | "completed"
  | "interrupted";
export type AlternativeLabel = "plan_a" | "plan_b" | "plan_c";
export type CarePlanGoalKind = "narrative" | "measurable";
export type GoalEvaluationStatus = "pending" | "achieved" | "not_achieved";
export type ActionCompletionStatus = "not_completed" | "completed";

export interface CarePlanState {
  planId: string;
  patientId: string;
  title: string;
  encounterId: string | null;
  conditionId: string | null;
  planStatus: CarePlanStatus;
  statusReason: string | null;
  purpose: string | null;
  startDate: string | null;
  expectedEndDate: string | null;
  capturedAtLocal: string | null;
  treatmentPhase?: TreatmentPhase | null;
  clinicalLifecycleStatus?: ClinicalLifecycleStatus | null;
  alternativeGroupId?: string | null;
  alternativeLabel?: AlternativeLabel | null;
  isSelectedAlternative?: boolean | null;
  provisionalDueDate?: string | null;
  isProvisionalOverdue?: boolean;
  recordStatus: "valid" | "entered-in-error";
  correctionReason: string | null;
  version: number;
}

export interface CarePlanGoalState {
  goalId: string;
  planId: string;
  patientId: string;
  description: string;
  goalKind: CarePlanGoalKind;
  evaluationStatus: GoalEvaluationStatus;
  evaluatedAt: string | null;
  evaluatedByUserId: string | null;
  evaluationNote: string | null;
  measurementKind: MeasurementState["kind"] | null;
  targetValue: string | number | null;
  unit: string | null;
  expectedResult: string | null;
  referenceDescription: string | null;
  dueDate: string | null;
  recordStatus: "valid" | "entered-in-error";
  correctionReason: string | null;
  version: number;
}

export interface CarePlanActionState {
  actionId: string;
  planId: string;
  goalId: string | null;
  patientId: string;
  description: string;
  completionStatus: ActionCompletionStatus;
  completedAt: string | null;
  completionNote: string | null;
  dueDate: string | null;
  responsibleUserId: string | null;
  recordStatus: "valid" | "entered-in-error";
  correctionReason: string | null;
  version: number;
}

export interface CarePlanReviewState {
  reviewId: string;
  planId: string;
  patientId: string;
  reviewedAt: string;
  summary: string;
  findings: string | null;
  nextReviewDate: string | null;
  recordStatus: "valid" | "entered-in-error";
  correctionReason: string | null;
  version: number;
}

export type DiagnosticReportKind = "laboratory" | "imaging" | "pathology" | "other";
export type DiagnosticReportStatus = "preliminary" | "final";
export type DentalImagingModality =
  | "periapical"
  | "bitewing"
  | "panoramic"
  | "cbct"
  | "intraoral_photo"
  | "extraoral_photo";
export type DiagnosticResultKind = "numeric" | "text";

export interface DiagnosticReportState {
  reportId: string;
  patientId: string;
  sourceName: string;
  sourceType: SourceType | null;
  attachmentId: string | null;
  reportKind: DiagnosticReportKind;
  reportStatus: DiagnosticReportStatus;
  imagingModality?: DentalImagingModality | null;
  teethFdi?: number[] | null;
  encounterId: string | null;
  sampleDate: string | null;
  issuedDate: string | null;
  clinicalSummary: string | null;
  capturedAtLocal: string | null;
  recordStatus: "valid" | "entered-in-error";
  correctionReason: string | null;
  version: number;
}

export interface DiagnosticResultState {
  resultId: string;
  reportId: string;
  patientId: string;
  analyteName: string;
  resultKind: DiagnosticResultKind;
  value: string | null;
  unit: string | null;
  referenceLow: string | null;
  referenceHigh: string | null;
  referenceText: string | null;
  textValue: string | null;
  recordStatus: "valid" | "entered-in-error";
  correctionReason: string | null;
  version: number;
}

export interface ReportAttachmentState {
  attachmentId?: string;
  patientId: string;
  reportId: string | null;
  fileName: string;
  contentType: string;
  byteSize: number;
  sha256: string;
  recordStatus: "valid" | "entered-in-error";
  correctionReason?: string | null;
  version: number;
}

export interface CorrectionResultInput {
  resultId: string;
  analyteName: string;
  resultKind: DiagnosticResultKind;
  value: string | null;
  unit: string | null;
  referenceLow: string | null;
  referenceHigh: string | null;
  referenceText: string | null;
  textValue: string | null;
}

export interface CorrectionInput {
  correctionReason: string;
  results: CorrectionResultInput[];
}

export type SpecialtyFieldKind = "text" | "number" | "boolean" | "date_partial";
export type SpecialtyTemplateStatus = "active" | "retired";

export interface SpecialtyTemplateField {
  fieldKey: string;
  label: string;
  fieldKind: SpecialtyFieldKind;
  displayOrder: number;
  required: boolean;
  options: string | null;
}

export interface SpecialtyTemplateState {
  templateId: string;
  name: string;
  specialty: string;
  templateStatus: SpecialtyTemplateStatus;
  changeNote: string | null;
  version: number;
  fields: SpecialtyTemplateField[];
}

export interface SpecialtyRecordValue {
  fieldKey: string;
  valueText?: string | null;
  valueNumber?: string | number | null;
  valueBoolean?: boolean | null;
  valueDate?: string | null;
}

export interface SpecialtyRecordState {
  recordId: string;
  patientId: string;
  encounterId: string | null;
  templateId: string;
  templateVersion: number;
  recordedAt: string;
  values: SpecialtyRecordValue[];
  recordStatus: "valid" | "entered-in-error";
  correctionReason: string | null;
  version: number;
}

export type OdontogramLayer = "preexisting" | "active_finding" | "performed_treatment";

export type DentalFindingKind =
  | "healthy"
  | "caries"
  | "missing"
  | "filling"
  | "crown"
  | "fracture"
  | "amalgam"
  | "implant"
  | "root_remnant"
  | "fistula"
  | "mobility"
  | "periapical_lesion"
  | "leaking_restoration"
  | "sealant"
  | "endodontic_treatment"
  | "other";
export type DentalFindingStatus = "active" | "resolved";
export type DentalSurface =
  | "vestibular"
  | "palatina"
  | "lingual"
  | "mesial"
  | "distal"
  | "oclusal"
  | "incisal"
  | "cervical"
  | "radicular";
export type DentalTreatmentKind =
  | "cleaning"
  | "filling"
  | "crown"
  | "extraction"
  | "endodontics"
  | "implant"
  | "prophylaxis"
  | "periodontal_therapy"
  | "prosthesis"
  | "sealant"
  | "orthodontics"
  | "other";
export type DentalTreatmentStatus = "planned" | "performed";

export interface DentalFindingState {
  findingId: string;
  patientId: string;
  layer?: OdontogramLayer;
  toothFdi: number;
  findingKind: DentalFindingKind;
  surface: DentalSurface | null;
  findingStatus: DentalFindingStatus;
  encounterId: string | null;
  recordedDate: string | null;
  capturedAtLocal: string | null;
  note: string | null;
  recordStatus: "valid" | "entered-in-error";
  correctionReason: string | null;
  version: number;
}

export interface DentalTreatmentState {
  treatmentId: string;
  findingId: string;
  patientId: string;
  treatmentKind: DentalTreatmentKind;
  treatmentStatus: DentalTreatmentStatus;
  performedDate: string | null;
  note: string | null;
  recordStatus: "valid" | "entered-in-error";
  correctionReason: string | null;
  version: number;
}

export type PeriodontalSiteCode = "MB" | "B" | "DB" | "ML" | "L" | "DL";

export interface PeriodontalSiteInput {
  siteCode: PeriodontalSiteCode;
  probingDepthMm: number;
  gingivalMarginMm: number;
  bleedingOnProbing: boolean;
  suppuration: boolean;
  plaque: boolean;
}

export interface PeriodontalSiteState extends PeriodontalSiteInput {
  nicMm: number;
  isActivePocket: boolean;
}

export interface PeriodontalToothInput {
  toothFdi: number;
  isMissing: boolean;
  isImplant: boolean;
  mobilityGrade: number | null;
  furcationGrade: number | null;
  note: string | null;
  sites: PeriodontalSiteInput[];
}

export interface PeriodontalToothState {
  toothFdi: number;
  isMissing: boolean;
  isImplant: boolean;
  mobilityGrade: number | null;
  furcationGrade: number | null;
  note: string | null;
  sites: PeriodontalSiteState[];
}

export interface PeriodontalChartSummary {
  chartedTeethCount: number;
  missingTeethCount: number;
  totalSites: number;
  bopSitesCount: number;
  bopPercent: string;
  suppurationSitesCount: number;
  plaqueSitesCount: number;
  pocketsGe4MmCount: number;
  maxProbingDepthMm: number | null;
  meanProbingDepthMm: string | null;
  maxNicMm: number | null;
  meanNicMm: string | null;
}

export interface DentalPeriodontalChartState {
  chartId: string;
  patientId: string;
  encounterId: string | null;
  chartedAt: string;
  notes: string | null;
  capturedAtLocal: string | null;
  teeth: PeriodontalToothState[];
  summary: PeriodontalChartSummary;
  recordStatus: "valid" | "entered-in-error";
  correctionReason: string | null;
  version: number;
}

export interface NewDentalPeriodontalChartInput {
  patientId: string;
  encounterId: string | null;
  chartedAt: string;
  notes: string | null;
  capturedAtLocal: string | null;
  teeth: PeriodontalToothInput[];
}

export interface PeriodontalSiteDelta {
  siteCode: PeriodontalSiteCode;
  baselineProbingDepthMm: number;
  currentProbingDepthMm: number;
  probingDepthDeltaMm: number;
  baselineNicMm: number;
  currentNicMm: number;
  nicDeltaMm: number;
  baselineBop: boolean;
  currentBop: boolean;
}

export interface PeriodontalToothComparison {
  toothFdi: number;
  siteDeltas: PeriodontalSiteDelta[];
}

export interface DentalPeriodontalComparison {
  patientId: string;
  baselineChartId: string;
  currentChartId: string;
  baselineChartedAt: string;
  currentChartedAt: string;
  bopPercentDelta: string;
  pocketsGe4MmDelta: number;
  teeth: PeriodontalToothComparison[];
}

export type DentalBranch =
  | "operative"
  | "endodontics"
  | "surgery_extraction"
  | "rehabilitation_implants"
  | "periodontics"
  | "orthodontics"
  | "general";
export type IsolationKind = "absolute_rubber_dam" | "relative" | "none";
export type ExtractionComplexity = "simple" | "complex";
export type CementType = "provisional" | "definitive";
export type LabClinicalStage = "structure_try_in" | "esthetic_try_in" | "final_cementation";
export type LabOrderStatus =
  | "ordered"
  | "sent_to_lab"
  | "received_from_lab"
  | "try_in_completed"
  | "cemented"
  | "cancelled";

export interface DentalSessionNoteState {
  sessionId: string;
  patientId: string;
  encounterId: string | null;
  carePlanId: string | null;
  sessionAt: string;
  branch: DentalBranch;
  teethFdi: number[];
  surfaces: DentalSurface[] | null;
  anesthesiaTechnique: string | null;
  anestheticDrug: string | null;
  vasoconstrictor: string | null;
  anesthesiaCarpules: string | null;
  isolationKind: IsolationKind | null;
  adhesiveSystem: string | null;
  resinBrand: string | null;
  resinShade: string | null;
  canalCount: number | null;
  workingLengthMm: string | null;
  referencePoint: string | null;
  masterApicalFile: string | null;
  irrigant: string | null;
  obturationOrMedication: string | null;
  extractionComplexity: ExtractionComplexity | null;
  sutureMaterial: string | null;
  sutureRemovalDueDate: string | null;
  implantBrand: string | null;
  implantDiameterMm: string | null;
  implantLengthMm: string | null;
  insertionTorqueNcm: string | null;
  shadeGuide: string | null;
  cementType: CementType | null;
  postOpBitePrecaution: boolean;
  postOpExtractionCare: boolean;
  postOpWhiteDiet: boolean;
  postOpNotes: string | null;
  capturedAtLocal: string | null;
  recordStatus: "valid" | "entered-in-error";
  correctionReason: string | null;
  version: number;
}

export interface NewDentalSessionNoteInput {
  patientId: string;
  encounterId: string | null;
  carePlanId: string | null;
  sessionAt: string;
  branch: DentalBranch;
  teethFdi: number[];
  surfaces?: DentalSurface[] | null;
  anesthesiaTechnique?: string | null;
  anestheticDrug?: string | null;
  vasoconstrictor?: string | null;
  anesthesiaCarpules?: string | null;
  isolationKind?: IsolationKind | null;
  adhesiveSystem?: string | null;
  resinBrand?: string | null;
  resinShade?: string | null;
  canalCount?: number | null;
  workingLengthMm?: string | null;
  referencePoint?: string | null;
  masterApicalFile?: string | null;
  irrigant?: string | null;
  obturationOrMedication?: string | null;
  extractionComplexity?: ExtractionComplexity | null;
  sutureMaterial?: string | null;
  sutureRemovalDueDate?: string | null;
  implantBrand?: string | null;
  implantDiameterMm?: string | null;
  implantLengthMm?: string | null;
  insertionTorqueNcm?: string | null;
  shadeGuide?: string | null;
  cementType?: CementType | null;
  postOpBitePrecaution: boolean;
  postOpExtractionCare: boolean;
  postOpWhiteDiet: boolean;
  postOpNotes?: string | null;
  capturedAtLocal?: string | null;
}

export interface DentalLabOrderState {
  orderId: string;
  patientId: string;
  encounterId: string | null;
  carePlanId: string | null;
  appointmentId: string | null;
  laboratoryName: string;
  workType: string;
  teethFdi: number[];
  material: string | null;
  shadeSpec: string | null;
  biteRegistrationNote: string | null;
  clinicalStage: LabClinicalStage;
  orderStatus: LabOrderStatus;
  sentDate: string | null;
  promisedDate: string | null;
  receivedDate: string | null;
  notes: string | null;
  recordStatus: "valid" | "entered-in-error";
  correctionReason: string | null;
  version: number;
}

export interface NewDentalLabOrderInput {
  patientId: string;
  encounterId: string | null;
  carePlanId: string | null;
  appointmentId: string | null;
  laboratoryName: string;
  workType: string;
  teethFdi: number[];
  material?: string | null;
  shadeSpec?: string | null;
  biteRegistrationNote?: string | null;
  clinicalStage: LabClinicalStage;
  orderStatus: LabOrderStatus;
  sentDate?: string | null;
  promisedDate?: string | null;
  receivedDate?: string | null;
  notes?: string | null;
}

export type GrowthIndicator =
  | "weight_for_age"
  | "length_height_for_age"
  | "weight_for_length"
  | "bmi_for_age"
  | "head_circumference_for_age";

export type GrowthReferenceCode = "who2006" | "who2007" | "intergrowth21_preterm";

export interface GrowthReferenceBandPoint {
  xValue: string;
  xUnit: "days" | "cm";
  p3: string;
  p15: string;
  p50: string;
  p85: string;
  p97: string;
  sdNeg3: string;
  sdNeg2: string;
  sdNeg1: string;
  sd0: string;
  sdPos1: string;
  sdPos2: string;
  sdPos3: string;
}

export interface GrowthPoint {
  measuredAt: string;
  value: string;
  ageDays: number;
  correctedAgeDays: number | null;
  postmenstrualWeeks?: string | null;
  xValue: string;
  xUnit: "days" | "cm";
  zScore: string | null;
  percentile: string | null;
  lengthHeightAdjustmentCm: string | null;
  limitExplanation: string | null;
  referenceCode?: GrowthReferenceCode | null;
  sourceMeasurementId: string;
  sourceVersion: number;
}

export interface GrowthSignal {
  code: string;
  severity: "info";
  message: string;
  measuredAt: string | null;
}

export interface GrowthResponse {
  patientId: string;
  indicator: GrowthIndicator;
  referenceCode: GrowthReferenceCode | null;
  referenceVersion: string | null;
  referenceSha256: string | null;
  usesCorrectedAge: boolean;
  velocityGPerDay?: string | null;
  neonatologyModuleActive?: boolean | null;
  signals?: GrowthSignal[];
  referenceBands?: GrowthReferenceBandPoint[];
  points: GrowthPoint[];
}

export type VitalBoundStatus = "within_reference" | "below_reference" | "above_reference";
export type PediatricBpCategory =
  | "normal"
  | "elevated"
  | "stage_1_range"
  | "stage_2_range"
  | "orientative_under_3y"
  | "below_hypotension_threshold"
  | "unavailable";

export interface VitalBoundEvaluation {
  measuredAt: string;
  value: string;
  unit: string;
  ageGroup: string;
  referenceMin: number;
  referenceMax: number;
  status: VitalBoundStatus;
  severity: "info";
  message: string;
}

export interface PediatricBpEvaluation {
  measuredAt: string;
  systolicMmhg: string | null;
  diastolicMmhg: string | null;
  mapMmhg?: string | null;
  heightPercentileUsed: string | null;
  heightPercentileReference?: "who2006" | "who2007" | null;
  p90Sbp: string | null;
  p90Dbp: string | null;
  p95Sbp: string | null;
  p95Dbp: string | null;
  referenceSource?: "aap_2017" | "neonatal_under_3y_orientative" | null;
  hypotensionThresholdSbp?: string | null;
  hypotensionSignal?: boolean;
  orientativeRangeSummary?: string | null;
  category: PediatricBpCategory;
  severity: "info";
  message: string;
  limitExplanation: string | null;
  referenceNote?: string | null;
}

export interface PediatricVitalsResponse {
  patientId: string;
  evaluatedOn: string;
  ageDays: number | null;
  heartRate: VitalBoundEvaluation | null;
  respiratoryRate: VitalBoundEvaluation | null;
  bloodPressure: PediatricBpEvaluation | null;
  referenceVersion: string;
  referenceSha256: string;
}

export type ImmunizationScheduleProfile = "ve_pai_svpp" | "cdc_cdsi";
export type ImmunizationProgramTier = "pai_mpps" | "svpp_complementary" | "standard";

export type ImmunizationSeriesStatus =
  | "complete"
  | "due_now"
  | "catch_up_due"
  | "upcoming"
  | "aged_out"
  | "contraindicated";

export interface ImmunizationRuleSignal {
  code: string;
  severity: "info";
  antigen: string | null;
  message: string;
}

export interface AntigenSeriesEvaluation {
  antigen: string;
  label: string;
  programTier?: ImmunizationProgramTier;
  validDosesRecorded: number;
  targetDoses: number;
  status: ImmunizationSeriesStatus;
  catchUpNoRestart: boolean;
  nextDueDoseNumber: number | null;
  note: string;
}

export interface ImmunizationScheduleEvaluationResponse {
  patientId: string;
  evaluatedOn: string;
  scheduleProfile?: ImmunizationScheduleProfile;
  scheduleVersion?: string;
  ageDays: number | null;
  series: AntigenSeriesEvaluation[];
  signals: ImmunizationRuleSignal[];
}

export type SphereStatus = "expected" | "monitor" | "concern" | "not_evaluated";
export type ScreeningInstrumentCode =
  | "mchat_rf"
  | "asq3"
  | "denver_ii"
  | "peds"
  | "phq9a"
  | "epds"
  | "newborn_metabolic"
  | "newborn_hearing"
  | "newborn_pulse_ox"
  | "red_reflex"
  | "visual_acuity"
  | "audiometry"
  | "hemoglobin_12m"
  | "rop_screening"
  | "headsss";
export type ScreeningRiskBand =
  | "low"
  | "medium"
  | "high"
  | "pass"
  | "refer"
  | "not_applicable";

export interface PediatricDevelopmentState {
  assessmentId: string;
  patientId: string;
  encounterId: string | null;
  assessedAt: string;
  ageMonthsAtAssessment: number;
  grossMotorStatus: SphereStatus;
  fineMotorStatus: SphereStatus;
  languageHearingStatus: SphereStatus;
  socialAdaptiveStatus: SphereStatus;
  regressionDetected: boolean;
  regressionNotes: string | null;
  summaryNotes: string | null;
  redFlagSignal: string | null;
  milestonesAchievedCodes?: string[];
  milestonesPendingCodes?: string[];
  executiveFunctionNotes?: string | null;
  recordStatus: "valid" | "entered-in-error";
  correctionReason: string | null;
  version: number;
}

export interface NewPediatricDevelopmentInput {
  patientId: string;
  encounterId: string | null;
  assessedAt: string | null;
  ageMonthsAtAssessment: number;
  grossMotorStatus: SphereStatus;
  fineMotorStatus: SphereStatus;
  languageHearingStatus: SphereStatus;
  socialAdaptiveStatus: SphereStatus;
  regressionDetected: boolean;
  regressionNotes: string | null;
  summaryNotes: string | null;
  milestonesAchievedCodes?: string[];
  milestonesPendingCodes?: string[];
  executiveFunctionNotes?: string | null;
}

export interface PediatricScreeningState {
  screeningId: string;
  patientId: string;
  encounterId: string | null;
  instrumentCode: ScreeningInstrumentCode;
  screenedAt: string;
  rawScore: string | null;
  riskBand: ScreeningRiskBand;
  selfHarmIdeationPositive?: boolean | null;
  asq3CommunicationScore?: number | null;
  asq3GrossMotorScore?: number | null;
  asq3FineMotorScore?: number | null;
  asq3ProblemSolvingScore?: number | null;
  asq3PersonalSocialScore?: number | null;
  domainSummary: string | null;
  followUpNote: string | null;
  recordStatus: "valid" | "entered-in-error";
  correctionReason: string | null;
  version: number;
}

export type SystemicAlertCode =
  | "anticoagulant_bleeding_risk"
  | "bisphosphonate_onj_risk"
  | "penicillin_allergy"
  | "latex_allergy"
  | "anesthetic_allergy"
  | "pregnancy_precaution"
  | "hypertension_vasoconstrictor_precaution"
  | "diabetes_healing_infection_precaution"
  | "ketorolac_duration_ceiling";

export interface DentalSystemicAlert {
  code: SystemicAlertCode;
  severity: "info" | "warning";
  sourceSection: string;
  matchedTerms: string[];
  message: string;
}

export interface DentalSystemicCrossCheckResult {
  patientId: string;
  evaluatedLocally: boolean;
  nonBlocking: boolean;
  missingReadSections: string[];
  alerts: DentalSystemicAlert[];
}

export interface NewPediatricScreeningInput {
  patientId: string;
  encounterId: string | null;
  instrumentCode: ScreeningInstrumentCode;
  screenedAt: string | null;
  rawScore: string | null;
  riskBand: ScreeningRiskBand;
  selfHarmIdeationPositive?: boolean | null;
  asq3CommunicationScore?: number | null;
  asq3GrossMotorScore?: number | null;
  asq3FineMotorScore?: number | null;
  asq3ProblemSolvingScore?: number | null;
  asq3PersonalSocialScore?: number | null;
  domainSummary: string | null;
  followUpNote: string | null;
}

export type AnestheticAgentCode =
  | "lidocaine_2"
  | "articaine_4"
  | "mepivacaine_2"
  | "mepivacaine_3"
  | "prilocaine_4"
  | "bupivacaine_0_5";

export type WeightSource = "measured" | "override" | "missing";

export interface DentalAnestheticAgentCeiling {
  agentCode: AnestheticAgentCode;
  displayName: string;
  concentrationPercent: string;
  mgPerMl: string;
  mgPerCartridge: string;
  maxMgPerKg: string;
  absoluteMaxMg: string;
  weightBasedMaxMg: string;
  effectiveMaxMg: string;
  maxCartridgesExact: string;
  maxCartridgesSafeFloor: string;
  agePrecaution: string | null;
}

export interface DentalAnestheticCeilingResult {
  patientId: string;
  evaluatedAt: string;
  evaluatedLocally: boolean;
  nonBlocking: boolean;
  referenceCode: string;
  referenceVersion: string;
  cartridgeVolumeMl: string;
  weightKgUsed: string | null;
  weightMeasuredAt: string | null;
  weightSource: WeightSource;
  patientAgeYears: number | null;
  missingReadSections: string[];
  warnings: string[];
  agents: DentalAnestheticAgentCeiling[];
}

export type CariesRiskLevel = "low" | "moderate" | "high";
export type EruptionStage = "pre_eruption" | "primary" | "mixed" | "permanent";
export type AgeGuidanceBand = "0_12m" | "1_3y" | "3_6y" | "6_12y" | "12_18y";

export interface PediatricDentalPreventiveState {
  recordId: string;
  patientId: string;
  encounterId: string | null;
  recordedAt: string;
  capturedAtLocal: string | null;
  cariesRiskLevel: CariesRiskLevel;
  fluorideVarnishApplied: boolean;
  fluorideVarnishProduct: string | null;
  fluorideNextDueDate: string | null;
  sealantTeethFdi: number[];
  eruptionStage: EruptionStage;
  eruptingTeethFdi: number[];
  exfoliatingTeethFdi: number[];
  hygieneGuidanceGiven: boolean;
  dietCounselingGiven: boolean;
  ageGuidanceBand: AgeGuidanceBand | null;
  notes: string | null;
  recordStatus: "valid" | "entered-in-error";
  correctionReason: string | null;
  version: number;
}

export interface NewPediatricDentalPreventiveInput {
  patientId: string;
  encounterId: string | null;
  recordedAt: string;
  capturedAtLocal?: string | null;
  cariesRiskLevel: CariesRiskLevel;
  fluorideVarnishApplied: boolean;
  fluorideVarnishProduct: string | null;
  fluorideNextDueDate: string | null;
  sealantTeethFdi: number[];
  eruptionStage: EruptionStage;
  eruptingTeethFdi: number[];
  exfoliatingTeethFdi: number[];
  hygieneGuidanceGiven: boolean;
  dietCounselingGiven: boolean;
  ageGuidanceBand: AgeGuidanceBand | null;
  notes: string | null;
}

export type FollowUpSourceKind =
  | "pediatric_control"
  | "immunization_next_dose"
  | "dental_lab_order"
  | "dental_provisional"
  | "fluoride_varnish";
export type FollowUpUrgency = "overdue" | "upcoming" | "routine";
export type NeutralBookingLabel =
  | "Control pediátrico sugerido"
  | "Refuerzo de vacunación"
  | "Prueba o cementado dental"
  | "Control de provisional dental"
  | "Control preventivo odontopediátrico";

export interface ClinicalFollowUpSuggestion {
  suggestionKey: string;
  sourceKind: FollowUpSourceKind;
  sourceEntityId: string | null;
  suggestedDate: string;
  urgency: FollowUpUrgency;
  neutralBookingLabel: NeutralBookingLabel;
  suggestedDurationMinutes: number | null;
  clinicalRationale: string;
}

export interface ClinicalFollowUpSuggestionsResponse {
  patientId: string;
  evaluatedAt: string;
  missingReadSections: string[];
  suggestions: ClinicalFollowUpSuggestion[];
}

export interface PediatricAdolescentAssessmentState {
  assessmentId: string;
  patientId: string;
  encounterId: string | null;
  assessedAt: string;
  capturedAtLocal: string | null;
  isConfidential: boolean;
  tannerBreastGenital: number | null;
  tannerPubicHair: number | null;
  tannerTesticularVolumeMl: number | null;
  thelarcheAgeYears: number | null;
  pubarcheAgeYears: number | null;
  menarcheAgeYears: number | null;
  lastMenstrualPeriodDate: string | null;
  menstrualCycleNotes: string | null;
  headsssHome: string | null;
  headsssEducation: string | null;
  headsssActivities: string | null;
  headsssDrugs: string | null;
  headsssSexuality: string | null;
  headsssSuicideMood: string | null;
  headsssSafety: string | null;
  summaryNotes: string | null;
  recordStatus: "valid" | "entered-in-error";
  correctionReason: string | null;
  version: number;
}

export const listPediatricAdolescentAssessments = (
  patientId: string,
  includeInvalidated = false,
) =>
  invoke<EntityView<PediatricAdolescentAssessmentState>[]>(
    "clinical_list_pediatric_adolescent_assessments",
    { request: { patientId, includeInvalidated } },
  );

export interface NewPediatricAdolescentAssessmentInput {
  patientId: string;
  encounterId: string | null;
  assessedAt?: string | null;
  capturedAtLocal?: string | null;
  isConfidential: boolean;
  tannerBreastGenital?: number | null;
  tannerPubicHair?: number | null;
  tannerTesticularVolumeMl?: number | null;
  thelarcheAgeYears?: number | null;
  pubarcheAgeYears?: number | null;
  menarcheAgeYears?: number | null;
  lastMenstrualPeriodDate?: string | null;
  menstrualCycleNotes?: string | null;
  headsssHome?: string | null;
  headsssEducation?: string | null;
  headsssActivities?: string | null;
  headsssDrugs?: string | null;
  headsssSexuality?: string | null;
  headsssSuicideMood?: string | null;
  headsssSafety?: string | null;
  summaryNotes?: string | null;
}

export const getPediatricAdolescentAssessment = (
  patientId: string,
  entityId: string,
) =>
  invoke<EntityView<PediatricAdolescentAssessmentState>>(
    "clinical_get_pediatric_adolescent_assessment",
    { request: { patientId, entityId } },
  );

export const recordPediatricAdolescentAssessment = (
  input: NewPediatricAdolescentAssessmentInput,
) =>
  invoke<MutationOutcome>("clinical_record_pediatric_adolescent_assessment", {
    request: { input },
  });

export const getRemotePediatricDevelopmentHistory = (patientId: string, assessmentId: string) =>
  remote("clinical_get_remote_pediatric_development_history", patientId, assessmentId);

export const getRemotePediatricScreeningHistory = (patientId: string, screeningId: string) =>
  remote("clinical_get_remote_pediatric_screening_history", patientId, screeningId);

export const getRemotePediatricPhysicalExamHistory = (patientId: string, examId: string) =>
  remote("clinical_get_remote_pediatric_physical_exam_history", patientId, examId);

export const getRemotePediatricAdolescentHistory = (patientId: string, assessmentId: string) =>
  remote("clinical_get_remote_pediatric_adolescent_history", patientId, assessmentId);

export const updatePediatricAdolescentAssessment = (
  entityId: string,
  base: EditBase,
  patch: Record<string, unknown>,
) =>
  invoke<MutationOutcome>("clinical_update_pediatric_adolescent_assessment", {
    request: { entityId, base, patch },
  });

export const invalidatePediatricAdolescentAssessment = (
  entityId: string,
  base: EditBase,
  correctionReason?: string | null,
) =>
  invoke<MutationOutcome>("clinical_invalidate_pediatric_adolescent_assessment", {
    request: { entityId, base, correctionReason: correctionReason ?? null },
  });
