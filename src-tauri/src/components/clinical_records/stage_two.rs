use super::application::{
    ClinicalRecords, EditBase, Mutation, MutationOutcome, Section, apply_patch, entity_type,
    next_version, storage_error,
};
use super::domain::*;
use crate::components::identity::domain::ClinicalLevel;
use crate::shared_kernel::id::OperationId;
use crate::shared_kernel::{Clock, IdGenerator};
use chrono::{DateTime, Utc};
use rusqlite::{OptionalExtension, params};
use serde_json::{Value, json};

#[derive(Debug, Clone, serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct EncounterLink {
    pub encounter_id: String,
    pub operation_id: Option<OperationId>,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NewEncounter {
    pub patient_id: String,
    pub appointment_id: Option<String>,
    pub attending_professional_id: String,
    pub assistant_user_id: Option<String>,
    pub occurred_at: Option<String>,
    pub ended_at: Option<String>,
    pub captured_at_local: Option<String>,
    pub reason: Option<String>,
    pub reason_source_type: SourceType,
    pub history_present_illness: Option<String>,
    pub findings: Option<String>,
    pub assessment: Option<String>,
    pub indications: Option<String>,
    #[serde(default)]
    pub encounter_kind: Option<EncounterKind>,
    #[serde(default)]
    pub informant_contact_id: Option<String>,
    #[serde(default)]
    pub ice_ideas: Option<String>,
    #[serde(default)]
    pub ice_concerns: Option<String>,
    #[serde(default)]
    pub ice_expectations: Option<String>,
    #[serde(default)]
    pub why_now_note: Option<String>,
    #[serde(default)]
    pub socrates_summary: Option<String>,
    #[serde(default)]
    pub is_adolescent_confidential: bool,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NewNote {
    pub patient_id: String,
    pub body: String,
    pub encounter: Option<EncounterLink>,
    pub captured_at_local: Option<String>,
    #[serde(default)]
    pub is_adolescent_confidential: bool,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NewAntecedent {
    pub patient_id: String,
    pub category: AntecedentCategory,
    pub content: String,
    pub encounter: Option<EncounterLink>,
    pub related_person_description: Option<String>,
    pub occurrence_date: Option<ClinicalDate>,
    pub source_type: SourceType,
    pub captured_at_local: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LastVisit {
    pub accepted_at: Option<String>,
    pub provisional_at: Option<String>,
}

impl ClinicalRecords<'_> {
    pub fn create_encounter(
        &mut self,
        input: NewEncounter,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        if input.is_adolescent_confidential {
            self.require_confidential_owner_access()?;
        }
        if let Some(contact_id) = input.informant_contact_id.as_deref() {
            crate::shared_kernel::id::canonical_uuid_v7(contact_id)
                .map_err(|_| ClinicalError::validation())?;
        }
        validate_texts(&[
            input.reason.as_deref(),
            input.history_present_illness.as_deref(),
            input.findings.as_deref(),
            input.assessment.as_deref(),
            input.indications.as_deref(),
            input.ice_ideas.as_deref(),
            input.ice_concerns.as_deref(),
            input.ice_expectations.as_deref(),
            input.why_now_note.as_deref(),
            input.socrates_summary.as_deref(),
        ])?;

        if let Some(appointment) = &input.appointment_id {
            let valid = self.connection.query_row(
                "SELECT 1 FROM appointment_view
                  WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND appointment_id=?4 AND patient_id=?5
                 UNION ALL
                 SELECT 1 FROM appointment_local
                  WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND appointment_id=?4
                    AND action='CreateAppointment'
                    AND (json_extract(draft, '$.patientId')=?5 OR json_extract(payload, '$.patientId')=?5)
                 LIMIT 1",
                params![self.access.context.account_id.as_str(),self.access.context.user_id.as_str(),self.access.context.device_id.as_str(),appointment,input.patient_id],
                |row| row.get::<_, i64>(0),
            ).optional().map_err(storage_error)?.is_some();

            if !valid {
                return Err(ClinicalError::validation());
            }
        }

        let occurred_at = input
            .occurred_at
            .unwrap_or_else(|| DateTime::<Utc>::from(clock.now()).to_rfc3339());
        validate_interval(&occurred_at, input.ended_at.as_deref())?;

        if let Some(captured) = &input.captured_at_local {
            validate_instant(captured)?;
        }

        let id = ids.new_id().to_string();
        let now = now_rfc3339(clock);
        let encounter = Encounter {
            encounter_id: id.clone(),
            patient_id: input.patient_id,
            appointment_id: input.appointment_id,
            attending_professional_id: input.attending_professional_id,
            assistant_user_id: input.assistant_user_id,
            occurred_at,
            ended_at: input.ended_at,
            captured_at_local: input.captured_at_local,
            reason: input.reason,
            reason_source_type: input.reason_source_type,
            history_present_illness: input.history_present_illness,
            findings: input.findings,
            assessment: input.assessment,
            indications: input.indications,
            encounter_kind: input.encounter_kind,
            informant_contact_id: input.informant_contact_id,
            ice_ideas: input.ice_ideas,
            ice_concerns: input.ice_concerns,
            ice_expectations: input.ice_expectations,
            why_now_note: input.why_now_note,
            socrates_summary: input.socrates_summary,
            is_adolescent_confidential: input.is_adolescent_confidential,
            clinical_lock_status: Some("open".into()),
            closed_at: None,
            closed_by_user_id: None,
            record_status: RecordStatus::Valid,
            correction_reason: None,
            created_at: Some(now.clone()),
            updated_at: Some(now),
            version: 1,
        };
        let depends_on: Vec<_> = self
            .provisional_appointment_dependency(encounter.appointment_id.as_deref())?
            .into_iter()
            .collect();
        self.save(
            Section::Encounters,
            "CreatePatientEncounter",
            id,
            encounter.patient_id.clone(),
            None,
            depends_on,
            encounter_payload(&encounter),
            serde_json::to_value(encounter).map_err(|_| ClinicalError::validation())?,
            ids,
            clock,
        )
    }

    pub fn update_encounter(
        &mut self,
        id: &str,
        base: EditBase,
        patch: Value,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        let mut encounter: Encounter = self.visible(Section::Encounters, id)?;
        ensure_editable(encounter.record_status)?;
        if encounter.clinical_lock_status.as_deref() == Some("closed") {
            return Err(ClinicalError::new(
                "ENCOUNTER_CLOSED",
                "la atención está cerrada; registre una adenda en lugar de modificarla",
            ));
        }
        let was_confidential = encounter.is_adolescent_confidential;
        let mut state =
            serde_json::to_value(&encounter).map_err(|_| ClinicalError::validation())?;
        let payload = apply_patch(
            &mut state,
            &patch,
            &[
                "occurredAt",
                "endedAt",
                "capturedAtLocal",
                "reason",
                "reasonSourceType",
                "historyPresentIllness",
                "findings",
                "assessment",
                "indications",
                "encounterKind",
                "informantContactId",
                "iceIdeas",
                "iceConcerns",
                "iceExpectations",
                "whyNowNote",
                "socratesSummary",
                "isAdolescentConfidential",
                "correctionReason",
            ],
            &["occurredAt", "reasonSourceType", "encounterKind", "isAdolescentConfidential"],
        )?;

        if state == serde_json::to_value(&encounter).map_err(|_| ClinicalError::validation())? {
            return Ok(MutationOutcome::NoChanges);
        }

        encounter = serde_json::from_value(state).map_err(|_| ClinicalError::validation())?;
        if !was_confidential && encounter.is_adolescent_confidential {
            self.require_confidential_owner_access()?;
            // D58 / O5: block escalating false -> true locally when active non-confidential children exist
            // (inspected directly in SQLite so unreadable sections never raise a spurious PERMISSION_DENIED).
            let linked_children = super::adapters::outbound::linked_non_confidential_child_types(
                self.connection,
                &self.access.context,
                id,
            )?;
            if !linked_children.is_empty() {
                return Err(ClinicalError::new(
                    "INVALID_STATE_TRANSITION",
                    &format!(
                        "no se puede marcar la atención como confidencial mientras tenga registros no confidenciales vinculados ({})",
                        linked_children.join(", ")
                    ),
                ));
            }
        } else if was_confidential || encounter.is_adolescent_confidential {
            self.require_owner_role()?;
        }
        if let Some(contact_id) = encounter.informant_contact_id.as_deref() {
            crate::shared_kernel::id::canonical_uuid_v7(contact_id)
                .map_err(|_| ClinicalError::validation())?;
        }
        validate_interval(&encounter.occurred_at, encounter.ended_at.as_deref())?;

        if let Some(captured) = &encounter.captured_at_local {
            validate_instant(captured)?;
        }

        validate_texts(&[
            encounter.reason.as_deref(),
            encounter.history_present_illness.as_deref(),
            encounter.findings.as_deref(),
            encounter.assessment.as_deref(),
            encounter.indications.as_deref(),
            encounter.ice_ideas.as_deref(),
            encounter.ice_concerns.as_deref(),
            encounter.ice_expectations.as_deref(),
            encounter.why_now_note.as_deref(),
            encounter.socrates_summary.as_deref(),
        ])?;
        encounter.updated_at = Some(now_rfc3339(clock));
        encounter.version = next_version(encounter.version, &Some(base.clone()))?;

        self.save(
            Section::Encounters,
            "UpdatePatientEncounter",
            id.into(),
            encounter.patient_id.clone(),
            Some(base),
            vec![],
            payload,
            serde_json::to_value(encounter).map_err(|_| ClinicalError::validation())?,
            ids,
            clock,
        )
    }

    pub fn close_encounter(
        &mut self,
        id: &str,
        base: EditBase,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        self.authorize(Section::Encounters, ClinicalLevel::ReadWrite)?;
        if self.access.role != crate::components::identity::domain::AccessRole::Owner {
            return Err(ClinicalError::new(
                "PERMISSION_DENIED",
                "solo el propietario de la cuenta puede cerrar formalmente una atención",
            ));
        }
        let has_prof =
            crate::components::services::adapters::outbound::has_active_own_professional(
                self.connection,
                &self.access.context,
            )
            .map_err(storage_error)?;
        if !has_prof {
            return Err(ClinicalError::new(
                "PERMISSION_DENIED",
                "el propietario debe tener un perfil profesional activo vinculado para cerrar una atención",
            ));
        }
        let mut encounter: Encounter = self.visible(Section::Encounters, id)?;
        ensure_editable(encounter.record_status)?;
        if encounter.clinical_lock_status.as_deref() == Some("closed") {
            return Err(ClinicalError::new(
                "ENCOUNTER_CLOSED",
                "la atención ya se encuentra cerrada",
            ));
        }
        let now = now_rfc3339(clock);
        encounter.clinical_lock_status = Some("closed".into());
        encounter.closed_at = Some(now.clone());
        encounter.closed_by_user_id = Some(self.access.context.user_id.as_str().to_owned());
        encounter.updated_at = Some(now);
        encounter.version = next_version(encounter.version, &Some(base.clone()))?;

        self.save(
            Section::Encounters,
            "ClosePatientEncounter",
            id.into(),
            encounter.patient_id.clone(),
            Some(base),
            vec![],
            json!({}),
            serde_json::to_value(encounter).map_err(|_| ClinicalError::validation())?,
            ids,
            clock,
        )
    }

    pub fn invalidate_encounter(
        &mut self,
        id: &str,
        base: EditBase,
        reason: Option<String>,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        let mut encounter: Encounter = self.visible(Section::Encounters, id)?;
        let is_closed = encounter.clinical_lock_status.as_deref() == Some("closed");
        if encounter.is_adolescent_confidential {
            self.require_owner_role()?;
        } else if is_closed
            && self.access.role != crate::components::identity::domain::AccessRole::Owner
        {
            return Err(ClinicalError::new(
                "PERMISSION_DENIED",
                "solo el propietario puede anular una atención cerrada",
            ));
        }
        ensure_editable(encounter.record_status)?;
        validate_present_text(reason.as_deref())?;
        if is_closed && reason.as_deref().is_none_or(|s| s.trim().is_empty()) {
            return Err(ClinicalError::new(
                "VALIDATION_ERROR",
                "se requiere un motivo para anular una atención cerrada",
            ));
        }
        let trimmed_reason = reason.map(|s| s.trim().to_owned());
        encounter.record_status = RecordStatus::EnteredInError;
        encounter.correction_reason = trimmed_reason.clone();
        encounter.updated_at = Some(now_rfc3339(clock));
        encounter.version = next_version(encounter.version, &Some(base.clone()))?;

        self.save(
            Section::Encounters,
            "InvalidatePatientEncounter",
            id.into(),
            encounter.patient_id.clone(),
            Some(base),
            vec![],
            invalidate_payload(trimmed_reason),
            serde_json::to_value(encounter).map_err(|_| ClinicalError::validation())?,
            ids,
            clock,
        )
    }

    pub fn last_visit(&self, patient_id: &str) -> Result<LastVisit> {
        let encounters = self.list(Section::Encounters, patient_id)?;
        let accepted_at = encounters
            .iter()
            .filter_map(|view| view.accepted.as_ref())
            .filter(|accepted| accepted.state["recordStatus"] == "valid")
            .filter_map(|accepted| accepted.state["occurredAt"].as_str())
            .max()
            .map(str::to_owned);
        let provisional_at = encounters
            .iter()
            .filter_map(|view| view.provisional.as_ref())
            .filter(|provisional| provisional.state["recordStatus"] == "valid")
            .filter_map(|provisional| provisional.state["occurredAt"].as_str())
            .max()
            .map(str::to_owned);

        Ok(LastVisit {
            accepted_at,
            provisional_at,
        })
    }

    pub fn create_note(
        &mut self,
        input: NewNote,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        if input.is_adolescent_confidential {
            self.require_confidential_owner_access()?;
        }
        validate_present_text(Some(&input.body))?;

        if let Some(captured) = &input.captured_at_local {
            validate_instant(captured)?;
        }

        let (encounter_id, depends_on) =
            self.resolve_encounter(input.encounter, &input.patient_id, input.is_adolescent_confidential)?;
        let id = ids.new_id().to_string();
        let now = now_rfc3339(clock);
        let note = Note {
            note_id: id.clone(),
            patient_id: input.patient_id,
            encounter_id,
            body: input.body,
            captured_at_local: input.captured_at_local,
            is_adolescent_confidential: input.is_adolescent_confidential,
            record_status: RecordStatus::Valid,
            correction_reason: None,
            created_at: Some(now.clone()),
            updated_at: Some(now),
            version: 1,
        };

        self.save(
            Section::Notes,
            "CreatePatientNote",
            id,
            note.patient_id.clone(),
            None,
            depends_on,
            note_payload(&note),
            serde_json::to_value(note).map_err(|_| ClinicalError::validation())?,
            ids,
            clock,
        )
    }

    pub fn update_note(
        &mut self,
        id: &str,
        base: EditBase,
        patch: Value,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        let mut note: Note = self.visible(Section::Notes, id)?;
        ensure_editable(note.record_status)?;
        let was_confidential = note.is_adolescent_confidential;
        let mut state = serde_json::to_value(&note).map_err(|_| ClinicalError::validation())?;
        let payload = apply_patch(
            &mut state,
            &patch,
            &["body", "capturedAtLocal", "isAdolescentConfidential", "correctionReason"],
            &["body", "isAdolescentConfidential"],
        )?;

        if state == serde_json::to_value(&note).map_err(|_| ClinicalError::validation())? {
            return Ok(MutationOutcome::NoChanges);
        }

        note = serde_json::from_value(state).map_err(|_| ClinicalError::validation())?;
        if !was_confidential && note.is_adolescent_confidential {
            self.require_confidential_owner_access()?;
        } else if was_confidential || note.is_adolescent_confidential {
            self.require_owner_role()?;
        }
        // D58/O5: block de-escalation true -> false while linked to a confidential encounter.
        if was_confidential
            && !note.is_adolescent_confidential
            && self.is_encounter_confidential(note.encounter_id.as_deref())
        {
            return Err(ClinicalError::new(
                "INVALID_STATE_TRANSITION",
                "no se puede quitar la confidencialidad mientras esté vinculada a una atención confidencial",
            ));
        }
        validate_present_text(Some(&note.body))?;

        if let Some(captured) = &note.captured_at_local {
            validate_instant(captured)?;
        }

        note.updated_at = Some(now_rfc3339(clock));
        note.version = next_version(note.version, &Some(base.clone()))?;

        self.save(
            Section::Notes,
            "UpdatePatientNote",
            id.into(),
            note.patient_id.clone(),
            Some(base),
            vec![],
            payload,
            serde_json::to_value(note).map_err(|_| ClinicalError::validation())?,
            ids,
            clock,
        )
    }

    pub fn invalidate_note(
        &mut self,
        id: &str,
        base: EditBase,
        reason: Option<String>,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        let mut note: Note = self.visible(Section::Notes, id)?;
        if note.is_adolescent_confidential {
            self.require_owner_role()?;
        }
        ensure_editable(note.record_status)?;
        validate_present_text(reason.as_deref())?;
        note.record_status = RecordStatus::EnteredInError;
        note.correction_reason = reason.clone();
        note.updated_at = Some(now_rfc3339(clock));
        note.version = next_version(note.version, &Some(base.clone()))?;

        self.save(
            Section::Notes,
            "InvalidatePatientNote",
            id.into(),
            note.patient_id.clone(),
            Some(base),
            vec![],
            invalidate_payload(reason),
            serde_json::to_value(note).map_err(|_| ClinicalError::validation())?,
            ids,
            clock,
        )
    }

    pub fn create_antecedent(
        &mut self,
        input: NewAntecedent,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        validate_antecedent(
            input.category,
            &input.content,
            input.related_person_description.as_deref(),
        )?;
        let captured_at_local = input
            .captured_at_local
            .unwrap_or_else(|| DateTime::<Utc>::from(clock.now()).to_rfc3339());
        validate_instant(&captured_at_local)?;
        let (encounter_id, depends_on) =
            self.resolve_encounter(input.encounter, &input.patient_id, false)?;
        let id = ids.new_id().to_string();
        let now = now_rfc3339(clock);
        let antecedent = Antecedent {
            antecedent_id: id.clone(),
            patient_id: input.patient_id,
            category: input.category,
            content: input.content,
            encounter_id,
            related_person_description: input.related_person_description,
            occurrence_date: input.occurrence_date,
            source_type: input.source_type,
            captured_at_local: Some(captured_at_local),
            record_status: RecordStatus::Valid,
            correction_reason: None,
            created_at: Some(now.clone()),
            updated_at: Some(now),
            version: 1,
        };

        self.save(
            Section::Antecedents,
            "CreatePatientAntecedent",
            id,
            antecedent.patient_id.clone(),
            None,
            depends_on,
            antecedent_payload(&antecedent),
            serde_json::to_value(antecedent).map_err(|_| ClinicalError::validation())?,
            ids,
            clock,
        )
    }

    pub fn update_antecedent(
        &mut self,
        id: &str,
        base: EditBase,
        patch: Value,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        let mut antecedent: Antecedent = self.visible(Section::Antecedents, id)?;
        ensure_editable(antecedent.record_status)?;
        let mut state =
            serde_json::to_value(&antecedent).map_err(|_| ClinicalError::validation())?;
        let payload = apply_patch(
            &mut state,
            &patch,
            &[
                "category",
                "content",
                "relatedPersonDescription",
                "occurrenceDate",
                "sourceType",
                "capturedAtLocal",
                "correctionReason",
            ],
            &["category", "content", "sourceType", "capturedAtLocal"],
        )?;

        if state == serde_json::to_value(&antecedent).map_err(|_| ClinicalError::validation())? {
            return Ok(MutationOutcome::NoChanges);
        }

        antecedent = serde_json::from_value(state).map_err(|_| ClinicalError::validation())?;
        validate_antecedent(
            antecedent.category,
            &antecedent.content,
            antecedent.related_person_description.as_deref(),
        )?;
        if let Some(local) = antecedent.captured_at_local.as_deref() {
            validate_instant(local)?;
        }
        antecedent.updated_at = Some(now_rfc3339(clock));
        antecedent.version = next_version(antecedent.version, &Some(base.clone()))?;

        self.save(
            Section::Antecedents,
            "UpdatePatientAntecedent",
            id.into(),
            antecedent.patient_id.clone(),
            Some(base),
            vec![],
            payload,
            serde_json::to_value(antecedent).map_err(|_| ClinicalError::validation())?,
            ids,
            clock,
        )
    }

    pub fn invalidate_antecedent(
        &mut self,
        id: &str,
        base: EditBase,
        reason: Option<String>,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        let mut antecedent: Antecedent = self.visible(Section::Antecedents, id)?;
        ensure_editable(antecedent.record_status)?;
        validate_present_text(reason.as_deref())?;
        antecedent.record_status = RecordStatus::EnteredInError;
        antecedent.correction_reason = reason.clone();
        antecedent.updated_at = Some(now_rfc3339(clock));
        antecedent.version = next_version(antecedent.version, &Some(base.clone()))?;

        self.save(
            Section::Antecedents,
            "InvalidatePatientAntecedent",
            id.into(),
            antecedent.patient_id.clone(),
            Some(base),
            vec![],
            invalidate_payload(reason),
            serde_json::to_value(antecedent).map_err(|_| ClinicalError::validation())?,
            ids,
            clock,
        )
    }

    #[allow(clippy::too_many_arguments)]
    fn save(
        &mut self,
        section: Section,
        action: &str,
        entity_id: String,
        patient_id: String,
        base: Option<EditBase>,
        depends_on: Vec<OperationId>,
        payload: Value,
        draft: Value,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        self.mutate(
            Mutation {
                section,
                action: action.into(),
                entity_type: entity_type(section).into(),
                entity_id,
                patient_id: Some(patient_id),
                review: None,
                depends_on,
                base,
                payload,
                draft,
            },
            ids,
            clock,
        )
    }

    pub(super) fn is_encounter_confidential(&self, encounter_id: Option<&str>) -> bool {
        let Some(eid) = encounter_id else {
            return false;
        };
        let Ok(view) = self.read(Section::Encounters, eid) else {
            return false;
        };
        view.visible()
            .and_then(|v| v.get("isAdolescentConfidential"))
            .and_then(Value::as_bool)
            .unwrap_or(false)
    }

    pub(super) fn ensure_encounter_open_and_valid(&self, encounter_id: &str) -> Result<()> {
        let view = self.read(Section::Encounters, encounter_id)?;
        let encounter: Encounter = serde_json::from_value(
            view.visible()
                .cloned()
                .ok_or_else(ClinicalError::validation)?,
        )
        .map_err(|_| ClinicalError::validation())?;
        if encounter.record_status != RecordStatus::Valid {
            return Err(ClinicalError::new(
                "INVALID_STATE_TRANSITION",
                "la atención vinculada fue anulada por error",
            ));
        }
        if encounter.clinical_lock_status.as_deref() == Some("closed") {
            return Err(ClinicalError::new(
                "ENCOUNTER_CLOSED",
                "la atención está cerrada; registre una adenda en lugar de modificarla",
            ));
        }
        Ok(())
    }

    pub(super) fn ensure_encounter_not_closed(&self, encounter_id: &str) -> Result<()> {
        let view = self.read(Section::Encounters, encounter_id)?;
        let encounter: Encounter = serde_json::from_value(
            view.visible()
                .cloned()
                .ok_or_else(ClinicalError::validation)?,
        )
        .map_err(|_| ClinicalError::validation())?;
        if encounter.record_status == RecordStatus::Valid
            && encounter.clinical_lock_status.as_deref() == Some("closed")
        {
            return Err(ClinicalError::new(
                "ENCOUNTER_CLOSED",
                "la atención está cerrada; registre una adenda en lugar de modificarla",
            ));
        }
        Ok(())
    }

    pub(crate) fn validate_linked_encounter(
        &self,
        patient_id: &str,
        encounter_id: Option<&str>,
        allow_confidential: bool,
    ) -> Result<Vec<OperationId>> {
        let Some(eid) = encounter_id else {
            return Ok(vec![]);
        };
        let view = self.read(Section::Encounters, eid)?;
        let encounter: Encounter = serde_json::from_value(
            view.visible()
                .cloned()
                .ok_or_else(ClinicalError::validation)?,
        )
        .map_err(|_| ClinicalError::validation())?;
        if encounter.patient_id != patient_id {
            return Err(ClinicalError::validation());
        }
        if encounter.record_status != RecordStatus::Valid {
            return Err(ClinicalError::validation());
        }
        if encounter.is_adolescent_confidential && !allow_confidential {
            return Err(ClinicalError::new(
                "VALIDATION_ERROR",
                "no se puede vincular un registro no confidencial a una atención confidencial",
            ));
        }
        Ok(self
            .provisional_dependency_for_section(Section::Encounters, Some(eid))?
            .into_iter()
            .collect())
    }

    pub(super) fn validate_linked_open_encounter(
        &self,
        patient_id: &str,
        encounter_id: Option<&str>,
        allow_confidential: bool,
    ) -> Result<Vec<OperationId>> {
        let Some(eid) = encounter_id else {
            return Ok(vec![]);
        };
        let view = self.read(Section::Encounters, eid)?;
        let encounter: Encounter = serde_json::from_value(
            view.visible()
                .cloned()
                .ok_or_else(ClinicalError::validation)?,
        )
        .map_err(|_| ClinicalError::validation())?;
        if encounter.patient_id != patient_id {
            return Err(ClinicalError::validation());
        }
        if encounter.is_adolescent_confidential && !allow_confidential {
            return Err(ClinicalError::new(
                "VALIDATION_ERROR",
                "no se puede vincular un registro no confidencial a una atención confidencial",
            ));
        }
        if encounter.record_status != RecordStatus::Valid {
            return Err(ClinicalError::new(
                "INVALID_STATE_TRANSITION",
                "la atención vinculada fue anulada por error",
            ));
        }
        if encounter.clinical_lock_status.as_deref() == Some("closed") {
            return Err(ClinicalError::new(
                "ENCOUNTER_CLOSED",
                "la atención está cerrada; registre una adenda en lugar de modificarla",
            ));
        }
        Ok(self
            .provisional_dependency_for_section(Section::Encounters, Some(eid))?
            .into_iter()
            .collect())
    }

    fn resolve_encounter(
        &self,
        link: Option<EncounterLink>,
        patient_id: &str,
        allow_confidential: bool,
    ) -> Result<(Option<String>, Vec<OperationId>)> {
        let Some(link) = link else {
            return Ok((None, vec![]));
        };
        let view = self.read(Section::Encounters, &link.encounter_id)?;
        let encounter: Encounter = serde_json::from_value(
            view.visible()
                .cloned()
                .ok_or_else(ClinicalError::validation)?,
        )
        .map_err(|_| ClinicalError::validation())?;

        if encounter.patient_id != patient_id || encounter.record_status != RecordStatus::Valid {
            return Err(ClinicalError::validation());
        }
        if encounter.is_adolescent_confidential && !allow_confidential {
            return Err(ClinicalError::validation());
        }

        match link.operation_id {
            Some(operation)
                if view
                    .provisional
                    .as_ref()
                    .is_some_and(|p| p.operation_id == operation.as_str()) =>
            {
                Ok((Some(link.encounter_id), vec![operation]))
            }
            None if view.accepted.is_some() && view.provisional.is_none() => {
                Ok((Some(link.encounter_id), vec![]))
            }
            _ => Err(ClinicalError::new(
                "VERSION_CONFLICT",
                "la atención vinculada cambió",
            )),
        }
    }
}

fn ensure_editable(status: RecordStatus) -> Result<()> {
    if status == RecordStatus::EnteredInError {
        Err(ClinicalError::new(
            "INVALID_STATE_TRANSITION",
            "el registro clínico ya está anulado",
        ))
    } else {
        Ok(())
    }
}

fn invalidate_payload(reason: Option<String>) -> Value {
    json!({"correctionReason":reason})
}

fn validate_texts(values: &[Option<&str>]) -> Result<()> {
    for value in values {
        validate_present_text(*value)?;
    }
    Ok(())
}

fn validate_interval(start: &str, end: Option<&str>) -> Result<()> {
    validate_instant(start)?;
    let start = DateTime::parse_from_rfc3339(start).map_err(|_| ClinicalError::validation())?;

    if let Some(end) = end {
        validate_instant(end)?;

        if DateTime::parse_from_rfc3339(end).map_err(|_| ClinicalError::validation())? < start {
            return Err(ClinicalError::validation());
        }
    }

    Ok(())
}

fn validate_antecedent(
    category: AntecedentCategory,
    content: &str,
    related: Option<&str>,
) -> Result<()> {
    validate_present_text(Some(content))?;
    validate_present_text(related)?;

    if category == AntecedentCategory::Family && related.is_none() {
        Err(ClinicalError::validation())
    } else {
        Ok(())
    }
}

fn encounter_payload(v: &Encounter) -> Value {
    let mut map = serde_json::Map::from_iter([
        ("patientId".into(), json!(v.patient_id)),
        ("appointmentId".into(), json!(v.appointment_id)),
        (
            "attendingProfessionalId".into(),
            json!(v.attending_professional_id),
        ),
        ("assistantUserId".into(), json!(v.assistant_user_id)),
        ("occurredAt".into(), json!(v.occurred_at)),
        ("endedAt".into(), json!(v.ended_at)),
        ("capturedAtLocal".into(), json!(v.captured_at_local)),
        ("reason".into(), json!(v.reason)),
        ("reasonSourceType".into(), json!(v.reason_source_type)),
        (
            "historyPresentIllness".into(),
            json!(v.history_present_illness),
        ),
        ("findings".into(), json!(v.findings)),
        ("assessment".into(), json!(v.assessment)),
        ("indications".into(), json!(v.indications)),
        ("informantContactId".into(), json!(v.informant_contact_id)),
        ("iceIdeas".into(), json!(v.ice_ideas)),
        ("iceConcerns".into(), json!(v.ice_concerns)),
        ("iceExpectations".into(), json!(v.ice_expectations)),
        ("whyNowNote".into(), json!(v.why_now_note)),
        ("socratesSummary".into(), json!(v.socrates_summary)),
        (
            "isAdolescentConfidential".into(),
            json!(v.is_adolescent_confidential),
        ),
    ]);
    if let Some(kind) = v.encounter_kind {
        map.insert("encounterKind".into(), json!(kind));
    }
    Value::Object(map)
}

fn note_payload(v: &Note) -> Value {
    json!({
        "patientId": v.patient_id,
        "encounterId": v.encounter_id,
        "body": v.body,
        "capturedAtLocal": v.captured_at_local,
        "isAdolescentConfidential": v.is_adolescent_confidential,
    })
}

fn antecedent_payload(v: &Antecedent) -> Value {
    json!({"patientId":v.patient_id, "category":v.category, "content":v.content, "encounterId":v.encounter_id, "relatedPersonDescription":v.related_person_description, "occurrenceDate":v.occurrence_date,"sourceType":v.source_type,"capturedAtLocal":v.captured_at_local})
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NewMeasurement {
    pub patient_id: String,
    pub encounter: Option<EncounterLink>,
    pub kind: MeasurementKind,
    pub measured_at: Option<String>,
    pub captured_at_local: Option<String>,
    pub method: Option<String>,
    pub body_site: Option<String>,
    pub value: Option<f64>,
    pub systolic_value: Option<f64>,
    pub diastolic_value: Option<f64>,
    pub unit: String,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NewImmunization {
    pub patient_id: String,
    pub vaccine_name: String,
    pub occurrence_date: ClinicalDate,
    pub encounter: Option<EncounterLink>,
    pub record_kind: RecordKind,
    pub source_type: SourceType,
    pub product_name: Option<String>,
    pub dose_description: Option<String>,
    pub lot_number: Option<String>,
    pub route: Option<String>,
    pub body_site: Option<String>,
    pub location_text: Option<String>,
    pub administrator_name: Option<String>,
    #[serde(default)]
    pub cvx_code: Option<String>,
    #[serde(default)]
    pub manufacturer: Option<String>,
    #[serde(default)]
    pub expiration_date: Option<String>,
    #[serde(default)]
    pub funding_source: Option<String>,
    #[serde(default)]
    pub adverse_event_note: Option<String>,
    #[serde(default)]
    pub contraindication_note: Option<String>,
    pub captured_at_local: Option<String>,
}

impl ClinicalRecords<'_> {
    fn build_measurement_mutation(
        &self,
        input: NewMeasurement,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<Mutation> {
        validate_measurement(
            input.kind,
            input.value,
            input.systolic_value,
            input.diastolic_value,
            &input.unit,
        )?;
        validate_texts(&[input.method.as_deref(), input.body_site.as_deref()])?;
        let measured_at = input
            .measured_at
            .unwrap_or_else(|| DateTime::<Utc>::from(clock.now()).to_rfc3339());
        validate_instant(&measured_at)?;

        if let Some(captured) = &input.captured_at_local {
            validate_instant(captured)?;
        }

        let (encounter_id, depends_on) =
            self.resolve_encounter(input.encounter, &input.patient_id, false)?;
        let (birth_date, patient_version) = self.measurement_patient(&input.patient_id)?;
        let age_as_of = DateTime::parse_from_rfc3339(&measured_at)
            .map_err(|_| ClinicalError::validation())?
            .date_naive();
        let id = ids.new_id().to_string();
        let now = now_rfc3339(clock);

        let measurement = Measurement {
            measurement_id: id.clone(),
            patient_id: input.patient_id,
            encounter_id,
            kind: input.kind,
            measured_at,
            captured_at_local: input.captured_at_local,
            method: input.method,
            body_site: input.body_site,
            value: input.value,
            systolic_value: input.systolic_value,
            diastolic_value: input.diastolic_value,
            unit: input.unit,
            record_status: RecordStatus::Valid,
            correction_reason: None,
            age_years: age_on(birth_date.as_deref(), age_as_of)?,
            age_as_of: age_as_of.to_string(),
            patient_version,
            created_at: Some(now.clone()),
            updated_at: Some(now),
            version: 1,
        };

        let payload = measurement_payload(&measurement);
        let patient_id = measurement.patient_id.clone();
        let draft = serde_json::to_value(measurement).map_err(|_| ClinicalError::validation())?;

        Ok(Mutation {
            section: Section::Measurements,
            action: "RecordPatientMeasurement".into(),
            entity_type: entity_type(Section::Measurements).into(),
            entity_id: id,
            patient_id: Some(patient_id),
            review: None,
            depends_on,
            base: None,
            payload,
            draft,
        })
    }

    pub fn record_measurement(
        &mut self,
        input: NewMeasurement,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        let mutation = self.build_measurement_mutation(input, ids, clock)?;
        self.mutate(mutation, ids, clock)
    }

    pub fn record_measurements_batch(
        &mut self,
        inputs: Vec<NewMeasurement>,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<Vec<MutationOutcome>> {
        if inputs.is_empty() {
            return Err(ClinicalError::validation());
        }
        let mutations = inputs
            .into_iter()
            .map(|input| self.build_measurement_mutation(input, ids, clock))
            .collect::<Result<Vec<_>>>()?;
        self.mutate_batch(mutations, ids, clock)
    }

    pub fn correct_measurement(
        &mut self,
        id: &str,
        base: EditBase,
        patch: Value,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        let mut measurement: Measurement = self.visible(Section::Measurements, id)?;
        ensure_editable(measurement.record_status)?;
        let mut state =
            serde_json::to_value(&measurement).map_err(|_| ClinicalError::validation())?;
        let payload = apply_patch(
            &mut state,
            &patch,
            &[
                "measuredAt",
                "capturedAtLocal",
                "method",
                "bodySite",
                "value",
                "systolicValue",
                "diastolicValue",
                "correctionReason",
            ],
            &["measuredAt"],
        )?;

        if state == serde_json::to_value(&measurement).map_err(|_| ClinicalError::validation())? {
            return Ok(MutationOutcome::NoChanges);
        }

        measurement = serde_json::from_value(state).map_err(|_| ClinicalError::validation())?;
        validate_measurement(
            measurement.kind,
            measurement.value,
            measurement.systolic_value,
            measurement.diastolic_value,
            &measurement.unit,
        )?;
        validate_instant(&measurement.measured_at)?;

        let age_as_of = DateTime::parse_from_rfc3339(&measurement.measured_at)
            .map_err(|_| ClinicalError::validation())?
            .date_naive();
        let (birth_date, patient_version) = self.measurement_patient(&measurement.patient_id)?;

        measurement.age_years = age_on(birth_date.as_deref(), age_as_of)?;
        measurement.age_as_of = age_as_of.to_string();
        measurement.patient_version = patient_version;
        measurement.updated_at = Some(now_rfc3339(clock));
        measurement.version = next_version(measurement.version, &Some(base.clone()))?;

        self.save(
            Section::Measurements,
            "CorrectPatientMeasurement",
            id.into(),
            measurement.patient_id.clone(),
            Some(base),
            vec![],
            payload,
            serde_json::to_value(measurement).map_err(|_| ClinicalError::validation())?,
            ids,
            clock,
        )
    }

    pub fn invalidate_measurement(
        &mut self,
        id: &str,
        base: EditBase,
        reason: Option<String>,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        let mut measurement: Measurement = self.visible(Section::Measurements, id)?;
        ensure_editable(measurement.record_status)?;
        validate_present_text(reason.as_deref())?;
        measurement.record_status = RecordStatus::EnteredInError;
        measurement.correction_reason = reason.clone();
        measurement.updated_at = Some(now_rfc3339(clock));
        measurement.version = next_version(measurement.version, &Some(base.clone()))?;

        self.save(
            Section::Measurements,
            "InvalidatePatientMeasurement",
            id.into(),
            measurement.patient_id.clone(),
            Some(base),
            vec![],
            invalidate_payload(reason),
            serde_json::to_value(measurement).map_err(|_| ClinicalError::validation())?,
            ids,
            clock,
        )
    }

    pub fn measurements(
        &self,
        patient_id: &str,
        kind: MeasurementKind,
    ) -> Result<Vec<Measurement>> {
        let mut items = self
            .list(Section::Measurements, patient_id)?
            .into_iter()
            .filter_map(|view| view.visible().cloned())
            .map(|state| {
                serde_json::from_value::<Measurement>(state)
                    .map_err(|_| ClinicalError::validation())
            })
            .collect::<Result<Vec<_>>>()?;

        items.retain(|item| item.kind == kind && item.record_status == RecordStatus::Valid);
        // AUD-13: sort by parsed RFC3339 instant instead of lexicographic string order.
        items.sort_by(|a, b| {
            let ta = DateTime::parse_from_rfc3339(&a.measured_at)
                .ok()
                .map(|dt| dt.with_timezone(&Utc));
            let tb = DateTime::parse_from_rfc3339(&b.measured_at)
                .ok()
                .map(|dt| dt.with_timezone(&Utc));
            ta.cmp(&tb)
                .then_with(|| a.measured_at.cmp(&b.measured_at))
                .then_with(|| a.measurement_id.cmp(&b.measurement_id))
        });

        Ok(items)
    }

    pub fn measurement_summary(&self, patient_id: &str) -> Result<Vec<Measurement>> {
        let items = self
            .list(Section::Measurements, patient_id)?
            .into_iter()
            .filter_map(|view| view.visible().cloned())
            .map(|state| {
                serde_json::from_value::<Measurement>(state)
                    .map_err(|_| ClinicalError::validation())
            })
            .collect::<Result<Vec<_>>>()?;
        let mut latest = std::collections::BTreeMap::new();

        for item in items
            .into_iter()
            .filter(|item| item.record_status == RecordStatus::Valid)
        {
            let key = serde_json::to_value(item.kind)
                .map_err(|_| ClinicalError::validation())?
                .as_str()
                .unwrap()
                .to_owned();

            let is_newer = |current: &Measurement| {
                let tc = DateTime::parse_from_rfc3339(&current.measured_at)
                    .ok()
                    .map(|dt| dt.with_timezone(&Utc));
                let ti = DateTime::parse_from_rfc3339(&item.measured_at)
                    .ok()
                    .map(|dt| dt.with_timezone(&Utc));
                tc < ti || (tc == ti && current.measured_at < item.measured_at)
            };
            if latest
                .get(&key)
                .is_none_or(is_newer)
            {
                latest.insert(key, item);
            }
        }

        Ok(latest.into_values().collect())
    }

    fn build_immunization_mutation(
        &self,
        input: NewImmunization,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<Mutation> {
        validate_immunization(
            input.record_kind,
            &input.vaccine_name,
            input.encounter.is_some(),
            &[
                input.product_name.as_deref(),
                input.dose_description.as_deref(),
                input.lot_number.as_deref(),
                input.route.as_deref(),
                input.body_site.as_deref(),
                input.location_text.as_deref(),
                input.administrator_name.as_deref(),
                input.manufacturer.as_deref(),
                input.adverse_event_note.as_deref(),
                input.contraindication_note.as_deref(),
            ],
        )?;
        validate_immunization_extended(
            input.cvx_code.as_deref(),
            input.expiration_date.as_deref(),
            input.funding_source.as_deref(),
        )?;
        let captured_at_local = input
            .captured_at_local
            .unwrap_or_else(|| DateTime::<Utc>::from(clock.now()).to_rfc3339());
        validate_instant(&captured_at_local)?;
        let (encounter_id, depends_on) =
            self.resolve_encounter(input.encounter, &input.patient_id, false)?;
        let id = ids.new_id().to_string();
        let now = now_rfc3339(clock);
        let immunization = Immunization {
            immunization_id: id.clone(),
            patient_id: input.patient_id,
            vaccine_name: input.vaccine_name,
            occurrence_date: input.occurrence_date,
            encounter_id,
            record_kind: input.record_kind,
            source_type: input.source_type,
            product_name: input.product_name,
            dose_description: input.dose_description,
            lot_number: input.lot_number,
            route: input.route,
            body_site: input.body_site,
            location_text: input.location_text,
            administrator_name: input.administrator_name,
            cvx_code: input.cvx_code,
            manufacturer: input.manufacturer,
            expiration_date: input.expiration_date,
            funding_source: input.funding_source,
            adverse_event_note: input.adverse_event_note,
            contraindication_note: input.contraindication_note,
            captured_at_local: Some(captured_at_local),
            record_status: RecordStatus::Valid,
            correction_reason: None,
            created_at: Some(now.clone()),
            updated_at: Some(now),
            version: 1,
        };

        let payload = immunization_payload(&immunization);
        let patient_id = immunization.patient_id.clone();
        let draft = serde_json::to_value(immunization).map_err(|_| ClinicalError::validation())?;

        Ok(Mutation {
            section: Section::Immunizations,
            action: "RecordPatientImmunization".into(),
            entity_type: entity_type(Section::Immunizations).into(),
            entity_id: id,
            patient_id: Some(patient_id),
            review: None,
            depends_on,
            base: None,
            payload,
            draft,
        })
    }

    pub fn record_immunization(
        &mut self,
        input: NewImmunization,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        let mutation = self.build_immunization_mutation(input, ids, clock)?;
        self.mutate(mutation, ids, clock)
    }

    pub fn record_immunizations_batch(
        &mut self,
        inputs: Vec<NewImmunization>,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<Vec<MutationOutcome>> {
        if inputs.is_empty() {
            return Err(ClinicalError::validation());
        }
        let mutations = inputs
            .into_iter()
            .map(|input| self.build_immunization_mutation(input, ids, clock))
            .collect::<Result<Vec<_>>>()?;
        self.mutate_batch(mutations, ids, clock)
    }

    pub fn update_immunization(
        &mut self,
        id: &str,
        base: EditBase,
        patch: Value,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        let mut immunization: Immunization = self.visible(Section::Immunizations, id)?;
        ensure_editable(immunization.record_status)?;
        let mut state =
            serde_json::to_value(&immunization).map_err(|_| ClinicalError::validation())?;
        let payload = apply_patch(
            &mut state,
            &patch,
            &[
                "vaccineName",
                "occurrenceDate",
                "recordKind",
                "sourceType",
                "productName",
                "doseDescription",
                "lotNumber",
                "route",
                "bodySite",
                "locationText",
                "administratorName",
                "cvxCode",
                "manufacturer",
                "expirationDate",
                "fundingSource",
                "adverseEventNote",
                "contraindicationNote",
                "capturedAtLocal",
                "correctionReason",
            ],
            &[
                "vaccineName",
                "occurrenceDate",
                "recordKind",
                "sourceType",
                "fundingSource",
                "capturedAtLocal",
            ],
        )?;

        if state == serde_json::to_value(&immunization).map_err(|_| ClinicalError::validation())? {
            return Ok(MutationOutcome::NoChanges);
        }

        immunization = serde_json::from_value(state).map_err(|_| ClinicalError::validation())?;
        validate_immunization(
            immunization.record_kind,
            &immunization.vaccine_name,
            immunization.encounter_id.is_some(),
            &[
                immunization.product_name.as_deref(),
                immunization.dose_description.as_deref(),
                immunization.lot_number.as_deref(),
                immunization.route.as_deref(),
                immunization.body_site.as_deref(),
                immunization.location_text.as_deref(),
                immunization.administrator_name.as_deref(),
                immunization.manufacturer.as_deref(),
                immunization.adverse_event_note.as_deref(),
                immunization.contraindication_note.as_deref(),
            ],
        )?;
        validate_immunization_extended(
            immunization.cvx_code.as_deref(),
            immunization.expiration_date.as_deref(),
            immunization.funding_source.as_deref(),
        )?;
        if let Some(local) = immunization.captured_at_local.as_deref() {
            validate_instant(local)?;
        }
        immunization.updated_at = Some(now_rfc3339(clock));
        immunization.version = next_version(immunization.version, &Some(base.clone()))?;

        self.save(
            Section::Immunizations,
            "UpdatePatientImmunization",
            id.into(),
            immunization.patient_id.clone(),
            Some(base),
            vec![],
            payload,
            serde_json::to_value(immunization).map_err(|_| ClinicalError::validation())?,
            ids,
            clock,
        )
    }

    pub fn invalidate_immunization(
        &mut self,
        id: &str,
        base: EditBase,
        reason: Option<String>,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        let mut immunization: Immunization = self.visible(Section::Immunizations, id)?;
        ensure_editable(immunization.record_status)?;
        validate_present_text(reason.as_deref())?;
        immunization.record_status = RecordStatus::EnteredInError;
        immunization.correction_reason = reason.clone();
        immunization.updated_at = Some(now_rfc3339(clock));
        immunization.version = next_version(immunization.version, &Some(base.clone()))?;

        self.save(
            Section::Immunizations,
            "InvalidatePatientImmunization",
            id.into(),
            immunization.patient_id.clone(),
            Some(base),
            vec![],
            invalidate_payload(reason),
            serde_json::to_value(immunization).map_err(|_| ClinicalError::validation())?,
            ids,
            clock,
        )
    }

    fn measurement_patient(&self, patient_id: &str) -> Result<(Option<String>, i64)> {
        self.connection.query_row("SELECT birth_date,version FROM patient_profile_view WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND patient_id=?4",params![self.access.context.account_id.as_str(),self.access.context.user_id.as_str(),self.access.context.device_id.as_str(),patient_id],|row|Ok((row.get(0)?,row.get(1)?))).optional().map_err(storage_error)?.ok_or_else(||ClinicalError::new("NOT_FOUND","paciente no disponible"))
    }
}

fn validate_immunization(
    kind: RecordKind,
    name: &str,
    has_encounter: bool,
    texts: &[Option<&str>],
) -> Result<()> {
    validate_present_text(Some(name))?;
    validate_texts(texts)?;

    if kind == RecordKind::AdministeredHere && !has_encounter {
        Err(ClinicalError::validation())
    } else {
        Ok(())
    }
}

fn validate_immunization_extended(
    cvx_code: Option<&str>,
    expiration_date: Option<&str>,
    funding_source: Option<&str>,
) -> Result<()> {
    if let Some(cvx) = cvx_code
        && (cvx.is_empty() || cvx.len() > 6 || !cvx.chars().all(|c| c.is_ascii_digit()))
    {
        return Err(ClinicalError::validation());
    }
    if let Some(exp) = expiration_date
        && chrono::NaiveDate::parse_from_str(exp, "%Y-%m-%d").is_err()
    {
        return Err(ClinicalError::validation());
    }
    if let Some(src) = funding_source
        && !matches!(src, "public" | "private" | "unknown")
    {
        return Err(ClinicalError::validation());
    }
    Ok(())
}

fn measurement_payload(v: &Measurement) -> Value {
    json!({"patientId":v.patient_id,"encounterId":v.encounter_id,"kind":v.kind,"measuredAt":v.measured_at,"capturedAtLocal":v.captured_at_local,"method":v.method,"bodySite":v.body_site,"value":v.value,"systolicValue":v.systolic_value,"diastolicValue":v.diastolic_value,"unit":v.unit})
}

fn immunization_payload(v: &Immunization) -> Value {
    json!({"patientId":v.patient_id,"vaccineName":v.vaccine_name,"occurrenceDate":v.occurrence_date,"encounterId":v.encounter_id,"recordKind":v.record_kind,"sourceType":v.source_type,"productName":v.product_name,"doseDescription":v.dose_description,"lotNumber":v.lot_number,"route":v.route,"bodySite":v.body_site,"locationText":v.location_text,"administratorName":v.administrator_name,"cvxCode":v.cvx_code,"manufacturer":v.manufacturer,"expirationDate":v.expiration_date,"fundingSource":v.funding_source.as_deref().unwrap_or("unknown"),"adverseEventNote":v.adverse_event_note,"contraindicationNote":v.contraindication_note,"capturedAtLocal":v.captured_at_local})
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryReference {
    pub entity_type: String,
    pub entity_id: String,
    pub patient_id: String,
    pub source_section: String,
    pub occurred_at: Option<String>,
    pub date_precision: Option<String>,
    pub version: i64,
    pub record_status: String,
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryPage {
    pub items: Vec<HistoryReference>,
    pub total: usize,
    pub coverage: &'static str,
}

impl ClinicalRecords<'_> {
    pub fn clinical_history(
        &self,
        patient_id: &str,
        sources: Option<&[Section]>,
        page: usize,
        shows: usize,
    ) -> Result<HistoryPage> {
        if page == 0 || !(1..=500).contains(&shows) {
            return Err(ClinicalError::validation());
        }

        // Integrated history emits only published reference types across all
        // twelve sections; dental findings/treatments, templates, care
        // children, results, and attachments never appear as entry types.
        let sections = [
            Section::Profile,
            Section::Conditions,
            Section::Allergies,
            Section::Encounters,
            Section::Notes,
            Section::Measurements,
            Section::Immunizations,
            Section::Antecedents,
            Section::CarePlans,
            Section::DeclaredMedications,
            Section::DiagnosticReports,
            Section::SpecialtyTemplates,
        ];
        let mut items = Vec::new();

        for section in sections {
            if sources.is_some_and(|selected| !selected.contains(&section))
                || self.access.status != crate::components::identity::domain::AccessStatus::Active
                || self.access.clinical_level(section.permission())
                    == crate::components::identity::domain::ClinicalLevel::None
            {
                continue;
            }

            if section == Section::Profile {
                let view = self.read(section, patient_id)?;

                if let Some(state) = view.visible() {
                    items.push(history_reference(section, state)?);
                }
            } else {
                for view in self.list(section, patient_id)? {
                    if let Some(state) = view.visible() {
                        items.push(history_reference(section, state)?);
                    }
                }
            }
        }

        if sources.is_none() && self.access.can_read_clinical_documents() {
            let docs = crate::components::clinical_documents::repository::SqliteClinicalDocumentRepository::list_accepted_for_patient(
                self.connection,
                &self.access.context,
                patient_id,
            )
            .map_err(|_| ClinicalError::new("INTERNAL_ERROR", "almacén de documentos clínicos no disponible"))?;
            for row in docs {
                if row.status
                    == crate::components::clinical_documents::domain::DocumentStatus::Draft
                {
                    continue;
                }
                let occurred_at = row.state.issued_at.or(row.state.issued_date);
                let date_precision = occurred_at.as_deref().map(|date| {
                    match date.len() {
                        4 => "year",
                        7 => "month",
                        10 => "day",
                        _ => "minute",
                    }
                    .into()
                });
                items.push(HistoryReference {
                    entity_type: "clinical_document".into(),
                    entity_id: row.document_id,
                    patient_id: row.patient_id,
                    source_section: "clinical_document".into(),
                    occurred_at,
                    date_precision,
                    version: row.version,
                    record_status: row.status.as_str().into(),
                });
            }
        }

        // AUD-46: include local pediatric physical exams, adolescent assessments,
        // development assessments, and screenings in integrated clinical history.
        if (sources.is_none() || sources.is_some_and(|s| s.contains(&Section::Encounters)))
            && self.access.status == crate::components::identity::domain::AccessStatus::Active
            && self.access.clinical_level(Section::Encounters.permission())
                != crate::components::identity::domain::ClinicalLevel::None
        {
            if let Ok(rows) = self.list_pediatric_physical_exams(patient_id, true) {
                for view in rows {
                    if let Some(s) = view.visible() {
                        items.push(HistoryReference {
                            entity_type: "pediatric_physical_exam".into(),
                            entity_id: s["examId"].as_str().unwrap_or_default().into(),
                            patient_id: patient_id.into(),
                            source_section: "encounters".into(),
                            occurred_at: s["examinedAt"].as_str().map(str::to_owned),
                            date_precision: Some("minute".into()),
                            version: s["version"].as_i64().unwrap_or(1),
                            record_status: s["recordStatus"].as_str().unwrap_or("valid").into(),
                        });
                    }
                }
            }
            if let Ok(rows) = self.list_pediatric_adolescent_assessments(patient_id, true) {
                for view in rows {
                    if let Some(s) = view.visible() {
                        if s["isConfidential"].as_bool() == Some(true)
                            && self.require_owner_role().is_err()
                        {
                            continue;
                        }
                        items.push(HistoryReference {
                            entity_type: "pediatric_adolescent_assessment".into(),
                            entity_id: s["assessmentId"].as_str().unwrap_or_default().into(),
                            patient_id: patient_id.into(),
                            source_section: "encounters".into(),
                            occurred_at: s["assessedAt"].as_str().map(str::to_owned),
                            date_precision: Some("minute".into()),
                            version: s["version"].as_i64().unwrap_or(1),
                            record_status: s["recordStatus"].as_str().unwrap_or("valid").into(),
                        });
                    }
                }
            }
            if let Ok(rows) = self.list_pediatric_development(patient_id, true) {
                for view in rows {
                    if let Some(s) = view.visible() {
                        items.push(HistoryReference {
                            entity_type: "pediatric_development_assessment".into(),
                            entity_id: s["assessmentId"].as_str().unwrap_or_default().into(),
                            patient_id: patient_id.into(),
                            source_section: "encounters".into(),
                            occurred_at: s["assessedAt"].as_str().map(str::to_owned),
                            date_precision: Some("minute".into()),
                            version: s["version"].as_i64().unwrap_or(1),
                            record_status: s["recordStatus"].as_str().unwrap_or("valid").into(),
                        });
                    }
                }
            }
            if let Ok(rows) = self.list_pediatric_screenings(patient_id, true) {
                for view in rows {
                    if let Some(s) = view.visible() {
                        items.push(HistoryReference {
                            entity_type: "pediatric_screening".into(),
                            entity_id: s["screeningId"].as_str().unwrap_or_default().into(),
                            patient_id: patient_id.into(),
                            source_section: "encounters".into(),
                            occurred_at: s["screenedAt"].as_str().map(str::to_owned),
                            date_precision: Some("minute".into()),
                            version: s["version"].as_i64().unwrap_or(1),
                            record_status: s["recordStatus"].as_str().unwrap_or("valid").into(),
                        });
                    }
                }
            }
            if let Ok(rows) = self.list_encounter_diagnoses(patient_id, None, true) {
                let encounter_dates: std::collections::HashMap<String, String> = items
                    .iter()
                    .filter(|h| h.entity_type == "clinical_encounter")
                    .filter_map(|h| Some((h.entity_id.clone(), h.occurred_at.clone()?)))
                    .collect();
                for view in rows {
                    if let Some(s) = view.visible() {
                        let enc_occurred = s["encounterId"]
                            .as_str()
                            .and_then(|eid| encounter_dates.get(eid))
                            .cloned();
                        items.push(HistoryReference {
                            entity_type: "encounter_diagnosis".into(),
                            entity_id: s["diagnosisId"].as_str().unwrap_or_default().into(),
                            patient_id: patient_id.into(),
                            source_section: "encounters".into(),
                            occurred_at: enc_occurred.or_else(|| {
                                s["createdAt"]
                                    .as_str()
                                    .or_else(|| s["updatedAt"].as_str())
                                    .map(str::to_owned)
                            }),
                            date_precision: Some("minute".into()),
                            version: s["version"].as_i64().unwrap_or(1),
                            record_status: s["recordStatus"].as_str().unwrap_or("valid").into(),
                        });
                    }
                }
            }
            if let Ok(rows) = self.list_general_physical_exams(patient_id, true) {
                for view in rows {
                    if let Some(s) = view.visible() {
                        items.push(HistoryReference {
                            entity_type: "general_physical_exam".into(),
                            entity_id: s["examId"].as_str().unwrap_or_default().into(),
                            patient_id: patient_id.into(),
                            source_section: "encounters".into(),
                            occurred_at: s["examinedAt"].as_str().map(str::to_owned),
                            date_precision: Some("minute".into()),
                            version: s["version"].as_i64().unwrap_or(1),
                            record_status: s["recordStatus"].as_str().unwrap_or("valid").into(),
                        });
                    }
                }
            }
            if let Ok(rows) = self.list_encounter_addenda(patient_id, None, false) {
                for view in rows {
                    if let Some(s) = view.visible() {
                        items.push(HistoryReference {
                            entity_type: "clinical_encounter_addendum".into(),
                            entity_id: s["addendumId"].as_str().unwrap_or_default().into(),
                            patient_id: patient_id.into(),
                            source_section: "encounters".into(),
                            occurred_at: s["createdAt"].as_str().map(str::to_owned),
                            date_precision: Some("instant".into()),
                            version: s["version"].as_i64().unwrap_or(1),
                            record_status: "valid".into(),
                        });
                    }
                }
            }
        }

        items.sort_by(|a, b| {
            b.occurred_at
                .cmp(&a.occurred_at)
                .then_with(|| a.entity_id.cmp(&b.entity_id))
        });
        let total = items.len();
        let start = (page - 1).saturating_mul(shows);

        Ok(HistoryPage {
            items: items.into_iter().skip(start).take(shows).collect(),
            total,
            coverage: "current_local",
        })
    }
}

fn history_reference(section: Section, state: &Value) -> Result<HistoryReference> {
    let id_field = match section {
        Section::Profile => "patientId",
        Section::Conditions => "conditionId",
        Section::Allergies => "allergyId",
        Section::Encounters => "encounterId",
        Section::Notes => "noteId",
        Section::Measurements => "measurementId",
        Section::Immunizations => "immunizationId",
        Section::Antecedents => "antecedentId",
        Section::DeclaredMedications => "medicationId",
        Section::CarePlans => "planId",
        Section::DiagnosticReports => "reportId",
        Section::SpecialtyTemplates => "recordId",
    };
    let entity_id = state[id_field]
        .as_str()
        .ok_or_else(ClinicalError::validation)?
        .to_owned();
    let patient_id = state["patientId"]
        .as_str()
        .ok_or_else(ClinicalError::validation)?
        .to_owned();
    let occurred_at = state[match section {
        Section::Profile => "ageAsOf",
        Section::Conditions => "onsetDate",
        Section::Allergies => "onsetDate",
        Section::Encounters => "occurredAt",
        Section::Notes => "capturedAtLocal",
        Section::Measurements => "measuredAt",
        Section::Immunizations => "occurrenceDate",
        Section::Antecedents => "occurrenceDate",
        Section::DeclaredMedications => "startDate",
        Section::CarePlans => "startDate",
        Section::DiagnosticReports => "issuedDate",
        Section::SpecialtyTemplates => "recordedAt",
    }]
    .as_str()
    .map(str::to_owned);
    let record_status = state[match section {
        Section::Conditions | Section::Allergies => "verificationStatus",
        _ => "recordStatus",
    }]
    .as_str()
    .unwrap_or("valid")
    .to_owned();

    Ok(HistoryReference {
        entity_type: entity_type(section).into(),
        entity_id,
        patient_id,
        source_section: match section {
            Section::Profile => "profile",
            Section::Conditions => "conditions",
            Section::Allergies => "allergies",
            Section::Encounters => "encounters",
            Section::Notes => "notes",
            Section::Measurements => "measurements",
            Section::Immunizations => "immunizations",
            Section::Antecedents => "antecedents",
            Section::DeclaredMedications => "declared_medication",
            Section::CarePlans => "care_plan",
            Section::DiagnosticReports => "diagnostic_report",
            Section::SpecialtyTemplates => "specialty_record",
        }
        .into(),
        date_precision: occurred_at.as_deref().map(|date| {
            match date.len() {
                4 => "year",
                7 => "month",
                10 => "day",
                _ => "minute",
            }
            .into()
        }),
        occurred_at,
        version: state["version"].as_i64().unwrap_or(0),
        record_status,
    })
}
