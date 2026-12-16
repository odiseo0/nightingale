//! 6-point dental periodontogram (Fase 3, 3B) with deterministic offline
//! NIC = probing_depth_mm + gingival_margin_mm, % BOP, and longitudinal
//! comparison.
use super::application::{
    ClinicalRecords, EditBase, EntityView, Mutation, MutationOutcome, Section, apply_patch,
    next_version,
};
use super::dentistry::valid_tooth_fdi;
use super::domain::{ClinicalError, RecordStatus, Result, validate_instant, validate_present_text};
use crate::components::identity::domain::ClinicalLevel;
use crate::shared_kernel::{Clock, IdGenerator};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::{BTreeMap, HashSet};

pub use crate::components::sync::adapters::remote_models::{
    PeriodontalChartSummary, PeriodontalSiteCode, PeriodontalSiteResponse as PeriodontalSite,
    PeriodontalToothResponse as PeriodontalTooth,
};

pub const PERIODONTAL_SITE_ORDER: [PeriodontalSiteCode; 6] = [
    PeriodontalSiteCode::Mb,
    PeriodontalSiteCode::B,
    PeriodontalSiteCode::Db,
    PeriodontalSiteCode::Ml,
    PeriodontalSiteCode::L,
    PeriodontalSiteCode::Dl,
];

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PeriodontalSiteInput {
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
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PeriodontalToothInput {
    pub tooth_fdi: i64,
    #[serde(default)]
    pub is_missing: bool,
    #[serde(default)]
    pub is_implant: bool,
    #[serde(default)]
    pub mobility_grade: Option<i64>,
    #[serde(default)]
    pub furcation_grade: Option<i64>,
    #[serde(default)]
    pub note: Option<String>,
    #[serde(default)]
    pub sites: Vec<PeriodontalSiteInput>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DentalPeriodontalChart {
    pub chart_id: String,
    pub patient_id: String,
    pub encounter_id: Option<String>,
    pub charted_at: String,
    pub notes: Option<String>,
    pub captured_at_local: Option<String>,
    pub teeth: Vec<PeriodontalTooth>,
    pub summary: PeriodontalChartSummary,
    pub record_status: RecordStatus,
    pub correction_reason: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
    pub version: i64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NewDentalPeriodontalChart {
    pub patient_id: String,
    pub encounter_id: Option<String>,
    pub charted_at: String,
    pub notes: Option<String>,
    pub captured_at_local: Option<String>,
    pub teeth: Vec<PeriodontalToothInput>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PeriodontalSiteDelta {
    pub site_code: PeriodontalSiteCode,
    pub baseline_probing_depth_mm: i64,
    pub current_probing_depth_mm: i64,
    pub probing_depth_delta_mm: i64,
    pub baseline_nic_mm: i64,
    pub current_nic_mm: i64,
    pub nic_delta_mm: i64,
    pub baseline_bop: bool,
    pub current_bop: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PeriodontalToothComparison {
    pub tooth_fdi: i64,
    pub site_deltas: Vec<PeriodontalSiteDelta>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DentalPeriodontalComparison {
    pub patient_id: String,
    pub baseline_chart_id: String,
    pub current_chart_id: String,
    pub baseline_charted_at: String,
    pub current_charted_at: String,
    pub bop_percent_delta: String,
    #[serde(rename = "pocketsGe4MmDelta")]
    pub pockets_ge_4mm_delta: i64,
    pub teeth: Vec<PeriodontalToothComparison>,
}

/// Clinical Attachment Level: NIC = probing depth + gingival margin.
/// Negative gingival margin (coronal overgrowth) decreases NIC.
pub fn compute_nic_mm(probing_depth_mm: i64, gingival_margin_mm: i64) -> i64 {
    probing_depth_mm + gingival_margin_mm
}

fn format_decimal_2(num: i128, den: i128) -> String {
    let neg = (num < 0) ^ (den < 0);
    let a = num.abs();
    let b = den.abs();
    let scaled = (a * 100 * 2 + b) / (2 * b);
    let int_part = scaled / 100;
    let frac_part = scaled % 100;
    if neg && scaled > 0 {
        format!("-{int_part}.{frac_part:02}")
    } else {
        format!("{int_part}.{frac_part:02}")
    }
}

pub(crate) fn parse_hundredths(value: &str) -> Result<i128> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return Err(ClinicalError::validation());
    }
    let (neg, rest) = match trimmed.strip_prefix('-') {
        Some(r) => (true, r),
        None => (false, trimmed),
    };
    let (int_str, frac_str) = match rest.split_once('.') {
        Some((i, f)) => (i, f),
        None => (rest, ""),
    };
    if int_str.is_empty()
        || !int_str.bytes().all(|b| b.is_ascii_digit())
        || !frac_str.bytes().all(|b| b.is_ascii_digit())
    {
        return Err(ClinicalError::validation());
    }
    let int_val: i128 = int_str.parse().map_err(|_| ClinicalError::validation())?;
    let mut frac_chars = frac_str.chars();
    let d1 = frac_chars
        .next()
        .and_then(|c| c.to_digit(10))
        .unwrap_or(0) as i128;
    let d2 = frac_chars
        .next()
        .and_then(|c| c.to_digit(10))
        .unwrap_or(0) as i128;
    let frac_val = d1 * 10 + d2;
    let total = int_val
        .checked_mul(100)
        .and_then(|v| v.checked_add(frac_val))
        .ok_or_else(ClinicalError::validation)?;
    if neg {
        total.checked_neg().ok_or_else(ClinicalError::validation)
    } else {
        Ok(total)
    }
}

fn validate_and_build_teeth(inputs: &[PeriodontalToothInput]) -> Result<Vec<PeriodontalTooth>> {
    if inputs.is_empty() {
        return Err(ClinicalError::validation());
    }
    let mut seen_fdi = HashSet::new();
    let mut teeth = Vec::with_capacity(inputs.len());

    for tooth in inputs {
        if !valid_tooth_fdi(tooth.tooth_fdi) || !seen_fdi.insert(tooth.tooth_fdi) {
            return Err(ClinicalError::validation());
        }
        validate_present_text(tooth.note.as_deref())?;

        if tooth.is_missing {
            if !tooth.sites.is_empty()
                || tooth.is_implant
                || tooth.mobility_grade.is_some()
                || tooth.furcation_grade.is_some()
            {
                return Err(ClinicalError::validation());
            }
            teeth.push(PeriodontalTooth {
                tooth_fdi: tooth.tooth_fdi,
                is_missing: true,
                is_implant: false,
                mobility_grade: None,
                furcation_grade: None,
                note: tooth.note.clone(),
                sites: Vec::new(),
            });
            continue;
        }

        if tooth.mobility_grade.is_some_and(|g| !(0..=3).contains(&g))
            || tooth.furcation_grade.is_some_and(|g| !(0..=3).contains(&g))
        {
            return Err(ClinicalError::validation());
        }

        if tooth.sites.len() != 6 {
            return Err(ClinicalError::validation());
        }
        let mut seen_sites = HashSet::new();
        let mut by_code = BTreeMap::new();
        for (idx, site) in tooth.sites.iter().enumerate() {
            if !seen_sites.insert(site.site_code)
                || !(0..=15).contains(&site.probing_depth_mm)
                || !(-10..=15).contains(&site.gingival_margin_mm)
            {
                return Err(ClinicalError::validation());
            }
            let nic = compute_nic_mm(site.probing_depth_mm, site.gingival_margin_mm);
            let order_idx = PERIODONTAL_SITE_ORDER
                .iter()
                .position(|c| *c == site.site_code)
                .unwrap_or(idx);
            by_code.insert(
                order_idx,
                PeriodontalSite {
                    site_code: site.site_code,
                    probing_depth_mm: site.probing_depth_mm,
                    gingival_margin_mm: site.gingival_margin_mm,
                    bleeding_on_probing: site.bleeding_on_probing,
                    suppuration: site.suppuration,
                    plaque: site.plaque,
                    nic_mm: nic,
                    is_active_pocket: site.probing_depth_mm >= 4,
                },
            );
        }
        if seen_sites.len() != 6 {
            return Err(ClinicalError::validation());
        }

        teeth.push(PeriodontalTooth {
            tooth_fdi: tooth.tooth_fdi,
            is_missing: false,
            is_implant: tooth.is_implant,
            mobility_grade: tooth.mobility_grade,
            furcation_grade: tooth.furcation_grade,
            note: tooth.note.clone(),
            sites: by_code.into_values().collect(),
        });
    }

    Ok(teeth)
}

pub fn summarize_periodontal_teeth(teeth: &[PeriodontalTooth]) -> PeriodontalChartSummary {
    let all_sites: Vec<&PeriodontalSite> = teeth
        .iter()
        .filter(|t| !t.is_missing)
        .flat_map(|t| t.sites.iter())
        .collect();
    let total_sites = all_sites.len() as i64;
    let missing_teeth_count = teeth.iter().filter(|t| t.is_missing).count() as i64;
    let bop_sites_count = all_sites.iter().filter(|s| s.bleeding_on_probing).count() as i64;
    let suppuration_sites_count = all_sites.iter().filter(|s| s.suppuration).count() as i64;
    let plaque_sites_count = all_sites.iter().filter(|s| s.plaque).count() as i64;
    let pockets_ge_4mm_count = all_sites.iter().filter(|s| s.is_active_pocket).count() as i64;

    if total_sites == 0 {
        return PeriodontalChartSummary {
            charted_teeth_count: teeth.len() as i64,
            missing_teeth_count,
            total_sites: 0,
            bop_sites_count: 0,
            bop_percent: "0.00".to_owned(),
            suppuration_sites_count: 0,
            plaque_sites_count: 0,
            pockets_ge_4mm_count: 0,
            max_probing_depth_mm: None,
            mean_probing_depth_mm: None,
            max_nic_mm: None,
            mean_nic_mm: None,
        };
    }

    let total_i128 = i128::from(total_sites);
    let sum_probing: i128 = all_sites
        .iter()
        .map(|s| i128::from(s.probing_depth_mm))
        .sum();
    let sum_nic: i128 = all_sites.iter().map(|s| i128::from(s.nic_mm)).sum();

    PeriodontalChartSummary {
        charted_teeth_count: teeth.len() as i64,
        missing_teeth_count,
        total_sites,
        bop_sites_count,
        bop_percent: format_decimal_2(i128::from(bop_sites_count) * 100, total_i128),
        suppuration_sites_count,
        plaque_sites_count,
        pockets_ge_4mm_count,
        max_probing_depth_mm: all_sites.iter().map(|s| s.probing_depth_mm).max(),
        mean_probing_depth_mm: Some(format_decimal_2(sum_probing, total_i128)),
        max_nic_mm: all_sites.iter().map(|s| s.nic_mm).max(),
        mean_nic_mm: Some(format_decimal_2(sum_nic, total_i128)),
    }
}

pub fn compare_periodontal_charts_pure(
    baseline: &DentalPeriodontalChart,
    current: &DentalPeriodontalChart,
) -> Result<DentalPeriodontalComparison> {
    if baseline.chart_id == current.chart_id {
        return Err(ClinicalError::validation());
    }
    let baseline_map: BTreeMap<i64, &PeriodontalTooth> = baseline
        .teeth
        .iter()
        .filter(|t| !t.is_missing)
        .map(|t| (t.tooth_fdi, t))
        .collect();
    let current_map: BTreeMap<i64, &PeriodontalTooth> = current
        .teeth
        .iter()
        .filter(|t| !t.is_missing)
        .map(|t| (t.tooth_fdi, t))
        .collect();

    let mut teeth_comparisons = Vec::new();
    for (fdi, curr_tooth) in &current_map {
        let Some(base_tooth) = baseline_map.get(fdi) else {
            continue;
        };
        let mut site_deltas = Vec::new();
        for code in PERIODONTAL_SITE_ORDER {
            let Some(b) = base_tooth.sites.iter().find(|s| s.site_code == code) else {
                continue;
            };
            let Some(c) = curr_tooth.sites.iter().find(|s| s.site_code == code) else {
                continue;
            };
            site_deltas.push(PeriodontalSiteDelta {
                site_code: code,
                baseline_probing_depth_mm: b.probing_depth_mm,
                current_probing_depth_mm: c.probing_depth_mm,
                probing_depth_delta_mm: c.probing_depth_mm - b.probing_depth_mm,
                baseline_nic_mm: b.nic_mm,
                current_nic_mm: c.nic_mm,
                nic_delta_mm: c.nic_mm - b.nic_mm,
                baseline_bop: b.bleeding_on_probing,
                current_bop: c.bleeding_on_probing,
            });
        }
        teeth_comparisons.push(PeriodontalToothComparison {
            tooth_fdi: *fdi,
            site_deltas,
        });
    }

    let delta_hundredths = parse_hundredths(&current.summary.bop_percent)?
        .checked_sub(parse_hundredths(&baseline.summary.bop_percent)?)
        .ok_or_else(ClinicalError::validation)?;

    Ok(DentalPeriodontalComparison {
        patient_id: current.patient_id.clone(),
        baseline_chart_id: baseline.chart_id.clone(),
        current_chart_id: current.chart_id.clone(),
        baseline_charted_at: baseline.charted_at.clone(),
        current_charted_at: current.charted_at.clone(),
        bop_percent_delta: format_decimal_2(delta_hundredths, 100),
        pockets_ge_4mm_delta: current.summary.pockets_ge_4mm_count
            - baseline.summary.pockets_ge_4mm_count,
        teeth: teeth_comparisons,
    })
}

fn draft<T: Serialize>(value: &T) -> Result<Value> {
    serde_json::to_value(value).map_err(|_| ClinicalError::validation())
}

fn chart_not_found() -> ClinicalError {
    ClinicalError::new("NOT_FOUND", "el periodontograma no está disponible")
}

impl ClinicalRecords<'_> {
    pub fn dental_periodontal_chart_view(&self, chart_id: &str) -> Result<EntityView> {
        self.authorize(Section::SpecialtyTemplates, ClinicalLevel::Read)?;
        super::application::read_entity_kind(
            self.connection,
            &self.access.context,
            "clinical_dental_periodontal_chart_view",
            "dental_periodontal_chart",
            chart_id,
        )
    }

    fn visible_periodontal_chart(&self, chart_id: &str) -> Result<DentalPeriodontalChart> {
        let view = self.dental_periodontal_chart_view(chart_id)?;
        let raw = view.visible().cloned().ok_or_else(chart_not_found)?;
        let value = raw
            .as_object()
            .cloned()
            .ok_or_else(ClinicalError::validation)?;
        Ok(DentalPeriodontalChart {
            chart_id: serde_json::from_value(
                value
                    .get("chartId")
                    .cloned()
                    .ok_or_else(ClinicalError::validation)?,
            )
            .map_err(|_| ClinicalError::validation())?,
            patient_id: serde_json::from_value(
                value
                    .get("patientId")
                    .cloned()
                    .ok_or_else(ClinicalError::validation)?,
            )
            .map_err(|_| ClinicalError::validation())?,
            encounter_id: serde_json::from_value(
                value.get("encounterId").cloned().unwrap_or(Value::Null),
            )
            .map_err(|_| ClinicalError::validation())?,
            charted_at: serde_json::from_value(
                value
                    .get("chartedAt")
                    .cloned()
                    .ok_or_else(ClinicalError::validation)?,
            )
            .map_err(|_| ClinicalError::validation())?,
            notes: serde_json::from_value(value.get("notes").cloned().unwrap_or(Value::Null))
                .map_err(|_| ClinicalError::validation())?,
            captured_at_local: serde_json::from_value(
                value.get("capturedAtLocal").cloned().unwrap_or(Value::Null),
            )
            .map_err(|_| ClinicalError::validation())?,
            teeth: serde_json::from_value(
                value
                    .get("teeth")
                    .cloned()
                    .ok_or_else(ClinicalError::validation)?,
            )
            .map_err(|_| ClinicalError::validation())?,
            summary: serde_json::from_value(
                value
                    .get("summary")
                    .cloned()
                    .ok_or_else(ClinicalError::validation)?,
            )
            .map_err(|_| ClinicalError::validation())?,
            record_status: serde_json::from_value(
                value
                    .get("recordStatus")
                    .cloned()
                    .ok_or_else(ClinicalError::validation)?,
            )
            .map_err(|_| ClinicalError::validation())?,
            correction_reason: serde_json::from_value(
                value
                    .get("correctionReason")
                    .cloned()
                    .unwrap_or(Value::Null),
            )
            .map_err(|_| ClinicalError::validation())?,
            created_at: serde_json::from_value(
                value.get("createdAt").cloned().unwrap_or(Value::Null),
            )
            .map_err(|_| ClinicalError::validation())?,
            updated_at: serde_json::from_value(
                value.get("updatedAt").cloned().unwrap_or(Value::Null),
            )
            .map_err(|_| ClinicalError::validation())?,
            version: serde_json::from_value(
                value
                    .get("version")
                    .cloned()
                    .ok_or_else(ClinicalError::validation)?,
            )
            .map_err(|_| ClinicalError::validation())?,
        })
    }

    pub fn list_dental_periodontal_charts(
        &self,
        patient_id: &str,
        record_status: Option<RecordStatus>,
    ) -> Result<Vec<EntityView>> {
        self.authorize(Section::SpecialtyTemplates, ClinicalLevel::Read)?;
        let ids = super::adapters::outbound::list_stage_three_ids(
            self.connection,
            &self.access.context,
            super::adapters::outbound::stage_three_view("dental_periodontal_chart")
                .ok_or_else(ClinicalError::validation)?,
            Some(patient_id),
            None,
        )?;

        let mut out = Vec::new();
        for id in ids {
            let view = self.dental_periodontal_chart_view(&id)?;
            if let Some(expected) = record_status
                && let Some(visible) = view.visible()
            {
                let status: RecordStatus = serde_json::from_value(
                    visible.get("recordStatus").cloned().unwrap_or(Value::Null),
                )
                .map_err(|_| ClinicalError::validation())?;
                if status != expected {
                    continue;
                }
            }
            out.push(view);
        }
        Ok(out)
    }

    pub fn record_dental_periodontal_chart(
        &mut self,
        input: NewDentalPeriodontalChart,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        validate_instant(&input.charted_at)?;
        if let Some(local) = input.captured_at_local.as_deref() {
            validate_instant(local)?;
        }
        validate_present_text(input.notes.as_deref())?;
        let teeth = validate_and_build_teeth(&input.teeth)?;
        let summary = summarize_periodontal_teeth(&teeth);
        let id = ids.new_id().to_string();

        let chart = DentalPeriodontalChart {
            chart_id: id.clone(),
            patient_id: input.patient_id.clone(),
            encounter_id: input.encounter_id.clone(),
            charted_at: input.charted_at.clone(),
            notes: input.notes.clone(),
            captured_at_local: input.captured_at_local.clone(),
            teeth,
            summary,
            record_status: RecordStatus::Valid,
            correction_reason: None,
            created_at: None,
            updated_at: None,
            version: 1,
        };

        let depends_on: Vec<_> = self
            .provisional_dependency_for_section(Section::Encounters, chart.encounter_id.as_deref())?
            .into_iter()
            .collect();

        self.mutate(
            Mutation {
                section: Section::SpecialtyTemplates,
                action: "RecordDentalPeriodontalChart".into(),
                entity_type: "dental_periodontal_chart".into(),
                entity_id: id,
                patient_id: Some(chart.patient_id.clone()),
                review: None,
                depends_on,
                base: None,
                payload: json!({
                    "patientId": input.patient_id,
                    "encounterId": input.encounter_id,
                    "chartedAt": input.charted_at,
                    "notes": input.notes,
                    "capturedAtLocal": input.captured_at_local,
                    "teeth": input.teeth,
                }),
                draft: draft(&chart)?,
            },
            ids,
            clock,
        )
    }

    pub fn update_dental_periodontal_chart(
        &mut self,
        chart_id: &str,
        base: EditBase,
        patch: Value,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        let mut chart = self.visible_periodontal_chart(chart_id)?;
        if chart.record_status == RecordStatus::EnteredInError {
            return Err(ClinicalError::new(
                "INVALID_STATE_TRANSITION",
                "el periodontograma ya está anulado",
            ));
        }

        let before = draft(&chart)?;
        let mut state = before.clone();
        let payload = apply_patch(
            &mut state,
            &patch,
            &[
                "chartedAt",
                "notes",
                "capturedAtLocal",
                "teeth",
                "correctionReason",
            ],
            &["chartedAt", "teeth"],
        )?;

        if state == before {
            return Ok(MutationOutcome::NoChanges);
        }

        // If `teeth` was patched, validate the input shape and recompute NIC/summary.
        if let Some(raw_teeth) = patch.get("teeth") {
            let tooth_inputs: Vec<PeriodontalToothInput> =
                serde_json::from_value(raw_teeth.clone())
                    .map_err(|_| ClinicalError::validation())?;
            let teeth = validate_and_build_teeth(&tooth_inputs)?;
            let summary = summarize_periodontal_teeth(&teeth);
            chart.teeth = teeth;
            chart.summary = summary;
        }

        chart.charted_at = serde_json::from_value(state["chartedAt"].clone())
            .map_err(|_| ClinicalError::validation())?;
        chart.notes = serde_json::from_value(state["notes"].clone())
            .map_err(|_| ClinicalError::validation())?;
        chart.captured_at_local = serde_json::from_value(state["capturedAtLocal"].clone())
            .map_err(|_| ClinicalError::validation())?;
        chart.correction_reason = serde_json::from_value(state["correctionReason"].clone())
            .map_err(|_| ClinicalError::validation())?;

        validate_instant(&chart.charted_at)?;
        if let Some(local) = chart.captured_at_local.as_deref() {
            validate_instant(local)?;
        }
        validate_present_text(chart.notes.as_deref())?;
        validate_present_text(chart.correction_reason.as_deref())?;

        chart.version = next_version(chart.version, &Some(base.clone()))?;

        self.mutate(
            Mutation {
                section: Section::SpecialtyTemplates,
                action: "UpdateDentalPeriodontalChart".into(),
                entity_type: "dental_periodontal_chart".into(),
                entity_id: chart_id.into(),
                patient_id: Some(chart.patient_id.clone()),
                review: None,
                depends_on: vec![],
                base: Some(base),
                payload,
                draft: draft(&chart)?,
            },
            ids,
            clock,
        )
    }

    pub fn invalidate_dental_periodontal_chart(
        &mut self,
        chart_id: &str,
        base: EditBase,
        reason: Option<String>,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        let mut chart = self.visible_periodontal_chart(chart_id)?;
        if chart.record_status == RecordStatus::EnteredInError {
            return Err(ClinicalError::new(
                "INVALID_STATE_TRANSITION",
                "el periodontograma ya está anulado",
            ));
        }

        validate_present_text(reason.as_deref())?;
        chart.record_status = RecordStatus::EnteredInError;
        chart.correction_reason = reason.clone();
        chart.version = next_version(chart.version, &Some(base.clone()))?;

        self.mutate(
            Mutation {
                section: Section::SpecialtyTemplates,
                action: "InvalidateDentalPeriodontalChart".into(),
                entity_type: "dental_periodontal_chart".into(),
                entity_id: chart_id.into(),
                patient_id: Some(chart.patient_id.clone()),
                review: None,
                depends_on: vec![],
                base: Some(base),
                payload: json!({ "correctionReason": reason }),
                draft: draft(&chart)?,
            },
            ids,
            clock,
        )
    }

    pub fn compare_dental_periodontal_charts(
        &self,
        patient_id: &str,
        baseline_chart_id: &str,
        current_chart_id: &str,
    ) -> Result<DentalPeriodontalComparison> {
        self.authorize(Section::SpecialtyTemplates, ClinicalLevel::Read)?;
        if baseline_chart_id == current_chart_id {
            return Err(ClinicalError::validation());
        }
        let baseline = self.visible_periodontal_chart(baseline_chart_id)?;
        let current = self.visible_periodontal_chart(current_chart_id)?;
        if baseline.patient_id != patient_id
            || current.patient_id != patient_id
            || baseline.record_status == RecordStatus::EnteredInError
            || current.record_status == RecordStatus::EnteredInError
        {
            return Err(ClinicalError::validation());
        }
        compare_periodontal_charts_pure(&baseline, &current)
    }
}

#[cfg(test)]
mod tests {
    use super::parse_hundredths;

    #[test]
    fn parse_hundredths_rejects_multibyte_utf8_and_overflow_without_panicking() {
        assert_eq!(parse_hundredths("12.50").unwrap(), 1250);
        assert_eq!(parse_hundredths("-3.5").unwrap(), -350);
        assert!(parse_hundredths("1.1á").is_err());
        assert!(parse_hundredths("0.€").is_err());
        assert!(parse_hundredths("999999999999999999999999999999999999999.00").is_err());
    }
}
