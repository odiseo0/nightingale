use super::super::domain::*;
use crate::components::sync::adapters::remote_models as remote;
use crate::components::sync::remote::{EntityType, RemoteChange, RemoteProjector};
use crate::shared_kernel::{NightingaleError, Result, id::OperationContext};
use rusqlite::Transaction;
use serde_json::Value;

pub struct ClinicalProjector;

type CanonicalProjection = (String, String, Option<String>, Value, i64);

fn invalid() -> NightingaleError {
    NightingaleError::validation("estado clínico remoto inválido")
}

fn id(value: &remote::ProjectionId) -> String {
    value.clone().into()
}

fn convert<T: serde::de::DeserializeOwned>(value: impl serde::Serialize) -> Result<T> {
    serde_json::from_value(serde_json::to_value(value).map_err(|_| invalid())?)
        .map_err(|_| invalid())
}

fn date(value: Option<String>) -> Result<Option<ClinicalDate>> {
    value
        .map(ClinicalDate::parse)
        .transpose()
        .map_err(|_| invalid())
}

fn age(value: Option<i64>) -> Result<Option<u32>> {
    value
        .map(|value| u32::try_from(value).map_err(|_| invalid()))
        .transpose()
}

fn record_status(value: remote::RecordStatus) -> Result<RecordStatus> {
    convert(value)
}

fn canonical(state: &remote::RemoteState) -> Result<Option<CanonicalProjection>> {
    match state {
        remote::RemoteState::PatientClinicalProfile(value) => {
            let state = ClinicalProfile {
                patient_id: id(&value.patient_id),
                sex_at_birth: convert(value.sex_at_birth)?,
                source_type: convert(value.source_type)?,
                birth_date: value.birth_date.clone(),
                version: value.version,
                patient_version: value.patient_version,
                age_as_of: value.age_as_of.clone(),
                age_years: age(value.age_years)?,
            };
            Ok(Some((
                id(&value.patient_id),
                state.patient_id.clone(),
                None,
                json(&state)?,
                value.version,
            )))
        }
        remote::RemoteState::PatientCondition(value) => {
            let state = Condition {
                condition_id: id(&value.condition_id),
                patient_id: id(&value.patient_id),
                name: value.name.clone(),
                clinical_status: convert(
                    value
                        .clinical_status
                        .unwrap_or(remote::ConditionClinicalStatus::Active),
                )?,
                verification_status: convert(
                    value
                        .verification_status
                        .unwrap_or(remote::ConditionVerificationStatus::Unconfirmed),
                )?,
                source_type: convert(
                    value
                        .source_type
                        .unwrap_or(remote::ClinicalSourceType::Unknown),
                )?,
                onset_date: date(value.onset_date.clone())?,
                abatement_date: date(value.abatement_date.clone())?,
                correction_reason: value.correction_reason.clone(),
                version: value.version,
            };
            Ok(Some((
                state.condition_id.clone(),
                state.patient_id.clone(),
                None,
                json(&state)?,
                value.version,
            )))
        }
        remote::RemoteState::PatientClinicalSectionReview(value) => {
            let state = SectionReview {
                patient_id: id(&value.patient_id),
                section: convert(value.section)?,
                information_status: convert(value.information_status)?,
                source_type: convert(value.source_type)?,
                reviewed_by_user_id: value.reviewed_by_user_id.as_ref().map(id),
                reviewed_at: value.reviewed_at.clone(),
                active_count: u64::try_from(value.active_count).map_err(|_| invalid())?,
                version: value.version,
            };
            Ok(Some((
                state.patient_id.clone(),
                state.patient_id.clone(),
                Some(
                    match state.section {
                        ReviewSection::Conditions => "conditions",
                        ReviewSection::Allergies => "allergies",
                    }
                    .into(),
                ),
                json(&state)?,
                value.version,
            )))
        }
        remote::RemoteState::PatientAllergyIntolerance(value) => {
            let state = Allergy {
                allergy_id: id(&value.allergy_id),
                patient_id: id(&value.patient_id),
                substance: value.substance.clone(),
                kind: convert(value.kind.unwrap_or(remote::AllergyType::Unknown))?,
                reaction_description: value.reaction_description.clone(),
                clinical_status: convert(
                    value
                        .clinical_status
                        .unwrap_or(remote::AllergyClinicalStatus::Active),
                )?,
                verification_status: convert(
                    value
                        .verification_status
                        .unwrap_or(remote::AllergyVerificationStatus::Unconfirmed),
                )?,
                source_type: convert(
                    value
                        .source_type
                        .unwrap_or(remote::ClinicalSourceType::Unknown),
                )?,
                onset_date: date(value.onset_date.clone())?,
                last_occurrence_date: date(value.last_occurrence_date.clone())?,
                correction_reason: value.correction_reason.clone(),
                version: value.version,
            };
            Ok(Some((
                state.allergy_id.clone(),
                state.patient_id.clone(),
                None,
                json(&state)?,
                value.version,
            )))
        }
        remote::RemoteState::ClinicalEncounter(value) => {
            let state = Encounter {
                encounter_id: id(&value.encounter_id),
                patient_id: id(&value.patient_id),
                appointment_id: value.appointment_id.as_ref().map(id),
                attending_professional_id: id(&value.attending_professional_id),
                assistant_user_id: value.assistant_user_id.as_ref().map(id),
                occurred_at: value.occurred_at.clone(),
                ended_at: value.ended_at.clone(),
                captured_at_local: value.captured_at_local.clone(),
                reason: value.reason.clone(),
                reason_source_type: convert(
                    value
                        .reason_source_type
                        .unwrap_or(remote::ClinicalSourceType::Unknown),
                )?,
                history_present_illness: value.history_present_illness.clone(),
                findings: value.findings.clone(),
                assessment: value.assessment.clone(),
                indications: value.indications.clone(),
                record_status: record_status(value.record_status)?,
                correction_reason: value.correction_reason.clone(),
                version: value.version,
            };
            Ok(Some((
                state.encounter_id.clone(),
                state.patient_id.clone(),
                None,
                json(&state)?,
                value.version,
            )))
        }
        remote::RemoteState::PatientNote(value) => {
            let state = Note {
                note_id: id(&value.note_id),
                patient_id: id(&value.patient_id),
                encounter_id: value.encounter_id.as_ref().map(id),
                body: value.body.clone(),
                captured_at_local: value.captured_at_local.clone(),
                record_status: record_status(value.record_status)?,
                correction_reason: value.correction_reason.clone(),
                version: value.version,
            };
            Ok(Some((
                state.note_id.clone(),
                state.patient_id.clone(),
                None,
                json(&state)?,
                value.version,
            )))
        }
        remote::RemoteState::PatientMeasurement(value) => {
            let state = Measurement {
                measurement_id: id(&value.measurement_id),
                patient_id: id(&value.patient_id),
                encounter_id: value.encounter_id.as_ref().map(id),
                kind: convert(value.kind)?,
                measured_at: value.measured_at.clone(),
                captured_at_local: value.captured_at_local.clone(),
                method: value.method.clone(),
                body_site: value.body_site.clone(),
                value: value.value,
                systolic_value: value.systolic_value,
                diastolic_value: value.diastolic_value,
                unit: value.unit.clone(),
                record_status: record_status(value.record_status)?,
                correction_reason: value.correction_reason.clone(),
                age_years: age(value.age_years)?,
                age_as_of: value.age_as_of.clone(),
                patient_version: value.patient_version,
                version: value.version,
            };
            Ok(Some((
                state.measurement_id.clone(),
                state.patient_id.clone(),
                None,
                json(&state)?,
                value.version,
            )))
        }
        remote::RemoteState::PatientImmunization(value) => {
            let state = Immunization {
                immunization_id: id(&value.immunization_id),
                patient_id: id(&value.patient_id),
                vaccine_name: value.vaccine_name.clone(),
                occurrence_date: ClinicalDate::parse(value.occurrence_date.clone())
                    .map_err(|_| invalid())?,
                encounter_id: value.encounter_id.as_ref().map(id),
                record_kind: convert(value.record_kind.unwrap_or(remote::RecordKind::Unknown))?,
                source_type: convert(
                    value
                        .source_type
                        .unwrap_or(remote::ClinicalSourceType::Unknown),
                )?,
                product_name: value.product_name.clone(),
                dose_description: value.dose_description.clone(),
                lot_number: value.lot_number.clone(),
                route: value.route.clone(),
                body_site: value.body_site.clone(),
                location_text: value.location_text.clone(),
                administrator_name: value.administrator_name.clone(),
                captured_at_local: value.captured_at_local.clone(),
                record_status: record_status(value.record_status)?,
                correction_reason: value.correction_reason.clone(),
                version: value.version,
            };
            Ok(Some((
                state.immunization_id.clone(),
                state.patient_id.clone(),
                None,
                json(&state)?,
                value.version,
            )))
        }
        remote::RemoteState::PatientAntecedent(value) => {
            let state = Antecedent {
                antecedent_id: id(&value.antecedent_id),
                patient_id: id(&value.patient_id),
                category: convert(value.category)?,
                content: value.content.clone(),
                encounter_id: value.encounter_id.as_ref().map(id),
                related_person_description: value.related_person_description.clone(),
                occurrence_date: date(value.occurrence_date.clone())?,
                source_type: convert(
                    value
                        .source_type
                        .unwrap_or(remote::ClinicalSourceType::Unknown),
                )?,
                captured_at_local: value.captured_at_local.clone(),
                record_status: record_status(value.record_status)?,
                correction_reason: value.correction_reason.clone(),
                version: value.version,
            };
            Ok(Some((
                state.antecedent_id.clone(),
                state.patient_id.clone(),
                None,
                json(&state)?,
                value.version,
            )))
        }
        _ => Ok(None),
    }
}

fn json<T: serde::Serialize>(value: &T) -> Result<Value> {
    serde_json::to_value(value).map_err(|_| invalid())
}

fn table(entity_type: EntityType) -> Option<&'static str> {
    match entity_type {
        EntityType::PatientClinicalProfile => Some("clinical_profile_view"),
        EntityType::PatientCondition => Some("clinical_condition_view"),
        EntityType::PatientClinicalSectionReview => Some("clinical_section_review_view"),
        EntityType::PatientAllergyIntolerance => Some("clinical_allergy_view"),
        EntityType::ClinicalEncounter => Some("clinical_encounter_view"),
        EntityType::PatientNote => Some("clinical_note_view"),
        EntityType::PatientMeasurement => Some("clinical_measurement_view"),
        EntityType::PatientImmunization => Some("clinical_immunization_view"),
        EntityType::PatientAntecedent => Some("clinical_antecedent_view"),
        _ => None,
    }
}

impl RemoteProjector for ClinicalProjector {
    fn reset(&self, tx: &Transaction, scope: &OperationContext) -> Result<()> {
        for table in [
            "clinical_profile_view",
            "clinical_condition_view",
            "clinical_section_review_view",
            "clinical_allergy_view",
            "clinical_encounter_view",
            "clinical_note_view",
            "clinical_measurement_view",
            "clinical_immunization_view",
            "clinical_antecedent_view",
        ] {
            tx.execute(
                &format!("DELETE FROM {table} WHERE account_id=?1 AND user_id=?2 AND device_id=?3"),
                rusqlite::params![
                    scope.account_id.as_str(),
                    scope.user_id.as_str(),
                    scope.device_id.as_str()
                ],
            )
            .map_err(|_| invalid())?;
        }

        Ok(())
    }

    fn project(
        &self,
        tx: &Transaction,
        scope: &OperationContext,
        change: &RemoteChange,
    ) -> Result<()> {
        match change {
            RemoteChange::Upsert { item, state } => {
                if let Some((entity_id, patient_id, section, state, version)) = canonical(state)? {
                    let entity_type: EntityType =
                        serde_json::from_value(Value::String(item.entity_type.clone()))
                            .map_err(|_| invalid())?;
                    let table = table(entity_type).ok_or_else(invalid)?;

                    super::outbound::upsert_accepted(
                        tx,
                        scope,
                        table,
                        &entity_id,
                        &patient_id,
                        section.as_deref(),
                        &state,
                        version,
                    )
                    .map_err(|_| invalid())?;
                }
            }
            RemoteChange::Remove { entity_type, key } => {
                if let Some(table) = table(*entity_type) {
                    if *entity_type == EntityType::PatientClinicalSectionReview {
                        let patient = key["patientId"].as_str().ok_or_else(invalid)?;
                        let section = key["section"].as_str().ok_or_else(invalid)?;
                        tx.execute("DELETE FROM clinical_section_review_view WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND patient_id=?4 AND section=?5",rusqlite::params![scope.account_id.as_str(),scope.user_id.as_str(),scope.device_id.as_str(),patient,section]).map_err(|_|invalid())?;
                    } else {
                        let id = key.as_str().ok_or_else(invalid)?;
                        tx.execute(&format!("DELETE FROM {table} WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND entity_id=?4"),rusqlite::params![scope.account_id.as_str(),scope.user_id.as_str(),scope.device_id.as_str(),id]).map_err(|_|invalid())?;
                    }
                }
            }
        }

        Ok(())
    }
}
