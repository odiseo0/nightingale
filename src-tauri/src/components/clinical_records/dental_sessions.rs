//! Dental session technical notes by branch and external dental lab orders
//! (Fase 3, 3D part 1). Stored strictly in specialty views/outbox and never
//! copied into appointment_histories or administrative search.
use super::application::{
    ClinicalRecords, EditBase, EntityView, Mutation, MutationOutcome, Section, apply_patch,
    next_version,
};
use super::dentistry::{DentalSurface, valid_tooth_fdi};
use super::domain::{
    ClinicalDate, ClinicalError, RecordStatus, Result, validate_instant, validate_present_text,
};
use crate::components::identity::domain::ClinicalLevel;
use crate::shared_kernel::{Clock, IdGenerator};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::HashSet;

pub use crate::components::sync::adapters::remote_models::{
    CementType, DentalBranch, ExtractionComplexity, IsolationKind, LabClinicalStage, LabOrderStatus,
};

fn default_if_null<'de, D, T>(deserializer: D) -> std::result::Result<T, D::Error>
where
    D: serde::Deserializer<'de>,
    T: Default + Deserialize<'de>,
{
    Ok(Option::<T>::deserialize(deserializer)?.unwrap_or_default())
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DentalSessionNote {
    pub session_id: String,
    pub patient_id: String,
    pub encounter_id: Option<String>,
    pub care_plan_id: Option<String>,
    pub session_at: String,
    pub branch: DentalBranch,
    pub teeth_fdi: Vec<i64>,
    pub surfaces: Option<Vec<DentalSurface>>,
    pub anesthesia_technique: Option<String>,
    pub anesthetic_drug: Option<String>,
    pub vasoconstrictor: Option<String>,
    pub anesthesia_carpules: Option<String>,
    pub isolation_kind: Option<IsolationKind>,
    pub adhesive_system: Option<String>,
    pub resin_brand: Option<String>,
    pub resin_shade: Option<String>,
    pub canal_count: Option<i64>,
    pub working_length_mm: Option<String>,
    pub reference_point: Option<String>,
    pub master_apical_file: Option<String>,
    pub irrigant: Option<String>,
    pub obturation_or_medication: Option<String>,
    pub extraction_complexity: Option<ExtractionComplexity>,
    pub suture_material: Option<String>,
    pub suture_removal_due_date: Option<ClinicalDate>,
    pub implant_brand: Option<String>,
    pub implant_diameter_mm: Option<String>,
    pub implant_length_mm: Option<String>,
    pub insertion_torque_ncm: Option<String>,
    pub shade_guide: Option<String>,
    pub cement_type: Option<CementType>,
    pub post_op_bite_precaution: bool,
    pub post_op_extraction_care: bool,
    pub post_op_white_diet: bool,
    pub post_op_notes: Option<String>,
    pub captured_at_local: Option<String>,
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
pub struct NewDentalSessionNote {
    pub patient_id: String,
    pub encounter_id: Option<String>,
    pub care_plan_id: Option<String>,
    pub session_at: String,
    pub branch: DentalBranch,
    pub teeth_fdi: Vec<i64>,
    pub surfaces: Option<Vec<DentalSurface>>,
    pub anesthesia_technique: Option<String>,
    pub anesthetic_drug: Option<String>,
    pub vasoconstrictor: Option<String>,
    pub anesthesia_carpules: Option<String>,
    pub isolation_kind: Option<IsolationKind>,
    pub adhesive_system: Option<String>,
    pub resin_brand: Option<String>,
    pub resin_shade: Option<String>,
    pub canal_count: Option<i64>,
    pub working_length_mm: Option<String>,
    pub reference_point: Option<String>,
    pub master_apical_file: Option<String>,
    pub irrigant: Option<String>,
    pub obturation_or_medication: Option<String>,
    pub extraction_complexity: Option<ExtractionComplexity>,
    pub suture_material: Option<String>,
    pub suture_removal_due_date: Option<ClinicalDate>,
    pub implant_brand: Option<String>,
    pub implant_diameter_mm: Option<String>,
    pub implant_length_mm: Option<String>,
    pub insertion_torque_ncm: Option<String>,
    pub shade_guide: Option<String>,
    pub cement_type: Option<CementType>,
    #[serde(default)]
    pub post_op_bite_precaution: bool,
    #[serde(default)]
    pub post_op_extraction_care: bool,
    #[serde(default)]
    pub post_op_white_diet: bool,
    pub post_op_notes: Option<String>,
    pub captured_at_local: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DentalLabOrder {
    pub order_id: String,
    pub patient_id: String,
    pub encounter_id: Option<String>,
    pub care_plan_id: Option<String>,
    pub appointment_id: Option<String>,
    pub laboratory_name: String,
    pub work_type: String,
    pub teeth_fdi: Vec<i64>,
    pub material: Option<String>,
    pub shade_spec: Option<String>,
    pub bite_registration_note: Option<String>,
    #[serde(default, deserialize_with = "default_if_null")]
    pub clinical_stage: LabClinicalStage,
    #[serde(default, deserialize_with = "default_if_null")]
    pub order_status: LabOrderStatus,
    pub sent_date: Option<ClinicalDate>,
    pub promised_date: Option<ClinicalDate>,
    pub received_date: Option<ClinicalDate>,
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
pub struct NewDentalLabOrder {
    pub patient_id: String,
    pub encounter_id: Option<String>,
    pub care_plan_id: Option<String>,
    pub appointment_id: Option<String>,
    pub laboratory_name: String,
    pub work_type: String,
    pub teeth_fdi: Vec<i64>,
    pub material: Option<String>,
    pub shade_spec: Option<String>,
    pub bite_registration_note: Option<String>,
    #[serde(default = "default_stage")]
    pub clinical_stage: LabClinicalStage,
    #[serde(default = "default_status")]
    pub order_status: LabOrderStatus,
    pub sent_date: Option<ClinicalDate>,
    pub promised_date: Option<ClinicalDate>,
    pub received_date: Option<ClinicalDate>,
    pub notes: Option<String>,
}

fn default_stage() -> LabClinicalStage {
    LabClinicalStage::StructureTryIn
}

fn default_status() -> LabOrderStatus {
    LabOrderStatus::Ordered
}

fn validate_unique_fdi(teeth: &[i64]) -> Result<()> {
    if teeth.is_empty() {
        return Err(ClinicalError::validation());
    }
    let mut seen = HashSet::new();
    for &t in teeth {
        if !valid_tooth_fdi(t) || !seen.insert(t) {
            return Err(ClinicalError::validation());
        }
    }
    Ok(())
}

fn validate_unique_surfaces(surfaces: Option<&[DentalSurface]>) -> Result<()> {
    let Some(items) = surfaces else {
        return Ok(());
    };
    let mut seen = HashSet::new();
    for &s in items {
        if !seen.insert(format!("{s:?}")) {
            return Err(ClinicalError::validation());
        }
    }
    Ok(())
}

fn validate_decimal_range(
    value: Option<&str>,
    min: f64,
    inclusive_min: bool,
    max: f64,
) -> Result<()> {
    let Some(raw) = value else {
        return Ok(());
    };
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(ClinicalError::validation());
    }
    let parsed: f64 = trimmed.parse().map_err(|_| ClinicalError::validation())?;
    if !parsed.is_finite() || parsed > max {
        return Err(ClinicalError::validation());
    }
    if inclusive_min {
        if parsed < min {
            return Err(ClinicalError::validation());
        }
    } else if parsed <= min {
        return Err(ClinicalError::validation());
    }
    Ok(())
}

fn validate_session_note(note: &DentalSessionNote, now: chrono::DateTime<chrono::Utc>) -> Result<()> {
    validate_instant(&note.session_at)?;
    let session_dt = chrono::DateTime::parse_from_rfc3339(&note.session_at)
        .map_err(|_| ClinicalError::validation())?
        .with_timezone(&chrono::Utc);
    if session_dt > now {
        return Err(ClinicalError::validation());
    }
    if let Some(local) = note.captured_at_local.as_deref() {
        validate_instant(local)?;
    }
    validate_unique_fdi(&note.teeth_fdi)?;
    validate_unique_surfaces(note.surfaces.as_deref())?;
    validate_decimal_range(note.anesthesia_carpules.as_deref(), 0.0, false, 20.0)?;
    if note.canal_count.is_some_and(|c| !(1..=8).contains(&c)) {
        return Err(ClinicalError::validation());
    }
    validate_decimal_range(note.working_length_mm.as_deref(), 0.0, false, 50.0)?;
    validate_decimal_range(note.implant_diameter_mm.as_deref(), 0.0, false, 20.0)?;
    validate_decimal_range(note.implant_length_mm.as_deref(), 0.0, false, 40.0)?;
    validate_decimal_range(note.insertion_torque_ncm.as_deref(), 0.0, true, 120.0)?;
    for opt in [
        note.anesthesia_technique.as_deref(),
        note.anesthetic_drug.as_deref(),
        note.vasoconstrictor.as_deref(),
        note.adhesive_system.as_deref(),
        note.resin_brand.as_deref(),
        note.resin_shade.as_deref(),
        note.reference_point.as_deref(),
        note.master_apical_file.as_deref(),
        note.irrigant.as_deref(),
        note.obturation_or_medication.as_deref(),
        note.suture_material.as_deref(),
        note.implant_brand.as_deref(),
        note.shade_guide.as_deref(),
        note.post_op_notes.as_deref(),
        note.correction_reason.as_deref(),
    ] {
        validate_present_text(opt)?;
    }
    Ok(())
}

fn clinical_date_bounds(raw: &str) -> (&str, String) {
    match raw.len() {
        4 => ("", format!("{raw}-12-31")),
        7 => ("", format!("{raw}-31")),
        _ => (raw, raw.to_owned()),
    }
}

fn clinical_date_start(raw: &str) -> String {
    match raw.len() {
        4 => format!("{raw}-01-01"),
        7 => format!("{raw}-01"),
        _ => raw.to_owned(),
    }
}

fn validate_lab_order(order: &DentalLabOrder) -> Result<()> {
    validate_present_text(Some(&order.laboratory_name))?;
    validate_present_text(Some(&order.work_type))?;
    validate_unique_fdi(&order.teeth_fdi)?;
    if let Some(sent) = order.sent_date.as_ref().map(ClinicalDate::as_str) {
        let sent_start = clinical_date_start(sent);
        if let Some(promised) = order.promised_date.as_ref().map(ClinicalDate::as_str)
            && clinical_date_bounds(promised).1 < sent_start
        {
            return Err(ClinicalError::validation());
        }
        if let Some(received) = order.received_date.as_ref().map(ClinicalDate::as_str)
            && clinical_date_bounds(received).1 < sent_start
        {
            return Err(ClinicalError::validation());
        }
    }
    for opt in [
        order.material.as_deref(),
        order.shade_spec.as_deref(),
        order.bite_registration_note.as_deref(),
        order.notes.as_deref(),
        order.correction_reason.as_deref(),
    ] {
        validate_present_text(opt)?;
    }
    Ok(())
}

fn draft<T: Serialize>(value: &T) -> Result<Value> {
    serde_json::to_value(value).map_err(|_| ClinicalError::validation())
}

fn session_not_found() -> ClinicalError {
    ClinicalError::new("NOT_FOUND", "la nota técnica dental no está disponible")
}

fn lab_order_not_found() -> ClinicalError {
    ClinicalError::new(
        "NOT_FOUND",
        "la orden de laboratorio dental no está disponible",
    )
}

impl ClinicalRecords<'_> {
    pub fn dental_session_note_view(&self, session_id: &str) -> Result<EntityView> {
        self.authorize(Section::SpecialtyTemplates, ClinicalLevel::Read)?;
        super::application::read_entity_kind(
            self.connection,
            &self.access.context,
            "clinical_dental_session_note_view",
            "dental_session_note",
            session_id,
        )
    }

    fn visible_session_note(&self, session_id: &str) -> Result<DentalSessionNote> {
        let view = self.dental_session_note_view(session_id)?;
        let raw = view.visible().cloned().ok_or_else(session_not_found)?;
        serde_json::from_value(raw).map_err(|_| ClinicalError::validation())
    }

    pub fn list_dental_session_notes(
        &self,
        patient_id: &str,
        branch: Option<DentalBranch>,
        record_status: Option<RecordStatus>,
    ) -> Result<Vec<EntityView>> {
        self.authorize(Section::SpecialtyTemplates, ClinicalLevel::Read)?;
        let ids = super::adapters::outbound::list_stage_three_ids(
            self.connection,
            &self.access.context,
            super::adapters::outbound::stage_three_view("dental_session_note")
                .ok_or_else(ClinicalError::validation)?,
            Some(patient_id),
            None,
        )?;
        let mut out = Vec::new();
        for id in ids {
            let view = self.dental_session_note_view(&id)?;
            if let Some(visible) = view.visible() {
                if let Some(expected_branch) = branch {
                    let b: DentalBranch = serde_json::from_value(
                        visible.get("branch").cloned().unwrap_or(Value::Null),
                    )
                    .map_err(|_| ClinicalError::validation())?;
                    if b != expected_branch {
                        continue;
                    }
                }
                if let Some(expected_status) = record_status {
                    let s: RecordStatus = serde_json::from_value(
                        visible.get("recordStatus").cloned().unwrap_or(Value::Null),
                    )
                    .map_err(|_| ClinicalError::validation())?;
                    if s != expected_status {
                        continue;
                    }
                }
            }
            out.push(view);
        }
        Ok(out)
    }

    pub fn record_dental_session_note(
        &mut self,
        input: NewDentalSessionNote,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        let id = ids.new_id().to_string();
        let note = DentalSessionNote {
            session_id: id.clone(),
            patient_id: input.patient_id,
            encounter_id: input.encounter_id,
            care_plan_id: input.care_plan_id,
            session_at: input.session_at,
            branch: input.branch,
            teeth_fdi: input.teeth_fdi,
            surfaces: input.surfaces,
            anesthesia_technique: input.anesthesia_technique,
            anesthetic_drug: input.anesthetic_drug,
            vasoconstrictor: input.vasoconstrictor,
            anesthesia_carpules: input.anesthesia_carpules,
            isolation_kind: input.isolation_kind,
            adhesive_system: input.adhesive_system,
            resin_brand: input.resin_brand,
            resin_shade: input.resin_shade,
            canal_count: input.canal_count,
            working_length_mm: input.working_length_mm,
            reference_point: input.reference_point,
            master_apical_file: input.master_apical_file,
            irrigant: input.irrigant,
            obturation_or_medication: input.obturation_or_medication,
            extraction_complexity: input.extraction_complexity,
            suture_material: input.suture_material,
            suture_removal_due_date: input.suture_removal_due_date,
            implant_brand: input.implant_brand,
            implant_diameter_mm: input.implant_diameter_mm,
            implant_length_mm: input.implant_length_mm,
            insertion_torque_ncm: input.insertion_torque_ncm,
            shade_guide: input.shade_guide,
            cement_type: input.cement_type,
            post_op_bite_precaution: input.post_op_bite_precaution,
            post_op_extraction_care: input.post_op_extraction_care,
            post_op_white_diet: input.post_op_white_diet,
            post_op_notes: input.post_op_notes,
            captured_at_local: input.captured_at_local,
            record_status: RecordStatus::Valid,
            correction_reason: None,
            created_at: None,
            updated_at: None,
            version: 1,
        };
        validate_session_note(&note, chrono::DateTime::<chrono::Utc>::from(clock.now()))?;
        let mut depends_on = Vec::new();
        if let Some(dep) =
            self.provisional_dependency_for_section(Section::Encounters, note.encounter_id.as_deref())?
        {
            depends_on.push(dep);
        }
        if let Some(dep) =
            self.provisional_dependency_for_section(Section::CarePlans, note.care_plan_id.as_deref())?
            && !depends_on.contains(&dep)
        {
            depends_on.push(dep);
        }
        let payload = json!({
            "patientId": note.patient_id,
            "encounterId": note.encounter_id,
            "carePlanId": note.care_plan_id,
            "sessionAt": note.session_at,
            "branch": note.branch,
            "teethFdi": note.teeth_fdi,
            "surfaces": note.surfaces,
            "anesthesiaTechnique": note.anesthesia_technique,
            "anestheticDrug": note.anesthetic_drug,
            "vasoconstrictor": note.vasoconstrictor,
            "anesthesiaCarpules": note.anesthesia_carpules,
            "isolationKind": note.isolation_kind,
            "adhesiveSystem": note.adhesive_system,
            "resinBrand": note.resin_brand,
            "resinShade": note.resin_shade,
            "canalCount": note.canal_count,
            "workingLengthMm": note.working_length_mm,
            "referencePoint": note.reference_point,
            "masterApicalFile": note.master_apical_file,
            "irrigant": note.irrigant,
            "obturationOrMedication": note.obturation_or_medication,
            "extractionComplexity": note.extraction_complexity,
            "sutureMaterial": note.suture_material,
            "sutureRemovalDueDate": note.suture_removal_due_date,
            "implantBrand": note.implant_brand,
            "implantDiameterMm": note.implant_diameter_mm,
            "implantLengthMm": note.implant_length_mm,
            "insertionTorqueNcm": note.insertion_torque_ncm,
            "shadeGuide": note.shade_guide,
            "cementType": note.cement_type,
            "postOpBitePrecaution": note.post_op_bite_precaution,
            "postOpExtractionCare": note.post_op_extraction_care,
            "postOpWhiteDiet": note.post_op_white_diet,
            "postOpNotes": note.post_op_notes,
            "capturedAtLocal": note.captured_at_local,
        });
        self.mutate(
            Mutation {
                section: Section::SpecialtyTemplates,
                action: "RecordDentalSessionNote".into(),
                entity_type: "dental_session_note".into(),
                entity_id: id,
                patient_id: Some(note.patient_id.clone()),
                review: None,
                depends_on,
                base: None,
                payload,
                draft: draft(&note)?,
            },
            ids,
            clock,
        )
    }

    pub fn update_dental_session_note(
        &mut self,
        session_id: &str,
        base: EditBase,
        patch: Value,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        let mut note = self.visible_session_note(session_id)?;
        if note.record_status == RecordStatus::EnteredInError {
            return Err(ClinicalError::new(
                "INVALID_STATE_TRANSITION",
                "la nota técnica ya está anulada",
            ));
        }
        let before = draft(&note)?;
        let mut state = before.clone();
        let payload = apply_patch(
            &mut state,
            &patch,
            &[
                "sessionAt",
                "branch",
                "teethFdi",
                "surfaces",
                "anesthesiaTechnique",
                "anestheticDrug",
                "vasoconstrictor",
                "anesthesiaCarpules",
                "isolationKind",
                "adhesiveSystem",
                "resinBrand",
                "resinShade",
                "canalCount",
                "workingLengthMm",
                "referencePoint",
                "masterApicalFile",
                "irrigant",
                "obturationOrMedication",
                "extractionComplexity",
                "sutureMaterial",
                "sutureRemovalDueDate",
                "implantBrand",
                "implantDiameterMm",
                "implantLengthMm",
                "insertionTorqueNcm",
                "shadeGuide",
                "cementType",
                "postOpBitePrecaution",
                "postOpExtractionCare",
                "postOpWhiteDiet",
                "postOpNotes",
                "capturedAtLocal",
                "correctionReason",
            ],
            &[
                "sessionAt",
                "branch",
                "teethFdi",
                "postOpBitePrecaution",
                "postOpExtractionCare",
                "postOpWhiteDiet",
            ],
        )?;
        if state == before {
            return Ok(MutationOutcome::NoChanges);
        }
        note = serde_json::from_value(state).map_err(|_| ClinicalError::validation())?;
        validate_session_note(&note, chrono::DateTime::<chrono::Utc>::from(clock.now()))?;
        note.version = next_version(note.version, &Some(base.clone()))?;
        self.mutate(
            Mutation {
                section: Section::SpecialtyTemplates,
                action: "UpdateDentalSessionNote".into(),
                entity_type: "dental_session_note".into(),
                entity_id: session_id.into(),
                patient_id: Some(note.patient_id.clone()),
                review: None,
                depends_on: vec![],
                base: Some(base),
                payload,
                draft: draft(&note)?,
            },
            ids,
            clock,
        )
    }

    pub fn invalidate_dental_session_note(
        &mut self,
        session_id: &str,
        base: EditBase,
        reason: Option<String>,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        let mut note = self.visible_session_note(session_id)?;
        if note.record_status == RecordStatus::EnteredInError {
            return Err(ClinicalError::new(
                "INVALID_STATE_TRANSITION",
                "la nota técnica ya está anulada",
            ));
        }
        validate_present_text(reason.as_deref())?;
        note.record_status = RecordStatus::EnteredInError;
        note.correction_reason = reason.clone();
        note.version = next_version(note.version, &Some(base.clone()))?;
        self.mutate(
            Mutation {
                section: Section::SpecialtyTemplates,
                action: "InvalidateDentalSessionNote".into(),
                entity_type: "dental_session_note".into(),
                entity_id: session_id.into(),
                patient_id: Some(note.patient_id.clone()),
                review: None,
                depends_on: vec![],
                base: Some(base),
                payload: json!({ "correctionReason": reason }),
                draft: draft(&note)?,
            },
            ids,
            clock,
        )
    }

    pub fn dental_lab_order_view(&self, order_id: &str) -> Result<EntityView> {
        self.authorize(Section::SpecialtyTemplates, ClinicalLevel::Read)?;
        super::application::read_entity_kind(
            self.connection,
            &self.access.context,
            "clinical_dental_lab_order_view",
            "dental_lab_order",
            order_id,
        )
    }

    fn visible_lab_order(&self, order_id: &str) -> Result<DentalLabOrder> {
        let view = self.dental_lab_order_view(order_id)?;
        let raw = view.visible().cloned().ok_or_else(lab_order_not_found)?;
        serde_json::from_value(raw).map_err(|_| ClinicalError::validation())
    }

    pub fn list_dental_lab_orders(
        &self,
        patient_id: &str,
        order_status: Option<LabOrderStatus>,
        clinical_stage: Option<LabClinicalStage>,
        record_status: Option<RecordStatus>,
    ) -> Result<Vec<EntityView>> {
        self.authorize(Section::SpecialtyTemplates, ClinicalLevel::Read)?;
        let ids = super::adapters::outbound::list_stage_three_ids(
            self.connection,
            &self.access.context,
            super::adapters::outbound::stage_three_view("dental_lab_order")
                .ok_or_else(ClinicalError::validation)?,
            Some(patient_id),
            None,
        )?;
        let mut out = Vec::new();
        for id in ids {
            let view = self.dental_lab_order_view(&id)?;
            if let Some(visible) = view.visible() {
                if let Some(expected_order_status) = order_status {
                    let s: LabOrderStatus = serde_json::from_value(
                        visible.get("orderStatus").cloned().unwrap_or(Value::Null),
                    )
                    .map_err(|_| ClinicalError::validation())?;
                    if s != expected_order_status {
                        continue;
                    }
                }
                if let Some(expected_stage) = clinical_stage {
                    let st: LabClinicalStage = serde_json::from_value(
                        visible.get("clinicalStage").cloned().unwrap_or(Value::Null),
                    )
                    .map_err(|_| ClinicalError::validation())?;
                    if st != expected_stage {
                        continue;
                    }
                }
                if let Some(expected_record_status) = record_status {
                    let rs: RecordStatus = serde_json::from_value(
                        visible.get("recordStatus").cloned().unwrap_or(Value::Null),
                    )
                    .map_err(|_| ClinicalError::validation())?;
                    if rs != expected_record_status {
                        continue;
                    }
                }
            }
            out.push(view);
        }
        Ok(out)
    }

    pub fn create_dental_lab_order(
        &mut self,
        input: NewDentalLabOrder,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        let id = ids.new_id().to_string();
        let order = DentalLabOrder {
            order_id: id.clone(),
            patient_id: input.patient_id,
            encounter_id: input.encounter_id,
            care_plan_id: input.care_plan_id,
            appointment_id: input.appointment_id,
            laboratory_name: input.laboratory_name,
            work_type: input.work_type,
            teeth_fdi: input.teeth_fdi,
            material: input.material,
            shade_spec: input.shade_spec,
            bite_registration_note: input.bite_registration_note,
            clinical_stage: input.clinical_stage,
            order_status: input.order_status,
            sent_date: input.sent_date,
            promised_date: input.promised_date,
            received_date: input.received_date,
            notes: input.notes,
            record_status: RecordStatus::Valid,
            correction_reason: None,
            created_at: None,
            updated_at: None,
            version: 1,
        };
        validate_lab_order(&order)?;
        let mut depends_on = Vec::new();
        if let Some(dep) =
            self.provisional_dependency_for_section(Section::Encounters, order.encounter_id.as_deref())?
        {
            depends_on.push(dep);
        }
        if let Some(dep) =
            self.provisional_dependency_for_section(Section::CarePlans, order.care_plan_id.as_deref())?
            && !depends_on.contains(&dep)
        {
            depends_on.push(dep);
        }
        if let Some(dep) =
            self.provisional_appointment_dependency(order.appointment_id.as_deref())?
            && !depends_on.contains(&dep)
        {
            depends_on.push(dep);
        }
        let payload = json!({
            "patientId": order.patient_id,
            "encounterId": order.encounter_id,
            "carePlanId": order.care_plan_id,
            "appointmentId": order.appointment_id,
            "laboratoryName": order.laboratory_name,
            "workType": order.work_type,
            "teethFdi": order.teeth_fdi,
            "material": order.material,
            "shadeSpec": order.shade_spec,
            "biteRegistrationNote": order.bite_registration_note,
            "clinicalStage": order.clinical_stage,
            "orderStatus": order.order_status,
            "sentDate": order.sent_date,
            "promisedDate": order.promised_date,
            "receivedDate": order.received_date,
            "notes": order.notes,
        });
        self.mutate(
            Mutation {
                section: Section::SpecialtyTemplates,
                action: "CreateDentalLabOrder".into(),
                entity_type: "dental_lab_order".into(),
                entity_id: id,
                patient_id: Some(order.patient_id.clone()),
                review: None,
                depends_on,
                base: None,
                payload,
                draft: draft(&order)?,
            },
            ids,
            clock,
        )
    }

    pub fn update_dental_lab_order(
        &mut self,
        order_id: &str,
        base: EditBase,
        patch: Value,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        let mut order = self.visible_lab_order(order_id)?;
        if order.record_status == RecordStatus::EnteredInError {
            return Err(ClinicalError::new(
                "INVALID_STATE_TRANSITION",
                "la orden de laboratorio ya está anulada",
            ));
        }
        let before = draft(&order)?;
        let prev_status = order.order_status;
        let mut state = before.clone();
        let payload = apply_patch(
            &mut state,
            &patch,
            &[
                "appointmentId",
                "laboratoryName",
                "workType",
                "teethFdi",
                "material",
                "shadeSpec",
                "biteRegistrationNote",
                "clinicalStage",
                "orderStatus",
                "sentDate",
                "promisedDate",
                "receivedDate",
                "notes",
                "correctionReason",
            ],
            &[
                "laboratoryName",
                "workType",
                "teethFdi",
                "clinicalStage",
                "orderStatus",
            ],
        )?;
        if state == before {
            return Ok(MutationOutcome::NoChanges);
        }
        order = serde_json::from_value(state).map_err(|_| ClinicalError::validation())?;
        if matches!(
            prev_status,
            LabOrderStatus::Cemented | LabOrderStatus::Cancelled
        ) && order.order_status != prev_status
        {
            return Err(ClinicalError::new(
                "INVALID_STATE_TRANSITION",
                "el estado terminal de la orden de laboratorio no puede revertirse",
            ));
        }
        validate_lab_order(&order)?;
        order.version = next_version(order.version, &Some(base.clone()))?;
        let mut depends_on = Vec::new();
        if patch
            .as_object()
            .is_some_and(|p| p.contains_key("appointmentId"))
            && let Some(dep) =
                self.provisional_appointment_dependency(order.appointment_id.as_deref())?
        {
            depends_on.push(dep);
        }
        self.mutate(
            Mutation {
                section: Section::SpecialtyTemplates,
                action: "UpdateDentalLabOrder".into(),
                entity_type: "dental_lab_order".into(),
                entity_id: order_id.into(),
                patient_id: Some(order.patient_id.clone()),
                review: None,
                depends_on,
                base: Some(base),
                payload,
                draft: draft(&order)?,
            },
            ids,
            clock,
        )
    }

    pub fn invalidate_dental_lab_order(
        &mut self,
        order_id: &str,
        base: EditBase,
        reason: Option<String>,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        let mut order = self.visible_lab_order(order_id)?;
        if order.record_status == RecordStatus::EnteredInError {
            return Err(ClinicalError::new(
                "INVALID_STATE_TRANSITION",
                "la orden de laboratorio ya está anulada",
            ));
        }
        validate_present_text(reason.as_deref())?;
        order.record_status = RecordStatus::EnteredInError;
        order.correction_reason = reason.clone();
        order.version = next_version(order.version, &Some(base.clone()))?;
        self.mutate(
            Mutation {
                section: Section::SpecialtyTemplates,
                action: "InvalidateDentalLabOrder".into(),
                entity_type: "dental_lab_order".into(),
                entity_id: order_id.into(),
                patient_id: Some(order.patient_id.clone()),
                review: None,
                depends_on: vec![],
                base: Some(base),
                payload: json!({ "correctionReason": reason }),
                draft: draft(&order)?,
            },
            ids,
            clock,
        )
    }
}
