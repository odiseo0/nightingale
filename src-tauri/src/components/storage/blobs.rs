//! Local PHI blob store (`app_data_dir/blobs/`) and durable upload queue
//! (`pending_blob_uploads` from migration `0041_local_blob_queue`).
//!
//! Raw attachment bytes NEVER enter SQLite or `sync_outbox`. Blobs are drained
//! via multipart POST strictly after their parent `CreateDiagnosticReport` is
//! confirmed accepted, reusing the same UUIDv7 `attachment_id` idempotently,
//! and are securely overwritten and removed on completion, invalidation,
//! logout, revocation, or loss of access.
use crate::components::sync::{
    adapters::outbound::SqliteOperationStore, application::record_operation, domain::NewOperation,
};
use crate::platform::{
    http::{APICode, APITransport, encode_path_segment},
    secrets::Secret,
};
use crate::shared_kernel::{
    NightingaleError, Result, SystemClock, UuidV7Generator,
    id::{OperationContext, canonical_uuid_v7},
};
use reqwest::multipart::{Form, Part};
use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::collections::HashSet;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Manager};

/// Maximum binary size accepted for one diagnostic report attachment (15 MiB).
pub const MAX_BLOB_BYTES: usize = 15 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PendingBlobRow {
    pub attachment_id: String,
    pub account_id: String,
    pub user_id: String,
    pub device_id: String,
    pub patient_id: String,
    pub report_id: Option<String>,
    pub file_name: String,
    pub content_type: String,
    pub byte_size: i64,
    pub sha256: String,
    pub local_rel_path: String,
    pub depends_on_operation_id: Option<String>,
    pub status: String,
    pub attempts: i64,
    pub last_error_code: Option<String>,
    pub next_attempt_at_millis: Option<i64>,
    pub invalidation_reason: Option<String>,
    pub created_at_millis: i64,
    pub updated_at_millis: i64,
}

#[derive(Debug, Clone)]
pub struct EnqueueBlobInput<'a> {
    pub attachment_id: &'a str,
    pub patient_id: &'a str,
    pub report_id: Option<&'a str>,
    pub file_name: &'a str,
    pub content_type: &'a str,
    pub sha256: &'a str,
    pub depends_on_operation_id: Option<&'a str>,
    pub bytes: &'a [u8],
    pub now_millis: i64,
}

#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct DrainSummary {
    pub uploaded: usize,
    pub deferred: usize,
    pub failed: usize,
    pub invalidations_enqueued: usize,
    pub access_revoked: bool,
    pub auth_invalidated: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CancelBlobOutcome {
    NotFound,
    DeletedLocally,
    MarkedInvalidating,
}

pub fn app_blobs_dir(app: &AppHandle) -> Result<PathBuf> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|err| NightingaleError::internal(format!("directorio local no disponible: {err}")))?;
    Ok(base.join("blobs"))
}

fn validate_rel_path(blobs_root: &Path, rel_path: &str) -> Result<PathBuf> {
    let mut parts = rel_path.split('/');
    let account_seg = parts
        .next()
        .ok_or_else(|| NightingaleError::validation("ruta local de blob inválida"))?;
    let file_seg = parts
        .next()
        .ok_or_else(|| NightingaleError::validation("ruta local de blob inválida"))?;
    if parts.next().is_some() {
        return Err(NightingaleError::validation("ruta local de blob inválida"));
    }
    let account_id = canonical_uuid_v7(account_seg)
        .map_err(|_| NightingaleError::validation("cuenta inválida en ruta de blob"))?
        .to_string();
    let stem = file_seg
        .strip_suffix(".bin")
        .ok_or_else(|| NightingaleError::validation("extensión de blob inválida"))?;
    let attachment_id = canonical_uuid_v7(stem)
        .map_err(|_| NightingaleError::validation("adjunto inválido en ruta de blob"))?
        .to_string();
    Ok(blobs_root
        .join(account_id)
        .join(format!("{attachment_id}.bin")))
}

/// Best-effort secure wipe of a local PHI blob file before removing it from disk.
pub fn secure_delete_file(path: &Path) {
    if !path.exists() {
        return;
    }
    if let Ok(meta) = std::fs::metadata(path) {
        let len = meta.len() as usize;
        if len > 0
            && let Ok(mut file) = std::fs::OpenOptions::new().write(true).open(path)
        {
            let zeros = [0u8; 8192];
            let mut remaining = len;
            while remaining > 0 {
                let chunk = remaining.min(zeros.len());
                if file.write_all(&zeros[..chunk]).is_err() {
                    break;
                }
                remaining -= chunk;
            }
            let _ = file.flush();
            let _ = file.sync_all();
        }
    }
    let _ = std::fs::remove_file(path);
    if let Some(parent) = path.parent() {
        let _ = std::fs::remove_dir(parent);
    }
}

fn write_blob_atomically(dest: &Path, bytes: &[u8]) -> Result<()> {
    let parent = dest
        .parent()
        .ok_or_else(|| NightingaleError::internal("ruta de blob sin directorio padre"))?;
    std::fs::create_dir_all(parent)
        .map_err(|err| NightingaleError::internal(format!("no se pudo crear almacén local: {err}")))?;
    let tmp = dest.with_extension("tmp");
    let write_res = (|| -> std::io::Result<()> {
        let mut f = std::fs::File::create(&tmp)?;
        f.write_all(bytes)?;
        f.flush()?;
        f.sync_all()?;
        Ok(())
    })();
    if let Err(err) = write_res {
        secure_delete_file(&tmp);
        return Err(NightingaleError::internal(format!(
            "no se pudo escribir el adjunto local: {err}"
        )));
    }
    if let Err(err) = std::fs::rename(&tmp, dest) {
        secure_delete_file(&tmp);
        return Err(NightingaleError::internal(format!(
            "no se pudo guardar el adjunto local: {err}"
        )));
    }
    Ok(())
}

pub fn enqueue_blob_upload(
    connection: &mut Connection,
    blobs_root: &Path,
    scope: &OperationContext,
    input: EnqueueBlobInput<'_>,
) -> Result<PendingBlobRow> {
    let account_id = canonical_uuid_v7(scope.account_id.as_str())
        .map_err(|_| NightingaleError::validation("cuenta inválida"))?
        .to_string();
    let attachment_id = canonical_uuid_v7(input.attachment_id)
        .map_err(|_| NightingaleError::validation("identificador de adjunto inválido"))?
        .to_string();
    let patient_id = canonical_uuid_v7(input.patient_id)
        .map_err(|_| NightingaleError::validation("identificador de paciente inválido"))?
        .to_string();
    let report_id = input
        .report_id
        .map(|rid| {
            canonical_uuid_v7(rid)
                .map(|id| id.to_string())
                .map_err(|_| NightingaleError::validation("identificador de informe inválido"))
        })
        .transpose()?;
    if input.bytes.is_empty() || input.bytes.len() > MAX_BLOB_BYTES {
        return Err(NightingaleError::validation(
            "el tamaño del adjunto debe estar entre 1 byte y 15 MB",
        ));
    }
    let computed_sha = format!("{:x}", Sha256::digest(input.bytes));
    if computed_sha != input.sha256 {
        return Err(NightingaleError::validation(
            "la huella SHA-256 no coincide con el contenido del adjunto",
        ));
    }

    let local_rel_path = format!("{account_id}/{attachment_id}.bin");
    let dest = validate_rel_path(blobs_root, &local_rel_path)?;
    write_blob_atomically(&dest, input.bytes)?;

    let row = PendingBlobRow {
        attachment_id,
        account_id,
        user_id: scope.user_id.as_str().to_owned(),
        device_id: scope.device_id.as_str().to_owned(),
        patient_id,
        report_id,
        file_name: input.file_name.to_owned(),
        content_type: input.content_type.to_owned(),
        byte_size: input.bytes.len() as i64,
        sha256: computed_sha,
        local_rel_path,
        depends_on_operation_id: input.depends_on_operation_id.map(str::to_owned),
        status: "pending".to_owned(),
        attempts: 0,
        last_error_code: None,
        next_attempt_at_millis: None,
        invalidation_reason: None,
        created_at_millis: input.now_millis,
        updated_at_millis: input.now_millis,
    };

    let db_result = (|| -> std::result::Result<(), rusqlite::Error> {
        let tx = connection.transaction_with_behavior(TransactionBehavior::Immediate)?;
        tx.execute(
            "INSERT INTO pending_blob_uploads (
                attachment_id, account_id, user_id, device_id, patient_id, report_id,
                file_name, content_type, byte_size, sha256, local_rel_path,
                depends_on_operation_id, status, attempts, last_error_code,
                next_attempt_at_millis, invalidation_reason,
                created_at_millis, updated_at_millis
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19)",
            params![
                row.attachment_id,
                row.account_id,
                row.user_id,
                row.device_id,
                row.patient_id,
                row.report_id,
                row.file_name,
                row.content_type,
                row.byte_size,
                row.sha256,
                row.local_rel_path,
                row.depends_on_operation_id,
                row.status,
                row.attempts,
                row.last_error_code,
                row.next_attempt_at_millis,
                row.invalidation_reason,
                row.created_at_millis,
                row.updated_at_millis,
            ],
        )?;
        tx.commit()?;
        Ok(())
    })();

    if let Err(err) = db_result {
        secure_delete_file(&dest);
        return Err(NightingaleError::internal(err.to_string()));
    }

    Ok(row)
}

fn map_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<PendingBlobRow> {
    Ok(PendingBlobRow {
        attachment_id: row.get(0)?,
        account_id: row.get(1)?,
        user_id: row.get(2)?,
        device_id: row.get(3)?,
        patient_id: row.get(4)?,
        report_id: row.get(5)?,
        file_name: row.get(6)?,
        content_type: row.get(7)?,
        byte_size: row.get(8)?,
        sha256: row.get(9)?,
        local_rel_path: row.get(10)?,
        depends_on_operation_id: row.get(11)?,
        status: row.get(12)?,
        attempts: row.get(13)?,
        last_error_code: row.get(14)?,
        next_attempt_at_millis: row.get(15)?,
        invalidation_reason: row.get(16)?,
        created_at_millis: row.get(17)?,
        updated_at_millis: row.get(18)?,
    })
}

const SELECT_BLOB_COLS: &str = "attachment_id, account_id, user_id, device_id, patient_id, report_id,
                    file_name, content_type, byte_size, sha256, local_rel_path,
                    depends_on_operation_id, status, attempts, last_error_code,
                    next_attempt_at_millis, invalidation_reason,
                    created_at_millis, updated_at_millis";

pub fn get_pending_blob(
    connection: &Connection,
    scope: &OperationContext,
    attachment_id: &str,
) -> Result<Option<PendingBlobRow>> {
    let sql = format!(
        "SELECT {SELECT_BLOB_COLS}
         FROM pending_blob_uploads
         WHERE attachment_id = ?1 AND account_id = ?2 AND user_id = ?3 AND device_id = ?4
           AND status != 'invalidating'"
    );
    connection
        .query_row(
            &sql,
            params![
                attachment_id,
                scope.account_id.as_str(),
                scope.user_id.as_str(),
                scope.device_id.as_str(),
            ],
            map_row,
        )
        .optional()
        .map_err(|err| NightingaleError::internal(err.to_string()))
}

pub fn list_pending_blobs_for_report(
    connection: &Connection,
    scope: &OperationContext,
    patient_id: &str,
    report_id: &str,
) -> Result<Vec<PendingBlobRow>> {
    let sql = format!(
        "SELECT {SELECT_BLOB_COLS}
         FROM pending_blob_uploads
         WHERE account_id = ?1 AND user_id = ?2 AND device_id = ?3
           AND patient_id = ?4 AND report_id = ?5
           AND status != 'invalidating'
         ORDER BY created_at_millis ASC"
    );
    let mut stmt = connection
        .prepare(&sql)
        .map_err(|err| NightingaleError::internal(err.to_string()))?;
    let rows = stmt
        .query_map(
            params![
                scope.account_id.as_str(),
                scope.user_id.as_str(),
                scope.device_id.as_str(),
                patient_id,
                report_id,
            ],
            map_row,
        )
        .map_err(|err| NightingaleError::internal(err.to_string()))?
        .collect::<std::result::Result<Vec<_>, _>>()
        .map_err(|err| NightingaleError::internal(err.to_string()))?;
    Ok(rows)
}

pub(crate) fn list_pending_blobs_for_scope(
    connection: &Connection,
    scope: &OperationContext,
) -> Result<Vec<PendingBlobRow>> {
    let sql = format!(
        "SELECT {SELECT_BLOB_COLS}
         FROM pending_blob_uploads
         WHERE account_id = ?1 AND user_id = ?2 AND device_id = ?3
           AND status = 'pending'
         ORDER BY created_at_millis ASC"
    );
    let mut stmt = connection
        .prepare(&sql)
        .map_err(|err| NightingaleError::internal(err.to_string()))?;
    let rows = stmt
        .query_map(
            params![
                scope.account_id.as_str(),
                scope.user_id.as_str(),
                scope.device_id.as_str(),
            ],
            map_row,
        )
        .map_err(|err| NightingaleError::internal(err.to_string()))?
        .collect::<std::result::Result<Vec<_>, _>>()
        .map_err(|err| NightingaleError::internal(err.to_string()))?;
    Ok(rows)
}

/// Cancels a locally queued attachment when invalidated by the clinician.
/// - If `pending` or `failed`: removes the row and securely wipes the PHI blob.
/// - If `in_flight`: marks `invalidating` so the completing drain cannot resurrect
///   it as `valid` and instead enqueues `InvalidateReportAttachment` automatically.
pub fn cancel_pending_blob_for_invalidation(
    connection: &mut Connection,
    blobs_root: &Path,
    scope: &OperationContext,
    attachment_id: &str,
    reason: Option<&str>,
    now_millis: i64,
) -> Result<CancelBlobOutcome> {
    let tx = connection
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(|err| NightingaleError::internal(err.to_string()))?;
    let existing: Option<(String, String)> = tx
        .query_row(
            "SELECT status, local_rel_path FROM pending_blob_uploads
             WHERE attachment_id = ?1 AND account_id = ?2 AND user_id = ?3 AND device_id = ?4",
            params![
                attachment_id,
                scope.account_id.as_str(),
                scope.user_id.as_str(),
                scope.device_id.as_str(),
            ],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .map_err(|err| NightingaleError::internal(err.to_string()))?;

    let Some((status, rel_path)) = existing else {
        tx.commit()
            .map_err(|err| NightingaleError::internal(err.to_string()))?;
        return Ok(CancelBlobOutcome::NotFound);
    };

    let outcome = match status.as_str() {
        "in_flight" => {
            tx.execute(
                "UPDATE pending_blob_uploads
                 SET status = 'invalidating', invalidation_reason = ?1, updated_at_millis = ?2
                 WHERE attachment_id = ?3 AND account_id = ?4 AND user_id = ?5 AND device_id = ?6",
                params![
                    reason,
                    now_millis,
                    attachment_id,
                    scope.account_id.as_str(),
                    scope.user_id.as_str(),
                    scope.device_id.as_str(),
                ],
            )
            .map_err(|err| NightingaleError::internal(err.to_string()))?;
            CancelBlobOutcome::MarkedInvalidating
        }
        "invalidating" => CancelBlobOutcome::MarkedInvalidating,
        _ => {
            tx.execute(
                "DELETE FROM pending_blob_uploads
                 WHERE attachment_id = ?1 AND account_id = ?2 AND user_id = ?3 AND device_id = ?4",
                params![
                    attachment_id,
                    scope.account_id.as_str(),
                    scope.user_id.as_str(),
                    scope.device_id.as_str(),
                ],
            )
            .map_err(|err| NightingaleError::internal(err.to_string()))?;
            CancelBlobOutcome::DeletedLocally
        }
    };
    tx.commit()
        .map_err(|err| NightingaleError::internal(err.to_string()))?;

    if let Ok(path) = validate_rel_path(blobs_root, &rel_path) {
        secure_delete_file(&path);
    }
    Ok(outcome)
}

/// Cleans all locally queued blobs associated with an invalidated diagnostic report.
/// Pending/failed rows are deleted and securely wiped; in-flight rows are marked
/// `invalidating` so they cannot be resurrected when the HTTP call returns.
pub fn purge_blobs_for_report(
    connection: &mut Connection,
    blobs_root: &Path,
    scope: &OperationContext,
    report_id: &str,
    reason: Option<&str>,
    now_millis: i64,
) -> Result<usize> {
    let tx = connection
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(|err| NightingaleError::internal(err.to_string()))?;
    let rows: Vec<(String, String, String)> = {
        let mut stmt = tx
            .prepare(
                "SELECT attachment_id, status, local_rel_path FROM pending_blob_uploads
                 WHERE account_id = ?1 AND user_id = ?2 AND device_id = ?3 AND report_id = ?4",
            )
            .map_err(|err| NightingaleError::internal(err.to_string()))?;
        stmt.query_map(
            params![
                scope.account_id.as_str(),
                scope.user_id.as_str(),
                scope.device_id.as_str(),
                report_id,
            ],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .map_err(|err| NightingaleError::internal(err.to_string()))?
        .collect::<std::result::Result<Vec<_>, _>>()
        .map_err(|err| NightingaleError::internal(err.to_string()))?
    };

    for (attachment_id, status, _) in &rows {
        if status == "in_flight" {
            tx.execute(
                "UPDATE pending_blob_uploads
                 SET status = 'invalidating', invalidation_reason = ?1, updated_at_millis = ?2
                 WHERE attachment_id = ?3 AND account_id = ?4 AND user_id = ?5 AND device_id = ?6",
                params![
                    reason,
                    now_millis,
                    attachment_id,
                    scope.account_id.as_str(),
                    scope.user_id.as_str(),
                    scope.device_id.as_str(),
                ],
            )
            .map_err(|err| NightingaleError::internal(err.to_string()))?;
        } else if status != "invalidating" {
            tx.execute(
                "DELETE FROM pending_blob_uploads
                 WHERE attachment_id = ?1 AND account_id = ?2 AND user_id = ?3 AND device_id = ?4",
                params![
                    attachment_id,
                    scope.account_id.as_str(),
                    scope.user_id.as_str(),
                    scope.device_id.as_str(),
                ],
            )
            .map_err(|err| NightingaleError::internal(err.to_string()))?;
        }
    }
    tx.commit()
        .map_err(|err| NightingaleError::internal(err.to_string()))?;

    for (_, _, rel_path) in &rows {
        if let Ok(path) = validate_rel_path(blobs_root, rel_path) {
            secure_delete_file(&path);
        }
    }
    Ok(rows.len())
}

pub fn purge_blobs_for_account_user(
    connection: &mut Connection,
    blobs_root: &Path,
    account_id: &str,
    user_id: &str,
) -> Result<usize> {
    let tx = connection
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(|err| NightingaleError::internal(err.to_string()))?;
    let rel_paths: Vec<String> = {
        let mut stmt = tx
            .prepare(
                "SELECT local_rel_path FROM pending_blob_uploads
                 WHERE account_id = ?1 AND user_id = ?2",
            )
            .map_err(|err| NightingaleError::internal(err.to_string()))?;
        stmt.query_map(params![account_id, user_id], |r| r.get(0))
            .map_err(|err| NightingaleError::internal(err.to_string()))?
            .collect::<std::result::Result<Vec<_>, _>>()
            .map_err(|err| NightingaleError::internal(err.to_string()))?
    };
    tx.execute(
        "DELETE FROM pending_blob_uploads WHERE account_id = ?1 AND user_id = ?2",
        params![account_id, user_id],
    )
    .map_err(|err| NightingaleError::internal(err.to_string()))?;
    let remaining_for_account: i64 = tx
        .query_row(
            "SELECT count(*) FROM pending_blob_uploads WHERE account_id = ?1",
            params![account_id],
            |r| r.get(0),
        )
        .unwrap_or(1);
    tx.commit()
        .map_err(|err| NightingaleError::internal(err.to_string()))?;

    for rel in &rel_paths {
        if let Ok(path) = validate_rel_path(blobs_root, rel) {
            secure_delete_file(&path);
        }
    }
    if remaining_for_account == 0
        && let Ok(canon_account) = canonical_uuid_v7(account_id)
    {
        let account_dir = blobs_root.join(canon_account.to_string());
        purge_directory_tree(&account_dir);
        let _ = std::fs::remove_dir(&account_dir);
    }
    Ok(rel_paths.len())
}

/// Startup hygiene: recovers crashed `in_flight` rows to `pending`, drops stale
/// `invalidating` rows, and securely deletes any `.tmp`/`.bin` files under
/// `blobs_root` not referenced by `pending_blob_uploads`.
pub fn sweep_orphaned_blobs(connection: &mut Connection, blobs_root: &Path) -> Result<usize> {
    let tx = connection
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(|err| NightingaleError::internal(err.to_string()))?;
    tx.execute(
        "UPDATE pending_blob_uploads SET status = 'pending' WHERE status = 'in_flight'",
        [],
    )
    .map_err(|err| NightingaleError::internal(err.to_string()))?;
    tx.execute(
        "DELETE FROM pending_blob_uploads WHERE status = 'invalidating'",
        [],
    )
    .map_err(|err| NightingaleError::internal(err.to_string()))?;
    tx.commit()
        .map_err(|err| NightingaleError::internal(err.to_string()))?;

    let referenced: HashSet<PathBuf> = {
        let mut stmt = connection
            .prepare("SELECT local_rel_path FROM pending_blob_uploads")
            .map_err(|err| NightingaleError::internal(err.to_string()))?;
        stmt.query_map([], |r| r.get::<_, String>(0))
            .map_err(|err| NightingaleError::internal(err.to_string()))?
            .filter_map(|res| res.ok())
            .filter_map(|rel| validate_rel_path(blobs_root, &rel).ok())
            .collect()
    };

    let mut removed = 0usize;
    sweep_dir_orphans(blobs_root, &referenced, &mut removed);
    Ok(removed)
}

fn sweep_dir_orphans(dir: &Path, referenced: &HashSet<PathBuf>, removed: &mut usize) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            sweep_dir_orphans(&path, referenced, removed);
            let _ = std::fs::remove_dir(&path);
        } else if !referenced.contains(&path) {
            secure_delete_file(&path);
            *removed += 1;
        }
    }
}

pub fn delete_blob_for_attachment(
    connection: &mut Connection,
    blobs_root: &Path,
    scope: &OperationContext,
    attachment_id: &str,
) -> Result<bool> {
    let existing = get_pending_blob(connection, scope, attachment_id)?;
    let Some(row) = existing else {
        // Also best-effort clean if an orphaned file matches this account/attachment.
        let fallback_rel = format!("{}/{}.bin", scope.account_id.as_str(), attachment_id);
        if let Ok(path) = validate_rel_path(blobs_root, &fallback_rel) {
            secure_delete_file(&path);
        }
        return Ok(false);
    };

    let tx = connection
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(|err| NightingaleError::internal(err.to_string()))?;
    tx.execute(
        "DELETE FROM pending_blob_uploads
         WHERE attachment_id = ?1 AND account_id = ?2 AND user_id = ?3 AND device_id = ?4",
        params![
            attachment_id,
            scope.account_id.as_str(),
            scope.user_id.as_str(),
            scope.device_id.as_str(),
        ],
    )
    .map_err(|err| NightingaleError::internal(err.to_string()))?;
    tx.commit()
        .map_err(|err| NightingaleError::internal(err.to_string()))?;

    if let Ok(path) = validate_rel_path(blobs_root, &row.local_rel_path) {
        secure_delete_file(&path);
    }
    Ok(true)
}

pub fn purge_blobs_for_scope(
    connection: &mut Connection,
    blobs_root: &Path,
    account_id: &str,
    user_id: &str,
    device_id: &str,
) -> Result<usize> {
    let tx = connection
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(|err| NightingaleError::internal(err.to_string()))?;
    let rel_paths: Vec<String> = {
        let mut stmt = tx
            .prepare(
                "SELECT local_rel_path FROM pending_blob_uploads
                 WHERE account_id = ?1 AND user_id = ?2 AND device_id = ?3",
            )
            .map_err(|err| NightingaleError::internal(err.to_string()))?;
        stmt.query_map(params![account_id, user_id, device_id], |r| r.get(0))
            .map_err(|err| NightingaleError::internal(err.to_string()))?
            .collect::<std::result::Result<Vec<_>, _>>()
            .map_err(|err| NightingaleError::internal(err.to_string()))?
    };
    tx.execute(
        "DELETE FROM pending_blob_uploads
         WHERE account_id = ?1 AND user_id = ?2 AND device_id = ?3",
        params![account_id, user_id, device_id],
    )
    .map_err(|err| NightingaleError::internal(err.to_string()))?;
    let remaining_for_account: i64 = tx
        .query_row(
            "SELECT count(*) FROM pending_blob_uploads WHERE account_id = ?1",
            params![account_id],
            |r| r.get(0),
        )
        .unwrap_or(1);
    tx.commit()
        .map_err(|err| NightingaleError::internal(err.to_string()))?;

    for rel in &rel_paths {
        if let Ok(path) = validate_rel_path(blobs_root, rel) {
            secure_delete_file(&path);
        }
    }
    if remaining_for_account == 0
        && let Ok(canon_account) = canonical_uuid_v7(account_id)
    {
        let account_dir = blobs_root.join(canon_account.to_string());
        purge_directory_tree(&account_dir);
        let _ = std::fs::remove_dir(&account_dir);
    }
    Ok(rel_paths.len())
}

pub fn purge_blobs_for_user(
    connection: &mut Connection,
    blobs_root: &Path,
    user_id: &str,
) -> Result<usize> {
    let tx = connection
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(|err| NightingaleError::internal(err.to_string()))?;
    let rows: Vec<(String, String)> = {
        let mut stmt = tx
            .prepare(
                "SELECT account_id, local_rel_path FROM pending_blob_uploads WHERE user_id = ?1",
            )
            .map_err(|err| NightingaleError::internal(err.to_string()))?;
        stmt.query_map(params![user_id], |r| Ok((r.get(0)?, r.get(1)?)))
            .map_err(|err| NightingaleError::internal(err.to_string()))?
            .collect::<std::result::Result<Vec<_>, _>>()
            .map_err(|err| NightingaleError::internal(err.to_string()))?
    };
    tx.execute(
        "DELETE FROM pending_blob_uploads WHERE user_id = ?1",
        params![user_id],
    )
    .map_err(|err| NightingaleError::internal(err.to_string()))?;

    let mut emptied_accounts: Vec<String> = Vec::new();
    let mut seen_accounts: HashSet<String> = HashSet::new();
    for (account_id, _) in &rows {
        if seen_accounts.insert(account_id.clone()) {
            let remaining_for_account: i64 = tx
                .query_row(
                    "SELECT count(*) FROM pending_blob_uploads WHERE account_id = ?1",
                    params![account_id],
                    |r| r.get(0),
                )
                .unwrap_or(1);
            if remaining_for_account == 0 {
                emptied_accounts.push(account_id.clone());
            }
        }
    }
    let remaining: i64 = tx
        .query_row("SELECT count(*) FROM pending_blob_uploads", [], |r| r.get(0))
        .unwrap_or(1);
    tx.commit()
        .map_err(|err| NightingaleError::internal(err.to_string()))?;

    for (_, rel) in &rows {
        if let Ok(path) = validate_rel_path(blobs_root, rel) {
            secure_delete_file(&path);
        }
    }
    for account_id in &emptied_accounts {
        if let Ok(canon_account) = canonical_uuid_v7(account_id) {
            let account_dir = blobs_root.join(canon_account.to_string());
            purge_directory_tree(&account_dir);
            let _ = std::fs::remove_dir(&account_dir);
        }
    }

    // If no other user still has pending blobs, sweep any residual files under blobs_root.
    if remaining == 0 {
        purge_directory_tree(blobs_root);
    }

    Ok(rows.len())
}

pub fn purge_directory_tree(root: &Path) {
    let Ok(entries) = std::fs::read_dir(root) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            purge_directory_tree(&path);
            let _ = std::fs::remove_dir(&path);
        } else {
            secure_delete_file(&path);
        }
    }
}

fn now_millis_system() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn map_api_code(code: APICode) -> String {
    serde_json::to_value(code)
        .ok()
        .and_then(|v| v.as_str().map(str::to_owned))
        .unwrap_or_else(|| "TEMPORARY_FAILURE".to_owned())
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum DependencyState {
    Ready,
    Waiting,
    Failed,
}

pub(crate) fn check_blob_dependency(
    connection: &Connection,
    scope: &OperationContext,
    row: &PendingBlobRow,
) -> Result<DependencyState> {
    if let Some(op_id) = &row.depends_on_operation_id {
        let op_info: Option<(String, i64)> = connection
            .query_row(
                "SELECT status, permission_epoch FROM sync_outbox
                 WHERE operation_id = ?1 AND account_id = ?2 AND user_id = ?3 AND device_id = ?4",
                params![
                    op_id,
                    scope.account_id.as_str(),
                    scope.user_id.as_str(),
                    scope.device_id.as_str(),
                ],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(|err| NightingaleError::internal(err.to_string()))?;

        if let Some((status, epoch)) = op_info {
            match status.as_str() {
                "accepted" => {}
                "rejected" | "conflict" | "dependency_failed" | "review_required" => {
                    return Ok(DependencyState::Failed);
                }
                _ if epoch != scope.permission_epoch => {
                    return Ok(DependencyState::Failed);
                }
                _ => return Ok(DependencyState::Waiting),
            }
        }
    }

    if let Some(report_id) = &row.report_id {
        let record_status: Option<Option<String>> = connection
            .query_row(
                "SELECT json_extract(state, '$.recordStatus')
                 FROM clinical_diagnostic_report_view
                 WHERE account_id = ?1 AND user_id = ?2 AND device_id = ?3 AND entity_id = ?4",
                params![
                    scope.account_id.as_str(),
                    scope.user_id.as_str(),
                    scope.device_id.as_str(),
                    report_id,
                ],
                |r| r.get(0),
            )
            .optional()
            .map_err(|err| NightingaleError::internal(err.to_string()))?;
        match record_status {
            None => return Ok(DependencyState::Waiting),
            Some(Some(status)) if status == "entered-in-error" => {
                return Ok(DependencyState::Failed);
            }
            Some(_) => {}
        }
    } else if row.depends_on_operation_id.is_some() {
        let patient_exists: bool = connection
            .query_row(
                "SELECT EXISTS(
                    SELECT 1 FROM patient_profile_view
                    WHERE account_id = ?1 AND user_id = ?2 AND device_id = ?3 AND patient_id = ?4
                )",
                params![
                    scope.account_id.as_str(),
                    scope.user_id.as_str(),
                    scope.device_id.as_str(),
                    row.patient_id,
                ],
                |r| r.get(0),
            )
            .map_err(|err| NightingaleError::internal(err.to_string()))?;
        if !patient_exists {
            return Ok(DependencyState::Waiting);
        }
    }

    Ok(DependencyState::Ready)
}

/// Drains `pending_blob_uploads` for the active scope immediately (manual/direct mode),
/// strictly AFTER `CreateDiagnosticReport` (or `RegisterPatient`) has been confirmed accepted.
pub async fn drain_pending_blob_uploads(
    database: &Mutex<Connection>,
    blobs_root: &Path,
    http: &APITransport,
    token: &Secret,
    scope: &OperationContext,
) -> Result<DrainSummary> {
    drain_pending_blob_uploads_scheduled(database, blobs_root, http, token, scope, true).await
}

/// Drains `pending_blob_uploads` respecting `next_attempt_at_millis` backoff when
/// `force_due` is `false` (background cycles) and retrying immediately when `true`.
pub async fn drain_pending_blob_uploads_scheduled(
    database: &Mutex<Connection>,
    blobs_root: &Path,
    http: &APITransport,
    token: &Secret,
    scope: &OperationContext,
    force_due: bool,
) -> Result<DrainSummary> {
    let now_millis = now_millis_system();
    let pending_rows: Vec<PendingBlobRow> = {
        let conn = database
            .lock()
            .map_err(|_| NightingaleError::internal("base local no disponible"))?;
        list_pending_blobs_for_scope(&conn, scope)?
    };

    let mut summary = DrainSummary::default();

    for row in pending_rows {
        let dep_state = {
            let conn = database
                .lock()
                .map_err(|_| NightingaleError::internal("base local no disponible"))?;
            check_blob_dependency(&conn, scope, &row)?
        };
        match dep_state {
            DependencyState::Waiting => {
                summary.deferred += 1;
                continue;
            }
            DependencyState::Failed => {
                if let Ok(blob_path) = validate_rel_path(blobs_root, &row.local_rel_path) {
                    secure_delete_file(&blob_path);
                }
                let mut conn = database
                    .lock()
                    .map_err(|_| NightingaleError::internal("base local no disponible"))?;
                let tx = conn
                    .transaction_with_behavior(TransactionBehavior::Immediate)
                    .map_err(|err| NightingaleError::internal(err.to_string()))?;
                tx.execute(
                    "UPDATE pending_blob_uploads
                     SET status = 'failed', last_error_code = 'DEPENDENCY_FAILED',
                         next_attempt_at_millis = NULL, updated_at_millis = ?1
                     WHERE attachment_id = ?2 AND account_id = ?3 AND user_id = ?4 AND device_id = ?5
                       AND status = 'pending'",
                    params![
                        now_millis_system(),
                        row.attachment_id,
                        scope.account_id.as_str(),
                        scope.user_id.as_str(),
                        scope.device_id.as_str(),
                    ],
                )
                .map_err(|err| NightingaleError::internal(err.to_string()))?;
                tx.commit()
                    .map_err(|err| NightingaleError::internal(err.to_string()))?;
                summary.failed += 1;
                continue;
            }
            DependencyState::Ready => {}
        }

        if !force_due && row.next_attempt_at_millis.is_some_and(|ts| ts > now_millis) {
            summary.deferred += 1;
            continue;
        }

        // Atomically claim the row as `in_flight` so concurrent invalidations can mark it
        // `invalidating` and prevent resurrecting the attachment upon HTTP completion.
        let claimed = {
            let mut conn = database
                .lock()
                .map_err(|_| NightingaleError::internal("base local no disponible"))?;
            let tx = conn
                .transaction_with_behavior(TransactionBehavior::Immediate)
                .map_err(|err| NightingaleError::internal(err.to_string()))?;
            let changed = tx
                .execute(
                    "UPDATE pending_blob_uploads
                     SET status = 'in_flight', updated_at_millis = ?1
                     WHERE attachment_id = ?2 AND account_id = ?3 AND user_id = ?4 AND device_id = ?5
                       AND status = 'pending'",
                    params![
                        now_millis_system(),
                        row.attachment_id,
                        scope.account_id.as_str(),
                        scope.user_id.as_str(),
                        scope.device_id.as_str(),
                    ],
                )
                .map_err(|err| NightingaleError::internal(err.to_string()))?;
            tx.commit()
                .map_err(|err| NightingaleError::internal(err.to_string()))?;
            changed == 1
        };
        if !claimed {
            continue;
        }

        let fail_claimed_row = |database: &Mutex<Connection>, code: &str| -> Result<()> {
            let mut conn = database
                .lock()
                .map_err(|_| NightingaleError::internal("base local no disponible"))?;
            let tx = conn
                .transaction_with_behavior(TransactionBehavior::Immediate)
                .map_err(|err| NightingaleError::internal(err.to_string()))?;
            let updated = tx
                .execute(
                    "UPDATE pending_blob_uploads
                     SET status = 'failed', last_error_code = ?1,
                         next_attempt_at_millis = NULL, updated_at_millis = ?2
                     WHERE attachment_id = ?3 AND account_id = ?4 AND user_id = ?5 AND device_id = ?6
                       AND status = 'in_flight'",
                    params![
                        code,
                        now_millis_system(),
                        row.attachment_id,
                        scope.account_id.as_str(),
                        scope.user_id.as_str(),
                        scope.device_id.as_str(),
                    ],
                )
                .map_err(|err| NightingaleError::internal(err.to_string()))?;
            if updated == 0 {
                let _ = tx.execute(
                    "DELETE FROM pending_blob_uploads
                     WHERE attachment_id = ?1 AND account_id = ?2 AND user_id = ?3 AND device_id = ?4
                       AND status = 'invalidating'",
                    params![
                        row.attachment_id,
                        scope.account_id.as_str(),
                        scope.user_id.as_str(),
                        scope.device_id.as_str(),
                    ],
                );
            }
            tx.commit()
                .map_err(|err| NightingaleError::internal(err.to_string()))?;
            Ok(())
        };

        let blob_path = match validate_rel_path(blobs_root, &row.local_rel_path) {
            Ok(p) => p,
            Err(_) => {
                let _ = fail_claimed_row(database, "VALIDATION_ERROR");
                summary.failed += 1;
                continue;
            }
        };
        let bytes = match std::fs::read(&blob_path) {
            Ok(b) => b,
            Err(_) => {
                let _ = fail_claimed_row(database, "BLOB_MISSING");
                summary.failed += 1;
                continue;
            }
        };

        let digest = format!("{:x}", Sha256::digest(&bytes));
        if digest != row.sha256 || bytes.len() as i64 != row.byte_size {
            secure_delete_file(&blob_path);
            let _ = fail_claimed_row(database, "INTEGRITY_MISMATCH");
            summary.failed += 1;
            continue;
        }

        let file_part = {
            let base_part = Part::bytes(bytes).file_name(row.file_name.clone());
            match base_part.mime_str(&row.content_type) {
                Ok(p) => p,
                Err(_) => {
                    secure_delete_file(&blob_path);
                    let _ = fail_claimed_row(database, "VALIDATION_ERROR");
                    summary.failed += 1;
                    continue;
                }
            }
        };

        let mut form = Form::new()
            .text("attachmentId", row.attachment_id.clone())
            .text("sha256", row.sha256.clone())
            .text("fileName", row.file_name.clone())
            .text("contentType", row.content_type.clone())
            .part("file", file_part);
        if let Some(report_id) = &row.report_id {
            form = form.text("reportId", report_id.clone());
        }

        let Ok(acc_seg) = encode_path_segment(scope.account_id.as_str()) else {
            let _ = fail_claimed_row(database, "VALIDATION_ERROR");
            summary.failed += 1;
            continue;
        };
        let Ok(pat_seg) = encode_path_segment(&row.patient_id) else {
            let _ = fail_claimed_row(database, "VALIDATION_ERROR");
            summary.failed += 1;
            continue;
        };
        let path = format!("v1/accounts/{acc_seg}/patients/{pat_seg}/report-attachments");

        match http.post_multipart::<Value>(&path, token, form).await {
            Ok(response) => {
                let state = response.value;
                let version = state
                    .get("version")
                    .and_then(Value::as_i64)
                    .filter(|v| *v > 0)
                    .unwrap_or(1);
                let base_state_value = if state.is_object() {
                    state
                } else {
                    json!({
                        "attachmentId": row.attachment_id,
                        "patientId": row.patient_id,
                        "reportId": row.report_id,
                        "fileName": row.file_name,
                        "contentType": row.content_type,
                        "byteSize": row.byte_size,
                        "sha256": row.sha256,
                        "recordStatus": "valid",
                        "version": version,
                    })
                };
                let state_json = serde_json::to_string(&base_state_value)
                    .map_err(|err| NightingaleError::internal(err.to_string()))?;

                let mut conn = database
                    .lock()
                    .map_err(|_| NightingaleError::internal("base local no disponible"))?;
                let tx = conn
                    .transaction_with_behavior(TransactionBehavior::Immediate)
                    .map_err(|err| NightingaleError::internal(err.to_string()))?;
                let current_state: Option<(String, Option<String>)> = tx
                    .query_row(
                        "SELECT status, invalidation_reason FROM pending_blob_uploads
                         WHERE attachment_id = ?1 AND account_id = ?2 AND user_id = ?3 AND device_id = ?4",
                        params![
                            row.attachment_id,
                            scope.account_id.as_str(),
                            scope.user_id.as_str(),
                            scope.device_id.as_str(),
                        ],
                        |r| Ok((r.get(0)?, r.get(1)?)),
                    )
                    .optional()
                    .map_err(|err| NightingaleError::internal(err.to_string()))?;

                let Some((current_status, inv_reason)) = current_state else {
                    // Row was purged (e.g. logout or access revocation) while HTTP was in flight.
                    tx.commit()
                        .map_err(|err| NightingaleError::internal(err.to_string()))?;
                    secure_delete_file(&blob_path);
                    continue;
                };

                tx.execute(
                    "INSERT INTO clinical_report_attachment_view (
                        account_id, user_id, device_id, entity_id, patient_id, report_id, state, version
                     ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
                     ON CONFLICT (account_id, user_id, device_id, entity_id)
                     DO UPDATE SET state = excluded.state, version = excluded.version, report_id = excluded.report_id",
                    params![
                        scope.account_id.as_str(),
                        scope.user_id.as_str(),
                        scope.device_id.as_str(),
                        row.attachment_id,
                        row.patient_id,
                        row.report_id,
                        state_json,
                        version,
                    ],
                )
                .map_err(|err| NightingaleError::internal(err.to_string()))?;
                tx.execute(
                    "DELETE FROM pending_blob_uploads
                     WHERE attachment_id = ?1 AND account_id = ?2 AND user_id = ?3 AND device_id = ?4",
                    params![
                        row.attachment_id,
                        scope.account_id.as_str(),
                        scope.user_id.as_str(),
                        scope.device_id.as_str(),
                    ],
                )
                .map_err(|err| NightingaleError::internal(err.to_string()))?;

                if current_status == "invalidating" {
                    // Clinician invalidated this attachment while multipart upload was in flight.
                    // Enqueue InvalidateReportAttachment immediately with the server version so
                    // it is never resurrected as valid locally or remotely.
                    let payload = json!({ "correctionReason": inv_reason });
                    let mut draft = base_state_value;
                    draft["recordStatus"] = json!("entered-in-error");
                    draft["correctionReason"] = json!(inv_reason);
                    draft["version"] = json!(version + 1);
                    let operation_id = record_operation(
                        &tx,
                        &SqliteOperationStore,
                        &UuidV7Generator,
                        &SystemClock,
                        NewOperation {
                            context: scope.clone(),
                            depends_on: vec![],
                            action: "InvalidateReportAttachment".into(),
                            entity_type: "report_attachment".into(),
                            entity_key: Value::String(row.attachment_id.clone()),
                            expected_version: version,
                            payload: payload.clone(),
                            occurred_at_local: None,
                        },
                    )?;
                    tx.execute(
                        "INSERT INTO clinical_local (
                            account_id, user_id, device_id, operation_id, entity_type, entity_id,
                            patient_id, action, expected_version, base_operation_id, depends_on,
                            payload, draft, created_at
                         ) VALUES (?1, ?2, ?3, ?4, 'report_attachment', ?5, ?6, 'InvalidateReportAttachment', ?7, NULL, '[]', ?8, ?9, ?10)",
                        params![
                            scope.account_id.as_str(),
                            scope.user_id.as_str(),
                            scope.device_id.as_str(),
                            operation_id.to_string(),
                            row.attachment_id,
                            row.patient_id,
                            version,
                            serde_json::to_string(&payload).map_err(|err| NightingaleError::internal(err.to_string()))?,
                            serde_json::to_string(&draft).map_err(|err| NightingaleError::internal(err.to_string()))?,
                            now_millis_system(),
                        ],
                    )
                    .map_err(|err| NightingaleError::internal(err.to_string()))?;
                }

                tx.commit()
                    .map_err(|err| NightingaleError::internal(err.to_string()))?;

                secure_delete_file(&blob_path);
                if current_status == "invalidating" {
                    summary.invalidations_enqueued += 1;
                } else {
                    summary.uploaded += 1;
                }
            }
            Err(err) => {
                let code_str = map_api_code(err.code);
                if err.status == Some(401)
                    || (err.status != Some(403) && err.code == APICode::AuthenticationRequired)
                {
                    let mut conn = database
                        .lock()
                        .map_err(|_| NightingaleError::internal("base local no disponible"))?;
                    let _ = purge_blobs_for_user(&mut conn, blobs_root, scope.user_id.as_str());
                    summary.access_revoked = true;
                    summary.auth_invalidated = true;
                    break;
                }
                if err.code == APICode::SubscriptionSuspended {
                    let delay_ms = err.retry_after_seconds.unwrap_or(120).clamp(30, 600) as i64 * 1000;
                    let mut conn = database
                        .lock()
                        .map_err(|_| NightingaleError::internal("base local no disponible"))?;
                    let tx = conn
                        .transaction_with_behavior(TransactionBehavior::Immediate)
                        .map_err(|e| NightingaleError::internal(e.to_string()))?;
                    let updated = tx
                        .execute(
                            "UPDATE pending_blob_uploads
                             SET status = 'pending', attempts = attempts + 1, last_error_code = ?1,
                                 next_attempt_at_millis = ?2, updated_at_millis = ?3
                             WHERE attachment_id = ?4 AND account_id = ?5 AND user_id = ?6 AND device_id = ?7
                               AND status = 'in_flight'",
                            params![
                                code_str,
                                now_millis_system() + delay_ms,
                                now_millis_system(),
                                row.attachment_id,
                                scope.account_id.as_str(),
                                scope.user_id.as_str(),
                                scope.device_id.as_str(),
                            ],
                        )
                        .map_err(|e| NightingaleError::internal(e.to_string()))?;
                    if updated == 0 {
                        let _ = tx.execute(
                            "DELETE FROM pending_blob_uploads
                             WHERE attachment_id = ?1 AND account_id = ?2 AND user_id = ?3 AND device_id = ?4
                               AND status = 'invalidating'",
                            params![
                                row.attachment_id,
                                scope.account_id.as_str(),
                                scope.user_id.as_str(),
                                scope.device_id.as_str(),
                            ],
                        );
                        secure_delete_file(&blob_path);
                    }
                    tx.commit()
                        .map_err(|e| NightingaleError::internal(e.to_string()))?;
                    summary.deferred += 1;
                    continue;
                }
                if err.status == Some(403) || err.code == APICode::PermissionDenied {
                    let mut conn = database
                        .lock()
                        .map_err(|_| NightingaleError::internal("base local no disponible"))?;
                    let _ = purge_blobs_for_scope(
                        &mut conn,
                        blobs_root,
                        scope.account_id.as_str(),
                        scope.user_id.as_str(),
                        scope.device_id.as_str(),
                    );
                    summary.access_revoked = true;
                    break;
                }

                let permanent = matches!(err.status, Some(400 | 409 | 413 | 415 | 422))
                    || matches!(
                        err.code,
                        APICode::PayloadTooLarge
                            | APICode::RequestTooLarge
                            | APICode::ValidationError
                            | APICode::IdempotencyConflict
                            | APICode::InvalidAttachmentContent
                            | APICode::Sha256Mismatch
                            | APICode::UnsupportedMediaType
                    )
                    || (err.code == APICode::NotFound && row.attempts >= 2);

                let now_err = now_millis_system();
                let next_attempt = if permanent {
                    None
                } else {
                    let delay_ms = err
                        .retry_after_seconds
                        .map(|s| s.saturating_mul(1000) as i64)
                        .unwrap_or_else(|| {
                            let shift = (row.attempts.max(0) as u32).min(8);
                            (2_000i64 << shift).min(300_000)
                        });
                    Some(now_err + delay_ms)
                };
                let next_status = if permanent { "failed" } else { "pending" };
                if permanent {
                    secure_delete_file(&blob_path);
                }
                let mut conn = database
                    .lock()
                    .map_err(|_| NightingaleError::internal("base local no disponible"))?;
                let tx = conn
                    .transaction_with_behavior(TransactionBehavior::Immediate)
                    .map_err(|e| NightingaleError::internal(e.to_string()))?;
                let updated = tx
                    .execute(
                        "UPDATE pending_blob_uploads
                         SET status = ?1, attempts = attempts + 1, last_error_code = ?2,
                             next_attempt_at_millis = ?3, updated_at_millis = ?4
                         WHERE attachment_id = ?5 AND account_id = ?6 AND user_id = ?7 AND device_id = ?8
                           AND status = 'in_flight'",
                        params![
                            next_status,
                            code_str,
                            next_attempt,
                            now_err,
                            row.attachment_id,
                            scope.account_id.as_str(),
                            scope.user_id.as_str(),
                            scope.device_id.as_str(),
                        ],
                    )
                    .map_err(|e| NightingaleError::internal(e.to_string()))?;
                if updated == 0 {
                    // Invalidated while HTTP failed: clean up row and ensure file is wiped.
                    let _ = tx.execute(
                        "DELETE FROM pending_blob_uploads
                         WHERE attachment_id = ?1 AND account_id = ?2 AND user_id = ?3 AND device_id = ?4
                           AND status = 'invalidating'",
                        params![
                            row.attachment_id,
                            scope.account_id.as_str(),
                            scope.user_id.as_str(),
                            scope.device_id.as_str(),
                        ],
                    );
                    secure_delete_file(&blob_path);
                }
                tx.commit()
                    .map_err(|e| NightingaleError::internal(e.to_string()))?;

                if updated > 0 {
                    if permanent {
                        summary.failed += 1;
                    } else {
                        summary.deferred += 1;
                    }
                }
            }
        }
    }

    Ok(summary)
}
