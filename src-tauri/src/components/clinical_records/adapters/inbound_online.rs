use super::super::application::Section;
use super::super::domain::ClinicalError;
use super::online::ClinicalOnline;
use crate::components::identity::desktop::{DesktopSession, credential};
use crate::components::identity::repository::{AccessStore, SqliteAccessStore};
use crate::platform::{config::APIConfig, http::APITransport};
use rusqlite::Connection;
use serde::Deserialize;
use serde_json::Value;
use std::sync::Mutex;
use tauri::{AppHandle, Manager};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RemoteRequest {
    pub patient_id: String,
    pub entity_id: Option<String>,
}

enum Query {
    History(Section, String),
    BirthChanges,
    LastVisit,
    Summary,
    Integrated,
}

fn remote_error(error: crate::platform::http::APIFailure) -> ClinicalError {
    let code = serde_json::to_value(error.code)
        .ok()
        .and_then(|v| v.as_str().map(str::to_owned))
        .unwrap_or_else(|| "TEMPORARY_FAILURE".into());

    ClinicalError::new(&code, "no se pudo completar la consulta clínica remota")
}

async fn execute(app: AppHandle, patient: String, query: Query) -> Result<Value, ClinicalError> {
    let session = app.state::<DesktopSession>();
    let _gate = session.gate.lock().await;
    let database = app.state::<Mutex<Connection>>();
    let config = APIConfig::from_environment()
        .map_err(|_| ClinicalError::new("SERVICE_UNAVAILABLE", "configure Nightingale API"))?;
    let credential = credential(&config, &database).map_err(|_| {
        ClinicalError::new(
            "AUTHENTICATION_REQUIRED",
            "inicie sesión con un dispositivo autorizado",
        )
    })?;
    let access = {
        let connection = database
            .lock()
            .map_err(|_| ClinicalError::new("INTERNAL_ERROR", "base local no disponible"))?;
        let account = SqliteAccessStore
            .context(&connection)
            .map_err(|_| ClinicalError::new("INTERNAL_ERROR", "base local no disponible"))?
            .and_then(|context| context.selected_account_id)
            .ok_or_else(|| ClinicalError::new("AUTHENTICATION_REQUIRED", "elija una cuenta"))?;
        SqliteAccessStore
            .access(
                &connection,
                &account,
                &credential.user_id,
                &credential.device_id,
            )
            .map_err(|_| ClinicalError::new("INTERNAL_ERROR", "base local no disponible"))?
            .ok_or_else(|| ClinicalError::new("PERMISSION_DENIED", "acceso local no disponible"))?
    };
    let http = APITransport::new(config).map_err(remote_error)?;
    let online = ClinicalOnline {
        http: &http,
        token: &credential.token,
        access: &access,
    };

    match query {
        Query::History(section, id) => online.history(section, &patient, &id).await,
        Query::BirthChanges => online.birth_date_changes(&patient).await,
        Query::LastVisit => online.last_visit(&patient).await,
        Query::Summary => online.measurement_summary(&patient).await,
        Query::Integrated => online.clinical_history(&patient).await,
    }
    .map_err(remote_error)
}

macro_rules! history {
    ($name:ident,$section:expr) => {
        #[tauri::command]
        pub async fn $name(app: AppHandle, request: RemoteRequest) -> Result<Value, ClinicalError> {
            execute(
                app,
                request.patient_id,
                Query::History(
                    $section,
                    request.entity_id.ok_or_else(ClinicalError::validation)?,
                ),
            )
            .await
        }
    };
}
history!(clinical_get_remote_condition_history, Section::Conditions);
history!(clinical_get_remote_allergy_history, Section::Allergies);
history!(clinical_get_remote_encounter_history, Section::Encounters);
history!(clinical_get_remote_note_history, Section::Notes);
history!(clinical_get_remote_antecedent_history, Section::Antecedents);
history!(
    clinical_get_remote_measurement_history,
    Section::Measurements
);
history!(
    clinical_get_remote_immunization_history,
    Section::Immunizations
);

#[tauri::command]
pub async fn clinical_get_remote_profile_history(
    app: AppHandle,
    request: RemoteRequest,
) -> Result<Value, ClinicalError> {
    execute(
        app,
        request.patient_id.clone(),
        Query::History(Section::Profile, request.patient_id),
    )
    .await
}

#[tauri::command]
pub async fn clinical_get_remote_birth_date_changes(
    app: AppHandle,
    request: RemoteRequest,
) -> Result<Value, ClinicalError> {
    execute(app, request.patient_id, Query::BirthChanges).await
}

#[tauri::command]
pub async fn clinical_get_remote_last_visit(
    app: AppHandle,
    request: RemoteRequest,
) -> Result<Value, ClinicalError> {
    execute(app, request.patient_id, Query::LastVisit).await
}

#[tauri::command]
pub async fn clinical_get_remote_measurement_summary(
    app: AppHandle,
    request: RemoteRequest,
) -> Result<Value, ClinicalError> {
    execute(app, request.patient_id, Query::Summary).await
}

#[tauri::command]
pub async fn clinical_get_remote_clinical_history(
    app: AppHandle,
    request: RemoteRequest,
) -> Result<Value, ClinicalError> {
    execute(app, request.patient_id, Query::Integrated).await
}
