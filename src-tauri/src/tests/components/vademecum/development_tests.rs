//! Opt-in vademecum checks against the development API. Synthetic reads only:
//! this journey never writes catalog, patient or clinical data.
//!
//! Real-run command (from the repository root, with the development API, an
//! active vademecum catalog release and a browser login available):
//!
//! ```powershell
//! $env:NIGHTINGALE_API_BASE_URL = "<url del entorno de desarrollo>"
//! cargo test --workspace --locked -- --ignored components::vademecum::development_tests
//! ```
//!
//! Run it once per role (owner and assistant) with `NIGHTINGALE_TEST_ACCOUNT_ID`
//! selecting each membership. A blocking run never counts as success; record
//! the observed output in the plan evidence. Provider cases the probe cannot
//! force (for example a real 422 or a revoked membership mid-run) stay explicit
//! limits instead of simulated claims.
use crate::components::{
    devices::activation::DeviceCredentials,
    identity::{
        api::{IdentityAPI, NativeLoginOutcome, NativeLoginRequest},
        application::AccountActivation,
    },
    vademecum::{
        adapters::{desktop, online::OnlineVademecum},
        application,
        domain::{MonographId, MonographQuery, PageQuery, ProductQuery},
    },
};
use crate::platform::{
    config::APIConfig,
    http::APITransport,
    secrets::{Secret, testing::MemorySecretStore},
};
use crate::shared_kernel::{SystemClock, UuidV7Generator, id::AccountId};

struct TestDatabase {
    data: std::sync::Mutex<rusqlite::Connection>,
    path: std::path::PathBuf,
}

impl TestDatabase {
    fn new() -> Self {
        let path = std::env::temp_dir().join(format!(
            "nightingale-vademecum-dev-{}.sqlite",
            uuid::Uuid::now_v7()
        ));
        Self {
            data: std::sync::Mutex::new(crate::platform::sqlite::open(&path).unwrap()),
            path,
        }
    }
}

impl Drop for TestDatabase {
    fn drop(&mut self) {
        if self.path.exists() {
            std::fs::remove_file(&self.path).unwrap();
        }
    }
}

fn assert_catalog(catalog: &crate::components::vademecum::domain::CatalogContext) {
    assert!(!catalog.schema_version.is_empty());
    assert!(!catalog.registry_cutoff_date.is_empty());
    assert!(!catalog.medical_notice.is_empty());
    assert_eq!(catalog.source_sha256.len(), 64);
    assert!(
        catalog
            .source_sha256
            .chars()
            .all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase())
    );
}

#[test]
#[ignore = "reads the real development catalog; requires NIGHTINGALE_API_BASE_URL, an active vademecum release and credentials"]
fn manual_vademecum_search_product_monograph_with_real_api() {
    tauri::async_runtime::block_on(async {
        let config = APIConfig::from_environment().unwrap();
        let http =
            APITransport::new(APIConfig::parse(config.base_url().as_str()).unwrap()).unwrap();
        let identifier = std::env::var("NIGHTINGALE_TEST_IDENTIFIER")
            .expect("indique NIGHTINGALE_TEST_IDENTIFIER");
        let password = Secret::new(
            std::env::var("NIGHTINGALE_TEST_PASSWORD").expect("indique NIGHTINGALE_TEST_PASSWORD"),
        )
        .unwrap();
        let profile = format!("vademecum-{}", uuid::Uuid::now_v7());
        let secrets = MemorySecretStore::default();
        let database = TestDatabase::new();
        let local_schema_version = database
            .data
            .lock()
            .unwrap()
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .unwrap();
        let NativeLoginOutcome::Authenticated {
            oidc_issuer,
            oidc_subject,
            credential: issued,
            ..
        } = IdentityAPI(&http)
            .login_with_credentials(&NativeLoginRequest {
                identifier,
                password,
                device_name: "Vademecum synthetic probe".into(),
                client_version: config.client_version().into(),
                local_schema_version,
            })
            .await
            .unwrap()
            .value
        else {
            panic!("manual_vademecum requiere usuario sin MFA");
        };
        let identity = (oidc_issuer.as_str(), oidc_subject.as_str());
        drop(
            DeviceCredentials {
                config: &config,
                profile: &profile,
                identity,
                secrets: &secrets,
            }
            .save_issued(issued)
            .unwrap(),
        );
        let credential = DeviceCredentials {
            config: &config,
            profile: &profile,
            identity,
            secrets: &secrets,
        }
        .load()
        .unwrap()
        .unwrap();
        let me = IdentityAPI(&http)
            .me(&credential.token)
            .await
            .unwrap()
            .value;
        let account = match std::env::var("NIGHTINGALE_TEST_ACCOUNT_ID") {
            Ok(id) => AccountId::try_from(id).unwrap(),
            Err(_) => {
                assert_eq!(me.accounts.total, 1, "indique NIGHTINGALE_TEST_ACCOUNT_ID");
                me.accounts.items.first().unwrap().id.clone()
            }
        };
        let role = me
            .accounts
            .items
            .iter()
            .find(|item| item.id == account)
            .map(|item| format!("{:?}", item.role))
            .unwrap_or_default();
        let access = AccountActivation {
            config: &config,
            profile: &profile,
            http: &http,
            secrets: &secrets,
            database: &database.data,
        }
        .activate(identity, &account, &UuidV7Generator, &SystemClock)
        .await
        .unwrap();
        let remote = OnlineVademecum {
            http: &http,
            token: &credential.token,
            scope: &access.context,
        };

        // Monograph search and direct detail.
        let monographs = desktop::execute(
            &database.data,
            &access,
            application::list_monographs(&remote, &access, &MonographQuery::default()),
        )
        .await
        .unwrap();
        assert_catalog(&monographs.catalog);
        assert!(
            monographs.total > 0 && !monographs.items.is_empty(),
            "sin release de catálogo activo la API devuelve 503; una página vacía no cuenta como éxito"
        );
        let summary = &monographs.items[0];
        let monograph = desktop::execute(
            &database.data,
            &access,
            application::get_monograph(
                &remote,
                &access,
                &MonographId::try_from(summary.id.as_str()).unwrap(),
            ),
        )
        .await
        .unwrap();
        assert_catalog(&monograph.catalog);
        assert_eq!(monograph.monograph.id, summary.id);
        assert!(!monograph.monograph.sources.is_empty());

        // Pagination is driven by items/total.
        if monographs.total > 1 {
            let second = desktop::execute(
                &database.data,
                &access,
                application::list_monographs(
                    &remote,
                    &access,
                    &MonographQuery {
                        q: None,
                        page: PageQuery::new(2, 1).unwrap(),
                    },
                ),
            )
            .await
            .unwrap();
            assert_eq!(second.items.len(), 1);
            assert_eq!(second.total, monographs.total);
        }

        // Product search, filter by monograph and direct detail.
        let products = desktop::execute(
            &database.data,
            &access,
            application::list_products(
                &remote,
                &access,
                &ProductQuery {
                    q: None,
                    monograph_id: Some(MonographId::try_from(summary.id.as_str()).unwrap()),
                    page: PageQuery::default(),
                },
            ),
        )
        .await
        .unwrap();
        assert_catalog(&products.catalog);
        let products = if products.items.is_empty() {
            desktop::execute(
                &database.data,
                &access,
                application::list_products(&remote, &access, &ProductQuery::default()),
            )
            .await
            .unwrap()
        } else {
            products
        };
        assert!(
            !products.items.is_empty(),
            "sin release de catálogo activo la API devuelve 503; una página vacía no cuenta como éxito"
        );
        let item = &products.items[0];
        let detail = desktop::execute(
            &database.data,
            &access,
            application::get_product(&remote, &access, &item.registration_number),
        )
        .await
        .unwrap();
        assert_catalog(&detail.catalog);
        assert_eq!(detail.product.registration_number, item.registration_number);

        // Contracted search field: product name prefix.
        let prefix: String = item.name.chars().take(4).collect();
        let search = desktop::execute(
            &database.data,
            &access,
            application::list_products(
                &remote,
                &access,
                &ProductQuery {
                    q: Some(prefix),
                    monograph_id: None,
                    page: PageQuery::default(),
                },
            ),
        )
        .await
        .unwrap();
        assert!(search.total >= 1);

        // Real 404 after authorization: absent product and monograph.
        let missing = desktop::execute(
            &database.data,
            &access,
            application::get_product(&remote, &access, "NIGHTINGALE-SYNTHETIC-MISSING-000"),
        )
        .await
        .unwrap_err();
        assert_eq!(missing.code, "NOT_FOUND");
        let missing = desktop::execute(
            &database.data,
            &access,
            application::get_monograph(
                &remote,
                &access,
                &MonographId::try_from("nightingale-synthetic-missing-000").unwrap(),
            ),
        )
        .await
        .unwrap_err();
        assert_eq!(missing.code, "NOT_FOUND");

        // Offline against a dead port with the real token: stable temporary code.
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        drop(listener);
        let dead =
            APITransport::new(APIConfig::parse(&format!("http://{address}/")).unwrap()).unwrap();
        let offline = OnlineVademecum {
            http: &dead,
            token: &credential.token,
            scope: &access.context,
        };
        let error = desktop::execute(
            &database.data,
            &access,
            application::list_products(&offline, &access, &ProductQuery::default()),
        )
        .await
        .unwrap_err();
        assert_eq!(error.code, "TEMPORARY_FAILURE");

        // No desktop persistence: sync transport state and clinical views stay empty.
        {
            let connection = database.data.lock().unwrap();
            for table in [
                "sync_outbox",
                "sync_inbox",
                "sync_cursor",
                "clinical_local",
                "clinical_declared_medication_view",
                "patient_profile_view",
            ] {
                let count: i64 = connection
                    .query_row(&format!("SELECT count(*) FROM {table}"), [], |row| {
                        row.get(0)
                    })
                    .unwrap();
                assert_eq!(count, 0, "{table} debe permanecer vacía");
            }
            let vademecum_tables: i64 = connection
                .query_row(
                    "SELECT count(*) FROM sqlite_master WHERE type='table' AND name LIKE '%vademecum%'",
                    [],
                    |row| row.get(0),
                )
                .unwrap();
            assert_eq!(vademecum_tables, 0);
        }

        println!(
            "vademecum real probe: role={role} monographs={} products={} monograph={} product={}",
            monographs.total, products.total, summary.id, item.registration_number
        );
    });
}
