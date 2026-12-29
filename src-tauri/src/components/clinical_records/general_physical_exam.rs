//! Examen físico adulto por 8 sistemas (`general_physical_exams`).
//! La captura y edición exigen modo Medicina General (`enabled_specialty_modules`
//! vacío); la lectura y anulación se conservan para historial `D31`.
//! Todos los sistemas inician explícitamente en `not_examined`.
use super::application::{
    ClinicalRecords, EditBase, EntityView, Mutation, MutationOutcome, Section, apply_patch,
    next_version,
};
use super::domain::{ClinicalError, RecordStatus, Result, validate_instant, validate_present_text};
use crate::components::identity::domain::ClinicalLevel;
pub use crate::components::sync::adapters::remote_models::GeneralSystemExamStatus;
use crate::shared_kernel::{Clock, IdGenerator};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GeneralPhysicalExam {
    pub exam_id: String,
    pub patient_id: String,
    pub encounter_id: Option<String>,
    pub examined_at: String,
    #[serde(default)]
    pub captured_at_local: Option<String>,
    #[serde(default)]
    pub general_appearance_status: GeneralSystemExamStatus,
    #[serde(default)]
    pub general_appearance_note: Option<String>,
    #[serde(default)]
    pub head_ent_status: GeneralSystemExamStatus,
    #[serde(default)]
    pub head_ent_note: Option<String>,
    #[serde(default)]
    pub neck_thyroid_status: GeneralSystemExamStatus,
    #[serde(default)]
    pub neck_thyroid_note: Option<String>,
    #[serde(default)]
    pub cardiopulmonary_status: GeneralSystemExamStatus,
    #[serde(default)]
    pub cardiopulmonary_note: Option<String>,
    #[serde(default)]
    pub abdomen_status: GeneralSystemExamStatus,
    #[serde(default)]
    pub abdomen_note: Option<String>,
    #[serde(default)]
    pub genitourinary_status: GeneralSystemExamStatus,
    #[serde(default)]
    pub genitourinary_note: Option<String>,
    #[serde(default)]
    pub musculoskeletal_extremities_status: GeneralSystemExamStatus,
    #[serde(default)]
    pub musculoskeletal_extremities_note: Option<String>,
    #[serde(default)]
    pub neurological_skin_status: GeneralSystemExamStatus,
    #[serde(default)]
    pub neurological_skin_note: Option<String>,
    #[serde(default)]
    pub summary_notes: Option<String>,
    pub record_status: RecordStatus,
    pub correction_reason: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub version: i64,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NewGeneralPhysicalExam {
    pub patient_id: String,
    #[serde(default)]
    pub encounter_id: Option<String>,
    #[serde(default)]
    pub examined_at: Option<String>,
    #[serde(default)]
    pub captured_at_local: Option<String>,
    #[serde(default)]
    pub general_appearance_status: GeneralSystemExamStatus,
    #[serde(default)]
    pub general_appearance_note: Option<String>,
    #[serde(default)]
    pub head_ent_status: GeneralSystemExamStatus,
    #[serde(default)]
    pub head_ent_note: Option<String>,
    #[serde(default)]
    pub neck_thyroid_status: GeneralSystemExamStatus,
    #[serde(default)]
    pub neck_thyroid_note: Option<String>,
    #[serde(default)]
    pub cardiopulmonary_status: GeneralSystemExamStatus,
    #[serde(default)]
    pub cardiopulmonary_note: Option<String>,
    #[serde(default)]
    pub abdomen_status: GeneralSystemExamStatus,
    #[serde(default)]
    pub abdomen_note: Option<String>,
    #[serde(default)]
    pub genitourinary_status: GeneralSystemExamStatus,
    #[serde(default)]
    pub genitourinary_note: Option<String>,
    #[serde(default)]
    pub musculoskeletal_extremities_status: GeneralSystemExamStatus,
    #[serde(default)]
    pub musculoskeletal_extremities_note: Option<String>,
    #[serde(default)]
    pub neurological_skin_status: GeneralSystemExamStatus,
    #[serde(default)]
    pub neurological_skin_note: Option<String>,
    #[serde(default)]
    pub summary_notes: Option<String>,
}

fn draft<T: Serialize>(value: &T) -> Result<Value> {
    serde_json::to_value(value).map_err(|_| ClinicalError::validation())
}

fn exam_not_found() -> ClinicalError {
    ClinicalError::new("NOT_FOUND", "el examen físico general no está disponible")
}

fn validate_text_len(value: Option<&str>, max_len: usize) -> Result<()> {
    validate_present_text(value)?;
    if value.is_some_and(|text| text.chars().count() > max_len) {
        return Err(ClinicalError::validation());
    }
    Ok(())
}

fn validate_system(status: GeneralSystemExamStatus, note: Option<&str>) -> Result<()> {
    if status == GeneralSystemExamStatus::NotExamined && note.is_some() {
        return Err(ClinicalError::new(
            "VALIDATION_ERROR",
            "no puede agregar notas a un sistema marcado como 'No examinado'",
        ));
    }
    validate_text_len(note, 1000)
}

fn validate_exam(exam: &GeneralPhysicalExam, now: chrono::DateTime<chrono::Utc>) -> Result<()> {
    super::encounter_diagnosis::validate_canonical_uuid_v7(&exam.patient_id, "el paciente")?;
    if let Some(eid) = exam.encounter_id.as_deref() {
        super::encounter_diagnosis::validate_canonical_uuid_v7(eid, "la atención")?;
    }
    validate_instant(&exam.examined_at)?;
    let examined_dt = chrono::DateTime::parse_from_rfc3339(&exam.examined_at)
        .map_err(|_| ClinicalError::validation())?
        .with_timezone(&chrono::Utc);
    if examined_dt > now {
        return Err(ClinicalError::new(
            "VALIDATION_ERROR",
            "la fecha del examen físico no puede estar en el futuro",
        ));
    }
    if let Some(captured) = exam.captured_at_local.as_deref() {
        validate_instant(captured)?;
    }
    validate_system(
        exam.general_appearance_status,
        exam.general_appearance_note.as_deref(),
    )?;
    validate_system(exam.head_ent_status, exam.head_ent_note.as_deref())?;
    validate_system(exam.neck_thyroid_status, exam.neck_thyroid_note.as_deref())?;
    validate_system(
        exam.cardiopulmonary_status,
        exam.cardiopulmonary_note.as_deref(),
    )?;
    validate_system(exam.abdomen_status, exam.abdomen_note.as_deref())?;
    validate_system(
        exam.genitourinary_status,
        exam.genitourinary_note.as_deref(),
    )?;
    validate_system(
        exam.musculoskeletal_extremities_status,
        exam.musculoskeletal_extremities_note.as_deref(),
    )?;
    validate_system(
        exam.neurological_skin_status,
        exam.neurological_skin_note.as_deref(),
    )?;
    validate_text_len(exam.summary_notes.as_deref(), 2000)?;
    validate_text_len(exam.correction_reason.as_deref(), 500)?;
    Ok(())
}

fn exam_payload(item: &GeneralPhysicalExam) -> Value {
    json!({
        "patientId": item.patient_id,
        "encounterId": item.encounter_id,
        "examinedAt": item.examined_at,
        "capturedAtLocal": item.captured_at_local,
        "generalAppearanceStatus": item.general_appearance_status,
        "generalAppearanceNote": item.general_appearance_note,
        "headEntStatus": item.head_ent_status,
        "headEntNote": item.head_ent_note,
        "neckThyroidStatus": item.neck_thyroid_status,
        "neckThyroidNote": item.neck_thyroid_note,
        "cardiopulmonaryStatus": item.cardiopulmonary_status,
        "cardiopulmonaryNote": item.cardiopulmonary_note,
        "abdomenStatus": item.abdomen_status,
        "abdomenNote": item.abdomen_note,
        "genitourinaryStatus": item.genitourinary_status,
        "genitourinaryNote": item.genitourinary_note,
        "musculoskeletalExtremitiesStatus": item.musculoskeletal_extremities_status,
        "musculoskeletalExtremitiesNote": item.musculoskeletal_extremities_note,
        "neurologicalSkinStatus": item.neurological_skin_status,
        "neurologicalSkinNote": item.neurological_skin_note,
        "summaryNotes": item.summary_notes,
    })
}

const PATCHABLE_FIELDS: &[&str] = &[
    "examinedAt",
    "capturedAtLocal",
    "generalAppearanceStatus",
    "generalAppearanceNote",
    "headEntStatus",
    "headEntNote",
    "neckThyroidStatus",
    "neckThyroidNote",
    "cardiopulmonaryStatus",
    "cardiopulmonaryNote",
    "abdomenStatus",
    "abdomenNote",
    "genitourinaryStatus",
    "genitourinaryNote",
    "musculoskeletalExtremitiesStatus",
    "musculoskeletalExtremitiesNote",
    "neurologicalSkinStatus",
    "neurologicalSkinNote",
    "summaryNotes",
    "correctionReason",
];

const NON_NULLABLE_FIELDS: &[&str] = &[
    "examinedAt",
    "generalAppearanceStatus",
    "headEntStatus",
    "neckThyroidStatus",
    "cardiopulmonaryStatus",
    "abdomenStatus",
    "genitourinaryStatus",
    "musculoskeletalExtremitiesStatus",
    "neurologicalSkinStatus",
];

impl ClinicalRecords<'_> {
    pub fn general_physical_exam_view(&self, exam_id: &str) -> Result<EntityView> {
        self.authorize(Section::Encounters, ClinicalLevel::Read)?;
        super::application::read_entity_kind(
            self.connection,
            &self.access.context,
            "clinical_general_physical_exam_view",
            "general_physical_exam",
            exam_id,
        )
    }

    fn visible_general_physical_exam(&self, exam_id: &str) -> Result<GeneralPhysicalExam> {
        self.general_physical_exam_view(exam_id)?
            .visible()
            .cloned()
            .map(|state| serde_json::from_value(state).map_err(|_| ClinicalError::validation()))
            .transpose()?
            .ok_or_else(exam_not_found)
    }

    pub fn list_general_physical_exams(
        &self,
        patient_id: &str,
        include_invalidated: bool,
    ) -> Result<Vec<EntityView>> {
        self.authorize(Section::Encounters, ClinicalLevel::Read)?;
        let view = super::adapters::outbound::stage_three_view("general_physical_exam")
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
            let entity_view = self.general_physical_exam_view(&id)?;
            if let Some(state) = entity_view.visible() {
                let parsed: GeneralPhysicalExam = serde_json::from_value(state.clone())
                    .map_err(|_| ClinicalError::validation())?;
                if include_invalidated || parsed.record_status == RecordStatus::Valid {
                    results.push(entity_view);
                }
            }
        }
        Ok(results)
    }

    pub fn capture_general_physical_exam(
        &mut self,
        input: NewGeneralPhysicalExam,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        self.authorize(Section::Encounters, ClinicalLevel::ReadWrite)?;
        let modules = super::adapters::outbound::read_account_specialty_modules(
            self.connection,
            &self.access.context,
        )?;
        if !modules.is_empty() {
            return Err(ClinicalError::new(
                "SPECIALTY_MODULE_DISABLED",
                "el examen físico general solo se captura en modo Medicina General",
            ));
        }
        if let Some(encounter_id) = input.encounter_id.as_deref() {
            let existing = self.list_general_physical_exams(&input.patient_id, false)?;
            let duplicate = existing.iter().any(|view| {
                view.visible()
                    .and_then(|s| s["encounterId"].as_str())
                    .is_some_and(|eid| eid == encounter_id)
            });
            if duplicate {
                return Err(ClinicalError::new(
                    "DUPLICATE_ENCOUNTER_EXAM",
                    "ya existe un examen físico general activo para esta atención",
                ));
            }
        }
        let depends_on = self.validate_linked_open_encounter(
            &input.patient_id,
            input.encounter_id.as_deref(),
            false,
        )?;
        let now_dt = chrono::DateTime::<chrono::Utc>::from(clock.now());
        let now = now_dt.to_rfc3339();
        let examined_at = input.examined_at.unwrap_or_else(|| now.clone());
        let id = ids.new_id().to_string();
        let item = GeneralPhysicalExam {
            exam_id: id.clone(),
            patient_id: input.patient_id,
            encounter_id: input.encounter_id,
            examined_at,
            captured_at_local: input.captured_at_local,
            general_appearance_status: input.general_appearance_status,
            general_appearance_note: input.general_appearance_note,
            head_ent_status: input.head_ent_status,
            head_ent_note: input.head_ent_note,
            neck_thyroid_status: input.neck_thyroid_status,
            neck_thyroid_note: input.neck_thyroid_note,
            cardiopulmonary_status: input.cardiopulmonary_status,
            cardiopulmonary_note: input.cardiopulmonary_note,
            abdomen_status: input.abdomen_status,
            abdomen_note: input.abdomen_note,
            genitourinary_status: input.genitourinary_status,
            genitourinary_note: input.genitourinary_note,
            musculoskeletal_extremities_status: input.musculoskeletal_extremities_status,
            musculoskeletal_extremities_note: input.musculoskeletal_extremities_note,
            neurological_skin_status: input.neurological_skin_status,
            neurological_skin_note: input.neurological_skin_note,
            summary_notes: input.summary_notes,
            record_status: RecordStatus::Valid,
            correction_reason: None,
            created_at: now.clone(),
            updated_at: now,
            version: 1,
        };
        validate_exam(&item, now_dt)?;
        let payload = exam_payload(&item);
        let draft_val = draft(&item)?;
        self.mutate(
            Mutation {
                section: Section::Encounters,
                action: "CaptureGeneralPhysicalExam".into(),
                entity_type: "general_physical_exam".into(),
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

    pub fn update_general_physical_exam(
        &mut self,
        id: &str,
        base: EditBase,
        patch: Value,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        self.authorize(Section::Encounters, ClinicalLevel::ReadWrite)?;
        let modules = super::adapters::outbound::read_account_specialty_modules(
            self.connection,
            &self.access.context,
        )?;
        if !modules.is_empty() {
            return Err(ClinicalError::new(
                "SPECIALTY_MODULE_DISABLED",
                "el examen físico general solo se edita en modo Medicina General",
            ));
        }
        let current = self.visible_general_physical_exam(id)?;
        if let Some(eid) = current.encounter_id.as_deref() {
            self.ensure_encounter_open_and_valid(eid)?;
        }
        if current.record_status == RecordStatus::EnteredInError {
            return Err(ClinicalError::new(
                "INVALID_STATE_TRANSITION",
                "no se puede editar un examen físico anulado",
            ));
        }
        let mut normalized_patch = patch;
        if let Some(obj) = normalized_patch.as_object_mut() {
            let text_keys = [
                "generalAppearanceNote",
                "headEntNote",
                "neckThyroidNote",
                "cardiopulmonaryNote",
                "abdomenNote",
                "genitourinaryNote",
                "musculoskeletalExtremitiesNote",
                "neurologicalSkinNote",
                "summaryNotes",
                "correctionReason",
            ];
            for key in text_keys {
                if let Some(Value::String(raw)) = obj.get(key).cloned() {
                    validate_present_text(Some(&raw))?;
                    obj.insert(key.to_owned(), Value::String(raw.trim().to_owned()));
                }
            }
        }
        let mut state = draft(&current)?;
        let payload = apply_patch(
            &mut state,
            &normalized_patch,
            PATCHABLE_FIELDS,
            NON_NULLABLE_FIELDS,
        )?;
        if state == draft(&current)? {
            return Ok(MutationOutcome::NoChanges);
        }
        let mut updated: GeneralPhysicalExam =
            serde_json::from_value(state).map_err(|_| ClinicalError::validation())?;
        let now_dt = chrono::DateTime::<chrono::Utc>::from(clock.now());
        validate_exam(&updated, now_dt)?;
        updated.updated_at = now_dt.to_rfc3339();
        updated.version = next_version(current.version, &Some(base.clone()))?;
        let draft_val = draft(&updated)?;
        self.mutate(
            Mutation {
                section: Section::Encounters,
                action: "UpdateGeneralPhysicalExam".into(),
                entity_type: "general_physical_exam".into(),
                entity_id: id.into(),
                patient_id: Some(updated.patient_id),
                review: None,
                depends_on: vec![],
                base: Some(base),
                payload,
                draft: draft_val,
            },
            ids,
            clock,
        )
    }

    pub fn invalidate_general_physical_exam(
        &mut self,
        id: &str,
        base: EditBase,
        reason: Option<String>,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        self.authorize(Section::Encounters, ClinicalLevel::ReadWrite)?;
        let mut current = self.visible_general_physical_exam(id)?;
        if let Some(eid) = current.encounter_id.as_deref() {
            self.ensure_encounter_not_closed(eid)?;
        }
        if current.record_status == RecordStatus::EnteredInError {
            return Err(ClinicalError::new(
                "INVALID_STATE_TRANSITION",
                "el examen físico ya está anulado",
            ));
        }
        validate_text_len(reason.as_deref(), 500)?;
        let trimmed_reason = reason.map(|s| s.trim().to_owned());
        current.record_status = RecordStatus::EnteredInError;
        current.correction_reason = trimmed_reason.clone();
        current.updated_at = chrono::DateTime::<chrono::Utc>::from(clock.now()).to_rfc3339();
        current.version = next_version(current.version, &Some(base.clone()))?;
        let draft_val = draft(&current)?;
        self.mutate(
            Mutation {
                section: Section::Encounters,
                action: "InvalidateGeneralPhysicalExam".into(),
                entity_type: "general_physical_exam".into(),
                entity_id: id.into(),
                patient_id: Some(current.patient_id),
                review: None,
                depends_on: vec![],
                base: Some(base),
                payload: json!({ "correctionReason": trimmed_reason }),
                draft: draft_val,
            },
            ids,
            clock,
        )
    }
}
