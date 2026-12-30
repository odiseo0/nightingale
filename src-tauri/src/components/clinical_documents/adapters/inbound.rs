//! Specific Tauri IPC commands for clinical documents.
use super::super::{
    application::drafts::DraftEditBase,
    domain::{
        ClinicalDocumentArtifact, ClinicalDocumentError, ClinicalDocumentHistoryEntry,
        ClinicalDocumentPage, ClinicalDocumentView, CopyKind, CreateAndEmitClinicalDocumentInput,
        CreateDiagnosticOrderDraftInput, CreateInformedConsentDraftInput,
        CreateMedicalCertificateDraftInput, CreateMedicalLeaveDraftInput,
        CreateParentGuidanceDraftInput, CreatePrescriptionDraftInput,
        CreateSpecialistReferralDraftInput, CreateVaccinationCertificateDraftInput,
        DischargeBundleItem, DocumentDraftSaved, DocumentGrant, DocumentGrantAction,
        DocumentGrantIssued, DocumentListFilter, DownloadedDocumentArtifact,
        EmitClinicalDocumentInput, OnlineDocumentMutationResult, OpenedDocumentArtifact, Result,
        SupersedeClinicalDocumentInput, UpdateDiagnosticOrderDraftInput,
        UpdateInformedConsentDraftInput, UpdateMedicalCertificateDraftInput,
        UpdateMedicalLeaveDraftInput, UpdateParentGuidanceDraftInput,
        UpdatePrescriptionDraftInput, UpdateSpecialistReferralDraftInput,
        UpdateVaccinationCertificateDraftInput, VoidClinicalDocumentInput,
    },
};
use super::desktop::{self, LifecycleAction};
use crate::shared_kernel::{IdGenerator, UuidV7Generator, id::OperationId};
use serde::Deserialize;
use tauri::AppHandle;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DocumentIdRequest {
    pub document_id: String,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum DraftBaseInput {
    Accepted {
        version: i64,
    },
    LocalOperation {
        #[serde(rename = "operationId")]
        operation_id: String,
    },
}

impl DraftBaseInput {
    fn to_domain(&self) -> Result<DraftEditBase> {
        match self {
            Self::Accepted { version } => Ok(DraftEditBase::Accepted(*version)),
            Self::LocalOperation { operation_id } => {
                let op_id = OperationId::try_from(operation_id.clone())
                    .map_err(|err| ClinicalDocumentError::validation(err.message))?;
                Ok(DraftEditBase::LocalOperation(op_id))
            }
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UpdatePrescriptionDraftRequest {
    pub document_id: String,
    pub base: DraftBaseInput,
    pub patch: UpdatePrescriptionDraftInput,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UpdateDiagnosticOrderDraftRequest {
    pub document_id: String,
    pub base: DraftBaseInput,
    pub patch: UpdateDiagnosticOrderDraftInput,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UpdateInformedConsentDraftRequest {
    pub document_id: String,
    pub base: DraftBaseInput,
    pub patch: UpdateInformedConsentDraftInput,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UpdateParentGuidanceDraftRequest {
    pub document_id: String,
    pub base: DraftBaseInput,
    pub patch: UpdateParentGuidanceDraftInput,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UpdateVaccinationCertificateDraftRequest {
    pub document_id: String,
    pub base: DraftBaseInput,
    pub patch: UpdateVaccinationCertificateDraftInput,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UpdateMedicalLeaveDraftRequest {
    pub document_id: String,
    pub base: DraftBaseInput,
    pub patch: UpdateMedicalLeaveDraftInput,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UpdateMedicalCertificateDraftRequest {
    pub document_id: String,
    pub base: DraftBaseInput,
    pub patch: UpdateMedicalCertificateDraftInput,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UpdateSpecialistReferralDraftRequest {
    pub document_id: String,
    pub base: DraftBaseInput,
    pub patch: UpdateSpecialistReferralDraftInput,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct EmitClinicalDocumentRequest {
    pub document_id: String,
    pub expected_version: i64,
    #[serde(default)]
    pub selected_patient_identifier_id: Option<String>,
    #[serde(default)]
    pub operation_id: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SyncAndEmitClinicalDocumentRequest {
    pub document_id: String,
    #[serde(default)]
    pub selected_patient_identifier_id: Option<String>,
    #[serde(default)]
    pub operation_id: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CreateAndEmitClinicalDocumentRequest {
    #[serde(default)]
    pub document_id: Option<String>,
    pub document_type: super::super::domain::DocumentType,
    pub draft: serde_json::Value,
    #[serde(default)]
    pub selected_patient_identifier_id: Option<String>,
    #[serde(default)]
    pub operation_id: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DischargeBundleRequest {
    pub items: Vec<DischargeBundleItem>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SupersedeClinicalDocumentRequest {
    pub document_id: String,
    pub expected_version: i64,
    pub replacement_document_id: String,
    pub reason: String,
    #[serde(default)]
    pub operation_id: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct VoidClinicalDocumentRequest {
    pub document_id: String,
    pub expected_version: i64,
    pub reason: String,
    #[serde(default)]
    pub operation_id: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CheckOperationRequest {
    pub operation_id: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DocumentHistoryRequest {
    pub document_id: String,
    pub page: Option<u64>,
    pub shows: Option<u16>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DocumentArtifactRequest {
    pub document_id: String,
    pub copy_kind: CopyKind,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CreateDocumentGrantRequest {
    pub document_id: String,
    pub actions: Vec<DocumentGrantAction>,
    #[serde(default)]
    pub operation_id: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RevokeDocumentGrantRequest {
    pub grant_id: String,
}

fn parse_optional_operation_id(raw: Option<String>) -> Result<Option<OperationId>> {
    raw.map(|value| {
        OperationId::try_from(value).map_err(|err| ClinicalDocumentError::validation(err.message))
    })
    .transpose()
}

#[tauri::command]
pub fn clinical_documents_list(
    app: AppHandle,
    request: Option<DocumentListFilter>,
) -> Result<Vec<ClinicalDocumentView>> {
    desktop::list_documents(&app, &request.unwrap_or_default())
}

#[tauri::command]
pub fn clinical_documents_get(
    app: AppHandle,
    request: DocumentIdRequest,
) -> Result<ClinicalDocumentView> {
    desktop::get_document(&app, &request.document_id)
}

#[tauri::command]
pub fn clinical_documents_create_prescription_draft(
    app: AppHandle,
    request: CreatePrescriptionDraftInput,
) -> Result<DocumentDraftSaved> {
    desktop::create_prescription_draft(&app, &request)
}

#[tauri::command]
pub fn clinical_documents_update_prescription_draft(
    app: AppHandle,
    request: UpdatePrescriptionDraftRequest,
) -> Result<DocumentDraftSaved> {
    let base = request.base.to_domain()?;
    desktop::update_prescription_draft(&app, &request.document_id, &base, &request.patch)
}

#[tauri::command]
pub fn clinical_documents_create_diagnostic_order_draft(
    app: AppHandle,
    request: CreateDiagnosticOrderDraftInput,
) -> Result<DocumentDraftSaved> {
    desktop::create_diagnostic_order_draft(&app, &request)
}

#[tauri::command]
pub fn clinical_documents_update_diagnostic_order_draft(
    app: AppHandle,
    request: UpdateDiagnosticOrderDraftRequest,
) -> Result<DocumentDraftSaved> {
    let base = request.base.to_domain()?;
    desktop::update_diagnostic_order_draft(&app, &request.document_id, &base, &request.patch)
}

#[tauri::command]
pub fn clinical_documents_create_informed_consent_draft(
    app: AppHandle,
    request: CreateInformedConsentDraftInput,
) -> Result<DocumentDraftSaved> {
    desktop::create_informed_consent_draft(&app, &request)
}

#[tauri::command]
pub fn clinical_documents_update_informed_consent_draft(
    app: AppHandle,
    request: UpdateInformedConsentDraftRequest,
) -> Result<DocumentDraftSaved> {
    let base = request.base.to_domain()?;
    desktop::update_informed_consent_draft(&app, &request.document_id, &base, &request.patch)
}

#[tauri::command]
pub fn clinical_documents_create_parent_guidance_draft(
    app: AppHandle,
    request: CreateParentGuidanceDraftInput,
) -> Result<DocumentDraftSaved> {
    desktop::create_parent_guidance_draft(&app, &request)
}

#[tauri::command]
pub fn clinical_documents_update_parent_guidance_draft(
    app: AppHandle,
    request: UpdateParentGuidanceDraftRequest,
) -> Result<DocumentDraftSaved> {
    let base = request.base.to_domain()?;
    desktop::update_parent_guidance_draft(&app, &request.document_id, &base, &request.patch)
}

#[tauri::command]
pub fn clinical_documents_create_vaccination_certificate_draft(
    app: AppHandle,
    request: CreateVaccinationCertificateDraftInput,
) -> Result<DocumentDraftSaved> {
    desktop::create_vaccination_certificate_draft(&app, &request)
}

#[tauri::command]
pub fn clinical_documents_update_vaccination_certificate_draft(
    app: AppHandle,
    request: UpdateVaccinationCertificateDraftRequest,
) -> Result<DocumentDraftSaved> {
    let base = request.base.to_domain()?;
    desktop::update_vaccination_certificate_draft(&app, &request.document_id, &base, &request.patch)
}

#[tauri::command]
pub fn clinical_documents_create_medical_leave_draft(
    app: AppHandle,
    request: CreateMedicalLeaveDraftInput,
) -> Result<DocumentDraftSaved> {
    desktop::create_medical_leave_draft(&app, &request)
}

#[tauri::command]
pub fn clinical_documents_update_medical_leave_draft(
    app: AppHandle,
    request: UpdateMedicalLeaveDraftRequest,
) -> Result<DocumentDraftSaved> {
    let base = request.base.to_domain()?;
    desktop::update_medical_leave_draft(&app, &request.document_id, &base, &request.patch)
}

#[tauri::command]
pub fn clinical_documents_create_medical_certificate_draft(
    app: AppHandle,
    request: CreateMedicalCertificateDraftInput,
) -> Result<DocumentDraftSaved> {
    desktop::create_medical_certificate_draft(&app, &request)
}

#[tauri::command]
pub fn clinical_documents_update_medical_certificate_draft(
    app: AppHandle,
    request: UpdateMedicalCertificateDraftRequest,
) -> Result<DocumentDraftSaved> {
    let base = request.base.to_domain()?;
    desktop::update_medical_certificate_draft(&app, &request.document_id, &base, &request.patch)
}

#[tauri::command]
pub fn clinical_documents_create_specialist_referral_draft(
    app: AppHandle,
    request: CreateSpecialistReferralDraftInput,
) -> Result<DocumentDraftSaved> {
    desktop::create_specialist_referral_draft(&app, &request)
}

#[tauri::command]
pub fn clinical_documents_update_specialist_referral_draft(
    app: AppHandle,
    request: UpdateSpecialistReferralDraftRequest,
) -> Result<DocumentDraftSaved> {
    let base = request.base.to_domain()?;
    desktop::update_specialist_referral_draft(&app, &request.document_id, &base, &request.patch)
}

#[tauri::command]
pub async fn clinical_documents_emit(
    app: AppHandle,
    request: EmitClinicalDocumentRequest,
) -> Result<OnlineDocumentMutationResult> {
    let operation_id = parse_optional_operation_id(request.operation_id)?;
    desktop::execute_lifecycle(
        app,
        LifecycleAction::Emit {
            document_id: request.document_id,
            expected_version: request.expected_version,
            input: EmitClinicalDocumentInput {
                selected_patient_identifier_id: request.selected_patient_identifier_id,
            },
            operation_id,
        },
    )
    .await
}

#[tauri::command]
pub async fn clinical_documents_sync_and_emit(
    app: AppHandle,
    request: SyncAndEmitClinicalDocumentRequest,
) -> Result<OnlineDocumentMutationResult> {
    let operation_id = parse_optional_operation_id(request.operation_id)?;
    desktop::sync_and_emit_document(
        app,
        request.document_id,
        EmitClinicalDocumentInput {
            selected_patient_identifier_id: request.selected_patient_identifier_id,
        },
        operation_id,
    )
    .await
}

#[tauri::command]
pub async fn clinical_documents_create_and_emit(
    app: AppHandle,
    request: CreateAndEmitClinicalDocumentRequest,
) -> Result<OnlineDocumentMutationResult> {
    let operation_id = parse_optional_operation_id(request.operation_id)?;
    let document_id = request
        .document_id
        .unwrap_or_else(|| UuidV7Generator.new_id().to_string());
    let input = CreateAndEmitClinicalDocumentInput {
        document_type: request.document_type,
        draft: request.draft,
        selected_patient_identifier_id: request.selected_patient_identifier_id,
    };
    desktop::execute_lifecycle(
        app,
        LifecycleAction::CreateAndEmit {
            document_id,
            input,
            operation_id,
        },
    )
    .await
}

#[tauri::command]
pub async fn clinical_documents_supersede(
    app: AppHandle,
    request: SupersedeClinicalDocumentRequest,
) -> Result<OnlineDocumentMutationResult> {
    let operation_id = parse_optional_operation_id(request.operation_id)?;
    desktop::execute_lifecycle(
        app,
        LifecycleAction::Supersede {
            document_id: request.document_id,
            expected_version: request.expected_version,
            input: SupersedeClinicalDocumentInput {
                replacement_document_id: request.replacement_document_id,
                reason: request.reason,
            },
            operation_id,
        },
    )
    .await
}

#[tauri::command]
pub async fn clinical_documents_void(
    app: AppHandle,
    request: VoidClinicalDocumentRequest,
) -> Result<OnlineDocumentMutationResult> {
    let operation_id = parse_optional_operation_id(request.operation_id)?;
    desktop::execute_lifecycle(
        app,
        LifecycleAction::Void {
            document_id: request.document_id,
            expected_version: request.expected_version,
            input: VoidClinicalDocumentInput {
                reason: request.reason,
            },
            operation_id,
        },
    )
    .await
}

#[tauri::command]
pub async fn clinical_documents_check_operation_result(
    app: AppHandle,
    request: CheckOperationRequest,
) -> Result<OnlineDocumentMutationResult> {
    let operation_id = OperationId::try_from(request.operation_id)
        .map_err(|err| ClinicalDocumentError::validation(err.message))?;
    desktop::execute_lifecycle(app, LifecycleAction::CheckOperation { operation_id }).await
}

#[tauri::command]
pub async fn clinical_documents_get_history(
    app: AppHandle,
    request: DocumentHistoryRequest,
) -> Result<ClinicalDocumentPage<ClinicalDocumentHistoryEntry>> {
    desktop::get_history(
        app,
        request.document_id,
        request.page.unwrap_or(1),
        request.shows.unwrap_or(100),
    )
    .await
}

#[tauri::command]
pub async fn clinical_documents_download_artifact(
    app: AppHandle,
    request: DocumentArtifactRequest,
) -> Result<DownloadedDocumentArtifact> {
    desktop::download_artifact(app, request.document_id, request.copy_kind).await
}

#[tauri::command]
pub async fn clinical_documents_open_artifact_pdf(
    app: AppHandle,
    request: DocumentArtifactRequest,
) -> Result<OpenedDocumentArtifact> {
    desktop::open_artifact_pdf(app, request.document_id, request.copy_kind).await
}

#[tauri::command]
pub async fn clinical_documents_open_discharge_bundle_pdf(
    app: AppHandle,
    request: DischargeBundleRequest,
) -> Result<OpenedDocumentArtifact> {
    desktop::open_discharge_bundle_pdf(app, request.items).await
}

#[tauri::command]
pub async fn clinical_documents_download_discharge_bundle_pdf(
    app: AppHandle,
    request: DischargeBundleRequest,
) -> Result<DownloadedDocumentArtifact> {
    desktop::download_discharge_bundle_pdf(app, request.items).await
}

#[tauri::command]
pub async fn clinical_documents_retry_artifact(
    app: AppHandle,
    request: DocumentArtifactRequest,
) -> Result<ClinicalDocumentArtifact> {
    desktop::retry_artifact(app, request.document_id, request.copy_kind).await
}

#[tauri::command]
pub async fn clinical_documents_create_grant(
    app: AppHandle,
    request: CreateDocumentGrantRequest,
) -> Result<DocumentGrantIssued> {
    let operation_id = parse_optional_operation_id(request.operation_id)?;
    desktop::create_grant(app, request.document_id, request.actions, operation_id).await
}

#[tauri::command]
pub async fn clinical_documents_list_grants(
    app: AppHandle,
    request: DocumentIdRequest,
) -> Result<ClinicalDocumentPage<DocumentGrant>> {
    desktop::list_grants(app, request.document_id).await
}

#[tauri::command]
pub async fn clinical_documents_revoke_grant(
    app: AppHandle,
    request: RevokeDocumentGrantRequest,
) -> Result<DocumentGrant> {
    desktop::revoke_grant(app, request.grant_id).await
}
