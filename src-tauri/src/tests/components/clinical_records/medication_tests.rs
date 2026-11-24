use super::test_support::*;
use crate::components::clinical_records::adapters::online::ClinicalOnline;
use crate::components::clinical_records::application::ClinicalRecords;
use crate::components::clinical_records::application::{EditBase, MutationOutcome, Section};
use crate::components::clinical_records::medication::{
    DeclaredMedicationReviewStatus, DeclaredMedicationSource, NewDeclaredMedication,
};
use crate::components::sync::remote::ChangeGroup;
use crate::components::sync::remote::{ChangeKind, EntityType, SyncChange, apply_groups};
use crate::platform::{config::APIConfig, http::APITransport, secrets::Secret, test_api::TestApi};
use crate::shared_kernel::{SystemClock, UuidV7Generator};
use rusqlite::params;
use serde_json::json;

fn new_medication(
    patient: &str,
    name: &str,
    source: DeclaredMedicationSource,
) -> NewDeclaredMedication {
    serde_json::from_value(json!({
        "patientId": patient,
        "medicationName": name,
        "sourceType": source,
        "startDate": "2026-11",
        "doseDescription": "Synthetic dose"
    }))
    .unwrap()
}

fn medication_view(
    connection: &rusqlite::Connection,
    id: &str,
) -> crate::components::sync::adapters::remote_models::DeclaredMedicationResponse {
    let state: String = connection
        .query_row(
            "SELECT state FROM clinical_declared_medication_view WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND entity_id=?4",
            params![scope().account_id.as_str(), scope().user_id.as_str(), scope().device_id.as_str(), id],
            |row| row.get(0),
        )
        .unwrap();
    serde_json::from_str(&state).unwrap()
}

#[test]
fn declared_medication_lifecycle_preserves_source_and_terminal_state() {
    let db = Database::new();
    let patient = "019a1234-0000-7000-8000-000000000010";
    let id = {
        let mut connection = db.open();
        let mut records = ClinicalRecords {
            connection: &mut connection,
            access: &access(),
        };
        let outcome = records
            .create_declared_medication(
                new_medication(
                    patient,
                    "Synthetic medication",
                    DeclaredMedicationSource::Caregiver,
                ),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap();
        let id = match outcome {
            MutationOutcome::Saved { .. } => {
                let stored: String = connection
                    .query_row(
                        "SELECT entity_id FROM clinical_local WHERE entity_type='declared_medication'",
                        [],
                        |row| row.get(0),
                    )
                    .unwrap();
                crate::shared_kernel::id::canonical_uuid_v7(&stored).unwrap();
                stored
            }
            _ => panic!("declare must save"),
        };

        // Review is its own empty-payload action and preserves the source.
        let draft: serde_json::Value = connection
            .query_row(
                "SELECT draft FROM clinical_local WHERE entity_type='declared_medication'",
                [],
                |row| row.get::<_, String>(0),
            )
            .unwrap()
            .parse()
            .unwrap();
        assert_eq!(draft["reviewStatus"], json!("declared"));
        assert_eq!(draft["sourceType"], json!("caregiver"));
        drop(connection);
        id
    };

    let mut connection = db.open();
    let mut records = ClinicalRecords {
        connection: &mut connection,
        access: &access(),
    };
    let view = records.read(Section::DeclaredMedications, &id).unwrap();
    let provisional = view.provisional.unwrap();
    assert_eq!(provisional.expected_version, 0);

    let outcome = records
        .review_declared_medication(
            &id,
            EditBase::LocalOperation(
                crate::shared_kernel::id::OperationId::try_from(provisional.operation_id).unwrap(),
            ),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap();
    assert!(matches!(outcome, MutationOutcome::Saved { .. }));
    let view = records.read(Section::DeclaredMedications, &id).unwrap();
    let draft = view.provisional.as_ref().unwrap().state.clone();
    assert_eq!(draft["reviewStatus"], json!("reviewed"));
    assert_eq!(draft["sourceType"], json!("caregiver"));
    assert_eq!(draft["reviewedByUserId"], json!(scope().user_id.as_str()));

    // Re-reviewing the same state is NO_CHANGES.
    let outcome = records
        .review_declared_medication(
            &id,
            EditBase::LocalOperation(
                crate::shared_kernel::id::OperationId::try_from(
                    view.provisional.unwrap().operation_id,
                )
                .unwrap(),
            ),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap();
    assert!(matches!(outcome, MutationOutcome::NoChanges));
    drop(connection);

    // Entered-in-error is terminal and distinct from any other state.
    let mut connection = db.open();
    let mut records = ClinicalRecords {
        connection: &mut connection,
        access: &access(),
    };
    let view = records.read(Section::DeclaredMedications, &id).unwrap();
    let outcome = records
        .invalidate_declared_medication(
            &id,
            EditBase::LocalOperation(
                crate::shared_kernel::id::OperationId::try_from(
                    view.provisional.unwrap().operation_id,
                )
                .unwrap(),
            ),
            Some("Synthetic invalidation".into()),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap();
    assert!(matches!(outcome, MutationOutcome::Saved { .. }));
    let view = records.read(Section::DeclaredMedications, &id).unwrap();
    assert_eq!(
        view.provisional.as_ref().unwrap().state["recordStatus"],
        json!("entered-in-error")
    );
    let outcome = records
        .review_declared_medication(
            &id,
            EditBase::LocalOperation(
                crate::shared_kernel::id::OperationId::try_from(
                    view.provisional.unwrap().operation_id,
                )
                .unwrap(),
            ),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap_err();
    assert_eq!(outcome.code, "INVALID_STATE_TRANSITION");
    drop(connection);
}

#[test]
fn declared_medication_updates_apply_patch_tri_state_and_no_changes() {
    let db = Database::new();
    let patient = "019a1234-0000-7000-8000-000000000010";
    let id = {
        let mut connection = db.open();
        let mut records = ClinicalRecords {
            connection: &mut connection,
            access: &access(),
        };
        records
            .create_declared_medication(
                new_medication(
                    patient,
                    "Synthetic medication",
                    DeclaredMedicationSource::Patient,
                ),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap();
        let stored: String = connection
            .query_row(
                "SELECT entity_id FROM clinical_local WHERE entity_type='declared_medication'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        crate::shared_kernel::id::canonical_uuid_v7(&stored).unwrap();
        stored
    };

    let mut connection = db.open();
    let mut records = ClinicalRecords {
        connection: &mut connection,
        access: &access(),
    };
    // Unknown fields fail.
    let outcome = records
        .update_declared_medication(
            &id,
            EditBase::LocalOperation(
                crate::shared_kernel::id::OperationId::try_from(id.clone()).unwrap(),
            ),
            json!({"unexpected": true}),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap_err();
    assert_eq!(outcome.code, "VALIDATION_ERROR");

    // Empty patches fail.
    let outcome = records
        .update_declared_medication(
            &id,
            EditBase::LocalOperation(
                crate::shared_kernel::id::OperationId::try_from(id.clone()).unwrap(),
            ),
            json!({}),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap_err();
    assert_eq!(outcome.code, "VALIDATION_ERROR");

    // Null clears a nullable field; a real edit persists with its base.
    let provisional_id = records
        .read(Section::DeclaredMedications, &id)
        .unwrap()
        .provisional
        .unwrap()
        .operation_id;
    let outcome = records
        .update_declared_medication(
            &id,
            EditBase::LocalOperation(
                crate::shared_kernel::id::OperationId::try_from(provisional_id).unwrap(),
            ),
            json!({"doseDescription": null, "medicationName": "Synthetic updated"}),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap();
    assert!(matches!(outcome, MutationOutcome::Saved { .. }));
    let view = records.read(Section::DeclaredMedications, &id).unwrap();
    let draft = view.provisional.unwrap().state;
    assert_eq!(draft["medicationName"], json!("Synthetic updated"));
    assert!(draft["doseDescription"].is_null());
    assert_eq!(draft["sourceType"], json!("patient"));
    drop(connection);
}

#[test]
fn declared_medication_permissions_none_read_read_write_and_filters() {
    let db = Database::new();
    let patient = "019a1234-0000-7000-8000-000000000010";
    let id = {
        let mut connection = db.open();
        let mut records = ClinicalRecords {
            connection: &mut connection,
            access: &access(),
        };
        records
            .create_declared_medication(
                new_medication(
                    patient,
                    "Synthetic medication",
                    DeclaredMedicationSource::Document,
                ),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap();
        let stored: String = connection
            .query_row(
                "SELECT entity_id FROM clinical_local WHERE entity_type='declared_medication'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        stored
    };

    // Read level can list and read but not write.
    let mut denied = access();
    {
        let permissions = denied.clinical_permissions.as_mut().unwrap();
        permissions.declared_medications = serde_json::from_value(json!("read")).unwrap();
    }
    let mut connection = db.open();
    let records = ClinicalRecords {
        connection: &mut connection,
        access: &denied,
    };
    let list = records
        .list_declared_medications(
            patient,
            None,
            None,
            Some(DeclaredMedicationSource::Document),
        )
        .unwrap();
    assert_eq!(list.len(), 1);
    let list = records
        .list_declared_medications(patient, None, None, Some(DeclaredMedicationSource::Patient))
        .unwrap();
    assert!(list.is_empty());
    assert!(records.read(Section::DeclaredMedications, &id).is_ok());
    drop(connection);

    let mut connection = db.open();
    let mut records = ClinicalRecords {
        connection: &mut connection,
        access: &denied,
    };
    let outcome = records
        .update_declared_medication(
            &id,
            EditBase::LocalOperation(
                crate::shared_kernel::id::OperationId::try_from(id.clone()).unwrap(),
            ),
            json!({"medicationName": "Nope"}),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap_err();
    assert_eq!(outcome.code, "PERMISSION_DENIED");
    drop(connection);

    // None level cannot read at all.
    let mut none = access();
    {
        let permissions = none.clinical_permissions.as_mut().unwrap();
        permissions.declared_medications = serde_json::from_value(json!("none")).unwrap();
    }
    let mut connection = db.open();
    let records = ClinicalRecords {
        connection: &mut connection,
        access: &none,
    };
    assert!(
        records
            .list_declared_medications(patient, None, None, None)
            .is_err()
    );
}

#[test]
fn declared_medication_remote_list_uses_contract_filters_and_pagination() {
    tauri::async_runtime::block_on(async {
        let access = access();
        let secret = Secret::new("synthetic".into()).unwrap();
        let api = TestApi::new(3, |request| {
            assert!(request.starts_with("GET "));
            if request.contains("/declared-medications?") {
                assert!(request.contains("recordStatus=valid"));
                assert!(request.contains("reviewStatus=declared"));
                assert!(request.contains("sourceType=document"));
                assert!(request.contains("page=2"));
                assert!(request.contains("shows=50"));
            } else if request
                .contains("/declared-medications/019a1234-0000-7000-8000-000000000011/history")
            {
                // History keeps its own route with no filter params.
            } else {
                assert!(request.contains(
                    "/patients/019a1234-0000-7000-8000-000000000010/declared-medications/019a1234-0000-7000-8000-000000000011 "
                ));
            }
            (200, json!({"items":[],"total":0}))
        });
        let http = APITransport::new(APIConfig::parse(&api.url).unwrap()).unwrap();
        let online = ClinicalOnline {
            http: &http,
            token: &secret,
            access: &access,
        };
        online
            .declared_medication_list(
                "019a1234-0000-7000-8000-000000000010",
                Some(json!("valid")),
                Some(json!("declared")),
                Some(json!("document")),
                2,
                50,
            )
            .await
            .unwrap();
        online
            .detail(
                Section::DeclaredMedications,
                "019a1234-0000-7000-8000-000000000010",
                Some("019a1234-0000-7000-8000-000000000011"),
            )
            .await
            .unwrap();
        online
            .history(
                Section::DeclaredMedications,
                "019a1234-0000-7000-8000-000000000010",
                "019a1234-0000-7000-8000-000000000011",
            )
            .await
            .unwrap();
        api.finish();

        // Pagination bounds are enforced before any request.
        let api = TestApi::new(0, |_| (200, json!({})));
        let http = APITransport::new(APIConfig::parse(&api.url).unwrap()).unwrap();
        let online = ClinicalOnline {
            http: &http,
            token: &secret,
            access: &access,
        };
        assert!(
            online
                .declared_medication_list(
                    "019a1234-0000-7000-8000-000000000010",
                    None,
                    None,
                    None,
                    0,
                    100,
                )
                .await
                .is_err()
        );
        assert!(
            online
                .declared_medication_list(
                    "019a1234-0000-7000-8000-000000000010",
                    None,
                    None,
                    None,
                    1,
                    501,
                )
                .await
                .is_err()
        );
        assert!(
            online
                .declared_medication_list(
                    "019a1234-0000-7000-8000-000000000010",
                    None,
                    None,
                    None,
                    1,
                    500,
                )
                .await
                .is_err(),
            "zero-request server must stay untouched"
        );
    });
}

#[test]
fn declared_medication_projection_reconciles_provisional_after_receipt() {
    let db = Database::new();
    let patient = "019a1234-0000-7000-8000-000000000010";
    let id = "019a1234-0000-7000-8000-0000000000d1";
    {
        let mut connection = db.open();
        let mut records = ClinicalRecords {
            connection: &mut connection,
            access: &access(),
        };
        records
            .create_declared_medication(
                new_medication(
                    patient,
                    "Synthetic medication",
                    DeclaredMedicationSource::Patient,
                ),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap();
        drop(connection);
    }

    let group = ChangeGroup {
        group_id: crate::shared_kernel::id::OperationId::try_from(
            "019a1234-0000-7000-8000-0000000000a1".to_owned(),
        )
        .unwrap(),
        operation_id: crate::shared_kernel::id::OperationId::try_from(
            "019a1234-0000-7000-8000-0000000000a1".to_owned(),
        )
        .unwrap(),
        accepted_at: "2026-11-20T12:00:00Z".into(),
        changes: vec![SyncChange {
            entity_type: EntityType::DeclaredMedication,
            entity_key: json!(id),
            entity_version: 1,
            change_kind: ChangeKind::Upsert,
            state: json!({
                "medicationId": id, "patientId": patient, "medicationName": "Synthetic medication",
                "sourceType": "patient", "encounterId": null, "reviewStatus": "declared",
                "reviewedAt": null, "reviewedByUserId": null, "recordStatus": "valid",
                "correctionReason": null, "capturedAtLocal": null, "doseDescription": "Synthetic dose",
                "endDate": null, "frequencyDescription": null, "prescriberName": null,
                "routeDescription": null, "startDate": "2026-11",
                "createdAt": "2026-11-20T12:00:00Z", "updatedAt": "2026-11-20T12:00:00Z", "version": 1
            }),
        }],
    };

    let mut connection = db.open();
    apply_groups(
        &mut connection,
        &scope(),
        &[group],
        &crate::components::clinical_records::adapters::projector::ClinicalProjector,
    )
    .unwrap();
    let accepted = medication_view(&connection, id);
    assert_eq!(accepted.version, 1);
    assert_eq!(
        accepted.review_status,
        DeclaredMedicationReviewStatus::Declared
    );
    drop(connection);

    // Receipt + accepted view at the confirmed version retire the provisional.
    let mut connection = db.open();
    let outcome: String = connection
        .query_row(
            "SELECT operation_id FROM clinical_local WHERE entity_type='declared_medication'",
            [],
            |row| row.get(0),
        )
        .unwrap();
    let operation = crate::shared_kernel::id::OperationId::try_from(outcome).unwrap();
    let tx = connection.transaction().unwrap();
    tx.execute(
        "UPDATE sync_outbox SET status='accepted', result=?1 WHERE operation_id=?2 AND account_id=?3 AND user_id=?4 AND device_id=?5",
        params![
            json!({"status":"accepted","entityVersion":1,"state":null,"error":null}).to_string(),
            operation.as_str(),
            scope().account_id.as_str(),
            scope().user_id.as_str(),
            scope().device_id.as_str()
        ],
    )
    .unwrap();
    tx.commit().unwrap();
    drop(connection);

    let mut connection = db.open();
    let records = ClinicalRecords {
        connection: &mut connection,
        access: &access(),
    };
    let view = records.read(Section::DeclaredMedications, id).unwrap();
    assert!(
        view.provisional.is_none(),
        "receipt plus accepted view retire the provisional"
    );
    assert_eq!(view.accepted.unwrap().version, 1);
}
