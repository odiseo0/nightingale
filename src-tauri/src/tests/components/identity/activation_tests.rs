use crate::components::identity::application::*;
use crate::components::{
    devices::activation::{CredentialFailure, DeviceCredentials},
    identity::{
        api::{DeviceTokenIssued, IdentityAPI, TokenType},
        domain::{AccessStatus, ClinicalLevel, ClinicalSection},
    },
    sync::domain::OperationStatus,
};
use crate::platform::http::APITransport;
use crate::platform::secrets::{CredentialKey, CredentialKind, Secret, testing::MemorySecretStore};
use crate::platform::test_api::TestApi;
use crate::platform::{config::APIConfig, secrets::SecretStore};
use crate::shared_kernel::{
    NightingaleError, SystemClock, UuidV7Generator,
    id::{AccountId, DeviceId, OperationId, UserId},
};
use rusqlite::Connection;
use serde_json::{Value, json};
use std::sync::Mutex;
use std::{
    fs,
    path::PathBuf,
    sync::{
        Arc,
        atomic::{AtomicBool, AtomicUsize, Ordering},
    },
};

const ACCOUNT: &str = "019a1234-0000-7000-8000-000000000001";
const USER: &str = "019a1234-0000-7000-8000-000000000002";
const DEVICE: &str = "019a1234-0000-7000-8000-000000000003";
const CORRELATION: &str = "019a1234-0000-7000-8000-000000000004";
const OTHER: &str = "019a1234-0000-7000-8000-000000000009";
const ISSUER: &str = "https://issuer.example/";
const SUBJECT: &str = "test-user";
const API_TOKEN: &str = "synthetic-api-device-secret";
const OIDC_TOKEN: &str = "synthetic-oidc-access";

struct Database(PathBuf);

impl Database {
    fn new() -> Self {
        Self(std::env::temp_dir().join(format!(
            "nightingale-activation-{}.sqlite",
            uuid::Uuid::now_v7()
        )))
    }

    fn open(&self) -> Arc<Mutex<Connection>> {
        Arc::new(Mutex::new(crate::platform::sqlite::open(&self.0).unwrap()))
    }
}
impl Drop for Database {
    fn drop(&mut self) {
        if self.0.exists() {
            fs::remove_file(&self.0).unwrap();
        }
    }
}

#[derive(Default)]
struct AuditStore {
    inner: MemorySecretStore,
    writes: Mutex<Vec<CredentialKey>>,
    fail: Mutex<Option<CredentialKey>>,
}

impl SecretStore for AuditStore {
    fn read(&self, key: &CredentialKey) -> crate::shared_kernel::Result<Option<Secret>> {
        self.inner.read(key)
    }

    fn write(&self, key: &CredentialKey, value: &Secret) -> crate::shared_kernel::Result<()> {
        self.writes.lock().unwrap().push(key.clone());

        if self.fail.lock().unwrap().as_ref() == Some(key) {
            return Err(NightingaleError::temporary("fallo de prueba"));
        }

        self.inner.write(key, value)
    }

    fn delete(&self, key: &CredentialKey) -> crate::shared_kernel::Result<()> {
        self.inner.delete(key)
    }
}
impl AuditStore {
    fn token_key(config: &APIConfig) -> CredentialKey {
        let device = crate::shared_kernel::id::DeviceId::try_from(DEVICE.to_owned()).unwrap();

        CredentialKey::new(
            config,
            "test-profile",
            (ISSUER, SUBJECT),
            None,
            Some(&device),
            CredentialKind::APIDevice,
        )
        .unwrap()
    }

    fn seed_device(&self, config: &APIConfig) {
        let issued = DeviceTokenIssued {
            access_token: Secret::new(API_TOKEN.into()).unwrap(),
            token_id: OperationId::try_from(CORRELATION.to_owned()).unwrap(),
            device_id: DeviceId::try_from(DEVICE.to_owned()).unwrap(),
            user_id: UserId::try_from(USER.to_owned()).unwrap(),
            issued_at: "2026-10-29T12:00:00Z".into(),
            token_type: TokenType::Bearer,
        };
        DeviceCredentials {
            config,
            profile: "test-profile",
            identity: (ISSUER, SUBJECT),
            secrets: self,
        }
        .save_issued(issued)
        .unwrap();
    }

    fn token_writes(&self, config: &APIConfig) -> usize {
        self.writes
            .lock()
            .unwrap()
            .iter()
            .filter(|key| **key == Self::token_key(config))
            .count()
    }
}

fn account() -> AccountId {
    AccountId::try_from(ACCOUNT.to_owned()).unwrap()
}

fn issue() -> Value {
    json!({"accessToken":API_TOKEN,"userId":USER,"deviceId":DEVICE,"tokenId":CORRELATION,"issuedAt":"2026-10-29T12:00:00Z"})
}

fn me(subject: &str) -> Value {
    json!({"userId":USER,"status":"active","displayName":"Test user","oidcIssuer":ISSUER,"oidcSubject":subject,"accounts":{"items":[],"total":0}})
}

fn accounts(id: &str, total: u64) -> Value {
    json!({"items":[{"id":id,"displayName":"Test practice","role":"assistant","status":"active"}],"total":total})
}

fn access(status: &str) -> Value {
    json!({"accountId":ACCOUNT,"userId":USER,"deviceId":DEVICE,"role":"assistant","status":status,"permissionEpoch":3,"allowedActions":["RegisterPatient","UpdateAccountPolicy","RegisterAccountDevice"],"clinicalPermissions":{"clinicalProfile":"read_write","conditions":"read","allergies":"none","encounters":"read_write","notes":"read","measurements":"none","immunizations":"read_write","antecedents":"read","carePlans":"read_write","declaredMedications":"none","diagnosticReports":"read","specialtyTemplates":"read_write"}})
}

fn error(code: &str) -> Value {
    json!({"code":code,"message":API_TOKEN,"correlationId":CORRELATION})
}

fn path(request: &str) -> &str {
    request
        .lines()
        .next()
        .unwrap()
        .split_whitespace()
        .nth(1)
        .unwrap()
}

fn body(request: &str) -> Value {
    serde_json::from_str(request.split("\r\n\r\n").nth(1).unwrap()).unwrap()
}

fn result(request: &str, status: &str, duplicate: bool) -> Value {
    let operation = body(request)["operations"][0]["operationId"].clone();
    let record = json!({"operationId":operation,"status":status,"entityVersion":if status=="accepted"{json!(1)}else{Value::Null},
        "state":if status=="accepted"{json!({"deviceId":DEVICE,"displayName":"Test device","status":"active","clientVersion":"0.1.0","localSchemaVersion":4,"lastSeenAt":null,"version":1})}else{Value::Null},
        "error":if status=="accepted"{Value::Null}else{error("PERMISSION_DENIED")}});
    let outer = if duplicate {
        json!({"operationId":operation,"status":"duplicate","entityVersion":null,"state":null,"error":null,"originalResult":record})
    } else {
        record
    };

    json!({"results":[outer],"correlationId":CORRELATION})
}

fn engine<'a>(
    config: &'a APIConfig,
    http: &'a APITransport,
    secrets: &'a AuditStore,
    database: &'a Mutex<Connection>,
) -> AccountActivation<'a, AuditStore> {
    AccountActivation {
        config,
        profile: "test-profile",
        http,
        secrets,
        database,
    }
}

fn seed_intention(database: &Mutex<Connection>) -> String {
    let connection = database.lock().unwrap();
    connection.execute("INSERT INTO sync_outbox (operation_id,contract_version,action,entity_type,entity_key,expected_version,payload,status,created_at)
        VALUES (?1,1,'RegisterPatient','patient_profile',?2,0,?3,'pending',42)",rusqlite::params![OTHER,json!(OTHER).to_string(),r#"{"fullName":"Saved offline"}"#]).unwrap();

    connection
        .query_row(
            "SELECT payload FROM sync_outbox WHERE operation_id=?1",
            [OTHER],
            |row| row.get(0),
        )
        .unwrap()
}

fn assert_intention(database: &Mutex<Connection>, expected: &str) {
    let value: (String, String, Option<String>) = database
        .lock()
        .unwrap()
        .query_row(
            "SELECT payload,status,account_id FROM sync_outbox WHERE operation_id=?1",
            [OTHER],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .unwrap();
    assert_eq!(value, (expected.into(), "pending".into(), None));
}

#[test]
fn activation_registers_only_self_reuses_secret_and_survives_reopen() {
    tauri::async_runtime::block_on(async {
        let db = Database::new();
        let database = db.open();
        let expected = seed_intention(&database);
        let post_count = Arc::new(AtomicUsize::new(0));
        let posts = post_count.clone();
        let data = database.clone();
        let server = TestApi::new(8, move |request| {
            assert!(
                data.try_lock().is_ok(),
                "una petición mantiene el mutex SQLite"
            );
            let endpoint = path(request);

            assert!(
                request
                    .to_ascii_lowercase()
                    .contains(&format!("authorization: bearer {API_TOKEN}"))
            );

            if endpoint == "/v1/me" {
                return (200, me(SUBJECT));
            }

            if endpoint.starts_with("/v1/accounts?") {
                return (200, accounts(ACCOUNT, 1));
            }

            if endpoint.ends_with("/access") {
                return (
                    200,
                    access(if posts.load(Ordering::Relaxed) == 0 {
                        "registration_required"
                    } else {
                        "active"
                    }),
                );
            }
            assert!(endpoint.ends_with("/sync/operations"));
            let payload = body(request);
            assert_eq!(payload["operations"].as_array().unwrap().len(), 1);
            let operation = &payload["operations"][0];
            assert_eq!(operation["action"], "RegisterAccountDevice");
            assert_eq!(operation["entityKey"], DEVICE);
            assert_eq!(operation["expectedVersion"], 0);
            assert_eq!(operation["payload"], json!({}));
            assert_eq!(operation["dependsOn"], json!([]));
            assert!(operation.get("accountId").is_none());
            posts.fetch_add(1, Ordering::Relaxed);

            (200, result(request, "accepted", false))
        });
        let config = APIConfig::parse(&server.url).unwrap();
        let http = APITransport::new(APIConfig::parse(&server.url).unwrap()).unwrap();
        let store = AuditStore::default();
        store.seed_device(&config);
        let access = engine(&config, &http, &store, &database)
            .activate(
                (ISSUER, SUBJECT),
                &account(),
                &UuidV7Generator,
                &SystemClock,
            )
            .await
            .unwrap();
        assert_eq!(access.status, AccessStatus::Active);
        assert!(access.allows_offline("RegisterPatient"));
        assert!(!access.allows_offline("UpdateAccountPolicy"));
        assert!(!access.allows_offline("RegisterAccountDevice"));
        assert!(!access.allows_offline("UnknownAction"));
        for (section, expected) in [
            (ClinicalSection::ClinicalProfile, ClinicalLevel::ReadWrite),
            (ClinicalSection::Conditions, ClinicalLevel::Read),
            (ClinicalSection::Allergies, ClinicalLevel::None),
            (ClinicalSection::Encounters, ClinicalLevel::ReadWrite),
            (ClinicalSection::Notes, ClinicalLevel::Read),
            (ClinicalSection::Measurements, ClinicalLevel::None),
            (ClinicalSection::Immunizations, ClinicalLevel::ReadWrite),
            (ClinicalSection::Antecedents, ClinicalLevel::Read),
            (ClinicalSection::CarePlans, ClinicalLevel::ReadWrite),
            (ClinicalSection::DeclaredMedications, ClinicalLevel::None),
            (ClinicalSection::DiagnosticReports, ClinicalLevel::Read),
            (
                ClinicalSection::SpecialtyTemplates,
                ClinicalLevel::ReadWrite,
            ),
        ] {
            assert_eq!(access.clinical_level(section), expected);
        }
        assert_intention(&database, &expected);
        drop(database);
        let database = db.open();
        let service = engine(&config, &http, &store, &database);
        assert!(
            service
                .cached_access((ISSUER, SUBJECT), &account())
                .unwrap()
                .unwrap()
                .allows_offline("RegisterPatient")
        );
        let reopened = service
            .cached_access((ISSUER, SUBJECT), &account())
            .unwrap()
            .unwrap();
        assert_eq!(
            reopened.clinical_level(ClinicalSection::Conditions),
            ClinicalLevel::Read
        );
        assert_eq!(
            reopened.clinical_level(ClinicalSection::Allergies),
            ClinicalLevel::None
        );
        let access = service
            .activate(
                (ISSUER, SUBJECT),
                &account(),
                &UuidV7Generator,
                &SystemClock,
            )
            .await
            .unwrap();
        assert_eq!(access.status, AccessStatus::Active);
        assert_eq!(store.token_writes(&config), 1);
        assert_eq!(post_count.load(Ordering::Relaxed), 1);
        let requests = server.finish();
        assert_eq!(
            requests
                .iter()
                .filter(|request| path(request) == "/v1/auth/device-tokens")
                .count(),
            0
        );
        service.logout((ISSUER, SUBJECT)).unwrap();
        assert!(
            service
                .cached_access((ISSUER, SUBJECT), &account())
                .unwrap()
                .is_none()
        );
        assert!(
            store
                .read(&AuditStore::token_key(&config))
                .unwrap()
                .is_none()
        );
        assert_intention(&database, &expected);
        drop(database);
        let bytes = fs::read(&db.0).unwrap();

        for secret in [API_TOKEN, OIDC_TOKEN] {
            assert!(
                !bytes
                    .windows(secret.len())
                    .any(|window| window == secret.as_bytes())
            );
        }
    });
}

#[test]
fn lost_registration_response_reuses_same_id_and_fingerprint_after_restart() {
    tauri::async_runtime::block_on(async {
        let db = Database::new();
        let database = db.open();
        let expected = seed_intention(&database);
        let posts = Arc::new(AtomicUsize::new(0));
        let post_counter = posts.clone();
        let server = TestApi::new(9, move |request| {
            let endpoint = path(request);

            if endpoint == "/v1/me" {
                return (200, me(SUBJECT));
            }

            if endpoint.starts_with("/v1/accounts?") {
                return (200, accounts(ACCOUNT, 1));
            }

            if endpoint.ends_with("/access") {
                return (
                    200,
                    access(if post_counter.load(Ordering::Relaxed) < 2 {
                        "registration_required"
                    } else {
                        "active"
                    }),
                );
            }

            let attempt = post_counter.fetch_add(1, Ordering::Relaxed);

            if attempt == 0 {
                (0, Value::Null)
            } else {
                (200, result(request, "accepted", true))
            }
        });

        let config = APIConfig::parse(&server.url).unwrap();
        let http = APITransport::new(APIConfig::parse(&server.url).unwrap()).unwrap();
        let store = AuditStore::default();
        store.seed_device(&config);

        assert!(matches!(
            engine(&config, &http, &store, &database)
                .activate(
                    (ISSUER, SUBJECT),
                    &account(),
                    &UuidV7Generator,
                    &SystemClock
                )
                .await,
            Err(ActivationFailure::Remote(_))
        ));
        let prior:(String,String,String)=database.lock().unwrap().query_row("SELECT operation_id,semantic_fingerprint,status FROM sync_outbox WHERE action='RegisterAccountDevice'",[],|row|Ok((row.get(0)?,row.get(1)?,row.get(2)?))).unwrap();
        assert_eq!(prior.2, "unknown");
        drop(database);
        let database = db.open();
        assert_eq!(
            engine(&config, &http, &store, &database)
                .activate(
                    (ISSUER, SUBJECT),
                    &account(),
                    &UuidV7Generator,
                    &SystemClock
                )
                .await
                .unwrap()
                .status,
            AccessStatus::Active
        );
        let final_row:(String,String,String,i64)=database.lock().unwrap().query_row("SELECT operation_id,semantic_fingerprint,status,attempts FROM sync_outbox WHERE action='RegisterAccountDevice'",[],|row|Ok((row.get(0)?,row.get(1)?,row.get(2)?,row.get(3)?))).unwrap();
        assert_eq!(final_row, (prior.0, prior.1, "accepted".into(), 2));
        assert_eq!(store.token_writes(&config), 1);
        assert_intention(&database, &expected);
        let requests = server.finish();
        let bodies: Vec<_> = requests
            .iter()
            .filter(|request| path(request).ends_with("/sync/operations"))
            .map(|request| body(request))
            .collect();
        assert_eq!(bodies.len(), 2);
        assert_eq!(bodies[0], bodies[1]);
    });
}

#[test]
fn revoked_and_inactive_access_stop_registration_and_keep_outbox() {
    tauri::async_runtime::block_on(async {
        for status in ["revoked", "inactive"] {
            let db = Database::new();
            let database = db.open();
            let expected = seed_intention(&database);
            let server = TestApi::new(3, move |request| match path(request) {
                "/v1/me" => (200, me(SUBJECT)),
                endpoint if endpoint.starts_with("/v1/accounts?") => (200, accounts(ACCOUNT, 1)),
                endpoint if endpoint.ends_with("/access") => (200, access(status)),
                _ => panic!("se intentó registrar o restaurar acceso denegado"),
            });
            let config = APIConfig::parse(&server.url).unwrap();
            let http = APITransport::new(APIConfig::parse(&server.url).unwrap()).unwrap();
            let store = AuditStore::default();
            store.seed_device(&config);
            let service = engine(&config, &http, &store, &database);
            let current = service
                .activate(
                    (ISSUER, SUBJECT),
                    &account(),
                    &UuidV7Generator,
                    &SystemClock,
                )
                .await
                .unwrap();
            assert!(!current.allows_offline("RegisterPatient"));
            assert_eq!(
                service
                    .cached_access((ISSUER, SUBJECT), &account())
                    .unwrap()
                    .unwrap()
                    .status,
                current.status
            );
            assert_intention(&database, &expected);
            assert_eq!(server.finish().len(), 3);
        }
    });
}

#[test]
fn online_denial_invalidates_cached_grants_without_deleting_intentions() {
    tauri::async_runtime::block_on(async {
        for status in [401, 403] {
            let db = Database::new();
            let database = db.open();
            let expected = seed_intention(&database);
            let denied = Arc::new(AtomicBool::new(false));
            let deny = denied.clone();
            let count = if status == 401 { 4 } else { 6 };
            let server = TestApi::new(count, move |request| {
                let endpoint = path(request);

                if endpoint == "/v1/me" {
                    return if deny.load(Ordering::Relaxed) && status == 401 {
                        (401, error("AUTHENTICATION_REQUIRED"))
                    } else {
                        (200, me(SUBJECT))
                    };
                }

                if endpoint.starts_with("/v1/accounts?") {
                    return (200, accounts(ACCOUNT, 1));
                }

                if endpoint.ends_with("/access") {
                    return if deny.load(Ordering::Relaxed) {
                        (403, error("PERMISSION_DENIED"))
                    } else {
                        (200, access("active"))
                    };
                }

                panic!("petición inesperada");
            });

            let config = APIConfig::parse(&server.url).unwrap();
            let http = APITransport::new(APIConfig::parse(&server.url).unwrap()).unwrap();
            let store = AuditStore::default();
            store.seed_device(&config);
            let service = engine(&config, &http, &store, &database);
            assert!(
                service
                    .activate(
                        (ISSUER, SUBJECT),
                        &account(),
                        &UuidV7Generator,
                        &SystemClock
                    )
                    .await
                    .unwrap()
                    .allows_offline("RegisterPatient")
            );
            denied.store(true, Ordering::Relaxed);
            let failure = service
                .activate(
                    (ISSUER, SUBJECT),
                    &account(),
                    &UuidV7Generator,
                    &SystemClock,
                )
                .await
                .err()
                .unwrap();
            assert!(!format!("{failure:?}").contains(API_TOKEN));
            assert!(
                !service
                    .cached_access((ISSUER, SUBJECT), &account())
                    .unwrap()
                    .unwrap()
                    .allows_offline("RegisterPatient")
            );
            assert_intention(&database, &expected);
            assert_eq!(store.token_writes(&config), 1);
            server.finish();
        }
    });
}

#[test]
fn one_time_issuance_is_not_repeated_after_lost_response_or_secret_write_failure() {
    use crate::components::identity::api::DeviceRegistration;

    tauri::async_runtime::block_on(async {
        let registration = DeviceRegistration {
            device_name: "Equipo de prueba".into(),
            client_version: "0.1.0".into(),
            local_schema_version: 34,
        };
        let oidc = Secret::new(OIDC_TOKEN.into()).unwrap();

        for lost in [true, false] {
            let server = TestApi::new(1, move |request| {
                assert_eq!(path(request), "/v1/auth/device-tokens");

                if lost {
                    (0, Value::Null)
                } else {
                    (201, issue())
                }
            });
            let config = APIConfig::parse(&server.url).unwrap();
            let http = APITransport::new(APIConfig::parse(&server.url).unwrap()).unwrap();
            let store = AuditStore::default();

            if !lost {
                *store.fail.lock().unwrap() = Some(AuditStore::token_key(&config));
            }

            let creds = DeviceCredentials {
                config: &config,
                profile: "test-profile",
                identity: (ISSUER, SUBJECT),
                secrets: &store,
            };

            assert!(creds.ensure(&http, &oidc, &registration).await.is_err());

            let failure = creds
                .ensure(&http, &oidc, &registration)
                .await
                .err()
                .unwrap();
            assert!(matches!(failure, CredentialFailure::RecoveryRequired));
            assert_eq!(store.token_writes(&config), usize::from(!lost));
            server.finish();
        }
    });
}

#[test]
fn duplicate_rejection_stays_rejected_and_never_gets_a_new_operation_id() {
    tauri::async_runtime::block_on(async {
        let db = Database::new();
        let database = db.open();
        let server = TestApi::new(7, move |request| match path(request) {
            "/v1/me" => (200, me(SUBJECT)),
            endpoint if endpoint.starts_with("/v1/accounts?") => (200, accounts(ACCOUNT, 1)),
            endpoint if endpoint.ends_with("/access") => (200, access("registration_required")),
            endpoint if endpoint.ends_with("/sync/operations") => {
                (200, result(request, "rejected", true))
            }
            _ => panic!("petición inesperada"),
        });
        let config = APIConfig::parse(&server.url).unwrap();
        let http = APITransport::new(APIConfig::parse(&server.url).unwrap()).unwrap();
        let store = AuditStore::default();
        store.seed_device(&config);
        let service = engine(&config, &http, &store, &database);
        assert!(matches!(
            service
                .activate(
                    (ISSUER, SUBJECT),
                    &account(),
                    &UuidV7Generator,
                    &SystemClock
                )
                .await,
            Err(ActivationFailure::RegistrationFailed {
                status: OperationStatus::Rejected,
                ..
            })
        ));
        assert!(matches!(
            service
                .activate(
                    (ISSUER, SUBJECT),
                    &account(),
                    &UuidV7Generator,
                    &SystemClock
                )
                .await,
            Err(ActivationFailure::RegistrationReview)
        ));
        assert_eq!(
            database
                .lock()
                .unwrap()
                .query_row(
                    "SELECT count(*) FROM sync_outbox WHERE action='RegisterAccountDevice'",
                    [],
                    |row| row.get::<_, i64>(0)
                )
                .unwrap(),
            1
        );
        server.finish();
    });
}

#[test]
fn rejects_identity_and_account_scope_mismatches_before_registration() {
    tauri::async_runtime::block_on(async {
        for wrong_identity in [true, false] {
            let db = Database::new();
            let database = db.open();
            let expected = seed_intention(&database);
            let count = if wrong_identity { 1 } else { 3 };
            let server = TestApi::new(count, move |request| match path(request) {
                "/v1/me" => (
                    200,
                    me(if wrong_identity {
                        "other-user"
                    } else {
                        SUBJECT
                    }),
                ),
                endpoint if endpoint.starts_with("/v1/accounts?") => (200, accounts(ACCOUNT, 1)),
                endpoint if endpoint.ends_with("/access") => {
                    let mut response = access("registration_required");
                    response["accountId"] = json!(OTHER);
                    (200, response)
                }
                _ => panic!("se intentó registrar un alcance ajeno"),
            });
            let config = APIConfig::parse(&server.url).unwrap();
            let http = APITransport::new(APIConfig::parse(&server.url).unwrap()).unwrap();
            let store = AuditStore::default();
            store.seed_device(&config);
            let service = engine(&config, &http, &store, &database);
            assert!(matches!(
                service
                    .activate(
                        (ISSUER, SUBJECT),
                        &account(),
                        &UuidV7Generator,
                        &SystemClock
                    )
                    .await,
                Err(ActivationFailure::IdentityMismatch)
            ));
            assert!(
                service
                    .cached_access((ISSUER, SUBJECT), &account())
                    .unwrap()
                    .is_none()
            );
            assert_intention(&database, &expected);
            server.finish();
        }
    });
}

#[test]
fn account_selection_reads_later_pages_and_rejects_missing_membership() {
    tauri::async_runtime::block_on(async {
        for visible in [true, false] {
            let db = Database::new();
            let database = db.open();
            let server = TestApi::new(if visible { 4 } else { 2 }, move |request| {
                match path(request) {
                    "/v1/me" => (200, me(SUBJECT)),
                    "/v1/accounts?page=1&shows=100" => {
                        if visible {
                            (200, accounts(OTHER, 2))
                        } else {
                            (200, json!({"items":[],"total":0}))
                        }
                    }
                    "/v1/accounts?page=2&shows=100" => (200, accounts(ACCOUNT, 2)),
                    endpoint if endpoint.ends_with("/access") => (200, access("active")),
                    _ => panic!("petición fuera de la cuenta visible"),
                }
            });
            let config = APIConfig::parse(&server.url).unwrap();
            let http = APITransport::new(APIConfig::parse(&server.url).unwrap()).unwrap();
            let store = AuditStore::default();
            store.seed_device(&config);
            let service = engine(&config, &http, &store, &database);
            let result = service
                .activate(
                    (ISSUER, SUBJECT),
                    &account(),
                    &UuidV7Generator,
                    &SystemClock,
                )
                .await;
            if visible {
                assert!(result.unwrap().allows_offline("RegisterPatient"));
            } else {
                assert!(matches!(result, Err(ActivationFailure::AccountUnavailable)));
            }
            server.finish();
        }
    });
}

#[test]
fn logout_during_activation_reports_busy_and_does_not_remove_the_token() {
    tauri::async_runtime::block_on(async {
        let db = Database::new();
        let database = db.open();
        let store = Arc::new(AuditStore::default());
        let secrets = store.clone();
        let server = TestApi::new(3, move |request| match path(request) {
            "/v1/me" => {
                let host = request
                    .lines()
                    .filter_map(|line| line.split_once(':'))
                    .find(|(name, _)| name.eq_ignore_ascii_case("host"))
                    .unwrap()
                    .1
                    .trim();
                let config = APIConfig::parse(&format!("http://{host}/")).unwrap();
                let credentials = DeviceCredentials {
                    config: &config,
                    profile: "test-profile",
                    identity: (ISSUER, SUBJECT),
                    secrets: &*secrets,
                };
                assert!(matches!(credentials.forget(), Err(CredentialFailure::Busy)));

                (200, me(SUBJECT))
            }
            endpoint if endpoint.starts_with("/v1/accounts?") => (200, accounts(ACCOUNT, 1)),
            endpoint if endpoint.ends_with("/access") => (200, access("active")),
            _ => panic!("petición inesperada"),
        });
        let config = APIConfig::parse(&server.url).unwrap();
        let http = APITransport::new(APIConfig::parse(&server.url).unwrap()).unwrap();
        store.seed_device(&config);
        let service = engine(&config, &http, &store, &database);
        assert_eq!(
            service
                .activate(
                    (ISSUER, SUBJECT),
                    &account(),
                    &UuidV7Generator,
                    &SystemClock
                )
                .await
                .unwrap()
                .status,
            AccessStatus::Active
        );
        service.logout((ISSUER, SUBJECT)).unwrap();
        assert!(
            store
                .read(&AuditStore::token_key(&config))
                .unwrap()
                .is_none()
        );
        server.finish();
    });
}

#[test]
#[ignore = "requires development API, native secret store, credentials and an account ID"]
fn manual_c02_activation_and_local_logout() {
    tauri::async_runtime::block_on(async {
        use crate::{
            components::identity::api::{NativeLoginOutcome, NativeLoginRequest},
            platform::secrets::NativeSecretStore,
        };
        let config = APIConfig::from_environment().unwrap();
        let account = AccountId::try_from(
            std::env::var("NIGHTINGALE_TEST_ACCOUNT_ID")
                .expect("falta el ID no secreto de la cuenta de desarrollo"),
        )
        .unwrap();
        let identifier = std::env::var("NIGHTINGALE_TEST_IDENTIFIER")
            .expect("falta el identificador de la cuenta de desarrollo");
        let password = Secret::new(
            std::env::var("NIGHTINGALE_TEST_PASSWORD")
                .expect("falta la contraseña de la cuenta de desarrollo"),
        )
        .unwrap();
        let http =
            APITransport::new(APIConfig::parse(config.base_url().as_str()).unwrap()).unwrap();
        let NativeLoginOutcome::Authenticated {
            oidc_issuer,
            oidc_subject,
            credential,
            ..
        } = IdentityAPI(&http)
            .login_with_credentials(&NativeLoginRequest {
                identifier,
                password,
                device_name: "Nightingale manual C02".into(),
                client_version: config.client_version().into(),
                local_schema_version: 34,
            })
            .await
            .unwrap()
            .value
        else {
            panic!("manual_c02_activation_and_local_logout requiere usuario sin MFA");
        };
        let db = Database::new();
        let database = db.open();
        let store = NativeSecretStore;
        let profile = format!("manual-c02-{}", uuid::Uuid::now_v7());
        let saved = DeviceCredentials {
            config: &config,
            profile: &profile,
            identity: (&oidc_issuer, &oidc_subject),
            secrets: &store,
        }
        .save_issued(credential)
        .unwrap();
        drop(saved);
        let service = AccountActivation {
            config: &config,
            profile: &profile,
            http: &http,
            secrets: &store,
            database: &database,
        };
        let result = service
            .activate(
                (&oidc_issuer, &oidc_subject),
                &account,
                &UuidV7Generator,
                &SystemClock,
            )
            .await;
        let cleanup = service.logout((&oidc_issuer, &oidc_subject));
        cleanup.unwrap();
        let access = result.unwrap();
        assert_eq!(access.status, AccessStatus::Active);
        println!(
            "Dispositivo de desarrollo creado: {}",
            access.context.device_id.as_str()
        );
        assert!(
            service
                .cached_access((&oidc_issuer, &oidc_subject), &account)
                .unwrap()
                .is_none()
        );
        // Only the device ID is printed. The server device remains for manual review.
    });
}

#[test]
fn legacy_missing_or_incomplete_clinical_access_stays_ungranted_for_twelve_sections() {
    use crate::components::identity::domain::{
        AccessRole, AccessStatus, AccountAccess, ClinicalPermissions,
    };
    use crate::components::identity::repository::{AccessStore, SqliteAccessStore};
    use crate::shared_kernel::id::{AccountId, DeviceId, UserId};

    let mut connection = crate::platform::sqlite::open(std::path::Path::new(":memory:")).unwrap();
    let account = AccountId::try_from(ACCOUNT.to_owned()).unwrap();
    let user = UserId::try_from(USER.to_owned()).unwrap();
    let device = DeviceId::try_from(DEVICE.to_owned()).unwrap();
    let legacy_eight = serde_json::json!({
        "clinicalProfile":"read_write","conditions":"read_write","allergies":"read_write",
        "encounters":"read_write","notes":"read_write","measurements":"read_write",
        "immunizations":"read_write","antecedents":"read_write"
    })
    .to_string();

    for (label, stored) in [("missing", None), ("incomplete-legacy", Some(legacy_eight))] {
        connection
            .execute(
                "INSERT INTO identity_account_access (account_id,user_id,device_id,role,status,permission_epoch,allowed_actions,clinical_permissions,checked_at)
                 VALUES (?1,?2,?3,'owner','active',1,'[]',?4,1)
                 ON CONFLICT (account_id,user_id,device_id) DO UPDATE SET clinical_permissions=excluded.clinical_permissions",
                rusqlite::params![ACCOUNT, USER, DEVICE, stored],
            )
            .unwrap();

        let access = SqliteAccessStore
            .access(&connection, &account, &user, &device)
            .unwrap()
            .unwrap_or_else(|| panic!("{label} access row must still load"));
        assert_eq!(access.status, AccessStatus::Active, "{label}");
        assert!(
            access.clinical_permissions.is_none(),
            "{label} access must stay ungranted"
        );
        for section in [
            ClinicalSection::ClinicalProfile,
            ClinicalSection::Conditions,
            ClinicalSection::Allergies,
            ClinicalSection::Encounters,
            ClinicalSection::Notes,
            ClinicalSection::Measurements,
            ClinicalSection::Immunizations,
            ClinicalSection::Antecedents,
            ClinicalSection::CarePlans,
            ClinicalSection::DeclaredMedications,
            ClinicalSection::DiagnosticReports,
            ClinicalSection::SpecialtyTemplates,
        ] {
            assert_eq!(
                access.clinical_level(section),
                ClinicalLevel::None,
                "{label} {section:?}"
            );
        }
    }

    // A complete twelve-scope response grants exactly what it states.
    let complete = AccountAccess {
        context: serde_json::from_value(serde_json::json!({
            "accountId":ACCOUNT,"userId":USER,"deviceId":DEVICE,"permissionEpoch":2
        }))
        .unwrap(),
        role: AccessRole::Owner,
        status: AccessStatus::Active,
        allowed_actions: vec![],
        clinical_permissions: Some(
            serde_json::from_value::<ClinicalPermissions>(serde_json::json!({
                "clinicalProfile":"none","conditions":"none","allergies":"none",
                "encounters":"none","notes":"none","measurements":"none",
                "immunizations":"none","antecedents":"none",
                "carePlans":"read","declaredMedications":"none",
                "diagnosticReports":"none","specialtyTemplates":"read_write"
            }))
            .unwrap(),
        ),
        clinical_document_permissions: Some(
            serde_json::from_value(serde_json::json!({
                "clinicalDocumentsRead":"granted","clinicalDocumentsDraft":"none"
            }))
            .unwrap(),
        ),
        inventory_permissions: None,
        billing_permissions: None,
        checked_at_millis: 2,
    };
    let tx = connection.transaction().unwrap();
    SqliteAccessStore.save_access(&tx, &complete).unwrap();
    tx.commit().unwrap();
    let access = SqliteAccessStore
        .access(&connection, &account, &user, &device)
        .unwrap()
        .unwrap();
    assert_eq!(
        access.clinical_level(ClinicalSection::CarePlans),
        ClinicalLevel::Read
    );
    assert_eq!(
        access.clinical_level(ClinicalSection::SpecialtyTemplates),
        ClinicalLevel::ReadWrite
    );
    assert_eq!(
        access.clinical_level(ClinicalSection::DeclaredMedications),
        ClinicalLevel::None
    );
    assert!(access.can_read_clinical_documents());
    assert!(!access.can_draft_clinical_documents());

    // Denial clears cached clinical document permissions too.
    let tx = connection.transaction().unwrap();
    SqliteAccessStore
        .deny_cached_access(&tx, &user, &device, Some(&account))
        .unwrap();
    tx.commit().unwrap();
    let denied = SqliteAccessStore
        .access(&connection, &account, &user, &device)
        .unwrap()
        .unwrap();
    assert!(denied.clinical_document_permissions.is_none());
    assert!(!denied.can_read_clinical_documents());
    assert!(!denied.can_draft_clinical_documents());
}

#[test]
fn device_credentials_clear_issuing_on_400_and_503_and_require_recovery_on_500() {
    use crate::components::identity::api::DeviceRegistration;

    tauri::async_runtime::block_on(async {
        let registration = DeviceRegistration {
            device_name: "Equipo de prueba".into(),
            client_version: "0.1.0".into(),
            local_schema_version: 1,
        };
        let oidc = Secret::new(OIDC_TOKEN.into()).unwrap();

        // 400 and 503 clear Issuing so the next attempt can retry cleanly.
        for status in [400u16, 503u16] {
            let calls = Arc::new(AtomicUsize::new(0));
            let calls_clone = calls.clone();
            let server = TestApi::new(2, move |_| {
                let n = calls_clone.fetch_add(1, Ordering::SeqCst);
                if n == 0 {
                    (
                        status,
                        json!({"code":"TEMPORARY_FAILURE","message":"fallo","correlationId":CORRELATION,"details":[]}),
                    )
                } else {
                    (201, issue())
                }
            });
            let config = APIConfig::parse(&server.url).unwrap();
            let http = APITransport::new(APIConfig::parse(&server.url).unwrap()).unwrap();
            let store = MemorySecretStore::default();
            let creds = DeviceCredentials {
                config: &config,
                profile: "test-profile",
                identity: (ISSUER, SUBJECT),
                secrets: &store,
            };

            let first = creds.ensure(&http, &oidc, &registration).await;
            assert!(
                matches!(first, Err(CredentialFailure::Remote(ref e)) if e.status == Some(status))
            );
            assert!(creds.load().unwrap().is_none());

            let second = creds.ensure(&http, &oidc, &registration).await.unwrap();
            assert_eq!(second.device_id.as_str(), DEVICE);
            server.finish();
        }

        // 500 (not 4xx or 503) leaves Issuing in place and requires recovery.
        let server = TestApi::new(1, |_| {
            (
                500,
                json!({"code":"INTERNAL_ERROR","message":"error","correlationId":CORRELATION,"details":[]}),
            )
        });
        let config = APIConfig::parse(&server.url).unwrap();
        let http = APITransport::new(APIConfig::parse(&server.url).unwrap()).unwrap();
        let store = MemorySecretStore::default();
        let creds = DeviceCredentials {
            config: &config,
            profile: "test-profile",
            identity: (ISSUER, SUBJECT),
            secrets: &store,
        };
        let err = creds.ensure(&http, &oidc, &registration).await;
        assert!(matches!(err, Err(CredentialFailure::Remote(ref e)) if e.status == Some(500)));
        assert!(matches!(
            creds.load(),
            Err(CredentialFailure::RecoveryRequired)
        ));
        assert!(matches!(
            creds.ensure(&http, &oidc, &registration).await,
            Err(CredentialFailure::RecoveryRequired)
        ));
        server.finish();
    });
}
