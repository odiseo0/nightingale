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
fn attachment_upload_validates_hash_size_and_persists_bytes_atomically() {
    let db = Database::new();
    let patient = "019a1234-0000-7000-8000-000000000010";
    let bytes = b"%PDF-1.4 synthetic attachment".to_vec();
    let sha256 = format!("{:x}", Sha256::digest(&bytes));
    let content_base64 = {
        // Minimal RFC 4648 encoder for the fictional fixture.
        let alphabet = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        let mut out = String::new();
        for chunk in bytes.chunks(3) {
            let mut n = u32::from(chunk[0]) << 16;
            if chunk.len() > 1 {
                n |= u32::from(chunk[1]) << 8;
            }
            if chunk.len() > 2 {
                n |= u32::from(chunk[2]);
            }
            out.push(alphabet[(n >> 18) as usize & 63] as char);
            out.push(alphabet[(n >> 12) as usize & 63] as char);
            if chunk.len() > 1 {
                out.push(alphabet[(n >> 6) as usize & 63] as char);
            } else {
                out.push('=');
            }
            if chunk.len() > 2 {
                out.push(alphabet[n as usize & 63] as char);
            } else {
                out.push('=');
            }
        }
        out
    };
    let input = |byte_size: i64, sha: &str| NewReportAttachment {
        patient_id: patient.into(),
        report_id: None,
        file_name: "synthetic.pdf".into(),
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
                .upload_report_attachment(candidate, &UuidV7Generator, &SystemClock)
                .is_err(),
            "{label} must fail"
        );
        drop(connection);
        let count: i64 = db
            .open()
            .query_row(
                "SELECT count(*) FROM clinical_local WHERE entity_type='report_attachment'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(count, 0, "{label} must not persist");
    }

    // An encoded operation above the 64 KiB ceiling fails before persistence.
    let big = vec![b'x'; 64 * 1024];
    let big_sha = format!("{:x}", Sha256::digest(&big));
    let big_input = NewReportAttachment {
        patient_id: patient.into(),
        report_id: None,
        file_name: "big.bin".into(),
        content_type: "application/octet-stream".into(),
        byte_size: big.len() as i64,
        sha256: big_sha,
        content_base64: crate::tests::components::clinical_records::reports_support::encode(&big),
    };
    let mut connection = db.open();
    let mut records = ClinicalRecords {
        connection: &mut connection,
        access: &access(),
    };
    let outcome = records
        .upload_report_attachment(big_input, &UuidV7Generator, &SystemClock)
        .unwrap_err();
    assert_eq!(outcome.code, "PAYLOAD_TOO_LARGE");
    drop(connection);

    // Oversized byte_size or content_base64 rejects with PAYLOAD_TOO_LARGE before base64_decode.
    let mut connection = db.open();
    let mut records = ClinicalRecords {
        connection: &mut connection,
        access: &access(),
    };
    let oversized_size_err = records
        .upload_report_attachment(
            NewReportAttachment {
                patient_id: patient.into(),
                report_id: None,
                file_name: "huge.bin".into(),
                content_type: "application/pdf".into(),
                byte_size: 64 * 1024 + 1,
                sha256: "a".repeat(64),
                content_base64: "not-valid-base64!!!".into(),
            },
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap_err();
    assert_eq!(oversized_size_err.code, "PAYLOAD_TOO_LARGE");

    let oversized_b64_err = records
        .upload_report_attachment(
            NewReportAttachment {
                patient_id: patient.into(),
                report_id: None,
                file_name: "huge-b64.bin".into(),
                content_type: "application/pdf".into(),
                byte_size: 10,
                sha256: "a".repeat(64),
                content_base64: "!".repeat(64 * 1024 + 1),
            },
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap_err();
    assert_eq!(oversized_b64_err.code, "PAYLOAD_TOO_LARGE");
    drop(connection);
    assert_eq!(
        db.open()
            .query_row(
                "SELECT count(*) FROM clinical_local WHERE entity_type='report_attachment'",
                [],
                |row| row.get::<_, i64>(0),
            )
            .unwrap(),
        0,
        "oversized upload writes no intention"
    );

    // A valid upload persists bytes + hash in one transaction and survives reopen.
    let mut connection = db.open();
    let mut records = ClinicalRecords {
        connection: &mut connection,
        access: &access(),
    };
    records
        .upload_report_attachment(
            input(bytes.len() as i64, &sha256),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap();
    drop(connection);

    let stored: (String, String) = db
        .open()
        .query_row(
            "SELECT payload, draft FROM clinical_local WHERE entity_type='report_attachment'",
            [],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .unwrap();
    let payload: serde_json::Value = serde_json::from_str(&stored.0).unwrap();
    assert_eq!(payload["byteSize"], json!(bytes.len() as i64));
    assert_eq!(payload["sha256"], json!(sha256));
    assert_eq!(payload["contentBase64"], json!(content_base64));
    assert_eq!(payload["patientId"], json!(patient));
    assert!(payload["reportId"].is_null());
    let draft: serde_json::Value = serde_json::from_str(&stored.1).unwrap();
    assert_eq!(draft["fileName"], json!("synthetic.pdf"));

    // Restart durability: the provisional stays visible after reopen.
    let mut connection = db.open();
    let records = ClinicalRecords {
        connection: &mut connection,
        access: &access(),
    };
    let id = local_id(&db, "report_attachment");
    let view = records.report_attachment_view(&id).unwrap();
    assert!(view.accepted.is_none());
    assert_eq!(view.provisional.unwrap().expected_version, 0);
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
        .upload_report_attachment(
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
        .upload_report_attachment(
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
}
