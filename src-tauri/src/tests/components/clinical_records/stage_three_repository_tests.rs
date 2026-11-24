use super::test_support::{Database, scope};
use crate::components::clinical_records::adapters::outbound::{
    StageThreeIdentity, accepted_template, list_stage_three_ids, list_templates,
    remove_stage_three, stage_three_view, upsert_stage_three,
};
use crate::components::clinical_records::adapters::projector::ClinicalProjector;
use crate::components::sync::remote::RemoteProjector;
use crate::shared_kernel::id::OperationContext;
use rusqlite::params;
use serde_json::json;

fn other_scope() -> OperationContext {
    serde_json::from_value(json!({
        "accountId":"019a1234-0000-7000-8000-000000000001",
        "userId":"019a1234-0000-7000-8000-000000000002",
        "deviceId":"019a1234-0000-7000-8000-000000000009",
        "permissionEpoch":1
    }))
    .unwrap()
}

fn upsert(
    db: &Database,
    view_entity: &str,
    identity: StageThreeIdentity,
    parents: &[(&'static str, String)],
    state: serde_json::Value,
    version: i64,
) {
    let mut connection = db.open();
    let tx = connection.transaction().unwrap();
    upsert_stage_three(
        &tx,
        &scope(),
        stage_three_view(view_entity).unwrap(),
        identity,
        parents,
        &state,
        version,
    )
    .unwrap_or_else(|error| panic!("{view_entity}: {error:?}"));
    tx.commit().unwrap();
}

#[test]
fn stage_three_views_roundtrip_replay_and_never_regress() {
    let db = Database::new();
    let patient = "019a1234-0000-7000-8000-000000000010";
    let entity = "019a1234-0000-7000-8000-000000000020";
    let plan = "019a1234-0000-7000-8000-000000000030";

    for (entity_type, parents) in [
        ("declared_medication", vec![]),
        ("care_plan", vec![]),
        ("care_plan_goal", vec![("plan_id", plan.to_owned())]),
        ("care_plan_action", vec![("plan_id", plan.to_owned())]),
        ("care_plan_review", vec![("plan_id", plan.to_owned())]),
        ("diagnostic_report", vec![]),
        (
            "diagnostic_report_result",
            vec![("report_id", entity.to_owned())],
        ),
        ("report_attachment", vec![("report_id", entity.to_owned())]),
        (
            "specialty_record",
            vec![
                (
                    "template_id",
                    "019a1234-0000-7000-8000-000000000040".to_owned(),
                ),
                ("template_version", "1".to_owned()),
            ],
        ),
        ("dental_finding", vec![]),
        ("dental_treatment", vec![("finding_id", entity.to_owned())]),
    ] {
        upsert(
            &db,
            entity_type,
            StageThreeIdentity::PatientOwned {
                entity_id: entity,
                patient_id: patient,
            },
            &parents,
            json!({"synthetic":entity_type,"version":3}),
            3,
        );
        // A replayed or older change never regresses the accepted view.
        upsert(
            &db,
            entity_type,
            StageThreeIdentity::PatientOwned {
                entity_id: entity,
                patient_id: patient,
            },
            &parents,
            json!({"synthetic":"stale","version":2}),
            2,
        );
        upsert(
            &db,
            entity_type,
            StageThreeIdentity::PatientOwned {
                entity_id: entity,
                patient_id: patient,
            },
            &parents,
            json!({"synthetic":entity_type,"version":3}),
            3,
        );

        let connection = db.open();
        let view = stage_three_view(entity_type).unwrap();
        let row: (String, i64) = connection
            .query_row(
                &format!(
                    "SELECT state, version FROM {} WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND entity_id=?4",
                    view.table
                ),
                params![
                    scope().account_id.as_str(),
                    scope().user_id.as_str(),
                    scope().device_id.as_str(),
                    entity
                ],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .unwrap();
        assert_eq!(row.1, 3, "{entity_type} keeps the newest version");
        assert_eq!(
            row.0,
            json!({"synthetic":entity_type,"version":3}).to_string()
        );
        drop(connection);
    }

    // Composite template identity keeps every version, retired ones included.
    let template = "019a1234-0000-7000-8000-000000000040";
    for version in [1, 2] {
        upsert(
            &db,
            "specialty_template",
            StageThreeIdentity::Template {
                template_id: template,
                template_version: version,
            },
            &[],
            json!({"synthetic":"template","version":version}),
            version,
        );
    }
    let connection = db.open();
    let accepted = accepted_template(&connection, &scope(), template, 1)
        .unwrap()
        .unwrap();
    assert_eq!(accepted.version, 1);
    assert_eq!(
        list_templates(&connection, &scope()).unwrap(),
        vec![(template.to_owned(), 1), (template.to_owned(), 2)]
    );
    drop(connection);

    // remove uses the composite key and leaves other versions intact.
    let mut connection = db.open();
    let tx = connection.transaction().unwrap();
    remove_stage_three(
        &tx,
        &scope(),
        stage_three_view("specialty_template").unwrap(),
        StageThreeIdentity::Template {
            template_id: template,
            template_version: 1,
        },
    )
    .unwrap();
    tx.commit().unwrap();
    drop(connection);
    let connection = db.open();
    assert!(
        accepted_template(&connection, &scope(), template, 1)
            .unwrap()
            .is_none()
    );
    assert!(
        accepted_template(&connection, &scope(), template, 2)
            .unwrap()
            .is_some()
    );
}

#[test]
fn stage_three_lists_merge_accepted_and_local_by_parent_and_scope() {
    let db = Database::new();
    let patient = "019a1234-0000-7000-8000-000000000010";
    let other_patient = "019a1234-0000-7000-8000-000000000011";
    let plan_a = "019a1234-0000-7000-8000-000000000030";
    let plan_b = "019a1234-0000-7000-8000-000000000031";
    let goal_a = "019a1234-0000-7000-8000-0000000000a1";
    let goal_b = "019a1234-0000-7000-8000-0000000000a2";

    for (goal, plan) in [(goal_a, plan_a), (goal_b, plan_b)] {
        upsert(
            &db,
            "care_plan_goal",
            StageThreeIdentity::PatientOwned {
                entity_id: goal,
                patient_id: patient,
            },
            &[("plan_id", plan.to_owned())],
            json!({"synthetic":"goal"}),
            1,
        );
    }

    let connection = db.open();
    // A provisional intention for plan A merges into the same list.
    connection
        .execute(
            "INSERT INTO clinical_local (account_id,user_id,device_id,operation_id,entity_type,entity_id,patient_id,action,expected_version,base_operation_id,depends_on,payload,draft,created_at)
             VALUES (?1,?2,?3,'op-local','care_plan_goal','goal-local','p1','AddCarePlanGoal',0,NULL,'[]','{\"planId\":\"030\"}','{}',1)",
            params![
                scope().account_id.as_str(),
                scope().user_id.as_str(),
                scope().device_id.as_str()
            ],
        )
        .unwrap();
    drop(connection);

    let connection = db.open();
    let view = stage_three_view("care_plan_goal").unwrap();
    let plan_a_ids = list_stage_three_ids(
        &connection,
        &scope(),
        view,
        Some(patient),
        Some(("planId", plan_a)),
    )
    .unwrap();
    assert_eq!(plan_a_ids, vec![goal_a.to_owned()]);
    let plan_b_ids = list_stage_three_ids(
        &connection,
        &scope(),
        view,
        Some(patient),
        Some(("planId", plan_b)),
    )
    .unwrap();
    assert_eq!(plan_b_ids, vec![goal_b.to_owned()]);

    // The local row only matches its own parent and patient.
    let ids = list_stage_three_ids(
        &connection,
        &scope(),
        view,
        Some("p1"),
        Some(("planId", "030")),
    )
    .unwrap();
    assert_eq!(ids, vec!["goal-local".to_owned()]);
    let no_parent = list_stage_three_ids(&connection, &scope(), view, Some(patient), None).unwrap();
    assert_eq!(no_parent.len(), 2);

    // Another patient or scope sees nothing of this data.
    assert!(
        list_stage_three_ids(&connection, &scope(), view, Some(other_patient), None)
            .unwrap()
            .is_empty()
    );
    assert!(
        list_stage_three_ids(&connection, &other_scope(), view, Some(patient), None)
            .unwrap()
            .is_empty()
    );

    // Unknown parents and columns are rejected, never interpolated.
    assert!(
        list_stage_three_ids(
            &connection,
            &scope(),
            view,
            Some(patient),
            Some(("reportId", plan_a))
        )
        .is_err()
    );
    drop(connection);

    let mut connection = db.open();
    let tx = connection.transaction().unwrap();
    assert!(
        upsert_stage_three(
            &tx,
            &scope(),
            view,
            StageThreeIdentity::PatientOwned {
                entity_id: goal_a,
                patient_id: patient,
            },
            &[("unknown_column", "x".to_owned())],
            &json!({}),
            9,
        )
        .is_err(),
        "parent columns outside the view definition are rejected"
    );
}

#[test]
fn stage_three_projector_resets_only_own_scope() {
    let db = Database::new();
    upsert(
        &db,
        "care_plan",
        StageThreeIdentity::PatientOwned {
            entity_id: "019a1234-0000-7000-8000-000000000020",
            patient_id: "019a1234-0000-7000-8000-000000000010",
        },
        &[],
        json!({"synthetic":"plan"}),
        1,
    );

    let other = Database::new();
    {
        let mut connection = other.open();
        let tx = connection.transaction().unwrap();
        upsert_stage_three(
            &tx,
            &other_scope(),
            stage_three_view("care_plan").unwrap(),
            StageThreeIdentity::PatientOwned {
                entity_id: "019a1234-0000-7000-8000-000000000020",
                patient_id: "019a1234-0000-7000-8000-000000000010",
            },
            &[],
            &json!({"synthetic":"other"}),
            1,
        )
        .unwrap();
        tx.commit().unwrap();
    }

    let mut connection = db.open();
    let tx = connection.transaction().unwrap();
    ClinicalProjector.reset(&tx, &scope()).unwrap();
    tx.commit().unwrap();
    drop(connection);

    let connection = db.open();
    let count: i64 = connection
        .query_row(
            "SELECT count(*) FROM clinical_care_plan_view WHERE account_id=?1 AND user_id=?2 AND device_id=?3",
            params![
                scope().account_id.as_str(),
                scope().user_id.as_str(),
                scope().device_id.as_str()
            ],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(count, 0, "snapshot replacement clears only this scope");
    drop(connection);

    let connection = other.open();
    let count: i64 = connection
        .query_row("SELECT count(*) FROM clinical_care_plan_view", [], |row| {
            row.get(0)
        })
        .unwrap();
    assert_eq!(count, 1, "other scopes keep their accepted state");
}
