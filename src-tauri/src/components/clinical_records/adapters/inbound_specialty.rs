//! Specialty IPC commands (T26): account-scoped template administration and
//! patient-scoped versioned records. Assistant `specialtyTemplates:read_write`
//! may mutate templates; every command derives scope from the session access.
use super::super::application::{EntityView, MutationOutcome};
use super::super::domain::ClinicalError;
use super::super::specialty::{NewSpecialtyRecord, NewSpecialtyTemplate};
use super::inbound::{BaseDto, CreateRequest, EditRequest, EntityRequest, InvalidateRequest};
use crate::components::identity::repository::SqliteAccessStore;
use crate::shared_kernel::{SystemClock, UuidV7Generator};
use rusqlite::Connection;
use serde::Deserialize;
use std::sync::Mutex;
use tauri::State;

fn with<T>(
    connection: &State<Mutex<Connection>>,
    work: impl FnOnce(
        &mut super::super::application::ClinicalRecords,
    ) -> std::result::Result<T, ClinicalError>,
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

    work(&mut super::super::application::ClinicalRecords {
        connection: &mut connection,
        access: &access,
    })
}

#[tauri::command]
pub fn clinical_list_specialty_templates(
    connection: State<Mutex<Connection>>,
) -> std::result::Result<Vec<EntityView>, ClinicalError> {
    with(&connection, |records| records.list_specialty_templates())
}

#[tauri::command]
pub fn clinical_list_specialty_template_versions(
    connection: State<Mutex<Connection>>,
) -> std::result::Result<Vec<serde_json::Value>, ClinicalError> {
    with(&connection, |records| {
        records.list_specialty_template_versions()
    })
}

#[tauri::command]
pub fn clinical_get_specialty_template(
    connection: State<Mutex<Connection>>,
    request: EntityRequest,
) -> std::result::Result<EntityView, ClinicalError> {
    let id = request.entity_id.ok_or_else(ClinicalError::validation)?;
    with(&connection, |records| records.specialty_template_view(&id))
}

#[tauri::command]
pub fn clinical_create_specialty_template(
    connection: State<Mutex<Connection>>,
    request: CreateRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    with(&connection, |records| {
        records.create_specialty_template(
            serde_json::from_value::<NewSpecialtyTemplate>(request.input)
                .map_err(|_| ClinicalError::validation())?,
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[tauri::command]
pub fn clinical_update_specialty_template(
    connection: State<Mutex<Connection>>,
    request: EditRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    with(&connection, |records| {
        records.update_specialty_template(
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
pub struct RetireRequest {
    pub entity_id: String,
    pub base: BaseDto,
}

#[tauri::command]
pub fn clinical_retire_specialty_template(
    connection: State<Mutex<Connection>>,
    request: RetireRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    with(&connection, |records| {
        records.retire_specialty_template(
            &request.entity_id,
            request.base.base()?,
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SpecialtyRecordListRequest {
    pub patient_id: String,
    pub template_id: Option<String>,
}

#[tauri::command]
pub fn clinical_list_specialty_records(
    connection: State<Mutex<Connection>>,
    request: SpecialtyRecordListRequest,
) -> std::result::Result<Vec<EntityView>, ClinicalError> {
    with(&connection, |records| {
        records.list_specialty_records(&request.patient_id, request.template_id.as_deref())
    })
}

#[tauri::command]
pub fn clinical_get_specialty_record(
    connection: State<Mutex<Connection>>,
    request: EntityRequest,
) -> std::result::Result<EntityView, ClinicalError> {
    let id = request.entity_id.ok_or_else(ClinicalError::validation)?;
    with(&connection, |records| records.specialty_record_view(&id))
}

#[tauri::command]
pub fn clinical_capture_specialty_record(
    connection: State<Mutex<Connection>>,
    request: CreateRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    with(&connection, |records| {
        records.capture_specialty_record(
            serde_json::from_value::<NewSpecialtyRecord>(request.input)
                .map_err(|_| ClinicalError::validation())?,
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[tauri::command]
pub fn clinical_update_specialty_record(
    connection: State<Mutex<Connection>>,
    request: EditRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    with(&connection, |records| {
        records.update_specialty_record(
            &request.entity_id,
            request.base.base()?,
            request.patch,
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[tauri::command]
pub fn clinical_invalidate_specialty_record(
    connection: State<Mutex<Connection>>,
    request: InvalidateRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    with(&connection, |records| {
        records.invalidate_specialty_record(
            &request.entity_id,
            request.base.base()?,
            request.correction_reason,
            &UuidV7Generator,
            &SystemClock,
        )
    })
}
