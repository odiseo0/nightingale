mod online_tests;

use crate::components::clinical_documents::{
    domain::{
        ClinicalDocumentState, CreateDiagnosticOrderDraftInput, CreatePrescriptionDraftInput,
        DiagnosticOrderItemInput, DocumentStatus, DocumentType, DoseBasisMode,
        PrescriptionItemInput, UpdateDiagnosticOrderDraftInput, UpdatePrescriptionDraftInput,
    },
    repository::{LocalDocumentRow, SqliteClinicalDocumentRepository},
};
use crate::platform::sqlite::open;
use crate::shared_kernel::id::OperationContext;
use serde_json::json;
use std::path::Path;

fn scope(account: &str, user: &str, device: &str) -> OperationContext {
    serde_json::from_value(json!({
        "accountId": account,
        "userId": user,
        "deviceId": device,
        "permissionEpoch": 1
    }))
    .unwrap()
}

fn sample_state(
    doc_id: &str,
    patient_id: &str,
    version: i64,
    status: DocumentStatus,
) -> ClinicalDocumentState {
    ClinicalDocumentState {
        id: doc_id.into(),
        account_id: "019a1234-0000-7000-8000-000000000001".into(),
        patient_id: patient_id.into(),
        document_type: DocumentType::Prescription,
        status,
        appointment_id: Some("019a1234-0000-7000-8000-000000000050".into()),
        encounter_id: None,
        professional_id: None,
        draft_author_user_id: "019a1234-0000-7000-8000-000000000002".into(),
        issued_by_user_id: None,
        document_number: None,
        issued_at: None,
        issued_date: None,
        issued_time_zone: None,
        general_instructions: Some("Tomar con agua".into()),
        safety_netting_notes: None,
        anticipatory_guidance_notes: None,
        clinical_reason: None,
        procedure_name: None,
        teeth_fdi: None,
        specific_risks: None,
        alternatives_discussed: None,
        schedule_profile: None,
        guardian_snapshot: None,
        vaccination_snapshot: None,
        medical_leave: None,
        medical_certificate: None,
        specialist_referral: None,
        header_snapshot: None,
        professional_snapshot: None,
        patient_snapshot: None,
        template_version: "1.0".into(),
        supersedes_document_id: None,
        superseded_by_document_id: None,
        voided_at: None,
        void_reason: None,
        prescription_items: vec![],
        diagnostic_order_items: vec![],
        artifacts: vec![],
        created_at: Some("2026-12-06T12:00:00Z".into()),
        updated_at: Some("2026-12-06T12:00:00Z".into()),
        version,
    }
}

#[test]
fn domain_validates_prescription_and_diagnostic_order_inputs() {
    let patient = "019a1234-0000-7000-8000-000000000010".to_owned();
    assert!(
        CreatePrescriptionDraftInput {
            patient_id: patient.clone(),
            appointment_id: None,
            encounter_id: None,
            items: vec![],
            general_instructions: None,
            safety_netting_notes: None,
            anticipatory_guidance_notes: None,
        }
        .validate()
        .is_err()
    );
    assert!(
        CreatePrescriptionDraftInput {
            patient_id: patient.clone(),
            appointment_id: None,
            encounter_id: None,
            items: vec![PrescriptionItemInput {
                medication_name: "   ".into(),
                dosage_instructions: "1 tab".into(),
                strength: None,
                dosage_form: None,
                route: None,
                frequency: None,
                duration: None,
                quantity: None,
                item_notes: None,
                weight_kg_basis: None,
                mg_per_kg_basis: None,
                dose_basis_mode: DoseBasisMode::PerDay,
                schedule_kind: Default::default(),
                condition_text: None,
                bottles_count: None,
            }],
            general_instructions: None,
            safety_netting_notes: None,
            anticipatory_guidance_notes: None,
        }
        .validate()
        .is_err()
    );
    assert!(
        UpdatePrescriptionDraftInput {
            appointment_id: None,
            encounter_id: None,
            items: None,
            general_instructions: None,
            safety_netting_notes: None,
            anticipatory_guidance_notes: None,
        }
        .validate()
        .is_err()
    );
    assert!(
        CreateDiagnosticOrderDraftInput {
            patient_id: patient.clone(),
            appointment_id: None,
            encounter_id: None,
            clinical_reason: "   ".into(),
            items: vec![DiagnosticOrderItemInput {
                exam_name: "Hematología".into(),
                item_notes: None,
            }],
            general_instructions: None,
        }
        .validate()
        .is_err()
    );
    assert!(
        UpdateDiagnosticOrderDraftInput {
            appointment_id: None,
            encounter_id: None,
            clinical_reason: None,
            items: None,
            general_instructions: Some(Some("Ayuno de 8 horas".into())),
        }
        .validate()
        .is_ok()
    );
}

#[test]
fn repository_enforces_scope_non_regression_and_local_preservation() {
    let mut connection = open(Path::new(":memory:")).unwrap();
    let scope_a = scope(
        "019a1234-0000-7000-8000-000000000001",
        "019a1234-0000-7000-8000-000000000002",
        "019a1234-0000-7000-8000-000000000003",
    );
    let scope_b = scope(
        "019a1234-0000-7000-8000-000000000009",
        "019a1234-0000-7000-8000-000000000002",
        "019a1234-0000-7000-8000-000000000003",
    );
    let doc_id = "019a1234-0000-7000-8000-000000000060";
    let patient_id = "019a1234-0000-7000-8000-000000000010";

    let tx = connection.transaction().unwrap();
    SqliteClinicalDocumentRepository::upsert_accepted(
        &tx,
        &scope_a,
        &sample_state(doc_id, patient_id, 2, DocumentStatus::Issued),
    )
    .unwrap();
    // Stale version 1 must not overwrite version 2.
    SqliteClinicalDocumentRepository::upsert_accepted(
        &tx,
        &scope_a,
        &sample_state(doc_id, patient_id, 1, DocumentStatus::Draft),
    )
    .unwrap();
    SqliteClinicalDocumentRepository::save_local(
        &tx,
        &scope_a,
        &LocalDocumentRow {
            operation_id: "019a1234-0000-7000-8000-000000000070".into(),
            document_id: doc_id.into(),
            patient_id: patient_id.into(),
            appointment_id: None,
            document_type: DocumentType::Prescription,
            action: "CreatePrescriptionDraft".into(),
            expected_version: 0,
            payload: json!({}),
            draft_state: sample_state(doc_id, patient_id, 1, DocumentStatus::Draft),
            created_at: 100,
        },
    )
    .unwrap();
    tx.commit().unwrap();

    let row = SqliteClinicalDocumentRepository::get_accepted(&connection, &scope_a, doc_id)
        .unwrap()
        .unwrap();
    assert_eq!(row.version, 2);
    assert_eq!(row.status, DocumentStatus::Issued);
    assert!(
        SqliteClinicalDocumentRepository::get_accepted(&connection, &scope_b, doc_id)
            .unwrap()
            .is_none()
    );
    assert_eq!(
        SqliteClinicalDocumentRepository::list_accepted_for_appointment(
            &connection,
            &scope_a,
            "019a1234-0000-7000-8000-000000000050"
        )
        .unwrap()
        .len(),
        1
    );

    let tx = connection.transaction().unwrap();
    SqliteClinicalDocumentRepository::reset_accepted(&tx, &scope_a).unwrap();
    tx.commit().unwrap();

    assert!(
        SqliteClinicalDocumentRepository::get_accepted(&connection, &scope_a, doc_id)
            .unwrap()
            .is_none()
    );
    assert_eq!(
        SqliteClinicalDocumentRepository::list_local_for_document(&connection, &scope_a, doc_id)
            .unwrap()
            .len(),
        1
    );
}

#[test]
fn projector_reconciles_accepted_draft_preserves_pending_and_gates_timeline() {
    use crate::components::{
        clinical_documents::adapters::projector::ClinicalDocumentProjector,
        clinical_records::application::ClinicalRecords,
        identity::domain::{
            AccessRole, AccessStatus, AccountAccess, ClinicalDocumentAccess,
            ClinicalDocumentPermissions,
        },
        sync::{
            adapters::remote_models::RemoteState,
            domain::RemoteItem,
            remote::{RemoteChange, RemoteProjector},
        },
    };

    let mut connection = open(Path::new(":memory:")).unwrap();
    let scope_a = scope(
        "019a1234-0000-7000-8000-000000000001",
        "019a1234-0000-7000-8000-000000000002",
        "019a1234-0000-7000-8000-000000000003",
    );
    let patient_id = "019a1234-0000-7000-8000-000000000010";
    let draft_id = "019a1234-0000-7000-8000-000000000061";
    let issued_id = "019a1234-0000-7000-8000-000000000062";
    let op_accepted = "019a1234-0000-7000-8000-000000000081";
    let op_pending = "019a1234-0000-7000-8000-000000000082";

    let tx = connection.transaction().unwrap();
    tx.execute(
        "INSERT INTO sync_outbox (operation_id, contract_version, action, entity_type, entity_key, expected_version, payload, occurred_at_local, status, attempts, created_at, account_id, user_id, device_id, permission_epoch, semantic_fingerprint, depends_on)
         VALUES (?1, 1, 'CreatePrescriptionDraft', 'clinical_document', ?2, 0, '{}', NULL, 'accepted', 1, 10, ?3, ?4, ?5, 1, 'fp1', '[]')",
        rusqlite::params![op_accepted, format!("\"{draft_id}\""), scope_a.account_id.as_str(), scope_a.user_id.as_str(), scope_a.device_id.as_str()],
    ).unwrap();
    tx.execute(
        "INSERT INTO sync_outbox (operation_id, contract_version, action, entity_type, entity_key, expected_version, payload, occurred_at_local, status, attempts, created_at, account_id, user_id, device_id, permission_epoch, semantic_fingerprint, depends_on)
         VALUES (?1, 1, 'UpdatePrescriptionDraft', 'clinical_document', ?2, 1, '{}', NULL, 'pending', 0, 20, ?3, ?4, ?5, 1, 'fp2', '[]')",
        rusqlite::params![op_pending, format!("\"{draft_id}\""), scope_a.account_id.as_str(), scope_a.user_id.as_str(), scope_a.device_id.as_str()],
    ).unwrap();
    for (op_id, exp) in [(op_accepted, 0), (op_pending, 1)] {
        SqliteClinicalDocumentRepository::save_local(
            &tx,
            &scope_a,
            &LocalDocumentRow {
                operation_id: op_id.into(),
                document_id: draft_id.into(),
                patient_id: patient_id.into(),
                appointment_id: None,
                document_type: DocumentType::Prescription,
                action: "CreatePrescriptionDraft".into(),
                expected_version: exp,
                payload: json!({}),
                draft_state: sample_state(draft_id, patient_id, 1, DocumentStatus::Draft),
                created_at: 100,
            },
        )
        .unwrap();
    }

    let remote_draft: RemoteState = serde_json::from_value(json!({
        "entityType": "clinical_document",
        "state": sample_state(draft_id, patient_id, 1, DocumentStatus::Draft)
    }))
    .unwrap();
    ClinicalDocumentProjector
        .project(
            &tx,
            &scope_a,
            &RemoteChange::Upsert {
                item: RemoteItem {
                    entity_type: "clinical_document".into(),
                    entity_key: json!(draft_id),
                    entity_version: 1,
                    state: json!({}),
                },
                state: Box::new(remote_draft),
            },
        )
        .unwrap();

    let mut issued_state = sample_state(issued_id, patient_id, 2, DocumentStatus::Issued);
    issued_state.document_number = Some("REC-2026-000002".into());
    issued_state.issued_at = Some("2026-12-06T12:30:00Z".into());
    issued_state.issued_date = Some("2026-12-06".into());
    let remote_issued: RemoteState = serde_json::from_value(json!({
        "entityType": "clinical_document",
        "state": issued_state
    }))
    .unwrap();
    ClinicalDocumentProjector
        .project(
            &tx,
            &scope_a,
            &RemoteChange::Upsert {
                item: RemoteItem {
                    entity_type: "clinical_document".into(),
                    entity_key: json!(issued_id),
                    entity_version: 2,
                    state: json!({}),
                },
                state: Box::new(remote_issued),
            },
        )
        .unwrap();
    tx.commit().unwrap();

    // Accepted operation with expected_version < 1 was reconciled; pending stays.
    let remaining =
        SqliteClinicalDocumentRepository::list_local_for_document(&connection, &scope_a, draft_id)
            .unwrap();
    assert_eq!(remaining.len(), 1);
    assert_eq!(remaining[0].operation_id, op_pending);

    let clinical_perms = serde_json::from_value(json!({
        "clinicalProfile":"none","conditions":"none","allergies":"none",
        "encounters":"none","notes":"none","measurements":"none",
        "immunizations":"none","antecedents":"none","carePlans":"none",
        "declaredMedications":"none","diagnosticReports":"none","specialtyTemplates":"none"
    }))
    .unwrap();
    let mut access = AccountAccess {
        context: scope_a.clone(),
        role: AccessRole::Assistant,
        status: AccessStatus::Active,
        allowed_actions: vec![],
        clinical_permissions: Some(clinical_perms),
        clinical_document_permissions: Some(ClinicalDocumentPermissions {
            clinical_documents_read: ClinicalDocumentAccess::None,
            clinical_documents_draft: ClinicalDocumentAccess::None,
        }),
        inventory_permissions: None,
        billing_permissions: None,
        checked_at_millis: 1,
    };

    // Denied when clinicalDocumentsRead == none.
    let denied_page = (ClinicalRecords {
        connection: &mut connection,
        access: &access,
    })
    .clinical_history(patient_id, None, 1, 50)
    .unwrap();
    assert_eq!(denied_page.total, 0);

    // Granted shows only issued/superseded/voided (excludes draft).
    access.clinical_document_permissions = Some(ClinicalDocumentPermissions {
        clinical_documents_read: ClinicalDocumentAccess::Granted,
        clinical_documents_draft: ClinicalDocumentAccess::None,
    });
    let granted_page = (ClinicalRecords {
        connection: &mut connection,
        access: &access,
    })
    .clinical_history(patient_id, None, 1, 50)
    .unwrap();
    assert_eq!(granted_page.total, 1);
    assert_eq!(granted_page.items[0].entity_type, "clinical_document");
    assert_eq!(granted_page.items[0].entity_id, issued_id);
    assert_eq!(granted_page.items[0].source_section, "clinical_document");
    assert_eq!(granted_page.items[0].record_status, "issued");
}

struct SeqId(std::sync::atomic::AtomicU16);

impl crate::shared_kernel::IdGenerator for SeqId {
    fn new_id(&self) -> uuid::Uuid {
        let next = self.0.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        let text = format!("019a1234-0000-7000-8000-{next:012x}");
        uuid::Uuid::parse_str(&text).unwrap()
    }
}

struct SeqClock;
impl crate::shared_kernel::Clock for SeqClock {
    fn now(&self) -> std::time::SystemTime {
        std::time::UNIX_EPOCH + std::time::Duration::from_secs(1_700_000_000)
    }
}

fn draft_access(
    scope_ctx: &OperationContext,
    role: crate::components::identity::domain::AccessRole,
    can_read: bool,
    can_draft: bool,
) -> crate::components::identity::domain::AccountAccess {
    use crate::components::identity::domain::{
        AccessStatus, AccountAccess, ClinicalDocumentAccess, ClinicalDocumentPermissions,
    };
    AccountAccess {
        context: scope_ctx.clone(),
        role,
        status: AccessStatus::Active,
        allowed_actions: if can_draft {
            vec![
                "CreatePrescriptionDraft".into(),
                "UpdatePrescriptionDraft".into(),
                "CreateDiagnosticOrderDraft".into(),
                "UpdateDiagnosticOrderDraft".into(),
            ]
        } else {
            vec![]
        },
        clinical_permissions: None,
        clinical_document_permissions: Some(ClinicalDocumentPermissions {
            clinical_documents_read: if can_read {
                ClinicalDocumentAccess::Granted
            } else {
                ClinicalDocumentAccess::None
            },
            clinical_documents_draft: if can_draft {
                ClinicalDocumentAccess::Granted
            } else {
                ClinicalDocumentAccess::None
            },
        }),
        inventory_permissions: None,
        billing_permissions: None,
        checked_at_millis: 1,
    }
}

#[test]
fn t05_local_drafts_create_update_chain_clear_filter_and_survive_reopen() {
    use crate::components::clinical_documents::{
        application::{
            drafts::{
                DraftEditBase, create_diagnostic_order_draft, create_prescription_draft,
                update_diagnostic_order_draft, update_prescription_draft,
            },
            queries::{get_document, list_documents},
        },
        domain::{
            CreateDiagnosticOrderDraftInput, CreatePrescriptionDraftInput,
            DiagnosticOrderItemInput, DocumentListFilter, PrescriptionItemInput,
            UpdateDiagnosticOrderDraftInput, UpdatePrescriptionDraftInput,
        },
    };
    use crate::components::identity::domain::AccessRole;
    use crate::shared_kernel::id::OperationId;

    let temp_dir = std::env::temp_dir().join(format!(
        "nightingale-cd-t05-{}",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    std::fs::create_dir_all(&temp_dir).unwrap();
    let db_path = temp_dir.join("documents.sqlite");

    let scope_a = scope(
        "019a1234-0000-7000-8000-000000000001",
        "019a1234-0000-7000-8000-000000000002",
        "019a1234-0000-7000-8000-000000000003",
    );
    let patient_id = "019a1234-0000-7000-8000-000000000010";
    let appointment_id = "019a1234-0000-7000-8000-000000000020";
    let ids = SeqId(std::sync::atomic::AtomicU16::new(100));
    let clock = SeqClock;
    let owner = draft_access(&scope_a, AccessRole::Owner, true, true);
    let read_only = draft_access(&scope_a, AccessRole::Assistant, true, false);
    let no_read = draft_access(&scope_a, AccessRole::Assistant, false, false);

    let (rx_doc_id, rx_op_1, order_doc_id) = {
        let mut connection = open(&db_path).unwrap();

        // Read-only assistant cannot create drafts.
        let denied = create_prescription_draft(
            &mut connection,
            &read_only,
            &ids,
            &clock,
            &CreatePrescriptionDraftInput {
                patient_id: patient_id.into(),
                appointment_id: None,
                encounter_id: None,
                items: vec![PrescriptionItemInput {
                    medication_name: "Amoxicilina".into(),
                    dosage_instructions: "500 mg cada 8 horas".into(),
                    strength: None,
                    dosage_form: None,
                    route: None,
                    frequency: None,
                    duration: None,
                    quantity: None,
                    item_notes: None,
                    weight_kg_basis: None,
                    mg_per_kg_basis: None,
                    dose_basis_mode: DoseBasisMode::PerDay,
                    schedule_kind: Default::default(),
                    condition_text: None,
                    bottles_count: None,
                }],
                general_instructions: None,
                safety_netting_notes: None,
                anticipatory_guidance_notes: None,
            },
        );
        assert_eq!(denied.unwrap_err().code, "PERMISSION_DENIED");

        let rx_saved = create_prescription_draft(
            &mut connection,
            &owner,
            &ids,
            &clock,
            &CreatePrescriptionDraftInput {
                patient_id: patient_id.into(),
                appointment_id: Some(appointment_id.into()),
                encounter_id: None,
                items: vec![PrescriptionItemInput {
                    medication_name: "Amoxicilina".into(),
                    dosage_instructions: "500 mg cada 8 horas".into(),
                    strength: Some("500 mg".into()),
                    dosage_form: None,
                    route: None,
                    frequency: None,
                    duration: None,
                    quantity: None,
                    item_notes: None,
                    weight_kg_basis: None,
                    mg_per_kg_basis: None,
                    dose_basis_mode: DoseBasisMode::PerDay,
                    schedule_kind: Default::default(),
                    condition_text: None,
                    bottles_count: None,
                }],
                general_instructions: Some("Tomar con alimentos".into()),
                safety_netting_notes: None,
                anticipatory_guidance_notes: None,
            },
        )
        .unwrap();
        assert_eq!(rx_saved.view.visible.status, DocumentStatus::Draft);
        assert!(rx_saved.view.has_pending_changes);
        assert_eq!(
            rx_saved.view.visible.appointment_id.as_deref(),
            Some(appointment_id)
        );
        assert_eq!(rx_saved.view.visible.prescription_items.len(), 1);
        assert_eq!(rx_saved.view.visible.prescription_items[0].position, 1);

        // Chained local update: clear appointmentId via JSON null while preserving generalInstructions.
        let patch: UpdatePrescriptionDraftInput =
            serde_json::from_value(json!({ "appointmentId": null })).unwrap();
        assert_eq!(patch.appointment_id, Some(None));
        assert_eq!(patch.general_instructions, None);

        let rx_updated = update_prescription_draft(
            &mut connection,
            &owner,
            &ids,
            &clock,
            &rx_saved.document_id,
            &DraftEditBase::LocalOperation(
                OperationId::try_from(rx_saved.operation_id.clone()).unwrap(),
            ),
            &patch,
        )
        .unwrap();
        assert_eq!(rx_updated.view.visible.appointment_id, None);
        assert_eq!(
            rx_updated.view.visible.general_instructions.as_deref(),
            Some("Tomar con alimentos")
        );
        let (chained_exp, chained_deps_json): (i64, String) = connection
            .query_row(
                "SELECT expected_version, depends_on FROM sync_outbox WHERE operation_id = ?1",
                rusqlite::params![rx_updated.operation_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap();
        assert_eq!(chained_exp, 1);
        let chained_deps: Vec<String> = serde_json::from_str(&chained_deps_json).unwrap();
        assert_eq!(chained_deps, vec![rx_saved.operation_id.clone()]);

        // Create and update a diagnostic order draft.
        let order_saved = create_diagnostic_order_draft(
            &mut connection,
            &owner,
            &ids,
            &clock,
            &CreateDiagnosticOrderDraftInput {
                patient_id: patient_id.into(),
                appointment_id: Some(appointment_id.into()),
                encounter_id: None,
                clinical_reason: "Control metabólico".into(),
                items: vec![DiagnosticOrderItemInput {
                    exam_name: "Perfil lipídico".into(),
                    item_notes: None,
                }],
                general_instructions: None,
            },
        )
        .unwrap();

        let order_patch: UpdateDiagnosticOrderDraftInput = serde_json::from_value(json!({
            "clinicalReason": "Control metabólico anual"
        }))
        .unwrap();
        let order_updated = update_diagnostic_order_draft(
            &mut connection,
            &owner,
            &ids,
            &clock,
            &order_saved.document_id,
            &DraftEditBase::LocalOperation(
                OperationId::try_from(order_saved.operation_id.clone()).unwrap(),
            ),
            &order_patch,
        )
        .unwrap();
        assert_eq!(
            order_updated.view.visible.clinical_reason.as_deref(),
            Some("Control metabólico anual")
        );

        (
            rx_saved.document_id,
            rx_updated.operation_id,
            order_saved.document_id,
        )
    };

    // Reopen SQLite file offline and verify state & filtering.
    let connection = open(&db_path).unwrap();
    assert_eq!(
        get_document(&connection, &no_read, &rx_doc_id)
            .unwrap_err()
            .code,
        "PERMISSION_DENIED"
    );

    let loaded_rx = get_document(&connection, &read_only, &rx_doc_id).unwrap();
    assert_eq!(loaded_rx.visible.appointment_id, None);
    assert_eq!(
        loaded_rx.provisional.as_ref().unwrap().operation_id,
        rx_op_1
    );

    let by_appointment = list_documents(
        &connection,
        &read_only,
        &DocumentListFilter {
            patient_id: Some(patient_id.into()),
            appointment_id: Some(appointment_id.into()),
            document_type: None,
            status: Some(DocumentStatus::Draft),
        },
    )
    .unwrap();
    assert_eq!(by_appointment.len(), 1);
    assert_eq!(by_appointment[0].document_id, order_doc_id);

    let by_type = list_documents(
        &connection,
        &read_only,
        &DocumentListFilter {
            patient_id: None,
            appointment_id: None,
            document_type: Some(DocumentType::Prescription),
            status: None,
        },
    )
    .unwrap();
    assert_eq!(by_type.len(), 1);
    assert_eq!(by_type[0].document_id, rx_doc_id);

    drop(connection);
    let _ = std::fs::remove_dir_all(&temp_dir);
}
