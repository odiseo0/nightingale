use crate::components::clinical_documents::{
    adapters::{inbound::*, online::OnlineClinicalDocuments},
    application::{artifacts_grants, lifecycle},
    domain::{
        ArtifactStatus, CopyKind, CreateAndEmitClinicalDocumentInput, DischargeBundleItem,
        DocumentEventKind, DocumentGrantAction, DocumentGrantStatus, DocumentMutationStatus,
        DocumentType, EmitClinicalDocumentInput, SupersedeClinicalDocumentInput,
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
        "clinical_documents_sync_and_emit",
        "clinical_documents_create_and_emit",
        "clinical_documents_supersede",
        "clinical_documents_void",
        "clinical_documents_check_operation_result",
        "clinical_documents_get_history",
        "clinical_documents_download_artifact",
        "clinical_documents_open_artifact_pdf",
        "clinical_documents_open_discharge_bundle_pdf",
        "clinical_documents_download_discharge_bundle_pdf",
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

fn sample_letter_pdf(pages: usize) -> Vec<u8> {
    use lopdf::{Document, Object, Stream, dictionary};
    let mut doc = Document::with_version("1.5");
    let pages_id = doc.new_object_id();
    let mut kids = Vec::with_capacity(pages);
    for idx in 0..pages {
        let content_id = doc.add_object(Stream::new(
            dictionary! {},
            format!("BT /F1 12 Tf 72 720 Td (Page {}) Tj ET", idx + 1).into_bytes(),
        ));
        let page_id = doc.add_object(dictionary! {
            "Type" => "Page",
            "Parent" => pages_id,
            "Contents" => content_id,
        });
        kids.push(Object::Reference(page_id));
    }
    // Put MediaBox (US Letter: 612 x 792 pt) on the parent Pages node to test inheritance!
    doc.objects.insert(
        pages_id,
        Object::Dictionary(dictionary! {
            "Type" => "Pages",
            "Kids" => kids,
            "Count" => pages as i64,
            "MediaBox" => vec![0.into(), 0.into(), 612.into(), 792.into()],
        }),
    );
    let catalog_id = doc.add_object(dictionary! {
        "Type" => "Catalog",
        "Pages" => pages_id,
    });
    doc.trailer.set("Root", catalog_id);
    let mut out = Vec::new();
    doc.save_to(&mut out).unwrap();
    out
}

#[test]
fn discharge_bundle_merges_official_pdfs_preserving_pages_letter_box_and_rejects_corrupt() {
    let pdf_a = sample_letter_pdf(2);
    let pdf_b = sample_letter_pdf(1);

    // Single PDF passthrough
    let single = artifacts_grants::merge_pdf_documents(&[pdf_a.as_slice()]).unwrap();
    let parsed_single = lopdf::Document::load_mem(&single).unwrap();
    assert_eq!(parsed_single.get_pages().len(), 2);

    // Multi-PDF merge preserves total pages and inherited Letter MediaBox
    let merged =
        artifacts_grants::merge_pdf_documents(&[pdf_a.as_slice(), pdf_b.as_slice()]).unwrap();
    assert!(merged.starts_with(b"%PDF-"));
    let parsed_merged = lopdf::Document::load_mem(&merged).unwrap();
    let pages = parsed_merged.get_pages();
    assert_eq!(pages.len(), 3);
    for page_id in pages.values() {
        let dict = parsed_merged.get_dictionary(*page_id).unwrap();
        assert!(
            dict.has(b"MediaBox"),
            "inherited Letter MediaBox must be preserved on merged pages"
        );
    }

    // Empty and corrupt inputs rejected
    assert!(artifacts_grants::merge_pdf_documents(&[]).is_err());
    assert!(artifacts_grants::merge_pdf_documents(&[b"not-a-pdf"]).is_err());
    assert!(artifacts_grants::merge_pdf_documents(&[b"%PDF-1.7 broken"]).is_err());
}

#[test]
fn create_and_emit_sends_discriminated_payload_with_expected_version_zero_and_rejects_assistant() {
    tauri::async_runtime::block_on(async {
        let server = TestApi::new(2, |request| {
            if request.starts_with("GET ") && request.contains("/access") {
                let mut reply = access_response();
                reply["allowedActions"]
                    .as_array_mut()
                    .unwrap()
                    .push(json!("CreateAndEmitClinicalDocument"));
                (200, reply)
            } else {
                let op = operation(request);
                assert_eq!(op["action"], "CreateAndEmitClinicalDocument");
                assert_eq!(op["expectedVersion"], 0);
                assert_eq!(op["entityKey"], DOC_ID);
                assert_eq!(op["payload"]["documentType"], "medical_leave");
                assert_eq!(op["payload"]["draft"]["diagnosisText"], "Lumbalgia aguda");
                (200, sync_reply(request, "accepted", 1))
            }
        });

        let mut access = owner_access();
        access
            .allowed_actions
            .push("CreateAndEmitClinicalDocument".into());
        let http = APITransport::new(APIConfig::parse(&server.url).unwrap()).unwrap();
        let token = Secret::new("tok".into()).unwrap();
        let remote = OnlineClinicalDocuments {
            http: &http,
            token: &token,
            scope: &access.context,
        };

        let input = CreateAndEmitClinicalDocumentInput {
            document_type: DocumentType::MedicalLeave,
            draft: json!({
                "patientId": "019a1234-0000-7000-8000-000000000011",
                "scope": "work",
                "startDate": "2026-12-30",
                "endDate": "2027-01-02",
                "includeDiagnosis": true,
                "diagnosisText": "Lumbalgia aguda",
                "recommendations": "Reposo relativo"
            }),
            selected_patient_identifier_id: None,
        };

        let res = lifecycle::create_and_emit_clinical_document(
            &remote,
            &access,
            DOC_ID,
            &input,
            None,
            &UuidV7Generator,
            None,
        )
        .await
        .unwrap();
        assert_eq!(res.status, DocumentMutationStatus::Accepted);

        // Assistant must be rejected before network call
        let assistant = assistant_draft_only_access();
        let denied = lifecycle::create_and_emit_clinical_document(
            &remote,
            &assistant,
            DOC_ID,
            &input,
            None,
            &UuidV7Generator,
            None,
        )
        .await;
        assert!(denied.is_err());

        // Mismatched documentType vs draft payload must fail validation
        let mismatched = CreateAndEmitClinicalDocumentInput {
            document_type: DocumentType::Prescription,
            draft: input.draft.clone(),
            selected_patient_identifier_id: None,
        };
        assert!(mismatched.validate().is_err());
    });
}

#[test]
fn build_discharge_bundle_downloads_and_concatenates_multiple_artifacts() {
    tauri::async_runtime::block_on(async {
        let pdf_1 = sample_letter_pdf(1);
        let pdf_2 = sample_letter_pdf(2);
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let p1 = pdf_1.clone();
        let p2 = pdf_2.clone();
        let server_thread = thread::spawn(move || {
            for body in [p1, p2] {
                let (mut socket, _) = listener.accept().unwrap();
                socket.set_read_timeout(Some(Duration::from_secs(5))).unwrap();
                let mut buf = [0u8; 2048];
                let _ = socket.read(&mut buf).unwrap();
                let head = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: application/pdf\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                    body.len()
                );
                socket.write_all(head.as_bytes()).unwrap();
                socket.write_all(&body).unwrap();
            }
        });

        let access = owner_access();
        let http = APITransport::new(APIConfig::parse(&format!("http://{addr}")).unwrap()).unwrap();
        let token = Secret::new("tok".into()).unwrap();
        let remote = OnlineClinicalDocuments {
            http: &http,
            token: &token,
            scope: &access.context,
        };

        let bundle = artifacts_grants::build_discharge_bundle_pdf(
            &remote,
            &access,
            &[
                DischargeBundleItem {
                    document_id: DOC_ID.into(),
                    copy_kind: CopyKind::Pharmacy,
                },
                DischargeBundleItem {
                    document_id: DOC_REPLACEMENT.into(),
                    copy_kind: CopyKind::MedicalLeave,
                },
            ],
        )
        .await
        .unwrap();

        assert_eq!(bundle.file_name, "paquete-egreso.pdf");
        let parsed = lopdf::Document::load_mem(&bundle.bytes).unwrap();
        assert_eq!(parsed.get_pages().len(), 3);
        server_thread.join().unwrap();
    });
}

#[test]
fn create_and_emit_request_deserializes_ipc_camel_case_and_rejects_unknown_fields() {
    let patient_id = "019a1234-0000-7000-8000-000000000010";
    let valid: CreateAndEmitClinicalDocumentRequest = serde_json::from_value(json!({
        "documentType": "medical_leave",
        "draft": {
            "patientId": patient_id,
            "scope": "work",
            "startDate": "2026-12-30",
            "endDate": "2026-12-31",
            "includeDiagnosis": false
        },
        "selectedPatientIdentifierId": null
    }))
    .unwrap();
    assert_eq!(valid.document_type, DocumentType::MedicalLeave);
    assert!(valid.document_id.is_none());

    let input = CreateAndEmitClinicalDocumentInput {
        document_type: valid.document_type,
        draft: valid.draft,
        selected_patient_identifier_id: valid.selected_patient_identifier_id,
    };
    let validated = input.validate().unwrap();
    assert_eq!(validated.draft["startDate"], "2026-12-30");

    // Unknown top-level field must be rejected by deny_unknown_fields
    let unknown: std::result::Result<CreateAndEmitClinicalDocumentRequest, _> =
        serde_json::from_value(json!({
            "documentType": "medical_leave",
            "draft": { "patientId": patient_id },
            "unexpectedField": true
        }));
    assert!(unknown.is_err());
}

#[test]
fn merge_pdf_documents_preserves_compressed_streams_fonts_and_xobjects() {
    use lopdf::dictionary;

    let build_rich_pdf = |label: &str| -> Vec<u8> {
        let mut doc = lopdf::Document::with_version("1.5");
        let pages_id = doc.new_object_id();
        let font_id = doc.add_object(dictionary! {
            "Type" => "Font",
            "Subtype" => "Type1",
            "BaseFont" => "Helvetica",
        });
        let img_stream = lopdf::Stream::new(
            dictionary! {
                "Type" => "XObject",
                "Subtype" => "Image",
                "Width" => 2,
                "Height" => 2,
                "ColorSpace" => "DeviceGray",
                "BitsPerComponent" => 8,
            },
            vec![0u8, 255u8, 255u8, 0u8],
        );
        let img_id = doc.add_object(img_stream);
        let res_id = doc.add_object(dictionary! {
            "Font" => dictionary! { "F1" => font_id },
            "XObject" => dictionary! { "Im0" => img_id },
        });
        let mut content = lopdf::Stream::new(
            dictionary! {},
            format!("BT /F1 12 Tf 72 720 Td ({label}) Tj ET q 50 0 0 50 450 680 cm /Im0 Do Q")
                .into_bytes(),
        );
        content.compress().unwrap();
        let content_id = doc.add_object(content);
        let page_id = doc.add_object(dictionary! {
            "Type" => "Page",
            "Parent" => pages_id,
            "Contents" => content_id,
        });
        let pages = dictionary! {
            "Type" => "Pages",
            "Kids" => vec![lopdf::Object::Reference(page_id)],
            "Count" => 1,
            "MediaBox" => vec![0.into(), 0.into(), 612.into(), 792.into()],
            "Resources" => res_id,
        };
        doc.objects.insert(pages_id, lopdf::Object::Dictionary(pages));
        let catalog_id = doc.add_object(dictionary! {
            "Type" => "Catalog",
            "Pages" => pages_id,
        });
        doc.trailer.set("Root", catalog_id);
        let mut out = Vec::new();
        doc.save_to(&mut out).unwrap();
        out
    };

    let pdf_a = build_rich_pdf("Receta Medica");
    let pdf_b = build_rich_pdf("Reposo Medico");
    let merged_bytes = artifacts_grants::merge_pdf_documents(&[&pdf_a, &pdf_b]).unwrap();
    let merged = lopdf::Document::load_mem(&merged_bytes).unwrap();
    let pages = merged.get_pages();
    assert_eq!(pages.len(), 2);
    for page_id in pages.values() {
        let dict = merged.get_dictionary(*page_id).unwrap();
        assert!(dict.has(b"MediaBox"), "inherited Letter MediaBox must be preserved");
        assert!(dict.has(b"Resources"), "inherited indirect Resources (Font+QR Image) must be preserved");
    }
}

#[test]
fn d52_rejects_draft_and_create_and_emit_linked_to_confidential_encounter() {
    use crate::components::clinical_documents::application::drafts;
    use crate::components::clinical_documents::domain::{
        CreatePrescriptionDraftInput, DoseBasisMode, PrescriptionItemInput,
        PrescriptionScheduleKind,
    };
    use crate::shared_kernel::SystemClock;
    use std::sync::Mutex;

    tauri::async_runtime::block_on(async {
        let dir = std::env::temp_dir().join(format!(
            "nightingale-d52-docs-{}",
            uuid::Uuid::now_v7()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let conn = crate::platform::sqlite::open(&dir.join("test.sqlite")).unwrap();

        let patient_id = "019a1234-0000-7000-8000-000000000010";
        let conf_enc_id = "019a1234-0000-7000-8000-0000000000e1";
        let normal_enc_id = "019a1234-0000-7000-8000-0000000000e2";
        let mut acc = owner_access();
        acc.allowed_actions.push("CreatePrescriptionDraft".into());
        acc.allowed_actions.push("CreateAndEmitClinicalDocument".into());

        conn.execute(
            "INSERT INTO clinical_encounter_view (account_id, user_id, device_id, entity_id, patient_id, state, version)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1)",
            rusqlite::params![
                ACCOUNT,
                USER,
                DEVICE,
                conf_enc_id,
                patient_id,
                json!({
                    "encounterId": conf_enc_id,
                    "patientId": patient_id,
                    "isAdolescentConfidential": true,
                    "version": 1
                })
                .to_string(),
            ],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO clinical_encounter_view (account_id, user_id, device_id, entity_id, patient_id, state, version)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1)",
            rusqlite::params![
                ACCOUNT,
                USER,
                DEVICE,
                normal_enc_id,
                patient_id,
                json!({
                    "encounterId": normal_enc_id,
                    "patientId": patient_id,
                    "isAdolescentConfidential": false,
                    "version": 1
                })
                .to_string(),
            ],
        )
        .unwrap();

        // 1) Draft creation linked to confidential encounter must fail with VALIDATION_ERROR (D52).
        let rx_input = CreatePrescriptionDraftInput {
            patient_id: patient_id.into(),
            appointment_id: None,
            encounter_id: Some(conf_enc_id.into()),
            items: vec![PrescriptionItemInput {
                medication_name: "Acetaminofén".into(),
                strength: Some("500 mg".into()),
                dosage_form: Some("Tableta".into()),
                dosage_instructions: "1 tableta cada 8 horas".into(),
                route: Some("Oral".into()),
                frequency: Some("Cada 8 horas".into()),
                duration: Some("3 días".into()),
                quantity: Some("10".into()),
                item_notes: None,
                weight_kg_basis: None,
                mg_per_kg_basis: None,
                dose_basis_mode: DoseBasisMode::PerDay,
                schedule_kind: PrescriptionScheduleKind::Fixed,
                condition_text: None,
                bottles_count: None,
            }],
            general_instructions: None,
            safety_netting_notes: None,
            anticipatory_guidance_notes: None,
        };
        let mut conn = conn;
        let err = drafts::create_prescription_draft(
            &mut conn,
            &acc,
            &UuidV7Generator,
            &SystemClock,
            &rx_input,
        )
        .unwrap_err();
        assert_eq!(err.code, "VALIDATION_ERROR");

        // Non-confidential encounter succeeds.
        let mut ok_input = rx_input;
        ok_input.encounter_id = Some(normal_enc_id.into());
        assert!(
            drafts::create_prescription_draft(
                &mut conn,
                &acc,
                &UuidV7Generator,
                &SystemClock,
                &ok_input,
            )
            .is_ok()
        );

        // 2) CreateAndEmitClinicalDocument linked to confidential encounter must fail BEFORE any HTTP call.
        let db_mutex = Mutex::new(conn);
        let dead_http = APITransport::new(APIConfig::parse("http://127.0.0.1:1").unwrap()).unwrap();
        let token = Secret::new("tok".into()).unwrap();
        let remote = OnlineClinicalDocuments {
            http: &dead_http,
            token: &token,
            scope: &acc.context,
        };
        let create_emit_input = CreateAndEmitClinicalDocumentInput {
            document_type: DocumentType::MedicalLeave,
            draft: json!({
                "patientId": patient_id,
                "encounterId": conf_enc_id,
                "scope": "work",
                "startDate": "2026-12-30",
                "endDate": "2027-01-02",
                "includeDiagnosis": false
            }),
            selected_patient_identifier_id: None,
        };
        let err = lifecycle::create_and_emit_clinical_document(
            &remote,
            &acc,
            DOC_ID,
            &create_emit_input,
            None,
            &UuidV7Generator,
            Some(&db_mutex),
        )
        .await
        .unwrap_err();
        assert_eq!(err.code, "VALIDATION_ERROR");
        let _ = std::fs::remove_dir_all(&dir);
    });
}

#[test]
fn merge_pdf_documents_rejects_encrypted_and_over_200_pages() {
    use lopdf::dictionary;

    // 1) Encrypted PDF (has /Encrypt in trailer) must be rejected.
    let mut enc_doc = lopdf::Document::load_mem(&sample_letter_pdf(1)).unwrap();
    let enc_id = enc_doc.add_object(dictionary! {
        "Filter" => "Standard",
        "V" => 1,
        "R" => 2,
        "P" => -4,
        "O" => lopdf::Object::string_literal("01234567890123456789012345678901"),
        "U" => lopdf::Object::string_literal("01234567890123456789012345678901"),
    });
    enc_doc.trailer.set("Encrypt", enc_id);
    let mut enc_bytes = Vec::new();
    enc_doc.save_to(&mut enc_bytes).unwrap();
    assert!(
        artifacts_grants::merge_pdf_documents(&[enc_bytes.as_slice()]).is_err(),
        "encrypted PDF must be rejected"
    );

    // 2) Combined page count > 200 must be rejected.
    let big_a = sample_letter_pdf(120);
    let big_b = sample_letter_pdf(81);
    let err = artifacts_grants::merge_pdf_documents(&[big_a.as_slice(), big_b.as_slice()])
        .unwrap_err();
    assert_eq!(err.code, "VALIDATION_ERROR");

    // Exactly 200 pages combined succeeds.
    let ok_b = sample_letter_pdf(80);
    let merged =
        artifacts_grants::merge_pdf_documents(&[big_a.as_slice(), ok_b.as_slice()]).unwrap();
    let parsed = lopdf::Document::load_mem(&merged).unwrap();
    assert_eq!(parsed.get_pages().len(), 200);
}

#[test]
fn d52_resolves_remote_escalation_over_confirmed_local_and_ignores_rejected_intent() {
    use crate::components::clinical_documents::application::drafts;

    let dir = std::env::temp_dir().join(format!(
        "nightingale-d52-visibility-{}",
        uuid::Uuid::now_v7()
    ));
    std::fs::create_dir_all(&dir).unwrap();
    let conn = crate::platform::sqlite::open(&dir.join("test.sqlite")).unwrap();

    let acc = owner_access();
    let patient_id = "019a1234-0000-7000-8000-000000000010";
    let escalated_enc = "019a1234-0000-7000-8000-0000000000e5";
    let rejected_enc = "019a1234-0000-7000-8000-0000000000e6";
    let pending_enc = "019a1234-0000-7000-8000-0000000000e7";
    let accepted_unprojected_enc = "019a1234-0000-7000-8000-0000000000e8";

    let insert_outbox = |op_id: &str,
                         entity_id: &str,
                         expected_version: i64,
                         status: &str,
                         result_json: Option<String>,
                         created_at: i64| {
        conn.execute(
            "INSERT INTO sync_outbox (
                 operation_id, contract_version, action, entity_type, entity_key,
                 expected_version, payload, status, attempts, created_at,
                 account_id, user_id, device_id, permission_epoch, depends_on, result
             ) VALUES (?1, 1, 'UpdatePatientEncounter', 'clinical_encounter', ?2, ?3, '{}', ?4, 0, ?5, ?6, ?7, ?8, ?9, '[]', ?10)",
            rusqlite::params![
                op_id,
                serde_json::to_string(entity_id).unwrap(),
                expected_version,
                status,
                created_at,
                ACCOUNT,
                USER,
                DEVICE,
                acc.context.permission_epoch,
                result_json,
            ],
        )
        .unwrap();
    };

    let insert_local = |op_id: &str,
                        entity_id: &str,
                        expected_version: i64,
                        is_conf: bool,
                        created_at: i64| {
        conn.execute(
            "INSERT INTO clinical_local (
                 account_id, user_id, device_id, operation_id, entity_type, entity_id,
                 patient_id, action, expected_version, depends_on, payload, draft, created_at
             ) VALUES (?1, ?2, ?3, ?4, 'clinical_encounter', ?5, ?6, 'UpdatePatientEncounter', ?7, '[]', '{}', ?8, ?9)",
            rusqlite::params![
                ACCOUNT,
                USER,
                DEVICE,
                op_id,
                entity_id,
                patient_id,
                expected_version,
                json!({
                    "encounterId": entity_id,
                    "patientId": patient_id,
                    "isAdolescentConfidential": is_conf,
                })
                .to_string(),
                created_at,
            ],
        )
        .unwrap();
    };

    let insert_view = |entity_id: &str, version: i64, is_conf: bool| {
        conn.execute(
            "INSERT INTO clinical_encounter_view (
                 account_id, user_id, device_id, entity_id, patient_id, state, version
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            rusqlite::params![
                ACCOUNT,
                USER,
                DEVICE,
                entity_id,
                patient_id,
                json!({
                    "encounterId": entity_id,
                    "patientId": patient_id,
                    "isAdolescentConfidential": is_conf,
                    "version": version,
                })
                .to_string(),
                version,
            ],
        )
        .unwrap();
    };

    // (a) Old confirmed local row (isAdolescentConfidential: false, accepted at v1) MUST NOT eclipse
    //     a remote escalation to isAdolescentConfidential: true at v2 in clinical_encounter_view.
    let op_old_confirmed = "019a1234-0000-7000-8000-000000000a01";
    insert_outbox(
        op_old_confirmed,
        escalated_enc,
        0,
        "accepted",
        Some(json!({ "entityVersion": 1 }).to_string()),
        1000,
    );
    insert_local(op_old_confirmed, escalated_enc, 0, false, 1000);
    insert_view(escalated_enc, 2, true);
    let err = drafts::ensure_encounter_not_confidential(&conn, &acc, Some(escalated_enc))
        .expect_err("remote escalation in clinical_encounter_view must block under D52");
    assert_eq!(err.code, "VALIDATION_ERROR");

    // (b) Rejected local escalation intent (isAdolescentConfidential: true) MUST NOT cause a false block
    //     when clinical_encounter_view remains non-confidential.
    let op_rejected = "019a1234-0000-7000-8000-000000000a02";
    insert_outbox(op_rejected, rejected_enc, 1, "rejected", None, 2000);
    insert_local(op_rejected, rejected_enc, 1, true, 2000);
    insert_view(rejected_enc, 1, false);
    drafts::ensure_encounter_not_confidential(&conn, &acc, Some(rejected_enc))
        .expect("rejected local confidential intent must not falsely block linking");

    // (c) Active pending local escalation (isAdolescentConfidential: true) blocks linking immediately.
    let op_pending = "019a1234-0000-7000-8000-000000000a03";
    insert_outbox(op_pending, pending_enc, 1, "pending", None, 3000);
    insert_local(op_pending, pending_enc, 1, true, 3000);
    insert_view(pending_enc, 1, false);
    let err_pending = drafts::ensure_encounter_not_confidential(&conn, &acc, Some(pending_enc))
        .expect_err("pending local confidential escalation must block under D52");
    assert_eq!(err_pending.code, "VALIDATION_ERROR");

    // (d) Accepted local escalation (entityVersion: 2) ahead of clinical_encounter_view (v1) still blocks.
    let op_accepted_ahead = "019a1234-0000-7000-8000-000000000a04";
    insert_outbox(
        op_accepted_ahead,
        accepted_unprojected_enc,
        1,
        "accepted",
        Some(json!({ "entityVersion": 2 }).to_string()),
        4000,
    );
    insert_local(op_accepted_ahead, accepted_unprojected_enc, 1, true, 4000);
    insert_view(accepted_unprojected_enc, 1, false);
    let err_ahead =
        drafts::ensure_encounter_not_confidential(&conn, &acc, Some(accepted_unprojected_enc))
            .expect_err("accepted unprojected confidential escalation must block under D52");
    assert_eq!(err_ahead.code, "VALIDATION_ERROR");

    // (e) Multi-op chain: stale pending non-confidential edit (expected_version = 1) MUST NOT
    //     eclipse an already-accepted unprojected escalation (entityVersion = 2).
    let op_stale_pending = "019a1234-0000-7000-8000-000000000a05";
    insert_outbox(
        op_stale_pending,
        accepted_unprojected_enc,
        1,
        "pending",
        None,
        5000,
    );
    insert_local(op_stale_pending, accepted_unprojected_enc, 1, false, 5000);
    let err_stale =
        drafts::ensure_encounter_not_confidential(&conn, &acc, Some(accepted_unprojected_enc))
            .expect_err("stale pending false edit must not bypass accepted unprojected escalation");
    assert_eq!(err_stale.code, "VALIDATION_ERROR");

    // (f) Dead Unknown(NOT_FOUND) de-escalation MUST NOT bypass a confidential clinical_encounter_view.
    let dead_unknown_enc = "019a1234-0000-7000-8000-0000000000e9";
    let op_dead_deesc = "019a1234-0000-7000-8000-000000000a06";
    insert_outbox(op_dead_deesc, dead_unknown_enc, 2, "unknown", None, 6000);
    conn.execute(
        "UPDATE sync_outbox SET last_error = '\"NOT_FOUND\"' WHERE operation_id = ?1",
        rusqlite::params![op_dead_deesc],
    )
    .unwrap();
    insert_local(op_dead_deesc, dead_unknown_enc, 2, false, 6000);
    insert_view(dead_unknown_enc, 2, true);
    let err_dead =
        drafts::ensure_encounter_not_confidential(&conn, &acc, Some(dead_unknown_enc))
            .expect_err("dead Unknown(NOT_FOUND) de-escalation must not bypass D52");
    assert_eq!(err_dead.code, "VALIDATION_ERROR");

    // (g) Dead Unknown(RESULT_EXPIRED) escalation over a non-confidential view does not falsely block.
    let dead_unknown_esc_enc = "019a1234-0000-7000-8000-0000000000ea";
    let op_dead_esc = "019a1234-0000-7000-8000-000000000a07";
    insert_outbox(
        op_dead_esc,
        dead_unknown_esc_enc,
        1,
        "unknown",
        None,
        7000,
    );
    conn.execute(
        "UPDATE sync_outbox SET last_error = '\"RESULT_EXPIRED\"' WHERE operation_id = ?1",
        rusqlite::params![op_dead_esc],
    )
    .unwrap();
    insert_local(op_dead_esc, dead_unknown_esc_enc, 1, true, 7000);
    insert_view(dead_unknown_esc_enc, 1, false);
    drafts::ensure_encounter_not_confidential(&conn, &acc, Some(dead_unknown_esc_enc))
        .expect("dead Unknown(RESULT_EXPIRED) escalation must not falsely block linking");

    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn d52_update_draft_blocks_retaining_confidential_encounter_and_allows_explicit_unlink() {
    use crate::components::clinical_documents::application::drafts::{self, DraftEditBase};
    use crate::components::clinical_documents::domain::{
        CreateDiagnosticOrderDraftInput, CreateInformedConsentDraftInput,
        CreateMedicalCertificateDraftInput, CreateMedicalLeaveDraftInput,
        CreateParentGuidanceDraftInput, CreatePrescriptionDraftInput,
        CreateSpecialistReferralDraftInput, CreateVaccinationCertificateDraftInput,
        DiagnosticOrderItemInput, DoseBasisMode, MedicalLeaveScope, PrescriptionItemInput,
        PrescriptionScheduleKind, ReferralPriority, ScheduleProfile,
        UpdateDiagnosticOrderDraftInput, UpdateInformedConsentDraftInput,
        UpdateMedicalCertificateDraftInput, UpdateMedicalLeaveDraftInput,
        UpdateParentGuidanceDraftInput, UpdatePrescriptionDraftInput,
        UpdateSpecialistReferralDraftInput, UpdateVaccinationCertificateDraftInput,
    };
    use crate::shared_kernel::SystemClock;

    let dir = std::env::temp_dir().join(format!(
        "nightingale-d52-update-draft-{}",
        uuid::Uuid::now_v7()
    ));
    std::fs::create_dir_all(&dir).unwrap();
    let mut conn = crate::platform::sqlite::open(&dir.join("test.sqlite")).unwrap();

    let patient_id = "019a1234-0000-7000-8000-000000000010";
    let enc_id = "019a1234-0000-7000-8000-0000000000f1";
    let mut acc = owner_access();
    acc.allowed_actions.extend([
        "CreatePrescriptionDraft".into(),
        "UpdatePrescriptionDraft".into(),
        "CreateDiagnosticOrderDraft".into(),
        "UpdateDiagnosticOrderDraft".into(),
        "CreateInformedConsentDraft".into(),
        "UpdateInformedConsentDraft".into(),
        "CreateParentGuidanceDraft".into(),
        "UpdateParentGuidanceDraft".into(),
        "CreateVaccinationCertificateDraft".into(),
        "UpdateVaccinationCertificateDraft".into(),
        "CreateMedicalLeaveDraft".into(),
        "UpdateMedicalLeaveDraft".into(),
        "CreateMedicalCertificateDraft".into(),
        "UpdateMedicalCertificateDraft".into(),
        "CreateSpecialistReferralDraft".into(),
        "UpdateSpecialistReferralDraft".into(),
    ]);

    conn.execute(
        "INSERT INTO account_view (account_id,user_id,device_id,display_name,time_zone,location_name,location_address,location_city,location_state,location_country,no_show_grace_minutes,reminders_enabled,reminder_include_appointment_link,status,enabled_specialty_modules,version,updated_at)
         VALUES (?1,?2,?3,'Clínica Prueba','America/Caracas','Sede 1','Av 1','Caracas','DC','VE',15,1,0,'active','[\"pediatrics\",\"dentistry\"]',1,'2026-12-30T10:00:00Z')",
        rusqlite::params![ACCOUNT, USER, DEVICE],
    )
    .unwrap();

    // Encounter starts non-confidential (v1) so initial draft creation succeeds for all 8 types.
    conn.execute(
        "INSERT INTO clinical_encounter_view (account_id, user_id, device_id, entity_id, patient_id, state, version)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1)",
        rusqlite::params![
            ACCOUNT,
            USER,
            DEVICE,
            enc_id,
            patient_id,
            json!({
                "encounterId": enc_id,
                "patientId": patient_id,
                "isAdolescentConfidential": false,
                "version": 1
            })
            .to_string(),
        ],
    )
    .unwrap();

    let rx_created = drafts::create_prescription_draft(
        &mut conn,
        &acc,
        &UuidV7Generator,
        &SystemClock,
        &CreatePrescriptionDraftInput {
            patient_id: patient_id.into(),
            appointment_id: None,
            encounter_id: Some(enc_id.into()),
            items: vec![PrescriptionItemInput {
                medication_name: "Ibuprofeno".into(),
                strength: Some("400 mg".into()),
                dosage_form: Some("Tableta".into()),
                dosage_instructions: "1 tableta cada 8 horas".into(),
                route: Some("Oral".into()),
                frequency: Some("Cada 8 horas".into()),
                duration: Some("3 días".into()),
                quantity: Some("9".into()),
                item_notes: None,
                weight_kg_basis: None,
                mg_per_kg_basis: None,
                dose_basis_mode: DoseBasisMode::PerDay,
                schedule_kind: PrescriptionScheduleKind::Fixed,
                condition_text: None,
                bottles_count: None,
            }],
            general_instructions: None,
            safety_netting_notes: None,
            anticipatory_guidance_notes: None,
        },
    )
    .unwrap();

    let order_created = drafts::create_diagnostic_order_draft(
        &mut conn,
        &acc,
        &UuidV7Generator,
        &SystemClock,
        &CreateDiagnosticOrderDraftInput {
            patient_id: patient_id.into(),
            appointment_id: None,
            encounter_id: Some(enc_id.into()),
            clinical_reason: "Control hematológico".into(),
            items: vec![DiagnosticOrderItemInput {
                exam_name: "Hematología completa".into(),
                item_notes: None,
            }],
            general_instructions: None,
        },
    )
    .unwrap();

    let consent_created = drafts::create_informed_consent_draft(
        &mut conn,
        &acc,
        &UuidV7Generator,
        &SystemClock,
        &CreateInformedConsentDraftInput {
            patient_id: patient_id.into(),
            appointment_id: None,
            encounter_id: Some(enc_id.into()),
            procedure_name: "Exodoncia simple".into(),
            teeth_fdi: Some(vec![16]),
            specific_risks: "Sangrado leve postoperatorio".into(),
            alternatives_discussed: None,
            general_instructions: None,
        },
    )
    .unwrap();

    let guidance_created = drafts::create_parent_guidance_draft(
        &mut conn,
        &acc,
        &UuidV7Generator,
        &SystemClock,
        &CreateParentGuidanceDraftInput {
            patient_id: patient_id.into(),
            appointment_id: None,
            encounter_id: Some(enc_id.into()),
            safety_netting_notes: Some("Acudir a urgencias si fiebre >39 °C".into()),
            anticipatory_guidance_notes: None,
            general_instructions: None,
        },
    )
    .unwrap();

    let vac_created = drafts::create_vaccination_certificate_draft(
        &mut conn,
        &acc,
        &UuidV7Generator,
        &SystemClock,
        &CreateVaccinationCertificateDraftInput {
            patient_id: patient_id.into(),
            appointment_id: None,
            encounter_id: Some(enc_id.into()),
            schedule_profile: Some(ScheduleProfile::VePaiSvpp),
            general_instructions: None,
        },
    )
    .unwrap();

    let leave_created = drafts::create_medical_leave_draft(
        &mut conn,
        &acc,
        &UuidV7Generator,
        &SystemClock,
        &CreateMedicalLeaveDraftInput {
            patient_id: patient_id.into(),
            appointment_id: None,
            encounter_id: Some(enc_id.into()),
            scope: MedicalLeaveScope::Work,
            start_date: "2026-12-30".into(),
            end_date: "2026-12-31".into(),
            include_diagnosis: false,
            diagnosis_text: None,
            recommendations: None,
        },
    )
    .unwrap();

    let cert_created = drafts::create_medical_certificate_draft(
        &mut conn,
        &acc,
        &UuidV7Generator,
        &SystemClock,
        &CreateMedicalCertificateDraftInput {
            patient_id: patient_id.into(),
            appointment_id: None,
            encounter_id: Some(enc_id.into()),
            purpose: "Constancia de asistencia".into(),
            certificate_body: "Asistió a consulta médica en la fecha indicada.".into(),
            recipient: None,
        },
    )
    .unwrap();

    let ref_created = drafts::create_specialist_referral_draft(
        &mut conn,
        &acc,
        &UuidV7Generator,
        &SystemClock,
        &CreateSpecialistReferralDraftInput {
            patient_id: patient_id.into(),
            appointment_id: None,
            encounter_id: Some(enc_id.into()),
            target_specialty: "Oftalmología".into(),
            target_professional_name: None,
            priority: ReferralPriority::Routine,
            referral_reason: "Evaluación de agudeza visual".into(),
            clinical_summary: None,
            studies_summary: None,
        },
    )
    .unwrap();

    // Encounter is escalated to adolescent confidential (v2).
    conn.execute(
        "UPDATE clinical_encounter_view
         SET state = ?1, version = 2
         WHERE account_id = ?2 AND user_id = ?3 AND device_id = ?4 AND entity_id = ?5",
        rusqlite::params![
            json!({
                "encounterId": enc_id,
                "patientId": patient_id,
                "isAdolescentConfidential": true,
                "version": 2
            })
            .to_string(),
            ACCOUNT,
            USER,
            DEVICE,
            enc_id,
        ],
    )
    .unwrap();

    let local_base = |op_id: &str| {
        DraftEditBase::LocalOperation(OperationId::try_from(op_id.to_owned()).unwrap())
    };

    // 1) Prescription
    let rx_base = local_base(&rx_created.operation_id);
    assert_eq!(
        drafts::update_prescription_draft(
            &mut conn,
            &acc,
            &UuidV7Generator,
            &SystemClock,
            &rx_created.document_id,
            &rx_base,
            &UpdatePrescriptionDraftInput {
                appointment_id: None,
                encounter_id: None,
                items: None,
                general_instructions: Some(Some("Tomar después de comer".into())),
                safety_netting_notes: None,
                anticipatory_guidance_notes: None,
            },
        )
        .expect_err("rx update omitting encounterId must fail D52")
        .code,
        "VALIDATION_ERROR"
    );
    let rx_unlinked = drafts::update_prescription_draft(
        &mut conn,
        &acc,
        &UuidV7Generator,
        &SystemClock,
        &rx_created.document_id,
        &rx_base,
        &UpdatePrescriptionDraftInput {
            appointment_id: None,
            encounter_id: Some(None),
            items: None,
            general_instructions: Some(Some("Tomar después de comer".into())),
            safety_netting_notes: None,
            anticipatory_guidance_notes: None,
        },
    )
    .expect("rx update with explicit encounterId: null must succeed");
    assert_eq!(rx_unlinked.view.visible.encounter_id, None);

    // 2) Diagnostic order
    let order_base = local_base(&order_created.operation_id);
    assert_eq!(
        drafts::update_diagnostic_order_draft(
            &mut conn,
            &acc,
            &UuidV7Generator,
            &SystemClock,
            &order_created.document_id,
            &order_base,
            &UpdateDiagnosticOrderDraftInput {
                appointment_id: None,
                encounter_id: None,
                clinical_reason: Some("Control hematológico actualizado".into()),
                items: None,
                general_instructions: None,
            },
        )
        .expect_err("diagnostic order update omitting encounterId must fail D52")
        .code,
        "VALIDATION_ERROR"
    );
    let order_unlinked = drafts::update_diagnostic_order_draft(
        &mut conn,
        &acc,
        &UuidV7Generator,
        &SystemClock,
        &order_created.document_id,
        &order_base,
        &UpdateDiagnosticOrderDraftInput {
            appointment_id: None,
            encounter_id: Some(None),
            clinical_reason: Some("Control hematológico actualizado".into()),
            items: None,
            general_instructions: None,
        },
    )
    .expect("diagnostic order update with explicit encounterId: null must succeed");
    assert_eq!(order_unlinked.view.visible.encounter_id, None);

    // 3) Informed consent
    let consent_base = local_base(&consent_created.operation_id);
    assert_eq!(
        drafts::update_informed_consent_draft(
            &mut conn,
            &acc,
            &UuidV7Generator,
            &SystemClock,
            &consent_created.document_id,
            &consent_base,
            &UpdateInformedConsentDraftInput {
                appointment_id: None,
                encounter_id: None,
                procedure_name: None,
                teeth_fdi: None,
                specific_risks: None,
                alternatives_discussed: None,
                general_instructions: Some(Some("Aplicar frío local".into())),
            },
        )
        .expect_err("informed consent update omitting encounterId must fail D52")
        .code,
        "VALIDATION_ERROR"
    );
    let consent_unlinked = drafts::update_informed_consent_draft(
        &mut conn,
        &acc,
        &UuidV7Generator,
        &SystemClock,
        &consent_created.document_id,
        &consent_base,
        &UpdateInformedConsentDraftInput {
            appointment_id: None,
            encounter_id: Some(None),
            procedure_name: None,
            teeth_fdi: None,
            specific_risks: None,
            alternatives_discussed: None,
            general_instructions: Some(Some("Aplicar frío local".into())),
        },
    )
    .expect("informed consent update with explicit encounterId: null must succeed");
    assert_eq!(consent_unlinked.view.visible.encounter_id, None);

    // 4) Parent guidance
    let guidance_base = local_base(&guidance_created.operation_id);
    assert_eq!(
        drafts::update_parent_guidance_draft(
            &mut conn,
            &acc,
            &UuidV7Generator,
            &SystemClock,
            &guidance_created.document_id,
            &guidance_base,
            &UpdateParentGuidanceDraftInput {
                appointment_id: None,
                encounter_id: None,
                safety_netting_notes: None,
                anticipatory_guidance_notes: None,
                general_instructions: Some(Some("Hidratación oral frecuente".into())),
            },
        )
        .expect_err("parent guidance update omitting encounterId must fail D52")
        .code,
        "VALIDATION_ERROR"
    );
    let guidance_unlinked = drafts::update_parent_guidance_draft(
        &mut conn,
        &acc,
        &UuidV7Generator,
        &SystemClock,
        &guidance_created.document_id,
        &guidance_base,
        &UpdateParentGuidanceDraftInput {
            appointment_id: None,
            encounter_id: Some(None),
            safety_netting_notes: None,
            anticipatory_guidance_notes: None,
            general_instructions: Some(Some("Hidratación oral frecuente".into())),
        },
    )
    .expect("parent guidance update with explicit encounterId: null must succeed");
    assert_eq!(guidance_unlinked.view.visible.encounter_id, None);

    // 5) Vaccination certificate
    let vac_base = local_base(&vac_created.operation_id);
    assert_eq!(
        drafts::update_vaccination_certificate_draft(
            &mut conn,
            &acc,
            &UuidV7Generator,
            &SystemClock,
            &vac_created.document_id,
            &vac_base,
            &UpdateVaccinationCertificateDraftInput {
                appointment_id: None,
                encounter_id: None,
                schedule_profile: None,
                general_instructions: Some(Some("Para constancia escolar".into())),
            },
        )
        .expect_err("vaccination certificate update omitting encounterId must fail D52")
        .code,
        "VALIDATION_ERROR"
    );
    let vac_unlinked = drafts::update_vaccination_certificate_draft(
        &mut conn,
        &acc,
        &UuidV7Generator,
        &SystemClock,
        &vac_created.document_id,
        &vac_base,
        &UpdateVaccinationCertificateDraftInput {
            appointment_id: None,
            encounter_id: Some(None),
            schedule_profile: None,
            general_instructions: Some(Some("Para constancia escolar".into())),
        },
    )
    .expect("vaccination certificate update with explicit encounterId: null must succeed");
    assert_eq!(vac_unlinked.view.visible.encounter_id, None);

    // 6) Medical leave
    let leave_base = local_base(&leave_created.operation_id);
    assert_eq!(
        drafts::update_medical_leave_draft(
            &mut conn,
            &acc,
            &UuidV7Generator,
            &SystemClock,
            &leave_created.document_id,
            &leave_base,
            &UpdateMedicalLeaveDraftInput {
                appointment_id: None,
                encounter_id: None,
                scope: None,
                start_date: None,
                end_date: None,
                include_diagnosis: None,
                diagnosis_text: None,
                recommendations: Some(Some("Reposo en casa".into())),
            },
        )
        .expect_err("medical leave update omitting encounterId must fail D52")
        .code,
        "VALIDATION_ERROR"
    );
    let leave_unlinked = drafts::update_medical_leave_draft(
        &mut conn,
        &acc,
        &UuidV7Generator,
        &SystemClock,
        &leave_created.document_id,
        &leave_base,
        &UpdateMedicalLeaveDraftInput {
            appointment_id: None,
            encounter_id: Some(None),
            scope: None,
            start_date: None,
            end_date: None,
            include_diagnosis: None,
            diagnosis_text: None,
            recommendations: Some(Some("Reposo en casa".into())),
        },
    )
    .expect("medical leave update with explicit encounterId: null must succeed");
    assert_eq!(leave_unlinked.view.visible.encounter_id, None);

    // 7) Medical certificate
    let cert_base = local_base(&cert_created.operation_id);
    assert_eq!(
        drafts::update_medical_certificate_draft(
            &mut conn,
            &acc,
            &UuidV7Generator,
            &SystemClock,
            &cert_created.document_id,
            &cert_base,
            &UpdateMedicalCertificateDraftInput {
                appointment_id: None,
                encounter_id: None,
                purpose: None,
                certificate_body: None,
                recipient: Some(Some("A quien pueda interesar".into())),
            },
        )
        .expect_err("medical certificate update omitting encounterId must fail D52")
        .code,
        "VALIDATION_ERROR"
    );
    let cert_unlinked = drafts::update_medical_certificate_draft(
        &mut conn,
        &acc,
        &UuidV7Generator,
        &SystemClock,
        &cert_created.document_id,
        &cert_base,
        &UpdateMedicalCertificateDraftInput {
            appointment_id: None,
            encounter_id: Some(None),
            purpose: None,
            certificate_body: None,
            recipient: Some(Some("A quien pueda interesar".into())),
        },
    )
    .expect("medical certificate update with explicit encounterId: null must succeed");
    assert_eq!(cert_unlinked.view.visible.encounter_id, None);

    // 8) Specialist referral
    let ref_base = local_base(&ref_created.operation_id);
    assert_eq!(
        drafts::update_specialist_referral_draft(
            &mut conn,
            &acc,
            &UuidV7Generator,
            &SystemClock,
            &ref_created.document_id,
            &ref_base,
            &UpdateSpecialistReferralDraftInput {
                appointment_id: None,
                encounter_id: None,
                target_specialty: None,
                target_professional_name: None,
                priority: None,
                referral_reason: None,
                clinical_summary: Some(Some("Visión borrosa ocasional".into())),
                studies_summary: None,
            },
        )
        .expect_err("specialist referral update omitting encounterId must fail D52")
        .code,
        "VALIDATION_ERROR"
    );
    let ref_unlinked = drafts::update_specialist_referral_draft(
        &mut conn,
        &acc,
        &UuidV7Generator,
        &SystemClock,
        &ref_created.document_id,
        &ref_base,
        &UpdateSpecialistReferralDraftInput {
            appointment_id: None,
            encounter_id: Some(None),
            target_specialty: None,
            target_professional_name: None,
            priority: None,
            referral_reason: None,
            clinical_summary: Some(Some("Visión borrosa ocasional".into())),
            studies_summary: None,
        },
    )
    .expect("specialist referral update with explicit encounterId: null must succeed");
    assert_eq!(ref_unlinked.view.visible.encounter_id, None);

    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn ephemeral_pdf_write_guard_rejects_revoked_inactive_or_switched_account_scope() {
    use crate::components::clinical_documents::adapters::desktop::ensure_active_scope_before_ephemeral_write;
    use crate::components::identity::{
        domain::IdentityContext,
        repository::{AccessStore, SqliteAccessStore},
    };
    use crate::shared_kernel::id::{AccountId, DeviceId, OperationContext, UserId};

    let dir = std::env::temp_dir().join(format!(
        "nightingale-ephemeral-scope-guard-{}",
        uuid::Uuid::now_v7()
    ));
    std::fs::create_dir_all(&dir).unwrap();
    let mut conn = crate::platform::sqlite::open(&dir.join("test.sqlite")).unwrap();

    let account_2 = "019a1234-0000-7000-8000-000000000099";
    let device_2 = "019a1234-0000-7000-8000-000000000098";
    let access_1 = owner_access();
    let mut access_2 = owner_access();
    access_2.context = OperationContext {
        account_id: AccountId::try_from(account_2.to_owned()).unwrap(),
        user_id: UserId::try_from(USER.to_owned()).unwrap(),
        device_id: DeviceId::try_from(DEVICE.to_owned()).unwrap(),
        permission_epoch: 1,
    };

    let save_ctx = |conn: &mut rusqlite::Connection, selected: Option<&str>| {
        let tx = conn.transaction().unwrap();
        SqliteAccessStore
            .save_context(
                &tx,
                &IdentityContext {
                    issuer: "https://api.example.test".into(),
                    subject: "sub-1".into(),
                    user_id: UserId::try_from(USER.to_owned()).unwrap(),
                    selected_account_id: selected
                        .map(|id| AccountId::try_from(id.to_owned()).unwrap()),
                },
            )
            .unwrap();
        tx.commit().unwrap();
    };
    let save_acc = |conn: &mut rusqlite::Connection, acc: &AccountAccess| {
        let tx = conn.transaction().unwrap();
        SqliteAccessStore.save_access(&tx, acc).unwrap();
        tx.commit().unwrap();
    };

    save_ctx(&mut conn, Some(ACCOUNT));
    save_acc(&mut conn, &access_1);
    save_acc(&mut conn, &access_2);

    // 1) Matching active scope with clinical document read permission succeeds.
    ensure_active_scope_before_ephemeral_write(&conn, &access_1.context)
        .expect("matching active scope should allow ephemeral PHI write");

    // 2) Device mismatch must be rejected.
    let mut other_device_scope = access_1.context.clone();
    other_device_scope.device_id = DeviceId::try_from(device_2.to_owned()).unwrap();
    assert_eq!(
        ensure_active_scope_before_ephemeral_write(&conn, &other_device_scope)
            .expect_err("device mismatch must be rejected")
            .code,
        "PERMISSION_DENIED"
    );

    // 3) Access revoked in flight must be rejected before writing ephemeral PDF.
    let mut revoked = access_1.clone();
    revoked.status = AccessStatus::Revoked;
    revoked.checked_at_millis = 2;
    save_acc(&mut conn, &revoked);
    assert_eq!(
        ensure_active_scope_before_ephemeral_write(&conn, &access_1.context)
            .expect_err("revoked access must be rejected")
            .code,
        "PERMISSION_DENIED"
    );

    // 4) Access inactive in flight must be rejected.
    let mut inactive = access_1.clone();
    inactive.status = AccessStatus::Inactive;
    inactive.checked_at_millis = 3;
    save_acc(&mut conn, &inactive);
    assert_eq!(
        ensure_active_scope_before_ephemeral_write(&conn, &access_1.context)
            .expect_err("inactive access must be rejected")
            .code,
        "PERMISSION_DENIED"
    );

    // 5) Clinical document read permission revoked while account remains active must be rejected.
    let mut no_doc_read = access_1.clone();
    no_doc_read.status = AccessStatus::Active;
    no_doc_read.clinical_document_permissions = Some(ClinicalDocumentPermissions {
        clinical_documents_read: ClinicalDocumentAccess::None,
        clinical_documents_draft: ClinicalDocumentAccess::None,
    });
    no_doc_read.checked_at_millis = 4;
    save_acc(&mut conn, &no_doc_read);
    assert_eq!(
        ensure_active_scope_before_ephemeral_write(&conn, &access_1.context)
            .expect_err("revoked clinical_documents_read must be rejected")
            .code,
        "PERMISSION_DENIED"
    );

    // 6) Account switch in flight must reject original account scope.
    let mut restored = access_1.clone();
    restored.checked_at_millis = 5;
    save_acc(&mut conn, &restored);
    save_ctx(&mut conn, Some(account_2));
    assert_eq!(
        ensure_active_scope_before_ephemeral_write(&conn, &access_1.context)
            .expect_err("switched account must reject original scope")
            .code,
        "PERMISSION_DENIED"
    );

    // 7) Logout / cleared context must be rejected.
    {
        let tx = conn.transaction().unwrap();
        SqliteAccessStore.clear_context(&tx).unwrap();
        tx.commit().unwrap();
    }
    assert_eq!(
        ensure_active_scope_before_ephemeral_write(&conn, &access_1.context)
            .expect_err("cleared session context must be rejected")
            .code,
        "PERMISSION_DENIED"
    );

    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn ephemeral_pdf_write_guard_skips_write_when_denied_and_wipes_file_on_mid_write_revocation() {
    use crate::components::clinical_documents::adapters::desktop::write_ephemeral_pdf_for_active_scope_with;
    use crate::components::identity::{
        domain::IdentityContext,
        repository::{AccessStore, SqliteAccessStore},
    };
    use crate::shared_kernel::id::{AccountId, UserId};
    use std::sync::Mutex;

    let dir = std::env::temp_dir().join(format!(
        "nightingale-ephemeral-write-race-{}",
        uuid::Uuid::now_v7()
    ));
    std::fs::create_dir_all(&dir).unwrap();
    let db = Mutex::new(crate::platform::sqlite::open(&dir.join("test.sqlite")).unwrap());
    let access = owner_access();

    {
        let mut conn = db.lock().unwrap();
        let tx = conn.transaction().unwrap();
        SqliteAccessStore
            .save_context(
                &tx,
                &IdentityContext {
                    issuer: "https://api.example.test".into(),
                    subject: "sub-1".into(),
                    user_id: UserId::try_from(USER.to_owned()).unwrap(),
                    selected_account_id: Some(AccountId::try_from(ACCOUNT.to_owned()).unwrap()),
                },
            )
            .unwrap();
        SqliteAccessStore.save_access(&tx, &access).unwrap();
        tx.commit().unwrap();
    }

    // 1) Active scope writes and keeps the ephemeral file.
    let ok_path = dir.join("ok-ephemeral.pdf");
    let created = write_ephemeral_pdf_for_active_scope_with(&db, &access.context, || {
        std::fs::write(&ok_path, b"%PDF-1.5\nactive").unwrap();
        Ok(ok_path.clone())
    })
    .expect("active scope should succeed");
    assert_eq!(created, ok_path);
    assert!(ok_path.exists());

    // 2) Concurrent revocation (e.g. CycleOutcome::AccessDenied / StreamOutcome::Revoked)
    //    between pre-write check and file completion must wipe the newly written PHI file.
    let raced_path = dir.join("raced-ephemeral.pdf");
    let race_err = write_ephemeral_pdf_for_active_scope_with(&db, &access.context, || {
        std::fs::write(&raced_path, b"%PDF-1.5\nconfidential-phi").unwrap();
        let mut conn = db.lock().unwrap();
        let tx = conn.transaction().unwrap();
        SqliteAccessStore
            .deny_cached_access(
                &tx,
                &access.context.user_id,
                &access.context.device_id,
                Some(&access.context.account_id),
            )
            .unwrap();
        tx.commit().unwrap();
        Ok(raced_path.clone())
    })
    .expect_err("mid-write revocation must fail");
    assert_eq!(race_err.code, "PERMISSION_DENIED");
    assert!(
        !raced_path.exists(),
        "ephemeral PHI file written during concurrent revocation must be securely deleted"
    );

    // 3) Already-denied scope must never invoke the disk write closure at all.
    let mut write_called = false;
    let denied_err = write_ephemeral_pdf_for_active_scope_with(&db, &access.context, || {
        write_called = true;
        Ok(dir.join("should-not-exist.pdf"))
    })
    .expect_err("denied scope must reject before writing");
    assert_eq!(denied_err.code, "PERMISSION_DENIED");
    assert!(!write_called, "disk write must not run when scope is already denied");

    let _ = std::fs::remove_dir_all(&dir);
}
