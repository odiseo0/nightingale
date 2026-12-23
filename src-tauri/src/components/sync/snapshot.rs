use super::{
    adapters::{api::SyncAPI, control::SqliteSyncControlStore},
    application::{CursorStore, RemoteProjectionStore},
    dispatch::{DispatchFailure, OutboxDispatcher},
    domain::StoredCursor,
    download::{ChangeDownloader, ensure_access},
    remote::{ChangeKind, EntityType, RemoteChange, RemoteProjector, SyncChange, storage_error},
};
use crate::{
    components::devices::activation::DeviceCredential,
    platform::http::{APICode, APIFailure, APITransport},
    shared_kernel::{
        Clock, NightingaleError,
        id::{AccountId, OperationContext, OperationId},
    },
};
use rusqlite::{Connection, OptionalExtension, Transaction, TransactionBehavior, params};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::sync::Mutex;

const PAGE_SIZE: i64 = 100;
// This value never goes to HTTP. Save it with the cursor commit so a restart
// after installation retries DELETE without installing the same view again.
pub(crate) const INSTALLED: i64 = i64::MAX;
// Installed via SnapshotMode::Resume with `after_snapshot` deferred until delta
// catch-up finishes. Kept in `sync_snapshot_recovery` so offline errors during
// catch-up never drop the pending hook.
pub(crate) const INSTALLED_PENDING_AFTER_SNAPSHOT: i64 = i64::MAX - 1;

#[derive(Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncWindow {
    pub starts_at: String,
    pub ends_at: String,
    pub appointments_from: String,
    pub appointments_until: String,
    pub time_zone: String,
}

fn contract_version() -> i64 {
    1
}

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SnapshotRequest {
    pub include_clinical: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ClinicalSection {
    Profile,
    Conditions,
    Allergies,
    Encounters,
    Notes,
    Measurements,
    Immunizations,
    Antecedents,
    CarePlans,
    DeclaredMedications,
    DiagnosticReports,
    SpecialtyTemplates,
}

#[derive(Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SnapshotScope {
    pub window: SyncWindow,
    pub include_clinical: bool,
    pub clinical_sections: Vec<ClinicalSection>,
}

#[derive(Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub snapshot_id: OperationId,
    pub account_id: AccountId,
    #[serde(default = "contract_version")]
    pub contract_version: i64,
    pub model_revision: String,
    pub window: SyncWindow,
    pub base_cursor: String,
    pub expires_at: String,
    pub item_count: i64,
    // Optional in the contract: an administrative capture omits it; treat the
    // absence as an empty clinical scope.
    #[serde(default)]
    pub clinical_sections: Vec<ClinicalSection>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SnapshotItem {
    pub entity_type: EntityType,
    pub entity_key: Value,
    pub entity_version: i64,
    pub state: Value,
}

impl SnapshotItem {
    fn change(&self) -> SyncChange {
        SyncChange {
            entity_type: self.entity_type,
            entity_key: self.entity_key.clone(),
            entity_version: self.entity_version,
            state: self.state.clone(),
            change_kind: ChangeKind::Upsert,
        }
    }
}

#[derive(Deserialize)]
pub struct SnapshotPage {
    pub items: Vec<SnapshotItem>,
    pub total: i64,
}

pub(crate) struct Recovery {
    pub(crate) snapshot: Snapshot,
    pub(crate) scope: SnapshotScope,
    epoch: i64,
    pub(crate) next_page: i64,
    // Metadata written before clinical scopes existed (a bare SyncWindow).
    // Resume must not reuse that generation; the coordinator will Restart.
    legacy: bool,
}

pub enum SnapshotMode {
    Resume,
    Restart,
}

pub enum SnapshotOutcome {
    Installed { cleanup_pending: bool },
    RecoveryRequired,
}

pub struct SnapshotRecovery<'a> {
    pub http: &'a APITransport,
    pub database: &'a Mutex<Connection>,
}

fn local(error: NightingaleError) -> DispatchFailure {
    DispatchFailure::Local(error)
}
fn sql(error: rusqlite::Error) -> DispatchFailure {
    local(storage_error(error))
}
fn invalid() -> DispatchFailure {
    DispatchFailure::Remote(APIFailure::local(APICode::InvalidResponse))
}

pub(crate) fn encode(value: &impl Serialize) -> Result<String, DispatchFailure> {
    serde_json::to_string(value).map_err(|_| invalid())
}

pub(crate) fn load(
    c: &Connection,
    scope: &OperationContext,
) -> Result<Option<Recovery>, DispatchFailure> {
    let record = c.query_row(
        "SELECT snapshot_id, base_cursor, window, expires_at, item_count, next_page, permission_epoch FROM sync_snapshot_recovery WHERE account_id = ?1 AND user_id = ?2 AND device_id = ?3",
        params![
            scope.account_id.as_str(),
            scope.user_id.as_str(),
            scope.device_id.as_str()
        ], |r| Ok(
            (
                r.get::<_,String>(0)?,
                r.get::<_,String>(1)?,
                r.get::<_,String>(2)?,
                r.get::<_,String>(3)?,
                r.get::<_,i64>(4)?,
                r.get::<_,i64>(5)?,
                r.get::<_,i64>(6)?
            )
        )).optional().map_err(sql)?;

    record
        .map(
            |(id, base, window, expires, item_count, next_page, epoch)| {
                let (snapshot_scope, legacy) = match serde_json::from_str::<SnapshotScope>(&window)
                {
                    Ok(scope) => (scope, false),
                    Err(_) => {
                        let window: SyncWindow =
                            serde_json::from_str(&window).map_err(|_| invalid())?;
                        (
                            SnapshotScope {
                                window,
                                include_clinical: false,
                                clinical_sections: Vec::new(),
                            },
                            true,
                        )
                    }
                };

                Ok(Recovery {
                    snapshot: Snapshot {
                        snapshot_id: OperationId::try_from(id).map_err(local)?,
                        account_id: scope.account_id.clone(),
                        contract_version: 1,
                        model_revision: "api-v1.3".into(),
                        window: snapshot_scope.window.clone(),
                        clinical_sections: snapshot_scope.clinical_sections.clone(),
                        base_cursor: base,
                        expires_at: expires,
                        item_count,
                    },
                    scope: snapshot_scope,
                    epoch,
                    next_page,
                    legacy,
                })
            },
        )
        .transpose()
}

fn discard(
    tx: &Transaction,
    scope: &OperationContext,
    id: Option<&OperationId>,
) -> Result<(), DispatchFailure> {
    tx.execute(
        "DELETE FROM sync_snapshot_recovery WHERE account_id = ?1 AND user_id = ?2 AND device_id = ?3 AND (?4 IS NULL OR snapshot_id = ?4)",
        params![
            scope.account_id.as_str(),
            scope.user_id.as_str(),
            scope.device_id.as_str(),
            id.map(OperationId::as_str)
        ]).map_err(sql)?;

    Ok(())
}

fn validate(snapshot: &Snapshot, scope: &OperationContext) -> Result<(), DispatchFailure> {
    if snapshot.account_id != scope.account_id
        || snapshot.contract_version != 1
        || snapshot.model_revision != "api-v1.3"
        || snapshot.item_count < 0
        || snapshot.base_cursor.is_empty()
        || snapshot.expires_at.is_empty()
    {
        return Err(invalid());
    }

    Ok(())
}

impl SnapshotRecovery<'_> {
    fn local<T>(
        &self,
        work: impl FnOnce(&mut Connection) -> Result<T, DispatchFailure>,
    ) -> Result<T, DispatchFailure> {
        ChangeDownloader {
            http: self.http,
            database: self.database,
        }
        .local(work)
    }

    fn discard(
        &self,
        scope: &OperationContext,
        id: Option<&OperationId>,
    ) -> Result<(), DispatchFailure> {
        self.local(|c| {
            let tx = c
                .transaction_with_behavior(TransactionBehavior::Immediate)
                .map_err(sql)?;
            discard(&tx, scope, id)?;
            tx.commit().map_err(sql)
        })
    }

    /// Resumes one durable snapshot. Restart discards only staging.
    /// API checks expiration on pages and on the final metadata read.
    ///
    /// Stage 3 consumers are not complete yet: production requests the
    /// administrative scope only. T34 flips this to the full clinical scope
    /// once every Stage 3 consumer exists.
    /// Production activation (T34): all Stage 3 consumers exist, so the
    /// production scope requests the complete twelve-section clinical scope.
    /// The recovery check below still replaces a scope whose include flag or
    /// section list does not match the request.
    pub async fn rebuild(
        &self,
        credential: &DeviceCredential,
        scope: &OperationContext,
        clock: &impl Clock,
        mode: SnapshotMode,
        projector: &impl RemoteProjector,
    ) -> Result<SnapshotOutcome, DispatchFailure> {
        self.rebuild_scoped(
            credential,
            scope,
            None,
            clock,
            mode,
            projector,
            SnapshotRequest {
                include_clinical: true,
            },
            false,
        )
        .await
        .map(|(outcome, _)| outcome)
    }

    pub(super) async fn rebuild_with_access(
        &self,
        credential: &DeviceCredential,
        scope: &OperationContext,
        preauthorized: Option<&crate::components::identity::domain::AccountAccess>,
        clock: &impl Clock,
        mode: SnapshotMode,
        projector: &impl RemoteProjector,
    ) -> Result<(SnapshotOutcome, bool), DispatchFailure> {
        self.rebuild_scoped(
            credential,
            scope,
            preauthorized,
            clock,
            mode,
            projector,
            SnapshotRequest {
                include_clinical: true,
            },
            true,
        )
        .await
    }

    async fn rebuild_scoped(
        &self,
        credential: &DeviceCredential,
        scope: &OperationContext,
        preauthorized: Option<&crate::components::identity::domain::AccountAccess>,
        clock: &impl Clock,
        mode: SnapshotMode,
        projector: &impl RemoteProjector,
        request: SnapshotRequest,
        defer_after_snapshot_on_resume: bool,
    ) -> Result<(SnapshotOutcome, bool), DispatchFailure> {
        let auth = OutboxDispatcher {
            http: self.http,
            database: self.database,
        };

        if !preauthorized.is_some_and(|cached| cached.context == *scope) {
            match auth.authorize(credential, scope, clock).await {
                Err(DispatchFailure::AccessChanged) => {
                    return Ok((SnapshotOutcome::RecoveryRequired, false));
                }
                result => {
                    result?;
                }
            }
        }

        if matches!(mode, SnapshotMode::Restart) {
            self.discard(scope, None)?;
        }

        let (mut recovery, was_resumed) = match self.local(|c| load(c, scope))? {
            Some(record) => (record, true),
            None => {
                let snapshot = match SyncAPI(self.http)
                    .create_snapshot(&credential.token, &scope.account_id, request)
                    .await
                {
                    Ok(response) => response.value,
                    Err(error) => {
                        auth.deny(scope, &error)?;
                        return Err(DispatchFailure::Remote(error));
                    }
                };

                validate(&snapshot, scope)?;

                if !request.include_clinical && !snapshot.clinical_sections.is_empty() {
                    return Err(invalid());
                }

                let snapshot_scope = SnapshotScope {
                    window: snapshot.window.clone(),
                    include_clinical: request.include_clinical,
                    clinical_sections: snapshot.clinical_sections.clone(),
                };
                self.local(|c| {
                    let tx = c.transaction_with_behavior(TransactionBehavior::Immediate).map_err(sql)?;
                    ensure_access(&tx,scope)?;

                    if load(&tx,scope)?.is_some() {
                        return Err(DispatchFailure::AccessChanged);
                    }

                    tx.execute("INSERT INTO sync_snapshot_recovery (account_id,user_id,device_id,permission_epoch,snapshot_id,base_cursor,window,expires_at,item_count,next_page) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,1)",params![scope.account_id.as_str(),scope.user_id.as_str(),scope.device_id.as_str(),scope.permission_epoch,snapshot.snapshot_id.as_str(),snapshot.base_cursor,encode(&snapshot_scope)?,snapshot.expires_at,snapshot.item_count]).map_err(sql)?;
                    tx.commit().map_err(sql)
                })?;

                (
                    Recovery {
                        snapshot,
                        scope: snapshot_scope,
                        epoch: scope.permission_epoch,
                        next_page: 1,
                        legacy: false,
                    },
                    false,
                )
            }
        };

        if recovery.legacy || recovery.scope.include_clinical != request.include_clinical {
            return Ok((SnapshotOutcome::RecoveryRequired, was_resumed));
        }

        if recovery.epoch != scope.permission_epoch {
            return Ok((SnapshotOutcome::RecoveryRequired, was_resumed));
        }

        let snapshot = &recovery.snapshot;

        let already_installed = recovery.next_page == INSTALLED
            || recovery.next_page == INSTALLED_PENDING_AFTER_SNAPSHOT;
        let mut after_snapshot_pending =
            recovery.next_page == INSTALLED_PENDING_AFTER_SNAPSHOT;

        if !already_installed {
            let pages =
                snapshot.item_count / PAGE_SIZE + i64::from(snapshot.item_count % PAGE_SIZE != 0);

            while recovery.next_page <= pages {
                let page = match SyncAPI(self.http)
                    .snapshot_items(
                        &credential.token,
                        &scope.account_id,
                        &snapshot.snapshot_id,
                        recovery.next_page,
                    )
                    .await
                {
                    Ok(response) => response.value,
                    Err(error) => {
                        return self
                            .failed(scope, &snapshot.snapshot_id, &auth, error)
                            .map(|outcome| (outcome, false));
                    }
                };

                self.stage(scope, &recovery, &page)?;
                recovery.next_page += 1;
            }

            let current = match SyncAPI(self.http)
                .snapshot(&credential.token, &scope.account_id, &snapshot.snapshot_id)
                .await
            {
                Ok(response) => response.value,
                Err(error) => {
                    return self
                        .failed(scope, &snapshot.snapshot_id, &auth, error)
                        .map(|outcome| (outcome, false));
                }
            };

            validate(&current, scope)?;

            if current != *snapshot {
                return Err(invalid());
            }

            // Defer `after_snapshot` on resumed captures until catch-up deltas complete.
            let run_after_snapshot = !(was_resumed && defer_after_snapshot_on_resume);
            self.install_with_after_snapshot(scope, &recovery, projector, run_after_snapshot)?;
            if !run_after_snapshot {
                after_snapshot_pending = true;
            }
        }

        // Release errors cannot undo an installed view or install it twice.
        let released = match SyncAPI(self.http)
            .release_snapshot(&credential.token, &scope.account_id, &snapshot.snapshot_id)
            .await
        {
            Ok(_) => true,
            Err(error) => {
                auth.deny(scope, &error)?;
                error.status == Some(404)
                    || matches!(
                        error.code,
                        APICode::SnapshotExpired | APICode::SnapshotScopeChanged
                    )
            }
        };

        if released && !after_snapshot_pending {
            self.discard(scope, Some(&snapshot.snapshot_id))?;
        }

        Ok((
            SnapshotOutcome::Installed {
                cleanup_pending: !released,
            },
            after_snapshot_pending,
        ))
    }

    fn failed(
        &self,
        scope: &OperationContext,
        id: &OperationId,
        auth: &OutboxDispatcher,
        error: APIFailure,
    ) -> Result<SnapshotOutcome, DispatchFailure> {
        auth.deny(scope, &error)?;

        if error.status == Some(404)
            || matches!(
                error.code,
                APICode::SnapshotExpired | APICode::SnapshotScopeChanged
            )
        {
            self.discard(scope, Some(id))?;

            return Ok(SnapshotOutcome::RecoveryRequired);
        }

        Err(DispatchFailure::Remote(error))
    }

    pub(crate) fn stage(
        &self,
        scope: &OperationContext,
        recovery: &Recovery,
        page: &SnapshotPage,
    ) -> Result<(), DispatchFailure> {
        let snapshot = &recovery.snapshot;
        let offset = (recovery.next_page - 1)
            .checked_mul(PAGE_SIZE)
            .ok_or_else(invalid)?;
        let expected = (snapshot.item_count - offset).clamp(0, PAGE_SIZE);

        if page.total != snapshot.item_count || page.items.len() as i64 != expected {
            return Err(invalid());
        }

        self.local(|c| {
            let tx = c.transaction_with_behavior(TransactionBehavior::Immediate).map_err(sql)?;
            ensure_access(&tx,scope)?;
            let current = load(&tx,scope)?.ok_or(DispatchFailure::AccessChanged)?;

            if current.snapshot
                != *snapshot
                || current.epoch!=recovery.epoch
                || current.next_page!=recovery.next_page
            {
                return Err(DispatchFailure::AccessChanged);
            }

            for item in &page.items {
                item.change().translate(scope).map_err(local)?;
                tx.execute(
                    "INSERT INTO sync_snapshot_items (
                            account_id, user_id, device_id, snapshot_id, entity_type, entity_key, entity_version, state
                        ) VALUES (?1,?2,?3,?4,?5,?6,?7,?8)",
                    params![
                        scope.account_id.as_str(),
                        scope.user_id.as_str(),
                        scope.device_id.as_str(),
                        snapshot.snapshot_id.as_str(),
                        item.entity_type.as_str(),
                        encode(&item.entity_key)?,
                        item.entity_version,encode(&item.state)?
                    ]).map_err(sql)?;
            }

            tx.execute("UPDATE sync_snapshot_recovery SET next_page=next_page+1 WHERE account_id=?1 AND user_id=?2 AND device_id=?3",params![scope.account_id.as_str(),scope.user_id.as_str(),scope.device_id.as_str()]).map_err(sql)?;
            tx.commit().map_err(sql)
        })
    }

    #[cfg(test)]
    pub(crate) fn install(
        &self,
        scope: &OperationContext,
        recovery: &Recovery,
        projector: &impl RemoteProjector,
    ) -> Result<(), DispatchFailure> {
        self.install_with_after_snapshot(scope, recovery, projector, true)
    }

    pub(crate) fn install_with_after_snapshot(
        &self,
        scope: &OperationContext,
        recovery: &Recovery,
        projector: &impl RemoteProjector,
        run_after_snapshot: bool,
    ) -> Result<(), DispatchFailure> {
        self.local(|c| {
            let tx = c.transaction_with_behavior(TransactionBehavior::Immediate).map_err(sql)?;
            ensure_access(&tx,scope)?;
            let current = load(&tx,scope)?.ok_or(DispatchFailure::AccessChanged)?;

            if current.snapshot != recovery.snapshot || current.epoch != scope.permission_epoch || current.next_page != recovery.next_page {
                return Err(DispatchFailure::AccessChanged);
            }

            let items = {
                let mut query = tx.prepare(
                    "SELECT entity_type, entity_key, entity_version, state FROM sync_snapshot_items WHERE account_id = ?1 AND user_id = ?2 AND device_id = ?3 AND snapshot_id = ?4 ORDER BY rowid"
                ).map_err(sql)?;
                let rows = query.query_map(
                    params![
                        scope.account_id.as_str(),
                        scope.user_id.as_str(),
                        scope.device_id.as_str(),
                        recovery.snapshot.snapshot_id.as_str()
                    ], |r| Ok(
                        (
                            r.get::<_,String>(0)?,
                            r.get::<_,String>(1)?,
                            r.get::<_,i64>(2)?,
                            r.get::<_,String>(3)?
                        )
                    )).map_err(sql)?;
                let mut items = Vec::new();

                for row in rows {
                    let (entity_type, key, entity_version,state) = row.map_err(sql)?;

                    items.push(SnapshotItem {
                        entity_type:serde_json::from_value(Value::String(entity_type)).map_err(|_| invalid())?,
                        entity_key:serde_json::from_str(&key).map_err(|_| invalid())?,
                        entity_version,
                        state:serde_json::from_str(&state).map_err(|_| invalid())?
                    });
                }

                items
            };

            let pages = recovery.snapshot.item_count / PAGE_SIZE + i64::from(recovery.snapshot.item_count % PAGE_SIZE != 0);

            if items.len() as i64
                != recovery.snapshot.item_count
                || recovery.next_page
                != pages + 1
            {
                    return Err(invalid());
            }

            projector.reset(&tx,scope).map_err(local)?;

            for table in ["sync_remote_items","sync_inbox"] {
                tx.execute(&format!("DELETE FROM {table} WHERE account_id =?1 AND user_id =?2 AND device_id =?3"),
                    params![
                        scope.account_id.as_str(),
                        scope.user_id.as_str(),
                        scope.device_id.as_str()
                    ]
                ).map_err(sql)?;
            }

            for item in items {
                let change=item.change().translate(scope).map_err(local)?;

                if let RemoteChange::Upsert { item,.. } = &change { SqliteSyncControlStore.upsert(&tx, scope, item).map_err(local)?; }

                projector.project(&tx,scope,&change).map_err(local)?;
            }

            SqliteSyncControlStore.save_cursor(
                &tx,
                scope,
                &StoredCursor {
                    cursor:recovery.snapshot.base_cursor.clone(),
                    window:serde_json::to_value(&recovery.scope).map_err(|_| invalid())?
                }
            ).map_err(local)?;

            if run_after_snapshot {
                projector.after_snapshot(&tx, scope).map_err(local)?;
            }

            // Drop staged items now that authoritative views are installed, even when
            // `sync_snapshot_recovery` stays in `INSTALLED_PENDING_AFTER_SNAPSHOT`.
            tx.execute(
                "DELETE FROM sync_snapshot_items WHERE account_id = ?1 AND user_id = ?2 AND device_id = ?3 AND snapshot_id = ?4",
                params![
                    scope.account_id.as_str(),
                    scope.user_id.as_str(),
                    scope.device_id.as_str(),
                    recovery.snapshot.snapshot_id.as_str()
                ],
            )
            .map_err(sql)?;

            tx.execute(
                "UPDATE sync_snapshot_recovery SET next_page = ?1 WHERE account_id = ?2 AND user_id = ?3 AND device_id = ?4",
                params![
                    if run_after_snapshot {
                        INSTALLED
                    } else {
                        INSTALLED_PENDING_AFTER_SNAPSHOT
                    },
                    scope.account_id.as_str(),
                    scope.user_id.as_str(),
                    scope.device_id.as_str()
                ]
            ).map_err(sql)?;

            tx.commit().map_err(sql)
        })
    }

    pub(super) fn complete_deferred_after_snapshot(
        &self,
        scope: &OperationContext,
        projector: &impl RemoteProjector,
        cleanup_pending: bool,
    ) -> Result<(), DispatchFailure> {
        self.local(|c| {
            let tx = c
                .transaction_with_behavior(TransactionBehavior::Immediate)
                .map_err(sql)?;
            ensure_access(&tx, scope)?;
            projector.after_snapshot(&tx, scope).map_err(local)?;
            if cleanup_pending {
                tx.execute(
                    "UPDATE sync_snapshot_recovery SET next_page = ?1 WHERE account_id = ?2 AND user_id = ?3 AND device_id = ?4 AND next_page = ?5",
                    params![
                        INSTALLED,
                        scope.account_id.as_str(),
                        scope.user_id.as_str(),
                        scope.device_id.as_str(),
                        INSTALLED_PENDING_AFTER_SNAPSHOT
                    ],
                )
                .map_err(sql)?;
            } else {
                tx.execute(
                    "DELETE FROM sync_snapshot_recovery WHERE account_id = ?1 AND user_id = ?2 AND device_id = ?3 AND next_page = ?4",
                    params![
                        scope.account_id.as_str(),
                        scope.user_id.as_str(),
                        scope.device_id.as_str(),
                        INSTALLED_PENDING_AFTER_SNAPSHOT
                    ],
                )
                .map_err(sql)?;
            }
            tx.commit().map_err(sql)
        })
    }
}
