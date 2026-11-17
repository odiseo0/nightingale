use super::super::application::{Accepted, Mutation, storage_error};
use crate::shared_kernel::id::OperationContext;
use rusqlite::{Connection, OptionalExtension, Transaction, params};
use serde_json::Value;

#[derive(Clone)]
pub struct LocalIntent {
    pub operation_id: String,
    pub expected_version: i64,
    pub depends_on: Vec<String>,
    pub draft: Value,
}

pub fn accepted(
    connection: &Connection,
    scope: &OperationContext,
    table: &str,
    entity_id: &str,
) -> super::super::domain::Result<Option<Accepted>> {
    let sql = format!(
        "SELECT state,version FROM {table} WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND entity_id=?4"
    );
    connection
        .query_row(
            &sql,
            params![
                scope.account_id.as_str(),
                scope.user_id.as_str(),
                scope.device_id.as_str(),
                entity_id
            ],
            |row| Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?)),
        )
        .optional()
        .map_err(storage_error)?
        .map(|(state, version)| {
            Ok(Accepted {
                state: serde_json::from_str(&state)
                    .map_err(|_| storage_error(rusqlite::Error::InvalidQuery))?,
                version,
            })
        })
        .transpose()
}

/// Reviews are stored per {patient, section}; the accepted key is composite,
/// unlike every other view that is keyed by entity_id.
pub fn accepted_review(
    connection: &Connection,
    scope: &OperationContext,
    patient_id: &str,
    section: &str,
) -> super::super::domain::Result<Option<Accepted>> {
    connection
        .query_row(
            "SELECT state,version FROM clinical_section_review_view WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND patient_id=?4 AND section=?5",
            params![
                scope.account_id.as_str(),
                scope.user_id.as_str(),
                scope.device_id.as_str(),
                patient_id,
                section
            ],
            |row| Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?)),
        )
        .optional()
        .map_err(storage_error)?
        .map(|(state, version)| {
            Ok(Accepted {
                state: serde_json::from_str(&state)
                    .map_err(|_| storage_error(rusqlite::Error::InvalidQuery))?,
                version,
            })
        })
        .transpose()
}

pub fn list_ids(
    connection: &Connection,
    scope: &OperationContext,
    table: &str,
    entity_type: &str,
    patient_id: &str,
) -> super::super::domain::Result<Vec<String>> {
    let accepted_sql = format!(
        "SELECT entity_id FROM {table} WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND patient_id=?4"
    );
    let mut statement = connection.prepare(&accepted_sql).map_err(storage_error)?;
    let accepted = statement
        .query_map(
            params![
                scope.account_id.as_str(),
                scope.user_id.as_str(),
                scope.device_id.as_str(),
                patient_id
            ],
            |row| row.get::<_, String>(0),
        )
        .map_err(storage_error)?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(storage_error)?;

    let local = connection
        .prepare("SELECT DISTINCT entity_id FROM clinical_local WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND patient_id=?4 AND entity_type=?5")
        .map_err(storage_error)?
        .query_map(
            params![scope.account_id.as_str(), scope.user_id.as_str(), scope.device_id.as_str(), patient_id, entity_type],
            |row| row.get::<_, String>(0),
        )
        .map_err(storage_error)?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(storage_error)?;

    let mut ids = accepted;
    ids.extend(local);
    ids.sort();
    ids.dedup();

    Ok(ids)
}

fn collect_intents(
    statement: &mut rusqlite::Statement,
    params: &[&dyn rusqlite::ToSql],
) -> super::super::domain::Result<Vec<LocalIntent>> {
    statement
        .query_map(params, |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, i64>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, String>(3)?,
            ))
        })
        .map_err(storage_error)?
        .map(|row| {
            let (operation_id, expected_version, depends_on, draft) = row.map_err(storage_error)?;
            Ok(LocalIntent {
                operation_id,
                expected_version,
                depends_on: serde_json::from_str(&depends_on)
                    .map_err(|_| storage_error(rusqlite::Error::InvalidQuery))?,
                draft: serde_json::from_str(&draft)
                    .map_err(|_| storage_error(rusqlite::Error::InvalidQuery))?,
            })
        })
        .collect()
}

pub fn intents(
    connection: &Connection,
    scope: &OperationContext,
    entity_type: &str,
    entity_id: &str,
) -> super::super::domain::Result<Vec<LocalIntent>> {
    let mut statement = connection
        .prepare(
            "SELECT operation_id,expected_version,depends_on,draft FROM clinical_local
         WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND entity_type=?4 AND entity_id=?5
         ORDER BY created_at,operation_id",
        )
        .map_err(storage_error)?;
    collect_intents(
        &mut statement,
        params![
            scope.account_id.as_str(),
            scope.user_id.as_str(),
            scope.device_id.as_str(),
            entity_type,
            entity_id
        ],
    )
}

/// Local review intentions are isolated by the section kept in `draft.section`;
/// there is no `section` column in `clinical_local` and none is required.
pub fn review_intents(
    connection: &Connection,
    scope: &OperationContext,
    patient_id: &str,
    section: &str,
) -> super::super::domain::Result<Vec<LocalIntent>> {
    let mut statement = connection
        .prepare(
            "SELECT operation_id,expected_version,depends_on,draft FROM clinical_local
         WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND entity_type='patient_clinical_section_review'
           AND patient_id=?4 AND json_extract(draft,'$.section')=?5
         ORDER BY created_at,operation_id",
        )
        .map_err(storage_error)?;
    collect_intents(
        &mut statement,
        params![
            scope.account_id.as_str(),
            scope.user_id.as_str(),
            scope.device_id.as_str(),
            patient_id,
            section
        ],
    )
}

#[allow(clippy::too_many_arguments)]
pub fn insert_intent(
    tx: &Transaction,
    scope: &OperationContext,
    mutation: &Mutation,
    operation_id: &str,
    expected_version: i64,
    base_operation_id: Option<String>,
    depends_on: &[crate::shared_kernel::id::OperationId],
    created_at: i64,
) -> super::super::domain::Result<()> {
    tx.execute(
        "INSERT INTO clinical_local (account_id,user_id,device_id,operation_id,entity_type,entity_id,patient_id,action,expected_version,base_operation_id,depends_on,payload,draft,created_at)
         VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14)",
        params![
            scope.account_id.as_str(), scope.user_id.as_str(), scope.device_id.as_str(), operation_id,
            mutation.entity_type, mutation.entity_id, mutation.patient_id, mutation.action,
            expected_version, base_operation_id,
            serde_json::to_string(depends_on).map_err(|_| storage_error(rusqlite::Error::InvalidQuery))?,
            serde_json::to_string(&mutation.payload).map_err(|_| storage_error(rusqlite::Error::InvalidQuery))?,
            serde_json::to_string(&mutation.draft).map_err(|_| storage_error(rusqlite::Error::InvalidQuery))?, created_at
        ],
    ).map_err(storage_error)?;

    Ok(())
}

#[allow(clippy::too_many_arguments)]
pub fn upsert_accepted(
    tx: &Transaction,
    scope: &OperationContext,
    table: &str,
    entity_id: &str,
    patient_id: &str,
    section: Option<&str>,
    state: &Value,
    version: i64,
) -> super::super::domain::Result<()> {
    let sql = format!(
        "INSERT INTO {table} (account_id,user_id,device_id,entity_id,patient_id,section,state,version)
         VALUES (?1,?2,?3,?4,?5,?6,?7,?8)
         ON CONFLICT DO UPDATE SET state=excluded.state,version=excluded.version
         WHERE excluded.version > {table}.version"
    );
    tx.execute(
        &sql,
        params![
            scope.account_id.as_str(),
            scope.user_id.as_str(),
            scope.device_id.as_str(),
            entity_id,
            patient_id,
            section,
            serde_json::to_string(state)
                .map_err(|_| storage_error(rusqlite::Error::InvalidQuery))?,
            version
        ],
    )
    .map_err(storage_error)?;

    Ok(())
}
