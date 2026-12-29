// Transport models for the fixed api-v1.3 copy, not business entities.
// The entityType tag selects the state model. Keep nullable fields required.
// https://serde.rs/enum-representations.html#adjacently-tagged
use super::api::required_nullable;
use crate::shared_kernel::{NightingaleError, id::canonical_uuid_v7};
use serde::{Deserialize, Serialize};

mod clinical;
pub use clinical::*;

mod stage_three;
pub use stage_three::*;

mod inventory;
pub use inventory::*;

/// UUIDv7 for a transport reference, without adding business IDs to the kernel.
#[derive(Clone, Serialize, Deserialize)]
#[serde(try_from = "String", into = "String")]
pub struct ProjectionId(String);

impl TryFrom<String> for ProjectionId {
    type Error = NightingaleError;

    fn try_from(value: String) -> Result<Self, Self::Error> {
        canonical_uuid_v7(&value)?;

        Ok(Self(value))
    }
}

impl From<ProjectionId> for String {
    fn from(value: ProjectionId) -> Self {
        value.0
    }
}

#[derive(Clone, Serialize, Deserialize)]
pub enum AccountResponseStatus {
    #[serde(rename = "active")]
    Active,
    #[serde(rename = "inactive")]
    Inactive,
}

fn default_true() -> bool {
    true
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountResponse {
    #[serde(deserialize_with = "required_nullable")]
    pub created_at: Option<String>,
    pub display_name: String,
    pub id: ProjectionId,
    pub kind: String,
    pub location_address: String,
    pub location_city: String,
    pub location_country: String,
    pub location_name: String,
    pub location_state: String,
    pub no_show_grace_minutes: i64,
    #[serde(default)]
    pub enabled_specialty_modules: Vec<String>,
    #[serde(default = "default_true")]
    pub reminders_enabled: bool,
    #[serde(default = "default_true")]
    pub reminder_include_appointment_link: bool,
    pub owner_user_id: ProjectionId,
    pub status: AccountResponseStatus,
    pub time_zone: String,
    #[serde(deserialize_with = "required_nullable")]
    pub updated_at: Option<String>,
    pub version: i64,
}

#[derive(Clone, Serialize, Deserialize)]
pub enum AccountDeviceResponseStatus {
    #[serde(rename = "active")]
    Active,
    #[serde(rename = "revoked")]
    Revoked,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountDeviceResponse {
    pub client_version: String,
    pub device_id: ProjectionId,
    pub display_name: String,
    #[serde(deserialize_with = "required_nullable")]
    pub last_seen_at: Option<String>,
    pub local_schema_version: i64,
    pub status: AccountDeviceResponseStatus,
    pub version: i64,
}

#[derive(Clone, Serialize, Deserialize)]
pub enum MemberResponseRole {
    #[serde(rename = "owner")]
    Owner,
    #[serde(rename = "assistant")]
    Assistant,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MemberResponse {
    #[serde(deserialize_with = "required_nullable")]
    pub created_at: Option<String>,
    pub display_name: String,
    pub role: MemberResponseRole,
    pub status: AccountResponseStatus,
    #[serde(deserialize_with = "required_nullable")]
    pub updated_at: Option<String>,
    pub user_id: ProjectionId,
    pub version: i64,
}

#[derive(Clone, Serialize, Deserialize)]
pub enum InvitationResponseStatus {
    #[serde(rename = "pending")]
    Pending,
    #[serde(rename = "accepted")]
    Accepted,
    #[serde(rename = "revoked")]
    Revoked,
    #[serde(rename = "expired")]
    Expired,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InvitationResponse {
    #[serde(deserialize_with = "required_nullable")]
    pub accepted_at: Option<String>,
    pub account_id: ProjectionId,
    #[serde(deserialize_with = "required_nullable")]
    pub created_at: Option<String>,
    pub created_by_user_id: ProjectionId,
    pub expires_at: String,
    pub id: ProjectionId,
    #[serde(default)]
    pub invitee_user_id: Option<ProjectionId>,
    #[serde(default)]
    pub has_redeem_code: bool,
    pub status: InvitationResponseStatus,
    #[serde(deserialize_with = "required_nullable")]
    pub updated_at: Option<String>,
    pub version: i64,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfessionalResponse {
    #[serde(deserialize_with = "required_nullable")]
    pub created_at: Option<String>,
    pub id: ProjectionId,
    pub public_name: String,
    #[serde(default)]
    pub license_mpps: Option<String>,
    #[serde(default)]
    pub medical_board_number: Option<String>,
    #[serde(default)]
    pub specialty_title: Option<String>,
    #[serde(default)]
    pub professional_subtitle: Option<String>,
    pub status: AccountResponseStatus,
    #[serde(deserialize_with = "required_nullable")]
    pub updated_at: Option<String>,
    pub user_id: ProjectionId,
    pub version: i64,
}

#[derive(Clone, Serialize, Deserialize)]
pub enum PatientProfileResponseCompletionStatus {
    #[serde(rename = "draft")]
    Draft,
    #[serde(rename = "complete")]
    Complete,
}

#[derive(Clone, Serialize, Deserialize)]
pub enum PatientProfileResponseIdentificationBasis {
    #[serde(rename = "own_document")]
    OwnDocument,
    #[serde(rename = "minor_without_document")]
    MinorWithoutDocument,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PatientProfileResponse {
    pub account_id: ProjectionId,
    #[serde(deserialize_with = "required_nullable")]
    pub birth_date: Option<String>,
    pub completion_status: PatientProfileResponseCompletionStatus,
    #[serde(deserialize_with = "required_nullable")]
    pub created_at: Option<String>,
    #[serde(deserialize_with = "required_nullable")]
    pub full_name: Option<String>,
    #[serde(default)]
    pub home_address: Option<String>,
    #[serde(deserialize_with = "required_nullable")]
    pub identification_basis: Option<PatientProfileResponseIdentificationBasis>,
    #[serde(default)]
    pub medical_record_number: Option<String>,
    pub patient_id: ProjectionId,
    #[serde(deserialize_with = "required_nullable")]
    pub phone: Option<String>,
    #[serde(deserialize_with = "required_nullable")]
    pub phone_code: Option<String>,
    pub status: AccountResponseStatus,
    #[serde(deserialize_with = "required_nullable")]
    pub updated_at: Option<String>,
    pub version: i64,
}

#[derive(Clone, Serialize, Deserialize)]
pub enum PatientIdentifierResponseDocumentType {
    #[serde(rename = "national_id")]
    NationalId,
    #[serde(rename = "passport")]
    Passport,
    #[serde(rename = "school_id")]
    SchoolId,
    #[serde(rename = "birth_certificate")]
    BirthCertificate,
}

#[derive(Clone, Serialize, Deserialize)]
pub enum ContactDocumentType {
    #[serde(rename = "national_id")]
    NationalId,
    #[serde(rename = "passport")]
    Passport,
}

#[derive(Clone, Serialize, Deserialize)]
pub enum PatientIdentifierResponseVerificationStatus {
    #[serde(rename = "declared")]
    Declared,
    #[serde(rename = "verified")]
    Verified,
    #[serde(rename = "invalidated")]
    Invalidated,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PatientIdentifierResponse {
    #[serde(deserialize_with = "required_nullable")]
    pub created_at: Option<String>,
    pub document_number: String,
    pub document_type: PatientIdentifierResponseDocumentType,
    pub id: ProjectionId,
    pub issuing_country: String,
    pub patient_id: ProjectionId,
    #[serde(deserialize_with = "required_nullable")]
    pub updated_at: Option<String>,
    pub verification_status: PatientIdentifierResponseVerificationStatus,
    pub version: i64,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ContactResponse {
    pub account_id: ProjectionId,
    #[serde(deserialize_with = "required_nullable")]
    pub created_at: Option<String>,
    #[serde(deserialize_with = "required_nullable")]
    pub document_number: Option<String>,
    #[serde(deserialize_with = "required_nullable")]
    pub document_type: Option<ContactDocumentType>,
    pub full_name: String,
    pub id: ProjectionId,
    #[serde(deserialize_with = "required_nullable")]
    pub issuing_country: Option<String>,
    #[serde(deserialize_with = "required_nullable")]
    pub phone: Option<String>,
    #[serde(deserialize_with = "required_nullable")]
    pub phone_code: Option<String>,
    pub status: AccountResponseStatus,
    #[serde(deserialize_with = "required_nullable")]
    pub updated_at: Option<String>,
    pub version: i64,
}

#[derive(Clone, Serialize, Deserialize)]
pub enum RelationshipResponseRelationshipKind {
    #[serde(rename = "mother")]
    Mother,
    #[serde(rename = "father")]
    Father,
    #[serde(rename = "guardian")]
    Guardian,
    #[serde(rename = "other")]
    Other,
}

#[derive(Clone, Serialize, Deserialize)]
pub enum RelationshipResponseRepresentationStatus {
    #[serde(rename = "unverified")]
    Unverified,
    #[serde(rename = "verified")]
    Verified,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RelationshipResponse {
    pub account_id: ProjectionId,
    pub contact_person_id: ProjectionId,
    #[serde(deserialize_with = "required_nullable")]
    pub created_at: Option<String>,
    pub is_responsible_contact: bool,
    pub patient_id: ProjectionId,
    pub relationship_kind: RelationshipResponseRelationshipKind,
    pub representation_status: RelationshipResponseRepresentationStatus,
    pub status: AccountResponseStatus,
    #[serde(deserialize_with = "required_nullable")]
    pub updated_at: Option<String>,
    pub valid_from: String,
    #[serde(deserialize_with = "required_nullable")]
    pub valid_until: Option<String>,
    #[serde(deserialize_with = "required_nullable")]
    pub verified_at: Option<String>,
    #[serde(deserialize_with = "required_nullable")]
    pub verified_by_user_id: Option<ProjectionId>,
    pub version: i64,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServiceResponse {
    #[serde(deserialize_with = "required_nullable")]
    pub created_at: Option<String>,
    pub default_duration_minutes: i64,
    pub id: ProjectionId,
    pub name: String,
    pub professional_id: ProjectionId,
    pub status: AccountResponseStatus,
    #[serde(deserialize_with = "required_nullable")]
    pub updated_at: Option<String>,
    pub version: i64,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServicePriceResponse {
    pub amount: String,
    #[serde(deserialize_with = "required_nullable")]
    pub created_at: Option<String>,
    pub currency: String,
    pub professional_id: ProjectionId,
    pub service_id: ProjectionId,
    #[serde(deserialize_with = "required_nullable")]
    pub updated_at: Option<String>,
    pub version: i64,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServiceOfferResponse {
    pub account_id: ProjectionId,
    #[serde(deserialize_with = "required_nullable")]
    pub created_at: Option<String>,
    pub default_duration_minutes: i64,
    #[serde(deserialize_with = "required_nullable")]
    pub duration_minutes_override: Option<i64>,
    pub effective_duration_minutes: i64,
    pub name: String,
    pub professional_id: ProjectionId,
    pub service_id: ProjectionId,
    pub service_status: AccountResponseStatus,
    pub service_version: i64,
    pub status: AccountResponseStatus,
    #[serde(deserialize_with = "required_nullable")]
    pub updated_at: Option<String>,
    pub version: i64,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScheduleRuleResponse {
    pub account_id: ProjectionId,
    #[serde(deserialize_with = "required_nullable")]
    pub created_at: Option<String>,
    pub id: ProjectionId,
    pub iso_weekday: i64,
    pub local_end_minute: i64,
    pub local_start_minute: i64,
    pub professional_id: ProjectionId,
    pub status: AccountResponseStatus,
    #[serde(deserialize_with = "required_nullable")]
    pub updated_at: Option<String>,
    pub valid_from: String,
    #[serde(deserialize_with = "required_nullable")]
    pub valid_until: Option<String>,
    pub version: i64,
}

#[derive(Clone, Serialize, Deserialize)]
pub enum ScheduleExceptionResponseKind {
    #[serde(rename = "closed")]
    Closed,
    #[serde(rename = "replacement")]
    Replacement,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScheduleExceptionResponse {
    pub account_id: ProjectionId,
    #[serde(deserialize_with = "required_nullable")]
    pub created_at: Option<String>,
    pub id: ProjectionId,
    pub kind: ScheduleExceptionResponseKind,
    pub local_date: String,
    #[serde(deserialize_with = "required_nullable")]
    pub local_end_minute: Option<i64>,
    #[serde(deserialize_with = "required_nullable")]
    pub local_start_minute: Option<i64>,
    pub professional_id: ProjectionId,
    pub status: AccountResponseStatus,
    #[serde(deserialize_with = "required_nullable")]
    pub updated_at: Option<String>,
    pub version: i64,
}

#[derive(Clone, Serialize, Deserialize)]
pub enum ScheduleBlockResponseReasonCode {
    #[serde(rename = "vacation")]
    Vacation,
    #[serde(rename = "administrative")]
    Administrative,
    #[serde(rename = "unavailable")]
    Unavailable,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScheduleBlockResponse {
    #[serde(deserialize_with = "required_nullable")]
    pub account_id: Option<ProjectionId>,
    #[serde(deserialize_with = "required_nullable")]
    pub created_at: Option<String>,
    pub ends_at: String,
    pub id: ProjectionId,
    pub professional_id: ProjectionId,
    #[serde(deserialize_with = "required_nullable")]
    pub reason_code: Option<ScheduleBlockResponseReasonCode>,
    pub starts_at: String,
    pub status: AccountResponseStatus,
    #[serde(deserialize_with = "required_nullable")]
    pub updated_at: Option<String>,
    pub version: i64,
}

#[derive(Clone, Serialize, Deserialize)]
pub enum AppointmentResponseStatus {
    #[serde(rename = "scheduled")]
    Scheduled,
    #[serde(rename = "confirmed")]
    Confirmed,
    #[serde(rename = "cancelled")]
    Cancelled,
    #[serde(rename = "completed")]
    Completed,
    #[serde(rename = "no_show")]
    NoShow,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
pub enum AppointmentArrivalStatus {
    #[default]
    #[serde(rename = "not_arrived")]
    NotArrived,
    #[serde(rename = "waiting")]
    Waiting,
    #[serde(rename = "in_consultation")]
    InConsultation,
    #[serde(rename = "checked_out")]
    CheckedOut,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AppointmentResponse {
    pub account_id: ProjectionId,
    #[serde(deserialize_with = "required_nullable")]
    pub confirmed_at: Option<String>,
    #[serde(deserialize_with = "required_nullable")]
    pub created_at: Option<String>,
    pub ends_at: String,
    pub id: ProjectionId,
    pub location_address_snapshot: String,
    pub location_city_snapshot: String,
    pub location_country_snapshot: String,
    pub location_name_snapshot: String,
    pub location_state_snapshot: String,
    pub offered_duration_minutes_snapshot: i64,
    pub patient_id: ProjectionId,
    pub professional_id: ProjectionId,
    pub professional_name_snapshot: String,
    #[serde(deserialize_with = "required_nullable")]
    pub responsible_contact_id: Option<ProjectionId>,
    pub service_id: ProjectionId,
    pub service_name_snapshot: String,
    pub starts_at: String,
    pub status: AppointmentResponseStatus,
    pub time_zone_snapshot: String,
    #[serde(default)]
    pub arrival_status: AppointmentArrivalStatus,
    #[serde(default)]
    pub arrived_at: Option<String>,
    #[serde(default)]
    pub consultation_started_at: Option<String>,
    #[serde(default)]
    pub checked_out_at: Option<String>,
    #[serde(deserialize_with = "required_nullable")]
    pub updated_at: Option<String>,
    pub version: i64,
}

#[derive(Clone, Serialize, Deserialize)]
pub enum AppointmentHistoryResponseAction {
    #[serde(rename = "created")]
    Created,
    #[serde(rename = "confirmed")]
    Confirmed,
    #[serde(rename = "rescheduled")]
    Rescheduled,
    #[serde(rename = "cancelled")]
    Cancelled,
    #[serde(rename = "completed")]
    Completed,
    #[serde(rename = "no_show")]
    NoShow,
    #[serde(rename = "checked_in")]
    CheckedIn,
    #[serde(rename = "consultation_started")]
    ConsultationStarted,
    #[serde(rename = "checked_out")]
    CheckedOut,
}

#[derive(Clone, Serialize, Deserialize)]
pub enum AppointmentHistoryResponseActorKind {
    #[serde(rename = "staff")]
    Staff,
    #[serde(rename = "patient")]
    Patient,
    #[serde(rename = "contact")]
    Contact,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AppointmentHistoryResponse {
    pub account_id: ProjectionId,
    pub action: AppointmentHistoryResponseAction,
    #[serde(deserialize_with = "required_nullable")]
    pub actor_contact_person_id: Option<ProjectionId>,
    pub actor_kind: AppointmentHistoryResponseActorKind,
    #[serde(deserialize_with = "required_nullable")]
    pub actor_user_id: Option<ProjectionId>,
    pub appointment_id: ProjectionId,
    #[serde(deserialize_with = "required_nullable")]
    pub change_reason: Option<String>,
    pub changed_at: String,
    #[serde(deserialize_with = "required_nullable")]
    pub confirmed_at: Option<String>,
    pub ends_at: String,
    pub location_address_snapshot: String,
    pub location_city_snapshot: String,
    pub location_country_snapshot: String,
    pub location_name_snapshot: String,
    pub location_state_snapshot: String,
    pub offered_duration_minutes_snapshot: i64,
    pub professional_name_snapshot: String,
    #[serde(deserialize_with = "required_nullable")]
    pub responsible_contact_id: Option<ProjectionId>,
    pub service_name_snapshot: String,
    pub starts_at: String,
    pub status: AppointmentResponseStatus,
    pub time_zone_snapshot: String,
    #[serde(default)]
    pub arrival_status: AppointmentArrivalStatus,
    #[serde(default)]
    pub arrived_at: Option<String>,
    #[serde(default)]
    pub consultation_started_at: Option<String>,
    #[serde(default)]
    pub checked_out_at: Option<String>,
    pub version: i64,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AppointmentHistoryProjection {
    pub account_id: ProjectionId,
    pub appointment_id: ProjectionId,
    pub ends_at: String,
    pub items: Vec<AppointmentHistoryResponse>,
    pub starts_at: String,
    pub version: i64,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppointmentBookingReasonResponse {
    pub account_id: ProjectionId,
    pub appointment_id: ProjectionId,
    #[serde(deserialize_with = "required_nullable")]
    pub booking_reason: Option<String>,
    pub version: i64,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RemoteDocumentType {
    Prescription,
    DiagnosticOrder,
    ParentGuidance,
    InformedConsent,
    VaccinationCertificate,
    MedicalLeave,
    MedicalCertificate,
    SpecialistReferral,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RemoteDocumentStatus {
    Draft,
    Issued,
    Superseded,
    Voided,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RemoteCopyKind {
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

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RemoteArtifactStatus {
    Pending,
    Ready,
    Failed,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RemoteAccountHeaderSnapshot {
    pub account_id: ProjectionId,
    pub display_name: String,
    pub location_name: String,
    pub location_address: String,
    pub location_city: String,
    pub location_state: String,
    pub location_country: String,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RemoteProfessionalSnapshot {
    pub professional_id: ProjectionId,
    pub user_id: ProjectionId,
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

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RemotePatientSnapshot {
    pub patient_id: ProjectionId,
    pub full_name: String,
    #[serde(default)]
    pub birth_date: Option<String>,
    #[serde(default)]
    pub sex_at_birth: Option<String>,
    #[serde(default)]
    pub document_label: Option<String>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RemotePrescriptionItemResponse {
    pub id: ProjectionId,
    pub position: i64,
    pub medication_name: String,
    #[serde(default)]
    pub strength: Option<String>,
    #[serde(default)]
    pub dosage_form: Option<String>,
    pub dosage_instructions: String,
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
    #[serde(default)]
    pub weight_kg_basis: Option<String>,
    #[serde(default)]
    pub mg_per_kg_basis: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub dose_basis_mode: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub schedule_kind: Option<String>,
    #[serde(default)]
    pub condition_text: Option<String>,
    #[serde(default)]
    pub bottles_count: Option<i64>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RemoteDiagnosticOrderItemResponse {
    pub id: ProjectionId,
    pub position: i64,
    pub exam_name: String,
    #[serde(default)]
    pub item_notes: Option<String>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RemoteClinicalDocumentArtifactResponse {
    pub id: ProjectionId,
    pub copy_kind: RemoteCopyKind,
    pub template_version: String,
    pub status: RemoteArtifactStatus,
    #[serde(default)]
    pub content_type: Option<String>,
    #[serde(default)]
    pub byte_size: Option<i64>,
    #[serde(default)]
    pub last_error_code: Option<String>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ClinicalDocumentResponse {
    pub id: ProjectionId,
    pub account_id: ProjectionId,
    pub patient_id: ProjectionId,
    pub document_type: RemoteDocumentType,
    pub status: RemoteDocumentStatus,
    #[serde(default)]
    pub appointment_id: Option<ProjectionId>,
    #[serde(default)]
    pub encounter_id: Option<ProjectionId>,
    #[serde(default)]
    pub professional_id: Option<ProjectionId>,
    pub draft_author_user_id: ProjectionId,
    #[serde(default)]
    pub issued_by_user_id: Option<ProjectionId>,
    #[serde(default)]
    pub document_number: Option<String>,
    #[serde(default)]
    pub issued_at: Option<String>,
    #[serde(default)]
    pub issued_date: Option<String>,
    #[serde(default)]
    pub issued_time_zone: Option<String>,
    #[serde(default)]
    pub general_instructions: Option<String>,
    #[serde(default)]
    pub safety_netting_notes: Option<String>,
    #[serde(default)]
    pub anticipatory_guidance_notes: Option<String>,
    #[serde(default)]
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
    pub schedule_profile: Option<String>,
    #[serde(default)]
    pub guardian_snapshot: Option<serde_json::Value>,
    #[serde(default)]
    pub vaccination_snapshot: Option<serde_json::Value>,
    #[serde(default)]
    pub medical_leave: Option<serde_json::Value>,
    #[serde(default)]
    pub medical_certificate: Option<serde_json::Value>,
    #[serde(default)]
    pub specialist_referral: Option<serde_json::Value>,
    #[serde(default)]
    pub header_snapshot: Option<RemoteAccountHeaderSnapshot>,
    #[serde(default)]
    pub professional_snapshot: Option<RemoteProfessionalSnapshot>,
    #[serde(default)]
    pub patient_snapshot: Option<RemotePatientSnapshot>,
    pub template_version: String,
    #[serde(default)]
    pub supersedes_document_id: Option<ProjectionId>,
    #[serde(default)]
    pub superseded_by_document_id: Option<ProjectionId>,
    #[serde(default)]
    pub voided_at: Option<String>,
    #[serde(default)]
    pub void_reason: Option<String>,
    #[serde(default)]
    pub prescription_items: Vec<RemotePrescriptionItemResponse>,
    #[serde(default)]
    pub diagnostic_order_items: Vec<RemoteDiagnosticOrderItemResponse>,
    #[serde(default)]
    pub artifacts: Vec<RemoteClinicalDocumentArtifactResponse>,
    #[serde(deserialize_with = "required_nullable")]
    pub created_at: Option<String>,
    #[serde(deserialize_with = "required_nullable")]
    pub updated_at: Option<String>,
    pub version: i64,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServiceOfferPriceResponse {
    pub account_id: ProjectionId,
    pub professional_id: ProjectionId,
    pub service_id: ProjectionId,
    pub amount: String,
    pub currency: String,
    #[serde(deserialize_with = "required_nullable")]
    pub created_at: Option<String>,
    #[serde(deserialize_with = "required_nullable")]
    pub updated_at: Option<String>,
    pub version: i64,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BillingBalanceView {
    pub paid: String,
    pub outstanding: String,
    pub state: String,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BillingChargeResponse {
    pub charge_id: ProjectionId,
    pub patient_id: ProjectionId,
    #[serde(default)]
    pub appointment_id: Option<ProjectionId>,
    #[serde(default)]
    pub encounter_id: Option<ProjectionId>,
    #[serde(default)]
    pub service_id: Option<ProjectionId>,
    pub description: String,
    pub amount: String,
    pub currency: String,
    pub price_source: String,
    pub status: String,
    pub balance: BillingBalanceView,
    #[serde(default)]
    pub issued_at: Option<String>,
    #[serde(default)]
    pub cancelled_at: Option<String>,
    pub created_at: String,
    pub version: i64,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BillingPaymentProjection {
    pub payment_id: ProjectionId,
    pub charge_id: ProjectionId,
    pub patient_id: ProjectionId,
    pub origin: String,
    pub amount: String,
    pub currency: String,
    pub status: String,
    pub paid_on: String,
    pub registered_by: ProjectionId,
    pub updated_at: String,
    pub version: i64,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(tag = "entityType", content = "state", rename_all = "snake_case")]
pub enum RemoteState {
    Account(AccountResponse),
    AccountDevice(AccountDeviceResponse),
    Membership(MemberResponse),
    Invitation(InvitationResponse),
    Professional(ProfessionalResponse),
    PatientProfile(PatientProfileResponse),
    PatientIdentifier(PatientIdentifierResponse),
    ContactPerson(ContactResponse),
    PatientContact(RelationshipResponse),
    Service(ServiceResponse),
    ServicePrice(ServicePriceResponse),
    ServiceOffer(ServiceOfferResponse),
    ScheduleRule(ScheduleRuleResponse),
    ScheduleException(ScheduleExceptionResponse),
    ScheduleBlock(ScheduleBlockResponse),
    Appointment(AppointmentResponse),
    AppointmentBookingReason(AppointmentBookingReasonResponse),
    AppointmentHistory(AppointmentHistoryProjection),
    PatientClinicalProfile(ClinicalProfileResponse),
    PatientCondition(PatientConditionResponse),
    PatientClinicalSectionReview(ClinicalSectionReviewResponse),
    PatientAllergyIntolerance(PatientAllergyIntoleranceResponse),
    ClinicalEncounter(PatientEncounterResponse),
    EncounterDiagnosis(EncounterDiagnosisResponse),
    ClinicalEncounterAddendum(ClinicalEncounterAddendumResponse),
    PatientNote(PatientNoteResponse),
    PatientMeasurement(PatientMeasurementResponse),
    PatientImmunization(PatientImmunizationResponse),
    PatientAntecedent(PatientAntecedentResponse),
    DeclaredMedication(DeclaredMedicationResponse),
    CarePlan(CarePlanResponse),
    CarePlanGoal(CarePlanGoalResponse),
    CarePlanAction(CarePlanActionResponse),
    CarePlanReview(CarePlanReviewResponse),
    DiagnosticReport(DiagnosticReportResponse),
    DiagnosticReportResult(DiagnosticReportResultResponse),
    ReportAttachment(ReportAttachmentResponse),
    SpecialtyTemplate(SpecialtyTemplateResponse),
    SpecialtyRecord(SpecialtyRecordResponse),
    DentalFinding(DentalFindingResponse),
    DentalTreatment(DentalTreatmentResponse),
    DentalPeriodontalChart(DentalPeriodontalChartResponse),
    DentalSessionNote(Box<DentalSessionNoteResponse>),
    DentalLabOrder(DentalLabOrderResponse),
    PediatricDentalPreventiveRecord(PediatricDentalPreventiveResponse),
    PediatricDevelopmentAssessment(PediatricDevelopmentAssessmentResponse),
    PediatricScreening(PediatricScreeningResponse),
    PediatricPhysicalExam(Box<PediatricPhysicalExamResponse>),
    GeneralPhysicalExam(Box<GeneralPhysicalExamResponse>),
    PediatricAdolescentAssessment(Box<PediatricAdolescentAssessmentResponse>),
    ClinicalDocument(Box<ClinicalDocumentResponse>),
    InventoryLocation(InventoryLocationResponse),
    InventorySupplier(InventorySupplierResponse),
    InventoryItem(Box<InventoryItemResponse>),
    InventoryBatch(InventoryBatchResponse),
    InventoryMovement(InventoryMovementResponse),
    InventoryRestockOrder(RestockOrderResponse),
    ServiceOfferPrice(ServiceOfferPriceResponse),
    BillingCharge(Box<BillingChargeResponse>),
    BillingPayment(BillingPaymentProjection),
}

impl RemoteState {
    pub fn version(&self) -> i64 {
        match self {
            Self::Account(state) => state.version,
            Self::AccountDevice(state) => state.version,
            Self::Membership(state) => state.version,
            Self::Invitation(state) => state.version,
            Self::Professional(state) => state.version,
            Self::PatientProfile(state) => state.version,
            Self::PatientIdentifier(state) => state.version,
            Self::ContactPerson(state) => state.version,
            Self::PatientContact(state) => state.version,
            Self::Service(state) => state.version,
            Self::ServicePrice(state) => state.version,
            Self::ServiceOffer(state) => state.version,
            Self::ScheduleRule(state) => state.version,
            Self::ScheduleException(state) => state.version,
            Self::ScheduleBlock(state) => state.version,
            Self::Appointment(state) => state.version,
            Self::AppointmentBookingReason(state) => state.version,
            Self::AppointmentHistory(state) => state.version,
            Self::PatientClinicalProfile(state) => state.version,
            Self::PatientCondition(state) => state.version,
            Self::PatientClinicalSectionReview(state) => state.version,
            Self::PatientAllergyIntolerance(state) => state.version,
            Self::ClinicalEncounter(state) => state.version,
            Self::EncounterDiagnosis(state) => state.version,
            Self::ClinicalEncounterAddendum(state) => state.version,
            Self::PatientNote(state) => state.version,
            Self::PatientMeasurement(state) => state.version,
            Self::PatientImmunization(state) => state.version,
            Self::PatientAntecedent(state) => state.version,
            Self::DeclaredMedication(state) => state.version,
            Self::CarePlan(state) => state.version,
            Self::CarePlanGoal(state) => state.version,
            Self::CarePlanAction(state) => state.version,
            Self::CarePlanReview(state) => state.version,
            Self::DiagnosticReport(state) => state.version,
            Self::DiagnosticReportResult(state) => state.version,
            Self::ReportAttachment(state) => state.version,
            Self::SpecialtyTemplate(state) => state.version,
            Self::SpecialtyRecord(state) => state.version,
            Self::DentalFinding(state) => state.version,
            Self::DentalTreatment(state) => state.version,
            Self::DentalPeriodontalChart(state) => state.version,
            Self::DentalSessionNote(state) => state.version,
            Self::DentalLabOrder(state) => state.version,
            Self::PediatricDentalPreventiveRecord(state) => state.version,
            Self::PediatricDevelopmentAssessment(state) => state.version,
            Self::PediatricScreening(state) => state.version,
            Self::PediatricPhysicalExam(state) => state.version,
            Self::GeneralPhysicalExam(state) => state.version,
            Self::PediatricAdolescentAssessment(state) => state.version,
            Self::ClinicalDocument(state) => state.version,
            Self::InventoryLocation(state) => state.version,
            Self::InventorySupplier(state) => state.version,
            Self::InventoryItem(state) => state.version,
            Self::InventoryBatch(state) => state.version,
            Self::InventoryMovement(_) => 1,
            Self::InventoryRestockOrder(state) => state.version,
            Self::ServiceOfferPrice(state) => state.version,
            Self::BillingCharge(state) => state.version,
            Self::BillingPayment(state) => state.version,
        }
    }

    pub fn key(&self) -> serde_json::Value {
        match self {
            Self::Account(state) => serde_json::json!(state.id),
            Self::AccountDevice(state) => serde_json::json!(state.device_id),
            Self::Membership(state) => serde_json::json!(state.user_id),
            Self::Invitation(state) => serde_json::json!(state.id),
            Self::Professional(state) => serde_json::json!(state.id),
            Self::PatientProfile(state) => serde_json::json!(state.patient_id),
            Self::PatientIdentifier(state) => serde_json::json!(state.id),
            Self::ContactPerson(state) => serde_json::json!(state.id),
            Self::PatientContact(state) => {
                serde_json::json!({"patientId": state.patient_id, "contactPersonId": state.contact_person_id})
            }
            Self::Service(state) => serde_json::json!(state.id),
            Self::ServicePrice(state) => serde_json::json!(state.service_id),
            Self::ServiceOffer(state) => {
                serde_json::json!({"professionalId": state.professional_id, "serviceId": state.service_id})
            }
            Self::ScheduleRule(state) => serde_json::json!(state.id),
            Self::ScheduleException(state) => serde_json::json!(state.id),
            Self::ScheduleBlock(state) => serde_json::json!(state.id),
            Self::Appointment(state) => serde_json::json!(state.id),
            Self::AppointmentBookingReason(state) => serde_json::json!(state.appointment_id),
            Self::AppointmentHistory(state) => serde_json::json!(state.appointment_id),
            Self::PatientClinicalProfile(state) => serde_json::json!(state.patient_id),
            Self::PatientCondition(state) => serde_json::json!(state.condition_id),
            Self::PatientClinicalSectionReview(state) => {
                serde_json::json!({"patientId": state.patient_id, "section": state.section})
            }
            Self::PatientAllergyIntolerance(state) => serde_json::json!(state.allergy_id),
            Self::ClinicalEncounter(state) => serde_json::json!(state.encounter_id),
            Self::EncounterDiagnosis(state) => serde_json::json!(state.diagnosis_id),
            Self::ClinicalEncounterAddendum(state) => serde_json::json!(state.addendum_id),
            Self::PatientNote(state) => serde_json::json!(state.note_id),
            Self::PatientMeasurement(state) => serde_json::json!(state.measurement_id),
            Self::PatientImmunization(state) => serde_json::json!(state.immunization_id),
            Self::PatientAntecedent(state) => serde_json::json!(state.antecedent_id),
            Self::DeclaredMedication(state) => serde_json::json!(state.medication_id),
            Self::CarePlan(state) => serde_json::json!(state.plan_id),
            Self::CarePlanGoal(state) => serde_json::json!(state.goal_id),
            Self::CarePlanAction(state) => serde_json::json!(state.action_id),
            Self::CarePlanReview(state) => serde_json::json!(state.review_id),
            Self::DiagnosticReport(state) => serde_json::json!(state.report_id),
            Self::DiagnosticReportResult(state) => serde_json::json!(state.result_id),
            Self::ReportAttachment(state) => serde_json::json!(state.attachment_id),
            Self::SpecialtyTemplate(state) => {
                serde_json::json!({"templateId": state.template_id, "version": state.version})
            }
            Self::SpecialtyRecord(state) => serde_json::json!(state.record_id),
            Self::DentalFinding(state) => serde_json::json!(state.finding_id),
            Self::DentalTreatment(state) => serde_json::json!(state.treatment_id),
            Self::DentalPeriodontalChart(state) => serde_json::json!(state.chart_id),
            Self::DentalSessionNote(state) => serde_json::json!(state.session_id),
            Self::DentalLabOrder(state) => serde_json::json!(state.order_id),
            Self::PediatricDentalPreventiveRecord(state) => serde_json::json!(state.record_id),
            Self::PediatricDevelopmentAssessment(state) => serde_json::json!(state.assessment_id),
            Self::PediatricScreening(state) => serde_json::json!(state.screening_id),
            Self::PediatricPhysicalExam(state) => serde_json::json!(state.exam_id),
            Self::GeneralPhysicalExam(state) => serde_json::json!(state.exam_id),
            Self::PediatricAdolescentAssessment(state) => serde_json::json!(state.assessment_id),
            Self::ClinicalDocument(state) => serde_json::json!(state.id),
            Self::InventoryLocation(state) => serde_json::json!(state.id),
            Self::InventorySupplier(state) => serde_json::json!(state.id),
            Self::InventoryItem(state) => serde_json::json!(state.id),
            Self::InventoryBatch(state) => serde_json::json!(state.id),
            Self::InventoryMovement(state) => serde_json::json!(state.id),
            Self::InventoryRestockOrder(state) => serde_json::json!(state.id),
            Self::ServiceOfferPrice(state) => {
                serde_json::json!({"professionalId": state.professional_id, "serviceId": state.service_id})
            }
            Self::BillingCharge(state) => serde_json::json!(state.charge_id),
            Self::BillingPayment(state) => serde_json::json!(state.payment_id),
        }
    }
}
