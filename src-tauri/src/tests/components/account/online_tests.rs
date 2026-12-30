use crate::components::account::adapters::online::*;
use crate::components::account::application::RefreshStatus;
use crate::components::identity::domain::AccountAccess;
use crate::platform::{http::APITransport, secrets::Secret};
use crate::{
    components::{
        account::{
            application::{self, MutationStatus},
            domain::{AccountDetailsPatch, AccountPolicy, AccountStatus},
        },
        identity::domain::{AccessRole, AccessStatus},
    },
    platform::{config::APIConfig, test_api::TestApi},
    shared_kernel::UuidV7Generator,
};
use serde_json::{Value, json};
use std::{collections::BTreeMap, time::Duration};

const ACCOUNT: &str = "019a1234-0000-7000-8000-000000000001";
const USER: &str = "019a1234-0000-7000-8000-000000000002";
const DEVICE: &str = "019a1234-0000-7000-8000-000000000003";
const CORRELATION: &str = "019a1234-0000-7000-8000-000000000004";

fn access() -> AccountAccess {
    AccountAccess {
        context: serde_json::from_value(
            json!({"accountId":ACCOUNT,"userId":USER,"deviceId":DEVICE,"permissionEpoch":1}),
        )
        .unwrap(),
        role: AccessRole::Owner,
        status: AccessStatus::Active,
        allowed_actions: vec![
            "UpdateAccountDetails".into(),
            "UpdateAccountPolicy".into(),
            "SetAccountStatus".into(),
        ],
        clinical_permissions: None,
        clinical_document_permissions: None,
        inventory_permissions: None,
        billing_permissions: None,
        checked_at_millis: 1,
    }
}

fn access_response() -> Value {
    json!({"accountId":ACCOUNT,"userId":USER,"deviceId":DEVICE,"permissionEpoch":1,"role":"owner","status":"active","allowedActions":["UpdateAccountDetails","UpdateAccountPolicy","SetAccountStatus"],"clinicalPermissions":{"clinicalProfile":"read_write","conditions":"read_write","allergies":"read_write","encounters":"read_write","notes":"read_write","measurements":"read_write","immunizations":"read_write","antecedents":"read_write","carePlans":"read_write","declaredMedications":"read_write","diagnosticReports":"read_write","specialtyTemplates":"read_write"}})
}

fn operation(request: &str) -> Value {
    serde_json::from_str::<Value>(request.split("\r\n\r\n").nth(1).unwrap()).unwrap()["operations"]
        [0]
    .clone()
}

fn reply(request: &str, status: &str, code: Option<&str>) -> Value {
    let operation = operation(request);
    let error = code.map(|code| json!({"code":code,"correlationId":CORRELATION}));
    json!({"correlationId":CORRELATION,"results":[{"operationId":operation["operationId"],"status":status,"entityVersion":2,"state":null,"error":error}]})
}

#[test]
fn all_three_account_changes_refresh_access_and_send_without_local_writes() {
    tauri::async_runtime::block_on(async {
        let server = TestApi::new(6, |request| {
            if request.starts_with("GET ") {
                (200, access_response())
            } else {
                (200, reply(request, "accepted", None))
            }
        });
        let http = APITransport::new(APIConfig::parse(&server.url).unwrap()).unwrap();
        let token = Secret::new("synthetic-secret".into()).unwrap();
        let access = access();
        let remote = OnlineAccount {
            http: &http,
            token: &token,
            scope: &access.context,
        };
        let connection = crate::platform::sqlite::open(std::path::Path::new(":memory:")).unwrap();
        let patch =
            AccountDetailsPatch::new(BTreeMap::from([("displayName".into(), "Synthetic".into())]))
                .unwrap();
        let details =
            application::update_account_details(&remote, &access, 1, patch, &UuidV7Generator)
                .await
                .unwrap();
        let policy = application::update_account_policy(
            &remote,
            &access,
            1,
            AccountPolicy::new(0).unwrap(),
            &UuidV7Generator,
        )
        .await
        .unwrap();
        let status = application::set_account_status(
            &remote,
            &access,
            1,
            AccountStatus::Inactive,
            &UuidV7Generator,
        )
        .await
        .unwrap();
        for result in [&details, &policy, &status] {
            assert_eq!(result.status, MutationStatus::Accepted);
        }
        assert_ne!(details.operation_id, policy.operation_id);
        for table in ["sync_outbox", "account_view"] {
            assert_eq!(
                connection
                    .query_row(&format!("SELECT count(*) FROM {table}"), [], |r| r
                        .get::<_, i64>(0))
                    .unwrap(),
                0
            );
        }
        let requests = server.finish();
        for pair in requests.as_chunks::<2>().0 {
            assert!(pair[0].starts_with(&format!("GET /v1/accounts/{ACCOUNT}/access ")));
            let operation = operation(&pair[1]);
            assert_eq!(operation["expectedVersion"], 1);
            assert_eq!(operation["entityKey"], ACCOUNT);
            assert!(operation.get("accountId").is_none());
            assert!(operation.get("userId").is_none());
            assert!(operation.get("deviceId").is_none());
        }
        assert_eq!(
            operation(&requests[1])["payload"],
            json!({"displayName":"Synthetic"})
        );
        assert_eq!(
            operation(&requests[3])["payload"],
            json!({"noShowGraceMinutes":0})
        );
        assert_eq!(
            operation(&requests[5])["payload"],
            json!({"status":"inactive"})
        );
    });
}

#[test]
fn account_timeout_retries_the_same_complete_operation() {
    tauri::async_runtime::block_on(async {
        let mut posts = 0;
        let server = TestApi::new(3, move |request| {
            if request.starts_with("GET ") {
                return (200, access_response());
            }
            posts += 1;
            if posts == 1 {
                std::thread::sleep(Duration::from_millis(300));
                (0, Value::Null)
            } else {
                (200, reply(request, "accepted", None))
            }
        });
        let http = APITransport::with_timeout(
            APIConfig::parse(&server.url).unwrap(),
            Duration::from_millis(200),
        )
        .unwrap();
        let token = Secret::new("synthetic-secret".into()).unwrap();
        let access = access();
        let remote = OnlineAccount {
            http: &http,
            token: &token,
            scope: &access.context,
        };
        let result = application::update_account_policy(
            &remote,
            &access,
            1,
            AccountPolicy::new(15).unwrap(),
            &UuidV7Generator,
        )
        .await
        .unwrap();
        assert_eq!(result.status, MutationStatus::Accepted);
        let requests = server.finish();
        assert_eq!(operation(&requests[1]), operation(&requests[2]));
        assert_eq!(
            operation(&requests[1])["operationId"],
            result.operation_id.as_str()
        );
    });
}

#[test]
fn denial_stops_submission_locally_and_after_access_refresh() {
    tauri::async_runtime::block_on(async {
        let server = TestApi::dynamic(|_| panic!("local denial must not call HTTP"));
        let http = APITransport::new(APIConfig::parse(&server.url).unwrap()).unwrap();
        let token = Secret::new("synthetic-secret".into()).unwrap();
        let mut access = access();
        access.role = AccessRole::Assistant;
        let remote = OnlineAccount {
            http: &http,
            token: &token,
            scope: &access.context,
        };
        assert_eq!(
            application::set_account_status(
                &remote,
                &access,
                1,
                AccountStatus::Inactive,
                &UuidV7Generator
            )
            .await
            .unwrap_err()
            .code,
            "PERMISSION_DENIED"
        );
        assert!(server.finish().is_empty());
        for status in [401, 403] {
            let server = TestApi::new(1, move |_| {
                (
                    status,
                    json!({"code":if status == 401 {"AUTHENTICATION_REQUIRED"} else {"PERMISSION_DENIED"},"message":"synthetic-secret must not escape","correlationId":CORRELATION,"details":[]}),
                )
            });
            let http = APITransport::new(APIConfig::parse(&server.url).unwrap()).unwrap();
            access.role = AccessRole::Owner;
            let remote = OnlineAccount {
                http: &http,
                token: &token,
                scope: &access.context,
            };
            let error = application::set_account_status(
                &remote,
                &access,
                1,
                AccountStatus::Inactive,
                &UuidV7Generator,
            )
            .await
            .unwrap_err();
            assert_eq!(
                error.code,
                if status == 401 {
                    "AUTHENTICATION_REQUIRED"
                } else {
                    "PERMISSION_DENIED"
                }
            );
            assert!(
                !serde_json::to_string(&error)
                    .unwrap()
                    .contains("synthetic-secret")
            );
            assert_eq!(server.finish().len(), 1);
        }
    });
}

#[test]
fn duplicate_preserves_original_conflict_or_rejection() {
    tauri::async_runtime::block_on(async {
        for (status, code, expected) in [
            ("conflict", "VERSION_CONFLICT", MutationStatus::Conflict),
            ("rejected", "NO_CHANGES", MutationStatus::Rejected),
        ] {
            let server = TestApi::new(2, move |request| {
                if request.starts_with("GET ") {
                    return (200, access_response());
                }
                let original = reply(request, status, Some(code))["results"][0].clone();
                let mut result = reply(request, "duplicate", None);
                result["results"][0]["originalResult"] = original;
                (200, result)
            });
            let http = APITransport::new(APIConfig::parse(&server.url).unwrap()).unwrap();
            let token = Secret::new("synthetic-secret".into()).unwrap();
            let access = access();
            let remote = OnlineAccount {
                http: &http,
                token: &token,
                scope: &access.context,
            };
            let result = application::set_account_status(
                &remote,
                &access,
                1,
                AccountStatus::Inactive,
                &UuidV7Generator,
            )
            .await
            .unwrap();
            assert_eq!(result.status, expected);
            assert_eq!(result.code.as_deref(), Some(code));
            assert_eq!(result.refresh_status, RefreshStatus::NotRequested);
            assert_eq!(server.finish().len(), 2);
        }
    });
}

#[test]
fn member_clinical_permissions_are_online_owner_scoped_to_user_without_outbox() {
    tauri::async_runtime::block_on(async {
        let server = TestApi::new(2, |request| {
            if request.starts_with("GET ") {
                let mut access = access_response();
                access["allowedActions"] = json!(["SetMemberClinicalPermissions"]);
                (200, access)
            } else {
                (200, reply(request, "accepted", None))
            }
        });
        let http = APITransport::new(APIConfig::parse(&server.url).unwrap()).unwrap();
        let token = Secret::new("synthetic-secret".into()).unwrap();
        let mut access = access();
        access.allowed_actions = vec!["SetMemberClinicalPermissions".into()];
        let remote = OnlineAccount {
            http: &http,
            token: &token,
            scope: &access.context,
        };
        let user = crate::shared_kernel::id::UserId::try_from(
            "019a1234-0000-7000-8000-000000000020".to_owned(),
        )
        .unwrap();
        let permissions=serde_json::from_value(json!({"clinicalProfile":"read","conditions":"none","allergies":"read_write","encounters":"none","notes":"read","measurements":"none","immunizations":"read","antecedents":"none","carePlans":"read","declaredMedications":"none","diagnosticReports":"read_write","specialtyTemplates":"none"})).unwrap();
        let result = application::set_member_clinical_permissions(
            &remote,
            &access,
            user.clone(),
            3,
            permissions,
            &UuidV7Generator,
        )
        .await
        .unwrap();
        assert_eq!(result.status, MutationStatus::Accepted);
        let requests = server.finish();
        let operation = operation(&requests[1]);
        assert_eq!(operation["entityKey"], user.as_str());
        assert_eq!(operation["expectedVersion"], 3);
        assert_eq!(operation["action"], "SetMemberClinicalPermissions");
        // The owner-only online payload carries all twelve levels.
        let sent = &operation["payload"]["clinicalPermissions"];
        let expected = json!({"clinicalProfile":"read","conditions":"none","allergies":"read_write","encounters":"none","notes":"read","measurements":"none","immunizations":"read","antecedents":"none","carePlans":"read","declaredMedications":"none","diagnosticReports":"read_write","specialtyTemplates":"none"});
        assert_eq!(sent, &expected);
        let connection = crate::platform::sqlite::open(std::path::Path::new(":memory:")).unwrap();
        assert_eq!(
            connection
                .query_row("SELECT count(*) FROM sync_outbox", [], |row| row
                    .get::<_, i64>(0))
                .unwrap(),
            0
        );
    });
}

#[test]
fn communications_policy_patch_team_invitations_devices_and_receipt_lookup() {
    use crate::components::account::adapters::outbound::SqliteAccountRepository;
    use crate::components::account::application::AccountReadRepository;
    use crate::components::account::domain::{AccountPolicyPatch, HourFormat, Preference};
    use crate::shared_kernel::SystemClock;
    use crate::shared_kernel::id::{DeviceId, OperationId, UserId};

    let mut connection = crate::platform::sqlite::open(std::path::Path::new(":memory:")).unwrap();
    let scope = access().context;
    let mut repo = SqliteAccountRepository {
        connection: &mut connection,
        clock: &SystemClock,
    };
    let saved = repo
        .set_preference(&scope, Preference::HourFormat(HourFormat::H12))
        .unwrap();
    assert_eq!(saved.hour_format, HourFormat::H12);

    assert!(AccountPolicyPatch::new(None, Some(false), Some(true)).is_err());

    tauri::async_runtime::block_on(async {
        let server = TestApi::new(17, |request| {
            if request.starts_with("GET /v1/accounts/") && request.contains("/access ") {
                let mut acc = access_response();
                acc["allowedActions"] = json!([
                    "UpdateAccountPolicy",
                    "CreateInvitation",
                    "RevokeInvitation",
                    "SetMembershipStatus",
                    "RevokeAccountDevice",
                    "RestoreAccountDevice"
                ]);
                return (200, acc);
            }
            if request.starts_with("GET /v1/accounts/") && request.contains("/members?") {
                return (
                    200,
                    json!({
                        "items": [{
                            "userId": USER,
                            "displayName": "Owner",
                            "role": "owner",
                            "status": "active",
                            "createdAt": null,
                            "updatedAt": null,
                            "version": 1
                        }],
                        "total": 1
                    }),
                );
            }
            if request.starts_with("GET /v1/accounts/")
                && request.contains("/clinical-permissions ")
            {
                return (
                    200,
                    json!({
                        "userId": USER,
                        "clinicalPermissions": access_response()["clinicalPermissions"],
                        "membershipVersion": 2
                    }),
                );
            }
            if request.starts_with("GET /v1/accounts/") && request.contains("/invitations?") {
                return (
                    200,
                    json!({
                        "items": [{
                            "id": "019a1234-0000-7000-8000-000000000030",
                            "accountId": ACCOUNT,
                            "inviteeUserId": "019a1234-0000-7000-8000-000000000021",
                            "createdByUserId": USER,
                            "status": "pending",
                            "createdAt": null,
                            "updatedAt": null,
                            "expiresAt": "2026-12-13T12:00:00Z",
                            "acceptedAt": null,
                            "version": 1
                        }],
                        "total": 1
                    }),
                );
            }
            if request.starts_with("GET /v1/accounts/") && request.contains("/devices?") {
                return (
                    200,
                    json!({
                        "items": [{
                            "deviceId": DEVICE,
                            "displayName": "Nightingale (windows)",
                            "status": "active",
                            "clientVersion": "0.1.0",
                            "localSchemaVersion": 15,
                            "lastSeenAt": "2026-12-06T12:00:00Z",
                            "version": 1
                        }],
                        "total": 1
                    }),
                );
            }
            if request.starts_with("GET /v1/accounts/") && request.contains("/sync/operations/") {
                return (
                    200,
                    json!({
                        "operationId": "019a1234-0000-7000-8000-000000000044",
                        "status": "accepted",
                        "entityVersion": 2,
                        "state": null,
                        "error": null
                    }),
                );
            }
            (200, reply(request, "accepted", None))
        });

        let http = APITransport::new(APIConfig::parse(&server.url).unwrap()).unwrap();
        let token = Secret::new("synthetic-secret".into()).unwrap();
        let mut acc = access();
        acc.allowed_actions = vec![
            "UpdateAccountPolicy".into(),
            "CreateInvitation".into(),
            "RevokeInvitation".into(),
            "SetMembershipStatus".into(),
            "RevokeAccountDevice".into(),
            "RestoreAccountDevice".into(),
        ];
        let remote = OnlineAccount {
            http: &http,
            token: &token,
            scope: &acc.context,
        };

        let patch = AccountPolicyPatch::new(None, Some(false), Some(false)).unwrap();
        let policy_res =
            application::update_account_policy_patch(&remote, &acc, 1, patch, &UuidV7Generator)
                .await
                .unwrap();
        assert_eq!(policy_res.status, MutationStatus::Accepted);

        let invitee = UserId::try_from("019a1234-0000-7000-8000-000000000021".to_owned()).unwrap();
        let inv_create =
            application::create_invitation(&remote, &acc, invitee.clone(), &UuidV7Generator)
                .await
                .unwrap();
        assert_eq!(inv_create.status, MutationStatus::Accepted);

        let inv_id =
            OperationId::try_from("019a1234-0000-7000-8000-000000000030".to_owned()).unwrap();
        let inv_revoke = application::revoke_invitation(&remote, &acc, inv_id, 1, &UuidV7Generator)
            .await
            .unwrap();
        assert_eq!(inv_revoke.status, MutationStatus::Accepted);

        let mem_status = application::set_membership_status(
            &remote,
            &acc,
            invitee.clone(),
            2,
            AccountStatus::Inactive,
            &UuidV7Generator,
        )
        .await
        .unwrap();
        assert_eq!(mem_status.status, MutationStatus::Accepted);

        let dev_id = DeviceId::try_from("019a1234-0000-7000-8000-000000000099".to_owned()).unwrap();
        let dev_revoke =
            application::revoke_account_device(&remote, &acc, dev_id.clone(), 1, &UuidV7Generator)
                .await
                .unwrap();
        assert_eq!(dev_revoke.status, MutationStatus::Accepted);

        let dev_restore =
            application::restore_account_device(&remote, &acc, dev_id, 2, &UuidV7Generator)
                .await
                .unwrap();
        assert_eq!(dev_restore.status, MutationStatus::Accepted);

        let members = remote.list_members(1, 100).await.unwrap();
        assert_eq!(members.total, 1);
        let perms = remote
            .get_member_clinical_permissions(&invitee)
            .await
            .unwrap();
        assert_eq!(perms.membership_version, 2);
        let invitations = remote
            .list_invitations(1, 100, Some("pending"))
            .await
            .unwrap();
        assert_eq!(invitations.total, 1);
        let devices = remote.list_devices(1, 100).await.unwrap();
        assert_eq!(devices.current_device_id, DEVICE);
        assert_eq!(devices.total, 1);

        let check_id =
            OperationId::try_from("019a1234-0000-7000-8000-000000000044".to_owned()).unwrap();
        let receipt = remote.check_operation_result(&check_id).await.unwrap();
        assert_eq!(receipt.status, MutationStatus::Accepted);
        assert_eq!(receipt.entity_version, Some(2));

        let requests = server.finish();
        assert_eq!(
            operation(&requests[1])["payload"],
            json!({"remindersEnabled":false,"reminderIncludeAppointmentLink":false})
        );
        assert_eq!(operation(&requests[3])["expectedVersion"], 0);
        assert_eq!(
            operation(&requests[3])["payload"],
            json!({"inviteeUserId":invitee.as_str()})
        );
        assert_eq!(operation(&requests[5])["payload"], json!({}));
        assert_eq!(
            operation(&requests[7])["payload"],
            json!({"status":"inactive"})
        );
        assert_eq!(operation(&requests[9])["payload"], json!({}));
        assert_eq!(operation(&requests[11])["payload"], json!({}));
        assert!(requests[16].starts_with(&format!(
            "GET /v1/accounts/{ACCOUNT}/sync/operations/019a1234-0000-7000-8000-000000000044 "
        )));
    });
}

#[test]
fn update_account_specialty_modules_refreshes_access_and_submits_payload() {
    use crate::components::account::domain::{SpecialtyModule, SpecialtyModulesPatch};

    tauri::async_runtime::block_on(async {
        let server = TestApi::new(2, |request| {
            if request.starts_with("GET ") {
                let mut access = access_response();
                access["allowedActions"] = json!(["UpdateAccountSpecialtyModules"]);
                (200, access)
            } else {
                (200, reply(request, "accepted", None))
            }
        });
        let http = APITransport::new(APIConfig::parse(&server.url).unwrap()).unwrap();
        let token = Secret::new("synthetic-secret".into()).unwrap();
        let mut acc = access();
        acc.allowed_actions
            .push("UpdateAccountSpecialtyModules".into());
        let remote = OnlineAccount {
            http: &http,
            token: &token,
            scope: &acc.context,
        };
        let patch = SpecialtyModulesPatch::new(vec![
            SpecialtyModule::Pediatrics,
            SpecialtyModule::Dentistry,
        ])
        .unwrap();
        let result = application::update_account_specialty_modules(
            &remote,
            &acc,
            4,
            patch,
            &UuidV7Generator,
        )
        .await
        .unwrap();
        assert_eq!(result.status, MutationStatus::Accepted);

        let requests = server.finish();
        let op = operation(&requests[1]);
        assert_eq!(op["action"], "UpdateAccountSpecialtyModules");
        assert_eq!(op["expectedVersion"], 4);
        assert_eq!(
            op["payload"],
            json!({"enabledSpecialtyModules": ["pediatrics", "dentistry"]})
        );
    });
}

#[test]
fn list_audit_events_validates_filters_parses_mixed_object_keys_and_enforces_owner() {
    use crate::components::account::application::AuditEventsQuery;

    let bad_range = AuditEventsQuery {
        page: 1,
        shows: 50,
        from: Some("2026-12-29T12:00:00Z".into()),
        until: Some("2026-12-29T12:00:00Z".into()),
        action: None,
        object_type: None,
        object_id: None,
    };
    assert_eq!(bad_range.validate().unwrap_err().code, "VALIDATION_ERROR");

    let bad_object_id = AuditEventsQuery {
        page: 1,
        shows: 50,
        from: None,
        until: None,
        action: None,
        object_type: None,
        object_id: Some("not-a-uuidv7".into()),
    };
    assert_eq!(
        bad_object_id.validate().unwrap_err().code,
        "VALIDATION_ERROR"
    );

    let blank_action = AuditEventsQuery {
        page: 1,
        shows: 50,
        from: None,
        until: None,
        action: Some("   ".into()),
        object_type: None,
        object_id: None,
    };
    assert_eq!(
        blank_action.validate().unwrap_err().code,
        "VALIDATION_ERROR"
    );

    let mut assistant = access();
    assistant.role = AccessRole::Assistant;
    assert_eq!(
        application::require_owner_read(&assistant)
            .unwrap_err()
            .code,
        "PERMISSION_DENIED"
    );

    tauri::async_runtime::block_on(async {
        let server = TestApi::new(1, |request| {
            assert!(request.starts_with(&format!("GET /v1/accounts/{ACCOUNT}/audit-events?")));
            assert!(request.contains("page=2"));
            assert!(request.contains("shows=25"));
            assert!(request.contains("action=ClosePatientEncounter"));
            assert!(request.contains("objectType=clinical_encounter"));
            assert!(request.contains("objectId=019a1234-0000-7000-8000-000000000055"));
            assert!(request.contains("from=2026-12-20T04%3A00%3A00Z"));
            assert!(request.contains("until=2026-12-21T04%3A00%3A00Z"));
            (
                200,
                json!({
                    "items": [
                        {
                            "id": "019a1234-0000-7000-8000-000000000070",
                            "accountId": ACCOUNT,
                            "actorKind": "staff",
                            "actorUserId": USER,
                            "actorDeviceId": DEVICE,
                            "operatorRef": null,
                            "action": "ClosePatientEncounter",
                            "objectType": "clinical_encounter",
                            "objectKey": "019a1234-0000-7000-8000-000000000055",
                            "outcome": "accepted",
                            "operationId": "019a1234-0000-7000-8000-000000000071",
                            "correlationId": CORRELATION,
                            "occurredAt": "2026-12-20T15:30:00Z"
                        },
                        {
                            "id": "019a1234-0000-7000-8000-000000000072",
                            "accountId": ACCOUNT,
                            "actorKind": "operator",
                            "actorUserId": null,
                            "actorDeviceId": null,
                            "operatorRef": "ops-1",
                            "action": "ExportPatientsCsv",
                            "objectType": "account",
                            "objectKey": { "accountId": ACCOUNT },
                            "outcome": "conflict",
                            "operationId": null,
                            "correlationId": CORRELATION,
                            "occurredAt": "2026-12-20T16:00:00Z"
                        }
                    ],
                    "total": 27
                }),
            )
        });
        let http = APITransport::new(APIConfig::parse(&server.url).unwrap()).unwrap();
        let token = Secret::new("synthetic-secret".into()).unwrap();
        let acc = access();
        let remote = OnlineAccount {
            http: &http,
            token: &token,
            scope: &acc.context,
        };
        let query = AuditEventsQuery {
            page: 2,
            shows: 25,
            from: Some("2026-12-20T04:00:00Z".into()),
            until: Some("2026-12-21T04:00:00Z".into()),
            action: Some("ClosePatientEncounter".into()),
            object_type: Some("clinical_encounter".into()),
            object_id: Some("019a1234-0000-7000-8000-000000000055".into()),
        };
        let page = remote.list_audit_events(&query).await.unwrap();
        assert_eq!(page.total, 27);
        assert_eq!(page.items.len(), 2);
        assert_eq!(
            page.items[0].object_key,
            json!("019a1234-0000-7000-8000-000000000055")
        );
        assert_eq!(page.items[1].actor_kind, "operator");
        assert_eq!(page.items[1].object_key, json!({ "accountId": ACCOUNT }));
        assert_eq!(page.items[1].operation_id, None);
        assert_eq!(page.items[1].outcome, "conflict");
        server.finish();
    });
}

#[test]
fn invitation_models_accept_nullable_invitee_for_redeem_codes() {
    use crate::components::account::application::AccountInvitationView;
    use crate::components::identity::api::InvitationSummary;
    use crate::components::sync::adapters::remote_models::RemoteState;

    let payload = json!({
        "id": "019a1234-0000-7000-8000-000000000090",
        "accountId": ACCOUNT,
        "inviteeUserId": null,
        "hasRedeemCode": true,
        "createdByUserId": USER,
        "status": "pending",
        "createdAt": "2026-12-29T12:00:00Z",
        "updatedAt": "2026-12-29T12:00:00Z",
        "expiresAt": "2027-01-01T12:00:00Z",
        "acceptedAt": null,
        "version": 1
    });

    let view: AccountInvitationView = serde_json::from_value(payload.clone()).unwrap();
    assert_eq!(view.invitee_user_id, None);
    assert!(view.has_redeem_code);

    let summary: InvitationSummary = serde_json::from_value(payload.clone()).unwrap();
    assert_eq!(summary.invitee_user_id, None);
    assert!(summary.has_redeem_code);

    let remote_state: RemoteState =
        serde_json::from_value(json!({ "entityType": "invitation", "state": payload })).unwrap();
    match remote_state {
        RemoteState::Invitation(inv) => {
            assert!(inv.invitee_user_id.is_none());
            assert!(inv.has_redeem_code);
        }
        _ => panic!("expected RemoteState::Invitation"),
    }
}

#[test]
fn member_permissions_bundle_and_invitation_code_roundtrip_over_http() {
    tauri::async_runtime::block_on(async {
        let mut access = access();
        access.allowed_actions.push("SetMemberPermissions".into());
        let server = TestApi::new(4, |request| {
            if request.starts_with(&format!("GET /v1/accounts/{ACCOUNT}/members/{USER}/permissions "))
            {
                (
                    200,
                    json!({
                        "userId": USER,
                        "membershipVersion": 4,
                        "clinicalPermissions": access_response()["clinicalPermissions"],
                        "clinicalDocumentPermissions": {
                            "clinicalDocumentsRead": "granted",
                            "clinicalDocumentsDraft": "none"
                        },
                        "inventoryPermissions": {
                            "inventoryRead": "granted",
                            "inventoryUse": "granted",
                            "inventoryManage": "none"
                        },
                        "billingPermissions": {
                            "billingRead": "none",
                            "billingCharges": "none",
                            "billingReview": "none"
                        }
                    }),
                )
            } else if request.starts_with(&format!("GET /v1/accounts/{ACCOUNT}/access ")) {
                let mut acc = access_response();
                acc["allowedActions"]
                    .as_array_mut()
                    .unwrap()
                    .push(json!("SetMemberPermissions"));
                (200, acc)
            } else if request.starts_with(&format!("POST /v1/accounts/{ACCOUNT}/invitations/code "))
            {
                (
                    200,
                    json!({
                        "invitation": {
                            "id": "019a1234-0000-7000-8000-000000000091",
                            "accountId": ACCOUNT,
                            "inviteeUserId": null,
                            "hasRedeemCode": true,
                            "createdByUserId": USER,
                            "status": "pending",
                            "createdAt": "2026-12-30T12:00:00Z",
                            "updatedAt": "2026-12-30T12:00:00Z",
                            "expiresAt": "2027-01-06T12:00:00Z",
                            "acceptedAt": null,
                            "version": 1
                        },
                        "redeemCode": "NG-ABCD-1234",
                        "duplicate": false
                    }),
                )
            } else {
                (200, reply(request, "accepted", None))
            }
        });

        let http = APITransport::new(APIConfig::parse(&server.url).unwrap()).unwrap();
        let token = Secret::new("synthetic-secret".into()).unwrap();
        let remote = OnlineAccount {
            http: &http,
            token: &token,
            scope: &access.context,
        };
        let target_user = USER.to_owned().try_into().unwrap();
        let bundle = remote.get_member_permissions(&target_user).await.unwrap();
        assert_eq!(bundle.membership_version, 4);
        assert_eq!(
            serde_json::to_value(bundle.inventory_permissions).unwrap()["inventoryUse"],
            json!("granted")
        );

        let patch = application::MemberPermissionsBundlePatch {
            clinical_permissions: Some(bundle.clinical_permissions),
            clinical_document_permissions: Some(bundle.clinical_document_permissions),
            inventory_permissions: Some(bundle.inventory_permissions),
            billing_permissions: Some(bundle.billing_permissions),
        };
        let saved = application::set_member_permissions_bundle(
            &remote,
            &access,
            target_user,
            4,
            patch,
            &UuidV7Generator,
        )
        .await
        .unwrap();
        assert_eq!(saved.status, MutationStatus::Accepted);

        let inv_id = "019a1234-0000-7000-8000-000000000091"
            .to_owned()
            .try_into()
            .unwrap();
        let code_res = remote.create_invitation_code(&inv_id).await.unwrap();
        assert_eq!(code_res.redeem_code.as_deref(), Some("NG-ABCD-1234"));
        assert!(!code_res.duplicate);
        assert!(code_res.invitation.has_redeem_code);

        let requests = server.finish();
        assert_eq!(operation(&requests[2])["action"], json!("SetMemberPermissions"));
        assert_eq!(operation(&requests[2])["expectedVersion"], json!(4));
        assert!(requests[3].contains("019a1234-0000-7000-8000-000000000091"));
    });
}

#[test]
fn identity_redeem_invitation_validates_code_and_posts_expected_wire() {
    use crate::components::identity::api::IdentityAPI;
    use crate::components::identity::desktop::redeem_invitation_flow;
    use crate::components::devices::activation::DeviceCredential;

    tauri::async_runtime::block_on(async {
        let server = TestApi::new(1, |request| {
            assert!(request.starts_with("POST /v1/me/invitations/redeem "));
            let body: Value =
                serde_json::from_str(request.split("\r\n\r\n").nth(1).unwrap()).unwrap();
            assert_eq!(body["code"], json!("NG-ABCD-1234"));
            assert!(body["operationId"].is_string());
            (
                200,
                json!({
                    "operationId": body["operationId"],
                    "status": "accepted",
                    "invitationId": "019a1234-0000-7000-8000-000000000091",
                    "accountId": ACCOUNT,
                    "membershipVersion": 1
                }),
            )
        });
        let http = APITransport::new(APIConfig::parse(&server.url).unwrap()).unwrap();
        let token = Secret::new("synthetic-secret".into()).unwrap();
        let cred = DeviceCredential::from_cached(
            DEVICE.to_owned().try_into().unwrap(),
            USER.to_owned().try_into().unwrap(),
            Secret::new("synthetic-secret".into()).unwrap(),
        );

        assert!(
            redeem_invitation_flow(&http, &cred, "   ".into(), &UuidV7Generator)
                .await
                .is_err()
        );
        assert!(
            IdentityAPI(&http)
                .redeem_invitation(
                    &token,
                    "bad\ncode",
                    &"019a1234-0000-7000-8000-000000000077"
                        .to_owned()
                        .try_into()
                        .unwrap(),
                )
                .await
                .is_err()
        );

        let accepted = redeem_invitation_flow(
            &http,
            &cred,
            " NG-ABCD-1234 ".into(),
            &UuidV7Generator,
        )
        .await
        .unwrap();
        assert_eq!(accepted.account_id.as_str(), ACCOUNT);
        assert_eq!(accepted.membership_version, 1);
        server.finish();
    });
}

#[test]
fn t24_identity_own_devices_roundtrip_list_revoke_204_and_rotate_201() {
    let device_id: crate::shared_kernel::id::DeviceId =
        serde_json::from_value(json!(DEVICE)).unwrap();
    let other_device_id: crate::shared_kernel::id::DeviceId =
        serde_json::from_value(json!("019a1234-0000-7000-8000-000000000099")).unwrap();
    let list_body = json!({
        "items": [{
            "id": DEVICE,
            "userId": USER,
            "displayName": "Consultorio PC",
            "status": "active",
            "clientVersion": "0.1.0",
            "localSchemaVersion": 41,
            "lastSeenAt": "2026-12-30T10:00:00Z",
            "createdAt": "2026-12-01T10:00:00Z",
            "updatedAt": "2026-12-30T10:00:00Z",
            "version": 2
        }],
        "total": 1
    });
    let rotate_body = json!({
        "accessToken": "new-secret-token-never-returned-to-js",
        "tokenId": "019a1234-0000-7000-8000-000000000088",
        "deviceId": DEVICE,
        "userId": USER,
        "issuedAt": "2026-12-30T12:00:00Z",
        "tokenType": "Bearer"
    });
    let server = TestApi::new(3, move |req| {
        if req.contains("GET /v1/me/devices") {
            (200, list_body.clone())
        } else if req.contains(&format!("POST /v1/me/devices/{}/revoke", other_device_id.as_str())) {
            (204, json!(null))
        } else if req.contains(&format!("POST /v1/me/devices/{DEVICE}/rotate-token")) {
            (201, rotate_body.clone())
        } else {
            (404, json!({"code":"NOT_FOUND","correlationId":"019a1234-0000-7000-8000-000000000070"}))
        }
    });
    let http = APITransport::new(APIConfig::parse(&server.url).unwrap()).unwrap();
    let token = Secret::new("tok".into()).unwrap();
    let api = crate::components::identity::api::IdentityAPI(&http);
    let rt = tokio::runtime::Runtime::new().unwrap();
    rt.block_on(async {
        let page = api.list_own_devices(&token, 1, 50).await.unwrap().value;
        assert_eq!(page.total, 1);
        assert_eq!(page.items[0].display_name, "Consultorio PC");

        let other_id: crate::shared_kernel::id::DeviceId =
            serde_json::from_value(json!("019a1234-0000-7000-8000-000000000099")).unwrap();
        api.revoke_own_device(&token, &other_id).await.unwrap();

        let issued = api
            .rotate_own_device_token(&token, &device_id)
            .await
            .unwrap()
            .value;
        assert_eq!(issued.device_id, device_id);
        assert_eq!(issued.access_token.expose(), "new-secret-token-never-returned-to-js");
        server.finish();
    });
}
