//! Typed pediatric dental preventive protocols (Fase 4, 4B / D42).
//! Persisted strictly in specialty views/outbox under `specialty_templates`
//! without free-form JSON or billing/pricing fields.

use super::application::{
    ClinicalRecords, EditBase, EntityView, Mutation, MutationOutcome, Section, apply_patch,
    next_version,
};
use super::dentistry::valid_tooth_fdi;
use super::domain::{
    ClinicalDate, ClinicalError, RecordStatus, Result, validate_instant, validate_present_text,
};
use crate::components::identity::domain::ClinicalLevel;
use crate::shared_kernel::{Clock, IdGenerator};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::HashSet;

pub use crate::components::sync::adapters::remote_models::{
    AgeGuidanceBand, CariesRiskLevel, EruptionStage,
};

pub fn valid_primary_tooth_fdi(tooth_fdi: i64) -> bool {
    let quadrant = tooth_fdi / 10;
    let tooth = tooth_fdi % 10;
    (5..=8).contains(&quadrant) && (1..=5).contains(&tooth)
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PediatricDentalPreventiveRecord {
    pub record_id: String,
    pub patient_id: String,
    pub encounter_id: Option<String>,
    pub recorded_at: String,
    pub captured_at_local: Option<String>,
    pub caries_risk_level: CariesRiskLevel,
    pub fluoride_varnish_applied: bool,
    pub fluoride_varnish_product: Option<String>,
    pub fluoride_next_due_date: Option<ClinicalDate>,
    pub sealant_teeth_fdi: Vec<i64>,
    pub eruption_stage: EruptionStage,
    pub erupting_teeth_fdi: Vec<i64>,
    pub exfoliating_teeth_fdi: Vec<i64>,
    pub hygiene_guidance_given: bool,
    pub diet_counseling_given: bool,
    pub age_guidance_band: Option<AgeGuidanceBand>,
    pub notes: Option<String>,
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
pub struct NewPediatricDentalPreventiveRecord {
    pub patient_id: String,
    pub encounter_id: Option<String>,
    pub recorded_at: String,
    pub captured_at_local: Option<String>,
    pub caries_risk_level: CariesRiskLevel,
    #[serde(default)]
    pub fluoride_varnish_applied: bool,
    pub fluoride_varnish_product: Option<String>,
    pub fluoride_next_due_date: Option<ClinicalDate>,
    #[serde(default)]
    pub sealant_teeth_fdi: Vec<i64>,
    pub eruption_stage: EruptionStage,
    #[serde(default)]
    pub erupting_teeth_fdi: Vec<i64>,
    #[serde(default)]
    pub exfoliating_teeth_fdi: Vec<i64>,
    #[serde(default)]
    pub hygiene_guidance_given: bool,
    #[serde(default)]
    pub diet_counseling_given: bool,
    pub age_guidance_band: Option<AgeGuidanceBand>,
    pub notes: Option<String>,
}

fn validate_unique_fdi(teeth: &[i64], primary_only: bool) -> Result<()> {
    let mut seen = HashSet::new();
    for &tooth in teeth {
        let valid = if primary_only {
            valid_primary_tooth_fdi(tooth)
        } else {
            valid_tooth_fdi(tooth)
        };
        if !valid || !seen.insert(tooth) {
            return Err(ClinicalError::validation());
        }
    }
    Ok(())
}

fn validate_preventive_record(
    record: &PediatricDentalPreventiveRecord,
    now: chrono::DateTime<chrono::Utc>,
) -> Result<()> {
    validate_instant(&record.recorded_at)?;
    let recorded_dt = chrono::DateTime::parse_from_rfc3339(&record.recorded_at)
        .map_err(|_| ClinicalError::validation())?
        .with_timezone(&chrono::Utc);
    if recorded_dt > now {
        return Err(ClinicalError::validation());
    }
    if let Some(captured) = &record.captured_at_local {
        validate_instant(captured)?;
    }
    validate_unique_fdi(&record.sealant_teeth_fdi, false)?;
    validate_unique_fdi(&record.erupting_teeth_fdi, false)?;
    validate_unique_fdi(&record.exfoliating_teeth_fdi, true)?;
    if let Some(product) = &record.fluoride_varnish_product
        && (!record.fluoride_varnish_applied || product.trim().is_empty())
    {
        return Err(ClinicalError::validation());
    }
    validate_present_text(record.notes.as_deref())?;
    validate_present_text(record.correction_reason.as_deref())?;
    Ok(())
}

fn draft(record: &PediatricDentalPreventiveRecord) -> Result<Value> {
    serde_json::to_value(record).map_err(|_| ClinicalError::validation())
}

fn not_found() -> ClinicalError {
    ClinicalError::new(
        "NOT_FOUND",
        "el protocolo preventivo odontopediátrico no está disponible",
    )
}

impl ClinicalRecords<'_> {
    pub fn pediatric_dental_preventive_view(&self, record_id: &str) -> Result<EntityView> {
        self.authorize(Section::SpecialtyTemplates, ClinicalLevel::Read)?;
        super::application::read_entity_kind(
            self.connection,
            &self.access.context,
            "clinical_pediatric_dental_preventive_view",
            "pediatric_dental_preventive_record",
            record_id,
        )
    }

    fn visible_preventive_record(
        &self,
        record_id: &str,
    ) -> Result<PediatricDentalPreventiveRecord> {
        let view = self.pediatric_dental_preventive_view(record_id)?;
        let raw = view.visible().cloned().ok_or_else(not_found)?;
        serde_json::from_value(raw).map_err(|_| ClinicalError::validation())
    }

    pub fn list_pediatric_dental_preventive(
        &self,
        patient_id: &str,
        caries_risk_level: Option<CariesRiskLevel>,
        eruption_stage: Option<EruptionStage>,
        record_status: Option<RecordStatus>,
    ) -> Result<Vec<EntityView>> {
        self.authorize(Section::SpecialtyTemplates, ClinicalLevel::Read)?;
        let ids = super::adapters::outbound::list_stage_three_ids(
            self.connection,
            &self.access.context,
            super::adapters::outbound::stage_three_view("pediatric_dental_preventive_record")
                .ok_or_else(ClinicalError::validation)?,
            Some(patient_id),
            None,
        )?;
        let mut out = Vec::new();
        for id in ids {
            let view = self.pediatric_dental_preventive_view(&id)?;
            if let Some(visible) = view.visible() {
                if let Some(expected_risk) = caries_risk_level {
                    let risk: CariesRiskLevel = serde_json::from_value(
                        visible
                            .get("cariesRiskLevel")
                            .cloned()
                            .unwrap_or(Value::Null),
                    )
                    .map_err(|_| ClinicalError::validation())?;
                    if risk != expected_risk {
                        continue;
                    }
                }
                if let Some(expected_stage) = eruption_stage {
                    let stage: EruptionStage = serde_json::from_value(
                        visible.get("eruptionStage").cloned().unwrap_or(Value::Null),
                    )
                    .map_err(|_| ClinicalError::validation())?;
                    if stage != expected_stage {
                        continue;
                    }
                }
                if let Some(expected_status) = record_status {
                    let status: RecordStatus = serde_json::from_value(
                        visible.get("recordStatus").cloned().unwrap_or(Value::Null),
                    )
                    .map_err(|_| ClinicalError::validation())?;
                    if status != expected_status {
                        continue;
                    }
                }
            }
            out.push(view);
        }
        Ok(out)
    }

    pub fn record_pediatric_dental_preventive(
        &mut self,
        input: NewPediatricDentalPreventiveRecord,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        self.require_pediatric_dentistry_enabled()?;
        let id = ids.new_id().to_string();
        let record = PediatricDentalPreventiveRecord {
            record_id: id.clone(),
            patient_id: input.patient_id,
            encounter_id: input.encounter_id,
            recorded_at: input.recorded_at,
            captured_at_local: input.captured_at_local,
            caries_risk_level: input.caries_risk_level,
            fluoride_varnish_applied: input.fluoride_varnish_applied,
            fluoride_varnish_product: input.fluoride_varnish_product,
            fluoride_next_due_date: input.fluoride_next_due_date,
            sealant_teeth_fdi: input.sealant_teeth_fdi,
            eruption_stage: input.eruption_stage,
            erupting_teeth_fdi: input.erupting_teeth_fdi,
            exfoliating_teeth_fdi: input.exfoliating_teeth_fdi,
            hygiene_guidance_given: input.hygiene_guidance_given,
            diet_counseling_given: input.diet_counseling_given,
            age_guidance_band: input.age_guidance_band,
            notes: input.notes,
            record_status: RecordStatus::Valid,
            correction_reason: None,
            created_at: None,
            updated_at: None,
            version: 1,
        };
        validate_preventive_record(&record, chrono::DateTime::<chrono::Utc>::from(clock.now()))?;
        let depends_on = self.validate_linked_encounter(
            &record.patient_id,
            record.encounter_id.as_deref(),
            false,
        )?;
        let payload = json!({
            "patientId": record.patient_id,
            "encounterId": record.encounter_id,
            "recordedAt": record.recorded_at,
            "capturedAtLocal": record.captured_at_local,
            "cariesRiskLevel": record.caries_risk_level,
            "fluorideVarnishApplied": record.fluoride_varnish_applied,
            "fluorideVarnishProduct": record.fluoride_varnish_product,
            "fluorideNextDueDate": record.fluoride_next_due_date,
            "sealantTeethFdi": record.sealant_teeth_fdi,
            "eruptionStage": record.eruption_stage,
            "eruptingTeethFdi": record.erupting_teeth_fdi,
            "exfoliatingTeethFdi": record.exfoliating_teeth_fdi,
            "hygieneGuidanceGiven": record.hygiene_guidance_given,
            "dietCounselingGiven": record.diet_counseling_given,
            "ageGuidanceBand": record.age_guidance_band,
            "notes": record.notes,
        });
        self.mutate(
            Mutation {
                section: Section::SpecialtyTemplates,
                action: "RecordPediatricDentalPreventive".into(),
                entity_type: "pediatric_dental_preventive_record".into(),
                entity_id: id,
                patient_id: Some(record.patient_id.clone()),
                review: None,
                depends_on,
                base: None,
                payload,
                draft: draft(&record)?,
            },
            ids,
            clock,
        )
    }

    pub fn update_pediatric_dental_preventive(
        &mut self,
        record_id: &str,
        base: EditBase,
        patch: Value,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        self.require_pediatric_dentistry_enabled()?;
        let mut record = self.visible_preventive_record(record_id)?;
        if record.record_status == RecordStatus::EnteredInError {
            return Err(ClinicalError::new(
                "INVALID_STATE_TRANSITION",
                "el protocolo preventivo ya está anulado",
            ));
        }
        let before = draft(&record)?;
        let mut state = before.clone();
        let mut payload = apply_patch(
            &mut state,
            &patch,
            &[
                "recordedAt",
                "capturedAtLocal",
                "cariesRiskLevel",
                "fluorideVarnishApplied",
                "fluorideVarnishProduct",
                "fluorideNextDueDate",
                "sealantTeethFdi",
                "eruptionStage",
                "eruptingTeethFdi",
                "exfoliatingTeethFdi",
                "hygieneGuidanceGiven",
                "dietCounselingGiven",
                "ageGuidanceBand",
                "notes",
                "correctionReason",
            ],
            &[
                "recordedAt",
                "cariesRiskLevel",
                "fluorideVarnishApplied",
                "sealantTeethFdi",
                "eruptionStage",
                "eruptingTeethFdi",
                "exfoliatingTeethFdi",
                "hygieneGuidanceGiven",
                "dietCounselingGiven",
            ],
        )?;
        if patch
            .as_object()
            .is_some_and(|p| p.contains_key("fluorideVarnishApplied"))
            && let Some(obj) = state.as_object_mut()
            && obj.get("fluorideVarnishApplied").and_then(Value::as_bool) == Some(false)
            && !patch
                .as_object()
                .is_some_and(|p| p.contains_key("fluorideVarnishProduct"))
        {
            obj.insert("fluorideVarnishProduct".to_owned(), Value::Null);
            if let Some(p_obj) = payload.as_object_mut() {
                p_obj.insert("fluorideVarnishProduct".to_owned(), Value::Null);
            }
        }
        if state == before {
            return Ok(MutationOutcome::NoChanges);
        }
        record = serde_json::from_value(state).map_err(|_| ClinicalError::validation())?;
        validate_preventive_record(&record, chrono::DateTime::<chrono::Utc>::from(clock.now()))?;
        record.version = next_version(record.version, &Some(base.clone()))?;
        self.mutate(
            Mutation {
                section: Section::SpecialtyTemplates,
                action: "UpdatePediatricDentalPreventive".into(),
                entity_type: "pediatric_dental_preventive_record".into(),
                entity_id: record_id.into(),
                patient_id: Some(record.patient_id.clone()),
                review: None,
                depends_on: vec![],
                base: Some(base),
                payload,
                draft: draft(&record)?,
            },
            ids,
            clock,
        )
    }

    pub fn invalidate_pediatric_dental_preventive(
        &mut self,
        record_id: &str,
        base: EditBase,
        reason: Option<String>,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        self.require_pediatric_dentistry_enabled()?;
        let mut record = self.visible_preventive_record(record_id)?;
        if record.record_status == RecordStatus::EnteredInError {
            return Err(ClinicalError::new(
                "INVALID_STATE_TRANSITION",
                "el protocolo preventivo ya está anulado",
            ));
        }
        validate_present_text(reason.as_deref())?;
        record.record_status = RecordStatus::EnteredInError;
        record.correction_reason = reason.clone();
        record.version = next_version(record.version, &Some(base.clone()))?;
        self.mutate(
            Mutation {
                section: Section::SpecialtyTemplates,
                action: "InvalidatePediatricDentalPreventive".into(),
                entity_type: "pediatric_dental_preventive_record".into(),
                entity_id: record_id.into(),
                patient_id: Some(record.patient_id.clone()),
                review: None,
                depends_on: vec![],
                base: Some(base),
                payload: json!({ "correctionReason": reason }),
                draft: draft(&record)?,
            },
            ids,
            clock,
        )
    }
}
