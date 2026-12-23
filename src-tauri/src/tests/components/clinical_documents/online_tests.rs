use crate::components::clinical_documents::{
    adapters::{inbound::*, online::OnlineClinicalDocuments},
    application::{artifacts_grants, lifecycle},
    domain::{
        ArtifactStatus, CopyKind, DocumentEventKind, DocumentGrantAction, DocumentGrantStatus,
        DocumentMutationStatus, EmitClinicalDocumentInput, SupersedeClinicalDocumentInput,
        VoidClinicalDocumentInput,
    },
};
use crate::components::identity::domain::{
    AccessRole, AccessStatus, AccountAccess, ClinicalDocumentAccess, ClinicalDocumentPermissions,
};
use crate::platform::{config::APIConfig, http::APITransport, secrets::Secret, test_api::TestApi};
use crate::shared_kernel::{UuidV7Generator, id::OperationId};
use serde_json::{Value, json};
use std::{
    io::{Read, Write},
    net::TcpListener,
    thread,
    time::Duration,
};

const ACCOUNT: &str = "019a1234-0000-7000-8000-000000000001";
const USER: &str = "019a1234-0000-7000-8000-000000000002";
const DEVICE: &str = "019a1234-0000-7000-8000-000000000003";
const CORRELATION: &str = "019a1234-0000-7000-8000-000000000004";
const DOC_ID: &str = "019a1234-0000-7000-8000-000000000060";
const DOC_REPLACEMENT: &str = "019a1234-0000-7000-8000-000000000061";
const GRANT_ID: &str = "019a1234-0000-7000-8000-000000000070";

fn owner_access() -> AccountAccess {
    AccountAccess {
        context: serde_json::from_value(
            json!({"accountId":ACCOUNT,"userId":USER,"deviceId":DEVICE,"permissionEpoch":1}),
        )
        .unwrap(),
        role: AccessRole::Owner,
        status: AccessStatus::Active,
        allowed_actions: vec![
            "EmitClinicalDocument".into(),
            "SupersedeClinicalDocument".into(),
            "VoidClinicalDocument".into(),
        ],
        clinical_permissions: None,
        clinical_document_permissions: Some(ClinicalDocumentPermissions {
            clinical_documents_read: ClinicalDocumentAccess::Granted,
            clinical_documents_draft: ClinicalDocumentAccess::Granted,
        }),
        inventory_permissions: None,
        billing_permissions: None,
        checked_at_millis: 1,
    }
}

fn assistant_draft_only_access() -> AccountAccess {
    let mut access = owner_access();
    access.role = AccessRole::Assistant;
    access.allowed_actions = vec![
        "CreatePrescriptionDraft".into(),
        "UpdatePrescriptionDraft".into(),
    ];
    access
}

fn access_response() -> Value {
    json!({
        "accountId": ACCOUNT,
        "userId": USER,
        "deviceId": DEVICE,
        "permissionEpoch": 1,
        "role": "owner",
        "status": "active",
        "allowedActions": [
            "EmitClinicalDocument",
            "SupersedeClinicalDocument",
            "VoidClinicalDocument"
        ],
        "clinicalPermissions": {
            "clinicalProfile":"read_write","conditions":"read_write","allergies":"read_write",
            "encounters":"read_write","notes":"read_write","measurements":"read_write",
            "immunizations":"read_write","antecedents":"read_write","carePlans":"read_write",
            "declaredMedications":"read_write","diagnosticReports":"read_write","specialtyTemplates":"read_write"
        },
        "clinicalDocumentPermissions": {
            "clinicalDocumentsRead": "granted",
            "clinicalDocumentsDraft": "granted"
        }
    })
}

fn operation(request: &str) -> Value {
    serde_json::from_str::<Value>(request.split("\r\n\r\n").nth(1).unwrap()).unwrap()["operations"]
        [0]
    .clone()
}

fn sync_reply(request: &str, status: &str, version: i64) -> Value {
    let op = operation(request);
    json!({
        "correlationId": CORRELATION,
        "results": [{
            "operationId": op["operationId"],
            "status": status,
            "entityVersion": version,
            "state": null,
            "error": null
        }]
    })
}

#[test]
fn emit_supersede_void_refresh_access_send_online_and_reject_assistant() {
    tauri::async_runtime::block_on(async {
        let server = TestApi::new(6, |request| {
            if request.starts_with("GET ") && request.contains("/access") {
                (200, access_response())
            } else {
                let op = operation(request);
                assert!(matches!(
                    op["action"].as_str(),
                    Some(
                        "EmitClinicalDocument"
                            | "SupersedeClinicalDocument"
                            | "VoidClinicalDocument"
                    )
                ));
                (200, sync_reply(request, "accepted", 2))
            }
        });
        let access = owner_access();
        let http = APITransport::new(APIConfig::parse(&server.url).unwrap()).unwrap();
        let token = Secret::new("tok".into()).unwrap();
        let remote = OnlineClinicalDocuments {
            http: &http,
            token: &token,
            scope: &access.context,
        };

        // Assistant with only draft permission is rejected locally with zero HTTP requests.
        let denied = lifecycle::emit_clinical_document(
            &remote,
            &assistant_draft_only_access(),
            DOC_ID,
            1,
            &EmitClinicalDocumentInput::default(),
            None,
            &UuidV7Generator,
        )
        .await;
        assert_eq!(denied.unwrap_err().code, "PERMISSION_DENIED");

        let emitted = lifecycle::emit_clinical_document(
            &remote,
            &access,
            DOC_ID,
            1,
            &EmitClinicalDocumentInput {
                selected_patient_identifier_id: Some("019a1234-0000-7000-8000-000000000099".into()),
            },
            None,
            &UuidV7Generator,
        )
        .await
        .unwrap();
        assert_eq!(emitted.status, DocumentMutationStatus::Accepted);

        let superseded = lifecycle::supersede_clinical_document(
            &remote,
            &access,
            DOC_ID,
            2,
            &SupersedeClinicalDocumentInput {
                replacement_document_id: DOC_REPLACEMENT.into(),
                reason: "Corrección de posología".into(),
            },
            None,
            &UuidV7Generator,
        )
        .await
        .unwrap();
        assert_eq!(superseded.status, DocumentMutationStatus::Accepted);

        let voided = lifecycle::void_clinical_document(
            &remote,
            &access,
            DOC_ID,
            3,
            &VoidClinicalDocumentInput {
                reason: "Emitido por error".into(),
            },
            None,
            &UuidV7Generator,
        )
        .await
        .unwrap();
        assert_eq!(voided.status, DocumentMutationStatus::Accepted);
        assert_eq!(server.finish().len(), 6);
    });
}

#[test]
fn emit_failure_preserves_operation_id_for_recovery_check() {
    tauri::async_runtime::block_on(async {
        let server = TestApi::new(4, |request| {
            if request.starts_with("GET ") && request.contains("/access") {
                (200, access_response())
            } else if request.starts_with("POST ") {
                (
                    503,
                    json!({"code":"SERVICE_UNAVAILABLE","correlationId":CORRELATION}),
                )
            } else {
                (
                    200,
                    json!({
                        "operationId": "019a1234-0000-7000-8000-0000000000aa",
                        "status": "accepted",
                        "entityVersion": 2,
                        "state": null,
                        "error": null
                    }),
                )
            }
        });
        let access = owner_access();
        let http = APITransport::with_timeout(
            APIConfig::parse(&server.url).unwrap(),
            Duration::from_secs(2),
        )
        .unwrap();
        let token = Secret::new("tok".into()).unwrap();
        let remote = OnlineClinicalDocuments {
            http: &http,
            token: &token,
            scope: &access.context,
        };

        let fixed_op =
            OperationId::try_from("019a1234-0000-7000-8000-0000000000aa".to_owned()).unwrap();
        let err = lifecycle::emit_clinical_document(
            &remote,
            &access,
            DOC_ID,
            1,
            &EmitClinicalDocumentInput::default(),
            Some(fixed_op.clone()),
            &UuidV7Generator,
        )
        .await
        .unwrap_err();
        assert_eq!(err.code, "SERVICE_UNAVAILABLE");
        assert_eq!(err.operation_id.as_deref(), Some(fixed_op.as_str()));

        let recovered = lifecycle::check_clinical_document_operation(&remote, &access, &fixed_op)
            .await
            .unwrap();
        assert_eq!(recovered.status, DocumentMutationStatus::Accepted);
        assert_eq!(recovered.entity_version, Some(2));
        let _ = server.finish();
    });
}

#[test]
fn history_grants_and_retry_artifact_follow_exact_openapi_routes() {
    tauri::async_runtime::block_on(async {
        let server = TestApi::new(7, |request| {
            if request.starts_with("GET ") && request.contains("/access") {
                (200, access_response())
            } else if request.starts_with("GET ") && request.contains("/history") {
                (
                    200,
                    json!({
                        "items": [{
                            "id": "019a1234-0000-7000-8000-0000000000b1",
                            "documentId": DOC_ID,
                            "version": 2,
                            "eventKind": "issued",
                            "actorUserId": USER,
                            "occurredAt": "2026-12-06T12:00:00Z",
                            "operationId": null,
                            "reason": null
                        }],
                        "total": 1
                    }),
                )
            } else if request.starts_with("POST ") && request.contains("/artifacts/pharmacy/retry")
            {
                (
                    200,
                    json!({
                        "id": "019a1234-0000-7000-8000-0000000000c1",
                        "copyKind": "pharmacy",
                        "templateVersion": "v1",
                        "status": "ready",
                        "contentType": "application/pdf",
                        "byteSize": 1024,
                        "lastErrorCode": null
                    }),
                )
            } else if request.starts_with("POST ")
                && request.contains(&format!("/clinical-documents/{DOC_ID}/grants"))
            {
                (
                    200,
                    json!({
                        "grantId": GRANT_ID,
                        "actions": ["read_document", "download_pdf"],
                        "expiresAt": "2027-01-05T12:00:00Z",
                        "secret": "one-time-patient-secret",
                        "duplicate": false
                    }),
                )
            } else if request.starts_with("GET ")
                && request.contains(&format!("/clinical-documents/{DOC_ID}/grants"))
            {
                (
                    200,
                    json!({
                        "items": [{
                            "grantId": GRANT_ID,
                            "patientId": "019a1234-0000-7000-8000-000000000010",
                            "documentId": DOC_ID,
                            "appointmentId": null,
                            "actions": ["read_document", "download_pdf"],
                            "expiresAt": "2027-01-05T12:00:00Z",
                            "revokedAt": null,
                            "status": "active"
                        }],
                        "total": 1
                    }),
                )
            } else if request.starts_with("POST ")
                && request.contains(&format!("/clinical-documents/grants/{GRANT_ID}/revoke"))
            {
                (
                    200,
                    json!({
                        "grantId": GRANT_ID,
                        "patientId": "019a1234-0000-7000-8000-000000000010",
                        "documentId": DOC_ID,
                        "appointmentId": null,
                        "actions": ["read_document", "download_pdf"],
                        "expiresAt": "2027-01-05T12:00:00Z",
                        "revokedAt": "2026-12-06T12:05:00Z",
                        "status": "revoked"
                    }),
                )
            } else {
                (404, json!({"code":"NOT_FOUND","correlationId":CORRELATION}))
            }
        });

        let access = owner_access();
        let http = APITransport::new(APIConfig::parse(&server.url).unwrap()).unwrap();
        let token = Secret::new("tok".into()).unwrap();
        let remote = OnlineClinicalDocuments {
            http: &http,
            token: &token,
            scope: &access.context,
        };

        let history = lifecycle::get_clinical_document_history(&remote, &access, DOC_ID, 1, 50)
            .await
            .unwrap();
        assert_eq!(history.total, 1);
        assert_eq!(history.items[0].event_kind, DocumentEventKind::Issued);

        let artifact =
            artifacts_grants::retry_document_artifact(&remote, &access, DOC_ID, CopyKind::Pharmacy)
                .await
                .unwrap();
        assert_eq!(artifact.status, ArtifactStatus::Ready);

        let issued = artifacts_grants::create_document_grant(
            &remote,
            &access,
            DOC_ID,
            &[
                DocumentGrantAction::ReadDocument,
                DocumentGrantAction::DownloadPdf,
            ],
            None,
            &UuidV7Generator,
        )
        .await
        .unwrap();
        assert_eq!(issued.secret.as_deref(), Some("one-time-patient-secret"));

        let listed = artifacts_grants::list_document_grants(&remote, &access, DOC_ID)
            .await
            .unwrap();
        assert_eq!(listed.total, 1);
        assert_eq!(listed.items[0].status, DocumentGrantStatus::Active);

        let revoked = artifacts_grants::revoke_document_grant(&remote, &access, GRANT_ID)
            .await
            .unwrap();
        assert_eq!(revoked.status, DocumentGrantStatus::Revoked);
        assert_eq!(server.finish().len(), 7);
    });
}

#[test]
fn download_artifact_returns_pdf_bytes_in_memory_only() {
    tauri::async_runtime::block_on(async {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let server_thread = thread::spawn(move || {
            let (mut socket, _) = listener.accept().unwrap();
            let mut buf = [0u8; 2048];
            let n = socket.read(&mut buf).unwrap();
            let req = String::from_utf8_lossy(&buf[..n]);
            assert!(req.contains("/artifacts/patient/download"));
            let pdf = b"%PDF-1.7\n%fake-pdf\n";
            let header = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: application/pdf\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                pdf.len()
            );
            socket.write_all(header.as_bytes()).unwrap();
            socket.write_all(pdf).unwrap();
        });

        let access = owner_access();
        let url = format!("http://{addr}");
        let http = APITransport::new(APIConfig::parse(&url).unwrap()).unwrap();
        let token = Secret::new("tok".into()).unwrap();
        let remote = OnlineClinicalDocuments {
            http: &http,
            token: &token,
            scope: &access.context,
        };

        let downloaded = artifacts_grants::download_document_artifact(
            &remote,
            &access,
            DOC_ID,
            CopyKind::Patient,
        )
        .await
        .unwrap();
        assert!(downloaded.bytes.starts_with(b"%PDF-1.7"));
        assert_eq!(downloaded.content_type, "application/pdf");
        server_thread.join().unwrap();
    });
}

#[test]
fn inbound_commands_reject_scope_injection_and_are_registered() {
    assert!(
        serde_json::from_value::<DocumentIdRequest>(json!({
            "documentId": DOC_ID,
            "accountId": ACCOUNT
        }))
        .is_err()
    );
    assert!(
        serde_json::from_value::<EmitClinicalDocumentRequest>(json!({
            "documentId": DOC_ID,
            "expectedVersion": 1,
            "userId": USER
        }))
        .is_err()
    );

    let lib_rs = include_str!("../../../lib.rs");
    let build_rs = include_str!("../../../../build.rs");
    let caps = include_str!("../../../../capabilities/default.json");

    for command in [
        "clinical_documents_list",
        "clinical_documents_get",
        "clinical_documents_create_prescription_draft",
        "clinical_documents_update_prescription_draft",
        "clinical_documents_create_diagnostic_order_draft",
        "clinical_documents_update_diagnostic_order_draft",
        "clinical_documents_emit",
        "clinical_documents_supersede",
        "clinical_documents_void",
        "clinical_documents_check_operation_result",
        "clinical_documents_get_history",
        "clinical_documents_download_artifact",
        "clinical_documents_open_artifact_pdf",
        "clinical_documents_retry_artifact",
        "clinical_documents_create_grant",
        "clinical_documents_list_grants",
        "clinical_documents_revoke_grant",
        "account_set_member_clinical_document_permissions",
    ] {
        assert!(lib_rs.contains(command), "missing {command} in lib.rs");
        assert!(build_rs.contains(command), "missing {command} in build.rs");
        let perm = format!("allow-{}", command.replace('_', "-"));
        assert!(caps.contains(&perm), "missing {perm} in default.json");
    }
}
