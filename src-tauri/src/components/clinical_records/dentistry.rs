//! Dental findings and treatments (Clinical Stage 3, F15). FDI tooth numbers,
//! surface enums, duplicate active-finding rejection, and the strict
//! distinction between resolving a finding and entering it in error live in
//! Rust. Treatments never resolve a finding or create another clinical fact
//! implicitly, and dental entries never appear in integrated history.
use super::application::{
    ClinicalRecords, EditBase, EntityView, Mutation, MutationOutcome, Section, apply_patch,
    next_version,
};
use super::domain::{ClinicalDate, ClinicalError, RecordStatus, Result, validate_present_text};
use crate::components::identity::domain::ClinicalLevel;
use crate::shared_kernel::{Clock, IdGenerator};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

pub use crate::components::sync::adapters::remote_models::{
    DentalFindingKind, DentalFindingStatus, DentalSurface, DentalTreatmentKind,
    DentalTreatmentStatus, OdontogramLayer,
};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DentalFinding {
    pub finding_id: String,
    pub patient_id: String,
    #[serde(default)]
    pub layer: OdontogramLayer,
    pub tooth_fdi: i64,
    pub finding_kind: DentalFindingKind,
    pub surface: Option<DentalSurface>,
    pub finding_status: DentalFindingStatus,
    pub encounter_id: Option<String>,
    pub recorded_date: Option<ClinicalDate>,
    pub captured_at_local: Option<String>,
    pub note: Option<String>,
    pub record_status: RecordStatus,
    pub correction_reason: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
    pub version: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DentalTreatment {
    pub treatment_id: String,
    pub finding_id: String,
    pub patient_id: String,
    pub treatment_kind: DentalTreatmentKind,
    pub treatment_status: DentalTreatmentStatus,
    pub performed_date: Option<ClinicalDate>,
    pub note: Option<String>,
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
pub struct NewDentalFinding {
    #[serde(default)]
    pub layer: OdontogramLayer,
    pub tooth_fdi: i64,
    pub finding_kind: DentalFindingKind,
    pub surface: Option<DentalSurface>,
    pub patient_id: String,
    pub encounter_id: Option<String>,
    pub recorded_date: Option<ClinicalDate>,
    pub captured_at_local: Option<String>,
    pub note: Option<String>,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NewDentalTreatment {
    pub treatment_kind: DentalTreatmentKind,
    pub finding_id: String,
    pub patient_id: String,
    pub performed_date: Option<ClinicalDate>,
    pub note: Option<String>,
}

fn draft<T: Serialize>(value: &T) -> Result<Value> {
    serde_json::to_value(value).map_err(|_| ClinicalError::validation())
}

/// FDI: quadrants 1–4 permanent and 5–8 primary, teeth 1–8 within a quadrant.
pub fn valid_tooth_fdi(tooth_fdi: i64) -> bool {
    let quadrant = tooth_fdi.div_euclid(10);
    let tooth = tooth_fdi.rem_euclid(10);
    match quadrant {
        1..=4 => (1..=8).contains(&tooth),
        5..=8 => (1..=5).contains(&tooth),
        _ => false,
    }
}

fn finding_payload(finding: &DentalFinding) -> Value {
    json!({
        "layer": finding.layer,
        "toothFdi": finding.tooth_fdi,
        "findingKind": finding.finding_kind,
        "surface": finding.surface,
        "patientId": finding.patient_id,
        "encounterId": finding.encounter_id,
        "recordedDate": finding.recorded_date,
        "capturedAtLocal": finding.captured_at_local,
        "note": finding.note,
    })
}

fn treatment_payload(treatment: &DentalTreatment) -> Value {
    json!({
        "treatmentKind": treatment.treatment_kind,
        "findingId": treatment.finding_id,
        "patientId": treatment.patient_id,
        "performedDate": treatment.performed_date,
        "note": treatment.note,
    })
}

fn not_found() -> ClinicalError {
    ClinicalError::new("NOT_FOUND", "el hallazgo dental no está disponible")
}

fn treatment_not_found() -> ClinicalError {
    ClinicalError::new("NOT_FOUND", "el tratamiento dental no está disponible")
}

impl ClinicalRecords<'_> {
    /// Finding reads resolve on the dental finding view, never on the
    /// specialty record view that serves the generic template section list.
    pub fn dental_finding_view(&self, finding_id: &str) -> Result<EntityView> {
        self.authorize(Section::SpecialtyTemplates, ClinicalLevel::Read)?;
        super::application::read_entity_kind(
            self.connection,
            &self.access.context,
            "clinical_dental_finding_view",
            "dental_finding",
            finding_id,
        )
    }

    fn visible_finding(&self, finding_id: &str) -> Result<DentalFinding> {
        self.dental_finding_view(finding_id)?
            .visible()
            .cloned()
            .map(|state| serde_json::from_value(state).map_err(|_| ClinicalError::validation()))
            .transpose()?
            .ok_or_else(not_found)
    }

    pub fn dental_treatment_view(&self, treatment_id: &str) -> Result<EntityView> {
        self.authorize(Section::SpecialtyTemplates, ClinicalLevel::Read)?;
        super::application::read_entity_kind(
            self.connection,
            &self.access.context,
            "clinical_dental_treatment_view",
            "dental_treatment",
            treatment_id,
        )
    }

    fn visible_treatment(&self, treatment_id: &str) -> Result<DentalTreatment> {
        self.dental_treatment_view(treatment_id)?
            .visible()
            .cloned()
            .map(|state| serde_json::from_value(state).map_err(|_| ClinicalError::validation()))
            .transpose()?
            .ok_or_else(treatment_not_found)
    }

    /// Every visible finding of one patient, accepted and provisional merged.
    fn findings_for(&self, patient_id: &str) -> Result<Vec<DentalFinding>> {
        let ids = super::adapters::outbound::list_stage_three_ids(
            self.connection,
            &self.access.context,
            super::adapters::outbound::stage_three_view("dental_finding")
                .ok_or_else(ClinicalError::validation)?,
            Some(patient_id),
            None,
        )?;

        ids.into_iter()
            .map(|id| {
                let state = self
                    .dental_finding_view(&id)?
                    .visible()
                    .cloned()
                    .ok_or_else(not_found)?;
                serde_json::from_value::<DentalFinding>(state)
                    .map_err(|_| ClinicalError::validation())
            })
            .collect()
    }

    /// Duplicate active rejection: same patient/tooth/surface/kind, ignoring
    /// entered-in-error rows and the entity being edited.
    fn ensure_no_duplicate_finding(
        &self,
        patient_id: &str,
        finding: &DentalFinding,
        exclude_id: Option<&str>,
    ) -> Result<()> {
        let duplicate = self.findings_for(patient_id)?.into_iter().any(|other| {
            Some(other.finding_id.as_str()) != exclude_id
                && other.record_status != RecordStatus::EnteredInError
                && other.finding_status == DentalFindingStatus::Active
                && other.layer == finding.layer
                && other.tooth_fdi == finding.tooth_fdi
                && other.surface == finding.surface
                && other.finding_kind == finding.finding_kind
        });

        if duplicate {
            return Err(ClinicalError::new(
                "DUPLICATE_ENTITY",
                "ya existe un hallazgo activo para este diente y superficie",
            ));
        }

        Ok(())
    }

    /// Local finding list with the documented contract filters.
    pub fn list_dental_findings(
        &self,
        patient_id: &str,
        layer: Option<OdontogramLayer>,
        tooth_fdi: Option<i64>,
        finding_kind: Option<DentalFindingKind>,
        finding_status: Option<DentalFindingStatus>,
        record_status: Option<RecordStatus>,
    ) -> Result<Vec<EntityView>> {
        self.authorize(Section::SpecialtyTemplates, ClinicalLevel::Read)?;
        let findings = self.findings_for(patient_id)?;
        let ids = findings
            .into_iter()
            .filter(|finding| {
                layer.is_none_or(|expected| finding.layer == expected)
                    && tooth_fdi.is_none_or(|expected| finding.tooth_fdi == expected)
                    && finding_kind.is_none_or(|expected| finding.finding_kind == expected)
                    && finding_status.is_none_or(|expected| finding.finding_status == expected)
                    && record_status.is_none_or(|expected| finding.record_status == expected)
            })
            .map(|finding| finding.finding_id)
            .collect::<Vec<_>>();

        ids.iter().map(|id| self.dental_finding_view(id)).collect()
    }

    /// Treatments of one finding, resolved on the treatment view.
    pub fn list_dental_treatments(
        &self,
        patient_id: &str,
        finding_id: &str,
    ) -> Result<Vec<EntityView>> {
        self.authorize(Section::SpecialtyTemplates, ClinicalLevel::Read)?;
        let ids = super::adapters::outbound::list_stage_three_ids(
            self.connection,
            &self.access.context,
            super::adapters::outbound::stage_three_view("dental_treatment")
                .ok_or_else(ClinicalError::validation)?,
            Some(patient_id),
            Some(("findingId", finding_id)),
        )?;

        ids.iter()
            .map(|id| self.dental_treatment_view(id))
            .collect()
    }

    pub fn record_dental_finding(
        &mut self,
        input: NewDentalFinding,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        if !valid_tooth_fdi(input.tooth_fdi) {
            return Err(ClinicalError::validation());
        }

        validate_present_text(input.note.as_deref())?;
        let id = ids.new_id().to_string();
        let finding = DentalFinding {
            finding_id: id.clone(),
            patient_id: input.patient_id,
            layer: input.layer,
            tooth_fdi: input.tooth_fdi,
            finding_kind: input.finding_kind,
            surface: input.surface,
            finding_status: DentalFindingStatus::Active,
            encounter_id: input.encounter_id,
            recorded_date: input.recorded_date,
            captured_at_local: input.captured_at_local,
            note: input.note,
            record_status: RecordStatus::Valid,
            correction_reason: None,
            created_at: None,
            updated_at: None,
            version: 1,
        };
        self.ensure_no_duplicate_finding(&finding.patient_id, &finding, None)?;

        let depends_on: Vec<_> = self
            .provisional_dependency_for_section(Section::Encounters, finding.encounter_id.as_deref())?
            .into_iter()
            .collect();

        self.mutate(
            Mutation {
                section: Section::SpecialtyTemplates,
                action: "RecordDentalFinding".into(),
                entity_type: "dental_finding".into(),
                entity_id: id,
                patient_id: Some(finding.patient_id.clone()),
                review: None,
                depends_on,
                base: None,
                payload: finding_payload(&finding),
                draft: draft(&finding)?,
            },
            ids,
            clock,
        )
    }

    pub fn update_dental_finding(
        &mut self,
        finding_id: &str,
        base: EditBase,
        patch: Value,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        let mut finding = self.visible_finding(finding_id)?;

        if finding.layer == OdontogramLayer::Preexisting {
            return Err(ClinicalError::new(
                "INVALID_STATE_TRANSITION",
                "la capa preexistente es inmutable tras su registro",
            ));
        }

        if finding.finding_status == DentalFindingStatus::Resolved {
            return Err(ClinicalError::new(
                "INVALID_STATE_TRANSITION",
                "el hallazgo dental ya está resuelto",
            ));
        }

        if finding.record_status == RecordStatus::EnteredInError {
            return Err(ClinicalError::new(
                "INVALID_STATE_TRANSITION",
                "el hallazgo dental ya está anulado",
            ));
        }

        let mut state = draft(&finding)?;
        let payload = apply_patch(
            &mut state,
            &patch,
            &[
                "layer",
                "toothFdi",
                "findingKind",
                "surface",
                "recordedDate",
                "capturedAtLocal",
                "note",
                "correctionReason",
            ],
            &["layer", "toothFdi", "findingKind"],
        )?;

        if state == draft(&finding)? {
            return Ok(MutationOutcome::NoChanges);
        }

        finding = serde_json::from_value(state).map_err(|_| ClinicalError::validation())?;

        if finding.layer == OdontogramLayer::Preexisting {
            return Err(ClinicalError::new(
                "INVALID_STATE_TRANSITION",
                "no se puede reclasificar un registro a la capa preexistente",
            ));
        }

        if !valid_tooth_fdi(finding.tooth_fdi) {
            return Err(ClinicalError::validation());
        }

        validate_present_text(finding.note.as_deref())?;
        self.ensure_no_duplicate_finding(&finding.patient_id, &finding, Some(finding_id))?;
        finding.version = next_version(finding.version, &Some(base.clone()))?;

        self.mutate(
            Mutation {
                section: Section::SpecialtyTemplates,
                action: "UpdateDentalFinding".into(),
                entity_type: "dental_finding".into(),
                entity_id: finding_id.into(),
                patient_id: Some(finding.patient_id.clone()),
                review: None,
                depends_on: vec![],
                base: Some(base),
                payload,
                draft: draft(&finding)?,
            },
            ids,
            clock,
        )
    }

    /// Resolve is its own terminal transition, distinct from entered-in-error:
    /// it keeps the finding as clinical history instead of retracting it.
    pub fn resolve_dental_finding(
        &mut self,
        finding_id: &str,
        base: EditBase,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        let mut finding = self.visible_finding(finding_id)?;

        if finding.layer == OdontogramLayer::Preexisting {
            return Err(ClinicalError::new(
                "INVALID_STATE_TRANSITION",
                "la capa preexistente no se marca como resuelta",
            ));
        }

        if finding.record_status == RecordStatus::EnteredInError {
            return Err(ClinicalError::new(
                "INVALID_STATE_TRANSITION",
                "el hallazgo dental ya está anulado",
            ));
        }

        if finding.finding_status == DentalFindingStatus::Resolved {
            return Ok(MutationOutcome::NoChanges);
        }

        finding.finding_status = DentalFindingStatus::Resolved;
        finding.version = next_version(finding.version, &Some(base.clone()))?;

        self.mutate(
            Mutation {
                section: Section::SpecialtyTemplates,
                action: "ResolveDentalFinding".into(),
                entity_type: "dental_finding".into(),
                entity_id: finding_id.into(),
                patient_id: Some(finding.patient_id.clone()),
                review: None,
                depends_on: vec![],
                base: Some(base),
                payload: json!({}),
                draft: draft(&finding)?,
            },
            ids,
            clock,
        )
    }

    pub fn invalidate_dental_finding(
        &mut self,
        finding_id: &str,
        base: EditBase,
        reason: Option<String>,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        let mut finding = self.visible_finding(finding_id)?;

        if finding.record_status == RecordStatus::EnteredInError {
            return Err(ClinicalError::new(
                "INVALID_STATE_TRANSITION",
                "el hallazgo dental ya está anulado",
            ));
        }

        if finding.layer == OdontogramLayer::Preexisting
            && reason.as_deref().is_none_or(|r| r.trim().is_empty())
        {
            return Err(ClinicalError::validation());
        }

        validate_present_text(reason.as_deref())?;
        finding.record_status = RecordStatus::EnteredInError;
        finding.correction_reason = reason.clone();
        finding.version = next_version(finding.version, &Some(base.clone()))?;

        self.mutate(
            Mutation {
                section: Section::SpecialtyTemplates,
                action: "InvalidateDentalFinding".into(),
                entity_type: "dental_finding".into(),
                entity_id: finding_id.into(),
                patient_id: Some(finding.patient_id.clone()),
                review: None,
                depends_on: vec![],
                base: Some(base),
                payload: json!({"correctionReason":reason}),
                draft: draft(&finding)?,
            },
            ids,
            clock,
        )
    }

    /// The finding parent must exist, belong to the patient, and stay a valid
    /// (non-retracted) clinical fact. Treatments link to findings, not teeth.
    fn ensure_finding_parent(&self, finding_id: &str, patient_id: &str) -> Result<DentalFinding> {
        let finding = self.visible_finding(finding_id)?;

        if finding.patient_id != patient_id || finding.record_status == RecordStatus::EnteredInError
        {
            return Err(ClinicalError::validation());
        }

        Ok(finding)
    }

    pub fn add_dental_treatment(
        &mut self,
        input: NewDentalTreatment,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        validate_present_text(input.note.as_deref())?;
        self.ensure_finding_parent(&input.finding_id, &input.patient_id)?;
        let id = ids.new_id().to_string();
        let treatment = DentalTreatment {
            treatment_id: id.clone(),
            finding_id: input.finding_id,
            patient_id: input.patient_id,
            treatment_kind: input.treatment_kind,
            // New treatments start planned; performed requires its own update
            // with a valid date, never an implicit transition.
            treatment_status: DentalTreatmentStatus::Planned,
            performed_date: input.performed_date,
            note: input.note,
            record_status: RecordStatus::Valid,
            correction_reason: None,
            created_at: None,
            updated_at: None,
            version: 1,
        };

        let depends_on: Vec<_> = self
            .provisional_dependency_for_kind(
                "clinical_dental_finding_view",
                "dental_finding",
                Some(&treatment.finding_id),
            )?
            .into_iter()
            .collect();

        self.mutate(
            Mutation {
                section: Section::SpecialtyTemplates,
                action: "AddDentalTreatment".into(),
                entity_type: "dental_treatment".into(),
                entity_id: id,
                patient_id: Some(treatment.patient_id.clone()),
                review: None,
                depends_on,
                base: None,
                payload: treatment_payload(&treatment),
                draft: draft(&treatment)?,
            },
            ids,
            clock,
        )
    }

    pub fn update_dental_treatment(
        &mut self,
        treatment_id: &str,
        base: EditBase,
        patch: Value,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        let mut treatment = self.visible_treatment(treatment_id)?;

        if treatment.record_status == RecordStatus::EnteredInError {
            return Err(ClinicalError::new(
                "INVALID_STATE_TRANSITION",
                "el tratamiento dental ya está anulado",
            ));
        }

        let mut state = draft(&treatment)?;
        let payload = apply_patch(
            &mut state,
            &patch,
            &[
                "treatmentKind",
                "treatmentStatus",
                "performedDate",
                "note",
                "correctionReason",
            ],
            &["treatmentKind"],
        )?;

        if state == draft(&treatment)? {
            return Ok(MutationOutcome::NoChanges);
        }

        treatment = serde_json::from_value(state).map_err(|_| ClinicalError::validation())?;
        validate_present_text(treatment.note.as_deref())?;
        // Performed requires a valid performed date; planned never carries one
        // forward implicitly and no change ever touches the parent finding.
        match treatment.treatment_status {
            DentalTreatmentStatus::Performed => {
                if treatment.performed_date.is_none() {
                    return Err(ClinicalError::validation());
                }
            }
            DentalTreatmentStatus::Planned => {}
        }
        treatment.version = next_version(treatment.version, &Some(base.clone()))?;

        self.mutate(
            Mutation {
                section: Section::SpecialtyTemplates,
                action: "UpdateDentalTreatment".into(),
                entity_type: "dental_treatment".into(),
                entity_id: treatment_id.into(),
                patient_id: Some(treatment.patient_id.clone()),
                review: None,
                depends_on: vec![],
                base: Some(base),
                payload,
                draft: draft(&treatment)?,
            },
            ids,
            clock,
        )
    }

    pub fn invalidate_dental_treatment(
        &mut self,
        treatment_id: &str,
        base: EditBase,
        reason: Option<String>,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        let mut treatment = self.visible_treatment(treatment_id)?;

        if treatment.record_status == RecordStatus::EnteredInError {
            return Err(ClinicalError::new(
                "INVALID_STATE_TRANSITION",
                "el tratamiento dental ya está anulado",
            ));
        }

        validate_present_text(reason.as_deref())?;
        treatment.record_status = RecordStatus::EnteredInError;
        treatment.correction_reason = reason.clone();
        treatment.version = next_version(treatment.version, &Some(base.clone()))?;

        self.mutate(
            Mutation {
                section: Section::SpecialtyTemplates,
                action: "InvalidateDentalTreatment".into(),
                entity_type: "dental_treatment".into(),
                entity_id: treatment_id.into(),
                patient_id: Some(treatment.patient_id.clone()),
                review: None,
                depends_on: vec![],
                base: Some(base),
                payload: json!({"correctionReason":reason}),
                draft: draft(&treatment)?,
            },
            ids,
            clock,
        )
    }
}
