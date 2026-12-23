use crate::components::identity::domain::{
    AccessRole, AccessStatus, AccountAccess, ClinicalPermissions,
};
use crate::platform::sqlite::open;
use crate::shared_kernel::id::OperationContext;
use rusqlite::Connection;
use serde_json::json;
use std::path::PathBuf;

pub struct Database(PathBuf);

impl Database {
    pub fn new() -> Self {
        let path = std::env::temp_dir().join(format!(
            "nightingale-clinical-{}-{}.sqlite",
            std::process::id(),
            uuid::Uuid::now_v7()
        ));
        Self(path)
    }

    pub fn open(&self) -> Connection {
        open(&self.0).unwrap()
    }
}

impl Drop for Database {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
    }
}

pub fn scope() -> OperationContext {
    serde_json::from_value(json!({"accountId":"019a1234-0000-7000-8000-000000000001","userId":"019a1234-0000-7000-8000-000000000002","deviceId":"019a1234-0000-7000-8000-000000000003","permissionEpoch":1})).unwrap()
}

pub fn offline_clinical_actions() -> Vec<String> {
    #[derive(serde::Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Capabilities {
        online_only_actions: Vec<String>,
        operation_catalog: Vec<String>,
    }
    let caps: Capabilities = serde_json::from_str(include_str!(
        "../../../../../docs/contracts/api-v1/capabilities.json"
    ))
    .unwrap();
    caps.operation_catalog
        .into_iter()
        .filter(|action| !caps.online_only_actions.contains(action))
        .collect()
}

pub fn seed_account_modules(
    connection: &Connection,
    scope: &OperationContext,
    location_country: &str,
    modules_json: &str,
) {
    connection
        .execute(
            "INSERT OR REPLACE INTO account_view (
                account_id, user_id, device_id, display_name, time_zone,
                location_name, location_address, location_city, location_state,
                location_country, no_show_grace_minutes, status, version,
                updated_at, enabled_specialty_modules
            ) VALUES (
                ?1, ?2, ?3, 'Test Practice', 'America/Caracas',
                'Main', 'Av. Test', 'Caracas', 'DC',
                ?4, 15, 'active', 1, NULL, ?5
            )",
            rusqlite::params![
                scope.account_id.as_str(),
                scope.user_id.as_str(),
                scope.device_id.as_str(),
                location_country,
                modules_json
            ],
        )
        .unwrap();
}

pub fn access() -> AccountAccess {
    AccountAccess {
        context: scope(),
        role: AccessRole::Owner,
        status: AccessStatus::Active,
        allowed_actions: offline_clinical_actions(),
        clinical_permissions: Some(serde_json::from_value(json!({"clinicalProfile":"read_write","conditions":"read_write","allergies":"read_write","encounters":"read_write","notes":"read_write","measurements":"read_write","immunizations":"read_write","antecedents":"read_write","carePlans":"read_write","declaredMedications":"read_write","diagnosticReports":"read_write","specialtyTemplates":"read_write"})).unwrap()),
        clinical_document_permissions: None,
        inventory_permissions: None,
        billing_permissions: None,
        checked_at_millis: 1,
    }
}

pub fn without_permissions(mut access: AccountAccess) -> AccountAccess {
    access.clinical_permissions = None;
    access
}

pub fn with_level(access: &mut AccountAccess, section: &str, level: &str) {
    let permissions: &mut ClinicalPermissions = access.clinical_permissions.as_mut().unwrap();
    match section {
        "profile" => permissions.clinical_profile = serde_json::from_value(json!(level)).unwrap(),
        "conditions" => permissions.conditions = serde_json::from_value(json!(level)).unwrap(),
        "allergies" => permissions.allergies = serde_json::from_value(json!(level)).unwrap(),
        _ => panic!("unsupported fixture section"),
    }
}
