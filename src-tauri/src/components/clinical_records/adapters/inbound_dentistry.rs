//! Dentistry IPC commands (T30): findings and treatments with FDI validation,
//! duplicate-active rejection, and resolve distinct from entered-in-error.
//! No odontogram or other UI is implied; these are specific typed commands.
use super::super::application::{ClinicalRecords, EntityView, MutationOutcome};
use super::super::dentistry::{
    DentalFindingKind, DentalFindingStatus, NewDentalFinding, NewDentalTreatment,
};
use super::super::domain::{ClinicalError, RecordStatus};
use super::inbound::{BaseDto, CreateRequest, EditRequest, EntityRequest, InvalidateRequest};
use crate::components::identity::repository::SqliteAccessStore;
use crate::shared_kernel::{SystemClock, UuidV7Generator};
use rusqlite::Connection;
use serde::Deserialize;
use std::sync::Mutex;
use tauri::State;

fn with<T>(
    connection: &State<Mutex<Connection>>,
    work: impl FnOnce(&mut ClinicalRecords) -> std::result::Result<T, ClinicalError>,
) -> std::result::Result<T, ClinicalError> {
    let mut connection = connection
        .lock()
        .map_err(|_| ClinicalError::new("INTERNAL_ERROR", "base local no disponible"))?;
    let access = SqliteAccessStore
        .selected_access(&connection)
        .map_err(super::super::application::local_error)?
        .ok_or_else(|| {
            ClinicalError::new(
                "AUTHENTICATION_REQUIRED",
                "inicie sesión y elija una cuenta",
            )
        })?;

    work(&mut ClinicalRecords {
        connection: &mut connection,
        access: &access,
    })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DentalFindingListRequest {
    pub patient_id: String,
    pub tooth_fdi: Option<i64>,
    pub finding_kind: Option<DentalFindingKind>,
    pub finding_status: Option<DentalFindingStatus>,
    pub record_status: Option<RecordStatus>,
}

#[tauri::command]
pub fn clinical_list_dental_findings(
    connection: State<Mutex<Connection>>,
    request: DentalFindingListRequest,
) -> std::result::Result<Vec<EntityView>, ClinicalError> {
    with(&connection, |records| {
        records.list_dental_findings(
            &request.patient_id,
            request.tooth_fdi,
            request.finding_kind,
            request.finding_status,
            request.record_status,
        )
    })
}

#[tauri::command]
pub fn clinical_get_dental_finding(
    connection: State<Mutex<Connection>>,
    request: EntityRequest,
) -> std::result::Result<EntityView, ClinicalError> {
    let id = request.entity_id.ok_or_else(ClinicalError::validation)?;
    with(&connection, |records| records.dental_finding_view(&id))
}

#[tauri::command]
pub fn clinical_record_dental_finding(
    connection: State<Mutex<Connection>>,
    request: CreateRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    with(&connection, |records| {
        records.record_dental_finding(
            serde_json::from_value::<NewDentalFinding>(request.input)
                .map_err(|_| ClinicalError::validation())?,
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[tauri::command]
pub fn clinical_update_dental_finding(
    connection: State<Mutex<Connection>>,
    request: EditRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    with(&connection, |records| {
        records.update_dental_finding(
            &request.entity_id,
            request.base.base()?,
            request.patch,
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ResolveRequest {
    pub entity_id: String,
    pub base: BaseDto,
}

#[tauri::command]
pub fn clinical_resolve_dental_finding(
    connection: State<Mutex<Connection>>,
    request: ResolveRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    with(&connection, |records| {
        records.resolve_dental_finding(
            &request.entity_id,
            request.base.base()?,
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[tauri::command]
pub fn clinical_invalidate_dental_finding(
    connection: State<Mutex<Connection>>,
    request: InvalidateRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    with(&connection, |records| {
        records.invalidate_dental_finding(
            &request.entity_id,
            request.base.base()?,
            request.correction_reason,
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DentalTreatmentListRequest {
    pub patient_id: String,
    pub finding_id: String,
}

#[tauri::command]
pub fn clinical_list_dental_treatments(
    connection: State<Mutex<Connection>>,
    request: DentalTreatmentListRequest,
) -> std::result::Result<Vec<EntityView>, ClinicalError> {
    with(&connection, |records| {
        records.list_dental_treatments(&request.patient_id, &request.finding_id)
    })
}

#[tauri::command]
pub fn clinical_get_dental_treatment(
    connection: State<Mutex<Connection>>,
    request: EntityRequest,
) -> std::result::Result<EntityView, ClinicalError> {
    let id = request.entity_id.ok_or_else(ClinicalError::validation)?;
    with(&connection, |records| records.dental_treatment_view(&id))
}

#[tauri::command]
pub fn clinical_add_dental_treatment(
    connection: State<Mutex<Connection>>,
    request: CreateRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    with(&connection, |records| {
        records.add_dental_treatment(
            serde_json::from_value::<NewDentalTreatment>(request.input)
                .map_err(|_| ClinicalError::validation())?,
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[tauri::command]
pub fn clinical_update_dental_treatment(
    connection: State<Mutex<Connection>>,
    request: EditRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    with(&connection, |records| {
        records.update_dental_treatment(
            &request.entity_id,
            request.base.base()?,
            request.patch,
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[tauri::command]
pub fn clinical_invalidate_dental_treatment(
    connection: State<Mutex<Connection>>,
    request: InvalidateRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    with(&connection, |records| {
        records.invalidate_dental_treatment(
            &request.entity_id,
            request.base.base()?,
            request.correction_reason,
            &UuidV7Generator,
            &SystemClock,
        )
    })
}
