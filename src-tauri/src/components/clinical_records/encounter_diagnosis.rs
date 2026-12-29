//! Diagnósticos de consulta (`encounter_diagnoses`), reutilizables entre
//! Medicina General y especialidades. Permiten código CIE-10 opcional o texto
//! libre, rol `primary`/`secondary`, y vínculo opcional a `conditions`.
use super::application::{
    ClinicalRecords, EditBase, EntityView, Mutation, MutationOutcome, Section, apply_patch,
    next_version,
};
use super::domain::{ClinicalError, RecordStatus, Result, validate_present_text};
use crate::components::identity::domain::{AccessRole, ClinicalLevel};
pub use crate::components::sync::adapters::remote_models::DiagnosisRole;
use crate::shared_kernel::{Clock, IdGenerator};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct EncounterDiagnosis {
    pub diagnosis_id: String,
    pub patient_id: String,
    pub encounter_id: String,
    #[serde(default)]
    pub condition_id: Option<String>,
    #[serde(default)]
    pub icd10_code: Option<String>,
    #[serde(default)]
    pub icd10_display: Option<String>,
    pub label: String,
    #[serde(default)]
    pub diagnosis_role: DiagnosisRole,
    #[serde(default)]
    pub is_adolescent_confidential: bool,
    pub record_status: RecordStatus,
    #[serde(default)]
    pub correction_reason: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub version: i64,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NewEncounterDiagnosis {
    pub patient_id: String,
    pub encounter_id: String,
    #[serde(default)]
    pub condition_id: Option<String>,
    #[serde(default)]
    pub icd10_code: Option<String>,
    #[serde(default)]
    pub icd10_display: Option<String>,
    pub label: String,
    #[serde(default)]
    pub diagnosis_role: DiagnosisRole,
}

fn draft<T: Serialize>(value: &T) -> Result<Value> {
    serde_json::to_value(value).map_err(|_| ClinicalError::validation())
}

fn not_found() -> ClinicalError {
    ClinicalError::new("NOT_FOUND", "el diagnóstico de consulta no está disponible")
}

pub(super) fn validate_canonical_uuid_v7(value: &str, label: &str) -> Result<()> {
    let parsed = uuid::Uuid::parse_str(value)
        .map_err(|_| ClinicalError::new("VALIDATION_ERROR", &format!("{label} inválido")))?;
    if parsed.get_version_num() != 7 || parsed.to_string() != value {
        return Err(ClinicalError::new(
            "VALIDATION_ERROR",
            &format!("{label} debe ser un UUIDv7 canónico"),
        ));
    }
    Ok(())
}

pub fn normalize_and_validate_icd10(
    code: Option<&str>,
    display: Option<&str>,
) -> Result<(Option<String>, Option<String>)> {
    validate_present_text(code)?;
    validate_present_text(display)?;
    let trimmed_code = code.map(str::trim);
    let trimmed_display = display.map(str::trim);
    match (trimmed_code, trimmed_display) {
        (None, Some(_)) => Err(ClinicalError::new(
            "VALIDATION_ERROR",
            "icd10Display requiere un icd10Code",
        )),
        (None, None) => Ok((None, None)),
        (Some(raw_code), maybe_disp) => {
            let entry = super::icd10::lookup_icd10_code(raw_code).ok_or_else(|| {
                ClinicalError::new(
                    "VALIDATION_ERROR",
                    "código CIE-10 inválido o inexistente en el catálogo",
                )
            })?;
            let final_display = match maybe_disp {
                Some(d) => {
                    if d.chars().count() > 300 {
                        return Err(ClinicalError::new(
                            "VALIDATION_ERROR",
                            "la descripción CIE-10 no puede superar 300 caracteres",
                        ));
                    }
                    d.to_owned()
                }
                None => entry.display,
            };
            Ok((Some(entry.code), Some(final_display)))
        }
    }
}

pub fn normalize_icd10_patch(
    patch: &mut Value,
    current_code: Option<&str>,
    current_display: Option<&str>,
) -> Result<()> {
    let Some(obj) = patch.as_object_mut() else {
        return Ok(());
    };
    let has_code = obj.contains_key("icd10Code");
    let has_display = obj.contains_key("icd10Display");
    if !has_code && !has_display {
        return Ok(());
    }
    if has_code {
        match obj.get("icd10Code").cloned() {
            Some(Value::Null) => {
                if let Some(d) = obj.get("icd10Display")
                    && !d.is_null()
                {
                    return Err(ClinicalError::new(
                        "VALIDATION_ERROR",
                        "icd10Display requiere un icd10Code",
                    ));
                }
                obj.insert("icd10Display".to_owned(), Value::Null);
            }
            Some(Value::String(raw_code)) => {
                let maybe_disp = match obj.get("icd10Display") {
                    None => None,
                    Some(Value::Null) => {
                        return Err(ClinicalError::new(
                            "VALIDATION_ERROR",
                            "no se puede borrar icd10Display mientras icd10Code esté definido",
                        ));
                    }
                    Some(Value::String(s)) => Some(s.clone()),
                    Some(_) => return Err(ClinicalError::validation()),
                };
                let has_explicit_disp = maybe_disp.is_some();
                let (norm_code, norm_display) =
                    normalize_and_validate_icd10(Some(&raw_code), maybe_disp.as_deref())?;
                if let Some(c) = norm_code {
                    let unchanged_code = current_code
                        .is_some_and(|prev| prev.eq_ignore_ascii_case(c.as_str()));
                    obj.insert("icd10Code".to_owned(), Value::String(c));
                    if has_explicit_disp || !unchanged_code || current_display.is_none() {
                        if let Some(d) = norm_display {
                            obj.insert("icd10Display".to_owned(), Value::String(d));
                        }
                    } else if current_display.is_some() {
                        // Preserve clinician's custom icd10Display when code is unchanged and display was omitted.
                        obj.remove("icd10Display");
                    }
                }
            }
            _ => return Err(ClinicalError::validation()),
        }
    } else if has_display {
        match obj.get("icd10Display").cloned() {
            Some(Value::Null) => {
                if current_code.is_some() {
                    return Err(ClinicalError::new(
                        "VALIDATION_ERROR",
                        "no se puede borrar icd10Display mientras icd10Code esté definido",
                    ));
                }
            }
            Some(Value::String(raw_display)) => {
                if current_code.is_none() {
                    return Err(ClinicalError::new(
                        "VALIDATION_ERROR",
                        "icd10Display requiere un icd10Code",
                    ));
                }
                validate_present_text(Some(&raw_display))?;
                let trimmed = raw_display.trim();
                if trimmed.chars().count() > 300 {
                    return Err(ClinicalError::new(
                        "VALIDATION_ERROR",
                        "la descripción CIE-10 no puede superar 300 caracteres",
                    ));
                }
                obj.insert("icd10Display".to_owned(), Value::String(trimmed.to_owned()));
            }
            _ => return Err(ClinicalError::validation()),
        }
    }
    Ok(())
}

fn validate_diagnosis(item: &EncounterDiagnosis) -> Result<()> {
    validate_canonical_uuid_v7(&item.patient_id, "el paciente")?;
    validate_canonical_uuid_v7(&item.encounter_id, "la atención")?;
    validate_present_text(Some(&item.label))?;
    if item.label.trim().chars().count() > 300 {
        return Err(ClinicalError::validation());
    }
    normalize_and_validate_icd10(item.icd10_code.as_deref(), item.icd10_display.as_deref())?;
    validate_present_text(item.correction_reason.as_deref())?;
    Ok(())
}

fn diagnosis_payload(item: &EncounterDiagnosis) -> Value {
    json!({
        "patientId": item.patient_id,
        "encounterId": item.encounter_id,
        "conditionId": item.condition_id,
        "icd10Code": item.icd10_code,
        "icd10Display": item.icd10_display,
        "label": item.label,
        "diagnosisRole": item.diagnosis_role,
    })
}

impl ClinicalRecords<'_> {
    pub fn encounter_diagnosis_view(&self, diagnosis_id: &str) -> Result<EntityView> {
        self.authorize(Section::Encounters, ClinicalLevel::Read)?;
        let view = super::application::read_entity_kind(
            self.connection,
            &self.access.context,
            "clinical_encounter_diagnosis_view",
            "encounter_diagnosis",
            diagnosis_id,
        )?;
        if self.access.role != AccessRole::Owner
            && view
                .visible()
                .is_some_and(|s| s["isAdolescentConfidential"] == true)
        {
            return Err(not_found());
        }
        Ok(view)
    }

    fn visible_encounter_diagnosis(&self, diagnosis_id: &str) -> Result<EncounterDiagnosis> {
        self.encounter_diagnosis_view(diagnosis_id)?
            .visible()
            .cloned()
            .map(|state| serde_json::from_value(state).map_err(|_| ClinicalError::validation()))
            .transpose()?
            .ok_or_else(not_found)
    }

    pub fn list_encounter_diagnoses(
        &self,
        patient_id: &str,
        encounter_id: Option<&str>,
        include_invalidated: bool,
    ) -> Result<Vec<EntityView>> {
        self.authorize(Section::Encounters, ClinicalLevel::Read)?;
        let view = super::adapters::outbound::stage_three_view("encounter_diagnosis")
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
            let entity_view = match self.encounter_diagnosis_view(&id) {
                Ok(v) => v,
                Err(e) if e.code == "NOT_FOUND" => continue,
                Err(e) => return Err(e),
            };
            if let Some(state) = entity_view.visible() {
                let parsed: EncounterDiagnosis = serde_json::from_value(state.clone())
                    .map_err(|_| ClinicalError::validation())?;
                if self.access.role != AccessRole::Owner && parsed.is_adolescent_confidential {
                    continue;
                }
                if let Some(target_enc) = encounter_id
                    && parsed.encounter_id != target_enc
                {
                    continue;
                }
                if include_invalidated || parsed.record_status == RecordStatus::Valid {
                    results.push(entity_view);
                }
            }
        }
        Ok(results)
    }

    fn validate_linked_condition(&self, patient_id: &str, condition_id: &str) -> Result<()> {
        validate_canonical_uuid_v7(condition_id, "la condición")?;
        let cond_view = self.read(Section::Conditions, condition_id)?;
        let cond_state = cond_view.visible().ok_or_else(|| {
            ClinicalError::new("NOT_FOUND", "la condición vinculada no está disponible")
        })?;
        if cond_state["patientId"].as_str() != Some(patient_id) {
            return Err(ClinicalError::new(
                "VALIDATION_ERROR",
                "la condición vinculada no pertenece a este paciente",
            ));
        }
        if cond_state["verificationStatus"].as_str() == Some("entered-in-error") {
            return Err(ClinicalError::new(
                "INVALID_STATE_TRANSITION",
                "no se puede vincular una condición anulada por error",
            ));
        }
        Ok(())
    }

    pub fn add_encounter_diagnosis(
        &mut self,
        input: NewEncounterDiagnosis,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        self.authorize(Section::Encounters, ClinicalLevel::ReadWrite)?;
        validate_canonical_uuid_v7(&input.patient_id, "el paciente")?;
        validate_canonical_uuid_v7(&input.encounter_id, "la atención")?;
        let now = chrono::DateTime::<chrono::Utc>::from(clock.now()).to_rfc3339();
        let id = ids.new_id().to_string();
        let encounter_view = self.read(Section::Encounters, &input.encounter_id)?;
        let is_confidential = encounter_view
            .visible()
            .and_then(|s| s["isAdolescentConfidential"].as_bool())
            .unwrap_or(false);
        if is_confidential {
            self.require_owner_role()?;
        }
        let mut depends_on = self.validate_linked_open_encounter(
            &input.patient_id,
            Some(&input.encounter_id),
            is_confidential,
        )?;
        if let Some(cond_id) = input.condition_id.as_deref() {
            self.validate_linked_condition(&input.patient_id, cond_id)?;
            if let Some(cond_dep) =
                self.provisional_dependency_for_section(Section::Conditions, Some(cond_id))?
                && !depends_on.contains(&cond_dep)
            {
                depends_on.push(cond_dep);
            }
        }
        let (icd10_code, icd10_display) = normalize_and_validate_icd10(
            input.icd10_code.as_deref(),
            input.icd10_display.as_deref(),
        )?;
        let item = EncounterDiagnosis {
            diagnosis_id: id.clone(),
            patient_id: input.patient_id.clone(),
            encounter_id: input.encounter_id.clone(),
            condition_id: input.condition_id,
            icd10_code,
            icd10_display,
            label: input.label.trim().to_owned(),
            diagnosis_role: input.diagnosis_role,
            is_adolescent_confidential: is_confidential,
            record_status: RecordStatus::Valid,
            correction_reason: None,
            created_at: now.clone(),
            updated_at: now,
            version: 1,
        };
        validate_diagnosis(&item)?;
        let payload = diagnosis_payload(&item);
        let draft_val = draft(&item)?;
        self.mutate(
            Mutation {
                section: Section::Encounters,
                action: "AddEncounterDiagnosis".into(),
                entity_type: "encounter_diagnosis".into(),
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

    pub fn update_encounter_diagnosis(
        &mut self,
        id: &str,
        base: EditBase,
        patch: Value,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        self.authorize(Section::Encounters, ClinicalLevel::ReadWrite)?;
        let current = self.visible_encounter_diagnosis(id)?;
        if current.is_adolescent_confidential {
            self.require_owner_role()?;
        }
        self.ensure_encounter_open_and_valid(&current.encounter_id)?;
        if current.record_status == RecordStatus::EnteredInError {
            return Err(ClinicalError::new(
                "INVALID_STATE_TRANSITION",
                "no se puede editar un diagnóstico anulado",
            ));
        }
        let mut normalized_patch = patch;
        normalize_icd10_patch(
            &mut normalized_patch,
            current.icd10_code.as_deref(),
            current.icd10_display.as_deref(),
        )?;
        if let Some(obj) = normalized_patch.as_object_mut() {
            for key in ["label", "correctionReason"] {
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
            &[
                "conditionId",
                "icd10Code",
                "icd10Display",
                "label",
                "diagnosisRole",
                "correctionReason",
            ],
            &["label", "diagnosisRole"],
        )?;
        if state == draft(&current)? {
            return Ok(MutationOutcome::NoChanges);
        }
        let mut updated: EncounterDiagnosis =
            serde_json::from_value(state).map_err(|_| ClinicalError::validation())?;
        updated.label = updated.label.trim().to_owned();
        if let Some(reason) = updated.correction_reason.as_deref() {
            updated.correction_reason = Some(reason.trim().to_owned());
        }
        if normalized_patch.get("icd10Code").is_some()
            || normalized_patch.get("icd10Display").is_some()
        {
            let (norm_code, norm_display) = normalize_and_validate_icd10(
                updated.icd10_code.as_deref(),
                updated.icd10_display.as_deref(),
            )?;
            updated.icd10_code = norm_code;
            updated.icd10_display = norm_display;
        }
        let mut depends_on = Vec::new();
        if normalized_patch.get("conditionId").is_some()
            && let Some(cond_id) = updated.condition_id.as_deref()
        {
            self.validate_linked_condition(&updated.patient_id, cond_id)?;
            if let Some(cond_dep) =
                self.provisional_dependency_for_section(Section::Conditions, Some(cond_id))?
            {
                depends_on.push(cond_dep);
            }
        }
        validate_diagnosis(&updated)?;
        updated.updated_at = chrono::DateTime::<chrono::Utc>::from(clock.now()).to_rfc3339();
        updated.version = next_version(current.version, &Some(base.clone()))?;
        let draft_val = draft(&updated)?;
        self.mutate(
            Mutation {
                section: Section::Encounters,
                action: "UpdateEncounterDiagnosis".into(),
                entity_type: "encounter_diagnosis".into(),
                entity_id: id.into(),
                patient_id: Some(updated.patient_id),
                review: None,
                depends_on,
                base: Some(base),
                payload,
                draft: draft_val,
            },
            ids,
            clock,
        )
    }

    pub fn invalidate_encounter_diagnosis(
        &mut self,
        id: &str,
        base: EditBase,
        reason: Option<String>,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        self.authorize(Section::Encounters, ClinicalLevel::ReadWrite)?;
        let mut current = self.visible_encounter_diagnosis(id)?;
        if current.is_adolescent_confidential {
            self.require_owner_role()?;
        }
        self.ensure_encounter_not_closed(&current.encounter_id)?;
        if current.record_status == RecordStatus::EnteredInError {
            return Err(ClinicalError::new(
                "INVALID_STATE_TRANSITION",
                "el diagnóstico ya está anulado",
            ));
        }
        validate_present_text(reason.as_deref())?;
        let trimmed_reason = reason.map(|s| s.trim().to_owned());
        current.record_status = RecordStatus::EnteredInError;
        current.correction_reason = trimmed_reason.clone();
        current.updated_at = chrono::DateTime::<chrono::Utc>::from(clock.now()).to_rfc3339();
        current.version = next_version(current.version, &Some(base.clone()))?;
        let draft_val = draft(&current)?;
        self.mutate(
            Mutation {
                section: Section::Encounters,
                action: "InvalidateEncounterDiagnosis".into(),
                entity_type: "encounter_diagnosis".into(),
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
