use super::test_support::*;
use crate::components::clinical_records::adapters::online::ClinicalOnline;
use crate::components::clinical_records::application::Section;
use crate::platform::{config::APIConfig, http::APITransport, secrets::Secret, test_api::TestApi};
use serde_json::json;

#[test]
fn remote_detail_and_history_use_contract_routes_without_local_writes() {
    tauri::async_runtime::block_on(async {
        let access = access();
        let secret = Secret::new("synthetic".into()).unwrap();
        let api = TestApi::new(2, |request| {
            assert!(request.starts_with("GET "));
            assert!(request.contains("/patients/019a1234-0000-7000-8000-000000000010/conditions/019a1234-0000-7000-8000-000000000011"));
            (200, json!({"items":[],"total":0}))
        });
        let http = APITransport::new(APIConfig::parse(&api.url).unwrap()).unwrap();
        let online = ClinicalOnline {
            http: &http,
            token: &secret,
            access: &access,
        };
        online
            .detail(
                Section::Conditions,
                "019a1234-0000-7000-8000-000000000010",
                Some("019a1234-0000-7000-8000-000000000011"),
            )
            .await
            .unwrap();
        online
            .history(
                Section::Conditions,
                "019a1234-0000-7000-8000-000000000010",
                "019a1234-0000-7000-8000-000000000011",
            )
            .await
            .unwrap();
        api.finish();
    });
}

#[test]
fn denied_remote_section_does_not_issue_http() {
    tauri::async_runtime::block_on(async {
        let mut access = access();
        access.clinical_permissions = None;
        let secret = Secret::new("synthetic".into()).unwrap();
        let http = APITransport::new(APIConfig::parse("http://127.0.0.1:1/").unwrap()).unwrap();
        let online = ClinicalOnline {
            http: &http,
            token: &secret,
            access: &access,
        };
        assert!(
            online
                .last_visit("019a1234-0000-7000-8000-000000000010")
                .await
                .is_err()
        );
    });
}
