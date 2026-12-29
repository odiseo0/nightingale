use super::super::adapters::online::ClinicalDocumentOnlinePort;
use super::super::domain::{
    ClinicalDocumentArtifact, ClinicalDocumentError, ClinicalDocumentPage, CopyKind, DocumentGrant,
    DocumentGrantAction, DocumentGrantIssued, DocumentType, DownloadedDocumentArtifact, Result,
    validate_uuid_v7,
};
use super::queries::require_read;
use crate::components::identity::domain::{AccessRole, AccessStatus, AccountAccess};
use crate::shared_kernel::IdGenerator;
use crate::shared_kernel::id::OperationId;
use std::path::PathBuf;

pub fn ensure_grantable_document(document_type: DocumentType) -> Result<()> {
    match document_type {
        DocumentType::Prescription | DocumentType::DiagnosticOrder => Ok(()),
        DocumentType::InformedConsent => Err(ClinicalDocumentError::validation(
            "los consentimientos informados son privados y no pueden compartirse en el Portal del Paciente",
        )),
        DocumentType::VaccinationCertificate => Err(ClinicalDocumentError::validation(
            "los certificados de vacunación son privados y no pueden compartirse en el Portal del Paciente",
        )),
        DocumentType::ParentGuidance => Err(ClinicalDocumentError::validation(
            "las guías para padres son privadas y no pueden compartirse en el Portal del Paciente",
        )),
        DocumentType::MedicalLeave => Err(ClinicalDocumentError::validation(
            "los reposos médicos son privados y no pueden compartirse en el Portal del Paciente",
        )),
        DocumentType::MedicalCertificate => Err(ClinicalDocumentError::validation(
            "las constancias médicas son privadas y no pueden compartirse en el Portal del Paciente",
        )),
        DocumentType::SpecialistReferral => Err(ClinicalDocumentError::validation(
            "las referencias a especialista son privadas y no pueden compartirse en el Portal del Paciente",
        )),
    }
}

pub(crate) fn require_owner_grant_access(access: &AccountAccess) -> Result<()> {
    if access.status == AccessStatus::Active && access.role == AccessRole::Owner {
        Ok(())
    } else {
        Err(ClinicalDocumentError::permission_denied(
            "la gestión de accesos temporales requiere permiso de propietario",
        ))
    }
}

pub async fn download_document_artifact(
    remote: &impl ClinicalDocumentOnlinePort,
    access: &AccountAccess,
    document_id: &str,
    copy_kind: CopyKind,
) -> Result<DownloadedDocumentArtifact> {
    require_read(access)?;
    let document_id = validate_uuid_v7(document_id, "El documento clínico")?;
    remote.download_artifact(&document_id, copy_kind).await
}

pub async fn retry_document_artifact(
    remote: &impl ClinicalDocumentOnlinePort,
    access: &AccountAccess,
    document_id: &str,
    copy_kind: CopyKind,
) -> Result<ClinicalDocumentArtifact> {
    require_read(access)?;
    let document_id = validate_uuid_v7(document_id, "El documento clínico")?;
    remote.retry_artifact(&document_id, copy_kind).await
}

pub async fn create_document_grant(
    remote: &impl ClinicalDocumentOnlinePort,
    access: &AccountAccess,
    document_id: &str,
    actions: &[DocumentGrantAction],
    operation_id: Option<OperationId>,
    ids: &impl IdGenerator,
) -> Result<DocumentGrantIssued> {
    require_owner_grant_access(access)?;
    let document_id = validate_uuid_v7(document_id, "El documento clínico")?;
    let mut unique_actions = Vec::new();
    for action in actions {
        if !unique_actions.contains(action) {
            unique_actions.push(*action);
        }
    }
    if unique_actions.is_empty() {
        return Err(ClinicalDocumentError::validation(
            "seleccione al menos un permiso para el enlace del paciente",
        ));
    }

    let fresh = remote.refresh_access().await?;
    require_owner_grant_access(&fresh)?;
    if fresh.context.account_id != access.context.account_id
        || fresh.context.user_id != access.context.user_id
        || fresh.context.device_id != access.context.device_id
    {
        return Err(ClinicalDocumentError::permission_denied(
            "el acceso remoto no coincide con la sesión",
        ));
    }

    let op_id = match operation_id {
        Some(id) => id,
        None => OperationId::try_from(ids.new_id().to_string())
            .map_err(|err| ClinicalDocumentError::internal(err.message))?,
    };
    let op_id_str = op_id.as_str().to_owned();
    remote
        .create_grant(&document_id, &op_id, &unique_actions)
        .await
        .map_err(|mut err| {
            err.operation_id = Some(op_id_str);
            err
        })
}

pub async fn list_document_grants(
    remote: &impl ClinicalDocumentOnlinePort,
    access: &AccountAccess,
    document_id: &str,
) -> Result<ClinicalDocumentPage<DocumentGrant>> {
    require_read(access)?;
    let document_id = validate_uuid_v7(document_id, "El documento clínico")?;
    remote.list_grants(&document_id).await
}

pub async fn revoke_document_grant(
    remote: &impl ClinicalDocumentOnlinePort,
    access: &AccountAccess,
    grant_id: &str,
) -> Result<DocumentGrant> {
    require_owner_grant_access(access)?;
    let grant_id = validate_uuid_v7(grant_id, "El acceso temporal")?;
    let fresh = remote.refresh_access().await?;
    require_owner_grant_access(&fresh)?;
    if fresh.context.account_id != access.context.account_id
        || fresh.context.user_id != access.context.user_id
        || fresh.context.device_id != access.context.device_id
    {
        return Err(ClinicalDocumentError::permission_denied(
            "el acceso remoto no coincide con la sesión",
        ));
    }
    remote.revoke_grant(&grant_id).await
}

pub fn write_ephemeral_pdf_temp_file(
    bytes: &[u8],
    file_name: &str,
    ids: &impl IdGenerator,
) -> Result<PathBuf> {
    let safe_name: String = file_name
        .chars()
        .map(|ch| {
            if ch.is_ascii_alphanumeric() || matches!(ch, '.' | '-' | '_') {
                ch
            } else {
                '_'
            }
        })
        .collect();
    let suffix = if safe_name.is_empty() {
        "document.pdf".to_owned()
    } else {
        safe_name
    };
    let path = std::env::temp_dir().join(format!("nightingale-{}-{}", ids.new_id(), suffix));
    std::fs::write(&path, bytes).map_err(|err| {
        ClinicalDocumentError::internal(format!("no se pudo preparar el PDF: {err}"))
    })?;
    Ok(path)
}
