//! Pediatric 4-sphere neurodevelopment evaluations (with non-blocking
//! regression red flags) and scored screenings (Fase 2, 2C / SC-O03 / SC-O05).

use super::application::{
    ClinicalRecords, EditBase, EntityView, Mutation, MutationOutcome, Section, apply_patch,
    next_version,
};
use super::domain::{ClinicalError, RecordStatus, Result, validate_instant, validate_present_text};
use crate::components::identity::domain::ClinicalLevel;
use crate::shared_kernel::{Clock, IdGenerator};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

pub use crate::components::sync::adapters::remote_models::{
    ScreeningInstrumentCode, ScreeningRiskBand, SphereStatus,
};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PediatricDevelopmentAssessment {
    pub assessment_id: String,
    pub patient_id: String,
    pub encounter_id: Option<String>,
    pub assessed_at: String,
    pub age_months_at_assessment: i64,
    pub gross_motor_status: SphereStatus,
    pub fine_motor_status: SphereStatus,
    pub language_hearing_status: SphereStatus,
    pub social_adaptive_status: SphereStatus,
    pub regression_detected: bool,
    pub regression_notes: Option<String>,
    pub summary_notes: Option<String>,
    pub red_flag_signal: Option<String>,
    #[serde(default)]
    pub milestones_achieved_codes: Vec<String>,
    #[serde(default)]
    pub milestones_pending_codes: Vec<String>,
    #[serde(default)]
    pub executive_function_notes: Option<String>,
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
pub struct PediatricScreening {
    pub screening_id: String,
    pub patient_id: String,
    pub encounter_id: Option<String>,
    pub instrument_code: ScreeningInstrumentCode,
    pub screened_at: String,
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
    pub domain_summary: Option<String>,
    pub follow_up_note: Option<String>,
    pub record_status: RecordStatus,
    pub correction_reason: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
    pub version: i64,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NewPediatricDevelopmentAssessment {
    pub patient_id: String,
    pub encounter_id: Option<String>,
    pub assessed_at: Option<String>,
    pub age_months_at_assessment: i64,
    pub gross_motor_status: SphereStatus,
    pub fine_motor_status: SphereStatus,
    pub language_hearing_status: SphereStatus,
    pub social_adaptive_status: SphereStatus,
    #[serde(default)]
    pub regression_detected: bool,
    pub regression_notes: Option<String>,
    pub summary_notes: Option<String>,
    #[serde(default)]
    pub milestones_achieved_codes: Vec<String>,
    #[serde(default)]
    pub milestones_pending_codes: Vec<String>,
    #[serde(default)]
    pub executive_function_notes: Option<String>,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NewPediatricScreening {
    pub patient_id: String,
    pub encounter_id: Option<String>,
    pub instrument_code: ScreeningInstrumentCode,
    pub screened_at: Option<String>,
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
    pub domain_summary: Option<String>,
    pub follow_up_note: Option<String>,
}

fn draft<T: Serialize>(value: &T) -> Result<Value> {
    serde_json::to_value(value).map_err(|_| ClinicalError::validation())
}

fn development_not_found() -> ClinicalError {
    ClinicalError::new(
        "NOT_FOUND",
        "la evaluación de neurodesarrollo no está disponible",
    )
}

fn screening_not_found() -> ClinicalError {
    ClinicalError::new("NOT_FOUND", "el tamizaje pediátrico no está disponible")
}

const CRITICAL_MILESTONES_BY_AGE_MONTHS: &[(i64, &[&str])] = &[
    (4, &["lm_head", "lm_smile", "lm_track"]),
    (9, &["lmt_sit", "lmt_babble", "lmt_stranger"]),
    (12, &["lmt_sit", "lmt_babble", "t1_words", "t1_point"]),
    (18, &["t1_walk", "t1_point", "t1_words"]),
    (24, &["t1_walk", "t1_point", "t1_words", "pre_phrases"]),
];

fn red_flag_signal_for(
    regression_detected: bool,
    age_months: i64,
    pending_codes: &[String],
) -> Option<String> {
    let mut alerts = Vec::new();
    if regression_detected {
        alerts.push("se registró pérdida o regresión de hitos previamente adquiridos".to_owned());
    }
    if !pending_codes.is_empty() {
        let mut critical: std::collections::BTreeSet<&str> = std::collections::BTreeSet::new();
        for &(threshold, codes) in CRITICAL_MILESTONES_BY_AGE_MONTHS {
            if age_months >= threshold {
                for pending in pending_codes {
                    if let Some(&m) = codes.iter().find(|&&c| c == pending.as_str()) {
                        critical.insert(m);
                    }
                }
            }
        }
        if !critical.is_empty() {
            let list: Vec<&str> = critical.into_iter().collect();
            alerts.push(format!(
                "hitos críticos pendientes a los {age_months} m ({})",
                list.join(", ")
            ));
        }
    }
    if alerts.is_empty() {
        None
    } else {
        Some(format!("Alerta informativa: {}.", alerts.join("; ")))
    }
}

fn validate_text_len(value: Option<&str>, max_len: usize) -> Result<()> {
    validate_present_text(value)?;
    if value.is_some_and(|text| text.chars().count() > max_len) {
        return Err(ClinicalError::validation());
    }
    Ok(())
}

fn validate_milestone_codes(achieved: &[String], pending: &[String]) -> Result<()> {
    use std::collections::HashSet;
    if achieved.len() > 200 || pending.len() > 200 {
        return Err(ClinicalError::validation());
    }
    let mut seen_achieved = HashSet::new();
    for code in achieved {
        let trimmed = code.trim();
        if trimmed.is_empty() || trimmed.chars().count() > 64 || trimmed != code {
            return Err(ClinicalError::validation());
        }
        if !seen_achieved.insert(trimmed) {
            return Err(ClinicalError::validation());
        }
    }
    let mut seen_pending = HashSet::new();
    for code in pending {
        let trimmed = code.trim();
        if trimmed.is_empty() || trimmed.chars().count() > 64 || trimmed != code {
            return Err(ClinicalError::validation());
        }
        if !seen_pending.insert(trimmed) || seen_achieved.contains(trimmed) {
            return Err(ClinicalError::validation());
        }
    }
    Ok(())
}

fn validate_development(assessment: &PediatricDevelopmentAssessment) -> Result<()> {
    validate_instant(&assessment.assessed_at)?;
    if !(0..=240).contains(&assessment.age_months_at_assessment) {
        return Err(ClinicalError::validation());
    }
    validate_text_len(assessment.regression_notes.as_deref(), 1000)?;
    validate_text_len(assessment.summary_notes.as_deref(), 2000)?;
    validate_text_len(assessment.executive_function_notes.as_deref(), 2000)?;
    validate_milestone_codes(
        &assessment.milestones_achieved_codes,
        &assessment.milestones_pending_codes,
    )?;
    validate_text_len(assessment.correction_reason.as_deref(), 500)?;
    Ok(())
}

fn instrument_max_score(code: ScreeningInstrumentCode) -> Option<f64> {
    match code {
        ScreeningInstrumentCode::MchatRf => Some(20.0),
        ScreeningInstrumentCode::Asq3 => Some(300.0),
        ScreeningInstrumentCode::Phq9a => Some(27.0),
        ScreeningInstrumentCode::Epds => Some(30.0),
        ScreeningInstrumentCode::NewbornPulseOx => Some(100.0),
        ScreeningInstrumentCode::Hemoglobin12m => Some(30.0),
        _ => None,
    }
}

fn requires_integer_score(code: ScreeningInstrumentCode) -> bool {
    matches!(
        code,
        ScreeningInstrumentCode::MchatRf
            | ScreeningInstrumentCode::Phq9a
            | ScreeningInstrumentCode::Epds
            | ScreeningInstrumentCode::Asq3
    )
}

fn parse_raw_score(raw: &str) -> Result<f64> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.starts_with('+') || trimmed.starts_with('-') {
        return Err(ClinicalError::validation());
    }
    let mut parts = trimmed.split('.');
    let int_part = parts.next().unwrap_or("");
    let frac_part = parts.next();
    if parts.next().is_some()
        || (int_part.is_empty() && frac_part.is_none_or(str::is_empty))
        || !int_part.chars().all(|c| c.is_ascii_digit())
    {
        return Err(ClinicalError::validation());
    }
    if let Some(frac) = frac_part
        && (!frac.chars().all(|c| c.is_ascii_digit()) || frac.len() > 2)
    {
        return Err(ClinicalError::validation());
    }
    let parsed: f64 = trimmed.parse().map_err(|_| ClinicalError::validation())?;
    if !parsed.is_finite() || parsed < 0.0 || parsed > 9999.99 {
        return Err(ClinicalError::validation());
    }
    Ok(parsed)
}

fn validate_screening(screening: &PediatricScreening) -> Result<()> {
    validate_instant(&screening.screened_at)?;
    if screening.instrument_code == ScreeningInstrumentCode::MchatRf
        && !matches!(
            screening.risk_band,
            ScreeningRiskBand::Low | ScreeningRiskBand::Medium | ScreeningRiskBand::High
        )
    {
        return Err(ClinicalError::validation());
    }
    if matches!(
        screening.instrument_code,
        ScreeningInstrumentCode::Phq9a | ScreeningInstrumentCode::Epds
    ) && !matches!(
        screening.risk_band,
        ScreeningRiskBand::Low
            | ScreeningRiskBand::Medium
            | ScreeningRiskBand::High
            | ScreeningRiskBand::Pass
            | ScreeningRiskBand::Refer
    ) {
        return Err(ClinicalError::validation());
    }
    if screening.self_harm_ideation_positive.is_some()
        && !matches!(
            screening.instrument_code,
            ScreeningInstrumentCode::Phq9a | ScreeningInstrumentCode::Epds
        )
    {
        return Err(ClinicalError::validation());
    }
    let asq_scores = [
        screening.asq3_communication_score,
        screening.asq3_gross_motor_score,
        screening.asq3_fine_motor_score,
        screening.asq3_problem_solving_score,
        screening.asq3_personal_social_score,
    ];
    if screening.instrument_code != ScreeningInstrumentCode::Asq3
        && asq_scores.iter().any(Option::is_some)
    {
        return Err(ClinicalError::validation());
    }
    if asq_scores.iter().flatten().any(|&v| !(0..=60).contains(&v)) {
        return Err(ClinicalError::validation());
    }
    if let Some(raw) = screening.raw_score.as_deref() {
        let parsed = parse_raw_score(raw)?;
        if requires_integer_score(screening.instrument_code) && parsed.fract().abs() > 1e-9 {
            return Err(ClinicalError::validation());
        }
        if let Some(max) = instrument_max_score(screening.instrument_code)
            && parsed > max
        {
            return Err(ClinicalError::validation());
        }
        match screening.instrument_code {
            ScreeningInstrumentCode::MchatRf => {
                let expected = if parsed <= 2.0 {
                    ScreeningRiskBand::Low
                } else if parsed <= 7.0 {
                    ScreeningRiskBand::Medium
                } else {
                    ScreeningRiskBand::High
                };
                if screening.risk_band != expected {
                    return Err(ClinicalError::validation());
                }
            }
            // D57 / O4: PHQ-9A item 9 and EPDS item 10 allow High/Refer override regardless of raw score.
            ScreeningInstrumentCode::Phq9a => match screening.risk_band {
                ScreeningRiskBand::Low if parsed > 4.0 => return Err(ClinicalError::validation()),
                ScreeningRiskBand::Medium if parsed <= 4.0 || parsed > 14.0 => {
                    return Err(ClinicalError::validation());
                }
                ScreeningRiskBand::Pass if parsed >= 10.0 => {
                    return Err(ClinicalError::validation());
                }
                ScreeningRiskBand::High | ScreeningRiskBand::Refer => {}
                _ => {}
            },
            ScreeningInstrumentCode::Epds => match screening.risk_band {
                ScreeningRiskBand::Low if parsed > 9.0 => return Err(ClinicalError::validation()),
                ScreeningRiskBand::Medium if parsed <= 9.0 || parsed > 12.0 => {
                    return Err(ClinicalError::validation());
                }
                ScreeningRiskBand::Pass if parsed >= 10.0 => {
                    return Err(ClinicalError::validation());
                }
                ScreeningRiskBand::High | ScreeningRiskBand::Refer => {}
                _ => {}
            },
            ScreeningInstrumentCode::Asq3 => {}
            _ => {}
        }
    }
    validate_text_len(screening.domain_summary.as_deref(), 1000)?;
    validate_text_len(screening.follow_up_note.as_deref(), 1000)?;
    validate_text_len(screening.correction_reason.as_deref(), 500)?;
    Ok(())
}

fn development_payload(item: &PediatricDevelopmentAssessment) -> Value {
    json!({
        "patientId": item.patient_id,
        "encounterId": item.encounter_id,
        "assessedAt": item.assessed_at,
        "ageMonthsAtAssessment": item.age_months_at_assessment,
        "grossMotorStatus": item.gross_motor_status,
        "fineMotorStatus": item.fine_motor_status,
        "languageHearingStatus": item.language_hearing_status,
        "socialAdaptiveStatus": item.social_adaptive_status,
        "regressionDetected": item.regression_detected,
        "regressionNotes": item.regression_notes,
        "summaryNotes": item.summary_notes,
        "milestonesAchievedCodes": item.milestones_achieved_codes,
        "milestonesPendingCodes": item.milestones_pending_codes,
        "executiveFunctionNotes": item.executive_function_notes,
    })
}

fn screening_payload(item: &PediatricScreening) -> Value {
    json!({
        "patientId": item.patient_id,
        "encounterId": item.encounter_id,
        "instrumentCode": item.instrument_code,
        "screenedAt": item.screened_at,
        "rawScore": item.raw_score,
        "riskBand": item.risk_band,
        "selfHarmIdeationPositive": item.self_harm_ideation_positive,
        "asq3CommunicationScore": item.asq3_communication_score,
        "asq3GrossMotorScore": item.asq3_gross_motor_score,
        "asq3FineMotorScore": item.asq3_fine_motor_score,
        "asq3ProblemSolvingScore": item.asq3_problem_solving_score,
        "asq3PersonalSocialScore": item.asq3_personal_social_score,
        "domainSummary": item.domain_summary,
        "followUpNote": item.follow_up_note,
    })
}

impl ClinicalRecords<'_> {
    pub fn pediatric_development_view(&self, assessment_id: &str) -> Result<EntityView> {
        self.authorize(Section::Encounters, ClinicalLevel::Read)?;
        super::application::read_entity_kind(
            self.connection,
            &self.access.context,
            "clinical_pediatric_development_view",
            "pediatric_development_assessment",
            assessment_id,
        )
    }

    fn visible_development(&self, assessment_id: &str) -> Result<PediatricDevelopmentAssessment> {
        self.pediatric_development_view(assessment_id)?
            .visible()
            .cloned()
            .map(|state| serde_json::from_value(state).map_err(|_| ClinicalError::validation()))
            .transpose()?
            .ok_or_else(development_not_found)
    }

    pub fn list_pediatric_development(
        &self,
        patient_id: &str,
        include_invalidated: bool,
    ) -> Result<Vec<EntityView>> {
        self.authorize(Section::Encounters, ClinicalLevel::Read)?;
        let view = super::adapters::outbound::stage_three_view("pediatric_development_assessment")
            .ok_or_else(ClinicalError::validation)?;
        let ids = super::adapters::outbound::list_stage_three_ids(
            self.connection,
            &self.access.context,
            view,
            Some(patient_id),
            None,
        )?;
        let mut results = Vec::new();
        for id in ids {
            let entity_view = self.pediatric_development_view(&id)?;
            if let Some(state) = entity_view.visible() {
                let parsed: PediatricDevelopmentAssessment = serde_json::from_value(state.clone())
                    .map_err(|_| ClinicalError::validation())?;
                if include_invalidated || parsed.record_status == RecordStatus::Valid {
                    results.push(entity_view);
                }
            }
        }
        Ok(results)
    }

    pub fn record_pediatric_development(
        &mut self,
        input: NewPediatricDevelopmentAssessment,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        self.require_pediatrics_enabled()?;
        let assessed_at = input
            .assessed_at
            .unwrap_or_else(|| chrono::DateTime::<chrono::Utc>::from(clock.now()).to_rfc3339());
        let id = ids.new_id().to_string();
        let now = super::domain::now_rfc3339(clock);
        let item = PediatricDevelopmentAssessment {
            assessment_id: id.clone(),
            patient_id: input.patient_id,
            encounter_id: input.encounter_id,
            assessed_at,
            age_months_at_assessment: input.age_months_at_assessment,
            gross_motor_status: input.gross_motor_status,
            fine_motor_status: input.fine_motor_status,
            language_hearing_status: input.language_hearing_status,
            social_adaptive_status: input.social_adaptive_status,
            regression_detected: input.regression_detected,
            regression_notes: input.regression_notes,
            summary_notes: input.summary_notes,
            red_flag_signal: red_flag_signal_for(
                input.regression_detected,
                input.age_months_at_assessment,
                &input.milestones_pending_codes,
            ),
            milestones_achieved_codes: input.milestones_achieved_codes,
            milestones_pending_codes: input.milestones_pending_codes,
            executive_function_notes: input.executive_function_notes,
            record_status: RecordStatus::Valid,
            correction_reason: None,
            created_at: Some(now.clone()),
            updated_at: Some(now),
            version: 1,
        };
        validate_development(&item)?;
        let depends_on = self.validate_linked_encounter(
            &item.patient_id,
            item.encounter_id.as_deref(),
            false,
        )?;
        self.mutate(
            Mutation {
                section: Section::Encounters,
                action: "RecordPediatricDevelopmentAssessment".into(),
                entity_type: "pediatric_development_assessment".into(),
                entity_id: id,
                patient_id: Some(item.patient_id.clone()),
                review: None,
                depends_on,
                base: None,
                payload: development_payload(&item),
                draft: draft(&item)?,
            },
            ids,
            clock,
        )
    }

    pub fn update_pediatric_development(
        &mut self,
        assessment_id: &str,
        base: EditBase,
        patch: Value,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        self.require_pediatrics_enabled()?;
        let mut current = self.visible_development(assessment_id)?;
        if current.record_status != RecordStatus::Valid {
            return Err(ClinicalError::validation());
        }
        let before = draft(&current)?;
        let mut state = before.clone();
        let payload = apply_patch(
            &mut state,
            &patch,
            &[
                "assessedAt",
                "ageMonthsAtAssessment",
                "grossMotorStatus",
                "fineMotorStatus",
                "languageHearingStatus",
                "socialAdaptiveStatus",
                "regressionDetected",
                "regressionNotes",
                "summaryNotes",
                "milestonesAchievedCodes",
                "milestonesPendingCodes",
                "executiveFunctionNotes",
                "correctionReason",
            ],
            &[
                "assessedAt",
                "ageMonthsAtAssessment",
                "grossMotorStatus",
                "fineMotorStatus",
                "languageHearingStatus",
                "socialAdaptiveStatus",
                "regressionDetected",
                "milestonesAchievedCodes",
                "milestonesPendingCodes",
            ],
        )?;
        if state == before {
            return Ok(MutationOutcome::NoChanges);
        }
        current = serde_json::from_value(state).map_err(|_| ClinicalError::validation())?;
        current.red_flag_signal = red_flag_signal_for(
            current.regression_detected,
            current.age_months_at_assessment,
            &current.milestones_pending_codes,
        );
        validate_development(&current)?;
        current.updated_at = Some(super::domain::now_rfc3339(clock));
        current.version = next_version(current.version, &Some(base.clone()))?;
        self.mutate(
            Mutation {
                section: Section::Encounters,
                action: "UpdatePediatricDevelopmentAssessment".into(),
                entity_type: "pediatric_development_assessment".into(),
                entity_id: assessment_id.to_owned(),
                patient_id: Some(current.patient_id.clone()),
                review: None,
                depends_on: vec![],
                base: Some(base),
                payload,
                draft: draft(&current)?,
            },
            ids,
            clock,
        )
    }

    pub fn invalidate_pediatric_development(
        &mut self,
        assessment_id: &str,
        base: EditBase,
        correction_reason: Option<String>,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        self.require_pediatrics_enabled()?;
        let mut current = self.visible_development(assessment_id)?;
        if current.record_status != RecordStatus::Valid {
            return Err(ClinicalError::validation());
        }
        validate_text_len(correction_reason.as_deref(), 500)?;
        current.record_status = RecordStatus::EnteredInError;
        current.correction_reason = correction_reason.clone();
        current.red_flag_signal = None;
        current.updated_at = Some(super::domain::now_rfc3339(clock));
        current.version = next_version(current.version, &Some(base.clone()))?;
        let payload = correction_reason
            .map(|r| json!({ "correctionReason": r }))
            .unwrap_or_else(|| json!({}));
        self.mutate(
            Mutation {
                section: Section::Encounters,
                action: "InvalidatePediatricDevelopmentAssessment".into(),
                entity_type: "pediatric_development_assessment".into(),
                entity_id: assessment_id.to_owned(),
                patient_id: Some(current.patient_id.clone()),
                review: None,
                depends_on: vec![],
                base: Some(base),
                payload,
                draft: draft(&current)?,
            },
            ids,
            clock,
        )
    }

    pub fn pediatric_screening_view(&self, screening_id: &str) -> Result<EntityView> {
        self.authorize(Section::Encounters, ClinicalLevel::Read)?;
        super::application::read_entity_kind(
            self.connection,
            &self.access.context,
            "clinical_pediatric_screening_view",
            "pediatric_screening",
            screening_id,
        )
    }

    fn visible_screening(&self, screening_id: &str) -> Result<PediatricScreening> {
        self.pediatric_screening_view(screening_id)?
            .visible()
            .cloned()
            .map(|state| serde_json::from_value(state).map_err(|_| ClinicalError::validation()))
            .transpose()?
            .ok_or_else(screening_not_found)
    }

    pub fn list_pediatric_screenings(
        &self,
        patient_id: &str,
        include_invalidated: bool,
    ) -> Result<Vec<EntityView>> {
        self.authorize(Section::Encounters, ClinicalLevel::Read)?;
        let view = super::adapters::outbound::stage_three_view("pediatric_screening")
            .ok_or_else(ClinicalError::validation)?;
        let ids = super::adapters::outbound::list_stage_three_ids(
            self.connection,
            &self.access.context,
            view,
            Some(patient_id),
            None,
        )?;
        let mut results = Vec::new();
        for id in ids {
            let entity_view = self.pediatric_screening_view(&id)?;
            if let Some(state) = entity_view.visible() {
                let parsed: PediatricScreening = serde_json::from_value(state.clone())
                    .map_err(|_| ClinicalError::validation())?;
                if include_invalidated || parsed.record_status == RecordStatus::Valid {
                    results.push(entity_view);
                }
            }
        }
        Ok(results)
    }

    pub fn record_pediatric_screening(
        &mut self,
        input: NewPediatricScreening,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        self.require_pediatrics_enabled()?;
        if input.instrument_code == ScreeningInstrumentCode::Headsss {
            return Err(ClinicalError::new(
                "VALIDATION_ERROR",
                "HEADSSS debe registrarse en Medicina del Adolescente bajo resguardo LOPNNA (D52)",
            ));
        }
        if input.instrument_code == ScreeningInstrumentCode::RopScreening {
            self.require_neonatology_enabled()?;
        }
        let screened_at = input
            .screened_at
            .unwrap_or_else(|| chrono::DateTime::<chrono::Utc>::from(clock.now()).to_rfc3339());
        let id = ids.new_id().to_string();
        let now = super::domain::now_rfc3339(clock);
        let item = PediatricScreening {
            screening_id: id.clone(),
            patient_id: input.patient_id,
            encounter_id: input.encounter_id,
            instrument_code: input.instrument_code,
            screened_at,
            raw_score: input.raw_score,
            risk_band: input.risk_band,
            self_harm_ideation_positive: input.self_harm_ideation_positive,
            asq3_communication_score: input.asq3_communication_score,
            asq3_gross_motor_score: input.asq3_gross_motor_score,
            asq3_fine_motor_score: input.asq3_fine_motor_score,
            asq3_problem_solving_score: input.asq3_problem_solving_score,
            asq3_personal_social_score: input.asq3_personal_social_score,
            domain_summary: input.domain_summary,
            follow_up_note: input.follow_up_note,
            record_status: RecordStatus::Valid,
            correction_reason: None,
            created_at: Some(now.clone()),
            updated_at: Some(now),
            version: 1,
        };
        validate_screening(&item)?;
        let depends_on = self.validate_linked_encounter(
            &item.patient_id,
            item.encounter_id.as_deref(),
            false,
        )?;
        self.mutate(
            Mutation {
                section: Section::Encounters,
                action: "RecordPediatricScreening".into(),
                entity_type: "pediatric_screening".into(),
                entity_id: id,
                patient_id: Some(item.patient_id.clone()),
                review: None,
                depends_on,
                base: None,
                payload: screening_payload(&item),
                draft: draft(&item)?,
            },
            ids,
            clock,
        )
    }

    pub fn update_pediatric_screening(
        &mut self,
        screening_id: &str,
        base: EditBase,
        patch: Value,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        self.require_pediatrics_enabled()?;
        let mut current = self.visible_screening(screening_id)?;
        let prev_instrument = current.instrument_code;
        if current.record_status != RecordStatus::Valid {
            return Err(ClinicalError::validation());
        }
        let before = draft(&current)?;
        let mut state = before.clone();
        let payload = apply_patch(
            &mut state,
            &patch,
            &[
                "instrumentCode",
                "screenedAt",
                "rawScore",
                "riskBand",
                "selfHarmIdeationPositive",
                "asq3CommunicationScore",
                "asq3GrossMotorScore",
                "asq3FineMotorScore",
                "asq3ProblemSolvingScore",
                "asq3PersonalSocialScore",
                "domainSummary",
                "followUpNote",
                "correctionReason",
            ],
            &["instrumentCode", "screenedAt", "riskBand"],
        )?;
        if state == before {
            return Ok(MutationOutcome::NoChanges);
        }
        current = serde_json::from_value(state).map_err(|_| ClinicalError::validation())?;
        if current.instrument_code == ScreeningInstrumentCode::Headsss
            && prev_instrument != ScreeningInstrumentCode::Headsss
        {
            return Err(ClinicalError::new(
                "VALIDATION_ERROR",
                "HEADSSS debe registrarse en Medicina del Adolescente bajo resguardo LOPNNA (D52)",
            ));
        }
        if current.instrument_code == ScreeningInstrumentCode::RopScreening {
            self.require_neonatology_enabled()?;
        }
        validate_screening(&current)?;
        current.updated_at = Some(super::domain::now_rfc3339(clock));
        current.version = next_version(current.version, &Some(base.clone()))?;
        self.mutate(
            Mutation {
                section: Section::Encounters,
                action: "UpdatePediatricScreening".into(),
                entity_type: "pediatric_screening".into(),
                entity_id: screening_id.to_owned(),
                patient_id: Some(current.patient_id.clone()),
                review: None,
                depends_on: vec![],
                base: Some(base),
                payload,
                draft: draft(&current)?,
            },
            ids,
            clock,
        )
    }

    pub fn invalidate_pediatric_screening(
        &mut self,
        screening_id: &str,
        base: EditBase,
        correction_reason: Option<String>,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        self.require_pediatrics_enabled()?;
        let mut current = self.visible_screening(screening_id)?;
        if current.record_status != RecordStatus::Valid {
            return Err(ClinicalError::validation());
        }
        validate_text_len(correction_reason.as_deref(), 500)?;
        current.record_status = RecordStatus::EnteredInError;
        current.correction_reason = correction_reason.clone();
        current.updated_at = Some(super::domain::now_rfc3339(clock));
        current.version = next_version(current.version, &Some(base.clone()))?;
        let payload = correction_reason
            .map(|r| json!({ "correctionReason": r }))
            .unwrap_or_else(|| json!({}));
        self.mutate(
            Mutation {
                section: Section::Encounters,
                action: "InvalidatePediatricScreening".into(),
                entity_type: "pediatric_screening".into(),
                entity_id: screening_id.to_owned(),
                patient_id: Some(current.patient_id.clone()),
                review: None,
                depends_on: vec![],
                base: Some(base),
                payload,
                draft: draft(&current)?,
            },
            ids,
            clock,
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::components::identity::domain::{AccessRole, AccessStatus, AccountAccess};
    use crate::components::sync::{
        adapters::outbound::SqliteOperationStore,
        application::OperationStore,
        remote::{RemoteProjector, SyncChange},
    };
    use crate::shared_kernel::{
        SystemClock, UuidV7Generator,
        id::{OperationContext, OperationId},
    };
    use serde_json::json;

    fn test_access(encounters_level: &str) -> (OperationContext, AccountAccess) {
        let scope: OperationContext = serde_json::from_value(json!({
            "accountId": "019a1234-0000-7000-8000-000000000001",
            "userId": "019a1234-0000-7000-8000-000000000002",
            "deviceId": "019a1234-0000-7000-8000-000000000003",
            "permissionEpoch": 1
        }))
        .unwrap();
        let perms: crate::components::identity::domain::ClinicalPermissions =
            serde_json::from_value(json!({
                "clinicalProfile": "none", "conditions": "none", "allergies": "none",
                "encounters": encounters_level, "notes": "none", "measurements": "none",
                "immunizations": "none", "antecedents": "none", "carePlans": "none",
                "declaredMedications": "none", "diagnosticReports": "none", "specialtyTemplates": "none"
            }))
            .unwrap();
        let access = AccountAccess {
            context: scope.clone(),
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
        (scope, access)
    }

    #[test]
    fn development_and_screenings_validate_contracts_permissions_bounds_and_sync_projection() {
        let mut conn = crate::platform::sqlite::open(std::path::Path::new(":memory:")).unwrap();
        let (scope, rw_access) = test_access("read_write");
        let patient = "019a1234-0000-7000-8000-000000000011";
        crate::tests::components::clinical_records::test_support::seed_account_modules(
            &conn,
            &scope,
            "VE",
            "[\"pediatrics\",\"neonatology\"]",
        );
        conn.execute(
            "INSERT INTO patient_profile_view (account_id,user_id,device_id,patient_id,full_name,birth_date,phone_code,phone,identification_basis,completion_status,status,created_at,updated_at,version) VALUES (?1,?2,?3,?4,'Child','2024-12-01',NULL,NULL,'own_document','complete','active',NULL,NULL,1)",
            rusqlite::params![scope.account_id.as_str(), scope.user_id.as_str(), scope.device_id.as_str(), patient],
        )
        .unwrap();

        let mut records = ClinicalRecords {
            connection: &mut conn,
            access: &rw_access,
        };

        // 1. Record 4-sphere neurodevelopment with regression red flag
        let MutationOutcome::Saved {
            operation_id: dev_op,
        } = records
            .record_pediatric_development(
                NewPediatricDevelopmentAssessment {
                    patient_id: patient.into(),
                    encounter_id: None,
                    assessed_at: Some("2026-12-13T10:00:00Z".into()),
                    age_months_at_assessment: 24,
                    gross_motor_status: SphereStatus::Expected,
                    fine_motor_status: SphereStatus::Monitor,
                    language_hearing_status: SphereStatus::Concern,
                    social_adaptive_status: SphereStatus::Expected,
                    regression_detected: true,
                    regression_notes: Some("Dejó de decir palabras previas".into()),
                    summary_notes: Some("Seguimiento en 4 semanas".into()),
                    milestones_achieved_codes: vec![],
                    milestones_pending_codes: vec![],
                    executive_function_notes: None,
                },
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap()
        else {
            panic!("expected Saved");
        };

        let dev_list = records.list_pediatric_development(patient, false).unwrap();
        assert_eq!(dev_list.len(), 1);
        let dev_id = dev_list[0].visible().unwrap()["assessmentId"]
            .as_str()
            .unwrap()
            .to_owned();
        assert!(
            dev_list[0].visible().unwrap()["redFlagSignal"]
                .as_str()
                .is_some()
        );

        // 2. Reject out-of-bounds M-CHAT-R/F > 20
        assert!(
            records
                .record_pediatric_screening(
                    NewPediatricScreening {
                        patient_id: patient.into(),
                        encounter_id: None,
                        instrument_code: ScreeningInstrumentCode::MchatRf,
                        screened_at: Some("2026-12-13T10:05:00Z".into()),
                        raw_score: Some("21".into()),
                        risk_band: ScreeningRiskBand::High,
                        self_harm_ideation_positive: None,
                        asq3_communication_score: None,
                        asq3_gross_motor_score: None,
                        asq3_fine_motor_score: None,
                        asq3_problem_solving_score: None,
                        asq3_personal_social_score: None,
                        domain_summary: None,
                        follow_up_note: None,
                    },
                    &UuidV7Generator,
                    &SystemClock,
                )
                .is_err()
        );

        // 3. Record valid M-CHAT-R/F screening & update & invalidate
        let MutationOutcome::Saved {
            operation_id: scr_op,
        } = records
            .record_pediatric_screening(
                NewPediatricScreening {
                    patient_id: patient.into(),
                    encounter_id: None,
                    instrument_code: ScreeningInstrumentCode::MchatRf,
                    screened_at: Some("2026-12-13T10:05:00Z".into()),
                    raw_score: Some("4".into()),
                    risk_band: ScreeningRiskBand::Medium,
                    self_harm_ideation_positive: None,
                    asq3_communication_score: None,
                    asq3_gross_motor_score: None,
                    asq3_fine_motor_score: None,
                    asq3_problem_solving_score: None,
                    asq3_personal_social_score: None,
                    domain_summary: Some("Riesgo moderado; entrevista de seguimiento".into()),
                    follow_up_note: Some("Aplicar entrevista R/F".into()),
                },
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap()
        else {
            panic!("expected Saved");
        };
        let scr_id = records.list_pediatric_screenings(patient, false).unwrap()[0]
            .visible()
            .unwrap()["screeningId"]
            .as_str()
            .unwrap()
            .to_owned();

        let MutationOutcome::Saved {
            operation_id: scr_upd_op,
        } = records
            .update_pediatric_screening(
                &scr_id,
                EditBase::LocalOperation(OperationId::try_from(scr_op).unwrap()),
                json!({ "rawScore": "2", "riskBand": "low" }),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap()
        else {
            panic!("expected Saved");
        };

        // 4. Validate all pending Outbox envelopes deserialize as valid OperationEnvelope
        let schema: Value = serde_json::from_str(include_str!(
            "../../../../docs/contracts/api-v1/accepted-operations.schema.json"
        ))
        .unwrap();
        let capabilities: Value = serde_json::from_str(include_str!(
            "../../../../docs/contracts/api-v1/capabilities.json"
        ))
        .unwrap();
        for op in SqliteOperationStore.list_pending(&conn, 20).unwrap() {
            let env = op.envelope().unwrap();
            let model = capabilities["payloadModels"][&env.action].as_str().unwrap();
            let model_name = model.rsplit('.').next().unwrap();
            assert!(
                schema["$defs"][model_name].is_object(),
                "missing schema def for {}",
                env.action
            );
            let value = serde_json::to_value(&env).unwrap();
            crate::tests::components::sync::contract_tests::check(
                &schema,
                &schema,
                &value,
                &env.action,
            )
            .unwrap_or_else(|error| panic!("{error}"));
        }

        // 5. Invalidate assessment (entered-in-error is terminal)
        let mut records = ClinicalRecords {
            connection: &mut conn,
            access: &rw_access,
        };
        records
            .invalidate_pediatric_development(
                &dev_id,
                EditBase::LocalOperation(OperationId::try_from(dev_op).unwrap()),
                Some("Error de captura".into()),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap();
        assert_eq!(
            records
                .list_pediatric_development(patient, false)
                .unwrap()
                .len(),
            0
        );
        assert_eq!(
            records
                .list_pediatric_development(patient, true)
                .unwrap()
                .len(),
            1
        );
        assert!(
            records
                .invalidate_pediatric_development(
                    &dev_id,
                    EditBase::LocalOperation(OperationId::try_from(scr_upd_op).unwrap()),
                    Some("No debe permitir".into()),
                    &UuidV7Generator,
                    &SystemClock,
                )
                .is_err()
        );

        // 6. Verify Read-only & None permissions
        let (_, ro_access) = test_access("read");
        let mut ro_records = ClinicalRecords {
            connection: &mut conn,
            access: &ro_access,
        };
        assert_eq!(
            ro_records
                .list_pediatric_screenings(patient, false)
                .unwrap()
                .len(),
            1
        );
        assert!(
            ro_records
                .record_pediatric_screening(
                    NewPediatricScreening {
                        patient_id: patient.into(),
                        encounter_id: None,
                        instrument_code: ScreeningInstrumentCode::Epds,
                        screened_at: None,
                        raw_score: Some("8".into()),
                        risk_band: ScreeningRiskBand::Low,
                        self_harm_ideation_positive: None,
                        asq3_communication_score: None,
                        asq3_gross_motor_score: None,
                        asq3_fine_motor_score: None,
                        asq3_problem_solving_score: None,
                        asq3_personal_social_score: None,
                        domain_summary: None,
                        follow_up_note: None,
                    },
                    &UuidV7Generator,
                    &SystemClock,
                )
                .is_err()
        );

        let (_, none_access) = test_access("none");
        let none_records = ClinicalRecords {
            connection: &mut conn,
            access: &none_access,
        };
        assert!(
            none_records
                .list_pediatric_development(patient, false)
                .is_err()
        );

        // 7. Verify Sync RemoteProjector installs accepted view without losing provisional intent
        let accepted_id = "019a1234-0000-7000-8000-000000000099";
        let sync_change: SyncChange = serde_json::from_value(json!({
            "entityType": "pediatric_development_assessment",
            "entityKey": accepted_id,
            "entityVersion": 1,
            "changeKind": "upsert",
            "state": {
                "assessmentId": accepted_id,
                "patientId": patient,
                "encounterId": null,
                "assessedAt": "2026-12-10T09:00:00Z",
                "ageMonthsAtAssessment": 23,
                "grossMotorStatus": "expected",
                "fineMotorStatus": "expected",
                "languageHearingStatus": "expected",
                "socialAdaptiveStatus": "expected",
                "regressionDetected": false,
                "regressionNotes": null,
                "summaryNotes": null,
                "redFlagSignal": null,
                "recordStatus": "valid",
                "correctionReason": null,
                "createdAt": "2026-12-10T09:00:00Z",
                "updatedAt": "2026-12-10T09:00:00Z",
                "version": 1
            }
        }))
        .unwrap();
        let translated = sync_change.translate(&scope).unwrap();
        let tx = conn.transaction().unwrap();
        super::super::adapters::projector::ClinicalProjector
            .project(&tx, &scope, &translated)
            .unwrap();
        tx.commit().unwrap();
        let rw_records = ClinicalRecords {
            connection: &mut conn,
            access: &rw_access,
        };
        let all_after_sync = rw_records
            .list_pediatric_development(patient, true)
            .unwrap();
        assert_eq!(all_after_sync.len(), 2);

        // 7. Regression: invalidated assessment clears red_flag_signal; ASQ-3 > 300 & M-CHAT mismatch rejected
        let invalidated_view = rw_records
            .pediatric_development_view(&dev_id)
            .unwrap()
            .visible()
            .cloned()
            .unwrap();
        assert_eq!(invalidated_view["redFlagSignal"], Value::Null);

        let mut rw_records = ClinicalRecords {
            connection: &mut conn,
            access: &rw_access,
        };
        assert!(
            rw_records
                .record_pediatric_screening(
                    NewPediatricScreening {
                        patient_id: patient.into(),
                        encounter_id: None,
                        instrument_code: ScreeningInstrumentCode::Asq3,
                        screened_at: Some("2026-12-13T10:10:00Z".into()),
                        raw_score: Some("301".into()),
                        risk_band: ScreeningRiskBand::Pass,
                        self_harm_ideation_positive: None,
                        asq3_communication_score: None,
                        asq3_gross_motor_score: None,
                        asq3_fine_motor_score: None,
                        asq3_problem_solving_score: None,
                        asq3_personal_social_score: None,
                        domain_summary: None,
                        follow_up_note: None,
                    },
                    &UuidV7Generator,
                    &SystemClock,
                )
                .is_err()
        );
        assert!(
            rw_records
                .record_pediatric_screening(
                    NewPediatricScreening {
                        patient_id: patient.into(),
                        encounter_id: None,
                        instrument_code: ScreeningInstrumentCode::MchatRf,
                        screened_at: Some("2026-12-13T10:10:00Z".into()),
                        raw_score: Some("5".into()),
                        risk_band: ScreeningRiskBand::Low,
                        self_harm_ideation_positive: None,
                        asq3_communication_score: None,
                        asq3_gross_motor_score: None,
                        asq3_fine_motor_score: None,
                        asq3_problem_solving_score: None,
                        asq3_personal_social_score: None,
                        domain_summary: None,
                        follow_up_note: None,
                    },
                    &UuidV7Generator,
                    &SystemClock,
                )
                .is_err()
        );
        assert!(
            rw_records
                .record_pediatric_screening(
                    NewPediatricScreening {
                        patient_id: patient.into(),
                        encounter_id: None,
                        instrument_code: ScreeningInstrumentCode::Headsss,
                        screened_at: Some("2026-12-13T10:10:00Z".into()),
                        raw_score: None,
                        risk_band: ScreeningRiskBand::Low,
                        self_harm_ideation_positive: None,
                        asq3_communication_score: None,
                        asq3_gross_motor_score: None,
                        asq3_fine_motor_score: None,
                        asq3_problem_solving_score: None,
                        asq3_personal_social_score: None,
                        domain_summary: None,
                        follow_up_note: None,
                    },
                    &UuidV7Generator,
                    &SystemClock,
                )
                .is_err()
        );
        let valid_scr_op = match rw_records
            .record_pediatric_screening(
                NewPediatricScreening {
                    patient_id: patient.into(),
                    encounter_id: None,
                    instrument_code: ScreeningInstrumentCode::MchatRf,
                    screened_at: Some("2026-12-13T10:10:00Z".into()),
                    raw_score: Some("2".into()),
                    risk_band: ScreeningRiskBand::Low,
                    self_harm_ideation_positive: None,
                    asq3_communication_score: None,
                    asq3_gross_motor_score: None,
                    asq3_fine_motor_score: None,
                    asq3_problem_solving_score: None,
                    asq3_personal_social_score: None,
                    domain_summary: None,
                    follow_up_note: None,
                },
                &UuidV7Generator,
                &SystemClock,
            )
            .expect("valid mchat_rf screening should succeed")
        {
            MutationOutcome::Saved { operation_id } => operation_id,
            MutationOutcome::NoChanges => panic!("expected saved screening"),
        };
        let scr_id = rw_records
            .list_pediatric_screenings(patient, false)
            .unwrap()
            .into_iter()
            .filter_map(|v| v.provisional)
            .find(|p| p.operation_id == valid_scr_op)
            .and_then(|p| p.state["screeningId"].as_str().map(str::to_owned))
            .expect("recorded mchat_rf screening should be listed");
        assert!(
            rw_records
                .update_pediatric_screening(
                    &scr_id,
                    EditBase::LocalOperation(OperationId::try_from(valid_scr_op).unwrap()),
                    json!({
                        "instrumentCode": "headsss",
                        "screenedAt": "2026-12-13T10:10:00Z",
                        "riskBand": "low"
                    }),
                    &UuidV7Generator,
                    &SystemClock,
                )
                .is_err()
        );
    }
}
