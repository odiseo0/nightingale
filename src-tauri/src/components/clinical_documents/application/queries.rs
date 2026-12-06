use super::super::domain::{
    ClinicalDocumentError, ClinicalDocumentView, DocumentListFilter, DocumentOperationView,
    ProvisionalDocumentView, Result, validate_uuid_v7,
};
use super::super::repository::{LocalDocumentRow, SqliteClinicalDocumentRepository};
use crate::components::identity::domain::AccountAccess;
use crate::components::sync::adapters::outbound::SqliteOperationStore;
use crate::components::sync::domain::OperationStatus;
use crate::shared_kernel::NightingaleError;
use crate::shared_kernel::id::{OperationContext, OperationId};
use rusqlite::Connection;
use serde_json::Value;
use std::collections::BTreeSet;

pub(crate) fn require_read(access: &AccountAccess) -> Result<()> {
    if access.can_read_clinical_documents() {
        Ok(())
    } else {
        Err(ClinicalDocumentError::permission_denied(
            "no tiene permiso para consultar documentos clínicos",
        ))
    }
}

fn local_error(error: NightingaleError) -> ClinicalDocumentError {
    let code = serde_json::to_value(error.code)
        .ok()
        .and_then(|value| value.as_str().map(str::to_owned))
        .unwrap_or_else(|| "INTERNAL_ERROR".to_owned());
    ClinicalDocumentError::new(code, error.message)
}

pub(crate) fn read_document_view(
    connection: &Connection,
    scope: &OperationContext,
    document_id: &str,
) -> Result<Option<ClinicalDocumentView>> {
    let accepted = SqliteClinicalDocumentRepository::get_accepted(connection, scope, document_id)?
        .map(|row| row.state);
    let local_rows =
        SqliteClinicalDocumentRepository::list_local_for_document(connection, scope, document_id)?;

    if accepted.is_none() && local_rows.is_empty() {
        return Ok(None);
    }

    let accepted_version = accepted.as_ref().map(|state| state.version);
    let mut unresolved: Vec<&LocalDocumentRow> = Vec::new();
    let mut operations = Vec::with_capacity(local_rows.len());

    for row in &local_rows {
        let operation_id = OperationId::try_from(row.operation_id.clone()).map_err(local_error)?;
        let result = SqliteOperationStore
            .operation_result(connection, scope, &operation_id)
            .map_err(local_error)?;
        let confirmed = result.as_ref().is_some_and(|op_res| {
            op_res.review_code.is_none()
                && op_res.status == OperationStatus::Accepted
                && op_res
                    .result
                    .as_ref()
                    .and_then(|value| value.get("entityVersion"))
                    .and_then(Value::as_i64)
                    .is_some_and(|confirmed_version| {
                        confirmed_version > row.expected_version
                            && accepted_version.is_some_and(|version| version >= confirmed_version)
                    })
        });

        if !confirmed {
            unresolved.push(row);
        }

        operations.push(DocumentOperationView {
            operation_id: row.operation_id.clone(),
            action: row.action.clone(),
            status: result
                .as_ref()
                .map_or("pending", |op_res| op_res.status.as_str())
                .to_owned(),
            error: result
                .and_then(|op_res| op_res.review_code)
                .and_then(|code| serde_json::to_value(code).ok())
                .and_then(|code| code.as_str().map(str::to_owned)),
        });
    }

    let provisional = unresolved.last().map(|row| ProvisionalDocumentView {
        state: row.draft_state.clone(),
        operation_id: row.operation_id.clone(),
        expected_version: row.expected_version,
    });
    let visible = provisional
        .as_ref()
        .map(|item| item.state.clone())
        .or_else(|| accepted.clone())
        .ok_or_else(|| {
            ClinicalDocumentError::not_found("documento clínico no disponible localmente")
        })?;
    let has_pending_changes = provisional.is_some();

    Ok(Some(ClinicalDocumentView {
        document_id: document_id.to_owned(),
        accepted,
        provisional,
        visible,
        operations,
        has_pending_changes,
    }))
}

pub fn get_document(
    connection: &Connection,
    access: &AccountAccess,
    document_id: &str,
) -> Result<ClinicalDocumentView> {
    require_read(access)?;
    let document_id = validate_uuid_v7(document_id, "El documento clínico")?;
    read_document_view(connection, &access.context, &document_id)?
        .ok_or_else(|| ClinicalDocumentError::not_found("documento clínico no encontrado"))
}

pub fn list_documents(
    connection: &Connection,
    access: &AccountAccess,
    filter: &DocumentListFilter,
) -> Result<Vec<ClinicalDocumentView>> {
    require_read(access)?;
    let patient_id = match &filter.patient_id {
        Some(raw) => Some(validate_uuid_v7(raw, "El paciente")?),
        None => None,
    };
    let appointment_id = match &filter.appointment_id {
        Some(raw) => Some(validate_uuid_v7(raw, "La cita")?),
        None => None,
    };

    let (accepted_rows, local_rows) = match patient_id.as_deref() {
        Some(pid) => (
            SqliteClinicalDocumentRepository::list_accepted_for_patient(
                connection,
                &access.context,
                pid,
            )?,
            SqliteClinicalDocumentRepository::list_local_for_patient(
                connection,
                &access.context,
                pid,
            )?,
        ),
        None => (
            SqliteClinicalDocumentRepository::list_accepted_all(connection, &access.context)?,
            SqliteClinicalDocumentRepository::list_local_all(connection, &access.context)?,
        ),
    };

    let mut document_ids = BTreeSet::new();
    for row in accepted_rows {
        document_ids.insert(row.document_id);
    }
    for row in local_rows {
        document_ids.insert(row.document_id);
    }

    let mut items = Vec::new();
    for document_id in document_ids {
        let Some(view) = read_document_view(connection, &access.context, &document_id)? else {
            continue;
        };
        if patient_id
            .as_deref()
            .is_some_and(|pid| view.visible.patient_id != pid)
        {
            continue;
        }
        if appointment_id
            .as_deref()
            .is_some_and(|aid| view.visible.appointment_id.as_deref() != Some(aid))
        {
            continue;
        }
        if filter
            .document_type
            .is_some_and(|doc_type| view.visible.document_type != doc_type)
        {
            continue;
        }
        if filter
            .status
            .is_some_and(|status| view.visible.status != status)
        {
            continue;
        }
        items.push(view);
    }

    items.sort_by(|left, right| {
        let left_key = (
            left.visible.issued_at.as_deref().unwrap_or(""),
            left.visible.updated_at.as_deref().unwrap_or(""),
            left.document_id.as_str(),
        );
        let right_key = (
            right.visible.issued_at.as_deref().unwrap_or(""),
            right.visible.updated_at.as_deref().unwrap_or(""),
            right.document_id.as_str(),
        );
        right_key.cmp(&left_key)
    });

    Ok(items)
}
