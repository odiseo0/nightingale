use super::super::adapters::online::ClinicalDocumentOnlinePort;
use super::super::domain::{
    ClinicalDocumentError, ClinicalDocumentHistoryEntry, ClinicalDocumentPage,
    CreateAndEmitClinicalDocumentInput, EmitClinicalDocumentInput, OnlineDocumentMutationResult,
    Result, SupersedeClinicalDocumentInput, VoidClinicalDocumentInput, validate_uuid_v7,
};
use super::queries::require_read;
use crate::components::identity::domain::{AccessRole, AccessStatus, AccountAccess};
use crate::components::sync::domain::{CONTRACT_VERSION, OperationEnvelope};
use crate::shared_kernel::IdGenerator;
use crate::shared_kernel::id::OperationId;
use serde_json::{Value, json};

pub(crate) fn require_owner_action(access: &AccountAccess, action: &str) -> Result<()> {
    if access.status == AccessStatus::Active
        && access.role == AccessRole::Owner
        && access
            .allowed_actions
            .iter()
            .any(|allowed| allowed == action)
    {
        Ok(())
    } else {
        Err(ClinicalDocumentError::permission_denied(
            "esta acción requiere permiso del profesional titular de la cuenta",
        ))
    }
}

struct OnlineDocumentOp<'a> {
    document_id: &'a str,
    expected_version: i64,
    action: &'a str,
    payload: Value,
    operation_id: Option<OperationId>,
}

async fn submit_online_document_operation(
    remote: &impl ClinicalDocumentOnlinePort,
    access: &AccountAccess,
    ids: &impl IdGenerator,
    op: OnlineDocumentOp<'_>,
) -> Result<OnlineDocumentMutationResult> {
    let document_id = validate_uuid_v7(op.document_id, "El documento clínico")?;
    let expected_version_ok = if op.action == "CreateAndEmitClinicalDocument" {
        op.expected_version == 0
    } else {
        op.expected_version >= 1
    };
    if !expected_version_ok {
        return Err(ClinicalDocumentError::validation(
            if op.action == "CreateAndEmitClinicalDocument" {
                "CreateAndEmitClinicalDocument requiere expectedVersion == 0"
            } else {
                "se requiere la versión aceptada del documento (expectedVersion >= 1)"
            },
        ));
    }
    require_owner_action(access, op.action)?;

    let fresh = remote.refresh_access().await?;
    require_owner_action(&fresh, op.action)?;
    if fresh.context.account_id != access.context.account_id
        || fresh.context.user_id != access.context.user_id
        || fresh.context.device_id != access.context.device_id
    {
        return Err(ClinicalDocumentError::permission_denied(
            "el acceso remoto no coincide con la sesión",
        ));
    }

    let op_id = match op.operation_id {
        Some(id) => id,
        None => OperationId::try_from(ids.new_id().to_string())
            .map_err(|err| ClinicalDocumentError::internal(err.message))?,
    };
    let operation = OperationEnvelope {
        operation_id: op_id,
        contract_version: CONTRACT_VERSION,
        action: op.action.to_owned(),
        entity_key: Value::String(document_id),
        expected_version: op.expected_version,
        payload: op.payload,
        depends_on: Vec::new(),
        occurred_at_local: None,
    };
    operation
        .canonical_json()
        .map_err(|err| ClinicalDocumentError::validation(err.message))?;

    for attempt in 0..2 {
        match remote.send_operation(&operation).await {
            Ok(result) => return Ok(result),
            Err(mut error) => {
                error.operation_id = Some(operation.operation_id.as_str().to_owned());
                if attempt == 1
                    || !matches!(
                        error.code.as_str(),
                        "TEMPORARY_FAILURE" | "SERVICE_UNAVAILABLE" | "INVALID_RESPONSE"
                    )
                {
                    return Err(error);
                }
            }
        }
    }

    unreachable!("the second attempt always returns")
}

pub async fn create_and_emit_clinical_document(
    remote: &impl ClinicalDocumentOnlinePort,
    access: &AccountAccess,
    document_id: &str,
    input: &CreateAndEmitClinicalDocumentInput,
    operation_id: Option<OperationId>,
    ids: &impl IdGenerator,
    database: Option<&std::sync::Mutex<rusqlite::Connection>>,
) -> Result<OnlineDocumentMutationResult> {
    let validated = input.validate()?;
    if let Some(db) = database {
        let encounter_id = validated
            .draft
            .get("encounterId")
            .and_then(Value::as_str);
        if encounter_id.is_some() {
            let conn = db
                .lock()
                .map_err(|_| ClinicalDocumentError::internal("base local no disponible"))?;
            super::drafts::ensure_encounter_not_confidential(&conn, access, encounter_id)?;
        }
    }
    let payload = serde_json::to_value(&validated)
        .map_err(|err| ClinicalDocumentError::internal(err.to_string()))?;
    submit_online_document_operation(
        remote,
        access,
        ids,
        OnlineDocumentOp {
            document_id,
            expected_version: 0,
            action: "CreateAndEmitClinicalDocument",
            payload,
            operation_id,
        },
    )
    .await
}

pub async fn emit_clinical_document(
    remote: &impl ClinicalDocumentOnlinePort,
    access: &AccountAccess,
    document_id: &str,
    expected_version: i64,
    input: &EmitClinicalDocumentInput,
    operation_id: Option<OperationId>,
    ids: &impl IdGenerator,
) -> Result<OnlineDocumentMutationResult> {
    let validated = input.validate()?;
    let payload = json!({
        "selectedPatientIdentifierId": validated.selected_patient_identifier_id,
    });
    submit_online_document_operation(
        remote,
        access,
        ids,
        OnlineDocumentOp {
            document_id,
            expected_version,
            action: "EmitClinicalDocument",
            payload,
            operation_id,
        },
    )
    .await
}

pub async fn supersede_clinical_document(
    remote: &impl ClinicalDocumentOnlinePort,
    access: &AccountAccess,
    document_id: &str,
    expected_version: i64,
    input: &SupersedeClinicalDocumentInput,
    operation_id: Option<OperationId>,
    ids: &impl IdGenerator,
) -> Result<OnlineDocumentMutationResult> {
    let validated = input.validate()?;
    let payload = serde_json::to_value(&validated)
        .map_err(|err| ClinicalDocumentError::internal(err.to_string()))?;
    submit_online_document_operation(
        remote,
        access,
        ids,
        OnlineDocumentOp {
            document_id,
            expected_version,
            action: "SupersedeClinicalDocument",
            payload,
            operation_id,
        },
    )
    .await
}

pub async fn void_clinical_document(
    remote: &impl ClinicalDocumentOnlinePort,
    access: &AccountAccess,
    document_id: &str,
    expected_version: i64,
    input: &VoidClinicalDocumentInput,
    operation_id: Option<OperationId>,
    ids: &impl IdGenerator,
) -> Result<OnlineDocumentMutationResult> {
    let validated = input.validate()?;
    let payload = serde_json::to_value(&validated)
        .map_err(|err| ClinicalDocumentError::internal(err.to_string()))?;
    submit_online_document_operation(
        remote,
        access,
        ids,
        OnlineDocumentOp {
            document_id,
            expected_version,
            action: "VoidClinicalDocument",
            payload,
            operation_id,
        },
    )
    .await
}

pub async fn check_clinical_document_operation(
    remote: &impl ClinicalDocumentOnlinePort,
    access: &AccountAccess,
    operation_id: &OperationId,
) -> Result<OnlineDocumentMutationResult> {
    if access.status != AccessStatus::Active
        || (!access.can_read_clinical_documents() && access.role != AccessRole::Owner)
    {
        return Err(ClinicalDocumentError::permission_denied(
            "no tiene permiso para consultar el estado de esta operación",
        ));
    }
    remote.check_operation_result(operation_id).await
}

pub async fn get_clinical_document_history(
    remote: &impl ClinicalDocumentOnlinePort,
    access: &AccountAccess,
    document_id: &str,
    page: u64,
    shows: u16,
) -> Result<ClinicalDocumentPage<ClinicalDocumentHistoryEntry>> {
    require_read(access)?;
    let document_id = validate_uuid_v7(document_id, "El documento clínico")?;
    remote.get_history(&document_id, page, shows).await
}
