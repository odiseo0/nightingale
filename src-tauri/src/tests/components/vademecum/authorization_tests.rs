use crate::components::identity::domain::{AccessStatus, AccountAccess};
use crate::components::identity::repository::{AccessStore, SqliteAccessStore};
use crate::components::vademecum::adapters::{desktop, online::OnlineVademecum};
use crate::components::vademecum::application::{self, RemoteVademecumPort};
use crate::components::vademecum::domain::{
    CatalogContext, MonographId, MonographPage, MonographQuery, MonographResponse, PageQuery,
    ProductPage, ProductQuery, ProductResponse,
};
use crate::platform::{config::APIConfig, http::APITransport, secrets::Secret, test_api::TestApi};
use crate::shared_kernel::id::AccountId;
use crate::tests::components::scheduling::test_support::{access, owner_access, seed_account};
use rusqlite::Connection;
use serde_json::{Value, json};
use std::sync::{Arc, Mutex};

const ACCOUNT: &str = "019a1234-0000-7000-8000-000000000001";
const OTHER_ACCOUNT: &str = "019a1234-0000-7000-8000-0000000000aa";
const USER: &str = "019a1234-0000-7000-8000-000000000002";
const DEVICE: &str = "019a1234-0000-7000-8000-000000000003";

fn access_response(role: &str, status: &str, user: &str) -> Value {
    json!({
        "accountId": ACCOUNT,
        "userId": user,
        "deviceId": DEVICE,
        "permissionEpoch": 1,
        "role": role,
        "status": status,
        "allowedActions": [],
        "clinicalPermissions": {
            "clinicalProfile": "none", "conditions": "none", "allergies": "none",
            "encounters": "none", "notes": "none", "measurements": "none",
            "immunizations": "none", "antecedents": "none", "carePlans": "none",
            "declaredMedications": "none", "diagnosticReports": "none",
            "specialtyTemplates": "none",
        },
    })
}

fn product_page() -> Value {
    json!({
        "catalog": {
            "schemaVersion": "1.0.0",
            "registryCutoffDate": "2026-11-22",
            "medicalNotice": "aviso sintético",
            "sourceSha256": "a".repeat(64),
        },
        "items": [],
        "total": 0,
    })
}

fn empty_page() -> ProductPage {
    ProductPage {
        catalog: CatalogContext {
            schema_version: "1.0.0".into(),
            registry_cutoff_date: "2026-11-22".into(),
            medical_notice: "aviso sintético".into(),
            source_sha256: "a".repeat(64),
        },
        items: vec![],
        total: 0,
    }
}

fn database() -> Mutex<Connection> {
    let mut connection = crate::platform::sqlite::open(std::path::Path::new(":memory:")).unwrap();
    seed_account(&mut connection);

    Mutex::new(connection)
}

fn stored_status(connection: &Connection, account: &str) -> String {
    connection
        .query_row(
            "SELECT status FROM identity_account_access WHERE account_id=?1 AND user_id=?2 AND device_id=?3",
            rusqlite::params![account, USER, DEVICE],
            |row| row.get(0),
        )
        .unwrap()
}

fn account_id(value: &str) -> AccountId {
    AccountId::try_from(value.to_owned()).unwrap()
}

async fn execute_list(
    database: &Mutex<Connection>,
    remote: &OnlineVademecum<'_>,
    access: &AccountAccess,
) -> application::Result<ProductPage> {
    let query = ProductQuery {
        q: Some("sustancia".into()),
        monograph_id: None,
        page: PageQuery::default(),
    };
    desktop::execute(
        database,
        access,
        application::list_products(remote, access, &query),
    )
    .await
}

#[test]
fn owner_and_assistant_with_active_access_read_and_persist_the_fresh_access() {
    for (access, role) in [(access(), "assistant"), (owner_access(), "owner")] {
        let server = TestApi::new(2, move |request| {
            if request.contains("/access") {
                (200, access_response(role, "active", USER))
            } else {
                (200, product_page())
            }
        });
        let http = APITransport::new(APIConfig::parse(&server.url).unwrap()).unwrap();
        let token = Secret::new("synthetic-device".into()).unwrap();
        let remote = OnlineVademecum {
            http: &http,
            token: &token,
            scope: &access.context,
        };
        let database = database();

        let page =
            tauri::async_runtime::block_on(execute_list(&database, &remote, &access)).unwrap();
        assert_eq!(page.total, 0);
        assert_eq!(stored_status(&database.lock().unwrap(), ACCOUNT), "active");

        let requests = server.finish();
        assert!(requests[0].starts_with(&format!("GET /v1/accounts/{ACCOUNT}/access ")));
        assert!(
            requests[1].starts_with(&format!("GET /v1/accounts/{ACCOUNT}/vademecum/products?"))
        );
        for request in &requests {
            assert!(
                request
                    .to_ascii_lowercase()
                    .contains("authorization: bearer synthetic-device")
            );
        }
    }
}

#[test]
fn cached_inactive_revoked_or_registration_required_fail_without_http() {
    tauri::async_runtime::block_on(async {
        for status in [
            AccessStatus::Inactive,
            AccessStatus::Revoked,
            AccessStatus::RegistrationRequired,
        ] {
            let calls = Arc::new(Mutex::new(0));
            let counted = calls.clone();
            let server = TestApi::new(0, move |_request| {
                *counted.lock().unwrap() += 1;
                (200, json!({}))
            });
            let http = APITransport::new(APIConfig::parse(&server.url).unwrap()).unwrap();
            let token = Secret::new("synthetic-device".into()).unwrap();
            let mut access = access();
            access.status = status;
            let remote = OnlineVademecum {
                http: &http,
                token: &token,
                scope: &access.context,
            };

            let error = application::list_products(&remote, &access, &ProductQuery::default())
                .await
                .unwrap_err();
            assert_eq!(error.code, "PERMISSION_DENIED");
            assert_eq!(*calls.lock().unwrap(), 0, "sin peticiones HTTP");
            server.finish();
        }
    });
}

#[test]
fn fresh_inactive_access_is_denied_and_the_cached_grant_is_disabled() {
    tauri::async_runtime::block_on(async {
        let server = TestApi::new(1, move |_request| {
            (200, access_response("owner", "revoked", USER))
        });
        let http = APITransport::new(APIConfig::parse(&server.url).unwrap()).unwrap();
        let token = Secret::new("synthetic-device".into()).unwrap();
        let access = access();
        let remote = OnlineVademecum {
            http: &http,
            token: &token,
            scope: &access.context,
        };
        let database = database();

        let error = execute_list(&database, &remote, &access).await.unwrap_err();
        assert_eq!(error.code, "PERMISSION_DENIED");
        // Only /access was called, and the denial disabled the cached grant.
        assert_eq!(server.finish().len(), 1);
        assert_eq!(
            stored_status(&database.lock().unwrap(), ACCOUNT),
            "inactive"
        );
    });
}

#[test]
fn mismatched_remote_context_is_denied() {
    tauri::async_runtime::block_on(async {
        let other_user = "019a1234-0000-7000-8000-0000000000bb";
        let server = TestApi::new(1, move |_request| {
            (200, access_response("owner", "active", other_user))
        });
        let http = APITransport::new(APIConfig::parse(&server.url).unwrap()).unwrap();
        let token = Secret::new("synthetic-device".into()).unwrap();
        let access = access();
        let remote = OnlineVademecum {
            http: &http,
            token: &token,
            scope: &access.context,
        };

        let error = application::list_products(&remote, &access, &ProductQuery::default())
            .await
            .unwrap_err();
        assert_eq!(error.code, "PERMISSION_DENIED");
        server.finish();
    });
}

#[test]
fn http_401_denies_the_credential_for_every_account() {
    tauri::async_runtime::block_on(async {
        let server = TestApi::new(2, move |request| {
            if request.contains("/access") {
                (200, access_response("owner", "active", USER))
            } else {
                (
                    401,
                    json!({"code":"AUTHENTICATION_REQUIRED","message":"synthetic-secret","correlationId":"019a1234-0000-7000-8000-000000000009"}),
                )
            }
        });
        let http = APITransport::new(APIConfig::parse(&server.url).unwrap()).unwrap();
        let token = Secret::new("synthetic-device".into()).unwrap();
        let session = access();
        let remote = OnlineVademecum {
            http: &http,
            token: &token,
            scope: &session.context,
        };
        let database = database();
        {
            let mut connection = database.lock().unwrap();
            let tx = connection.transaction().unwrap();
            let mut other = access();
            other.context.account_id = account_id(OTHER_ACCOUNT);
            SqliteAccessStore.save_access(&tx, &other).unwrap();
            tx.commit().unwrap();
        }

        let error = execute_list(&database, &remote, &session)
            .await
            .unwrap_err();
        assert_eq!(error.code, "AUTHENTICATION_REQUIRED");
        assert!(!format!("{error:?}").contains("synthetic-secret"));
        server.finish();

        let connection = database.lock().unwrap();
        assert_eq!(stored_status(&connection, ACCOUNT), "inactive");
        assert_eq!(stored_status(&connection, OTHER_ACCOUNT), "inactive");
    });
}

#[test]
fn http_403_denies_only_the_selected_account() {
    tauri::async_runtime::block_on(async {
        let server = TestApi::new(2, move |request| {
            if request.contains("/access") {
                (200, access_response("owner", "active", USER))
            } else {
                (
                    403,
                    json!({"code":"PERMISSION_DENIED","message":"synthetic-secret","correlationId":"019a1234-0000-7000-8000-000000000009"}),
                )
            }
        });
        let http = APITransport::new(APIConfig::parse(&server.url).unwrap()).unwrap();
        let token = Secret::new("synthetic-device".into()).unwrap();
        let session = access();
        let remote = OnlineVademecum {
            http: &http,
            token: &token,
            scope: &session.context,
        };
        let database = database();
        {
            let mut connection = database.lock().unwrap();
            let tx = connection.transaction().unwrap();
            let mut other = access();
            other.context.account_id = account_id(OTHER_ACCOUNT);
            SqliteAccessStore.save_access(&tx, &other).unwrap();
            tx.commit().unwrap();
        }

        let error = execute_list(&database, &remote, &session)
            .await
            .unwrap_err();
        assert_eq!(error.code, "PERMISSION_DENIED");
        server.finish();

        let connection = database.lock().unwrap();
        assert_eq!(stored_status(&connection, ACCOUNT), "inactive");
        assert_eq!(stored_status(&connection, OTHER_ACCOUNT), "active");
    });
}

#[test]
fn refresh_unavailable_returns_a_stable_error_and_disables_nothing() {
    tauri::async_runtime::block_on(async {
        // 503 on the access refresh: the read never happens.
        let server = TestApi::new(1, move |_request| (503, json!({})));
        let http = APITransport::new(APIConfig::parse(&server.url).unwrap()).unwrap();
        let token = Secret::new("synthetic-device".into()).unwrap();
        let access = access();
        let remote = OnlineVademecum {
            http: &http,
            token: &token,
            scope: &access.context,
        };
        let database = database();

        let error = execute_list(&database, &remote, &access).await.unwrap_err();
        assert_eq!(error.code, "SERVICE_UNAVAILABLE");
        server.finish();
        assert_eq!(stored_status(&database.lock().unwrap(), ACCOUNT), "active");

        // Connection failure (offline): stable temporary code, no denial.
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        drop(listener);
        let http =
            APITransport::new(APIConfig::parse(&format!("http://{address}/")).unwrap()).unwrap();
        let remote = OnlineVademecum {
            http: &http,
            token: &token,
            scope: &access.context,
        };

        let error = execute_list(&database, &remote, &access).await.unwrap_err();
        assert_eq!(error.code, "TEMPORARY_FAILURE");
        assert!(!format!("{error:?}").contains(&address.to_string()));
        assert_eq!(stored_status(&database.lock().unwrap(), ACCOUNT), "active");
    });
}

/// Fake port that switches the selected account while the read is in flight.
struct SessionSwappingRemote {
    path: std::path::PathBuf,
}

impl RemoteVademecumPort for SessionSwappingRemote {
    async fn refresh_access(&self) -> application::Result<AccountAccess> {
        Ok(access())
    }

    async fn products(
        &self,
        _access: &AccountAccess,
        _query: &ProductQuery,
    ) -> application::Result<ProductPage> {
        rusqlite::Connection::open(&self.path)
            .unwrap()
            .execute(
                "UPDATE identity_context SET selected_account_id = '019a1234-0000-7000-8000-0000000000ee'",
                [],
            )
            .unwrap();

        Ok(empty_page())
    }

    async fn product(
        &self,
        _access: &AccountAccess,
        _registration: &str,
    ) -> application::Result<ProductResponse> {
        unreachable!()
    }

    async fn monographs(
        &self,
        _access: &AccountAccess,
        _query: &MonographQuery,
    ) -> application::Result<MonographPage> {
        unreachable!()
    }

    async fn monograph(
        &self,
        _access: &AccountAccess,
        _monograph: &MonographId,
    ) -> application::Result<MonographResponse> {
        unreachable!()
    }
}

#[test]
fn account_switch_during_the_read_is_rejected_without_persisting_access() {
    tauri::async_runtime::block_on(async {
        let path = std::env::temp_dir().join(format!(
            "nightingale-vademecum-t04-{}.sqlite",
            uuid::Uuid::now_v7()
        ));
        let mut connection = crate::platform::sqlite::open(&path).unwrap();
        seed_account(&mut connection);
        let database = Mutex::new(connection);
        let access = access();
        let remote = SessionSwappingRemote { path: path.clone() };

        let query = ProductQuery::default();
        let error = desktop::execute(
            &database,
            &access,
            application::list_products(&remote, &access, &query),
        )
        .await
        .unwrap_err();
        assert_eq!(error.code, "PERMISSION_DENIED");

        // The refreshed access was not persisted over the seeded row.
        let checked_at: i64 = database
            .lock()
            .unwrap()
            .query_row(
                "SELECT checked_at FROM identity_account_access WHERE account_id=?1",
                rusqlite::params![ACCOUNT],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(checked_at, 1);

        drop(database);
        if path.exists() {
            std::fs::remove_file(&path).unwrap();
        }
    });
}
