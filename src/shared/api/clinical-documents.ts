import { invoke } from "@tauri-apps/api/core";

export type DocumentType =
  | "prescription"
  | "diagnostic_order"
  | "parent_guidance"
  | "informed_consent"
  | "vaccination_certificate"
  | "medical_leave"
  | "medical_certificate"
  | "specialist_referral";
export type DocumentStatus = "draft" | "issued" | "superseded" | "voided";
export type CopyKind =
  | "pharmacy"
  | "patient"
  | "diagnostic_order"
  | "parent_guidance"
  | "informed_consent"
  | "vaccination_certificate"
  | "medical_leave"
  | "medical_certificate"
  | "specialist_referral";
export type MedicalLeaveScope = "work" | "school" | "physical_activity" | "other";
export type ReferralPriority = "routine" | "priority" | "urgent";
export type PrescriptionScheduleKind = "fixed" | "conditional";
export type DoseBasisMode = "per_day" | "per_dose";
export type ScheduleProfile = "ve_pai_svpp" | "cdc_cdsi";
export type ArtifactStatus = "pending" | "ready" | "failed";
export type DocumentEventKind = "created" | "updated" | "issued" | "superseded" | "voided";
export type DocumentGrantAction = "read_document" | "download_pdf";
export type DocumentGrantStatus = "active" | "revoked" | "expired";
export type DocumentMutationStatus = "accepted" | "conflict" | "rejected" | "retryable_failure";
export type DocumentRefreshStatus = "requested" | "failed" | "not_requested";

export interface AccountHeaderSnapshot {
  accountId: string;
  displayName: string;
  locationName: string;
  locationAddress: string;
  locationCity: string;
  locationState: string;
  locationCountry: string;
}

export interface ProfessionalSnapshot {
  professionalId: string;
  userId: string;
  publicName: string;
  licenseMpps?: string | null;
  medicalBoardNumber?: string | null;
  specialtyTitle?: string | null;
  professionalSubtitle?: string | null;
}

export interface MedicalLeaveDetailResponse {
  scope: MedicalLeaveScope;
  startDate: string;
  endDate: string;
  restDays: number;
  includeDiagnosis?: boolean;
  diagnosisText?: string | null;
  recommendations?: string | null;
}

export interface MedicalCertificateDetailResponse {
  purpose: string;
  certificateBody: string;
  recipient?: string | null;
}

export interface SpecialistReferralDetailResponse {
  targetSpecialty: string;
  targetProfessionalName?: string | null;
  priority: ReferralPriority;
  referralReason: string;
  clinicalSummary?: string | null;
  studiesSummary?: string | null;
}

export interface PatientSnapshot {
  patientId: string;
  fullName: string;
  birthDate: string | null;
  sexAtBirth: string | null;
  documentLabel: string | null;
}

export interface GuardianSnapshot {
  contactPersonId: string;
  fullName: string;
  relationshipKind: string;
  documentLabel?: string | null;
  phone?: string | null;
}

export interface VaccinationDoseSnapshot {
  immunizationId: string;
  vaccineName: string;
  occurrenceDate: string;
  recordKind: string;
  sourceType: string;
  cvxCode?: string | null;
  lotNumber?: string | null;
  manufacturer?: string | null;
  expirationDate?: string | null;
  route?: string | null;
  bodySite?: string | null;
  fundingSource?: string | null;
}

export interface VaccinationSeriesSummarySnapshot {
  antigen: string;
  label: string;
  programTier: string;
  validDosesRecorded: number;
  targetDoses: number;
  status: string;
  note: string;
}

export interface VaccinationSnapshot {
  scheduleProfile: ScheduleProfile;
  scheduleVersion: string;
  evaluatedOn: string;
  doses: VaccinationDoseSnapshot[];
  vaccinationSummary: VaccinationSeriesSummarySnapshot[];
}

export interface PrescriptionItemInput {
  medicationName: string;
  dosageInstructions: string;
  strength?: string | null;
  dosageForm?: string | null;
  route?: string | null;
  frequency?: string | null;
  duration?: string | null;
  quantity?: string | null;
  itemNotes?: string | null;
  weightKgBasis?: string | null;
  mgPerKgBasis?: string | null;
  doseBasisMode?: DoseBasisMode;
  scheduleKind?: PrescriptionScheduleKind;
  conditionText?: string | null;
  bottlesCount?: number | null;
}

export interface PrescriptionItemResponse {
  id: string;
  position: number;
  medicationName: string;
  strength: string | null;
  dosageForm: string | null;
  dosageInstructions: string;
  route: string | null;
  frequency: string | null;
  duration: string | null;
  quantity: string | null;
  itemNotes: string | null;
  weightKgBasis?: string | null;
  mgPerKgBasis?: string | null;
  doseBasisMode?: DoseBasisMode;
  scheduleKind?: PrescriptionScheduleKind;
  conditionText?: string | null;
  bottlesCount?: number | null;
}

export interface DiagnosticOrderItemInput {
  examName: string;
  itemNotes?: string | null;
}

export interface DiagnosticOrderItemResponse {
  id: string;
  position: number;
  examName: string;
  itemNotes: string | null;
}

export interface ClinicalDocumentArtifact {
  id: string;
  copyKind: CopyKind;
  templateVersion: string;
  status: ArtifactStatus;
  contentType: string | null;
  byteSize: number | null;
  lastErrorCode: string | null;
}

export interface ClinicalDocumentState {
  id: string;
  accountId: string;
  patientId: string;
  documentType: DocumentType;
  status: DocumentStatus;
  appointmentId: string | null;
  encounterId: string | null;
  professionalId: string | null;
  draftAuthorUserId: string;
  issuedByUserId: string | null;
  documentNumber: string | null;
  issuedAt: string | null;
  issuedDate: string | null;
  issuedTimeZone: string | null;
  generalInstructions: string | null;
  safetyNettingNotes?: string | null;
  anticipatoryGuidanceNotes?: string | null;
  clinicalReason: string | null;
  procedureName?: string | null;
  teethFdi?: number[] | null;
  specificRisks?: string | null;
  alternativesDiscussed?: string | null;
  scheduleProfile?: ScheduleProfile | null;
  guardianSnapshot?: GuardianSnapshot | null;
  vaccinationSnapshot?: VaccinationSnapshot | null;
  medicalLeave?: MedicalLeaveDetailResponse | null;
  medicalCertificate?: MedicalCertificateDetailResponse | null;
  specialistReferral?: SpecialistReferralDetailResponse | null;
  headerSnapshot: AccountHeaderSnapshot | null;
  professionalSnapshot: ProfessionalSnapshot | null;
  patientSnapshot: PatientSnapshot | null;
  templateVersion: string;
  supersedesDocumentId: string | null;
  supersededByDocumentId: string | null;
  voidedAt: string | null;
  voidReason: string | null;
  prescriptionItems: PrescriptionItemResponse[];
  diagnosticOrderItems: DiagnosticOrderItemResponse[];
  artifacts: ClinicalDocumentArtifact[];
  createdAt: string | null;
  updatedAt: string | null;
  version: number;
}

export interface DocumentOperationView {
  operationId: string;
  action: string;
  status: string;
  error: string | null;
}

export interface ProvisionalDocumentView {
  state: ClinicalDocumentState;
  operationId: string;
  expectedVersion: number;
}

export interface ClinicalDocumentView {
  documentId: string;
  accepted: ClinicalDocumentState | null;
  provisional: ProvisionalDocumentView | null;
  visible: ClinicalDocumentState;
  operations: DocumentOperationView[];
  hasPendingChanges: boolean;
}

export interface DocumentDraftSaved {
  documentId: string;
  operationId: string;
  view: ClinicalDocumentView;
}

export type DraftBaseInput =
  | { kind: "accepted"; version: number }
  | { kind: "local_operation"; operationId: string };

export interface DocumentListFilter {
  patientId?: string;
  appointmentId?: string;
  documentType?: DocumentType;
  status?: DocumentStatus;
}

export interface CreatePrescriptionDraftInput {
  patientId: string;
  appointmentId?: string | null;
  encounterId?: string | null;
  items: PrescriptionItemInput[];
  generalInstructions?: string | null;
  safetyNettingNotes?: string | null;
  anticipatoryGuidanceNotes?: string | null;
}

export interface UpdatePrescriptionDraftInput {
  appointmentId?: string | null;
  encounterId?: string | null;
  items?: PrescriptionItemInput[];
  generalInstructions?: string | null;
  safetyNettingNotes?: string | null;
  anticipatoryGuidanceNotes?: string | null;
}

export interface CreateDiagnosticOrderDraftInput {
  patientId: string;
  appointmentId?: string | null;
  encounterId?: string | null;
  clinicalReason: string;
  items: DiagnosticOrderItemInput[];
  generalInstructions?: string | null;
}

export interface UpdateDiagnosticOrderDraftInput {
  appointmentId?: string | null;
  encounterId?: string | null;
  clinicalReason?: string;
  items?: DiagnosticOrderItemInput[];
  generalInstructions?: string | null;
}

export interface CreateInformedConsentDraftInput {
  patientId: string;
  appointmentId?: string | null;
  encounterId?: string | null;
  procedureName: string;
  teethFdi?: number[] | null;
  specificRisks: string;
  alternativesDiscussed?: string | null;
  generalInstructions?: string | null;
}

export interface UpdateInformedConsentDraftInput {
  appointmentId?: string | null;
  encounterId?: string | null;
  procedureName?: string;
  teethFdi?: number[] | null;
  specificRisks?: string;
  alternativesDiscussed?: string | null;
  generalInstructions?: string | null;
}

export interface CreateParentGuidanceDraftInput {
  patientId: string;
  appointmentId?: string | null;
  encounterId?: string | null;
  safetyNettingNotes?: string | null;
  anticipatoryGuidanceNotes?: string | null;
  generalInstructions?: string | null;
}

export interface UpdateParentGuidanceDraftInput {
  appointmentId?: string | null;
  encounterId?: string | null;
  safetyNettingNotes?: string | null;
  anticipatoryGuidanceNotes?: string | null;
  generalInstructions?: string | null;
}

export interface CreateVaccinationCertificateDraftInput {
  patientId: string;
  appointmentId?: string | null;
  encounterId?: string | null;
  scheduleProfile?: ScheduleProfile;
  generalInstructions?: string | null;
}

export interface UpdateVaccinationCertificateDraftInput {
  appointmentId?: string | null;
  encounterId?: string | null;
  scheduleProfile?: ScheduleProfile;
  generalInstructions?: string | null;
}

export interface OnlineDocumentMutationResult {
  operationId: string;
  status: DocumentMutationStatus;
  entityVersion: number | null;
  code: string | null;
  refreshStatus: DocumentRefreshStatus;
}

export interface ClinicalDocumentHistoryEntry {
  id: string;
  documentId: string;
  version: number;
  eventKind: DocumentEventKind;
  actorUserId: string;
  occurredAt: string;
  operationId: string | null;
  reason: string | null;
}

export interface DocumentGrant {
  grantId: string;
  patientId: string;
  documentId: string;
  appointmentId: string | null;
  actions: DocumentGrantAction[];
  expiresAt: string;
  revokedAt: string | null;
  status: DocumentGrantStatus;
}

export interface DocumentGrantIssued {
  grantId: string;
  actions: DocumentGrantAction[];
  expiresAt: string;
  secret: string | null;
  duplicate: boolean;
}

export interface ClinicalDocumentPage<T> {
  items: T[];
  total: number;
}

export interface DownloadedDocumentArtifact {
  bytes: number[];
  contentType: string;
  fileName: string;
  byteSize: number;
}

export interface OpenedDocumentArtifact {
  opened: boolean;
  fileName: string;
}

export interface ClinicalDocumentCommandError {
  code: string;
  message: string;
  operationId?: string;
  correlationId?: string;
}

export const listClinicalDocuments = (request?: DocumentListFilter) =>
  invoke<ClinicalDocumentView[]>("clinical_documents_list", {
    request: request ?? null,
  });

export const getClinicalDocument = (documentId: string) =>
  invoke<ClinicalDocumentView>("clinical_documents_get", {
    request: { documentId },
  });

export const createPrescriptionDraft = (request: CreatePrescriptionDraftInput) =>
  invoke<DocumentDraftSaved>("clinical_documents_create_prescription_draft", { request });

export const updatePrescriptionDraft = (request: {
  documentId: string;
  base: DraftBaseInput;
  patch: UpdatePrescriptionDraftInput;
}) => invoke<DocumentDraftSaved>("clinical_documents_update_prescription_draft", { request });

export const createDiagnosticOrderDraft = (request: CreateDiagnosticOrderDraftInput) =>
  invoke<DocumentDraftSaved>("clinical_documents_create_diagnostic_order_draft", { request });

export const updateDiagnosticOrderDraft = (request: {
  documentId: string;
  base: DraftBaseInput;
  patch: UpdateDiagnosticOrderDraftInput;
}) => invoke<DocumentDraftSaved>("clinical_documents_update_diagnostic_order_draft", { request });

export const createInformedConsentDraft = (request: CreateInformedConsentDraftInput) =>
  invoke<DocumentDraftSaved>("clinical_documents_create_informed_consent_draft", { request });

export const updateInformedConsentDraft = (request: {
  documentId: string;
  base: DraftBaseInput;
  patch: UpdateInformedConsentDraftInput;
}) => invoke<DocumentDraftSaved>("clinical_documents_update_informed_consent_draft", { request });

export const createParentGuidanceDraft = (request: CreateParentGuidanceDraftInput) =>
  invoke<DocumentDraftSaved>("clinical_documents_create_parent_guidance_draft", { request });

export const updateParentGuidanceDraft = (request: {
  documentId: string;
  base: DraftBaseInput;
  patch: UpdateParentGuidanceDraftInput;
}) => invoke<DocumentDraftSaved>("clinical_documents_update_parent_guidance_draft", { request });

export const createVaccinationCertificateDraft = (
  request: CreateVaccinationCertificateDraftInput,
) =>
  invoke<DocumentDraftSaved>(
    "clinical_documents_create_vaccination_certificate_draft",
    { request },
  );

export const updateVaccinationCertificateDraft = (request: {
  documentId: string;
  base: DraftBaseInput;
  patch: UpdateVaccinationCertificateDraftInput;
}) =>
  invoke<DocumentDraftSaved>(
    "clinical_documents_update_vaccination_certificate_draft",
    { request },
  );

export interface CreateMedicalLeaveDraftInput {
  patientId: string;
  appointmentId?: string | null;
  encounterId?: string | null;
  scope?: MedicalLeaveScope;
  startDate: string;
  endDate: string;
  includeDiagnosis?: boolean;
  diagnosisText?: string | null;
  recommendations?: string | null;
}

export interface UpdateMedicalLeaveDraftInput {
  appointmentId?: string | null;
  encounterId?: string | null;
  scope?: MedicalLeaveScope;
  startDate?: string;
  endDate?: string;
  includeDiagnosis?: boolean;
  diagnosisText?: string | null;
  recommendations?: string | null;
}

export interface CreateMedicalCertificateDraftInput {
  patientId: string;
  appointmentId?: string | null;
  encounterId?: string | null;
  purpose: string;
  certificateBody: string;
  recipient?: string | null;
}

export interface UpdateMedicalCertificateDraftInput {
  appointmentId?: string | null;
  encounterId?: string | null;
  purpose?: string;
  certificateBody?: string;
  recipient?: string | null;
}

export interface CreateSpecialistReferralDraftInput {
  patientId: string;
  appointmentId?: string | null;
  encounterId?: string | null;
  targetSpecialty: string;
  targetProfessionalName?: string | null;
  priority?: ReferralPriority;
  referralReason: string;
  clinicalSummary?: string | null;
  studiesSummary?: string | null;
}

export interface UpdateSpecialistReferralDraftInput {
  appointmentId?: string | null;
  encounterId?: string | null;
  targetSpecialty?: string;
  targetProfessionalName?: string | null;
  priority?: ReferralPriority;
  referralReason?: string;
  clinicalSummary?: string | null;
  studiesSummary?: string | null;
}

export const createMedicalLeaveDraft = (request: CreateMedicalLeaveDraftInput) =>
  invoke<DocumentDraftSaved>("clinical_documents_create_medical_leave_draft", { request });

export const updateMedicalLeaveDraft = (request: {
  documentId: string;
  base: DraftBaseInput;
  patch: UpdateMedicalLeaveDraftInput;
}) => invoke<DocumentDraftSaved>("clinical_documents_update_medical_leave_draft", { request });

export const createMedicalCertificateDraft = (request: CreateMedicalCertificateDraftInput) =>
  invoke<DocumentDraftSaved>("clinical_documents_create_medical_certificate_draft", { request });

export const updateMedicalCertificateDraft = (request: {
  documentId: string;
  base: DraftBaseInput;
  patch: UpdateMedicalCertificateDraftInput;
}) => invoke<DocumentDraftSaved>("clinical_documents_update_medical_certificate_draft", { request });

export const createSpecialistReferralDraft = (request: CreateSpecialistReferralDraftInput) =>
  invoke<DocumentDraftSaved>("clinical_documents_create_specialist_referral_draft", { request });

export const updateSpecialistReferralDraft = (request: {
  documentId: string;
  base: DraftBaseInput;
  patch: UpdateSpecialistReferralDraftInput;
}) => invoke<DocumentDraftSaved>("clinical_documents_update_specialist_referral_draft", { request });

export const emitClinicalDocument = (request: {
  documentId: string;
  expectedVersion: number;
  selectedPatientIdentifierId?: string | null;
  operationId?: string;
}) => invoke<OnlineDocumentMutationResult>("clinical_documents_emit", { request });

export const syncAndEmitClinicalDocument = (request: {
  documentId: string;
  selectedPatientIdentifierId?: string | null;
  operationId?: string;
}) => invoke<OnlineDocumentMutationResult>("clinical_documents_sync_and_emit", { request });

export const createAndEmitClinicalDocument = (request: {
  documentId?: string;
  documentType: DocumentType;
  draft: Record<string, unknown>;
  selectedPatientIdentifierId?: string | null;
  operationId?: string;
}) => invoke<OnlineDocumentMutationResult>("clinical_documents_create_and_emit", { request });

export const supersedeClinicalDocument = (request: {
  documentId: string;
  expectedVersion: number;
  replacementDocumentId: string;
  reason: string;
  operationId?: string;
}) => invoke<OnlineDocumentMutationResult>("clinical_documents_supersede", { request });

export const voidClinicalDocument = (request: {
  documentId: string;
  expectedVersion: number;
  reason: string;
  operationId?: string;
}) => invoke<OnlineDocumentMutationResult>("clinical_documents_void", { request });

export const checkClinicalDocumentOperationResult = (operationId: string) =>
  invoke<OnlineDocumentMutationResult>("clinical_documents_check_operation_result", {
    request: { operationId },
  });

export const getClinicalDocumentHistory = (request: {
  documentId: string;
  page?: number;
  shows?: number;
}) => invoke<ClinicalDocumentPage<ClinicalDocumentHistoryEntry>>("clinical_documents_get_history", { request });

export const downloadClinicalDocumentArtifact = (request: {
  documentId: string;
  copyKind: CopyKind;
}) => invoke<DownloadedDocumentArtifact>("clinical_documents_download_artifact", { request });

export interface DischargeBundleItem {
  documentId: string;
  copyKind: CopyKind;
}

export const openClinicalDocumentArtifactPdf = (request: {
  documentId: string;
  copyKind: CopyKind;
}) => invoke<OpenedDocumentArtifact>("clinical_documents_open_artifact_pdf", { request });

export const openClinicalDocumentsDischargeBundlePdf = (request: {
  items: DischargeBundleItem[];
}) => invoke<OpenedDocumentArtifact>("clinical_documents_open_discharge_bundle_pdf", { request });

export const downloadClinicalDocumentsDischargeBundlePdf = (request: {
  items: DischargeBundleItem[];
}) => invoke<DownloadedDocumentArtifact>("clinical_documents_download_discharge_bundle_pdf", { request });

export const retryClinicalDocumentArtifact = (request: {
  documentId: string;
  copyKind: CopyKind;
}) => invoke<ClinicalDocumentArtifact>("clinical_documents_retry_artifact", { request });

export const createClinicalDocumentGrant = (request: {
  documentId: string;
  actions: DocumentGrantAction[];
  operationId?: string;
}) => invoke<DocumentGrantIssued>("clinical_documents_create_grant", { request });

export const listClinicalDocumentGrants = (documentId: string) =>
  invoke<ClinicalDocumentPage<DocumentGrant>>("clinical_documents_list_grants", {
    request: { documentId },
  });

export const revokeClinicalDocumentGrant = (grantId: string) =>
  invoke<DocumentGrant>("clinical_documents_revoke_grant", {
    request: { grantId },
  });
