//! Online-only individual analytics (Clinical Stage 3, F16): measurement
//! series and growth. These reads never touch SQLite, never fabricate a
//! current series offline, and never invent percentiles, WHO coverage, or
//! derived diagnoses. Typed DTOs validate every online response: unknown
//! fields and missing required (even nullable) keys are rejected, decimal
//! strings stay exact, and point order is preserved as returned.
use super::domain::{ClinicalError, Result};
use crate::components::sync::adapters::api::required_nullable;
use serde::{Deserialize, Serialize};

pub use crate::components::sync::adapters::remote_models::MeasurementKind;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum GrowthIndicator {
    WeightForAge,
    LengthHeightForAge,
    WeightForLength,
    BmiForAge,
    HeadCircumferenceForAge,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SeriesPointDto {
    pub measurement_kind: MeasurementKind,
    pub measured_at: String,
    pub unit: String,
    /// Decimal string exactly as returned; zero stays "0".
    #[serde(deserialize_with = "required_nullable")]
    pub value: Option<String>,
    /// Blood-pressure components; null for single-value kinds.
    #[serde(deserialize_with = "required_nullable")]
    pub systolic_value: Option<String>,
    #[serde(deserialize_with = "required_nullable")]
    pub diastolic_value: Option<String>,
    pub source_measurement_id: String,
    pub source_version: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SeriesResponseDto {
    pub patient_id: String,
    pub measurement_kind: MeasurementKind,
    /// Points in the order returned by the API; never re-sorted or completed.
    pub points: Vec<SeriesPointDto>,
    /// Independent of the page length: points may be fewer than total.
    pub total: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GrowthPointDto {
    pub measured_at: String,
    /// Decimal string exactly as returned.
    pub value: String,
    pub age_days: i64,
    #[serde(default)]
    pub corrected_age_days: Option<i64>,
    #[serde(default)]
    pub postmenstrual_weeks: Option<String>,
    pub x_value: String,
    pub x_unit: String,
    /// Optional reference data: absence and null stay distinguishable from a
    /// numeric string, and no percentile or band is derived locally.
    #[serde(default)]
    pub z_score: Option<String>,
    #[serde(default)]
    pub percentile: Option<String>,
    #[serde(default)]
    pub length_height_adjustment_cm: Option<String>,
    #[serde(default)]
    pub limit_explanation: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reference_code: Option<String>,
    pub source_measurement_id: String,
    pub source_version: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GrowthReferenceBandPointDto {
    pub x_value: String,
    pub x_unit: String,
    pub p3: String,
    pub p15: String,
    pub p50: String,
    pub p85: String,
    pub p97: String,
    pub sd_neg3: String,
    pub sd_neg2: String,
    pub sd_neg1: String,
    pub sd0: String,
    pub sd_pos1: String,
    pub sd_pos2: String,
    pub sd_pos3: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GrowthSignalDto {
    pub code: String,
    pub severity: String,
    pub message: String,
    #[serde(default)]
    pub measured_at: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GrowthResponseDto {
    pub patient_id: String,
    pub indicator: GrowthIndicator,
    #[serde(default)]
    pub reference_code: Option<String>,
    #[serde(default)]
    pub reference_version: Option<String>,
    #[serde(default)]
    pub reference_sha256: Option<String>,
    #[serde(default)]
    pub uses_corrected_age: bool,
    #[serde(default)]
    pub velocity_g_per_day: Option<String>,
    #[serde(default)]
    pub neonatology_module_active: Option<bool>,
    #[serde(default)]
    pub signals: Vec<GrowthSignalDto>,
    #[serde(default)]
    pub reference_bands: Vec<GrowthReferenceBandPointDto>,
    pub points: Vec<GrowthPointDto>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct VitalBoundEvaluationDto {
    pub measured_at: String,
    pub value: String,
    pub unit: String,
    pub age_group: String,
    pub reference_min: i64,
    pub reference_max: i64,
    pub status: String,
    pub severity: String,
    pub message: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PediatricBpEvaluationDto {
    pub measured_at: String,
    #[serde(default)]
    pub systolic_mmhg: Option<String>,
    #[serde(default)]
    pub diastolic_mmhg: Option<String>,
    #[serde(default)]
    pub map_mmhg: Option<String>,
    #[serde(default)]
    pub height_percentile_used: Option<String>,
    #[serde(default)]
    pub height_percentile_reference: Option<String>,
    #[serde(default)]
    pub p90_sbp: Option<String>,
    #[serde(default)]
    pub p90_dbp: Option<String>,
    #[serde(default)]
    pub p95_sbp: Option<String>,
    #[serde(default)]
    pub p95_dbp: Option<String>,
    #[serde(default)]
    pub reference_source: Option<String>,
    #[serde(default)]
    pub hypotension_threshold_sbp: Option<String>,
    #[serde(default)]
    pub hypotension_signal: bool,
    #[serde(default)]
    pub orientative_range_summary: Option<String>,
    pub category: String,
    pub severity: String,
    pub message: String,
    #[serde(default)]
    pub limit_explanation: Option<String>,
    #[serde(default)]
    pub reference_note: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PediatricVitalsResponseDto {
    pub patient_id: String,
    pub evaluated_on: String,
    #[serde(default)]
    pub age_days: Option<i64>,
    #[serde(default)]
    pub heart_rate: Option<VitalBoundEvaluationDto>,
    #[serde(default)]
    pub respiratory_rate: Option<VitalBoundEvaluationDto>,
    #[serde(default)]
    pub blood_pressure: Option<PediatricBpEvaluationDto>,
    pub reference_version: String,
    pub reference_sha256: String,
}

fn parse<T: serde::de::DeserializeOwned>(value: serde_json::Value) -> Result<T> {
    serde_json::from_value(value).map_err(|_| {
        ClinicalError::new(
            "INVALID_RESPONSE",
            "la respuesta analítica no cumple el contrato",
        )
    })
}

pub fn series_from_value(value: serde_json::Value) -> Result<SeriesResponseDto> {
    let series = parse::<SeriesResponseDto>(value)?;
    if series.total < 0 {
        return Err(ClinicalError::new(
            "INVALID_RESPONSE",
            "la respuesta analítica no cumple el contrato",
        ));
    }

    Ok(series)
}

pub fn growth_from_value(value: serde_json::Value) -> Result<GrowthResponseDto> {
    parse(value)
}

pub fn pediatric_vitals_from_value(value: serde_json::Value) -> Result<PediatricVitalsResponseDto> {
    parse(value)
}
