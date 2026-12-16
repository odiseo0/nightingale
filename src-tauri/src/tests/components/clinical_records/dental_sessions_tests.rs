use super::test_support::{Database, access};
use crate::components::clinical_records::{
    application::{ClinicalRecords, EditBase},
    dental_sessions::{
        DentalBranch, DentalLabOrder, DentalSessionNote, LabClinicalStage, LabOrderStatus,
        NewDentalLabOrder, NewDentalSessionNote,
    },
    domain::ClinicalDate,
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

    let mut records = ClinicalRecords {
        connection: &mut conn,
        access: &acc,
    };
    let projected_session: DentalSessionNote =
        serde_json::from_value(
            records
                .dental_session_note_view(remote_session)
                .unwrap()
                .visible()
                .cloned()
                .unwrap(),
        )
        .unwrap();
    assert_eq!(
        projected_session.created_at.as_deref(),
        Some("2026-12-14T10:15:00Z")
    );
    let projected_order: DentalLabOrder =
        serde_json::from_value(
            records
                .dental_lab_order_view(remote_order)
                .unwrap()
                .visible()
                .cloned()
                .unwrap(),
        )
        .unwrap();
    assert_eq!(
        projected_order.created_at.as_deref(),
        Some("2026-12-14T10:15:00Z")
    );

    // Offline validation parity: reject future sessionAt, sentDate > promisedDate, and terminal lab transitions.
    assert_eq!(
        records
            .record_dental_session_note(
                NewDentalSessionNote {
                    patient_id: patient.into(),
                    encounter_id: None,
                    care_plan_id: None,
                    session_at: "2099-01-01T10:00:00Z".into(),
                    branch: DentalBranch::Operative,
                    teeth_fdi: vec![11],
                    surfaces: None,
                    anesthesia_technique: None,
                    anesthetic_drug: None,
                    vasoconstrictor: None,
                    anesthesia_carpules: None,
                    isolation_kind: None,
                    adhesive_system: None,
                    resin_brand: None,
                    resin_shade: None,
                    canal_count: None,
                    working_length_mm: None,
                    reference_point: None,
                    master_apical_file: None,
                    irrigant: None,
                    obturation_or_medication: None,
                    extraction_complexity: None,
                    suture_material: None,
                    suture_removal_due_date: None,
                    implant_brand: None,
                    implant_diameter_mm: None,
                    implant_length_mm: None,
                    insertion_torque_ncm: None,
                    shade_guide: None,
                    cement_type: None,
                    post_op_bite_precaution: false,
                    post_op_extraction_care: false,
                    post_op_white_diet: false,
                    post_op_notes: None,
                    captured_at_local: None,
                },
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap_err()
            .code,
        "VALIDATION_ERROR"
    );
    assert_eq!(
        records
            .create_dental_lab_order(
                NewDentalLabOrder {
                    patient_id: patient.into(),
                    encounter_id: None,
                    care_plan_id: None,
                    appointment_id: None,
                    laboratory_name: "Lab B".into(),
                    work_type: "Corona".into(),
                    teeth_fdi: vec![16],
                    material: None,
                    shade_spec: None,
                    bite_registration_note: None,
                    clinical_stage: LabClinicalStage::StructureTryIn,
                    order_status: LabOrderStatus::Ordered,
                    sent_date: Some(ClinicalDate::parse("2026-12-20").unwrap()),
                    promised_date: Some(ClinicalDate::parse("2026-12-10").unwrap()),
                    received_date: None,
                    notes: None,
                },
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap_err()
            .code,
        "VALIDATION_ERROR"
    );
    records
        .update_dental_lab_order(
            remote_order,
            EditBase::Accepted(1),
            json!({ "orderStatus": "cemented" }),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap();
    let cemented_op = records
        .dental_lab_order_view(remote_order)
        .unwrap()
        .provisional
        .unwrap()
        .operation_id;
    assert_eq!(
        records
            .update_dental_lab_order(
                remote_order,
                EditBase::LocalOperation(OperationId::try_from(cemented_op).unwrap()),
                json!({ "orderStatus": "ordered" }),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap_err()
            .code,
        "INVALID_STATE_TRANSITION"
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

#[test]
fn all_clinical_ipc_commands_in_lib_are_registered_in_build_and_capabilities() {
    let lib_src = include_str!("../../../lib.rs");
    let build_src = include_str!("../../../../build.rs");
    let cap_json: serde_json::Value =
        serde_json::from_str(include_str!("../../../../capabilities/default.json")).unwrap();
    let permissions: Vec<String> = cap_json["permissions"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|v| v.as_str().map(str::to_owned))
        .collect();

    let start = lib_src
        .find("tauri::generate_handler!")
        .expect("generate_handler present in lib.rs");
    let tail = &lib_src[start..];
    let end = tail.find(']').expect("closing bracket of generate_handler");
    let handler_block = &tail[..end];

    let mut checked = 0usize;
    for raw_line in handler_block.lines() {
        let trimmed = raw_line.trim().trim_end_matches(',');
        let Some(cmd) = trimmed.rsplit("::").next() else {
            continue;
        };
        if !cmd.starts_with("clinical_") {
            continue;
        }
        checked += 1;
        assert!(
            build_src.contains(&format!("\"{cmd}\"")),
            "build.rs missing command {cmd}"
        );
        let allow_perm = format!("allow-{}", cmd.replace('_', "-"));
        assert!(
            permissions.iter().any(|p| p == &allow_perm),
            "capabilities/default.json missing {allow_perm}"
        );
    }
    assert!(checked > 20, "expected clinical_* commands in lib.rs, found {checked}");
}
