//! Adolescent medicine assessment (Tanner I–V, gyneco-obstetric milestones,
//! HEADSSS) with LOPNNA confidentiality guard (D52).
use super::application::{
    ClinicalRecords, EditBase, EntityView, Mutation, MutationOutcome, Section, apply_patch,
    next_version,
};
use super::domain::{
    ClinicalDate, ClinicalError, RecordStatus, Result, validate_instant, validate_present_text,
};
use crate::components::identity::domain::{AccessRole, ClinicalLevel};
use crate::shared_kernel::{Clock, IdGenerator};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

fn default_true() -> bool {
    true
}

fn opt_decimal_f64<'de, D>(deserializer: D) -> std::result::Result<Option<f64>, D::Error>
where
    D: serde::Deserializer<'de>,
{
    let value: Option<Value> = Option::deserialize(deserializer)?;
    match value {
        None | Some(Value::Null) => Ok(None),
        Some(Value::Number(n)) => {
            let s = n.to_string();
            parse_strict_decimal_4_2(&s)
                .map(Some)
                .map_err(serde::de::Error::custom)
        }
        Some(Value::String(s)) => parse_strict_decimal_4_2(&s)
            .map(Some)
            .map_err(serde::de::Error::custom),
        Some(_) => Err(serde::de::Error::custom("tipo decimal inválido")),
    }
}

/// AUD-36: strict Decimal(4,2) — rejects scientific notation, '+', and >2 fractional digits.
fn parse_strict_decimal_4_2(raw: &str) -> std::result::Result<f64, &'static str> {
    let trimmed = raw.trim();
    if trimmed.is_empty()
        || !trimmed.bytes().all(|b| b.is_ascii_digit() || b == b'.')
    {
        return Err("decimal inválido");
    }
    let mut parts = trimmed.split('.');
    let int_part = parts.next().unwrap_or("");
    let frac_part = parts.next();
    if parts.next().is_some()
        || int_part.is_empty()
        || int_part.len() > 2
        || frac_part.is_some_and(|f| f.is_empty() || f.len() > 2)
    {
        return Err("decimal fuera de precisión (4,2)");
    }
    let parsed: f64 = trimmed.parse().map_err(|_| "decimal inválido")?;
    if !parsed.is_finite() {
        return Err("decimal no finito");
    }
    Ok(parsed)
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PediatricAdolescentAssessment {
    pub assessment_id: String,
    pub patient_id: String,
    pub encounter_id: Option<String>,
    pub assessed_at: String,
    #[serde(default)]
    pub captured_at_local: Option<String>,
    #[serde(default = "default_true")]
    pub is_confidential: bool,
    #[serde(default)]
    pub tanner_breast_genital: Option<i64>,
    #[serde(default)]
    pub tanner_pubic_hair: Option<i64>,
    #[serde(default)]
    pub tanner_testicular_volume_ml: Option<i64>,
    #[serde(default, deserialize_with = "opt_decimal_f64")]
    pub thelarche_age_years: Option<f64>,
    #[serde(default, deserialize_with = "opt_decimal_f64")]
    pub pubarche_age_years: Option<f64>,
    #[serde(default, deserialize_with = "opt_decimal_f64")]
    pub menarche_age_years: Option<f64>,
    #[serde(default)]
    pub last_menstrual_period_date: Option<ClinicalDate>,
    #[serde(default)]
    pub menstrual_cycle_notes: Option<String>,
    #[serde(default)]
    pub headsss_home: Option<String>,
    #[serde(default)]
    pub headsss_education: Option<String>,
    #[serde(default)]
    pub headsss_activities: Option<String>,
    #[serde(default)]
    pub headsss_drugs: Option<String>,
    #[serde(default)]
    pub headsss_sexuality: Option<String>,
    #[serde(default)]
    pub headsss_suicide_mood: Option<String>,
    #[serde(default)]
    pub headsss_safety: Option<String>,
    #[serde(default)]
    pub summary_notes: Option<String>,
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
pub struct NewPediatricAdolescentAssessment {
    pub patient_id: String,
    pub encounter_id: Option<String>,
    pub assessed_at: Option<String>,
    #[serde(default)]
    pub captured_at_local: Option<String>,
    #[serde(default = "default_true")]
    pub is_confidential: bool,
    #[serde(default)]
    pub tanner_breast_genital: Option<i64>,
    #[serde(default)]
    pub tanner_pubic_hair: Option<i64>,
    #[serde(default)]
    pub tanner_testicular_volume_ml: Option<i64>,
    #[serde(default, deserialize_with = "opt_decimal_f64")]
    pub thelarche_age_years: Option<f64>,
    #[serde(default, deserialize_with = "opt_decimal_f64")]
    pub pubarche_age_years: Option<f64>,
    #[serde(default, deserialize_with = "opt_decimal_f64")]
    pub menarche_age_years: Option<f64>,
    #[serde(default)]
    pub last_menstrual_period_date: Option<ClinicalDate>,
    #[serde(default)]
    pub menstrual_cycle_notes: Option<String>,
    #[serde(default)]
    pub headsss_home: Option<String>,
    #[serde(default)]
    pub headsss_education: Option<String>,
    #[serde(default)]
    pub headsss_activities: Option<String>,
    #[serde(default)]
    pub headsss_drugs: Option<String>,
    #[serde(default)]
    pub headsss_sexuality: Option<String>,
    #[serde(default)]
    pub headsss_suicide_mood: Option<String>,
    #[serde(default)]
    pub headsss_safety: Option<String>,
    #[serde(default)]
    pub summary_notes: Option<String>,
}

fn draft<T: Serialize>(value: &T) -> Result<Value> {
    serde_json::to_value(value).map_err(|_| ClinicalError::validation())
}

fn adolescent_not_found() -> ClinicalError {
    ClinicalError::new(
        "NOT_FOUND",
        "la evaluación de medicina del adolescente no está disponible",
    )
}

fn validate_text_len(value: Option<&str>, max_len: usize) -> Result<()> {
    validate_present_text(value)?;
    if value.is_some_and(|text| text.chars().count() > max_len) {
        return Err(ClinicalError::validation());
    }
    Ok(())
}

fn validate_age(value: Option<f64>, min: f64, max: f64) -> Result<()> {
    if let Some(v) = value
        && (!v.is_finite()
            || v < min
            || v > max
            || parse_strict_decimal_4_2(&v.to_string()).is_err())
    {
        return Err(ClinicalError::validation());
    }
    Ok(())
}

fn validate_assessment(item: &PediatricAdolescentAssessment) -> Result<()> {
    validate_instant(&item.assessed_at)?;
    if let Some(captured) = item.captured_at_local.as_deref() {
        validate_instant(captured)?;
    }
    if item.tanner_breast_genital.is_some_and(|v| !(1..=5).contains(&v))
        || item.tanner_pubic_hair.is_some_and(|v| !(1..=5).contains(&v))
        || item
            .tanner_testicular_volume_ml
            .is_some_and(|v| !(1..=30).contains(&v))
    {
        return Err(ClinicalError::validation());
    }
    // AUD-29: precocious puberty allowed down to 1.0y; menarche cannot precede thelarche.
    validate_age(item.thelarche_age_years, 1.0, 20.0)?;
    validate_age(item.pubarche_age_years, 1.0, 20.0)?;
    validate_age(item.menarche_age_years, 7.0, 20.0)?;
    if let (Some(thel), Some(men)) = (item.thelarche_age_years, item.menarche_age_years)
        && men < thel
    {
        return Err(ClinicalError::validation());
    }
    for text in [
        item.menstrual_cycle_notes.as_deref(),
        item.headsss_home.as_deref(),
        item.headsss_education.as_deref(),
        item.headsss_activities.as_deref(),
        item.headsss_drugs.as_deref(),
        item.headsss_sexuality.as_deref(),
        item.headsss_suicide_mood.as_deref(),
        item.headsss_safety.as_deref(),
        item.summary_notes.as_deref(),
    ] {
        validate_text_len(text, 2000)?;
    }
    validate_text_len(item.correction_reason.as_deref(), 500)?;
    Ok(())
}

fn assessment_payload(item: &PediatricAdolescentAssessment) -> Value {
    json!({
        "patientId": item.patient_id,
        "encounterId": item.encounter_id,
        "assessedAt": item.assessed_at,
        "capturedAtLocal": item.captured_at_local,
        "isConfidential": item.is_confidential,
        "tannerBreastGenital": item.tanner_breast_genital,
        "tannerPubicHair": item.tanner_pubic_hair,
        "tannerTesticularVolumeMl": item.tanner_testicular_volume_ml,
        "thelarcheAgeYears": item.thelarche_age_years,
        "pubarcheAgeYears": item.pubarche_age_years,
        "menarcheAgeYears": item.menarche_age_years,
        "lastMenstrualPeriodDate": item.last_menstrual_period_date,
        "menstrualCycleNotes": item.menstrual_cycle_notes,
        "headsssHome": item.headsss_home,
        "headsssEducation": item.headsss_education,
        "headsssActivities": item.headsss_activities,
        "headsssDrugs": item.headsss_drugs,
        "headsssSexuality": item.headsss_sexuality,
        "headsssSuicideMood": item.headsss_suicide_mood,
        "headsssSafety": item.headsss_safety,
        "summaryNotes": item.summary_notes,
    })
}

impl ClinicalRecords<'_> {
    pub fn pediatric_adolescent_view(&self, assessment_id: &str) -> Result<EntityView> {
        self.authorize(Section::Encounters, ClinicalLevel::Read)?;
        let view = super::application::read_entity_kind(
            self.connection,
            &self.access.context,
            "clinical_pediatric_adolescent_view",
            "pediatric_adolescent_assessment",
            assessment_id,
        )?;
        if self.access.role != AccessRole::Owner
            && view
                .visible()
                .is_some_and(|s| s["isConfidential"] == true)
        {
            return Err(adolescent_not_found());
        }
        Ok(view)
    }

    fn visible_adolescent(&self, assessment_id: &str) -> Result<PediatricAdolescentAssessment> {
        self.pediatric_adolescent_view(assessment_id)?
            .visible()
            .cloned()
            .map(|state| serde_json::from_value(state).map_err(|_| ClinicalError::validation()))
            .transpose()?
            .ok_or_else(adolescent_not_found)
    }

    pub fn list_pediatric_adolescent_assessments(
        &self,
        patient_id: &str,
        include_invalidated: bool,
    ) -> Result<Vec<EntityView>> {
        self.authorize(Section::Encounters, ClinicalLevel::Read)?;
        let view = super::adapters::outbound::stage_three_view("pediatric_adolescent_assessment")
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
            let Ok(entity_view) = self.pediatric_adolescent_view(&id) else {
                continue;
            };
            if let Some(state) = entity_view.visible() {
                let parsed: PediatricAdolescentAssessment = serde_json::from_value(state.clone())
                    .map_err(|_| ClinicalError::validation())?;
                if include_invalidated || parsed.record_status == RecordStatus::Valid {
                    results.push(entity_view);
                }
            }
        }
        Ok(results)
    }

    pub fn record_pediatric_adolescent_assessment(
        &mut self,
        input: NewPediatricAdolescentAssessment,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        self.require_adolescent_medicine_enabled()?;
        if input.is_confidential {
            self.require_owner_role()?;
        }
        let assessed_at = input
            .assessed_at
            .unwrap_or_else(|| chrono::DateTime::<chrono::Utc>::from(clock.now()).to_rfc3339());
        let id = ids.new_id().to_string();
        let now = super::domain::now_rfc3339(clock);
        let item = PediatricAdolescentAssessment {
            assessment_id: id.clone(),
            patient_id: input.patient_id,
            encounter_id: input.encounter_id,
            assessed_at,
            captured_at_local: input.captured_at_local,
            is_confidential: input.is_confidential,
            tanner_breast_genital: input.tanner_breast_genital,
            tanner_pubic_hair: input.tanner_pubic_hair,
            tanner_testicular_volume_ml: input.tanner_testicular_volume_ml,
            thelarche_age_years: input.thelarche_age_years,
            pubarche_age_years: input.pubarche_age_years,
            menarche_age_years: input.menarche_age_years,
            last_menstrual_period_date: input.last_menstrual_period_date,
            menstrual_cycle_notes: input.menstrual_cycle_notes,
            headsss_home: input.headsss_home,
            headsss_education: input.headsss_education,
            headsss_activities: input.headsss_activities,
            headsss_drugs: input.headsss_drugs,
            headsss_sexuality: input.headsss_sexuality,
            headsss_suicide_mood: input.headsss_suicide_mood,
            headsss_safety: input.headsss_safety,
            summary_notes: input.summary_notes,
            record_status: RecordStatus::Valid,
            correction_reason: None,
            created_at: Some(now.clone()),
            updated_at: Some(now),
            version: 1,
        };
        validate_assessment(&item)?;
        self.validate_adolescent_chronology(&item, clock)?;
        let depends_on = self.validate_linked_encounter(
            &item.patient_id,
            item.encounter_id.as_deref(),
            item.is_confidential,
        )?;
        self.mutate(
            Mutation {
                section: Section::Encounters,
                action: "RecordPediatricAdolescentAssessment".into(),
                entity_type: "pediatric_adolescent_assessment".into(),
                entity_id: id,
                patient_id: Some(item.patient_id.clone()),
                review: None,
                depends_on,
                base: None,
                payload: assessment_payload(&item),
                draft: draft(&item)?,
            },
            ids,
            clock,
        )
    }

    pub fn update_pediatric_adolescent_assessment(
        &mut self,
        assessment_id: &str,
        base: EditBase,
        patch: Value,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        let mut current = self.visible_adolescent(assessment_id)?;
        if current.record_status != RecordStatus::Valid {
            return Err(ClinicalError::validation());
        }
        let was_confidential = current.is_confidential;
        let before = draft(&current)?;
        let mut state = before.clone();
        let payload = apply_patch(
            &mut state,
            &patch,
            &[
                "assessedAt",
                "capturedAtLocal",
                "isConfidential",
                "tannerBreastGenital",
                "tannerPubicHair",
                "tannerTesticularVolumeMl",
                "thelarcheAgeYears",
                "pubarcheAgeYears",
                "menarcheAgeYears",
                "lastMenstrualPeriodDate",
                "menstrualCycleNotes",
                "headsssHome",
                "headsssEducation",
                "headsssActivities",
                "headsssDrugs",
                "headsssSexuality",
                "headsssSuicideMood",
                "headsssSafety",
                "summaryNotes",
                "correctionReason",
            ],
            &["assessedAt", "isConfidential"],
        )?;
        if state == before {
            return Ok(MutationOutcome::NoChanges);
        }
        current = serde_json::from_value(state).map_err(|_| ClinicalError::validation())?;
        if !was_confidential && current.is_confidential {
            self.require_confidential_owner_access()?;
        } else if was_confidential || current.is_confidential {
            self.require_owner_role()?;
        }
        // AUD-33: assistants cannot mutate even non-confidential adolescent assessments
        // when adolescent_medicine submodule is disabled.
        if self.access.role != AccessRole::Owner {
            self.require_adolescent_medicine_enabled()?;
        }
        // D58/O5: block de-escalation true -> false while linked to a confidential encounter.
        if was_confidential
            && !current.is_confidential
            && self.is_encounter_confidential(current.encounter_id.as_deref())
        {
            return Err(ClinicalError::new(
                "INVALID_STATE_TRANSITION",
                "no se puede quitar la confidencialidad mientras esté vinculada a una atención confidencial",
            ));
        }
        validate_assessment(&current)?;
        // AUD-29: LMP cannot be future or pre-birth; puberty milestones <= patient age + 0.25y.
        self.validate_adolescent_chronology(&current, clock)?;
        current.updated_at = Some(super::domain::now_rfc3339(clock));
        current.version = next_version(current.version, &Some(base.clone()))?;
        self.mutate(
            Mutation {
                section: Section::Encounters,
                action: "UpdatePediatricAdolescentAssessment".into(),
                entity_type: "pediatric_adolescent_assessment".into(),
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

    fn validate_adolescent_chronology(
        &self,
        current: &PediatricAdolescentAssessment,
        clock: &impl Clock,
    ) -> Result<()> {
        let tz = super::adapters::outbound::read_account_time_zone(
            self.connection,
            &self.access.context,
        )
        .ok()
        .flatten();
        let now_rfc3339 = chrono::DateTime::<chrono::Utc>::from(clock.now()).to_rfc3339();
        let today = crate::shared_kernel::clock::civil_date_from_rfc3339_in_tz(
            &now_rfc3339,
            tz.as_deref(),
        )
        .unwrap_or_else(|| chrono::DateTime::<chrono::Utc>::from(clock.now()).date_naive());
        let birth_date = self
            .patient_reference(&current.patient_id)
            .ok()
            .and_then(|(bd, _)| bd)
            .and_then(|s| chrono::NaiveDate::parse_from_str(&s, "%Y-%m-%d").ok());
        if let Some(lmp) = current
            .last_menstrual_period_date
            .as_ref()
            .map(|d| d.as_str())
        {
            let today_s = today.to_string();
            let prefix_len = lmp.len().min(today_s.len());
            if lmp > &today_s[..prefix_len] {
                return Err(ClinicalError::validation());
            }
            if let Some(bd) = birth_date {
                let bd_s = bd.to_string();
                let bd_prefix = lmp.len().min(bd_s.len());
                if lmp < &bd_s[..bd_prefix] {
                    return Err(ClinicalError::validation());
                }
            }
        }
        if let Some(bd) = birth_date
            && today >= bd
        {
            let max_age_y = (today - bd).num_days() as f64 / 365.25 + 0.25;
            for v in [
                current.thelarche_age_years,
                current.pubarche_age_years,
                current.menarche_age_years,
            ]
            .into_iter()
            .flatten()
            {
                if v > max_age_y {
                    return Err(ClinicalError::validation());
                }
            }
        }
        Ok(())
    }

    pub fn invalidate_pediatric_adolescent_assessment(
        &mut self,
        assessment_id: &str,
        base: EditBase,
        correction_reason: Option<String>,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        let mut current = self.visible_adolescent(assessment_id)?;
        if current.is_confidential {
            self.require_owner_role()?;
        }
        if self.access.role != AccessRole::Owner {
            self.require_adolescent_medicine_enabled()?;
        }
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
                action: "InvalidatePediatricAdolescentAssessment".into(),
                entity_type: "pediatric_adolescent_assessment".into(),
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
}
