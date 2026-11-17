use super::test_support::{Database, scope};
use crate::components::clinical_records::adapters::outbound::upsert_accepted;
use rusqlite::params;
use serde_json::json;

#[test]
fn schema_scopes_views_and_preserves_intentions_across_reset_and_reopen() {
    let db = Database::new();
    let mut connection = db.open();
    for table in [
        "clinical_profile_view",
        "clinical_condition_view",
        "clinical_section_review_view",
        "clinical_allergy_view",
        "clinical_encounter_view",
        "clinical_note_view",
        "clinical_measurement_view",
        "clinical_immunization_view",
        "clinical_antecedent_view",
        "clinical_local",
    ] {
        assert!(connection.table_exists(None, table).unwrap(), "{table}");
    }
    let tx = connection.transaction().unwrap();
    upsert_accepted(
        &tx,
        &scope(),
        "clinical_condition_view",
        "condition",
        "patient",
        None,
        &json!({"name":"Synthetic"}),
        1,
    )
    .unwrap();
    tx.execute(
        "INSERT INTO clinical_local VALUES (?1,?2,?3,'operation','patient_condition','condition','patient','CreatePatientCondition',0,NULL,'[]','{}','{}',1)",
        params![scope().account_id.as_str(), scope().user_id.as_str(), scope().device_id.as_str()],
    ).unwrap();
    tx.commit().unwrap();
    connection.execute(
        "DELETE FROM clinical_condition_view WHERE account_id=?1 AND user_id=?2 AND device_id=?3",
        params![scope().account_id.as_str(), scope().user_id.as_str(), scope().device_id.as_str()],
    ).unwrap();
    drop(connection);
    let connection = db.open();
    assert_eq!(
        connection
            .query_row("SELECT count(*) FROM clinical_condition_view", [], |row| {
                row.get::<_, i64>(0)
            })
            .unwrap(),
        0
    );
    assert_eq!(
        connection
            .query_row("SELECT count(*) FROM clinical_local", [], |row| row
                .get::<_, i64>(0))
            .unwrap(),
        1
    );
    assert_eq!(
        connection
            .query_row("PRAGMA integrity_check", [], |row| row.get::<_, String>(0))
            .unwrap(),
        "ok"
    );
}

#[test]
fn accepted_versions_never_move_backwards() {
    let db = Database::new();
    let mut connection = db.open();
    let tx = connection.transaction().unwrap();
    upsert_accepted(
        &tx,
        &scope(),
        "clinical_profile_view",
        "patient",
        "patient",
        None,
        &json!({"version":1}),
        1,
    )
    .unwrap();
    upsert_accepted(
        &tx,
        &scope(),
        "clinical_profile_view",
        "patient",
        "patient",
        None,
        &json!({"version":0}),
        0,
    )
    .unwrap();
    tx.commit().unwrap();
    let state: String = connection
        .query_row("SELECT state FROM clinical_profile_view", [], |row| {
            row.get(0)
        })
        .unwrap();
    assert_eq!(
        serde_json::from_str::<serde_json::Value>(&state).unwrap()["version"],
        1
    );
}
