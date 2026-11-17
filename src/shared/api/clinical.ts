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

export interface ClinicalPermissions { clinicalProfile: ClinicalLevel; conditions: ClinicalLevel; allergies: ClinicalLevel; encounters: ClinicalLevel; notes: ClinicalLevel; measurements: ClinicalLevel; immunizations: ClinicalLevel; antecedents: ClinicalLevel }
export const getClinicalAccess = () => invoke<{ clinicalPermissions: ClinicalPermissions }>("clinical_get_access");
export const visibleClinical = <T,>(row: EntityView<T>): T | null => row.provisional?.state ?? row.accepted?.state ?? null;
