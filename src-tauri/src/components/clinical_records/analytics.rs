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
    pub age_months: i64,
    /// Optional reference data: absence and null stay distinguishable from a
    /// numeric string, and no percentile or band is derived locally.
    #[serde(deserialize_with = "required_nullable")]
    pub z_score: Option<String>,
    #[serde(deserialize_with = "required_nullable")]
    pub limit_explanation: Option<String>,
    pub source_measurement_id: String,
    pub source_version: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GrowthResponseDto {
    pub patient_id: String,
    pub indicator: GrowthIndicator,
    pub points: Vec<GrowthPointDto>,
    #[serde(deserialize_with = "required_nullable")]
    pub reference_version: Option<String>,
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
