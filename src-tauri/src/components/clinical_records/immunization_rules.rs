//! Pure pediatric immunization schedule evaluator (CDC CDSi D34 / VE PAI-SVPP D50).
//! Mirrors `nightingale-api/src/api/clinical_records/domain/immunization_rules.py`
//! 1:1 for offline local-first evaluation.

use super::{
    application::{ClinicalRecords, Section},
    domain::{ClinicalError, Immunization, RecordStatus, Result},
};
use crate::components::identity::domain::ClinicalLevel;
use chrono::{Datelike, NaiveDate};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ScheduleProfile {
    #[default]
    VePaiSvpp,
    CdcCdsi,
}

impl ScheduleProfile {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::VePaiSvpp => "ve_pai_svpp",
            Self::CdcCdsi => "cdc_cdsi",
        }
    }

    pub fn version(self) -> &'static str {
        match self {
            Self::VePaiSvpp => "ve-pai-svpp-2026",
            Self::CdcCdsi => "cdc-cdsi-2026",
        }
    }
}

pub fn parse_schedule_profile(
    raw: Option<&str>,
    default: ScheduleProfile,
) -> Result<ScheduleProfile> {
    match raw.map(str::trim).filter(|s| !s.is_empty()) {
        None => Ok(default),
        Some("ve_pai_svpp") => Ok(ScheduleProfile::VePaiSvpp),
        Some("cdc_cdsi") => Ok(ScheduleProfile::CdcCdsi),
        Some(_) => Err(ClinicalError::validation()),
    }
}

fn default_program_tier() -> String {
    "standard".to_owned()
}

fn default_schedule_profile() -> String {
    "cdc_cdsi".to_owned()
}

fn default_schedule_version() -> String {
    "cdc-cdsi-2026".to_owned()
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ImmunizationRuleSignalDto {
    pub code: String,
    pub severity: String,
    #[serde(default)]
    pub antigen: Option<String>,
    pub message: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AntigenSeriesEvaluationDto {
    pub antigen: String,
    pub label: String,
    #[serde(default = "default_program_tier")]
    pub program_tier: String,
    pub valid_doses_recorded: usize,
    pub target_doses: usize,
    pub status: String,
    #[serde(default)]
    pub catch_up_no_restart: bool,
    #[serde(default)]
    pub next_due_dose_number: Option<usize>,
    pub note: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ImmunizationScheduleEvaluationResponseDto {
    pub patient_id: String,
    pub evaluated_on: String,
    #[serde(default = "default_schedule_profile")]
    pub schedule_profile: String,
    #[serde(default = "default_schedule_version")]
    pub schedule_version: String,
    #[serde(default)]
    pub age_days: Option<i64>,
    #[serde(default)]
    pub series: Vec<AntigenSeriesEvaluationDto>,
    #[serde(default)]
    pub signals: Vec<ImmunizationRuleSignalDto>,
}

pub fn schedule_evaluation_from_value(
    value: Value,
) -> Result<ImmunizationScheduleEvaluationResponseDto> {
    serde_json::from_value(value).map_err(|_| {
        ClinicalError::new(
            "INVALID_RESPONSE",
            "la evaluación del esquema de vacunación no cumple el contrato",
        )
    })
}

struct SeriesRule {
    code: &'static str,
    label: &'static str,
    program_tier: &'static str,
    target_doses: usize,
    min_age_days_dose1: i64,
    min_interval_days: i64,
    recommended_ages_days: &'static [i64],
}

const SERIES_RULES: [SeriesRule; 14] = [
    SeriesRule {
        code: "bcg",
        label: "BCG",
        program_tier: "standard",
        target_doses: 1,
        min_age_days_dose1: 0,
        min_interval_days: 0,
        recommended_ages_days: &[0],
    },
    SeriesRule {
        code: "hepb",
        label: "Hepatitis B",
        program_tier: "standard",
        target_doses: 3,
        min_age_days_dose1: 0,
        min_interval_days: 28,
        recommended_ages_days: &[0, 60, 180],
    },
    SeriesRule {
        code: "dtap_hib_polio",
        label: "Pentavalente / Hexavalente / DTaP",
        program_tier: "standard",
        target_doses: 4,
        min_age_days_dose1: 42,
        min_interval_days: 28,
        recommended_ages_days: &[60, 120, 180, 540],
    },
    SeriesRule {
        code: "polio",
        label: "Antipoliomielítica (IPV / OPV)",
        program_tier: "standard",
        target_doses: 4,
        min_age_days_dose1: 42,
        min_interval_days: 28,
        recommended_ages_days: &[60, 120, 180, 1460],
    },
    SeriesRule {
        code: "hib",
        label: "Haemophilus influenzae tipo b (Hib)",
        program_tier: "standard",
        target_doses: 4,
        min_age_days_dose1: 42,
        min_interval_days: 28,
        recommended_ages_days: &[60, 120, 180, 365],
    },
    SeriesRule {
        code: "pcv",
        label: "Neumococo conjugada (PCV)",
        program_tier: "standard",
        target_doses: 4,
        min_age_days_dose1: 42,
        min_interval_days: 28,
        recommended_ages_days: &[60, 120, 180, 365],
    },
    SeriesRule {
        code: "rotavirus",
        label: "Rotavirus oral",
        program_tier: "standard",
        target_doses: 2,
        min_age_days_dose1: 42,
        min_interval_days: 28,
        recommended_ages_days: &[60, 120],
    },
    SeriesRule {
        code: "mmr",
        label: "Triple Viral (SRP / MMR)",
        program_tier: "standard",
        target_doses: 2,
        min_age_days_dose1: 365,
        min_interval_days: 28,
        recommended_ages_days: &[365, 540],
    },
    SeriesRule {
        code: "varicella",
        label: "Varicela",
        program_tier: "standard",
        target_doses: 2,
        min_age_days_dose1: 365,
        min_interval_days: 84,
        recommended_ages_days: &[365, 1460],
    },
    SeriesRule {
        code: "yellow_fever",
        label: "Fiebre Amarilla",
        program_tier: "standard",
        target_doses: 1,
        min_age_days_dose1: 270,
        min_interval_days: 0,
        recommended_ages_days: &[365],
    },
    SeriesRule {
        code: "hepa",
        label: "Hepatitis A",
        program_tier: "standard",
        target_doses: 2,
        min_age_days_dose1: 365,
        min_interval_days: 180,
        recommended_ages_days: &[365, 548],
    },
    SeriesRule {
        code: "influenza",
        label: "Influenza estacional",
        program_tier: "standard",
        target_doses: 1,
        min_age_days_dose1: 180,
        min_interval_days: 28,
        recommended_ages_days: &[180],
    },
    SeriesRule {
        code: "hpv",
        label: "VPH",
        program_tier: "standard",
        target_doses: 2,
        min_age_days_dose1: 3285,
        min_interval_days: 150,
        recommended_ages_days: &[3285, 3465],
    },
    SeriesRule {
        code: "tdap",
        label: "Tdap adolescente",
        program_tier: "standard",
        target_doses: 1,
        min_age_days_dose1: 3650,
        min_interval_days: 0,
        recommended_ages_days: &[4015],
    },
];

// Venezuela PAI (MPPS) + SVPP complementary schedule rules (D50).
const VE_PAI_SVPP_RULES: [SeriesRule; 15] = [
    SeriesRule {
        code: "bcg",
        label: "BCG",
        program_tier: "pai_mpps",
        target_doses: 1,
        min_age_days_dose1: 0,
        min_interval_days: 0,
        recommended_ages_days: &[0],
    },
    SeriesRule {
        code: "hepb",
        label: "Hepatitis B",
        program_tier: "pai_mpps",
        target_doses: 4,
        min_age_days_dose1: 0,
        min_interval_days: 28,
        recommended_ages_days: &[0, 60, 120, 180],
    },
    SeriesRule {
        code: "polio",
        label: "Antipoliomielítica (IPV / OPV)",
        program_tier: "pai_mpps",
        target_doses: 5,
        min_age_days_dose1: 42,
        min_interval_days: 28,
        recommended_ages_days: &[60, 120, 180, 540, 1460],
    },
    SeriesRule {
        code: "dtap_hib",
        label: "DTaP / DTP / Triple bacteriana",
        program_tier: "pai_mpps",
        target_doses: 5,
        min_age_days_dose1: 42,
        min_interval_days: 28,
        recommended_ages_days: &[60, 120, 180, 540, 1460],
    },
    SeriesRule {
        code: "hib",
        label: "Haemophilus influenzae tipo b (Hib)",
        program_tier: "pai_mpps",
        target_doses: 4,
        min_age_days_dose1: 42,
        min_interval_days: 28,
        recommended_ages_days: &[60, 120, 180, 540],
    },
    SeriesRule {
        code: "rotavirus",
        label: "Rotavirus oral",
        program_tier: "pai_mpps",
        target_doses: 2,
        min_age_days_dose1: 42,
        min_interval_days: 28,
        recommended_ages_days: &[60, 120],
    },
    SeriesRule {
        code: "pcv",
        label: "Neumococo conjugada (PCV)",
        program_tier: "pai_mpps",
        target_doses: 3,
        min_age_days_dose1: 42,
        min_interval_days: 28,
        recommended_ages_days: &[60, 120, 365],
    },
    SeriesRule {
        code: "mmr",
        label: "Triple Viral (SRP / MMR)",
        program_tier: "pai_mpps",
        target_doses: 2,
        min_age_days_dose1: 365,
        min_interval_days: 28,
        recommended_ages_days: &[365, 540],
    },
    SeriesRule {
        code: "yellow_fever",
        label: "Fiebre Amarilla",
        program_tier: "pai_mpps",
        target_doses: 1,
        min_age_days_dose1: 270,
        min_interval_days: 0,
        recommended_ages_days: &[365],
    },
    SeriesRule {
        code: "influenza",
        label: "Influenza estacional",
        program_tier: "pai_mpps",
        target_doses: 1,
        min_age_days_dose1: 180,
        min_interval_days: 28,
        recommended_ages_days: &[180],
    },
    SeriesRule {
        code: "tdap",
        label: "Tdap adolescente",
        program_tier: "pai_mpps",
        target_doses: 1,
        min_age_days_dose1: 3650,
        min_interval_days: 0,
        recommended_ages_days: &[3650],
    },
    SeriesRule {
        code: "hepa",
        label: "Hepatitis A",
        program_tier: "svpp_complementary",
        target_doses: 2,
        min_age_days_dose1: 365,
        min_interval_days: 180,
        recommended_ages_days: &[365, 548],
    },
    SeriesRule {
        code: "varicella",
        label: "Varicela",
        program_tier: "svpp_complementary",
        target_doses: 2,
        min_age_days_dose1: 365,
        min_interval_days: 84,
        recommended_ages_days: &[365, 1460],
    },
    SeriesRule {
        code: "meningococcal",
        label: "Meningococo conjugada (MenACWY)",
        program_tier: "svpp_complementary",
        target_doses: 2,
        min_age_days_dose1: 270,
        min_interval_days: 84,
        recommended_ages_days: &[270, 365],
    },
    SeriesRule {
        code: "hpv",
        label: "VPH",
        program_tier: "svpp_complementary",
        target_doses: 2,
        min_age_days_dose1: 3285,
        min_interval_days: 150,
        recommended_ages_days: &[3285, 3465],
    },
];

fn is_live_antigen(code: &str) -> bool {
    matches!(code, "mmr" | "varicella" | "yellow_fever")
}

fn series_label(code: &str) -> &'static str {
    VE_PAI_SVPP_RULES
        .iter()
        .chain(SERIES_RULES.iter())
        .find(|r| r.code == code)
        .map(|r| r.label)
        .unwrap_or("")
}

fn normalize_cvx(raw: &str) -> String {
    let trimmed = raw.trim();
    let stripped = trimmed.trim_start_matches('0');
    if stripped.is_empty() && trimmed.contains('0') {
        "0".to_owned()
    } else {
        stripped.to_owned()
    }
}

fn age_years_on(birth_date: NaiveDate, on: NaiveDate) -> i32 {
    let mut years = on.year() - birth_date.year();
    if (on.month(), on.day()) < (birth_date.month(), birth_date.day()) {
        years -= 1;
    }
    years
}

fn has_ascii_word(haystack: &str, needle: &str) -> bool {
    let bytes = haystack.as_bytes();
    let mut start = 0usize;
    while let Some(offset) = haystack[start..].find(needle) {
        let idx = start + offset;
        let end = idx + needle.len();
        let left_ok = idx == 0 || !bytes[idx - 1].is_ascii_alphanumeric() && bytes[idx - 1] != b'_';
        let right_ok =
            end == bytes.len() || !bytes[end].is_ascii_alphanumeric() && bytes[end] != b'_';
        if left_ok && right_ok {
            return true;
        }
        start = idx + 1;
    }
    false
}

fn has_hep_prefix_word(haystack: &str, suffix: u8) -> bool {
    let bytes = haystack.as_bytes();
    let mut i = 0usize;
    while i + 3 < bytes.len() {
        if &bytes[i..i + 3] == b"hep" {
            let left_ok = i == 0 || !bytes[i - 1].is_ascii_alphanumeric() && bytes[i - 1] != b'_';
            let mut j = i + 3;
            if j < bytes.len() && (bytes[j] == b' ' || bytes[j] == b'-') {
                j += 1;
            }
            if left_ok && j < bytes.len() && bytes[j] == suffix {
                let end = j + 1;
                let right_ok =
                    end == bytes.len() || !bytes[end].is_ascii_alphanumeric() && bytes[end] != b'_';
                if right_ok {
                    return true;
                }
            }
        }
        i += 1;
    }
    false
}

fn cvx_to_series(cvx: &str) -> Option<&'static [&'static str]> {
    match normalize_cvx(cvx).as_str() {
        "19" => Some(&["bcg"]),
        "8" | "43" | "45" => Some(&["hepb"]),
        // Standalone DTP / DTaP (never credit Hib).
        "1" | "20" | "106" | "107" => Some(&["dtap_hib_polio"]),
        // Standalone Hib (decoupled from DTaP).
        "17" | "48" | "49" => Some(&["hib"]),
        // Standalone Polio (separate series in cdc_cdsi to avoid DTaP+IPV collision, AUD-10).
        "2" | "10" | "89" | "178" | "179" | "182" => Some(&["polio"]),
        // Combination vaccines.
        "102" | "198" => Some(&["dtap_hib_polio", "hepb", "hib"]),
        "146" => Some(&["dtap_hib_polio", "hepb", "hib", "polio"]),
        "110" => Some(&["dtap_hib_polio", "hepb", "polio"]),
        "120" => Some(&["dtap_hib_polio", "hib", "polio"]),
        "133" | "152" | "177" | "215" | "216" => Some(&["pcv"]),
        "116" | "119" => Some(&["rotavirus"]),
        "3" => Some(&["mmr"]),
        "94" => Some(&["mmr", "varicella"]),
        "21" => Some(&["varicella"]),
        "37" => Some(&["yellow_fever"]),
        "83" => Some(&["hepa"]),
        "140" | "141" | "150" | "158" | "161" => Some(&["influenza"]),
        "62" | "118" | "165" => Some(&["hpv"]),
        "9" | "115" | "139" => Some(&["tdap"]),
        _ => None,
    }
}

fn ve_cvx_to_series(cvx: &str) -> Option<&'static [&'static str]> {
    match normalize_cvx(cvx).as_str() {
        "19" => Some(&["bcg"]),
        "8" | "43" | "45" => Some(&["hepb"]),
        // Pentavalente (DTwP-HepB-Hib) never satisfies polio (D50).
        "198" => Some(&["dtap_hib", "hepb", "hib"]),
        // Hexavalente (DTaP-IPV-HepB-Hib) satisfies all four.
        "146" => Some(&["dtap_hib", "hepb", "polio", "hib"]),
        // Pediarix (DTaP-HepB-IPV) has NO Hib (AUD-10).
        "110" => Some(&["dtap_hib", "hepb", "polio"]),
        // Pentacel (DTaP-IPV-Hib) has NO HepB.
        "120" => Some(&["dtap_hib", "polio", "hib"]),
        // DTP-Hib-HepB (AUD-10).
        "102" => Some(&["dtap_hib", "hepb", "hib"]),
        // Standalone DTP / DTaP.
        "1" | "20" | "106" | "107" => Some(&["dtap_hib"]),
        // Standalone Hib (decoupled from dtap_hib, AUD-10).
        "17" | "48" | "49" => Some(&["hib"]),
        // Standalone Polio (IPV / OPV / bOPV).
        "2" | "10" | "89" | "178" | "179" | "182" => Some(&["polio"]),
        "133" | "152" | "177" | "215" | "216" => Some(&["pcv"]),
        "116" | "119" => Some(&["rotavirus"]),
        "3" => Some(&["mmr"]),
        "94" => Some(&["mmr", "varicella"]),
        "21" => Some(&["varicella"]),
        "37" => Some(&["yellow_fever"]),
        "83" => Some(&["hepa"]),
        // Meningococcal MenACWY only (MenB 162/163 & Hib-MenCY 148 excluded, AUD-09).
        "114" | "136" | "147" | "203" => Some(&["meningococcal"]),
        "140" | "141" | "150" | "158" | "161" => Some(&["influenza"]),
        "62" | "118" | "165" => Some(&["hpv"]),
        // Td / Tdap.
        "9" | "115" | "139" => Some(&["tdap"]),
        _ => None,
    }
}

fn match_series(record: &Immunization, profile: ScheduleProfile) -> Vec<&'static str> {
    if let Some(cvx) = record.cvx_code.as_deref() {
        let lookup = match profile {
            ScheduleProfile::VePaiSvpp => ve_cvx_to_series(cvx),
            ScheduleProfile::CdcCdsi => cvx_to_series(cvx),
        };
        if let Some(series) = lookup {
            return series.to_vec();
        }
    }
    let name = record.vaccine_name.trim().to_ascii_lowercase();
    let mut matched = Vec::new();
    let mut push_unique = |code: &'static str| {
        if !matched.contains(&code) {
            matched.push(code);
        }
    };

    if profile == ScheduleProfile::VePaiSvpp {
        if ["hexavalente", "hexaxim", "infanrix hexa", "vaxelis"]
            .iter()
            .any(|tok| name.contains(tok))
        {
            return vec!["dtap_hib", "hepb", "polio", "hib"];
        }
        if ["pentavalente", "quinvaxem", "eupenta"]
            .iter()
            .any(|tok| name.contains(tok))
        {
            return vec!["dtap_hib", "hepb", "hib"];
        }
        if name.contains("pentaxim") {
            return vec!["dtap_hib", "polio", "hib"];
        }
        if name.contains("triple bacteriana")
            || ["dtap", "dpt", "dtp"]
                .iter()
                .any(|tok| has_ascii_word(&name, tok))
        {
            push_unique("dtap_hib");
        }
        if has_ascii_word(&name, "hib")
            || name.contains("haemophilus")
            || ["acthib", "hiberix", "pedvaxhib"]
                .iter()
                .any(|tok| name.contains(tok))
        {
            push_unique("hib");
        }
        if ["polio", "ipv", "opv", "bopv", "salk", "sabin", "antipoliom"]
            .iter()
            .any(|tok| name.contains(tok))
        {
            push_unique("polio");
        }
        // AUD-09: exclude MenB (Bexsero / Trumenba / meningococo b) from MenACWY.
        let is_menb = ["bexsero", "trumenba", "menb"]
            .iter()
            .any(|tok| name.contains(tok))
            || name.contains("meningococo b")
            || name.contains("meningococcal b")
            || name.contains("meningococica b")
            || name.contains("meningocócica b");
        if !is_menb
            && ["meningococ", "menactra", "menveo", "nimenrix", "menacwy"]
                .iter()
                .any(|tok| name.contains(tok))
        {
            push_unique("meningococcal");
        }
        if ["tdap", "dtpa", "toxoide"]
            .iter()
            .any(|tok| name.contains(tok))
            || has_ascii_word(&name, "td")
        {
            push_unique("tdap");
        }
    } else {
        if ["hexavalente", "hexaxim", "infanrix hexa", "vaxelis"]
            .iter()
            .any(|tok| name.contains(tok))
        {
            return vec!["dtap_hib_polio", "hepb", "hib", "polio"];
        }
        if ["pentavalente", "quinvaxem", "eupenta"]
            .iter()
            .any(|tok| name.contains(tok))
        {
            return vec!["dtap_hib_polio", "hepb", "hib"];
        }
        if name.contains("pentaxim") {
            return vec!["dtap_hib_polio", "hib", "polio"];
        }
        if name.contains("triple bacteriana")
            || ["dtap", "dpt", "dtp"]
                .iter()
                .any(|tok| has_ascii_word(&name, tok))
        {
            push_unique("dtap_hib_polio");
        }
        if ["polio", "ipv", "opv", "bopv", "salk", "sabin", "antipoliom"]
            .iter()
            .any(|tok| name.contains(tok))
        {
            push_unique("polio");
        }
        if has_ascii_word(&name, "hib")
            || name.contains("haemophilus")
            || ["acthib", "hiberix", "pedvaxhib"]
                .iter()
                .any(|tok| name.contains(tok))
        {
            push_unique("hib");
        }
        if ["tdap", "dtpa"].iter().any(|tok| name.contains(tok)) {
            push_unique("tdap");
        }
    }

    if name.contains("bcg") {
        push_unique("bcg");
    }
    if name.contains("hepatitis b") || has_hep_prefix_word(&name, b'b') {
        push_unique("hepb");
    }
    if ["neumococo", "pcv", "prevenar", "prevnar", "synflorix", "vaxneuvance"]
        .iter()
        .any(|tok| name.contains(tok))
    {
        push_unique("pcv");
    }
    if name.contains("rotavirus") || name.contains("rotateq") || name.contains("rotarix") {
        push_unique("rotavirus");
    }
    if ["srp", "mmr", "triple viral", "priorix"]
        .iter()
        .any(|tok| name.contains(tok))
    {
        push_unique("mmr");
    }
    if name.contains("varicela") || name.contains("varicella") {
        push_unique("varicella");
    }
    if name.contains("fiebre amarilla") || name.contains("yellow fever") {
        push_unique("yellow_fever");
    }
    // AUD-03: avoid substring "hepa" matching "hepatitis".
    if name.contains("hepatitis a")
        || has_hep_prefix_word(&name, b'a')
        || ["havrix", "vaqta", "avaxim"]
            .iter()
            .any(|tok| name.contains(tok))
    {
        push_unique("hepa");
    }
    // AUD-10: avoid substring "influenza" matching "Haemophilus influenzae".
    if (name.contains("influenza") && !name.contains("haemophilus")) || name.contains("gripe") {
        push_unique("influenza");
    }
    if name.contains("vph") || name.contains("hpv") {
        push_unique("hpv");
    }
    matched
}

fn partial_date_within_12_months(raw: &str, evaluated_on: NaiveDate) -> bool {
    let text = raw.trim();
    if text.len() >= 7 && text.as_bytes()[4] == b'-' {
        let Ok(year) = text[0..4].parse::<i32>() else {
            return false;
        };
        let Ok(month) = text[5..7].parse::<u32>() else {
            return false;
        };
        if !(1..=12).contains(&month) {
            return false;
        }
        let months_diff =
            (evaluated_on.year() - year) * 12 + (evaluated_on.month() as i32 - month as i32);
        return (0..=12).contains(&months_diff);
    }
    if text.len() == 4 {
        return text
            .parse::<i32>()
            .is_ok_and(|year| year == evaluated_on.year());
    }
    false
}

fn is_future_partial_date(raw: &str, evaluated_on: NaiveDate) -> bool {
    let text = raw.trim();
    if text.len() == 7 && text.as_bytes()[4] == b'-' {
        let Ok(year) = text[0..4].parse::<i32>() else {
            return false;
        };
        let Ok(month) = text[5..7].parse::<u32>() else {
            return false;
        };
        if !(1..=12).contains(&month) {
            return false;
        }
        return (year, month) > (evaluated_on.year(), evaluated_on.month());
    }
    if text.len() == 4 {
        return text
            .parse::<i32>()
            .is_ok_and(|year| year > evaluated_on.year());
    }
    false
}

fn required_min_age_for_dose(
    code: &str,
    dose_number: usize,
    base_min_age: i64,
    target_doses: usize,
) -> i64 {
    if code == "hepb" && dose_number == target_doses {
        return 168;
    }
    if code == "polio" && dose_number == 4 {
        return if target_doses == 4 { 1460 } else { 365 };
    }
    if matches!(code, "dtap_hib" | "dtap_hib_polio" | "polio") {
        if dose_number == 4 {
            return 365;
        }
        if dose_number >= 5 {
            return 1460;
        }
    }
    if matches!(code, "pcv" | "hib") && dose_number == target_doses && target_doses >= 3 {
        return 365;
    }
    base_min_age
}

fn required_interval_from_prev(
    code: &str,
    dose_number: usize,
    base_interval: i64,
    target_doses: usize,
    birth_date: Option<NaiveDate>,
    dose_date: Option<NaiveDate>,
    valid_exact_dates: &[NaiveDate],
    evaluated_on: NaiveDate,
) -> (i64, Option<i64>) {
    if code == "hepb" {
        return if dose_number == target_doses {
            (56, Some(112))
        } else {
            (28, None)
        };
    }
    if matches!(code, "dtap_hib" | "dtap_hib_polio" | "polio") {
        return if dose_number >= 4 {
            (180, None)
        } else {
            (28, None)
        };
    }
    if matches!(code, "pcv" | "hib") {
        return if dose_number == target_doses && target_doses >= 3 {
            (56, None)
        } else {
            (28, None)
        };
    }
    if code == "varicella" {
        let ref_dt = valid_exact_dates
            .first()
            .copied()
            .or(dose_date)
            .unwrap_or(evaluated_on);
        if birth_date.is_some_and(|b| age_years_on(b, ref_dt) >= 13) {
            return (28, None);
        }
        return (84, None);
    }
    if code == "hpv" {
        if target_doses == 3 {
            if dose_number == 2 {
                return (28, None);
            }
            if dose_number == 3 {
                return (84, Some(150));
            }
        }
        return (150, None);
    }
    (base_interval, None)
}

fn evaluate_influenza(
    program_tier: &str,
    birth_date: Option<NaiveDate>,
    evaluated_on: NaiveDate,
    age_days: Option<i64>,
    valid_exact_dates: &[NaiveDate],
    partial_count: usize,
    entries: &[(Option<NaiveDate>, &Immunization)],
    has_contraindication: bool,
) -> AntigenSeriesEvaluationDto {
    // AUD-11: ignore future-dated exact records when evaluating current rolling 12m validity.
    let past_exact_dates: Vec<NaiveDate> = valid_exact_dates
        .iter()
        .copied()
        .filter(|dt| *dt <= evaluated_on)
        .collect();
    let valid_dose_count = past_exact_dates.len() + partial_count;
    let label = series_label("influenza").to_owned();
    if has_contraindication {
        return AntigenSeriesEvaluationDto {
            antigen: "influenza".into(),
            label,
            program_tier: program_tier.into(),
            valid_doses_recorded: valid_dose_count,
            target_doses: 1,
            status: "contraindicated".into(),
            catch_up_no_restart: false,
            next_due_dose_number: None,
            note: "Contraindicación documentada para este antígeno; valorar conducta médica.".into(),
        };
    }

    let is_under_9 = birth_date.is_some_and(|b| age_years_on(b, evaluated_on) < 9);
    let Some(age_d) = age_days else {
        return AntigenSeriesEvaluationDto {
            antigen: "influenza".into(),
            label,
            program_tier: program_tier.into(),
            valid_doses_recorded: valid_dose_count,
            target_doses: 1,
            status: "upcoming".into(),
            catch_up_no_restart: false,
            next_due_dose_number: Some(1),
            note: "Falta fecha de nacimiento para evaluar ventana exacta.".into(),
        };
    };

    if age_d < 180 {
        return AntigenSeriesEvaluationDto {
            antigen: "influenza".into(),
            label,
            program_tier: program_tier.into(),
            valid_doses_recorded: valid_dose_count,
            target_doses: 2,
            status: "upcoming".into(),
            catch_up_no_restart: false,
            next_due_dose_number: Some(1),
            note: "Próxima dosis 1/2 prevista desde 180 días (esquema inicial <9 años).".into(),
        };
    }

    if is_under_9 && valid_dose_count < 2 {
        let last_dt = past_exact_dates.last().copied();
        if valid_dose_count == 0 {
            return AntigenSeriesEvaluationDto {
                antigen: "influenza".into(),
                label,
                program_tier: program_tier.into(),
                valid_doses_recorded: 0,
                target_doses: 2,
                status: "due_now".into(),
                catch_up_no_restart: false,
                next_due_dose_number: Some(1),
                note: "Menor de 9 años sin esquema previo: corresponden 2 dosis iniciales separadas >=28 días.".into(),
            };
        }
        if let Some(dt) = last_dt
            && (evaluated_on - dt).num_days() < 28
        {
            let due_from = dt + chrono::Duration::days(28);
            return AntigenSeriesEvaluationDto {
                antigen: "influenza".into(),
                label,
                program_tier: program_tier.into(),
                valid_doses_recorded: valid_dose_count,
                target_doses: 2,
                status: "upcoming".into(),
                catch_up_no_restart: false,
                next_due_dose_number: Some(2),
                note: format!(
                    "2da dosis inicial de influenza prevista >=28 días tras la 1ra dosis (desde {due_from})."
                ),
            };
        }
        return AntigenSeriesEvaluationDto {
            antigen: "influenza".into(),
            label,
            program_tier: program_tier.into(),
            valid_doses_recorded: valid_dose_count,
            target_doses: 2,
            status: "due_now".into(),
            catch_up_no_restart: false,
            next_due_dose_number: Some(2),
            note: "Menor de 9 años con 1 dosis previa: corresponde 2da dosis inicial (>=28 días)."
                .into(),
        };
    }

    let last_dt = past_exact_dates.last().copied();
    let exact_current = last_dt.is_some_and(|dt| {
        let delta = (evaluated_on - dt).num_days();
        (0..=365).contains(&delta)
    });
    let partial_current = entries
        .iter()
        .any(|(dt, rec)| dt.is_none() && partial_date_within_12_months(rec.occurrence_date.as_str(), evaluated_on));
    if exact_current || partial_current {
        AntigenSeriesEvaluationDto {
            antigen: "influenza".into(),
            label,
            program_tier: program_tier.into(),
            valid_doses_recorded: valid_dose_count,
            target_doses: valid_dose_count.max(1),
            status: "complete".into(),
            catch_up_no_restart: false,
            next_due_dose_number: None,
            note: "Dosis anual de influenza vigente (ventana móvil de 12 meses).".into(),
        }
    } else {
        AntigenSeriesEvaluationDto {
            antigen: "influenza".into(),
            label,
            program_tier: program_tier.into(),
            valid_doses_recorded: valid_dose_count,
            target_doses: valid_dose_count + 1,
            status: "due_now".into(),
            catch_up_no_restart: false,
            next_due_dose_number: Some(valid_dose_count + 1),
            note: "Refuerzo anual de influenza requerido (>365 días desde la última dosis o sin dosis anual vigente).".into(),
        }
    }
}

fn parse_exact_date(value: &str) -> Option<NaiveDate> {
    if value.len() == 10 {
        NaiveDate::parse_from_str(value, "%Y-%m-%d").ok()
    } else {
        None
    }
}

pub fn evaluate_immunization_schedule(
    patient_id: &str,
    birth_date: Option<NaiveDate>,
    evaluated_on: NaiveDate,
    records: &[Immunization],
) -> ImmunizationScheduleEvaluationResponseDto {
    evaluate_immunization_schedule_with_profile(
        patient_id,
        birth_date,
        evaluated_on,
        records,
        ScheduleProfile::CdcCdsi,
    )
}

pub fn evaluate_immunization_schedule_with_profile(
    patient_id: &str,
    birth_date: Option<NaiveDate>,
    evaluated_on: NaiveDate,
    records: &[Immunization],
    profile: ScheduleProfile,
) -> ImmunizationScheduleEvaluationResponseDto {
    let rules: &[SeriesRule] = match profile {
        ScheduleProfile::VePaiSvpp => &VE_PAI_SVPP_RULES,
        ScheduleProfile::CdcCdsi => &SERIES_RULES,
    };
    let age_days = birth_date.map(|b| (evaluated_on - b).num_days().max(0));
    let mut signals = Vec::new();

    let mut by_series: BTreeMap<&'static str, Vec<(Option<NaiveDate>, &Immunization)>> =
        rules.iter().map(|r| (r.code, Vec::new())).collect();
    let mut live_doses: Vec<(NaiveDate, &'static str, &str)> = Vec::new();

    for rec in records
        .iter()
        .filter(|r| r.record_status == RecordStatus::Valid)
    {
        let exact_dt = parse_exact_date(rec.occurrence_date.as_str());
        let matched = match_series(rec, profile);
        let first_antigen = matched.first().copied().map(str::to_owned);
        if let Some(esavi) = rec.adverse_event_note.as_deref()
            && !esavi.trim().is_empty()
        {
            signals.push(ImmunizationRuleSignalDto {
                code: "adverse_event_recorded".into(),
                severity: "info".into(),
                antigen: first_antigen.clone(),
                message: format!("ESAVI registrado en {}: {esavi}", rec.vaccine_name),
            });
        }
        if let Some(contra) = rec.contraindication_note.as_deref()
            && !contra.trim().is_empty()
        {
            signals.push(ImmunizationRuleSignalDto {
                code: "contraindication_recorded".into(),
                severity: "info".into(),
                antigen: first_antigen,
                message: format!(
                    "Contraindicación documentada en {}: {contra}",
                    rec.vaccine_name
                ),
            });
        }

        for code in matched {
            if let Some(list) = by_series.get_mut(code) {
                list.push((exact_dt, rec));
            }
            if let Some(dt) = exact_dt
                && dt <= evaluated_on
                && is_live_antigen(code)
            {
                live_doses.push((dt, code, rec.immunization_id.as_str()));
            }
        }
    }

    // 28-day spacing rule between distinct live attenuated vaccines; invalid live doses don't count.
    live_doses.sort_by(|a, b| (a.0, a.1, a.2).cmp(&(b.0, b.1, b.2)));
    let mut accepted_live: Vec<(NaiveDate, &'static str)> = Vec::new();
    let mut invalid_live_keys: BTreeSet<(&'static str, &str)> = BTreeSet::new();
    for (dt2, ag2, rec_id2) in live_doses {
        let mut violated_prior: Option<(NaiveDate, &'static str)> = None;
        for &(dt1, ag1) in &accepted_live {
            if ag1 == ag2 {
                continue;
            }
            let delta = (dt2 - dt1).num_days();
            if delta > 0 && delta < 28 {
                violated_prior = Some((dt1, ag1));
                break;
            }
        }
        if let Some((dt1, ag1)) = violated_prior {
            let delta = (dt2 - dt1).num_days();
            invalid_live_keys.insert((ag2, rec_id2));
            signals.push(ImmunizationRuleSignalDto {
                code: "live_vaccine_28d_spacing".into(),
                severity: "info".into(),
                antigen: Some(ag2.into()),
                message: format!(
                    "Vacunas vivas atenuadas ({} y {}) separadas por {delta} días (< 28 días requeridos si no son simultáneas).",
                    series_label(ag1),
                    series_label(ag2),
                ),
            });
        } else {
            accepted_live.push((dt2, ag2));
        }
    }

    let mut series_evals = Vec::with_capacity(rules.len());
    for rule in rules {
        let entries = by_series.get(rule.code).map(Vec::as_slice).unwrap_or(&[]);
        let mut effective_target_doses = rule.target_doses;
        let mut effective_rec_ages: &[i64] = rule.recommended_ages_days;
        if rule.code == "rotavirus"
            && entries.iter().any(|(_, rec)| {
                rec.cvx_code
                    .as_deref()
                    .is_some_and(|c| normalize_cvx(c) == "116")
                    || rec.vaccine_name.to_ascii_lowercase().contains("rotateq")
            })
        {
            effective_target_doses = 3;
            effective_rec_ages = &[60, 120, 180];
        }

        let mut exact_entries: Vec<(NaiveDate, &Immunization)> = entries
            .iter()
            .filter_map(|(dt, rec)| dt.map(|d| (d, *rec)))
            .collect();
        exact_entries.sort_by(|a, b| {
            (a.0, a.1.immunization_id.as_str()).cmp(&(b.0, b.1.immunization_id.as_str()))
        });
        let partial_count = entries
            .iter()
            .filter(|(d, rec)| d.is_none() && !is_future_partial_date(rec.occurrence_date.as_str(), evaluated_on))
            .count();

        // AUD-11: HPV 3-dose series when initiating >= 15 years of age (ignore invalid <9y doses).
        if rule.code == "hpv"
            && let Some(b_date) = birth_date
        {
            let ref_hpv_dt = exact_entries
                .iter()
                .find(|(dt, _)| *dt <= evaluated_on && (*dt - b_date).num_days() >= rule.min_age_days_dose1)
                .map(|(dt, _)| *dt)
                .unwrap_or(evaluated_on);
            if age_years_on(b_date, ref_hpv_dt) >= 15 {
                effective_target_doses = 3;
                effective_rec_ages = &[5475, 5535, 5655];
            }
        }

        let mut valid_exact_dates: Vec<NaiveDate> = Vec::new();
        for (dt, rec) in exact_entries {
            if dt > evaluated_on {
                continue;
            }
            let mut dose_valid = true;
            let next_dose_idx = valid_exact_dates.len() + 1;
            if let Some(b_date) = birth_date {
                let dose_age_days = (dt - b_date).num_days();
                let req_min_age = required_min_age_for_dose(
                    rule.code,
                    next_dose_idx,
                    rule.min_age_days_dose1,
                    effective_target_doses,
                );
                if valid_exact_dates.is_empty() && dose_age_days < rule.min_age_days_dose1 {
                    dose_valid = false;
                    signals.push(ImmunizationRuleSignalDto {
                        code: "min_age_not_met".into(),
                        severity: "info".into(),
                        antigen: Some(rule.code.into()),
                        message: format!(
                            "{}: 1ra dosis a los {dose_age_days} d (< edad mínima biológica de {} d).",
                            rule.label, rule.min_age_days_dose1,
                        ),
                    });
                } else if !valid_exact_dates.is_empty() && dose_age_days < req_min_age {
                    dose_valid = false;
                    signals.push(ImmunizationRuleSignalDto {
                        code: "min_age_not_met".into(),
                        severity: "info".into(),
                        antigen: Some(rule.code.into()),
                        message: format!(
                            "{}: dosis {next_dose_idx} a los {dose_age_days} d (< edad mínima biológica de {req_min_age} d).",
                            rule.label,
                        ),
                    });
                }
                if rule.code == "rotavirus" {
                    if valid_exact_dates.is_empty() && partial_count == 0 && dose_age_days >= 105 {
                        dose_valid = false;
                        signals.push(ImmunizationRuleSignalDto {
                            code: "rotavirus_window_exceeded".into(),
                            severity: "info".into(),
                            antigen: Some("rotavirus".into()),
                            message: "Rotavirus: 1ra dosis aplicada >= 15 semanas (105 días)."
                                .into(),
                        });
                    } else if dose_age_days > 244 {
                        dose_valid = false;
                        signals.push(ImmunizationRuleSignalDto {
                            code: "rotavirus_window_exceeded".into(),
                            severity: "info".into(),
                            antigen: Some("rotavirus".into()),
                            message: "Rotavirus: dosis aplicada después de los 8 meses (244 días)."
                                .into(),
                        });
                    }
                }
            }

            if dose_valid
                && let Some(&prev_dt) = valid_exact_dates.last()
            {
                let (req_prev_interval, req_d1_interval) = required_interval_from_prev(
                    rule.code,
                    next_dose_idx,
                    rule.min_interval_days,
                    effective_target_doses,
                    birth_date,
                    Some(dt),
                    &valid_exact_dates,
                    evaluated_on,
                );
                let delta = (dt - prev_dt).num_days();
                if req_prev_interval > 0 && delta < req_prev_interval {
                    dose_valid = false;
                    signals.push(ImmunizationRuleSignalDto {
                        code: "min_interval_not_met".into(),
                        severity: "info".into(),
                        antigen: Some(rule.code.into()),
                        message: format!(
                            "{}: intervalo de {delta} d (< mínimo de {req_prev_interval} d).",
                            rule.label,
                        ),
                    });
                } else if let Some(d1_req) = req_d1_interval
                    && let Some(&d1_dt) = valid_exact_dates.first()
                    && (dt - d1_dt).num_days() < d1_req
                {
                    let d1_delta = (dt - d1_dt).num_days();
                    dose_valid = false;
                    signals.push(ImmunizationRuleSignalDto {
                        code: "min_interval_not_met".into(),
                        severity: "info".into(),
                        antigen: Some(rule.code.into()),
                        message: format!(
                            "{}: intervalo desde 1ra dosis de {d1_delta} d (< mínimo de {d1_req} d).",
                            rule.label,
                        ),
                    });
                }
            }

            if invalid_live_keys.contains(&(rule.code, rec.immunization_id.as_str())) {
                dose_valid = false;
            }

            if dose_valid {
                valid_exact_dates.push(dt);
            }
        }

        let valid_dose_count = valid_exact_dates.len() + partial_count;
        let has_contraindication = entries.iter().any(|(_, rec)| {
            rec.contraindication_note
                .as_deref()
                .is_some_and(|s| !s.trim().is_empty())
        });

        if rule.code == "influenza" {
            series_evals.push(evaluate_influenza(
                rule.program_tier,
                birth_date,
                evaluated_on,
                age_days,
                &valid_exact_dates,
                partial_count,
                entries,
                has_contraindication,
            ));
            continue;
        }

        if valid_dose_count >= effective_target_doses {
            series_evals.push(AntigenSeriesEvaluationDto {
                antigen: rule.code.into(),
                label: rule.label.into(),
                program_tier: rule.program_tier.into(),
                valid_doses_recorded: valid_dose_count,
                target_doses: effective_target_doses,
                status: "complete".into(),
                catch_up_no_restart: false,
                next_due_dose_number: None,
                note: "Esquema completo según dosis registradas.".into(),
            });
            continue;
        }

        if has_contraindication {
            series_evals.push(AntigenSeriesEvaluationDto {
                antigen: rule.code.into(),
                label: rule.label.into(),
                program_tier: rule.program_tier.into(),
                valid_doses_recorded: valid_dose_count,
                target_doses: effective_target_doses,
                status: "contraindicated".into(),
                catch_up_no_restart: false,
                next_due_dose_number: None,
                note: "Contraindicación documentada para este antígeno; valorar conducta médica."
                    .into(),
            });
            continue;
        }

        let next_dose_num = valid_dose_count + 1;
        if rule.code == "rotavirus"
            && let Some(age_d) = age_days
            && ((valid_dose_count == 0 && age_d >= 105) || age_d > 244)
        {
            series_evals.push(AntigenSeriesEvaluationDto {
                antigen: rule.code.into(),
                label: rule.label.into(),
                program_tier: rule.program_tier.into(),
                valid_doses_recorded: valid_dose_count,
                target_doses: effective_target_doses,
                status: "aged_out".into(),
                catch_up_no_restart: false,
                next_due_dose_number: None,
                note: "Ventana máxima de rotavirus superada (>=15 sem sin iniciar o >8 meses); no iniciar ni continuar.".into(),
            });
            continue;
        }

        let (status, catch_up_no_restart, note) = match age_days {
            None => (
                "upcoming",
                false,
                "Falta fecha de nacimiento para evaluar ventana exacta.".to_owned(),
            ),
            Some(age_d) => {
                let rec_age =
                    effective_rec_ages[(next_dose_num - 1).min(effective_rec_ages.len() - 1)];
                let req_min_age = required_min_age_for_dose(
                    rule.code,
                    next_dose_num,
                    rule.min_age_days_dose1,
                    effective_target_doses,
                );
                let last_dt = valid_exact_dates.last().copied();
                let (req_prev_interval, req_d1_interval) = required_interval_from_prev(
                    rule.code,
                    next_dose_num,
                    rule.min_interval_days,
                    effective_target_doses,
                    birth_date,
                    Some(evaluated_on),
                    &valid_exact_dates,
                    evaluated_on,
                );
                let prev_ok =
                    last_dt.is_none_or(|dt| (evaluated_on - dt).num_days() >= req_prev_interval);
                let d1_ok = req_d1_interval
                    .is_none_or(|req| valid_exact_dates.first().is_none_or(|d1| (evaluated_on - *d1).num_days() >= req));
                let interval_ok = prev_ok && d1_ok;
                let min_age_ok = age_d >= req_min_age;
                if age_d > rec_age + 30 && interval_ok && min_age_ok {
                    (
                        "catch_up_due",
                        true,
                        format!(
                            "Continuar con dosis {next_dose_num}/{effective_target_doses} en catch-up (sin reiniciar esquema).",
                        ),
                    )
                } else if age_d >= rec_age && interval_ok && min_age_ok {
                    (
                        "due_now",
                        false,
                        format!(
                            "Corresponde dosis {next_dose_num}/{effective_target_doses} en esta edad.",
                        ),
                    )
                } else {
                    // AUD-57: in catch-up awaiting minimum interval, report real pending interval/date.
                    let note = if let Some(dt) = last_dt
                        && !prev_ok
                        && age_d >= rec_age
                    {
                        let eligible_on = dt + chrono::Duration::days(req_prev_interval);
                        format!(
                            "Próxima dosis {next_dose_num}/{effective_target_doses} prevista tras intervalo mínimo de {req_prev_interval} días (desde {eligible_on})."
                        )
                    } else if let Some(d1_req) = req_d1_interval
                        && let Some(&d1_dt) = valid_exact_dates.first()
                        && !d1_ok
                        && age_d >= rec_age
                    {
                        let eligible_on = d1_dt + chrono::Duration::days(d1_req);
                        format!(
                            "Próxima dosis {next_dose_num}/{effective_target_doses} prevista tras intervalo mínimo de {d1_req} días desde la 1ra dosis (desde {eligible_on})."
                        )
                    } else {
                        let target_age_note = rec_age.max(req_min_age);
                        format!(
                            "Próxima dosis {next_dose_num}/{effective_target_doses} prevista desde {target_age_note} días."
                        )
                    };
                    ("upcoming", false, note)
                }
            }
        };

        series_evals.push(AntigenSeriesEvaluationDto {
            antigen: rule.code.into(),
            label: rule.label.into(),
            program_tier: rule.program_tier.into(),
            valid_doses_recorded: valid_dose_count,
            target_doses: effective_target_doses,
            status: status.into(),
            catch_up_no_restart,
            next_due_dose_number: Some(next_dose_num),
            note,
        });
    }

    // Deduplicate identical signal strings in deterministic order if any.
    let mut seen = BTreeSet::new();
    signals.retain(|s| seen.insert((s.code.clone(), s.antigen.clone(), s.message.clone())));

    ImmunizationScheduleEvaluationResponseDto {
        patient_id: patient_id.to_owned(),
        evaluated_on: evaluated_on.to_string(),
        schedule_profile: profile.as_str().to_owned(),
        schedule_version: profile.version().to_owned(),
        age_days,
        series: series_evals,
        signals,
    }
}

pub fn default_schedule_profile_for_country(country: Option<&str>) -> ScheduleProfile {
    if country
        .map(str::trim)
        .is_some_and(|c| c.eq_ignore_ascii_case("VE"))
    {
        ScheduleProfile::VePaiSvpp
    } else {
        ScheduleProfile::CdcCdsi
    }
}

pub fn evaluate_local_immunization_schedule(
    records: &ClinicalRecords<'_>,
    patient_id: &str,
    evaluated_on: NaiveDate,
    schedule_profile: Option<&str>,
) -> Result<ImmunizationScheduleEvaluationResponseDto> {
    let country = super::adapters::outbound::read_account_location_country(
        records.connection,
        &records.access.context,
    )
    .ok()
    .flatten();
    let default_profile = default_schedule_profile_for_country(country.as_deref());
    let profile = parse_schedule_profile(schedule_profile, default_profile)?;
    records.authorize(Section::Immunizations, ClinicalLevel::Read)?;
    let (birth_date_str, _) = records.patient_reference(patient_id)?;
    let birth_date = birth_date_str
        .as_deref()
        .and_then(|s| NaiveDate::parse_from_str(s, "%Y-%m-%d").ok());

    let items = records
        .list(Section::Immunizations, patient_id)?
        .into_iter()
        .filter_map(|view| view.visible().cloned())
        .map(|state| {
            serde_json::from_value::<Immunization>(state).map_err(|_| ClinicalError::validation())
        })
        .collect::<Result<Vec<_>>>()?;

    Ok(evaluate_immunization_schedule_with_profile(
        patient_id,
        birth_date,
        evaluated_on,
        &items,
        profile,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::components::clinical_records::{
        NewImmunization,
        application::{EditBase, MutationOutcome},
        domain::{ClinicalDate, RecordKind, SourceType},
    };
    use crate::components::identity::domain::{AccessRole, AccessStatus, AccountAccess};
    use crate::shared_kernel::{
        SystemClock, UuidV7Generator,
        id::{OperationContext, OperationId},
    };
    use serde_json::json;

    fn sample_imm(
        id: &str,
        vaccine_name: &str,
        cvx_code: Option<&str>,
        occurrence_date: &str,
        adverse_event_note: Option<&str>,
        contraindication_note: Option<&str>,
    ) -> Immunization {
        Immunization {
            immunization_id: id.into(),
            patient_id: "p1".into(),
            vaccine_name: vaccine_name.into(),
            occurrence_date: ClinicalDate::parse(occurrence_date).unwrap(),
            encounter_id: None,
            record_kind: RecordKind::Reported,
            source_type: SourceType::Unknown,
            product_name: None,
            dose_description: None,
            lot_number: None,
            route: None,
            body_site: None,
            location_text: None,
            administrator_name: None,
            cvx_code: cvx_code.map(str::to_owned),
            manufacturer: None,
            expiration_date: None,
            funding_source: None,
            adverse_event_note: adverse_event_note.map(str::to_owned),
            contraindication_note: contraindication_note.map(str::to_owned),
            captured_at_local: Some("2026-06-01T10:00:00Z".into()),
            record_status: RecordStatus::Valid,
            correction_reason: None,
            created_at: None,
            updated_at: None,
            version: 1,
        }
    }

    #[test]
    fn cdsi_catch_up_live_spacing_and_rotavirus_windows_match_api_oracle() {
        let birth = NaiveDate::from_ymd_opt(2025, 1, 1).unwrap();
        let eval_on = NaiveDate::from_ymd_opt(2026, 6, 15).unwrap(); // 530 days old

        let records = vec![
            sample_imm(
                "i1",
                "Hexavalente",
                Some("146"),
                "2025-03-05",
                Some("Fiebre leve 24h"),
                None,
            ),
            sample_imm("i2", "SRP", Some("03"), "2026-01-10", None, None),
            sample_imm(
                "i3",
                "Varicela",
                Some("21"),
                "2026-01-24",
                None,
                Some("Alergia grave a neomicina"),
            ),
        ];

        let res = evaluate_immunization_schedule("p1", Some(birth), eval_on, &records);

        // Catch-up without restart for dtap_hib_polio (dose 1 recorded, dose 2 due)
        let dtap = res
            .series
            .iter()
            .find(|s| s.antigen == "dtap_hib_polio")
            .unwrap();
        assert_eq!(dtap.valid_doses_recorded, 1);
        assert_eq!(dtap.status, "catch_up_due");
        assert!(dtap.catch_up_no_restart);
        assert_eq!(dtap.next_due_dose_number, Some(2));

        // Rotavirus aged out at 530 days
        let rota = res
            .series
            .iter()
            .find(|s| s.antigen == "rotavirus")
            .unwrap();
        assert_eq!(rota.status, "aged_out");

        // 28-day live vaccine spacing warning (Jan 10 -> Jan 24 = 14 days), ESAVI, Contraindication
        let codes: Vec<&str> = res.signals.iter().map(|s| s.code.as_str()).collect();
        assert!(codes.contains(&"live_vaccine_28d_spacing"));
        assert!(codes.contains(&"adverse_event_recorded"));
        assert!(codes.contains(&"contraindication_recorded"));

        // Simultaneous live vaccines on same day produce no 28d spacing warning
        let sim_records = vec![
            sample_imm("s1", "SRP", Some("03"), "2026-01-10", None, None),
            sample_imm("s2", "Varicela", Some("21"), "2026-01-10", None, None),
        ];
        let sim_res = evaluate_immunization_schedule("p1", Some(birth), eval_on, &sim_records);
        assert!(
            !sim_res
                .signals
                .iter()
                .any(|s| s.code == "live_vaccine_28d_spacing")
        );
    }

    #[test]
    fn extended_immunization_sqlite_outbox_roundtrip_and_local_eval() {
        let mut conn = crate::platform::sqlite::open(std::path::Path::new(":memory:")).unwrap();
        let scope: OperationContext = serde_json::from_value(json!({
            "accountId": "019a1234-0000-7000-8000-000000000001",
            "userId": "019a1234-0000-7000-8000-000000000002",
            "deviceId": "019a1234-0000-7000-8000-000000000003",
            "permissionEpoch": 1
        }))
        .unwrap();
        let patient = "019a1234-0000-7000-8000-000000000011";
        crate::tests::components::clinical_records::test_support::seed_account_modules(
            &conn,
            &scope,
            "VE",
            "[\"pediatrics\"]",
        );
        conn.execute(
            "INSERT INTO patient_profile_view (account_id,user_id,device_id,patient_id,full_name,birth_date,phone_code,phone,identification_basis,completion_status,status,created_at,updated_at,version) VALUES (?1,?2,?3,?4,'Ped Patient','2025-06-01',NULL,NULL,'own_document','complete','active',NULL,NULL,1)",
            rusqlite::params![scope.account_id.as_str(), scope.user_id.as_str(), scope.device_id.as_str(), patient],
        )
        .unwrap();

        let perms: crate::components::identity::domain::ClinicalPermissions =
            serde_json::from_value(json!({
                "clinicalProfile": "read", "conditions": "none", "allergies": "none",
                "encounters": "none", "notes": "none", "measurements": "none",
                "immunizations": "read_write", "antecedents": "none", "carePlans": "none",
                "declaredMedications": "none", "diagnosticReports": "none", "specialtyTemplates": "none"
            }))
            .unwrap();
        let access = AccountAccess {
            context: scope,
            role: AccessRole::Owner,
            status: AccessStatus::Active,
            allowed_actions:
                crate::tests::components::clinical_records::test_support::offline_clinical_actions(),
            clinical_permissions: Some(perms),
            clinical_document_permissions: None,
            inventory_permissions: None,
            billing_permissions: None,
            checked_at_millis: 1,
        };

        let mut records = ClinicalRecords {
            connection: &mut conn,
            access: &access,
        };
        let MutationOutcome::Saved {
            operation_id: op_id,
        } = records
            .record_immunization(
                NewImmunization {
                    patient_id: patient.into(),
                    vaccine_name: "Pentavalente".into(),
                    occurrence_date: ClinicalDate::parse("2025-08-05").unwrap(),
                    encounter: None,
                    record_kind: RecordKind::Reported,
                    source_type: SourceType::Unknown,
                    product_name: Some("Pentaxim".into()),
                    dose_description: Some("0.5 ml".into()),
                    lot_number: Some("LOT-99".into()),
                    route: Some("IM".into()),
                    body_site: Some("Muslo izquierdo".into()),
                    location_text: Some("Ambulatorio".into()),
                    administrator_name: Some("Enf. Pérez".into()),
                    cvx_code: Some("120".into()),
                    manufacturer: Some("Sanofi".into()),
                    expiration_date: Some("2027-06-30".into()),
                    funding_source: Some("public".into()),
                    adverse_event_note: None,
                    contraindication_note: None,
                    captured_at_local: Some("2025-08-05T10:00:00Z".into()),
                },
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap()
        else {
            panic!("expected Saved");
        };

        let imm_id = records
            .list(Section::Immunizations, patient)
            .unwrap()
            .into_iter()
            .next()
            .unwrap()
            .visible()
            .unwrap()["immunizationId"]
            .as_str()
            .unwrap()
            .to_owned();

        records
            .update_immunization(
                &imm_id,
                EditBase::LocalOperation(OperationId::try_from(op_id).unwrap()),
                json!({ "adverseEventNote": "Eritema local leve" }),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap();

        let eval = evaluate_local_immunization_schedule(
            &records,
            patient,
            NaiveDate::from_ymd_opt(2026, 6, 15).unwrap(),
            Some("cdc_cdsi"),
        )
        .unwrap();
        let penta = eval
            .series
            .iter()
            .find(|s| s.antigen == "dtap_hib_polio")
            .unwrap();
        assert_eq!(penta.valid_doses_recorded, 1);
        assert_eq!(penta.status, "catch_up_due");
        assert!(
            eval.signals
                .iter()
                .any(|s| s.code == "adverse_event_recorded")
        );

        let ve_eval = evaluate_local_immunization_schedule(
            &records,
            patient,
            NaiveDate::from_ymd_opt(2026, 6, 15).unwrap(),
            None,
        )
        .unwrap();
        assert_eq!(ve_eval.schedule_profile, "ve_pai_svpp");
        assert_eq!(ve_eval.schedule_version, "ve-pai-svpp-2026");
        let ve_dtap = ve_eval
            .series
            .iter()
            .find(|s| s.antigen == "dtap_hib")
            .unwrap();
        let ve_polio = ve_eval
            .series
            .iter()
            .find(|s| s.antigen == "polio")
            .unwrap();
        assert_eq!(ve_dtap.valid_doses_recorded, 1);
        assert_eq!(ve_dtap.program_tier, "pai_mpps");
        // Record has CVX 120 (DTaP-IPV) so polio counts 1 here.
        assert_eq!(ve_polio.valid_doses_recorded, 1);
        assert!(
            evaluate_local_immunization_schedule(
                &records,
                patient,
                NaiveDate::from_ymd_opt(2026, 6, 15).unwrap(),
                Some("unknown_profile"),
            )
            .is_err()
        );
    }

    #[test]
    fn invalid_doses_rotateq_cvx_norm_and_contraindicated_match_api() {
        let birth = NaiveDate::from_ymd_opt(2025, 1, 1).unwrap();
        let eval = evaluate_immunization_schedule(
            "p-rust-edge",
            Some(birth),
            NaiveDate::from_ymd_opt(2026, 3, 1).unwrap(),
            &[
                sample_imm("r1", "Pentavalente", Some("20"), "2025-01-15", None, None),
                sample_imm(
                    "r2",
                    "SRP",
                    Some("3"),
                    "2026-01-10",
                    None,
                    Some("Inmunodeficiencia severa"),
                ),
                sample_imm("r3", "RotaTeq", Some("116"), "2025-03-05", None, None),
            ],
        );
        let penta = eval
            .series
            .iter()
            .find(|s| s.antigen == "dtap_hib_polio")
            .unwrap();
        assert_eq!(penta.valid_doses_recorded, 0);
        let mmr = eval.series.iter().find(|s| s.antigen == "mmr").unwrap();
        assert_eq!(mmr.valid_doses_recorded, 1);
        assert_eq!(mmr.status, "contraindicated");
        assert_eq!(mmr.next_due_dose_number, None);
        let rv = eval
            .series
            .iter()
            .find(|s| s.antigen == "rotavirus")
            .unwrap();
        assert_eq!(rv.target_doses, 3);
        assert_eq!(rv.status, "aged_out");
        assert_eq!(rv.next_due_dose_number, None);
    }

    #[test]
    fn ve_pai_svpp_separates_polio_dtap_hib_meningococcal_and_rolling_influenza() {
        let birth = NaiveDate::from_ymd_opt(2025, 1, 1).unwrap();
        let eval_on = NaiveDate::from_ymd_opt(2026, 6, 15).unwrap(); // 530d (<9y)

        // Pentavalente (CVX 198 or name) MUST NOT satisfy polio; Hexavalente (CVX 146) DOES.
        let penta_only = evaluate_immunization_schedule_with_profile(
            "p-ve",
            Some(birth),
            eval_on,
            &[
                sample_imm("p1", "Pentavalente", Some("198"), "2025-03-05", None, None),
                sample_imm("p2", "Pentavalente", None, "2025-05-05", None, None),
                sample_imm("t1", "dTpa", None, "2025-08-05", None, None),
                sample_imm("m1", "Menactra", Some("114"), "2025-10-05", None, None),
            ],
            ScheduleProfile::VePaiSvpp,
        );
        assert_eq!(penta_only.schedule_profile, "ve_pai_svpp");
        assert_eq!(penta_only.schedule_version, "ve-pai-svpp-2026");
        assert_eq!(penta_only.series.len(), 15);
        let dtap = penta_only
            .series
            .iter()
            .find(|s| s.antigen == "dtap_hib")
            .unwrap();
        let hepb = penta_only
            .series
            .iter()
            .find(|s| s.antigen == "hepb")
            .unwrap();
        let polio = penta_only
            .series
            .iter()
            .find(|s| s.antigen == "polio")
            .unwrap();
        let tdap = penta_only
            .series
            .iter()
            .find(|s| s.antigen == "tdap")
            .unwrap();
        let men = penta_only
            .series
            .iter()
            .find(|s| s.antigen == "meningococcal")
            .unwrap();
        assert_eq!(dtap.valid_doses_recorded, 2);
        assert_eq!(dtap.program_tier, "pai_mpps");
        assert_eq!(hepb.valid_doses_recorded, 2);
        assert_eq!(hepb.target_doses, 4);
        assert_eq!(polio.valid_doses_recorded, 0);
        // dTpa must never credit dtap_hib; at 7m it triggers min_age_not_met on tdap only
        assert_eq!(tdap.valid_doses_recorded, 0);
        assert!(
            penta_only
                .signals
                .iter()
                .any(|s| s.code == "min_age_not_met" && s.antigen.as_deref() == Some("tdap"))
        );
        assert_eq!(men.valid_doses_recorded, 1);
        assert_eq!(men.program_tier, "svpp_complementary");

        let teen_dtpa = evaluate_immunization_schedule_with_profile(
            "p-ve-teen",
            NaiveDate::from_ymd_opt(2015, 1, 1),
            eval_on,
            &[sample_imm("t2", "dTpa", None, "2026-02-01", None, None)],
            ScheduleProfile::VePaiSvpp,
        );
        assert_eq!(
            teen_dtpa
                .series
                .iter()
                .find(|s| s.antigen == "tdap")
                .unwrap()
                .valid_doses_recorded,
            1
        );
        assert_eq!(
            teen_dtpa
                .series
                .iter()
                .find(|s| s.antigen == "dtap_hib")
                .unwrap()
                .valid_doses_recorded,
            0
        );

        let hexa = evaluate_immunization_schedule_with_profile(
            "p-ve-hex",
            Some(birth),
            eval_on,
            &[sample_imm(
                "h1",
                "Hexavalente",
                Some("146"),
                "2025-03-05",
                None,
                None,
            )],
            ScheduleProfile::VePaiSvpp,
        );
        assert_eq!(
            hexa.series
                .iter()
                .find(|s| s.antigen == "dtap_hib")
                .unwrap()
                .valid_doses_recorded,
            1
        );
        assert_eq!(
            hexa.series
                .iter()
                .find(|s| s.antigen == "hepb")
                .unwrap()
                .valid_doses_recorded,
            1
        );
        assert_eq!(
            hexa.series
                .iter()
                .find(|s| s.antigen == "polio")
                .unwrap()
                .valid_doses_recorded,
            1
        );

        // Rolling 12-month Influenza (<9y: 2 initial doses >=28d apart, then annual)
        let flu_0 = evaluate_immunization_schedule_with_profile(
            "p-flu",
            Some(birth),
            eval_on,
            &[],
            ScheduleProfile::VePaiSvpp,
        );
        let s0 = flu_0
            .series
            .iter()
            .find(|s| s.antigen == "influenza")
            .unwrap();
        assert_eq!(s0.status, "due_now");
        assert_eq!(s0.target_doses, 2);

        let flu_1_recent = evaluate_immunization_schedule_with_profile(
            "p-flu",
            Some(birth),
            NaiveDate::from_ymd_opt(2026, 1, 20).unwrap(),
            &[sample_imm(
                "f1",
                "Influenza",
                Some("140"),
                "2026-01-01",
                None,
                None,
            )],
            ScheduleProfile::VePaiSvpp,
        );
        let s1r = flu_1_recent
            .series
            .iter()
            .find(|s| s.antigen == "influenza")
            .unwrap();
        assert_eq!(s1r.status, "upcoming");
        assert_eq!(s1r.next_due_dose_number, Some(2));

        let flu_1_due = evaluate_immunization_schedule_with_profile(
            "p-flu",
            Some(birth),
            NaiveDate::from_ymd_opt(2026, 2, 1).unwrap(),
            &[sample_imm(
                "f1",
                "Influenza",
                Some("140"),
                "2026-01-01",
                None,
                None,
            )],
            ScheduleProfile::VePaiSvpp,
        );
        let s1d = flu_1_due
            .series
            .iter()
            .find(|s| s.antigen == "influenza")
            .unwrap();
        assert_eq!(s1d.status, "due_now");
        assert_eq!(s1d.next_due_dose_number, Some(2));

        let flu_2_curr = evaluate_immunization_schedule_with_profile(
            "p-flu",
            Some(birth),
            NaiveDate::from_ymd_opt(2026, 10, 1).unwrap(),
            &[
                sample_imm("f1", "Influenza", Some("140"), "2026-01-01", None, None),
                sample_imm("f2", "Influenza", Some("140"), "2026-02-01", None, None),
            ],
            ScheduleProfile::VePaiSvpp,
        );
        assert_eq!(
            flu_2_curr
                .series
                .iter()
                .find(|s| s.antigen == "influenza")
                .unwrap()
                .status,
            "complete"
        );

        let flu_2_expired = evaluate_immunization_schedule_with_profile(
            "p-flu",
            Some(birth),
            NaiveDate::from_ymd_opt(2027, 3, 1).unwrap(),
            &[
                sample_imm("f1", "Influenza", Some("140"), "2026-01-01", None, None),
                sample_imm("f2", "Influenza", Some("140"), "2026-02-01", None, None),
            ],
            ScheduleProfile::VePaiSvpp,
        );
        let s2e = flu_2_expired
            .series
            .iter()
            .find(|s| s.antigen == "influenza")
            .unwrap();
        assert_eq!(s2e.status, "due_now");
        assert_eq!(s2e.target_doses, 3);

        // >=9y patient: 1 dose within 365d completes annual influenza
        let older_birth = NaiveDate::from_ymd_opt(2015, 1, 1).unwrap();
        let flu_older_ok = evaluate_immunization_schedule_with_profile(
            "p-old",
            Some(older_birth),
            NaiveDate::from_ymd_opt(2026, 6, 1).unwrap(),
            &[sample_imm(
                "fo1",
                "Influenza",
                Some("140"),
                "2026-01-01",
                None,
                None,
            )],
            ScheduleProfile::VePaiSvpp,
        );
        assert_eq!(
            flu_older_ok
                .series
                .iter()
                .find(|s| s.antigen == "influenza")
                .unwrap()
                .status,
            "complete"
        );

        let flu_partial_ok = evaluate_immunization_schedule_with_profile(
            "p-old",
            Some(older_birth),
            NaiveDate::from_ymd_opt(2026, 6, 1).unwrap(),
            &[sample_imm(
                "fo2",
                "Influenza",
                Some("140"),
                "2025-10",
                None,
                None,
            )],
            ScheduleProfile::VePaiSvpp,
        );
        assert_eq!(
            flu_partial_ok
                .series
                .iter()
                .find(|s| s.antigen == "influenza")
                .unwrap()
                .status,
            "complete"
        );

        // Rotavirus aged out + live 28d spacing under ve_pai_svpp
        let ve_live_rota = evaluate_immunization_schedule_with_profile(
            "p-ve-live",
            Some(birth),
            eval_on,
            &[
                sample_imm("l1", "SRP", Some("03"), "2026-01-10", None, None),
                sample_imm("l2", "Varicela", Some("21"), "2026-01-24", None, None),
            ],
            ScheduleProfile::VePaiSvpp,
        );
        assert_eq!(
            ve_live_rota
                .series
                .iter()
                .find(|s| s.antigen == "rotavirus")
                .unwrap()
                .status,
            "aged_out"
        );
        assert!(
            ve_live_rota
                .signals
                .iter()
                .any(|s| s.code == "live_vaccine_28d_spacing")
        );
    }

    #[test]
    fn golden_fixture_matches_api_parity_for_all_14_cases() {
        let raw = include_str!("../../tests/fixtures/pediatric_immunization_golden.json");
        let fixture: serde_json::Value = serde_json::from_str(raw).unwrap();
        let cases = fixture["cases"].as_array().unwrap();
        assert_eq!(cases.len(), 16);
        for case in cases {
            let case_id = case["id"].as_str().unwrap();
            let profile = match case["scheduleProfile"].as_str().unwrap() {
                "ve_pai_svpp" => ScheduleProfile::VePaiSvpp,
                "cdc_cdsi" => ScheduleProfile::CdcCdsi,
                other => panic!("unexpected profile {other} in {case_id}"),
            };
            let birth = case["birthDate"]
                .as_str()
                .map(|s| NaiveDate::parse_from_str(s, "%Y-%m-%d").unwrap());
            let evaluated_on =
                NaiveDate::parse_from_str(case["evaluatedOn"].as_str().unwrap(), "%Y-%m-%d")
                    .unwrap();
            let records: Vec<Immunization> = case["records"]
                .as_array()
                .unwrap()
                .iter()
                .map(|r| {
                    sample_imm(
                        r["immunizationId"].as_str().unwrap(),
                        r["vaccineName"].as_str().unwrap(),
                        r["cvxCode"].as_str(),
                        r["occurrenceDate"].as_str().unwrap(),
                        r["adverseEventNote"].as_str(),
                        r["contraindicationNote"].as_str(),
                    )
                })
                .collect();

            let result = evaluate_immunization_schedule_with_profile(
                case_id,
                birth,
                evaluated_on,
                &records,
                profile,
            );
            for (antigen, expect) in case["expectSeries"].as_object().unwrap() {
                let series = result
                    .series
                    .iter()
                    .find(|s| &s.antigen == antigen)
                    .unwrap_or_else(|| panic!("{case_id}: missing series {antigen}"));
                if let Some(v) = expect["validDosesRecorded"].as_u64() {
                    assert_eq!(
                        series.valid_doses_recorded as u64, v,
                        "{case_id} ({antigen}) valid_doses_recorded"
                    );
                }
                if let Some(t) = expect["targetDoses"].as_u64() {
                    assert_eq!(
                        series.target_doses as u64, t,
                        "{case_id} ({antigen}) target_doses"
                    );
                }
                if let Some(st) = expect["status"].as_str() {
                    assert_eq!(series.status, st, "{case_id} ({antigen}) status");
                }
                if let Some(substr) = expect["noteContains"].as_str() {
                    let note = series.note.as_str();
                    assert!(
                        note.contains(substr),
                        "{case_id} ({antigen}) expected note containing {substr:?}, got {note:?}"
                    );
                }
            }
            if let Some(forbidden) = case["expectForbiddenSignals"].as_array() {
                for sig in forbidden {
                    let code = sig.as_str().unwrap();
                    assert!(
                        result.signals.iter().all(|s| s.code != code),
                        "{case_id}: unexpected forbidden signal {code}"
                    );
                }
            }
        }
    }
}
