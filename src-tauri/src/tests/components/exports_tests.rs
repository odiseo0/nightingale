use crate::components::{
    clinical_records::{
        NewEncounter,
        application::{ClinicalRecords, EditBase, MutationOutcome, Section},
        domain::SourceType,
        encounter_addendum::NewEncounterAddendum,
        encounter_diagnosis::{DiagnosisRole, NewEncounterDiagnosis},
    },
    exports::{
        adapters::online::{OnlineExports, is_offline_fallback},
        application::{
            build_local_patient_clinical_json, build_local_patients_csv, require_owner_export,
        },
        csv::{PATIENTS_CSV_HEADERS, count_csv_data_rows, format_csv_rows, sanitize_csv_cell},
        domain::ExportOrigin,
    },
    identity::{
        domain::{AccessRole, AccessStatus, AccountAccess},
        repository::{AccessStore, SqliteAccessStore},
    },
};
use crate::platform::{
    config::APIConfig,
    http::{APICode, APIFailure, APITransport},
    secrets::Secret,
    sqlite,
};
use crate::shared_kernel::{SystemClock, UuidV7Generator, id::OperationContext, id::OperationId};
use crate::tests::components::sync::contract_tests::check as check_schema;
use rusqlite::params;
use serde_json::{Value, json};
use std::{
    io::{Read, Write},
    net::TcpListener,
    sync::atomic::{AtomicU64, Ordering},
    thread,
};

const ACCOUNT_A: &str = "019a1234-0000-7000-8000-000000000001";
const ACCOUNT_B: &str = "019a1234-0000-7000-8000-000000000099";
const OWNER: &str = "019a1234-0000-7000-8000-000000000002";
const ASSISTANT: &str = "019a1234-0000-7000-8000-000000000009";
const DEVICE: &str = "019a1234-0000-7000-8000-000000000003";
const PATIENT_A: &str = "019a1234-0000-7000-8000-000000000011";
const PATIENT_B: &str = "019a1234-0000-7000-8000-000000000022";
const ID_A: &str = "019a1234-0000-7000-8000-000000000031";
const CONTACT_A: &str = "019a1234-0000-7000-8000-000000000041";
const PROF_A: &str = "019a1234-0000-7000-8000-000000000008";

static NEXT: AtomicU64 = AtomicU64::new(0);

struct TempDb(std::path::PathBuf);
impl TempDb {
    fn open(&self) -> rusqlite::Connection {
        sqlite::open(&self.0).unwrap()
    }
}
impl Default for TempDb {
    fn default() -> Self {
        let dir = std::env::temp_dir().join(format!(
            "nightingale-exports-{}-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        ));
        std::fs::create_dir(&dir).unwrap();
        Self(dir.join("test.sqlite"))
    }
}
impl Drop for TempDb {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(self.0.parent().unwrap());
    }
}

fn scope(account_id: &str, user_id: &str) -> OperationContext {
    serde_json::from_value(json!({
        "accountId": account_id,
        "userId": user_id,
        "deviceId": DEVICE,
        "permissionEpoch": 1
    }))
    .unwrap()
}

fn access(account_id: &str, role: AccessRole, user_id: &str) -> AccountAccess {
    let mut allowed =
        crate::tests::components::clinical_records::test_support::offline_clinical_actions();
    for action in [
        "ClosePatientEncounter",
        "AddPatientEncounterAddendum",
        "AddEncounterDiagnosis",
    ] {
        if !allowed.iter().any(|a| a == action) {
            allowed.push(action.to_owned());
        }
    }
    AccountAccess {
        context: scope(account_id, user_id),
        role,
        status: AccessStatus::Active,
        allowed_actions: allowed,
        clinical_permissions: Some(
            serde_json::from_value(json!({
                "clinicalProfile": "read_write", "conditions": "read_write", "allergies": "read_write",
                "encounters": "read_write", "notes": "read_write", "measurements": "read_write",
                "immunizations": "read_write", "antecedents": "read_write", "carePlans": "read_write",
                "declaredMedications": "read_write", "diagnosticReports": "read_write", "specialtyTemplates": "read_write"
            }))
            .unwrap(),
        ),
        clinical_document_permissions: Some(
            serde_json::from_value(json!({
                "clinicalDocumentsRead": "granted",
                "clinicalDocumentsDraft": "granted"
            }))
            .unwrap(),
        ),
        inventory_permissions: None,
        billing_permissions: None,
        checked_at_millis: 1,
    }
}

fn seed_account_data(conn: &rusqlite::Connection, account_id: &str, patient_id: &str, name: &str) {
    conn.execute(
        "INSERT OR REPLACE INTO account_view (account_id,user_id,device_id,display_name,time_zone,location_name,location_address,location_city,location_state,location_country,no_show_grace_minutes,reminders_enabled,reminder_include_appointment_link,status,enabled_specialty_modules,version,updated_at)
         VALUES (?1,?2,?3,'Consultorio','America/Caracas','Sede','Dir','Caracas','DC','VE',15,1,0,'active','[]',1,'2026-12-29T00:00:00Z')",
        params![account_id, OWNER, DEVICE],
    )
    .unwrap();
    conn.execute(
        "INSERT OR REPLACE INTO patient_profile_view (account_id,user_id,device_id,patient_id,full_name,birth_date,phone_code,phone,identification_basis,completion_status,status,created_at,updated_at,version,home_address,medical_record_number)
         VALUES (?1,?2,?3,?4,?5,'1990-05-10','+58','4141234567','own_document','complete','active','2026-12-01T10:00:00Z','2026-12-02T10:00:00Z',1,'Av. Principal','HC-0001')",
        params![account_id, OWNER, DEVICE, patient_id, name],
    )
    .unwrap();
    conn.execute(
        "INSERT OR REPLACE INTO professional_view (account_id,user_id,device_id,professional_id,professional_user_id,public_name,status,version)
         VALUES (?1,?2,?3,?4,?2,'Dr. Demo','active',1)",
        params![account_id, OWNER, DEVICE, PROF_A],
    )
    .unwrap();
}

#[test]
fn csv_sanitization_matches_api_formula_neutralization_and_quoting() {
    assert_eq!(sanitize_csv_cell(None), "");
    assert_eq!(sanitize_csv_cell(Some("")), "");
    assert_eq!(sanitize_csv_cell(Some("=SUM(A1:A2)")), "'=SUM(A1:A2)");
    assert_eq!(sanitize_csv_cell(Some("+58")), "'+58");
    assert_eq!(sanitize_csv_cell(Some("-1")), "'-1");
    assert_eq!(sanitize_csv_cell(Some("@cmd")), "'@cmd");
    assert_eq!(sanitize_csv_cell(Some("  =hidden")), "'  =hidden");
    assert_eq!(sanitize_csv_cell(Some("\ttab")), "'\ttab");
    assert_eq!(sanitize_csv_cell(Some("Ana Pérez")), "Ana Pérez");

    let csv = format_csv_rows(&[
        PATIENTS_CSV_HEADERS
            .iter()
            .map(|s| (*s).to_owned())
            .collect(),
        vec![
            "p1".into(),
            "HC-1".into(),
            "Pérez, \"Ana\"".into(),
            "".into(),
            "+58".into(),
            "414".into(),
            "Calle 1\nCasa 2".into(),
            "active".into(),
            "complete".into(),
            "own_document".into(),
            "".into(),
            "".into(),
            "".into(),
        ],
    ]);
    assert!(csv.ends_with("\r\n"));
    assert!(csv.contains("\"Pérez, \"\"Ana\"\"\""));
    assert!(csv.contains("'+58"));
    assert_eq!(count_csv_data_rows(&csv), 1);
}

#[test]
fn local_exports_are_owner_only_account_scoped_and_match_openapi_schema() {
    let db = TempDb::default();
    let mut conn = db.open();
    let owner_a = access(ACCOUNT_A, AccessRole::Owner, OWNER);
    let assistant_a = access(ACCOUNT_A, AccessRole::Assistant, ASSISTANT);
    let tx = conn.transaction().unwrap();
    SqliteAccessStore.save_access(&tx, &owner_a).unwrap();
    tx.commit().unwrap();

    // Seed Account A with formula-injection attempt name, identifier, contact, relationship, doc, attachment, encounter, dx, addendum.
    seed_account_data(&conn, ACCOUNT_A, PATIENT_A, "=HYPERLINK(\"bad\")");
    seed_account_data(&conn, ACCOUNT_B, PATIENT_B, "Paciente Otra Cuenta");
    conn.execute(
        "INSERT INTO patient_identifier_view (account_id,user_id,device_id,identifier_id,patient_id,issuing_country,document_type,document_number,verification_status,created_at,updated_at,version)
         VALUES (?1,?2,?3,?4,?5,'VE','national_id','V-12345678','verified','2026-12-01T10:00:00Z','2026-12-01T10:00:00Z',1)",
        params![ACCOUNT_A, OWNER, DEVICE, ID_A, PATIENT_A],
    )
    .unwrap();
    conn.execute(
        "INSERT INTO contact_person_view (account_id,user_id,device_id,contact_person_id,full_name,phone_code,phone,issuing_country,document_type,document_number,status,created_at,updated_at,version)
         VALUES (?1,?2,?3,?4,'Contacto Uno','+58','4120000000','VE','national_id','V-87654321','active','2026-12-01T10:00:00Z','2026-12-01T10:00:00Z',1)",
        params![ACCOUNT_A, OWNER, DEVICE, CONTACT_A],
    )
    .unwrap();
    conn.execute(
        "INSERT INTO patient_contact_view (account_id,user_id,device_id,patient_id,contact_person_id,relationship_kind,is_responsible_contact,representation_status,verified_at,verified_by_user_id,valid_from,valid_until,status,created_at,updated_at,version)
         VALUES (?1,?2,?3,?4,?5,'other',1,'verified','2026-12-01T10:00:00Z',?2,'2026-12-01T10:00:00Z',NULL,'active','2026-12-01T10:00:00Z','2026-12-01T10:00:00Z',1)",
        params![ACCOUNT_A, OWNER, DEVICE, PATIENT_A, CONTACT_A],
    )
    .unwrap();
    let doc_id = "019a1234-0000-7000-8000-000000000501";
    let art_id = "019a1234-0000-7000-8000-000000000502";
    let doc_state = json!({
        "id": doc_id,
        "accountId": ACCOUNT_A,
        "patientId": PATIENT_A,
        "documentType": "prescription",
        "status": "issued",
        "appointmentId": null,
        "encounterId": null,
        "professionalId": PROF_A,
        "draftAuthorUserId": OWNER,
        "issuedByUserId": OWNER,
        "documentNumber": "RX-001",
        "issuedAt": "2026-12-20T12:00:00Z",
        "issuedDate": "2026-12-20",
        "issuedTimeZone": "America/Caracas",
        "generalInstructions": null,
        "clinicalReason": null,
        "headerSnapshot": null,
        "professionalSnapshot": null,
        "patientSnapshot": null,
        "templateVersion": "1",
        "supersedesDocumentId": null,
        "supersededByDocumentId": null,
        "voidedAt": null,
        "voidReason": null,
        "prescriptionItems": [],
        "diagnosticOrderItems": [],
        "artifacts": [{
            "id": art_id,
            "copyKind": "patient",
            "templateVersion": "1",
            "status": "ready",
            "contentType": "application/pdf",
            "byteSize": 1024,
            "lastErrorCode": null
        }],
        "createdAt": "2026-12-20T12:00:00Z",
        "updatedAt": "2026-12-20T12:00:00Z",
        "version": 1
    });
    conn.execute(
        "INSERT INTO clinical_document_accepted (account_id,user_id,device_id,document_id,patient_id,appointment_id,document_type,status,state,version)
         VALUES (?1,?2,?3,?4,?5,NULL,'prescription','issued',?6,1)",
        params![ACCOUNT_A, OWNER, DEVICE, doc_id, PATIENT_A, doc_state.to_string()],
    )
    .unwrap();

    // Closed encounter + diagnosis + offline addendum.
    let enc_id = {
        let mut records = ClinicalRecords {
            connection: &mut conn,
            access: &owner_a,
        };
        let MutationOutcome::Saved {
            operation_id: create_op,
        } = records
            .create_encounter(
                NewEncounter {
                    patient_id: PATIENT_A.into(),
                    appointment_id: None,
                    attending_professional_id: PROF_A.into(),
                    assistant_user_id: None,
                    occurred_at: Some("2026-12-20T12:00:00Z".into()),
                    ended_at: None,
                    captured_at_local: Some("2026-12-20T12:00:00Z".into()),
                    reason: Some("Chequeo".into()),
                    reason_source_type: SourceType::Patient,
                    history_present_illness: None,
                    findings: None,
                    assessment: None,
                    indications: None,
                    encounter_kind: None,
                    informant_contact_id: None,
                    ice_ideas: None,
                    ice_concerns: None,
                    ice_expectations: None,
                    why_now_note: None,
                    socrates_summary: None,
                    is_adolescent_confidential: false,
                },
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap()
        else {
            panic!("expected saved");
        };
        let eid = records.list(Section::Encounters, PATIENT_A).unwrap()[0]
            .visible()
            .unwrap()["encounterId"]
            .as_str()
            .unwrap()
            .to_owned();
        records
            .add_encounter_diagnosis(
                NewEncounterDiagnosis {
                    patient_id: PATIENT_A.into(),
                    encounter_id: eid.clone(),
                    condition_id: None,
                    icd10_code: Some("I10".into()),
                    icd10_display: Some("Hipertensión esencial (primaria)".into()),
                    label: "HTA".into(),
                    diagnosis_role: DiagnosisRole::Primary,
                },
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap();
        let MutationOutcome::Saved {
            operation_id: close_op,
        } = records
            .close_encounter(
                &eid,
                EditBase::LocalOperation(OperationId::try_from(create_op).unwrap()),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap()
        else {
            panic!("expected close");
        };
        records
            .add_encounter_addendum(
                NewEncounterAddendum {
                    patient_id: PATIENT_A.into(),
                    encounter_id: eid.clone(),
                    body: "Adenda offline portable".into(),
                    captured_at_local: None,
                },
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap();
        let _ = close_op;
        eid
    };

    // Assistant denied.
    assert_eq!(
        require_owner_export(&assistant_a).unwrap_err().code,
        "PERMISSION_DENIED"
    );
    assert_eq!(
        build_local_patients_csv(&conn, &assistant_a, &SystemClock)
            .unwrap_err()
            .code,
        "PERMISSION_DENIED"
    );
    assert_eq!(
        build_local_patient_clinical_json(&mut conn, &assistant_a, PATIENT_A, false, &SystemClock)
            .unwrap_err()
            .code,
        "PERMISSION_DENIED"
    );

    // Owner CSV export contains only Account A and sanitizes formula cells.
    let csv_out = build_local_patients_csv(&conn, &owner_a, &SystemClock).unwrap();
    assert_eq!(csv_out.origin, ExportOrigin::LocalOffline);
    assert_eq!(csv_out.row_count, 1);
    assert!(csv_out.content.starts_with(&PATIENTS_CSV_HEADERS.join(",")));
    assert!(csv_out.content.contains("'=HYPERLINK(\"\"bad\"\")"));
    assert!(csv_out.content.contains("'+58"));
    assert!(csv_out.content.contains("national_id:VE:V-12345678"));
    assert!(!csv_out.content.contains("Paciente Otra Cuenta"));

    // Owner JSON export contains all 42 contract fields and matches OpenAPI schema keys.
    let json_out =
        build_local_patient_clinical_json(&mut conn, &owner_a, PATIENT_A, false, &SystemClock)
            .unwrap();
    assert_eq!(json_out.origin, ExportOrigin::LocalOffline);
    assert_eq!(json_out.counts.encounters, 1);
    assert_eq!(json_out.counts.diagnoses, 1);
    assert_eq!(json_out.counts.addenda, 1);
    assert_eq!(json_out.counts.documents, 1);

    let parsed: Value = serde_json::from_str(&json_out.content).unwrap();
    let openapi: Value = serde_json::from_str(include_str!(
        "../../../../docs/contracts/api-v1/openapi.json"
    ))
    .unwrap();
    let expected_keys =
        openapi["components"]["schemas"]["PatientClinicalExportResponse"]["properties"]
            .as_object()
            .unwrap();
    let actual_obj = parsed.as_object().unwrap();
    assert_eq!(actual_obj.len(), expected_keys.len());
    for key in expected_keys.keys() {
        assert!(actual_obj.contains_key(key), "missing export key {key}");
    }
    assert_eq!(parsed["exportVersion"], 1);
    assert_eq!(parsed["patient"]["accountId"], ACCOUNT_A);
    assert_eq!(parsed["identifiers"][0]["id"], ID_A);
    assert_eq!(parsed["contacts"][0]["id"], CONTACT_A);
    assert_eq!(parsed["encounters"][0]["encounterId"], enc_id);
    assert_eq!(parsed["encounters"][0]["clinicalLockStatus"], "closed");
    assert_eq!(
        parsed["encounterAddenda"][0]["body"],
        "Adenda offline portable"
    );
    assert!(
        parsed["clinicalDocuments"][0]["artifactDownloadPaths"]["patient"]
            .as_str()
            .unwrap()
            .contains("/artifacts/patient/download")
    );
    // Validate full root PatientClinicalExportResponse against OpenAPI schema.
    check_schema(
        &openapi,
        &openapi["components"]["schemas"]["PatientClinicalExportResponse"],
        &parsed,
        "PatientClinicalExportResponse",
    )
    .unwrap();

    // Cannot export Account B patient under Account A scope.
    assert_eq!(
        build_local_patient_clinical_json(&mut conn, &owner_a, PATIENT_B, false, &SystemClock)
            .unwrap_err()
            .code,
        "NOT_FOUND"
    );
}

#[test]
fn online_exports_use_contract_routes_and_only_fallback_on_network_errors() {
    assert!(is_offline_fallback(&APIFailure::local(
        APICode::TemporaryFailure
    )));
    assert!(is_offline_fallback(&APIFailure::local(
        APICode::ServiceUnavailable
    )));
    assert!(!is_offline_fallback(&APIFailure::local(
        APICode::PermissionDenied
    )));
    assert!(!is_offline_fallback(&APIFailure::local(
        APICode::AuthenticationRequired
    )));
    assert!(!is_offline_fallback(&APIFailure::local(APICode::NotFound)));

    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let addr = listener.local_addr().unwrap();
    let server = thread::spawn(move || {
        for expected in 0..2 {
            let (mut stream, _) = listener.accept().unwrap();
            let mut buf = [0u8; 4096];
            let n = stream.read(&mut buf).unwrap();
            let req = String::from_utf8_lossy(&buf[..n]);
            let (status, ctype, body) = if expected == 0 {
                assert!(req.contains(&format!(
                    "GET /v1/accounts/{ACCOUNT_A}/exports/patients.csv"
                )));
                (
                    "200 OK",
                    "text/csv; charset=utf-8",
                    format!(
                        "{}\r\np1,,Demo,,,,,,,,,,\r\n",
                        PATIENTS_CSV_HEADERS.join(",")
                    ),
                )
            } else {
                assert!(req.contains(&format!(
                    "GET /v1/accounts/{ACCOUNT_A}/exports/patients/{PATIENT_A}?includeEnteredInError=true"
                )));
                ("403 Forbidden", "application/json", json!({"code":"PERMISSION_DENIED","correlationId":"019a1234-0000-7000-8000-000000000100","message":"denied"}).to_string())
            };
            let resp = format!(
                "HTTP/1.1 {status}\r\nContent-Type: {ctype}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                body.len()
            );
            stream.write_all(resp.as_bytes()).unwrap();
        }
    });

    let cfg = APIConfig::parse(&format!("http://{addr}/")).unwrap();
    let http = APITransport::new(cfg).unwrap();
    let token = Secret::new("tok".into()).unwrap();
    let sc = scope(ACCOUNT_A, OWNER);
    let remote = OnlineExports {
        http: &http,
        token: &token,
        scope: &sc,
    };

    tauri::async_runtime::block_on(async {
        let csv = remote
            .export_patients_csv("2026-12-29T00:00:00Z".into())
            .await
            .unwrap();
        assert_eq!(csv.origin, ExportOrigin::Remote);
        assert_eq!(csv.row_count, 1);

        let err = remote
            .export_patient_clinical_json(PATIENT_A, true, "2026-12-29T00:00:00Z".into())
            .await
            .unwrap_err();
        assert_eq!(err.code, APICode::PermissionDenied);
        assert!(!is_offline_fallback(&err));
    });
    server.join().unwrap();

    // IPC registration check.
    let lib = include_str!("../../lib.rs");
    let build = include_str!("../../../build.rs");
    let caps: Value =
        serde_json::from_str(include_str!("../../../capabilities/default.json")).unwrap();
    for cmd in ["exports_patients_csv", "exports_patient_clinical_json"] {
        assert!(lib.contains(cmd), "{cmd}");
        assert!(build.contains(&format!("\"{cmd}\"")), "{cmd}");
        assert!(
            caps["permissions"]
                .as_array()
                .unwrap()
                .contains(&json!(format!("allow-{}", cmd.replace('_', "-")))),
            "{cmd}"
        );
    }
}

#[test]
fn local_export_respects_include_entered_in_error_and_owner_without_section_perms() {
    let db = TempDb::default();
    let mut conn = db.open();
    let mut owner_no_perms = access(ACCOUNT_A, AccessRole::Owner, OWNER);
    owner_no_perms.clinical_permissions = None;
    let tx = conn.transaction().unwrap();
    SqliteAccessStore.save_access(&tx, &owner_no_perms).unwrap();
    tx.commit().unwrap();
    seed_account_data(&conn, ACCOUNT_A, PATIENT_A, "Ana Export");

    let cond_err = json!({
        "conditionId": "019a1234-0000-7000-8000-000000000701",
        "patientId": PATIENT_A,
        "label": "Condición anulada",
        "clinicalStatus": "active",
        "verificationStatus": "entered-in-error",
        "sourceType": "professional",
        "version": 1
    });
    let allergy_err = json!({
        "allergyId": "019a1234-0000-7000-8000-000000000702",
        "patientId": PATIENT_A,
        "substance": "Alergia anulada",
        "criticality": "low",
        "verificationStatus": "entered-in-error",
        "sourceType": "patient",
        "version": 1
    });
    conn.execute(
        "INSERT INTO clinical_condition_view (account_id,user_id,device_id,entity_id,patient_id,state,version)
         VALUES (?1,?2,?3,'019a1234-0000-7000-8000-000000000701',?4,?5,1)",
        params![ACCOUNT_A, OWNER, DEVICE, PATIENT_A, cond_err.to_string()],
    )
    .unwrap();
    conn.execute(
        "INSERT INTO clinical_allergy_view (account_id,user_id,device_id,entity_id,patient_id,state,version)
         VALUES (?1,?2,?3,'019a1234-0000-7000-8000-000000000702',?4,?5,1)",
        params![ACCOUNT_A, OWNER, DEVICE, PATIENT_A, allergy_err.to_string()],
    )
    .unwrap();

    let excl = build_local_patient_clinical_json(
        &mut conn,
        &owner_no_perms,
        PATIENT_A,
        false,
        &SystemClock,
    )
    .unwrap();
    let excl_val: Value = serde_json::from_str(&excl.content).unwrap();
    assert_eq!(excl_val["conditions"].as_array().unwrap().len(), 0);
    assert_eq!(excl_val["allergies"].as_array().unwrap().len(), 0);

    let incl = build_local_patient_clinical_json(
        &mut conn,
        &owner_no_perms,
        PATIENT_A,
        true,
        &SystemClock,
    )
    .unwrap();
    let incl_val: Value = serde_json::from_str(&incl.content).unwrap();
    assert_eq!(incl_val["conditions"].as_array().unwrap().len(), 1);
    assert_eq!(incl_val["allergies"].as_array().unwrap().len(), 1);
}

#[test]
fn online_exports_reject_wrong_content_type_and_invalid_json() {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let addr = listener.local_addr().unwrap();
    let server = thread::spawn(move || {
        for expected in 0..2 {
            let (mut stream, _) = listener.accept().unwrap();
            let mut buf = [0u8; 4096];
            let _ = stream.read(&mut buf).unwrap();
            let (ctype, body) = if expected == 0 {
                ("text/html; charset=utf-8", "<html>portal</html>")
            } else {
                ("application/json", "not-valid-json")
            };
            let resp = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: {ctype}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                body.len()
            );
            stream.write_all(resp.as_bytes()).unwrap();
        }
    });

    let cfg = APIConfig::parse(&format!("http://{addr}/")).unwrap();
    let http = APITransport::new(cfg).unwrap();
    let token = Secret::new("tok".into()).unwrap();
    let sc = scope(ACCOUNT_A, OWNER);
    let remote = OnlineExports {
        http: &http,
        token: &token,
        scope: &sc,
    };
    tauri::async_runtime::block_on(async {
        let csv_err = remote
            .export_patients_csv("2026-12-29T00:00:00Z".into())
            .await
            .unwrap_err();
        assert_eq!(csv_err.code, APICode::InvalidResponse);
        assert!(!is_offline_fallback(&csv_err));

        let json_err = remote
            .export_patient_clinical_json(PATIENT_A, false, "2026-12-29T00:00:00Z".into())
            .await
            .unwrap_err();
        assert_eq!(json_err.code, APICode::InvalidResponse);
        assert!(!is_offline_fallback(&json_err));
    });
    server.join().unwrap();
}

#[test]
fn export_patient_documents_ignores_stale_rejected_and_accepted_local_drafts() {
    let db = TempDb::default();
    let mut conn = db.open();
    let owner_a = access(ACCOUNT_A, AccessRole::Owner, OWNER);
    let tx = conn.transaction().unwrap();
    SqliteAccessStore.save_access(&tx, &owner_a).unwrap();
    tx.commit().unwrap();
    seed_account_data(&conn, ACCOUNT_A, PATIENT_A, "Doc Export");

    let doc_issued = "019a1234-0000-7000-8000-000000000601";
    let doc_voided = "019a1234-0000-7000-8000-000000000602";
    let doc_prior_epoch = "019a1234-0000-7000-8000-000000000604";
    let doc_orphaned = "019a1234-0000-7000-8000-000000000605";
    let art_id = "019a1234-0000-7000-8000-000000000603";
    let op_conflict = "019a1234-0000-7000-8000-000000000611";
    let op_rejected = "019a1234-0000-7000-8000-000000000612";
    let op_prior_epoch_rejected = "019a1234-0000-7000-8000-000000000613";
    let op_orphaned = "019a1234-0000-7000-8000-000000000614";

    let make_doc = |id: &str,
                    status: &str,
                    version: i64,
                    doc_num: Option<&str>,
                    artifacts: Value| {
        json!({
            "id": id,
            "accountId": ACCOUNT_A,
            "patientId": PATIENT_A,
            "documentType": "prescription",
            "status": status,
            "appointmentId": null,
            "encounterId": null,
            "professionalId": PROF_A,
            "draftAuthorUserId": OWNER,
            "issuedByUserId": if status == "draft" { Value::Null } else { json!(OWNER) },
            "documentNumber": doc_num,
            "issuedAt": if status == "draft" { Value::Null } else { json!("2026-12-20T12:00:00Z") },
            "issuedDate": if status == "draft" { Value::Null } else { json!("2026-12-20") },
            "issuedTimeZone": if status == "draft" { Value::Null } else { json!("America/Caracas") },
            "generalInstructions": null,
            "clinicalReason": null,
            "headerSnapshot": null,
            "professionalSnapshot": null,
            "patientSnapshot": null,
            "templateVersion": "1",
            "supersedesDocumentId": null,
            "supersededByDocumentId": null,
            "voidedAt": if status == "voided" { json!("2026-12-21T12:00:00Z") } else { Value::Null },
            "voidReason": if status == "voided" { json!("Error") } else { Value::Null },
            "prescriptionItems": [],
            "diagnosticOrderItems": [],
            "artifacts": artifacts,
            "createdAt": "2026-12-20T12:00:00Z",
            "updatedAt": "2026-12-21T12:00:00Z",
            "version": version
        })
    };

    let issued_state = make_doc(
        doc_issued,
        "issued",
        2,
        Some("RX-002"),
        json!([{
            "id": art_id,
            "copyKind": "patient",
            "templateVersion": "1",
            "status": "ready",
            "contentType": "application/pdf",
            "byteSize": 2048,
            "lastErrorCode": null
        }]),
    );
    let voided_state = make_doc(doc_voided, "voided", 3, Some("RX-003"), json!([]));
    let prior_epoch_state = make_doc(doc_prior_epoch, "issued", 2, Some("RX-004"), json!([]));
    let orphaned_state = make_doc(doc_orphaned, "issued", 2, Some("RX-005"), json!([]));
    let stale_issued_draft = make_doc(doc_issued, "draft", 1, None, json!([]));
    let stale_voided_draft = make_doc(doc_voided, "draft", 1, None, json!([]));
    let stale_prior_epoch_draft = make_doc(doc_prior_epoch, "draft", 1, None, json!([]));
    let stale_orphaned_draft = make_doc(doc_orphaned, "draft", 1, None, json!([]));

    for (id, status, ver, st) in [
        (doc_issued, "issued", 2_i64, issued_state),
        (doc_voided, "voided", 3_i64, voided_state),
        (doc_prior_epoch, "issued", 2_i64, prior_epoch_state),
        (doc_orphaned, "issued", 2_i64, orphaned_state),
    ] {
        conn.execute(
            "INSERT INTO clinical_document_accepted (account_id,user_id,device_id,document_id,patient_id,appointment_id,document_type,status,state,version)
             VALUES (?1,?2,?3,?4,?5,NULL,'prescription',?6,?7,?8)",
            params![ACCOUNT_A, OWNER, DEVICE, id, PATIENT_A, status, st.to_string(), ver],
        )
        .unwrap();
    }
    for (op_id, epoch, outbox_status, doc_id, draft) in [
        (
            op_conflict,
            1_i64,
            "conflict",
            doc_issued,
            stale_issued_draft,
        ),
        (
            op_rejected,
            1_i64,
            "rejected",
            doc_voided,
            stale_voided_draft,
        ),
        (
            op_prior_epoch_rejected,
            0_i64,
            "rejected",
            doc_prior_epoch,
            stale_prior_epoch_draft,
        ),
    ] {
        conn.execute(
            "INSERT INTO sync_outbox (operation_id,account_id,user_id,device_id,permission_epoch,contract_version,action,entity_type,entity_key,expected_version,payload,depends_on,status,attempts,created_at)
             VALUES (?1,?2,?3,?4,?5,1,'UpdatePrescriptionDraft','clinical_document',?6,1,'{}','[]',?7,1,1)",
            params![op_id, ACCOUNT_A, OWNER, DEVICE, epoch, json!(doc_id).to_string(), outbox_status],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO clinical_document_local (account_id,user_id,device_id,operation_id,document_id,patient_id,appointment_id,document_type,action,expected_version,payload,draft_state,created_at)
             VALUES (?1,?2,?3,?4,?5,?6,NULL,'prescription','UpdatePrescriptionDraft',1,'{}',?7,1)",
            params![ACCOUNT_A, OWNER, DEVICE, op_id, doc_id, PATIENT_A, draft.to_string()],
        )
        .unwrap();
    }
    // Orphaned clinical_document_local row (no sync_outbox record) must not overwrite accepted state.
    conn.execute(
        "INSERT INTO clinical_document_local (account_id,user_id,device_id,operation_id,document_id,patient_id,appointment_id,document_type,action,expected_version,payload,draft_state,created_at)
         VALUES (?1,?2,?3,?4,?5,?6,NULL,'prescription','UpdatePrescriptionDraft',1,'{}',?7,1)",
        params![ACCOUNT_A, OWNER, DEVICE, op_orphaned, doc_orphaned, PATIENT_A, stale_orphaned_draft.to_string()],
    )
    .unwrap();

    let excl =
        build_local_patient_clinical_json(&mut conn, &owner_a, PATIENT_A, false, &SystemClock)
            .unwrap();
    let excl_val: Value = serde_json::from_str(&excl.content).unwrap();
    let docs = excl_val["clinicalDocuments"].as_array().unwrap();
    assert_eq!(docs.len(), 3);
    let doc_by_id = |id: &str| {
        docs.iter()
            .find(|d| d["document"]["id"] == id)
            .unwrap_or_else(|| panic!("missing doc {id}"))
    };
    assert_eq!(doc_by_id(doc_issued)["document"]["status"], "issued");
    assert_eq!(
        doc_by_id(doc_issued)["document"]["documentNumber"],
        "RX-002"
    );
    assert_eq!(doc_by_id(doc_prior_epoch)["document"]["status"], "issued");
    assert_eq!(
        doc_by_id(doc_prior_epoch)["document"]["documentNumber"],
        "RX-004"
    );
    assert_eq!(doc_by_id(doc_orphaned)["document"]["status"], "issued");
    assert_eq!(
        doc_by_id(doc_orphaned)["document"]["documentNumber"],
        "RX-005"
    );
    assert!(
        doc_by_id(doc_issued)["artifactDownloadPaths"]["patient"]
            .as_str()
            .unwrap()
            .contains("/artifacts/patient/download")
    );

    let incl =
        build_local_patient_clinical_json(&mut conn, &owner_a, PATIENT_A, true, &SystemClock)
            .unwrap();
    let incl_val: Value = serde_json::from_str(&incl.content).unwrap();
    let incl_docs = incl_val["clinicalDocuments"].as_array().unwrap();
    assert_eq!(incl_docs.len(), 4);
    assert!(
        incl_docs
            .iter()
            .any(|d| d["document"]["id"] == doc_voided && d["document"]["status"] == "voided")
    );
}

#[test]
fn local_export_normalizes_orphaned_attachments_provisional_templates_and_server_exported_at() {
    let db = TempDb::default();
    let mut conn = db.open();
    let owner_a = access(ACCOUNT_A, AccessRole::Owner, OWNER);
    let tx = conn.transaction().unwrap();
    SqliteAccessStore.save_access(&tx, &owner_a).unwrap();
    tx.commit().unwrap();
    seed_account_data(&conn, ACCOUNT_A, PATIENT_A, "Parity Export");

    let report_id = "019a1234-0000-7000-8000-000000000711";
    let att_id = "019a1234-0000-7000-8000-000000000712";
    let tpl_id = "019a1234-0000-7000-8000-000000000713";
    let rec_id = "019a1234-0000-7000-8000-000000000714";
    let op_tpl = "019a1234-0000-7000-8000-000000000715";
    let op_rec = "019a1234-0000-7000-8000-000000000716";

    conn.execute(
        "INSERT INTO clinical_diagnostic_report_view (account_id,user_id,device_id,entity_id,patient_id,state,version)
         VALUES (?1,?2,?3,?4,?5,?6,1)",
        params![
            ACCOUNT_A, OWNER, DEVICE, report_id, PATIENT_A,
            json!({
                "reportId": report_id,
                "patientId": PATIENT_A,
                "reportKind": "laboratory",
                "title": "Hemograma",
                "status": "final",
                "recordStatus": "entered-in-error",
                "correctionReason": "Cargado por error",
                "createdAt": "2026-12-20T10:00:00Z",
                "updatedAt": "2026-12-20T11:00:00Z",
                "version": 1
            }).to_string()
        ],
    ).unwrap();
    conn.execute(
        "INSERT INTO clinical_report_attachment_view (account_id,user_id,device_id,entity_id,patient_id,state,version)
         VALUES (?1,?2,?3,?4,?5,?6,1)",
        params![
            ACCOUNT_A, OWNER, DEVICE, att_id, PATIENT_A,
            json!({
                "attachmentId": att_id,
                "patientId": PATIENT_A,
                "reportId": report_id,
                "fileName": "lab.pdf",
                "contentType": "application/pdf",
                "byteSize": 512,
                "sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
                "recordStatus": "valid",
                "version": 1
            }).to_string()
        ],
    ).unwrap();

    for (op_id, action, etype, eid, draft) in [
        (
            op_tpl,
            "CreateSpecialtyTemplate",
            "specialty_template",
            tpl_id,
            json!({
                "templateId": tpl_id,
                "specialty": "general",
                "name": "Plantilla offline",
                "status": "active",
                "fields": [],
                "version": 1
            }),
        ),
        (
            op_rec,
            "CaptureSpecialtyRecord",
            "specialty_record",
            rec_id,
            json!({
                "recordId": rec_id,
                "patientId": PATIENT_A,
                "templateId": tpl_id,
                "templateVersion": 1,
                "values": {},
                "recordStatus": "valid",
                "version": 1
            }),
        ),
    ] {
        conn.execute(
            "INSERT INTO sync_outbox (operation_id,account_id,user_id,device_id,permission_epoch,contract_version,action,entity_type,entity_key,expected_version,payload,depends_on,status,attempts,created_at)
             VALUES (?1,?2,?3,?4,1,1,?5,?6,?7,0,'{}','[]','pending',0,1)",
            params![op_id, ACCOUNT_A, OWNER, DEVICE, action, etype, json!(eid).to_string()],
        ).unwrap();
        conn.execute(
            "INSERT INTO clinical_local (operation_id,account_id,user_id,device_id,entity_type,entity_id,patient_id,action,expected_version,depends_on,payload,draft,created_at)
             VALUES (?1,?2,?3,?4,?5,?6,?7,?8,0,'[]','{}',?9,1)",
            params![
                op_id, ACCOUNT_A, OWNER, DEVICE, etype, eid,
                if etype == "specialty_template" { None::<&str> } else { Some(PATIENT_A) },
                action,
                draft.to_string()
            ],
        ).unwrap();
    }

    let excl =
        build_local_patient_clinical_json(&mut conn, &owner_a, PATIENT_A, false, &SystemClock)
            .unwrap();
    let parsed: Value = serde_json::from_str(&excl.content).unwrap();
    assert!(parsed["reportAttachments"][0]["attachment"]["reportId"].is_null());
    assert!(parsed["reportAttachments"][0]["attachment"]["uploadedAt"].is_string());
    assert_eq!(parsed["specialtyTemplates"].as_array().unwrap().len(), 1);
    assert_eq!(parsed["specialtyTemplates"][0]["templateId"], tpl_id);
    assert!(parsed["specialtyTemplates"][0]["createdAt"].is_string());

    // Online JSON export preserves server exportedAt timestamp.
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let addr = listener.local_addr().unwrap();
    let server = thread::spawn(move || {
        let (mut stream, _) = listener.accept().unwrap();
        let mut buf = [0u8; 4096];
        let _ = stream.read(&mut buf).unwrap();
        let body = json!({
            "exportVersion": 1,
            "exportedAt": "2026-12-25T18:30:00Z",
            "accountId": ACCOUNT_A,
            "patientId": PATIENT_A,
            "patient": {},
            "encounters": [],
            "encounterDiagnoses": [],
            "encounterAddenda": [],
            "clinicalDocuments": [],
            "reportAttachments": []
        })
        .to_string();
        let resp = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
            body.len()
        );
        stream.write_all(resp.as_bytes()).unwrap();
    });
    let http = APITransport::new(APIConfig::parse(&format!("http://{addr}/")).unwrap()).unwrap();
    let token = Secret::new("tok".into()).unwrap();
    let sc = scope(ACCOUNT_A, OWNER);
    let remote = OnlineExports {
        http: &http,
        token: &token,
        scope: &sc,
    };
    tauri::async_runtime::block_on(async {
        let out = remote
            .export_patient_clinical_json(PATIENT_A, false, "2026-12-29T00:00:00Z".into())
            .await
            .unwrap();
        assert_eq!(out.exported_at, "2026-12-25T18:30:00Z");
    });
    server.join().unwrap();
}

#[test]
fn local_export_normalizes_open_encounters_optional_non_nullables_and_session_at() {
    let db = TempDb::default();
    let mut conn = db.open();
    let owner_a = access(ACCOUNT_A, AccessRole::Owner, OWNER);
    let tx = conn.transaction().unwrap();
    SqliteAccessStore.save_access(&tx, &owner_a).unwrap();
    tx.commit().unwrap();
    seed_account_data(&conn, ACCOUNT_A, PATIENT_A, "Open Enc Export");

    // Open encounter (closedAt serialized as null in SQLite).
    {
        let mut records = ClinicalRecords {
            connection: &mut conn,
            access: &owner_a,
        };
        records
            .create_encounter(
                NewEncounter {
                    patient_id: PATIENT_A.into(),
                    appointment_id: None,
                    attending_professional_id: PROF_A.into(),
                    assistant_user_id: None,
                    occurred_at: Some("2026-12-22T09:00:00Z".into()),
                    ended_at: None,
                    captured_at_local: None,
                    reason: Some("Control abierto".into()),
                    reason_source_type: SourceType::Patient,
                    history_present_illness: None,
                    findings: None,
                    assessment: None,
                    indications: None,
                    encounter_kind: None,
                    informant_contact_id: None,
                    ice_ideas: None,
                    ice_concerns: None,
                    ice_expectations: None,
                    why_now_note: None,
                    socrates_summary: None,
                    is_adolescent_confidential: false,
                },
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap();
    }

    let med_id = "019a1234-0000-7000-8000-000000000801";
    let rep_id = "019a1234-0000-7000-8000-000000000802";
    let imm_id = "019a1234-0000-7000-8000-000000000803";
    let note_id = "019a1234-0000-7000-8000-000000000804";

    conn.execute(
        "INSERT INTO clinical_declared_medication_view (account_id,user_id,device_id,entity_id,patient_id,state,version)
         VALUES (?1,?2,?3,?4,?5,?6,1)",
        params![
            ACCOUNT_A, OWNER, DEVICE, med_id, PATIENT_A,
            json!({
                "medicationId": med_id,
                "patientId": PATIENT_A,
                "encounterId": null,
                "medicationName": "Losartán 50 mg",
                "sourceType": "patient",
                "reviewStatus": "declared",
                "reviewedAt": null,
                "reviewedByUserId": null,
                "capturedAtLocal": null,
                "recordStatus": "valid",
                "correctionReason": null,
                "createdAt": "2026-12-22T09:05:00Z",
                "updatedAt": "2026-12-22T09:05:00Z",
                "version": 1
            }).to_string()
        ],
    ).unwrap();
    conn.execute(
        "INSERT INTO clinical_diagnostic_report_view (account_id,user_id,device_id,entity_id,patient_id,state,version)
         VALUES (?1,?2,?3,?4,?5,?6,1)",
        params![
            ACCOUNT_A, OWNER, DEVICE, rep_id, PATIENT_A,
            json!({
                "reportId": rep_id,
                "patientId": PATIENT_A,
                "encounterId": null,
                "attachmentId": null,
                "sourceName": "Laboratorio Central",
                "reportKind": "laboratory",
                "reportStatus": "final",
                "sourceType": null,
                "recordStatus": "valid",
                "correctionReason": null,
                "createdAt": "2026-12-22T09:10:00Z",
                "updatedAt": "2026-12-22T09:10:00Z",
                "version": 1
            }).to_string()
        ],
    ).unwrap();
    conn.execute(
        "INSERT INTO clinical_immunization_view (account_id,user_id,device_id,entity_id,patient_id,state,version)
         VALUES (?1,?2,?3,?4,?5,?6,1)",
        params![
            ACCOUNT_A, OWNER, DEVICE, imm_id, PATIENT_A,
            json!({
                "immunizationId": imm_id,
                "patientId": PATIENT_A,
                "vaccineName": "Influenza",
                "occurrenceDate": "2026-12-01",
                "encounterId": null,
                "recordKind": "reported",
                "sourceType": "patient",
                "productName": null,
                "doseDescription": null,
                "lotNumber": null,
                "route": null,
                "bodySite": null,
                "locationText": null,
                "administratorName": null,
                "fundingSource": null,
                "capturedAtLocal": null,
                "recordStatus": "valid",
                "correctionReason": null,
                "createdAt": "2026-12-22T09:15:00Z",
                "updatedAt": "2026-12-22T09:15:00Z",
                "version": 1
            }).to_string()
        ],
    ).unwrap();
    conn.execute(
        "INSERT INTO clinical_dental_session_note_view (account_id,user_id,device_id,entity_id,patient_id,state,version)
         VALUES (?1,?2,?3,?4,?5,?6,1)",
        params![
            ACCOUNT_A, OWNER, DEVICE, note_id, PATIENT_A,
            json!({
                "sessionId": note_id,
                "patientId": PATIENT_A,
                "encounterId": null,
                "carePlanId": null,
                "sessionAt": "2026-12-18T14:20:00Z",
                "branch": "general",
                "teethFdi": [],
                "recordStatus": "valid",
                "version": 1
            }).to_string()
        ],
    ).unwrap();

    let out =
        build_local_patient_clinical_json(&mut conn, &owner_a, PATIENT_A, false, &SystemClock)
            .unwrap();
    let parsed: Value = serde_json::from_str(&out.content).unwrap();
    let openapi: Value = serde_json::from_str(include_str!(
        "../../../../docs/contracts/api-v1/openapi.json"
    ))
    .unwrap();

    assert!(parsed["encounters"][0].get("closedAt").is_none());
    assert_eq!(parsed["encounters"][0]["encounterKind"], "general");
    assert_eq!(parsed["encounters"][0]["clinicalLockStatus"], "open");
    assert!(
        parsed["declaredMedications"][0]
            .get("capturedAtLocal")
            .is_none()
    );
    assert_eq!(parsed["diagnosticReports"][0]["sourceType"], "unknown");
    assert_eq!(parsed["immunizations"][0]["fundingSource"], "unknown");
    assert!(parsed["immunizations"][0].get("capturedAtLocal").is_none());
    assert_eq!(
        parsed["dentalSessionNotes"][0]["createdAt"],
        "2026-12-18T14:20:00Z"
    );

    check_schema(
        &openapi,
        &openapi["components"]["schemas"]["PatientClinicalExportResponse"],
        &parsed,
        "PatientClinicalExportResponse",
    )
    .unwrap();
}
