use crate::components::devices::activation::DeviceCredentials;
use crate::components::identity::{
    api::InvitationAcceptanceStatus,
    application::AccountActivation,
    desktop::{
        LoginCommandResult, LoginFlowContext, PendingMfa, RegisterCredentialsInput,
        accept_invitation_flow, complete_mfa_flow, list_own_invitations_flow,
        login_with_credentials_flow, register_with_credentials_flow,
    },
    domain::AccessStatus,
    repository::{AccessStore, SqliteAccessStore},
};
use crate::platform::{
    config::APIConfig, http::APITransport, secrets::testing::MemorySecretStore, test_api::TestApi,
};
use crate::shared_kernel::{ErrorCode, SystemClock, UuidV7Generator, id::AccountId};
use rusqlite::Connection;
use serde_json::{Value, json};
use std::{fs, path::PathBuf, sync::Mutex};

const ACCOUNT: &str = "019a1234-0000-7000-8000-000000000001";
const USER: &str = "019a1234-0000-7000-8000-000000000002";
const DEVICE: &str = "019a1234-0000-7000-8000-000000000003";
const DEVICE_ALT: &str = "019a1234-0000-7000-8000-000000000008";
const TOKEN_ID: &str = "019a1234-0000-7000-8000-000000000004";
const CORRELATION: &str = "019a1234-0000-7000-8000-000000000009";
const ISSUER: &str = "https://localhost:19443/application/o/nightingale-test/";
const SUBJECT: &str = "uid-owner-1";
const PASSWORD: &str = "Fixture-Secret-Password-2026!";
const DEVICE_TOKEN: &str = "ngt_019c6000.native_secret_token";
const DEVICE_TOKEN_ALT: &str = "ngt_019c6000.rotated_secret_token";

struct Database(PathBuf);

impl Database {
    fn new() -> Self {
        Self(std::env::temp_dir().join(format!(
            "nightingale-native-login-{}.sqlite",
            uuid::Uuid::now_v7()
        )))
    }

    fn open(&self) -> Mutex<Connection> {
        Mutex::new(crate::platform::sqlite::open(&self.0).unwrap())
    }
}

impl Drop for Database {
    fn drop(&mut self) {
        if self.0.exists() {
            let _ = fs::remove_file(&self.0);
        }
    }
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

fn authenticated_body(device_id: &str, token: &str) -> Value {
    json!({
        "status": "authenticated",
        "oidcIssuer": ISSUER,
        "oidcSubject": SUBJECT,
        "displayName": "Dra. Elena Arias",
        "credential": {
            "tokenType": "Bearer",
            "accessToken": token,
            "tokenId": TOKEN_ID,
            "deviceId": device_id,
            "userId": USER,
            "issuedAt": "2026-12-18T12:00:00Z"
        }
    })
}

fn me_body(subject: &str, status: &str) -> Value {
    json!({
        "userId": USER,
        "status": status,
        "displayName": "Dra. Elena Arias",
        "oidcIssuer": ISSUER,
        "oidcSubject": subject,
        "accounts": {"items": [], "total": 0}
    })
}

fn accounts_body() -> Value {
    json!({
        "items": [{"id": ACCOUNT, "displayName": "Consulta Central", "role": "owner", "status": "active"}],
        "total": 1
    })
}

#[test]
fn direct_login_saves_issued_credential_before_me_persists_context_and_lists_accounts() {
    tauri::async_runtime::block_on(async {
        let db = Database::new();
        let database = db.open();
        let secrets = std::sync::Arc::new(MemorySecretStore::default());
        let secrets_for_server = secrets.clone();
        let server = TestApi::new(3, move |request| match path(request) {
            "/v1/auth/login" => {
                let req_body = body(request);
                assert_eq!(req_body["identifier"], "owner@clinic.test");
                assert_eq!(req_body["password"], PASSWORD);
                assert_eq!(req_body["localSchemaVersion"], 34);
                (201, authenticated_body(DEVICE, DEVICE_TOKEN))
            }
            "/v1/me" => {
                assert!(
                    request
                        .to_ascii_lowercase()
                        .contains(&format!("authorization: bearer {DEVICE_TOKEN}"))
                );
                let host = request
                    .lines()
                    .filter_map(|line| line.split_once(':'))
                    .find(|(name, _)| name.eq_ignore_ascii_case("host"))
                    .unwrap()
                    .1
                    .trim();
                let cfg = APIConfig::parse(&format!("http://{host}/")).unwrap();
                let saved = DeviceCredentials {
                    config: &cfg,
                    profile: "native-login-test",
                    identity: (ISSUER, SUBJECT),
                    secrets: &*secrets_for_server,
                }
                .load()
                .unwrap()
                .expect("la credencial debe persistirse antes de GET /v1/me");
                assert_eq!(saved.token.expose(), DEVICE_TOKEN);
                (200, me_body(SUBJECT, "active"))
            }
            endpoint if endpoint.starts_with("/v1/accounts?") => (200, accounts_body()),
            other => panic!("ruta inesperada: {other}"),
        });

        let config = APIConfig::parse(&server.url).unwrap();
        let http = APITransport::new(APIConfig::parse(&server.url).unwrap()).unwrap();
        let pending_mfa: Mutex<Option<PendingMfa>> = Mutex::new(None);
        let pending_identity = Mutex::new(None);

        let ctx = LoginFlowContext {
            config: &config,
            profile: "native-login-test",
            http: &http,
            secrets: &*secrets,
            database: &database,
            pending_mfa: &pending_mfa,
            pending_identity: &pending_identity,
        };
        let success =
            login_with_credentials_flow(&ctx, "  owner@clinic.test  ".into(), PASSWORD.into())
                .await
                .unwrap();

        match success.result {
            LoginCommandResult::Authenticated {
                display_name,
                accounts,
            } => {
                assert_eq!(display_name, "Dra. Elena Arias");
                assert_eq!(accounts.len(), 1);
                assert_eq!(accounts[0].id.as_str(), ACCOUNT);
            }
            LoginCommandResult::MfaRequired { .. } => panic!("se esperaba Authenticated"),
        }

        assert!(pending_mfa.lock().unwrap().is_none());
        assert!(pending_identity.lock().unwrap().is_none());
        let saved_ctx = SqliteAccessStore
            .context(&database.lock().unwrap())
            .unwrap()
            .unwrap();
        assert_eq!(saved_ctx.issuer, ISSUER);
        assert_eq!(saved_ctx.subject, SUBJECT);
        assert_eq!(saved_ctx.user_id.as_str(), USER);
        assert!(saved_ctx.selected_account_id.is_none());

        drop(database);
        let bytes = fs::read(&db.0).unwrap();
        for forbidden in [PASSWORD, DEVICE_TOKEN] {
            assert!(
                !bytes
                    .windows(forbidden.len())
                    .any(|w| w == forbidden.as_bytes())
            );
        }
        server.finish();
    });
}

#[test]
fn mfa_two_step_flow_completes_without_retaining_password() {
    tauri::async_runtime::block_on(async {
        let db = Database::new();
        let database = db.open();
        let secrets = MemorySecretStore::default();
        let server = TestApi::new(4, move |request| match path(request) {
            "/v1/auth/login" => (
                202,
                json!({
                    "status": "mfa_required",
                    "challengeId": "chal-totp-01",
                    "methods": ["totp"],
                    "expiresAt": "2026-12-18T12:05:00Z"
                }),
            ),
            "/v1/auth/login/mfa" => {
                let raw_lower = request.to_ascii_lowercase();
                assert!(!raw_lower.contains(&PASSWORD.to_ascii_lowercase()));
                let req_body = body(request);
                assert_eq!(req_body["challengeId"], "chal-totp-01");
                assert_eq!(req_body["code"], "654321");
                (201, authenticated_body(DEVICE, DEVICE_TOKEN))
            }
            "/v1/me" => (200, me_body(SUBJECT, "active")),
            endpoint if endpoint.starts_with("/v1/accounts?") => (200, accounts_body()),
            other => panic!("ruta inesperada: {other}"),
        });

        let config = APIConfig::parse(&server.url).unwrap();
        let http = APITransport::new(APIConfig::parse(&server.url).unwrap()).unwrap();
        let pending_mfa: Mutex<Option<PendingMfa>> = Mutex::new(None);
        let pending_identity = Mutex::new(None);

        let ctx = LoginFlowContext {
            config: &config,
            profile: "native-mfa-test",
            http: &http,
            secrets: &secrets,
            database: &database,
            pending_mfa: &pending_mfa,
            pending_identity: &pending_identity,
        };
        let step1 = login_with_credentials_flow(&ctx, "owner@clinic.test".into(), PASSWORD.into())
            .await
            .unwrap();

        assert!(matches!(
            step1.result,
            LoginCommandResult::MfaRequired { ref methods, .. } if methods == &vec!["totp".to_owned()]
        ));
        assert!(step1.authenticated.is_none());
        assert_eq!(
            pending_mfa.lock().unwrap().as_ref().unwrap().challenge_id,
            "chal-totp-01"
        );
        assert!(
            SqliteAccessStore
                .context(&database.lock().unwrap())
                .unwrap()
                .is_none()
        );

        let step2 = complete_mfa_flow(&ctx, " 654321 ".into()).await.unwrap();

        assert!(matches!(
            step2.result,
            LoginCommandResult::Authenticated { ref accounts, .. } if accounts.len() == 1
        ));
        assert!(step2.authenticated.is_some());
        assert!(pending_mfa.lock().unwrap().is_none());
        assert!(
            SqliteAccessStore
                .context(&database.lock().unwrap())
                .unwrap()
                .is_some()
        );

        drop(database);
        let bytes = fs::read(&db.0).unwrap();
        for forbidden in [PASSWORD, DEVICE_TOKEN] {
            assert!(
                !bytes
                    .windows(forbidden.len())
                    .any(|w| w == forbidden.as_bytes())
            );
        }
        server.finish();
    });
}

#[test]
fn auth_errors_and_mfa_challenge_lifecycle_map_safely() {
    tauri::async_runtime::block_on(async {
        let db = Database::new();
        let database = db.open();
        let secrets = MemorySecretStore::default();
        let pending_mfa: Mutex<Option<PendingMfa>> = Mutex::new(None);
        let pending_identity = Mutex::new(None);

        let server = TestApi::new(5, move |request| match path(request) {
            "/v1/auth/login" => {
                let id = body(request)["identifier"].as_str().unwrap().to_owned();
                match id.as_str() {
                    "u401" => (
                        401,
                        json!({"code":"AUTHENTICATION_REQUIRED","message":PASSWORD,"correlationId":CORRELATION}),
                    ),
                    "u403" => (
                        403,
                        json!({"code":"PERMISSION_DENIED","message":"forbidden","correlationId":CORRELATION}),
                    ),
                    "u429" => (
                        429,
                        json!({"code":"CONNECTION_LIMIT","message":"rate","correlationId":CORRELATION}),
                    ),
                    "u503" => (
                        503,
                        json!({"code":"DEPENDENCY_UNAVAILABLE","message":"authentik down","correlationId":CORRELATION}),
                    ),
                    _ => unreachable!(),
                }
            }
            "/v1/auth/login/mfa" => (
                401,
                json!({"code":"AUTHENTICATION_REQUIRED","message":"bad totp","correlationId":CORRELATION}),
            ),
            other => panic!("ruta inesperada: {other}"),
        });

        let config = APIConfig::parse(&server.url).unwrap();
        let http = APITransport::new(APIConfig::parse(&server.url).unwrap()).unwrap();

        let ctx = LoginFlowContext {
            config: &config,
            profile: "native-err-test",
            http: &http,
            secrets: &secrets,
            database: &database,
            pending_mfa: &pending_mfa,
            pending_identity: &pending_identity,
        };

        // Empty identifier / password fail locally without HTTP.
        let empty = login_with_credentials_flow(&ctx, "   ".into(), PASSWORD.into())
            .await
            .err()
            .unwrap();
        assert_eq!(empty.code, ErrorCode::ValidationError);

        for (user, expected_code) in [
            ("u401", ErrorCode::ValidationError),
            ("u403", ErrorCode::ValidationError),
            ("u429", ErrorCode::TemporaryFailure),
            ("u503", ErrorCode::TemporaryFailure),
        ] {
            let err = login_with_credentials_flow(&ctx, user.into(), PASSWORD.into())
                .await
                .err()
                .unwrap();
            assert_eq!(err.code, expected_code, "user {user}");
            assert!(!err.message.contains(PASSWORD));
        }

        // MFA 401 consumes pending_mfa because the API challenge is single-use.
        *pending_mfa.lock().unwrap() = Some(PendingMfa {
            challenge_id: "chal-single-use".into(),
        });
        let mfa_err = complete_mfa_flow(&ctx, "000000".into())
            .await
            .err()
            .unwrap();
        assert_eq!(mfa_err.code, ErrorCode::ValidationError);
        assert!(pending_mfa.lock().unwrap().is_none());

        server.finish();

        // Transport failure (no HTTP status) preserves pending_mfa for retry.
        *pending_mfa.lock().unwrap() = Some(PendingMfa {
            challenge_id: "chal-retry".into(),
        });
        let net_err = complete_mfa_flow(&ctx, "123456".into())
            .await
            .err()
            .unwrap();
        assert_eq!(net_err.code, ErrorCode::TemporaryFailure);
        assert_eq!(
            pending_mfa.lock().unwrap().as_ref().unwrap().challenge_id,
            "chal-retry"
        );
    });
}

#[test]
fn me_failures_handle_credential_retention_and_cleanup_correctly() {
    tauri::async_runtime::block_on(async {
        // 1) Transient 503 on GET /v1/me preserves persisted credential & pending_identity;
        //    retrying login rotates to the new device cleanly without orphaned secrets.
        {
            let db = Database::new();
            let database = db.open();
            let secrets = MemorySecretStore::default();
            let pending_mfa: Mutex<Option<PendingMfa>> = Mutex::new(None);
            let pending_identity = Mutex::new(None);
            let calls = std::sync::Arc::new(std::sync::atomic::AtomicUsize::new(0));
            let c2 = calls.clone();
            let server = TestApi::new(5, move |request| match path(request) {
                "/v1/auth/login" => {
                    let n = c2.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
                    if n == 0 {
                        (201, authenticated_body(DEVICE, DEVICE_TOKEN))
                    } else {
                        (201, authenticated_body(DEVICE_ALT, DEVICE_TOKEN_ALT))
                    }
                }
                "/v1/me" => {
                    if calls.load(std::sync::atomic::Ordering::SeqCst) == 1 {
                        (
                            503,
                            json!({"code":"DEPENDENCY_UNAVAILABLE","message":"blip","correlationId":CORRELATION}),
                        )
                    } else {
                        (200, me_body(SUBJECT, "active"))
                    }
                }
                endpoint if endpoint.starts_with("/v1/accounts?") => (200, accounts_body()),
                other => panic!("ruta inesperada: {other}"),
            });
            let config = APIConfig::parse(&server.url).unwrap();
            let http = APITransport::new(APIConfig::parse(&server.url).unwrap()).unwrap();

            let ctx = LoginFlowContext {
                config: &config,
                profile: "native-me-retry",
                http: &http,
                secrets: &secrets,
                database: &database,
                pending_mfa: &pending_mfa,
                pending_identity: &pending_identity,
            };
            let first =
                login_with_credentials_flow(&ctx, "owner@clinic.test".into(), PASSWORD.into())
                    .await;
            assert_eq!(first.err().unwrap().code, ErrorCode::TemporaryFailure);
            assert!(pending_identity.lock().unwrap().is_some());
            assert_eq!(
                DeviceCredentials {
                    config: &config,
                    profile: "native-me-retry",
                    identity: (ISSUER, SUBJECT),
                    secrets: &secrets,
                }
                .load()
                .unwrap()
                .unwrap()
                .token
                .expose(),
                DEVICE_TOKEN
            );

            // Second login replaces credential and cleans old device key.
            let second =
                login_with_credentials_flow(&ctx, "owner@clinic.test".into(), PASSWORD.into())
                    .await;
            assert!(second.is_ok());
            let loaded = DeviceCredentials {
                config: &config,
                profile: "native-me-retry",
                identity: (ISSUER, SUBJECT),
                secrets: &secrets,
            }
            .load()
            .unwrap()
            .unwrap();
            assert_eq!(loaded.device_id.as_str(), DEVICE_ALT);
            assert_eq!(loaded.token.expose(), DEVICE_TOKEN_ALT);
            assert!(pending_identity.lock().unwrap().is_none());
            server.finish();
        }

        // 2) Inactive user or 401 on GET /v1/me forgets the issued credential cleanly.
        for inactive in [false, true] {
            let db = Database::new();
            let database = db.open();
            let secrets = MemorySecretStore::default();
            let pending_mfa: Mutex<Option<PendingMfa>> = Mutex::new(None);
            let pending_identity = Mutex::new(None);
            let server = TestApi::new(2, move |request| match path(request) {
                "/v1/auth/login" => (201, authenticated_body(DEVICE, DEVICE_TOKEN)),
                "/v1/me" => {
                    if inactive {
                        (200, me_body(SUBJECT, "inactive"))
                    } else {
                        (
                            401,
                            json!({"code":"AUTHENTICATION_REQUIRED","message":"revoked","correlationId":CORRELATION}),
                        )
                    }
                }
                other => panic!("ruta inesperada: {other}"),
            });
            let config = APIConfig::parse(&server.url).unwrap();
            let http = APITransport::new(APIConfig::parse(&server.url).unwrap()).unwrap();

            let ctx = LoginFlowContext {
                config: &config,
                profile: "native-me-forget",
                http: &http,
                secrets: &secrets,
                database: &database,
                pending_mfa: &pending_mfa,
                pending_identity: &pending_identity,
            };
            let err =
                login_with_credentials_flow(&ctx, "owner@clinic.test".into(), PASSWORD.into())
                    .await
                    .err()
                    .unwrap();
            assert_eq!(err.code, ErrorCode::ValidationError);
            assert!(pending_identity.lock().unwrap().is_none());
            assert!(
                DeviceCredentials {
                    config: &config,
                    profile: "native-me-forget",
                    identity: (ISSUER, SUBJECT),
                    secrets: &secrets,
                }
                .load()
                .unwrap()
                .is_none()
            );
            assert!(
                SqliteAccessStore
                    .context(&database.lock().unwrap())
                    .unwrap()
                    .is_none()
            );
            server.finish();
        }
    });
}

#[test]
fn login_activate_offline_reopen_and_logout_lifecycle() {
    tauri::async_runtime::block_on(async {
        let db = Database::new();
        let database = db.open();
        let secrets = MemorySecretStore::default();
        let pending_mfa: Mutex<Option<PendingMfa>> = Mutex::new(None);
        let pending_identity = Mutex::new(None);
        let account_id = AccountId::try_from(ACCOUNT.to_owned()).unwrap();

        let server = TestApi::new(6, move |request| match path(request) {
            "/v1/auth/login" => (201, authenticated_body(DEVICE, DEVICE_TOKEN)),
            "/v1/me" => (200, me_body(SUBJECT, "active")),
            endpoint if endpoint.starts_with("/v1/accounts?") => (200, accounts_body()),
            endpoint if endpoint.ends_with("/access") => (
                200,
                json!({
                    "accountId": ACCOUNT,
                    "userId": USER,
                    "deviceId": DEVICE,
                    "role": "owner",
                    "status": "active",
                    "permissionEpoch": 1,
                    "allowedActions": ["RegisterPatient"],
                    "clinicalPermissions": {
                        "clinicalProfile":"read_write","conditions":"read_write","allergies":"read_write",
                        "encounters":"read_write","notes":"read_write","measurements":"read_write",
                        "immunizations":"read_write","antecedents":"read_write",
                        "carePlans":"read_write","declaredMedications":"read_write",
                        "diagnosticReports":"read_write","specialtyTemplates":"read_write"
                    }
                }),
            ),
            other => panic!("ruta inesperada: {other}"),
        });

        let config = APIConfig::parse(&server.url).unwrap();
        let http = APITransport::new(APIConfig::parse(&server.url).unwrap()).unwrap();

        let ctx = LoginFlowContext {
            config: &config,
            profile: "native-e2e-profile",
            http: &http,
            secrets: &secrets,
            database: &database,
            pending_mfa: &pending_mfa,
            pending_identity: &pending_identity,
        };
        login_with_credentials_flow(&ctx, "owner@clinic.test".into(), PASSWORD.into())
            .await
            .unwrap();

        // Already signed in rejects another login.
        let duplicate =
            login_with_credentials_flow(&ctx, "owner@clinic.test".into(), PASSWORD.into())
                .await
                .err()
                .unwrap();
        assert_eq!(duplicate.code, ErrorCode::ValidationError);

        let activation = AccountActivation {
            config: &config,
            profile: "native-e2e-profile",
            http: &http,
            secrets: &secrets,
            database: &database,
        };
        let access = activation
            .activate(
                (ISSUER, SUBJECT),
                &account_id,
                &UuidV7Generator,
                &SystemClock,
            )
            .await
            .unwrap();
        assert_eq!(access.status, AccessStatus::Active);
        assert!(access.allows_offline("RegisterPatient"));
        server.finish();

        // Reopen SQLite offline (no HTTP server): cached_access still grants offline work.
        drop(database);
        let reopened_db = db.open();
        let offline_service = AccountActivation {
            config: &config,
            profile: "native-e2e-profile",
            http: &http,
            secrets: &secrets,
            database: &reopened_db,
        };
        let cached = offline_service
            .cached_access((ISSUER, SUBJECT), &account_id)
            .unwrap()
            .unwrap();
        assert!(cached.allows_offline("RegisterPatient"));

        offline_service.logout((ISSUER, SUBJECT)).unwrap();
        assert!(
            offline_service
                .cached_access((ISSUER, SUBJECT), &account_id)
                .unwrap()
                .is_none()
        );
        assert!(
            SqliteAccessStore
                .context(&reopened_db.lock().unwrap())
                .unwrap()
                .is_none()
        );
    });
}

#[test]
fn register_saves_issued_credential_before_me_persists_context_and_never_stores_password() {
    tauri::async_runtime::block_on(async {
        let db = Database::new();
        let database = db.open();
        let secrets = std::sync::Arc::new(MemorySecretStore::default());
        let secrets_for_server = secrets.clone();
        let server = TestApi::new(3, move |request| match path(request) {
            "/v1/auth/register" => {
                assert!(
                    !request.to_ascii_lowercase().contains("authorization:"),
                    "register must not send Authorization header"
                );
                let req_body = body(request);
                assert_eq!(req_body["fullName"], "Dra. Elena Arias");
                assert_eq!(req_body["email"], "elena.arias@clinic.test");
                assert_eq!(req_body["username"], "elena.arias");
                assert_eq!(req_body["password"], PASSWORD);
                assert!(
                    req_body["deviceName"]
                        .as_str()
                        .is_some_and(|s| !s.is_empty())
                );
                assert!(
                    req_body["clientVersion"]
                        .as_str()
                        .is_some_and(|s| !s.is_empty())
                );
                assert!(req_body["localSchemaVersion"].as_i64().unwrap() >= 1);
                (201, authenticated_body(DEVICE, DEVICE_TOKEN))
            }
            "/v1/me" => {
                assert!(
                    request
                        .to_ascii_lowercase()
                        .contains(&format!("authorization: bearer {DEVICE_TOKEN}"))
                );
                let host = request
                    .lines()
                    .filter_map(|line| line.split_once(':'))
                    .find(|(name, _)| name.eq_ignore_ascii_case("host"))
                    .unwrap()
                    .1
                    .trim();
                let cfg = APIConfig::parse(&format!("http://{host}/")).unwrap();
                let saved = DeviceCredentials {
                    config: &cfg,
                    profile: "native-register-test",
                    identity: (ISSUER, SUBJECT),
                    secrets: &*secrets_for_server,
                }
                .load()
                .unwrap()
                .expect("la credencial debe persistirse antes de GET /v1/me");
                assert_eq!(saved.token.expose(), DEVICE_TOKEN);
                (200, me_body(SUBJECT, "active"))
            }
            endpoint if endpoint.starts_with("/v1/accounts?") => {
                (200, json!({"items": [], "total": 0}))
            }
            other => panic!("ruta inesperada: {other}"),
        });

        let config = APIConfig::parse(&server.url).unwrap();
        let http = APITransport::new(APIConfig::parse(&server.url).unwrap()).unwrap();
        let pending_mfa: Mutex<Option<PendingMfa>> = Mutex::new(None);
        let pending_identity = Mutex::new(None);

        let ctx = LoginFlowContext {
            config: &config,
            profile: "native-register-test",
            http: &http,
            secrets: &*secrets,
            database: &database,
            pending_mfa: &pending_mfa,
            pending_identity: &pending_identity,
        };
        let success = register_with_credentials_flow(
            &ctx,
            RegisterCredentialsInput {
                full_name: "  Dra. Elena Arias  ".into(),
                email: "  Elena.Arias@Clinic.Test  ".into(),
                username: "  Elena.Arias  ".into(),
                password: PASSWORD.into(),
            },
        )
        .await
        .unwrap();

        match success.result {
            LoginCommandResult::Authenticated {
                display_name,
                accounts,
            } => {
                assert_eq!(display_name, "Dra. Elena Arias");
                assert!(accounts.is_empty());
            }
            LoginCommandResult::MfaRequired { .. } => panic!("se esperaba Authenticated"),
        }

        assert!(pending_mfa.lock().unwrap().is_none());
        assert!(pending_identity.lock().unwrap().is_none());
        let saved_ctx = SqliteAccessStore
            .context(&database.lock().unwrap())
            .unwrap()
            .unwrap();
        assert_eq!(saved_ctx.user_id.as_str(), USER);
        assert!(saved_ctx.selected_account_id.is_none());

        drop(database);
        let bytes = fs::read(&db.0).unwrap();
        for forbidden in [PASSWORD, DEVICE_TOKEN] {
            assert!(
                !bytes
                    .windows(forbidden.len())
                    .any(|w| w == forbidden.as_bytes())
            );
        }
        server.finish();
    });
}

#[test]
fn register_maps_validation_409_422_429_retry_after_503_and_offline_safely() {
    tauri::async_runtime::block_on(async {
        let db = Database::new();
        let database = db.open();
        let secrets = MemorySecretStore::default();
        let pending_mfa: Mutex<Option<PendingMfa>> = Mutex::new(None);
        let pending_identity = Mutex::new(None);

        let server = TestApi::new_with_headers(4, move |request| match path(request) {
            "/v1/auth/register" => {
                let username = body(request)["username"].as_str().unwrap().to_owned();
                match username.as_str() {
                    "dup409" => (
                        409,
                        vec![],
                        json!({"code":"ALREADY_EXISTS","message":PASSWORD,"correlationId":CORRELATION}),
                    ),
                    "bad422" => (
                        422,
                        vec![],
                        json!({"code":"VALIDATION_ERROR","message":PASSWORD,"correlationId":CORRELATION}),
                    ),
                    "lim429" => (
                        429,
                        vec![("Retry-After".into(), "45".into())],
                        json!({"code":"CONNECTION_LIMIT","message":"rate","correlationId":CORRELATION}),
                    ),
                    "dep503" => (
                        503,
                        vec![],
                        json!({"code":"DEPENDENCY_UNAVAILABLE","message":"down","correlationId":CORRELATION}),
                    ),
                    _ => unreachable!(),
                }
            }
            other => panic!("ruta inesperada: {other}"),
        });

        let config = APIConfig::parse(&server.url).unwrap();
        let http = APITransport::new(APIConfig::parse(&server.url).unwrap()).unwrap();
        let ctx = LoginFlowContext {
            config: &config,
            profile: "native-register-err",
            http: &http,
            secrets: &secrets,
            database: &database,
            pending_mfa: &pending_mfa,
            pending_identity: &pending_identity,
        };

        // Local validation fails without hitting the server.
        for bad in [
            RegisterCredentialsInput {
                full_name: "Dra.\nElena".into(),
                email: "ok@clinic.test".into(),
                username: "valid_user".into(),
                password: PASSWORD.into(),
            },
            RegisterCredentialsInput {
                full_name: "Dra. Elena".into(),
                email: "bad..email@clinic.test".into(),
                username: "valid_user".into(),
                password: PASSWORD.into(),
            },
            RegisterCredentialsInput {
                full_name: "Dra. Elena".into(),
                email: "ok@clinic.test".into(),
                username: "valid_user".into(),
                password: "short".into(),
            },
        ] {
            let err = register_with_credentials_flow(&ctx, bad)
                .await
                .err()
                .unwrap();
            assert_eq!(err.code, ErrorCode::ValidationError);
        }

        for (username, expected_code, must_contain) in [
            ("dup409", ErrorCode::ValidationError, None),
            ("bad422", ErrorCode::ValidationError, None),
            ("lim429", ErrorCode::TemporaryFailure, Some("45")),
            ("dep503", ErrorCode::TemporaryFailure, None),
        ] {
            let err = register_with_credentials_flow(
                &ctx,
                RegisterCredentialsInput {
                    full_name: "Dra. Elena Arias".into(),
                    email: format!("{username}@clinic.test"),
                    username: username.into(),
                    password: PASSWORD.into(),
                },
            )
            .await
            .err()
            .unwrap();
            assert_eq!(err.code, expected_code, "case {username}");
            assert!(!err.message.contains(PASSWORD));
            if let Some(fragment) = must_contain {
                assert!(
                    err.message.contains(fragment),
                    "expected '{fragment}' in '{}'",
                    err.message
                );
            }
        }

        server.finish();

        // Offline / transport error maps to TemporaryFailure.
        let offline = register_with_credentials_flow(
            &ctx,
            RegisterCredentialsInput {
                full_name: "Dra. Elena Arias".into(),
                email: "offline@clinic.test".into(),
                username: "offline_user".into(),
                password: PASSWORD.into(),
            },
        )
        .await
        .err()
        .unwrap();
        assert_eq!(offline.code, ErrorCode::TemporaryFailure);
        assert!(!offline.message.contains(PASSWORD));
    });
}

#[test]
fn list_own_invitations_and_accept_invitation_flow_handle_display_name_uuid_v7_and_errors() {
    const INV_1: &str = "019a1234-0000-7000-8000-000000000051";
    const INV_2: &str = "019a1234-0000-7000-8000-000000000052";
    const INV_404: &str = "019a1234-0000-7000-8000-000000000053";
    const INV_409: &str = "019a1234-0000-7000-8000-000000000054";
    const INV_410: &str = "019a1234-0000-7000-8000-000000000055";
    const OWNER: &str = "019a1234-0000-7000-8000-000000000060";

    tauri::async_runtime::block_on(async {
        let server = TestApi::new(5, move |request| {
            let p = path(request);
            assert!(
                request
                    .to_ascii_lowercase()
                    .contains(&format!("authorization: bearer {DEVICE_TOKEN}"))
            );
            if p == "/v1/me/invitations?page=1&shows=100&status=pending" {
                (
                    200,
                    json!({
                        "items": [
                            {
                                "id": INV_1,
                                "accountId": ACCOUNT,
                                "accountDisplayName": "Consulta Central",
                                "inviteeUserId": USER,
                                "createdByUserId": OWNER,
                                "status": "pending",
                                "createdAt": "2026-12-21T10:00:00Z",
                                "updatedAt": "2026-12-21T10:00:00Z",
                                "expiresAt": "2026-12-28T10:00:00Z",
                                "acceptedAt": null,
                                "version": 1
                            },
                            {
                                "id": INV_2,
                                "accountId": ACCOUNT,
                                "inviteeUserId": USER,
                                "createdByUserId": OWNER,
                                "status": "pending",
                                "createdAt": "2026-12-21T11:00:00Z",
                                "updatedAt": "2026-12-21T11:00:00Z",
                                "expiresAt": "2026-12-28T11:00:00Z",
                                "version": 1
                            }
                        ],
                        "total": 2
                    }),
                )
            } else if p == format!("/v1/me/invitations/{INV_1}/accept") {
                let op_id = body(request)["operationId"].as_str().unwrap().to_owned();
                crate::shared_kernel::id::canonical_uuid_v7(&op_id)
                    .expect("operationId must be canonical UUIDv7");
                (
                    200,
                    json!({
                        "operationId": op_id,
                        "status": "accepted",
                        "invitationId": INV_1,
                        "accountId": ACCOUNT,
                        "membershipVersion": 1
                    }),
                )
            } else if p == format!("/v1/me/invitations/{INV_404}/accept") {
                (
                    404,
                    json!({"code":"NOT_FOUND","message":"missing","correlationId":CORRELATION}),
                )
            } else if p == format!("/v1/me/invitations/{INV_409}/accept") {
                (
                    409,
                    json!({"code":"INVALID_STATE_TRANSITION","message":"used","correlationId":CORRELATION}),
                )
            } else if p == format!("/v1/me/invitations/{INV_410}/accept") {
                (
                    410,
                    json!({"code":"RESULT_EXPIRED","message":"expired","correlationId":CORRELATION}),
                )
            } else {
                panic!("ruta inesperada: {p}");
            }
        });

        let http = APITransport::new(APIConfig::parse(&server.url).unwrap()).unwrap();
        let cred = crate::components::devices::activation::DeviceCredential::from_cached(
            serde_json::from_value(json!(DEVICE)).unwrap(),
            serde_json::from_value(json!(USER)).unwrap(),
            crate::platform::secrets::Secret::new(DEVICE_TOKEN.into()).unwrap(),
        );

        let invitations = list_own_invitations_flow(&http, &cred).await.unwrap();
        assert_eq!(invitations.len(), 2);
        assert_eq!(
            invitations[0].account_display_name.as_deref(),
            Some("Consulta Central")
        );
        assert!(invitations[1].account_display_name.is_none());

        let accepted = accept_invitation_flow(&http, &cred, INV_1.into(), &UuidV7Generator)
            .await
            .unwrap();
        assert_eq!(accepted.status, InvitationAcceptanceStatus::Accepted);
        assert_eq!(accepted.invitation_id.as_str(), INV_1);
        assert_eq!(accepted.account_id.as_str(), ACCOUNT);
        assert_eq!(accepted.membership_version, 1);

        // Invalid UUIDv7 fails locally before hitting the server.
        let invalid = accept_invitation_flow(&http, &cred, "not-a-uuid".into(), &UuidV7Generator)
            .await
            .err()
            .unwrap();
        assert_eq!(invalid.code, ErrorCode::ValidationError);

        for inv_id in [INV_404, INV_409, INV_410] {
            let err = accept_invitation_flow(&http, &cred, inv_id.into(), &UuidV7Generator)
                .await
                .err()
                .unwrap();
            assert_eq!(err.code, ErrorCode::ValidationError, "inv {inv_id}");
        }

        server.finish();
    });
}

#[test]
fn register_input_auth_config_retry_after_bounds_and_contextual_403_behave_correctly() {
    use crate::components::identity::api::{AuthConfig, InvitationSummary};

    // AuthConfig registrationSupported defaults to false when omitted and parses true when present.
    let cfg_default: AuthConfig = serde_json::from_value(json!({
        "issuer": ISSUER,
        "publicClientId": "nightingale-desktop",
        "audience": "nightingale-api"
    }))
    .unwrap();
    assert!(!cfg_default.registration_supported);
    let cfg_enabled: AuthConfig = serde_json::from_value(json!({
        "issuer": ISSUER,
        "publicClientId": "nightingale-desktop",
        "audience": "nightingale-api",
        "registrationSupported": true
    }))
    .unwrap();
    assert!(cfg_enabled.registration_supported);

    // RegisterCredentialsInput rejects unknown injected fields (e.g. role).
    assert!(
        serde_json::from_value::<RegisterCredentialsInput>(json!({
            "fullName": "Dra. Elena Arias",
            "email": "elena@clinic.test",
            "username": "elena",
            "password": PASSWORD,
            "role": "owner"
        }))
        .is_err()
    );

    // InvitationSummary allows nullable createdAt/updatedAt and rejects non-UUIDv7 id.
    let nullable_inv: InvitationSummary = serde_json::from_value(json!({
        "id": "019a1234-0000-7000-8000-000000000051",
        "accountId": ACCOUNT,
        "inviteeUserId": USER,
        "createdByUserId": "019a1234-0000-7000-8000-000000000060",
        "status": "pending",
        "createdAt": null,
        "updatedAt": null,
        "expiresAt": "2026-12-28T10:00:00Z",
        "acceptedAt": null,
        "version": 1
    }))
    .unwrap();
    assert!(nullable_inv.created_at.is_none());
    assert!(nullable_inv.updated_at.is_none());
    assert!(
        serde_json::from_value::<InvitationSummary>(json!({
            "id": "not-a-uuid7",
            "accountId": ACCOUNT,
            "inviteeUserId": USER,
            "createdByUserId": "019a1234-0000-7000-8000-000000000060",
            "status": "pending",
            "createdAt": null,
            "updatedAt": null,
            "expiresAt": "2026-12-28T10:00:00Z",
            "acceptedAt": null,
            "version": 1
        }))
        .is_err()
    );

    tauri::async_runtime::block_on(async {
        let db = Database::new();
        let database = db.open();
        let secrets = MemorySecretStore::default();
        let pending_mfa: Mutex<Option<PendingMfa>> = Mutex::new(None);
        let pending_identity = Mutex::new(None);
        let inv_id = "019a1234-0000-7000-8000-000000000051";

        let server = TestApi::new_with_headers(5, move |request| {
            let p = path(request);
            match p {
                "/v1/auth/register" => {
                    let username = body(request)["username"].as_str().unwrap().to_owned();
                    match username.as_str() {
                        "rl1" => (
                            429,
                            vec![("Retry-After".into(), "1".into())],
                            json!({"code":"CONNECTION_LIMIT","message":"rl","correlationId":CORRELATION}),
                        ),
                        "rl0" => (
                            429,
                            vec![("Retry-After".into(), "0".into())],
                            json!({"code":"CONNECTION_LIMIT","message":"rl","correlationId":CORRELATION}),
                        ),
                        "forb403" => (
                            403,
                            vec![],
                            json!({"code":"PERMISSION_DENIED","message":"no","correlationId":CORRELATION}),
                        ),
                        _ => unreachable!(),
                    }
                }
                "/v1/me/invitations?page=1&shows=100&status=pending" => (
                    403,
                    vec![],
                    json!({"code":"PERMISSION_DENIED","message":"no","correlationId":CORRELATION}),
                ),
                other if other == format!("/v1/me/invitations/{inv_id}/accept") => (
                    403,
                    vec![],
                    json!({"code":"PERMISSION_DENIED","message":"no","correlationId":CORRELATION}),
                ),
                other => panic!("ruta inesperada: {other}"),
            }
        });

        let config = APIConfig::parse(&server.url).unwrap();
        let http = APITransport::new(APIConfig::parse(&server.url).unwrap()).unwrap();
        let ctx = LoginFlowContext {
            config: &config,
            profile: "native-register-audit",
            http: &http,
            secrets: &secrets,
            database: &database,
            pending_mfa: &pending_mfa,
            pending_identity: &pending_identity,
        };

        let rl1 = register_with_credentials_flow(
            &ctx,
            RegisterCredentialsInput {
                full_name: "Dra. Elena".into(),
                email: "rl1@clinic.test".into(),
                username: "rl1".into(),
                password: PASSWORD.into(),
            },
        )
        .await
        .err()
        .unwrap();
        assert!(rl1.message.contains("1 segundo "));

        let rl0 = register_with_credentials_flow(
            &ctx,
            RegisterCredentialsInput {
                full_name: "Dra. Elena".into(),
                email: "rl0@clinic.test".into(),
                username: "rl0".into(),
                password: PASSWORD.into(),
            },
        )
        .await
        .err()
        .unwrap();
        assert!(rl0.message.contains("un momento"));

        let forb = register_with_credentials_flow(
            &ctx,
            RegisterCredentialsInput {
                full_name: "Dra. Elena".into(),
                email: "forb403@clinic.test".into(),
                username: "forb403".into(),
                password: PASSWORD.into(),
            },
        )
        .await
        .err()
        .unwrap();
        assert!(forb.message.contains("registrar una cuenta"));

        let cred = crate::components::devices::activation::DeviceCredential::from_cached(
            serde_json::from_value(json!(DEVICE)).unwrap(),
            serde_json::from_value(json!(USER)).unwrap(),
            crate::platform::secrets::Secret::new(DEVICE_TOKEN.into()).unwrap(),
        );
        let list_403 = list_own_invitations_flow(&http, &cred).await.err().unwrap();
        assert!(list_403.message.contains("consultar tus invitaciones"));
        let accept_403 = accept_invitation_flow(&http, &cred, inv_id.into(), &UuidV7Generator)
            .await
            .err()
            .unwrap();
        assert!(accept_403.message.contains("aceptar esta invitación"));

        // Rejects registration when an active local session already exists.
        {
            let mut conn = database.lock().unwrap();
            let tx = conn.transaction().unwrap();
            SqliteAccessStore
                .save_context(
                    &tx,
                    &crate::components::identity::domain::IdentityContext {
                        issuer: ISSUER.into(),
                        subject: SUBJECT.into(),
                        user_id: serde_json::from_value(json!(USER)).unwrap(),
                        selected_account_id: None,
                    },
                )
                .unwrap();
            tx.commit().unwrap();
        }
        let already_signed_in = register_with_credentials_flow(
            &ctx,
            RegisterCredentialsInput {
                full_name: "Dra. Elena".into(),
                email: "dup@clinic.test".into(),
                username: "dup_user".into(),
                password: PASSWORD.into(),
            },
        )
        .await
        .err()
        .unwrap();
        assert_eq!(already_signed_in.code, ErrorCode::ValidationError);
        assert!(
            already_signed_in
                .message
                .contains("cierre la sesión anterior")
        );

        server.finish();
    });
}
