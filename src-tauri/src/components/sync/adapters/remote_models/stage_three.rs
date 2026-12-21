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

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MedicationCategory {
    Prescription,
    Otc,
    HerbalSupplement,
    Unknown,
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
    pub medication_category: Option<MedicationCategory>,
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

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum TreatmentPhase {
    #[serde(rename = "1_urgency")]
    Urgency,
    #[serde(rename = "2_hygienic_periodontal")]
    HygienicPeriodontal,
    #[serde(rename = "3_restorative_endodontic")]
    RestorativeEndodontic,
    #[serde(rename = "4_rehabilitation_prosthetic_orthodontic")]
    RehabilitationProstheticOrthodontic,
    #[serde(rename = "5_maintenance")]
    Maintenance,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ClinicalLifecycleStatus {
    Proposed,
    Approved,
    InProgressProvisional,
    Completed,
    Interrupted,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AlternativeLabel {
    PlanA,
    PlanB,
    PlanC,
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
    #[serde(default)]
    pub treatment_phase: Option<TreatmentPhase>,
    #[serde(default)]
    pub clinical_lifecycle_status: Option<ClinicalLifecycleStatus>,
    #[serde(default)]
    pub alternative_group_id: Option<ProjectionId>,
    #[serde(default)]
    pub alternative_label: Option<AlternativeLabel>,
    #[serde(default)]
    pub is_selected_alternative: Option<bool>,
    #[serde(default)]
    pub provisional_due_date: Option<String>,
    #[serde(default)]
    pub is_provisional_overdue: bool,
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

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DentalImagingModality {
    Periapical,
    Bitewing,
    Panoramic,
    Cbct,
    IntraoralPhoto,
    ExtraoralPhoto,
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
    #[serde(default)]
    pub imaging_modality: Option<DentalImagingModality>,
    #[serde(default)]
    pub teeth_fdi: Option<Vec<i64>>,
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

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum OdontogramLayer {
    Preexisting,
    #[default]
    ActiveFinding,
    PerformedTreatment,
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
    Amalgam,
    Implant,
    RootRemnant,
    Fistula,
    Mobility,
    PeriapicalLesion,
    LeakingRestoration,
    Sealant,
    EndodonticTreatment,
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
    Radicular,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DentalFindingResponse {
    pub finding_id: ProjectionId,
    pub patient_id: ProjectionId,
    #[serde(default)]
    pub layer: OdontogramLayer,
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
    Endodontics,
    Implant,
    Prophylaxis,
    PeriodontalTherapy,
    Prosthesis,
    Sealant,
    Orthodontics,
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

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum PeriodontalSiteCode {
    #[serde(rename = "MB")]
    Mb,
    #[serde(rename = "B")]
    B,
    #[serde(rename = "DB")]
    Db,
    #[serde(rename = "ML")]
    Ml,
    #[serde(rename = "L")]
    L,
    #[serde(rename = "DL")]
    Dl,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PeriodontalSiteResponse {
    pub site_code: PeriodontalSiteCode,
    pub probing_depth_mm: i64,
    #[serde(default)]
    pub gingival_margin_mm: i64,
    #[serde(default)]
    pub bleeding_on_probing: bool,
    #[serde(default)]
    pub suppuration: bool,
    #[serde(default)]
    pub plaque: bool,
    pub nic_mm: i64,
    pub is_active_pocket: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PeriodontalToothResponse {
    pub tooth_fdi: i64,
    pub is_missing: bool,
    pub is_implant: bool,
    #[serde(default)]
    pub mobility_grade: Option<i64>,
    #[serde(default)]
    pub furcation_grade: Option<i64>,
    #[serde(default)]
    pub note: Option<String>,
    pub sites: Vec<PeriodontalSiteResponse>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PeriodontalChartSummary {
    pub charted_teeth_count: i64,
    pub missing_teeth_count: i64,
    pub total_sites: i64,
    pub bop_sites_count: i64,
    pub bop_percent: String,
    pub suppuration_sites_count: i64,
    pub plaque_sites_count: i64,
    #[serde(rename = "pocketsGe4MmCount")]
    pub pockets_ge_4mm_count: i64,
    #[serde(default)]
    pub max_probing_depth_mm: Option<i64>,
    #[serde(default)]
    pub mean_probing_depth_mm: Option<String>,
    #[serde(default)]
    pub max_nic_mm: Option<i64>,
    #[serde(default)]
    pub mean_nic_mm: Option<String>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DentalPeriodontalChartResponse {
    pub chart_id: ProjectionId,
    pub patient_id: ProjectionId,
    #[serde(deserialize_with = "required_nullable")]
    pub encounter_id: Option<ProjectionId>,
    pub charted_at: String,
    #[serde(deserialize_with = "required_nullable")]
    pub notes: Option<String>,
    #[serde(deserialize_with = "required_nullable")]
    pub captured_at_local: Option<String>,
    pub teeth: Vec<PeriodontalToothResponse>,
    pub summary: PeriodontalChartSummary,
    pub record_status: RecordStatus,
    #[serde(deserialize_with = "required_nullable")]
    pub correction_reason: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub version: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DentalBranch {
    Operative,
    Endodontics,
    SurgeryExtraction,
    RehabilitationImplants,
    Periodontics,
    Orthodontics,
    General,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum IsolationKind {
    AbsoluteRubberDam,
    Relative,
    None,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ExtractionComplexity {
    Simple,
    Complex,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CementType {
    Provisional,
    Definitive,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LabClinicalStage {
    #[default]
    StructureTryIn,
    EstheticTryIn,
    FinalCementation,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LabOrderStatus {
    #[default]
    Ordered,
    SentToLab,
    ReceivedFromLab,
    TryInCompleted,
    Cemented,
    Cancelled,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DentalSessionNoteResponse {
    pub session_id: ProjectionId,
    pub patient_id: ProjectionId,
    #[serde(deserialize_with = "required_nullable")]
    pub encounter_id: Option<ProjectionId>,
    #[serde(deserialize_with = "required_nullable")]
    pub care_plan_id: Option<ProjectionId>,
    pub session_at: String,
    pub branch: DentalBranch,
    pub teeth_fdi: Vec<i64>,
    #[serde(default)]
    pub surfaces: Option<Vec<DentalSurface>>,
    #[serde(default)]
    pub anesthesia_technique: Option<String>,
    #[serde(default)]
    pub anesthetic_drug: Option<String>,
    #[serde(default)]
    pub vasoconstrictor: Option<String>,
    #[serde(default)]
    pub anesthesia_carpules: Option<String>,
    #[serde(default)]
    pub isolation_kind: Option<IsolationKind>,
    #[serde(default)]
    pub adhesive_system: Option<String>,
    #[serde(default)]
    pub resin_brand: Option<String>,
    #[serde(default)]
    pub resin_shade: Option<String>,
    #[serde(default)]
    pub canal_count: Option<i64>,
    #[serde(default)]
    pub working_length_mm: Option<String>,
    #[serde(default)]
    pub reference_point: Option<String>,
    #[serde(default)]
    pub master_apical_file: Option<String>,
    #[serde(default)]
    pub irrigant: Option<String>,
    #[serde(default)]
    pub obturation_or_medication: Option<String>,
    #[serde(default)]
    pub extraction_complexity: Option<ExtractionComplexity>,
    #[serde(default)]
    pub suture_material: Option<String>,
    #[serde(default)]
    pub suture_removal_due_date: Option<String>,
    #[serde(default)]
    pub implant_brand: Option<String>,
    #[serde(default)]
    pub implant_diameter_mm: Option<String>,
    #[serde(default)]
    pub implant_length_mm: Option<String>,
    #[serde(default)]
    pub insertion_torque_ncm: Option<String>,
    #[serde(default)]
    pub shade_guide: Option<String>,
    #[serde(default)]
    pub cement_type: Option<CementType>,
    #[serde(default)]
    pub post_op_bite_precaution: bool,
    #[serde(default)]
    pub post_op_extraction_care: bool,
    #[serde(default)]
    pub post_op_white_diet: bool,
    #[serde(default)]
    pub post_op_notes: Option<String>,
    #[serde(default)]
    pub captured_at_local: Option<String>,
    pub record_status: RecordStatus,
    #[serde(deserialize_with = "required_nullable")]
    pub correction_reason: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub version: i64,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DentalLabOrderResponse {
    pub order_id: ProjectionId,
    pub patient_id: ProjectionId,
    #[serde(deserialize_with = "required_nullable")]
    pub encounter_id: Option<ProjectionId>,
    #[serde(deserialize_with = "required_nullable")]
    pub care_plan_id: Option<ProjectionId>,
    #[serde(deserialize_with = "required_nullable")]
    pub appointment_id: Option<ProjectionId>,
    pub laboratory_name: String,
    pub work_type: String,
    pub teeth_fdi: Vec<i64>,
    #[serde(default)]
    pub material: Option<String>,
    #[serde(default)]
    pub shade_spec: Option<String>,
    #[serde(default)]
    pub bite_registration_note: Option<String>,
    #[serde(default)]
    pub clinical_stage: Option<LabClinicalStage>,
    #[serde(default)]
    pub order_status: Option<LabOrderStatus>,
    #[serde(default)]
    pub sent_date: Option<String>,
    #[serde(default)]
    pub promised_date: Option<String>,
    #[serde(default)]
    pub received_date: Option<String>,
    #[serde(default)]
    pub notes: Option<String>,
    pub record_status: RecordStatus,
    #[serde(deserialize_with = "required_nullable")]
    pub correction_reason: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub version: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CariesRiskLevel {
    Low,
    Moderate,
    High,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum EruptionStage {
    PreEruption,
    Primary,
    Mixed,
    Permanent,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum AgeGuidanceBand {
    #[serde(rename = "0_12m")]
    M0_12,
    #[serde(rename = "1_3y")]
    Y1_3,
    #[serde(rename = "3_6y")]
    Y3_6,
    #[serde(rename = "6_12y")]
    Y6_12,
    #[serde(rename = "12_18y")]
    Y12_18,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PediatricDentalPreventiveResponse {
    pub record_id: ProjectionId,
    pub patient_id: ProjectionId,
    #[serde(default)]
    pub encounter_id: Option<ProjectionId>,
    pub recorded_at: String,
    #[serde(default)]
    pub captured_at_local: Option<String>,
    pub caries_risk_level: CariesRiskLevel,
    #[serde(default)]
    pub fluoride_varnish_applied: bool,
    #[serde(default)]
    pub fluoride_varnish_product: Option<String>,
    #[serde(default)]
    pub fluoride_next_due_date: Option<String>,
    #[serde(default)]
    pub sealant_teeth_fdi: Vec<i64>,
    pub eruption_stage: EruptionStage,
    #[serde(default)]
    pub erupting_teeth_fdi: Vec<i64>,
    #[serde(default)]
    pub exfoliating_teeth_fdi: Vec<i64>,
    #[serde(default)]
    pub hygiene_guidance_given: bool,
    #[serde(default)]
    pub diet_counseling_given: bool,
    #[serde(default)]
    pub age_guidance_band: Option<AgeGuidanceBand>,
    #[serde(default)]
    pub notes: Option<String>,
    pub record_status: RecordStatus,
    #[serde(default)]
    pub correction_reason: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub version: i64,
}

fn default_true() -> bool {
    true
}

fn opt_decimal_f64<'de, D>(deserializer: D) -> std::result::Result<Option<f64>, D::Error>
where
    D: serde::Deserializer<'de>,
{
    let value: Option<serde_json::Value> = Option::deserialize(deserializer)?;
    match value {
        None | Some(serde_json::Value::Null) => Ok(None),
        Some(serde_json::Value::Number(n)) => n
            .as_f64()
            .ok_or_else(|| serde::de::Error::custom("número inválido"))
            .map(Some),
        Some(serde_json::Value::String(s)) => s
            .trim()
            .parse::<f64>()
            .map(Some)
            .map_err(|_| serde::de::Error::custom("decimal inválido")),
        Some(_) => Err(serde::de::Error::custom("tipo decimal inválido")),
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum PhysicalExamAgeStage {
    #[serde(rename = "newborn_0_2m")]
    Newborn0_2m,
    #[serde(rename = "infant_2_24m")]
    Infant2_24m,
    #[serde(rename = "preschool_2_5y")]
    Preschool2_5y,
    #[serde(rename = "school_6_11y")]
    School6_11y,
    #[serde(rename = "adolescent_12_18y")]
    Adolescent12_18y,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SystemExamStatus {
    #[default]
    NotExamined,
    Normal,
    Abnormal,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AnteriorFontanelleStatus {
    #[default]
    NotExamined,
    Normotensive,
    Bulging,
    Sunken,
    Closed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum OrtolaniBarlowStatus {
    #[default]
    NotExamined,
    Negative,
    PositiveRight,
    PositiveLeft,
    PositiveBilateral,
    NotApplicable,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MeningealSignsStatus {
    #[default]
    NotExamined,
    Absent,
    Present,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PrimitiveReflexStatus {
    #[default]
    NotExamined,
    PresentSymmetric,
    Asymmetric,
    Absent,
    NotApplicable,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PediatricPhysicalExamResponse {
    pub exam_id: ProjectionId,
    pub patient_id: ProjectionId,
    #[serde(deserialize_with = "required_nullable")]
    pub encounter_id: Option<ProjectionId>,
    pub examined_at: String,
    #[serde(default)]
    pub captured_at_local: Option<String>,
    #[serde(default)]
    pub age_stage: Option<PhysicalExamAgeStage>,
    #[serde(default)]
    pub general_appearance_status: SystemExamStatus,
    #[serde(default)]
    pub general_appearance_note: Option<String>,
    #[serde(default)]
    pub skin_status: SystemExamStatus,
    #[serde(default)]
    pub skin_note: Option<String>,
    #[serde(default)]
    pub head_ent_status: SystemExamStatus,
    #[serde(default)]
    pub head_ent_note: Option<String>,
    #[serde(default)]
    pub cardiopulmonary_status: SystemExamStatus,
    #[serde(default)]
    pub cardiopulmonary_note: Option<String>,
    #[serde(default)]
    pub abdomen_status: SystemExamStatus,
    #[serde(default)]
    pub abdomen_note: Option<String>,
    #[serde(default)]
    pub genitourinary_status: SystemExamStatus,
    #[serde(default)]
    pub genitourinary_note: Option<String>,
    #[serde(default)]
    pub musculoskeletal_status: SystemExamStatus,
    #[serde(default)]
    pub musculoskeletal_note: Option<String>,
    #[serde(default)]
    pub neurological_status: SystemExamStatus,
    #[serde(default)]
    pub neurological_note: Option<String>,
    #[serde(default)]
    pub anterior_fontanelle_status: AnteriorFontanelleStatus,
    #[serde(default)]
    pub ortolani_barlow_status: OrtolaniBarlowStatus,
    #[serde(default)]
    pub meningeal_signs_status: MeningealSignsStatus,
    #[serde(default)]
    pub reflex_rooting_status: PrimitiveReflexStatus,
    #[serde(default)]
    pub reflex_sucking_status: PrimitiveReflexStatus,
    #[serde(default)]
    pub reflex_moro_status: PrimitiveReflexStatus,
    #[serde(default)]
    pub reflex_palmar_grasp_status: PrimitiveReflexStatus,
    #[serde(default)]
    pub summary_notes: Option<String>,
    pub record_status: RecordStatus,
    #[serde(deserialize_with = "required_nullable")]
    pub correction_reason: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub version: i64,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PediatricAdolescentAssessmentResponse {
    pub assessment_id: ProjectionId,
    pub patient_id: ProjectionId,
    #[serde(deserialize_with = "required_nullable")]
    pub encounter_id: Option<ProjectionId>,
    pub assessed_at: String,
    #[serde(default)]
    pub captured_at_local: Option<String>,
    #[serde(default = "default_true")]
    pub is_confidential: bool,
    #[serde(default)]
    pub tanner_breast_genital: Option<i64>,
    #[serde(default)]
    pub tanner_pubic_hair: Option<i64>,
    #[serde(default)]
    pub tanner_testicular_volume_ml: Option<i64>,
    #[serde(default, deserialize_with = "opt_decimal_f64")]
    pub thelarche_age_years: Option<f64>,
    #[serde(default, deserialize_with = "opt_decimal_f64")]
    pub pubarche_age_years: Option<f64>,
    #[serde(default, deserialize_with = "opt_decimal_f64")]
    pub menarche_age_years: Option<f64>,
    #[serde(default)]
    pub last_menstrual_period_date: Option<String>,
    #[serde(default)]
    pub menstrual_cycle_notes: Option<String>,
    #[serde(default)]
    pub headsss_home: Option<String>,
    #[serde(default)]
    pub headsss_education: Option<String>,
    #[serde(default)]
    pub headsss_activities: Option<String>,
    #[serde(default)]
    pub headsss_drugs: Option<String>,
    #[serde(default)]
    pub headsss_sexuality: Option<String>,
    #[serde(default)]
    pub headsss_suicide_mood: Option<String>,
    #[serde(default)]
    pub headsss_safety: Option<String>,
    #[serde(default)]
    pub summary_notes: Option<String>,
    pub record_status: RecordStatus,
    #[serde(deserialize_with = "required_nullable")]
    pub correction_reason: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub version: i64,
}
