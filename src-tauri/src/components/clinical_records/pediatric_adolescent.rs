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
        Some(Value::Number(n)) => n
            .as_f64()
            .ok_or_else(|| serde::de::Error::custom("número inválido"))
            .map(Some),
        Some(Value::String(s)) => s
            .trim()
            .parse::<f64>()
            .map(Some)
            .map_err(|_| serde::de::Error::custom("decimal inválido")),
        Some(_) => Err(serde::de::Error::custom("tipo decimal inválido")),
    }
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
        && (!v.is_finite() || v < min || v > max)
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
    validate_age(item.thelarche_age_years, 4.0, 20.0)?;
    validate_age(item.pubarche_age_years, 4.0, 20.0)?;
    validate_age(item.menarche_age_years, 7.0, 20.0)?;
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
            version: 1,
        };
        validate_assessment(&item)?;
        let depends_on: Vec<_> = self
            .provisional_dependency_for_section(Section::Encounters, item.encounter_id.as_deref())?
            .into_iter()
            .collect();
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
        validate_assessment(&current)?;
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
        if current.record_status != RecordStatus::Valid {
            return Err(ClinicalError::validation());
        }
        validate_text_len(correction_reason.as_deref(), 500)?;
        current.record_status = RecordStatus::EnteredInError;
        current.correction_reason = correction_reason.clone();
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
