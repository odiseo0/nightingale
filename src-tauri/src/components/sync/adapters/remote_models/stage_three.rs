// Stage 3 transport models for the fixed api-v1.3 copy.
// Nullable contract fields stay required (required_nullable); optional fields
// keep absence, null, and value distinct where the contract requires it.
// Decimal values arrive as strings and stay strings here.
use super::{ClinicalSourceType, MeasurementKind, ProjectionId, RecordStatus, required_nullable};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MedicationSourceType {
    Patient,
    Caregiver,
    OtherProfessional,
    Document,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MedicationReviewStatus {
    Declared,
    Reviewed,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DeclaredMedicationResponse {
    pub medication_id: ProjectionId,
    pub patient_id: ProjectionId,
    pub medication_name: String,
    pub source_type: MedicationSourceType,
    #[serde(deserialize_with = "required_nullable")]
    pub encounter_id: Option<ProjectionId>,
    pub review_status: MedicationReviewStatus,
    #[serde(deserialize_with = "required_nullable")]
    pub reviewed_at: Option<String>,
    #[serde(deserialize_with = "required_nullable")]
    pub reviewed_by_user_id: Option<ProjectionId>,
    pub record_status: RecordStatus,
    #[serde(deserialize_with = "required_nullable")]
    pub correction_reason: Option<String>,
    #[serde(default)]
    pub captured_at_local: Option<String>,
    #[serde(default)]
    pub dose_description: Option<String>,
    #[serde(default)]
    pub end_date: Option<String>,
    #[serde(default)]
    pub frequency_description: Option<String>,
    #[serde(default)]
    pub prescriber_name: Option<String>,
    #[serde(default)]
    pub route_description: Option<String>,
    #[serde(default)]
    pub start_date: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub version: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CarePlanStatus {
    Active,
    Suspended,
    Closed,
    Cancelled,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CarePlanResponse {
    pub plan_id: ProjectionId,
    pub patient_id: ProjectionId,
    pub title: String,
    #[serde(deserialize_with = "required_nullable")]
    pub encounter_id: Option<ProjectionId>,
    #[serde(deserialize_with = "required_nullable")]
    pub condition_id: Option<ProjectionId>,
    pub plan_status: CarePlanStatus,
    #[serde(deserialize_with = "required_nullable")]
    pub status_reason: Option<String>,
    #[serde(default)]
    pub purpose: Option<String>,
    #[serde(default)]
    pub start_date: Option<String>,
    #[serde(default)]
    pub expected_end_date: Option<String>,
    #[serde(default)]
    pub captured_at_local: Option<String>,
    pub record_status: RecordStatus,
    #[serde(deserialize_with = "required_nullable")]
    pub correction_reason: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub version: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CarePlanGoalKind {
    Narrative,
    Measurable,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum GoalEvaluationStatus {
    Pending,
    Achieved,
    #[serde(rename = "not_achieved")]
    NotAchieved,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CarePlanGoalResponse {
    pub goal_id: ProjectionId,
    pub plan_id: ProjectionId,
    pub patient_id: ProjectionId,
    pub description: String,
    pub goal_kind: CarePlanGoalKind,
    pub evaluation_status: GoalEvaluationStatus,
    #[serde(deserialize_with = "required_nullable")]
    pub evaluated_at: Option<String>,
    #[serde(deserialize_with = "required_nullable")]
    pub evaluated_by_user_id: Option<ProjectionId>,
    #[serde(deserialize_with = "required_nullable")]
    pub evaluation_note: Option<String>,
    #[serde(default)]
    pub measurement_kind: Option<MeasurementKind>,
    // Decimal strings: "0" stays distinguishable from absent and null.
    #[serde(default)]
    pub target_value: Option<String>,
    #[serde(default)]
    pub unit: Option<String>,
    #[serde(default)]
    pub expected_result: Option<String>,
    #[serde(default)]
    pub reference_description: Option<String>,
    #[serde(default)]
    pub due_date: Option<String>,
    pub record_status: RecordStatus,
    #[serde(deserialize_with = "required_nullable")]
    pub correction_reason: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub version: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ActionCompletionStatus {
    #[serde(rename = "not_completed")]
    NotCompleted,
    Completed,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CarePlanActionResponse {
    pub action_id: ProjectionId,
    pub plan_id: ProjectionId,
    #[serde(deserialize_with = "required_nullable")]
    pub goal_id: Option<ProjectionId>,
    pub patient_id: ProjectionId,
    pub description: String,
    pub completion_status: ActionCompletionStatus,
    #[serde(deserialize_with = "required_nullable")]
    pub completed_at: Option<String>,
    #[serde(deserialize_with = "required_nullable")]
    pub completion_note: Option<String>,
    #[serde(default)]
    pub due_date: Option<String>,
    #[serde(default)]
    pub responsible_user_id: Option<ProjectionId>,
    pub record_status: RecordStatus,
    #[serde(deserialize_with = "required_nullable")]
    pub correction_reason: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub version: i64,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CarePlanReviewResponse {
    pub review_id: ProjectionId,
    pub plan_id: ProjectionId,
    pub patient_id: ProjectionId,
    pub reviewed_at: String,
    pub summary: String,
    #[serde(deserialize_with = "required_nullable")]
    pub findings: Option<String>,
    #[serde(deserialize_with = "required_nullable")]
    pub next_review_date: Option<String>,
    pub record_status: RecordStatus,
    #[serde(deserialize_with = "required_nullable")]
    pub correction_reason: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub version: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DiagnosticReportKind {
    Laboratory,
    Imaging,
    Pathology,
    Other,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DiagnosticReportStatus {
    Preliminary,
    Final,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DiagnosticReportResponse {
    pub report_id: ProjectionId,
    pub patient_id: ProjectionId,
    pub source_name: String,
    #[serde(default)]
    pub source_type: Option<ClinicalSourceType>,
    #[serde(deserialize_with = "required_nullable")]
    pub attachment_id: Option<ProjectionId>,
    pub report_kind: DiagnosticReportKind,
    pub report_status: DiagnosticReportStatus,
    #[serde(deserialize_with = "required_nullable")]
    pub encounter_id: Option<ProjectionId>,
    #[serde(default)]
    pub sample_date: Option<String>,
    #[serde(default)]
    pub issued_date: Option<String>,
    #[serde(default)]
    pub clinical_summary: Option<String>,
    #[serde(default)]
    pub captured_at_local: Option<String>,
    pub record_status: RecordStatus,
    #[serde(deserialize_with = "required_nullable")]
    pub correction_reason: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub version: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DiagnosticResultKind {
    Numeric,
    Text,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DiagnosticReportResultResponse {
    pub result_id: ProjectionId,
    pub report_id: ProjectionId,
    pub patient_id: ProjectionId,
    pub analyte_name: String,
    pub result_kind: DiagnosticResultKind,
    // Decimal strings, exact as returned.
    #[serde(default)]
    pub value: Option<String>,
    #[serde(default)]
    pub unit: Option<String>,
    #[serde(default)]
    pub reference_low: Option<String>,
    #[serde(default)]
    pub reference_high: Option<String>,
    #[serde(default)]
    pub reference_text: Option<String>,
    #[serde(default)]
    pub text_value: Option<String>,
    pub record_status: RecordStatus,
    #[serde(deserialize_with = "required_nullable")]
    pub correction_reason: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub version: i64,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ReportAttachmentResponse {
    pub attachment_id: ProjectionId,
    pub patient_id: ProjectionId,
    #[serde(deserialize_with = "required_nullable")]
    pub report_id: Option<ProjectionId>,
    pub file_name: String,
    pub content_type: String,
    pub byte_size: i64,
    pub sha256: String,
    pub uploaded_at: String,
    pub record_status: RecordStatus,
    #[serde(deserialize_with = "required_nullable")]
    pub correction_reason: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub version: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SpecialtyTemplateStatus {
    Active,
    Retired,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SpecialtyFieldKind {
    Text,
    Number,
    Boolean,
    #[serde(rename = "date_partial")]
    DatePartial,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SpecialtyTemplateFieldResponse {
    pub field_key: String,
    pub label: String,
    pub field_kind: SpecialtyFieldKind,
    pub display_order: i64,
    #[serde(default)]
    pub required: bool,
    #[serde(default)]
    pub options: Option<String>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SpecialtyTemplateResponse {
    pub template_id: ProjectionId,
    pub name: String,
    pub specialty: String,
    pub template_status: SpecialtyTemplateStatus,
    #[serde(deserialize_with = "required_nullable")]
    pub change_note: Option<String>,
    /// Version inside the composite `{templateId, version}` identity.
    pub version: i64,
    pub fields: Vec<SpecialtyTemplateFieldResponse>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SpecialtyRecordValueResponse {
    pub field_key: String,
    #[serde(default)]
    pub value_text: Option<String>,
    #[serde(default)]
    pub value_number: Option<String>,
    #[serde(default)]
    pub value_boolean: Option<bool>,
    #[serde(default)]
    pub value_date: Option<String>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SpecialtyRecordResponse {
    pub record_id: ProjectionId,
    pub patient_id: ProjectionId,
    #[serde(deserialize_with = "required_nullable")]
    pub encounter_id: Option<ProjectionId>,
    pub template_id: ProjectionId,
    /// Applied template version; immutable once accepted.
    pub template_version: i64,
    pub recorded_at: String,
    pub values: Vec<SpecialtyRecordValueResponse>,
    pub record_status: RecordStatus,
    #[serde(deserialize_with = "required_nullable")]
    pub correction_reason: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub version: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DentalFindingKind {
    Healthy,
    Caries,
    Missing,
    Filling,
    Crown,
    Fracture,
    Other,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DentalFindingStatus {
    Active,
    Resolved,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DentalSurface {
    Vestibular,
    Palatina,
    Lingual,
    Mesial,
    Distal,
    Oclusal,
    Incisal,
    Cervical,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DentalFindingResponse {
    pub finding_id: ProjectionId,
    pub patient_id: ProjectionId,
    pub tooth_fdi: i64,
    pub finding_kind: DentalFindingKind,
    #[serde(default)]
    pub surface: Option<DentalSurface>,
    pub finding_status: DentalFindingStatus,
    #[serde(deserialize_with = "required_nullable")]
    pub encounter_id: Option<ProjectionId>,
    #[serde(default)]
    pub recorded_date: Option<String>,
    #[serde(default)]
    pub captured_at_local: Option<String>,
    #[serde(default)]
    pub note: Option<String>,
    pub record_status: RecordStatus,
    #[serde(deserialize_with = "required_nullable")]
    pub correction_reason: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub version: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DentalTreatmentKind {
    Cleaning,
    Filling,
    Crown,
    Extraction,
    Other,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DentalTreatmentStatus {
    Planned,
    Performed,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DentalTreatmentResponse {
    pub treatment_id: ProjectionId,
    pub finding_id: ProjectionId,
    pub patient_id: ProjectionId,
    pub treatment_kind: DentalTreatmentKind,
    pub treatment_status: DentalTreatmentStatus,
    #[serde(default)]
    pub performed_date: Option<String>,
    #[serde(default)]
    pub note: Option<String>,
    pub record_status: RecordStatus,
    #[serde(deserialize_with = "required_nullable")]
    pub correction_reason: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub version: i64,
}
