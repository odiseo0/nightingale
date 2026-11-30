//! Desktop composition of one online vademecum read: the session gate guards
//! context setup and re-verifies after the HTTP calls, the effective access
//! response is persisted through the existing access store, and a 401/403
//! applies the cached-access denial. No catalog response is stored anywhere.
use super::super::application::{QueryOutcome, Result};
use super::super::domain::VademecumError;
use crate::components::identity::domain::AccountAccess;
use crate::components::identity::repository::{AccessStore, SqliteAccessStore};
use crate::components::scheduling::adapters::desktop::SessionGate;
use rusqlite::Connection;
use std::sync::Mutex;

fn locked() -> VademecumError {
    VademecumError::internal("base local no disponible")
}

pub async fn execute<T>(
    database: &Mutex<Connection>,
    access: &AccountAccess,
    work: impl std::future::Future<Output = Result<QueryOutcome<T>>>,
) -> Result<T> {
    let gate = {
        let connection = database.lock().map_err(|_| locked())?;
        SessionGate::lock(&connection, access)
            .map_err(|error| VademecumError::new("PERMISSION_DENIED", error.message))?
    };

    // The SQLite mutex is never held across the HTTP calls.
    let result = work.await;

    let mut connection = database.lock().map_err(|_| locked())?;
    gate.verify(&connection)
        .map_err(|error| VademecumError::new("PERMISSION_DENIED", error.message))?;

    match result {
        Ok(outcome) => {
            let tx = connection.transaction().map_err(|_| locked())?;
            SqliteAccessStore
                .save_access(&tx, &outcome.access)
                .map_err(|_| locked())?;
            tx.commit().map_err(|_| locked())?;

            Ok(outcome.value)
        }
        Err(error) => {
            apply_denial(&mut connection, access, &error)?;

            Err(error)
        }
    }
}

// Mirrors the identity activation policy: 401 denies the credential for every
// account, 403 denies only the selected account. Local intentions never die.
fn apply_denial(
    connection: &mut Connection,
    access: &AccountAccess,
    error: &VademecumError,
) -> Result<()> {
    let scope = match error.code.as_str() {
        "AUTHENTICATION_REQUIRED" => None,
        "PERMISSION_DENIED" => Some(&access.context.account_id),
        _ => return Ok(()),
    };
    let tx = connection.transaction().map_err(|_| locked())?;
    SqliteAccessStore
        .deny_cached_access(
            &tx,
            &access.context.user_id,
            &access.context.device_id,
            scope,
        )
        .map_err(|_| locked())?;
    tx.commit().map_err(|_| locked())
}
