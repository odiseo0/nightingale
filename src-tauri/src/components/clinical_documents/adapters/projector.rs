use super::super::{domain::ClinicalDocumentState, repository::SqliteClinicalDocumentRepository};
use crate::components::sync::{
    adapters::remote_models::RemoteState,
    remote::{EntityType, RemoteChange, RemoteProjector},
};
use crate::shared_kernel::{NightingaleError, Result, id::OperationContext};
use rusqlite::{Transaction, params};

pub struct ClinicalDocumentProjector;

fn invalid() -> NightingaleError {
    NightingaleError::validation("proyección de documento clínico inválida")
}

fn storage_error(error: impl std::fmt::Display) -> NightingaleError {
    NightingaleError::internal(error.to_string())
}

fn reconcile_accepted_local(
    tx: &Transaction,
    scope: &OperationContext,
    document_id: &str,
    accepted_version: i64,
) -> Result<()> {
    tx.execute(
        "DELETE FROM clinical_document_local
         WHERE account_id = ?1
           AND user_id = ?2
           AND device_id = ?3
           AND document_id = ?4
           AND expected_version < ?5
           AND EXISTS (
               SELECT 1 FROM sync_outbox o
               WHERE o.operation_id = clinical_document_local.operation_id
                 AND o.account_id = clinical_document_local.account_id
                 AND o.user_id = clinical_document_local.user_id
                 AND o.device_id = clinical_document_local.device_id
                 AND o.status = 'accepted'
           )",
        params![
            scope.account_id.as_str(),
            scope.user_id.as_str(),
            scope.device_id.as_str(),
            document_id,
            accepted_version,
        ],
    )
    .map_err(storage_error)?;
    Ok(())
}

impl RemoteProjector for ClinicalDocumentProjector {
    fn reset(&self, tx: &Transaction, scope: &OperationContext) -> Result<()> {
        SqliteClinicalDocumentRepository::reset_accepted(tx, scope)
            .map_err(|err| NightingaleError::internal(err.message))
    }

    fn project(
        &self,
        tx: &Transaction,
        scope: &OperationContext,
        change: &RemoteChange,
    ) -> Result<()> {
        match change {
            RemoteChange::Upsert { state, .. } => {
                if let RemoteState::ClinicalDocument(doc) = state.as_ref() {
                    let converted: ClinicalDocumentState =
                        serde_json::from_value(serde_json::to_value(doc).map_err(|_| invalid())?)
                            .map_err(|_| invalid())?;
                    SqliteClinicalDocumentRepository::upsert_accepted(tx, scope, &converted)
                        .map_err(|err| NightingaleError::internal(err.message))?;
                    reconcile_accepted_local(tx, scope, &converted.id, converted.version)?;
                }
                Ok(())
            }
            RemoteChange::Remove {
                entity_type: EntityType::ClinicalDocument,
                key,
            } => {
                let doc_id = key.as_str().ok_or_else(invalid)?;
                SqliteClinicalDocumentRepository::remove_accepted(tx, scope, doc_id)
                    .map_err(|err| NightingaleError::internal(err.message))
            }
            RemoteChange::Remove { .. } => Ok(()),
        }
    }
}
