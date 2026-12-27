use super::test_support::{Database, access as full_access, with_level, without_permissions};
use crate::components::clinical_records::application::{
    ClinicalRecords, EditBase, Mutation, MutationOutcome, Section,
};
use crate::components::sync::domain::OperationStatus;
use crate::shared_kernel::id::OperationId;
use crate::shared_kernel::{SystemClock, UuidV7Generator};
use serde_json::json;

const ENTITY: &str = "019a1234-0000-7000-8000-000000000010";
const PATIENT: &str = "019a1234-0000-7000-8000-000000000011";

fn mutation(base: Option<EditBase>, draft: serde_json::Value) -> Mutation {
    Mutation {
        section: Section::Conditions,
        action: if base.is_some() {
            "UpdatePatientCondition"
        } else {
            "CreatePatientCondition"
        }
        .into(),
        entity_type: "patient_condition".into(),
        entity_id: ENTITY.into(),
        patient_id: Some(PATIENT.into()),
        review: None,
        depends_on: vec![],
        base,
        payload: json!({"patientId":PATIENT,"name":draft["name"]}),
        draft,
    }
}

#[test]
fn provisional_and_outbox_commit_survive_reopen_and_chain_successive_edits() {
    let db = Database::new();
    let mut connection = db.open();
    let access = full_access();
    let first = ClinicalRecords {
        connection: &mut connection,
        access: &access,
    }
    .mutate(
        mutation(None, json!({"name":"First","version":1})),
        &UuidV7Generator,
        &SystemClock,
    )
    .unwrap();
    let MutationOutcome::Saved { operation_id } = first else {
        panic!("expected save")
    };
    assert_eq!(
        connection
            .query_row("SELECT count(*) FROM sync_outbox", [], |row| row
                .get::<_, i64>(0))
            .unwrap(),
        1
    );
    assert_eq!(
        connection
            .query_row("SELECT count(*) FROM clinical_local", [], |row| row
                .get::<_, i64>(0))
            .unwrap(),
        1
    );
    let second = ClinicalRecords {
        connection: &mut connection,
        access: &access,
    }
    .mutate(
        mutation(
            Some(EditBase::LocalOperation(
                OperationId::try_from(operation_id.clone()).unwrap(),
            )),
            json!({"name":"Second","version":2}),
        ),
        &UuidV7Generator,
        &SystemClock,
    )
    .unwrap();
    assert!(matches!(second, MutationOutcome::Saved { .. }));
    drop(connection);

    let mut connection = db.open();
    let view = ClinicalRecords {
        connection: &mut connection,
        access: &access,
    }
    .read(Section::Conditions, ENTITY)
    .unwrap();
    assert_eq!(view.visible().unwrap()["name"], "Second");
    assert_eq!(view.operations.len(), 2);
    assert_eq!(view.operations[1].depends_on, vec![operation_id]);
    assert_eq!(view.operations[0].status, OperationStatus::Pending.as_str());
}

#[test]
fn no_changes_stale_bases_and_failed_dependencies_do_not_create_operations() {
    let db = Database::new();
    let mut connection = db.open();
    let access = full_access();
    let draft = json!({"name":"Same","version":1});
    let first = ClinicalRecords {
        connection: &mut connection,
        access: &access,
    }
    .mutate(
        mutation(None, draft.clone()),
        &UuidV7Generator,
        &SystemClock,
    )
    .unwrap();
    let MutationOutcome::Saved { operation_id } = first else {
        panic!("expected save")
    };
    let base = EditBase::LocalOperation(OperationId::try_from(operation_id).unwrap());
    assert_eq!(
        ClinicalRecords {
            connection: &mut connection,
            access: &access
        }
        .mutate(mutation(Some(base), draft), &UuidV7Generator, &SystemClock)
        .unwrap(),
        MutationOutcome::NoChanges
    );
    let error = ClinicalRecords {
        connection: &mut connection,
        access: &access,
    }
    .mutate(
        mutation(Some(EditBase::Accepted(1)), json!({"name":"Other"})),
        &UuidV7Generator,
        &SystemClock,
    )
    .unwrap_err();
    assert_eq!(error.code, "VERSION_CONFLICT");
    assert_eq!(
        connection
            .query_row("SELECT count(*) FROM sync_outbox", [], |row| row
                .get::<_, i64>(0))
            .unwrap(),
        1
    );
}

#[test]
fn permissions_and_failed_intent_insert_preserve_atomicity() {
    let db = Database::new();
    let mut connection = db.open();
    let denied_access = without_permissions(full_access());
    assert_eq!(
        ClinicalRecords {
            connection: &mut connection,
            access: &denied_access
        }
        .mutate(
            mutation(None, json!({"name":"Denied"})),
            &UuidV7Generator,
            &SystemClock
        )
        .unwrap_err()
        .code,
        "PERMISSION_DENIED"
    );

    let mut access = full_access();
    with_level(&mut access, "conditions", "read");
    assert_eq!(
        ClinicalRecords {
            connection: &mut connection,
            access: &access
        }
        .read(Section::Conditions, ENTITY)
        .unwrap()
        .accepted,
        None
    );
    assert_eq!(
        ClinicalRecords {
            connection: &mut connection,
            access: &access
        }
        .mutate(
            mutation(None, json!({"name":"Denied"})),
            &UuidV7Generator,
            &SystemClock
        )
        .unwrap_err()
        .code,
        "PERMISSION_DENIED"
    );

    let writable_access = full_access();
    connection.execute("CREATE TRIGGER reject_clinical_intent BEFORE INSERT ON clinical_local BEGIN SELECT RAISE(ABORT,'fixture'); END;", []).unwrap();
    assert!(
        ClinicalRecords {
            connection: &mut connection,
            access: &writable_access
        }
        .mutate(
            mutation(None, json!({"name":"Rollback"})),
            &UuidV7Generator,
            &SystemClock
        )
        .is_err()
    );
    assert_eq!(
        connection
            .query_row("SELECT count(*) FROM sync_outbox", [], |row| row
                .get::<_, i64>(0))
            .unwrap(),
        0
    );

    let mut missing_action_access = full_access();
    missing_action_access
        .allowed_actions
        .retain(|action| action != "CreatePatientCondition");
    assert_eq!(
        ClinicalRecords {
            connection: &mut connection,
            access: &missing_action_access,
        }
        .mutate(
            mutation(None, json!({"name":"MissingAction"})),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap_err()
        .code,
        "PERMISSION_DENIED"
    );
}

#[test]
fn mutation_outcome_serializes_operation_id_in_camel_case() {
    let saved = serde_json::to_value(MutationOutcome::Saved {
        operation_id: "019d0000-0000-7000-8000-000000000001".into(),
    })
    .unwrap();
    assert_eq!(
        saved,
        json!({ "saved": { "operationId": "019d0000-0000-7000-8000-000000000001" } })
    );
    assert_eq!(
        serde_json::to_value(MutationOutcome::NoChanges).unwrap(),
        json!("noChanges")
    );
}
