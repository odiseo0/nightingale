//! Tauri IPC commands for local offline voice (`voice_*`).
//! Enforces active account, clinical permissions (`encounters`/`notes`),
//! confidential adolescent restrictions (`D52`), and closed-encounter
//! immutability (`D62`) fail-closed purely in Rust.

use super::domain::{
    VoiceError, VoiceMode, VoiceModelId, VoicePauseReason, VoiceSessionScope,
    VoiceSessionSnapshot, VoiceStatusView, VoiceTargetKind,
};
use super::manager::VoiceManager;
use crate::components::clinical_records::application::{ClinicalRecords, Section};
use crate::components::identity::domain::{
    AccessRole, AccessStatus, ClinicalLevel, ClinicalSection,
};
use crate::components::identity::repository::SqliteAccessStore;
use rusqlite::Connection;
use serde::Deserialize;
use std::sync::Mutex;
use tauri::{AppHandle, State};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ModelRequest {
    pub model_id: VoiceModelId,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct StartSessionRequest {
    pub mode: VoiceMode,
    pub scope: VoiceSessionScope,
    #[serde(default)]
    pub model_id: Option<VoiceModelId>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ExtendSessionRequest {
    #[serde(default)]
    pub resume_if_paused_at_limit: bool,
}

#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct StopSessionRequest {
    #[serde(default)]
    pub discard_pending: bool,
}

fn active_account_id(connection: &State<Mutex<Connection>>) -> Result<Option<String>, VoiceError> {
    let conn = connection
        .lock()
        .map_err(|_| VoiceError::internal("Estado local no disponible."))?;
    let access = SqliteAccessStore
        .selected_access(&conn)
        .map_err(|_| VoiceError::internal("No se pudo verificar la sesión activa."))?;
    Ok(access
        .filter(|a| a.status == AccessStatus::Active)
        .map(|a| a.context.account_id.as_str().to_owned()))
}

fn require_active_account(connection: &State<Mutex<Connection>>) -> Result<String, VoiceError> {
    active_account_id(connection)?.ok_or_else(|| {
        VoiceError::permission_denied(
            "Inicia sesión con una cuenta activa para gestionar la voz local.",
        )
    })
}

fn ensure_session_belongs_to_active_account(
    connection: &State<Mutex<Connection>>,
    manager: &VoiceManager,
) -> Result<(), VoiceError> {
    if let Some((_, scope)) = manager.current_session_info()? {
        let account = require_active_account(connection)?;
        if scope.account_id != account {
            return Err(VoiceError::permission_denied(
                "La sesión de voz activa no corresponde a la cuenta actual.",
            ));
        }
    }
    Ok(())
}

#[tauri::command]
pub fn voice_get_status(
    app: AppHandle,
    connection: State<Mutex<Connection>>,
    manager: State<VoiceManager>,
) -> Result<VoiceStatusView, VoiceError> {
    let account = active_account_id(&connection)?;
    manager.get_status(&app, account.as_deref())
}

#[tauri::command]
pub async fn voice_install_model(
    app: AppHandle,
    connection: State<'_, Mutex<Connection>>,
    manager: State<'_, VoiceManager>,
    request: ModelRequest,
) -> Result<VoiceStatusView, VoiceError> {
    let _account = require_active_account(&connection)?;
    let cloned = manager.inner().clone();
    cloned.install_model(&app, request.model_id).await?;
    let current_account = active_account_id(&connection)?;
    cloned.get_status(&app, current_account.as_deref())
}

#[tauri::command]
pub fn voice_select_model(
    app: AppHandle,
    connection: State<Mutex<Connection>>,
    manager: State<VoiceManager>,
    request: ModelRequest,
) -> Result<VoiceStatusView, VoiceError> {
    let account = require_active_account(&connection)?;
    manager.select_model(&app, request.model_id, Some(&account))
}

#[tauri::command]
pub fn voice_remove_model(
    app: AppHandle,
    connection: State<Mutex<Connection>>,
    manager: State<VoiceManager>,
    request: ModelRequest,
) -> Result<VoiceStatusView, VoiceError> {
    let account = require_active_account(&connection)?;
    manager.remove_model(&app, request.model_id, Some(&account))
}

#[tauri::command]
pub fn voice_start_session(
    app: AppHandle,
    connection: State<Mutex<Connection>>,
    manager: State<VoiceManager>,
    request: StartSessionRequest,
) -> Result<VoiceSessionSnapshot, VoiceError> {
    request.scope.validate_for_mode(request.mode)?;
    authorize_voice_scope(&connection, request.mode, &request.scope)?;
    manager.start_session(&app, request.mode, request.scope, request.model_id)
}

#[tauri::command]
pub fn voice_pause_session(
    app: AppHandle,
    connection: State<Mutex<Connection>>,
    manager: State<VoiceManager>,
) -> Result<VoiceSessionSnapshot, VoiceError> {
    ensure_session_belongs_to_active_account(&connection, &manager)?;
    manager.pause_session(&app, VoicePauseReason::Manual)
}

#[tauri::command]
pub fn voice_resume_session(
    app: AppHandle,
    connection: State<Mutex<Connection>>,
    manager: State<VoiceManager>,
) -> Result<VoiceSessionSnapshot, VoiceError> {
    if let Some((mode, scope)) = manager.current_session_info()? {
        authorize_voice_scope(&connection, mode, &scope)?;
    }
    manager.resume_session(&app)
}

#[tauri::command]
pub fn voice_extend_session(
    app: AppHandle,
    connection: State<Mutex<Connection>>,
    manager: State<VoiceManager>,
    request: ExtendSessionRequest,
) -> Result<VoiceSessionSnapshot, VoiceError> {
    if let Some((mode, scope)) = manager.current_session_info()? {
        authorize_voice_scope(&connection, mode, &scope)?;
    }
    manager.extend_session(&app, request.resume_if_paused_at_limit)
}

#[tauri::command]
pub async fn voice_stop_session(
    app: AppHandle,
    connection: State<'_, Mutex<Connection>>,
    manager: State<'_, VoiceManager>,
    request: Option<StopSessionRequest>,
) -> Result<VoiceSessionSnapshot, VoiceError> {
    let discard_pending = request.unwrap_or_default().discard_pending;
    if !discard_pending {
        ensure_session_belongs_to_active_account(&connection, &manager)?;
    }
    let cloned = manager.inner().clone();
    cloned.stop_session(&app, discard_pending).await
}

fn authorize_voice_scope(
    connection: &State<Mutex<Connection>>,
    mode: VoiceMode,
    scope: &VoiceSessionScope,
) -> Result<(), VoiceError> {
    let mut conn = connection
        .lock()
        .map_err(|_| VoiceError::internal("Estado local no disponible."))?;
    authorize_voice_scope_conn(&mut conn, mode, scope)
}

/// Fail-closed authorization executed purely against SQLite access state & local views.
pub(crate) fn authorize_voice_scope_conn(
    conn: &mut Connection,
    mode: VoiceMode,
    scope: &VoiceSessionScope,
) -> Result<(), VoiceError> {
    let Some(access) = SqliteAccessStore
        .selected_access(conn)
        .map_err(|_| VoiceError::internal("No se pudo verificar la sesión activa."))?
    else {
        return Err(VoiceError::permission_denied(
            "Inicia sesión con una cuenta activa para usar el dictado local.",
        ));
    };
    if access.status != AccessStatus::Active {
        return Err(VoiceError::permission_denied(
            "La cuenta activa no tiene acceso habilitado en este equipo.",
        ));
    }
    if scope.account_id != access.context.account_id.as_str() {
        return Err(VoiceError::permission_denied(
            "La sesión de voz no coincide con la cuenta activa.",
        ));
    }

    let has_patient = scope
        .patient_id
        .as_deref()
        .is_some_and(|p| !p.trim().is_empty());
    let has_encounter = scope
        .encounter_id
        .as_deref()
        .is_some_and(|e| !e.trim().is_empty());

    if mode == VoiceMode::Consultation
        || matches!(
            scope.target_kind,
            VoiceTargetKind::Consultation | VoiceTargetKind::Addendum
        )
        || (scope.target_kind == VoiceTargetKind::Field && (has_patient || has_encounter))
    {
        let can_enc = access.clinical_level(ClinicalSection::Encounters) == ClinicalLevel::ReadWrite;
        let can_notes = access.clinical_level(ClinicalSection::Notes) == ClinicalLevel::ReadWrite;
        let allowed = match scope.target_kind {
            VoiceTargetKind::Addendum | VoiceTargetKind::Consultation => can_enc,
            _ => can_enc || can_notes,
        };
        if !allowed {
            return Err(VoiceError::permission_denied(
                "No tienes permiso de escritura clínica para dictar en esta sección.",
            ));
        }
    }

    // D62 + D52: fail closed if encounter cannot be read, is missing, or is hidden confidential.
    if let Some(encounter_id) = scope.encounter_id.as_deref()
        && !encounter_id.trim().is_empty()
    {
        let records = ClinicalRecords {
            connection: conn,
            access: &access,
        };
        let view = records
            .read(Section::Encounters, encounter_id)
            .map_err(|_| {
                VoiceError::permission_denied(
                    "La atención indicada no está disponible o no tienes permiso para dictar en ella.",
                )
            })?;
        let Some(state) = view.visible() else {
            return Err(VoiceError::permission_denied(
                "La atención indicada no está disponible o no tienes permiso para dictar en ella.",
            ));
        };

        if let Some(expected_patient) = scope.patient_id.as_deref()
            && state["patientId"].as_str() != Some(expected_patient)
        {
            return Err(VoiceError::validation(
                "La atención no corresponde al paciente activo.",
            ));
        }
        if state["recordStatus"].as_str() == Some("entered-in-error") {
            return Err(VoiceError::closed_encounter(
                "Esta atención fue anulada por error y no admite dictado.",
            ));
        }
        let is_confidential = state["isAdolescentConfidential"]
            .as_bool()
            .unwrap_or(false);
        if is_confidential && access.role != AccessRole::Owner {
            return Err(VoiceError::permission_denied(
                "La atención indicada no está disponible o no tienes permiso para dictar en ella.",
            ));
        }
        let lock_status = state["clinicalLockStatus"].as_str().unwrap_or("open");
        if lock_status == "closed" && scope.target_kind != VoiceTargetKind::Addendum {
            return Err(VoiceError::closed_encounter(
                "Esta consulta está cerrada (D62). Solo puedes dictar en el campo de adendas.",
            ));
        }
        if lock_status != "closed" && scope.target_kind == VoiceTargetKind::Addendum {
            return Err(VoiceError::validation(
                "Las adendas solo están disponibles cuando la consulta está cerrada.",
            ));
        }
    }

    Ok(())
}
