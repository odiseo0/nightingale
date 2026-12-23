use super::super::domain::{
    ClinicalDocumentArtifact, ClinicalDocumentError, ClinicalDocumentHistoryEntry,
    ClinicalDocumentPage, CopyKind, DocumentGrant, DocumentGrantAction, DocumentGrantIssued,
    DocumentMutationStatus, DocumentRefreshStatus, DownloadedDocumentArtifact,
    OnlineDocumentMutationResult, Result,
};
use crate::{
    components::{
        identity::{api::IdentityAPI, domain::AccountAccess},
        sync::{
            adapters::api::{OriginalStatus, SyncAPI},
            domain::OperationEnvelope,
        },
    },
    platform::{
        http::{APIFailure, APITransport},
        secrets::Secret,
    },
    shared_kernel::id::{OperationContext, OperationId},
};
use reqwest::Method;
use serde_json::json;

pub struct OnlineClinicalDocuments<'a> {
    pub http: &'a APITransport,
    pub token: &'a Secret,
    pub scope: &'a OperationContext,
}

pub fn remote_error(error: APIFailure) -> ClinicalDocumentError {
    let code = serde_json::to_value(error.code)
        .ok()
        .and_then(|value| value.as_str().map(str::to_owned))
        .unwrap_or_else(|| "TEMPORARY_FAILURE".to_owned());
    let mut result = ClinicalDocumentError::new(
        code,
        "no se pudo completar la acción sobre el documento clínico; revise acceso y conexión",
    );
    result.correlation_id = error.correlation_id.map(|id| id.as_str().to_owned());
    result
}

fn map_original_status(status: OriginalStatus) -> DocumentMutationStatus {
    match status {
        OriginalStatus::Accepted => DocumentMutationStatus::Accepted,
        OriginalStatus::Conflict => DocumentMutationStatus::Conflict,
        OriginalStatus::Rejected => DocumentMutationStatus::Rejected,
        OriginalStatus::RetryableFailure => DocumentMutationStatus::RetryableFailure,
    }
}

fn validate_page(page: u64, shows: u16) -> Result<()> {
    if page == 0 || !(1..=500).contains(&shows) {
        return Err(ClinicalDocumentError::validation(
            "parámetros de paginación inválidos",
        ));
    }
    Ok(())
}

pub trait ClinicalDocumentOnlinePort {
    fn refresh_access(&self) -> impl std::future::Future<Output = Result<AccountAccess>> + Send;
    fn send_operation(
        &self,
        operation: &OperationEnvelope,
    ) -> impl std::future::Future<Output = Result<OnlineDocumentMutationResult>> + Send;
    fn check_operation_result(
        &self,
        operation_id: &OperationId,
    ) -> impl std::future::Future<Output = Result<OnlineDocumentMutationResult>> + Send;
    fn get_history(
        &self,
        document_id: &str,
        page: u64,
        shows: u16,
    ) -> impl std::future::Future<
        Output = Result<ClinicalDocumentPage<ClinicalDocumentHistoryEntry>>,
    > + Send;
    fn download_artifact(
        &self,
        document_id: &str,
        copy_kind: CopyKind,
    ) -> impl std::future::Future<Output = Result<DownloadedDocumentArtifact>> + Send;
    fn retry_artifact(
        &self,
        document_id: &str,
        copy_kind: CopyKind,
    ) -> impl std::future::Future<Output = Result<ClinicalDocumentArtifact>> + Send;
    fn create_grant(
        &self,
        document_id: &str,
        operation_id: &OperationId,
        actions: &[DocumentGrantAction],
    ) -> impl std::future::Future<Output = Result<DocumentGrantIssued>> + Send;
    fn list_grants(
        &self,
        document_id: &str,
    ) -> impl std::future::Future<Output = Result<ClinicalDocumentPage<DocumentGrant>>> + Send;
    fn revoke_grant(
        &self,
        grant_id: &str,
    ) -> impl std::future::Future<Output = Result<DocumentGrant>> + Send;
}

impl ClinicalDocumentOnlinePort for OnlineClinicalDocuments<'_> {
    async fn refresh_access(&self) -> Result<AccountAccess> {
        let access = IdentityAPI(self.http)
            .access(self.token, &self.scope.account_id)
            .await
            .map_err(remote_error)?
            .value;

        Ok(AccountAccess {
            context: OperationContext {
                account_id: access.account_id,
                user_id: access.user_id,
                device_id: access.device_id,
                permission_epoch: access.permission_epoch,
            },
            role: access.role,
            status: access.status,
            allowed_actions: access.allowed_actions,
            clinical_permissions: Some(access.clinical_permissions),
            clinical_document_permissions: access.clinical_document_permissions,
            inventory_permissions: access.inventory_permissions,
            billing_permissions: access.billing_permissions,
            checked_at_millis: 0,
        })
    }

    async fn send_operation(
        &self,
        operation: &OperationEnvelope,
    ) -> Result<OnlineDocumentMutationResult> {
        let response = SyncAPI(self.http)
            .send_operations(
                self.token,
                &self.scope.account_id,
                std::slice::from_ref(operation),
            )
            .await
            .map_err(remote_error)?;
        let result = response
            .value
            .results
            .into_iter()
            .next()
            .ok_or_else(|| {
                ClinicalDocumentError::new("INVALID_RESPONSE", "falta el resultado de la operación")
            })?
            .original()
            .map_err(remote_error)?;

        Ok(OnlineDocumentMutationResult {
            operation_id: result.operation_id.as_str().to_owned(),
            status: map_original_status(result.status),
            entity_version: result.entity_version,
            code: result.error.map(|error| {
                serde_json::to_value(error.code)
                    .ok()
                    .and_then(|value| value.as_str().map(str::to_owned))
                    .unwrap_or_else(|| "UNKNOWN".to_owned())
            }),
            refresh_status: DocumentRefreshStatus::NotRequested,
        })
    }

    async fn check_operation_result(
        &self,
        operation_id: &OperationId,
    ) -> Result<OnlineDocumentMutationResult> {
        let record = SyncAPI(self.http)
            .operation_result(self.token, &self.scope.account_id, operation_id)
            .await
            .map_err(remote_error)?
            .value;

        Ok(OnlineDocumentMutationResult {
            operation_id: record.operation_id.as_str().to_owned(),
            status: map_original_status(record.status),
            entity_version: record.entity_version,
            code: record.error.map(|error| {
                serde_json::to_value(error.code)
                    .ok()
                    .and_then(|value| value.as_str().map(str::to_owned))
                    .unwrap_or_else(|| "UNKNOWN".to_owned())
            }),
            refresh_status: DocumentRefreshStatus::NotRequested,
        })
    }

    async fn get_history(
        &self,
        document_id: &str,
        page: u64,
        shows: u16,
    ) -> Result<ClinicalDocumentPage<ClinicalDocumentHistoryEntry>> {
        validate_page(page, shows)?;
        let page_str = page.to_string();
        let shows_str = shows.to_string();
        let response = self
            .http
            .request_with_query::<ClinicalDocumentPage<ClinicalDocumentHistoryEntry>>(
                Method::GET,
                &format!(
                    "v1/accounts/{}/clinical-documents/{}/history",
                    self.scope.account_id.as_str(),
                    document_id
                ),
                Some(self.token),
                None,
                &[("page", &page_str), ("shows", &shows_str)],
            )
            .await
            .map_err(remote_error)?;
        Ok(response.value)
    }

    async fn download_artifact(
        &self,
        document_id: &str,
        copy_kind: CopyKind,
    ) -> Result<DownloadedDocumentArtifact> {
        let content = self
            .http
            .attachment_content(
                &format!(
                    "v1/accounts/{}/clinical-documents/{}/artifacts/{}/download",
                    self.scope.account_id.as_str(),
                    document_id,
                    copy_kind.as_str()
                ),
                self.token,
            )
            .await
            .map_err(remote_error)?
            .value;

        if content.bytes.is_empty() || !content.bytes.starts_with(b"%PDF-") {
            return Err(ClinicalDocumentError::new(
                "INVALID_RESPONSE",
                "el servidor no devolvió un PDF válido",
            ));
        }

        let byte_size = content.bytes.len();
        Ok(DownloadedDocumentArtifact {
            bytes: content.bytes,
            content_type: content
                .content_type
                .unwrap_or_else(|| "application/pdf".to_owned()),
            file_name: format!("documento-{}-{}.pdf", document_id, copy_kind.as_str()),
            byte_size,
        })
    }

    async fn retry_artifact(
        &self,
        document_id: &str,
        copy_kind: CopyKind,
    ) -> Result<ClinicalDocumentArtifact> {
        let response = self
            .http
            .request::<ClinicalDocumentArtifact>(
                Method::POST,
                &format!(
                    "v1/accounts/{}/clinical-documents/{}/artifacts/{}/retry",
                    self.scope.account_id.as_str(),
                    document_id,
                    copy_kind.as_str()
                ),
                Some(self.token),
                None,
            )
            .await
            .map_err(remote_error)?;
        Ok(response.value)
    }

    async fn create_grant(
        &self,
        document_id: &str,
        operation_id: &OperationId,
        actions: &[DocumentGrantAction],
    ) -> Result<DocumentGrantIssued> {
        let body = serde_json::to_vec(&json!({
            "operationId": operation_id.as_str(),
            "documentId": document_id,
            "actions": actions,
        }))
        .map_err(|err| ClinicalDocumentError::internal(err.to_string()))?;

        let response = self
            .http
            .request::<DocumentGrantIssued>(
                Method::POST,
                &format!(
                    "v1/accounts/{}/clinical-documents/{}/grants",
                    self.scope.account_id.as_str(),
                    document_id
                ),
                Some(self.token),
                Some(body),
            )
            .await
            .map_err(remote_error)?;
        Ok(response.value)
    }

    async fn list_grants(&self, document_id: &str) -> Result<ClinicalDocumentPage<DocumentGrant>> {
        let response = self
            .http
            .request::<ClinicalDocumentPage<DocumentGrant>>(
                Method::GET,
                &format!(
                    "v1/accounts/{}/clinical-documents/{}/grants",
                    self.scope.account_id.as_str(),
                    document_id
                ),
                Some(self.token),
                None,
            )
            .await
            .map_err(remote_error)?;
        Ok(response.value)
    }

    async fn revoke_grant(&self, grant_id: &str) -> Result<DocumentGrant> {
        let response = self
            .http
            .request::<DocumentGrant>(
                Method::POST,
                &format!(
                    "v1/accounts/{}/clinical-documents/grants/{}/revoke",
                    self.scope.account_id.as_str(),
                    grant_id
                ),
                Some(self.token),
                None,
            )
            .await
            .map_err(remote_error)?;
        Ok(response.value)
    }
}
