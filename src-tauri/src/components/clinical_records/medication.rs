//! Declared medication use cases (Clinical Stage 3). Declared medication
//! stays a patient/caregiver/professional/document declaration: it never
//! becomes prescription, consumption, adherence, interaction, or alert.
use super::application::{
    ClinicalRecords, EditBase, Mutation, MutationOutcome, Section, apply_patch, next_version,
    read_entity_kind,
};
use super::domain::{ClinicalDate, ClinicalError, RecordStatus, Result, validate_present_text};
use crate::shared_kernel::{Clock, IdGenerator};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

pub use crate::components::sync::adapters::remote_models::{
    MedicationCategory as DeclaredMedicationCategory,
    MedicationReviewStatus as DeclaredMedicationReviewStatus,
    MedicationSourceType as DeclaredMedicationSource,
};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DeclaredMedication {
    pub medication_id: String,
    pub patient_id: String,
    pub medication_name: String,
    pub source_type: DeclaredMedicationSource,
    pub encounter_id: Option<String>,
    pub review_status: DeclaredMedicationReviewStatus,
    pub reviewed_at: Option<String>,
    pub reviewed_by_user_id: Option<String>,
    pub record_status: RecordStatus,
    pub correction_reason: Option<String>,
    pub dose_description: Option<String>,
    pub frequency_description: Option<String>,
    pub route_description: Option<String>,
    pub prescriber_name: Option<String>,
    #[serde(default)]
    pub medication_category: Option<DeclaredMedicationCategory>,
    pub start_date: Option<ClinicalDate>,
    pub end_date: Option<ClinicalDate>,
    pub captured_at_local: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
    pub version: i64,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NewDeclaredMedication {
    pub patient_id: String,
    pub medication_name: String,
    pub source_type: DeclaredMedicationSource,
    pub encounter_id: Option<String>,
    pub dose_description: Option<String>,
    pub frequency_description: Option<String>,
    pub route_description: Option<String>,
    pub prescriber_name: Option<String>,
    #[serde(default)]
    pub medication_category: Option<DeclaredMedicationCategory>,
    pub start_date: Option<ClinicalDate>,
    pub end_date: Option<ClinicalDate>,
    pub captured_at_local: Option<String>,
}

impl ClinicalRecords<'_> {
    pub fn create_declared_medication(
        &mut self,
        input: NewDeclaredMedication,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        validate_present_text(Some(&input.medication_name))?;
        let id = ids.new_id().to_string();
        let medication = DeclaredMedication {
            medication_id: id.clone(),
            patient_id: input.patient_id,
            medication_name: input.medication_name,
            source_type: input.source_type,
            encounter_id: input.encounter_id,
            review_status: DeclaredMedicationReviewStatus::Declared,
            reviewed_at: None,
            reviewed_by_user_id: None,
            record_status: RecordStatus::Valid,
            correction_reason: None,
            dose_description: input.dose_description,
            frequency_description: input.frequency_description,
            route_description: input.route_description,
            prescriber_name: input.prescriber_name,
            medication_category: input.medication_category,
            start_date: input.start_date,
            end_date: input.end_date,
            captured_at_local: input.captured_at_local,
            created_at: None,
            updated_at: None,
            version: 1,
        };

        let depends_on = self
            .provisional_dependency_for_section(
                Section::Encounters,
                medication.encounter_id.as_deref(),
            )?
            .into_iter()
            .collect();

        self.mutate(
            Mutation {
                section: Section::DeclaredMedications,
                action: "DeclarePatientMedication".into(),
                entity_type: "declared_medication".into(),
                entity_id: id,
                patient_id: Some(medication.patient_id.clone()),
                review: None,
                depends_on,
                base: None,
                payload: medication_payload(&medication)?,
                draft: serde_json::to_value(&medication)
                    .map_err(|_| ClinicalError::validation())?,
            },
            ids,
            clock,
        )
    }

    pub fn update_declared_medication(
        &mut self,
        id: &str,
        base: EditBase,
        patch: Value,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        let mut medication: DeclaredMedication = self.visible(Section::DeclaredMedications, id)?;
        ensure_medication_editable(medication.record_status)?;
        let mut state =
            serde_json::to_value(&medication).map_err(|_| ClinicalError::validation())?;
        let payload = apply_patch(
            &mut state,
            &patch,
            &[
                "medicationName",
                "sourceType",
                "doseDescription",
                "frequencyDescription",
                "routeDescription",
                "prescriberName",
                "medicationCategory",
                "startDate",
                "endDate",
                "capturedAtLocal",
                "correctionReason",
            ],
            &["medicationName", "sourceType"],
        )?;

        if state == serde_json::to_value(&medication).map_err(|_| ClinicalError::validation())? {
            return Ok(MutationOutcome::NoChanges);
        }

        medication = serde_json::from_value(state).map_err(|_| ClinicalError::validation())?;
        validate_present_text(Some(&medication.medication_name))?;
        medication.version = next_version(medication.version, &Some(base.clone()))?;

        self.mutate(
            Mutation {
                section: Section::DeclaredMedications,
                action: "UpdatePatientDeclaredMedication".into(),
                entity_type: "declared_medication".into(),
                entity_id: id.into(),
                patient_id: Some(medication.patient_id.clone()),
                review: None,
                depends_on: vec![],
                base: Some(base),
                payload,
                draft: serde_json::to_value(&medication)
                    .map_err(|_| ClinicalError::validation())?,
            },
            ids,
            clock,
        )
    }

    /// Review is its own action with an empty contract payload; it preserves
    /// the declared source and records the local reviewer context.
    pub fn review_declared_medication(
        &mut self,
        id: &str,
        base: EditBase,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        let mut medication: DeclaredMedication = self.visible(Section::DeclaredMedications, id)?;
        ensure_medication_editable(medication.record_status)?;

        if medication.review_status == DeclaredMedicationReviewStatus::Reviewed {
            return Ok(MutationOutcome::NoChanges);
        }

        medication.review_status = DeclaredMedicationReviewStatus::Reviewed;
        medication.reviewed_by_user_id = Some(self.access.context.user_id.as_str().into());
        medication.version = next_version(medication.version, &Some(base.clone()))?;

        self.mutate(
            Mutation {
                section: Section::DeclaredMedications,
                action: "ReviewPatientDeclaredMedication".into(),
                entity_type: "declared_medication".into(),
                entity_id: id.into(),
                patient_id: Some(medication.patient_id.clone()),
                review: None,
                depends_on: vec![],
                base: Some(base),
                payload: json!({}),
                draft: serde_json::to_value(&medication)
                    .map_err(|_| ClinicalError::validation())?,
            },
            ids,
            clock,
        )
    }

    pub fn invalidate_declared_medication(
        &mut self,
        id: &str,
        base: EditBase,
        reason: Option<String>,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        let mut medication: DeclaredMedication = self.visible(Section::DeclaredMedications, id)?;
        ensure_medication_editable(medication.record_status)?;
        validate_present_text(reason.as_deref())?;
        medication.record_status = RecordStatus::EnteredInError;
        medication.correction_reason = reason.clone();
        medication.version = next_version(medication.version, &Some(base.clone()))?;

        self.mutate(
            Mutation {
                section: Section::DeclaredMedications,
                action: "InvalidatePatientDeclaredMedication".into(),
                entity_type: "declared_medication".into(),
                entity_id: id.into(),
                patient_id: Some(medication.patient_id.clone()),
                review: None,
                depends_on: vec![],
                base: Some(base),
                payload: json!({"correctionReason":reason}),
                draft: serde_json::to_value(&medication)
                    .map_err(|_| ClinicalError::validation())?,
            },
            ids,
            clock,
        )
    }

    /// Local medication list with optional contract filters; every returned
    /// view is authorized local current state, never an inferred effect.
    pub fn list_declared_medications(
        &self,
        patient_id: &str,
        record_status: Option<RecordStatus>,
        review_status: Option<DeclaredMedicationReviewStatus>,
        source_type: Option<DeclaredMedicationSource>,
    ) -> Result<Vec<super::application::EntityView>> {
        self.authorize(
            Section::DeclaredMedications,
            crate::components::identity::domain::ClinicalLevel::Read,
        )?;

        let views = self.list(Section::DeclaredMedications, patient_id)?;

        Ok(views
            .into_iter()
            .filter(|view| {
                let state = view.visible();
                record_status.is_none_or(|expected| {
                    state.is_some_and(|state| {
                        state["recordStatus"]
                            == serde_json::to_value(expected).unwrap_or(Value::Null)
                    })
                }) && review_status.is_none_or(|expected| {
                    state.is_some_and(|state| {
                        state["reviewStatus"]
                            == serde_json::to_value(expected).unwrap_or(Value::Null)
                    })
                }) && source_type.is_none_or(|expected| {
                    state.is_some_and(|state| {
                        state["sourceType"] == serde_json::to_value(expected).unwrap_or(Value::Null)
                    })
                })
            })
            .collect())
    }

    /// Detail read used by the IPC layer; the entity view keeps the
    /// accepted/provisional distinction.
    pub fn declared_medication(&self, id: &str) -> Result<super::application::EntityView> {
        self.authorize(
            Section::DeclaredMedications,
            crate::components::identity::domain::ClinicalLevel::Read,
        )?;
        read_entity_kind(
            self.connection,
            &self.access.context,
            "clinical_declared_medication_view",
            "declared_medication",
            id,
        )
    }
}

fn medication_payload(medication: &DeclaredMedication) -> Result<Value> {
    Ok(json!({
        "patientId": medication.patient_id,
        "medicationName": medication.medication_name,
        "sourceType": medication.source_type,
        "encounterId": medication.encounter_id,
        "doseDescription": medication.dose_description,
        "frequencyDescription": medication.frequency_description,
        "routeDescription": medication.route_description,
        "prescriberName": medication.prescriber_name,
        "medicationCategory": medication.medication_category,
        "startDate": medication.start_date,
        "endDate": medication.end_date,
        "capturedAtLocal": medication.captured_at_local,
    }))
}

fn ensure_medication_editable(status: RecordStatus) -> Result<()> {
    if status == RecordStatus::EnteredInError {
        return Err(ClinicalError::new(
            "INVALID_STATE_TRANSITION",
            "la medicación declarada ya está anulada",
        ));
    }

    Ok(())
}
