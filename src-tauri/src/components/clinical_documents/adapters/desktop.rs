use super::{
    super::{
        application::{artifacts_grants, drafts, lifecycle, queries},
        domain::{
            ClinicalDocumentArtifact, ClinicalDocumentError, ClinicalDocumentHistoryEntry,
            ClinicalDocumentPage, ClinicalDocumentView, CopyKind, CreateDiagnosticOrderDraftInput,
            CreateInformedConsentDraftInput, CreateMedicalCertificateDraftInput,
            CreateMedicalLeaveDraftInput, CreateParentGuidanceDraftInput,
            CreatePrescriptionDraftInput, CreateSpecialistReferralDraftInput,
            CreateVaccinationCertificateDraftInput,
            DocumentDraftSaved, DocumentGrant, DocumentGrantAction,
            DocumentGrantIssued, DocumentListFilter, DocumentMutationStatus, DocumentRefreshStatus,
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
            domain::AccountAccess,
            repository::{AccessStore, SqliteAccessStore},
        },
        sync::coordinator::CycleOutcome,
    },
    platform::{config::APIConfig, http::APITransport},
    shared_kernel::{SystemClock, UuidV7Generator, id::OperationId},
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

pub async fn download_artifact(
    app: AppHandle,
    document_id: String,
    copy_kind: CopyKind,
) -> Result<DownloadedDocumentArtifact> {
    let session = app.state::<DesktopSession>();
    let _gate = session.gate.read().await;
    let (http, cred, access) = load_online_context(&app)?;
    let remote = OnlineClinicalDocuments {
        http: &http,
        token: &cred.token,
        scope: &access.context,
    };
    artifacts_grants::download_document_artifact(&remote, &access, &document_id, copy_kind).await
}

pub async fn open_artifact_pdf(
    app: AppHandle,
    document_id: String,
    copy_kind: CopyKind,
) -> Result<OpenedDocumentArtifact> {
    let downloaded = download_artifact(app, document_id, copy_kind).await?;
    let path = artifacts_grants::write_ephemeral_pdf_temp_file(
        &downloaded.bytes,
        &downloaded.file_name,
        &UuidV7Generator,
    )?;
    // https://docs.rs/tauri-plugin-opener/2.7.2/tauri_plugin_opener/fn.open_path.html
    tauri_plugin_opener::open_path(&path, None::<&str>).map_err(|err| {
        ClinicalDocumentError::internal(format!("no se pudo abrir el PDF en el visor: {err}"))
    })?;
    Ok(OpenedDocumentArtifact {
        opened: true,
        file_name: downloaded.file_name,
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
