//! Pure local, non-blocking AAPD local anesthetic weight-based ceiling evaluator (`D41` / `4A`).
//! Operates 100% offline over local SQLite measurements without coupling to `vademecum`.

use super::application::{ClinicalRecords, Section};
use super::domain::{ClinicalError, MeasurementKind, Result, age_on};
use crate::components::identity::domain::ClinicalLevel;
use crate::shared_kernel::Clock;
use chrono::{DateTime, Duration, NaiveDate, Utc};
use serde::{Deserialize, Serialize};

pub const AAPD_ANESTHETIC_REFERENCE_CODE: &str = "AAPD-LA-CEILING";
pub const AAPD_ANESTHETIC_REFERENCE_VERSION: &str = "AAPD-2025-ref";
pub const DEFAULT_CARTRIDGE_VOLUME_ML: f64 = 1.8;
const STALE_WEIGHT_DAYS: i64 = 180;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum AnestheticAgentCode {
    #[serde(rename = "lidocaine_2")]
    Lidocaine2,
    #[serde(rename = "articaine_4")]
    Articaine4,
    #[serde(rename = "mepivacaine_2")]
    Mepivacaine2,
    #[serde(rename = "mepivacaine_3")]
    Mepivacaine3,
    #[serde(rename = "prilocaine_4")]
    Prilocaine4,
    #[serde(rename = "bupivacaine_0_5")]
    Bupivacaine05,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum WeightSource {
    Measured,
    Override,
    Missing,
}

struct AnestheticSpec {
    agent_code: AnestheticAgentCode,
    display_name: &'static str,
    concentration_percent: &'static str,
    mg_per_ml_x100: i64,
    max_mg_per_kg_x100: i64,
    absolute_max_mg_x100: i64,
    min_age_precaution_years: Option<u32>,
    age_precaution_message: Option<&'static str>,
}

const AAPD_CATALOG: &[AnestheticSpec] = &[
    AnestheticSpec {
        agent_code: AnestheticAgentCode::Lidocaine2,
        display_name: "Lidocaína 2%",
        concentration_percent: "2.0",
        mg_per_ml_x100: 2_000,
        max_mg_per_kg_x100: 440,
        absolute_max_mg_x100: 30_000,
        min_age_precaution_years: None,
        age_precaution_message: None,
    },
    AnestheticSpec {
        agent_code: AnestheticAgentCode::Articaine4,
        display_name: "Articaína 4%",
        concentration_percent: "4.0",
        mg_per_ml_x100: 4_000,
        max_mg_per_kg_x100: 700,
        absolute_max_mg_x100: 50_000,
        min_age_precaution_years: Some(4),
        age_precaution_message: Some(
            "Precaución AAPD: uso de articaína no recomendado de rutina en menores de 4 años.",
        ),
    },
    AnestheticSpec {
        agent_code: AnestheticAgentCode::Mepivacaine2,
        display_name: "Mepivacaína 2%",
        concentration_percent: "2.0",
        mg_per_ml_x100: 2_000,
        max_mg_per_kg_x100: 440,
        absolute_max_mg_x100: 30_000,
        min_age_precaution_years: None,
        age_precaution_message: None,
    },
    AnestheticSpec {
        agent_code: AnestheticAgentCode::Mepivacaine3,
        display_name: "Mepivacaína 3%",
        concentration_percent: "3.0",
        mg_per_ml_x100: 3_000,
        max_mg_per_kg_x100: 440,
        absolute_max_mg_x100: 30_000,
        min_age_precaution_years: None,
        age_precaution_message: None,
    },
    AnestheticSpec {
        agent_code: AnestheticAgentCode::Prilocaine4,
        display_name: "Prilocaína 4%",
        concentration_percent: "4.0",
        mg_per_ml_x100: 4_000,
        max_mg_per_kg_x100: 600,
        absolute_max_mg_x100: 40_000,
        min_age_precaution_years: None,
        age_precaution_message: None,
    },
    AnestheticSpec {
        agent_code: AnestheticAgentCode::Bupivacaine05,
        display_name: "Bupivacaína 0.5%",
        concentration_percent: "0.5",
        mg_per_ml_x100: 500,
        max_mg_per_kg_x100: 130,
        absolute_max_mg_x100: 9_000,
        min_age_precaution_years: Some(12),
        age_precaution_message: Some(
            "Precaución AAPD: bupivacaína no recomendada de rutina en menores de 12 años por riesgo de lesión de tejidos blandos.",
        ),
    },
];

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DentalAnestheticCeilingQuery {
    #[serde(default)]
    pub weight_kg_override: Option<String>,
    #[serde(default)]
    pub cartridge_volume_ml: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DentalAnestheticAgentCeiling {
    pub agent_code: AnestheticAgentCode,
    pub display_name: String,
    pub concentration_percent: String,
    pub mg_per_ml: String,
    pub mg_per_cartridge: String,
    pub max_mg_per_kg: String,
    pub absolute_max_mg: String,
    pub weight_based_max_mg: String,
    pub effective_max_mg: String,
    pub max_cartridges_exact: String,
    pub max_cartridges_safe_floor: String,
    pub age_precaution: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DentalAnestheticCeilingResult {
    pub patient_id: String,
    pub evaluated_at: String,
    pub evaluated_locally: bool,
    pub non_blocking: bool,
    pub reference_code: String,
    pub reference_version: String,
    pub cartridge_volume_ml: String,
    pub weight_kg_used: Option<String>,
    pub weight_measured_at: Option<String>,
    pub weight_source: WeightSource,
    pub patient_age_years: Option<u32>,
    pub missing_read_sections: Vec<String>,
    pub warnings: Vec<String>,
    pub agents: Vec<DentalAnestheticAgentCeiling>,
}

fn parse_decimal_x10000(raw: &str) -> Result<i128> {
    let normalized = raw.trim().replace(',', ".");
    if normalized.is_empty() || normalized.starts_with('-') || normalized.starts_with('+') {
        return Err(ClinicalError::validation());
    }
    let mut parts = normalized.split('.');
    let int_part = parts.next().unwrap_or("");
    let frac_part = parts.next();
    if parts.next().is_some()
        || (int_part.is_empty() && frac_part.is_none_or(str::is_empty))
        || !int_part.chars().all(|c| c.is_ascii_digit())
    {
        return Err(ClinicalError::validation());
    }
    let frac_str = frac_part.unwrap_or("");
    if !frac_str.chars().all(|c| c.is_ascii_digit()) || frac_str.len() > 4 {
        return Err(ClinicalError::validation());
    }
    let int_val: i128 = if int_part.is_empty() {
        0
    } else {
        int_part.parse().map_err(|_| ClinicalError::validation())?
    };
    let mut frac_padded = String::from(frac_str);
    while frac_padded.len() < 4 {
        frac_padded.push('0');
    }
    let frac_val: i128 = frac_padded
        .parse()
        .map_err(|_| ClinicalError::validation())?;
    let scaled = int_val
        .checked_mul(10_000)
        .and_then(|v| v.checked_add(frac_val))
        .ok_or_else(ClinicalError::validation)?;
    if scaled <= 0 {
        return Err(ClinicalError::validation());
    }
    Ok(scaled)
}

fn format_x100(value: i64) -> String {
    let whole = value / 100;
    let frac = (value % 100).abs();
    format!("{whole}.{frac:02}")
}

fn format_trim_x100(value: i64) -> String {
    if value % 100 == 0 {
        format!("{}", value / 100)
    } else if value % 10 == 0 {
        format!("{}.{}", value / 100, (value % 100) / 10)
    } else {
        format_x100(value)
    }
}

fn format_trim_x10000(value: i128) -> String {
    let whole = value / 10_000;
    let frac = (value % 10_000).abs();
    if frac == 0 {
        format!("{whole}")
    } else {
        let mut s = format!("{whole}.{frac:04}");
        while s.ends_with('0') {
            s.pop();
        }
        s
    }
}

fn div_round_half_up_x100_from_1e6(value_x1e6: i128) -> i64 {
    ((value_x1e6 + 5_000) / 10_000) as i64
}

pub fn evaluate_dental_anesthetic_ceiling(
    patient_id: &str,
    evaluated_at: DateTime<Utc>,
    latest_weight_kg: Option<f64>,
    latest_weight_measured_at: Option<&str>,
    patient_age_years: Option<u32>,
    missing_read_sections: &[String],
    query: &DentalAnestheticCeilingQuery,
) -> Result<DentalAnestheticCeilingResult> {
    let cartridge_vol_x10000: i128 = match query.cartridge_volume_ml.as_deref() {
        Some(raw) => {
            let v = parse_decimal_x10000(raw)?;
            if !(5_000..=50_000).contains(&v) {
                return Err(ClinicalError::validation());
            }
            v
        }
        None => 18_000,
    };

    let override_kg_x10000 = match query.weight_kg_override.as_deref() {
        Some(raw) => {
            let w = parse_decimal_x10000(raw)?;
            if w <= 0 || w > 3_000_000 {
                return Err(ClinicalError::validation());
            }
            Some(w)
        }
        None => None,
    };

    let mut warnings = Vec::new();
    let (weight_source, weight_x10000, weight_measured_at) = if let Some(ov) = override_kg_x10000 {
        warnings.push(
            "Se utiliza peso manual de referencia para el cálculo; no sustituye el registro clínico de mediciones."
                .to_owned(),
        );
        (WeightSource::Override, Some(ov), None)
    } else if let Some(w) = latest_weight_kg.filter(|v| v.is_finite() && *v > 0.0) {
        let w_x10000 = (w * 10_000.0).round() as i128;
        if w_x10000 <= 0 {
            if missing_read_sections.iter().any(|s| s == "measurements") {
                warnings.push(
                    "Sin permiso de lectura en mediciones; ingrese un peso manual de referencia para estimar el tope AAPD."
                        .to_owned(),
                );
            } else {
                warnings.push(
                    "No existe un peso válido registrado para el paciente; registre el peso o indique un peso manual de referencia."
                        .to_owned(),
                );
            }
            (WeightSource::Missing, None, None)
        } else {
            if let Some(measured_str) = latest_weight_measured_at
                && let Ok(measured_dt) = DateTime::parse_from_rfc3339(measured_str)
                && evaluated_at.signed_duration_since(measured_dt.with_timezone(&Utc))
                    > Duration::days(STALE_WEIGHT_DAYS)
            {
                warnings.push(
                    "El último peso registrado tiene más de 180 días; confirme el peso actual del paciente."
                        .to_owned(),
                );
            }
            (
                WeightSource::Measured,
                Some(w_x10000),
                latest_weight_measured_at.map(str::to_owned),
            )
        }
    } else {
        if missing_read_sections.iter().any(|s| s == "measurements") {
            warnings.push(
                "Sin permiso de lectura en mediciones; ingrese un peso manual de referencia para estimar el tope AAPD."
                    .to_owned(),
            );
        } else {
            warnings.push(
                "No existe un peso válido registrado para el paciente; registre el peso o indique un peso manual de referencia."
                    .to_owned(),
            );
        }
        (WeightSource::Missing, None, None)
    };

    let mut agents = Vec::new();
    if let Some(w_x10000) = weight_x10000 {
        for spec in AAPD_CATALOG {
            let raw_mg_per_cartridge_x1e6 = i128::from(spec.mg_per_ml_x100) * cartridge_vol_x10000;
            let raw_weight_based_max_x1e6 = w_x10000 * i128::from(spec.max_mg_per_kg_x100);
            let raw_effective_max_x1e6 =
                raw_weight_based_max_x1e6.min(i128::from(spec.absolute_max_mg_x100) * 10_000);

            let mg_per_cartridge_x100 = div_round_half_up_x100_from_1e6(raw_mg_per_cartridge_x1e6);
            let weight_based_max_x100 = (raw_weight_based_max_x1e6 / 10_000) as i64;
            let effective_max_x100 = (raw_effective_max_x1e6 / 10_000) as i64;
            let max_cartridges_exact_x100 =
                ((raw_effective_max_x1e6 * 100) / raw_mg_per_cartridge_x1e6) as i64;
            // Conservative quarter-cartridge floor from unrounded exact numerator/denominator
            let quarters = (raw_effective_max_x1e6 * 4) / raw_mg_per_cartridge_x1e6;
            let max_cartridges_safe_floor_x100 = (quarters * 25) as i64;

            let age_precaution = match (spec.min_age_precaution_years, patient_age_years) {
                (Some(limit), Some(age)) if age < limit => {
                    spec.age_precaution_message.map(str::to_owned)
                }
                _ => None,
            };

            agents.push(DentalAnestheticAgentCeiling {
                agent_code: spec.agent_code,
                display_name: spec.display_name.to_owned(),
                concentration_percent: spec.concentration_percent.to_owned(),
                mg_per_ml: format_trim_x100(spec.mg_per_ml_x100),
                mg_per_cartridge: format_x100(mg_per_cartridge_x100),
                max_mg_per_kg: format_trim_x100(spec.max_mg_per_kg_x100),
                absolute_max_mg: format_trim_x100(spec.absolute_max_mg_x100),
                weight_based_max_mg: format_x100(weight_based_max_x100),
                effective_max_mg: format_x100(effective_max_x100),
                max_cartridges_exact: format_x100(max_cartridges_exact_x100),
                max_cartridges_safe_floor: format_x100(max_cartridges_safe_floor_x100),
                age_precaution,
            });
        }
    }

    let cartridge_vol_x100 = div_round_half_up_x100_from_1e6(cartridge_vol_x10000 * 100);
    Ok(DentalAnestheticCeilingResult {
        patient_id: patient_id.to_owned(),
        evaluated_at: evaluated_at.to_rfc3339(),
        evaluated_locally: true,
        non_blocking: true,
        reference_code: AAPD_ANESTHETIC_REFERENCE_CODE.to_owned(),
        reference_version: AAPD_ANESTHETIC_REFERENCE_VERSION.to_owned(),
        cartridge_volume_ml: format_x100(cartridge_vol_x100),
        weight_kg_used: weight_x10000.map(format_trim_x10000),
        weight_measured_at,
        weight_source,
        patient_age_years,
        missing_read_sections: list_or_copy(missing_read_sections),
        warnings,
        agents,
    })
}

fn list_or_copy(items: &[String]) -> Vec<String> {
    items.to_vec()
}

impl ClinicalRecords<'_> {
    pub fn evaluate_local_dental_anesthetic_ceiling(
        &self,
        patient_id: &str,
        query: &DentalAnestheticCeilingQuery,
        clock: &dyn Clock,
    ) -> Result<DentalAnestheticCeilingResult> {
        self.authorize(Section::SpecialtyTemplates, ClinicalLevel::Read)?;
        let (birth_date_str, _) = self.patient_reference(patient_id)?;
        let evaluated_at: DateTime<Utc> = clock.now().into();
        let tz = super::adapters::outbound::read_account_time_zone(
            self.connection,
            &self.access.context,
        )
        .ok()
        .flatten();
        let today: NaiveDate = jiff::Timestamp::from_second(evaluated_at.timestamp())
            .map(|ts| crate::shared_kernel::clock::civil_date_in_tz(ts, tz.as_deref()))
            .unwrap_or_else(|_| evaluated_at.date_naive());
        let patient_age_years = match birth_date_str.as_deref() {
            Some(raw) => age_on(Some(raw), today).unwrap_or(None),
            None => None,
        };

        let mut missing_read_sections = Vec::new();
        let mut latest_weight_kg = None;
        let mut latest_weight_measured_at: Option<String> = None;

        if self
            .authorize(Section::Measurements, ClinicalLevel::Read)
            .is_ok()
        {
            if let Some(latest) = self
                .measurements(patient_id, MeasurementKind::Weight)?
                .into_iter()
                .filter(|m| m.value.is_some_and(|v| v > 0.0))
                .max_by(|a, b| {
                    let ta = DateTime::parse_from_rfc3339(&a.measured_at)
                        .ok()
                        .map(|dt| dt.with_timezone(&Utc));
                    let tb = DateTime::parse_from_rfc3339(&b.measured_at)
                        .ok()
                        .map(|dt| dt.with_timezone(&Utc));
                    ta.cmp(&tb)
                        .then_with(|| a.measured_at.cmp(&b.measured_at))
                        .then_with(|| a.measurement_id.cmp(&b.measurement_id))
                })
            {
                latest_weight_kg = latest.value;
                latest_weight_measured_at = Some(latest.measured_at);
            }
        } else {
            missing_read_sections.push("measurements".to_owned());
        }

        evaluate_dental_anesthetic_ceiling(
            patient_id,
            evaluated_at,
            latest_weight_kg,
            latest_weight_measured_at.as_deref(),
            patient_age_years,
            &missing_read_sections,
            query,
        )
    }
}
