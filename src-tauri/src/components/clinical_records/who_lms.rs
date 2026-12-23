//! Verified offline WHO 2006 & WHO 2007 LMS evaluator (D32 / SC-O06).
//! Uses the exact same official tables, SHA-256 verification, 0.7 cm conversion,
//! <37w corrected age (<=730d), and |Z|>3 SD23 linear adjustment as nightingale-api.

use super::{
    analytics::{
        GrowthIndicator, GrowthPointDto, GrowthReferenceBandPointDto, GrowthResponseDto,
        GrowthSignalDto, PediatricBpEvaluationDto, PediatricVitalsResponseDto,
        VitalBoundEvaluationDto,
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
pub const INTERGROWTH21_PRETERM_VERSION: &str = "intergrowth21-preterm-20261221";
pub const INTERGROWTH21_PRETERM_DATASET_SHA256: &str =
    "031ce4b6faa4e5f0af22df6e4a7e351b43b805214dd73be507f5dd097e335ef2";
pub const INTERGROWTH21_PRETERM_MIN_PMA_DAYS: i64 = 189;
pub const INTERGROWTH21_PRETERM_MAX_PMA_DAYS: i64 = 448;
pub const AAP2017_BP_VERSION: &str = "AAP-2017-CPG";
pub const AAP2017_BP_DATASET_SHA256: &str =
    "e2f8267016968dbe1e57c6c168c5f0cc966a973795d56888f5977eb15fafc8c3";
const AAP2017_HEIGHT_REF_NOTE: &str =
    "Nota metodológica (D54): el percentil de talla usado proviene de estándares OMS (2006/2007), mientras que las tablas AAP 2017 están calibradas sobre talla CDC 2000; interpretar límites percentilares cercanos con juicio clínico.";

const WHO2006_MAX_AGE_DAYS: i64 = 1826;
const WHO2006_RECUMBENT_MAX_DAYS: i64 = 730;
const WHO2007_MIN_DAY: i64 = 1827;
const WHO2007_WFA_MAX_DAY: i64 = 3652;
const WHO2007_MAX_DAY: i64 = 6939;
const WHO_DAYS_PER_MONTH: f64 = 30.4375;

const BAND_Z_P3: f64 = -1.8807936081512509;
const BAND_Z_P15: f64 = -1.0364333894937894;
const BAND_Z_P85: f64 = 1.0364333894937894;
const BAND_Z_P97: f64 = 1.8807936081512504;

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

/// AUD-15: normalize CRLF -> LF before verifying SHA-256 of text/JSON datasets.
fn hex_sha256_lf(bytes: &[u8]) -> String {
    let mut normalized = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'\r' && i + 1 < bytes.len() && bytes[i + 1] == b'\n' {
            normalized.push(b'\n');
            i += 2;
        } else {
            normalized.push(bytes[i]);
            i += 1;
        }
    }
    hex_sha256(&normalized)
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
            let actual = hex_sha256_lf(bytes);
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

struct Intergrowth21Dataset {
    pma_days: BTreeMap<(&'static str, u8, i64), Lms>,
}

const IG21_FILES: [(&str, &str, &[u8]); 3] = [
    (
        "ig_png_hcfa.txt",
        "head_circumference_for_age",
        include_bytes!("../../../data/intergrowth21_preterm/ig_png_hcfa.txt"),
    ),
    (
        "ig_png_lfa.txt",
        "length_height_for_age",
        include_bytes!("../../../data/intergrowth21_preterm/ig_png_lfa.txt"),
    ),
    (
        "ig_png_wfa.txt",
        "weight_for_age",
        include_bytes!("../../../data/intergrowth21_preterm/ig_png_wfa.txt"),
    ),
];

fn intergrowth21_dataset() -> Result<&'static Intergrowth21Dataset> {
    static DATASET: OnceLock<std::result::Result<Intergrowth21Dataset, String>> = OnceLock::new();
    let res = DATASET.get_or_init(|| {
        let manifest: Value = serde_json::from_str(include_str!(
            "../../../data/intergrowth21_preterm/manifest.json"
        ))
        .map_err(|_| "Manifiesto INTERGROWTH-21st Preterm inválido".to_owned())?;
        let mut hashes = BTreeMap::new();
        for (name, _, bytes) in IG21_FILES {
            let expected = manifest["files"][name]["sha256"]
                .as_str()
                .ok_or_else(|| format!("Falta huella de {name}"))?;
            let actual = hex_sha256_lf(bytes);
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
        if combined_hex != INTERGROWTH21_PRETERM_DATASET_SHA256 {
            return Err("SHA-256 global del dataset INTERGROWTH-21st Preterm inválido".to_owned());
        }

        let mut pma_days = BTreeMap::new();
        for (_, indicator, bytes) in IG21_FILES {
            let text = std::str::from_utf8(bytes).map_err(|_| "UTF-8 inválido")?;
            for line in text.lines().skip(1).filter(|l| !l.trim().is_empty()) {
                let c: Vec<&str> = line.split('\t').collect();
                let sex: u8 = c[0].parse().map_err(|_| "sex")?;
                let day: i64 = c[1].parse().map_err(|_| "pma_days")?;
                pma_days.insert(
                    (indicator, sex, day),
                    Lms {
                        l: c[2].parse().map_err(|_| "l")?,
                        m: c[3].parse().map_err(|_| "m")?,
                        s: c[4].parse().map_err(|_| "s")?,
                    },
                );
            }
        }

        Ok(Intergrowth21Dataset { pma_days })
    });
    res.as_ref()
        .map_err(|msg| ClinicalError::new("INTERNAL_ERROR", msg))
}

fn indicator_key(indicator: GrowthIndicator) -> &'static str {
    match indicator {
        GrowthIndicator::WeightForAge => "weight_for_age",
        GrowthIndicator::LengthHeightForAge => "length_height_for_age",
        GrowthIndicator::WeightForLength => "weight_for_length",
        GrowthIndicator::BmiForAge => "bmi_for_age",
        GrowthIndicator::HeadCircumferenceForAge => "head_circumference_for_age",
    }
}

fn is_intergrowth21_indicator(indicator: GrowthIndicator) -> bool {
    matches!(
        indicator,
        GrowthIndicator::WeightForAge
            | GrowthIndicator::LengthHeightForAge
            | GrowthIndicator::HeadCircumferenceForAge
    )
}

fn compute_pma_days(age_days: i64, ga_weeks: Option<u8>, ga_days: Option<u8>) -> Option<i64> {
    let weeks = ga_weeks?;
    if weeks >= 37 {
        return None;
    }
    Some(i64::from(weeks) * 7 + i64::from(ga_days.unwrap_or(0)) + age_days)
}

fn format_pma_weeks(pma_days: Option<i64>) -> Option<String> {
    pma_days.map(|d| format!("{:.1}", (d as f64) / 7.0))
}

fn lms_value_str(lms: Lms, z: f64) -> String {
    let raw = if lms.l == 0.0 {
        lms.m * (lms.s * z).exp()
    } else {
        lms.m * (1.0 + lms.l * lms.s * z).powf(1.0 / lms.l)
    };
    format!("{raw:.4}")
}

fn sample_int_grid(
    domain_min: i64,
    domain_max: i64,
    win_min: Option<i64>,
    win_max: Option<i64>,
    pad: i64,
    target_points: usize,
) -> Vec<i64> {
    let n = target_points.clamp(40, 60) as i64;
    let (mut lo, mut hi) = match (win_min, win_max) {
        (Some(wlo), Some(whi)) => {
            let span = (whi - wlo).max(0);
            let margin = pad.max(((span as f64) * 0.1).round() as i64);
            ((wlo - margin).max(domain_min), (whi + margin).min(domain_max))
        }
        _ => (domain_min, domain_max),
    };
    let min_span = n - 1;
    if hi - lo < min_span {
        let center = (lo + hi).div_euclid(2);
        lo = (center - min_span.div_euclid(2)).max(domain_min);
        hi = (lo + min_span).min(domain_max);
        lo = (hi - min_span).max(domain_min);
    }
    if hi - lo <= min_span {
        return (lo..=hi).collect();
    }
    let mut set = std::collections::BTreeSet::new();
    for i in 0..n {
        let v = lo + (((hi - lo) as f64) * (i as f64) / ((n - 1) as f64)).round() as i64;
        set.insert(v);
    }
    set.into_iter().collect()
}

fn lookup_who2006_lenhei_raw(ds: &WhoDataset, sex: u8, cm: f64, mode: u8) -> Option<Lms> {
    let (min_cm, max_cm) = if mode == 0 {
        (45.0, 110.0)
    } else {
        (65.0, 120.0)
    };
    if cm < min_cm || cm > max_cm {
        return None;
    }
    let scaled = cm * 10.0;
    let low = scaled.floor() as i64;
    let frac = scaled - (low as f64);
    ds.who2006_lenhei.get(&(mode, sex, low)).and_then(|a| {
        if frac == 0.0 {
            Some(*a)
        } else {
            ds.who2006_lenhei
                .get(&(mode, sex, low + 1))
                .map(|b| interp(*a, *b, frac))
        }
    })
}

fn lookup_who2007_month_raw(
    ds: &WhoDataset,
    indicator: &'static str,
    sex: u8,
    age_months: f64,
    max_month: f64,
) -> Option<Lms> {
    if age_months < 60.0 || age_months > max_month {
        return None;
    }
    let low = age_months.floor() as i64;
    let frac = age_months - (low as f64);
    ds.who2007_months.get(&(indicator, sex, low)).and_then(|a| {
        if frac == 0.0 {
            Some(*a)
        } else {
            ds.who2007_months
                .get(&(indicator, sex, low + 1))
                .map(|b| interp(*a, *b, frac))
        }
    })
}

pub fn sample_growth_reference_bands(
    reference_code: &str,
    indicator: GrowthIndicator,
    sex: u8,
    window_min_x: Option<f64>,
    window_max_x: Option<f64>,
    recumbent_length: bool,
    target_points: usize,
) -> Result<Vec<GrowthReferenceBandPointDto>> {
    let ind_key = indicator_key(indicator);
    let rows: Vec<(String, &'static str, Option<Lms>)> = match reference_code {
        "intergrowth21_preterm" => {
            if !is_intergrowth21_indicator(indicator) {
                return Ok(Vec::new());
            }
            let ig = intergrowth21_dataset()?;
            let grid = sample_int_grid(
                INTERGROWTH21_PRETERM_MIN_PMA_DAYS,
                INTERGROWTH21_PRETERM_MAX_PMA_DAYS,
                window_min_x.map(|v| v as i64),
                window_max_x.map(|v| v as i64),
                28,
                target_points,
            );
            grid.into_iter()
                .map(|d| (d.to_string(), "days", ig.pma_days.get(&(ind_key, sex, d)).copied()))
                .collect()
        }
        "who2006" if indicator == GrowthIndicator::WeightForLength => {
            let ds = dataset()?;
            let mode = if recumbent_length { 0u8 } else { 1u8 };
            let (min_t, max_t) = if recumbent_length {
                (450i64, 1100i64)
            } else {
                (650i64, 1200i64)
            };
            let grid = sample_int_grid(
                min_t,
                max_t,
                window_min_x.map(|v| (v * 10.0).floor() as i64),
                window_max_x.map(|v| (v * 10.0).ceil() as i64),
                100,
                target_points,
            );
            grid.into_iter()
                .map(|t| {
                    let cm = (t as f64) / 10.0;
                    (
                        format!("{cm:.1}"),
                        "cm",
                        lookup_who2006_lenhei_raw(ds, sex, cm, mode),
                    )
                })
                .collect()
        }
        "who2006" => {
            let ds = dataset()?;
            let grid = sample_int_grid(
                0,
                WHO2006_MAX_AGE_DAYS,
                window_min_x.map(|v| v as i64),
                window_max_x.map(|v| v as i64),
                90,
                target_points,
            );
            grid.into_iter()
                .map(|d| (d.to_string(), "days", ds.who2006_days.get(&(ind_key, sex, d)).copied()))
                .collect()
        }
        "who2007" => {
            if !matches!(
                indicator,
                GrowthIndicator::WeightForAge
                    | GrowthIndicator::LengthHeightForAge
                    | GrowthIndicator::BmiForAge
            ) {
                return Ok(Vec::new());
            }
            let ds = dataset()?;
            let (domain_max, max_month) = if indicator == GrowthIndicator::WeightForAge {
                (WHO2007_WFA_MAX_DAY, 120.0)
            } else {
                (WHO2007_MAX_DAY, 228.0)
            };
            let grid = sample_int_grid(
                WHO2007_MIN_DAY,
                domain_max,
                window_min_x.map(|v| v as i64),
                window_max_x.map(|v| v as i64),
                90,
                target_points,
            );
            grid.into_iter()
                .map(|d| {
                    (
                        d.to_string(),
                        "days",
                        lookup_who2007_month_raw(ds, ind_key, sex, (d as f64) / WHO_DAYS_PER_MONTH, max_month),
                    )
                })
                .collect()
        }
        _ => return Ok(Vec::new()),
    };

    let mut bands = Vec::with_capacity(rows.len());
    for (x_value, x_unit, lms_opt) in rows {
        let Some(lms) = lms_opt else { continue };
        let p50 = format!("{:.4}", lms.m);
        bands.push(GrowthReferenceBandPointDto {
            x_value,
            x_unit: x_unit.into(),
            p3: lms_value_str(lms, BAND_Z_P3),
            p15: lms_value_str(lms, BAND_Z_P15),
            p50: p50.clone(),
            p85: lms_value_str(lms, BAND_Z_P85),
            p97: lms_value_str(lms, BAND_Z_P97),
            sd_neg3: lms_value_str(lms, -3.0),
            sd_neg2: lms_value_str(lms, -2.0),
            sd_neg1: lms_value_str(lms, -1.0),
            sd0: p50,
            sd_pos1: lms_value_str(lms, 1.0),
            sd_pos2: lms_value_str(lms, 2.0),
            sd_pos3: lms_value_str(lms, 3.0),
        });
    }
    Ok(bands)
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
    compute_local_growth_with_options(records, patient_id, indicator, false, None)
}

pub fn compute_local_growth_with_options(
    records: &ClinicalRecords<'_>,
    patient_id: &str,
    indicator: GrowthIndicator,
    include_reference_bands: bool,
    requested_reference_code: Option<&str>,
) -> Result<GrowthResponseDto> {
    records.authorize(Section::Measurements, ClinicalLevel::Read)?;
    let ds = dataset()?;
    let ig = intergrowth21_dataset()?;
    let req_ref = requested_reference_code
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let tz = super::adapters::outbound::read_account_time_zone(
        records.connection,
        &records.access.context,
    )
    .ok()
    .flatten();
    if let Some(code) = req_ref
        && !matches!(code, "who2006" | "who2007" | "intergrowth21_preterm")
    {
        return Err(ClinicalError::validation());
    }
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
                vital_sort_key(&a.measured_at, &a.measurement_id)
                    .cmp(&vital_sort_key(&b.measured_at, &b.measurement_id))
            });
            all
        }
        GrowthIndicator::WeightForLength | GrowthIndicator::BmiForAge => {
            for m in valid_of(MeasurementKind::Length)?
                .into_iter()
                .chain(valid_of(MeasurementKind::Height)?)
            {
                let day = crate::shared_kernel::clock::civil_date_from_rfc3339_in_tz(
                    &m.measured_at,
                    tz.as_deref(),
                )
                .map(|d| d.to_string())
                .unwrap_or_else(|| m.measured_at.chars().take(10).collect());
                lenhei_by_date.entry(day).or_default().push(m);
            }
            valid_of(MeasurementKind::Weight)?
        }
    };

    let mut points = Vec::new();
    let mut seen_ref_codes: std::collections::BTreeSet<String> = std::collections::BTreeSet::new();

    for row in primary_rows {
        let val = row.value.unwrap();
        let measured_date = crate::shared_kernel::clock::civil_date_from_rfc3339_in_tz(
            &row.measured_at,
            tz.as_deref(),
        );
        let measured_day: String = measured_date
            .map(|d| d.to_string())
            .unwrap_or_else(|| row.measured_at.chars().take(10).collect());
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
                postmenstrual_weeks: None,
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
        let pma_days = compute_pma_days(age_days, ga_weeks, ga_days);
        let pma_weeks = format_pma_weeks(pma_days);
        let bounded_pma_weeks = pma_days
            .filter(|&d| d <= INTERGROWTH21_PRETERM_MAX_PMA_DAYS)
            .and_then(|d| format_pma_weeks(Some(d)));
        let eff_days = corr.unwrap_or(age_days);

        let use_ig_preterm = req_ref == Some("intergrowth21_preterm")
            || (req_ref.is_none()
                && eff_days < 0
                && pma_days.is_some()
                && is_intergrowth21_indicator(indicator));

        if use_ig_preterm {
            let Some(pma) = pma_days else {
                points.push(GrowthPointDto {
                    measured_at: measured_day,
                    value: format!("{val}"),
                    age_days,
                    corrected_age_days: corr,
                    postmenstrual_weeks: pma_weeks,
                    x_value: age_days.to_string(),
                    x_unit: "days".into(),
                    z_score: None,
                    percentile: None,
                    length_height_adjustment_cm: None,
                    limit_explanation: Some(
                        "INTERGROWTH-21st Preterm aplica únicamente a nacidos prematuros (<37 semanas de gestación)."
                            .into(),
                    ),
                    reference_code: None,
                    source_measurement_id: row.measurement_id,
                    source_version: row.version,
                });
                continue;
            };
            if !is_intergrowth21_indicator(indicator) {
                points.push(GrowthPointDto {
                    measured_at: measured_day,
                    value: format!("{val}"),
                    age_days,
                    corrected_age_days: corr,
                    postmenstrual_weeks: pma_weeks,
                    x_value: pma.to_string(),
                    x_unit: "days".into(),
                    z_score: None,
                    percentile: None,
                    length_height_adjustment_cm: None,
                    limit_explanation: Some(
                        "INTERGROWTH-21st Preterm solo publica peso, longitud y perímetro cefálico (no IMC ni peso/longitud)."
                            .into(),
                    ),
                    reference_code: None,
                    source_measurement_id: row.measurement_id,
                    source_version: row.version,
                });
                continue;
            }
            if !(INTERGROWTH21_PRETERM_MIN_PMA_DAYS..=INTERGROWTH21_PRETERM_MAX_PMA_DAYS)
                .contains(&pma)
            {
                points.push(GrowthPointDto {
                    measured_at: measured_day,
                    value: format!("{val}"),
                    age_days,
                    corrected_age_days: corr,
                    postmenstrual_weeks: pma_weeks,
                    x_value: pma.to_string(),
                    x_unit: "days".into(),
                    z_score: None,
                    percentile: None,
                    length_height_adjustment_cm: None,
                    limit_explanation: Some(format!(
                        "Edad postmenstrual fuera del rango publicado (27–64 semanas / {INTERGROWTH21_PRETERM_MIN_PMA_DAYS}–{INTERGROWTH21_PRETERM_MAX_PMA_DAYS} días) para {} en intergrowth21_preterm; no se extrapola.",
                        indicator_key(indicator)
                    )),
                    reference_code: None,
                    source_measurement_id: row.measurement_id,
                    source_version: row.version,
                });
                continue;
            }
            let ind_key = indicator_key(indicator);
            if let Some(row_lms) = ig.pma_days.get(&(ind_key, sex, pma)).copied() {
                seen_ref_codes.insert("intergrowth21_preterm".to_owned());
                // Exact normal/log-normal Z-score without WHO SD23 adjustment.
                let z = z_score(val, row_lms, false);
                let pct = normal_percentile(z);
                points.push(GrowthPointDto {
                    measured_at: measured_day,
                    value: format!("{val}"),
                    age_days,
                    corrected_age_days: corr,
                    postmenstrual_weeks: pma_weeks,
                    x_value: pma.to_string(),
                    x_unit: "days".into(),
                    z_score: Some(format!("{z:.4}")),
                    percentile: Some(format!("{pct:.2}")),
                    length_height_adjustment_cm: None,
                    limit_explanation: None,
                    reference_code: Some("intergrowth21_preterm".to_owned()),
                    source_measurement_id: row.measurement_id,
                    source_version: row.version,
                });
            } else {
                points.push(GrowthPointDto {
                    measured_at: measured_day,
                    value: format!("{val}"),
                    age_days,
                    corrected_age_days: corr,
                    postmenstrual_weeks: pma_weeks,
                    x_value: pma.to_string(),
                    x_unit: "days".into(),
                    z_score: None,
                    percentile: None,
                    length_height_adjustment_cm: None,
                    limit_explanation: Some(
                        "Los parámetros INTERGROWTH-21st Preterm verificados no cubren este punto."
                            .into(),
                    ),
                    reference_code: None,
                    source_measurement_id: row.measurement_id,
                    source_version: row.version,
                });
            }
            continue;
        }

        if eff_days < 0 {
            points.push(GrowthPointDto {
                measured_at: measured_day,
                value: format!("{val}"),
                age_days,
                corrected_age_days: corr,
                postmenstrual_weeks: pma_weeks,
                x_value: eff_days.to_string(),
                x_unit: "days".into(),
                z_score: None,
                percentile: None,
                length_height_adjustment_cm: None,
                limit_explanation: Some(
                    "Edad gestacional corregida menor a 0 días (aún no alcanza edad de término para tablas OMS 2006); no se extrapola."
                        .into(),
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
        let used_code = match req_ref {
            Some("who2006") => "who2006",
            Some("who2007") => "who2007",
            _ => {
                if eff_days <= WHO2006_MAX_AGE_DAYS {
                    "who2006"
                } else if matches!(
                    indicator,
                    GrowthIndicator::WeightForAge
                        | GrowthIndicator::LengthHeightForAge
                        | GrowthIndicator::BmiForAge
                ) {
                    "who2007"
                } else {
                    "who2006"
                }
            }
        };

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
                        if used_code != "who2006" {
                            limit = Some("La referencia no publica este indicador.".into());
                        } else if eff_days <= WHO2006_MAX_AGE_DAYS {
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
                        if used_code == "who2006" {
                            if eff_days <= WHO2006_MAX_AGE_DAYS {
                                lms = ds
                                    .who2006_days
                                    .get(&("bmi_for_age", sex, eff_days))
                                    .copied();
                            } else {
                                limit = Some(format!(
                                    "Edad fuera del rango publicado (0–{WHO2006_MAX_AGE_DAYS} días); no se extrapola."
                                ));
                            }
                        } else {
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
                if used_code != "who2006" {
                    limit = Some("La referencia no publica este indicador.".into());
                } else if eff_days <= WHO2006_MAX_AGE_DAYS {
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
                if used_code == "who2006" {
                    if eff_days <= WHO2006_MAX_AGE_DAYS {
                        lms = ds
                            .who2006_days
                            .get(&("length_height_for_age", sex, eff_days))
                            .copied();
                    } else {
                        limit = Some(format!(
                            "Edad fuera del rango publicado (0–{WHO2006_MAX_AGE_DAYS} días); no se extrapola."
                        ));
                    }
                } else {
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
                if used_code == "who2006" {
                    if eff_days <= WHO2006_MAX_AGE_DAYS {
                        lms = ds
                            .who2006_days
                            .get(&("weight_for_age", sex, eff_days))
                            .copied();
                    } else {
                        limit = Some(format!(
                            "Edad fuera del rango publicado (0–{WHO2006_MAX_AGE_DAYS} días); no se extrapola."
                        ));
                    }
                } else {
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
                postmenstrual_weeks: bounded_pma_weeks,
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
                postmenstrual_weeks: bounded_pma_weeks,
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

    let mut ref_code = if seen_ref_codes.len() == 1 {
        seen_ref_codes.iter().next().cloned()
    } else {
        None
    };
    let mut reference_version: Option<String> = if seen_ref_codes.is_empty() {
        None
    } else if seen_ref_codes.contains("intergrowth21_preterm") && seen_ref_codes.len() == 1 {
        Some(INTERGROWTH21_PRETERM_VERSION.to_owned())
    } else if seen_ref_codes.len() > 1 && seen_ref_codes.contains("intergrowth21_preterm") {
        None
    } else {
        Some(WHO_LMS_VERSION.to_owned())
    };
    let mut reference_sha256: Option<String> = if seen_ref_codes.is_empty() {
        None
    } else if seen_ref_codes.contains("intergrowth21_preterm") && seen_ref_codes.len() == 1 {
        Some(INTERGROWTH21_PRETERM_DATASET_SHA256.to_owned())
    } else if seen_ref_codes.len() > 1 && seen_ref_codes.contains("intergrowth21_preterm") {
        None
    } else {
        Some(WHO_LMS_DATASET_SHA256.to_owned())
    };

    let mut reference_bands = Vec::new();
    if include_reference_bands
        && let Some(sex) = sex_code
    {
        let is_preterm = ga_weeks.is_some_and(|w| w < 37);
        let mut band_ref: Option<&str> = req_ref;
        if band_ref == Some("intergrowth21_preterm") && !is_preterm {
            band_ref = None;
        }
        let tz = super::adapters::outbound::read_account_time_zone(
            records.connection,
            &records.access.context,
        )
        .ok()
        .flatten();
        let today = crate::shared_kernel::clock::civil_today_in_tz(tz.as_deref());
        let today_eff = birth_date.map(|b| {
            let today_age = (today - b).num_days().max(0);
            corrected_age_days(today_age, ga_weeks, ga_days).unwrap_or(today_age)
        });
        if band_ref.is_none() && req_ref.is_none() {
            if let Some(last_ref) = points
                .iter()
                .rev()
                .find_map(|p| p.reference_code.as_deref())
            {
                band_ref = Some(last_ref);
            } else if let Some(te) = today_eff {
                band_ref = if is_preterm && te < 0 && is_intergrowth21_indicator(indicator) {
                    Some("intergrowth21_preterm")
                } else if te <= WHO2006_MAX_AGE_DAYS {
                    Some("who2006")
                } else if matches!(
                    indicator,
                    GrowthIndicator::WeightForAge
                        | GrowthIndicator::LengthHeightForAge
                        | GrowthIndicator::BmiForAge
                ) {
                    Some("who2007")
                } else {
                    Some("who2006")
                };
            }
        }
        if let Some(b_ref) = band_ref {
            let matching: Vec<&GrowthPointDto> = points
                .iter()
                .filter(|p| p.reference_code.as_deref() == Some(b_ref))
                .collect();
            let (win_min_x, win_max_x, last_eff) = if !matching.is_empty() {
                let xs: Vec<f64> = matching
                    .iter()
                    .filter_map(|p| p.x_value.parse::<f64>().ok())
                    .collect();
                let min_x = xs.iter().copied().reduce(f64::min);
                let max_x = xs.iter().copied().reduce(f64::max);
                let last_pt = matching[matching.len() - 1];
                let le = last_pt.corrected_age_days.unwrap_or(last_pt.age_days);
                (min_x, max_x, le)
            } else {
                (None, None, today_eff.unwrap_or(0))
            };
            let recumbent = last_eff <= WHO2006_RECUMBENT_MAX_DAYS;
            reference_bands = sample_growth_reference_bands(
                b_ref,
                indicator,
                sex,
                win_min_x,
                win_max_x,
                recumbent,
                50,
            )?;
            if !reference_bands.is_empty()
                && (reference_version.is_none() || seen_ref_codes.len() > 1)
            {
                if b_ref == "intergrowth21_preterm" {
                    reference_version = Some(INTERGROWTH21_PRETERM_VERSION.to_owned());
                    reference_sha256 = Some(INTERGROWTH21_PRETERM_DATASET_SHA256.to_owned());
                } else {
                    reference_version = Some(WHO_LMS_VERSION.to_owned());
                    reference_sha256 = Some(WHO_LMS_DATASET_SHA256.to_owned());
                }
                if ref_code.is_none() && seen_ref_codes.is_empty() {
                    ref_code = Some(b_ref.to_owned());
                }
            }
        }
    }

    // AUD-14 / D55: populate reference metadata for empty point sets and expose neonatology flag.
    let neonatology_module_active = super::adapters::outbound::read_account_specialty_modules(
        records.connection,
        &records.access.context,
    )
    .ok()
    .is_some_and(|mods| mods.iter().any(|m| m == "neonatology"));
    if points.is_empty() && ref_code.is_none() {
        let tz = super::adapters::outbound::read_account_time_zone(
            records.connection,
            &records.access.context,
        )
        .ok()
        .flatten();
        let today = crate::shared_kernel::clock::civil_today_in_tz(tz.as_deref());
        let is_preterm = ga_weeks.is_some_and(|w| w < 37);
        let fallback_ref = match req_ref {
            Some("intergrowth21_preterm") if is_preterm => Some("intergrowth21_preterm"),
            Some("intergrowth21_preterm") => None,
            Some(explicit) => Some(explicit),
            None => birth_date.map(|b| {
                let age_d = (today - b).num_days().max(0);
                let eff = corrected_age_days(age_d, ga_weeks, ga_days).unwrap_or(age_d);
                if is_preterm && eff < 0 && is_intergrowth21_indicator(indicator) {
                    "intergrowth21_preterm"
                } else if eff <= WHO2006_MAX_AGE_DAYS {
                    "who2006"
                } else if matches!(
                    indicator,
                    GrowthIndicator::WeightForAge
                        | GrowthIndicator::LengthHeightForAge
                        | GrowthIndicator::BmiForAge
                ) {
                    "who2007"
                } else {
                    "who2006"
                }
            }),
        };
        if let Some(rc) = fallback_ref {
            ref_code = Some(rc.to_owned());
            if rc == "intergrowth21_preterm" {
                reference_version = Some(INTERGROWTH21_PRETERM_VERSION.to_owned());
                reference_sha256 = Some(INTERGROWTH21_PRETERM_DATASET_SHA256.to_owned());
            } else {
                reference_version = Some(WHO_LMS_VERSION.to_owned());
                reference_sha256 = Some(WHO_LMS_DATASET_SHA256.to_owned());
            }
        }
    }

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
        reference_version,
        reference_sha256,
        uses_corrected_age,
        velocity_g_per_day,
        neonatology_module_active: Some(neonatology_module_active),
        signals,
        reference_bands,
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
        let mut prev_ref = first_pt.reference_code.as_deref();
        let mut peak_pt = *first_pt;
        let mut peak_lane = percentile_lane_index(first_p) as isize;
        let mut trough_pt = *first_pt;
        let mut trough_lane = peak_lane;
        for &curr_pt in rest {
            if let Some(curr_s) = &curr_pt.percentile
                && let Ok(curr_p) = curr_s.parse::<f64>()
            {
                let curr_lane = percentile_lane_index(curr_p) as isize;
                // AUD-40: keep percentile-lane continuity across who2006 <-> who2007;
                // reset only when crossing into/out of intergrowth21_preterm.
                let curr_ref = curr_pt.reference_code.as_deref();
                let crosses_ig = (prev_ref == Some("intergrowth21_preterm"))
                    != (curr_ref == Some("intergrowth21_preterm"));
                if crosses_ig {
                    prev_ref = curr_ref;
                    peak_pt = curr_pt;
                    peak_lane = curr_lane;
                    trough_pt = curr_pt;
                    trough_lane = curr_lane;
                    continue;
                }
                prev_ref = curr_ref;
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
        let actual_sha = hex_sha256_lf(bp_tables_bytes);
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
    label: &'static str,
    hr_range: (i64, i64),
    rr_range: (i64, i64),
}

const VITAL_RANGES: [VitalBracket; 6] = [
    VitalBracket {
        label: "Recién nacido (0–27 d)",
        hr_range: (100, 205),
        rr_range: (30, 60),
    },
    VitalBracket {
        label: "Lactante menor (1–11 m)",
        hr_range: (100, 180),
        rr_range: (30, 53),
    },
    VitalBracket {
        label: "Lactante mayor / Preescolar temprano (1–2 a)",
        hr_range: (98, 140),
        rr_range: (22, 37),
    },
    VitalBracket {
        label: "Preescolar (3–5 a)",
        hr_range: (80, 120),
        rr_range: (20, 28),
    },
    VitalBracket {
        label: "Escolar (6–11 a)",
        hr_range: (75, 118),
        rr_range: (18, 25),
    },
    VitalBracket {
        label: "Adolescente (12–18 a)",
        hr_range: (60, 100),
        rr_range: (12, 20),
    },
];

fn vital_bracket_with_years(age_days: i64, age_years: i64) -> Option<VitalBracket> {
    if age_days < 0 || age_years < 0 {
        return None;
    }
    if age_days <= 27 {
        return Some(VITAL_RANGES[0]);
    }
    if age_years == 0 {
        return Some(VITAL_RANGES[1]);
    }
    match age_years {
        1..=2 => Some(VITAL_RANGES[2]),
        3..=5 => Some(VITAL_RANGES[3]),
        6..=11 => Some(VITAL_RANGES[4]),
        12..=18 => Some(VITAL_RANGES[5]),
        _ => None,
    }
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
    evaluate_heart_rate_with_years(age_days, age_days.max(0) / 365, value, measured_at)
}

pub fn evaluate_heart_rate_with_years(
    age_days: i64,
    age_years: i64,
    value: f64,
    measured_at: &str,
) -> Option<VitalBoundEvaluationDto> {
    let bracket = vital_bracket_with_years(age_days, age_years)?;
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
    evaluate_respiratory_rate_with_years(age_days, age_days.max(0) / 365, value, measured_at)
}

pub fn evaluate_respiratory_rate_with_years(
    age_days: i64,
    age_years: i64,
    value: f64,
    measured_at: &str,
) -> Option<VitalBoundEvaluationDto> {
    let bracket = vital_bracket_with_years(age_days, age_years)?;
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

fn compute_map_mmhg(systolic_mmhg: Option<f64>, diastolic_mmhg: Option<f64>) -> Option<String> {
    let (s, d) = (systolic_mmhg?, diastolic_mmhg?);
    let rounded = (((s + 2.0 * d) / 3.0) * 10.0).round() / 10.0;
    Some(format_compact_num(rounded))
}

fn hypotension_threshold_sbp(age_years: i64, age_days: Option<i64>) -> Option<i64> {
    if !(0..=17).contains(&age_years) {
        return None;
    }
    if age_years == 0 {
        return Some(if age_days.is_some_and(|d| (0..=27).contains(&d)) {
            60
        } else {
            70
        });
    }
    if age_years < 10 {
        return Some(70 + 2 * age_years);
    }
    Some(90)
}

fn under_3y_orientative_bracket(
    age_years: i64,
    age_days: Option<i64>,
) -> (&'static str, &'static str) {
    if age_years == 0 {
        if age_days.is_some_and(|d| (0..=27).contains(&d)) {
            return (
                "Recién nacido (0–27 d)",
                "PAS 60–85 / PAD 35–55 / PAM 45–65 mmHg (rango orientativo neonatal)",
            );
        }
        return (
            "Lactante menor (1–11 m)",
            "PAS 70–100 / PAD 45–65 / PAM 55–75 mmHg (rango orientativo lactante)",
        );
    }
    (
        "Lactante mayor (1–2 a)",
        "PAS 75–105 / PAD 50–65 / PAM 60–80 mmHg (rango orientativo 1–2 años)",
    )
}

pub fn evaluate_pediatric_bp(
    sex: Option<SexAtBirth>,
    age_years: Option<i64>,
    height_percentile: Option<f64>,
    systolic_mmhg: Option<f64>,
    diastolic_mmhg: Option<f64>,
    measured_at: &str,
) -> Result<PediatricBpEvaluationDto> {
    evaluate_pediatric_bp_with_days(
        sex,
        age_years,
        None,
        height_percentile,
        systolic_mmhg,
        diastolic_mmhg,
        measured_at,
    )
}

pub fn evaluate_pediatric_bp_with_days(
    sex: Option<SexAtBirth>,
    age_years: Option<i64>,
    age_days: Option<i64>,
    height_percentile: Option<f64>,
    systolic_mmhg: Option<f64>,
    diastolic_mmhg: Option<f64>,
    measured_at: &str,
) -> Result<PediatricBpEvaluationDto> {
    evaluate_pediatric_bp_with_ref(
        sex,
        age_years,
        age_days,
        height_percentile,
        None,
        systolic_mmhg,
        diastolic_mmhg,
        measured_at,
    )
}

pub fn evaluate_pediatric_bp_with_ref(
    sex: Option<SexAtBirth>,
    age_years: Option<i64>,
    age_days: Option<i64>,
    height_percentile: Option<f64>,
    height_percentile_ref: Option<&str>,
    systolic_mmhg: Option<f64>,
    diastolic_mmhg: Option<f64>,
    measured_at: &str,
) -> Result<PediatricBpEvaluationDto> {
    let sys_str = systolic_mmhg.map(format_compact_num);
    let dia_str = diastolic_mmhg.map(format_compact_num);
    let map_str = compute_map_mmhg(systolic_mmhg, diastolic_mmhg);
    let make_unavail = |msg: &str, exp: String, hypo_sbp: Option<String>| PediatricBpEvaluationDto {
        measured_at: measured_at.to_owned(),
        systolic_mmhg: sys_str.clone(),
        diastolic_mmhg: dia_str.clone(),
        map_mmhg: map_str.clone(),
        height_percentile_used: None,
        height_percentile_reference: None,
        p90_sbp: None,
        p90_dbp: None,
        p95_sbp: None,
        p95_dbp: None,
        reference_source: None,
        hypotension_threshold_sbp: hypo_sbp,
        hypotension_signal: false,
        orientative_range_summary: None,
        category: "unavailable".into(),
        severity: "info".into(),
        message: msg.into(),
        limit_explanation: Some(exp),
        reference_note: None,
    };

    let Some(age_y) = age_years else {
        return Ok(make_unavail(
            "Sin fecha de nacimiento para evaluar presión arterial pediátrica AAP 2017.",
            "Falta fecha de nacimiento del paciente.".into(),
            None,
        ));
    };
    if systolic_mmhg.is_none() && diastolic_mmhg.is_none() {
        return Ok(make_unavail(
            "Sin valores de presión arterial registrados.",
            "Faltan valores sistólico y diastólico.".into(),
            None,
        ));
    }
    if !(0..=17).contains(&age_y) {
        return Ok(make_unavail(
            "La guía AAP 2017 aplica de 3 a 17 años.",
            format!("Edad {age_y} años fuera del rango AAP 2017 (3–17 años)."),
            None,
        ));
    }

    let hypo_sbp = hypotension_threshold_sbp(age_y, age_days);
    let hypo_sbp_str = hypo_sbp.map(|v| v.to_string());
    let hypotension_signal =
        systolic_mmhg.is_some_and(|s| hypo_sbp.is_some_and(|thr| s < thr as f64));

    if age_y < 3 {
        let (label, summary) = under_3y_orientative_bracket(age_y, age_days);
        let (category, msg) = if hypotension_signal {
            (
                "below_hypotension_threshold",
                format!(
                    "PAS {} mmHg por debajo del umbral orientativo de hipotensión PALS/OMS-OPS (<{} mmHg) para {label}. {summary}.",
                    sys_str.as_deref().unwrap_or(""),
                    hypo_sbp.unwrap_or(0)
                ),
            )
        } else {
            (
                "orientative_under_3y",
                format!(
                    "Referencia orientativa <3 años para {label}: {summary} (valor informativo; sin tabla percentilar AAP 2017)."
                ),
            )
        };
        return Ok(PediatricBpEvaluationDto {
            measured_at: measured_at.to_owned(),
            systolic_mmhg: sys_str,
            diastolic_mmhg: dia_str,
            map_mmhg: map_str,
            height_percentile_used: None,
            height_percentile_reference: None,
            p90_sbp: None,
            p90_dbp: None,
            p95_sbp: None,
            p95_dbp: None,
            reference_source: Some("neonatal_under_3y_orientative".into()),
            hypotension_threshold_sbp: hypo_sbp_str,
            hypotension_signal,
            orientative_range_summary: Some(summary.into()),
            category: category.into(),
            severity: "info".into(),
            message: msg,
            limit_explanation: Some(
                "La tabla percentilar AAP 2017 aplica de 3 a 17 años; se muestra rango orientativo <3 años y umbral de hipotensión PALS/OMS-OPS."
                    .into(),
            ),
            reference_note: None,
        });
    }

    if age_y >= 13 {
        let (category, mut msg) = if hypotension_signal {
            (
                "below_hypotension_threshold",
                format!(
                    "PAS {} mmHg por debajo del umbral orientativo de hipotensión PALS/OMS-OPS (<{} mmHg en >=10 años).",
                    sys_str.as_deref().unwrap_or(""),
                    hypo_sbp.unwrap_or(0)
                ),
            )
        } else if systolic_mmhg.is_some_and(|s| s >= 140.0)
            || diastolic_mmhg.is_some_and(|d| d >= 90.0)
        {
            (
                "stage_2_range",
                "PA en rango orientativo de estadio 2 AAP 2017 (>=140/90 mmHg en >=13 años)."
                    .into(),
            )
        } else if systolic_mmhg.is_some_and(|s| s >= 130.0)
            || diastolic_mmhg.is_some_and(|d| d >= 80.0)
        {
            (
                "stage_1_range",
                "PA en rango orientativo de estadio 1 AAP 2017 (130–139/80–89 mmHg en >=13 años)."
                    .into(),
            )
        } else if systolic_mmhg.is_some_and(|s| s >= 120.0)
            && diastolic_mmhg.is_none_or(|d| d < 80.0)
        {
            (
                "elevated",
                "PA en rango orientativo elevado AAP 2017 (120–129/<80 mmHg en >=13 años).".into(),
            )
        } else {
            (
                "normal",
                "PA dentro de rango orientativo normal AAP 2017 (<120/<80 mmHg en >=13 años)."
                    .into(),
            )
        };
        if hypotension_signal {
            if diastolic_mmhg.is_some_and(|d| d >= 90.0) {
                msg.push_str(&format!(
                    " Nota: PAD {} mmHg en rango de estadio 2 AAP 2017 (>=90 mmHg).",
                    dia_str.as_deref().unwrap_or("")
                ));
            } else if diastolic_mmhg.is_some_and(|d| d >= 80.0) {
                msg.push_str(&format!(
                    " Nota: PAD {} mmHg en rango de estadio 1 AAP 2017 (>=80 mmHg).",
                    dia_str.as_deref().unwrap_or("")
                ));
            }
        }
        return Ok(PediatricBpEvaluationDto {
            measured_at: measured_at.to_owned(),
            systolic_mmhg: sys_str,
            diastolic_mmhg: dia_str,
            map_mmhg: map_str,
            height_percentile_used: None,
            height_percentile_reference: None,
            p90_sbp: None,
            p90_dbp: None,
            p95_sbp: None,
            p95_dbp: None,
            reference_source: Some("aap_2017".into()),
            hypotension_threshold_sbp: hypo_sbp_str,
            hypotension_signal,
            orientative_range_summary: None,
            category: category.into(),
            severity: "info".into(),
            message: msg,
            limit_explanation: None,
            reference_note: None,
        });
    }

    let Some(sex_val) = sex.filter(|s| matches!(s, SexAtBirth::Male | SexAtBirth::Female)) else {
        if hypotension_signal {
            return Ok(PediatricBpEvaluationDto {
                measured_at: measured_at.to_owned(),
                systolic_mmhg: sys_str.clone(),
                diastolic_mmhg: dia_str,
                map_mmhg: map_str,
                height_percentile_used: None,
                height_percentile_reference: None,
                p90_sbp: None,
                p90_dbp: None,
                p95_sbp: None,
                p95_dbp: None,
                reference_source: None,
                hypotension_threshold_sbp: hypo_sbp_str,
                hypotension_signal: true,
                orientative_range_summary: None,
                category: "below_hypotension_threshold".into(),
                severity: "info".into(),
                message: format!(
                    "PAS {} mmHg por debajo del umbral orientativo de hipotensión PALS/OMS-OPS (<{} mmHg). Falta sexo al nacer para tablas AAP 2017.",
                    sys_str.as_deref().unwrap_or(""),
                    hypo_sbp.unwrap_or(0)
                ),
                limit_explanation: Some("Falta sexo al nacer en el perfil clínico.".into()),
                reference_note: None,
            });
        }
        return Ok(make_unavail(
            "Falta sexo biológico al nacer para consultar tablas AAP 2017.",
            "Falta sexo al nacer en el perfil clínico.".into(),
            hypo_sbp_str,
        ));
    };

    let Some(hp) = height_percentile else {
        if hypotension_signal {
            return Ok(PediatricBpEvaluationDto {
                measured_at: measured_at.to_owned(),
                systolic_mmhg: sys_str.clone(),
                diastolic_mmhg: dia_str,
                map_mmhg: map_str,
                height_percentile_used: None,
                height_percentile_reference: None,
                p90_sbp: None,
                p90_dbp: None,
                p95_sbp: None,
                p95_dbp: None,
                reference_source: None,
                hypotension_threshold_sbp: hypo_sbp_str,
                hypotension_signal: true,
                orientative_range_summary: None,
                category: "below_hypotension_threshold".into(),
                severity: "info".into(),
                message: format!(
                    "PAS {} mmHg por debajo del umbral orientativo de hipotensión PALS/OMS-OPS (<{} mmHg). Falta percentil de talla para tablas AAP 2017.",
                    sys_str.as_deref().unwrap_or(""),
                    hypo_sbp.unwrap_or(0)
                ),
                limit_explanation: Some(
                    "Se requiere percentil de talla para edades de 3 a 12 años.".into(),
                ),
                reference_note: None,
            });
        }
        return Ok(make_unavail(
            "Falta talla/longitud reciente para determinar el percentil de talla AAP 2017.",
            "Se requiere percentil de talla para edades de 3 a 12 años.".into(),
            hypo_sbp_str,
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

    let (category, mut msg) = if hypotension_signal {
        (
            "below_hypotension_threshold",
            format!(
                "PAS {} mmHg por debajo del umbral orientativo de hipotensión PALS/OMS-OPS (<{} mmHg; P90={p90_sbp_s}/{p90_dbp_s} mmHg).",
                sys_str.as_deref().unwrap_or(""),
                hypo_sbp.unwrap_or(0)
            ),
        )
    } else if systolic_mmhg.is_some_and(|s| s >= s2_sbp)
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
    if hypotension_signal {
        if diastolic_mmhg.is_some_and(|d| d >= s2_dbp) {
            msg.push_str(&format!(
                " Nota: PAD {} mmHg en rango de estadio 2 AAP 2017 (>= {} mmHg).",
                dia_str.as_deref().unwrap_or(""),
                format_compact_num(s2_dbp)
            ));
        } else if diastolic_mmhg.is_some_and(|d| d >= s1_dbp) {
            msg.push_str(&format!(
                " Nota: PAD {} mmHg en rango de estadio 1 AAP 2017 (>= {} mmHg).",
                dia_str.as_deref().unwrap_or(""),
                format_compact_num(s1_dbp)
            ));
        }
    }

    Ok(PediatricBpEvaluationDto {
        measured_at: measured_at.to_owned(),
        systolic_mmhg: sys_str,
        diastolic_mmhg: dia_str,
        map_mmhg: map_str,
        height_percentile_used: Some(format!("{hp:.1}")),
        height_percentile_reference: Some(
            height_percentile_ref
                .unwrap_or(if age_y >= 5 { "who2007" } else { "who2006" })
                .into(),
        ),
        p90_sbp: Some(p90_sbp_s),
        p90_dbp: Some(p90_dbp_s),
        p95_sbp: Some(p95_sbp_s),
        p95_dbp: Some(p95_dbp_s),
        reference_source: Some("aap_2017".into()),
        hypotension_threshold_sbp: hypo_sbp_str,
        hypotension_signal,
        orientative_range_summary: None,
        category: category.into(),
        severity: "info".into(),
        message: msg,
        limit_explanation: None,
        reference_note: Some(AAP2017_HEIGHT_REF_NOTE.into()),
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

    let tz = super::adapters::outbound::read_account_time_zone(
        records.connection,
        &records.access.context,
    )
    .ok()
    .flatten();
    let today = crate::shared_kernel::clock::civil_today_in_tz(tz.as_deref());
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
        let d = crate::shared_kernel::clock::civil_date_from_rfc3339_in_tz(&m.measured_at, tz.as_deref())?;
        let day = d.to_string();
        let b = birth_date?;
        let m_age = (d - b).num_days();
        if m_age < 0 {
            return None;
        }
        let m_years = completed_years_between(b, d)?;
        evaluate_heart_rate_with_years(m_age, m_years, m.value?, &day)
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
        let d = crate::shared_kernel::clock::civil_date_from_rfc3339_in_tz(&m.measured_at, tz.as_deref())?;
        let day = d.to_string();
        let b = birth_date?;
        let m_age = (d - b).num_days();
        if m_age < 0 {
            return None;
        }
        let m_years = completed_years_between(b, d)?;
        evaluate_respiratory_rate_with_years(m_age, m_years, m.value?, &day)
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
        let bp_date = crate::shared_kernel::clock::civil_date_from_rfc3339_in_tz(&bp.measured_at, tz.as_deref());
        let day = bp_date
            .map(|d| d.to_string())
            .unwrap_or_else(|| bp.measured_at.chars().take(10).collect());
        if let (Some(b), Some(md)) = (birth_date, bp_date)
            && md < b
        {
            Some(PediatricBpEvaluationDto {
                measured_at: day,
                systolic_mmhg: bp.systolic_value.map(format_compact_num),
                diastolic_mmhg: bp.diastolic_value.map(format_compact_num),
                map_mmhg: compute_map_mmhg(bp.systolic_value, bp.diastolic_value),
                height_percentile_used: None,
                height_percentile_reference: None,
                p90_sbp: None,
                p90_dbp: None,
                p95_sbp: None,
                p95_dbp: None,
                reference_source: None,
                hypotension_threshold_sbp: None,
                hypotension_signal: false,
                orientative_range_summary: None,
                category: "unavailable".into(),
                severity: "info".into(),
                message: "La medición de presión arterial precede a la fecha de nacimiento.".into(),
                limit_explanation: Some("Fecha de medición anterior al nacimiento.".into()),
                reference_note: None,
            })
        } else {
            let bp_age_years = match (birth_date, bp_date) {
                (Some(b), Some(md)) => completed_years_between(b, md),
                _ => None,
            };
            let height_pair: Option<(f64, Option<String>)> = if bp_age_years.is_some_and(|y| (3..=12).contains(&y))
                && let Some(bp_d) = bp_date
            {
                let mut kind_by_id: BTreeMap<String, MeasurementKind> = BTreeMap::new();
                for m in records.measurements(patient_id, MeasurementKind::Height)? {
                    kind_by_id.insert(m.measurement_id, m.kind);
                }
                for m in records.measurements(patient_id, MeasurementKind::Length)? {
                    kind_by_id.insert(m.measurement_id, m.kind);
                }
                compute_local_growth(records, patient_id, GrowthIndicator::LengthHeightForAge)?
                    .points
                    .into_iter()
                    .filter_map(|p| {
                        let pct = p.percentile.and_then(|s| s.parse::<f64>().ok())?;
                        let p_date_str: String = p.measured_at.chars().take(10).collect();
                        let p_date = NaiveDate::parse_from_str(&p_date_str, "%Y-%m-%d").ok()?;
                        let diff_days = (p_date - bp_d).num_days().abs();
                        if diff_days > 365 {
                            return None;
                        }
                        let kind_rank = match kind_by_id.get(&p.source_measurement_id) {
                            Some(MeasurementKind::Height) => 0u8,
                            _ => 1u8,
                        };
                        let recency_key = std::cmp::Reverse((p.measured_at, p.source_measurement_id));
                        Some((diff_days, kind_rank, recency_key, pct, p.reference_code))
                    })
                    .min_by(|a, b| (a.0, a.1, &a.2).cmp(&(b.0, b.1, &b.2)))
                    .map(|(_, _, _, pct, rcode)| (pct, rcode))
            } else {
                None
            };
            let height_pct = height_pair.as_ref().map(|(pct, _)| *pct);
            let height_pct_ref = height_pair.as_ref().and_then(|(_, r)| r.as_deref());
            let bp_age_days = match (birth_date, bp_date) {
                (Some(b), Some(md)) => {
                    let d = (md - b).num_days();
                    (d >= 0).then_some(d)
                }
                _ => None,
            };
            Some(evaluate_pediatric_bp_with_ref(
                sex,
                bp_age_years,
                bp_age_days,
                height_pct,
                height_pct_ref,
                bp.systolic_value,
                bp.diastolic_value,
                &day,
            )?)
        }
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
            billing_permissions: None,
            checked_at_millis: 1,
        };
        let as_of = NaiveDate::from_ymd_opt(2026, 4, 11).unwrap();

        let mut records = ClinicalRecords {
            connection: &mut conn,
            access: &full_access,
        };
        crate::tests::components::clinical_records::test_support::seed_account_modules(
            records.connection,
            &scope,
            "VE",
            "[\"pediatrics\",\"neonatology\"]",
        );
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
                postmenstrual_weeks: None,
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
                postmenstrual_weeks: None,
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
        assert_eq!(bp_s1.map_mmhg.as_deref(), Some("88.7"));
        assert_eq!(bp_s1.reference_source.as_deref(), Some("aap_2017"));
        assert_eq!(bp_s1.hypotension_threshold_sbp.as_deref(), Some("80"));
        assert!(!bp_s1.hypotension_signal);

        // <3y orientative BP/MAP and neonatal hypotension threshold
        let bp_infant = evaluate_pediatric_bp_with_days(
            Some(SexAtBirth::Male),
            Some(0),
            Some(20),
            None,
            Some(72.0),
            Some(45.0),
            "2026-02-04",
        )
        .unwrap();
        assert_eq!(bp_infant.category, "orientative_under_3y");
        assert_eq!(
            bp_infant.reference_source.as_deref(),
            Some("neonatal_under_3y_orientative")
        );
        assert_eq!(bp_infant.map_mmhg.as_deref(), Some("54"));
        assert_eq!(bp_infant.hypotension_threshold_sbp.as_deref(), Some("60"));
        assert!(!bp_infant.hypotension_signal);
        assert!(bp_infant.orientative_range_summary.is_some());

        let bp_hypo = evaluate_pediatric_bp_with_days(
            Some(SexAtBirth::Male),
            Some(0),
            Some(20),
            None,
            Some(55.0),
            Some(32.0),
            "2026-02-04",
        )
        .unwrap();
        assert_eq!(bp_hypo.category, "below_hypotension_threshold");
        assert!(bp_hypo.hypotension_signal);
    }

    #[test]
    fn intergrowth21_preterm_sha256_bands_and_reference_switch_match_api_oracle() {
        let ig = intergrowth21_dataset().unwrap();
        // API oracle: male, 32w0d, age 10d -> PMA 234d (33.4w), value 2.0 kg
        let lms = ig.pma_days[&("weight_for_age", 1, 234)];
        let z = z_score(2.0, lms, false);
        let pct = normal_percentile(z);
        assert!((z - 0.2986).abs() <= 0.0001, "z={z}");
        assert!((pct - 61.74).abs() <= 0.01, "pct={pct}");
        assert_eq!(format_pma_weeks(Some(234)).as_deref(), Some("33.4"));

        // Deterministic 50-point bands matching API oracle
        let ig_bands = sample_growth_reference_bands(
            "intergrowth21_preterm",
            GrowthIndicator::WeightForAge,
            1,
            None,
            None,
            true,
            50,
        )
        .unwrap();
        assert_eq!(ig_bands.len(), 50);
        assert_eq!(ig_bands[0].x_value, "189");
        assert_eq!(ig_bands[0].p50, "0.6718");
        assert_eq!(ig_bands[49].x_value, "448");
        assert_eq!(ig_bands[49].p50, "7.7875");

        let ig_bmi = sample_growth_reference_bands(
            "intergrowth21_preterm",
            GrowthIndicator::BmiForAge,
            1,
            None,
            None,
            true,
            50,
        )
        .unwrap();
        assert!(ig_bmi.is_empty());

        let who_bands = sample_growth_reference_bands(
            "who2006",
            GrowthIndicator::WeightForAge,
            1,
            None,
            None,
            true,
            50,
        )
        .unwrap();
        assert_eq!(who_bands.len(), 50);
        assert_eq!(who_bands[0].x_value, "0");
        assert_eq!(who_bands[0].p50, "3.3464");
        assert_eq!(who_bands[49].x_value, "1826");
        assert_eq!(who_bands[49].p50, "18.3352");

        // Lane crossing resets when switching reference_code
        let cross_ref_pts = vec![
            GrowthPointDto {
                measured_at: "2026-01-10".into(),
                value: "2.0".into(),
                age_days: 10,
                corrected_age_days: Some(-46),
                postmenstrual_weeks: Some("33.4".into()),
                x_value: "234".into(),
                x_unit: "days".into(),
                z_score: Some("1.5000".into()),
                percentile: Some("93.32".into()),
                length_height_adjustment_cm: None,
                limit_explanation: None,
                reference_code: Some("intergrowth21_preterm".into()),
                source_measurement_id: "m1".into(),
                source_version: 1,
            },
            GrowthPointDto {
                measured_at: "2026-03-01".into(),
                value: "3.1".into(),
                age_days: 60,
                corrected_age_days: Some(4),
                postmenstrual_weeks: Some("40.6".into()),
                x_value: "4".into(),
                x_unit: "days".into(),
                z_score: Some("-0.5000".into()),
                percentile: Some("30.85".into()),
                length_height_adjustment_cm: None,
                limit_explanation: None,
                reference_code: Some("who2006".into()),
                source_measurement_id: "m2".into(),
                source_version: 1,
            },
        ];
        let (_, signals) =
            evaluate_growth_signals(GrowthIndicator::WeightForAge, &cross_ref_pts, None);
        assert!(
            signals
                .iter()
                .all(|s| !s.code.starts_with("percentile_lane_crossing_")),
            "unexpected crossing signal across reference switch: {signals:?}"
        );

        // Explicit reference_code mismatch must return limit (not fall back to the other table)
        let mut conn = crate::platform::sqlite::open(std::path::Path::new(":memory:")).unwrap();
        let scope: OperationContext = serde_json::from_value(json!({
            "accountId": "019a1234-0000-7000-8000-000000000001",
            "userId": "019a1234-0000-7000-8000-000000000002",
            "deviceId": "019a1234-0000-7000-8000-000000000003",
            "permissionEpoch": 1
        }))
        .unwrap();
        let patient_infant = "019a1234-0000-7000-8000-000000000091";
        let patient_child = "019a1234-0000-7000-8000-000000000092";
        conn.execute(
            "INSERT INTO patient_profile_view (account_id,user_id,device_id,patient_id,full_name,birth_date,phone_code,phone,identification_basis,completion_status,status,created_at,updated_at,version) VALUES (?1,?2,?3,?4,'Infant','2026-01-01',NULL,NULL,'own_document','complete','active',NULL,NULL,1)",
            rusqlite::params![scope.account_id.as_str(), scope.user_id.as_str(), scope.device_id.as_str(), patient_infant],
        ).unwrap();
        conn.execute(
            "INSERT INTO patient_profile_view (account_id,user_id,device_id,patient_id,full_name,birth_date,phone_code,phone,identification_basis,completion_status,status,created_at,updated_at,version) VALUES (?1,?2,?3,?4,'Child7y','2019-01-01',NULL,NULL,'own_document','complete','active',NULL,NULL,1)",
            rusqlite::params![scope.account_id.as_str(), scope.user_id.as_str(), scope.device_id.as_str(), patient_child],
        ).unwrap();
        let perms = json!({
            "clinicalProfile": "read_write", "conditions": "none", "allergies": "none",
            "encounters": "none", "notes": "none", "measurements": "read_write",
            "immunizations": "none", "antecedents": "none", "carePlans": "none",
            "declaredMedications": "none", "diagnosticReports": "none", "specialtyTemplates": "none"
        });
        let access = AccountAccess {
            context: scope,
            role: AccessRole::Owner,
            status: AccessStatus::Active,
            allowed_actions:
                crate::tests::components::clinical_records::test_support::offline_clinical_actions(),
            clinical_permissions: Some(serde_json::from_value(perms).unwrap()),
            clinical_document_permissions: None,
            inventory_permissions: None,
            billing_permissions: None,
            checked_at_millis: 1,
        };
        let as_of = NaiveDate::from_ymd_opt(2026, 4, 1).unwrap();
        let mut records = ClinicalRecords {
            connection: &mut conn,
            access: &access,
        };
        for p in [patient_infant, patient_child] {
            records
                .set_sex_at_birth(
                    SexAtBirthInput {
                        patient_id: p.into(),
                        sex: Some(SexAtBirth::Male),
                        source: None,
                        as_of,
                    },
                    None,
                    &UuidV7Generator,
                    &SystemClock,
                )
                .unwrap();
        }
        records
            .record_measurement(
                NewMeasurement {
                    patient_id: patient_infant.into(),
                    encounter: None,
                    kind: MeasurementKind::Weight,
                    measured_at: Some("2026-04-01T10:00:00Z".into()),
                    captured_at_local: None,
                    method: None,
                    body_site: None,
                    value: Some(6.0),
                    systolic_value: None,
                    diastolic_value: None,
                    unit: "kg".into(),
                },
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap();
        records
            .record_measurement(
                NewMeasurement {
                    patient_id: patient_child.into(),
                    encounter: None,
                    kind: MeasurementKind::Weight,
                    measured_at: Some("2026-04-01T10:00:00Z".into()),
                    captured_at_local: None,
                    method: None,
                    body_site: None,
                    value: Some(23.0),
                    systolic_value: None,
                    diastolic_value: None,
                    unit: "kg".into(),
                },
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap();

        let infant_who2007 = compute_local_growth_with_options(
            &records,
            patient_infant,
            GrowthIndicator::WeightForAge,
            false,
            Some("who2007"),
        )
        .unwrap();
        assert!(infant_who2007.points[0].z_score.is_none());
        assert!(infant_who2007.points[0].limit_explanation.is_some());

        let child_who2006 = compute_local_growth_with_options(
            &records,
            patient_child,
            GrowthIndicator::WeightForAge,
            false,
            Some("who2006"),
        )
        .unwrap();
        assert!(child_who2006.points[0].z_score.is_none());
        assert!(child_who2006.points[0].limit_explanation.is_some());

        let invalid_ref = compute_local_growth_with_options(
            &records,
            patient_infant,
            GrowthIndicator::WeightForAge,
            false,
            Some("fenton"),
        );
        assert!(invalid_ref.is_err());

        // Pre-birth blood pressure (e.g., after a birth_date correction) returns exact API parity message
        records
            .record_measurement(
                NewMeasurement {
                    patient_id: patient_infant.into(),
                    encounter: None,
                    kind: MeasurementKind::BloodPressure,
                    measured_at: Some("2026-02-01T10:00:00Z".into()),
                    captured_at_local: None,
                    method: None,
                    body_site: None,
                    value: None,
                    systolic_value: Some(80.0),
                    diastolic_value: Some(50.0),
                    unit: "mm[Hg]".into(),
                },
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap();
        records
            .connection
            .execute(
                "UPDATE patient_profile_view SET birth_date = '2026-03-01' WHERE patient_id = ?1",
                rusqlite::params![patient_infant],
            )
            .unwrap();
        let pre_birth_vitals = compute_local_pediatric_vitals(&records, patient_infant).unwrap();
        let pre_bp = pre_birth_vitals.blood_pressure.unwrap();
        assert_eq!(pre_bp.category, "unavailable");
        assert_eq!(
            pre_bp.message,
            "La medición de presión arterial precede a la fecha de nacimiento."
        );
        assert_eq!(pre_bp.map_mmhg.as_deref(), Some("60"));
    }

    #[test]
    fn aap2017_multicell_crlf_tz_empty_points_and_z_edge_cases() {
        // 1. CRLF normalization produces identical SHA-256 to LF
        let lf = b"Sex\tAgemos\tL\tM\tS\n1\t0\t0.1\t3.3\t0.14\n";
        let crlf = b"Sex\tAgemos\tL\tM\tS\r\n1\t0\t0.1\t3.3\t0.14\r\n";
        assert_eq!(hex_sha256_lf(lf), hex_sha256_lf(crlf));

        // 2. UTC-4 (America/Caracas) 20:30 VET = 00:30Z next day stays on local civil day
        assert_eq!(
            crate::shared_kernel::clock::civil_date_from_rfc3339_in_tz(
                "2026-12-22T00:30:00Z",
                Some("America/Caracas")
            ),
            NaiveDate::from_ymd_opt(2026, 12, 21)
        );
        assert_eq!(
            crate::shared_kernel::clock::civil_date_from_rfc3339_in_tz(
                "2026-12-22T04:00:00Z",
                Some("America/Caracas")
            ),
            NaiveDate::from_ymd_opt(2026, 12, 22)
        );

        // 3. AAP 2017 multi-cell checks: boys/girls, 13-17y fixed thresholds, isolated SBP hypotension
        let boy_8y = evaluate_pediatric_bp_with_days(
            Some(SexAtBirth::Male),
            Some(8),
            Some(8 * 365 + 2),
            Some(50.0),
            Some(102.0),
            Some(62.0),
            "2026-06-01",
        )
        .unwrap();
        assert_eq!(boy_8y.category, "normal");
        assert!(boy_8y.p90_sbp.is_some() && boy_8y.p95_sbp.is_some());

        let girl_10y_elevated = evaluate_pediatric_bp_with_days(
            Some(SexAtBirth::Female),
            Some(10),
            Some(10 * 365 + 2),
            Some(50.0),
            Some(114.0),
            Some(68.0),
            "2026-06-01",
        )
        .unwrap();
        assert_eq!(girl_10y_elevated.category, "elevated");

        let teen_15y_stage1 = evaluate_pediatric_bp_with_days(
            Some(SexAtBirth::Male),
            Some(15),
            Some(15 * 365 + 3),
            None,
            Some(132.0),
            Some(82.0),
            "2026-06-01",
        )
        .unwrap();
        assert_eq!(teen_15y_stage1.category, "stage_1_range");

        let isolated_hypo = evaluate_pediatric_bp_with_days(
            None,
            Some(6),
            Some(6 * 365 + 1),
            None,
            Some(70.0),
            None,
            "2026-06-01",
        )
        .unwrap();
        assert_eq!(isolated_hypo.category, "below_hypotension_threshold");
        assert!(isolated_hypo.hypotension_signal);
        assert!(isolated_hypo.hypotension_threshold_sbp.is_some());

        // 4. Empty points with include_reference_bands = true/false returns proper reference metadata
        let mut conn = crate::platform::sqlite::open(std::path::Path::new(":memory:")).unwrap();
        let scope: OperationContext = serde_json::from_value(json!({
            "accountId": "019a1234-0000-7000-8000-000000000001",
            "userId": "019a1234-0000-7000-8000-000000000002",
            "deviceId": "019a1234-0000-7000-8000-000000000003",
            "permissionEpoch": 1
        }))
        .unwrap();
        crate::tests::components::clinical_records::test_support::seed_account_modules(
            &conn,
            &scope,
            "VE",
            r#"["pediatrics","neonatology"]"#,
        );
        let preterm = "019a1234-0000-7000-8000-000000000095";
        conn.execute(
            "INSERT INTO patient_profile_view (account_id,user_id,device_id,patient_id,full_name,birth_date,phone_code,phone,identification_basis,completion_status,status,created_at,updated_at,version) VALUES (?1,?2,?3,?4,'Preterm32w','2026-03-20',NULL,NULL,'own_document','complete','active',NULL,NULL,1)",
            rusqlite::params![scope.account_id.as_str(), scope.user_id.as_str(), scope.device_id.as_str(), preterm],
        )
        .unwrap();
        let perms = json!({
            "clinicalProfile": "read_write", "conditions": "none", "allergies": "none",
            "encounters": "none", "notes": "none", "measurements": "read_write",
            "immunizations": "none", "antecedents": "none", "carePlans": "none",
            "declaredMedications": "none", "diagnosticReports": "none", "specialtyTemplates": "none"
        });
        let access = AccountAccess {
            context: scope,
            role: AccessRole::Owner,
            status: AccessStatus::Active,
            allowed_actions:
                crate::tests::components::clinical_records::test_support::offline_clinical_actions(),
            clinical_permissions: Some(serde_json::from_value(perms).unwrap()),
            clinical_document_permissions: None,
            inventory_permissions: None,
            billing_permissions: None,
            checked_at_millis: 1,
        };
        let mut records = ClinicalRecords {
            connection: &mut conn,
            access: &access,
        };
        let as_of = NaiveDate::from_ymd_opt(2026, 4, 1).unwrap();
        let sex_op_id = match records
            .set_sex_at_birth(
                SexAtBirthInput {
                    patient_id: preterm.into(),
                    sex: Some(SexAtBirth::Female),
                    source: None,
                    as_of,
                },
                None,
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap()
        {
            crate::components::clinical_records::application::MutationOutcome::Saved {
                operation_id,
            } => operation_id,
            other => panic!("expected Saved, got {other:?}"),
        };
        records
            .set_perinatal_profile(
                PerinatalProfileInput {
                    patient_id: preterm.into(),
                    gestational_age_weeks: Some(Some(32)),
                    gestational_age_days: Some(Some(0)),
                    birth_weight_g: Some(Some(1650)),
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
                    source: None,
                    as_of,
                },
                Some(crate::components::clinical_records::application::EditBase::LocalOperation(
                    crate::shared_kernel::id::OperationId::try_from(sex_op_id).unwrap(),
                )),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap();
        let empty_with_bands = compute_local_growth_with_options(
            &records,
            preterm,
            GrowthIndicator::WeightForAge,
            true,
            Some("intergrowth21_preterm"),
        )
        .unwrap();
        assert!(empty_with_bands.points.is_empty());
        assert_eq!(
            empty_with_bands.reference_code.as_deref(),
            Some("intergrowth21_preterm")
        );
        assert!(empty_with_bands.reference_sha256.is_some());
        assert!(!empty_with_bands.reference_bands.is_empty());

        let empty_no_bands = compute_local_growth_with_options(
            &records,
            preterm,
            GrowthIndicator::WeightForAge,
            false,
            Some("intergrowth21_preterm"),
        )
        .unwrap();
        assert!(empty_no_bands.points.is_empty());
        assert_eq!(
            empty_no_bands.reference_code.as_deref(),
            Some("intergrowth21_preterm")
        );
        assert!(empty_no_bands.reference_bands.is_empty());

        // 5. Severe negative Z (< -3) and continuous who2006 <-> who2007 lane crossing at age 5
        let who = dataset().unwrap();
        let lms_5y = who.who2006_days[&("weight_for_age", 1, 1826)];
        let low_z = z_score(9.5, lms_5y, true);
        assert!(low_z < -3.0, "expected Z < -3, got {low_z}");

        let who_lane_pts = vec![
            GrowthPointDto {
                measured_at: "2026-01-01".into(),
                value: "17.0".into(),
                age_days: 1640,
                corrected_age_days: None,
                postmenstrual_weeks: None,
                x_value: "1640".into(),
                x_unit: "days".into(),
                z_score: Some("0.5000".into()),
                percentile: Some("69.15".into()),
                length_height_adjustment_cm: None,
                limit_explanation: None,
                reference_code: Some("who2006".into()),
                source_measurement_id: "m10".into(),
                source_version: 1,
            },
            GrowthPointDto {
                measured_at: "2027-01-01".into(),
                value: "14.0".into(),
                age_days: 2005,
                corrected_age_days: None,
                postmenstrual_weeks: None,
                x_value: "66".into(),
                x_unit: "months".into(),
                z_score: Some("-2.1000".into()),
                percentile: Some("1.79".into()),
                length_height_adjustment_cm: None,
                limit_explanation: None,
                reference_code: Some("who2007".into()),
                source_measurement_id: "m11".into(),
                source_version: 1,
            },
        ];
        let (_, lane_signals) =
            evaluate_growth_signals(GrowthIndicator::WeightForAge, &who_lane_pts, None);
        assert!(
            lane_signals
                .iter()
                .any(|s| s.code.starts_with("percentile_lane_crossing_")),
            "expected continuous who2006->who2007 crossing signal, got {lane_signals:?}"
        );
    }

    #[test]
    fn second_pass_bp_height_ref_leap_year_vitals_and_empty_growth_meta() {
        // 1. Cross-boundary BP height percentile ref propagates paired height's ref ("who2006")
        let bp = evaluate_pediatric_bp_with_ref(
            Some(SexAtBirth::Male),
            Some(5),
            Some(1865),
            Some(50.0),
            Some("who2006"),
            Some(95.0),
            Some(58.0),
            "2026-06-01",
        )
        .unwrap();
        assert_eq!(bp.height_percentile_reference.as_deref(), Some("who2006"));

        // 2. Leap-year 18y364d (~6939-6940 days, calendar age_years=18) returns Some HR/RR
        let hr = evaluate_heart_rate_with_years(6940, 18, 72.0, "2026-12-31");
        assert!(hr.is_some());
        let rr = evaluate_respiratory_rate_with_years(6940, 18, 16.0, "2026-12-31");
        assert!(rr.is_some());
        // Age 19 returns None
        assert!(evaluate_heart_rate_with_years(6940, 19, 72.0, "2026-12-31").is_none());

        // 3. Empty points with fallback_ref == None returns None reference_version/reference_sha256
        let mut conn = crate::platform::sqlite::open(std::path::Path::new(":memory:")).unwrap();
        let scope: OperationContext = serde_json::from_value(json!({
            "accountId": "019a1234-0000-7000-8000-000000000001",
            "userId": "019a1234-0000-7000-8000-000000000002",
            "deviceId": "019a1234-0000-7000-8000-000000000003",
            "permissionEpoch": 1
        }))
        .unwrap();
        let pat_id = "019a1234-0000-7000-8000-000000000099";
        conn.execute(
            "INSERT INTO patient_profile_view (account_id,user_id,device_id,patient_id,full_name,birth_date,phone_code,phone,identification_basis,completion_status,status,created_at,updated_at,version) VALUES (?1,?2,?3,?4,'SinFecha',NULL,NULL,NULL,'own_document','complete','active',NULL,NULL,1)",
            rusqlite::params![
                scope.account_id.as_str(),
                scope.user_id.as_str(),
                scope.device_id.as_str(),
                pat_id,
            ],
        )
        .unwrap();
        let perms = json!({
            "clinicalProfile": "read", "conditions": "none", "allergies": "none",
            "encounters": "none", "notes": "none", "measurements": "read",
            "immunizations": "none", "antecedents": "none", "carePlans": "none",
            "declaredMedications": "none", "diagnosticReports": "none", "specialtyTemplates": "none"
        });
        let access = AccountAccess {
            context: scope,
            role: AccessRole::Owner,
            status: AccessStatus::Active,
            allowed_actions:
                crate::tests::components::clinical_records::test_support::offline_clinical_actions(),
            clinical_permissions: Some(serde_json::from_value(perms).unwrap()),
            clinical_document_permissions: None,
            inventory_permissions: None,
            billing_permissions: None,
            checked_at_millis: 1,
        };
        let records = ClinicalRecords {
            connection: &mut conn,
            access: &access,
        };
        let empty = compute_local_growth_with_options(
            &records,
            pat_id,
            GrowthIndicator::WeightForAge,
            false,
            None,
        )
        .unwrap();
        assert!(empty.points.is_empty());
        assert_eq!(empty.reference_code, None);
        assert_eq!(empty.reference_version, None);
        assert_eq!(empty.reference_sha256, None);
    }
}
