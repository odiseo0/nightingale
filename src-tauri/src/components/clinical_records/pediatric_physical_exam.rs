//! Structured pediatric physical exam by age stage (D49, R17).
//! All items default explicitly to `not_examined`; notes are rejected when
//! their paired system status is `not_examined`. At most one active exam per
//! `encounter_id` is allowed.
use super::application::{
    ClinicalRecords, EditBase, EntityView, Mutation, MutationOutcome, Section, apply_patch,
    next_version,
};
use super::domain::{ClinicalError, RecordStatus, Result, validate_instant, validate_present_text};
use crate::components::identity::domain::ClinicalLevel;
pub use crate::components::sync::adapters::remote_models::{
    AnteriorFontanelleStatus, MeningealSignsStatus, OrtolaniBarlowStatus, PhysicalExamAgeStage,
    PrimitiveReflexStatus, SystemExamStatus,
};
use crate::shared_kernel::{Clock, IdGenerator};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PediatricPhysicalExam {
    pub exam_id: String,
    pub patient_id: String,
    pub encounter_id: Option<String>,
    pub examined_at: String,
    #[serde(default)]
    pub captured_at_local: Option<String>,
    #[serde(default)]
    pub age_stage: Option<PhysicalExamAgeStage>,
    #[serde(default)]
    pub general_appearance_status: SystemExamStatus,
    #[serde(default)]
    pub general_appearance_note: Option<String>,
    #[serde(default)]
    pub skin_status: SystemExamStatus,
    #[serde(default)]
    pub skin_note: Option<String>,
    #[serde(default)]
    pub head_ent_status: SystemExamStatus,
    #[serde(default)]
    pub head_ent_note: Option<String>,
    #[serde(default)]
    pub cardiopulmonary_status: SystemExamStatus,
    #[serde(default)]
    pub cardiopulmonary_note: Option<String>,
    #[serde(default)]
    pub abdomen_status: SystemExamStatus,
    #[serde(default)]
    pub abdomen_note: Option<String>,
    #[serde(default)]
    pub genitourinary_status: SystemExamStatus,
    #[serde(default)]
    pub genitourinary_note: Option<String>,
    #[serde(default)]
    pub musculoskeletal_status: SystemExamStatus,
    #[serde(default)]
    pub musculoskeletal_note: Option<String>,
    #[serde(default)]
    pub neurological_status: SystemExamStatus,
    #[serde(default)]
    pub neurological_note: Option<String>,
    #[serde(default)]
    pub anterior_fontanelle_status: AnteriorFontanelleStatus,
    #[serde(default)]
    pub ortolani_barlow_status: OrtolaniBarlowStatus,
    #[serde(default)]
    pub meningeal_signs_status: MeningealSignsStatus,
    #[serde(default)]
    pub reflex_rooting_status: PrimitiveReflexStatus,
    #[serde(default)]
    pub reflex_sucking_status: PrimitiveReflexStatus,
    #[serde(default)]
    pub reflex_moro_status: PrimitiveReflexStatus,
    #[serde(default)]
    pub reflex_palmar_grasp_status: PrimitiveReflexStatus,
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
pub struct NewPediatricPhysicalExam {
    pub patient_id: String,
    pub encounter_id: Option<String>,
    pub examined_at: Option<String>,
    #[serde(default)]
    pub captured_at_local: Option<String>,
    #[serde(default)]
    pub age_stage: Option<PhysicalExamAgeStage>,
    #[serde(default)]
    pub general_appearance_status: SystemExamStatus,
    #[serde(default)]
    pub general_appearance_note: Option<String>,
    #[serde(default)]
    pub skin_status: SystemExamStatus,
    #[serde(default)]
    pub skin_note: Option<String>,
    #[serde(default)]
    pub head_ent_status: SystemExamStatus,
    #[serde(default)]
    pub head_ent_note: Option<String>,
    #[serde(default)]
    pub cardiopulmonary_status: SystemExamStatus,
    #[serde(default)]
    pub cardiopulmonary_note: Option<String>,
    #[serde(default)]
    pub abdomen_status: SystemExamStatus,
    #[serde(default)]
    pub abdomen_note: Option<String>,
    #[serde(default)]
    pub genitourinary_status: SystemExamStatus,
    #[serde(default)]
    pub genitourinary_note: Option<String>,
    #[serde(default)]
    pub musculoskeletal_status: SystemExamStatus,
    #[serde(default)]
    pub musculoskeletal_note: Option<String>,
    #[serde(default)]
    pub neurological_status: SystemExamStatus,
    #[serde(default)]
    pub neurological_note: Option<String>,
    #[serde(default)]
    pub anterior_fontanelle_status: AnteriorFontanelleStatus,
    #[serde(default)]
    pub ortolani_barlow_status: OrtolaniBarlowStatus,
    #[serde(default)]
    pub meningeal_signs_status: MeningealSignsStatus,
    #[serde(default)]
    pub reflex_rooting_status: PrimitiveReflexStatus,
    #[serde(default)]
    pub reflex_sucking_status: PrimitiveReflexStatus,
    #[serde(default)]
    pub reflex_moro_status: PrimitiveReflexStatus,
    #[serde(default)]
    pub reflex_palmar_grasp_status: PrimitiveReflexStatus,
    #[serde(default)]
    pub summary_notes: Option<String>,
}

fn draft<T: Serialize>(value: &T) -> Result<Value> {
    serde_json::to_value(value).map_err(|_| ClinicalError::validation())
}

fn exam_not_found() -> ClinicalError {
    ClinicalError::new("NOT_FOUND", "el examen físico pediátrico no está disponible")
}

fn validate_text_len(value: Option<&str>, max_len: usize) -> Result<()> {
    validate_present_text(value)?;
    if value.is_some_and(|text| text.chars().count() > max_len) {
        return Err(ClinicalError::validation());
    }
    Ok(())
}

fn validate_system(status: SystemExamStatus, note: Option<&str>) -> Result<()> {
    if status == SystemExamStatus::NotExamined && note.is_some() {
        return Err(ClinicalError::new(
            "VALIDATION_ERROR",
            "no puede agregar notas a un sistema marcado como 'No examinado'",
        ));
    }
    validate_text_len(note, 1000)
}

fn validate_exam(exam: &PediatricPhysicalExam) -> Result<()> {
    validate_instant(&exam.examined_at)?;
    if let Some(captured) = exam.captured_at_local.as_deref() {
        validate_instant(captured)?;
    }
    validate_system(
        exam.general_appearance_status,
        exam.general_appearance_note.as_deref(),
    )?;
    validate_system(exam.skin_status, exam.skin_note.as_deref())?;
    validate_system(exam.head_ent_status, exam.head_ent_note.as_deref())?;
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
        exam.musculoskeletal_status,
        exam.musculoskeletal_note.as_deref(),
    )?;
    validate_system(exam.neurological_status, exam.neurological_note.as_deref())?;
    validate_text_len(exam.summary_notes.as_deref(), 2000)?;
    validate_text_len(exam.correction_reason.as_deref(), 500)?;
    Ok(())
}

fn exam_payload(item: &PediatricPhysicalExam) -> Value {
    json!({
        "patientId": item.patient_id,
        "encounterId": item.encounter_id,
        "examinedAt": item.examined_at,
        "capturedAtLocal": item.captured_at_local,
        "ageStage": item.age_stage,
        "generalAppearanceStatus": item.general_appearance_status,
        "generalAppearanceNote": item.general_appearance_note,
        "skinStatus": item.skin_status,
        "skinNote": item.skin_note,
        "headEntStatus": item.head_ent_status,
        "headEntNote": item.head_ent_note,
        "cardiopulmonaryStatus": item.cardiopulmonary_status,
        "cardiopulmonaryNote": item.cardiopulmonary_note,
        "abdomenStatus": item.abdomen_status,
        "abdomenNote": item.abdomen_note,
        "genitourinaryStatus": item.genitourinary_status,
        "genitourinaryNote": item.genitourinary_note,
        "musculoskeletalStatus": item.musculoskeletal_status,
        "musculoskeletalNote": item.musculoskeletal_note,
        "neurologicalStatus": item.neurological_status,
        "neurologicalNote": item.neurological_note,
        "anteriorFontanelleStatus": item.anterior_fontanelle_status,
        "ortolaniBarlowStatus": item.ortolani_barlow_status,
        "meningealSignsStatus": item.meningeal_signs_status,
        "reflexRootingStatus": item.reflex_rooting_status,
        "reflexSuckingStatus": item.reflex_sucking_status,
        "reflexMoroStatus": item.reflex_moro_status,
        "reflexPalmarGraspStatus": item.reflex_palmar_grasp_status,
        "summaryNotes": item.summary_notes,
    })
}

impl ClinicalRecords<'_> {
    pub fn pediatric_physical_exam_view(&self, exam_id: &str) -> Result<EntityView> {
        self.authorize(Section::Encounters, ClinicalLevel::Read)?;
        super::application::read_entity_kind(
            self.connection,
            &self.access.context,
            "clinical_pediatric_physical_exam_view",
            "pediatric_physical_exam",
            exam_id,
        )
    }

    fn visible_physical_exam(&self, exam_id: &str) -> Result<PediatricPhysicalExam> {
        self.pediatric_physical_exam_view(exam_id)?
            .visible()
            .cloned()
            .map(|state| serde_json::from_value(state).map_err(|_| ClinicalError::validation()))
            .transpose()?
            .ok_or_else(exam_not_found)
    }

    pub fn list_pediatric_physical_exams(
        &self,
        patient_id: &str,
        include_invalidated: bool,
    ) -> Result<Vec<EntityView>> {
        self.authorize(Section::Encounters, ClinicalLevel::Read)?;
        let view = super::adapters::outbound::stage_three_view("pediatric_physical_exam")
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
            let entity_view = self.pediatric_physical_exam_view(&id)?;
            if let Some(state) = entity_view.visible() {
                let parsed: PediatricPhysicalExam = serde_json::from_value(state.clone())
                    .map_err(|_| ClinicalError::validation())?;
                if include_invalidated || parsed.record_status == RecordStatus::Valid {
                    results.push(entity_view);
                }
            }
        }
        Ok(results)
    }

    pub fn record_pediatric_physical_exam(
        &mut self,
        input: NewPediatricPhysicalExam,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        self.authorize(Section::Encounters, ClinicalLevel::ReadWrite)?;
        self.require_pediatrics_enabled()?;
        if let Some(encounter_id) = input.encounter_id.as_deref() {
            let existing = self.list_pediatric_physical_exams(&input.patient_id, false)?;
            let duplicate = existing.iter().any(|view| {
                view.visible()
                    .and_then(|s| s["encounterId"].as_str())
                    .is_some_and(|eid| eid == encounter_id)
            });
            if duplicate {
                return Err(ClinicalError::new(
                    "CONFLICT",
                    "ya existe un examen físico pediátrico activo para esta atención",
                ));
            }
        }
        let examined_at = input
            .examined_at
            .unwrap_or_else(|| chrono::DateTime::<chrono::Utc>::from(clock.now()).to_rfc3339());
        let id = ids.new_id().to_string();
        let now = super::domain::now_rfc3339(clock);
        let item = PediatricPhysicalExam {
            exam_id: id.clone(),
            patient_id: input.patient_id,
            encounter_id: input.encounter_id,
            examined_at,
            captured_at_local: input.captured_at_local,
            age_stage: input.age_stage,
            general_appearance_status: input.general_appearance_status,
            general_appearance_note: input.general_appearance_note,
            skin_status: input.skin_status,
            skin_note: input.skin_note,
            head_ent_status: input.head_ent_status,
            head_ent_note: input.head_ent_note,
            cardiopulmonary_status: input.cardiopulmonary_status,
            cardiopulmonary_note: input.cardiopulmonary_note,
            abdomen_status: input.abdomen_status,
            abdomen_note: input.abdomen_note,
            genitourinary_status: input.genitourinary_status,
            genitourinary_note: input.genitourinary_note,
            musculoskeletal_status: input.musculoskeletal_status,
            musculoskeletal_note: input.musculoskeletal_note,
            neurological_status: input.neurological_status,
            neurological_note: input.neurological_note,
            anterior_fontanelle_status: input.anterior_fontanelle_status,
            ortolani_barlow_status: input.ortolani_barlow_status,
            meningeal_signs_status: input.meningeal_signs_status,
            reflex_rooting_status: input.reflex_rooting_status,
            reflex_sucking_status: input.reflex_sucking_status,
            reflex_moro_status: input.reflex_moro_status,
            reflex_palmar_grasp_status: input.reflex_palmar_grasp_status,
            summary_notes: input.summary_notes,
            record_status: RecordStatus::Valid,
            correction_reason: None,
            created_at: Some(now.clone()),
            updated_at: Some(now),
            version: 1,
        };
        validate_exam(&item)?;
        let depends_on = self.validate_linked_encounter(
            &item.patient_id,
            item.encounter_id.as_deref(),
            false,
        )?;
        self.mutate(
            Mutation {
                section: Section::Encounters,
                action: "RecordPediatricPhysicalExam".into(),
                entity_type: "pediatric_physical_exam".into(),
                entity_id: id,
                patient_id: Some(item.patient_id.clone()),
                review: None,
                depends_on,
                base: None,
                payload: exam_payload(&item),
                draft: draft(&item)?,
            },
            ids,
            clock,
        )
    }

    pub fn update_pediatric_physical_exam(
        &mut self,
        exam_id: &str,
        base: EditBase,
        patch: Value,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        self.require_pediatrics_enabled()?;
        let mut current = self.visible_physical_exam(exam_id)?;
        if current.record_status != RecordStatus::Valid {
            return Err(ClinicalError::validation());
        }
        let before = draft(&current)?;
        let mut state = before.clone();
        let payload = apply_patch(
            &mut state,
            &patch,
            &[
                "examinedAt",
                "capturedAtLocal",
                "ageStage",
                "generalAppearanceStatus",
                "generalAppearanceNote",
                "skinStatus",
                "skinNote",
                "headEntStatus",
                "headEntNote",
                "cardiopulmonaryStatus",
                "cardiopulmonaryNote",
                "abdomenStatus",
                "abdomenNote",
                "genitourinaryStatus",
                "genitourinaryNote",
                "musculoskeletalStatus",
                "musculoskeletalNote",
                "neurologicalStatus",
                "neurologicalNote",
                "anteriorFontanelleStatus",
                "ortolaniBarlowStatus",
                "meningealSignsStatus",
                "reflexRootingStatus",
                "reflexSuckingStatus",
                "reflexMoroStatus",
                "reflexPalmarGraspStatus",
                "summaryNotes",
                "correctionReason",
            ],
            &[
                "examinedAt",
                "generalAppearanceStatus",
                "skinStatus",
                "headEntStatus",
                "cardiopulmonaryStatus",
                "abdomenStatus",
                "genitourinaryStatus",
                "musculoskeletalStatus",
                "neurologicalStatus",
                "anteriorFontanelleStatus",
                "ortolaniBarlowStatus",
                "meningealSignsStatus",
                "reflexRootingStatus",
                "reflexSuckingStatus",
                "reflexMoroStatus",
                "reflexPalmarGraspStatus",
            ],
        )?;
        if state == before {
            return Ok(MutationOutcome::NoChanges);
        }
        current = serde_json::from_value(state).map_err(|_| ClinicalError::validation())?;
        validate_exam(&current)?;
        current.updated_at = Some(super::domain::now_rfc3339(clock));
        current.version = next_version(current.version, &Some(base.clone()))?;
        self.mutate(
            Mutation {
                section: Section::Encounters,
                action: "UpdatePediatricPhysicalExam".into(),
                entity_type: "pediatric_physical_exam".into(),
                entity_id: exam_id.to_owned(),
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

    pub fn invalidate_pediatric_physical_exam(
        &mut self,
        exam_id: &str,
        base: EditBase,
        correction_reason: Option<String>,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        self.require_pediatrics_enabled()?;
        let mut current = self.visible_physical_exam(exam_id)?;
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
                action: "InvalidatePediatricPhysicalExam".into(),
                entity_type: "pediatric_physical_exam".into(),
                entity_id: exam_id.to_owned(),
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
