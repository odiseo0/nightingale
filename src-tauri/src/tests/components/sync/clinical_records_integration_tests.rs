use crate::components::clinical_records::NewCondition;
use crate::components::clinical_records::adapters::projector::ClinicalProjector;
use crate::components::clinical_records::application::{ClinicalRecords, Section};
use crate::components::clinical_records::domain::*;
use crate::components::sync::download::{ChangeDownloader, DownloadOutcome};
use crate::components::sync::snapshot::{SnapshotMode, SnapshotOutcome, SnapshotRecovery};
use crate::platform::{config::APIConfig, http::APITransport, test_api::TestApi};
use crate::shared_kernel::id::OperationId;
use crate::shared_kernel::{SystemClock, UuidV7Generator};
use crate::tests::components::sync::download_tests::{Database, credential, cursor, scope};
use serde_json::{Value, json};

const PATIENT: &str = "019a1234-0000-7000-8000-000000000010";
const REMOTE: &str = "019a1234-0000-7000-8000-000000000011";
const SNAPSHOT: &str = "019a1234-0000-7000-8000-000000000030";

fn condition(version: i64) -> Value {
    json!({"conditionId":REMOTE,"patientId":PATIENT,"name":"Synthetic remote","clinicalStatus":"active","verificationStatus":"confirmed","sourceType":"professional","onsetDate":"2026","abatementDate":null,"correctionReason":null,"createdAt":"2026-11-17T12:00:00Z","updatedAt":"2026-11-17T12:00:00Z","version":version})
}
fn access() -> Value {
    let s = scope();
    json!({"accountId":s.account_id,"userId":s.user_id,"deviceId":s.device_id,"permissionEpoch":1,"role":"owner","status":"active","allowedActions":[],"clinicalPermissions":{"clinicalProfile":"none","conditions":"read_write","allergies":"none","encounters":"none","notes":"none","measurements":"none","immunizations":"none","antecedents":"none","carePlans":"none","declaredMedications":"none","diagnosticReports":"none","specialtyTemplates":"none"}})
}

#[test]
fn clinical_capture_delta_and_reopen_preserve_scope_and_outbox() {
    tauri::async_runtime::block_on(async {
        let db = Database::new();
        db.data
            .lock()
            .unwrap()
            .execute("DELETE FROM sync_cursor", [])
            .unwrap();
        let snapshot = json!({"snapshotId":SNAPSHOT,"accountId":scope().account_id,"contractVersion":1,"modelRevision":"api-v1.3","window":cursor("base").window["window"],"baseCursor":"clinical-base","expiresAt":"2099-11-17T23:00:00Z","itemCount":1,"clinicalSections":["conditions"]});
        let api = TestApi::new(7, move |request| {
            if request.contains("/access ") {
                (200, access())
            } else if request.starts_with("POST ") {
                let body: Value =
                    serde_json::from_str(request.split_once("\r\n\r\n").unwrap().1).unwrap();
                assert_eq!(body, json!({"includeClinical":true}));
                (200, snapshot.clone())
            } else if request.contains("/items?") {
                (
                    200,
                    json!({"items":[{"entityType":"patient_condition","entityKey":REMOTE,"entityVersion":1,"state":condition(1)}],"total":1}),
                )
            } else if request.starts_with("DELETE ") {
                (204, Value::Null)
            } else if request.contains("/sync/changes?") {
                assert!(request.contains("cursor=clinical-base"));
                (
                    200,
                    json!({"groups":[{"groupId":"019a1234-0000-7000-8000-000000000040","operationId":"019a1234-0000-7000-8000-000000000041","acceptedAt":"2026-11-17T12:00:00Z","changes":[{"entityType":"patient_condition","entityKey":REMOTE,"entityVersion":2,"changeKind":"upsert","state":condition(2)}]}],"nextCursor":"clinical-next","hasMore":false}),
                )
            } else {
                (200, snapshot.clone())
            }
        });
        let config = APIConfig::parse(&api.url).unwrap();
        let http = APITransport::new(APIConfig::parse(&api.url).unwrap()).unwrap();
        let access = crate::tests::components::clinical_records::test_support::access();
        let local = {
            let mut connection = db.data.lock().unwrap();
            ClinicalRecords {
                connection: &mut connection,
                access: &access,
            }
            .create_condition(
                NewCondition {
                    patient_id: PATIENT.into(),
                    name: "Synthetic local".into(),
                    clinical_status: ConditionClinicalStatus::Active,
                    verification_status: ConditionVerificationStatus::Unconfirmed,
                    source_type: SourceType::Patient,
                    onset_date: None,
                    abatement_date: None,
                icd10_code: None,
                icd10_display: None,
                },
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap()
        };
        assert!(matches!(
            local,
            crate::components::clinical_records::application::MutationOutcome::Saved { .. }
        ));
        let recovery = SnapshotRecovery {
            http: &http,
            database: &db.data,
        };
        assert!(matches!(
            recovery
                .rebuild(
                    &credential(&config),
                    &scope(),
                    &SystemClock,
                    SnapshotMode::Resume,
                    &ClinicalProjector
                )
                .await
                .unwrap(),
            SnapshotOutcome::Installed {
                cleanup_pending: false
            }
        ));
        assert_eq!(db.cursor().cursor, "clinical-base");
        assert_eq!(
            db.cursor().window["clinicalSections"],
            json!(["conditions"])
        );
        assert_eq!(
            db.data
                .lock()
                .unwrap()
                .query_row("SELECT count(*) FROM sync_outbox", [], |row| row
                    .get::<_, i64>(0))
                .unwrap(),
            1
        );
        assert!(matches!(
            ChangeDownloader {
                http: &http,
                database: &db.data
            }
            .download_clinical(
                &credential(&config),
                &scope(),
                &SystemClock,
                &ClinicalProjector
            )
            .await
            .unwrap(),
            DownloadOutcome::Complete { pages: 1 }
        ));
        assert_eq!(db.cursor().cursor, "clinical-next");
        let mut connection = crate::platform::sqlite::open(&db.path).unwrap();
        let view = ClinicalRecords {
            connection: &mut connection,
            access: &access,
        }
        .read(Section::Conditions, REMOTE)
        .unwrap();
        assert_eq!(view.accepted.unwrap().version, 2);
        assert_eq!(
            connection
                .query_row("SELECT count(*) FROM clinical_local", [], |row| row
                    .get::<_, i64>(0))
                .unwrap(),
            1
        );
        api.finish();
    });
}

#[test]
fn clinical_lost_response_and_duplicate_keep_one_effect_and_identity() {
    tauri::async_runtime::block_on(async {
        use crate::components::sync::dispatch::OutboxDispatcher;
        use std::sync::{Arc, Mutex};
        let db = Database::new();
        let access = crate::tests::components::clinical_records::test_support::access();
        let outcome = {
            let mut connection = db.data.lock().unwrap();
            ClinicalRecords {
                connection: &mut connection,
                access: &access,
            }
            .create_condition(
                NewCondition {
                    patient_id: PATIENT.into(),
                    name: "Synthetic lost response".into(),
                    clinical_status: ConditionClinicalStatus::Active,
                    verification_status: ConditionVerificationStatus::Unconfirmed,
                    source_type: SourceType::Patient,
                    onset_date: None,
                    abatement_date: None,
                icd10_code: None,
                icd10_display: None,
                },
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap()
        };
        let crate::components::clinical_records::application::MutationOutcome::Saved {
            operation_id,
        } = outcome
        else {
            panic!("expected save")
        };
        let operation = OperationId::try_from(operation_id.clone()).unwrap();
        let state = Arc::new(Mutex::new((None::<String>, 0usize)));
        let server = state.clone();
        let id = operation_id.clone();
        let api = TestApi::new(6, move |request| {
            if request.contains("/access ") {
                let mut access =
                    crate::tests::components::sync::download_tests::access(1, "active");
                access["allowedActions"] = json!(["CreatePatientCondition"]);
                (200, access)
            } else if request.contains("/sync/operations/") {
                (
                    200,
                    json!({"operationId":id,"status":"accepted","entityVersion":1,"state":null,"error":null}),
                )
            } else {
                let body = request.split_once("\r\n\r\n").unwrap().1.to_owned();
                let mut state = server.lock().unwrap();
                if let Some(original) = &state.0 {
                    assert_eq!(original, &body);
                    state.1 += 1;
                    let original_result = json!({"operationId":id,"status":"accepted","entityVersion":1,"state":null,"error":null});
                    (
                        200,
                        json!({"results":[{"operationId":id,"status":"duplicate","entityVersion":null,"state":null,"error":null,"originalResult":original_result}],"correlationId":"019a1234-0000-7000-8000-000000000099"}),
                    )
                } else {
                    state.0 = Some(body);
                    state.1 += 1;
                    (0, Value::Null)
                }
            }
        });
        let config = APIConfig::parse(&api.url).unwrap();
        let http = APITransport::new(APIConfig::parse(&api.url).unwrap()).unwrap();
        let dispatcher = OutboxDispatcher {
            http: &http,
            database: &db.data,
        };
        db.data
            .lock()
            .unwrap()
            .execute("UPDATE sync_outbox SET next_attempt_at=0", [])
            .unwrap();
        let first = dispatcher
            .dispatch(
                &credential(&config),
                &scope(),
                &SystemClock,
                &UuidV7Generator,
            )
            .await;
        if let Ok(outcome) = first {
            match outcome {
                crate::components::sync::dispatch::DispatchOutcome::Idle => panic!("dispatch idle"),
                crate::components::sync::dispatch::DispatchOutcome::Received { .. } => {
                    panic!("dispatch received")
                }
            }
        }
        db.data
            .lock()
            .unwrap()
            .execute("UPDATE sync_outbox SET next_attempt_at=0", [])
            .unwrap();
        dispatcher
            .recover(
                &credential(&config),
                &scope(),
                &operation,
                &SystemClock,
                &UuidV7Generator,
            )
            .await
            .unwrap();
        assert_eq!(
            db.data
                .lock()
                .unwrap()
                .query_row("SELECT status FROM sync_outbox", [], |row| row
                    .get::<_, String>(0))
                .unwrap(),
            "accepted"
        );
        db.data
            .lock()
            .unwrap()
            .execute(
                "UPDATE sync_outbox SET status='pending',result=NULL,next_attempt_at=NULL",
                [],
            )
            .unwrap();
        dispatcher
            .dispatch(
                &credential(&config),
                &scope(),
                &SystemClock,
                &UuidV7Generator,
            )
            .await
            .unwrap();
        assert_eq!(state.lock().unwrap().1, 2);
        assert_eq!(
            db.data
                .lock()
                .unwrap()
                .query_row("SELECT count(*) FROM sync_outbox", [], |row| row
                    .get::<_, i64>(0))
                .unwrap(),
            1
        );
        api.finish();
    });
}
