use super::{
    api::{AccountAccessResponse, ActivityStatus, IdentityAPI},
    domain::{AccessStatus, AccountAccess, IdentityContext},
    repository::{AccessStore, SqliteAccessStore},
};
use crate::components::{
    devices::{
        DeviceInstallation, InstallationStore, SqliteInstallationStore,
        activation::{CredentialFailure, DeviceCredential, DeviceCredentials},
    },
    sync::{
        adapters::{
            api::{OriginalStatus, ResultStatus, SyncAPI},
            outbound::SqliteOperationStore,
        },
        application::record_operation,
        domain::{NewOperation, OperationStatus},
    },
};
use crate::platform::{
    config::APIConfig,
    http::{APICode, APIFailure, APITransport},
    secrets::{CredentialKey, CredentialKind, SecretStore},
};
use crate::shared_kernel::{
    Clock, IdGenerator, NightingaleError,
    id::{AccountId, OperationContext},
};
use rusqlite::{Connection, TransactionBehavior};
use serde_json::json;
use std::{collections::HashSet, sync::Mutex};

#[derive(Debug)]
pub enum ActivationFailure {
    Credential(CredentialFailure),
    Remote(APIFailure),
    LocalStorage,
    IdentityMismatch,
    AccountUnavailable,
    RegistrationReview,
    RegistrationFailed {
        status: OperationStatus,
        code: Option<APICode>,
    },
}

pub type ActivationResult<T> = Result<T, ActivationFailure>;

/// Native access use cases. SQLite guards end before each HTTPS request.
pub struct AccountActivation<'a, S> {
    pub config: &'a APIConfig,
    pub profile: &'a str,
    pub http: &'a APITransport,
    pub secrets: &'a S,
    pub database: &'a Mutex<Connection>,
}

impl<S: SecretStore> AccountActivation<'_, S> {
    fn local<T>(
        &self,
        work: impl FnOnce(&mut Connection) -> crate::shared_kernel::Result<T>,
    ) -> ActivationResult<T> {
        let mut connection = self
            .database
            .lock()
            .map_err(|_| ActivationFailure::LocalStorage)?;

        work(&mut connection).map_err(|_| ActivationFailure::LocalStorage)
    }

    fn credentials<'a>(&'a self, identity: (&'a str, &'a str)) -> DeviceCredentials<'a, S> {
        DeviceCredentials {
            config: self.config,
            profile: self.profile,
            identity,
            secrets: self.secrets,
        }
    }

    fn deny(
        &self,
        credential: &DeviceCredential,
        account: Option<&AccountId>,
    ) -> ActivationResult<()> {
        self.local(|connection| {
            let tx = connection
                .transaction()
                .map_err(|_| NightingaleError::internal("transacción de acceso fallida"))?;
            SqliteAccessStore.deny_cached_access(
                &tx,
                &credential.user_id,
                &credential.device_id,
                account,
            )?;
            tx.commit()
                .map_err(|_| NightingaleError::internal("transacción de acceso fallida"))
        })
    }

    fn remote_error(
        &self,
        error: APIFailure,
        credential: &DeviceCredential,
        account: &AccountId,
    ) -> ActivationFailure {
        if matches!(error.status, Some(401 | 403)) {
            let scope = if error.status == Some(401) {
                None
            } else {
                Some(account)
            };

            if self.deny(credential, scope).is_err() {
                return ActivationFailure::LocalStorage;
            }
        }

        ActivationFailure::Remote(error)
    }

    pub async fn activate(
        &self,
        identity: (&str, &str),
        account: &AccountId,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> ActivationResult<AccountAccess> {
        self.activate_inner(identity, account, ids, clock, true)
            .await
    }

    pub(crate) async fn activate_verified(
        &self,
        identity: (&str, &str),
        account: &AccountId,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> ActivationResult<AccountAccess> {
        self.activate_inner(identity, account, ids, clock, false)
            .await
    }

    async fn activate_inner(
        &self,
        identity: (&str, &str),
        account: &AccountId,
        ids: &impl IdGenerator,
        clock: &impl Clock,
        verify_remote_identity: bool,
    ) -> ActivationResult<AccountAccess> {
        let device_name = format!("Nightingale ({})", self.config.platform());
        let client_version: String = self.config.client_version().into();
        let credentials = self.credentials(identity);
        let credential = credentials
            .load_for_activation()
            .map_err(ActivationFailure::Credential)?
            .ok_or(ActivationFailure::Credential(
                CredentialFailure::RecoveryRequired,
            ))?;
        if verify_remote_identity {
            let api = IdentityAPI(self.http);
            let me = api
                .me(&credential.token)
                .await
                .map_err(|error| self.remote_error(error, &credential, account))?
                .value;

            if me.user_id != credential.user_id
                || me.oidc_issuer != identity.0
                || me.oidc_subject != identity.1
            {
                return Err(ActivationFailure::IdentityMismatch);
            }

            if matches!(me.status, ActivityStatus::Inactive) {
                self.deny(&credential, None)?;

                return Err(ActivationFailure::AccountUnavailable);
            }

            let mut page = 1_u64;
            let mut seen = HashSet::new();
            let available = loop {
                let previous_count = seen.len();
                let accounts = api
                    .accounts(&credential.token, page, 100)
                    .await
                    .map_err(|error| self.remote_error(error, &credential, account))?
                    .value;
                let mut selected = None;

                for item in accounts.items {
                    if !seen.insert(item.id.as_str().to_owned()) {
                        return Err(ActivationFailure::Remote(APIFailure::local(
                            APICode::InvalidResponse,
                        )));
                    }

                    if item.id == *account {
                        selected = Some(matches!(item.status, ActivityStatus::Active));
                    }
                }

                if let Some(active) = selected {
                    break active;
                }

                if seen.len() as u64 >= accounts.total {
                    break false;
                }

                if seen.len() == previous_count {
                    return Err(ActivationFailure::Remote(APIFailure::local(
                        APICode::InvalidResponse,
                    )));
                }

                page = page.checked_add(1).ok_or_else(|| {
                    ActivationFailure::Remote(APIFailure::local(APICode::InvalidResponse))
                })?;
            };

            if !available {
                self.deny(&credential, Some(account))?;

                return Err(ActivationFailure::AccountUnavailable);
            }
        }

        let identity_context = IdentityContext {
            issuer: identity.0.into(),
            subject: identity.1.into(),
            user_id: credential.user_id.clone(),
            selected_account_id: Some(account.clone()),
        };
        let previous_context = self.local(|connection| {
            let previous_context = SqliteAccessStore.context(connection)?;
            let tx = connection
                .transaction()
                .map_err(|_| NightingaleError::internal("transacción de identidad fallida"))?;

            SqliteInstallationStore.save(
                &tx,
                &DeviceInstallation {
                    device_id: credential.device_id.clone(),
                    display_name: device_name,
                    platform: self.config.platform().into(),
                    client_version,
                },
            )?;

            SqliteAccessStore.save_context(&tx, &identity_context)?;
            tx.commit()
                .map_err(|_| NightingaleError::internal("transacción de identidad fallida"))?;
            Ok(previous_context)
        })?;
        match self
            .complete_activation(&credential, account, ids, clock)
            .await
        {
            Ok(access) => Ok(access),
            Err(error) => {
                if let Some(prev) = previous_context
                    && prev.selected_account_id.as_ref() != Some(account)
                {
                    let _ = self.local(|connection| {
                        let tx = connection.transaction().map_err(|_| {
                            NightingaleError::internal("transacción de identidad fallida")
                        })?;
                        SqliteAccessStore.save_context(&tx, &prev)?;
                        tx.commit().map_err(|_| {
                            NightingaleError::internal("transacción de identidad fallida")
                        })
                    });
                }
                Err(error)
            }
        }
    }

    async fn complete_activation(
        &self,
        credential: &DeviceCredential,
        account: &AccountId,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> ActivationResult<AccountAccess> {
        let access = self.fetch_access(credential, account, clock).await?;

        if access.status != AccessStatus::RegistrationRequired {
            return Ok(access);
        }

        let operation = self.local(|connection| {
            // Lock the read/create pair so concurrent calls retain one operation ID.
            // https://docs.rs/rusqlite/0.40.2/rusqlite/struct.Connection.html#method.transaction_with_behavior
            let tx = connection
                .transaction_with_behavior(TransactionBehavior::Immediate)
                .map_err(|_| NightingaleError::internal("transacción de registro fallida"))?;
            let existing = SqliteOperationStore.find_registration(&tx, &access.context)?;

            if existing.is_none() {
                record_operation(
                    &tx,
                    &SqliteOperationStore,
                    ids,
                    clock,
                    NewOperation {
                        context: access.context.clone(),
                        depends_on: vec![],
                        action: "RegisterAccountDevice".into(),
                        entity_type: "account_device".into(),
                        entity_key: json!(credential.device_id),
                        expected_version: 0,
                        payload: json!({}),
                        occurred_at_local: None,
                    },
                )?;
            }

            let result = SqliteOperationStore
                .find_registration(&tx, &access.context)?
                .ok_or_else(|| NightingaleError::internal("registro no disponible"))?;

            tx.commit()
                .map_err(|_| NightingaleError::internal("transacción de registro fallida"))?;

            Ok(result)
        })?;

        let (operation, status) = operation;

        if !matches!(
            status,
            OperationStatus::Pending | OperationStatus::Unknown | OperationStatus::Retryable
        ) {
            return Err(ActivationFailure::RegistrationReview);
        }

        let envelope = operation
            .envelope()
            .map_err(|_| ActivationFailure::RegistrationReview)?;

        if operation.semantic_fingerprint.as_deref()
            != Some(
                &envelope
                    .semantic_fingerprint()
                    .map_err(|_| ActivationFailure::RegistrationReview)?,
            )
            || operation.entity_type != "account_device"
            || envelope.entity_key != json!(credential.device_id)
            || envelope.expected_version != 0
            || envelope.payload != json!({})
            || !envelope.depends_on.is_empty()
        {
            return Err(ActivationFailure::RegistrationReview);
        }

        self.local(|connection| {
            let tx = connection
                .transaction()
                .map_err(|_| NightingaleError::internal("transacción de registro fallida"))?;
            SqliteOperationStore.registration_attempt(&tx, operation.operation_id)?;
            tx.commit()
                .map_err(|_| NightingaleError::internal("transacción de registro fallida"))
        })?;

        let result = SyncAPI(self.http)
            .send_operations(&credential.token, account, &[envelope])
            .await
            .map_err(|error| self.remote_error(error, credential, account))?
            .value
            .results
            .remove(0);
        let (status, version, state, error) = if result.status == ResultStatus::Duplicate {
            let original = result
                .original_result
                .as_ref()
                .ok_or(ActivationFailure::RegistrationReview)?;
            (
                original.status,
                original.entity_version,
                &original.state,
                &original.error,
            )
        } else {
            let status = match result.status {
                ResultStatus::Accepted => OriginalStatus::Accepted,
                ResultStatus::Conflict => OriginalStatus::Conflict,
                ResultStatus::Rejected => OriginalStatus::Rejected,
                ResultStatus::RetryableFailure => OriginalStatus::RetryableFailure,
                ResultStatus::Duplicate => unreachable!(),
            };
            (status, result.entity_version, &result.state, &result.error)
        };

        if status == OriginalStatus::Accepted
            && (error.is_some()
                || version.is_none_or(|v| v < 1)
                || state.as_ref().is_none_or(|state| {
                    state["deviceId"] != json!(credential.device_id)
                        || state["status"] != "active"
                        || state["version"] != json!(version)
                }))
        {
            return Err(ActivationFailure::Remote(APIFailure::local(
                APICode::InvalidResponse,
            )));
        }

        let local_status = match status {
            OriginalStatus::Accepted => OperationStatus::Accepted,
            OriginalStatus::Conflict => OperationStatus::Conflict,
            OriginalStatus::Rejected => OperationStatus::Rejected,
            OriginalStatus::RetryableFailure => OperationStatus::Retryable,
        };
        let error_code = error.as_ref().map(|error| error.code);
        let stored = serde_json::to_value(&result).map_err(|_| ActivationFailure::LocalStorage)?;
        self.local(|connection| {
            let tx = connection
                .transaction()
                .map_err(|_| NightingaleError::internal("transacción de registro fallida"))?;
            SqliteOperationStore.registration_result(
                &tx,
                operation.operation_id,
                local_status,
                &stored,
            )?;

            tx.commit()
                .map_err(|_| NightingaleError::internal("transacción de registro fallida"))
        })?;

        if local_status != OperationStatus::Accepted {
            return Err(ActivationFailure::RegistrationFailed {
                status: local_status,
                code: error_code,
            });
        }

        self.fetch_access(credential, account, clock).await
    }

    async fn fetch_access(
        &self,
        credential: &DeviceCredential,
        account: &AccountId,
        clock: &impl Clock,
    ) -> ActivationResult<AccountAccess> {
        let response: AccountAccessResponse = IdentityAPI(self.http)
            .access(&credential.token, account)
            .await
            .map_err(|error| self.remote_error(error, credential, account))?
            .value;

        if response.account_id != *account
            || response.user_id != credential.user_id
            || response.device_id != credential.device_id
        {
            return Err(ActivationFailure::IdentityMismatch);
        }

        let checked = clock
            .now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_err(|_| ActivationFailure::LocalStorage)?
            .as_millis();
        let checked_at_millis =
            i64::try_from(checked).map_err(|_| ActivationFailure::LocalStorage)?;
        let access = AccountAccess {
            context: OperationContext {
                account_id: response.account_id,
                user_id: response.user_id,
                device_id: response.device_id,
                permission_epoch: response.permission_epoch,
            },
            role: response.role,
            status: response.status,
            allowed_actions: response.allowed_actions,
            clinical_permissions: Some(response.clinical_permissions),
            clinical_document_permissions: response.clinical_document_permissions,
            inventory_permissions: response.inventory_permissions,
            billing_permissions: response.billing_permissions,
            checked_at_millis,
        };

        self.local(|connection| {
            let tx = connection
                .transaction()
                .map_err(|_| NightingaleError::internal("transacción de acceso fallida"))?;
            SqliteAccessStore.save_access(&tx, &access)?;
            tx.commit()
                .map_err(|_| NightingaleError::internal("transacción de acceso fallida"))
        })?;

        Ok(access)
    }

    pub fn cached_access(
        &self,
        identity: (&str, &str),
        account: &AccountId,
    ) -> ActivationResult<Option<AccountAccess>> {
        let Some(credential) = self
            .credentials(identity)
            .load()
            .map_err(ActivationFailure::Credential)?
        else {
            return Ok(None);
        };
        self.local(|connection| {
            let context = SqliteAccessStore.context(connection)?;

            if context.is_none_or(|context| {
                context.issuer != identity.0
                    || context.subject != identity.1
                    || context.user_id != credential.user_id
            }) {
                return Ok(None);
            }

            SqliteAccessStore.access(
                connection,
                account,
                &credential.user_id,
                &credential.device_id,
            )
        })
    }

    pub fn logout(&self, identity: (&str, &str)) -> ActivationResult<()> {
        self.credentials(identity)
            .forget()
            .map_err(ActivationFailure::Credential)?;
        for kind in [CredentialKind::OidcAccess, CredentialKind::OidcRefresh] {
            if let Ok(key) =
                CredentialKey::new(self.config, self.profile, identity, None, None, kind)
            {
                let _ = self.secrets.delete(&key);
            }
        }
        self.local(|connection| {
            let tx = connection
                .transaction()
                .map_err(|_| NightingaleError::internal("transacción de salida fallida"))?;

            if let Some(context) = SqliteAccessStore.context(&tx)?
                && context.issuer == identity.0
                && context.subject == identity.1
            {
                let now_millis = std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .map(|d| d.as_millis() as i64)
                    .unwrap_or(0);
                SqliteAccessStore.deactivate_user_cached_access(
                    &tx,
                    &context.user_id,
                    now_millis,
                )?;
                SqliteAccessStore.clear_context(&tx)?;
            }

            tx.commit()
                .map_err(|_| NightingaleError::internal("transacción de salida fallida"))
        })
    }
}
