use crate::components::identity::api::{DeviceRegistration, DeviceTokenIssued, IdentityAPI};
use crate::platform::{
    config::APIConfig,
    http::{APIFailure, APITransport},
    secrets::{CredentialKey, CredentialKind, Secret, SecretStore},
};
use crate::shared_kernel::id::{DeviceId, UserId};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashSet,
    sync::{LazyLock, Mutex},
};

#[derive(Debug)]
pub enum CredentialFailure {
    Busy,
    StorageUnavailable,
    RecoveryRequired,
    Remote(APIFailure),
}

pub struct DeviceCredential {
    pub device_id: DeviceId,
    pub user_id: UserId,
    pub(crate) token: Secret,
    // Keep logout from deleting this credential during account activation.
    activation: Option<ActivationGuard>,
}

impl DeviceCredential {
    pub(crate) fn from_cached(device_id: DeviceId, user_id: UserId, token: Secret) -> Self {
        Self {
            device_id,
            user_id,
            token,
            activation: None,
        }
    }
}

#[derive(Serialize, Deserialize)]
#[serde(tag = "status", rename_all = "snake_case", deny_unknown_fields)]
enum CredentialState {
    Issuing,
    Issued {
        device_id: DeviceId,
        user_id: UserId,
    },
}

// Only credential bootstrap uses this guard. T13 owns the full sync coordinator.
// It prevents two calls in this process from both issuing a new credential.
static ACTIVATING: LazyLock<Mutex<HashSet<CredentialKey>>> =
    LazyLock::new(|| Mutex::new(HashSet::new()));

struct ActivationGuard(CredentialKey);

impl Drop for ActivationGuard {
    fn drop(&mut self) {
        if let Ok(mut active) = ACTIVATING.lock() {
            active.remove(&self.0);
        }
    }
}

/// The locator has no token. The token's key includes the API-issued device ID.
pub struct DeviceCredentials<'a, S> {
    pub config: &'a APIConfig,
    pub profile: &'a str,
    pub identity: (&'a str, &'a str),
    pub secrets: &'a S,
}

impl<S: SecretStore> DeviceCredentials<'_, S> {
    fn guard(&self) -> Result<ActivationGuard, CredentialFailure> {
        let key = self.key(None, CredentialKind::APIDeviceState)?;

        if !ACTIVATING
            .lock()
            .map_err(|_| CredentialFailure::StorageUnavailable)?
            .insert(key.clone())
        {
            return Err(CredentialFailure::Busy);
        }

        Ok(ActivationGuard(key))
    }

    fn key(
        &self,
        device: Option<&DeviceId>,
        kind: CredentialKind,
    ) -> Result<CredentialKey, CredentialFailure> {
        CredentialKey::new(self.config, self.profile, self.identity, None, device, kind)
            .map_err(|_| CredentialFailure::StorageUnavailable)
    }

    fn state(&self) -> Result<Option<CredentialState>, CredentialFailure> {
        let key = self.key(None, CredentialKind::APIDeviceState)?;
        self.secrets
            .read(&key)
            .map_err(|_| CredentialFailure::StorageUnavailable)?
            .map(|value| {
                serde_json::from_str(value.expose())
                    .map_err(|_| CredentialFailure::RecoveryRequired)
            })
            .transpose()
    }

    fn save_state(&self, state: &CredentialState) -> Result<(), CredentialFailure> {
        let encoded =
            serde_json::to_string(state).map_err(|_| CredentialFailure::StorageUnavailable)?;
        let secret = Secret::new(encoded).map_err(|_| CredentialFailure::StorageUnavailable)?;

        self.secrets
            .write(&self.key(None, CredentialKind::APIDeviceState)?, &secret)
            .map_err(|_| CredentialFailure::StorageUnavailable)
    }

    pub fn load(&self) -> Result<Option<DeviceCredential>, CredentialFailure> {
        match self.state()? {
            None => Ok(None),
            Some(CredentialState::Issuing) => Err(CredentialFailure::RecoveryRequired),
            Some(CredentialState::Issued { device_id, user_id }) => {
                let token = self
                    .secrets
                    .read(&self.key(Some(&device_id), CredentialKind::APIDevice)?)
                    .map_err(|_| CredentialFailure::StorageUnavailable)?
                    .ok_or(CredentialFailure::RecoveryRequired)?;

                Ok(Some(DeviceCredential {
                    device_id,
                    user_id,
                    token,
                    activation: None,
                }))
            }
        }
    }

    pub fn load_for_activation(&self) -> Result<Option<DeviceCredential>, CredentialFailure> {
        let guard = self.guard()?;
        let Some(mut credential) = self.load()? else {
            return Ok(None);
        };
        credential.activation = Some(guard);

        Ok(Some(credential))
    }

    pub async fn ensure(
        &self,
        http: &APITransport,
        oidc_access: &Secret,
        registration: &DeviceRegistration,
    ) -> Result<DeviceCredential, CredentialFailure> {
        let guard = self.guard()?;

        if let Some(mut credential) = self.load()? {
            credential.activation = Some(guard);

            return Ok(credential);
        }

        // A lost response cannot recover this one-time secret. Never issue again
        // just because a caller repeats the failed attempt or restarts the app.
        self.save_state(&CredentialState::Issuing)?;
        let issued = match IdentityAPI(http)
            .issue_device_token(oidc_access, registration)
            .await
        {
            Ok(response) => response.value,
            Err(error) => {
                if error
                    .status
                    .is_some_and(|s| (400..500).contains(&s) || s == 503)
                    && let Ok(key) = self.key(None, CredentialKind::APIDeviceState)
                {
                    let _ = self.secrets.delete(&key);
                }
                return Err(CredentialFailure::Remote(error));
            }
        };
        self.save_state(&CredentialState::Issued {
            device_id: issued.device_id.clone(),
            user_id: issued.user_id.clone(),
        })?;
        self.secrets
            .write(
                &self.key(Some(&issued.device_id), CredentialKind::APIDevice)?,
                &issued.access_token,
            )
            .map_err(|_| CredentialFailure::StorageUnavailable)?;

        Ok(DeviceCredential {
            device_id: issued.device_id,
            user_id: issued.user_id,
            token: issued.access_token,
            activation: Some(guard),
        })
    }

    /// Persists an already-issued one-time device credential from `/v1/auth/login`
    /// or `/v1/auth/login/mfa` before `GET /v1/me` is attempted.
    pub fn save_issued(
        &self,
        issued: DeviceTokenIssued,
    ) -> Result<DeviceCredential, CredentialFailure> {
        let guard = self.guard()?;
        let previous_device_id = match self.state() {
            Ok(Some(CredentialState::Issued { device_id, .. })) => Some(device_id),
            _ => None,
        };

        self.secrets
            .write(
                &self.key(Some(&issued.device_id), CredentialKind::APIDevice)?,
                &issued.access_token,
            )
            .map_err(|_| CredentialFailure::StorageUnavailable)?;

        self.save_state(&CredentialState::Issued {
            device_id: issued.device_id.clone(),
            user_id: issued.user_id.clone(),
        })?;

        if let Some(previous) = previous_device_id
            && previous != issued.device_id
            && let Ok(old_key) = self.key(Some(&previous), CredentialKind::APIDevice)
        {
            let _ = self.secrets.delete(&old_key);
        }

        Ok(DeviceCredential {
            device_id: issued.device_id,
            user_id: issued.user_id,
            token: issued.access_token,
            activation: Some(guard),
        })
    }

    /// Explicit local logout can clear a failed bootstrap. It never revokes remotely.
    pub fn forget(&self) -> Result<(), CredentialFailure> {
        let _guard = self.guard()?;

        match self.state() {
            Ok(Some(CredentialState::Issued { device_id, .. })) => {
                self.secrets
                    .delete(&self.key(Some(&device_id), CredentialKind::APIDevice)?)
                    .map_err(|_| CredentialFailure::StorageUnavailable)?;
            }
            Ok(_) | Err(CredentialFailure::RecoveryRequired) => {}
            Err(error) => return Err(error),
        }

        self.secrets
            .delete(&self.key(None, CredentialKind::APIDeviceState)?)
            .map_err(|_| CredentialFailure::StorageUnavailable)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::components::identity::api::TokenType;
    use crate::platform::secrets::testing::MemorySecretStore;
    use crate::shared_kernel::id::OperationId;
    use std::sync::atomic::{AtomicBool, Ordering};

    struct FailingSecretStore {
        fail_write: AtomicBool,
        inner: MemorySecretStore,
    }

    impl FailingSecretStore {
        fn new(fail_write: bool) -> Self {
            Self {
                fail_write: AtomicBool::new(fail_write),
                inner: MemorySecretStore::default(),
            }
        }
    }

    impl SecretStore for FailingSecretStore {
        fn read(&self, key: &CredentialKey) -> crate::shared_kernel::Result<Option<Secret>> {
            self.inner.read(key)
        }

        fn write(&self, key: &CredentialKey, secret: &Secret) -> crate::shared_kernel::Result<()> {
            if self.fail_write.load(Ordering::SeqCst) {
                return Err(crate::shared_kernel::NightingaleError::internal(
                    "store unavailable",
                ));
            }
            self.inner.write(key, secret)
        }

        fn delete(&self, key: &CredentialKey) -> crate::shared_kernel::Result<()> {
            self.inner.delete(key)
        }
    }

    fn issued_fixture() -> DeviceTokenIssued {
        DeviceTokenIssued {
            access_token: Secret::new("ngt_019c6000.secret".into()).unwrap(),
            token_id: OperationId::try_from("019c6000-0000-7000-8000-000000000001".to_owned())
                .unwrap(),
            device_id: DeviceId::try_from("019c6000-0000-7000-8000-000000000002".to_owned())
                .unwrap(),
            user_id: UserId::try_from("019c6000-0000-7000-8000-000000000003".to_owned()).unwrap(),
            issued_at: "2026-12-18T12:00:00Z".into(),
            token_type: TokenType::Bearer,
        }
    }

    #[test]
    fn save_issued_persists_secret_holds_guard_and_avoids_dangling_state_on_write_error() {
        let config = APIConfig::parse("https://api.example.invalid/").unwrap();
        let store = FailingSecretStore::new(true);
        let credentials = DeviceCredentials {
            config: &config,
            profile: "test-profile",
            identity: (
                "https://localhost:19443/application/o/nightingale-test/",
                "uid-1",
            ),
            secrets: &store,
        };

        // Write failure leaves no dangling CredentialState::Issued.
        assert!(matches!(
            credentials.save_issued(issued_fixture()),
            Err(CredentialFailure::StorageUnavailable)
        ));
        assert!(credentials.load().unwrap().is_none());

        store.fail_write.store(false, Ordering::SeqCst);
        let held = credentials.save_issued(issued_fixture()).unwrap();
        assert_eq!(
            held.device_id.as_str(),
            "019c6000-0000-7000-8000-000000000002"
        );
        assert_eq!(
            held.user_id.as_str(),
            "019c6000-0000-7000-8000-000000000003"
        );
        assert_eq!(held.token.expose(), "ngt_019c6000.secret");

        // Concurrent save_issued or forget while guard is held returns Busy.
        assert!(matches!(
            credentials.save_issued(issued_fixture()),
            Err(CredentialFailure::Busy)
        ));
        assert!(matches!(credentials.forget(), Err(CredentialFailure::Busy)));

        drop(held);
        let reloaded = credentials.load_for_activation().unwrap().unwrap();
        assert_eq!(reloaded.token.expose(), "ngt_019c6000.secret");
        assert!(matches!(credentials.forget(), Err(CredentialFailure::Busy)));
        drop(reloaded);

        // Replacing with a new device_id deletes the superseded APIDevice secret.
        let mut next = issued_fixture();
        next.device_id =
            DeviceId::try_from("019c6000-0000-7000-8000-000000000099".to_owned()).unwrap();
        next.access_token = Secret::new("ngt_019c6000.rotated".into()).unwrap();
        let rotated = credentials.save_issued(next).unwrap();
        drop(rotated);
        let old_key = credentials
            .key(
                Some(
                    &DeviceId::try_from("019c6000-0000-7000-8000-000000000002".to_owned()).unwrap(),
                ),
                CredentialKind::APIDevice,
            )
            .unwrap();
        assert!(store.read(&old_key).unwrap().is_none());
        assert_eq!(
            credentials.load().unwrap().unwrap().token.expose(),
            "ngt_019c6000.rotated"
        );
    }
}
