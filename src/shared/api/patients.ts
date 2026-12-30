import { invoke } from "@tauri-apps/api/core";

export interface ProfileState {
  patientId: string;
  fullName: string | null;
  birthDate: string | null;
  phoneCode: string | null;
  phone: string | null;
  homeAddress: string | null;
  medicalRecordNumber: string | null;
  identificationBasis: string | null;
  completionStatus: string;
  status: string;
}

export interface PatientPage {
  items: EntityRow<ProfileState>[];
  total: number;
}

export const listPatients = (request: {
  q?: string;
  status?: string;
  completionStatus?: string;
  page?: number;
  shows?: number;
}) => invoke<PatientPage>("patients_list_patients", { request });

export interface DirectoryResponsibleSummary {
  contactPersonId: string;
  fullName: string;
  relationshipKind: string;
  phoneCode: string | null;
  phone: string | null;
}

export interface DirectoryAppointmentSummary {
  appointmentId: string;
  startsAt: string;
  endsAt: string;
  status: string;
  serviceName: string;
  professionalName: string;
  arrivalStatus: string;
  timeZone: string;
}

export interface PatientDirectoryItem {
  row: EntityRow<ProfileState>;
  responsible: DirectoryResponsibleSummary | null;
  nextUpcoming: DirectoryAppointmentSummary | null;
  latestCompleted: DirectoryAppointmentSummary | null;
}

export interface PatientDirectoryPage {
  items: PatientDirectoryItem[];
  total: number;
}

export const listPatientsDirectory = (request: {
  q?: string;
  status?: string;
  completionStatus?: string;
  upcomingOnly?: boolean;
  ageStage?: string;
  todayCivil: string;
  timeZone: string;
  page?: number;
  shows?: number;
}) => invoke<PatientDirectoryPage>("patients_list_directory", { request });

export const getPatient = (patientId: string) =>
  invoke<EntityRow<ProfileState>>("patients_get_patient", { request: { patientId } });

export interface IdentifierState {
  id: string;
  patientId: string;
  issuingCountry: string;
  documentType: string;
  documentNumber: string;
  verificationStatus: string;
}

export const listPatientIdentifiers = (patientId: string) =>
  invoke<EntityRow<IdentifierState>[]>("patients_list_patient_identifiers", {
    request: { patientId },
  });

export interface RelationshipState {
  patientId: string;
  contactPersonId: string;
  relationshipKind: string;
  isResponsibleContact: boolean;
  representationStatus?: "unverified" | "verified" | string;
  validFrom: string;
  validUntil: string | null;
  status: string;
}

/** Read-side join of a relationship with current names and phone. */
export interface RelationshipView {
  relationship: RelationshipState;
  patientFullName: string | null;
  contactFullName: string;
  contactPhoneCode: string | null;
  contactPhone: string | null;
}

export interface EntityRow<T> {
  accepted: { state: T; version: number } | null;
  provisional: { state: T; operationId: string; expectedVersion: number } | null;
  operations: { operationId: string; status: string; error: string | null }[];
}

/** Fused view: the provisional state wins while one exists. */
export const visibleOf = <T,>(row: EntityRow<T>): T | null =>
  row.provisional?.state ?? row.accepted?.state ?? null;

export interface PatientMutationResult {
  operationId: string;
  entityType: string;
  entityKey: unknown;
  expectedVersion: number;
  dependsOn: string[];
  provisional: unknown;
}

export interface PatientEditBase {
  acceptedVersion?: number;
  operationId?: string;
}

export const updatePatientProfile = (request: {
  patientId: string;
  base: PatientEditBase;
  patch: {
    fullName?: string | null;
    birthDate?: string | null;
    phoneCode?: string | null;
    phone?: string | null;
    homeAddress?: string | null;
    identificationBasis?: string | null;
  };
}) => invoke<PatientMutationResult>("patients_update_patient_profile", { request });

export const setPatientProfileStatus = (request: {
  patientId: string;
  base: PatientEditBase;
  status: string;
}) => invoke<PatientMutationResult>("patients_set_patient_profile_status", { request });

export const addPatientIdentifier = (request: {
  patientId: string;
  issuingCountry?: string;
  documentType: string;
  documentNumber: string;
}) => invoke<PatientMutationResult>("patients_add_patient_identifier", { request });

export const baseOfEntity = <T,>(row: EntityRow<T>): PatientEditBase =>
  row.provisional
    ? { operationId: row.provisional.operationId }
    : { acceptedVersion: row.accepted!.version };

export const baseOfPatient = (
  row: EntityRow<ProfileState>,
): PatientEditBase => baseOfEntity(row);

export const setPatientCompletion = (request: {
  patientId: string;
  base: PatientEditBase;
  completionStatus: "draft" | "complete";
}) => invoke<PatientMutationResult>("patients_set_patient_completion", { request });

export const registerPatient = (request: {
  fullName?: string;
  birthDate?: string;
  phoneCode?: string;
  phone?: string;
  homeAddress?: string;
  identificationBasis?: string;
  identifiers?: { id: string; issuingCountry?: string; documentType: string; documentNumber: string }[];
}) => invoke<PatientMutationResult>("patients_register_patient", { request });

export const createContactPerson = (request: {
  fullName: string;
  phoneCode?: string;
  phone?: string;
  issuingCountry?: string;
  documentType?: string;
  documentNumber?: string;
}) => invoke<PatientMutationResult>("patients_create_contact_person", { request });

export const createPatientContactRelationship = (request: {
  patientId: string;
  contactPersonId: string;
  relationshipKind: string;
  isResponsibleContact?: boolean;
  validFrom: string;
  validUntil?: string;
}) => invoke<PatientMutationResult>("patients_create_patient_contact_relationship", { request });

export interface ContactState {
  contactPersonId: string;
  fullName: string;
  phoneCode: string | null;
  phone: string | null;
  issuingCountry: string | null;
  documentType: string | null;
  documentNumber: string | null;
  status: string;
}

export const listContacts = (request: { q?: string; status?: string; page?: number; shows?: number }) =>
  invoke<{ items: EntityRow<ContactState>[]; total: number }>("patients_list_contacts", { request });

export const getContact = (contactPersonId: string) =>
  invoke<EntityRow<ContactState>>("patients_get_contact", { request: { contactPersonId } });

export const updateContactPerson = (request: {
  contactPersonId: string;
  base: PatientEditBase;
  patch: {
    fullName?: string;
    phoneCode?: string | null;
    phone?: string | null;
    issuingCountry?: string | null;
    documentType?: string | null;
    documentNumber?: string | null;
  };
}) => invoke<PatientMutationResult>("patients_update_contact_person", { request });

export const listPatientContacts = (request: { patientId: string; status?: string }) =>
  invoke<EntityRow<RelationshipView>[]>("patients_list_patient_contacts", { request });

export const updatePatientContactRelationship = (request: {
  patientId: string;
  contactPersonId: string;
  base: PatientEditBase;
  patch: {
    relationshipKind?: string;
    isResponsibleContact?: boolean;
    validFrom?: string;
    validUntil?: string | null;
  };
}) => invoke<PatientMutationResult>("patients_update_patient_contact_relationship", { request });

export const setPatientContactRelationshipStatus = (request: {
  patientId: string;
  contactPersonId: string;
  base: PatientEditBase;
  status: "active" | "inactive";
}) => invoke<PatientMutationResult>("patients_set_patient_contact_relationship_status", { request });

export const setContactPersonStatus = (request: {
  contactPersonId: string;
  base: PatientEditBase;
  status: "active" | "inactive";
}) => invoke<PatientMutationResult>("patients_set_contact_person_status", { request });

export const listContactPatients = (request: {
  contactPersonId: string;
  status?: "active" | "inactive";
}) => invoke<EntityRow<RelationshipView>[]>("patients_list_contact_patients", { request });
