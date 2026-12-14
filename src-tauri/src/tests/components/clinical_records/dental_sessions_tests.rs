use super::test_support::{Database, access};
use crate::components::clinical_records::{
    application::{ClinicalRecords, EditBase},
    dental_sessions::{
        DentalBranch, DentalLabOrder, DentalSessionNote, LabClinicalStage, LabOrderStatus,
        NewDentalLabOrder, NewDentalSessionNote,
    },
};
use crate::components::identity::domain::{AccountAccess, ClinicalLevel};
use crate::components::sync::remote::{
    ChangeGroup, ChangeKind, EntityType, SyncChange, apply_groups,
};
use crate::shared_kernel::{SystemClock, UuidV7Generator, id::OperationId};
use rusqlite::params;
use serde_json::json;

fn with_records<T>(
    access: &AccountAccess,
    db: &Database,
    work: impl FnOnce(&mut ClinicalRecords<'_>) -> T,
) -> T {
    let mut connection = db.open();
    let mut records = ClinicalRecords {
        connection: &mut connection,
        access,
    };
    work(&mut records)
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
    let operation_id: String = db
        .open()
        .query_row(
            "SELECT operation_id FROM clinical_local WHERE entity_type=?1 AND entity_id=?2 ORDER BY created_at DESC LIMIT 1",
            params![entity_type, id],
            |row| row.get(0),
        )
        .unwrap();
    EditBase::LocalOperation(OperationId::try_from(operation_id).unwrap())
}

#[test]
fn dental_session_notes_and_lab_orders_persist_offline_and_stay_isolated() {
    let db = Database::new();
    let acc = access();
    let patient = "019a1234-0000-7000-8000-000000000010";

    // Endodontics technical session note.
    let session_input = serde_json::from_value::<NewDentalSessionNote>(json!({
        "patientId": patient,
        "encounterId": null,
        "carePlanId": null,
        "sessionAt": "2026-12-14T10:00:00Z",
        "branch": "endodontics",
        "teethFdi": [16],
        "surfaces": ["oclusal"],
        "anesthesiaTechnique": "Infiltrativa",
        "anestheticDrug": "Lidocaína 2%",
        "vasoconstrictor": "Epinefrina 1:100.000",
        "anesthesiaCarpules": "1.5",
        "isolationKind": "absolute_rubber_dam",
        "canalCount": 3,
        "workingLengthMm": "21.5",
        "referencePoint": "Cúspide MV",
        "masterApicalFile": "30/.04",
        "irrigant": "NaOCl 2.5%",
        "obturationOrMedication": "Hidróxido de calcio",
        "postOpBitePrecaution": true,
        "postOpNotes": "Evitar masticación dura 48h"
    }))
    .unwrap();
    with_records(&acc, &db, |records| {
        records
            .record_dental_session_note(session_input, &UuidV7Generator, &SystemClock)
            .unwrap();
    });
    let session_id = local_id(&db, "dental_session_note");

    // Reopen check + update.
    let base = provisional_base(&db, "dental_session_note", &session_id);
    with_records(&acc, &db, |records| {
        records
            .update_dental_session_note(
                &session_id,
                base,
                json!({"obturationOrMedication": "Gutapercha termoplastificada"}),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap();
    });
    let view = with_records(&acc, &db, |records| {
        records.dental_session_note_view(&session_id).unwrap()
    });
    let note: DentalSessionNote = serde_json::from_value(view.visible().unwrap().clone()).unwrap();
    assert_eq!(note.branch, DentalBranch::Endodontics);
    assert_eq!(note.canal_count, Some(3));
    assert_eq!(
        note.obturation_or_medication.as_deref(),
        Some("Gutapercha termoplastificada")
    );

    // Lab order create & stage/status update.
    let lab_input = serde_json::from_value::<NewDentalLabOrder>(json!({
        "patientId": patient,
        "encounterId": null,
        "carePlanId": null,
        "appointmentId": null,
        "laboratoryName": "Lab Cerámica Andina",
        "workType": "Corona zirconia monolítica",
        "teethFdi": [16],
        "material": "Zirconia multicapa",
        "shadeSpec": "A2",
        "promisedDate": "2026-12-22"
    }))
    .unwrap();
    with_records(&acc, &db, |records| {
        records
            .create_dental_lab_order(lab_input, &UuidV7Generator, &SystemClock)
            .unwrap();
    });
    let order_id = local_id(&db, "dental_lab_order");
    let lab_base = provisional_base(&db, "dental_lab_order", &order_id);
    with_records(&acc, &db, |records| {
        records
            .update_dental_lab_order(
                &order_id,
                lab_base,
                json!({
                    "clinicalStage": "esthetic_try_in",
                    "orderStatus": "received_from_lab"
                }),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap();
    });
    let order_view = with_records(&acc, &db, |records| {
        records.dental_lab_order_view(&order_id).unwrap()
    });
    let order: DentalLabOrder =
        serde_json::from_value(order_view.visible().unwrap().clone()).unwrap();
    assert_eq!(order.clinical_stage, LabClinicalStage::EstheticTryIn);
    assert_eq!(order.order_status, LabOrderStatus::ReceivedFromLab);

    // Neither session notes nor lab orders touch appointment_history_view.
    let history_count: i64 = db
        .open()
        .query_row("SELECT count(*) FROM appointment_history_view", [], |r| {
            r.get(0)
        })
        .unwrap();
    assert_eq!(history_count, 0);

    // Remote sync projection for session note and lab order.
    let remote_session = "019a1234-0000-7000-8000-0000000000ba";
    let remote_order = "019a1234-0000-7000-8000-0000000000bb";
    let scope = acc.context.clone();
    let mut conn = db.open();
    apply_groups(
        &mut conn,
        &scope,
        &[ChangeGroup {
            group_id: OperationId::try_from("019a1234-0000-7000-8000-0000000000bc".to_owned())
                .unwrap(),
            operation_id: OperationId::try_from("019a1234-0000-7000-8000-0000000000bd".to_owned())
                .unwrap(),
            accepted_at: "2026-12-14T10:15:00Z".into(),
            changes: vec![
                SyncChange {
                    entity_type: EntityType::DentalSessionNote,
                    entity_key: json!(remote_session),
                    entity_version: 1,
                    change_kind: ChangeKind::Upsert,
                    state: json!({
                        "sessionId": remote_session,
                        "patientId": patient,
                        "encounterId": null,
                        "carePlanId": null,
                        "sessionAt": "2026-12-14T10:10:00Z",
                        "branch": "operative",
                        "teethFdi": [11],
                        "surfaces": ["mesial"],
                        "postOpBitePrecaution": false,
                        "postOpExtractionCare": false,
                        "postOpWhiteDiet": false,
                        "recordStatus": "valid",
                        "correctionReason": null,
                        "createdAt": "2026-12-14T10:15:00Z",
                        "updatedAt": "2026-12-14T10:15:00Z",
                        "version": 1
                    }),
                },
                SyncChange {
                    entity_type: EntityType::DentalLabOrder,
                    entity_key: json!(remote_order),
                    entity_version: 1,
                    change_kind: ChangeKind::Upsert,
                    state: json!({
                        "orderId": remote_order,
                        "patientId": patient,
                        "encounterId": null,
                        "carePlanId": null,
                        "appointmentId": null,
                        "laboratoryName": "Lab Central",
                        "workType": "Férula oclusal",
                        "teethFdi": [16, 26],
                        "clinicalStage": "structure_try_in",
                        "orderStatus": "sent_to_lab",
                        "recordStatus": "valid",
                        "correctionReason": null,
                        "createdAt": "2026-12-14T10:15:00Z",
                        "updatedAt": "2026-12-14T10:15:00Z",
                        "version": 1
                    }),
                },
            ],
        }],
        &crate::components::clinical_records::adapters::projector::ClinicalProjector,
    )
    .unwrap();

    let records = ClinicalRecords {
        connection: &mut conn,
        access: &acc,
    };
    assert!(
        records
            .dental_session_note_view(remote_session)
            .unwrap()
            .visible()
            .is_some()
    );
    assert!(
        records
            .dental_lab_order_view(remote_order)
            .unwrap()
            .visible()
            .is_some()
    );

    // Permission check.
    let mut denied = acc.clone();
    denied
        .clinical_permissions
        .as_mut()
        .unwrap()
        .specialty_templates = ClinicalLevel::None;
    assert_eq!(
        with_records(&denied, &db, |r| r
            .list_dental_session_notes(patient, None, None)
            .unwrap_err())
        .code,
        "PERMISSION_DENIED"
    );
}
