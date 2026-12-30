use super::domain::{AccessRole, AccessStatus, AccountAccess, IdentityContext};
use crate::shared_kernel::id::{AccountId, DeviceId, OperationContext, UserId};
use crate::shared_kernel::{NightingaleError, Result};
use rusqlite::{Connection, OptionalExtension, Transaction, params};
use serde::Serialize;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalAccountSummary {
    pub account_id: AccountId,
    pub display_name: Option<String>,
    pub role: AccessRole,
    pub access_status: AccessStatus,
    pub account_status: Option<String>,
    pub is_selected: bool,
    pub checked_at_millis: i64,
}

pub trait AccessStore {
    fn save_access(&self, tx: &Transaction, access: &AccountAccess) -> Result<()>;
    fn access(
        &self,
        connection: &Connection,
        account: &AccountId,
        user: &UserId,
        device: &DeviceId,
    ) -> Result<Option<AccountAccess>>;
    fn save_context(&self, tx: &Transaction, context: &IdentityContext) -> Result<()>;
    fn context(&self, connection: &Connection) -> Result<Option<IdentityContext>>;
    fn clear_context(&self, tx: &Transaction) -> Result<()>;
    fn deny_cached_access(
        &self,
        tx: &Transaction,
        user: &UserId,
        device: &DeviceId,
        account: Option<&AccountId>,
    ) -> Result<()>;
}

pub struct SqliteAccessStore;

impl SqliteAccessStore {
    /// Last valid installation selected by this local profile, without HTTP.
    pub fn selected_access(&self, c: &Connection) -> Result<Option<AccountAccess>> {
        let Some(context) = self.context(c)? else {
            return Ok(None);
        };
        let Some(account) = context.selected_account_id else {
            return Ok(None);
        };
        let device = c.query_row("SELECT device_id FROM identity_account_access WHERE account_id=?1 AND user_id=?2 ORDER BY checked_at DESC, (status = 'active') ASC, rowid DESC LIMIT 1",params![account.as_str(),context.user_id.as_str()],|r|r.get::<_,String>(0)).optional().map_err(storage_error)?;

        match device {
            Some(device) => {
                self.access(c, &account, &context.user_id, &DeviceId::try_from(device)?)
            }
            None => Ok(None),
        }
    }

    /// Lists locally cached accounts for the currently signed-in user without HTTP.
    pub fn list_local_accounts(&self, c: &Connection) -> Result<Vec<LocalAccountSummary>> {
        self.list_local_accounts_for_device(c, None)
    }

    /// Lists locally cached accounts scoped to `device_id` when known.
    pub fn list_local_accounts_for_device(
        &self,
        c: &Connection,
        device_id: Option<&DeviceId>,
    ) -> Result<Vec<LocalAccountSummary>> {
        let Some(context) = self.context(c)? else {
            return Ok(Vec::new());
        };
        let mut stmt = c
            .prepare(
                "SELECT a.account_id, v.display_name, a.role, a.status, v.status, a.checked_at
                 FROM identity_account_access a
                 LEFT JOIN account_view v
                   ON v.account_id = a.account_id
                  AND v.user_id = a.user_id
                  AND v.device_id = a.device_id
                 WHERE a.user_id = ?1
                   AND (?2 IS NULL OR a.device_id = ?2)
                 ORDER BY a.checked_at DESC, (a.status = 'active') ASC, a.rowid DESC",
            )
            .map_err(storage_error)?;
        let rows = stmt
            .query_map(
                params![context.user_id.as_str(), device_id.map(DeviceId::as_str)],
                |row| {
                    Ok((
                        row.get::<_, String>(0)?,
                        row.get::<_, Option<String>>(1)?,
                        row.get::<_, String>(2)?,
                        row.get::<_, String>(3)?,
                        row.get::<_, Option<String>>(4)?,
                        row.get::<_, i64>(5)?,
                    ))
                },
            )
            .map_err(storage_error)?;

        let mut seen = std::collections::HashSet::new();
        let mut out = Vec::new();
        for item in rows {
            let (raw_account, display_name, raw_role, raw_status, account_status, checked_at_millis) =
                item.map_err(storage_error)?;
            if !seen.insert(raw_account.clone()) {
                continue;
            }
            let account_id = AccountId::try_from(raw_account)?;
            let is_selected = context.selected_account_id.as_ref() == Some(&account_id);
            out.push(LocalAccountSummary {
                account_id,
                display_name,
                role: serde_json::from_value(serde_json::Value::String(raw_role))
                    .map_err(storage_error)?,
                access_status: serde_json::from_value(serde_json::Value::String(raw_status))
                    .map_err(storage_error)?,
                account_status,
                is_selected,
                checked_at_millis,
            });
        }
        Ok(out)
    }

    /// Switches `identity_context.selected_account_id` to an already activated
    /// local account with cached `active` access. Offline-safe, zero HTTP calls.
    pub fn switch_local_account(
        &self,
        tx: &Transaction,
        account_id: &AccountId,
    ) -> Result<LocalAccountSummary> {
        self.switch_local_account_for_device(tx, account_id, None)
    }

    /// Switches `identity_context.selected_account_id` scoped to `device_id` when known.
    pub fn switch_local_account_for_device(
        &self,
        tx: &Transaction,
        account_id: &AccountId,
        device_id: Option<&DeviceId>,
    ) -> Result<LocalAccountSummary> {
        let context = self
            .context(tx)?
            .ok_or_else(|| NightingaleError::validation("inicie sesión"))?;
        let device = tx
            .query_row(
                "SELECT device_id FROM identity_account_access
                 WHERE account_id = ?1 AND user_id = ?2
                   AND (?3 IS NULL OR device_id = ?3)
                 ORDER BY checked_at DESC, (status = 'active') ASC, rowid DESC LIMIT 1",
                params![
                    account_id.as_str(),
                    context.user_id.as_str(),
                    device_id.map(DeviceId::as_str),
                ],
                |r| r.get::<_, String>(0),
            )
            .optional()
            .map_err(storage_error)?
            .ok_or_else(|| {
                NightingaleError::validation(
                    "Esta cuenta todavía no ha sido activada en este equipo.",
                )
            })?;
        let access = self
            .access(
                tx,
                account_id,
                &context.user_id,
                &DeviceId::try_from(device.clone())?,
            )?
            .ok_or_else(|| {
                NightingaleError::validation(
                    "Esta cuenta todavía no ha sido activada en este equipo.",
                )
            })?;
        if access.status != AccessStatus::Active {
            return Err(NightingaleError::validation(
                "La cuenta seleccionada no tiene acceso activo en este equipo.",
            ));
        }
        let meta: Option<(Option<String>, Option<String>)> = tx
            .query_row(
                "SELECT display_name, status FROM account_view
                 WHERE account_id = ?1 AND user_id = ?2 AND device_id = ?3",
                params![account_id.as_str(), context.user_id.as_str(), device],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(storage_error)?;
        if matches!(
            meta.as_ref().and_then(|(_, s)| s.as_deref()),
            Some("inactive" | "suspended")
        ) {
            return Err(NightingaleError::validation(
                "La cuenta seleccionada no se encuentra activa en este equipo.",
            ));
        }

        let next_context = IdentityContext {
            selected_account_id: Some(account_id.clone()),
            ..context
        };
        self.save_context(tx, &next_context)?;

        Ok(LocalAccountSummary {
            account_id: account_id.clone(),
            display_name: meta.as_ref().and_then(|(n, _)| n.clone()),
            role: access.role,
            access_status: access.status,
            account_status: meta.and_then(|(_, s)| s),
            is_selected: true,
            checked_at_millis: access.checked_at_millis,
        })
    }
    /// Deactivates all cached access grants for a logged-out user while keeping
    /// local intentions untouched and advancing `checked_at` to block stale cross-device rows.
    pub fn deactivate_user_cached_access(
        &self,
        tx: &Transaction,
        user: &UserId,
        now_millis: i64,
    ) -> Result<()> {
        tx.execute(
            "UPDATE identity_account_access
             SET status='inactive',
                 allowed_actions='[]',
                 clinical_permissions=NULL,
                 clinical_document_permissions=NULL,
                 inventory_permissions=NULL,
                 billing_permissions=NULL,
                 checked_at=MAX(checked_at, ?2)
             WHERE user_id=?1",
            params![user.as_str(), now_millis],
        )
        .map_err(storage_error)?;
        Ok(())
    }

    /// Deactivates cached access grants belonging to prior devices for `user`
    /// while keeping local intentions untouched and preserving `active_device` precedence.
    pub fn deactivate_other_devices_cached_access(
        &self,
        tx: &Transaction,
        user: &UserId,
        active_device: &DeviceId,
        _now_millis: i64,
    ) -> Result<()> {
        tx.execute(
            "UPDATE identity_account_access
             SET status='inactive',
                 allowed_actions='[]',
                 clinical_permissions=NULL,
                 clinical_document_permissions=NULL,
                 inventory_permissions=NULL,
                 billing_permissions=NULL
             WHERE user_id=?1 AND device_id != ?2",
            params![user.as_str(), active_device.as_str()],
        )
        .map_err(storage_error)?;
        Ok(())
    }
}

fn storage_error(error: impl std::fmt::Display) -> NightingaleError {
    NightingaleError::internal(error.to_string())
}

impl AccessStore for SqliteAccessStore {
    fn clear_context(&self, tx: &Transaction) -> Result<()> {
        tx.execute("DELETE FROM identity_context WHERE singleton=1", [])
            .map_err(storage_error)?;

        Ok(())
    }

    fn deny_cached_access(
        &self,
        tx: &Transaction,
        user: &UserId,
        _device: &DeviceId,
        account: Option<&AccountId>,
    ) -> Result<()> {
        let now_millis = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis() as i64)
            .unwrap_or(0);
        // Online denial disables cached grants across all devices for this user/account
        // (including when the active device has no cached row yet) and clamps checked_at
        // at i64::MAX so SQLite never promotes INTEGER to REAL; never deletes intentions.
        tx.execute(
            "UPDATE identity_account_access
             SET status='inactive',
                 allowed_actions='[]',
                 clinical_permissions=NULL,
                 clinical_document_permissions=NULL,
                 inventory_permissions=NULL,
                 billing_permissions=NULL,
                 checked_at=MAX(
                     checked_at,
                     ?3,
                     (SELECT CASE
                         WHEN COALESCE(MAX(checked_at), 0) < 9223372036854775807
                         THEN COALESCE(MAX(checked_at), 0) + 1
                         ELSE 9223372036854775807
                      END
                      FROM identity_account_access
                      WHERE user_id=?1 AND (?2 IS NULL OR account_id=?2))
                 )
             WHERE user_id=?1 AND (?2 IS NULL OR account_id=?2)",
            params![
                user.as_str(),
                account.map(AccountId::as_str),
                now_millis,
            ],
        )
        .map_err(storage_error)?;

        Ok(())
    }

    fn save_access(&self, tx: &Transaction, access: &AccountAccess) -> Result<()> {
        let context = &access.context;
        let role = serde_json::to_value(&access.role).map_err(storage_error)?;
        let status = serde_json::to_value(&access.status).map_err(storage_error)?;
        // Guarantee a fresh authoritative response for the active device always outranks
        // previously denied/deactivated device rows (even on same-ms, backward NTP,
        // skewed future, or i64::MAX tombstones) without demoting newer active rows.
        let effective_checked_at = access.checked_at_millis.max(1);
        tx.execute(
            "UPDATE identity_account_access
             SET checked_at = MIN(checked_at, ?4)
             WHERE account_id = ?1 AND user_id = ?2 AND device_id != ?3
               AND status != 'active'",
            params![
                context.account_id.as_str(),
                context.user_id.as_str(),
                context.device_id.as_str(),
                effective_checked_at - 1,
            ],
        )
        .map_err(storage_error)?;

        // Keep the last response, including revoked/inactive, to prevent stale offline access.
        // https://www.sqlite.org/lang_upsert.html
        tx.execute("INSERT INTO identity_account_access (account_id,user_id,device_id,role,status,permission_epoch,allowed_actions,clinical_permissions,clinical_document_permissions,inventory_permissions,billing_permissions,checked_at)
            VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12)
            ON CONFLICT (account_id,user_id,device_id) DO UPDATE SET role=excluded.role,status=excluded.status,
                permission_epoch=excluded.permission_epoch,allowed_actions=excluded.allowed_actions,
                clinical_permissions=excluded.clinical_permissions,clinical_document_permissions=excluded.clinical_document_permissions,inventory_permissions=excluded.inventory_permissions,billing_permissions=excluded.billing_permissions,checked_at=excluded.checked_at",
            params![context.account_id.as_str(),context.user_id.as_str(),context.device_id.as_str(),role.as_str(),status.as_str(),context.permission_epoch,
                serde_json::to_string(&access.allowed_actions).map_err(storage_error)?,
                access.clinical_permissions.as_ref().map(serde_json::to_string).transpose().map_err(storage_error)?,
                access.clinical_document_permissions.as_ref().map(serde_json::to_string).transpose().map_err(storage_error)?,
                access.inventory_permissions.as_ref().map(serde_json::to_string).transpose().map_err(storage_error)?,
                access.billing_permissions.as_ref().map(serde_json::to_string).transpose().map_err(storage_error)?,
                effective_checked_at]).map_err(storage_error)?;

        Ok(())
    }

    fn access(
        &self,
        connection: &Connection,
        account: &AccountId,
        user: &UserId,
        device: &DeviceId,
    ) -> Result<Option<AccountAccess>> {
        let record = connection.query_row("SELECT role,status,permission_epoch,allowed_actions,clinical_permissions,clinical_document_permissions,inventory_permissions,billing_permissions,checked_at FROM identity_account_access
            WHERE account_id=?1 AND user_id=?2 AND device_id=?3",
            params![account.as_str(),user.as_str(),device.as_str()], |row| Ok((row.get::<_,String>(0)?,row.get::<_,String>(1)?,row.get::<_,i64>(2)?,row.get::<_,String>(3)?,row.get::<_,Option<String>>(4)?,row.get::<_,Option<String>>(5)?,row.get::<_,Option<String>>(6)?,row.get::<_,Option<String>>(7)?,row.get::<_,i64>(8)?)))
            .optional().map_err(storage_error)?;

        record
            .map(
                |(
                    role,
                    status,
                    epoch,
                    actions,
                    clinical_permissions,
                    clinical_document_permissions,
                    inventory_permissions,
                    billing_permissions,
                    checked_at_millis,
                )| {
                    Ok(AccountAccess {
                        context: OperationContext {
                            account_id: account.clone(),
                            user_id: user.clone(),
                            device_id: device.clone(),
                            permission_epoch: epoch,
                        },
                        role: serde_json::from_value(serde_json::Value::String(role))
                            .map_err(storage_error)?,
                        status: serde_json::from_value(serde_json::Value::String(status))
                            .map_err(storage_error)?,
                        allowed_actions: serde_json::from_str(&actions).map_err(storage_error)?,
                        clinical_permissions: clinical_permissions
                            // Incomplete legacy scopes (including pre-twelve JSON)
                            // stay ungranted until a complete valid response.
                            .and_then(|value| serde_json::from_str(&value).ok()),
                        clinical_document_permissions: clinical_document_permissions
                            .and_then(|value| serde_json::from_str(&value).ok()),
                        inventory_permissions: inventory_permissions
                            .and_then(|value| serde_json::from_str(&value).ok()),
                        billing_permissions: billing_permissions
                            .and_then(|value| serde_json::from_str(&value).ok()),
                        checked_at_millis,
                    })
                },
            )
            .transpose()
    }

    fn save_context(&self, tx: &Transaction, context: &IdentityContext) -> Result<()> {
        tx.execute("INSERT INTO identity_context (singleton,issuer,subject,user_id,selected_account_id) VALUES (1,?1,?2,?3,?4)
            ON CONFLICT (singleton) DO UPDATE SET issuer=excluded.issuer,subject=excluded.subject,user_id=excluded.user_id,selected_account_id=excluded.selected_account_id",
            params![context.issuer,context.subject,context.user_id.as_str(),context.selected_account_id.as_ref().map(AccountId::as_str)]).map_err(storage_error)?;

        Ok(())
    }

    fn context(&self, connection: &Connection) -> Result<Option<IdentityContext>> {
        let record = connection.query_row("SELECT issuer,subject,user_id,selected_account_id FROM identity_context WHERE singleton=1", [],
            |row| Ok((row.get::<_,String>(0)?,row.get::<_,String>(1)?,row.get::<_,String>(2)?,row.get::<_,Option<String>>(3)?)))
            .optional().map_err(storage_error)?;

        record
            .map(|(issuer, subject, user, account)| {
                Ok(IdentityContext {
                    issuer,
                    subject,
                    user_id: UserId::try_from(user)?,
                    selected_account_id: account.map(AccountId::try_from).transpose()?,
                })
            })
            .transpose()
    }
}
