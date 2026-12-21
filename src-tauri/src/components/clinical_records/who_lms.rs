//! Verified offline WHO 2006 & WHO 2007 LMS evaluator (D32 / SC-O06).
//! Uses the exact same official tables, SHA-256 verification, 0.7 cm conversion,
//! <37w corrected age (<=730d), and |Z|>3 SD23 linear adjustment as nightingale-api.

use super::{
    analytics::{
        GrowthIndicator, GrowthPointDto, GrowthResponseDto, GrowthSignalDto,
        PediatricBpEvaluationDto, PediatricVitalsResponseDto, VitalBoundEvaluationDto,
    },
    application::{ClinicalRecords, Section, read_entity},
    domain::{ClinicalError, ClinicalProfile, Measurement, MeasurementKind, Result, SexAtBirth},
};
use crate::components::identity::domain::ClinicalLevel;
use chrono::{Datelike, NaiveDate, Utc};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{collections::BTreeMap, sync::OnceLock};

pub const WHO_LMS_VERSION: &str = "who2006-who2007-lms-20261211";
pub const WHO_LMS_DATASET_SHA256: &str =
    "babc7244de29a778656d4d13ea026d32fb26ea2d0654ca8a6ee73b192e3d9418";
pub const AAP2017_BP_VERSION: &str = "AAP-2017-CPG";
pub const AAP2017_BP_DATASET_SHA256: &str =
    "61a9ad00faba8cb3bed0210fce31cd66e765992a9e7fcf015ecac857d4f997a7";

const WHO2006_MAX_AGE_DAYS: i64 = 1826;
const WHO2006_RECUMBENT_MAX_DAYS: i64 = 730;
const WHO_DAYS_PER_MONTH: f64 = 30.4375;

#[derive(Debug, Clone, Copy)]
struct Lms {
    l: f64,
    m: f64,
    s: f64,
}

struct WhoDataset {
    who2006_days: BTreeMap<(&'static str, u8, i64), Lms>,
    who2006_lenhei: BTreeMap<(u8, u8, i64), Lms>, // (mode 0=L 1=H, sex 1/2, tenths_cm)
    who2007_months: BTreeMap<(&'static str, u8, i64), Lms>,
}

const RAW_FILES: [(&str, &[u8]); 9] = [
    (
        "weianthro.txt",
        include_bytes!("../../../data/who_lms/weianthro.txt"),
    ),
    (
        "lenanthro.txt",
        include_bytes!("../../../data/who_lms/lenanthro.txt"),
    ),
    (
        "bmianthro.txt",
        include_bytes!("../../../data/who_lms/bmianthro.txt"),
    ),
    (
        "hcanthro.txt",
        include_bytes!("../../../data/who_lms/hcanthro.txt"),
    ),
    (
        "wflanthro.txt",
        include_bytes!("../../../data/who_lms/wflanthro.txt"),
    ),
    (
        "wfhanthro.txt",
        include_bytes!("../../../data/who_lms/wfhanthro.txt"),
    ),
    (
        "wfawho2007.txt",
        include_bytes!("../../../data/who_lms/wfawho2007.txt"),
    ),
    (
        "hfawho2007.txt",
        include_bytes!("../../../data/who_lms/hfawho2007.txt"),
    ),
    (
        "bfawho2007.txt",
        include_bytes!("../../../data/who_lms/bfawho2007.txt"),
    ),
];

fn hex_sha256(bytes: &[u8]) -> String {
    let digest = Sha256::digest(bytes);
    let mut out = String::with_capacity(64);
    for b in digest {
        use std::fmt::Write as _;
        let _ = write!(&mut out, "{b:02x}");
    }
    out
}

fn dataset() -> Result<&'static WhoDataset> {
    static DATASET: OnceLock<std::result::Result<WhoDataset, String>> = OnceLock::new();
    let res = DATASET.get_or_init(|| {
        let manifest: Value =
            serde_json::from_str(include_str!("../../../data/who_lms/manifest.json"))
                .map_err(|_| "Manifiesto LMS OMS inválido".to_owned())?;
        let mut hashes = BTreeMap::new();
        for (name, bytes) in RAW_FILES {
            let expected = manifest["files"][name]["sha256"]
                .as_str()
                .ok_or_else(|| format!("Falta huella de {name}"))?;
            let actual = hex_sha256(bytes);
            if actual != expected {
                return Err(format!("SHA-256 inválido para {name}"));
            }
            hashes.insert(name, actual);
        }
        let mut combined = Sha256::new();
        for (name, sha) in hashes {
            combined.update(format!("{name}\0{sha}\n").as_bytes());
        }
        let combined_hex = {
            let d = combined.finalize();
            let mut s = String::with_capacity(64);
            for b in d {
                use std::fmt::Write as _;
                let _ = write!(&mut s, "{b:02x}");
            }
            s
        };
        if combined_hex != WHO_LMS_DATASET_SHA256 {
            return Err("SHA-256 global del dataset OMS inválido".to_owned());
        }

        let mut who2006_days = BTreeMap::new();
        let mut who2006_lenhei = BTreeMap::new();
        let mut who2007_months = BTreeMap::new();

        for (name, indicator) in [
            ("weianthro.txt", "weight_for_age"),
            ("lenanthro.txt", "length_height_for_age"),
            ("bmianthro.txt", "bmi_for_age"),
            ("hcanthro.txt", "head_circumference_for_age"),
        ] {
            let text = std::str::from_utf8(RAW_FILES.iter().find(|(n, _)| *n == name).unwrap().1)
                .map_err(|_| "UTF-8 inválido")?;
            for line in text.lines().skip(1).filter(|l| !l.trim().is_empty()) {
                let c: Vec<&str> = line.split('\t').collect();
                let sex: u8 = c[0].parse().map_err(|_| "sex")?;
                let age: i64 = c[1].parse().map_err(|_| "age")?;
                who2006_days.insert(
                    (indicator, sex, age),
                    Lms {
                        l: c[2].parse().map_err(|_| "l")?,
                        m: c[3].parse().map_err(|_| "m")?,
                        s: c[4].parse().map_err(|_| "s")?,
                    },
                );
            }
        }

        for (name, mode) in [("wflanthro.txt", 0u8), ("wfhanthro.txt", 1u8)] {
            let text = std::str::from_utf8(RAW_FILES.iter().find(|(n, _)| *n == name).unwrap().1)
                .map_err(|_| "UTF-8 inválido")?;
            for line in text.lines().skip(1).filter(|l| !l.trim().is_empty()) {
                let c: Vec<&str> = line.split('\t').collect();
                let sex: u8 = c[0].parse().map_err(|_| "sex")?;
                let cm: f64 = c[1].parse().map_err(|_| "cm")?;
                let tenths = (cm * 10.0).round() as i64;
                who2006_lenhei.insert(
                    (mode, sex, tenths),
                    Lms {
                        l: c[2].parse().map_err(|_| "l")?,
                        m: c[3].parse().map_err(|_| "m")?,
                        s: c[4].parse().map_err(|_| "s")?,
                    },
                );
            }
        }

        for (name, indicator) in [
            ("wfawho2007.txt", "weight_for_age"),
            ("hfawho2007.txt", "length_height_for_age"),
            ("bfawho2007.txt", "bmi_for_age"),
        ] {
            let text = std::str::from_utf8(RAW_FILES.iter().find(|(n, _)| *n == name).unwrap().1)
                .map_err(|_| "UTF-8 inválido")?;
            for line in text.lines().skip(1).filter(|l| !l.trim().is_empty()) {
                let c: Vec<&str> = line.split('\t').collect();
                let sex: u8 = c[0].parse().map_err(|_| "sex")?;
                let m_int: i64 = c[1].parse().map_err(|_| "month")?;
                who2007_months.insert(
                    (indicator, sex, m_int),
                    Lms {
                        l: c[2].parse().map_err(|_| "l")?,
                        m: c[3].parse().map_err(|_| "m")?,
                        s: c[4].parse().map_err(|_| "s")?,
                    },
                );
            }
        }

        Ok(WhoDataset {
            who2006_days,
            who2006_lenhei,
            who2007_months,
        })
    });
    res.as_ref()
        .map_err(|msg| ClinicalError::new("INTERNAL_ERROR", msg))
}

fn corrected_age_days(age_days: i64, ga_weeks: Option<u8>, ga_days: Option<u8>) -> Option<i64> {
    let weeks = ga_weeks?;
    if weeks >= 37 || age_days > WHO2006_RECUMBENT_MAX_DAYS {
        return None;
    }
    let total = i64::from(weeks) * 7 + i64::from(ga_days.unwrap_or(0));
    Some(age_days - (280 - total))
}

fn adjust_lenhei_cm(cm: f64, kind: MeasurementKind, eff_days: i64) -> (f64, Option<f64>) {
    if eff_days <= WHO2006_RECUMBENT_MAX_DAYS && kind == MeasurementKind::Height {
        (cm + 0.7, Some(0.7))
    } else if eff_days > WHO2006_RECUMBENT_MAX_DAYS && kind == MeasurementKind::Length {
        (cm - 0.7, Some(-0.7))
    } else {
        (cm, None)
    }
}

fn z_score(value: f64, lms: Lms, adjusted: bool) -> f64 {
    let raw = if lms.l == 0.0 {
        (value / lms.m).ln() / lms.s
    } else {
        ((value / lms.m).powf(lms.l) - 1.0) / (lms.l * lms.s)
    };
    if !adjusted {
        return raw;
    }
    let calc_sd = |sd: f64| -> f64 {
        if lms.l == 0.0 {
            lms.m * (lms.s * sd).exp()
        } else {
            lms.m * (1.0 + lms.l * lms.s * sd).powf(1.0 / lms.l)
        }
    };
    if raw > 3.0 {
        let sd3 = calc_sd(3.0);
        let sd23 = sd3 - calc_sd(2.0);
        3.0 + (value - sd3) / sd23
    } else if raw < -3.0 {
        let sd3 = calc_sd(-3.0);
        let sd23 = calc_sd(-2.0) - sd3;
        -3.0 + (value - sd3) / sd23
    } else {
        raw
    }
}

/// Standard normal CDF accurate to <1.5e-7 (Abramowitz & Stegun 26.2.17).
fn normal_percentile(z: f64) -> f64 {
    let abs_z = z.abs();
    let t = 1.0 / (1.0 + 0.2316419 * abs_z);
    let poly = t
        * (0.319381530
            + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
    let pdf = (-0.5 * abs_z * abs_z).exp() / (2.0 * std::f64::consts::PI).sqrt();
    let p = if z >= 0.0 {
        1.0 - pdf * poly
    } else {
        pdf * poly
    };
    (p * 100.0).clamp(0.0, 100.0)
}

fn interp(a: Lms, b: Lms, f: f64) -> Lms {
    Lms {
        l: a.l + f * (b.l - a.l),
        m: a.m + f * (b.m - a.m),
        s: a.s + f * (b.s - a.s),
    }
}

fn select_partner(candidates: &[Measurement], eff_days: i64) -> &Measurement {
    let expected = if eff_days <= WHO2006_RECUMBENT_MAX_DAYS {
        MeasurementKind::Length
    } else {
        MeasurementKind::Height
    };
    candidates
        .iter()
        .filter(|m| m.kind == expected)
        .max_by(|a, b| a.measured_at.cmp(&b.measured_at))
        .unwrap_or_else(|| {
            candidates
                .iter()
                .max_by(|a, b| a.measured_at.cmp(&b.measured_at))
                .unwrap()
        })
}

pub fn compute_local_growth(
    records: &ClinicalRecords<'_>,
    patient_id: &str,
    indicator: GrowthIndicator,
) -> Result<GrowthResponseDto> {
    records.authorize(Section::Measurements, ClinicalLevel::Read)?;
    let ds = dataset()?;
    let (birth_date_str, _) = records.patient_reference(patient_id)?;
    let profile = if records
        .authorize(Section::Profile, ClinicalLevel::Read)
        .is_ok()
    {
        let profile_view = read_entity(
            records.connection,
            &records.access.context,
            Section::Profile,
            patient_id,
        )?;
        profile_view
            .visible()
            .map(|state| serde_json::from_value::<ClinicalProfile>(state.clone()))
            .transpose()
            .map_err(|_| ClinicalError::validation())?
    } else {
        None
    };

    let birth_date = birth_date_str
        .as_deref()
        .and_then(|s| NaiveDate::parse_from_str(s, "%Y-%m-%d").ok());
    let sex_code: Option<u8> = match profile.as_ref().and_then(|p| p.sex_at_birth) {
        Some(SexAtBirth::Male) => Some(1),
        Some(SexAtBirth::Female) => Some(2),
        _ => None,
    };
    let ga_weeks = profile.as_ref().and_then(|p| p.gestational_age_weeks);
    let ga_days = profile.as_ref().and_then(|p| p.gestational_age_days);

    let valid_of = |kind: MeasurementKind| -> Result<Vec<Measurement>> {
        Ok(records
            .measurements(patient_id, kind)?
            .into_iter()
            .filter(|m| m.value.is_some())
            .collect())
    };

    let mut lenhei_by_date: BTreeMap<String, Vec<Measurement>> = BTreeMap::new();
    let primary_rows = match indicator {
        GrowthIndicator::WeightForAge => valid_of(MeasurementKind::Weight)?,
        GrowthIndicator::HeadCircumferenceForAge => valid_of(MeasurementKind::HeadCircumference)?,
        GrowthIndicator::LengthHeightForAge => {
            let mut all = valid_of(MeasurementKind::Length)?;
            all.extend(valid_of(MeasurementKind::Height)?);
            all.sort_by(|a, b| {
                a.measured_at
                    .cmp(&b.measured_at)
                    .then(a.measurement_id.cmp(&b.measurement_id))
            });
            all
        }
        GrowthIndicator::WeightForLength | GrowthIndicator::BmiForAge => {
            for m in valid_of(MeasurementKind::Length)?
                .into_iter()
                .chain(valid_of(MeasurementKind::Height)?)
            {
                let day = m.measured_at.chars().take(10).collect::<String>();
                lenhei_by_date.entry(day).or_default().push(m);
            }
            valid_of(MeasurementKind::Weight)?
        }
    };

    let mut points = Vec::new();
    let mut seen_ref_codes: std::collections::BTreeSet<String> = std::collections::BTreeSet::new();

    for row in primary_rows {
        let val = row.value.unwrap();
        let measured_day: String = row.measured_at.chars().take(10).collect();
        let measured_date = NaiveDate::parse_from_str(&measured_day, "%Y-%m-%d").ok();
        let age_days = match (birth_date, measured_date) {
            (Some(b), Some(m)) => Some((m - b).num_days()),
            _ => None,
        };

        if age_days.is_none_or(|d| d < 0) || sex_code.is_none() {
            let d = age_days.unwrap_or(0).max(0);
            points.push(GrowthPointDto {
                measured_at: measured_day,
                value: format!("{val}"),
                age_days: d,
                corrected_age_days: None,
                x_value: d.to_string(),
                x_unit: "days".into(),
                z_score: None,
                percentile: None,
                length_height_adjustment_cm: None,
                limit_explanation: Some(
                    "Falta nacimiento o sexo al nacer; no se aplica referencia.".into(),
                ),
                reference_code: None,
                source_measurement_id: row.measurement_id,
                source_version: row.version,
            });
            continue;
        }

        let age_days = age_days.unwrap();
        let sex = sex_code.unwrap();
        let corr = corrected_age_days(age_days, ga_weeks, ga_days);
        let eff_days = corr.unwrap_or(age_days);

        if eff_days < 0 {
            points.push(GrowthPointDto {
                measured_at: measured_day,
                value: format!("{val}"),
                age_days,
                corrected_age_days: corr,
                x_value: eff_days.to_string(),
                x_unit: "days".into(),
                z_score: None,
                percentile: None,
                length_height_adjustment_cm: None,
                limit_explanation: Some(
                    "Edad gestacional corregida menor a 0 días; no se extrapola.".into(),
                ),
                reference_code: None,
                source_measurement_id: row.measurement_id,
                source_version: row.version,
            });
            continue;
        }

        let mut adj_cm: Option<f64> = None;
        let mut target_val = val;
        let mut x_value = eff_days.to_string();
        let mut x_unit = "days".to_owned();
        let mut point_value = format!("{val}");
        let mut limit: Option<String> = None;
        let mut lms: Option<Lms> = None;
        let mut used_code = "who2006";

        match indicator {
            GrowthIndicator::WeightForLength | GrowthIndicator::BmiForAge => {
                if let Some(cands) = lenhei_by_date.get(&measured_day) {
                    let partner = select_partner(cands, eff_days);
                    let (adjusted_cm, adj) =
                        adjust_lenhei_cm(partner.value.unwrap(), partner.kind, eff_days);
                    adj_cm = adj;
                    if indicator == GrowthIndicator::WeightForLength {
                        x_value = format!("{adjusted_cm:.1}");
                        x_unit = "cm".into();
                        if eff_days <= WHO2006_MAX_AGE_DAYS {
                            let mode = if eff_days <= WHO2006_RECUMBENT_MAX_DAYS {
                                0
                            } else {
                                1
                            };
                            let (min_cm, max_cm) = if mode == 0 {
                                (45.0, 110.0)
                            } else {
                                (65.0, 120.0)
                            };
                            if adjusted_cm >= min_cm && adjusted_cm <= max_cm {
                                let scaled = adjusted_cm * 10.0;
                                let low = scaled.floor() as i64;
                                let frac = scaled - (low as f64);
                                lms = ds.who2006_lenhei.get(&(mode, sex, low)).and_then(|a| {
                                    if frac == 0.0 {
                                        Some(*a)
                                    } else {
                                        ds.who2006_lenhei
                                            .get(&(mode, sex, low + 1))
                                            .map(|b| interp(*a, *b, frac))
                                    }
                                });
                            }
                            if lms.is_none() {
                                limit = Some(format!(
                                    "Longitud/talla fuera del rango publicado ({min_cm}–{max_cm} cm); no se extrapola."
                                ));
                            }
                        } else {
                            limit = Some(format!(
                                "Edad fuera del rango publicado (0–{WHO2006_MAX_AGE_DAYS} días); no se extrapola."
                            ));
                        }
                    } else {
                        let m = adjusted_cm / 100.0;
                        let bmi = val / (m * m);
                        target_val = bmi;
                        point_value = format!("{bmi:.4}");
                        if eff_days <= WHO2006_MAX_AGE_DAYS {
                            lms = ds
                                .who2006_days
                                .get(&("bmi_for_age", sex, eff_days))
                                .copied();
                        } else {
                            used_code = "who2007";
                            let age_m = (eff_days as f64) / WHO_DAYS_PER_MONTH;
                            if (60.0..=228.0).contains(&age_m) {
                                let low = age_m.floor() as i64;
                                let frac = age_m - (low as f64);
                                lms = ds.who2007_months.get(&("bmi_for_age", sex, low)).and_then(
                                    |a| {
                                        if frac == 0.0 {
                                            Some(*a)
                                        } else {
                                            ds.who2007_months
                                                .get(&("bmi_for_age", sex, low + 1))
                                                .map(|b| interp(*a, *b, frac))
                                        }
                                    },
                                );
                            } else {
                                limit = Some(
                                    "Edad fuera del rango publicado (60–228 meses); no se extrapola."
                                        .into(),
                                );
                            }
                        }
                    }
                } else {
                    limit = Some(
                        "Falta longitud o talla de la misma fecha para calcular este indicador."
                            .into(),
                    );
                }
            }
            GrowthIndicator::HeadCircumferenceForAge => {
                if eff_days <= WHO2006_MAX_AGE_DAYS {
                    lms = ds
                        .who2006_days
                        .get(&("head_circumference_for_age", sex, eff_days))
                        .copied();
                } else {
                    limit = Some(format!(
                        "Edad fuera del rango publicado (0–{WHO2006_MAX_AGE_DAYS} días); no se extrapola."
                    ));
                }
            }
            GrowthIndicator::LengthHeightForAge => {
                let (adjusted_cm, adj) = adjust_lenhei_cm(val, row.kind, eff_days);
                adj_cm = adj;
                target_val = adjusted_cm;
                if eff_days <= WHO2006_MAX_AGE_DAYS {
                    lms = ds
                        .who2006_days
                        .get(&("length_height_for_age", sex, eff_days))
                        .copied();
                } else {
                    used_code = "who2007";
                    let age_m = (eff_days as f64) / WHO_DAYS_PER_MONTH;
                    if (60.0..=228.0).contains(&age_m) {
                        let low = age_m.floor() as i64;
                        let frac = age_m - (low as f64);
                        lms = ds
                            .who2007_months
                            .get(&("length_height_for_age", sex, low))
                            .and_then(|a| {
                                if frac == 0.0 {
                                    Some(*a)
                                } else {
                                    ds.who2007_months
                                        .get(&("length_height_for_age", sex, low + 1))
                                        .map(|b| interp(*a, *b, frac))
                                }
                            });
                    } else {
                        limit = Some(
                            "Edad fuera del rango publicado (60–228 meses); no se extrapola."
                                .into(),
                        );
                    }
                }
            }
            GrowthIndicator::WeightForAge => {
                if eff_days <= WHO2006_MAX_AGE_DAYS {
                    lms = ds
                        .who2006_days
                        .get(&("weight_for_age", sex, eff_days))
                        .copied();
                } else {
                    used_code = "who2007";
                    let age_m = (eff_days as f64) / WHO_DAYS_PER_MONTH;
                    if (60.0..=120.0).contains(&age_m) {
                        let low = age_m.floor() as i64;
                        let frac = age_m - (low as f64);
                        lms = ds
                            .who2007_months
                            .get(&("weight_for_age", sex, low))
                            .and_then(|a| {
                                if frac == 0.0 {
                                    Some(*a)
                                } else {
                                    ds.who2007_months
                                        .get(&("weight_for_age", sex, low + 1))
                                        .map(|b| interp(*a, *b, frac))
                                }
                            });
                    } else {
                        limit = Some(
                            "Edad fuera del rango publicado (60–120 meses); no se extrapola."
                                .into(),
                        );
                    }
                }
            }
        }

        if let Some(row_lms) = lms {
            seen_ref_codes.insert(used_code.to_owned());
            let skewed = matches!(
                indicator,
                GrowthIndicator::WeightForAge
                    | GrowthIndicator::WeightForLength
                    | GrowthIndicator::BmiForAge
            );
            let z = z_score(target_val, row_lms, skewed);
            let pct = normal_percentile(z);
            points.push(GrowthPointDto {
                measured_at: measured_day,
                value: point_value,
                age_days,
                corrected_age_days: corr,
                x_value,
                x_unit,
                z_score: Some(format!("{z:.4}")),
                percentile: Some(format!("{pct:.2}")),
                length_height_adjustment_cm: adj_cm.map(|a| format!("{a}")),
                limit_explanation: None,
                reference_code: Some(used_code.to_owned()),
                source_measurement_id: row.measurement_id,
                source_version: row.version,
            });
        } else {
            points.push(GrowthPointDto {
                measured_at: measured_day,
                value: point_value,
                age_days,
                corrected_age_days: corr,
                x_value,
                x_unit,
                z_score: None,
                percentile: None,
                length_height_adjustment_cm: adj_cm.map(|a| format!("{a}")),
                limit_explanation: limit.or_else(|| Some("Referencia no disponible.".into())),
                reference_code: None,
                source_measurement_id: row.measurement_id,
                source_version: row.version,
            });
        }
    }

    let ref_code = if seen_ref_codes.len() == 1 {
        seen_ref_codes.into_iter().next()
    } else {
        None
    };
    let uses_corrected_age = points.iter().any(|p| p.corrected_age_days.is_some());
    let birth_weight_g = profile
        .as_ref()
        .and_then(|p| p.birth_weight_g)
        .map(u32::from);
    let (velocity_g_per_day, signals) = evaluate_growth_signals(indicator, &points, birth_weight_g);
    Ok(GrowthResponseDto {
        patient_id: patient_id.to_owned(),
        indicator,
        reference_code: ref_code,
        reference_version: Some(WHO_LMS_VERSION.to_owned()),
        reference_sha256: Some(WHO_LMS_DATASET_SHA256.to_owned()),
        uses_corrected_age,
        velocity_g_per_day,
        signals,
        points,
    })
}

const MAJOR_PERCENTILE_LANES: [f64; 7] = [3.0, 10.0, 25.0, 50.0, 75.0, 90.0, 97.0];

fn percentile_lane_index(pct: f64) -> usize {
    let mut idx = 0;
    for lane in MAJOR_PERCENTILE_LANES {
        if pct >= lane {
            idx += 1;
        } else {
            break;
        }
    }
    idx
}

pub fn evaluate_growth_signals(
    indicator: GrowthIndicator,
    points: &[GrowthPointDto],
    birth_weight_g: Option<u32>,
) -> (Option<String>, Vec<GrowthSignalDto>) {
    let mut signals = Vec::new();
    let mut velocity_g_per_day: Option<String> = None;

    if indicator == GrowthIndicator::WeightForAge && points.len() >= 2 {
        let last = &points[points.len() - 1];
        if let Some(prev) = points[..points.len() - 1]
            .iter()
            .rev()
            .find(|p| p.age_days < last.age_days)
        {
            let delta_days = last.age_days - prev.age_days;
            if let (Ok(last_w), Ok(prev_w)) = (last.value.parse::<f64>(), prev.value.parse::<f64>())
            {
                let vel = ((last_w - prev_w) * 1000.0) / (delta_days as f64);
                let vel_str = format!("{vel:.1}");
                if (15..=90).contains(&last.age_days) && delta_days >= 3 && vel < 20.0 {
                    signals.push(GrowthSignalDto {
                        code: "growth_velocity_low".into(),
                        severity: "info".into(),
                        message: format!(
                            "Velocidad ponderal baja en el primer trimestre ({vel_str} g/día; esperado ~25–35 g/día)."
                        ),
                        measured_at: Some(last.measured_at.clone()),
                    });
                }
                velocity_g_per_day = Some(vel_str);
            }
        }
    }

    if indicator == GrowthIndicator::WeightForAge
        && let Some(bw_g) = birth_weight_g.filter(|&w| w > 0)
    {
        let bw_kg = f64::from(bw_g) / 1000.0;
        for pt in points {
            if let Ok(w_kg) = pt.value.parse::<f64>() {
                if (1..=13).contains(&pt.age_days) {
                    let loss_pct = ((bw_kg - w_kg) / bw_kg) * 100.0;
                    if loss_pct > 10.0 {
                        signals.push(GrowthSignalDto {
                            code: "neonatal_excessive_weight_loss".into(),
                            severity: "info".into(),
                            message: format!(
                                "Pérdida ponderal neonatal de {loss_pct:.1}% respecto al peso al nacer (>10%)."
                            ),
                            measured_at: Some(pt.measured_at.clone()),
                        });
                    }
                } else if (14..=30).contains(&pt.age_days) && w_kg < bw_kg {
                    signals.push(GrowthSignalDto {
                        code: "neonatal_weight_recovery_delayed".into(),
                        severity: "info".into(),
                        message: "Peso aún por debajo del peso al nacer desde el día 14.".into(),
                        measured_at: Some(pt.measured_at.clone()),
                    });
                }
            }
        }
    }

    let valid_pct_points: Vec<&GrowthPointDto> =
        points.iter().filter(|pt| pt.percentile.is_some()).collect();
    if let Some((first_pt, rest)) = valid_pct_points.split_first()
        && let Some(first_p) = first_pt
            .percentile
            .as_deref()
            .and_then(|s| s.parse::<f64>().ok())
    {
        let mut peak_pt = *first_pt;
        let mut peak_lane = percentile_lane_index(first_p) as isize;
        let mut trough_pt = *first_pt;
        let mut trough_lane = peak_lane;
        for &curr_pt in rest {
            if let Some(curr_s) = &curr_pt.percentile
                && let Ok(curr_p) = curr_s.parse::<f64>()
            {
                let curr_lane = percentile_lane_index(curr_p) as isize;
                let drop = curr_lane - peak_lane;
                let rise = curr_lane - trough_lane;
                if drop <= -2 {
                    signals.push(GrowthSignalDto {
                        code: "percentile_lane_crossing_down".into(),
                        severity: "info".into(),
                        message: format!(
                            "Cruce descendente de {} carriles de percentil ({} -> {curr_s}).",
                            drop.abs(),
                            peak_pt.percentile.as_deref().unwrap_or(""),
                        ),
                        measured_at: Some(curr_pt.measured_at.clone()),
                    });
                    peak_pt = curr_pt;
                    peak_lane = curr_lane;
                    trough_pt = curr_pt;
                    trough_lane = curr_lane;
                } else if rise >= 2 {
                    signals.push(GrowthSignalDto {
                        code: "percentile_lane_crossing_up".into(),
                        severity: "info".into(),
                        message: format!(
                            "Cruce ascendente de {rise} carriles de percentil ({} -> {curr_s}).",
                            trough_pt.percentile.as_deref().unwrap_or(""),
                        ),
                        measured_at: Some(curr_pt.measured_at.clone()),
                    });
                    peak_pt = curr_pt;
                    peak_lane = curr_lane;
                    trough_pt = curr_pt;
                    trough_lane = curr_lane;
                } else {
                    if curr_lane > peak_lane {
                        peak_pt = curr_pt;
                        peak_lane = curr_lane;
                    }
                    if curr_lane < trough_lane {
                        trough_pt = curr_pt;
                        trough_lane = curr_lane;
                    }
                }
            }
        }
    }

    (velocity_g_per_day, signals)
}

type BpPercentileRows = BTreeMap<String, Vec<i64>>;
type BpBandTables = BTreeMap<String, BpPercentileRows>;
type BpAgeTables = BTreeMap<String, BpBandTables>;
type AapBpTables = BTreeMap<String, BpAgeTables>;

struct Aap2017BpDataset {
    height_percentiles: Vec<i64>,
    tables: AapBpTables,
}

fn aap2017_bp_dataset() -> Result<&'static Aap2017BpDataset> {
    static DATASET: OnceLock<std::result::Result<Aap2017BpDataset, String>> = OnceLock::new();
    let res = DATASET.get_or_init(|| {
        let manifest_raw = include_str!("../../../data/aap2017_bp/manifest.json");
        let manifest: Value = serde_json::from_str(manifest_raw)
            .map_err(|_| "Manifiesto AAP 2017 inválido".to_owned())?;
        let bp_tables_bytes = include_bytes!("../../../data/aap2017_bp/bp_tables.json");
        let expected_hashes = manifest["fileHashes"]
            .as_object()
            .ok_or_else(|| "Falta fileHashes en manifiesto AAP 2017".to_owned())?;
        let expected_sha = expected_hashes
            .get("bp_tables.json")
            .and_then(|v| v.as_str())
            .ok_or_else(|| "Falta huella de bp_tables.json".to_owned())?;
        let actual_sha = hex_sha256(bp_tables_bytes);
        if actual_sha != expected_sha {
            return Err("SHA-256 inválido para bp_tables.json".into());
        }

        let mut canonical_lines = String::new();
        let mut keys: Vec<&String> = expected_hashes.keys().collect();
        keys.sort();
        for name in keys {
            let h = expected_hashes[name]
                .as_str()
                .ok_or_else(|| "Huella AAP inválida".to_owned())?;
            canonical_lines.push_str(&format!("{name}:{h}\n"));
        }
        let computed_dataset_sha = hex_sha256(canonical_lines.as_bytes());
        if manifest["datasetSha256"].as_str() != Some(computed_dataset_sha.as_str())
            || computed_dataset_sha != AAP2017_BP_DATASET_SHA256
        {
            return Err("SHA-256 global del paquete AAP 2017 no coincide".into());
        }

        let payload: Value = serde_json::from_slice(bp_tables_bytes)
            .map_err(|_| "bp_tables.json inválido".to_owned())?;
        let height_percentiles =
            serde_json::from_value::<Vec<i64>>(payload["heightPercentiles"].clone())
                .map_err(|_| "heightPercentiles inválido".to_owned())?;
        let tables = serde_json::from_value(payload["tables"].clone())
            .map_err(|_| "tables AAP 2017 inválido".to_owned())?;

        Ok(Aap2017BpDataset {
            height_percentiles,
            tables,
        })
    });
    res.as_ref()
        .map_err(|msg| ClinicalError::new("INTERNAL_ERROR", msg))
}

#[derive(Clone, Copy)]
struct VitalBracket {
    min_days: i64,
    max_days: i64,
    label: &'static str,
    hr_range: (i64, i64),
    rr_range: (i64, i64),
}

const VITAL_RANGES: [VitalBracket; 6] = [
    VitalBracket {
        min_days: 0,
        max_days: 27,
        label: "Recién nacido (0–27 d)",
        hr_range: (100, 205),
        rr_range: (30, 60),
    },
    VitalBracket {
        min_days: 28,
        max_days: 364,
        label: "Lactante menor (1–11 m)",
        hr_range: (100, 180),
        rr_range: (30, 53),
    },
    VitalBracket {
        min_days: 365,
        max_days: 1094,
        label: "Lactante mayor / Preescolar temprano (1–2 a)",
        hr_range: (98, 140),
        rr_range: (22, 37),
    },
    VitalBracket {
        min_days: 1095,
        max_days: 2189,
        label: "Preescolar (3–5 a)",
        hr_range: (80, 120),
        rr_range: (20, 28),
    },
    VitalBracket {
        min_days: 2190,
        max_days: 4379,
        label: "Escolar (6–11 a)",
        hr_range: (75, 118),
        rr_range: (18, 25),
    },
    VitalBracket {
        min_days: 4380,
        max_days: 6939,
        label: "Adolescente (12–18 a)",
        hr_range: (60, 100),
        rr_range: (12, 20),
    },
];

fn vital_bracket(age_days: i64) -> Option<VitalBracket> {
    VITAL_RANGES
        .iter()
        .copied()
        .find(|b| (b.min_days..=b.max_days).contains(&age_days))
}

fn format_compact_num(value: f64) -> String {
    if (value.fract()).abs() < 1e-9 {
        format!("{}", value.round() as i64)
    } else {
        let s = format!("{value:.1}");
        s.trim_end_matches('0').trim_end_matches('.').to_owned()
    }
}

pub fn evaluate_heart_rate(
    age_days: i64,
    value: f64,
    measured_at: &str,
) -> Option<VitalBoundEvaluationDto> {
    let bracket = vital_bracket(age_days)?;
    let label = bracket.label;
    let (low, high) = bracket.hr_range;
    let val_str = format_compact_num(value);
    let (status, message) = if value < low as f64 {
        (
            "below_reference",
            format!(
                "FC {val_str} /min por debajo del rango orientativo ({low}–{high} /min) para {label}."
            ),
        )
    } else if value > high as f64 {
        (
            "above_reference",
            format!(
                "FC {val_str} /min por encima del rango orientativo ({low}–{high} /min) para {label}."
            ),
        )
    } else {
        (
            "within_reference",
            format!(
                "FC {val_str} /min dentro del rango orientativo ({low}–{high} /min) para {label}."
            ),
        )
    };
    Some(VitalBoundEvaluationDto {
        measured_at: measured_at.to_owned(),
        value: val_str,
        unit: "/min".into(),
        age_group: label.into(),
        reference_min: low,
        reference_max: high,
        status: status.into(),
        severity: "info".into(),
        message,
    })
}

pub fn evaluate_respiratory_rate(
    age_days: i64,
    value: f64,
    measured_at: &str,
) -> Option<VitalBoundEvaluationDto> {
    let bracket = vital_bracket(age_days)?;
    let label = bracket.label;
    let (low, high) = bracket.rr_range;
    let val_str = format_compact_num(value);
    let (status, message) = if value < low as f64 {
        (
            "below_reference",
            format!(
                "FR {val_str} /min por debajo del rango orientativo ({low}–{high} /min) para {label}."
            ),
        )
    } else if value > high as f64 {
        (
            "above_reference",
            format!(
                "FR {val_str} /min por encima del rango orientativo ({low}–{high} /min) para {label}."
            ),
        )
    } else {
        (
            "within_reference",
            format!(
                "FR {val_str} /min dentro del rango orientativo ({low}–{high} /min) para {label}."
            ),
        )
    };
    Some(VitalBoundEvaluationDto {
        measured_at: measured_at.to_owned(),
        value: val_str,
        unit: "/min".into(),
        age_group: label.into(),
        reference_min: low,
        reference_max: high,
        status: status.into(),
        severity: "info".into(),
        message,
    })
}

fn interp_bp(percentiles: &[i64], values: &[i64], target_pct: f64) -> f64 {
    if target_pct <= percentiles[0] as f64 {
        return values[0] as f64;
    }
    if target_pct >= percentiles[percentiles.len() - 1] as f64 {
        return values[values.len() - 1] as f64;
    }
    for idx in 0..percentiles.len() - 1 {
        let p0 = percentiles[idx] as f64;
        let p1 = percentiles[idx + 1] as f64;
        if (p0..=p1).contains(&target_pct) {
            let frac = (target_pct - p0) / (p1 - p0);
            return (values[idx] as f64) + frac * ((values[idx + 1] - values[idx]) as f64);
        }
    }
    values[values.len() - 1] as f64
}

pub fn evaluate_pediatric_bp(
    sex: Option<SexAtBirth>,
    age_years: Option<i64>,
    height_percentile: Option<f64>,
    systolic_mmhg: Option<f64>,
    diastolic_mmhg: Option<f64>,
    measured_at: &str,
) -> Result<PediatricBpEvaluationDto> {
    let sys_str = systolic_mmhg.map(format_compact_num);
    let dia_str = diastolic_mmhg.map(format_compact_num);
    let make_unavail = |msg: &str, exp: String| PediatricBpEvaluationDto {
        measured_at: measured_at.to_owned(),
        systolic_mmhg: sys_str.clone(),
        diastolic_mmhg: dia_str.clone(),
        height_percentile_used: None,
        p90_sbp: None,
        p90_dbp: None,
        p95_sbp: None,
        p95_dbp: None,
        category: "unavailable".into(),
        severity: "info".into(),
        message: msg.into(),
        limit_explanation: Some(exp),
    };

    let Some(age_y) = age_years else {
        return Ok(make_unavail(
            "Sin fecha de nacimiento para evaluar presión arterial pediátrica AAP 2017.",
            "Falta fecha de nacimiento del paciente.".into(),
        ));
    };
    if !(3..=17).contains(&age_y) {
        return Ok(make_unavail(
            "La guía AAP 2017 aplica de 3 a 17 años.",
            format!("Edad {age_y} años fuera del rango AAP 2017 (3–17 años)."),
        ));
    }
    let Some(sex_val) = sex.filter(|s| matches!(s, SexAtBirth::Male | SexAtBirth::Female)) else {
        return Ok(make_unavail(
            "Falta sexo biológico al nacer para consultar tablas AAP 2017.",
            "Falta sexo al nacer en el perfil clínico.".into(),
        ));
    };
    if systolic_mmhg.is_none() && diastolic_mmhg.is_none() {
        return Ok(make_unavail(
            "Sin valores de presión arterial registrados.",
            "Faltan valores sistólico y diastólico.".into(),
        ));
    }

    if age_y >= 13 {
        let (category, msg) = if systolic_mmhg.is_some_and(|s| s >= 140.0)
            || diastolic_mmhg.is_some_and(|d| d >= 90.0)
        {
            (
                "stage_2_range",
                "PA en rango orientativo de estadio 2 AAP 2017 (>=140/90 mmHg en >=13 años).",
            )
        } else if systolic_mmhg.is_some_and(|s| s >= 130.0)
            || diastolic_mmhg.is_some_and(|d| d >= 80.0)
        {
            (
                "stage_1_range",
                "PA en rango orientativo de estadio 1 AAP 2017 (130–139/80–89 mmHg en >=13 años).",
            )
        } else if systolic_mmhg.is_some_and(|s| s >= 120.0)
            && diastolic_mmhg.is_none_or(|d| d < 80.0)
        {
            (
                "elevated",
                "PA en rango orientativo elevado AAP 2017 (120–129/<80 mmHg en >=13 años).",
            )
        } else {
            (
                "normal",
                "PA dentro de rango orientativo normal AAP 2017 (<120/<80 mmHg en >=13 años).",
            )
        };
        return Ok(PediatricBpEvaluationDto {
            measured_at: measured_at.to_owned(),
            systolic_mmhg: sys_str,
            diastolic_mmhg: dia_str,
            height_percentile_used: None,
            p90_sbp: None,
            p90_dbp: None,
            p95_sbp: None,
            p95_dbp: None,
            category: category.into(),
            severity: "info".into(),
            message: msg.into(),
            limit_explanation: None,
        });
    }

    let Some(hp) = height_percentile else {
        return Ok(make_unavail(
            "Falta talla/longitud reciente para determinar el percentil de talla AAP 2017.",
            "Se requiere percentil de talla para edades de 3 a 12 años.".into(),
        ));
    };

    let ds = aap2017_bp_dataset()?;
    let sex_key = match sex_val {
        SexAtBirth::Male => "male",
        SexAtBirth::Female => "female",
        _ => unreachable!(),
    };
    let age_table = &ds.tables[sex_key][&age_y.to_string()];
    let pcts = &ds.height_percentiles;
    let round1 = |v: f64| (v * 10.0).round() / 10.0;
    let p90_sbp = round1(interp_bp(pcts, &age_table["p90"]["sbp"], hp));
    let p90_dbp = round1(interp_bp(pcts, &age_table["p90"]["dbp"], hp));
    let p95_sbp = round1(interp_bp(pcts, &age_table["p95"]["sbp"], hp));
    let p95_dbp = round1(interp_bp(pcts, &age_table["p95"]["dbp"], hp));

    let s2_sbp = (p95_sbp + 12.0).min(140.0);
    let s2_dbp = (p95_dbp + 12.0).min(90.0);
    let s1_sbp = p95_sbp.min(130.0);
    let s1_dbp = p95_dbp.min(80.0);
    let el_sbp = p90_sbp.min(120.0);
    let el_dbp = p90_dbp.min(80.0);

    let p90_sbp_s = format_compact_num(p90_sbp);
    let p90_dbp_s = format_compact_num(p90_dbp);
    let p95_sbp_s = format_compact_num(p95_sbp);
    let p95_dbp_s = format_compact_num(p95_dbp);

    let (category, msg) = if systolic_mmhg.is_some_and(|s| s >= s2_sbp)
        || diastolic_mmhg.is_some_and(|d| d >= s2_dbp)
    {
        (
            "stage_2_range",
            format!(
                "PA en rango orientativo de estadio 2 AAP 2017 (>= P95+12 o >=140/90; P95={p95_sbp_s}/{p95_dbp_s} mmHg)."
            ),
        )
    } else if systolic_mmhg.is_some_and(|s| s >= s1_sbp)
        || diastolic_mmhg.is_some_and(|d| d >= s1_dbp)
    {
        (
            "stage_1_range",
            format!(
                "PA en rango orientativo de estadio 1 AAP 2017 (>= P95 o 130/80; P95={p95_sbp_s}/{p95_dbp_s} mmHg)."
            ),
        )
    } else if systolic_mmhg.is_some_and(|s| s >= el_sbp)
        || diastolic_mmhg.is_some_and(|d| d >= el_dbp)
    {
        (
            "elevated",
            format!(
                "PA en rango orientativo elevado AAP 2017 (>= P90 o 120/80; P90={p90_sbp_s}/{p90_dbp_s} mmHg)."
            ),
        )
    } else {
        (
            "normal",
            format!(
                "PA dentro de rango orientativo normal AAP 2017 (< P90 {p90_sbp_s}/{p90_dbp_s} mmHg)."
            ),
        )
    };

    Ok(PediatricBpEvaluationDto {
        measured_at: measured_at.to_owned(),
        systolic_mmhg: sys_str,
        diastolic_mmhg: dia_str,
        height_percentile_used: Some(format!("{hp:.1}")),
        p90_sbp: Some(p90_sbp_s),
        p90_dbp: Some(p90_dbp_s),
        p95_sbp: Some(p95_sbp_s),
        p95_dbp: Some(p95_dbp_s),
        category: category.into(),
        severity: "info".into(),
        message: msg,
        limit_explanation: None,
    })
}

fn completed_years_between(birth_date: NaiveDate, on_date: NaiveDate) -> Option<i64> {
    if on_date < birth_date {
        return None;
    }
    let mut years = on_date.year() - birth_date.year();
    if (on_date.month(), on_date.day()) < (birth_date.month(), birth_date.day()) {
        years -= 1;
    }
    Some(i64::from(years.max(0)))
}

fn vital_sort_key(measured_at: &str, id: &str) -> (i64, String) {
    let ts = chrono::DateTime::parse_from_rfc3339(measured_at)
        .map(|dt| dt.with_timezone(&Utc).timestamp_micros())
        .unwrap_or(i64::MIN);
    (ts, id.to_owned())
}

pub fn compute_local_pediatric_vitals(
    records: &ClinicalRecords<'_>,
    patient_id: &str,
) -> Result<PediatricVitalsResponseDto> {
    records.authorize(Section::Measurements, ClinicalLevel::Read)?;
    let _ = aap2017_bp_dataset()?;
    let (birth_date_str, _) = records.patient_reference(patient_id)?;
    let birth_date = birth_date_str
        .as_deref()
        .and_then(|s| NaiveDate::parse_from_str(s, "%Y-%m-%d").ok());
    let profile = if records
        .authorize(Section::Profile, ClinicalLevel::Read)
        .is_ok()
    {
        let profile_view = read_entity(
            records.connection,
            &records.access.context,
            Section::Profile,
            patient_id,
        )?;
        profile_view
            .visible()
            .map(|state| serde_json::from_value::<ClinicalProfile>(state.clone()))
            .transpose()
            .map_err(|_| ClinicalError::validation())?
    } else {
        None
    };
    let sex = profile.as_ref().and_then(|p| p.sex_at_birth);

    let today = Utc::now().date_naive();
    let age_days = birth_date
        .map(|b| (today - b).num_days())
        .filter(|d| *d >= 0);

    let latest_hr = records
        .measurements(patient_id, MeasurementKind::HeartRate)?
        .into_iter()
        .filter(|m| m.value.is_some())
        .max_by(|a, b| {
            vital_sort_key(&a.measured_at, &a.measurement_id)
                .cmp(&vital_sort_key(&b.measured_at, &b.measurement_id))
        });
    let heart_rate = latest_hr.and_then(|m| {
        let day: String = m.measured_at.chars().take(10).collect();
        let d = NaiveDate::parse_from_str(&day, "%Y-%m-%d").ok();
        let m_age = match (birth_date, d) {
            (Some(b), Some(md)) => {
                let delta = (md - b).num_days();
                (delta >= 0).then_some(delta)
            }
            _ => None,
        }?;
        evaluate_heart_rate(m_age, m.value?, &day)
    });

    let latest_rr = records
        .measurements(patient_id, MeasurementKind::RespiratoryRate)?
        .into_iter()
        .filter(|m| m.value.is_some())
        .max_by(|a, b| {
            vital_sort_key(&a.measured_at, &a.measurement_id)
                .cmp(&vital_sort_key(&b.measured_at, &b.measurement_id))
        });
    let respiratory_rate = latest_rr.and_then(|m| {
        let day: String = m.measured_at.chars().take(10).collect();
        let d = NaiveDate::parse_from_str(&day, "%Y-%m-%d").ok();
        let m_age = match (birth_date, d) {
            (Some(b), Some(md)) => {
                let delta = (md - b).num_days();
                (delta >= 0).then_some(delta)
            }
            _ => None,
        }?;
        evaluate_respiratory_rate(m_age, m.value?, &day)
    });

    let latest_bp = records
        .measurements(patient_id, MeasurementKind::BloodPressure)?
        .into_iter()
        .filter(|m| m.systolic_value.is_some() || m.diastolic_value.is_some())
        .max_by(|a, b| {
            vital_sort_key(&a.measured_at, &a.measurement_id)
                .cmp(&vital_sort_key(&b.measured_at, &b.measurement_id))
        });
    let blood_pressure = if let Some(bp) = latest_bp {
        let day: String = bp.measured_at.chars().take(10).collect();
        let bp_date = NaiveDate::parse_from_str(&day, "%Y-%m-%d").ok();
        let bp_age_years = match (birth_date, bp_date) {
            (Some(b), Some(md)) => completed_years_between(b, md),
            _ => None,
        };
        let height_pct = if bp_age_years.is_some_and(|y| (3..=12).contains(&y))
            && let Some(bp_d) = bp_date
        {
            compute_local_growth(records, patient_id, GrowthIndicator::LengthHeightForAge)?
                .points
                .into_iter()
                .filter_map(|p| {
                    let pct = p.percentile.and_then(|s| s.parse::<f64>().ok())?;
                    let p_date_str: String = p.measured_at.chars().take(10).collect();
                    let p_date = NaiveDate::parse_from_str(&p_date_str, "%Y-%m-%d").ok()?;
                    let diff_days = (p_date - bp_d).num_days().abs();
                    (diff_days <= 365).then_some((diff_days, pct))
                })
                .min_by_key(|(diff_days, _)| *diff_days)
                .map(|(_, pct)| pct)
        } else {
            None
        };
        Some(evaluate_pediatric_bp(
            sex,
            bp_age_years,
            height_pct,
            bp.systolic_value,
            bp.diastolic_value,
            &day,
        )?)
    } else {
        None
    };

    Ok(PediatricVitalsResponseDto {
        patient_id: patient_id.to_owned(),
        evaluated_on: today.to_string(),
        age_days,
        heart_rate,
        respiratory_rate,
        blood_pressure,
        reference_version: AAP2017_BP_VERSION.into(),
        reference_sha256: AAP2017_BP_DATASET_SHA256.into(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::components::clinical_records::application::{EditBase, MutationOutcome};
    use crate::components::clinical_records::{
        NewMeasurement, PerinatalProfileInput, SexAtBirthInput,
    };
    use crate::components::identity::domain::{AccessRole, AccessStatus, AccountAccess};
    use crate::shared_kernel::{
        SystemClock, UuidV7Generator,
        id::{OperationContext, OperationId},
    };
    use serde_json::json;

    #[test]
    fn embedded_who_lms_sha256_and_formulas_match_api_oracle() {
        let ds = dataset().unwrap();
        let wfa0 = ds.who2006_days[&("weight_for_age", 1, 0)];
        assert!((z_score(3.3464, wfa0, true) - 0.0).abs() < 1e-4);
        assert!((normal_percentile(0.0) - 50.0).abs() < 1e-4);

        let hc0 = ds.who2006_days[&("head_circumference_for_age", 1, 0)];
        assert!((z_score(34.4618, hc0, false) - 0.0).abs() < 1e-4);

        // |Z| > 3 SD23 adjustment differs from raw Box-Cox
        let wfa365 = ds.who2006_days[&("weight_for_age", 1, 365)];
        let raw_hi = z_score(16.5, wfa365, false);
        let adj_hi = z_score(16.5, wfa365, true);
        assert!(raw_hi > 3.0);
        assert!((raw_hi - adj_hi).abs() > 0.01);

        assert_eq!(corrected_age_days(100, Some(32), Some(0)), Some(44));
        assert_eq!(corrected_age_days(731, Some(32), Some(0)), None);
        assert_eq!(
            adjust_lenhei_cm(85.0, MeasurementKind::Height, 730),
            (85.7, Some(0.7))
        );
        assert_eq!(
            adjust_lenhei_cm(85.0, MeasurementKind::Length, 731),
            (84.3, Some(-0.7))
        );
    }

    #[test]
    fn compute_local_growth_evaluates_all_five_indicators_offline() {
        let mut conn = crate::platform::sqlite::open(std::path::Path::new(":memory:")).unwrap();
        let scope: OperationContext = serde_json::from_value(json!({
            "accountId": "019a1234-0000-7000-8000-000000000001",
            "userId": "019a1234-0000-7000-8000-000000000002",
            "deviceId": "019a1234-0000-7000-8000-000000000003",
            "permissionEpoch": 1
        }))
        .unwrap();
        let patient = "019a1234-0000-7000-8000-000000000011";
        conn.execute(
            "INSERT INTO patient_profile_view (account_id,user_id,device_id,patient_id,full_name,birth_date,phone_code,phone,identification_basis,completion_status,status,created_at,updated_at,version) VALUES (?1,?2,?3,?4,'Preterm Infant','2026-01-01',NULL,NULL,'own_document','complete','active',NULL,NULL,1)",
            rusqlite::params![scope.account_id.as_str(), scope.user_id.as_str(), scope.device_id.as_str(), patient],
        ).unwrap();

        let all_none = json!({
            "clinicalProfile": "none", "conditions": "none", "allergies": "none",
            "encounters": "none", "notes": "none", "measurements": "none",
            "immunizations": "none", "antecedents": "none", "carePlans": "none",
            "declaredMedications": "none", "diagnosticReports": "none", "specialtyTemplates": "none"
        });
        let mut full_perms_val = all_none.clone();
        full_perms_val["clinicalProfile"] = json!("read_write");
        full_perms_val["measurements"] = json!("read_write");
        let full_access = AccountAccess {
            context: scope.clone(),
            role: AccessRole::Owner,
            status: AccessStatus::Active,
            allowed_actions:
                crate::tests::components::clinical_records::test_support::offline_clinical_actions(),
            clinical_permissions: Some(serde_json::from_value(full_perms_val).unwrap()),
            clinical_document_permissions: None,
            inventory_permissions: None,
            checked_at_millis: 1,
        };
        let as_of = NaiveDate::from_ymd_opt(2026, 4, 11).unwrap();

        let mut records = ClinicalRecords {
            connection: &mut conn,
            access: &full_access,
        };
        let MutationOutcome::Saved {
            operation_id: sex_id,
        } = records
            .set_sex_at_birth(
                SexAtBirthInput {
                    patient_id: patient.into(),
                    sex: Some(SexAtBirth::Male),
                    source: None,
                    as_of,
                },
                None,
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap()
        else {
            panic!("expected sex_at_birth save");
        };
        records
            .set_perinatal_profile(
                PerinatalProfileInput {
                    patient_id: patient.into(),
                    gestational_age_weeks: Some(Some(32)),
                    gestational_age_days: Some(Some(0)),
                    birth_weight_g: Some(Some(1800)),
                    source: None,
                    as_of,
                },
                Some(EditBase::LocalOperation(
                    OperationId::try_from(sex_id).unwrap(),
                )),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap();
        for (kind, value, unit) in [
            (MeasurementKind::Weight, 4.4, "kg"),
            (MeasurementKind::Length, 54.0, "cm"),
            (MeasurementKind::HeadCircumference, 37.0, "cm"),
        ] {
            records
                .record_measurement(
                    NewMeasurement {
                        patient_id: patient.into(),
                        encounter: None,
                        kind,
                        measured_at: Some("2026-04-11T10:00:00Z".into()),
                        captured_at_local: None,
                        method: None,
                        body_site: None,
                        value: Some(value),
                        systolic_value: None,
                        diastolic_value: None,
                        unit: unit.into(),
                    },
                    &UuidV7Generator,
                    &SystemClock,
                )
                .unwrap();
        }

        // Verify an assistant with measurements:Read and clinicalProfile:None gets raw points
        // without leaking sex or gestational age (no corrected age or LMS z-scores/percentiles).
        let mut ro_perms_val = all_none.clone();
        ro_perms_val["measurements"] = json!("read");
        let read_only_no_profile = AccountAccess {
            clinical_permissions: Some(serde_json::from_value(ro_perms_val.clone()).unwrap()),
            ..full_access.clone()
        };
        let records_no_profile = ClinicalRecords {
            connection: &mut conn,
            access: &read_only_no_profile,
        };
        for indicator in [
            GrowthIndicator::WeightForAge,
            GrowthIndicator::LengthHeightForAge,
            GrowthIndicator::WeightForLength,
            GrowthIndicator::BmiForAge,
            GrowthIndicator::HeadCircumferenceForAge,
        ] {
            let res = compute_local_growth(&records_no_profile, patient, indicator).unwrap();
            assert!(!res.uses_corrected_age);
            assert_eq!(res.points.len(), 1);
            assert!(res.points[0].z_score.is_none());
            assert!(res.points[0].percentile.is_none());
        }

        // With clinicalProfile:Read as well, corrected age and LMS z-scores/percentiles compute.
        ro_perms_val["clinicalProfile"] = json!("read");
        let read_only_with_profile = AccountAccess {
            clinical_permissions: Some(serde_json::from_value(ro_perms_val).unwrap()),
            ..full_access
        };
        let records_with_profile = ClinicalRecords {
            connection: &mut conn,
            access: &read_only_with_profile,
        };
        for indicator in [
            GrowthIndicator::WeightForAge,
            GrowthIndicator::LengthHeightForAge,
            GrowthIndicator::WeightForLength,
            GrowthIndicator::BmiForAge,
            GrowthIndicator::HeadCircumferenceForAge,
        ] {
            let res = compute_local_growth(&records_with_profile, patient, indicator).unwrap();
            assert!(res.uses_corrected_age);
            assert_eq!(
                res.reference_sha256.as_deref(),
                Some(WHO_LMS_DATASET_SHA256)
            );
            assert_eq!(res.points.len(), 1);
            assert!(res.points[0].z_score.is_some());
            assert!(res.points[0].percentile.is_some());
        }
    }

    #[test]
    fn aap2017_bp_sha256_growth_signals_and_pediatric_vitals_match_api_oracle() {
        aap2017_bp_dataset().unwrap();

        // Growth velocity & >=2 lane crossing signals
        let pts = vec![
            GrowthPointDto {
                measured_at: "2026-01-10".into(),
                value: "3.30".into(),
                age_days: 5,
                corrected_age_days: None,
                x_value: "5".into(),
                x_unit: "days".into(),
                z_score: Some("0.0000".into()),
                percentile: Some("50.00".into()),
                length_height_adjustment_cm: None,
                limit_explanation: None,
                reference_code: Some("who2006".into()),
                source_measurement_id: "m1".into(),
                source_version: 1,
            },
            GrowthPointDto {
                measured_at: "2026-02-04".into(),
                value: "3.55".into(),
                age_days: 30,
                corrected_age_days: None,
                x_value: "30".into(),
                x_unit: "days".into(),
                z_score: Some("-1.6000".into()),
                percentile: Some("5.48".into()),
                length_height_adjustment_cm: None,
                limit_explanation: None,
                reference_code: Some("who2006".into()),
                source_measurement_id: "m2".into(),
                source_version: 1,
            },
        ];
        let (vel, signals) =
            evaluate_growth_signals(GrowthIndicator::WeightForAge, &pts, Some(3800));
        assert_eq!(vel.as_deref(), Some("10.0"));
        let codes: Vec<&str> = signals.iter().map(|s| s.code.as_str()).collect();
        assert!(codes.contains(&"growth_velocity_low"));
        assert!(codes.contains(&"neonatal_excessive_weight_loss"));
        assert!(codes.contains(&"percentile_lane_crossing_down"));

        // HR/RR bounds
        let hr = evaluate_heart_rate(30, 195.0, "2026-02-04").unwrap();
        assert_eq!(hr.status, "above_reference");
        let rr = evaluate_respiratory_rate(30, 40.0, "2026-02-04").unwrap();
        assert_eq!(rr.status, "within_reference");

        // AAP 2017 BP parity for 5-year-old male at 50th height percentile
        let bp_normal = evaluate_pediatric_bp(
            Some(SexAtBirth::Male),
            Some(5),
            Some(50.0),
            Some(95.0),
            Some(58.0),
            "2026-02-04",
        )
        .unwrap();
        assert_eq!(bp_normal.category, "normal");
        assert!(bp_normal.p90_sbp.is_some());

        let bp_s1 = evaluate_pediatric_bp(
            Some(SexAtBirth::Male),
            Some(5),
            Some(50.0),
            Some(114.0),
            Some(76.0),
            "2026-02-04",
        )
        .unwrap();
        assert_eq!(bp_s1.category, "stage_1_range");
    }
}
