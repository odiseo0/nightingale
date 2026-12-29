use super::test_support::Database;
use crate::components::clinical_records::{
    NewEncounter,
    adapters::projector::ClinicalProjector,
    application::{ClinicalRecords, EditBase, MutationOutcome, Section},
    domain::SourceType,
    encounter_addendum::NewEncounterAddendum,
};
use crate::components::identity::{
    domain::{AccessRole, AccessStatus, AccountAccess},
    repository::{AccessStore, SqliteAccessStore},
};
use crate::components::sync::domain::RemoteItem;
use crate::components::sync::remote::{EntityType, RemoteChange, RemoteProjector};
use crate::shared_kernel::{SystemClock, UuidV7Generator, id::OperationContext, id::OperationId};
use crate::tests::components::sync::contract_tests::check as check_schema;
use rusqlite::params;
use serde_json::{Value, json};

const ACCOUNT: &str = "019a1234-0000-7000-8000-000000000001";
const OWNER: &str = "019a1234-0000-7000-8000-000000000002";
const ASSISTANT: &str = "019a1234-0000-7000-8000-000000000009";
const DEVICE: &str = "019a1234-0000-7000-8000-000000000003";
const PATIENT: &str = "019a1234-0000-7000-8000-000000000011";
const OTHER_PATIENT: &str = "019a1234-0000-7000-8000-000000000012";
const PROF: &str = "019a1234-0000-7000-8000-000000000008";

fn scope(user_id: &str) -> OperationContext {
    serde_json::from_value(json!({
        "accountId": ACCOUNT,
        "userId": user_id,
        "deviceId": DEVICE,
        "permissionEpoch": 1
    }))
    .unwrap()
}

fn access(role: AccessRole, user_id: &str) -> AccountAccess {
    let mut allowed = super::test_support::offline_clinical_actions();
    for action in ["ClosePatientEncounter", "AddPatientEncounterAddendum"] {
        if !allowed.iter().any(|a| a == action) {
            allowed.push(action.to_owned());
        }
    }
    AccountAccess {
        context: scope(user_id),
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
        clinical_document_permissions: None,
        inventory_permissions: None,
        billing_permissions: None,
        checked_at_millis: 1,
    }
}

fn seed(conn: &rusqlite::Connection, acc: &AccountAccess, modules_json: &str) {
    let s = &acc.context;
    conn.execute(
        "INSERT OR REPLACE INTO account_view (account_id,user_id,device_id,display_name,time_zone,location_name,location_address,location_city,location_state,location_country,no_show_grace_minutes,reminders_enabled,reminder_include_appointment_link,status,enabled_specialty_modules,version,updated_at)
         VALUES (?1,?2,?3,'Consultorio T12','America/Caracas','Sede','Dir','Caracas','DC','VE',15,1,0,'active',?4,1,'2026-12-29T00:00:00Z')",
        params![s.account_id.as_str(), s.user_id.as_str(), s.device_id.as_str(), modules_json],
    )
    .unwrap();
    for pat in [PATIENT, OTHER_PATIENT] {
        conn.execute(
            "INSERT OR REPLACE INTO patient_profile_view (account_id,user_id,device_id,patient_id,full_name,birth_date,phone_code,phone,identification_basis,completion_status,status,created_at,updated_at,version,home_address,medical_record_number)
             VALUES (?1,?2,?3,?4,'Paciente Demo','1990-02-01','+58','4140000000','own_document','complete','active',NULL,NULL,1,'Caracas','HC-000020')",
            params![s.account_id.as_str(), s.user_id.as_str(), s.device_id.as_str(), pat],
        )
        .unwrap();
    }
    conn.execute(
        "INSERT OR REPLACE INTO professional_view (account_id,user_id,device_id,professional_id,professional_user_id,public_name,status,version)
         VALUES (?1,?2,?3,?4,?2,'Dr. Titular','active',1)",
        params![s.account_id.as_str(), s.user_id.as_str(), s.device_id.as_str(), PROF],
    )
    .unwrap();
    let tx = conn.unchecked_transaction().unwrap();
    SqliteAccessStore.save_access(&tx, acc).unwrap();
    tx.commit().unwrap();
}

fn new_encounter(patient_id: &str, confidential: bool) -> NewEncounter {
    NewEncounter {
        patient_id: patient_id.into(),
        appointment_id: None,
        attending_professional_id: PROF.into(),
        assistant_user_id: None,
        occurred_at: Some("2026-12-20T12:00:00Z".into()),
        ended_at: None,
        captured_at_local: Some("2026-12-20T12:00:00Z".into()),
        reason: Some("Control anual".into()),
        reason_source_type: SourceType::Patient,
        history_present_illness: Some("Asintomático".into()),
        findings: None,
        assessment: Some("Estable".into()),
        indications: Some("Hidratación".into()),
        encounter_kind: None,
        informant_contact_id: None,
        ice_ideas: None,
        ice_concerns: None,
        ice_expectations: None,
        why_now_note: None,
        socrates_summary: None,
        is_adolescent_confidential: confidential,
    }
}

fn accepted_ops_schema() -> Value {
    serde_json::from_str(include_str!(
        "../../../../../docs/contracts/api-v1/accepted-operations.schema.json"
    ))
    .unwrap()
}

fn outbox_envelope(conn: &rusqlite::Connection, op_id: &str) -> Value {
    let (operation_id, contract_version, action, entity_key, expected_version, payload, depends_on, occurred_at_local): (
        String,
        i64,
        String,
        String,
        i64,
        String,
        String,
        Option<String>,
    ) = conn
        .query_row(
            "SELECT operation_id, contract_version, action, entity_key, expected_version, payload, depends_on, occurred_at_local
               FROM sync_outbox
              WHERE operation_id=?1",
            params![op_id],
            |r| {
                Ok((
                    r.get(0)?,
                    r.get(1)?,
                    r.get(2)?,
                    r.get(3)?,
                    r.get(4)?,
                    r.get(5)?,
                    r.get(6)?,
                    r.get(7)?,
                ))
            },
        )
        .unwrap();
    let mut env = json!({
        "operationId": operation_id,
        "contractVersion": contract_version,
        "action": action,
        "entityKey": serde_json::from_str::<Value>(&entity_key).unwrap_or(Value::String(entity_key)),
        "expectedVersion": expected_version,
        "payload": serde_json::from_str::<Value>(&payload).unwrap(),
        "dependsOn": serde_json::from_str::<Value>(&depends_on).unwrap(),
    });
    if let Some(occ) = occurred_at_local {
        env["occurredAtLocal"] = Value::String(occ);
    }
    env
}

#[test]
fn close_encounter_enforces_owner_state_and_matches_contract_schema() {
    let db = Database::new();
    let mut conn = db.open();
    let owner_acc = access(AccessRole::Owner, OWNER);
    seed(&conn, &owner_acc, "[]");
    let schema = accepted_ops_schema();

    let (enc_id, create_op) = {
        let mut records = ClinicalRecords {
            connection: &mut conn,
            access: &owner_acc,
        };
        let out = records
            .create_encounter(
                new_encounter(PATIENT, false),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap();
        let MutationOutcome::Saved { operation_id } = out else {
            panic!("expected saved");
        };
        let list = records.list(Section::Encounters, PATIENT).unwrap();
        let eid = list[0].visible().unwrap()["encounterId"]
            .as_str()
            .unwrap()
            .to_owned();
        (eid, operation_id)
    };

    // Assistant cannot close an encounter.
    let assistant_acc = access(AccessRole::Assistant, ASSISTANT);
    {
        let mut records = ClinicalRecords {
            connection: &mut conn,
            access: &assistant_acc,
        };
        let err = records
            .close_encounter(
                &enc_id,
                EditBase::LocalOperation(OperationId::try_from(create_op.clone()).unwrap()),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap_err();
        assert_eq!(err.code, "PERMISSION_DENIED");
    }

    // Cannot add addendum before closing (D62).
    {
        let mut records = ClinicalRecords {
            connection: &mut conn,
            access: &owner_acc,
        };
        let err = records
            .add_encounter_addendum(
                NewEncounterAddendum {
                    patient_id: PATIENT.into(),
                    encounter_id: enc_id.clone(),
                    body: "Nota tardía antes de cierre".into(),
                    captured_at_local: None,
                },
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap_err();
        assert_eq!(err.code, "INVALID_STATE_TRANSITION");
    }

    // Owner closes provisional encounter; chains dependsOn and emits empty payload {}.
    let close_op = {
        let mut records = ClinicalRecords {
            connection: &mut conn,
            access: &owner_acc,
        };
        let out = records
            .close_encounter(
                &enc_id,
                EditBase::LocalOperation(OperationId::try_from(create_op.clone()).unwrap()),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap();
        let MutationOutcome::Saved { operation_id } = out else {
            panic!("expected saved");
        };
        let view = records.read(Section::Encounters, &enc_id).unwrap();
        let st = view.visible().unwrap();
        assert_eq!(st["clinicalLockStatus"], "closed");
        assert!(st["closedAt"].as_str().is_some());
        assert_eq!(st["closedByUserId"], OWNER);
        operation_id
    };

    let close_env = outbox_envelope(&conn, &close_op);
    assert_eq!(close_env["action"], "ClosePatientEncounter");
    assert_eq!(close_env["payload"], json!({}));
    assert_eq!(close_env["dependsOn"], json!([create_op]));
    check_schema(&schema, &schema, &close_env, "ClosePatientEncounter").unwrap();

    // Double close rejected with ENCOUNTER_CLOSED.
    {
        let mut records = ClinicalRecords {
            connection: &mut conn,
            access: &owner_acc,
        };
        let err = records
            .close_encounter(
                &enc_id,
                EditBase::LocalOperation(OperationId::try_from(close_op.clone()).unwrap()),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap_err();
        assert_eq!(err.code, "ENCOUNTER_CLOSED");
    }

    // Addendum on closed provisional encounter chains dependsOn -> close_op.
    let addendum_op = {
        let mut records = ClinicalRecords {
            connection: &mut conn,
            access: &owner_acc,
        };
        let err_empty = records
            .add_encounter_addendum(
                NewEncounterAddendum {
                    patient_id: PATIENT.into(),
                    encounter_id: enc_id.clone(),
                    body: "   ".into(),
                    captured_at_local: None,
                },
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap_err();
        assert_eq!(err_empty.code, "VALIDATION_ERROR");

        let err_long = records
            .add_encounter_addendum(
                NewEncounterAddendum {
                    patient_id: PATIENT.into(),
                    encounter_id: enc_id.clone(),
                    body: "a".repeat(4001),
                    captured_at_local: None,
                },
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap_err();
        assert_eq!(err_long.code, "VALIDATION_ERROR");

        let err_wrong_pat = records
            .add_encounter_addendum(
                NewEncounterAddendum {
                    patient_id: OTHER_PATIENT.into(),
                    encounter_id: enc_id.clone(),
                    body: "Paciente equivocado".into(),
                    captured_at_local: None,
                },
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap_err();
        assert_eq!(err_wrong_pat.code, "NOT_FOUND");

        let out = records
            .add_encounter_addendum(
                NewEncounterAddendum {
                    patient_id: PATIENT.into(),
                    encounter_id: enc_id.clone(),
                    body: "  Aclaratoria posterior al cierre.  ".into(),
                    captured_at_local: Some("2026-12-20T14:00:00Z".into()),
                },
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap();
        let MutationOutcome::Saved { operation_id } = out else {
            panic!("expected saved");
        };
        let list = records
            .list_encounter_addenda(PATIENT, Some(&enc_id), false)
            .unwrap();
        assert_eq!(list.len(), 1);
        let st = list[0].visible().unwrap();
        assert_eq!(st["body"], "Aclaratoria posterior al cierre.");
        assert_eq!(st["isAdolescentConfidential"], false);

        let history = records
            .clinical_history(PATIENT, Some(&[Section::Encounters]), 1, 50)
            .unwrap();
        let addendum_entry = history
            .items
            .iter()
            .find(|item| item.entity_type == "clinical_encounter_addendum")
            .expect("expected addendum in clinical_history");
        assert_eq!(addendum_entry.date_precision.as_deref(), Some("instant"));
        let linked = crate::components::clinical_records::adapters::outbound::linked_non_confidential_child_types(
            records.connection,
            &records.access.context,
            &enc_id,
        )
        .unwrap();
        assert!(linked.contains(&"clinical_encounter_addenda"));
        operation_id
    };

    let add_env = outbox_envelope(&conn, &addendum_op);
    assert_eq!(add_env["action"], "AddPatientEncounterAddendum");
    assert_eq!(add_env["dependsOn"], json!([close_op]));
    check_schema(&schema, &schema, &add_env, "AddPatientEncounterAddendum").unwrap();

    // Invalidating closed encounter requires reason and hides addenda when include_invalidated = false.
    {
        let mut records = ClinicalRecords {
            connection: &mut conn,
            access: &owner_acc,
        };
        let no_reason = records
            .invalidate_encounter(
                &enc_id,
                EditBase::LocalOperation(OperationId::try_from(close_op.clone()).unwrap()),
                Some("   ".into()),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap_err();
        assert_eq!(no_reason.code, "VALIDATION_ERROR");

        let inv_out = records
            .invalidate_encounter(
                &enc_id,
                EditBase::LocalOperation(OperationId::try_from(close_op).unwrap()),
                Some("Duplicada".into()),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap();
        assert!(matches!(inv_out, MutationOutcome::Saved { .. }));

        let hidden = records
            .list_encounter_addenda(PATIENT, Some(&enc_id), false)
            .unwrap();
        assert!(hidden.is_empty());

        let shown = records
            .list_encounter_addenda(PATIENT, Some(&enc_id), true)
            .unwrap();
        assert_eq!(shown.len(), 1);
    }
}

#[test]
fn addenda_inherit_lopnna_confidentiality_and_project_remote_changes() {
    let db = Database::new();
    let mut conn = db.open();
    let owner_acc = access(AccessRole::Owner, OWNER);
    seed(&conn, &owner_acc, "[\"adolescent_medicine\"]");

    let (enc_id, close_op, add_id) = {
        let mut records = ClinicalRecords {
            connection: &mut conn,
            access: &owner_acc,
        };
        let MutationOutcome::Saved {
            operation_id: create_op,
        } = records
            .create_encounter(new_encounter(PATIENT, true), &UuidV7Generator, &SystemClock)
            .unwrap()
        else {
            panic!("expected saved");
        };
        let enc_id = records.list(Section::Encounters, PATIENT).unwrap()[0]
            .visible()
            .unwrap()["encounterId"]
            .as_str()
            .unwrap()
            .to_owned();
        let MutationOutcome::Saved {
            operation_id: close_op,
        } = records
            .close_encounter(
                &enc_id,
                EditBase::LocalOperation(OperationId::try_from(create_op).unwrap()),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap()
        else {
            panic!("expected saved");
        };
        records
            .add_encounter_addendum(
                NewEncounterAddendum {
                    patient_id: PATIENT.into(),
                    encounter_id: enc_id.clone(),
                    body: "Adenda confidencial".into(),
                    captured_at_local: None,
                },
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap();
        let add_id = records
            .list_encounter_addenda(PATIENT, Some(&enc_id), false)
            .unwrap()[0]
            .visible()
            .unwrap()["addendumId"]
            .as_str()
            .unwrap()
            .to_owned();
        (enc_id, close_op, add_id)
    };

    // Assistant under same owner scope cannot see confidential addendum.
    let mut assistant_same_scope = access(AccessRole::Assistant, OWNER);
    assistant_same_scope.context = scope(OWNER);
    {
        let records = ClinicalRecords {
            connection: &mut conn,
            access: &assistant_same_scope,
        };
        assert!(
            records
                .list_encounter_addenda(PATIENT, Some(&enc_id), false)
                .unwrap()
                .is_empty()
        );
        assert_eq!(
            records.encounter_addendum_view(&add_id).unwrap_err().code,
            "NOT_FOUND"
        );
    }

    // Remote upsert + remove + reset purge confirmed clinical_local addendum.
    let remote_add_id = "019a1234-0000-7000-8000-000000000901";
    let remote_state = json!({
        "addendumId": remote_add_id,
        "encounterId": enc_id,
        "patientId": PATIENT,
        "authorUserId": OWNER,
        "body": "Adenda sincronizada",
        "capturedAtLocal": null,
        "isAdolescentConfidential": false,
        "createdAt": "2026-12-20T15:00:00Z",
        "version": 1
    });
    let item = RemoteItem {
        entity_type: "clinical_encounter_addendum".into(),
        entity_key: json!(remote_add_id),
        entity_version: 1,
        state: remote_state.clone(),
    };
    let parsed_state = serde_json::from_value(json!({
        "entityType": "clinical_encounter_addendum",
        "state": remote_state
    }))
    .unwrap();
    let tx = conn.transaction().unwrap();
    ClinicalProjector
        .project(
            &tx,
            &scope(OWNER),
            &RemoteChange::Upsert {
                item,
                state: Box::new(parsed_state),
            },
        )
        .unwrap();
    tx.commit().unwrap();

    let count_after_upsert: i64 = conn
        .query_row(
            "SELECT count(*) FROM clinical_encounter_addendum_view WHERE entity_id=?1",
            params![remote_add_id],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(count_after_upsert, 1);

    let tx = conn.transaction().unwrap();
    ClinicalProjector
        .project(
            &tx,
            &scope(OWNER),
            &RemoteChange::Remove {
                entity_type: EntityType::ClinicalEncounterAddendum,
                key: json!(add_id),
            },
        )
        .unwrap();
    tx.commit().unwrap();

    let remaining_local: i64 = conn
        .query_row(
            "SELECT count(*) FROM clinical_local WHERE entity_type='clinical_encounter_addendum' AND entity_id=?1",
            params![add_id],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(remaining_local, 0);

    // Reset clears addendum view.
    let tx = conn.transaction().unwrap();
    ClinicalProjector.reset(&tx, &scope(OWNER)).unwrap();
    tx.commit().unwrap();
    let after_reset: i64 = conn
        .query_row(
            "SELECT count(*) FROM clinical_encounter_addendum_view",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(after_reset, 0);
    let _ = close_op;
}

#[test]
fn close_encounter_denies_owner_without_active_linked_professional() {
    let db = Database::new();
    let mut conn = db.open();
    let owner_acc = access(AccessRole::Owner, OWNER);
    seed(&conn, &owner_acc, "[]");
    let enc_id = {
        let mut records = ClinicalRecords {
            connection: &mut conn,
            access: &owner_acc,
        };
        records
            .create_encounter(
                new_encounter(PATIENT, false),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap();
        let list = records.list(Section::Encounters, PATIENT).unwrap();
        list[0].visible().unwrap()["encounterId"]
            .as_str()
            .unwrap()
            .to_owned()
    };
    let create_op: String = conn
        .query_row(
            "SELECT operation_id FROM sync_outbox WHERE action='CreatePatientEncounter' LIMIT 1",
            [],
            |r| r.get(0),
        )
        .unwrap();
    conn.execute(
        "UPDATE professional_view SET status='inactive' WHERE professional_id=?1",
        params![PROF],
    )
    .unwrap();
    let mut records = ClinicalRecords {
        connection: &mut conn,
        access: &owner_acc,
    };
    let err = records
        .close_encounter(
            &enc_id,
            EditBase::LocalOperation(OperationId::try_from(create_op).unwrap()),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap_err();
    assert_eq!(err.code, "PERMISSION_DENIED");
}
