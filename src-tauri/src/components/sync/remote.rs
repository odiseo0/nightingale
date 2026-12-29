use super::{
    adapters::{control::SqliteSyncControlStore, remote_models::RemoteState},
    application::{InboxStore, RemoteProjectionStore},
    domain::RemoteItem,
};
use crate::shared_kernel::{
    NightingaleError, Result,
    id::{OperationContext, OperationId, canonical_uuid_v7},
};
use rusqlite::{Connection, Transaction, TransactionBehavior};
use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum EntityType {
    Account,
    AccountDevice,
    Membership,
    Invitation,
    Professional,
    PatientProfile,
    PatientIdentifier,
    ContactPerson,
    PatientContact,
    Service,
    ServicePrice,
    ServiceOffer,
    ScheduleRule,
    ScheduleException,
    ScheduleBlock,
    Appointment,
    AppointmentBookingReason,
    AppointmentHistory,
    PatientClinicalProfile,
    PatientCondition,
    PatientClinicalSectionReview,
    PatientAllergyIntolerance,
    ClinicalEncounter,
    EncounterDiagnosis,
    ClinicalEncounterAddendum,
    PatientNote,
    PatientMeasurement,
    PatientImmunization,
    PatientAntecedent,
    DeclaredMedication,
    CarePlan,
    CarePlanGoal,
    CarePlanAction,
    CarePlanReview,
    DiagnosticReport,
    DiagnosticReportResult,
    ReportAttachment,
    SpecialtyTemplate,
    SpecialtyRecord,
    DentalFinding,
    DentalTreatment,
    DentalPeriodontalChart,
    DentalSessionNote,
    DentalLabOrder,
    PediatricDentalPreventiveRecord,
    PediatricDevelopmentAssessment,
    PediatricScreening,
    PediatricPhysicalExam,
    GeneralPhysicalExam,
    PediatricAdolescentAssessment,
    ClinicalDocument,
    InventoryLocation,
    InventorySupplier,
    InventoryItem,
    InventoryBatch,
    InventoryMovement,
    InventoryRestockOrder,
    ServiceOfferPrice,
    BillingCharge,
    BillingPayment,
}

#[derive(Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ChangeKind {
    Upsert,
    Remove,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncChange {
    pub entity_type: EntityType,
    pub entity_key: Value,
    pub entity_version: i64,
    pub change_kind: ChangeKind,
    pub state: Value,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChangeGroup {
    pub group_id: OperationId,
    pub operation_id: OperationId,
    pub accepted_at: String,
    pub changes: Vec<SyncChange>,
}

/// The state type follows entityType, never a guess from the state's fields.
pub enum RemoteChange {
    Upsert {
        item: RemoteItem,
        state: Box<RemoteState>,
    },
    Remove {
        entity_type: EntityType,
        key: Value,
    },
}

/// A component writes only its accepted view, using this transaction.
/// Do not write local intentions or perform network work in this port.
pub trait RemoteProjector {
    /// Clears only this installation's accepted view for snapshot replacement.
    fn reset(&self, tx: &Transaction, scope: &OperationContext) -> Result<()>;

    fn project(
        &self,
        tx: &Transaction,
        scope: &OperationContext,
        change: &RemoteChange,
    ) -> Result<()>;

    /// Called after snapshot recovery replaces views and clears `sync_inbox`.
    fn after_snapshot(&self, _tx: &Transaction, _scope: &OperationContext) -> Result<()> {
        Ok(())
    }
}

impl RemoteProjector for () {
    fn reset(&self, _: &Transaction, _: &OperationContext) -> Result<()> {
        Ok(())
    }

    fn project(&self, _: &Transaction, _: &OperationContext, _: &RemoteChange) -> Result<()> {
        Ok(())
    }
}

pub(crate) fn storage_error(_: rusqlite::Error) -> NightingaleError {
    NightingaleError::internal("almacén de entrada no disponible")
}

fn invalid() -> NightingaleError {
    NightingaleError::validation("proyección remota inválida")
}

impl EntityType {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Account => "account",
            Self::AccountDevice => "account_device",
            Self::Membership => "membership",
            Self::Invitation => "invitation",
            Self::Professional => "professional",
            Self::PatientProfile => "patient_profile",
            Self::PatientIdentifier => "patient_identifier",
            Self::ContactPerson => "contact_person",
            Self::PatientContact => "patient_contact",
            Self::Service => "service",
            Self::ServicePrice => "service_price",
            Self::ServiceOffer => "service_offer",
            Self::ScheduleRule => "schedule_rule",
            Self::ScheduleException => "schedule_exception",
            Self::ScheduleBlock => "schedule_block",
            Self::Appointment => "appointment",
            Self::AppointmentBookingReason => "appointment_booking_reason",
            Self::AppointmentHistory => "appointment_history",
            Self::PatientClinicalProfile => "patient_clinical_profile",
            Self::PatientCondition => "patient_condition",
            Self::PatientClinicalSectionReview => "patient_clinical_section_review",
            Self::PatientAllergyIntolerance => "patient_allergy_intolerance",
            Self::ClinicalEncounter => "clinical_encounter",
            Self::EncounterDiagnosis => "encounter_diagnosis",
            Self::ClinicalEncounterAddendum => "clinical_encounter_addendum",
            Self::PatientNote => "patient_note",
            Self::PatientMeasurement => "patient_measurement",
            Self::PatientImmunization => "patient_immunization",
            Self::PatientAntecedent => "patient_antecedent",
            Self::DeclaredMedication => "declared_medication",
            Self::CarePlan => "care_plan",
            Self::CarePlanGoal => "care_plan_goal",
            Self::CarePlanAction => "care_plan_action",
            Self::CarePlanReview => "care_plan_review",
            Self::DiagnosticReport => "diagnostic_report",
            Self::DiagnosticReportResult => "diagnostic_report_result",
            Self::ReportAttachment => "report_attachment",
            Self::SpecialtyTemplate => "specialty_template",
            Self::SpecialtyRecord => "specialty_record",
            Self::DentalFinding => "dental_finding",
            Self::DentalTreatment => "dental_treatment",
            Self::DentalPeriodontalChart => "dental_periodontal_chart",
            Self::DentalSessionNote => "dental_session_note",
            Self::DentalLabOrder => "dental_lab_order",
            Self::PediatricDentalPreventiveRecord => "pediatric_dental_preventive_record",
            Self::PediatricDevelopmentAssessment => "pediatric_development_assessment",
            Self::PediatricScreening => "pediatric_screening",
            Self::PediatricPhysicalExam => "pediatric_physical_exam",
            Self::GeneralPhysicalExam => "general_physical_exam",
            Self::PediatricAdolescentAssessment => "pediatric_adolescent_assessment",
            Self::ClinicalDocument => "clinical_document",
            Self::InventoryLocation => "inventory_location",
            Self::InventorySupplier => "inventory_supplier",
            Self::InventoryItem => "inventory_item",
            Self::InventoryBatch => "inventory_batch",
            Self::InventoryMovement => "inventory_movement",
            Self::InventoryRestockOrder => "inventory_restock_order",
            Self::ServiceOfferPrice => "service_offer_price",
            Self::BillingCharge => "billing_charge",
            Self::BillingPayment => "billing_payment",
        }
    }

    fn validate_key(self, key: &Value) -> Result<()> {
        let fields: &[&str] = match self {
            Self::PatientContact => &["patientId", "contactPersonId"],
            Self::ServiceOffer | Self::ServiceOfferPrice => &["professionalId", "serviceId"],
            Self::SpecialtyTemplate => {
                // Account-scoped composite identity {templateId, version}.
                let object = key.as_object().ok_or_else(invalid)?;

                if object.len() != 2
                    || object
                        .get("version")
                        .and_then(Value::as_i64)
                        .is_none_or(|version| version < 1)
                {
                    return Err(invalid());
                }

                return canonical_uuid_v7(
                    object
                        .get("templateId")
                        .and_then(Value::as_str)
                        .ok_or_else(invalid)?,
                )
                .map(|_| ());
            }
            Self::PatientClinicalSectionReview => {
                let object = key.as_object().ok_or_else(invalid)?;

                if object.len() != 2
                    || !matches!(
                        object.get("section").and_then(Value::as_str),
                        Some("conditions" | "allergies")
                    )
                {
                    return Err(invalid());
                }

                return canonical_uuid_v7(
                    object
                        .get("patientId")
                        .and_then(Value::as_str)
                        .ok_or_else(invalid)?,
                )
                .map(|_| ());
            }
            _ => return canonical_uuid_v7(key.as_str().ok_or_else(invalid)?).map(|_| ()),
        };
        let object = key.as_object().ok_or_else(invalid)?;

        if object.len() != fields.len() {
            return Err(invalid());
        }

        for field in fields {
            canonical_uuid_v7(
                object
                    .get(*field)
                    .and_then(Value::as_str)
                    .ok_or_else(invalid)?,
            )?;
        }

        Ok(())
    }
}

impl SyncChange {
    pub fn translate(&self, scope: &OperationContext) -> Result<RemoteChange> {
        self.entity_type.validate_key(&self.entity_key)?;

        if self.entity_version < 1 {
            return Err(invalid());
        }

        if let ChangeKind::Remove = self.change_kind {
            if !self.state.is_null() {
                return Err(invalid());
            }

            return Ok(RemoteChange::Remove {
                entity_type: self.entity_type,
                key: self.entity_key.clone(),
            });
        }

        let state: RemoteState = serde_json::from_value(serde_json::json!({
            "entityType": self.entity_type, "state": self.state
        }))
        .map_err(|_| invalid())?;

        if state.version() != self.entity_version
            || state.key() != self.entity_key
            || self
                .state
                .get("accountId")
                .is_some_and(|id| !id.is_null() && id.as_str() != Some(scope.account_id.as_str()))
            || (self.entity_type == EntityType::Account
                && self.entity_key.as_str() != Some(scope.account_id.as_str()))
            || matches!(&state, RemoteState::ServiceOffer(offer) if offer.service_version < 1)
        {
            return Err(invalid());
        }

        Ok(RemoteChange::Upsert {
            item: RemoteItem {
                entity_type: self.entity_type.as_str().to_owned(),
                entity_key: self.entity_key.clone(),
                entity_version: self.entity_version,
                state: self.state.clone(),
            },
            state: Box::new(state),
        })
    }
}

/// Applies a complete group list, or leaves all tables unchanged on failure.
pub fn apply_groups(
    connection: &mut Connection,
    scope: &OperationContext,
    groups: &[ChangeGroup],
    projector: &impl RemoteProjector,
) -> Result<()> {
    // Dropping the transaction on error also rolls back a component projector.
    // https://docs.rs/rusqlite/0.40.2/rusqlite/struct.Transaction.html
    let tx = connection
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(storage_error)?;

    for group in groups {
        apply_group(&tx, scope, group, projector)?;
    }

    tx.commit().map_err(storage_error)
}

pub(crate) fn apply_group(
    tx: &Transaction,
    scope: &OperationContext,
    group: &ChangeGroup,
    projector: &impl RemoteProjector,
) -> Result<()> {
    let store = SqliteSyncControlStore;

    if !store.record_group(tx, scope, &group.group_id, &group.operation_id)? {
        return Ok(());
    }

    for change in &group.changes {
        let change = change.translate(scope)?;

        match &change {
            RemoteChange::Upsert { item, .. } => {
                // Equal offer versions can carry a newer catalog version.
                if store
                    .item(tx, scope, &item.entity_type, &item.entity_key)?
                    .is_some_and(|stored| stored.entity_version > item.entity_version)
                {
                    continue;
                }

                store.upsert(tx, scope, item)?;
            }
            RemoteChange::Remove { entity_type, key } => {
                store.remove(tx, scope, entity_type.as_str(), key)?
            }
        }

        projector.project(tx, scope, &change)?;
    }

    Ok(())
}
