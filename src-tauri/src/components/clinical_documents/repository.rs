use super::domain::{
    ArtifactStatus, ClinicalDocumentError, ClinicalDocumentState, DocumentStatus, DocumentType,
    Result,
};
use crate::shared_kernel::id::OperationContext;
use rusqlite::{Connection, OptionalExtension, Transaction, params};
use serde_json::Value;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AcceptedDocumentRow {
    pub document_id: String,
    pub patient_id: String,
    pub appointment_id: Option<String>,
    pub document_type: DocumentType,
    pub status: DocumentStatus,
    pub state: ClinicalDocumentState,
    pub version: i64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LocalDocumentRow {
    pub operation_id: String,
    pub document_id: String,
    pub patient_id: String,
    pub appointment_id: Option<String>,
    pub document_type: DocumentType,
    pub action: String,
    pub expected_version: i64,
    pub payload: Value,
    pub draft_state: ClinicalDocumentState,
    pub created_at: i64,
}

fn storage_error(error: impl std::fmt::Display) -> ClinicalDocumentError {
    ClinicalDocumentError::internal(error.to_string())
}

fn parse_doc_type(raw: &str) -> Result<DocumentType> {
    match raw {
        "prescription" => Ok(DocumentType::Prescription),
        "diagnostic_order" => Ok(DocumentType::DiagnosticOrder),
        "parent_guidance" => Ok(DocumentType::ParentGuidance),
        "informed_consent" => Ok(DocumentType::InformedConsent),
        "vaccination_certificate" => Ok(DocumentType::VaccinationCertificate),
        "medical_leave" => Ok(DocumentType::MedicalLeave),
        "medical_certificate" => Ok(DocumentType::MedicalCertificate),
        "specialist_referral" => Ok(DocumentType::SpecialistReferral),
        _ => Err(ClinicalDocumentError::internal(
            "tipo de documento almacenado inválido",
        )),
    }
}

fn parse_doc_status(raw: &str) -> Result<DocumentStatus> {
    match raw {
        "draft" => Ok(DocumentStatus::Draft),
        "issued" => Ok(DocumentStatus::Issued),
        "superseded" => Ok(DocumentStatus::Superseded),
        "voided" => Ok(DocumentStatus::Voided),
        _ => Err(ClinicalDocumentError::internal(
            "estado de documento almacenado inválido",
        )),
    }
}

type RawAcceptedRow = (String, String, Option<String>, String, String, String, i64);
type RawLocalRow = (
    String,
    String,
    String,
    Option<String>,
    String,
    String,
    i64,
    String,
    String,
    i64,
);

fn read_accepted_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<RawAcceptedRow> {
    Ok((
        r.get(0)?,
        r.get(1)?,
        r.get(2)?,
        r.get(3)?,
        r.get(4)?,
        r.get(5)?,
        r.get(6)?,
    ))
}

fn read_local_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<RawLocalRow> {
    Ok((
        r.get(0)?,
        r.get(1)?,
        r.get(2)?,
        r.get(3)?,
        r.get(4)?,
        r.get(5)?,
        r.get(6)?,
        r.get(7)?,
        r.get(8)?,
        r.get(9)?,
    ))
}

fn map_accepted(raw: RawAcceptedRow) -> Result<AcceptedDocumentRow> {
    let (document_id, patient_id, appointment_id, document_type, status, state_json, version) = raw;
    Ok(AcceptedDocumentRow {
        document_id,
        patient_id,
        appointment_id,
        document_type: parse_doc_type(&document_type)?,
        status: parse_doc_status(&status)?,
        state: serde_json::from_str(&state_json).map_err(storage_error)?,
        version,
    })
}

fn map_local(raw: RawLocalRow) -> Result<LocalDocumentRow> {
    let (
        operation_id,
        document_id,
        patient_id,
        appointment_id,
        document_type,
        action,
        expected_version,
        payload_json,
        draft_state_json,
        created_at,
    ) = raw;
    Ok(LocalDocumentRow {
        operation_id,
        document_id,
        patient_id,
        appointment_id,
        document_type: parse_doc_type(&document_type)?,
        action,
        expected_version,
        payload: serde_json::from_str(&payload_json).map_err(storage_error)?,
        draft_state: serde_json::from_str(&draft_state_json).map_err(storage_error)?,
        created_at,
    })
}

pub struct SqliteClinicalDocumentRepository;

impl SqliteClinicalDocumentRepository {
    pub fn upsert_accepted(
        tx: &Transaction,
        scope: &OperationContext,
        state: &ClinicalDocumentState,
    ) -> Result<()> {
        let state_json = serde_json::to_string(state).map_err(storage_error)?;
        tx.execute(
            "INSERT INTO clinical_document_accepted
                (account_id, user_id, device_id, document_id, patient_id, appointment_id, document_type, status, state, version)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
             ON CONFLICT (account_id, user_id, device_id, document_id) DO UPDATE SET
                patient_id = excluded.patient_id,
                appointment_id = excluded.appointment_id,
                document_type = excluded.document_type,
                status = excluded.status,
                state = excluded.state,
                version = excluded.version
             WHERE excluded.version >= clinical_document_accepted.version",
            params![
                scope.account_id.as_str(),
                scope.user_id.as_str(),
                scope.device_id.as_str(),
                state.id,
                state.patient_id,
                state.appointment_id,
                state.document_type.as_str(),
                state.status.as_str(),
                state_json,
                state.version,
            ],
        )
        .map_err(storage_error)?;
        Ok(())
    }

    pub fn remove_accepted(
        tx: &Transaction,
        scope: &OperationContext,
        document_id: &str,
    ) -> Result<()> {
        tx.execute(
            "DELETE FROM clinical_document_accepted
             WHERE account_id = ?1 AND user_id = ?2 AND device_id = ?3 AND document_id = ?4",
            params![
                scope.account_id.as_str(),
                scope.user_id.as_str(),
                scope.device_id.as_str(),
                document_id,
            ],
        )
        .map_err(storage_error)?;
        Ok(())
    }

    pub fn reset_accepted(tx: &Transaction, scope: &OperationContext) -> Result<()> {
        tx.execute(
            "DELETE FROM clinical_document_accepted
             WHERE account_id = ?1 AND user_id = ?2 AND device_id = ?3",
            params![
                scope.account_id.as_str(),
                scope.user_id.as_str(),
                scope.device_id.as_str(),
            ],
        )
        .map_err(storage_error)?;
        Ok(())
    }

    pub fn get_accepted(
        connection: &Connection,
        scope: &OperationContext,
        document_id: &str,
    ) -> Result<Option<AcceptedDocumentRow>> {
        let row = connection
            .query_row(
                "SELECT document_id, patient_id, appointment_id, document_type, status, state, version
                 FROM clinical_document_accepted
                 WHERE account_id = ?1 AND user_id = ?2 AND device_id = ?3 AND document_id = ?4",
                params![
                    scope.account_id.as_str(),
                    scope.user_id.as_str(),
                    scope.device_id.as_str(),
                    document_id,
                ],
                read_accepted_row,
            )
            .optional()
            .map_err(storage_error)?;
        row.map(map_accepted).transpose()
    }

    pub fn list_accepted_for_patient(
        connection: &Connection,
        scope: &OperationContext,
        patient_id: &str,
    ) -> Result<Vec<AcceptedDocumentRow>> {
        let mut stmt = connection
            .prepare(
                "SELECT document_id, patient_id, appointment_id, document_type, status, state, version
                 FROM clinical_document_accepted
                 WHERE account_id = ?1 AND user_id = ?2 AND device_id = ?3 AND patient_id = ?4
                 ORDER BY document_id DESC",
            )
            .map_err(storage_error)?;
        let rows = stmt
            .query_map(
                params![
                    scope.account_id.as_str(),
                    scope.user_id.as_str(),
                    scope.device_id.as_str(),
                    patient_id,
                ],
                read_accepted_row,
            )
            .map_err(storage_error)?
            .collect::<rusqlite::Result<Vec<_>>>()
            .map_err(storage_error)?;
        rows.into_iter().map(map_accepted).collect()
    }

    pub fn list_accepted_for_appointment(
        connection: &Connection,
        scope: &OperationContext,
        appointment_id: &str,
    ) -> Result<Vec<AcceptedDocumentRow>> {
        let mut stmt = connection
            .prepare(
                "SELECT document_id, patient_id, appointment_id, document_type, status, state, version
                 FROM clinical_document_accepted
                 WHERE account_id = ?1 AND user_id = ?2 AND device_id = ?3 AND appointment_id = ?4
                 ORDER BY document_id DESC",
            )
            .map_err(storage_error)?;
        let rows = stmt
            .query_map(
                params![
                    scope.account_id.as_str(),
                    scope.user_id.as_str(),
                    scope.device_id.as_str(),
                    appointment_id,
                ],
                read_accepted_row,
            )
            .map_err(storage_error)?
            .collect::<rusqlite::Result<Vec<_>>>()
            .map_err(storage_error)?;
        rows.into_iter().map(map_accepted).collect()
    }

    pub fn list_accepted_all(
        connection: &Connection,
        scope: &OperationContext,
    ) -> Result<Vec<AcceptedDocumentRow>> {
        let mut stmt = connection
            .prepare(
                "SELECT document_id, patient_id, appointment_id, document_type, status, state, version
                 FROM clinical_document_accepted
                 WHERE account_id = ?1 AND user_id = ?2 AND device_id = ?3
                 ORDER BY document_id DESC",
            )
            .map_err(storage_error)?;
        let rows = stmt
            .query_map(
                params![
                    scope.account_id.as_str(),
                    scope.user_id.as_str(),
                    scope.device_id.as_str(),
                ],
                read_accepted_row,
            )
            .map_err(storage_error)?
            .collect::<rusqlite::Result<Vec<_>>>()
            .map_err(storage_error)?;
        rows.into_iter().map(map_accepted).collect()
    }

    pub fn save_local(
        tx: &Transaction,
        scope: &OperationContext,
        row: &LocalDocumentRow,
    ) -> Result<()> {
        let payload_json = serde_json::to_string(&row.payload).map_err(storage_error)?;
        let draft_json = serde_json::to_string(&row.draft_state).map_err(storage_error)?;
        tx.execute(
            "INSERT INTO clinical_document_local
                (account_id, user_id, device_id, operation_id, document_id, patient_id, appointment_id, document_type, action, expected_version, payload, draft_state, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
            params![
                scope.account_id.as_str(),
                scope.user_id.as_str(),
                scope.device_id.as_str(),
                row.operation_id,
                row.document_id,
                row.patient_id,
                row.appointment_id,
                row.document_type.as_str(),
                row.action,
                row.expected_version,
                payload_json,
                draft_json,
                row.created_at,
            ],
        )
        .map_err(storage_error)?;
        Ok(())
    }

    pub fn list_local_for_document(
        connection: &Connection,
        scope: &OperationContext,
        document_id: &str,
    ) -> Result<Vec<LocalDocumentRow>> {
        let mut stmt = connection
            .prepare(
                "SELECT operation_id, document_id, patient_id, appointment_id, document_type, action, expected_version, payload, draft_state, created_at
                 FROM clinical_document_local
                 WHERE account_id = ?1 AND user_id = ?2 AND device_id = ?3 AND document_id = ?4
                 ORDER BY created_at ASC, operation_id ASC",
            )
            .map_err(storage_error)?;
        let rows = stmt
            .query_map(
                params![
                    scope.account_id.as_str(),
                    scope.user_id.as_str(),
                    scope.device_id.as_str(),
                    document_id,
                ],
                read_local_row,
            )
            .map_err(storage_error)?
            .collect::<rusqlite::Result<Vec<_>>>()
            .map_err(storage_error)?;
        rows.into_iter().map(map_local).collect()
    }

    pub fn list_local_for_patient(
        connection: &Connection,
        scope: &OperationContext,
        patient_id: &str,
    ) -> Result<Vec<LocalDocumentRow>> {
        let mut stmt = connection
            .prepare(
                "SELECT operation_id, document_id, patient_id, appointment_id, document_type, action, expected_version, payload, draft_state, created_at
                 FROM clinical_document_local
                 WHERE account_id = ?1 AND user_id = ?2 AND device_id = ?3 AND patient_id = ?4
                 ORDER BY created_at ASC, operation_id ASC",
            )
            .map_err(storage_error)?;
        let rows = stmt
            .query_map(
                params![
                    scope.account_id.as_str(),
                    scope.user_id.as_str(),
                    scope.device_id.as_str(),
                    patient_id,
                ],
                read_local_row,
            )
            .map_err(storage_error)?
            .collect::<rusqlite::Result<Vec<_>>>()
            .map_err(storage_error)?;
        rows.into_iter().map(map_local).collect()
    }

    pub fn list_local_all(
        connection: &Connection,
        scope: &OperationContext,
    ) -> Result<Vec<LocalDocumentRow>> {
        let mut stmt = connection
            .prepare(
                "SELECT operation_id, document_id, patient_id, appointment_id, document_type, action, expected_version, payload, draft_state, created_at
                 FROM clinical_document_local
                 WHERE account_id = ?1 AND user_id = ?2 AND device_id = ?3
                 ORDER BY created_at ASC, operation_id ASC",
            )
            .map_err(storage_error)?;
        let rows = stmt
            .query_map(
                params![
                    scope.account_id.as_str(),
                    scope.user_id.as_str(),
                    scope.device_id.as_str(),
                ],
                read_local_row,
            )
            .map_err(storage_error)?
            .collect::<rusqlite::Result<Vec<_>>>()
            .map_err(storage_error)?;
        rows.into_iter().map(map_local).collect()
    }

    pub fn resolve_link_dependencies(
        connection: &Connection,
        scope: &OperationContext,
        patient_id: Option<&str>,
        appointment_id: Option<&str>,
        encounter_id: Option<&str>,
    ) -> Result<Vec<crate::shared_kernel::id::OperationId>> {
        let mut deps = Vec::new();
        let mut push_op = |raw: Option<String>| -> Result<()> {
            if let Some(op) = raw {
                let parsed = crate::shared_kernel::id::OperationId::try_from(op)
                    .map_err(|err| ClinicalDocumentError::internal(err.message))?;
                if !deps.contains(&parsed) {
                    deps.push(parsed);
                }
            }
            Ok(())
        };

        if let Some(pid) = patient_id {
            let op: Option<String> = connection
                .query_row(
                    "SELECT operation_id FROM patient_local
                     WHERE account_id = ?1 AND user_id = ?2 AND device_id = ?3
                       AND entity_type = 'patient_profile' AND patient_id = ?4 AND action = 'RegisterPatient'
                       AND NOT EXISTS (
                           SELECT 1 FROM patient_profile_view v
                           WHERE v.account_id = ?1 AND v.user_id = ?2 AND v.device_id = ?3 AND v.patient_id = ?4
                       )
                     ORDER BY created_at DESC, operation_id DESC
                     LIMIT 1",
                    params![
                        scope.account_id.as_str(),
                        scope.user_id.as_str(),
                        scope.device_id.as_str(),
                        pid
                    ],
                    |row| row.get(0),
                )
                .optional()
                .map_err(storage_error)?;
            push_op(op)?;
        }

        if let Some(aid) = appointment_id {
            let op: Option<String> = connection
                .query_row(
                    "SELECT operation_id FROM appointment_local
                     WHERE account_id = ?1 AND user_id = ?2 AND device_id = ?3
                       AND appointment_id = ?4 AND action = 'CreateAppointment'
                       AND NOT EXISTS (
                           SELECT 1 FROM appointment_view v
                           WHERE v.account_id = ?1 AND v.user_id = ?2 AND v.device_id = ?3 AND v.appointment_id = ?4
                       )
                     ORDER BY created_at DESC, operation_id DESC
                     LIMIT 1",
                    params![
                        scope.account_id.as_str(),
                        scope.user_id.as_str(),
                        scope.device_id.as_str(),
                        aid
                    ],
                    |row| row.get(0),
                )
                .optional()
                .map_err(storage_error)?;
            push_op(op)?;
        }

        if let Some(eid) = encounter_id {
            let op: Option<String> = connection
                .query_row(
                    "SELECT operation_id FROM clinical_local
                     WHERE account_id = ?1 AND user_id = ?2 AND device_id = ?3
                       AND entity_type = 'clinical_encounter' AND entity_id = ?4 AND action = 'CreatePatientEncounter'
                       AND NOT EXISTS (
                           SELECT 1 FROM clinical_encounter_view v
                           WHERE v.account_id = ?1 AND v.user_id = ?2 AND v.device_id = ?3 AND v.entity_id = ?4
                       )
                     ORDER BY created_at DESC, operation_id DESC
                     LIMIT 1",
                    params![
                        scope.account_id.as_str(),
                        scope.user_id.as_str(),
                        scope.device_id.as_str(),
                        eid
                    ],
                    |row| row.get(0),
                )
                .optional()
                .map_err(storage_error)?;
            push_op(op)?;
        }

        Ok(deps)
    }

    pub fn delete_local_operation(
        tx: &Transaction,
        scope: &OperationContext,
        operation_id: &str,
    ) -> Result<()> {
        tx.execute(
            "DELETE FROM clinical_document_local
             WHERE account_id = ?1 AND user_id = ?2 AND device_id = ?3 AND operation_id = ?4",
            params![
                scope.account_id.as_str(),
                scope.user_id.as_str(),
                scope.device_id.as_str(),
                operation_id,
            ],
        )
        .map_err(storage_error)?;
        Ok(())
    }

    /// Exporta los documentos clínicos del paciente en formato `ExportClinicalDocumentEntry`
    /// fusionando vistas aceptadas y solo las intenciones locales no resueltas ni rechazadas
    /// de la misma cuenta (evita sobrescribir documentos emitidos/anulados con borradores viejos).
    pub fn export_patient_documents(
        connection: &Connection,
        scope: &OperationContext,
        patient_id: &str,
        include_voided: bool,
    ) -> Result<Vec<Value>> {
        use crate::components::sync::adapters::outbound::SqliteOperationStore;
        use crate::components::sync::domain::OperationStatus;
        use crate::shared_kernel::id::OperationId;

        let mut accepted_versions: std::collections::BTreeMap<String, i64> =
            std::collections::BTreeMap::new();
        let mut by_id: std::collections::BTreeMap<String, ClinicalDocumentState> =
            std::collections::BTreeMap::new();
        for row in Self::list_accepted_for_patient(connection, scope, patient_id)? {
            accepted_versions.insert(row.document_id.clone(), row.state.version);
            by_id.insert(row.document_id, row.state);
        }
        for row in Self::list_local_for_patient(connection, scope, patient_id)? {
            let op_id = match OperationId::try_from(row.operation_id.clone()) {
                Ok(id) => id,
                Err(_) => continue,
            };
            let op_result = SqliteOperationStore
                .operation_result_any_epoch(connection, scope, &op_id)
                .map_err(storage_error)?;
            let accepted_version = accepted_versions.get(&row.document_id).copied();
            let Some(res) = op_result.as_ref() else {
                // Never let an orphaned/pruned local draft overwrite an accepted document.
                if accepted_version.is_some() {
                    continue;
                }
                by_id.insert(row.document_id, row.draft_state);
                continue;
            };
            if matches!(
                res.status,
                OperationStatus::Rejected | OperationStatus::Conflict
            ) {
                continue;
            }
            let confirmed = res.review_code.is_none()
                && res.status == OperationStatus::Accepted
                && res
                    .result
                    .as_ref()
                    .and_then(|value| value.get("entityVersion"))
                    .and_then(Value::as_i64)
                    .is_some_and(|confirmed_version| {
                        confirmed_version > row.expected_version
                            && accepted_version.is_some_and(|ver| ver >= confirmed_version)
                    });
            if confirmed {
                continue;
            }
            by_id.insert(row.document_id, row.draft_state);
        }
        let mut entries = Vec::new();
        for state in by_id.into_values() {
            if !include_voided && state.status == DocumentStatus::Voided {
                continue;
            }
            let mut download_paths = serde_json::Map::new();
            if state.status != DocumentStatus::Draft {
                for artifact in &state.artifacts {
                    if matches!(
                        artifact.status,
                        ArtifactStatus::Ready | ArtifactStatus::Pending
                    ) {
                        let copy_kind = artifact.copy_kind.as_str();
                        download_paths.insert(
                            copy_kind.to_owned(),
                            Value::String(format!(
                                "/v1/accounts/{}/clinical-documents/{}/artifacts/{copy_kind}/download",
                                scope.account_id.as_str(),
                                state.id,
                            )),
                        );
                    }
                }
            }
            let document_json = serde_json::to_value(&state).map_err(storage_error)?;
            entries.push(serde_json::json!({
                "document": document_json,
                "artifactDownloadPaths": Value::Object(download_paths),
            }));
        }
        Ok(entries)
    }
}
