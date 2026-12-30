use super::test_support::*;
use crate::components::clinical_records::application::{
    ClinicalRecords, EditBase, MutationOutcome,
};
use crate::components::clinical_records::reports::{
    CorrectionInput, NewDiagnosticReport, NewDiagnosticResult, NewReportAttachment,
};
use crate::platform::http::APICode;
use crate::shared_kernel::{SystemClock, UuidV7Generator};
use rusqlite::params;
use serde_json::json;
use sha2::{Digest, Sha256};

fn new_report(patient: &str) -> NewDiagnosticReport {
    serde_json::from_value(json!({
        "patientId": patient,
        "sourceName": "Synthetic laboratory",
        "sourceType": "external_document",
        "reportKind": "laboratory",
        "reportStatus": "preliminary",
        "sampleDate": "2026-11-10",
        "issuedDate": "2026-11-15"
    }))
    .unwrap()
}

fn local_id(db: &Database, entity_type: &str) -> String {
    db.open()
        .query_row(
            "SELECT entity_id FROM clinical_local WHERE entity_type=?1 ORDER BY created_at DESC LIMIT 1",
            [entity_type],
            |row| row.get(0),
        )
        .unwrap()
}

fn provisional_base(db: &Database, entity_type: &str, id: &str) -> EditBase {
    let operation_id = db
        .open()
        .query_row(
            "SELECT operation_id FROM clinical_local WHERE entity_type=?1 AND entity_id=?2 ORDER BY created_at DESC LIMIT 1",
            params![entity_type, id],
            |row| row.get::<_, String>(0),
        )
        .unwrap();
    EditBase::LocalOperation(crate::shared_kernel::id::OperationId::try_from(operation_id).unwrap())
}

#[test]
fn reports_and_results_enforce_typed_values_and_atomic_correction() {
    let db = Database::new();
    let patient = "019a1234-0000-7000-8000-000000000010";
    let report_id = {
        let mut connection = db.open();
        let mut records = ClinicalRecords {
            connection: &mut connection,
            access: &access(),
        };
        let outcome = records
            .create_diagnostic_report(new_report(patient), &UuidV7Generator, &SystemClock)
            .unwrap();
        assert!(matches!(outcome, MutationOutcome::Saved { .. }));
        local_id(&db, "diagnostic_report")
    };

    let mut connection = db.open();
    let mut records = ClinicalRecords {
        connection: &mut connection,
        access: &access(),
    };

    // Numeric results require value + unit; text results require text.
    let outcome = records
        .add_diagnostic_result(
            serde_json::from_value::<NewDiagnosticResult>(json!({
                "reportId": report_id,
                "patientId": patient,
                "analyteName": "Synthetic analyte",
                "resultKind": "numeric"
            }))
            .unwrap(),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap_err();
    assert_eq!(outcome.code, "VALIDATION_ERROR");
    let outcome = records
        .add_diagnostic_result(
            serde_json::from_value::<NewDiagnosticResult>(json!({
                "reportId": report_id,
                "patientId": patient,
                "analyteName": "Synthetic analyte",
                "resultKind": "text",
                "value": 0
            }))
            .unwrap(),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap_err();
    assert_eq!(outcome.code, "VALIDATION_ERROR");

    // Zero values stay distinguishable.
    records
        .add_diagnostic_result(
            serde_json::from_value::<NewDiagnosticResult>(json!({
                "reportId": report_id,
                "patientId": patient,
                "analyteName": "Synthetic analyte",
                "resultKind": "numeric",
                "value": 0,
                "unit": "mg/dL"
            }))
            .unwrap(),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap();
    let result_id = local_id(&db, "diagnostic_report_result");
    let view = records
        .list_diagnostic_results(patient, &report_id)
        .unwrap();
    assert_eq!(view.len(), 1);
    assert_eq!(
        view[0].provisional.as_ref().unwrap().state["value"],
        json!("0")
    );

    // Corrections require a reason and unique result IDs.
    let bad = CorrectionInput {
        correction_reason: "Synthetic correction".into(),
        results: vec![
            serde_json::from_value(json!({
                "resultId": result_id,
                "analyteName": "A",
                "resultKind": "numeric",
                "value": 1,
                "unit": "mg/dL"
            }))
            .unwrap(),
            serde_json::from_value(json!({
                "resultId": result_id,
                "analyteName": "B",
                "resultKind": "text",
                "textValue": "duplicate id"
            }))
            .unwrap(),
        ],
    };
    let base = provisional_base(&db, "diagnostic_report", &report_id);
    let outcome = records
        .correct_diagnostic_report(&report_id, base, bad, &UuidV7Generator, &SystemClock)
        .unwrap_err();
    assert_eq!(outcome.code, "VALIDATION_ERROR");

    // A complete correction payload with a new result persists atomically.
    let new_result_id = "019a1234-0000-7000-8000-0000000000c1";
    let good = CorrectionInput {
        correction_reason: "Synthetic correction".into(),
        results: vec![
            serde_json::from_value(json!({
                "resultId": result_id,
                "analyteName": "Synthetic analyte",
                "resultKind": "numeric",
                "value": "5.0",
                "unit": "mg/dL"
            }))
            .unwrap(),
            serde_json::from_value(json!({
                "resultId": new_result_id,
                "analyteName": "Synthetic text",
                "resultKind": "text",
                "textValue": "Synthetic text result"
            }))
            .unwrap(),
        ],
    };
    let base = provisional_base(&db, "diagnostic_report", &report_id);
    let outcome = records
        .correct_diagnostic_report(&report_id, base, good, &UuidV7Generator, &SystemClock)
        .unwrap();
    assert!(matches!(outcome, MutationOutcome::Saved { .. }));
    let payload: String = db
        .open()
        .query_row(
            "SELECT payload FROM clinical_local WHERE action='CorrectDiagnosticReport' ORDER BY created_at DESC LIMIT 1",
            [],
            |row| row.get(0),
        )
        .unwrap();
    let payload: serde_json::Value = serde_json::from_str(&payload).unwrap();
    assert_eq!(payload["correctionReason"], json!("Synthetic correction"));
    assert_eq!(payload["results"].as_array().unwrap().len(), 2);

    // Entered-in-error results and reports are terminal.
    let base = provisional_base(&db, "diagnostic_report_result", &result_id);
    records
        .invalidate_diagnostic_result(
            &result_id,
            base,
            Some("Synthetic".into()),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap();
    let base = provisional_base(&db, "diagnostic_report_result", &result_id);
    let outcome = records
        .update_diagnostic_result(
            &result_id,
            base,
            json!({"analyteName": "Nope"}),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap_err();
    assert_eq!(outcome.code, "INVALID_STATE_TRANSITION");
}

#[test]
fn attachment_upload_validates_hash_size_and_persists_bytes_in_local_blob_store() {
    use crate::components::storage::blobs::{MAX_BLOB_BYTES, purge_blobs_for_user};

    let db = Database::new();
    let blobs_root = std::env::temp_dir().join(format!(
        "nightingale-t17-blobs-{}",
        uuid::Uuid::now_v7()
    ));
    let patient = "019a1234-0000-7000-8000-000000000010";
    // Test a realistic > 1 MB PDF payload (far above the legacy 47 KiB limit).
    let mut bytes = b"%PDF-1.4 synthetic large attachment\n".to_vec();
    bytes.resize(1_100_000, b'A');
    let sha256 = format!("{:x}", Sha256::digest(&bytes));
    let content_base64 =
        crate::tests::components::clinical_records::reports_support::encode(&bytes);

    let input = |byte_size: i64, sha: &str| NewReportAttachment {
        patient_id: patient.into(),
        report_id: None,
        file_name: "large-study.pdf".into(),
        content_type: "application/pdf".into(),
        byte_size,
        sha256: sha.into(),
        content_base64: content_base64.clone(),
    };

    // Wrong hash, wrong size, and uppercase hashes are rejected pre-persistence.
    for (label, candidate) in [
        ("hash", input(bytes.len() as i64, &"f".repeat(64))),
        ("size", input(bytes.len() as i64 - 1, &sha256)),
        ("case", input(bytes.len() as i64, &sha256.to_uppercase())),
    ] {
        let mut connection = db.open();
        let mut records = ClinicalRecords {
            connection: &mut connection,
            access: &access(),
        };
        assert!(
            records
                .queue_report_attachment(&blobs_root, candidate, &UuidV7Generator, &SystemClock)
                .is_err(),
            "{label} must fail"
        );
        drop(connection);
        let count: i64 = db
            .open()
            .query_row("SELECT count(*) FROM pending_blob_uploads", [], |row| {
                row.get(0)
            })
            .unwrap();
        assert_eq!(count, 0, "{label} must not persist");
    }

    // Oversized >15 MiB rejects with PAYLOAD_TOO_LARGE before base64_decode.
    let mut connection = db.open();
    let mut records = ClinicalRecords {
        connection: &mut connection,
        access: &access(),
    };
    let oversized_size_err = records
        .queue_report_attachment(
            &blobs_root,
            NewReportAttachment {
                patient_id: patient.into(),
                report_id: None,
                file_name: "huge.pdf".into(),
                content_type: "application/pdf".into(),
                byte_size: (MAX_BLOB_BYTES + 1) as i64,
                sha256: "a".repeat(64),
                content_base64: "not-valid-base64!!!".into(),
            },
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap_err();
    assert_eq!(oversized_size_err.code, "PAYLOAD_TOO_LARGE");

    // A valid >1 MB upload writes bytes to blobs_root and metadata to pending_blob_uploads,
    // with ZERO rows or contentBase64 in sync_outbox / clinical_local.
    let outcome = records
        .queue_report_attachment(
            &blobs_root,
            input(bytes.len() as i64, &sha256),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap();
    let attachment_id = match outcome {
        MutationOutcome::Saved { operation_id } => operation_id.as_str().to_owned(),
        MutationOutcome::NoChanges => panic!("expected saved"),
    };
    drop(connection);

    let outbox_count: i64 = db
        .open()
        .query_row(
            "SELECT count(*) FROM sync_outbox WHERE action='UploadReportAttachment'",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(outbox_count, 0, "no UploadReportAttachment in sync_outbox");

    let rel_path: String = db
        .open()
        .query_row(
            "SELECT local_rel_path FROM pending_blob_uploads WHERE attachment_id=?1",
            [&attachment_id],
            |row| row.get(0),
        )
        .unwrap();
    let blob_file = blobs_root.join(&rel_path);
    assert!(blob_file.exists(), "local PHI blob file must exist");
    assert_eq!(std::fs::read(&blob_file).unwrap().len(), bytes.len());

    // Restart durability: provisional stays visible without leaking bytes.
    let mut connection = db.open();
    let records = ClinicalRecords {
        connection: &mut connection,
        access: &access(),
    };
    let view = records.report_attachment_view(&attachment_id).unwrap();
    assert!(view.accepted.is_none());
    let prov = view.provisional.unwrap();
    assert_eq!(prov.expected_version, 0);
    assert_eq!(prov.state["fileName"], json!("large-study.pdf"));
    assert!(prov.state.get("contentBase64").is_none());

    // Logout / user purge securely removes local PHI blob file and queue row.
    let purged = purge_blobs_for_user(
        &mut connection,
        &blobs_root,
        access().context.user_id.as_str(),
    )
    .unwrap();
    assert_eq!(purged, 1);
    assert!(!blob_file.exists(), "PHI blob file must be deleted on logout");
    let _ = std::fs::remove_dir_all(&blobs_root);
}

#[test]
fn attachment_download_verifies_content_and_maps_failures() {
    tauri::async_runtime::block_on(async {
        use crate::components::clinical_records::adapters::online::ClinicalOnline;
        use crate::platform::{
            config::APIConfig, http::APITransport, secrets::Secret, test_api::TestApi,
        };

        let patient = "019a1234-0000-7000-8000-000000000010";
        let attachment = "019a1234-0000-7000-8000-0000000000d1";

        // Success: bytes come back verbatim with the wire content type.
        let server = crate::platform::http::testing::Server::respond(
            200,
            "Content-Type: application/pdf\r\nContent-Length: 18\r\n",
            |request| {
                assert!(request.contains(
                    "/patients/019a1234-0000-7000-8000-000000000010/report-attachments/019a1234-0000-7000-8000-0000000000d1/content "
                ));
                "%PDF-1.4 synthetic".to_owned()
            },
        );
        let http = APITransport::new(APIConfig::parse(server.config.base_url().as_str()).unwrap())
            .unwrap();
        let secret = Secret::new("synthetic-device".into()).unwrap();
        let online = ClinicalOnline {
            http: &http,
            token: &secret,
            access: &access(),
        };
        let content = online
            .download_attachment_content(patient, attachment)
            .await
            .unwrap();
        assert_eq!(content.bytes, b"%PDF-1.4 synthetic");
        assert_eq!(content.content_type.as_deref(), Some("application/pdf"));
        server.finish();

        // Report online metadata routes use exact paths.
        let api = TestApi::new(3, move |request| {
            assert!(request.starts_with("GET "));
            if request.contains("/diagnostic-reports?") {
                assert!(request.contains("page=1&shows=100"));
            } else if request
                .contains("/diagnostic-reports/019a1234-0000-7000-8000-000000000011/results?")
            {
                assert!(request.contains("shows=50"));
            } else {
                assert!(
                    request.contains("/report-attachments/019a1234-0000-7000-8000-0000000000d1 ")
                );
            }
            (200, json!({"items":[],"total":0}))
        });
        let http = APITransport::new(APIConfig::parse(&api.url).unwrap()).unwrap();
        let online = ClinicalOnline {
            http: &http,
            token: &secret,
            access: &access(),
        };
        online
            .diagnostic_report_list(patient, 1, 100)
            .await
            .unwrap();
        online
            .report_results(patient, "019a1234-0000-7000-8000-000000000011", 2, 50)
            .await
            .unwrap();
        online
            .attachment_metadata(patient, attachment)
            .await
            .unwrap();
        api.finish();

        // Unauthorized section never issues HTTP.
        let mut denied = access();
        denied.clinical_permissions = None;
        let http = APITransport::new(APIConfig::parse("http://127.0.0.1:1/").unwrap()).unwrap();
        let online = ClinicalOnline {
            http: &http,
            token: &secret,
            access: &denied,
        };
        let error = online
            .download_attachment_content(patient, attachment)
            .await
            .unwrap_err();
        assert_eq!(error.code, APICode::PermissionDenied);
        let error = online
            .attachment_metadata(patient, attachment)
            .await
            .unwrap_err();
        assert_eq!(error.code, APICode::PermissionDenied);
    });
}

#[test]
fn report_attachments_list_filters_by_report_and_enforces_access() {
    let db = Database::new();
    let blobs_root = std::env::temp_dir().join(format!(
        "nightingale-t17-list-{}",
        uuid::Uuid::now_v7()
    ));
    let patient = "019a1234-0000-7000-8000-000000000010";
    let mut connection = db.open();
    let mut records = ClinicalRecords {
        connection: &mut connection,
        access: &access(),
    };

    records
        .create_diagnostic_report(new_report(patient), &UuidV7Generator, &SystemClock)
        .unwrap();
    drop(connection);
    let r1 = local_id(&db, "diagnostic_report");

    let mut connection = db.open();
    let mut records = ClinicalRecords {
        connection: &mut connection,
        access: &access(),
    };
    records
        .create_diagnostic_report(new_report(patient), &UuidV7Generator, &SystemClock)
        .unwrap();
    drop(connection);
    let r2 = local_id(&db, "diagnostic_report");

    let bytes = b"synthetic-report-text";
    let sha = format!("{:x}", Sha256::digest(bytes));
    let b64 = crate::tests::components::clinical_records::reports_support::encode(bytes);

    let mut connection = db.open();
    let mut records = ClinicalRecords {
        connection: &mut connection,
        access: &access(),
    };
    records
        .queue_report_attachment(
            &blobs_root,
            NewReportAttachment {
                patient_id: patient.into(),
                report_id: Some(r1.clone()),
                file_name: "uno.txt".into(),
                content_type: "text/plain".into(),
                byte_size: bytes.len() as i64,
                sha256: sha.clone(),
                content_base64: b64.clone(),
            },
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap();
    records
        .queue_report_attachment(
            &blobs_root,
            NewReportAttachment {
                patient_id: patient.into(),
                report_id: Some(r2),
                file_name: "dos.txt".into(),
                content_type: "text/plain".into(),
                byte_size: bytes.len() as i64,
                sha256: sha,
                content_base64: b64,
            },
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap();

    let listed = records.list_report_attachments(patient, &r1).unwrap();
    assert_eq!(listed.len(), 1);
    let state = listed[0].visible().unwrap();
    assert_eq!(state["fileName"], "uno.txt");
    assert!(state.get("attachmentId").and_then(|v| v.as_str()).is_some());
    assert!(state.get("contentBase64").is_none());

    // Invalidating a locally queued attachment removes its queue row and local PHI file.
    let att_id = state["attachmentId"].as_str().unwrap().to_owned();
    let base = EditBase::LocalOperation(
        crate::shared_kernel::id::OperationId::try_from(att_id.clone()).unwrap(),
    );
    records
        .invalidate_report_attachment_with_blobs(
            Some(&blobs_root),
            &att_id,
            base,
            Some("error de carga".into()),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap();
    assert!(records.list_report_attachments(patient, &r1).unwrap().is_empty());

    let mut denied = access();
    denied.clinical_permissions = None;
    let denied_records = ClinicalRecords {
        connection: &mut connection,
        access: &denied,
    };
    assert!(
        denied_records
            .list_report_attachments(patient, &r1)
            .is_err()
    );
    let _ = std::fs::remove_dir_all(&blobs_root);
}

#[test]
fn pending_blob_drain_waits_for_report_acceptance_retries_idempotently_and_wipes_phi() {
    use crate::components::storage::blobs::drain_pending_blob_uploads;
    use crate::platform::{config::APIConfig, http::APITransport, secrets::Secret};
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::sync::{
        Arc, Mutex,
        atomic::{AtomicUsize, Ordering},
    };
    use std::thread;
    use std::time::Duration;

    tauri::async_runtime::block_on(async {
        let db = Database::new();
        let blobs_root = std::env::temp_dir().join(format!(
            "nightingale-t17-drain-{}",
            uuid::Uuid::now_v7()
        ));
        let patient = "019a1234-0000-7000-8000-000000000010";
        let bytes = b"%PDF-1.4 multipart drain test".to_vec();
        let sha = format!("{:x}", Sha256::digest(&bytes));
        let b64 = crate::tests::components::clinical_records::reports_support::encode(&bytes);

        let (report_id, report_op_id, attachment_id) = {
            let mut connection = db.open();
            let mut records = ClinicalRecords {
                connection: &mut connection,
                access: &access(),
            };
            let rep_out = records
                .create_diagnostic_report(new_report(patient), &UuidV7Generator, &SystemClock)
                .unwrap();
            let rep_op = match rep_out {
                MutationOutcome::Saved { operation_id } => operation_id.as_str().to_owned(),
                _ => panic!("expected saved"),
            };
            drop(connection);
            let rid = local_id(&db, "diagnostic_report");

            let mut connection = db.open();
            let mut records = ClinicalRecords {
                connection: &mut connection,
                access: &access(),
            };
            let att_out = records
                .queue_report_attachment(
                    &blobs_root,
                    NewReportAttachment {
                        patient_id: patient.into(),
                        report_id: Some(rid.clone()),
                        file_name: "lab.pdf".into(),
                        content_type: "application/pdf".into(),
                        byte_size: bytes.len() as i64,
                        sha256: sha.clone(),
                        content_base64: b64,
                    },
                    &UuidV7Generator,
                    &SystemClock,
                )
                .unwrap();
            let aid = match att_out {
                MutationOutcome::Saved { operation_id } => operation_id.as_str().to_owned(),
                _ => panic!("expected saved"),
            };
            (rid, rep_op, aid)
        };

        let db_mutex = Mutex::new(db.open());
        let token = Secret::new("tok".into()).unwrap();
        let scope = access().context.clone();
        let blob_file = blobs_root
            .join(scope.account_id.as_str())
            .join(format!("{attachment_id}.bin"));
        assert!(blob_file.exists());

        // Step 1: While CreateDiagnosticReport is NOT accepted yet, drain MUST defer without HTTP (no 404!).
        let dead_http = APITransport::new(APIConfig::parse("http://127.0.0.1:1").unwrap()).unwrap();
        let deferred = drain_pending_blob_uploads(
            &db_mutex,
            &blobs_root,
            &dead_http,
            &token,
            &scope,
        )
        .await
        .unwrap();
        assert_eq!(deferred.uploaded, 0);
        assert_eq!(deferred.deferred, 1);
        assert!(blob_file.exists());

        // Step 2: Mark CreateDiagnosticReport accepted in sync_outbox and project into clinical_diagnostic_report_view.
        {
            let conn = db_mutex.lock().unwrap();
            conn.execute(
                "UPDATE sync_outbox SET status='accepted' WHERE operation_id=?1",
                [&report_op_id],
            )
            .unwrap();
            conn.execute(
                "INSERT INTO clinical_diagnostic_report_view (
                    account_id, user_id, device_id, entity_id, patient_id, state, version
                 ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1)",
                params![
                    scope.account_id.as_str(),
                    scope.user_id.as_str(),
                    scope.device_id.as_str(),
                    report_id,
                    patient,
                    json!({"reportId": report_id, "patientId": patient, "version": 1}).to_string(),
                ],
            )
            .unwrap();
        }

        // Step 3: Mock multipart server returns 503 on attempt 1, then 201 on attempt 2.
        // Verify BOTH attempts reuse the EXACT same idempotent attachmentId!
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let hits = Arc::new(AtomicUsize::new(0));
        let hits_srv = hits.clone();
        let aid_srv = attachment_id.clone();
        let rid_srv = report_id.clone();
        let sha_srv = sha.clone();
        let server_thread = thread::spawn(move || {
            for attempt in 0..2 {
                let (mut socket, _) = listener.accept().unwrap();
                socket
                    .set_read_timeout(Some(Duration::from_secs(5)))
                    .unwrap();
                let mut raw = Vec::new();
                let mut chunk = [0u8; 4096];
                let mut expected_total: Option<usize> = None;
                loop {
                    let n = socket.read(&mut chunk).unwrap();
                    if n == 0 {
                        break;
                    }
                    raw.extend_from_slice(&chunk[..n]);
                    if expected_total.is_none()
                        && let Some(pos) = raw.windows(4).position(|w| w == b"\r\n\r\n")
                    {
                        let headers = String::from_utf8_lossy(&raw[..pos]);
                        let content_len = headers
                            .lines()
                            .find_map(|line| {
                                let (k, v) = line.split_once(':')?;
                                k.eq_ignore_ascii_case("content-length")
                                    .then(|| v.trim().parse::<usize>().ok())
                                    .flatten()
                            })
                            .unwrap_or(0);
                        expected_total = Some(pos + 4 + content_len);
                    }
                    if expected_total.is_some_and(|total| raw.len() >= total) {
                        break;
                    }
                }
                let req = String::from_utf8_lossy(&raw);
                assert!(req.contains("POST /v1/accounts/"));
                assert!(req.contains("/report-attachments HTTP/1.1"));
                assert!(req.contains("multipart/form-data"));
                assert!(req.contains(&aid_srv), "attempt {attempt} must reuse attachmentId");
                assert!(req.contains(&rid_srv), "attempt {attempt} must include reportId");
                assert!(req.contains(&sha_srv), "attempt {attempt} must include sha256");
                hits_srv.fetch_add(1, Ordering::SeqCst);

                if attempt == 0 {
                    let body = json!({
                        "code": "SERVICE_UNAVAILABLE",
                        "correlationId": "019a1234-0000-7000-8000-000000000004"
                    })
                    .to_string();
                    let resp = format!(
                        "HTTP/1.1 503 Service Unavailable\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                        body.len(),
                        body
                    );
                    socket.write_all(resp.as_bytes()).unwrap();
                } else {
                    let body = json!({
                        "attachmentId": aid_srv,
                        "patientId": patient,
                        "reportId": rid_srv,
                        "fileName": "lab.pdf",
                        "contentType": "application/pdf",
                        "byteSize": bytes.len(),
                        "sha256": sha_srv,
                        "recordStatus": "valid",
                        "version": 1
                    })
                    .to_string();
                    let resp = format!(
                        "HTTP/1.1 201 Created\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                        body.len(),
                        body
                    );
                    socket.write_all(resp.as_bytes()).unwrap();
                }
            }
        });

        let http = APITransport::new(APIConfig::parse(&format!("http://{addr}")).unwrap()).unwrap();

        // Attempt 1 (503) -> stays pending with same attachmentId and file intact
        let r1 = drain_pending_blob_uploads(&db_mutex, &blobs_root, &http, &token, &scope)
            .await
            .unwrap();
        assert_eq!(r1.uploaded, 0);
        assert_eq!(r1.deferred, 1);
        assert!(blob_file.exists());

        // Attempt 2 (201) -> projects accepted metadata, removes queue row, securely wipes PHI blob
        let r2 = drain_pending_blob_uploads(&db_mutex, &blobs_root, &http, &token, &scope)
            .await
            .unwrap();
        assert_eq!(r2.uploaded, 1);
        assert_eq!(hits.load(Ordering::SeqCst), 2);
        assert!(!blob_file.exists(), "local PHI blob file must be wiped after upload");

        let conn = db_mutex.lock().unwrap();
        let remaining_queue: i64 = conn
            .query_row("SELECT count(*) FROM pending_blob_uploads", [], |r| r.get(0))
            .unwrap();
        assert_eq!(remaining_queue, 0);
        let accepted_count: i64 = conn
            .query_row(
                "SELECT count(*) FROM clinical_report_attachment_view WHERE entity_id=?1",
                [&attachment_id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(accepted_count, 1);

        server_thread.join().unwrap();
        let _ = std::fs::remove_dir_all(&blobs_root);
    });
}

#[test]
fn add_diagnostic_results_batch_is_atomic_all_or_nothing() {
    let db = Database::new();
    let patient = "01900000-0000-7000-8000-000000000077";
    let report_id = {
        let mut connection = db.open();
        let mut records = ClinicalRecords {
            connection: &mut connection,
            access: &access(),
        };
        records
            .create_diagnostic_report(new_report(patient), &UuidV7Generator, &SystemClock)
            .unwrap();
        local_id(&db, "diagnostic_report")
    };

    let make_res = |analyte: &str, unit: Option<&str>| -> NewDiagnosticResult {
        serde_json::from_value(json!({
            "reportId": report_id,
            "patientId": patient,
            "analyteName": analyte,
            "resultKind": "numeric",
            "value": 13.4,
            "unit": unit,
            "referenceLow": 12.0,
            "referenceHigh": 16.0
        }))
        .unwrap()
    };

    let mut connection = db.open();
    let mut records = ClinicalRecords {
        connection: &mut connection,
        access: &access(),
    };

    // Empty batch rejected
    assert!(
        records
            .add_diagnostic_results_batch(vec![], &UuidV7Generator, &SystemClock)
            .is_err()
    );

    // Second analyte invalid (missing unit for numeric result) -> 0 rows persisted
    assert!(
        records
            .add_diagnostic_results_batch(
                vec![make_res("Hemoglobina", Some("g/dL")), make_res("Glucosa", None)],
                &UuidV7Generator,
                &SystemClock,
            )
            .is_err()
    );
    assert!(
        records
            .list_diagnostic_results(patient, &report_id)
            .unwrap()
            .is_empty()
    );

    // Valid batch of 2 analytes persists both atomically
    let outcomes = records
        .add_diagnostic_results_batch(
            vec![
                make_res("Hemoglobina", Some("g/dL")),
                make_res("Glucosa", Some("mg/dL")),
            ],
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap();
    assert_eq!(outcomes.len(), 2);
    assert_eq!(
        records
            .list_diagnostic_results(patient, &report_id)
            .unwrap()
            .len(),
        2
    );
}

#[test]
fn pending_blob_dependency_failure_wipes_phi_file_on_disk() {
    use crate::components::storage::blobs::drain_pending_blob_uploads;
    use crate::platform::{config::APIConfig, http::APITransport, secrets::Secret};
    use std::sync::Mutex;

    tauri::async_runtime::block_on(async {
        let db = Database::new();
        let patient = "01900000-0000-7000-8000-000000000056";
        let blobs_root =
            std::env::temp_dir().join(format!("nightingale-blobs-depfail-{}", uuid::Uuid::now_v7()));
        let bytes = b"%PDF-1.4\nphi sensitive attachment bytes".to_vec();
        let sha = format!("{:x}", Sha256::digest(&bytes));
        let b64 = crate::tests::components::clinical_records::reports_support::encode(&bytes);

        let (scope, report_op_id, attachment_id) = {
            let mut connection = db.open();
            let acc = access();
            let mut records = ClinicalRecords {
                connection: &mut connection,
                access: &acc,
            };
            let report_out = records
                .create_diagnostic_report(new_report(patient), &UuidV7Generator, &SystemClock)
                .unwrap();
            let report_op_id = match report_out {
                MutationOutcome::Saved { operation_id } => operation_id,
                MutationOutcome::NoChanges => panic!("expected saved report"),
            };
            drop(connection);
            let report_id = local_id(&db, "diagnostic_report");
            let mut connection = db.open();
            let mut records = ClinicalRecords {
                connection: &mut connection,
                access: &acc,
            };
            let att_out = records
                .queue_report_attachment(
                    &blobs_root,
                    serde_json::from_value(json!({
                        "patientId": patient,
                        "reportId": report_id,
                        "fileName": "phi.pdf",
                        "contentType": "application/pdf",
                        "byteSize": bytes.len(),
                        "sha256": sha,
                        "contentBase64": b64
                    }))
                    .unwrap(),
                    &UuidV7Generator,
                    &SystemClock,
                )
                .unwrap();
            let attachment_id = match att_out {
                MutationOutcome::Saved { operation_id } => operation_id,
                MutationOutcome::NoChanges => panic!("expected saved attachment"),
            };
            (acc.context, report_op_id, attachment_id)
        };

        let blob_file = blobs_root
            .join(scope.account_id.as_str())
            .join(format!("{attachment_id}.bin"));
        assert!(blob_file.exists());

        // Mark parent CreateDiagnosticReport as rejected in sync_outbox
        {
            let conn = db.open();
            conn.execute(
                "UPDATE sync_outbox SET status='rejected' WHERE operation_id=?1",
                [&report_op_id],
            )
            .unwrap();
        }

        let db_mutex = Mutex::new(db.open());
        let http = APITransport::new(APIConfig::parse("http://127.0.0.1:9").unwrap()).unwrap();
        let token = Secret::new("tok".into()).unwrap();
        let summary = drain_pending_blob_uploads(&db_mutex, &blobs_root, &http, &token, &scope)
            .await
            .unwrap();
        assert_eq!(summary.failed, 1);
        assert!(
            !blob_file.exists(),
            "PHI blob file must be securely wiped when parent report dependency fails"
        );
        let _ = std::fs::remove_dir_all(&blobs_root);
    });
}

#[test]
fn attachment_download_transport_supports_15_mib_attachments() {
    use crate::components::storage::blobs::MAX_BLOB_BYTES;
    use crate::platform::{config::APIConfig, http::APITransport, secrets::Secret};
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::thread;

    tauri::async_runtime::block_on(async {
        let payload_len = 9 * 1024 * 1024; // > 8 MiB default limit, <= 15 MiB MAX_BLOB_BYTES
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let server = thread::spawn(move || {
            let (mut socket, _) = listener.accept().unwrap();
            let mut req_buf = [0u8; 2048];
            let _ = socket.read(&mut req_buf).unwrap();
            let header = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: application/pdf\r\nContent-Length: {payload_len}\r\nConnection: close\r\n\r\n"
            );
            socket.write_all(header.as_bytes()).unwrap();
            let chunk = vec![b'A'; 65536];
            let mut remaining = payload_len;
            while remaining > 0 {
                let n = remaining.min(chunk.len());
                socket.write_all(&chunk[..n]).unwrap();
                remaining -= n;
            }
        });

        let http = APITransport::new(APIConfig::parse(&format!("http://{addr}")).unwrap())
            .unwrap()
            .with_response_limit(MAX_BLOB_BYTES);
        let token = Secret::new("tok".into()).unwrap();
        let acc = access();
        let online = crate::components::clinical_records::adapters::online::ClinicalOnline {
            http: &http,
            token: &token,
            access: &acc,
        };
        let downloaded = online
            .download_attachment_content(
                "019a1234-0000-7000-8000-000000000010",
                "019a1234-0000-7000-8000-0000000000d1",
            )
            .await
            .unwrap();
        assert_eq!(downloaded.bytes.len(), payload_len);
        server.join().unwrap();
    });
}

#[test]
fn in_flight_blob_invalidation_prevents_resurrection_and_enqueues_remote_invalidation() {
    use crate::components::storage::blobs::{
        CancelBlobOutcome, cancel_pending_blob_for_invalidation, drain_pending_blob_uploads,
    };
    use crate::platform::{config::APIConfig, http::APITransport, secrets::Secret};
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::sync::{Arc, Mutex, mpsc};
    use std::thread;
    use std::time::Duration;

    tauri::async_runtime::block_on(async {
        let db = Database::new();
        let blobs_root = std::env::temp_dir().join(format!(
            "nightingale-inflight-race-{}",
            uuid::Uuid::now_v7()
        ));
        let patient = "019a1234-0000-7000-8000-000000000010";
        let bytes = b"%PDF-1.4 inflight race test".to_vec();
        let sha = format!("{:x}", Sha256::digest(&bytes));
        let b64 = crate::tests::components::clinical_records::reports_support::encode(&bytes);
        let scope = access().context.clone();

        let attachment_id = {
            let mut conn = db.open();
            let mut records = ClinicalRecords {
                connection: &mut conn,
                access: &access(),
            };
            let out = records
                .queue_report_attachment(
                    &blobs_root,
                    NewReportAttachment {
                        patient_id: patient.into(),
                        report_id: None,
                        file_name: "race.pdf".into(),
                        content_type: "application/pdf".into(),
                        byte_size: bytes.len() as i64,
                        sha256: sha.clone(),
                        content_base64: b64,
                    },
                    &UuidV7Generator,
                    &SystemClock,
                )
                .unwrap();
            match out {
                MutationOutcome::Saved { operation_id } => operation_id,
                _ => panic!("expected saved"),
            }
        };

        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let (req_tx, req_rx) = mpsc::channel::<()>();
        let (reply_tx, reply_rx) = mpsc::channel::<()>();
        let aid_srv = attachment_id.clone();
        let sha_srv = sha.clone();
        let bytes_len = bytes.len();

        let server = thread::spawn(move || {
            let (mut socket, _) = listener.accept().unwrap();
            socket
                .set_read_timeout(Some(Duration::from_secs(5)))
                .unwrap();
            let mut raw = Vec::new();
            let mut chunk = [0u8; 4096];
            let mut expected_total: Option<usize> = None;
            loop {
                let n = socket.read(&mut chunk).unwrap();
                if n == 0 {
                    break;
                }
                raw.extend_from_slice(&chunk[..n]);
                if expected_total.is_none()
                    && let Some(pos) = raw.windows(4).position(|w| w == b"\r\n\r\n")
                {
                    let headers = String::from_utf8_lossy(&raw[..pos]);
                    let content_len = headers
                        .lines()
                        .find_map(|line| {
                            let (k, v) = line.split_once(':')?;
                            k.eq_ignore_ascii_case("content-length")
                                .then(|| v.trim().parse::<usize>().ok())
                                .flatten()
                        })
                        .unwrap_or(0);
                    expected_total = Some(pos + 4 + content_len);
                }
                if expected_total.is_some_and(|total| raw.len() >= total) {
                    break;
                }
            }
            // Notify main test that HTTP multipart POST is in-flight!
            req_tx.send(()).unwrap();
            // Wait until clinician invalidates attachment concurrently.
            reply_rx.recv_timeout(Duration::from_secs(5)).unwrap();

            let body = json!({
                "attachmentId": aid_srv,
                "patientId": patient,
                "reportId": null,
                "fileName": "race.pdf",
                "contentType": "application/pdf",
                "byteSize": bytes_len,
                "sha256": sha_srv,
                "recordStatus": "valid",
                "version": 1
            })
            .to_string();
            let resp = format!(
                "HTTP/1.1 201 Created\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                body.len(),
                body
            );
            socket.write_all(resp.as_bytes()).unwrap();
        });

        let db_mutex = Arc::new(Mutex::new(db.open()));
        let db_for_cancel = db_mutex.clone();
        let blobs_for_cancel = blobs_root.clone();
        let scope_for_cancel = scope.clone();
        let aid_for_cancel = attachment_id.clone();

        let cancel_thread = thread::spawn(move || {
            req_rx.recv_timeout(Duration::from_secs(5)).unwrap();
            let outcome = {
                let mut conn = db_for_cancel.lock().unwrap();
                cancel_pending_blob_for_invalidation(
                    &mut conn,
                    &blobs_for_cancel,
                    &scope_for_cancel,
                    &aid_for_cancel,
                    Some("Cargado por error durante subida"),
                    1_700_000_000_000,
                )
                .unwrap()
            };
            assert_eq!(outcome, CancelBlobOutcome::MarkedInvalidating);
            reply_tx.send(()).unwrap();
        });

        let http = APITransport::new(APIConfig::parse(&format!("http://{addr}")).unwrap()).unwrap();
        let token = Secret::new("tok".into()).unwrap();
        let summary = drain_pending_blob_uploads(&db_mutex, &blobs_root, &http, &token, &scope)
            .await
            .unwrap();
        cancel_thread.join().unwrap();
        server.join().unwrap();

        assert_eq!(summary.uploaded, 0);
        assert_eq!(summary.invalidations_enqueued, 1);
        let conn = db_mutex.lock().unwrap();
        let outbox_action: String = conn
            .query_row(
                "SELECT action FROM sync_outbox WHERE entity_type='report_attachment' AND entity_key=?1",
                [serde_json::to_string(&attachment_id).unwrap()],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(outbox_action, "InvalidateReportAttachment");

        let records = ClinicalRecords {
            connection: &mut db.open(),
            access: &access(),
        };
        let view = records.report_attachment_view(&attachment_id).unwrap();
        assert_eq!(
            view.visible().unwrap()["recordStatus"],
            json!("entered-in-error"),
            "invalidated in-flight attachment must never resurrect as valid"
        );
        let _ = std::fs::remove_dir_all(&blobs_root);
    });
}

#[test]
fn drain_classifies_422_permanent_403_subscription_suspended_and_401_user_purge() {
    use crate::components::storage::blobs::drain_pending_blob_uploads_scheduled;
    use crate::platform::{config::APIConfig, http::APITransport, secrets::Secret};
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::sync::Mutex;
    use std::thread;

    tauri::async_runtime::block_on(async {
        let db = Database::new();
        let blobs_root = std::env::temp_dir().join(format!(
            "nightingale-classify-{}",
            uuid::Uuid::now_v7()
        ));
        let patient = "019a1234-0000-7000-8000-000000000010";
        let bytes = b"%PDF-1.4 classify test".to_vec();
        let sha = format!("{:x}", Sha256::digest(&bytes));
        let b64 = crate::tests::components::clinical_records::reports_support::encode(&bytes);
        let scope = access().context.clone();

        let enqueue_one = |name: &str| -> String {
            let mut conn = db.open();
            let mut records = ClinicalRecords {
                connection: &mut conn,
                access: &access(),
            };
            match records
                .queue_report_attachment(
                    &blobs_root,
                    NewReportAttachment {
                        patient_id: patient.into(),
                        report_id: None,
                        file_name: name.into(),
                        content_type: "application/pdf".into(),
                        byte_size: bytes.len() as i64,
                        sha256: sha.clone(),
                        content_base64: b64.clone(),
                    },
                    &UuidV7Generator,
                    &SystemClock,
                )
                .unwrap()
            {
                MutationOutcome::Saved { operation_id } => operation_id,
                _ => panic!("expected saved"),
            }
        };

        let run_mock = |status_line: &'static str, code: &'static str| -> String {
            let listener = TcpListener::bind("127.0.0.1:0").unwrap();
            let addr = listener.local_addr().unwrap();
            thread::spawn(move || {
                let (mut sock, _) = listener.accept().unwrap();
                let _ = sock.set_read_timeout(Some(std::time::Duration::from_secs(5)));
                let mut raw = Vec::new();
                let mut chunk = [0u8; 4096];
                let mut expected_total: Option<usize> = None;
                loop {
                    let n = sock.read(&mut chunk).unwrap_or(0);
                    if n == 0 {
                        break;
                    }
                    raw.extend_from_slice(&chunk[..n]);
                    if expected_total.is_none()
                        && let Some(pos) = raw.windows(4).position(|w| w == b"\r\n\r\n")
                    {
                        let headers = String::from_utf8_lossy(&raw[..pos]);
                        let content_len = headers
                            .lines()
                            .find_map(|line| {
                                let (k, v) = line.split_once(':')?;
                                k.eq_ignore_ascii_case("content-length")
                                    .then(|| v.trim().parse::<usize>().ok())
                                    .flatten()
                            })
                            .unwrap_or(0);
                        expected_total = Some(pos + 4 + content_len);
                    }
                    if expected_total.is_some_and(|total| raw.len() >= total) {
                        break;
                    }
                }
                let body = json!({
                    "code": code,
                    "correlationId": "019a1234-0000-7000-8000-000000000004"
                })
                .to_string();
                let resp = format!(
                    "HTTP/1.1 {status_line}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    body.len(),
                    body
                );
                sock.write_all(resp.as_bytes()).unwrap();
            });
            format!("http://{addr}")
        };

        let token = Secret::new("tok".into()).unwrap();
        let db_mutex = Mutex::new(db.open());

        // 1) HTTP 422 INVALID_ATTACHMENT_CONTENT -> permanent failed + PHI wiped
        let aid_422 = enqueue_one("bad-422.pdf");
        let file_422 = blobs_root
            .join(scope.account_id.as_str())
            .join(format!("{aid_422}.bin"));
        let url = run_mock("422 Unprocessable Entity", "INVALID_ATTACHMENT_CONTENT");
        let http = APITransport::new(APIConfig::parse(&url).unwrap()).unwrap();
        let sum = drain_pending_blob_uploads_scheduled(
            &db_mutex, &blobs_root, &http, &token, &scope, false,
        )
        .await
        .unwrap();
        assert_eq!(sum.failed, 1);
        assert!(!sum.access_revoked);
        assert!(!file_422.exists(), "422 permanent failure must wipe PHI file");

        // 2) HTTP 403 SUBSCRIPTION_SUSPENDED -> deferred with backoff, NOT access_revoked, file kept
        let aid_sub = enqueue_one("sub-403.pdf");
        let file_sub = blobs_root
            .join(scope.account_id.as_str())
            .join(format!("{aid_sub}.bin"));
        let url = run_mock("403 Forbidden", "SUBSCRIPTION_SUSPENDED");
        let http = APITransport::new(APIConfig::parse(&url).unwrap()).unwrap();
        let sum = drain_pending_blob_uploads_scheduled(
            &db_mutex, &blobs_root, &http, &token, &scope, false,
        )
        .await
        .unwrap();
        assert_eq!(sum.deferred, 1);
        assert!(!sum.access_revoked);
        assert!(file_sub.exists(), "subscription suspended must keep queued blob");
        let next_attempt: Option<i64> = db_mutex
            .lock()
            .unwrap()
            .query_row(
                "SELECT next_attempt_at_millis FROM pending_blob_uploads WHERE attachment_id=?1",
                [&aid_sub],
                |r| r.get(0),
            )
            .unwrap();
        assert!(next_attempt.is_some(), "subscription suspended must set backoff");

        // 3) HTTP 403 AUTHENTICATION_REQUIRED -> HTTP status takes precedence over body code:
        //    account-scoped revocation (access_revoked = true, auth_invalidated = false),
        //    purging only current account blobs while preserving another account's blobs.
        let other_account_id: crate::shared_kernel::id::AccountId =
            serde_json::from_value(json!("019a1234-0000-7000-8000-000000000099")).unwrap();
        let other_scope = crate::shared_kernel::id::OperationContext {
            account_id: other_account_id.clone(),
            user_id: scope.user_id.clone(),
            device_id: scope.device_id.clone(),
            permission_epoch: 1,
        };
        let aid_other_acct = "019a1234-0000-7000-8000-000000000998";
        {
            let mut conn = db_mutex.lock().unwrap();
            crate::components::storage::blobs::enqueue_blob_upload(
                &mut conn,
                &blobs_root,
                &other_scope,
                crate::components::storage::blobs::EnqueueBlobInput {
                    attachment_id: aid_other_acct,
                    patient_id: patient,
                    report_id: None,
                    file_name: "other-acct.pdf",
                    content_type: "application/pdf",
                    sha256: &sha,
                    depends_on_operation_id: None,
                    bytes: &bytes,
                    now_millis: 1000,
                },
            )
            .unwrap();
        }
        let file_other_acct = blobs_root
            .join(other_account_id.as_str())
            .join(format!("{aid_other_acct}.bin"));
        assert!(file_other_acct.exists());

        let url = run_mock("403 Forbidden", "AUTHENTICATION_REQUIRED");
        let http = APITransport::new(APIConfig::parse(&url).unwrap()).unwrap();
        let sum = drain_pending_blob_uploads_scheduled(
            &db_mutex, &blobs_root, &http, &token, &scope, true,
        )
        .await
        .unwrap();
        assert!(sum.access_revoked);
        assert!(
            !sum.auth_invalidated,
            "HTTP 403 with body AUTHENTICATION_REQUIRED must stay account-scoped"
        );
        assert!(
            !file_sub.exists(),
            "403 must purge the denied account's queued PHI blobs"
        );
        assert!(
            file_other_acct.exists(),
            "403 must preserve queued PHI blobs belonging to other accounts of the same user"
        );

        // 4) HTTP 401 AUTHENTICATION_REQUIRED -> purges all user blobs across accounts and sets auth_invalidated
        let aid_401 = enqueue_one("auth-401.pdf");
        let file_401 = blobs_root
            .join(scope.account_id.as_str())
            .join(format!("{aid_401}.bin"));
        assert!(file_401.exists());
        let url = run_mock("401 Unauthorized", "AUTHENTICATION_REQUIRED");
        let http = APITransport::new(APIConfig::parse(&url).unwrap()).unwrap();
        let sum = drain_pending_blob_uploads_scheduled(
            &db_mutex, &blobs_root, &http, &token, &scope, true,
        )
        .await
        .unwrap();
        assert!(sum.access_revoked);
        assert!(sum.auth_invalidated);
        assert!(!file_401.exists(), "401 must purge current account PHI blobs");
        assert!(
            !file_other_acct.exists(),
            "401 must purge all remaining user PHI blobs across accounts"
        );
        let _ = std::fs::remove_dir_all(&blobs_root);
    });
}

#[test]
fn outbox_dispatch_state_respects_blob_backoff_and_stale_permission_epoch() {
    use crate::components::identity::desktop::{OutboxDispatchState, compute_outbox_dispatch_state};

    let db = Database::new();
    let blobs_root = std::env::temp_dir().join(format!(
        "nightingale-dispatch-{}",
        uuid::Uuid::now_v7()
    ));
    let patient = "019a1234-0000-7000-8000-000000000010";
    let bytes = b"%PDF-1.4 dispatch state".to_vec();
    let sha = format!("{:x}", Sha256::digest(&bytes));
    let b64 = crate::tests::components::clinical_records::reports_support::encode(&bytes);
    let scope = access().context.clone();
    let now = 1_700_000_000_000i64;

    let (report_op_id, attachment_id) = {
        let mut conn = db.open();
        let mut records = ClinicalRecords {
            connection: &mut conn,
            access: &access(),
        };
        let rep_op = match records
            .create_diagnostic_report(new_report(patient), &UuidV7Generator, &SystemClock)
            .unwrap()
        {
            MutationOutcome::Saved { operation_id } => operation_id,
            _ => panic!("expected saved"),
        };
        drop(conn);
        let report_id = local_id(&db, "diagnostic_report");
        let mut conn = db.open();
        let mut records = ClinicalRecords {
            connection: &mut conn,
            access: &access(),
        };
        let att_id = match records
            .queue_report_attachment(
                &blobs_root,
                NewReportAttachment {
                    patient_id: patient.into(),
                    report_id: Some(report_id),
                    file_name: "state.pdf".into(),
                    content_type: "application/pdf".into(),
                    byte_size: bytes.len() as i64,
                    sha256: sha,
                    content_base64: b64,
                },
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap()
        {
            MutationOutcome::Saved { operation_id } => operation_id,
            _ => panic!("expected saved"),
        };
        (rep_op, att_id)
    };

    let conn = db.open();
    // Put parent CreateDiagnosticReport into retryable backoff in the future:
    // outbox_dispatch_state MUST return WaitUntil(future), NOT Ready!
    let future = now + 60_000;
    conn.execute(
        "UPDATE sync_outbox SET status='retryable', next_attempt_at=?1 WHERE operation_id=?2",
        params![future, report_op_id],
    )
    .unwrap();
    assert_eq!(
        compute_outbox_dispatch_state(&conn, &scope, now),
        OutboxDispatchState::WaitUntil(future),
        "pending blob waiting on backed-off parent op must not force Ready"
    );

    // Move parent op to a stale permission_epoch: check_blob_dependency detects Failed
    // so drain can finalize it once and stop looping.
    conn.execute(
        "UPDATE sync_outbox SET permission_epoch = permission_epoch - 1 WHERE operation_id=?1",
        [&report_op_id],
    )
    .unwrap();
    assert_eq!(
        compute_outbox_dispatch_state(&conn, &scope, now),
        OutboxDispatchState::Ready
    );

    // If blob itself is ready (no dep) but has future next_attempt_at_millis, WaitUntil is returned.
    conn.execute(
        "UPDATE pending_blob_uploads SET depends_on_operation_id=NULL, report_id=NULL, next_attempt_at_millis=?1 WHERE attachment_id=?2",
        params![future, attachment_id],
    )
    .unwrap();
    assert_eq!(
        compute_outbox_dispatch_state(&conn, &scope, now),
        OutboxDispatchState::WaitUntil(future)
    );
    let _ = std::fs::remove_dir_all(&blobs_root);
}

#[test]
fn attachment_local_validation_report_invalidation_and_orphan_sweep() {
    use crate::components::storage::blobs::sweep_orphaned_blobs;

    let db = Database::new();
    let blobs_root = std::env::temp_dir().join(format!(
        "nightingale-validate-{}",
        uuid::Uuid::now_v7()
    ));
    let patient = "019a1234-0000-7000-8000-000000000010";
    let mut acc_with_invalidate = access();
    acc_with_invalidate
        .allowed_actions
        .push("InvalidateDiagnosticReport".into());
    let mut conn = db.open();
    let mut records = ClinicalRecords {
        connection: &mut conn,
        access: &acc_with_invalidate,
    };

    // 1) Invalid file name (path traversal / control chars), disallowed MIME, and spoofed magic bytes rejected.
    let pdf_bytes = b"%PDF-1.4 real pdf".to_vec();
    let pdf_sha = format!("{:x}", Sha256::digest(&pdf_bytes));
    let pdf_b64 = crate::tests::components::clinical_records::reports_support::encode(&pdf_bytes);

    assert!(
        records
            .queue_report_attachment(
                &blobs_root,
                NewReportAttachment {
                    patient_id: patient.into(),
                    report_id: None,
                    file_name: "../evil.pdf".into(),
                    content_type: "application/pdf".into(),
                    byte_size: pdf_bytes.len() as i64,
                    sha256: pdf_sha.clone(),
                    content_base64: pdf_b64.clone(),
                },
                &UuidV7Generator,
                &SystemClock,
            )
            .is_err()
    );
    assert!(
        records
            .queue_report_attachment(
                &blobs_root,
                NewReportAttachment {
                    patient_id: patient.into(),
                    report_id: None,
                    file_name: "\r\ninjected.pdf".into(),
                    content_type: "application/pdf".into(),
                    byte_size: pdf_bytes.len() as i64,
                    sha256: pdf_sha.clone(),
                    content_base64: pdf_b64.clone(),
                },
                &UuidV7Generator,
                &SystemClock,
            )
            .is_err()
    );
    assert!(
        records
            .queue_report_attachment(
                &blobs_root,
                NewReportAttachment {
                    patient_id: patient.into(),
                    report_id: None,
                    file_name: "script.html".into(),
                    content_type: "text/html".into(),
                    byte_size: pdf_bytes.len() as i64,
                    sha256: pdf_sha.clone(),
                    content_base64: pdf_b64.clone(),
                },
                &UuidV7Generator,
                &SystemClock,
            )
            .is_err()
    );
    let fake_pdf = b"NOT-A-PDF-AT-ALL".to_vec();
    let fake_sha = format!("{:x}", Sha256::digest(&fake_pdf));
    let fake_b64 = crate::tests::components::clinical_records::reports_support::encode(&fake_pdf);
    let err = records
        .queue_report_attachment(
            &blobs_root,
            NewReportAttachment {
                patient_id: patient.into(),
                report_id: None,
                file_name: "spoofed.pdf".into(),
                content_type: "application/pdf".into(),
                byte_size: fake_pdf.len() as i64,
                sha256: fake_sha,
                content_base64: fake_b64,
            },
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap_err();
    assert_eq!(err.code, "INVALID_ATTACHMENT_CONTENT");

    // 2) Purging blobs for an invalidated report wipes its queued pending_blob_uploads and local PHI file,
    //    and check_blob_dependency treats entered-in-error reports as Failed.
    use crate::components::storage::blobs::{
        DependencyState, check_blob_dependency, get_pending_blob, purge_blobs_for_report,
    };
    records
        .create_diagnostic_report(new_report(patient), &UuidV7Generator, &SystemClock)
        .unwrap();
    drop(conn);
    let report_id = local_id(&db, "diagnostic_report");

    let mut conn = db.open();
    let mut records = ClinicalRecords {
        connection: &mut conn,
        access: &access(),
    };
    let att_id = match records
        .queue_report_attachment(
            &blobs_root,
            NewReportAttachment {
                patient_id: patient.into(),
                report_id: Some(report_id.clone()),
                file_name: "linked.pdf".into(),
                content_type: "application/pdf".into(),
                byte_size: pdf_bytes.len() as i64,
                sha256: pdf_sha.clone(),
                content_base64: pdf_b64.clone(),
            },
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap()
    {
        MutationOutcome::Saved { operation_id } => operation_id,
        _ => panic!("expected saved"),
    };
    let att_file = blobs_root
        .join(access().context.account_id.as_str())
        .join(format!("{att_id}.bin"));
    assert!(att_file.exists());

    // Simulate server-projected entered-in-error report: check_blob_dependency returns Failed.
    conn.execute(
        "UPDATE sync_outbox SET status='accepted' WHERE entity_type='diagnostic_report'",
        [],
    )
    .unwrap();
    conn.execute(
        "INSERT INTO clinical_diagnostic_report_view (account_id, user_id, device_id, entity_id, patient_id, state, version)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, 2)",
        params![
            access().context.account_id.as_str(),
            access().context.user_id.as_str(),
            access().context.device_id.as_str(),
            report_id,
            patient,
            json!({ "reportId": report_id, "patientId": patient, "recordStatus": "entered-in-error", "version": 2 }).to_string(),
        ],
    )
    .unwrap();
    let row = get_pending_blob(&conn, &access().context, &att_id)
        .unwrap()
        .unwrap();
    assert_eq!(
        check_blob_dependency(&conn, &access().context, &row).unwrap(),
        DependencyState::Failed,
        "entered-in-error report must fail blob dependency"
    );

    let purged = purge_blobs_for_report(
        &mut conn,
        &blobs_root,
        &access().context,
        &report_id,
        Some("Informe duplicado"),
        1_700_000_000_000,
    )
    .unwrap();
    assert_eq!(purged, 1);
    assert!(!att_file.exists(), "invalidating report must wipe queued blob");

    // 3) Startup sweep_orphaned_blobs cleans unreferenced .tmp and .bin files.
    let orphan_dir = blobs_root.join(access().context.account_id.as_str());
    std::fs::create_dir_all(&orphan_dir).unwrap();
    let orphan_tmp = orphan_dir.join("orphan.tmp");
    let orphan_bin = orphan_dir.join("019a1234-0000-7000-8000-0000000000ff.bin");
    std::fs::write(&orphan_tmp, b"orphan phi tmp").unwrap();
    std::fs::write(&orphan_bin, b"orphan phi bin").unwrap();

    let removed = sweep_orphaned_blobs(&mut conn, &blobs_root).unwrap();
    assert_eq!(removed, 2);
    assert!(!orphan_tmp.exists());
    assert!(!orphan_bin.exists());
    let _ = std::fs::remove_dir_all(&blobs_root);
}

#[test]
fn standalone_attachment_waits_for_provisional_register_patient_then_drains() {
    use crate::components::storage::blobs::{
        DependencyState, check_blob_dependency, drain_pending_blob_uploads, get_pending_blob,
    };
    use crate::components::sync::{
        adapters::outbound::SqliteOperationStore, application::record_operation,
        domain::NewOperation,
    };
    use crate::platform::{config::APIConfig, http::APITransport, secrets::Secret};
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::sync::Mutex;
    use std::thread;

    tauri::async_runtime::block_on(async {
        let db = Database::new();
        let blobs_root = std::env::temp_dir().join(format!(
            "nightingale-standalone-patient-{}",
            uuid::Uuid::now_v7()
        ));
        let patient = "019a1234-0000-7000-8000-000000000099";
        let scope = access().context.clone();
        let pdf_bytes = b"%PDF-1.4 standalone patient attachment".to_vec();
        let pdf_sha = format!("{:x}", Sha256::digest(&pdf_bytes));
        let pdf_b64 = crate::tests::components::clinical_records::reports_support::encode(&pdf_bytes);

        // Seed provisional RegisterPatient in sync_outbox + patient_local (not yet in patient_profile_view).
        let reg_op_id = {
            let mut conn = db.open();
            let tx = conn.transaction().unwrap();
            let op_id = record_operation(
                &tx,
                &SqliteOperationStore,
                &UuidV7Generator,
                &SystemClock,
                NewOperation {
                    context: scope.clone(),
                    depends_on: vec![],
                    action: "RegisterPatient".into(),
                    entity_type: "patient_profile".into(),
                    entity_key: json!(patient),
                    expected_version: 0,
                    payload: json!({ "fullName": "Paciente Provisional" }),
                    occurred_at_local: None,
                },
            )
            .unwrap()
            .to_string();
            tx.execute(
                "INSERT INTO patient_local (
                    account_id, user_id, device_id, operation_id, entity_type, patient_id,
                    action, expected_version, depends_on, payload, draft, created_at
                 ) VALUES (?1, ?2, ?3, ?4, 'patient_profile', ?5, 'RegisterPatient', 0, '[]', '{}', '{}', 1000)",
                params![
                    scope.account_id.as_str(),
                    scope.user_id.as_str(),
                    scope.device_id.as_str(),
                    op_id,
                    patient,
                ],
            )
            .unwrap();
            tx.commit().unwrap();
            op_id
        };

        // Queue standalone attachment (report_id = None, padded file_name to verify trimming).
        let attachment_id = {
            let mut conn = db.open();
            let mut records = ClinicalRecords {
                connection: &mut conn,
                access: &access(),
            };
            match records
                .queue_report_attachment(
                    &blobs_root,
                    NewReportAttachment {
                        patient_id: patient.into(),
                        report_id: None,
                        file_name: "  standalone.pdf  ".into(),
                        content_type: "application/pdf".into(),
                        byte_size: pdf_bytes.len() as i64,
                        sha256: pdf_sha.clone(),
                        content_base64: pdf_b64,
                    },
                    &UuidV7Generator,
                    &SystemClock,
                )
                .unwrap()
            {
                MutationOutcome::Saved { operation_id } => operation_id,
                _ => panic!("expected saved"),
            }
        };

        {
            let conn = db.open();
            let row = get_pending_blob(&conn, &scope, &attachment_id)
                .unwrap()
                .unwrap();
            assert_eq!(row.file_name, "standalone.pdf");
            assert_eq!(row.report_id, None);
            assert_eq!(row.depends_on_operation_id.as_deref(), Some(reg_op_id.as_str()));
            assert_eq!(
                check_blob_dependency(&conn, &scope, &row).unwrap(),
                DependencyState::Waiting,
                "standalone blob must wait while RegisterPatient is pending"
            );

            // Even after RegisterPatient is accepted in outbox, wait until patient_profile_view is projected.
            conn.execute(
                "UPDATE sync_outbox SET status='accepted' WHERE operation_id=?1",
                [&reg_op_id],
            )
            .unwrap();
            assert_eq!(
                check_blob_dependency(&conn, &scope, &row).unwrap(),
                DependencyState::Waiting,
                "standalone blob must wait until patient_profile_view exists"
            );

            // Project patient_profile_view -> DependencyState::Ready.
            conn.execute(
                "INSERT INTO patient_profile_view (
                    account_id, user_id, device_id, patient_id, full_name,
                    completion_status, status, version
                 ) VALUES (?1, ?2, ?3, ?4, 'Paciente Provisional', 'draft', 'active', 1)",
                params![
                    scope.account_id.as_str(),
                    scope.user_id.as_str(),
                    scope.device_id.as_str(),
                    patient,
                ],
            )
            .unwrap();
            assert_eq!(
                check_blob_dependency(&conn, &scope, &row).unwrap(),
                DependencyState::Ready
            );
        }

        // Drain via loopback HTTP multipart server and verify reportId is absent and PHI file is wiped.
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let aid_srv = attachment_id.clone();
        let sha_srv = pdf_sha.clone();
        let bytes_len = pdf_bytes.len() as i64;
        let server = thread::spawn(move || {
            let (mut socket, _) = listener.accept().unwrap();
            socket
                .set_read_timeout(Some(std::time::Duration::from_secs(5)))
                .unwrap();
            let mut req_buf = Vec::new();
            let mut tmp = [0u8; 4096];
            loop {
                match socket.read(&mut tmp) {
                    Ok(0) => break,
                    Ok(n) => {
                        req_buf.extend_from_slice(&tmp[..n]);
                        let req_text = String::from_utf8_lossy(&req_buf);
                        if req_text.contains("standalone.pdf") && req_text.contains("--\r\n") {
                            break;
                        }
                    }
                    Err(_) => break,
                }
            }
            let req_text = String::from_utf8_lossy(&req_buf);
            assert!(
                !req_text.contains("name=\"reportId\""),
                "standalone attachment must not send reportId part"
            );
            let body = json!({
                "attachmentId": aid_srv,
                "patientId": patient,
                "reportId": null,
                "fileName": "standalone.pdf",
                "contentType": "application/pdf",
                "byteSize": bytes_len,
                "sha256": sha_srv,
                "recordStatus": "valid",
                "version": 1
            })
            .to_string();
            let resp = format!(
                "HTTP/1.1 201 Created\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                body.len(),
                body
            );
            socket.write_all(resp.as_bytes()).unwrap();
        });

        let db_mutex = Mutex::new(db.open());
        let http = APITransport::new(APIConfig::parse(&format!("http://{addr}")).unwrap()).unwrap();
        let token = Secret::new("tok".into()).unwrap();
        let summary = drain_pending_blob_uploads(&db_mutex, &blobs_root, &http, &token, &scope)
            .await
            .unwrap();
        server.join().unwrap();

        assert_eq!(summary.uploaded, 1);
        let blob_file = blobs_root
            .join(scope.account_id.as_str())
            .join(format!("{attachment_id}.bin"));
        assert!(!blob_file.exists(), "uploaded standalone PHI blob must be wiped");
        let _ = std::fs::remove_dir_all(&blobs_root);
    });
}
