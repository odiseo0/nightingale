//! Account-scoped specialty templates and patient-scoped versioned specialty
//! records (Clinical Stage 3, F14). Only `dentistry` is published. Template
//! updates publish a new version and retirement keeps every previous version;
//! a record's applied `templateVersion` is immutable and its payload never
//! carries `templateVersion`. Assistants with `specialtyTemplates:read_write`
//! may administer templates: nothing here assumes owner-only access.
use super::application::{
    ClinicalRecords, EditBase, EntityView, Mutation, MutationOutcome, Section, apply_patch,
    next_version,
};
use super::domain::{
    ClinicalDate, ClinicalError, RecordStatus, Result, validate_instant, validate_present_text,
};
use crate::components::identity::domain::ClinicalLevel;
use crate::shared_kernel::{Clock, IdGenerator};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

pub use crate::components::sync::adapters::remote_models::{
    SpecialtyFieldKind, SpecialtyTemplateStatus,
};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SpecialtyTemplateField {
    pub field_key: String,
    pub label: String,
    pub field_kind: SpecialtyFieldKind,
    pub display_order: i64,
    pub required: bool,
    pub options: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SpecialtyTemplate {
    pub template_id: String,
    pub name: String,
    pub specialty: String,
    pub template_status: SpecialtyTemplateStatus,
    pub change_note: Option<String>,
    pub version: i64,
    pub fields: Vec<SpecialtyTemplateField>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SpecialtyRecordValue {
    pub field_key: String,
    pub value_text: Option<String>,
    /// Number or decimal string exactly as entered; zero stays `0`.
    pub value_number: Option<Value>,
    pub value_boolean: Option<bool>,
    pub value_date: Option<ClinicalDate>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SpecialtyRecord {
    pub record_id: String,
    pub patient_id: String,
    pub encounter_id: Option<String>,
    pub template_id: String,
    /// Applied template version; immutable once accepted.
    pub template_version: i64,
    pub recorded_at: String,
    pub values: Vec<SpecialtyRecordValue>,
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
pub struct NewSpecialtyTemplate {
    pub name: String,
    pub specialty: String,
    pub change_note: Option<String>,
    pub fields: Vec<SpecialtyTemplateField>,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NewSpecialtyRecord {
    pub template_id: String,
    pub patient_id: String,
    pub encounter_id: Option<String>,
    pub recorded_at: String,
    pub values: Vec<SpecialtyRecordValue>,
}

fn draft<T: Serialize>(value: &T) -> Result<Value> {
    serde_json::to_value(value).map_err(|_| ClinicalError::validation())
}

/// Templates are account-scoped: the payload carries no patient and the
/// entity ID is the template UUID shared by all its versions.
fn template_payload(template: &SpecialtyTemplate) -> Value {
    json!({
        "name": template.name,
        "specialty": template.specialty,
        "changeNote": template.change_note,
        "fields": template.fields,
    })
}

fn record_payload(record: &SpecialtyRecord) -> Value {
    json!({
        "templateId": record.template_id,
        "patientId": record.patient_id,
        "encounterId": record.encounter_id,
        "recordedAt": record.recorded_at,
        "values": record.values,
    })
}

fn validate_fields(fields: &[SpecialtyTemplateField]) -> Result<()> {
    if fields.is_empty() {
        return Err(ClinicalError::validation());
    }

    let mut keys = std::collections::BTreeSet::new();
    let mut orders = std::collections::BTreeSet::new();

    for field in fields {
        if field.field_key.trim().is_empty()
            || field.label.trim().is_empty()
            || field.display_order < 1
            || !keys.insert(field.field_key.clone())
            || !orders.insert(field.display_order)
            || field
                .options
                .as_deref()
                .is_some_and(|options| options.trim().is_empty())
        {
            return Err(ClinicalError::validation());
        }
    }

    Ok(())
}

/// Values must match the selected template version exactly: known keys, no
/// duplicates, one typed slot per kind, required fields present. `0`, `false`,
/// and partial dates stay valid and distinguishable from absence.
fn validate_values(
    fields: &[SpecialtyTemplateField],
    values: &[SpecialtyRecordValue],
) -> Result<()> {
    if values.is_empty() {
        return Err(ClinicalError::validation());
    }

    let mut seen = std::collections::BTreeSet::new();

    for value in values {
        let field = fields
            .iter()
            .find(|field| field.field_key == value.field_key)
            .ok_or_else(ClinicalError::validation)?;

        if !seen.insert(value.field_key.clone()) {
            return Err(ClinicalError::validation());
        }

        let valid = match field.field_kind {
            SpecialtyFieldKind::Text => {
                value
                    .value_text
                    .as_deref()
                    .is_some_and(|text| !text.trim().is_empty())
                    && value.value_number.is_none()
                    && value.value_boolean.is_none()
                    && value.value_date.is_none()
            }
            SpecialtyFieldKind::Number => {
                value.value_number.as_ref().is_some_and(|number| {
                    number.is_number()
                        || number.as_str().is_some_and(|text| {
                            !text.trim().is_empty() && text.trim().parse::<f64>().is_ok()
                        })
                }) && value.value_text.is_none()
                    && value.value_boolean.is_none()
                    && value.value_date.is_none()
            }
            SpecialtyFieldKind::Boolean => {
                value.value_boolean.is_some()
                    && value.value_text.is_none()
                    && value.value_number.is_none()
                    && value.value_date.is_none()
            }
            SpecialtyFieldKind::DatePartial => {
                value.value_date.is_some()
                    && value.value_text.is_none()
                    && value.value_number.is_none()
                    && value.value_boolean.is_none()
            }
        };

        if !valid {
            return Err(ClinicalError::validation());
        }
    }

    for field in fields {
        if field.required && !seen.contains(&field.field_key) {
            return Err(ClinicalError::validation());
        }
    }

    Ok(())
}

fn template_not_found() -> ClinicalError {
    ClinicalError::new("NOT_FOUND", "la plantilla especializada no está disponible")
}

fn record_not_found() -> ClinicalError {
    ClinicalError::new("NOT_FOUND", "el registro especializado no está disponible")
}

impl ClinicalRecords<'_> {
    /// The full entity view of one template (accepted + provisional chain).
    pub fn specialty_template_view(&self, template_id: &str) -> Result<EntityView> {
        self.authorize(Section::SpecialtyTemplates, ClinicalLevel::Read)?;
        super::application::read_template(self.connection, &self.access.context, template_id)
    }

    /// Latest visible state of one template across its composite versions,
    /// provisional chaining included.
    pub fn specialty_template(&self, template_id: &str) -> Result<SpecialtyTemplate> {
        self.authorize(Section::SpecialtyTemplates, ClinicalLevel::Read)?;
        super::application::read_template(self.connection, &self.access.context, template_id)?
            .visible()
            .cloned()
            .map(|state| serde_json::from_value(state).map_err(|_| ClinicalError::validation()))
            .transpose()?
            .ok_or_else(template_not_found)
    }

    /// The accepted state of one template; record capture requires an accepted
    /// (not merely provisional) active version.
    fn accepted_template(&self, template_id: &str) -> Result<SpecialtyTemplate> {
        self.authorize(Section::SpecialtyTemplates, ClinicalLevel::Read)?;
        let view =
            super::application::read_template(self.connection, &self.access.context, template_id)?;
        let accepted = view.accepted.clone().ok_or_else(template_not_found)?;
        let template: SpecialtyTemplate =
            serde_json::from_value(accepted.state).map_err(|_| ClinicalError::validation())?;

        if template.template_status != SpecialtyTemplateStatus::Active {
            return Err(ClinicalError::new(
                "INVALID_STATE_TRANSITION",
                "la plantilla especializada no está activa",
            ));
        }

        Ok(template)
    }

    /// One record read on its own view, never on the template view.
    pub fn specialty_record_view(&self, record_id: &str) -> Result<EntityView> {
        self.authorize(Section::SpecialtyTemplates, ClinicalLevel::Read)?;
        super::application::read_entity_kind(
            self.connection,
            &self.access.context,
            "clinical_specialty_record_view",
            "specialty_record",
            record_id,
        )
    }

    fn visible_record(&self, record_id: &str) -> Result<SpecialtyRecord> {
        self.specialty_record_view(record_id)?
            .visible()
            .cloned()
            .map(|state| serde_json::from_value(state).map_err(|_| ClinicalError::validation()))
            .transpose()?
            .ok_or_else(record_not_found)
    }

    /// Account-scoped template views: accepted (latest per template) merged
    /// with provisional template intentions, retired versions retained.
    pub fn list_specialty_templates(&self) -> Result<Vec<EntityView>> {
        self.authorize(Section::SpecialtyTemplates, ClinicalLevel::Read)?;
        let mut ids: std::collections::BTreeSet<String> =
            super::adapters::outbound::list_templates(self.connection, &self.access.context)?
                .into_iter()
                .map(|(template_id, _)| template_id)
                .collect();
        ids.extend(super::adapters::outbound::intent_ids(
            self.connection,
            &self.access.context,
            "specialty_template",
        )?);

        ids.into_iter()
            .map(|id| super::application::read_template(self.connection, &self.access.context, &id))
            .collect()
    }

    /// Every accepted `(template_id, template_version)` definition on this device,
    /// preserving historical field schemas after template updates or retirement.
    pub fn list_specialty_template_versions(&self) -> Result<Vec<Value>> {
        self.authorize(Section::SpecialtyTemplates, ClinicalLevel::Read)?;
        let rows =
            super::adapters::outbound::list_templates(self.connection, &self.access.context)?;
        let mut definitions = Vec::with_capacity(rows.len());
        for (template_id, version) in rows {
            if let Some(accepted) = super::adapters::outbound::accepted_template(
                self.connection,
                &self.access.context,
                &template_id,
                version,
            )? {
                definitions.push(accepted.state);
            }
        }
        Ok(definitions)
    }

    /// Patient record list with the optional `templateId` contract filter.
    pub fn list_specialty_records(
        &self,
        patient_id: &str,
        template_id: Option<&str>,
    ) -> Result<Vec<EntityView>> {
        let views = self.list(Section::SpecialtyTemplates, patient_id)?;

        Ok(views
            .into_iter()
            .filter(|view| {
                template_id.is_none_or(|expected| {
                    view.visible()
                        .is_some_and(|state| state["templateId"] == Value::String(expected.into()))
                })
            })
            .collect())
    }

    pub fn create_specialty_template(
        &mut self,
        input: NewSpecialtyTemplate,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        // `dentistry` and `pediatrics` are published by the contract (api-v1.3, 2026-12-12).
        if !matches!(input.specialty.as_str(), "dentistry" | "pediatrics") {
            return Err(ClinicalError::validation());
        }

        validate_present_text(Some(&input.name))?;
        validate_fields(&input.fields)?;
        let id = ids.new_id().to_string();
        let template = SpecialtyTemplate {
            template_id: id.clone(),
            name: input.name,
            specialty: input.specialty,
            template_status: SpecialtyTemplateStatus::Active,
            change_note: input.change_note,
            version: 1,
            fields: input.fields,
            created_at: None,
            updated_at: None,
        };

        self.mutate(
            Mutation {
                section: Section::SpecialtyTemplates,
                action: "CreateSpecialtyTemplate".into(),
                entity_type: "specialty_template".into(),
                entity_id: id,
                // Account-scoped: intentionally no patient identity.
                patient_id: None,
                review: None,
                depends_on: vec![],
                base: None,
                payload: template_payload(&template),
                draft: draft(&template)?,
            },
            ids,
            clock,
        )
    }

    /// Update publishes a new template version; the local draft tracks the
    /// next composite version and retirement history stays untouched.
    pub fn update_specialty_template(
        &mut self,
        template_id: &str,
        base: EditBase,
        patch: Value,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        let mut template = self.specialty_template(template_id)?;

        if template.template_status != SpecialtyTemplateStatus::Active {
            return Err(ClinicalError::new(
                "INVALID_STATE_TRANSITION",
                "la plantilla especializada está retirada",
            ));
        }

        let mut state = draft(&template)?;
        let payload = apply_patch(
            &mut state,
            &patch,
            &["name", "changeNote", "fields"],
            &["name", "fields"],
        )?;

        if state == draft(&template)? {
            return Ok(MutationOutcome::NoChanges);
        }

        template = serde_json::from_value(state).map_err(|_| ClinicalError::validation())?;
        validate_present_text(Some(&template.name))?;
        validate_fields(&template.fields)?;
        template.version = next_version(template.version, &Some(base.clone()))?;

        self.mutate(
            Mutation {
                section: Section::SpecialtyTemplates,
                action: "UpdateSpecialtyTemplate".into(),
                entity_type: "specialty_template".into(),
                entity_id: template_id.into(),
                patient_id: None,
                review: None,
                depends_on: vec![],
                base: Some(base),
                payload,
                draft: draft(&template)?,
            },
            ids,
            clock,
        )
    }

    /// Retirement is terminal and keeps every previous version; the empty
    /// contract payload carries no invented content.
    pub fn retire_specialty_template(
        &mut self,
        template_id: &str,
        base: EditBase,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        let mut template = self.specialty_template(template_id)?;

        if template.template_status == SpecialtyTemplateStatus::Retired {
            return Ok(MutationOutcome::NoChanges);
        }

        template.template_status = SpecialtyTemplateStatus::Retired;
        template.version = next_version(template.version, &Some(base.clone()))?;

        self.mutate(
            Mutation {
                section: Section::SpecialtyTemplates,
                action: "RetireSpecialtyTemplate".into(),
                entity_type: "specialty_template".into(),
                entity_id: template_id.into(),
                patient_id: None,
                review: None,
                depends_on: vec![],
                base: Some(base),
                payload: json!({}),
                draft: draft(&template)?,
            },
            ids,
            clock,
        )
    }

    /// Capture validates the values against the selected accepted active
    /// template version; the payload never sends `templateVersion`.
    pub fn capture_specialty_record(
        &mut self,
        input: NewSpecialtyRecord,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        validate_instant(&input.recorded_at)?;
        let template = self.accepted_template(&input.template_id)?;
        validate_values(&template.fields, &input.values)?;
        let id = ids.new_id().to_string();
        let record = SpecialtyRecord {
            record_id: id.clone(),
            patient_id: input.patient_id,
            encounter_id: input.encounter_id,
            template_id: template.template_id.clone(),
            template_version: template.version,
            recorded_at: input.recorded_at,
            values: input.values,
            record_status: RecordStatus::Valid,
            correction_reason: None,
            created_at: None,
            updated_at: None,
            version: 1,
        };

        let depends_on: Vec<_> = self
            .provisional_dependency_for_section(Section::Encounters, record.encounter_id.as_deref())?
            .into_iter()
            .collect();

        self.mutate(
            Mutation {
                section: Section::SpecialtyTemplates,
                action: "CaptureSpecialtyRecord".into(),
                entity_type: "specialty_record".into(),
                entity_id: id,
                patient_id: Some(record.patient_id.clone()),
                review: None,
                depends_on,
                base: None,
                payload: record_payload(&record),
                draft: draft(&record)?,
            },
            ids,
            clock,
        )
    }

    /// Updates never rewrite the applied `templateVersion`; values re-validate
    /// against the accepted fields of that immutable version.
    pub fn update_specialty_record(
        &mut self,
        record_id: &str,
        base: EditBase,
        patch: Value,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        let mut record = self.visible_record(record_id)?;

        if record.record_status == RecordStatus::EnteredInError {
            return Err(ClinicalError::new(
                "INVALID_STATE_TRANSITION",
                "el registro especializado ya está anulado",
            ));
        }

        let mut state = draft(&record)?;
        let payload = apply_patch(
            &mut state,
            &patch,
            &["recordedAt", "values", "correctionReason"],
            &["recordedAt", "values"],
        )?;

        if state == draft(&record)? {
            return Ok(MutationOutcome::NoChanges);
        }

        record = serde_json::from_value(state).map_err(|_| ClinicalError::validation())?;
        validate_instant(&record.recorded_at)?;
        // The applied template version is immutable: validate against the
        // accepted fields of exactly that version, never the newest one.
        let accepted = super::adapters::outbound::accepted_template(
            self.connection,
            &self.access.context,
            &record.template_id,
            record.template_version,
        )?
        .ok_or_else(|| {
            ClinicalError::new(
                "NOT_FOUND",
                "la versión aplicada de la plantilla no está disponible",
            )
        })?;
        let template: SpecialtyTemplate =
            serde_json::from_value(accepted.state).map_err(|_| ClinicalError::validation())?;
        validate_values(&template.fields, &record.values)?;
        record.version = next_version(record.version, &Some(base.clone()))?;

        self.mutate(
            Mutation {
                section: Section::SpecialtyTemplates,
                action: "UpdateSpecialtyRecord".into(),
                entity_type: "specialty_record".into(),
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

    pub fn invalidate_specialty_record(
        &mut self,
        record_id: &str,
        base: EditBase,
        reason: Option<String>,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        let mut record = self.visible_record(record_id)?;

        if record.record_status == RecordStatus::EnteredInError {
            return Err(ClinicalError::new(
                "INVALID_STATE_TRANSITION",
                "el registro especializado ya está anulado",
            ));
        }

        validate_present_text(reason.as_deref())?;
        record.record_status = RecordStatus::EnteredInError;
        record.correction_reason = reason.clone();
        record.version = next_version(record.version, &Some(base.clone()))?;

        self.mutate(
            Mutation {
                section: Section::SpecialtyTemplates,
                action: "InvalidateSpecialtyRecord".into(),
                entity_type: "specialty_record".into(),
                entity_id: record_id.into(),
                patient_id: Some(record.patient_id.clone()),
                review: None,
                depends_on: vec![],
                base: Some(base),
                payload: json!({"correctionReason":reason}),
                draft: draft(&record)?,
            },
            ids,
            clock,
        )
    }
}
