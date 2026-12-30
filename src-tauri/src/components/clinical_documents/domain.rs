use crate::shared_kernel::id::canonical_uuid_v7;
use serde::{Deserialize, Deserializer, Serialize};

fn double_option<'de, T, D>(deserializer: D) -> std::result::Result<Option<Option<T>>, D::Error>
where
    T: Deserialize<'de>,
    D: Deserializer<'de>,
{
    Deserialize::deserialize(deserializer).map(Some)
}

fn default_if_null<'de, D, T>(deserializer: D) -> std::result::Result<T, D::Error>
where
    D: Deserializer<'de>,
    T: Default + Deserialize<'de>,
{
    Ok(Option::<T>::deserialize(deserializer)?.unwrap_or_default())
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DocumentType {
    Prescription,
    DiagnosticOrder,
    ParentGuidance,
    InformedConsent,
    VaccinationCertificate,
    MedicalLeave,
    MedicalCertificate,
    SpecialistReferral,
}

impl DocumentType {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Prescription => "prescription",
            Self::DiagnosticOrder => "diagnostic_order",
            Self::ParentGuidance => "parent_guidance",
            Self::InformedConsent => "informed_consent",
            Self::VaccinationCertificate => "vaccination_certificate",
            Self::MedicalLeave => "medical_leave",
            Self::MedicalCertificate => "medical_certificate",
            Self::SpecialistReferral => "specialist_referral",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DocumentStatus {
    Draft,
    Issued,
    Superseded,
    Voided,
}

impl DocumentStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Draft => "draft",
            Self::Issued => "issued",
            Self::Superseded => "superseded",
            Self::Voided => "voided",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CopyKind {
    Pharmacy,
    Patient,
    DiagnosticOrder,
    ParentGuidance,
    InformedConsent,
    VaccinationCertificate,
    MedicalLeave,
    MedicalCertificate,
    SpecialistReferral,
}

impl CopyKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Pharmacy => "pharmacy",
            Self::Patient => "patient",
            Self::DiagnosticOrder => "diagnostic_order",
            Self::ParentGuidance => "parent_guidance",
            Self::InformedConsent => "informed_consent",
            Self::VaccinationCertificate => "vaccination_certificate",
            Self::MedicalLeave => "medical_leave",
            Self::MedicalCertificate => "medical_certificate",
            Self::SpecialistReferral => "specialist_referral",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ArtifactStatus {
    Pending,
    Ready,
    Failed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DocumentEventKind {
    Created,
    Updated,
    Issued,
    Superseded,
    Voided,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DocumentGrantAction {
    ReadDocument,
    DownloadPdf,
}

impl DocumentGrantAction {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::ReadDocument => "read_document",
            Self::DownloadPdf => "download_pdf",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountHeaderSnapshot {
    pub account_id: String,
    pub display_name: String,
    pub location_name: String,
    pub location_address: String,
    pub location_city: String,
    pub location_state: String,
    pub location_country: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfessionalSnapshot {
    pub professional_id: String,
    pub user_id: String,
    pub public_name: String,
    #[serde(default)]
    pub license_mpps: Option<String>,
    #[serde(default)]
    pub medical_board_number: Option<String>,
    #[serde(default)]
    pub specialty_title: Option<String>,
    #[serde(default)]
    pub professional_subtitle: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PatientSnapshot {
    pub patient_id: String,
    pub full_name: String,
    pub birth_date: Option<String>,
    pub sex_at_birth: Option<String>,
    pub document_label: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PrescriptionScheduleKind {
    #[default]
    Fixed,
    Conditional,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DoseBasisMode {
    #[default]
    PerDay,
    PerDose,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ScheduleProfile {
    #[default]
    VePaiSvpp,
    CdcCdsi,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GuardianSnapshot {
    pub contact_person_id: String,
    pub full_name: String,
    pub relationship_kind: String,
    #[serde(default)]
    pub document_label: Option<String>,
    #[serde(default)]
    pub phone: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VaccinationDoseSnapshot {
    pub immunization_id: String,
    pub vaccine_name: String,
    pub occurrence_date: String,
    pub record_kind: String,
    pub source_type: String,
    #[serde(default)]
    pub cvx_code: Option<String>,
    #[serde(default)]
    pub lot_number: Option<String>,
    #[serde(default)]
    pub manufacturer: Option<String>,
    #[serde(default)]
    pub expiration_date: Option<String>,
    #[serde(default)]
    pub route: Option<String>,
    #[serde(default)]
    pub body_site: Option<String>,
    #[serde(default)]
    pub funding_source: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VaccinationSeriesSummarySnapshot {
    pub antigen: String,
    pub label: String,
    pub program_tier: String,
    pub valid_doses_recorded: i64,
    pub target_doses: i64,
    pub status: String,
    pub note: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VaccinationSnapshot {
    pub schedule_profile: ScheduleProfile,
    pub schedule_version: String,
    pub evaluated_on: String,
    #[serde(default)]
    pub doses: Vec<VaccinationDoseSnapshot>,
    #[serde(default)]
    pub vaccination_summary: Vec<VaccinationSeriesSummarySnapshot>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PrescriptionItemInput {
    pub medication_name: String,
    pub dosage_instructions: String,
    #[serde(default)]
    pub strength: Option<String>,
    #[serde(default)]
    pub dosage_form: Option<String>,
    #[serde(default)]
    pub route: Option<String>,
    #[serde(default)]
    pub frequency: Option<String>,
    #[serde(default)]
    pub duration: Option<String>,
    #[serde(default)]
    pub quantity: Option<String>,
    #[serde(default)]
    pub item_notes: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub weight_kg_basis: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mg_per_kg_basis: Option<String>,
    #[serde(default, deserialize_with = "default_if_null")]
    pub dose_basis_mode: DoseBasisMode,
    #[serde(default, deserialize_with = "default_if_null")]
    pub schedule_kind: PrescriptionScheduleKind,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub condition_text: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bottles_count: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrescriptionItemResponse {
    pub id: String,
    pub position: i64,
    pub medication_name: String,
    pub strength: Option<String>,
    pub dosage_form: Option<String>,
    pub dosage_instructions: String,
    pub route: Option<String>,
    pub frequency: Option<String>,
    pub duration: Option<String>,
    pub quantity: Option<String>,
    pub item_notes: Option<String>,
    #[serde(default)]
    pub weight_kg_basis: Option<String>,
    #[serde(default)]
    pub mg_per_kg_basis: Option<String>,
    #[serde(default, deserialize_with = "default_if_null")]
    pub dose_basis_mode: DoseBasisMode,
    #[serde(default, deserialize_with = "default_if_null")]
    pub schedule_kind: PrescriptionScheduleKind,
    #[serde(default)]
    pub condition_text: Option<String>,
    #[serde(default)]
    pub bottles_count: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DiagnosticOrderItemInput {
    pub exam_name: String,
    #[serde(default)]
    pub item_notes: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiagnosticOrderItemResponse {
    pub id: String,
    pub position: i64,
    pub exam_name: String,
    pub item_notes: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClinicalDocumentArtifact {
    pub id: String,
    pub copy_kind: CopyKind,
    pub template_version: String,
    pub status: ArtifactStatus,
    pub content_type: Option<String>,
    pub byte_size: Option<i64>,
    pub last_error_code: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClinicalDocumentState {
    pub id: String,
    pub account_id: String,
    pub patient_id: String,
    pub document_type: DocumentType,
    pub status: DocumentStatus,
    pub appointment_id: Option<String>,
    pub encounter_id: Option<String>,
    pub professional_id: Option<String>,
    pub draft_author_user_id: String,
    pub issued_by_user_id: Option<String>,
    pub document_number: Option<String>,
    pub issued_at: Option<String>,
    pub issued_date: Option<String>,
    pub issued_time_zone: Option<String>,
    pub general_instructions: Option<String>,
    #[serde(default)]
    pub safety_netting_notes: Option<String>,
    #[serde(default)]
    pub anticipatory_guidance_notes: Option<String>,
    pub clinical_reason: Option<String>,
    #[serde(default)]
    pub procedure_name: Option<String>,
    #[serde(default)]
    pub teeth_fdi: Option<Vec<i64>>,
    #[serde(default)]
    pub specific_risks: Option<String>,
    #[serde(default)]
    pub alternatives_discussed: Option<String>,
    #[serde(default)]
    pub schedule_profile: Option<ScheduleProfile>,
    #[serde(default)]
    pub guardian_snapshot: Option<GuardianSnapshot>,
    #[serde(default)]
    pub vaccination_snapshot: Option<VaccinationSnapshot>,
    #[serde(default)]
    pub medical_leave: Option<MedicalLeaveDetail>,
    #[serde(default)]
    pub medical_certificate: Option<MedicalCertificateDetail>,
    #[serde(default)]
    pub specialist_referral: Option<SpecialistReferralDetail>,
    pub header_snapshot: Option<AccountHeaderSnapshot>,
    pub professional_snapshot: Option<ProfessionalSnapshot>,
    pub patient_snapshot: Option<PatientSnapshot>,
    pub template_version: String,
    pub supersedes_document_id: Option<String>,
    pub superseded_by_document_id: Option<String>,
    pub voided_at: Option<String>,
    pub void_reason: Option<String>,
    #[serde(default)]
    pub prescription_items: Vec<PrescriptionItemResponse>,
    #[serde(default)]
    pub diagnostic_order_items: Vec<DiagnosticOrderItemResponse>,
    #[serde(default)]
    pub artifacts: Vec<ClinicalDocumentArtifact>,
    pub created_at: Option<String>,
    pub updated_at: Option<String>,
    pub version: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CreatePrescriptionDraftInput {
    pub patient_id: String,
    #[serde(default)]
    pub appointment_id: Option<String>,
    #[serde(default)]
    pub encounter_id: Option<String>,
    pub items: Vec<PrescriptionItemInput>,
    #[serde(default)]
    pub general_instructions: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub safety_netting_notes: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub anticipatory_guidance_notes: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UpdatePrescriptionDraftInput {
    #[serde(
        default,
        deserialize_with = "double_option",
        skip_serializing_if = "Option::is_none"
    )]
    pub appointment_id: Option<Option<String>>,
    #[serde(
        default,
        deserialize_with = "double_option",
        skip_serializing_if = "Option::is_none"
    )]
    pub encounter_id: Option<Option<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub items: Option<Vec<PrescriptionItemInput>>,
    #[serde(
        default,
        deserialize_with = "double_option",
        skip_serializing_if = "Option::is_none"
    )]
    pub general_instructions: Option<Option<String>>,
    #[serde(
        default,
        deserialize_with = "double_option",
        skip_serializing_if = "Option::is_none"
    )]
    pub safety_netting_notes: Option<Option<String>>,
    #[serde(
        default,
        deserialize_with = "double_option",
        skip_serializing_if = "Option::is_none"
    )]
    pub anticipatory_guidance_notes: Option<Option<String>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CreateDiagnosticOrderDraftInput {
    pub patient_id: String,
    #[serde(default)]
    pub appointment_id: Option<String>,
    #[serde(default)]
    pub encounter_id: Option<String>,
    pub clinical_reason: String,
    pub items: Vec<DiagnosticOrderItemInput>,
    #[serde(default)]
    pub general_instructions: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UpdateDiagnosticOrderDraftInput {
    #[serde(
        default,
        deserialize_with = "double_option",
        skip_serializing_if = "Option::is_none"
    )]
    pub appointment_id: Option<Option<String>>,
    #[serde(
        default,
        deserialize_with = "double_option",
        skip_serializing_if = "Option::is_none"
    )]
    pub encounter_id: Option<Option<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub clinical_reason: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub items: Option<Vec<DiagnosticOrderItemInput>>,
    #[serde(
        default,
        deserialize_with = "double_option",
        skip_serializing_if = "Option::is_none"
    )]
    pub general_instructions: Option<Option<String>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CreateInformedConsentDraftInput {
    pub patient_id: String,
    #[serde(default)]
    pub appointment_id: Option<String>,
    #[serde(default)]
    pub encounter_id: Option<String>,
    pub procedure_name: String,
    #[serde(default)]
    pub teeth_fdi: Option<Vec<i64>>,
    pub specific_risks: String,
    #[serde(default)]
    pub alternatives_discussed: Option<String>,
    #[serde(default)]
    pub general_instructions: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UpdateInformedConsentDraftInput {
    #[serde(
        default,
        deserialize_with = "double_option",
        skip_serializing_if = "Option::is_none"
    )]
    pub appointment_id: Option<Option<String>>,
    #[serde(
        default,
        deserialize_with = "double_option",
        skip_serializing_if = "Option::is_none"
    )]
    pub encounter_id: Option<Option<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub procedure_name: Option<String>,
    #[serde(
        default,
        deserialize_with = "double_option",
        skip_serializing_if = "Option::is_none"
    )]
    pub teeth_fdi: Option<Option<Vec<i64>>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub specific_risks: Option<String>,
    #[serde(
        default,
        deserialize_with = "double_option",
        skip_serializing_if = "Option::is_none"
    )]
    pub alternatives_discussed: Option<Option<String>>,
    #[serde(
        default,
        deserialize_with = "double_option",
        skip_serializing_if = "Option::is_none"
    )]
    pub general_instructions: Option<Option<String>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CreateParentGuidanceDraftInput {
    pub patient_id: String,
    #[serde(default)]
    pub appointment_id: Option<String>,
    #[serde(default)]
    pub encounter_id: Option<String>,
    #[serde(default)]
    pub safety_netting_notes: Option<String>,
    #[serde(default)]
    pub anticipatory_guidance_notes: Option<String>,
    #[serde(default)]
    pub general_instructions: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CreateVaccinationCertificateDraftInput {
    pub patient_id: String,
    #[serde(default)]
    pub appointment_id: Option<String>,
    #[serde(default)]
    pub encounter_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub schedule_profile: Option<ScheduleProfile>,
    #[serde(default)]
    pub general_instructions: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UpdateVaccinationCertificateDraftInput {
    #[serde(
        default,
        deserialize_with = "double_option",
        skip_serializing_if = "Option::is_none"
    )]
    pub appointment_id: Option<Option<String>>,
    #[serde(
        default,
        deserialize_with = "double_option",
        skip_serializing_if = "Option::is_none"
    )]
    pub encounter_id: Option<Option<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub schedule_profile: Option<ScheduleProfile>,
    #[serde(
        default,
        deserialize_with = "double_option",
        skip_serializing_if = "Option::is_none"
    )]
    pub general_instructions: Option<Option<String>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UpdateParentGuidanceDraftInput {
    #[serde(
        default,
        deserialize_with = "double_option",
        skip_serializing_if = "Option::is_none"
    )]
    pub appointment_id: Option<Option<String>>,
    #[serde(
        default,
        deserialize_with = "double_option",
        skip_serializing_if = "Option::is_none"
    )]
    pub encounter_id: Option<Option<String>>,
    #[serde(
        default,
        deserialize_with = "double_option",
        skip_serializing_if = "Option::is_none"
    )]
    pub safety_netting_notes: Option<Option<String>>,
    #[serde(
        default,
        deserialize_with = "double_option",
        skip_serializing_if = "Option::is_none"
    )]
    pub anticipatory_guidance_notes: Option<Option<String>>,
    #[serde(
        default,
        deserialize_with = "double_option",
        skip_serializing_if = "Option::is_none"
    )]
    pub general_instructions: Option<Option<String>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClinicalDocumentError {
    pub code: String,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub operation_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub correlation_id: Option<String>,
}

impl ClinicalDocumentError {
    pub fn new(code: impl Into<String>, message: impl Into<String>) -> Self {
        Self {
            code: code.into(),
            message: message.into(),
            operation_id: None,
            correlation_id: None,
        }
    }

    pub fn validation(message: impl Into<String>) -> Self {
        Self::new("VALIDATION_ERROR", message)
    }

    pub fn permission_denied(message: impl Into<String>) -> Self {
        Self::new("PERMISSION_DENIED", message)
    }

    pub fn internal(message: impl Into<String>) -> Self {
        Self::new("INTERNAL_ERROR", message)
    }

    pub fn not_found(message: impl Into<String>) -> Self {
        Self::new("NOT_FOUND", message)
    }

    pub fn version_conflict(message: impl Into<String>) -> Self {
        Self::new("VERSION_CONFLICT", message)
    }

    pub fn dependency_failed(message: impl Into<String>) -> Self {
        Self::new("DEPENDENCY_FAILED", message)
    }

    pub fn invalid_state(message: impl Into<String>) -> Self {
        Self::new("INVALID_STATE_TRANSITION", message)
    }

    pub fn service_unavailable(message: impl Into<String>) -> Self {
        Self::new("SERVICE_UNAVAILABLE", message)
    }

    pub fn authentication_required(message: impl Into<String>) -> Self {
        Self::new("AUTHENTICATION_REQUIRED", message)
    }
}

pub fn validate_uuid_v7(value: &str, label: &str) -> Result<String> {
    canonical_uuid_v7(value).map_err(|_| {
        ClinicalDocumentError::validation(format!("{label} debe ser un identificador válido"))
    })?;
    Ok(value.to_owned())
}

fn validate_optional_uuid_v7(value: &Option<String>, label: &str) -> Result<Option<String>> {
    match value {
        None => Ok(None),
        Some(raw) => Ok(Some(validate_uuid_v7(raw, label)?)),
    }
}

fn validate_double_uuid_v7(
    value: &Option<Option<String>>,
    label: &str,
) -> Result<Option<Option<String>>> {
    match value {
        None => Ok(None),
        Some(None) => Ok(Some(None)),
        Some(Some(raw)) => Ok(Some(Some(validate_uuid_v7(raw, label)?))),
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentOperationView {
    pub operation_id: String,
    pub action: String,
    pub status: String,
    pub error: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProvisionalDocumentView {
    pub state: ClinicalDocumentState,
    pub operation_id: String,
    pub expected_version: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClinicalDocumentView {
    pub document_id: String,
    pub accepted: Option<ClinicalDocumentState>,
    pub provisional: Option<ProvisionalDocumentView>,
    pub visible: ClinicalDocumentState,
    pub operations: Vec<DocumentOperationView>,
    pub has_pending_changes: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentDraftSaved {
    pub document_id: String,
    pub operation_id: String,
    pub view: ClinicalDocumentView,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DocumentListFilter {
    #[serde(default)]
    pub patient_id: Option<String>,
    #[serde(default)]
    pub appointment_id: Option<String>,
    #[serde(default)]
    pub document_type: Option<DocumentType>,
    #[serde(default)]
    pub status: Option<DocumentStatus>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct EmitClinicalDocumentInput {
    #[serde(default)]
    pub selected_patient_identifier_id: Option<String>,
}

impl EmitClinicalDocumentInput {
    pub fn validate(&self) -> Result<Self> {
        Ok(Self {
            selected_patient_identifier_id: validate_optional_uuid_v7(
                &self.selected_patient_identifier_id,
                "El identificador del paciente",
            )?,
        })
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SupersedeClinicalDocumentInput {
    pub replacement_document_id: String,
    pub reason: String,
}

impl SupersedeClinicalDocumentInput {
    pub fn validate(&self) -> Result<Self> {
        Ok(Self {
            replacement_document_id: validate_uuid_v7(
                &self.replacement_document_id,
                "El documento de reemplazo",
            )?,
            reason: nonblank_required(&self.reason, 500, "El motivo de sustitución")?,
        })
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct VoidClinicalDocumentInput {
    pub reason: String,
}

impl VoidClinicalDocumentInput {
    pub fn validate(&self) -> Result<Self> {
        Ok(Self {
            reason: nonblank_required(&self.reason, 500, "El motivo de anulación")?,
        })
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClinicalDocumentHistoryEntry {
    pub id: String,
    pub document_id: String,
    pub version: i64,
    pub event_kind: DocumentEventKind,
    pub actor_user_id: String,
    pub occurred_at: String,
    pub operation_id: Option<String>,
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DocumentGrantStatus {
    Active,
    Revoked,
    Expired,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentGrant {
    pub grant_id: String,
    pub patient_id: String,
    pub document_id: String,
    pub appointment_id: Option<String>,
    pub actions: Vec<DocumentGrantAction>,
    pub expires_at: String,
    pub revoked_at: Option<String>,
    pub status: DocumentGrantStatus,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentGrantIssued {
    pub grant_id: String,
    pub actions: Vec<DocumentGrantAction>,
    pub expires_at: String,
    pub secret: Option<String>,
    #[serde(default)]
    pub duplicate: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClinicalDocumentPage<T> {
    pub items: Vec<T>,
    pub total: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DocumentMutationStatus {
    Accepted,
    Conflict,
    Rejected,
    RetryableFailure,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DocumentRefreshStatus {
    Requested,
    Failed,
    NotRequested,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OnlineDocumentMutationResult {
    pub operation_id: String,
    pub status: DocumentMutationStatus,
    pub entity_version: Option<i64>,
    pub code: Option<String>,
    pub refresh_status: DocumentRefreshStatus,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadedDocumentArtifact {
    pub bytes: Vec<u8>,
    pub content_type: String,
    pub file_name: String,
    pub byte_size: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenedDocumentArtifact {
    pub opened: bool,
    pub file_name: String,
}

pub type Result<T> = std::result::Result<T, ClinicalDocumentError>;

fn nonblank_required(value: &str, max_len: usize, label: &str) -> Result<String> {
    let trimmed = value.trim();
    if trimmed.is_empty() || trimmed.chars().count() > max_len {
        return Err(ClinicalDocumentError::validation(format!(
            "{label} debe tener entre 1 y {max_len} caracteres"
        )));
    }
    Ok(trimmed.to_owned())
}

fn nonblank_optional(
    value: &Option<String>,
    max_len: usize,
    label: &str,
) -> Result<Option<String>> {
    match value {
        None => Ok(None),
        Some(raw) => {
            let trimmed = raw.trim();
            if trimmed.is_empty() || trimmed.chars().count() > max_len {
                return Err(ClinicalDocumentError::validation(format!(
                    "{label} debe tener entre 1 y {max_len} caracteres cuando se indica"
                )));
            }
            Ok(Some(trimmed.to_owned()))
        }
    }
}

fn positive_decimal_optional(
    value: &Option<String>,
    max_val: Option<f64>,
    label: &str,
) -> Result<Option<String>> {
    let Some(raw) = value else {
        return Ok(None);
    };
    let trimmed = raw.trim();
    let parsed: f64 = trimmed.parse().map_err(|_| {
        ClinicalDocumentError::validation(format!("{label} debe ser un número válido"))
    })?;
    if !parsed.is_finite() || parsed <= 0.0 {
        return Err(ClinicalDocumentError::validation(format!(
            "{label} debe ser mayor que 0"
        )));
    }
    if let Some(max) = max_val
        && parsed > max
    {
        return Err(ClinicalDocumentError::validation(format!(
            "{label} no puede exceder {max}"
        )));
    }
    Ok(Some(trimmed.to_owned()))
}

impl PrescriptionItemInput {
    pub fn validate(&self) -> Result<Self> {
        let condition_text = nonblank_optional(&self.condition_text, 240, "La condición de uso")?;
        if self.schedule_kind == PrescriptionScheduleKind::Conditional && condition_text.is_none() {
            return Err(ClinicalDocumentError::validation(
                "Un medicamento condicional requiere especificar la condición de administración",
            ));
        }
        if let Some(bottles) = self.bottles_count
            && !(1..=99).contains(&bottles)
        {
            return Err(ClinicalDocumentError::validation(
                "La cantidad de frascos debe estar entre 1 y 99",
            ));
        }
        Ok(Self {
            medication_name: nonblank_required(&self.medication_name, 240, "El medicamento")?,
            dosage_instructions: nonblank_required(
                &self.dosage_instructions,
                500,
                "Las indicaciones de posología",
            )?,
            strength: nonblank_optional(&self.strength, 120, "La concentración")?,
            dosage_form: nonblank_optional(&self.dosage_form, 120, "La forma farmacéutica")?,
            route: nonblank_optional(&self.route, 120, "La vía")?,
            frequency: nonblank_optional(&self.frequency, 120, "La frecuencia")?,
            duration: nonblank_optional(&self.duration, 120, "La duración")?,
            quantity: nonblank_optional(&self.quantity, 120, "La cantidad")?,
            item_notes: nonblank_optional(&self.item_notes, 500, "Las notas del medicamento")?,
            weight_kg_basis: positive_decimal_optional(
                &self.weight_kg_basis,
                Some(300.0),
                "El peso de referencia (kg)",
            )?,
            mg_per_kg_basis: positive_decimal_optional(
                &self.mg_per_kg_basis,
                Some(99_999.999),
                "La dosis ponderal (mg/kg)",
            )?,
            dose_basis_mode: self.dose_basis_mode,
            schedule_kind: self.schedule_kind,
            condition_text,
            bottles_count: self.bottles_count,
        })
    }
}

impl DiagnosticOrderItemInput {
    pub fn validate(&self) -> Result<Self> {
        Ok(Self {
            exam_name: nonblank_required(&self.exam_name, 240, "El nombre del examen")?,
            item_notes: nonblank_optional(&self.item_notes, 500, "Las notas del examen")?,
        })
    }
}

const MAX_CLINICAL_DOCUMENT_ITEMS: usize = 50;

impl CreatePrescriptionDraftInput {
    pub fn validate(&self) -> Result<Self> {
        let patient_id = validate_uuid_v7(&self.patient_id, "El paciente")?;
        let appointment_id = validate_optional_uuid_v7(&self.appointment_id, "La cita")?;
        let encounter_id = validate_optional_uuid_v7(&self.encounter_id, "El encuentro")?;
        if self.items.is_empty() || self.items.len() > MAX_CLINICAL_DOCUMENT_ITEMS {
            return Err(ClinicalDocumentError::validation(
                "El récipe requiere entre 1 y 50 medicamentos",
            ));
        }
        let items = self
            .items
            .iter()
            .map(PrescriptionItemInput::validate)
            .collect::<Result<Vec<_>>>()?;
        Ok(Self {
            patient_id,
            appointment_id,
            encounter_id,
            items,
            general_instructions: nonblank_optional(
                &self.general_instructions,
                1000,
                "Las indicaciones generales",
            )?,
            safety_netting_notes: nonblank_optional(
                &self.safety_netting_notes,
                2000,
                "Los signos de alarma",
            )?,
            anticipatory_guidance_notes: nonblank_optional(
                &self.anticipatory_guidance_notes,
                2000,
                "Las guías anticipatorias",
            )?,
        })
    }
}

impl UpdatePrescriptionDraftInput {
    pub fn validate(&self) -> Result<Self> {
        if self.appointment_id.is_none()
            && self.encounter_id.is_none()
            && self.items.is_none()
            && self.general_instructions.is_none()
            && self.safety_netting_notes.is_none()
            && self.anticipatory_guidance_notes.is_none()
        {
            return Err(ClinicalDocumentError::validation(
                "La actualización del borrador requiere al menos un campo",
            ));
        }
        let appointment_id = validate_double_uuid_v7(&self.appointment_id, "La cita")?;
        let encounter_id = validate_double_uuid_v7(&self.encounter_id, "El encuentro")?;
        let items = match &self.items {
            None => None,
            Some(list) if list.is_empty() || list.len() > MAX_CLINICAL_DOCUMENT_ITEMS => {
                return Err(ClinicalDocumentError::validation(
                    "El récipe requiere entre 1 y 50 medicamentos",
                ));
            }
            Some(list) => Some(
                list.iter()
                    .map(PrescriptionItemInput::validate)
                    .collect::<Result<Vec<_>>>()?,
            ),
        };
        let general_instructions = match &self.general_instructions {
            None => None,
            Some(inner) => Some(nonblank_optional(
                inner,
                1000,
                "Las indicaciones generales",
            )?),
        };
        let safety_netting_notes = match &self.safety_netting_notes {
            None => None,
            Some(inner) => Some(nonblank_optional(inner, 2000, "Los signos de alarma")?),
        };
        let anticipatory_guidance_notes = match &self.anticipatory_guidance_notes {
            None => None,
            Some(inner) => Some(nonblank_optional(inner, 2000, "Las guías anticipatorias")?),
        };
        Ok(Self {
            appointment_id,
            encounter_id,
            items,
            general_instructions,
            safety_netting_notes,
            anticipatory_guidance_notes,
        })
    }
}

impl CreateDiagnosticOrderDraftInput {
    pub fn validate(&self) -> Result<Self> {
        let patient_id = validate_uuid_v7(&self.patient_id, "El paciente")?;
        let appointment_id = validate_optional_uuid_v7(&self.appointment_id, "La cita")?;
        let encounter_id = validate_optional_uuid_v7(&self.encounter_id, "El encuentro")?;
        if self.items.is_empty() || self.items.len() > MAX_CLINICAL_DOCUMENT_ITEMS {
            return Err(ClinicalDocumentError::validation(
                "La orden de diagnóstico requiere entre 1 y 50 exámenes",
            ));
        }
        let items = self
            .items
            .iter()
            .map(DiagnosticOrderItemInput::validate)
            .collect::<Result<Vec<_>>>()?;
        Ok(Self {
            patient_id,
            appointment_id,
            encounter_id,
            clinical_reason: nonblank_required(&self.clinical_reason, 500, "El motivo clínico")?,
            items,
            general_instructions: nonblank_optional(
                &self.general_instructions,
                1000,
                "Las indicaciones generales",
            )?,
        })
    }
}

impl UpdateDiagnosticOrderDraftInput {
    pub fn validate(&self) -> Result<Self> {
        if self.appointment_id.is_none()
            && self.encounter_id.is_none()
            && self.clinical_reason.is_none()
            && self.items.is_none()
            && self.general_instructions.is_none()
        {
            return Err(ClinicalDocumentError::validation(
                "La actualización del borrador requiere al menos un campo",
            ));
        }
        let appointment_id = validate_double_uuid_v7(&self.appointment_id, "La cita")?;
        let encounter_id = validate_double_uuid_v7(&self.encounter_id, "El encuentro")?;
        let clinical_reason = match &self.clinical_reason {
            None => None,
            Some(reason) => Some(nonblank_required(reason, 500, "El motivo clínico")?),
        };
        let items = match &self.items {
            None => None,
            Some(list) if list.is_empty() || list.len() > MAX_CLINICAL_DOCUMENT_ITEMS => {
                return Err(ClinicalDocumentError::validation(
                    "La orden de diagnóstico requiere entre 1 y 50 exámenes",
                ));
            }
            Some(list) => Some(
                list.iter()
                    .map(DiagnosticOrderItemInput::validate)
                    .collect::<Result<Vec<_>>>()?,
            ),
        };
        let general_instructions = match &self.general_instructions {
            None => None,
            Some(inner) => Some(nonblank_optional(
                inner,
                1000,
                "Las indicaciones generales",
            )?),
        };
        Ok(Self {
            appointment_id,
            encounter_id,
            clinical_reason,
            items,
            general_instructions,
        })
    }
}

fn valid_fdi_code(tooth: i64) -> bool {
    let q = tooth.div_euclid(10);
    let n = tooth.rem_euclid(10);
    (matches!(q, 1..=4) && matches!(n, 1..=8)) || (matches!(q, 5..=8) && matches!(n, 1..=5))
}

fn validate_optional_teeth_fdi(teeth: &Option<Vec<i64>>) -> Result<Option<Vec<i64>>> {
    match teeth {
        None => Ok(None),
        Some(list) if list.is_empty() => Err(ClinicalDocumentError::validation(
            "La lista de piezas FDI no puede estar vacía",
        )),
        Some(list) => {
            let mut seen = std::collections::BTreeSet::new();
            for &tooth in list {
                if !valid_fdi_code(tooth) || !seen.insert(tooth) {
                    return Err(ClinicalDocumentError::validation(
                        "Todas las piezas FDI deben ser válidas y únicas",
                    ));
                }
            }
            Ok(Some(list.clone()))
        }
    }
}

impl CreateInformedConsentDraftInput {
    pub fn validate(&self) -> Result<Self> {
        let patient_id = validate_uuid_v7(&self.patient_id, "El paciente")?;
        let appointment_id = validate_optional_uuid_v7(&self.appointment_id, "La cita")?;
        let encounter_id = validate_optional_uuid_v7(&self.encounter_id, "El encuentro")?;
        let procedure_name =
            nonblank_required(&self.procedure_name, 300, "El procedimiento propuesto")?;
        let teeth_fdi = validate_optional_teeth_fdi(&self.teeth_fdi)?;
        let specific_risks =
            nonblank_required(&self.specific_risks, 2000, "Los riesgos específicos")?;
        let alternatives_discussed = nonblank_optional(
            &self.alternatives_discussed,
            1500,
            "Las alternativas explicadas",
        )?;
        let general_instructions = nonblank_optional(
            &self.general_instructions,
            1000,
            "Las indicaciones generales",
        )?;
        Ok(Self {
            patient_id,
            appointment_id,
            encounter_id,
            procedure_name,
            teeth_fdi,
            specific_risks,
            alternatives_discussed,
            general_instructions,
        })
    }
}

impl UpdateInformedConsentDraftInput {
    pub fn validate(&self) -> Result<Self> {
        if self.appointment_id.is_none()
            && self.encounter_id.is_none()
            && self.procedure_name.is_none()
            && self.teeth_fdi.is_none()
            && self.specific_risks.is_none()
            && self.alternatives_discussed.is_none()
            && self.general_instructions.is_none()
        {
            return Err(ClinicalDocumentError::validation(
                "La actualización del borrador requiere al menos un campo",
            ));
        }
        let appointment_id = validate_double_uuid_v7(&self.appointment_id, "La cita")?;
        let encounter_id = validate_double_uuid_v7(&self.encounter_id, "El encuentro")?;
        let procedure_name = match &self.procedure_name {
            None => None,
            Some(name) => Some(nonblank_required(name, 300, "El procedimiento propuesto")?),
        };
        let teeth_fdi = match &self.teeth_fdi {
            None => None,
            Some(inner) => Some(validate_optional_teeth_fdi(inner)?),
        };
        let specific_risks = match &self.specific_risks {
            None => None,
            Some(risks) => Some(nonblank_required(risks, 2000, "Los riesgos específicos")?),
        };
        let alternatives_discussed = match &self.alternatives_discussed {
            None => None,
            Some(inner) => Some(nonblank_optional(
                inner,
                1500,
                "Las alternativas explicadas",
            )?),
        };
        let general_instructions = match &self.general_instructions {
            None => None,
            Some(inner) => Some(nonblank_optional(
                inner,
                1000,
                "Las indicaciones generales",
            )?),
        };
        Ok(Self {
            appointment_id,
            encounter_id,
            procedure_name,
            teeth_fdi,
            specific_risks,
            alternatives_discussed,
            general_instructions,
        })
    }
}

impl CreateParentGuidanceDraftInput {
    pub fn validate(&self) -> Result<Self> {
        let patient_id = validate_uuid_v7(&self.patient_id, "El paciente")?;
        let appointment_id = validate_optional_uuid_v7(&self.appointment_id, "La cita")?;
        let encounter_id = validate_optional_uuid_v7(&self.encounter_id, "El encuentro")?;
        let safety_netting_notes =
            nonblank_optional(&self.safety_netting_notes, 2000, "Los signos de alarma")?;
        let anticipatory_guidance_notes = nonblank_optional(
            &self.anticipatory_guidance_notes,
            2000,
            "Las guías anticipatorias",
        )?;
        let general_instructions = nonblank_optional(
            &self.general_instructions,
            1000,
            "Las indicaciones generales",
        )?;
        if safety_netting_notes.is_none() && anticipatory_guidance_notes.is_none() {
            return Err(ClinicalDocumentError::validation(
                "La guía para padres requiere signos de alarma o guías anticipatorias",
            ));
        }
        Ok(Self {
            patient_id,
            appointment_id,
            encounter_id,
            safety_netting_notes,
            anticipatory_guidance_notes,
            general_instructions,
        })
    }
}

impl UpdateParentGuidanceDraftInput {
    pub fn validate(&self) -> Result<Self> {
        if self.appointment_id.is_none()
            && self.encounter_id.is_none()
            && self.safety_netting_notes.is_none()
            && self.anticipatory_guidance_notes.is_none()
            && self.general_instructions.is_none()
        {
            return Err(ClinicalDocumentError::validation(
                "La actualización del borrador requiere al menos un campo",
            ));
        }
        let appointment_id = validate_double_uuid_v7(&self.appointment_id, "La cita")?;
        let encounter_id = validate_double_uuid_v7(&self.encounter_id, "El encuentro")?;
        let safety_netting_notes = match &self.safety_netting_notes {
            None => None,
            Some(inner) => Some(nonblank_optional(inner, 2000, "Los signos de alarma")?),
        };
        let anticipatory_guidance_notes = match &self.anticipatory_guidance_notes {
            None => None,
            Some(inner) => Some(nonblank_optional(inner, 2000, "Las guías anticipatorias")?),
        };
        let general_instructions = match &self.general_instructions {
            None => None,
            Some(inner) => Some(nonblank_optional(
                inner,
                1000,
                "Las indicaciones generales",
            )?),
        };
        Ok(Self {
            appointment_id,
            encounter_id,
            safety_netting_notes,
            anticipatory_guidance_notes,
            general_instructions,
        })
    }
}

impl CreateVaccinationCertificateDraftInput {
    pub fn validate(&self) -> Result<Self> {
        let patient_id = validate_uuid_v7(&self.patient_id, "El paciente")?;
        let appointment_id = validate_optional_uuid_v7(&self.appointment_id, "La cita")?;
        let encounter_id = validate_optional_uuid_v7(&self.encounter_id, "El encuentro")?;
        let general_instructions = nonblank_optional(
            &self.general_instructions,
            1000,
            "Las indicaciones generales",
        )?;
        Ok(Self {
            patient_id,
            appointment_id,
            encounter_id,
            schedule_profile: self.schedule_profile,
            general_instructions,
        })
    }
}

impl UpdateVaccinationCertificateDraftInput {
    pub fn validate(&self) -> Result<Self> {
        if self.appointment_id.is_none()
            && self.encounter_id.is_none()
            && self.schedule_profile.is_none()
            && self.general_instructions.is_none()
        {
            return Err(ClinicalDocumentError::validation(
                "La actualización del borrador requiere al menos un campo",
            ));
        }
        let appointment_id = validate_double_uuid_v7(&self.appointment_id, "La cita")?;
        let encounter_id = validate_double_uuid_v7(&self.encounter_id, "El encuentro")?;
        let general_instructions = match &self.general_instructions {
            None => None,
            Some(inner) => Some(nonblank_optional(
                inner,
                1000,
                "Las indicaciones generales",
            )?),
        };
        Ok(Self {
            appointment_id,
            encounter_id,
            schedule_profile: self.schedule_profile,
            general_instructions,
        })
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MedicalLeaveScope {
    #[default]
    Work,
    School,
    PhysicalActivity,
    Other,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MedicalLeaveDetail {
    pub scope: MedicalLeaveScope,
    pub start_date: String,
    pub end_date: String,
    pub rest_days: i64,
    #[serde(default)]
    pub include_diagnosis: bool,
    #[serde(default)]
    pub diagnosis_text: Option<String>,
    #[serde(default)]
    pub recommendations: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CreateMedicalLeaveDraftInput {
    pub patient_id: String,
    #[serde(default)]
    pub appointment_id: Option<String>,
    #[serde(default)]
    pub encounter_id: Option<String>,
    #[serde(default)]
    pub scope: MedicalLeaveScope,
    pub start_date: String,
    pub end_date: String,
    #[serde(default)]
    pub include_diagnosis: bool,
    #[serde(default)]
    pub diagnosis_text: Option<String>,
    #[serde(default)]
    pub recommendations: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UpdateMedicalLeaveDraftInput {
    #[serde(default, deserialize_with = "double_option", skip_serializing_if = "Option::is_none")]
    pub appointment_id: Option<Option<String>>,
    #[serde(default, deserialize_with = "double_option", skip_serializing_if = "Option::is_none")]
    pub encounter_id: Option<Option<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scope: Option<MedicalLeaveScope>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub start_date: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub end_date: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub include_diagnosis: Option<bool>,
    #[serde(default, deserialize_with = "double_option", skip_serializing_if = "Option::is_none")]
    pub diagnosis_text: Option<Option<String>>,
    #[serde(default, deserialize_with = "double_option", skip_serializing_if = "Option::is_none")]
    pub recommendations: Option<Option<String>>,
}

fn parse_strict_iso_date(raw: &str, label: &str) -> Result<chrono::NaiveDate> {
    let trimmed = raw.trim();
    if trimmed.len() != 10 {
        return Err(ClinicalDocumentError::validation(&format!(
            "{label} debe tener formato estricto YYYY-MM-DD"
        )));
    }
    let parsed = chrono::NaiveDate::parse_from_str(trimmed, "%Y-%m-%d").map_err(|_| {
        ClinicalDocumentError::validation(&format!(
            "{label} debe tener formato estricto YYYY-MM-DD"
        ))
    })?;
    if parsed.format("%Y-%m-%d").to_string() != trimmed {
        return Err(ClinicalDocumentError::validation(&format!(
            "{label} debe tener formato estricto YYYY-MM-DD"
        )));
    }
    Ok(parsed)
}

pub fn validate_medical_leave_diagnosis(
    include_diagnosis: bool,
    diagnosis_text: Option<&str>,
) -> Result<()> {
    if include_diagnosis && diagnosis_text.is_none() {
        return Err(ClinicalDocumentError::validation(
            "Debe indicar el diagnóstico si se incluye en el reposo",
        ));
    }
    if !include_diagnosis && diagnosis_text.is_some() {
        return Err(ClinicalDocumentError::validation(
            "No se puede indicar diagnóstico cuando includeDiagnosis es falso",
        ));
    }
    Ok(())
}

pub fn compute_rest_days(start_date: &str, end_date: &str) -> Result<i64> {
    let start = parse_strict_iso_date(start_date, "La fecha de inicio de reposo")?;
    let end = parse_strict_iso_date(end_date, "La fecha de fin de reposo")?;
    if end < start {
        return Err(ClinicalDocumentError::validation(
            "La fecha de fin de reposo no puede ser anterior a la de inicio",
        ));
    }
    let days = (end - start).num_days() + 1;
    if !(1..=365).contains(&days) {
        return Err(ClinicalDocumentError::validation(
            "El reposo debe comprender entre 1 y 365 días",
        ));
    }
    Ok(days)
}

impl CreateMedicalLeaveDraftInput {
    pub fn validate(&self) -> Result<(Self, i64)> {
        let patient_id = validate_uuid_v7(&self.patient_id, "El paciente")?;
        let appointment_id = validate_optional_uuid_v7(&self.appointment_id, "La cita")?;
        let encounter_id = validate_optional_uuid_v7(&self.encounter_id, "El encuentro")?;
        let start_date = self.start_date.trim().to_owned();
        let end_date = self.end_date.trim().to_owned();
        let rest_days = compute_rest_days(&start_date, &end_date)?;
        let diagnosis_text =
            nonblank_optional(&self.diagnosis_text, 300, "El diagnóstico del reposo")?;
        validate_medical_leave_diagnosis(self.include_diagnosis, diagnosis_text.as_deref())?;
        let recommendations = nonblank_optional(&self.recommendations, 2000, "Las recomendaciones")?;
        Ok((
            Self {
                patient_id,
                appointment_id,
                encounter_id,
                scope: self.scope,
                start_date,
                end_date,
                include_diagnosis: self.include_diagnosis,
                diagnosis_text,
                recommendations,
            },
            rest_days,
        ))
    }
}

impl UpdateMedicalLeaveDraftInput {
    pub fn validate(&self) -> Result<Self> {
        if self.appointment_id.is_none()
            && self.encounter_id.is_none()
            && self.scope.is_none()
            && self.start_date.is_none()
            && self.end_date.is_none()
            && self.include_diagnosis.is_none()
            && self.diagnosis_text.is_none()
            && self.recommendations.is_none()
        {
            return Err(ClinicalDocumentError::validation(
                "La actualización del reposo requiere al menos un campo",
            ));
        }
        let appointment_id = validate_double_uuid_v7(&self.appointment_id, "La cita")?;
        let encounter_id = validate_double_uuid_v7(&self.encounter_id, "El encuentro")?;
        let diagnosis_text = match &self.diagnosis_text {
            None => None,
            Some(inner) => Some(nonblank_optional(inner, 300, "El diagnóstico del reposo")?),
        };
        let recommendations = match &self.recommendations {
            None => None,
            Some(inner) => Some(nonblank_optional(inner, 2000, "Las recomendaciones")?),
        };
        let start_date = self
            .start_date
            .as_deref()
            .map(|s| {
                let parsed = parse_strict_iso_date(s, "La fecha de inicio de reposo")?;
                Ok::<_, ClinicalDocumentError>(parsed.format("%Y-%m-%d").to_string())
            })
            .transpose()?;
        let end_date = self
            .end_date
            .as_deref()
            .map(|s| {
                let parsed = parse_strict_iso_date(s, "La fecha de fin de reposo")?;
                Ok::<_, ClinicalDocumentError>(parsed.format("%Y-%m-%d").to_string())
            })
            .transpose()?;
        Ok(Self {
            appointment_id,
            encounter_id,
            scope: self.scope,
            start_date,
            end_date,
            include_diagnosis: self.include_diagnosis,
            diagnosis_text,
            recommendations,
        })
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MedicalCertificateDetail {
    pub purpose: String,
    pub certificate_body: String,
    #[serde(default)]
    pub recipient: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CreateMedicalCertificateDraftInput {
    pub patient_id: String,
    #[serde(default)]
    pub appointment_id: Option<String>,
    #[serde(default)]
    pub encounter_id: Option<String>,
    pub purpose: String,
    pub certificate_body: String,
    #[serde(default)]
    pub recipient: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UpdateMedicalCertificateDraftInput {
    #[serde(default, deserialize_with = "double_option", skip_serializing_if = "Option::is_none")]
    pub appointment_id: Option<Option<String>>,
    #[serde(default, deserialize_with = "double_option", skip_serializing_if = "Option::is_none")]
    pub encounter_id: Option<Option<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub purpose: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub certificate_body: Option<String>,
    #[serde(default, deserialize_with = "double_option", skip_serializing_if = "Option::is_none")]
    pub recipient: Option<Option<String>>,
}

fn require_nonblank_str(value: &str, max_len: usize, label: &str) -> Result<String> {
    let trimmed = value.trim();
    if trimmed.is_empty() || trimmed.chars().count() > max_len {
        return Err(ClinicalDocumentError::validation(format!(
            "{label} es obligatorio (máximo {max_len} caracteres)"
        )));
    }
    Ok(trimmed.to_owned())
}

impl CreateMedicalCertificateDraftInput {
    pub fn validate(&self) -> Result<Self> {
        Ok(Self {
            patient_id: validate_uuid_v7(&self.patient_id, "El paciente")?,
            appointment_id: validate_optional_uuid_v7(&self.appointment_id, "La cita")?,
            encounter_id: validate_optional_uuid_v7(&self.encounter_id, "El encuentro")?,
            purpose: require_nonblank_str(&self.purpose, 300, "El propósito de la constancia")?,
            certificate_body: require_nonblank_str(
                &self.certificate_body,
                4000,
                "El cuerpo de la constancia",
            )?,
            recipient: nonblank_optional(&self.recipient, 200, "El destinatario")?,
        })
    }
}

impl UpdateMedicalCertificateDraftInput {
    pub fn validate(&self) -> Result<Self> {
        if self.appointment_id.is_none()
            && self.encounter_id.is_none()
            && self.purpose.is_none()
            && self.certificate_body.is_none()
            && self.recipient.is_none()
        {
            return Err(ClinicalDocumentError::validation(
                "La actualización de la constancia requiere al menos un campo",
            ));
        }
        Ok(Self {
            appointment_id: validate_double_uuid_v7(&self.appointment_id, "La cita")?,
            encounter_id: validate_double_uuid_v7(&self.encounter_id, "El encuentro")?,
            purpose: self
                .purpose
                .as_deref()
                .map(|s| require_nonblank_str(s, 300, "El propósito de la constancia"))
                .transpose()?,
            certificate_body: self
                .certificate_body
                .as_deref()
                .map(|s| require_nonblank_str(s, 4000, "El cuerpo de la constancia"))
                .transpose()?,
            recipient: match &self.recipient {
                None => None,
                Some(inner) => Some(nonblank_optional(inner, 200, "El destinatario")?),
            },
        })
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ReferralPriority {
    #[default]
    Routine,
    Priority,
    Urgent,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpecialistReferralDetail {
    pub target_specialty: String,
    #[serde(default)]
    pub target_professional_name: Option<String>,
    pub priority: ReferralPriority,
    pub referral_reason: String,
    #[serde(default)]
    pub clinical_summary: Option<String>,
    #[serde(default)]
    pub studies_summary: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CreateSpecialistReferralDraftInput {
    pub patient_id: String,
    #[serde(default)]
    pub appointment_id: Option<String>,
    #[serde(default)]
    pub encounter_id: Option<String>,
    pub target_specialty: String,
    #[serde(default)]
    pub target_professional_name: Option<String>,
    #[serde(default)]
    pub priority: ReferralPriority,
    pub referral_reason: String,
    #[serde(default)]
    pub clinical_summary: Option<String>,
    #[serde(default)]
    pub studies_summary: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UpdateSpecialistReferralDraftInput {
    #[serde(default, deserialize_with = "double_option", skip_serializing_if = "Option::is_none")]
    pub appointment_id: Option<Option<String>>,
    #[serde(default, deserialize_with = "double_option", skip_serializing_if = "Option::is_none")]
    pub encounter_id: Option<Option<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub target_specialty: Option<String>,
    #[serde(default, deserialize_with = "double_option", skip_serializing_if = "Option::is_none")]
    pub target_professional_name: Option<Option<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub priority: Option<ReferralPriority>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub referral_reason: Option<String>,
    #[serde(default, deserialize_with = "double_option", skip_serializing_if = "Option::is_none")]
    pub clinical_summary: Option<Option<String>>,
    #[serde(default, deserialize_with = "double_option", skip_serializing_if = "Option::is_none")]
    pub studies_summary: Option<Option<String>>,
}

impl CreateSpecialistReferralDraftInput {
    pub fn validate(&self) -> Result<Self> {
        Ok(Self {
            patient_id: validate_uuid_v7(&self.patient_id, "El paciente")?,
            appointment_id: validate_optional_uuid_v7(&self.appointment_id, "La cita")?,
            encounter_id: validate_optional_uuid_v7(&self.encounter_id, "El encuentro")?,
            target_specialty: require_nonblank_str(
                &self.target_specialty,
                160,
                "La especialidad destino",
            )?,
            target_professional_name: nonblank_optional(
                &self.target_professional_name,
                200,
                "El profesional destino",
            )?,
            priority: self.priority,
            referral_reason: require_nonblank_str(
                &self.referral_reason,
                1000,
                "El motivo de referencia",
            )?,
            clinical_summary: nonblank_optional(
                &self.clinical_summary,
                4000,
                "El resumen clínico",
            )?,
            studies_summary: nonblank_optional(
                &self.studies_summary,
                2000,
                "El resumen de estudios",
            )?,
        })
    }
}

impl UpdateSpecialistReferralDraftInput {
    pub fn validate(&self) -> Result<Self> {
        if self.appointment_id.is_none()
            && self.encounter_id.is_none()
            && self.target_specialty.is_none()
            && self.target_professional_name.is_none()
            && self.priority.is_none()
            && self.referral_reason.is_none()
            && self.clinical_summary.is_none()
            && self.studies_summary.is_none()
        {
            return Err(ClinicalDocumentError::validation(
                "La actualización de la referencia requiere al menos un campo",
            ));
        }
        Ok(Self {
            appointment_id: validate_double_uuid_v7(&self.appointment_id, "La cita")?,
            encounter_id: validate_double_uuid_v7(&self.encounter_id, "El encuentro")?,
            target_specialty: self
                .target_specialty
                .as_deref()
                .map(|s| require_nonblank_str(s, 160, "La especialidad destino"))
                .transpose()?,
            target_professional_name: match &self.target_professional_name {
                None => None,
                Some(inner) => Some(nonblank_optional(inner, 200, "El profesional destino")?),
            },
            priority: self.priority,
            referral_reason: self
                .referral_reason
                .as_deref()
                .map(|s| require_nonblank_str(s, 1000, "El motivo de referencia"))
                .transpose()?,
            clinical_summary: match &self.clinical_summary {
                None => None,
                Some(inner) => Some(nonblank_optional(inner, 4000, "El resumen clínico")?),
            },
            studies_summary: match &self.studies_summary {
                None => None,
                Some(inner) => Some(nonblank_optional(inner, 2000, "El resumen de estudios")?),
            },
        })
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DischargeBundleItem {
    pub document_id: String,
    pub copy_kind: CopyKind,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CreateAndEmitClinicalDocumentInput {
    pub document_type: DocumentType,
    pub draft: serde_json::Value,
    #[serde(default)]
    pub selected_patient_identifier_id: Option<String>,
}

impl CreateAndEmitClinicalDocumentInput {
    pub fn validate(&self) -> Result<Self> {
        let selected_patient_identifier_id = validate_optional_uuid_v7(
            &self.selected_patient_identifier_id,
            "El identificador del paciente",
        )?;
        let validated_draft = match self.document_type {
            DocumentType::Prescription => {
                let parsed: CreatePrescriptionDraftInput =
                    serde_json::from_value(self.draft.clone()).map_err(|err| {
                        ClinicalDocumentError::validation(format!(
                            "borrador de récipe inválido: {err}"
                        ))
                    })?;
                serde_json::to_value(parsed.validate()?)
            }
            DocumentType::DiagnosticOrder => {
                let parsed: CreateDiagnosticOrderDraftInput =
                    serde_json::from_value(self.draft.clone()).map_err(|err| {
                        ClinicalDocumentError::validation(format!(
                            "borrador de orden diagnóstica inválido: {err}"
                        ))
                    })?;
                serde_json::to_value(parsed.validate()?)
            }
            DocumentType::InformedConsent => {
                let parsed: CreateInformedConsentDraftInput =
                    serde_json::from_value(self.draft.clone()).map_err(|err| {
                        ClinicalDocumentError::validation(format!(
                            "borrador de consentimiento informado inválido: {err}"
                        ))
                    })?;
                serde_json::to_value(parsed.validate()?)
            }
            DocumentType::ParentGuidance => {
                let parsed: CreateParentGuidanceDraftInput =
                    serde_json::from_value(self.draft.clone()).map_err(|err| {
                        ClinicalDocumentError::validation(format!(
                            "borrador de guía para padres inválido: {err}"
                        ))
                    })?;
                serde_json::to_value(parsed.validate()?)
            }
            DocumentType::VaccinationCertificate => {
                let parsed: CreateVaccinationCertificateDraftInput =
                    serde_json::from_value(self.draft.clone()).map_err(|err| {
                        ClinicalDocumentError::validation(format!(
                            "borrador de certificado de vacunación inválido: {err}"
                        ))
                    })?;
                serde_json::to_value(parsed.validate()?)
            }
            DocumentType::MedicalLeave => {
                let parsed: CreateMedicalLeaveDraftInput =
                    serde_json::from_value(self.draft.clone()).map_err(|err| {
                        ClinicalDocumentError::validation(format!(
                            "borrador de reposo médico inválido: {err}"
                        ))
                    })?;
                let (validated, _rest_days) = parsed.validate()?;
                serde_json::to_value(validated)
            }
            DocumentType::MedicalCertificate => {
                let parsed: CreateMedicalCertificateDraftInput =
                    serde_json::from_value(self.draft.clone()).map_err(|err| {
                        ClinicalDocumentError::validation(format!(
                            "borrador de constancia médica inválido: {err}"
                        ))
                    })?;
                serde_json::to_value(parsed.validate()?)
            }
            DocumentType::SpecialistReferral => {
                let parsed: CreateSpecialistReferralDraftInput =
                    serde_json::from_value(self.draft.clone()).map_err(|err| {
                        ClinicalDocumentError::validation(format!(
                            "borrador de referencia a especialista inválido: {err}"
                        ))
                    })?;
                serde_json::to_value(parsed.validate()?)
            }
        }
        .map_err(|err| ClinicalDocumentError::internal(err.to_string()))?;

        Ok(Self {
            document_type: self.document_type,
            draft: validated_draft,
            selected_patient_identifier_id,
        })
    }
}

#[cfg(test)]
mod pediatrics_2d_tests {
    use super::*;
    use crate::components::sync::remote::{RemoteProjector, SyncChange};
    use crate::shared_kernel::id::OperationContext;
    use serde_json::json;

    #[test]
    fn pediatric_prescription_items_and_deliverables_validate_and_isolate_vademecum() {
        let valid_item = PrescriptionItemInput {
            medication_name: "Amoxicilina".into(),
            dosage_instructions: "Administrar 6 ml cada 8 h por 7 días".into(),
            strength: Some("250 mg / 5 ml".into()),
            dosage_form: Some("Suspensión oral".into()),
            route: Some("Oral".into()),
            frequency: Some("Cada 8 horas".into()),
            duration: Some("7 días".into()),
            quantity: Some("2 frascos".into()),
            item_notes: None,
            weight_kg_basis: Some("16.0".into()),
            mg_per_kg_basis: Some("50".into()),
            dose_basis_mode: DoseBasisMode::PerDay,
            schedule_kind: PrescriptionScheduleKind::Fixed,
            condition_text: None,
            bottles_count: Some(2),
        };
        assert!(valid_item.validate().is_ok());

        let conditional_ok = PrescriptionItemInput {
            schedule_kind: PrescriptionScheduleKind::Conditional,
            condition_text: Some("Si fiebre >= 38.5 °C".into()),
            ..valid_item.clone()
        };
        assert!(conditional_ok.validate().is_ok());

        let conditional_missing = PrescriptionItemInput {
            schedule_kind: PrescriptionScheduleKind::Conditional,
            condition_text: None,
            ..valid_item.clone()
        };
        assert!(conditional_missing.validate().is_err());

        let bad_weight = PrescriptionItemInput {
            weight_kg_basis: Some("350".into()),
            ..valid_item.clone()
        };
        assert!(bad_weight.validate().is_err());

        let bad_bottles = PrescriptionItemInput {
            bottles_count: Some(0),
            ..valid_item
        };
        assert!(bad_bottles.validate().is_err());

        // Zero vademecum coupling inside clinical_documents
        let drafts_src = include_str!("application/drafts.rs").to_ascii_lowercase();
        let dom_src = include_str!("domain.rs")
            .split("#[cfg(test)]")
            .next()
            .unwrap_or("")
            .to_ascii_lowercase();
        assert!(!drafts_src.contains("vademecum"));
        assert!(!dom_src.contains("vademecum"));
    }

    #[test]
    fn parent_guidance_document_projects_into_sqlite_view() {
        let mut conn = crate::platform::sqlite::open(std::path::Path::new(":memory:")).unwrap();
        let scope: OperationContext = serde_json::from_value(json!({
            "accountId": "019a1234-0000-7000-8000-000000000001",
            "userId": "019a1234-0000-7000-8000-000000000002",
            "deviceId": "019a1234-0000-7000-8000-000000000003",
            "permissionEpoch": 1
        }))
        .unwrap();
        let doc_id = "019a1234-0000-7000-8000-000000000088";
        let patient_id = "019a1234-0000-7000-8000-000000000011";
        let state_val: serde_json::Value = serde_json::from_str(&format!(
            r#"{{
                "id": "{doc_id}",
                "accountId": "{}",
                "patientId": "{patient_id}",
                "documentType": "parent_guidance",
                "status": "issued",
                "appointmentId": null,
                "encounterId": null,
                "professionalId": "019a1234-0000-7000-8000-000000000008",
                "draftAuthorUserId": "{}",
                "issuedByUserId": "{}",
                "documentNumber": "GUI-2026-000001",
                "issuedAt": "2026-12-13T12:00:00Z",
                "issuedDate": "2026-12-13",
                "issuedTimeZone": "America/Caracas",
                "generalInstructions": "Mantener hidratación oral.",
                "safetyNettingNotes": "Acudir a urgencias si dificultad respiratoria o decaimiento marcado.",
                "anticipatoryGuidanceNotes": "Control de signos en 48 h.",
                "clinicalReason": null,
                "headerSnapshot": null,
                "professionalSnapshot": null,
                "patientSnapshot": null,
                "templateVersion": "1.0",
                "supersedesDocumentId": null,
                "supersededByDocumentId": null,
                "voidedAt": null,
                "voidReason": null,
                "prescriptionItems": [],
                "diagnosticOrderItems": [],
                "artifacts": [{{
                    "id": "019a1234-0000-7000-8000-000000000089",
                    "copyKind": "parent_guidance",
                    "templateVersion": "1.0",
                    "status": "ready",
                    "contentType": "application/pdf",
                    "byteSize": 1024,
                    "lastErrorCode": null
                }}],
                "createdAt": "2026-12-13T12:00:00Z",
                "updatedAt": "2026-12-13T12:00:00Z",
                "version": 1
            }}"#,
            scope.account_id.as_str(),
            scope.user_id.as_str(),
            scope.user_id.as_str(),
        ))
        .unwrap();
        let change: SyncChange = serde_json::from_value(json!({
            "entityType": "clinical_document",
            "entityKey": doc_id,
            "entityVersion": 1,
            "changeKind": "upsert",
            "state": state_val
        }))
        .unwrap();
        let translated = change.translate(&scope).unwrap();
        let tx = conn.transaction().unwrap();
        super::super::adapters::projector::ClinicalDocumentProjector
            .project(&tx, &scope, &translated)
            .unwrap();
        tx.commit().unwrap();

        let count: i64 = conn
            .query_row(
                "SELECT count(*) FROM clinical_document_accepted WHERE document_id = ?1 AND document_type = 'parent_guidance'",
                rusqlite::params![doc_id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(count, 1);

        // Null scheduleKind deserializes cleanly to Fixed on both input and response models.
        let parsed_item: PrescriptionItemResponse = serde_json::from_value(json!({
            "id": "019a1234-0000-7000-8000-000000000090",
            "position": 0,
            "medicationName": "Paracetamol",
            "strength": "120 mg/5 ml",
            "dosageForm": "Jarabe",
            "dosageInstructions": "5 ml cada 8 h",
            "route": "oral",
            "frequency": "c/8h",
            "duration": "3 días",
            "quantity": "1 frasco",
            "itemNotes": null,
            "weightKgBasis": null,
            "mgPerKgBasis": null,
            "scheduleKind": null,
            "conditionText": null,
            "bottlesCount": 1
        }))
        .unwrap();
        assert_eq!(parsed_item.schedule_kind, PrescriptionScheduleKind::Fixed);
    }
}
