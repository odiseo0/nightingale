//! Adendas inmutables de consulta (`clinical_encounter_addendum`).
//! Solo se admiten sobre atenciones válidas y cerradas (`D62`), heredan la
//! confidencialidad LOPNNA de la atención padre y encadenan `depends_on` cuando
//! la atención o su cierre siguen siendo provisionales offline.
use super::application::{ClinicalRecords, EntityView, Mutation, MutationOutcome, Section};
use super::domain::{
    ClinicalError, Encounter, RecordStatus, Result, validate_instant, validate_present_text,
};
use super::encounter_diagnosis::validate_canonical_uuid_v7;
use crate::components::identity::domain::{AccessRole, ClinicalLevel};
use crate::shared_kernel::{Clock, IdGenerator};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

fn default_version() -> i64 {
    1
}

fn not_found() -> ClinicalError {
    ClinicalError::new("NOT_FOUND", "la adenda clínica no está disponible")
}

pub(crate) fn cmp_rfc3339_then_id(ta: &str, ida: &str, tb: &str, idb: &str) -> std::cmp::Ordering {
    let da = chrono::DateTime::parse_from_rfc3339(ta).ok();
    let db = chrono::DateTime::parse_from_rfc3339(tb).ok();
    let ord = match (da, db) {
        (Some(la), Some(lb)) => la.cmp(&lb),
        _ => ta.cmp(tb),
    };
    ord.then_with(|| ida.cmp(idb))
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct EncounterAddendum {
    pub addendum_id: String,
    pub patient_id: String,
    pub encounter_id: String,
    pub body: String,
    pub author_user_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub captured_at_local: Option<String>,
    #[serde(default)]
    pub is_adolescent_confidential: bool,
    pub created_at: String,
    #[serde(default = "default_version")]
    pub version: i64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NewEncounterAddendum {
    pub patient_id: String,
    pub encounter_id: String,
    pub body: String,
    #[serde(default)]
    pub captured_at_local: Option<String>,
}

fn draft<T: Serialize>(value: &T) -> Result<Value> {
    serde_json::to_value(value).map_err(|_| ClinicalError::validation())
}

impl ClinicalRecords<'_> {
    fn parent_encounter_hidden_or_invalidated(&self, encounter_id: &str) -> bool {
        let Ok(view) = self.read(Section::Encounters, encounter_id) else {
            return true;
        };
        let Some(state) = view.visible() else {
            return true;
        };
        if self.access.role != AccessRole::Owner
            && state
                .get("isAdolescentConfidential")
                .and_then(Value::as_bool)
                == Some(true)
        {
            return true;
        }
        state.get("recordStatus").and_then(Value::as_str) != Some("valid")
    }

    pub fn encounter_addendum_view(&self, addendum_id: &str) -> Result<EntityView> {
        self.authorize(Section::Encounters, ClinicalLevel::Read)?;
        validate_canonical_uuid_v7(addendum_id, "la adenda")?;
        let view = super::application::read_entity_kind(
            self.connection,
            &self.access.context,
            "clinical_encounter_addendum_view",
            "clinical_encounter_addendum",
            addendum_id,
        )?;
        let Some(state) = view.visible() else {
            return Err(not_found());
        };
        if self.access.role != AccessRole::Owner
            && state
                .get("isAdolescentConfidential")
                .and_then(Value::as_bool)
                == Some(true)
        {
            return Err(not_found());
        }
        if let Some(enc_id) = state.get("encounterId").and_then(Value::as_str)
            && self.parent_encounter_hidden_or_invalidated(enc_id)
        {
            return Err(not_found());
        }
        Ok(view)
    }

    pub fn list_encounter_addenda(
        &self,
        patient_id: &str,
        encounter_id: Option<&str>,
        include_invalidated_encounters: bool,
    ) -> Result<Vec<EntityView>> {
        self.authorize(Section::Encounters, ClinicalLevel::Read)?;
        let stage_view = super::adapters::outbound::stage_three_view("clinical_encounter_addendum")
            .ok_or_else(ClinicalError::validation)?;
        let ids = super::adapters::outbound::list_stage_three_ids(
            self.connection,
            &self.access.context,
            stage_view,
            Some(patient_id),
            encounter_id.map(|eid| ("encounterId", eid)),
        )?;
        let mut collected: Vec<(String, String, EntityView)> = Vec::new();
        for id in ids {
            let entity_view = super::application::read_entity_kind(
                self.connection,
                &self.access.context,
                "clinical_encounter_addendum_view",
                "clinical_encounter_addendum",
                &id,
            )?;
            let Some(state) = entity_view.visible() else {
                continue;
            };
            let parsed: EncounterAddendum =
                serde_json::from_value(state.clone()).map_err(|_| ClinicalError::validation())?;
            if parsed.patient_id != patient_id {
                continue;
            }
            if let Some(target_enc) = encounter_id
                && parsed.encounter_id != target_enc
            {
                continue;
            }
            if self.access.role != AccessRole::Owner && parsed.is_adolescent_confidential {
                continue;
            }
            if !include_invalidated_encounters
                && self.parent_encounter_hidden_or_invalidated(&parsed.encounter_id)
            {
                continue;
            }
            collected.push((parsed.created_at, parsed.addendum_id, entity_view));
        }
        collected.sort_by(|a, b| cmp_rfc3339_then_id(&a.0, &a.1, &b.0, &b.1));
        Ok(collected.into_iter().map(|(_, _, view)| view).collect())
    }

    pub fn add_encounter_addendum(
        &mut self,
        input: NewEncounterAddendum,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        self.authorize(Section::Encounters, ClinicalLevel::ReadWrite)?;
        validate_canonical_uuid_v7(&input.patient_id, "el paciente")?;
        validate_canonical_uuid_v7(&input.encounter_id, "la atención")?;
        validate_present_text(Some(&input.body))?;
        let body = input.body.trim().to_owned();
        if body.is_empty() || body.chars().count() > 4000 {
            return Err(ClinicalError::new(
                "VALIDATION_ERROR",
                "la adenda debe tener entre 1 y 4000 caracteres",
            ));
        }
        if let Some(captured) = input.captured_at_local.as_deref() {
            validate_instant(captured)?;
        }

        let encounter_view = self.read(Section::Encounters, &input.encounter_id)?;
        let encounter: Encounter = encounter_view
            .visible()
            .cloned()
            .map(|state| serde_json::from_value(state).map_err(|_| ClinicalError::validation()))
            .transpose()?
            .ok_or_else(|| ClinicalError::new("NOT_FOUND", "la atención no está disponible"))?;
        if encounter.patient_id != input.patient_id {
            return Err(ClinicalError::new(
                "NOT_FOUND",
                "la atención no está disponible para este paciente",
            ));
        }
        if encounter.is_adolescent_confidential {
            self.require_owner_role()?;
        }
        if encounter.record_status != RecordStatus::Valid {
            return Err(ClinicalError::new(
                "INVALID_STATE_TRANSITION",
                "no se pueden añadir adendas a una atención anulada por error",
            ));
        }
        if encounter.clinical_lock_status.as_deref() != Some("closed") {
            return Err(ClinicalError::new(
                "INVALID_STATE_TRANSITION",
                "solo se pueden añadir adendas a una atención cerrada",
            ));
        }

        let depends_on: Vec<_> = self
            .provisional_dependency_for_section(Section::Encounters, Some(&input.encounter_id))?
            .into_iter()
            .collect();
        let now = super::domain::now_rfc3339(clock);
        let id = ids.new_id().to_string();
        let item = EncounterAddendum {
            addendum_id: id.clone(),
            patient_id: input.patient_id.clone(),
            encounter_id: input.encounter_id.clone(),
            body: body.clone(),
            author_user_id: self.access.context.user_id.as_str().to_owned(),
            captured_at_local: input.captured_at_local.clone(),
            is_adolescent_confidential: encounter.is_adolescent_confidential,
            created_at: now,
            version: 1,
        };
        let payload = json!({
            "patientId": input.patient_id,
            "encounterId": input.encounter_id,
            "body": body,
            "capturedAtLocal": input.captured_at_local,
        });
        let draft_val = draft(&item)?;
        self.mutate(
            Mutation {
                section: Section::Encounters,
                action: "AddPatientEncounterAddendum".into(),
                entity_type: "clinical_encounter_addendum".into(),
                entity_id: id,
                patient_id: Some(item.patient_id),
                review: None,
                depends_on,
                base: None,
                payload,
                draft: draft_val,
            },
            ids,
            clock,
        )
    }
}
