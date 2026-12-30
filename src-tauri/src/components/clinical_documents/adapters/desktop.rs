use super::{
    super::{
        application::{artifacts_grants, drafts, lifecycle, queries},
        domain::{
            ClinicalDocumentArtifact, ClinicalDocumentError, ClinicalDocumentHistoryEntry,
            ClinicalDocumentPage, ClinicalDocumentView, CopyKind,
            CreateAndEmitClinicalDocumentInput, CreateDiagnosticOrderDraftInput,
            CreateInformedConsentDraftInput, CreateMedicalCertificateDraftInput,
            CreateMedicalLeaveDraftInput, CreateParentGuidanceDraftInput,
            CreatePrescriptionDraftInput, CreateSpecialistReferralDraftInput,
            CreateVaccinationCertificateDraftInput, DischargeBundleItem, DocumentDraftSaved,
            DocumentGrant, DocumentGrantAction, DocumentGrantIssued, DocumentListFilter,
            DocumentMutationStatus, DocumentRefreshStatus, DocumentStatus,
            DownloadedDocumentArtifact, EmitClinicalDocumentInput, OnlineDocumentMutationResult,
            OpenedDocumentArtifact, Result, SupersedeClinicalDocumentInput,
            UpdateDiagnosticOrderDraftInput, UpdateInformedConsentDraftInput,
            UpdateMedicalCertificateDraftInput, UpdateMedicalLeaveDraftInput,
            UpdateParentGuidanceDraftInput, UpdatePrescriptionDraftInput,
            UpdateSpecialistReferralDraftInput, UpdateVaccinationCertificateDraftInput,
            VoidClinicalDocumentInput,
        },
    },
    online::{OnlineClinicalDocuments, remote_error},
};
use crate::{
    components::{
        devices::activation::DeviceCredential,
        identity::{
            desktop::{DesktopSession, credential, sync_now},
            domain::{AccessStatus, AccountAccess},
            repository::{AccessStore, SqliteAccessStore},
        },
        sync::coordinator::CycleOutcome,
    },
    platform::{config::APIConfig, http::APITransport},
    shared_kernel::{
        IdGenerator, SystemClock, UuidV7Generator,
        id::{OperationContext, OperationId},
    },
};
use rusqlite::Connection;
use std::sync::Mutex;
use tauri::{AppHandle, Manager};

fn lock_db<'a>(database: &'a Mutex<Connection>) -> Result<std::sync::MutexGuard<'a, Connection>> {
    database
        .lock()
        .map_err(|_| ClinicalDocumentError::internal("base local no disponible"))
}

fn load_local_access(connection: &Connection) -> Result<AccountAccess> {
    SqliteAccessStore
        .selected_access(connection)
        .map_err(|err| ClinicalDocumentError::internal(err.message))?
        .ok_or_else(|| {
            ClinicalDocumentError::authentication_required("inicie sesión y elija una cuenta")
        })
}

fn load_online_context(app: &AppHandle) -> Result<(APITransport, DeviceCredential, AccountAccess)> {
    let database = app.state::<Mutex<Connection>>();
    let config = APIConfig::from_environment().map_err(|_| {
        ClinicalDocumentError::service_unavailable("configure la conexión de Nightingale API")
    })?;
    let cred = credential(&config, &database).map_err(|_| {
        ClinicalDocumentError::authentication_required(
            "inicie sesión con un dispositivo autorizado",
        )
    })?;
    let access = {
        let connection = lock_db(&database)?;
        let account = SqliteAccessStore
            .context(&connection)
            .map_err(|err| ClinicalDocumentError::internal(err.message))?
            .and_then(|context| context.selected_account_id)
            .ok_or_else(|| ClinicalDocumentError::authentication_required("elija una cuenta"))?;
        SqliteAccessStore
            .access(&connection, &account, &cred.user_id, &cred.device_id)
            .map_err(|err| ClinicalDocumentError::internal(err.message))?
            .ok_or_else(|| ClinicalDocumentError::permission_denied("acceso local no disponible"))?
    };
    let http = APITransport::new(config).map_err(remote_error)?;
    Ok((http, cred, access))
}

async fn refresh_after_acceptance(app: &AppHandle) -> DocumentRefreshStatus {
    match sync_now(app.clone()).await {
        Ok(report) if report.outcome == CycleOutcome::Complete => DocumentRefreshStatus::Requested,
        _ => DocumentRefreshStatus::Failed,
    }
}

pub fn list_documents(
    app: &AppHandle,
    filter: &DocumentListFilter,
) -> Result<Vec<ClinicalDocumentView>> {
    let database = app.state::<Mutex<Connection>>();
    let connection = lock_db(&database)?;
    let access = load_local_access(&connection)?;
    queries::list_documents(&connection, &access, filter)
}

pub fn get_document(app: &AppHandle, document_id: &str) -> Result<ClinicalDocumentView> {
    let database = app.state::<Mutex<Connection>>();
    let connection = lock_db(&database)?;
    let access = load_local_access(&connection)?;
    queries::get_document(&connection, &access, document_id)
}

pub fn create_prescription_draft(
    app: &AppHandle,
    input: &CreatePrescriptionDraftInput,
) -> Result<DocumentDraftSaved> {
    let database = app.state::<Mutex<Connection>>();
    let mut connection = lock_db(&database)?;
    let access = load_local_access(&connection)?;
    drafts::create_prescription_draft(
        &mut connection,
        &access,
        &UuidV7Generator,
        &SystemClock,
        input,
    )
}

pub fn update_prescription_draft(
    app: &AppHandle,
    document_id: &str,
    base: &drafts::DraftEditBase,
    input: &UpdatePrescriptionDraftInput,
) -> Result<DocumentDraftSaved> {
    let database = app.state::<Mutex<Connection>>();
    let mut connection = lock_db(&database)?;
    let access = load_local_access(&connection)?;
    drafts::update_prescription_draft(
        &mut connection,
        &access,
        &UuidV7Generator,
        &SystemClock,
        document_id,
        base,
        input,
    )
}

pub fn create_diagnostic_order_draft(
    app: &AppHandle,
    input: &CreateDiagnosticOrderDraftInput,
) -> Result<DocumentDraftSaved> {
    let database = app.state::<Mutex<Connection>>();
    let mut connection = lock_db(&database)?;
    let access = load_local_access(&connection)?;
    drafts::create_diagnostic_order_draft(
        &mut connection,
        &access,
        &UuidV7Generator,
        &SystemClock,
        input,
    )
}

pub fn update_diagnostic_order_draft(
    app: &AppHandle,
    document_id: &str,
    base: &drafts::DraftEditBase,
    input: &UpdateDiagnosticOrderDraftInput,
) -> Result<DocumentDraftSaved> {
    let database = app.state::<Mutex<Connection>>();
    let mut connection = lock_db(&database)?;
    let access = load_local_access(&connection)?;
    drafts::update_diagnostic_order_draft(
        &mut connection,
        &access,
        &UuidV7Generator,
        &SystemClock,
        document_id,
        base,
        input,
    )
}

pub fn create_informed_consent_draft(
    app: &AppHandle,
    input: &CreateInformedConsentDraftInput,
) -> Result<DocumentDraftSaved> {
    let database = app.state::<Mutex<Connection>>();
    let mut connection = lock_db(&database)?;
    let access = load_local_access(&connection)?;
    drafts::create_informed_consent_draft(
        &mut connection,
        &access,
        &UuidV7Generator,
        &SystemClock,
        input,
    )
}

pub fn update_informed_consent_draft(
    app: &AppHandle,
    document_id: &str,
    base: &drafts::DraftEditBase,
    input: &UpdateInformedConsentDraftInput,
) -> Result<DocumentDraftSaved> {
    let database = app.state::<Mutex<Connection>>();
    let mut connection = lock_db(&database)?;
    let access = load_local_access(&connection)?;
    drafts::update_informed_consent_draft(
        &mut connection,
        &access,
        &UuidV7Generator,
        &SystemClock,
        document_id,
        base,
        input,
    )
}

pub fn create_parent_guidance_draft(
    app: &AppHandle,
    input: &CreateParentGuidanceDraftInput,
) -> Result<DocumentDraftSaved> {
    let database = app.state::<Mutex<Connection>>();
    let mut connection = lock_db(&database)?;
    let access = load_local_access(&connection)?;
    drafts::create_parent_guidance_draft(
        &mut connection,
        &access,
        &UuidV7Generator,
        &SystemClock,
        input,
    )
}

pub fn update_parent_guidance_draft(
    app: &AppHandle,
    document_id: &str,
    base: &drafts::DraftEditBase,
    input: &UpdateParentGuidanceDraftInput,
) -> Result<DocumentDraftSaved> {
    let database = app.state::<Mutex<Connection>>();
    let mut connection = lock_db(&database)?;
    let access = load_local_access(&connection)?;
    drafts::update_parent_guidance_draft(
        &mut connection,
        &access,
        &UuidV7Generator,
        &SystemClock,
        document_id,
        base,
        input,
    )
}

pub fn create_vaccination_certificate_draft(
    app: &AppHandle,
    input: &CreateVaccinationCertificateDraftInput,
) -> Result<DocumentDraftSaved> {
    let database = app.state::<Mutex<Connection>>();
    let mut connection = lock_db(&database)?;
    let access = load_local_access(&connection)?;
    drafts::create_vaccination_certificate_draft(
        &mut connection,
        &access,
        &UuidV7Generator,
        &SystemClock,
        input,
    )
}

pub fn update_vaccination_certificate_draft(
    app: &AppHandle,
    document_id: &str,
    base: &drafts::DraftEditBase,
    input: &UpdateVaccinationCertificateDraftInput,
) -> Result<DocumentDraftSaved> {
    let database = app.state::<Mutex<Connection>>();
    let mut connection = lock_db(&database)?;
    let access = load_local_access(&connection)?;
    drafts::update_vaccination_certificate_draft(
        &mut connection,
        &access,
        &UuidV7Generator,
        &SystemClock,
        document_id,
        base,
        input,
    )
}

pub fn create_medical_leave_draft(
    app: &AppHandle,
    input: &CreateMedicalLeaveDraftInput,
) -> Result<DocumentDraftSaved> {
    let database = app.state::<Mutex<Connection>>();
    let mut connection = lock_db(&database)?;
    let access = load_local_access(&connection)?;
    drafts::create_medical_leave_draft(
        &mut connection,
        &access,
        &UuidV7Generator,
        &SystemClock,
        input,
    )
}

pub fn update_medical_leave_draft(
    app: &AppHandle,
    document_id: &str,
    base: &drafts::DraftEditBase,
    input: &UpdateMedicalLeaveDraftInput,
) -> Result<DocumentDraftSaved> {
    let database = app.state::<Mutex<Connection>>();
    let mut connection = lock_db(&database)?;
    let access = load_local_access(&connection)?;
    drafts::update_medical_leave_draft(
        &mut connection,
        &access,
        &UuidV7Generator,
        &SystemClock,
        document_id,
        base,
        input,
    )
}

pub fn create_medical_certificate_draft(
    app: &AppHandle,
    input: &CreateMedicalCertificateDraftInput,
) -> Result<DocumentDraftSaved> {
    let database = app.state::<Mutex<Connection>>();
    let mut connection = lock_db(&database)?;
    let access = load_local_access(&connection)?;
    drafts::create_medical_certificate_draft(
        &mut connection,
        &access,
        &UuidV7Generator,
        &SystemClock,
        input,
    )
}

pub fn update_medical_certificate_draft(
    app: &AppHandle,
    document_id: &str,
    base: &drafts::DraftEditBase,
    input: &UpdateMedicalCertificateDraftInput,
) -> Result<DocumentDraftSaved> {
    let database = app.state::<Mutex<Connection>>();
    let mut connection = lock_db(&database)?;
    let access = load_local_access(&connection)?;
    drafts::update_medical_certificate_draft(
        &mut connection,
        &access,
        &UuidV7Generator,
        &SystemClock,
        document_id,
        base,
        input,
    )
}

pub fn create_specialist_referral_draft(
    app: &AppHandle,
    input: &CreateSpecialistReferralDraftInput,
) -> Result<DocumentDraftSaved> {
    let database = app.state::<Mutex<Connection>>();
    let mut connection = lock_db(&database)?;
    let access = load_local_access(&connection)?;
    drafts::create_specialist_referral_draft(
        &mut connection,
        &access,
        &UuidV7Generator,
        &SystemClock,
        input,
    )
}

pub fn update_specialist_referral_draft(
    app: &AppHandle,
    document_id: &str,
    base: &drafts::DraftEditBase,
    input: &UpdateSpecialistReferralDraftInput,
) -> Result<DocumentDraftSaved> {
    let database = app.state::<Mutex<Connection>>();
    let mut connection = lock_db(&database)?;
    let access = load_local_access(&connection)?;
    drafts::update_specialist_referral_draft(
        &mut connection,
        &access,
        &UuidV7Generator,
        &SystemClock,
        document_id,
        base,
        input,
    )
}

pub enum LifecycleAction {
    CreateAndEmit {
        document_id: String,
        input: CreateAndEmitClinicalDocumentInput,
        operation_id: Option<OperationId>,
    },
    Emit {
        document_id: String,
        expected_version: i64,
        input: EmitClinicalDocumentInput,
        operation_id: Option<OperationId>,
    },
    Supersede {
        document_id: String,
        expected_version: i64,
        input: SupersedeClinicalDocumentInput,
        operation_id: Option<OperationId>,
    },
    Void {
        document_id: String,
        expected_version: i64,
        input: VoidClinicalDocumentInput,
        operation_id: Option<OperationId>,
    },
    CheckOperation {
        operation_id: OperationId,
    },
}

pub async fn execute_lifecycle(
    app: AppHandle,
    action: LifecycleAction,
) -> Result<OnlineDocumentMutationResult> {
    let mut result = {
        let session = app.state::<DesktopSession>();
        let _gate = session.gate.read().await;
        let (http, cred, access) = load_online_context(&app)?;
        let remote = OnlineClinicalDocuments {
            http: &http,
            token: &cred.token,
            scope: &access.context,
        };
        match action {
            LifecycleAction::CreateAndEmit {
                document_id,
                input,
                operation_id,
            } => {
                let database = app.state::<Mutex<Connection>>();
                lifecycle::create_and_emit_clinical_document(
                    &remote,
                    &access,
                    &document_id,
                    &input,
                    operation_id,
                    &UuidV7Generator,
                    Some(&database),
                )
                .await?
            }
            LifecycleAction::Emit {
                document_id,
                expected_version,
                input,
                operation_id,
            } => {
                lifecycle::emit_clinical_document(
                    &remote,
                    &access,
                    &document_id,
                    expected_version,
                    &input,
                    operation_id,
                    &UuidV7Generator,
                )
                .await?
            }
            LifecycleAction::Supersede {
                document_id,
                expected_version,
                input,
                operation_id,
            } => {
                lifecycle::supersede_clinical_document(
                    &remote,
                    &access,
                    &document_id,
                    expected_version,
                    &input,
                    operation_id,
                    &UuidV7Generator,
                )
                .await?
            }
            LifecycleAction::Void {
                document_id,
                expected_version,
                input,
                operation_id,
            } => {
                lifecycle::void_clinical_document(
                    &remote,
                    &access,
                    &document_id,
                    expected_version,
                    &input,
                    operation_id,
                    &UuidV7Generator,
                )
                .await?
            }
            LifecycleAction::CheckOperation { operation_id } => {
                lifecycle::check_clinical_document_operation(&remote, &access, &operation_id)
                    .await?
            }
        }
    };

    if result.status == DocumentMutationStatus::Accepted {
        result.refresh_status = refresh_after_acceptance(&app).await;
    }

    Ok(result)
}

pub async fn sync_and_emit_document(
    app: AppHandle,
    document_id: String,
    input: EmitClinicalDocumentInput,
    operation_id: Option<OperationId>,
) -> Result<OnlineDocumentMutationResult> {
    let initial_view = {
        let database = app.state::<Mutex<Connection>>();
        let connection = lock_db(&database)?;
        let access = load_local_access(&connection)?;
        lifecycle::require_owner_action(&access, "EmitClinicalDocument")?;
        queries::get_document(&connection, &access, &document_id)?
    };

    if initial_view.visible.status == DocumentStatus::Issued {
        return Ok(OnlineDocumentMutationResult {
            operation_id: operation_id
                .map(|id| id.as_str().to_owned())
                .unwrap_or_else(|| UuidV7Generator.new_id().to_string()),
            status: DocumentMutationStatus::Accepted,
            entity_version: initial_view.accepted.as_ref().map(|a| a.version),
            code: None,
            refresh_status: DocumentRefreshStatus::NotRequested,
        });
    }
    if initial_view.visible.status != DocumentStatus::Draft {
        return Err(ClinicalDocumentError::validation(
            "solo se pueden emitir borradores clínicos",
        ));
    }

    let current_view = if initial_view.accepted.is_none() || initial_view.has_pending_changes {
        APIConfig::from_environment().map_err(|_| {
            ClinicalDocumentError::service_unavailable("configure la conexión de Nightingale API")
        })?;
        match sync_now(app.clone()).await {
            Ok(report)
                if report.outcome
                    == crate::components::sync::coordinator::CycleOutcome::AccessDenied =>
            {
                return Err(ClinicalDocumentError::permission_denied(
                    "la sesión o los permisos fueron revocados; inicie sesión nuevamente",
                ));
            }
            Ok(_) => {}
            Err(err) => {
                if err.code == crate::shared_kernel::ErrorCode::ValidationError {
                    return Err(ClinicalDocumentError::new(
                        "AUTHENTICATION_REQUIRED",
                        err.message,
                    ));
                }
            }
        }
        let database = app.state::<Mutex<Connection>>();
        let connection = lock_db(&database)?;
        let access = load_local_access(&connection)?;
        lifecycle::require_owner_action(&access, "EmitClinicalDocument")?;
        queries::get_document(&connection, &access, &document_id)?
    } else {
        initial_view
    };

    if current_view.visible.status == DocumentStatus::Issued {
        return Ok(OnlineDocumentMutationResult {
            operation_id: operation_id
                .map(|id| id.as_str().to_owned())
                .unwrap_or_else(|| UuidV7Generator.new_id().to_string()),
            status: DocumentMutationStatus::Accepted,
            entity_version: current_view.accepted.as_ref().map(|a| a.version),
            code: None,
            refresh_status: DocumentRefreshStatus::NotRequested,
        });
    }
    if current_view.visible.status != DocumentStatus::Draft {
        return Err(ClinicalDocumentError::validation(
            "solo se pueden emitir borradores clínicos",
        ));
    }

    let accepted_version = match (&current_view.accepted, current_view.has_pending_changes) {
        (Some(accepted), false) if accepted.version >= 1 => accepted.version,
        _ => {
            if current_view.operations.iter().any(|op| {
                matches!(
                    op.status.as_str(),
                    "conflict" | "rejected" | "review_required" | "dependency_failed"
                )
            }) {
                return Err(ClinicalDocumentError::new(
                    "CONFLICT",
                    "el borrador tiene una operación pendiente de revisión o conflicto; revise Sincronización antes de emitir",
                ));
            }
            return Err(ClinicalDocumentError::service_unavailable(
                "no se pudo sincronizar el borrador con Nightingale API; el borrador se conserva localmente y podrá emitirse al recuperar la conexión",
            ));
        }
    };

    execute_lifecycle(
        app,
        LifecycleAction::Emit {
            document_id,
            expected_version: accepted_version,
            input,
            operation_id,
        },
    )
    .await
}

pub(crate) fn ensure_active_scope_before_ephemeral_write(
    connection: &Connection,
    expected_scope: &OperationContext,
) -> Result<()> {
    let current = SqliteAccessStore
        .selected_access(connection)
        .map_err(|err| ClinicalDocumentError::internal(err.message))?;
    let Some(current) = current else {
        return Err(ClinicalDocumentError::permission_denied(
            "la sesión o los permisos cambiaron antes de abrir el PDF",
        ));
    };
    if current.status != AccessStatus::Active
        || !current.can_read_clinical_documents()
        || current.context.account_id != expected_scope.account_id
        || current.context.user_id != expected_scope.user_id
        || current.context.device_id != expected_scope.device_id
    {
        return Err(ClinicalDocumentError::permission_denied(
            "la sesión o los permisos cambiaron antes de abrir el PDF",
        ));
    }
    Ok(())
}

pub(crate) fn write_ephemeral_pdf_for_active_scope_with<F>(
    database: &Mutex<Connection>,
    expected_scope: &OperationContext,
    write_file: F,
) -> Result<std::path::PathBuf>
where
    F: FnOnce() -> Result<std::path::PathBuf>,
{
    {
        let connection = lock_db(database)?;
        ensure_active_scope_before_ephemeral_write(&connection, expected_scope)?;
    }
    let path = write_file()?;
    let post_check = {
        let connection = lock_db(database)?;
        ensure_active_scope_before_ephemeral_write(&connection, expected_scope)
    };
    if let Err(err) = post_check {
        crate::components::storage::blobs::secure_delete_file(&path);
        return Err(err);
    }
    Ok(path)
}

fn write_ephemeral_pdf_for_active_scope(
    database: &Mutex<Connection>,
    expected_scope: &OperationContext,
    downloaded: &DownloadedDocumentArtifact,
    ids: &impl IdGenerator,
) -> Result<std::path::PathBuf> {
    write_ephemeral_pdf_for_active_scope_with(database, expected_scope, || {
        artifacts_grants::write_ephemeral_pdf_temp_file(&downloaded.bytes, &downloaded.file_name, ids)
    })
}

async fn download_discharge_bundle_pdf_locked(
    app: &AppHandle,
    items: &[DischargeBundleItem],
) -> Result<(DownloadedDocumentArtifact, OperationContext)> {
    let (http, cred, access) = load_online_context(app)?;
    let remote = OnlineClinicalDocuments {
        http: &http,
        token: &cred.token,
        scope: &access.context,
    };
    let downloaded = artifacts_grants::build_discharge_bundle_pdf(&remote, &access, items).await?;
    Ok((downloaded, access.context))
}

pub async fn download_discharge_bundle_pdf(
    app: AppHandle,
    items: Vec<DischargeBundleItem>,
) -> Result<DownloadedDocumentArtifact> {
    let session = app.state::<DesktopSession>();
    let _gate = session.gate.read().await;
    let (downloaded, _) = download_discharge_bundle_pdf_locked(&app, &items).await?;
    Ok(downloaded)
}

pub async fn open_discharge_bundle_pdf(
    app: AppHandle,
    items: Vec<DischargeBundleItem>,
) -> Result<OpenedDocumentArtifact> {
    let (path, file_name) = {
        let session = app.state::<DesktopSession>();
        let _gate = session.gate.read().await;
        let (downloaded, scope) = download_discharge_bundle_pdf_locked(&app, &items).await?;
        let database = app.state::<Mutex<Connection>>();
        let path = write_ephemeral_pdf_for_active_scope(
            &database,
            &scope,
            &downloaded,
            &UuidV7Generator,
        )?;
        (path, downloaded.file_name)
    };
    tauri_plugin_opener::open_path(&path, None::<&str>).map_err(|err| {
        crate::components::storage::blobs::secure_delete_file(&path);
        ClinicalDocumentError::internal(format!(
            "no se pudo abrir el paquete de egreso en el visor: {err}"
        ))
    })?;
    Ok(OpenedDocumentArtifact {
        opened: true,
        file_name,
    })
}

pub async fn get_history(
    app: AppHandle,
    document_id: String,
    page: u64,
    shows: u16,
) -> Result<ClinicalDocumentPage<ClinicalDocumentHistoryEntry>> {
    let session = app.state::<DesktopSession>();
    let _gate = session.gate.read().await;
    let (http, cred, access) = load_online_context(&app)?;
    let remote = OnlineClinicalDocuments {
        http: &http,
        token: &cred.token,
        scope: &access.context,
    };
    lifecycle::get_clinical_document_history(&remote, &access, &document_id, page, shows).await
}

async fn download_artifact_locked(
    app: &AppHandle,
    document_id: &str,
    copy_kind: CopyKind,
) -> Result<(DownloadedDocumentArtifact, OperationContext)> {
    let (http, cred, access) = load_online_context(app)?;
    let remote = OnlineClinicalDocuments {
        http: &http,
        token: &cred.token,
        scope: &access.context,
    };
    let downloaded =
        artifacts_grants::download_document_artifact(&remote, &access, document_id, copy_kind)
            .await?;
    Ok((downloaded, access.context))
}

pub async fn download_artifact(
    app: AppHandle,
    document_id: String,
    copy_kind: CopyKind,
) -> Result<DownloadedDocumentArtifact> {
    let session = app.state::<DesktopSession>();
    let _gate = session.gate.read().await;
    let (downloaded, _) = download_artifact_locked(&app, &document_id, copy_kind).await?;
    Ok(downloaded)
}

pub async fn open_artifact_pdf(
    app: AppHandle,
    document_id: String,
    copy_kind: CopyKind,
) -> Result<OpenedDocumentArtifact> {
    let (path, file_name) = {
        let session = app.state::<DesktopSession>();
        let _gate = session.gate.read().await;
        let (downloaded, scope) = download_artifact_locked(&app, &document_id, copy_kind).await?;
        let database = app.state::<Mutex<Connection>>();
        let path = write_ephemeral_pdf_for_active_scope(
            &database,
            &scope,
            &downloaded,
            &UuidV7Generator,
        )?;
        (path, downloaded.file_name)
    };
    // https://docs.rs/tauri-plugin-opener/2.7.2/tauri_plugin_opener/fn.open_path.html
    tauri_plugin_opener::open_path(&path, None::<&str>).map_err(|err| {
        crate::components::storage::blobs::secure_delete_file(&path);
        ClinicalDocumentError::internal(format!("no se pudo abrir el PDF en el visor: {err}"))
    })?;
    Ok(OpenedDocumentArtifact {
        opened: true,
        file_name,
    })
}

pub async fn retry_artifact(
    app: AppHandle,
    document_id: String,
    copy_kind: CopyKind,
) -> Result<ClinicalDocumentArtifact> {
    let artifact = {
        let session = app.state::<DesktopSession>();
        let _gate = session.gate.read().await;
        let (http, cred, access) = load_online_context(&app)?;
        let remote = OnlineClinicalDocuments {
            http: &http,
            token: &cred.token,
            scope: &access.context,
        };
        artifacts_grants::retry_document_artifact(&remote, &access, &document_id, copy_kind).await?
    };

    let _ = refresh_after_acceptance(&app).await;
    Ok(artifact)
}

pub async fn create_grant(
    app: AppHandle,
    document_id: String,
    actions: Vec<DocumentGrantAction>,
    operation_id: Option<OperationId>,
) -> Result<DocumentGrantIssued> {
    let session = app.state::<DesktopSession>();
    let _gate = session.gate.read().await;
    {
        let database = app.state::<Mutex<Connection>>();
        let connection = lock_db(&database)?;
        let access = load_local_access(&connection)?;
        artifacts_grants::require_owner_grant_access(&access)?;
        if let Ok(doc) = queries::get_document(&connection, &access, &document_id) {
            artifacts_grants::ensure_grantable_document(doc.visible.document_type)?;
        }
    }
    let (http, cred, access) = load_online_context(&app)?;
    let remote = OnlineClinicalDocuments {
        http: &http,
        token: &cred.token,
        scope: &access.context,
    };
    artifacts_grants::create_document_grant(
        &remote,
        &access,
        &document_id,
        &actions,
        operation_id,
        &UuidV7Generator,
    )
    .await
}

pub async fn list_grants(
    app: AppHandle,
    document_id: String,
) -> Result<ClinicalDocumentPage<DocumentGrant>> {
    let session = app.state::<DesktopSession>();
    let _gate = session.gate.read().await;
    let (http, cred, access) = load_online_context(&app)?;
    let remote = OnlineClinicalDocuments {
        http: &http,
        token: &cred.token,
        scope: &access.context,
    };
    artifacts_grants::list_document_grants(&remote, &access, &document_id).await
}

pub async fn revoke_grant(app: AppHandle, grant_id: String) -> Result<DocumentGrant> {
    let session = app.state::<DesktopSession>();
    let _gate = session.gate.read().await;
    let (http, cred, access) = load_online_context(&app)?;
    let remote = OnlineClinicalDocuments {
        http: &http,
        token: &cred.token,
        scope: &access.context,
    };
    artifacts_grants::revoke_document_grant(&remote, &access, &grant_id).await
}
