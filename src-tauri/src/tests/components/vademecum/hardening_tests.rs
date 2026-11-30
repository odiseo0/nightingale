use crate::components::identity::domain::AccessStatus;
use crate::components::identity::repository::{AccessStore, SqliteAccessStore};
use crate::components::vademecum::adapters::{desktop, online::OnlineVademecum};
use crate::components::vademecum::application;
use crate::components::vademecum::domain::{MonographQuery, ProductQuery};
use crate::platform::{config::APIConfig, http::APITransport, secrets::Secret, test_api::TestApi};
use crate::shared_kernel::id::AccountId;
use crate::tests::components::scheduling::test_support::{access, seed_account};
use crate::tests::components::vademecum::online_tests::{catalog, product};
use rusqlite::Connection;
use serde_json::json;
use std::sync::Mutex;

// Minimal join so both commands are polled concurrently on one runtime,
// matching the existing poll_fn usage in the sync tests.
async fn join2<A: std::future::Future, B: std::future::Future>(
    a: A,
    b: B,
) -> (A::Output, B::Output) {
    let mut a = std::pin::pin!(a);
    let mut b = std::pin::pin!(b);
    let mut ra = None;
    let mut rb = None;
    std::future::poll_fn(|cx| {
        if ra.is_none()
            && let std::task::Poll::Ready(value) = a.as_mut().poll(cx)
        {
            ra = Some(value);
        }
        if rb.is_none()
            && let std::task::Poll::Ready(value) = b.as_mut().poll(cx)
        {
            rb = Some(value);
        }
        if ra.is_some() && rb.is_some() {
            std::task::Poll::Ready(())
        } else {
            std::task::Poll::Pending
        }
    })
    .await;

    (ra.unwrap(), rb.unwrap())
}

const ACCOUNT: &str = "019a1234-0000-7000-8000-000000000001";
const USER: &str = "019a1234-0000-7000-8000-000000000002";
const DEVICE: &str = "019a1234-0000-7000-8000-000000000003";

// Content markers of the synthetic catalog responses. None may ever appear in
// local storage, Outbox, cursors or projections.
const MARKERS: [&str; 6] = [
    "vademecum",
    "monograph",
    "Producto Sintético",
    "sustancia-sintetica",
    "REG-1",
    "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
];

fn database() -> Mutex<Connection> {
    let mut connection = crate::platform::sqlite::open(std::path::Path::new(":memory:")).unwrap();
    seed_account(&mut connection);

    Mutex::new(connection)
}

/// Scans every row of every table for catalog content markers.
fn assert_no_catalog_trace(connection: &Connection) {
    let tables: Vec<String> = connection
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
        .unwrap()
        .query_map([], |row| row.get(0))
        .unwrap()
        .collect::<std::result::Result<_, _>>()
        .unwrap();

    for table in &tables {
        assert!(!table.contains("vademecum"), "table {table}");

        let mut statement = connection
            .prepare(&format!("SELECT * FROM \"{table}\""))
            .unwrap();
        let columns = statement.column_count();
        let mut rows = statement.query([]).unwrap();

        while let Some(row) = rows.next().unwrap() {
            for index in 0..columns {
                if let rusqlite::types::ValueRef::Text(bytes) = row.get_ref(index).unwrap() {
                    let text = String::from_utf8_lossy(bytes);
                    for marker in MARKERS {
                        assert!(
                            !text.contains(marker),
                            "catalog marker {marker:?} leaked into {table}"
                        );
                    }
                }
            }
        }
    }

    // Sync transport state stays untouched by an online read.
    for table in [
        "sync_outbox",
        "sync_inbox",
        "sync_cursor",
        "sync_remote_items",
        "sync_snapshot_items",
    ] {
        let count: i64 = connection
            .query_row(&format!("SELECT count(*) FROM {table}"), [], |row| {
                row.get(0)
            })
            .unwrap();
        assert_eq!(count, 0, "{table} must stay empty");
    }
}

fn catalog_server(count: usize) -> TestApi {
    TestApi::new(count, move |request| {
        if request.contains("/access") {
            (
                200,
                json!({
                    "accountId": ACCOUNT, "userId": USER, "deviceId": DEVICE,
                    "permissionEpoch": 1, "role": "owner", "status": "active",
                    "allowedActions": [],
                    "clinicalPermissions": {
                        "clinicalProfile": "none", "conditions": "none", "allergies": "none",
                        "encounters": "none", "notes": "none", "measurements": "none",
                        "immunizations": "none", "antecedents": "none", "carePlans": "none",
                        "declaredMedications": "none", "diagnosticReports": "none",
                        "specialtyTemplates": "none",
                    },
                }),
            )
        } else if request.contains("/vademecum/monographs") {
            (200, json!({"catalog": catalog(), "items": [], "total": 0}))
        } else {
            (
                200,
                json!({"catalog": catalog(), "items": [product("REG-1")], "total": 1}),
            )
        }
    })
}

#[test]
fn concurrent_reads_never_mix_context_and_leave_no_trace() {
    tauri::async_runtime::block_on(async {
        // Exactly four requests: access + read per command, no implicit retry.
        let server = catalog_server(4);
        let http = APITransport::new(APIConfig::parse(&server.url).unwrap()).unwrap();
        let token = Secret::new("synthetic-device".into()).unwrap();
        let access = access();
        let remote = OnlineVademecum {
            http: &http,
            token: &token,
            scope: &access.context,
        };
        let database = database();

        let products_query = ProductQuery::default();
        let monographs_query = MonographQuery::default();
        let products = desktop::execute(
            &database,
            &access,
            application::list_products(&remote, &access, &products_query),
        );
        let monographs = desktop::execute(
            &database,
            &access,
            application::list_monographs(&remote, &access, &monographs_query),
        );
        let (products, monographs) = join2(products, monographs).await;

        // Each command saw only its own response: no context mixing.
        assert_eq!(products.unwrap().items[0].registration_number, "REG-1");
        assert_eq!(monographs.unwrap().total, 0);

        let requests = server.finish();
        assert_eq!(requests.len(), 4);
        assert_eq!(
            requests
                .iter()
                .filter(|request| request.contains("/vademecum/"))
                .count(),
            2
        );

        assert_no_catalog_trace(&database.lock().unwrap());
    });
}

#[test]
fn denial_or_logout_blocks_subsequent_reads_without_http() {
    tauri::async_runtime::block_on(async {
        // First read is denied by the server (403); exactly two requests.
        let server = TestApi::new(2, move |request| {
            if request.contains("/access") {
                (
                    200,
                    json!({
                        "accountId": ACCOUNT, "userId": USER, "deviceId": DEVICE,
                        "permissionEpoch": 1, "role": "owner", "status": "active",
                        "allowedActions": [],
                        "clinicalPermissions": {
                            "clinicalProfile": "none", "conditions": "none", "allergies": "none",
                            "encounters": "none", "notes": "none", "measurements": "none",
                            "immunizations": "none", "antecedents": "none", "carePlans": "none",
                            "declaredMedications": "none", "diagnosticReports": "none",
                            "specialtyTemplates": "none",
                        },
                    }),
                )
            } else {
                (
                    403,
                    json!({"code":"PERMISSION_DENIED","message":"synthetic-secret","correlationId":"019a1234-0000-7000-8000-000000000009"}),
                )
            }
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

        let error = desktop::execute(
            &database,
            &access,
            application::list_products(&remote, &access, &ProductQuery::default()),
        )
        .await
        .unwrap_err();
        assert_eq!(error.code, "PERMISSION_DENIED");
        assert_eq!(server.finish().len(), 2);

        // The denied access was persisted: a later read fails before any HTTP.
        let denied = {
            let connection = database.lock().unwrap();
            SqliteAccessStore
                .access(
                    &connection,
                    &AccountId::try_from(ACCOUNT.to_owned()).unwrap(),
                    &access.context.user_id,
                    &access.context.device_id,
                )
                .unwrap()
                .unwrap()
        };
        assert_eq!(denied.status, AccessStatus::Inactive);

        let no_http = TestApi::new(0, move |_request| (200, json!({})));
        let http = APITransport::new(APIConfig::parse(&no_http.url).unwrap()).unwrap();
        let remote = OnlineVademecum {
            http: &http,
            token: &token,
            scope: &denied.context,
        };
        let error = desktop::execute(
            &database,
            &denied,
            application::list_products(&remote, &denied, &ProductQuery::default()),
        )
        .await
        .unwrap_err();
        assert_eq!(error.code, "PERMISSION_DENIED");
        assert_eq!(
            *no_http.finish().as_slice(),
            *Vec::<String>::new().as_slice()
        );

        // Logout: with no selected session the gate rejects before any HTTP.
        {
            let mut connection = database.lock().unwrap();
            let tx = connection.transaction().unwrap();
            SqliteAccessStore.clear_context(&tx).unwrap();
            tx.commit().unwrap();
        }
        let no_http = TestApi::new(0, move |_request| (200, json!({})));
        let http = APITransport::new(APIConfig::parse(&no_http.url).unwrap()).unwrap();
        let remote = OnlineVademecum {
            http: &http,
            token: &token,
            scope: &access.context,
        };
        let error = desktop::execute(
            &database,
            &access,
            application::list_products(&remote, &access, &ProductQuery::default()),
        )
        .await
        .unwrap_err();
        assert_eq!(error.code, "PERMISSION_DENIED");
        no_http.finish();

        assert_no_catalog_trace(&database.lock().unwrap());
    });
}

#[test]
fn successful_reads_leave_no_rows_operations_cursors_or_cached_responses() {
    tauri::async_runtime::block_on(async {
        let server = catalog_server(4);
        let http = APITransport::new(APIConfig::parse(&server.url).unwrap()).unwrap();
        let token = Secret::new("synthetic-device".into()).unwrap();
        let access = access();
        let remote = OnlineVademecum {
            http: &http,
            token: &token,
            scope: &access.context,
        };
        let database = database();

        let page = desktop::execute(
            &database,
            &access,
            application::list_products(&remote, &access, &ProductQuery::default()),
        )
        .await
        .unwrap();
        assert_eq!(page.items.len(), 1);

        let detail = desktop::execute(
            &database,
            &access,
            application::get_product(&remote, &access, "REG-1"),
        )
        .await;
        // The generic catalog server answers the detail route with a page
        // envelope, so this fails as a controlled invalid response; the
        // no-trace property is what this test asserts.
        assert_eq!(detail.unwrap_err().code, "INVALID_RESPONSE");

        let connection = database.lock().unwrap();
        assert_no_catalog_trace(&connection);

        // Only the identity access row changed; every local view stays empty.
        for table in [
            "patient_profile_view",
            "clinical_declared_medication_view",
            "clinical_local",
            "appointment_view",
        ] {
            let count: i64 = connection
                .query_row(&format!("SELECT count(*) FROM {table}"), [], |row| {
                    row.get(0)
                })
                .unwrap();
            assert_eq!(count, 0, "{table} must stay empty");
        }
    });
}
