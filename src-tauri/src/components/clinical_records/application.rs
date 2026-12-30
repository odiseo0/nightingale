use super::domain::{ClinicalError, Result, ReviewSection};
use crate::components::identity::domain::{
    AccessRole, AccessStatus, AccountAccess, ClinicalLevel, ClinicalSection,
};
use crate::components::sync::{
    adapters::outbound::SqliteOperationStore, application::record_operation, domain::NewOperation,
};
use crate::shared_kernel::{
    Clock, IdGenerator,
    id::{OperationContext, OperationId},
};
use rusqlite::{Connection, TransactionBehavior};
use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Section {
    Profile,
    Conditions,
    Allergies,
    Encounters,
    Notes,
    Measurements,
    Immunizations,
    Antecedents,
    CarePlans,
    DeclaredMedications,
    DiagnosticReports,
    SpecialtyTemplates,
}

impl Section {
    pub(crate) fn permission(self) -> ClinicalSection {
        match self {
            Self::Profile => ClinicalSection::ClinicalProfile,
            Self::Conditions => ClinicalSection::Conditions,
            Self::Allergies => ClinicalSection::Allergies,
            Self::Encounters => ClinicalSection::Encounters,
            Self::Notes => ClinicalSection::Notes,
            Self::Measurements => ClinicalSection::Measurements,
            Self::Immunizations => ClinicalSection::Immunizations,
            Self::Antecedents => ClinicalSection::Antecedents,
            Self::CarePlans => ClinicalSection::CarePlans,
            Self::DeclaredMedications => ClinicalSection::DeclaredMedications,
            Self::DiagnosticReports => ClinicalSection::DiagnosticReports,
            Self::SpecialtyTemplates => ClinicalSection::SpecialtyTemplates,
        }
    }

    pub(crate) fn table(self) -> &'static str {
        match self {
            Self::Profile => "clinical_profile_view",
            Self::Conditions => "clinical_condition_view",
            Self::Allergies => "clinical_allergy_view",
            Self::Encounters => "clinical_encounter_view",
            Self::Notes => "clinical_note_view",
            Self::Measurements => "clinical_measurement_view",
            Self::Immunizations => "clinical_immunization_view",
            Self::Antecedents => "clinical_antecedent_view",
            Self::CarePlans => "clinical_care_plan_view",
            Self::DeclaredMedications => "clinical_declared_medication_view",
            Self::DiagnosticReports => "clinical_diagnostic_report_view",
            // The templates section spans account-scoped templates, patient
            // records, and dentistry; generic per-patient reads use records.
            Self::SpecialtyTemplates => "clinical_specialty_record_view",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Accepted {
    pub state: Value,
    pub version: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Provisional {
    pub state: Value,
    pub operation_id: String,
    pub expected_version: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OperationView {
    pub operation_id: String,
    pub status: String,
    pub error: Option<String>,
    pub depends_on: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EntityView {
    pub accepted: Option<Accepted>,
    pub provisional: Option<Provisional>,
    pub operations: Vec<OperationView>,
}

impl EntityView {
    pub fn visible(&self) -> Option<&Value> {
        self.provisional
            .as_ref()
            .map(|value| &value.state)
            .or_else(|| self.accepted.as_ref().map(|value| &value.state))
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum EditBase {
    Accepted(i64),
    LocalOperation(OperationId),
}

#[derive(Debug, Clone)]
pub struct Mutation {
    /// Section that grants permission for this mutation.
    pub section: Section,
    pub action: String,
    pub entity_type: String,
    /// Remote entityKey; for reviews it stays the patient UUID.
    pub entity_id: String,
    /// `None` only for account-scoped template intentions; the SQLite check
    /// keeps patient-owned actions requiring a real patient ID.
    pub patient_id: Option<String>,
    /// Review identity: when set, the edit base resolves on the review view
    /// keyed {patient, section} instead of on `section`'s own view.
    pub review: Option<ReviewSection>,
    pub depends_on: Vec<OperationId>,
    pub base: Option<EditBase>,
    pub payload: Value,
    pub draft: Value,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum MutationOutcome {
    Saved { operation_id: String },
    NoChanges,
}

struct PreparedMutation {
    mutation: Mutation,
    expected_version: i64,
    base_operation_id: Option<String>,
    depends_on: Vec<OperationId>,
}

pub struct ClinicalRecords<'a> {
    pub connection: &'a mut Connection,
    pub access: &'a AccountAccess,
}

impl ClinicalRecords<'_> {
    pub fn read(&self, section: Section, entity_id: &str) -> Result<EntityView> {
        self.authorize(section, ClinicalLevel::Read)?;

        let view = read_entity(self.connection, &self.access.context, section, entity_id)?;
        if self.is_hidden_confidential(section, &view) {
            return Err(ClinicalError::new(
                "NOT_FOUND",
                "registro clínico no disponible",
            ));
        }
        Ok(view)
    }

    pub fn list(&self, section: Section, patient_id: &str) -> Result<Vec<EntityView>> {
        self.authorize(section, ClinicalLevel::Read)?;
        let ids = super::adapters::outbound::list_ids(
            self.connection,
            &self.access.context,
            section.table(),
            entity_type(section),
            patient_id,
        )?;
        let views = ids
            .into_iter()
            .map(|id| read_entity(self.connection, &self.access.context, section, &id))
            .collect::<Result<Vec<_>>>()?;

        Ok(views
            .into_iter()
            .filter(|view| !self.is_hidden_confidential(section, view))
            .filter(|view| {
                !matches!(section, Section::Conditions | Section::Allergies)
                    || view
                        .visible()
                        .is_some_and(|state| state["verificationStatus"] != "entered-in-error")
            })
            .collect())
    }

    pub(crate) fn list_for_owner_export(
        &self,
        section: Section,
        patient_id: &str,
    ) -> Result<Vec<EntityView>> {
        if self.access.status != AccessStatus::Active || self.access.role != AccessRole::Owner {
            return Err(ClinicalError::new(
                "PERMISSION_DENIED",
                "solo el propietario de la cuenta puede exportar el expediente clínico completo",
            ));
        }
        let ids = super::adapters::outbound::list_ids(
            self.connection,
            &self.access.context,
            section.table(),
            entity_type(section),
            patient_id,
        )?;
        ids.into_iter()
            .map(|id| read_entity(self.connection, &self.access.context, section, &id))
            .collect()
    }

    pub(crate) fn read_for_owner_export(&self, section: Section, id: &str) -> Result<EntityView> {
        if self.access.status != AccessStatus::Active || self.access.role != AccessRole::Owner {
            return Err(ClinicalError::new(
                "PERMISSION_DENIED",
                "solo el propietario de la cuenta puede exportar el expediente clínico completo",
            ));
        }
        read_entity(self.connection, &self.access.context, section, id)
    }

    pub(crate) fn is_hidden_confidential(&self, section: Section, view: &EntityView) -> bool {
        matches!(section, Section::Encounters | Section::Notes)
            && self.access.role != AccessRole::Owner
            && view
                .visible()
                .is_some_and(|state| state["isAdolescentConfidential"] == true)
    }

    pub(crate) fn require_owner_role(&self) -> Result<()> {
        if self.access.role != AccessRole::Owner {
            return Err(ClinicalError::new(
                "PERMISSION_DENIED",
                "solo el médico titular puede acceder o registrar datos confidenciales de adolescencia (LOPNNA)",
            ));
        }
        Ok(())
    }

    pub(crate) fn require_adolescent_medicine_enabled(&self) -> Result<()> {
        use rusqlite::OptionalExtension;
        let modules_json: Option<String> = self
            .connection
            .query_row(
                "SELECT enabled_specialty_modules FROM account_view WHERE account_id=?1 AND user_id=?2 AND device_id=?3",
                rusqlite::params![
                    self.access.context.account_id.as_str(),
                    self.access.context.user_id.as_str(),
                    self.access.context.device_id.as_str(),
                ],
                |row| row.get(0),
            )
            .optional()
            .map_err(storage_error)?;
        let Some(raw) = modules_json else {
            return Err(ClinicalError::new(
                "SPECIALTY_MODULE_DISABLED",
                "active el módulo de medicina del adolescente para registrar datos de adolescencia o confidenciales",
            ));
        };
        let modules: Vec<String> =
            serde_json::from_str(&raw).map_err(|_| ClinicalError::validation())?;
        if !modules.iter().any(|m| m == "adolescent_medicine") {
            return Err(ClinicalError::new(
                "SPECIALTY_MODULE_DISABLED",
                "active el módulo de medicina del adolescente para registrar datos de adolescencia o confidenciales",
            ));
        }
        Ok(())
    }

    pub(crate) fn require_confidential_owner_access(&self) -> Result<()> {
        self.require_owner_role()?;
        self.require_adolescent_medicine_enabled()
    }

    pub(crate) fn has_specialty_module(&self, module: &str) -> bool {
        super::adapters::outbound::read_account_specialty_modules(
            self.connection,
            &self.access.context,
        )
        .ok()
        .is_some_and(|modules| modules.iter().any(|m| m == module))
    }

    pub(crate) fn require_pediatrics_enabled(&self) -> Result<()> {
        if self.has_specialty_module("pediatrics")
            || self.has_specialty_module("pediatric_dentistry")
        {
            Ok(())
        } else {
            Err(ClinicalError::new(
                "SPECIALTY_MODULE_DISABLED",
                "el módulo de pediatría no está habilitado para esta cuenta",
            ))
        }
    }

    pub(crate) fn require_neonatology_enabled(&self) -> Result<()> {
        if self.has_specialty_module("neonatology") {
            Ok(())
        } else {
            Err(ClinicalError::new(
                "SPECIALTY_MODULE_DISABLED",
                "el submódulo de neonatología no está habilitado para esta cuenta",
            ))
        }
    }

    pub(crate) fn require_pediatric_dentistry_enabled(&self) -> Result<()> {
        if self.has_specialty_module("pediatric_dentistry")
            || (self.has_specialty_module("pediatrics") && self.has_specialty_module("dentistry"))
        {
            Ok(())
        } else {
            Err(ClinicalError::new(
                "SPECIALTY_MODULE_DISABLED",
                "el módulo de odontopediatría no está habilitado para esta cuenta",
            ))
        }
    }

    /// Account-scoped template listing, retired versions included.
    pub fn templates(&self) -> Result<Vec<(String, i64)>> {
        self.authorize(Section::SpecialtyTemplates, ClinicalLevel::Read)?;

        super::adapters::outbound::list_templates(self.connection, &self.access.context)
    }

    fn prepare_mutation(&self, mutation: Mutation) -> Result<Option<PreparedMutation>> {
        self.authorize(mutation.section, ClinicalLevel::ReadWrite)?;
        if !self.access.allows_offline(&mutation.action) {
            return Err(ClinicalError::new(
                "PERMISSION_DENIED",
                "no tiene permiso local para esta acción clínica",
            ));
        }
        if !mutation.payload.is_object()
            || !mutation.draft.is_object()
            || mutation.entity_id.is_empty()
        {
            return Err(ClinicalError::validation());
        }

        // Account-scoped template intentions carry no patient; every
        // patient-owned action still requires a real patient ID.
        let account_scoped = mutation.patient_id.is_none();
        if account_scoped != (mutation.entity_type == "specialty_template") {
            return Err(ClinicalError::validation());
        }

        if mutation
            .patient_id
            .as_ref()
            .is_some_and(|patient_id| patient_id.is_empty())
        {
            return Err(ClinicalError::validation());
        }

        let current = if mutation.entity_type == "specialty_template" {
            read_template(self.connection, &self.access.context, &mutation.entity_id)?
        } else if let Some(view) =
            super::adapters::outbound::stage_three_view(&mutation.entity_type)
        {
            // Stage 3 entities resolve on their own view, including children
            // (goals, actions, reviews, results, treatments).
            read_entity_kind(
                self.connection,
                &self.access.context,
                view.table,
                view.entity_type,
                &mutation.entity_id,
            )?
        } else if let Some(section) = mutation.review {
            read_review(
                self.connection,
                &self.access.context,
                mutation
                    .patient_id
                    .as_deref()
                    .ok_or_else(ClinicalError::validation)?,
                section,
            )?
        } else {
            read_entity(
                self.connection,
                &self.access.context,
                mutation.section,
                &mutation.entity_id,
            )?
        };

        if current.visible() == Some(&mutation.draft) {
            return Ok(None);
        }

        let (expected_version, base_operation_id, mut depends_on) =
            resolve_base(&current, &mutation)?;

        if let Some(patient_id) = mutation.patient_id.as_deref()
            && let Some(op_str) = super::adapters::outbound::provisional_patient_operation(
                self.connection,
                &self.access.context,
                patient_id,
            )?
        {
            let dep = OperationId::try_from(op_str).map_err(|_| ClinicalError::validation())?;
            if !depends_on.contains(&dep) {
                depends_on.push(dep);
            }
            if depends_on.len() > 8 {
                return Err(ClinicalError::validation());
            }
        }

        for dependency in &depends_on {
            let result = SqliteOperationStore
                .operation_result(self.connection, &self.access.context, dependency)
                .map_err(local_error)?
                .ok_or_else(|| {
                    ClinicalError::new(
                        "DEPENDENCY_FAILED",
                        "una dependencia clínica no está disponible",
                    )
                })?;

            if result.review_code.is_some()
                || !matches!(
                    result.status,
                    crate::components::sync::domain::OperationStatus::Pending
                        | crate::components::sync::domain::OperationStatus::InFlight
                        | crate::components::sync::domain::OperationStatus::Unknown
                        | crate::components::sync::domain::OperationStatus::Retryable
                        | crate::components::sync::domain::OperationStatus::Accepted
                )
            {
                return Err(ClinicalError::new(
                    "DEPENDENCY_FAILED",
                    "revise una dependencia clínica previa",
                ));
            }
        }

        Ok(Some(PreparedMutation {
            mutation,
            expected_version,
            base_operation_id,
            depends_on,
        }))
    }

    pub fn mutate(
        &mut self,
        mutation: Mutation,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        let Some(prepared) = self.prepare_mutation(mutation)? else {
            return Ok(MutationOutcome::NoChanges);
        };
        let context = self.access.context.clone();
        let tx = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(storage_error)?;
        let created_at = clock
            .now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_err(|_| ClinicalError::new("INTERNAL_ERROR", "reloj local no disponible"))?
            .as_millis() as i64;
        let operation_id = record_operation(
            &tx,
            &SqliteOperationStore,
            ids,
            clock,
            NewOperation {
                context,
                depends_on: prepared.depends_on.clone(),
                action: prepared.mutation.action.clone(),
                entity_type: prepared.mutation.entity_type.clone(),
                entity_key: Value::String(prepared.mutation.entity_id.clone()),
                expected_version: prepared.expected_version,
                payload: prepared.mutation.payload.clone(),
                occurred_at_local: None,
            },
        )
        .map_err(local_error)?;
        super::adapters::outbound::insert_intent(
            &tx,
            &self.access.context,
            &prepared.mutation,
            &operation_id.to_string(),
            prepared.expected_version,
            prepared.base_operation_id,
            &prepared.depends_on,
            created_at,
        )?;
        tx.commit().map_err(storage_error)?;

        Ok(MutationOutcome::Saved {
            operation_id: operation_id.to_string(),
        })
    }

    /// Validates and persists multiple clinical mutations atomically in a single SQLite transaction.
    pub fn mutate_batch(
        &mut self,
        mutations: Vec<Mutation>,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<Vec<MutationOutcome>> {
        if mutations.is_empty() || mutations.len() > 50 {
            return Err(ClinicalError::validation());
        }
        let mut seen = std::collections::BTreeSet::new();
        let mut prepared_list = Vec::with_capacity(mutations.len());
        for mutation in mutations {
            if !seen.insert((mutation.entity_type.clone(), mutation.entity_id.clone())) {
                return Err(ClinicalError::validation());
            }
            let Some(prepared) = self.prepare_mutation(mutation)? else {
                return Err(ClinicalError::validation());
            };
            prepared_list.push(prepared);
        }

        let context = self.access.context.clone();
        let tx = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(storage_error)?;
        let created_at = clock
            .now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_err(|_| ClinicalError::new("INTERNAL_ERROR", "reloj local no disponible"))?
            .as_millis() as i64;
        let mut outcomes = Vec::with_capacity(prepared_list.len());
        for prepared in prepared_list {
            let operation_id = record_operation(
                &tx,
                &SqliteOperationStore,
                ids,
                clock,
                NewOperation {
                    context: context.clone(),
                    depends_on: prepared.depends_on.clone(),
                    action: prepared.mutation.action.clone(),
                    entity_type: prepared.mutation.entity_type.clone(),
                    entity_key: Value::String(prepared.mutation.entity_id.clone()),
                    expected_version: prepared.expected_version,
                    payload: prepared.mutation.payload.clone(),
                    occurred_at_local: None,
                },
            )
            .map_err(local_error)?;
            super::adapters::outbound::insert_intent(
                &tx,
                &self.access.context,
                &prepared.mutation,
                &operation_id.to_string(),
                prepared.expected_version,
                prepared.base_operation_id,
                &prepared.depends_on,
                created_at,
            )?;
            outcomes.push(MutationOutcome::Saved {
                operation_id: operation_id.to_string(),
            });
        }
        tx.commit().map_err(storage_error)?;

        Ok(outcomes)
    }

    pub(crate) fn visible<T: serde::de::DeserializeOwned>(
        &self,
        section: Section,
        id: &str,
    ) -> Result<T> {
        self.read(section, id)?
            .visible()
            .cloned()
            .map(|state| serde_json::from_value(state).map_err(|_| ClinicalError::validation()))
            .transpose()?
            .ok_or_else(|| ClinicalError::new("NOT_FOUND", "registro clínico no disponible"))
    }

    pub(crate) fn provisional_dependency_for_section(
        &self,
        section: Section,
        entity_id: Option<&str>,
    ) -> Result<Option<OperationId>> {
        let Some(id) = entity_id else {
            return Ok(None);
        };
        let view = read_entity(self.connection, &self.access.context, section, id)?;
        view.provisional
            .map(|p| OperationId::try_from(p.operation_id).map_err(|_| ClinicalError::validation()))
            .transpose()
    }

    pub(crate) fn provisional_dependency_for_kind(
        &self,
        table: &str,
        entity_type: &str,
        entity_id: Option<&str>,
    ) -> Result<Option<OperationId>> {
        let Some(id) = entity_id else {
            return Ok(None);
        };
        let view = read_entity_kind(
            self.connection,
            &self.access.context,
            table,
            entity_type,
            id,
        )?;
        view.provisional
            .map(|p| OperationId::try_from(p.operation_id).map_err(|_| ClinicalError::validation()))
            .transpose()
    }

    pub(crate) fn provisional_appointment_dependency(
        &self,
        appointment_id: Option<&str>,
    ) -> Result<Option<OperationId>> {
        let Some(id) = appointment_id else {
            return Ok(None);
        };
        super::adapters::outbound::provisional_appointment_operation(
            self.connection,
            &self.access.context,
            id,
        )?
        .map(|op| OperationId::try_from(op).map_err(|_| ClinicalError::validation()))
        .transpose()
    }

    pub(crate) fn authorize(&self, section: Section, required: ClinicalLevel) -> Result<()> {
        let level = self.access.clinical_level(section.permission());
        let allowed = self.access.status == AccessStatus::Active
            && match required {
                ClinicalLevel::Read => level != ClinicalLevel::None,
                ClinicalLevel::ReadWrite => level == ClinicalLevel::ReadWrite,
                ClinicalLevel::None => false,
            };

        if allowed {
            Ok(())
        } else {
            Err(ClinicalError::new(
                "PERMISSION_DENIED",
                "no tiene permiso para esta sección clínica",
            ))
        }
    }
}

fn resolve_base(
    current: &EntityView,
    mutation: &Mutation,
) -> Result<(i64, Option<String>, Vec<OperationId>)> {
    let (version, base, mut dependencies) =
        match (&mutation.base, &current.accepted, &current.provisional) {
            (None, None, None) => Ok((0, None, vec![])),
            (None, _, _) => Err(version_conflict()),
            (Some(EditBase::Accepted(version)), Some(accepted), None)
                if *version > 0 && accepted.version == *version =>
            {
                Ok((*version, None, vec![]))
            }

            (Some(EditBase::LocalOperation(id)), _, Some(provisional))
                if provisional.operation_id == id.as_str() =>
            {
                if current.operations.iter().any(|operation| {
                    !matches!(
                        operation.status.as_str(),
                        "pending" | "in_flight" | "unknown" | "retryable" | "accepted"
                    )
                }) {
                    return Err(ClinicalError::new(
                        "DEPENDENCY_FAILED",
                        "revise la operación clínica previa",
                    ));
                }

                let version = provisional
                    .expected_version
                    .checked_add(1)
                    .ok_or_else(version_conflict)?;

                Ok((version, Some(id.as_str().into()), vec![id.clone()]))
            }
            _ => Err(version_conflict()),
        }?;

    dependencies.extend(mutation.depends_on.iter().cloned());
    let unique = dependencies
        .iter()
        .map(OperationId::as_str)
        .collect::<std::collections::BTreeSet<_>>();

    if dependencies.len() > 8 || unique.len() != dependencies.len() {
        return Err(ClinicalError::validation());
    }

    Ok((version, base, dependencies))
}

fn version_conflict() -> ClinicalError {
    ClinicalError::new(
        "VERSION_CONFLICT",
        "la base clínica cambió; consulte de nuevo",
    )
}

pub(crate) fn read_entity(
    connection: &Connection,
    scope: &OperationContext,
    section: Section,
    entity_id: &str,
) -> Result<EntityView> {
    read_entity_kind(
        connection,
        scope,
        section.table(),
        entity_type(section),
        entity_id,
    )
}

pub(crate) fn read_entity_kind(
    connection: &Connection,
    scope: &OperationContext,
    table: &str,
    entity_type: &str,
    entity_id: &str,
) -> Result<EntityView> {
    let accepted = super::adapters::outbound::accepted(connection, scope, table, entity_id)?;
    let intents = super::adapters::outbound::intents(connection, scope, entity_type, entity_id)?;

    entity_view(connection, scope, accepted, intents)
}

/// Reads the review of one section for one patient. Reviews never leak across
/// sections: accepted rows are keyed {patient, section} and local intentions
/// are filtered by the section recorded in their draft.
pub(crate) fn read_review(
    connection: &Connection,
    scope: &OperationContext,
    patient_id: &str,
    section: ReviewSection,
) -> Result<EntityView> {
    let key = review_key(section);
    let accepted = super::adapters::outbound::accepted_review(connection, scope, patient_id, key)?;
    let intents = super::adapters::outbound::review_intents(connection, scope, patient_id, key)?;

    entity_view(connection, scope, accepted, intents)
}

pub(crate) fn review_key(section: ReviewSection) -> &'static str {
    match section {
        ReviewSection::Conditions => "conditions",
        ReviewSection::Allergies => "allergies",
    }
}

/// Reads one account-scoped template across its composite versions: the
/// accepted state is the newest stored version, and local intentions chain on
/// the template ID, so edits resolve against the latest known base.
pub(crate) fn read_template(
    connection: &Connection,
    scope: &OperationContext,
    template_id: &str,
) -> Result<EntityView> {
    let accepted = super::adapters::outbound::latest_template(connection, scope, template_id)?;
    let intents =
        super::adapters::outbound::intents(connection, scope, "specialty_template", template_id)?;

    entity_view(connection, scope, accepted, intents)
}

fn entity_view(
    connection: &Connection,
    scope: &OperationContext,
    accepted: Option<Accepted>,
    intents: Vec<super::adapters::outbound::LocalIntent>,
) -> Result<EntityView> {
    let accepted_version = accepted.as_ref().map(|value| value.version);
    let mut unresolved = Vec::new();

    for intent in &intents {
        let operation_id =
            OperationId::try_from(intent.operation_id.clone()).map_err(local_error)?;
        let result = SqliteOperationStore
            .operation_result(connection, scope, &operation_id)
            .map_err(local_error)?;
        let confirmed = result.as_ref().is_some_and(|result| {
            result.review_code.is_none()
                && result.status == crate::components::sync::domain::OperationStatus::Accepted
                && result
                    .result
                    .as_ref()
                    .and_then(|value| value.get("entityVersion"))
                    .and_then(Value::as_i64)
                    .is_some_and(|confirmed| {
                        confirmed > intent.expected_version
                            && accepted_version.is_some_and(|version| version >= confirmed)
                    })
        });

        if !confirmed {
            unresolved.push(intent.clone());
        }
    }

    let provisional = unresolved.last().map(|intent| Provisional {
        state: intent.draft.clone(),
        operation_id: intent.operation_id.clone(),
        expected_version: intent.expected_version,
    });

    let operations = intents
        .into_iter()
        .map(|intent| {
            let result = SqliteOperationStore
                .operation_result(
                    connection,
                    scope,
                    &OperationId::try_from(intent.operation_id.clone()).map_err(local_error)?,
                )
                .map_err(local_error)?;

            Ok(OperationView {
                operation_id: intent.operation_id,
                status: result
                    .as_ref()
                    .map_or("pending", |result| result.status.as_str())
                    .into(),
                error: result
                    .and_then(|result| result.review_code)
                    .and_then(|code| serde_json::to_value(code).ok())
                    .and_then(|code| code.as_str().map(str::to_owned)),
                depends_on: intent.depends_on,
            })
        })
        .collect::<Result<Vec<_>>>()?;

    Ok(EntityView {
        accepted,
        provisional,
        operations,
    })
}

pub(crate) fn entity_type(section: Section) -> &'static str {
    match section {
        Section::Profile => "patient_clinical_profile",
        Section::Conditions => "patient_condition",
        Section::Allergies => "patient_allergy_intolerance",
        Section::Encounters => "clinical_encounter",
        Section::Notes => "patient_note",
        Section::Measurements => "patient_measurement",
        Section::Immunizations => "patient_immunization",
        Section::Antecedents => "patient_antecedent",
        Section::CarePlans => "care_plan",
        Section::DeclaredMedications => "declared_medication",
        Section::DiagnosticReports => "diagnostic_report",
        Section::SpecialtyTemplates => "specialty_record",
    }
}

pub(crate) fn storage_error(_: rusqlite::Error) -> ClinicalError {
    ClinicalError::new("INTERNAL_ERROR", "almacenamiento clínico no disponible")
}

pub(crate) fn local_error(error: crate::shared_kernel::NightingaleError) -> ClinicalError {
    let code = serde_json::to_value(error.code)
        .ok()
        .and_then(|value| value.as_str().map(str::to_owned))
        .unwrap_or_else(|| "INTERNAL_ERROR".into());

    ClinicalError::new(&code, "no se pudo guardar el trabajo clínico")
}

pub(crate) fn next_version(current: i64, base: &Option<EditBase>) -> Result<i64> {
    match (current, base) {
        (0, None) => Ok(1),
        (version, Some(EditBase::Accepted(expected))) if version == *expected => Ok(version + 1),
        (version, Some(EditBase::LocalOperation(_))) if version > 0 => Ok(version + 1),
        _ => Err(ClinicalError::new(
            "VERSION_CONFLICT",
            "la base clínica cambió; consulte de nuevo",
        )),
    }
}

pub(crate) fn apply_patch(
    current: &mut Value,
    patch: &Value,
    allowed: &[&str],
    non_nullable: &[&str],
) -> Result<Value> {
    let patch = patch.as_object().ok_or_else(ClinicalError::validation)?;

    if patch.is_empty() || patch.keys().any(|key| !allowed.contains(&key.as_str())) {
        return Err(ClinicalError::validation());
    }

    let current = current
        .as_object_mut()
        .ok_or_else(ClinicalError::validation)?;

    for (key, value) in patch {
        if value.is_null() && non_nullable.contains(&key.as_str()) {
            return Err(ClinicalError::validation());
        }

        current.insert(key.clone(), value.clone());
    }

    Ok(Value::Object(patch.clone()))
}
