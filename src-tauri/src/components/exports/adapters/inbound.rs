use super::{
    super::{
        application::{
            build_local_patient_clinical_json, build_local_patients_csv, require_owner_export,
        },
        domain::{ExportError, ExportPatientClinicalJsonOutput, ExportPatientsCsvOutput, Result},
    },
    online::{EXPORT_RESPONSE_LIMIT_BYTES, OnlineExports, is_offline_fallback, remote_error},
};
use crate::{
    components::{
        identity::{
            desktop::{DesktopSession, credential},
            domain::AccountAccess,
            repository::SqliteAccessStore,
        },
        patients::adapters::outbound as patients_outbound,
    },
    platform::{
        config::APIConfig,
        http::{APICode, APITransport},
    },
    shared_kernel::{Clock, SystemClock, id::canonical_uuid_v7},
};
use rusqlite::Connection;
use serde::Deserialize;
use std::sync::Mutex;
use tauri::{AppHandle, Manager};

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ExportCsvRequest {
    #[serde(default)]
    pub prefer_offline: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ExportPatientJsonRequest {
    pub patient_id: String,
    #[serde(default)]
    pub include_entered_in_error: bool,
    #[serde(default)]
    pub prefer_offline: bool,
}

fn load_selected_access(app: &AppHandle) -> Result<AccountAccess> {
    let database = app.state::<Mutex<Connection>>();
    let connection = database
        .lock()
        .map_err(|_| ExportError::internal("base local no disponible"))?;
    SqliteAccessStore
        .selected_access(&connection)
        .map_err(|_| ExportError::internal("acceso local no disponible"))?
        .ok_or_else(|| {
            ExportError::new(
                "AUTHENTICATION_REQUIRED",
                "inicie sesión y elija una cuenta",
            )
        })
}

fn load_online_export_context(
    app: &AppHandle,
    access: &AccountAccess,
) -> Option<(
    APITransport,
    crate::components::devices::activation::DeviceCredential,
)> {
    let config = APIConfig::from_environment().ok()?;
    let database = app.state::<Mutex<Connection>>();
    let cred = credential(&config, &database).ok()?;
    if cred.user_id != access.context.user_id || cred.device_id != access.context.device_id {
        return None;
    }
    let http = APITransport::new(config)
        .ok()?
        .with_response_limit(EXPORT_RESPONSE_LIMIT_BYTES);
    Some((http, cred))
}

#[tauri::command]
pub async fn exports_patients_csv(
    app: AppHandle,
    request: Option<ExportCsvRequest>,
) -> Result<ExportPatientsCsvOutput> {
    let session = app.state::<DesktopSession>();
    let _gate = session.gate.read().await;
    let access = load_selected_access(&app)?;
    require_owner_export(&access)?;
    let prefer_offline = request.is_some_and(|r| r.prefer_offline);
    let now_iso = chrono::DateTime::<chrono::Utc>::from(SystemClock.now())
        .to_rfc3339_opts(chrono::SecondsFormat::Secs, true);

    if !prefer_offline && let Some((http, cred)) = load_online_export_context(&app, &access) {
        let remote = OnlineExports {
            http: &http,
            token: &cred.token,
            scope: &access.context,
        };
        match remote.export_patients_csv(now_iso).await {
            Ok(output) => return Ok(output),
            Err(err) if is_offline_fallback(&err) => {}
            Err(err) => return Err(remote_error(err)),
        }
    }

    let database = app.state::<Mutex<Connection>>();
    let connection = database
        .lock()
        .map_err(|_| ExportError::internal("base local no disponible"))?;
    build_local_patients_csv(&connection, &access, &SystemClock)
}

#[tauri::command]
pub async fn exports_patient_clinical_json(
    app: AppHandle,
    request: ExportPatientJsonRequest,
) -> Result<ExportPatientClinicalJsonOutput> {
    let session = app.state::<DesktopSession>();
    let _gate = session.gate.read().await;
    let access = load_selected_access(&app)?;
    require_owner_export(&access)?;
    canonical_uuid_v7(&request.patient_id)
        .map_err(|_| ExportError::validation("identificador de paciente inválido"))?;
    let now_iso = chrono::DateTime::<chrono::Utc>::from(SystemClock.now())
        .to_rfc3339_opts(chrono::SecondsFormat::Secs, true);

    if !request.prefer_offline
        && let Some((http, cred)) = load_online_export_context(&app, &access)
    {
        let remote = OnlineExports {
            http: &http,
            token: &cred.token,
            scope: &access.context,
        };
        match remote
            .export_patient_clinical_json(
                &request.patient_id,
                request.include_entered_in_error,
                now_iso,
            )
            .await
        {
            Ok(output) => return Ok(output),
            Err(err) if is_offline_fallback(&err) => {}
            Err(err) if err.code == APICode::NotFound => {
                let is_local_only = {
                    let database = app.state::<Mutex<Connection>>();
                    let connection = database
                        .lock()
                        .map_err(|_| ExportError::internal("base local no disponible"))?;
                    patients_outbound::has_local_only_provisional_patient(
                        &connection,
                        &access.context,
                        &request.patient_id,
                    )
                    .unwrap_or(false)
                };
                if !is_local_only {
                    return Err(remote_error(err));
                }
            }
            Err(err) => return Err(remote_error(err)),
        }
    }

    let database = app.state::<Mutex<Connection>>();
    let mut connection = database
        .lock()
        .map_err(|_| ExportError::internal("base local no disponible"))?;
    build_local_patient_clinical_json(
        &mut connection,
        &access,
        &request.patient_id,
        request.include_entered_in_error,
        &SystemClock,
    )
}
