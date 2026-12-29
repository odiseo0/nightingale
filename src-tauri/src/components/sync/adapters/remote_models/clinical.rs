use super::{ProjectionId, required_nullable};
use crate::components::identity::domain::ClinicalPermissions;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ClinicalSourceType {
    Patient,
    RelatedPerson,
    Professional,
    ExternalDocument,
    Unknown,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SexAtBirth {
    Male,
    Female,
    Other,
    Unknown,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ConditionClinicalStatus {
    Active,
    Recurrence,
    Relapse,
    Inactive,
    Remission,
    Resolved,
    Unknown,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ConditionVerificationStatus {
    Unconfirmed,
    Provisional,
    Differential,
    Confirmed,
    Refuted,
    #[serde(rename = "entered-in-error")]
    EnteredInError,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AllergyClinicalStatus {
    Active,
    Inactive,
    Resolved,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AllergyVerificationStatus {
    Unconfirmed,
    Presumed,
    Confirmed,
    Refuted,
    #[serde(rename = "entered-in-error")]
    EnteredInError,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AllergyType {
    Allergy,
    Intolerance,
    Unknown,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AllergyReactionSeverity {
    Mild,
    Moderate,
    Severe,
    Anaphylaxis,
    Unknown,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DeliveryMode {
    Vaginal,
    Cesarean,
    Assisted,
    Unknown,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum BloodTypeRh {
    #[serde(rename = "A+")]
    APos,
    #[serde(rename = "A-")]
    ANeg,
    #[serde(rename = "B+")]
    BPos,
    #[serde(rename = "B-")]
    BNeg,
    #[serde(rename = "AB+")]
    AbPos,
    #[serde(rename = "AB-")]
    AbNeg,
    #[serde(rename = "O+")]
    OPos,
    #[serde(rename = "O-")]
    ONeg,
    #[serde(rename = "unknown")]
    Unknown,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum EncounterKind {
    General,
    WellChild,
    Morbidity,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RecordStatus {
    Valid,
    #[serde(rename = "entered-in-error")]
    EnteredInError,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum InformationStatus {
    NotRecorded,
    NotAsked,
    Unknown,
    NoneKnown,
    HasEntries,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ReviewSection {
    Conditions,
    Allergies,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AntecedentCategory {
    Personal,
    Family,
    Other,
    Perinatal,
    FeedingNutrition,
    SocialBiopsychosocial,
    GynecoObstetric,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RecordKind {
    AdministeredHere,
    Reported,
    Unknown,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MeasurementKind {
    Weight,
    Temperature,
    OxygenSaturation,
    HeartRate,
    BloodPressure,
    Length,
    Height,
    HeadCircumference,
    RespiratoryRate,
    MidUpperArmCircumference,
    AbdominalCircumference,
    ThoracicCircumference,
    AnteriorFontanelle,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ClinicalProfileResponse {
    pub patient_id: ProjectionId,
    #[serde(deserialize_with = "required_nullable")]
    pub sex_at_birth: Option<SexAtBirth>,
    #[serde(deserialize_with = "required_nullable")]
    pub source_type: Option<ClinicalSourceType>,
    pub version: i64,
    pub patient_version: i64,
    pub age_as_of: String,
    #[serde(default)]
    pub age_years: Option<i64>,
    #[serde(default)]
    pub birth_date: Option<String>,
    #[serde(default)]
    pub gestational_age_weeks: Option<i64>,
    #[serde(default)]
    pub gestational_age_days: Option<i64>,
    #[serde(default)]
    pub birth_weight_g: Option<i64>,
    #[serde(default)]
    pub delivery_mode: Option<DeliveryMode>,
    #[serde(default, rename = "apgar1min")]
    pub apgar_1min: Option<i64>,
    #[serde(default, rename = "apgar5min")]
    pub apgar_5min: Option<i64>,
    #[serde(default)]
    pub birth_length_cm: Option<String>,
    #[serde(default)]
    pub birth_head_circumference_cm: Option<String>,
    #[serde(default)]
    pub blood_type_rh: Option<BloodTypeRh>,
    #[serde(default)]
    pub prenatal_visits_count: Option<i64>,
    #[serde(default)]
    pub prenatal_complications_note: Option<String>,
    #[serde(default)]
    pub perinatal_complications_note: Option<String>,
    #[serde(default)]
    pub nicu_stay_days: Option<i64>,
    #[serde(default)]
    pub neonatal_jaundice: Option<bool>,
    #[serde(default)]
    pub created_at: Option<String>,
    #[serde(default)]
    pub updated_at: Option<String>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PatientConditionResponse {
    pub condition_id: ProjectionId,
    pub patient_id: ProjectionId,
    pub name: String,
    #[serde(default)]
    pub clinical_status: Option<ConditionClinicalStatus>,
    #[serde(default)]
    pub verification_status: Option<ConditionVerificationStatus>,
    #[serde(default)]
    pub source_type: Option<ClinicalSourceType>,
    #[serde(default)]
    pub onset_date: Option<String>,
    #[serde(default)]
    pub abatement_date: Option<String>,
    #[serde(default)]
    pub icd10_code: Option<String>,
    #[serde(default)]
    pub icd10_display: Option<String>,
    #[serde(default)]
    pub correction_reason: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub version: i64,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ClinicalSectionReviewResponse {
    pub patient_id: ProjectionId,
    pub section: ReviewSection,
    pub information_status: InformationStatus,
    #[serde(deserialize_with = "required_nullable")]
    pub source_type: Option<ClinicalSourceType>,
    #[serde(deserialize_with = "required_nullable")]
    pub reviewed_by_user_id: Option<ProjectionId>,
    #[serde(deserialize_with = "required_nullable")]
    pub reviewed_at: Option<String>,
    pub active_count: i64,
    pub version: i64,
    #[serde(default)]
    pub created_at: Option<String>,
    #[serde(default)]
    pub updated_at: Option<String>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PatientAllergyIntoleranceResponse {
    pub allergy_id: ProjectionId,
    pub patient_id: ProjectionId,
    pub substance: String,
    #[serde(default, rename = "type")]
    pub kind: Option<AllergyType>,
    #[serde(default)]
    pub reaction_description: Option<String>,
    #[serde(default)]
    pub reaction_severity: Option<AllergyReactionSeverity>,
    #[serde(default)]
    pub clinical_status: Option<AllergyClinicalStatus>,
    #[serde(default)]
    pub verification_status: Option<AllergyVerificationStatus>,
    #[serde(default)]
    pub source_type: Option<ClinicalSourceType>,
    #[serde(default)]
    pub onset_date: Option<String>,
    #[serde(default)]
    pub last_occurrence_date: Option<String>,
    #[serde(default)]
    pub correction_reason: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub version: i64,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PatientEncounterResponse {
    pub encounter_id: ProjectionId,
    pub patient_id: ProjectionId,
    #[serde(deserialize_with = "required_nullable")]
    pub appointment_id: Option<ProjectionId>,
    pub attending_professional_id: ProjectionId,
    #[serde(deserialize_with = "required_nullable")]
    pub assistant_user_id: Option<ProjectionId>,
    pub occurred_at: String,
    #[serde(deserialize_with = "required_nullable")]
    pub ended_at: Option<String>,
    #[serde(deserialize_with = "required_nullable")]
    pub captured_at_local: Option<String>,
    #[serde(default)]
    pub reason: Option<String>,
    #[serde(default)]
    pub reason_source_type: Option<ClinicalSourceType>,
    #[serde(default)]
    pub history_present_illness: Option<String>,
    #[serde(default)]
    pub findings: Option<String>,
    #[serde(default)]
    pub assessment: Option<String>,
    #[serde(default)]
    pub indications: Option<String>,
    #[serde(default)]
    pub encounter_kind: Option<EncounterKind>,
    #[serde(default)]
    pub informant_contact_id: Option<ProjectionId>,
    #[serde(default)]
    pub ice_ideas: Option<String>,
    #[serde(default)]
    pub ice_concerns: Option<String>,
    #[serde(default)]
    pub ice_expectations: Option<String>,
    #[serde(default)]
    pub why_now_note: Option<String>,
    #[serde(default)]
    pub socrates_summary: Option<String>,
    #[serde(default)]
    pub is_adolescent_confidential: bool,
    pub record_status: RecordStatus,
    #[serde(deserialize_with = "required_nullable")]
    pub correction_reason: Option<String>,
    #[serde(default)]
    pub clinical_lock_status: Option<ClinicalLockStatus>,
    #[serde(default)]
    pub closed_at: Option<String>,
    #[serde(default)]
    pub closed_by_user_id: Option<ProjectionId>,
    pub created_at: String,
    pub updated_at: String,
    pub version: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ClinicalLockStatus {
    #[default]
    Open,
    Closed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DiagnosisRole {
    #[default]
    Primary,
    Secondary,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum GeneralSystemExamStatus {
    #[default]
    NotExamined,
    Normal,
    Abnormal,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct EncounterDiagnosisResponse {
    pub diagnosis_id: ProjectionId,
    pub patient_id: ProjectionId,
    pub encounter_id: ProjectionId,
    #[serde(default)]
    pub condition_id: Option<ProjectionId>,
    #[serde(default)]
    pub icd10_code: Option<String>,
    #[serde(default)]
    pub icd10_display: Option<String>,
    pub label: String,
    #[serde(default)]
    pub diagnosis_role: DiagnosisRole,
    #[serde(default)]
    pub is_adolescent_confidential: bool,
    pub record_status: RecordStatus,
    #[serde(default)]
    pub correction_reason: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub version: i64,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GeneralPhysicalExamResponse {
    pub exam_id: ProjectionId,
    pub patient_id: ProjectionId,
    #[serde(deserialize_with = "required_nullable")]
    pub encounter_id: Option<ProjectionId>,
    pub examined_at: String,
    #[serde(default)]
    pub captured_at_local: Option<String>,
    #[serde(default)]
    pub general_appearance_status: GeneralSystemExamStatus,
    #[serde(default)]
    pub general_appearance_note: Option<String>,
    #[serde(default)]
    pub head_ent_status: GeneralSystemExamStatus,
    #[serde(default)]
    pub head_ent_note: Option<String>,
    #[serde(default)]
    pub neck_thyroid_status: GeneralSystemExamStatus,
    #[serde(default)]
    pub neck_thyroid_note: Option<String>,
    #[serde(default)]
    pub cardiopulmonary_status: GeneralSystemExamStatus,
    #[serde(default)]
    pub cardiopulmonary_note: Option<String>,
    #[serde(default)]
    pub abdomen_status: GeneralSystemExamStatus,
    #[serde(default)]
    pub abdomen_note: Option<String>,
    #[serde(default)]
    pub genitourinary_status: GeneralSystemExamStatus,
    #[serde(default)]
    pub genitourinary_note: Option<String>,
    #[serde(default)]
    pub musculoskeletal_extremities_status: GeneralSystemExamStatus,
    #[serde(default)]
    pub musculoskeletal_extremities_note: Option<String>,
    #[serde(default)]
    pub neurological_skin_status: GeneralSystemExamStatus,
    #[serde(default)]
    pub neurological_skin_note: Option<String>,
    #[serde(default)]
    pub summary_notes: Option<String>,
    pub record_status: RecordStatus,
    #[serde(deserialize_with = "required_nullable")]
    pub correction_reason: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub version: i64,
}

fn default_version() -> i64 {
    1
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ClinicalEncounterAddendumResponse {
    pub addendum_id: ProjectionId,
    pub encounter_id: ProjectionId,
    pub patient_id: ProjectionId,
    pub author_user_id: ProjectionId,
    pub body: String,
    #[serde(default)]
    pub captured_at_local: Option<String>,
    #[serde(default)]
    pub is_adolescent_confidential: bool,
    pub created_at: String,
    #[serde(default = "default_version")]
    pub version: i64,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PatientNoteResponse {
    pub note_id: ProjectionId,
    pub patient_id: ProjectionId,
    #[serde(deserialize_with = "required_nullable")]
    pub encounter_id: Option<ProjectionId>,
    pub body: String,
    #[serde(deserialize_with = "required_nullable")]
    pub captured_at_local: Option<String>,
    #[serde(default)]
    pub is_adolescent_confidential: bool,
    pub record_status: RecordStatus,
    #[serde(deserialize_with = "required_nullable")]
    pub correction_reason: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub version: i64,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PatientMeasurementResponse {
    pub measurement_id: ProjectionId,
    pub patient_id: ProjectionId,
    #[serde(deserialize_with = "required_nullable")]
    pub encounter_id: Option<ProjectionId>,
    pub kind: MeasurementKind,
    pub measured_at: String,
    #[serde(deserialize_with = "required_nullable")]
    pub captured_at_local: Option<String>,
    #[serde(deserialize_with = "required_nullable")]
    pub method: Option<String>,
    #[serde(deserialize_with = "required_nullable")]
    pub body_site: Option<String>,
    #[serde(deserialize_with = "required_nullable")]
    pub value: Option<f64>,
    #[serde(deserialize_with = "required_nullable")]
    pub systolic_value: Option<f64>,
    #[serde(deserialize_with = "required_nullable")]
    pub diastolic_value: Option<f64>,
    pub unit: String,
    pub record_status: RecordStatus,
    #[serde(deserialize_with = "required_nullable")]
    pub correction_reason: Option<String>,
    #[serde(deserialize_with = "required_nullable")]
    pub age_years: Option<i64>,
    pub age_as_of: String,
    pub patient_version: i64,
    pub created_at: String,
    pub updated_at: String,
    pub version: i64,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PatientImmunizationResponse {
    pub immunization_id: ProjectionId,
    pub patient_id: ProjectionId,
    pub vaccine_name: String,
    pub occurrence_date: String,
    #[serde(deserialize_with = "required_nullable")]
    pub encounter_id: Option<ProjectionId>,
    #[serde(default)]
    pub record_kind: Option<RecordKind>,
    #[serde(default)]
    pub source_type: Option<ClinicalSourceType>,
    #[serde(default)]
    pub product_name: Option<String>,
    #[serde(default)]
    pub dose_description: Option<String>,
    #[serde(default)]
    pub lot_number: Option<String>,
    #[serde(default)]
    pub route: Option<String>,
    #[serde(default)]
    pub body_site: Option<String>,
    #[serde(default)]
    pub location_text: Option<String>,
    #[serde(default)]
    pub administrator_name: Option<String>,
    #[serde(default)]
    pub cvx_code: Option<String>,
    #[serde(default)]
    pub manufacturer: Option<String>,
    #[serde(default)]
    pub expiration_date: Option<String>,
    #[serde(default)]
    pub funding_source: Option<String>,
    #[serde(default)]
    pub adverse_event_note: Option<String>,
    #[serde(default)]
    pub contraindication_note: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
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
pub struct PatientAntecedentResponse {
    pub antecedent_id: ProjectionId,
    pub patient_id: ProjectionId,
    pub category: AntecedentCategory,
    pub content: String,
    #[serde(deserialize_with = "required_nullable")]
    pub encounter_id: Option<ProjectionId>,
    #[serde(default)]
    pub related_person_description: Option<String>,
    #[serde(default)]
    pub occurrence_date: Option<String>,
    #[serde(default)]
    pub source_type: Option<ClinicalSourceType>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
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
pub struct MemberClinicalPermissionsResponse {
    pub user_id: ProjectionId,
    pub clinical_permissions: ClinicalPermissions,
    pub membership_version: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SphereStatus {
    Expected,
    Monitor,
    Concern,
    NotEvaluated,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ScreeningInstrumentCode {
    MchatRf,
    Asq3,
    Phq9a,
    Epds,
    NewbornMetabolic,
    NewbornHearing,
    NewbornPulseOx,
    RedReflex,
    VisualAcuity,
    Audiometry,
    #[serde(rename = "hemoglobin_12m")]
    Hemoglobin12m,
    RopScreening,
    Headsss,
    DenverIi,
    Peds,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ScreeningRiskBand {
    Low,
    Medium,
    High,
    Pass,
    Refer,
    NotApplicable,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PediatricDevelopmentAssessmentResponse {
    pub assessment_id: ProjectionId,
    pub patient_id: ProjectionId,
    #[serde(deserialize_with = "required_nullable")]
    pub encounter_id: Option<ProjectionId>,
    pub assessed_at: String,
    pub age_months_at_assessment: i64,
    pub gross_motor_status: SphereStatus,
    pub fine_motor_status: SphereStatus,
    pub language_hearing_status: SphereStatus,
    pub social_adaptive_status: SphereStatus,
    #[serde(default)]
    pub regression_detected: bool,
    #[serde(default)]
    pub regression_notes: Option<String>,
    #[serde(default)]
    pub summary_notes: Option<String>,
    #[serde(default)]
    pub red_flag_signal: Option<String>,
    #[serde(default)]
    pub milestones_achieved_codes: Vec<String>,
    #[serde(default)]
    pub milestones_pending_codes: Vec<String>,
    #[serde(default)]
    pub executive_function_notes: Option<String>,
    pub record_status: RecordStatus,
    #[serde(deserialize_with = "required_nullable")]
    pub correction_reason: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub version: i64,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PediatricScreeningResponse {
    pub screening_id: ProjectionId,
    pub patient_id: ProjectionId,
    #[serde(deserialize_with = "required_nullable")]
    pub encounter_id: Option<ProjectionId>,
    pub instrument_code: ScreeningInstrumentCode,
    pub screened_at: String,
    #[serde(default)]
    pub raw_score: Option<String>,
    pub risk_band: ScreeningRiskBand,
    #[serde(default)]
    pub self_harm_ideation_positive: Option<bool>,
    #[serde(default)]
    pub asq3_communication_score: Option<i64>,
    #[serde(default)]
    pub asq3_gross_motor_score: Option<i64>,
    #[serde(default)]
    pub asq3_fine_motor_score: Option<i64>,
    #[serde(default)]
    pub asq3_problem_solving_score: Option<i64>,
    #[serde(default)]
    pub asq3_personal_social_score: Option<i64>,
    #[serde(default)]
    pub domain_summary: Option<String>,
    #[serde(default)]
    pub follow_up_note: Option<String>,
    pub record_status: RecordStatus,
    #[serde(deserialize_with = "required_nullable")]
    pub correction_reason: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub version: i64,
}
