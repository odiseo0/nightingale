use crate::{
    components::{
        billing::{
            adapters::{
                online::{OnlineBilling, billing_error_from_api},
                projector::BillingProjector,
            },
            application::{
                create_charge_draft, get_access, require_charges, require_read,
                require_read_or_charges, require_read_or_review, require_review,
                update_charge_draft,
            },
            domain::{
                AnnulPaymentInput, ApprovalResultView, ApproveReportInput, BillingBalanceView,
                CreateChargeDraftInput, DirectPaymentInput, GrantIssuedView, IssueGrantInput,
                PaymentView, RegisterRateInput, RejectReportInput, UpdateChargeDraftInput,
                validate_decimal, validate_iso_date,
            },
            repository::SqliteBillingRepository,
        },
        identity::{
            domain::{
                AccessRole, AccessStatus, AccountAccess, BillingAccess, BillingPermissions,
                IdentityContext,
            },
            repository::{AccessStore, SqliteAccessStore},
        },
        services::adapters::projector::ServicesProjector,
        sync::remote::{ChangeKind, EntityType, RemoteProjector, SyncChange},
    },
    platform::{
        config::APIConfig,
        http::{APICode, APITransport},
        secrets::Secret,
        sqlite::open,
    },
    shared_kernel::{
        SystemClock, UuidV7Generator,
        id::{OperationContext, OperationId},
    },
};
use rusqlite::Connection;
use serde_json::json;
use std::{
    io::{Read, Write},
    net::TcpListener,
    thread,
    time::{Duration, Instant},
};

const ACCOUNT: &str = "019a1234-0000-7000-8000-000000000001";
const USER: &str = "019a1234-0000-7000-8000-000000000002";
const DEVICE: &str = "019a1234-0000-7000-8000-000000000003";
const PROF: &str = "019a1234-0000-7000-8000-000000000010";
const SERVICE: &str = "019a1234-0000-7000-8000-000000000011";
const PATIENT: &str = "019a1234-0000-7000-8000-000000000020";
const CHARGE: &str = "019a1234-0000-7000-8000-000000000030";
const PAYMENT: &str = "019a1234-0000-7000-8000-000000000040";
const REPORT: &str = "019a1234-0000-7000-8000-000000000050";
const GRANT: &str = "019a1234-0000-7000-8000-000000000060";
const OP_ID: &str = "019a1234-0000-7000-8000-000000000070";

fn scope() -> OperationContext {
    serde_json::from_value(json!({
        "accountId": ACCOUNT,
        "userId": USER,
        "deviceId": DEVICE,
        "permissionEpoch": 1
    }))
    .unwrap()
}

fn make_access(role: AccessRole, billing: Option<BillingPermissions>) -> AccountAccess {
    AccountAccess {
        context: scope(),
        role,
        status: AccessStatus::Active,
        allowed_actions: vec![
            "CreatePatientCharge".into(),
            "UpdatePatientCharge".into(),
            "SetServiceOfferPrice".into(),
            "RemoveServiceOfferPrice".into(),
        ],
        clinical_permissions: None,
        clinical_document_permissions: None,
        inventory_permissions: None,
        billing_permissions: billing,
        checked_at_millis: 1,
    }
}

fn temp_db_path(name: &str) -> std::path::PathBuf {
    std::env::temp_dir().join(format!(
        "nightingale-billing-{name}-{}.sqlite",
        uuid::Uuid::now_v7()
    ))
}

fn seed_identity(conn: &mut Connection, access: &AccountAccess) {
    let tx = conn.transaction().unwrap();
    SqliteAccessStore
        .save_context(
            &tx,
            &IdentityContext {
                issuer: "https://issuer.example".into(),
                subject: "sub-billing".into(),
                user_id: access.context.user_id.clone(),
                selected_account_id: Some(access.context.account_id.clone()),
            },
        )
        .unwrap();
    SqliteAccessStore.save_access(&tx, access).unwrap();
    tx.commit().unwrap();
}

struct LoopbackServer {
    config: APIConfig,
    handle: thread::JoinHandle<Vec<String>>,
}

impl LoopbackServer {
    fn serve(responses: Vec<(u16, &'static str, Vec<u8>)>) -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        listener.set_nonblocking(true).unwrap();
        let config =
            APIConfig::parse(&format!("http://{}/", listener.local_addr().unwrap())).unwrap();
        let handle = thread::spawn(move || {
            let mut requests = Vec::new();
            for (status, content_type, body) in responses {
                let deadline = Instant::now() + Duration::from_secs(5);
                let mut stream = loop {
                    match listener.accept() {
                        Ok((stream, _)) => break stream,
                        Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                            if Instant::now() > deadline {
                                return requests;
                            }
                            thread::sleep(Duration::from_millis(5));
                        }
                        Err(_) => return requests,
                    }
                };
                let _ = stream.set_nonblocking(false);
                let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));
                let _ = stream.set_write_timeout(Some(Duration::from_secs(2)));
                let mut buf = Vec::with_capacity(4096);
                let mut chunk = [0u8; 4096];
                let mut header_end: Option<usize> = None;
                let mut content_length: usize = 0;
                loop {
                    match stream.read(&mut chunk) {
                        Ok(0) => break,
                        Ok(n) => {
                            buf.extend_from_slice(&chunk[..n]);
                            if header_end.is_none()
                                && let Some(pos) = buf.windows(4).position(|w| w == b"\r\n\r\n")
                            {
                                let end = pos + 4;
                                header_end = Some(end);
                                let headers = String::from_utf8_lossy(&buf[..end]);
                                for line in headers.lines() {
                                    if let Some(rest) = line
                                        .strip_prefix("Content-Length:")
                                        .or_else(|| line.strip_prefix("content-length:"))
                                    {
                                        content_length = rest.trim().parse().unwrap_or(0);
                                    }
                                }
                            }
                            if let Some(end) = header_end
                                && buf.len() >= end + content_length
                            {
                                break;
                            }
                        }
                        Err(_) => break,
                    }
                }
                requests.push(String::from_utf8_lossy(&buf).into_owned());
                let head = format!(
                    "HTTP/1.1 {status} OK\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nX-Correlation-ID: {OP_ID}\r\nConnection: close\r\n\r\n",
                    body.len()
                );
                let _ = stream.write_all(head.as_bytes());
                let _ = stream.write_all(&body);
                let _ = stream.flush();
                let _ = stream.shutdown(std::net::Shutdown::Write);
            }
            requests
        });
        Self { config, handle }
    }

    fn finish(self) -> Vec<String> {
        self.handle.join().unwrap()
    }
}

#[test]
fn billing_permissions_three_field_matrix_and_persistence() {
    let path = temp_db_path("perms");
    let owner = make_access(AccessRole::Owner, None);
    let owner_view = get_access(&owner);
    assert!(owner_view.is_owner && owner_view.billing_read && owner_view.billing_charges && owner_view.billing_review);

    let read_only = make_access(
        AccessRole::Assistant,
        Some(BillingPermissions {
            billing_read: BillingAccess::Granted,
            billing_charges: BillingAccess::None,
            billing_review: BillingAccess::None,
        }),
    );
    assert!(require_read(&read_only).is_ok());
    assert!(require_charges(&read_only).is_err());
    assert!(require_review(&read_only).is_err());

    let charges_only = make_access(
        AccessRole::Assistant,
        Some(BillingPermissions {
            billing_read: BillingAccess::Granted,
            billing_charges: BillingAccess::Granted,
            billing_review: BillingAccess::None,
        }),
    );
    assert!(require_charges(&charges_only).is_ok());
    assert!(require_review(&charges_only).is_err());

    {
        let mut conn = open(&path).unwrap();
        let ver: i64 = conn
            .pragma_query_value(None, "user_version", |r| r.get(0))
            .unwrap();
        assert_eq!(ver, 41);
        seed_identity(&mut conn, &charges_only);
    }
    {
        let conn = open(&path).unwrap();
        let loaded = SqliteAccessStore.selected_access(&conn).unwrap().unwrap();
        assert_eq!(loaded.billing_read(), BillingAccess::Granted);
        assert_eq!(loaded.billing_charges(), BillingAccess::Granted);
        assert_eq!(loaded.billing_review(), BillingAccess::None);
    }
    let _ = std::fs::remove_file(&path);
}

#[test]
fn billing_offline_drafts_validate_persist_and_reject_issued_edits() {
    assert_eq!(validate_decimal("0", true, 10, 2).unwrap(), "0.00");
    assert_eq!(validate_decimal("40,5", false, 10, 2).unwrap(), "40.50");
    assert!(validate_decimal("-1.00", true, 10, 2).is_err());
    assert!(validate_decimal("1.234", true, 10, 2).is_err());
    assert!(validate_decimal("0.00", false, 10, 2).is_err());

    let path = temp_db_path("drafts");
    let access = make_access(
        AccessRole::Assistant,
        Some(BillingPermissions {
            billing_read: BillingAccess::Granted,
            billing_charges: BillingAccess::Granted,
            billing_review: BillingAccess::None,
        }),
    );
    let created_charge_id;
    {
        let mut conn = open(&path).unwrap();
        seed_identity(&mut conn, &access);
        let mut repo = SqliteBillingRepository {
            connection: &mut conn,
        };
        // Manual amount without reason is rejected.
        assert!(create_charge_draft(
            &mut repo,
            &access,
            CreateChargeDraftInput {
                patient_id: PATIENT.into(),
                appointment_id: None,
                encounter_id: None,
                service_id: None,
                description: Some("Consulta".into()),
                amount: Some("30.00".into()),
                currency: Some("USD".into()),
                adjust_reason: None,
            },
            &UuidV7Generator,
            &SystemClock,
        )
        .is_err());
        // Reject manual amount without reason AND reason without amount (AUD-H8).
        assert!(create_charge_draft(
            &mut repo,
            &access,
            CreateChargeDraftInput {
                patient_id: PATIENT.into(),
                appointment_id: None,
                encounter_id: None,
                service_id: Some(SERVICE.into()),
                description: None,
                amount: None,
                currency: None,
                adjust_reason: Some("Sin monto".into()),
            },
            &UuidV7Generator,
            &SystemClock,
        )
        .is_err());

        // Valid free manual charge draft (0.00) works offline.
        let saved = create_charge_draft(
            &mut repo,
            &access,
            CreateChargeDraftInput {
                patient_id: PATIENT.into(),
                appointment_id: None,
                encounter_id: None,
                service_id: None,
                description: Some("Control gratuito".into()),
                amount: Some("0.00".into()),
                currency: Some("USD".into()),
                adjust_reason: Some("Cortesía".into()),
            },
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap();
        created_charge_id = saved.charge_id.clone();
        assert_eq!(saved.sync_status, "pending");

        // Invalid update combinations rejected (AUD-H8).
        assert!(update_charge_draft(
            &mut repo,
            &access,
            UpdateChargeDraftInput {
                charge_id: created_charge_id.clone(),
                patient_id: None,
                expected_version: 1,
                description: None,
                amount: Some("10.00".into()),
                currency: Some("USD".into()),
                adjust_reason: None,
            },
            &UuidV7Generator,
            &SystemClock,
        )
        .is_err());
        assert!(update_charge_draft(
            &mut repo,
            &access,
            UpdateChargeDraftInput {
                charge_id: created_charge_id.clone(),
                patient_id: None,
                expected_version: 1,
                description: None,
                amount: None,
                currency: None,
                adjust_reason: Some("Solo motivo".into()),
            },
            &UuidV7Generator,
            &SystemClock,
        )
        .is_err());

        // Update draft succeeds locally and chains depends_on to the create op.
        let updated = update_charge_draft(
            &mut repo,
            &access,
            UpdateChargeDraftInput {
                charge_id: created_charge_id.clone(),
                patient_id: None,
                expected_version: 1,
                description: Some("Control gratuito ajustado".into()),
                amount: None,
                currency: None,
                adjust_reason: None,
            },
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap();
        assert_eq!(updated.charge_id, created_charge_id);

        // Editing a remote draft created on another device succeeds with patient_id.
        let remote_draft_id = "019a1234-0000-7000-8000-000000000099";
        let remote_edit = update_charge_draft(
            &mut repo,
            &access,
            UpdateChargeDraftInput {
                charge_id: remote_draft_id.into(),
                patient_id: Some(PATIENT.into()),
                expected_version: 1,
                description: Some("Editado desde otro equipo".into()),
                amount: None,
                currency: None,
                adjust_reason: None,
            },
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap();
        assert_eq!(remote_edit.charge_id, remote_draft_id);

        // Verify depends_on chaining in sync_outbox (AUD-H7).
        let depends_json: String = repo
            .connection
            .query_row(
                "SELECT depends_on FROM sync_outbox WHERE operation_id=?1",
                [&updated.operation_id],
                |r| r.get(0),
            )
            .unwrap();
        assert!(depends_json.contains(&saved.operation_id));
    }
    // Reopen survives restart, coalesces multiple edits to 1 draft per charge, and issuing prunes it.
    {
        let mut conn = open(&path).unwrap();
        let repo = SqliteBillingRepository {
            connection: &mut conn,
        };
        let drafts = repo.list_local_drafts(&access.context, Some(PATIENT)).unwrap();
        let for_created: Vec<_> = drafts
            .iter()
            .filter(|d| d.charge_id == created_charge_id)
            .collect();
        assert_eq!(for_created.len(), 1);
        assert_eq!(for_created[0].description.as_deref(), Some("Control gratuito ajustado"));
        assert_eq!(for_created[0].amount.as_deref(), Some("0.00"));

        let issued_change = SyncChange {
            entity_type: EntityType::BillingCharge,
            entity_key: json!(created_charge_id),
            entity_version: 2,
            change_kind: ChangeKind::Upsert,
            state: json!({
                "chargeId": created_charge_id,
                "patientId": PATIENT,
                "appointmentId": null,
                "encounterId": null,
                "serviceId": null,
                "description": "Control gratuito ajustado",
                "amount": "0.00",
                "currency": "USD",
                "priceSource": "manual",
                "status": "issued",
                "balance": {"paid": "0.00", "outstanding": "0.00", "state": "paid"},
                "issuedAt": "2026-12-23T12:00:00Z",
                "cancelledAt": null,
                "createdAt": "2026-12-23T11:55:00Z",
                "version": 2
            }),
        }
        .translate(&access.context)
        .unwrap();
        let payment_annulled = SyncChange {
            entity_type: EntityType::BillingPayment,
            entity_key: json!(PAYMENT),
            entity_version: 2,
            change_kind: ChangeKind::Upsert,
            state: json!({
                "paymentId": PAYMENT,
                "chargeId": created_charge_id,
                "patientId": PATIENT,
                "origin": "staff_entry",
                "amount": "15.00",
                "currency": "USD",
                "status": "annulled",
                "paidOn": "2026-12-23",
                "registeredBy": USER,
                "updatedAt": "2026-12-23T12:30:00Z",
                "version": 2
            }),
        }
        .translate(&access.context)
        .unwrap();
        let tx = conn.transaction().unwrap();
        BillingProjector.project(&tx, &access.context, &issued_change).unwrap();
        BillingProjector.project(&tx, &access.context, &payment_annulled).unwrap();
        tx.commit().unwrap();

        let mut repo = SqliteBillingRepository {
            connection: &mut conn,
        };
        let remaining = repo.list_local_drafts(&access.context, Some(PATIENT)).unwrap();
        // M1: RemoteProjector never deletes unreviewed non-accepted local drafts.
        assert!(remaining.iter().any(|d| d.charge_id == created_charge_id));
        assert_eq!(remaining.len(), 2);
        assert_eq!(repo.list_accepted_charges(&access.context, Some(PATIENT)).unwrap().len(), 1);
        let payments = repo.list_local_payments(&access.context, Some(&created_charge_id)).unwrap();
        assert_eq!(payments.len(), 1);
        assert_eq!(payments[0].status, "annulled");
        assert_eq!(payments[0].version, 2);

        // Editing an already-issued charge is rejected locally with CHARGE_NOT_DRAFT.
        let err = update_charge_draft(
            &mut repo,
            &access,
            UpdateChargeDraftInput {
                charge_id: created_charge_id.clone(),
                patient_id: None,
                expected_version: 2,
                description: Some("Intento inválido".into()),
                amount: None,
                currency: None,
                adjust_reason: None,
            },
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap_err();
        assert_eq!(err.code, "CHARGE_NOT_DRAFT");

        let tx = conn.transaction().unwrap();
        BillingProjector.reset(&tx, &access.context).unwrap();
        tx.commit().unwrap();
        let repo = SqliteBillingRepository {
            connection: &mut conn,
        };
        assert!(repo.list_accepted_charges(&access.context, None).unwrap().is_empty());
        assert!(repo.list_local_payments(&access.context, None).unwrap().is_empty());
    }
    let _ = std::fs::remove_file(&path);
}

#[test]
fn services_projector_handles_service_offer_price_upsert_and_remove() {
    let path = temp_db_path("offer-price");
    let mut conn = open(&path).unwrap();
    let s = scope();
    let upsert = SyncChange {
        entity_type: EntityType::ServiceOfferPrice,
        entity_key: json!({"professionalId": PROF, "serviceId": SERVICE}),
        entity_version: 1,
        change_kind: ChangeKind::Upsert,
        state: json!({
            "accountId": ACCOUNT,
            "professionalId": PROF,
            "serviceId": SERVICE,
            "amount": "22.50",
            "currency": "USD",
            "createdAt": "2026-12-23T12:00:00Z",
            "updatedAt": "2026-12-23T12:00:00Z",
            "version": 1
        }),
    }
    .translate(&s)
    .unwrap();
    let remove = SyncChange {
        entity_type: EntityType::ServiceOfferPrice,
        entity_key: json!({"professionalId": PROF, "serviceId": SERVICE}),
        entity_version: 1,
        change_kind: ChangeKind::Remove,
        state: serde_json::Value::Null,
    }
    .translate(&s)
    .unwrap();
    {
        let tx = conn.transaction().unwrap();
        ServicesProjector.project(&tx, &s, &upsert).unwrap();
        tx.commit().unwrap();
    }
    let count: i64 = conn
        .query_row("SELECT count(*) FROM service_offer_price_view", [], |r| r.get(0))
        .unwrap();
    assert_eq!(count, 1);
    {
        let tx = conn.transaction().unwrap();
        ServicesProjector.project(&tx, &s, &remove).unwrap();
        tx.commit().unwrap();
    }
    let count_after: i64 = conn
        .query_row("SELECT count(*) FROM service_offer_price_view", [], |r| r.get(0))
        .unwrap();
    assert_eq!(count_after, 0);
    let _ = std::fs::remove_file(&path);
}

#[test]
fn online_billing_http_routes_and_error_codes() {
    let pdf_bytes = b"%PDF-1.4\nfixture-receipt".to_vec();
    let server = LoopbackServer::serve(vec![
        (
            404,
            "application/json",
            serde_json::to_vec(&json!({"code": "PRICE_NOT_DEFINED", "correlationId": OP_ID})).unwrap(),
        ),
        (
            201,
            "application/json",
            serde_json::to_vec(&json!({
                "paymentId": PAYMENT,
                "chargeId": CHARGE,
                "patientId": PATIENT,
                "origin": "staff_entry",
                "amount": "20.00",
                "currency": "USD",
                "sourceAmount": null,
                "exchangeRate": null,
                "exchangeRateDate": null,
                "exchangeRateSource": null,
                "paidOn": "2026-12-23",
                "method": "efectivo",
                "referenceLast4": "0071",
                "evidenceNote": "Recibo firmado",
                "status": "active",
                "registeredBy": USER,
                "createdAt": "2026-12-23T12:00:00Z",
                "updatedAt": "2026-12-23T12:00:00Z",
                "version": 1,
                "balance": {"paid": "20.00", "outstanding": "30.00", "state": "partially_paid"}
            }))
            .unwrap(),
        ),
        (
            422,
            "application/json",
            serde_json::to_vec(&json!({"code": "PAYMENT_EXCEEDS_BALANCE", "correlationId": OP_ID})).unwrap(),
        ),
        (
            409,
            "application/json",
            serde_json::to_vec(&json!({"code": "PAYMENT_ALREADY_ANNULLED", "correlationId": OP_ID})).unwrap(),
        ),
        (200, "application/pdf", pdf_bytes.clone()),
        (
            409,
            "application/json",
            serde_json::to_vec(&json!({"code": "RATE_DATE_EXISTS", "correlationId": OP_ID})).unwrap(),
        ),
        (
            200,
            "application/json",
            serde_json::to_vec(&json!({
                "charged": [{"currency": "USD", "amount": "100.00"}],
                "collected": [{"currency": "USD", "amount": "60.00"}, {"currency": "VES", "amount": "12000.00"}],
                "outstanding": [{"currency": "USD", "amount": "40.00"}],
                "annulments": [],
                "pendingReview": 2,
                "partiallyPaid": 1,
                "paidCharges": 3,
                "basisChargedBy": "issueDate",
                "basisCollectedBy": "approvalDate",
                "from": "2026-12-01T00:00:00Z",
                "until": "2026-12-31T00:00:00Z"
            }))
            .unwrap(),
        ),
        (
            201,
            "application/json",
            serde_json::to_vec(&json!({
                "grantId": GRANT,
                "secret": "one-time-secret",
                "actions": ["read_charge"],
                "expiresAt": "2027-01-22T00:00:00Z",
                "duplicate": false
            }))
            .unwrap(),
        ),
        (
            200,
            "application/json",
            serde_json::to_vec(&json!({
                "reportId": REPORT,
                "decision": "approved",
                "paymentId": PAYMENT,
                "chargeId": CHARGE,
                "patientId": PATIENT,
                "amount": "20.00",
                "currency": "USD",
                "paidOn": "2026-12-23",
                "registeredBy": USER,
                "updatedAt": "2026-12-23T12:15:00Z",
                "version": 1,
                "balance": {"paid": "40.00", "outstanding": "10.00", "state": "partially_paid"},
                "duplicate": false
            }))
            .unwrap(),
        ),
        (
            200,
            "application/json",
            serde_json::to_vec(&json!({
                "reportId": REPORT,
                "chargeId": CHARGE,
                "patientId": PATIENT,
                "status": "rejected",
                "declared": {
                    "paidOn": "2026-12-23",
                    "amount": "20.00",
                    "currency": "USD",
                    "method": "pago movil",
                    "referenceLast4": "1234",
                    "note": null
                },
                "evidence": {
                    "contentType": "image/png",
                    "sizeBytes": 1234,
                    "sha256": "abc123",
                    "uploadedAt": "2026-12-23T12:00:00Z"
                },
                "previousReportId": null,
                "createdAt": "2026-12-23T12:00:00Z",
                "version": 2
            }))
            .unwrap(),
        ),
        (
            200,
            "application/json",
            serde_json::to_vec(&json!({
                "items": [{
                    "paymentId": PAYMENT,
                    "chargeId": CHARGE,
                    "patientId": PATIENT,
                    "origin": "staff_entry",
                    "amount": "20.00",
                    "currency": "USD",
                    "sourceAmount": null,
                    "exchangeRate": null,
                    "exchangeRateDate": null,
                    "exchangeRateSource": null,
                    "paidOn": "2026-12-23",
                    "method": "efectivo",
                    "referenceLast4": null,
                    "evidenceNote": "Recibo",
                    "status": "active",
                    "registeredBy": USER,
                    "createdAt": "2026-12-23T12:00:00Z",
                    "updatedAt": "2026-12-23T12:00:00Z",
                    "version": 1,
                    "balance": null
                }],
                "total": 1
            }))
            .unwrap(),
        ),
        (
            200,
            "application/json",
            serde_json::to_vec(&json!({
                "reportId": REPORT,
                "chargeId": CHARGE,
                "patientId": PATIENT,
                "status": "approved",
                "declared": {
                    "paidOn": "2026-12-23",
                    "amount": "20.00",
                    "currency": "USD",
                    "method": "pago movil",
                    "referenceLast4": "1234",
                    "note": null
                },
                "evidence": {
                    "contentType": "image/png",
                    "sizeBytes": 4096,
                    "sha256": "deadbeef",
                    "uploadedAt": "2026-12-23T12:00:00Z"
                },
                "previousReportId": null,
                "resubmissions": [],
                "referenceWarnings": [{
                    "reportId": REPORT,
                    "status": "pending",
                    "declaredPaidOn": "2026-12-22",
                    "declaredAmount": "20.00"
                }],
                "review": {
                    "decision": "approved",
                    "reviewerId": USER,
                    "decidedAt": "2026-12-23T12:15:00Z",
                    "verifiedPaidOn": "2026-12-23",
                    "verifiedAmount": "20.00",
                    "verifiedCurrency": "USD",
                    "reason": null,
                    "internalNote": "Verificado"
                },
                "createdAt": "2026-12-23T12:00:00Z",
                "version": 2
            }))
            .unwrap(),
        ),
        (
            200,
            "application/json",
            serde_json::to_vec(&json!({
                "correlationId": OP_ID,
                "results": [{
                    "operationId": OP_ID,
                    "status": "duplicate",
                    "entityVersion": null,
                    "state": null,
                    "error": null,
                    "originalResult": {
                        "operationId": OP_ID,
                        "status": "rejected",
                        "entityVersion": null,
                        "state": null,
                        "error": {"code": "CHARGE_NOT_DRAFT", "correlationId": OP_ID}
                    }
                }]
            }))
            .unwrap(),
        ),
    ]);

    let transport =
        APITransport::new(APIConfig::parse(server.config.base_url().as_str()).unwrap()).unwrap();
    let token = Secret::new("fixture-token".into()).unwrap();
    let s = scope();
    let client = OnlineBilling {
        http: &transport,
        token: &token,
        scope: &s,
    };
    let op_id = OperationId::try_from(OP_ID.to_owned()).unwrap();

    tauri::async_runtime::block_on(async {
        let no_price = client.resolve_price(SERVICE, PROF).await.unwrap_err();
        assert_eq!(no_price.code, "PRICE_NOT_DEFINED");

        let paid = client
            .register_direct_payment(
                &DirectPaymentInput {
                    charge_id: CHARGE.into(),
                    operation_id: Some(OP_ID.into()),
                    expected_version: 1,
                    paid_on: "2026-12-23".into(),
                    amount: "20.00".into(),
                    currency: "USD".into(),
                    method: "efectivo".into(),
                    reference_last4: Some("0071".into()),
                    evidence_note: "Recibo firmado".into(),
                },
                &op_id,
            )
            .await
            .unwrap();
        assert_eq!(paid.evidence_note.as_deref(), Some("Recibo firmado"));

        let exceeds = client
            .register_direct_payment(
                &DirectPaymentInput {
                    charge_id: CHARGE.into(),
                    operation_id: None,
                    expected_version: 1,
                    paid_on: "2026-12-23".into(),
                    amount: "999.00".into(),
                    currency: "USD".into(),
                    method: "efectivo".into(),
                    reference_last4: None,
                    evidence_note: "Excede".into(),
                },
                &op_id,
            )
            .await
            .unwrap_err();
        assert_eq!(exceeds.code, "PAYMENT_EXCEEDS_BALANCE");

        let annulled = client
            .annul_payment(
                &AnnulPaymentInput {
                    payment_id: PAYMENT.into(),
                    operation_id: None,
                    expected_version: 1,
                    reason: "Error".into(),
                },
                &op_id,
            )
            .await
            .unwrap_err();
        assert_eq!(annulled.code, "PAYMENT_ALREADY_ANNULLED");

        let pdf = client.download_receipt(PAYMENT).await.unwrap();
        assert_eq!(pdf.bytes, pdf_bytes);
        assert_eq!(pdf.content_type, "application/pdf");

        let dup_rate = client
            .register_exchange_rate(
                &RegisterRateInput {
                    operation_id: None,
                    rate_date: "2026-12-23".into(),
                    rate_ves_per_usd: "400.25".into(),
                    source: "BCV".into(),
                },
                &op_id,
            )
            .await
            .unwrap_err();
        assert_eq!(dup_rate.code, "RATE_DATE_EXISTS");

        let metrics = client.get_metrics(None, None, None, None, None, None).await.unwrap();
        assert_eq!(metrics.collected.len(), 2);
        assert_eq!(metrics.basis_charged_by, "issueDate");
        assert_eq!(metrics.basis_collected_by, "approvalDate");

        let grant = client
            .issue_grant(
                &IssueGrantInput {
                    operation_id: None,
                    patient_id: PATIENT.into(),
                    charge_id: Some(CHARGE.into()),
                    appointment_id: None,
                    actions: vec!["read_charge".into()],
                },
                &op_id,
            )
            .await
            .unwrap();
        assert_eq!(grant.secret.as_deref(), Some("one-time-secret"));

        let approved = client
            .approve_report(
                &ApproveReportInput {
                    report_id: REPORT.into(),
                    operation_id: None,
                    expected_version: 1,
                    verified_paid_on: "2026-12-23".into(),
                    verified_amount: "20.00".into(),
                    verified_currency: "USD".into(),
                    method: "pago movil".into(),
                    reference_last4: Some("1234".into()),
                    internal_note: None,
                },
                &op_id,
            )
            .await
            .unwrap();
        assert_eq!(approved.decision, "approved");

        let rejected = client
            .reject_report(
                &RejectReportInput {
                    report_id: REPORT.into(),
                    operation_id: None,
                    expected_version: 1,
                    reason: "Ilegible".into(),
                    internal_note: None,
                },
                &op_id,
            )
            .await
            .unwrap();
        assert_eq!(rejected.status, "rejected");
        assert_eq!(rejected.evidence.as_ref().unwrap().size_bytes, 1234);

        let payments = client
            .list_payments(1, 50, None, None, None, None, None, None)
            .await
            .unwrap();
        assert_eq!(payments.total, 1);
        assert!(payments.items[0].balance.is_none());

        let report_detail = client.get_report(REPORT).await.unwrap();
        assert_eq!(report_detail.evidence.as_ref().unwrap().size_bytes, 4096);
        assert_eq!(report_detail.reference_warnings[0].declared_amount, "20.00");
        assert_eq!(
            report_detail.review.as_ref().unwrap().verified_amount.as_deref(),
            Some("20.00")
        );

        let dup_rejected = client
            .send_charge_op("IssuePatientCharge", CHARGE, 1, json!({}), op_id.clone())
            .await
            .unwrap();
        assert_eq!(dup_rejected.status, "rejected");
        assert_eq!(dup_rejected.code.as_deref(), Some("CHARGE_NOT_DRAFT"));
    });

    // Verify all billing APICode error mappings (including T10 codes) and redacted Debug.
    for (code, expected) in [
        (APICode::PriceNotDefined, "PRICE_NOT_DEFINED"),
        (APICode::ChargeNotDraft, "CHARGE_NOT_DRAFT"),
        (APICode::ChargeNotIssued, "CHARGE_NOT_ISSUED"),
        (APICode::ChargeHasActivePayments, "CHARGE_HAS_ACTIVE_PAYMENTS"),
        (APICode::PaymentExceedsBalance, "PAYMENT_EXCEEDS_BALANCE"),
        (APICode::PaymentMismatch, "PAYMENT_MISMATCH"),
        (APICode::ReportNotPending, "REPORT_NOT_PENDING"),
        (APICode::EvidenceAlreadyPresent, "EVIDENCE_ALREADY_PRESENT"),
        (APICode::RateDateExists, "RATE_DATE_EXISTS"),
        (APICode::PaymentAlreadyAnnulled, "PAYMENT_ALREADY_ANNULLED"),
        (APICode::GrantAnchorExpired, "GRANT_ANCHOR_EXPIRED"),
        (APICode::SubscriptionSuspended, "SUBSCRIPTION_SUSPENDED"),
        (APICode::DependencyUnavailable, "DEPENDENCY_UNAVAILABLE"),
        (APICode::ServiceUnavailable, "SERVICE_UNAVAILABLE"),
        (APICode::AlreadyExists, "ALREADY_EXISTS"),
        (APICode::RequestTooLarge, "REQUEST_TOO_LARGE"),
    ] {
        let mapped = billing_error_from_api(crate::platform::http::APIFailure::local(code));
        assert_eq!(mapped.code, expected);
    }
    let susp_msg =
        billing_error_from_api(crate::platform::http::APIFailure::local(APICode::SubscriptionSuspended))
            .message;
    assert!(susp_msg.contains("suspendida"));
    let anchor_msg =
        billing_error_from_api(crate::platform::http::APIFailure::local(APICode::GrantAnchorExpired))
            .message;
    assert!(anchor_msg.contains("30 días"));
    let secret_debug = format!(
        "{:?}",
        GrantIssuedView {
            grant_id: GRANT.into(),
            secret: Some("super-secret-value".into()),
            actions: vec!["read_charge".into()],
            expires_at: "2027-01-22T00:00:00Z".into(),
            duplicate: false,
        }
    );
    assert!(!secret_debug.contains("super-secret-value"));

    let requests = server.finish();
    assert!(requests[0].contains("/billing/price-resolution?"));
    assert!(requests[1].contains("\"evidenceNote\":\"Recibo firmado\""));
    assert!(requests[2].contains("\"paidOn\":\"2026-12-23\""));
    assert!(requests[2].contains("\"evidenceNote\":\"Excede\""));
    assert!(requests[3].contains("/billing/payments/"));
    assert!(requests[3].contains("/annulment"));
    assert!(requests[4].contains("/receipt"));
    assert!(requests[5].contains("/exchange-rates"));
    assert!(requests[5].contains("\"rateVesPerUsd\":\"400.25\""));
    assert!(requests[6].contains("/metrics"));
    assert!(requests[7].contains("/grants"));
    assert!(requests[8].contains("/approval"));
    assert!(requests[9].contains("/rejection"));
}

#[test]
fn billing_audit_regressions_chained_drafts_fail_closed_accepted_and_payment_sync() {
    // M3: strict canonical ISO date validation
    assert_eq!(validate_iso_date("2026-12-23", "Fecha").unwrap(), "2026-12-23");
    assert!(validate_iso_date("2026-1-5", "Fecha").is_err());
    assert!(validate_iso_date("+2026-01-05", "Fecha").is_err());
    // L4: leading zeros normalized before whole-digit range check
    assert_eq!(validate_decimal("00000000001.00", false, 10, 2).unwrap(), "1.00");

    let path = temp_db_path("regressions");
    let access = make_access(
        AccessRole::Assistant,
        Some(BillingPermissions {
            billing_read: BillingAccess::Granted,
            billing_charges: BillingAccess::Granted,
            billing_review: BillingAccess::Granted,
        }),
    );

    // H3: fail closed when identity_account_access is missing
    {
        let mut conn = open(&path).unwrap();
        let mut repo = SqliteBillingRepository {
            connection: &mut conn,
        };
        let err = create_charge_draft(
            &mut repo,
            &access,
            CreateChargeDraftInput {
                patient_id: PATIENT.into(),
                appointment_id: None,
                encounter_id: None,
                service_id: None,
                description: Some("Sin fila de acceso".into()),
                amount: Some("10.00".into()),
                currency: Some("USD".into()),
                adjust_reason: Some("Manual".into()),
            },
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap_err();
        assert_eq!(err.code, "PERMISSION_DENIED");
    }

    // C3, H2, H4, H5
    {
        let mut conn = open(&path).unwrap();
        seed_identity(&mut conn, &access);
        let mut repo = SqliteBillingRepository {
            connection: &mut conn,
        };
        let created = create_charge_draft(
            &mut repo,
            &access,
            CreateChargeDraftInput {
                patient_id: PATIENT.into(),
                appointment_id: None,
                encounter_id: None,
                service_id: None,
                description: Some("Draft v1".into()),
                amount: Some("15.00".into()),
                currency: Some("USD".into()),
                adjust_reason: Some("Inicial".into()),
            },
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap();
        let upd1 = update_charge_draft(
            &mut repo,
            &access,
            UpdateChargeDraftInput {
                charge_id: created.charge_id.clone(),
                patient_id: None,
                expected_version: 1,
                description: Some("Draft v2".into()),
                amount: None,
                currency: None,
                adjust_reason: None,
            },
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap();
        // Second offline edit even if caller passes stale expected_version=1 chains to v2.
        let upd2 = update_charge_draft(
            &mut repo,
            &access,
            UpdateChargeDraftInput {
                charge_id: created.charge_id.clone(),
                patient_id: None,
                expected_version: 1,
                description: Some("Draft v3".into()),
                amount: None,
                currency: None,
                adjust_reason: None,
            },
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap();
        let upd2_expected: i64 = repo
            .connection
            .query_row(
                "SELECT expected_version FROM billing_charges_local WHERE operation_id=?1",
                [&upd2.operation_id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(upd2_expected, 2);
        let drafts = repo.list_local_drafts(&access.context, Some(PATIENT)).unwrap();
        assert_eq!(drafts[0].next_expected_version, 3);

        // H2: editing after a rejected op returns DEPENDENCY_FAILED instead of deadlocking.
        repo.connection
            .execute(
                "UPDATE sync_outbox SET status='rejected' WHERE operation_id=?1",
                [&upd2.operation_id],
            )
            .unwrap();
        let err = update_charge_draft(
            &mut repo,
            &access,
            UpdateChargeDraftInput {
                charge_id: created.charge_id.clone(),
                patient_id: None,
                expected_version: 2,
                description: Some("No debe encadenar".into()),
                amount: None,
                currency: None,
                adjust_reason: None,
            },
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap_err();
        assert_eq!(err.code, "DEPENDENCY_FAILED");

        // H4: accepted draft stays visible offline and editable without explicit patient_id.
        repo.connection
            .execute(
                "UPDATE sync_outbox SET status='accepted', result='{\"entityVersion\":3}' WHERE operation_id=?1",
                [&upd2.operation_id],
            )
            .unwrap();
        let accepted_drafts = repo.list_local_drafts(&access.context, Some(PATIENT)).unwrap();
        assert_eq!(accepted_drafts.len(), 1);
        assert_eq!(accepted_drafts[0].charge_id, created.charge_id);
        assert_eq!(accepted_drafts[0].sync_status, "accepted");
        assert_eq!(accepted_drafts[0].next_expected_version, 3);
        let _ = upd1;

        // H5: apply_confirmed_payment updates both billing_payments_view and billing_charges_view.
        let issued_charge = SyncChange {
            entity_type: EntityType::BillingCharge,
            entity_key: json!(created.charge_id),
            entity_version: 4,
            change_kind: ChangeKind::Upsert,
            state: json!({
                "chargeId": created.charge_id,
                "patientId": PATIENT,
                "appointmentId": null,
                "encounterId": null,
                "serviceId": null,
                "description": "Draft v3",
                "amount": "15.00",
                "currency": "USD",
                "priceSource": "manual",
                "status": "issued",
                "balance": {"paid": "0.00", "outstanding": "15.00", "state": "unpaid"},
                "issuedAt": "2026-12-23T12:00:00Z",
                "cancelledAt": null,
                "createdAt": "2026-12-23T11:55:00Z",
                "version": 4
            }),
        }
        .translate(&access.context)
        .unwrap();
        let tx = repo.connection.transaction().unwrap();
        BillingProjector
            .project(&tx, &access.context, &issued_charge)
            .unwrap();
        tx.commit().unwrap();
        repo.apply_confirmed_payment(
            &access.context,
            &PaymentView {
                payment_id: PAYMENT.into(),
                charge_id: created.charge_id.clone(),
                patient_id: PATIENT.into(),
                origin: "staff_entry".into(),
                amount: "15.00".into(),
                currency: "USD".into(),
                source_amount: None,
                exchange_rate: None,
                exchange_rate_date: None,
                exchange_rate_source: None,
                paid_on: "2026-12-23".into(),
                method: "efectivo".into(),
                reference_last4: None,
                evidence_note: Some("Caja".into()),
                status: "active".into(),
                registered_by: USER.into(),
                created_at: "2026-12-23T12:10:00Z".into(),
                updated_at: "2026-12-23T12:10:00Z".into(),
                version: 1,
                balance: Some(BillingBalanceView {
                    paid: "15.00".into(),
                    outstanding: "0.00".into(),
                    state: "paid".into(),
                }),
            },
        )
        .unwrap();
        let local_charge = repo
            .get_local_charge(&access.context, &created.charge_id)
            .unwrap()
            .unwrap();
        assert_eq!(local_charge.balance.paid, "15.00");
        assert_eq!(local_charge.balance.state, "paid");
        assert_eq!(
            repo.list_local_payments(&access.context, Some(&created.charge_id))
                .unwrap()
                .len(),
            1
        );
        // Accepted draft is now hidden once projected as issued.
        assert!(
            repo.list_local_drafts(&access.context, Some(PATIENT))
                .unwrap()
                .is_empty()
        );
    }
    let _ = std::fs::remove_file(&path);
}

#[test]
fn billing_download_evidence_rejects_disallowed_mime_type() {
    let server = LoopbackServer::serve(vec![(
        200,
        "text/html; charset=utf-8",
        b"<script>alert(1)</script>".to_vec(),
    )]);
    let handle = server.handle;
    let http = APITransport::new(server.config).unwrap();
    let token = Secret::new("test-token".into()).unwrap();
    let s = scope();
    tauri::async_runtime::block_on(async {
        let client = OnlineBilling {
            http: &http,
            token: &token,
            scope: &s,
        };
        let err = client.download_evidence(REPORT).await.unwrap_err();
        assert_eq!(err.code, "INVALID_RESPONSE");
    });
    let _ = handle.join().unwrap();
}

#[test]
fn remove_service_offer_price_intent_waits_for_remove_delta_and_retires_after_recreate() {
    use crate::components::{
        services::{adapters::outbound::SqliteCatalogRepository, application::CatalogRepository},
        sync::{adapters::control::SqliteSyncControlStore, application::InboxStore},
    };
    use crate::shared_kernel::id::OperationId;

    let path = temp_db_path("offer-remove-intent");
    let access = make_access(AccessRole::Owner, None);
    let mut conn = open(&path).unwrap();
    seed_identity(&mut conn, &access);

    let op_id = "019a1234-0000-7000-8000-000000000777";
    let s = &access.context;
    // Project existing offer price v1.
    let tx = conn.transaction().unwrap();
    let upsert_v1 = SyncChange {
        entity_type: EntityType::ServiceOfferPrice,
        entity_key: json!({"professionalId": PROF, "serviceId": SERVICE}),
        entity_version: 1,
        change_kind: ChangeKind::Upsert,
        state: json!({
            "accountId": ACCOUNT,
            "professionalId": PROF,
            "serviceId": SERVICE,
            "amount": "20.00",
            "currency": "USD",
            "createdAt": "2026-12-23T12:00:00Z",
            "updatedAt": "2026-12-23T12:00:00Z",
            "version": 1
        }),
    }
    .translate(s)
    .unwrap();
    ServicesProjector.project(&tx, s, &upsert_v1).unwrap();
    tx.execute(
        "INSERT INTO sync_outbox
            (operation_id,contract_version,action,entity_type,entity_key,expected_version,payload,
             status,attempts,created_at,account_id,user_id,device_id,permission_epoch,result)
         VALUES (?1,1,'RemoveServiceOfferPrice','service_offer_price','{}',1,'{}',
                 'accepted',1,1,?2,?3,?4,?5,'{\"entityVersion\":1}')",
        rusqlite::params![op_id, s.account_id.as_str(), s.user_id.as_str(), s.device_id.as_str(), s.permission_epoch],
    )
    .unwrap();
    let draft_json = serde_json::to_string(
        &crate::components::services::application::ServiceOfferPriceDraft {
            professional_id: PROF.into(),
            service_id: SERVICE.into(),
            amount: None,
            currency: None,
            removed: true,
        },
    )
    .unwrap();
    tx.execute(
        "INSERT INTO service_offer_price_local
            (account_id,user_id,device_id,operation_id,professional_id,service_id,action,expected_version,payload,draft,created_at,updated_at)
         VALUES (?1,?2,?3,?4,?5,?6,'RemoveServiceOfferPrice',1,'{}',?7,1,1)",
        rusqlite::params![s.account_id.as_str(), s.user_id.as_str(), s.device_id.as_str(), op_id, PROF, SERVICE, draft_json],
    )
    .unwrap();
    tx.commit().unwrap();

    // Before Remove delta arrives, projected==accepted==1 must NOT prematurely retire the intent.
    {
        let mut repo = SqliteCatalogRepository {
            connection: &mut conn,
        };
        let _ = repo.catalog(&access).unwrap();
        let count: i64 = conn
            .query_row(
                "SELECT count(*) FROM service_offer_price_local WHERE operation_id=?1",
                [op_id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(count, 1);
    }

    // Even if another device recreated the offer price at v1, once sync_inbox records the Remove
    // operation group, intents::resolve (via catalog()) must retire the local remove intent.
    {
        let tx = conn.transaction().unwrap();
        let oid = OperationId::try_from(op_id.to_owned()).unwrap();
        SqliteSyncControlStore
            .record_group(&tx, s, &oid, &oid)
            .unwrap();
        tx.commit().unwrap();

        let mut repo = SqliteCatalogRepository {
            connection: &mut conn,
        };
        let _ = repo.catalog(&access).unwrap();
        let count: i64 = conn
            .query_row(
                "SELECT count(*) FROM service_offer_price_local WHERE operation_id=?1",
                [op_id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(count, 0);
    }
    let _ = std::fs::remove_file(&path);
}

#[test]
fn billing_audit_cross_repo_permissions_discard_and_local_writes() {
    let path = temp_db_path("cross-repo-audit");
    let read_only = make_access(
        AccessRole::Assistant,
        Some(BillingPermissions {
            billing_read: BillingAccess::Granted,
            billing_charges: BillingAccess::None,
            billing_review: BillingAccess::None,
        }),
    );
    let charges_only = make_access(
        AccessRole::Assistant,
        Some(BillingPermissions {
            billing_read: BillingAccess::None,
            billing_charges: BillingAccess::Granted,
            billing_review: BillingAccess::None,
        }),
    );
    let review_only = make_access(
        AccessRole::Assistant,
        Some(BillingPermissions {
            billing_read: BillingAccess::None,
            billing_charges: BillingAccess::None,
            billing_review: BillingAccess::Granted,
        }),
    );

    assert!(require_read_or_charges(&read_only).is_ok());
    assert!(require_read_or_charges(&charges_only).is_ok());
    assert!(require_read_or_charges(&review_only).is_err());

    assert!(require_read_or_review(&read_only).is_ok());
    assert!(require_read_or_review(&review_only).is_ok());
    assert!(require_read_or_review(&charges_only).is_err());

    let access = make_access(AccessRole::Owner, None);
    let mut conn = open(&path).unwrap();
    seed_identity(&mut conn, &access);
    let s = &access.context;

    // 1. Create a pending draft and verify discard_local_draft rejects it.
    let mut repo = SqliteBillingRepository {
        connection: &mut conn,
    };
    let pending = create_charge_draft(
        &mut repo,
        &access,
        CreateChargeDraftInput {
            patient_id: PATIENT.into(),
            appointment_id: None,
            encounter_id: None,
            service_id: None,
            description: Some("Borrador pendiente".into()),
            amount: Some("30.00".into()),
            currency: Some("USD".into()),
            adjust_reason: Some("Manual".into()),
        },
        &UuidV7Generator,
        &SystemClock,
    )
    .unwrap();
    let err = repo.discard_local_draft(s, &pending.charge_id).unwrap_err();
    assert_eq!(err.code, "VALIDATION_ERROR");

    // 2. Mark draft operation rejected, then discard_local_draft deletes only billing_charges_local
    //    and leaves sync_outbox untouched for audit history.
    repo.connection
        .execute(
            "UPDATE sync_outbox SET status = 'rejected', last_error = 'VALIDATION_ERROR' WHERE operation_id = ?1",
            [&pending.operation_id],
        )
        .unwrap();
    assert!(repo.discard_local_draft(s, &pending.charge_id).unwrap());
    assert!(repo.list_local_drafts(s, Some(PATIENT)).unwrap().is_empty());
    let outbox_kept: i64 = repo
        .connection
        .query_row(
            "SELECT count(*) FROM sync_outbox WHERE operation_id = ?1",
            [&pending.operation_id],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(outbox_kept, 1);

    // 3. apply_confirmed_payment writes billing_payments_view even without a local charge row,
    //    preserving patient_id and updated_at.
    repo.apply_confirmed_payment(
        s,
        &PaymentView {
            payment_id: PAYMENT.into(),
            charge_id: CHARGE.into(),
            patient_id: PATIENT.into(),
            origin: "staff_entry".into(),
            amount: "25.00".into(),
            currency: "USD".into(),
            source_amount: Some("1000.00".into()),
            exchange_rate: Some("40.000000".into()),
            exchange_rate_date: Some("2026-12-23".into()),
            exchange_rate_source: Some("BCV".into()),
            paid_on: "2026-12-23".into(),
            method: "pago movil".into(),
            reference_last4: Some("4321".into()),
            evidence_note: Some("Verificado".into()),
            status: "active".into(),
            registered_by: USER.into(),
            created_at: "2026-12-23T13:00:00Z".into(),
            updated_at: "2026-12-23T13:05:00Z".into(),
            version: 1,
            balance: Some(BillingBalanceView {
                paid: "25.00".into(),
                outstanding: "25.00".into(),
                state: "partially_paid".into(),
            }),
        },
    )
    .unwrap();
    let payments = repo.list_local_payments(s, Some(CHARGE)).unwrap();
    assert_eq!(payments.len(), 1);
    assert_eq!(payments[0].patient_id, PATIENT);
    assert_eq!(payments[0].updated_at, "2026-12-23T13:05:00Z");

    // 4. apply_confirmed_approval writes payment locally without requiring a pre-existing charge row.
    let approved_payment_id = "019a1234-0000-7000-8000-000000000999";
    repo.apply_confirmed_approval(
        s,
        &ApprovalResultView {
            report_id: REPORT.into(),
            decision: "approved".into(),
            payment_id: approved_payment_id.into(),
            charge_id: CHARGE.into(),
            patient_id: PATIENT.into(),
            amount: "25.00".into(),
            currency: "USD".into(),
            source_amount: None,
            status: "active".into(),
            paid_on: "2026-12-23".into(),
            registered_by: USER.into(),
            updated_at: "2026-12-23T13:10:00Z".into(),
            version: 1,
            balance: BillingBalanceView {
                paid: "50.00".into(),
                outstanding: "0.00".into(),
                state: "paid".into(),
            },
            duplicate: false,
        },
    )
    .unwrap();
    let payments = repo.list_local_payments(s, Some(CHARGE)).unwrap();
    assert_eq!(payments.len(), 2);
    assert!(payments.iter().any(|p| p.payment_id == approved_payment_id && p.origin == "patient_report"));

    drop(conn);
    let _ = std::fs::remove_file(&path);
}

#[test]
fn services_projector_after_snapshot_retires_accepted_offer_price_local() {
    let path = temp_db_path("offer-after-snapshot");
    let access = make_access(AccessRole::Owner, None);
    let mut conn = open(&path).unwrap();
    seed_identity(&mut conn, &access);
    let s = &access.context;

    let accepted_op = "019a1234-0000-7000-8000-000000000801";
    let pending_op = "019a1234-0000-7000-8000-000000000802";
    let draft_json = serde_json::to_string(
        &crate::components::services::application::ServiceOfferPriceDraft {
            professional_id: PROF.into(),
            service_id: SERVICE.into(),
            amount: None,
            currency: None,
            removed: true,
        },
    )
    .unwrap();

    let tx = conn.transaction().unwrap();
    for (op_id, status) in [(accepted_op, "accepted"), (pending_op, "pending")] {
        tx.execute(
            "INSERT INTO sync_outbox
                (operation_id,contract_version,action,entity_type,entity_key,expected_version,payload,
                 status,attempts,created_at,account_id,user_id,device_id,permission_epoch,result)
             VALUES (?1,1,'RemoveServiceOfferPrice','service_offer_price','{}',1,'{}',
                     ?2,1,1,?3,?4,?5,?6,'{\"entityVersion\":1}')",
            rusqlite::params![
                op_id,
                status,
                s.account_id.as_str(),
                s.user_id.as_str(),
                s.device_id.as_str(),
                s.permission_epoch
            ],
        )
        .unwrap();
        tx.execute(
            "INSERT INTO service_offer_price_local
                (account_id,user_id,device_id,operation_id,professional_id,service_id,action,expected_version,payload,draft,created_at,updated_at)
             VALUES (?1,?2,?3,?4,?5,?6,'RemoveServiceOfferPrice',1,'{}',?7,1,1)",
            rusqlite::params![
                s.account_id.as_str(),
                s.user_id.as_str(),
                s.device_id.as_str(),
                op_id,
                PROF,
                SERVICE,
                draft_json
            ],
        )
        .unwrap();
    }
    // Simulate post-snapshot wipe: sync_inbox is empty; after_snapshot must still retire accepted row.
    ServicesProjector.after_snapshot(&tx, s).unwrap();
    tx.commit().unwrap();

    let accepted_left: i64 = conn
        .query_row(
            "SELECT count(*) FROM service_offer_price_local WHERE operation_id = ?1",
            [accepted_op],
            |r| r.get(0),
        )
        .unwrap();
    let pending_left: i64 = conn
        .query_row(
            "SELECT count(*) FROM service_offer_price_local WHERE operation_id = ?1",
            [pending_op],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(accepted_left, 0);
    assert_eq!(pending_left, 1);

    let _ = std::fs::remove_file(&path);
}

#[test]
fn billing_r2_approval_replay_stale_payment_and_projector_reconciliation() {
    let path = temp_db_path("r2-integrity");
    let access = make_access(AccessRole::Owner, None);
    let mut conn = open(&path).unwrap();
    seed_identity(&mut conn, &access);
    let s = &access.context;

    // 1. Seed issued charge v2 with paid=0.00, then apply an approval at v1 active -> v2 annulled.
    let tx = conn.transaction().unwrap();
    let charge_v2 = SyncChange {
        entity_type: EntityType::BillingCharge,
        entity_key: json!(CHARGE),
        entity_version: 2,
        change_kind: ChangeKind::Upsert,
        state: json!({
            "chargeId": CHARGE,
            "patientId": PATIENT,
            "description": "Consulta R2",
            "amount": "50.00",
            "currency": "USD",
            "priceSource": "base",
            "status": "issued",
            "balance": { "paid": "0.00", "outstanding": "50.00", "state": "unpaid" },
            "issuedAt": "2026-12-23T12:00:00Z",
            "createdAt": "2026-12-23T11:00:00Z",
            "version": 2
        }),
    }
    .translate(s)
    .unwrap();
    BillingProjector.project(&tx, s, &charge_v2).unwrap();
    tx.commit().unwrap();

    let mut repo = SqliteBillingRepository {
        connection: &mut conn,
    };
    // R2-02: Apply approval replay with status = "annulled" (must NOT resurrect "active").
    repo.apply_confirmed_approval(
        s,
        &ApprovalResultView {
            report_id: REPORT.into(),
            decision: "approved".into(),
            payment_id: PAYMENT.into(),
            charge_id: CHARGE.into(),
            patient_id: PATIENT.into(),
            amount: "20.00".into(),
            currency: "USD".into(),
            source_amount: Some("800.00".into()),
            status: "annulled".into(),
            paid_on: "2026-12-23".into(),
            registered_by: USER.into(),
            updated_at: "2026-12-23T13:00:00Z".into(),
            version: 2,
            balance: BillingBalanceView {
                paid: "0.00".into(),
                outstanding: "50.00".into(),
                state: "unpaid".into(),
            },
            duplicate: true,
        },
    )
    .unwrap();
    assert_eq!(repo.list_local_payments(s, Some(CHARGE)).unwrap()[0].status, "annulled");

    // R2-06: Stale payment v1 must NOT overwrite v2 charge balance.
    repo.apply_confirmed_payment(
        s,
        &PaymentView {
            payment_id: PAYMENT.into(),
            charge_id: CHARGE.into(),
            patient_id: PATIENT.into(),
            origin: "staff_entry".into(),
            amount: "20.00".into(),
            currency: "USD".into(),
            source_amount: None,
            exchange_rate: None,
            exchange_rate_date: None,
            exchange_rate_source: None,
            paid_on: "2026-12-23".into(),
            method: "efectivo".into(),
            reference_last4: None,
            evidence_note: Some("obsoleto".into()),
            status: "active".into(),
            registered_by: USER.into(),
            created_at: "2026-12-23T12:00:00Z".into(),
            updated_at: "2026-12-23T12:00:00Z".into(),
            version: 1,
            balance: Some(BillingBalanceView {
                paid: "20.00".into(),
                outstanding: "30.00".into(),
                state: "partially_paid".into(),
            }),
        },
    )
    .unwrap();
    assert_eq!(
        repo.get_local_charge(s, CHARGE).unwrap().unwrap().balance.paid,
        "0.00"
    );

    // Apply fresh v1 payment (paid=20.00), then re-project BillingCharge at EQUAL version v2 (paid=0.00).
    let pay2 = "019a1234-0000-7000-8000-000000000902";
    repo.apply_confirmed_payment(
        s,
        &PaymentView {
            payment_id: pay2.into(),
            charge_id: CHARGE.into(),
            patient_id: PATIENT.into(),
            origin: "staff_entry".into(),
            amount: "20.00".into(),
            currency: "USD".into(),
            source_amount: None,
            exchange_rate: None,
            exchange_rate_date: None,
            exchange_rate_source: None,
            paid_on: "2026-12-23".into(),
            method: "efectivo".into(),
            reference_last4: None,
            evidence_note: Some("valido".into()),
            status: "active".into(),
            registered_by: USER.into(),
            created_at: "2026-12-23T13:10:00Z".into(),
            updated_at: "2026-12-23T13:10:00Z".into(),
            version: 1,
            balance: Some(BillingBalanceView {
                paid: "20.00".into(),
                outstanding: "30.00".into(),
                state: "partially_paid".into(),
            }),
        },
    )
    .unwrap();
    let tx = conn.transaction().unwrap();
    BillingProjector.project(&tx, s, &charge_v2).unwrap();
    tx.commit().unwrap();
    let repo = SqliteBillingRepository {
        connection: &mut conn,
    };
    assert_eq!(
        repo.get_local_charge(s, CHARGE).unwrap().unwrap().balance.paid,
        "20.00"
    );

    // R2-06: Late BillingCharge insert at 0.00 reconciles pre-existing active local payments in exact cents.
    let late_charge = "019a1234-0000-7000-8000-000000000903";
    let late_pay = "019a1234-0000-7000-8000-000000000904";
    let mut repo = SqliteBillingRepository {
        connection: &mut conn,
    };
    repo.apply_confirmed_payment(
        s,
        &PaymentView {
            payment_id: late_pay.into(),
            charge_id: late_charge.into(),
            patient_id: PATIENT.into(),
            origin: "staff_entry".into(),
            amount: "12.35".into(),
            currency: "USD".into(),
            source_amount: None,
            exchange_rate: None,
            exchange_rate_date: None,
            exchange_rate_source: None,
            paid_on: "2026-12-23".into(),
            method: "efectivo".into(),
            reference_last4: None,
            evidence_note: Some("pago temprano".into()),
            status: "active".into(),
            registered_by: USER.into(),
            created_at: "2026-12-23T13:15:00Z".into(),
            updated_at: "2026-12-23T13:15:00Z".into(),
            version: 1,
            balance: Some(BillingBalanceView {
                paid: "12.35".into(),
                outstanding: "37.65".into(),
                state: "partially_paid".into(),
            }),
        },
    )
    .unwrap();
    let tx = conn.transaction().unwrap();
    let late_chg_ev = SyncChange {
        entity_type: EntityType::BillingCharge,
        entity_key: json!(late_charge),
        entity_version: 2,
        change_kind: ChangeKind::Upsert,
        state: json!({
            "chargeId": late_charge,
            "patientId": PATIENT,
            "description": "Cargo tardío",
            "amount": "50.00",
            "currency": "USD",
            "priceSource": "base",
            "status": "issued",
            "balance": { "paid": "0.00", "outstanding": "50.00", "state": "unpaid" },
            "issuedAt": "2026-12-23T13:14:00Z",
            "createdAt": "2026-12-23T13:10:00Z",
            "version": 2
        }),
    }
    .translate(s)
    .unwrap();
    BillingProjector.project(&tx, s, &late_chg_ev).unwrap();
    tx.commit().unwrap();
    let repo = SqliteBillingRepository {
        connection: &mut conn,
    };
    let bal = repo.get_local_charge(s, late_charge).unwrap().unwrap().balance;
    assert_eq!(bal.paid, "12.35");
    assert_eq!(bal.outstanding, "37.65");
    assert_eq!(bal.state, "partially_paid");

    drop(conn);
    let _ = std::fs::remove_file(&path);
}

#[test]
fn billing_r2_retire_accepted_and_multirow_draft_chains() {
    let path = temp_db_path("r2-draft-chains");
    let access = make_access(AccessRole::Owner, None);
    let mut conn = open(&path).unwrap();
    seed_identity(&mut conn, &access);
    let s = &access.context;

    let mut repo = SqliteBillingRepository {
        connection: &mut conn,
    };
    let created = create_charge_draft(
        &mut repo,
        &access,
        CreateChargeDraftInput {
            patient_id: PATIENT.into(),
            appointment_id: None,
            encounter_id: None,
            service_id: None,
            description: Some("Inicial".into()),
            amount: Some("30.00".into()),
            currency: Some("USD".into()),
            adjust_reason: Some("Manual".into()),
        },
        &UuidV7Generator,
        &SystemClock,
    )
    .unwrap();
    // Accepted-only draft cannot be discarded.
    repo.connection
        .execute(
            "UPDATE sync_outbox SET status='accepted', result='{\"entityVersion\":1}' WHERE operation_id=?1",
            [&created.operation_id],
        )
        .unwrap();
    assert_eq!(
        repo.discard_local_draft(s, &created.charge_id).unwrap_err().code,
        "VALIDATION_ERROR"
    );

    // Add Update #1 (mark rejected/conflict) and Update #2 (pending chained after it).
    let upd1 = update_charge_draft(
        &mut repo,
        &access,
        UpdateChargeDraftInput {
            charge_id: created.charge_id.clone(),
            patient_id: Some(PATIENT.into()),
            expected_version: 1,
            description: Some("Edición 1".into()),
            amount: None,
            currency: None,
            adjust_reason: None,
        },
        &UuidV7Generator,
        &SystemClock,
    )
    .unwrap();
    let upd2 = update_charge_draft(
        &mut repo,
        &access,
        UpdateChargeDraftInput {
            charge_id: created.charge_id.clone(),
            patient_id: Some(PATIENT.into()),
            expected_version: 2,
            description: Some("Edición 2".into()),
            amount: None,
            currency: None,
            adjust_reason: None,
        },
        &UuidV7Generator,
        &SystemClock,
    )
    .unwrap();
    repo.connection
        .execute(
            "UPDATE sync_outbox SET status='conflict', last_error='\"VERSION_CONFLICT\"', result='{\"error\":{\"code\":\"VERSION_CONFLICT\"}}' WHERE operation_id=?1",
            [&upd1.operation_id],
        )
        .unwrap();

    // R2-05 / M4 / B4: list_local_drafts propagates ancestor root cause (status, review_code,
    // operation_id, next_expected_version) both when child is pending and when child also failed
    // with DEPENDENCY_FAILED.
    let drafts = repo.list_local_drafts(s, Some(PATIENT)).unwrap();
    assert_eq!(drafts.len(), 1);
    assert_eq!(drafts[0].sync_status, "conflict");
    assert_eq!(drafts[0].review_code.as_deref(), Some("VERSION_CONFLICT"));
    assert_eq!(drafts[0].operation_id, upd1.operation_id);
    assert_eq!(drafts[0].next_expected_version, 1);

    repo.connection
        .execute(
            "UPDATE sync_outbox SET status='rejected', last_error='\"DEPENDENCY_FAILED\"', result='{\"error\":{\"code\":\"DEPENDENCY_FAILED\"}}' WHERE operation_id=?1",
            [&upd2.operation_id],
        )
        .unwrap();
    let drafts_both = repo.list_local_drafts(s, Some(PATIENT)).unwrap();
    assert_eq!(drafts_both.len(), 1);
    assert_eq!(drafts_both[0].sync_status, "conflict");
    assert_eq!(drafts_both[0].review_code.as_deref(), Some("VERSION_CONFLICT"));
    assert_eq!(drafts_both[0].operation_id, upd1.operation_id);
    assert_eq!(drafts_both[0].next_expected_version, 1);

    // R2-05: record_draft_operation blocks new edits while an ancestor needs attention.
    let blocked = update_charge_draft(
        &mut repo,
        &access,
        UpdateChargeDraftInput {
            charge_id: created.charge_id.clone(),
            patient_id: Some(PATIENT.into()),
            expected_version: 3,
            description: Some("Edición 3".into()),
            amount: None,
            currency: None,
            adjust_reason: None,
        },
        &UuidV7Generator,
        &SystemClock,
    )
    .unwrap_err();
    assert_eq!(blocked.code, "DEPENDENCY_FAILED");

    // R2-05: discard_local_draft removes ONLY from first failed row onwards, preserving accepted Create.
    assert!(repo.discard_local_draft(s, &created.charge_id).unwrap());
    let remaining_ops: Vec<String> = {
        let mut stmt = repo
            .connection
            .prepare(
                "SELECT operation_id FROM billing_charges_local WHERE charge_id=?1 ORDER BY updated_at ASC, operation_id ASC",
            )
            .unwrap();
        stmt.query_map([&created.charge_id], |r| r.get(0))
            .unwrap()
            .collect::<rusqlite::Result<Vec<_>>>()
            .unwrap()
    };
    assert_eq!(remaining_ops, vec![created.operation_id.clone()]);
    let outbox_count: i64 = repo
        .connection
        .query_row(
            "SELECT count(*) FROM sync_outbox WHERE operation_id IN (?1, ?2, ?3)",
            rusqlite::params![created.operation_id, upd1.operation_id, upd2.operation_id],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(outbox_count, 3);

    // R2-03: retire_accepted_local_draft deletes accepted local rows and leaves sync_outbox intact.
    assert_eq!(repo.retire_accepted_local_draft(s, &created.charge_id).unwrap(), 1);
    assert!(repo.list_local_drafts(s, Some(PATIENT)).unwrap().is_empty());
    let create_outbox: i64 = repo
        .connection
        .query_row(
            "SELECT count(*) FROM sync_outbox WHERE operation_id=?1",
            [&created.operation_id],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(create_outbox, 1);

    drop(conn);
    let _ = std::fs::remove_file(&path);
}

#[test]
fn services_projector_after_snapshot_ignores_set_service_offer_price() {
    let path = temp_db_path("offer-after-snapshot-set");
    let access = make_access(AccessRole::Owner, None);
    let mut conn = open(&path).unwrap();
    seed_identity(&mut conn, &access);
    let s = &access.context;

    let set_op = "019a1234-0000-7000-8000-000000000811";
    let remove_op = "019a1234-0000-7000-8000-000000000812";
    let set_draft = serde_json::to_string(
        &crate::components::services::application::ServiceOfferPriceDraft {
            professional_id: PROF.into(),
            service_id: SERVICE.into(),
            amount: Some("30.00".into()),
            currency: Some("USD".into()),
            removed: false,
        },
    )
    .unwrap();
    let remove_draft = serde_json::to_string(
        &crate::components::services::application::ServiceOfferPriceDraft {
            professional_id: PROF.into(),
            service_id: SERVICE.into(),
            amount: None,
            currency: None,
            removed: true,
        },
    )
    .unwrap();

    let tx = conn.transaction().unwrap();
    for (op_id, action, draft) in [
        (set_op, "SetServiceOfferPrice", set_draft),
        (remove_op, "RemoveServiceOfferPrice", remove_draft),
    ] {
        tx.execute(
            "INSERT INTO sync_outbox
                (operation_id,contract_version,action,entity_type,entity_key,expected_version,payload,
                 status,attempts,created_at,account_id,user_id,device_id,permission_epoch,result)
             VALUES (?1,1,?2,'service_offer_price','{}',1,'{}',
                     'accepted',1,1,?3,?4,?5,?6,'{\"entityVersion\":1}')",
            rusqlite::params![
                op_id,
                action,
                s.account_id.as_str(),
                s.user_id.as_str(),
                s.device_id.as_str(),
                s.permission_epoch
            ],
        )
        .unwrap();
        tx.execute(
            "INSERT INTO service_offer_price_local
                (account_id,user_id,device_id,operation_id,professional_id,service_id,action,expected_version,payload,draft,created_at,updated_at)
             VALUES (?1,?2,?3,?4,?5,?6,?7,1,'{}',?8,1,1)",
            rusqlite::params![
                s.account_id.as_str(),
                s.user_id.as_str(),
                s.device_id.as_str(),
                op_id,
                PROF,
                SERVICE,
                action,
                draft
            ],
        )
        .unwrap();
    }
    ServicesProjector.after_snapshot(&tx, s).unwrap();
    tx.commit().unwrap();

    let set_left: i64 = conn
        .query_row(
            "SELECT count(*) FROM service_offer_price_local WHERE operation_id=?1",
            [set_op],
            |r| r.get(0),
        )
        .unwrap();
    let remove_left: i64 = conn
        .query_row(
            "SELECT count(*) FROM service_offer_price_local WHERE operation_id=?1",
            [remove_op],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(set_left, 1);
    assert_eq!(remove_left, 0);

    let _ = std::fs::remove_file(&path);
}

#[test]
fn snapshot_install_defers_after_snapshot_when_resumed() {
    use crate::components::sync::snapshot::{
        SnapshotRecovery, SnapshotScope, SyncWindow, load,
    };
    use std::sync::Mutex;

    let path = temp_db_path("snapshot-was-resumed");
    let access = make_access(AccessRole::Owner, None);
    let mut conn = open(&path).unwrap();
    seed_identity(&mut conn, &access);
    let s = &access.context;

    let snapshot_id = OperationId::try_from("019a1234-0000-7000-8000-000000000899".to_owned()).unwrap();
    let remove_op = "019a1234-0000-7000-8000-000000000891";
    let set_op = "019a1234-0000-7000-8000-000000000892";
    let remove_draft = serde_json::to_string(
        &crate::components::services::application::ServiceOfferPriceDraft {
            professional_id: PROF.into(),
            service_id: SERVICE.into(),
            amount: None,
            currency: None,
            removed: true,
        },
    )
    .unwrap();
    let set_draft = serde_json::to_string(
        &crate::components::services::application::ServiceOfferPriceDraft {
            professional_id: PROF.into(),
            service_id: SERVICE.into(),
            amount: Some("30.00".into()),
            currency: Some("USD".into()),
            removed: false,
        },
    )
    .unwrap();
    let window = SyncWindow {
        starts_at: "2026-11-23T00:00:00Z".into(),
        ends_at: "2027-06-22T00:00:00Z".into(),
        appointments_from: "2026-11-23".into(),
        appointments_until: "2027-06-22".into(),
        time_zone: "America/Caracas".into(),
    };
    let snapshot_scope = SnapshotScope {
        window,
        include_clinical: true,
        clinical_sections: vec![],
    };

    let tx = conn.transaction().unwrap();
    tx.execute(
        "INSERT INTO sync_snapshot_recovery
            (account_id,user_id,device_id,permission_epoch,snapshot_id,base_cursor,window,expires_at,item_count,next_page)
         VALUES (?1,?2,?3,?4,?5,'cursor-1',?6,'2027-01-01T00:00:00Z',0,1)",
        rusqlite::params![
            s.account_id.as_str(),
            s.user_id.as_str(),
            s.device_id.as_str(),
            s.permission_epoch,
            snapshot_id.as_str(),
            serde_json::to_string(&snapshot_scope).unwrap(),
        ],
    )
    .unwrap();
    for (op_id, action, draft) in [
        (remove_op, "RemoveServiceOfferPrice", remove_draft),
        (set_op, "SetServiceOfferPrice", set_draft),
    ] {
        tx.execute(
            "INSERT INTO sync_outbox
                (operation_id,contract_version,action,entity_type,entity_key,expected_version,payload,
                 status,attempts,created_at,account_id,user_id,device_id,permission_epoch,result)
             VALUES (?1,1,?2,'service_offer_price','{}',1,'{}',
                     'accepted',1,1,?3,?4,?5,?6,'{\"entityVersion\":1}')",
            rusqlite::params![
                op_id,
                action,
                s.account_id.as_str(),
                s.user_id.as_str(),
                s.device_id.as_str(),
                s.permission_epoch
            ],
        )
        .unwrap();
        tx.execute(
            "INSERT INTO service_offer_price_local
                (account_id,user_id,device_id,operation_id,professional_id,service_id,action,expected_version,payload,draft,created_at,updated_at)
             VALUES (?1,?2,?3,?4,?5,?6,?7,1,'{}',?8,1,1)",
            rusqlite::params![
                s.account_id.as_str(),
                s.user_id.as_str(),
                s.device_id.as_str(),
                op_id,
                PROF,
                SERVICE,
                action,
                draft
            ],
        )
        .unwrap();
    }
    tx.commit().unwrap();

    let recovery = load(&conn, s).unwrap().unwrap();
    let db = Mutex::new(conn);
    let http = APITransport::new(APIConfig::parse("http://127.0.0.1:1/").unwrap()).unwrap();
    let mgr = SnapshotRecovery {
        http: &http,
        database: &db,
    };

    // Resumed capture (run_after_snapshot = false): must NOT retire RemoveServiceOfferPrice yet
    // and must persist INSTALLED_PENDING_AFTER_SNAPSHOT in sync_snapshot_recovery.
    mgr.install_with_after_snapshot(s, &recovery, &ServicesProjector, false)
        .unwrap();
    {
        let c = db.lock().unwrap();
        let rem_left: i64 = c
            .query_row(
                "SELECT count(*) FROM service_offer_price_local WHERE operation_id=?1",
                [remove_op],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(rem_left, 1);
        assert_eq!(
            load(&c, s).unwrap().unwrap().next_page,
            crate::components::sync::snapshot::INSTALLED_PENDING_AFTER_SNAPSHOT
        );
        c.execute(
            "UPDATE sync_snapshot_recovery SET next_page=1 WHERE snapshot_id=?1",
            [snapshot_id.as_str()],
        )
        .unwrap();
    }

    // Fresh capture (run_after_snapshot = true): retires RemoveServiceOfferPrice atomically,
    // while leaving SetServiceOfferPrice untouched.
    mgr.install_with_after_snapshot(s, &recovery, &ServicesProjector, true)
        .unwrap();
    {
        let c = db.lock().unwrap();
        let rem_left: i64 = c
            .query_row(
                "SELECT count(*) FROM service_offer_price_local WHERE operation_id=?1",
                [remove_op],
                |r| r.get(0),
            )
            .unwrap();
        let set_left: i64 = c
            .query_row(
                "SELECT count(*) FROM service_offer_price_local WHERE operation_id=?1",
                [set_op],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(rem_left, 0);
        assert_eq!(set_left, 1);
        assert_eq!(
            load(&c, s).unwrap().unwrap().next_page,
            crate::components::sync::snapshot::INSTALLED
        );
    }

    drop(db);
    let _ = std::fs::remove_file(&path);
}

#[test]
fn resumed_snapshot_keeps_after_snapshot_pending_across_offline_catchup() {
    use crate::components::sync::{
        coordinator::{CycleOutcome, CycleTrigger, SyncCoordinator, SyncEngine},
        snapshot::{INSTALLED_PENDING_AFTER_SNAPSHOT, SnapshotScope, SyncWindow, load},
    };
    use crate::platform::test_api::TestApi;
    use crate::tests::components::sync::download_tests::{access as sync_access, credential};

    let path = temp_db_path("snapshot-resume-offline-catchup");
    let acc = make_access(AccessRole::Owner, None);
    let mut conn = open(&path).unwrap();
    seed_identity(&mut conn, &acc);
    let s = &acc.context;

    let snapshot_id = "019a1234-0000-7000-8000-000000000999";
    let remove_op = "019a1234-0000-7000-8000-000000000991";
    let set_op = "019a1234-0000-7000-8000-000000000992";
    let window = SyncWindow {
        starts_at: "2026-11-23T00:00:00Z".into(),
        ends_at: "2027-06-22T00:00:00Z".into(),
        appointments_from: "2026-11-23".into(),
        appointments_until: "2027-06-22".into(),
        time_zone: "America/Caracas".into(),
    };
    let snapshot_scope = SnapshotScope {
        window: window.clone(),
        include_clinical: true,
        clinical_sections: vec![],
    };
    let remove_draft = serde_json::to_string(
        &crate::components::services::application::ServiceOfferPriceDraft {
            professional_id: PROF.into(),
            service_id: SERVICE.into(),
            amount: None,
            currency: None,
            removed: true,
        },
    )
    .unwrap();
    let set_draft = serde_json::to_string(
        &crate::components::services::application::ServiceOfferPriceDraft {
            professional_id: PROF.into(),
            service_id: SERVICE.into(),
            amount: Some("30.00".into()),
            currency: Some("USD".into()),
            removed: false,
        },
    )
    .unwrap();

    let tx = conn.transaction().unwrap();
    tx.execute(
        "INSERT INTO sync_snapshot_recovery
            (account_id,user_id,device_id,permission_epoch,snapshot_id,base_cursor,window,expires_at,item_count,next_page)
         VALUES (?1,?2,?3,?4,?5,'resume-base',?6,'2027-01-01T00:00:00Z',0,1)",
        rusqlite::params![
            s.account_id.as_str(),
            s.user_id.as_str(),
            s.device_id.as_str(),
            s.permission_epoch,
            snapshot_id,
            serde_json::to_string(&snapshot_scope).unwrap(),
        ],
    )
    .unwrap();
    for (op_id, action, draft) in [
        (remove_op, "RemoveServiceOfferPrice", remove_draft),
        (set_op, "SetServiceOfferPrice", set_draft),
    ] {
        tx.execute(
            "INSERT INTO sync_outbox
                (operation_id,contract_version,action,entity_type,entity_key,expected_version,payload,
                 status,attempts,created_at,account_id,user_id,device_id,permission_epoch,result)
             VALUES (?1,1,?2,'service_offer_price','{}',1,'{}',
                     'accepted',1,1,?3,?4,?5,?6,'{\"entityVersion\":1}')",
            rusqlite::params![
                op_id,
                action,
                s.account_id.as_str(),
                s.user_id.as_str(),
                s.device_id.as_str(),
                s.permission_epoch
            ],
        )
        .unwrap();
        tx.execute(
            "INSERT INTO service_offer_price_local
                (account_id,user_id,device_id,operation_id,professional_id,service_id,action,expected_version,payload,draft,created_at,updated_at)
             VALUES (?1,?2,?3,?4,?5,?6,?7,1,'{}',?8,1,1)",
            rusqlite::params![
                s.account_id.as_str(),
                s.user_id.as_str(),
                s.device_id.as_str(),
                op_id,
                PROF,
                SERVICE,
                action,
                draft
            ],
        )
        .unwrap();
    }
    tx.commit().unwrap();

    let db = std::sync::Mutex::new(conn);
    let coordinator = SyncCoordinator::default();
    let snapshot_json = json!({
        "snapshotId": snapshot_id,
        "accountId": s.account_id,
        "contractVersion": 1,
        "modelRevision": "api-v1.3",
        "window": window,
        "baseCursor": "resume-base",
        "expiresAt": "2027-01-01T00:00:00Z",
        "itemCount": 0,
        "clinicalSections": []
    });

    tauri::async_runtime::block_on(async {
        // Cycle 1: resumed snapshot installs (deferring after_snapshot), DELETE succeeds,
        // then catch-up GET /sync/changes fails with 503. Recovery row must remain pending.
        let api1 = TestApi::new(4, move |request| {
            if request.contains("/access ") {
                (200, sync_access(1, "active"))
            } else if request.contains("/sync/changes?") && request.contains("cursor=resume-base") {
                (
                    503,
                    json!({"code":"SERVICE_UNAVAILABLE","message":"offline","details":[],"correlationId":OP_ID}),
                )
            } else if request.contains("/sync/changes?") {
                (200, json!({"groups":[],"nextCursor":"resume-base","hasMore":false}))
            } else if request.starts_with("DELETE ") {
                (204, serde_json::Value::Null)
            } else {
                (200, snapshot_json.clone())
            }
        });
        let cfg1 = APIConfig::parse(&api1.url).unwrap();
        let http1 = APITransport::new(APIConfig::parse(&api1.url).unwrap()).unwrap();
        let report1 = SyncEngine {
            coordinator: &coordinator,
            http: &http1,
            database: &db,
        }
        .run(
            &credential(&cfg1),
            s,
            CycleTrigger::Manual,
            &SystemClock,
            &UuidV7Generator,
            &ServicesProjector,
        )
        .await
        .unwrap();
        assert_eq!(report1.outcome, CycleOutcome::RetryWaiting);
        assert!(report1.status.snapshot_pending);
        let _ = api1.finish();

        {
            let c = db.lock().unwrap();
            assert_eq!(
                load(&c, s).unwrap().unwrap().next_page,
                INSTALLED_PENDING_AFTER_SNAPSHOT
            );
            let rem_left: i64 = c
                .query_row(
                    "SELECT count(*) FROM service_offer_price_local WHERE operation_id=?1",
                    [remove_op],
                    |r| r.get(0),
                )
                .unwrap();
            assert_eq!(rem_left, 1);
        }

        // Cycle 2: recovery row is still pending; DELETE returns 404 (already released),
        // catch-up finishes cleanly, after_snapshot runs, and control row is removed.
        let api2 = TestApi::new(4, |request| {
            if request.contains("/access ") {
                (200, sync_access(1, "active"))
            } else if request.starts_with("DELETE ") {
                (
                    404,
                    json!({"code":"NOT_FOUND","message":"gone","details":[],"correlationId":OP_ID}),
                )
            } else {
                (200, json!({"groups":[],"nextCursor":"resume-after","hasMore":false}))
            }
        });
        let cfg2 = APIConfig::parse(&api2.url).unwrap();
        let http2 = APITransport::new(APIConfig::parse(&api2.url).unwrap()).unwrap();
        let done = SyncEngine {
            coordinator: &coordinator,
            http: &http2,
            database: &db,
        }
        .run(
            &credential(&cfg2),
            s,
            CycleTrigger::Manual,
            &SystemClock,
            &UuidV7Generator,
            &ServicesProjector,
        )
        .await
        .unwrap();
        assert_eq!(done.outcome, CycleOutcome::Complete);
        assert!(!done.status.snapshot_pending);
        let _ = api2.finish();

        let c = db.lock().unwrap();
        assert!(load(&c, s).unwrap().is_none());
        let rem_left: i64 = c
            .query_row(
                "SELECT count(*) FROM service_offer_price_local WHERE operation_id=?1",
                [remove_op],
                |r| r.get(0),
            )
            .unwrap();
        let set_left: i64 = c
            .query_row(
                "SELECT count(*) FROM service_offer_price_local WHERE operation_id=?1",
                [set_op],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(rem_left, 0);
        assert_eq!(set_left, 1);
    });

    drop(db);
    let _ = std::fs::remove_file(&path);
}

#[test]
fn t22_validate_create_charge_and_sync_issue_resolution() {
    use crate::components::billing::{
        application::{resolve_sync_and_issue_version, validate_create_charge},
        domain::LocalChargeDraftView,
    };

    let valid = validate_create_charge(&CreateChargeDraftInput {
        patient_id: PATIENT.into(),
        appointment_id: None,
        encounter_id: None,
        service_id: Some(SERVICE.into()),
        description: Some("Consulta general".into()),
        amount: Some("45.5".into()),
        currency: Some("usd".into()),
        adjust_reason: Some("Tarifa especial".into()),
    })
    .unwrap();
    assert_eq!(valid.payload["amount"], "45.50");
    assert_eq!(valid.payload["currency"], "USD");
    assert_eq!(valid.payload["adjustReason"], "Tarifa especial");

    assert!(
        validate_create_charge(&CreateChargeDraftInput {
            patient_id: PATIENT.into(),
            appointment_id: None,
            encounter_id: None,
            service_id: None,
            description: Some("Sin monto".into()),
            amount: None,
            currency: None,
            adjust_reason: None,
        })
        .is_err()
    );

    let make_draft = |sync_status: &str, accepted_version: Option<i64>, review_code: Option<&str>| {
        LocalChargeDraftView {
            charge_id: CHARGE.into(),
            operation_id: OP_ID.into(),
            patient_id: PATIENT.into(),
            appointment_id: None,
            encounter_id: None,
            service_id: None,
            description: Some("Cargo".into()),
            amount: Some("10.00".into()),
            currency: Some("USD".into()),
            adjust_reason: Some("Motivo".into()),
            expected_version: 0,
            next_expected_version: 1,
            action: "CreatePatientCharge".into(),
            sync_status: sync_status.into(),
            accepted_version,
            review_code: review_code.map(str::to_owned),
            updated_at: 1,
        }
    };

    assert_eq!(
        resolve_sync_and_issue_version(Some(&make_draft("accepted", Some(3), None)), None).unwrap(),
        3
    );
    assert_eq!(
        resolve_sync_and_issue_version(
            Some(&make_draft("conflict", None, Some("VERSION_CONFLICT"))),
            Some(2),
        )
        .unwrap_err()
        .code,
        "VERSION_CONFLICT"
    );
    assert_eq!(
        resolve_sync_and_issue_version(Some(&make_draft("pending", None, None)), Some(2))
            .unwrap_err()
            .code,
        "SERVICE_UNAVAILABLE"
    );
    assert_eq!(resolve_sync_and_issue_version(None, Some(4)).unwrap(), 4);
    assert_eq!(
        resolve_sync_and_issue_version(None, None).unwrap_err().code,
        "VALIDATION_ERROR"
    );
}

#[test]
fn t22_create_and_issue_charge_sends_online_only_action_with_zero_version() {
    let body = json!({
        "correlationId": OP_ID,
        "results": [{
            "operationId": OP_ID,
            "status": "accepted",
            "entityVersion": 2,
            "state": null,
            "error": null,
            "originalResult": null
        }]
    });
    let server = LoopbackServer::serve(vec![(
        200,
        "application/json",
        serde_json::to_vec(&body).unwrap(),
    )]);
    let http = APITransport::new(server.config).unwrap();
    let token = Secret::new("tok".into()).unwrap();
    let op_id = OperationId::try_from(OP_ID.to_owned()).unwrap();
    let runtime = tokio::runtime::Runtime::new().unwrap();
    let result = runtime
        .block_on(
            OnlineBilling {
                http: &http,
                token: &token,
                scope: &scope(),
            }
            .create_and_issue_charge(
                CHARGE,
                json!({
                    "patientId": PATIENT,
                    "description": "Consulta inmediata",
                    "amount": "25.00",
                    "currency": "USD",
                    "adjustReason": "Cobro en taquilla"
                }),
                op_id,
            ),
        )
        .unwrap();
    assert_eq!(result.status, "accepted");
    assert_eq!(result.entity_version, Some(2));
    let requests = server.handle.join().unwrap();
    assert_eq!(requests.len(), 1);
    let raw = &requests[0];
    assert!(raw.contains("\"action\":\"CreateAndIssuePatientCharge\""), "{raw}");
    assert!(raw.contains("\"expectedVersion\":0"), "{raw}");
    assert!(raw.contains(&format!("\"entityKey\":\"{CHARGE}\"")), "{raw}");
}
