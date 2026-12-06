// Report, result, correction, and attachment IPC commands (T22).
use super::super::application::{ClinicalRecords, EntityView, MutationOutcome};
use super::super::domain::ClinicalError;
use super::super::reports::{
    CorrectionInput, NewDiagnosticReport, NewDiagnosticResult, NewReportAttachment,
};
use super::inbound::{BaseDto, CreateRequest, EditRequest, EntityRequest, InvalidateRequest};
use crate::components::identity::repository::SqliteAccessStore;
use crate::shared_kernel::{SystemClock, UuidV7Generator};
use rusqlite::Connection;
use std::sync::Mutex;
use tauri::State;

macro_rules! create {
    ($name:ident,$method:ident,$input:ty) => {
        #[tauri::command]
        pub fn $name(
            connection: State<Mutex<Connection>>,
            request: CreateRequest,
        ) -> std::result::Result<MutationOutcome, ClinicalError> {
            with(&connection, |records| {
                records.$method(
                    serde_json::from_value::<$input>(request.input)
                        .map_err(|_| ClinicalError::validation())?,
                    &UuidV7Generator,
                    &SystemClock,
                )
            })
        }
    };
}

macro_rules! update {
    ($name:ident,$method:ident) => {
        #[tauri::command]
        pub fn $name(
            connection: State<Mutex<Connection>>,
            request: EditRequest,
        ) -> std::result::Result<MutationOutcome, ClinicalError> {
            with(&connection, |records| {
                records.$method(
                    &request.entity_id,
                    request.base.base()?,
                    request.patch,
                    &UuidV7Generator,
                    &SystemClock,
                )
            })
        }
    };
}

macro_rules! invalidate {
    ($name:ident,$method:ident) => {
        #[tauri::command]
        pub fn $name(
            connection: State<Mutex<Connection>>,
            request: InvalidateRequest,
        ) -> std::result::Result<MutationOutcome, ClinicalError> {
            with(&connection, |records| {
                records.$method(
                    &request.entity_id,
                    request.base.base()?,
                    request.correction_reason,
                    &UuidV7Generator,
                    &SystemClock,
                )
            })
        }
    };
}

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

create!(
    clinical_create_diagnostic_report,
    create_diagnostic_report,
    NewDiagnosticReport
);
create!(
    clinical_add_diagnostic_report_result,
    add_diagnostic_result,
    NewDiagnosticResult
);
create!(
    clinical_upload_report_attachment,
    upload_report_attachment,
    NewReportAttachment
);
update!(clinical_update_diagnostic_report, update_diagnostic_report);
update!(
    clinical_update_diagnostic_report_result,
    update_diagnostic_result
);
invalidate!(
    clinical_invalidate_diagnostic_report,
    invalidate_diagnostic_report
);
invalidate!(
    clinical_invalidate_diagnostic_report_result,
    invalidate_diagnostic_result
);
invalidate!(
    clinical_invalidate_report_attachment,
    invalidate_report_attachment
);

#[tauri::command]
pub fn clinical_correct_diagnostic_report(
    connection: State<Mutex<Connection>>,
    request: CorrectReportRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    with(&connection, |records| {
        records.correct_diagnostic_report(
            &request.entity_id,
            request.base.base()?,
            request.correction,
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CorrectReportRequest {
    pub entity_id: String,
    pub base: BaseDto,
    pub correction: CorrectionInput,
}

#[tauri::command]
pub fn clinical_list_diagnostic_reports(
    connection: State<Mutex<Connection>>,
    request: EntityRequest,
) -> std::result::Result<Vec<EntityView>, ClinicalError> {
    with(&connection, |records| {
        records.list(
            super::super::application::Section::DiagnosticReports,
            &request.patient_id,
        )
    })
}

#[tauri::command]
pub fn clinical_get_diagnostic_report(
    connection: State<Mutex<Connection>>,
    request: EntityRequest,
) -> std::result::Result<EntityView, ClinicalError> {
    let id = request.entity_id.ok_or_else(ClinicalError::validation)?;
    with(&connection, |records| {
        records.read(super::super::application::Section::DiagnosticReports, &id)
    })
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ResultsRequest {
    pub patient_id: String,
    pub report_id: String,
}

#[tauri::command]
pub fn clinical_list_diagnostic_report_results(
    connection: State<Mutex<Connection>>,
    request: ResultsRequest,
) -> std::result::Result<Vec<EntityView>, ClinicalError> {
    with(&connection, |records| {
        records.list_diagnostic_results(&request.patient_id, &request.report_id)
    })
}

#[tauri::command]
pub fn clinical_get_report_attachment(
    connection: State<Mutex<Connection>>,
    request: EntityRequest,
) -> std::result::Result<EntityView, ClinicalError> {
    let id = request.entity_id.ok_or_else(ClinicalError::validation)?;
    with(&connection, |records| records.report_attachment_view(&id))
}

#[tauri::command]
pub fn clinical_list_report_attachments(
    connection: State<Mutex<Connection>>,
    request: ResultsRequest,
) -> std::result::Result<Vec<EntityView>, ClinicalError> {
    with(&connection, |records| {
        records.list_report_attachments(&request.patient_id, &request.report_id)
    })
}
