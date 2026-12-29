use chrono::NaiveDate;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClinicalError {
    pub code: String,
    pub message: String,
}

pub type Result<T> = std::result::Result<T, ClinicalError>;

impl ClinicalError {
    pub fn new(code: &str, message: &str) -> Self {
        Self {
            code: code.into(),
            message: message.into(),
        }
    }

    pub fn validation() -> Self {
        Self::new("VALIDATION_ERROR", "revise los datos clínicos")
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SourceType {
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
pub enum RecordStatus {
    Valid,
    #[serde(rename = "entered-in-error")]
    EnteredInError,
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

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DatePrecision {
    Year,
    Month,
    Day,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(transparent)]
pub struct ClinicalDate(String);

impl<'de> Deserialize<'de> for ClinicalDate {
    fn deserialize<D: serde::Deserializer<'de>>(
        deserializer: D,
    ) -> std::result::Result<Self, D::Error> {
        let value = String::deserialize(deserializer)?;

        // Patches and stored views go through the same validation as parsed
        // input, so no write can smuggle an invalid date into a draft.
        ClinicalDate::parse(value).map_err(|_| serde::de::Error::custom("fecha clínica inválida"))
    }
}

/// Text fields present in a write may not be empty after trimming; the
/// original content is stored untouched. Absent (`None`) stays valid.
pub fn validate_present_text(value: Option<&str>) -> Result<()> {
    if value.is_some_and(|text| text.trim().is_empty()) {
        return Err(ClinicalError::validation());
    }

    Ok(())
}

impl ClinicalDate {
    pub fn parse(value: impl Into<String>) -> Result<Self> {
        let value = value.into();
        let valid = match value.split('-').collect::<Vec<_>>().as_slice() {
            [year] => valid_year(year),
            [year, month] => {
                valid_year(year)
                    && month.len() == 2
                    && NaiveDate::from_ymd_opt(number(year), number(month) as u32, 1).is_some()
            }
            [year, month, day] => {
                valid_year(year)
                    && month.len() == 2
                    && day.len() == 2
                    && NaiveDate::from_ymd_opt(
                        number(year),
                        number(month) as u32,
                        number(day) as u32,
                    )
                    .is_some()
            }
            _ => false,
        };

        if !valid {
            return Err(ClinicalError::validation());
        }

        Ok(Self(value))
    }

    pub fn precision(&self) -> DatePrecision {
        match self.0.len() {
            4 => DatePrecision::Year,
            7 => DatePrecision::Month,
            _ => DatePrecision::Day,
        }
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

fn number(value: &str) -> i32 {
    value.parse().unwrap_or(0)
}

fn valid_year(value: &str) -> bool {
    value.len() == 4 && value.bytes().all(|byte| byte.is_ascii_digit()) && number(value) > 0
}

pub fn age_on(birth_date: Option<&str>, as_of: NaiveDate) -> Result<Option<u32>> {
    let Some(birth_date) = birth_date else {
        return Ok(None);
    };
    let birth = NaiveDate::parse_from_str(birth_date, "%Y-%m-%d")
        .map_err(|_| ClinicalError::validation())?;

    if birth > as_of {
        return Err(ClinicalError::validation());
    }

    let mut years = as_of.year() - birth.year();
    let birthday = birth
        .with_year(as_of.year())
        .unwrap_or_else(|| NaiveDate::from_ymd_opt(as_of.year(), 3, 1).unwrap());

    if as_of < birthday {
        years -= 1;
    }

    Ok(Some(years as u32))
}

use chrono::Datelike;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ClinicalProfile {
    pub patient_id: String,
    pub sex_at_birth: Option<SexAtBirth>,
    pub source_type: Option<SourceType>,
    pub birth_date: Option<String>,
    pub version: i64,
    pub patient_version: i64,
    pub age_as_of: String,
    pub age_years: Option<u32>,
    // Perinatal data; `default` keeps profiles stored before these fields readable.
    #[serde(default)]
    pub gestational_age_weeks: Option<u8>,
    #[serde(default)]
    pub gestational_age_days: Option<u8>,
    #[serde(default)]
    pub birth_weight_g: Option<u16>,
    #[serde(default)]
    pub delivery_mode: Option<DeliveryMode>,
    #[serde(default, rename = "apgar1min")]
    pub apgar_1min: Option<u8>,
    #[serde(default, rename = "apgar5min")]
    pub apgar_5min: Option<u8>,
    #[serde(default)]
    pub birth_length_cm: Option<String>,
    #[serde(default)]
    pub birth_head_circumference_cm: Option<String>,
    #[serde(default)]
    pub blood_type_rh: Option<BloodTypeRh>,
    #[serde(default)]
    pub prenatal_visits_count: Option<u8>,
    #[serde(default)]
    pub prenatal_complications_note: Option<String>,
    #[serde(default)]
    pub perinatal_complications_note: Option<String>,
    #[serde(default)]
    pub nicu_stay_days: Option<u16>,
    #[serde(default)]
    pub neonatal_jaundice: Option<bool>,
}

impl ClinicalProfile {
    pub fn absent(patient_id: String, patient_version: i64, age_as_of: String) -> Self {
        Self {
            patient_id,
            sex_at_birth: None,
            source_type: None,
            birth_date: None,
            version: 0,
            patient_version,
            age_as_of,
            age_years: None,
            gestational_age_weeks: None,
            gestational_age_days: None,
            birth_weight_g: None,
            delivery_mode: None,
            apgar_1min: None,
            apgar_5min: None,
            birth_length_cm: None,
            birth_head_circumference_cm: None,
            blood_type_rh: None,
            prenatal_visits_count: None,
            prenatal_complications_note: None,
            perinatal_complications_note: None,
            nicu_stay_days: None,
            neonatal_jaundice: None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Condition {
    pub condition_id: String,
    pub patient_id: String,
    pub name: String,
    pub clinical_status: ConditionClinicalStatus,
    pub verification_status: ConditionVerificationStatus,
    pub source_type: SourceType,
    pub onset_date: Option<ClinicalDate>,
    pub abatement_date: Option<ClinicalDate>,
    #[serde(default)]
    pub icd10_code: Option<String>,
    #[serde(default)]
    pub icd10_display: Option<String>,
    pub correction_reason: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
    pub version: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Allergy {
    pub allergy_id: String,
    pub patient_id: String,
    pub substance: String,
    #[serde(rename = "type")]
    pub kind: AllergyType,
    pub reaction_description: Option<String>,
    #[serde(default)]
    pub reaction_severity: Option<AllergyReactionSeverity>,
    pub clinical_status: AllergyClinicalStatus,
    pub verification_status: AllergyVerificationStatus,
    pub source_type: SourceType,
    pub onset_date: Option<ClinicalDate>,
    pub last_occurrence_date: Option<ClinicalDate>,
    pub correction_reason: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
    pub version: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SectionReview {
    pub patient_id: String,
    pub section: ReviewSection,
    pub information_status: InformationStatus,
    pub source_type: Option<SourceType>,
    pub reviewed_by_user_id: Option<String>,
    pub reviewed_at: Option<String>,
    pub active_count: u64,
    pub version: i64,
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

pub fn validate_measurement(
    kind: MeasurementKind,
    value: Option<f64>,
    systolic: Option<f64>,
    diastolic: Option<f64>,
    unit: &str,
) -> Result<()> {
    let expected_unit = match kind {
        MeasurementKind::Weight => "kg",
        MeasurementKind::Temperature => "Cel",
        MeasurementKind::OxygenSaturation => "%",
        MeasurementKind::HeartRate => "/min",
        MeasurementKind::BloodPressure => "mm[Hg]",
        MeasurementKind::Length
        | MeasurementKind::Height
        | MeasurementKind::HeadCircumference
        | MeasurementKind::MidUpperArmCircumference
        | MeasurementKind::AbdominalCircumference
        | MeasurementKind::ThoracicCircumference
        | MeasurementKind::AnteriorFontanelle => "cm",
        MeasurementKind::RespiratoryRate => "/min",
    };

    if unit != expected_unit
        || !value.is_none_or(f64::is_finite)
        || !systolic.is_none_or(f64::is_finite)
        || !diastolic.is_none_or(f64::is_finite)
    {
        return Err(ClinicalError::validation());
    }

    let valid = if kind == MeasurementKind::BloodPressure {
        value.is_none()
            && systolic
                .into_iter()
                .chain(diastolic)
                .any(|v| (20.0..=300.0).contains(&v))
            && systolic
                .into_iter()
                .chain(diastolic)
                .all(|v| (20.0..=300.0).contains(&v))
    } else {
        systolic.is_none()
            && diastolic.is_none()
            && value.is_some_and(|v| {
                (match kind {
                    MeasurementKind::Weight => 0.01..=1000.0,
                    MeasurementKind::Temperature => 20.0..=45.0,
                    MeasurementKind::OxygenSaturation => 0.0..=100.0,
                    MeasurementKind::HeartRate => 1.0..=300.0,
                    // Same closed ranges as the API (domain/measurements.py RANGES).
                    MeasurementKind::Length => 20.0..=130.0,
                    MeasurementKind::Height => 45.0..=250.0,
                    MeasurementKind::HeadCircumference => 15.0..=80.0,
                    MeasurementKind::RespiratoryRate => 4.0..=120.0,
                    MeasurementKind::MidUpperArmCircumference => 5.0..=60.0,
                    MeasurementKind::AbdominalCircumference => 15.0..=200.0,
                    MeasurementKind::ThoracicCircumference => 15.0..=180.0,
                    MeasurementKind::AnteriorFontanelle => 0.0..=10.0,
                    MeasurementKind::BloodPressure => unreachable!(),
                })
                .contains(&v)
            })
    };

    if valid {
        Ok(())
    } else {
        Err(ClinicalError::validation())
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Encounter {
    pub encounter_id: String,
    pub patient_id: String,
    pub appointment_id: Option<String>,
    pub attending_professional_id: String,
    pub assistant_user_id: Option<String>,
    pub occurred_at: String,
    pub ended_at: Option<String>,
    pub captured_at_local: Option<String>,
    pub reason: Option<String>,
    pub reason_source_type: SourceType,
    pub history_present_illness: Option<String>,
    pub findings: Option<String>,
    pub assessment: Option<String>,
    pub indications: Option<String>,
    #[serde(default)]
    pub encounter_kind: Option<EncounterKind>,
    #[serde(default)]
    pub informant_contact_id: Option<String>,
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
    #[serde(default)]
    pub clinical_lock_status: Option<String>,
    #[serde(default)]
    pub closed_at: Option<String>,
    #[serde(default)]
    pub closed_by_user_id: Option<String>,
    pub record_status: RecordStatus,
    pub correction_reason: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
    pub version: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Note {
    pub note_id: String,
    pub patient_id: String,
    pub encounter_id: Option<String>,
    pub body: String,
    pub captured_at_local: Option<String>,
    #[serde(default)]
    pub is_adolescent_confidential: bool,
    pub record_status: RecordStatus,
    pub correction_reason: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
    pub version: i64,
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

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Antecedent {
    pub antecedent_id: String,
    pub patient_id: String,
    pub category: AntecedentCategory,
    pub content: String,
    pub encounter_id: Option<String>,
    pub related_person_description: Option<String>,
    pub occurrence_date: Option<ClinicalDate>,
    pub source_type: SourceType,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub captured_at_local: Option<String>,
    pub record_status: RecordStatus,
    pub correction_reason: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
    pub version: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Measurement {
    pub measurement_id: String,
    pub patient_id: String,
    pub encounter_id: Option<String>,
    pub kind: MeasurementKind,
    pub measured_at: String,
    pub captured_at_local: Option<String>,
    pub method: Option<String>,
    pub body_site: Option<String>,
    pub value: Option<f64>,
    pub systolic_value: Option<f64>,
    pub diastolic_value: Option<f64>,
    pub unit: String,
    pub record_status: RecordStatus,
    pub correction_reason: Option<String>,
    pub age_years: Option<u32>,
    pub age_as_of: String,
    pub patient_version: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
    pub version: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RecordKind {
    AdministeredHere,
    Reported,
    Unknown,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Immunization {
    pub immunization_id: String,
    pub patient_id: String,
    pub vaccine_name: String,
    pub occurrence_date: ClinicalDate,
    pub encounter_id: Option<String>,
    pub record_kind: RecordKind,
    pub source_type: SourceType,
    pub product_name: Option<String>,
    pub dose_description: Option<String>,
    pub lot_number: Option<String>,
    pub route: Option<String>,
    pub body_site: Option<String>,
    pub location_text: Option<String>,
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
    pub correction_reason: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
    pub version: i64,
}

pub fn validate_instant(value: &str) -> Result<()> {
    chrono::DateTime::parse_from_rfc3339(value)
        .map(|_| ())
        .map_err(|_| ClinicalError::validation())
}

pub(crate) fn now_rfc3339(clock: &impl crate::shared_kernel::Clock) -> String {
    chrono::DateTime::<chrono::Utc>::from(clock.now())
        .to_rfc3339_opts(chrono::SecondsFormat::Secs, true)
}
