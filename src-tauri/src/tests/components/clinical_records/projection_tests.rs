use super::test_support::*;
use crate::components::clinical_records::adapters::projector::ClinicalProjector;
use crate::components::sync::remote::{RemoteProjector, SyncChange};
use rusqlite::params;
use serde_json::{Value, json};

const PATIENT: &str = "019a1234-0000-7000-8000-000000000010";
const ENTITY: &str = "019a1234-0000-7000-8000-000000000011";
const OP: &str = "019a1234-0000-7000-8000-000000000012";

fn fixtures() -> Vec<(String, Value, Value, &'static str)> {
    vec![
        (
            "patient_clinical_profile".into(),
            json!(PATIENT),
            json!({"patientId":PATIENT,"sexAtBirth":null,"sourceType":null,"version":2,"patientVersion":1,"ageAsOf":"2026-11-17"}),
            "clinical_profile_view",
        ),
        (
            "patient_condition".into(),
            json!(ENTITY),
            json!({"conditionId":ENTITY,"patientId":PATIENT,"name":"Synthetic","createdAt":"2026-11-17T12:00:00Z","updatedAt":"2026-11-17T12:00:00Z","version":2}),
            "clinical_condition_view",
        ),
        (
            "patient_clinical_section_review".into(),
            json!({"patientId":PATIENT,"section":"conditions"}),
            json!({"patientId":PATIENT,"section":"conditions","informationStatus":"none_known","sourceType":null,"reviewedByUserId":null,"reviewedAt":null,"activeCount":0,"version":2}),
            "clinical_section_review_view",
        ),
        (
            "patient_allergy_intolerance".into(),
            json!(ENTITY),
            json!({"allergyId":ENTITY,"patientId":PATIENT,"substance":"Synthetic","createdAt":"2026-11-17T12:00:00Z","updatedAt":"2026-11-17T12:00:00Z","version":2}),
            "clinical_allergy_view",
        ),
        (
            "clinical_encounter".into(),
            json!(ENTITY),
            json!({"encounterId":ENTITY,"patientId":PATIENT,"appointmentId":null,"attendingProfessionalId":ENTITY,"assistantUserId":null,"occurredAt":"2026-11-17T12:00:00Z","endedAt":null,"capturedAtLocal":null,"recordStatus":"valid","correctionReason":null,"createdAt":"2026-11-17T12:00:00Z","updatedAt":"2026-11-17T12:00:00Z","version":2}),
            "clinical_encounter_view",
        ),
        (
            "patient_note".into(),
            json!(ENTITY),
            json!({"noteId":ENTITY,"patientId":PATIENT,"encounterId":null,"body":"Synthetic","capturedAtLocal":null,"recordStatus":"valid","correctionReason":null,"createdAt":"2026-11-17T12:00:00Z","updatedAt":"2026-11-17T12:00:00Z","version":2}),
            "clinical_note_view",
        ),
        (
            "patient_measurement".into(),
            json!(ENTITY),
            json!({"measurementId":ENTITY,"patientId":PATIENT,"encounterId":null,"kind":"weight","measuredAt":"2026-11-17T12:00:00Z","capturedAtLocal":null,"method":null,"bodySite":null,"value":70,"systolicValue":null,"diastolicValue":null,"unit":"kg","recordStatus":"valid","correctionReason":null,"ageYears":null,"ageAsOf":"2026-11-17","patientVersion":1,"createdAt":"2026-11-17T12:00:00Z","updatedAt":"2026-11-17T12:00:00Z","version":2}),
            "clinical_measurement_view",
        ),
        (
            "patient_immunization".into(),
            json!(ENTITY),
            json!({"immunizationId":ENTITY,"patientId":PATIENT,"vaccineName":"Synthetic","occurrenceDate":"2026-11","encounterId":null,"capturedAtLocal":"2026-11-17T12:00:00Z","recordStatus":"valid","correctionReason":null,"createdAt":"2026-11-17T12:00:00Z","updatedAt":"2026-11-17T12:00:00Z","version":2}),
            "clinical_immunization_view",
        ),
        (
            "patient_antecedent".into(),
            json!(ENTITY),
            json!({"antecedentId":ENTITY,"patientId":PATIENT,"category":"personal","content":"Synthetic","encounterId":null,"capturedAtLocal":"2026-11-17T12:00:00Z","recordStatus":"valid","correctionReason":null,"createdAt":"2026-11-17T12:00:00Z","updatedAt":"2026-11-17T12:00:00Z","version":2}),
            "clinical_antecedent_view",
        ),
    ]
}

fn change(entity_type: &str, key: Value, mut state: Value, version: i64) -> SyncChange {
    state["version"] = json!(version);
    SyncChange {
        entity_type: serde_json::from_value(json!(entity_type)).unwrap(),
        entity_key: key,
        entity_version: version,
        change_kind: serde_json::from_value(json!("upsert")).unwrap(),
        state,
    }
}

#[test]
fn nine_projection_types_are_monotonic_and_remove_only_views() {
    let db = Database::new();
    let mut connection = db.open();
    for (entity_type, key, state, table) in fixtures() {
        let tx = connection.transaction().unwrap();
        let current = change(&entity_type, key.clone(), state.clone(), 2)
            .translate(&scope())
            .unwrap();
        ClinicalProjector.project(&tx, &scope(), &current).unwrap();
        tx.commit().unwrap();
        assert_eq!(
            connection
                .query_row(&format!("SELECT count(*) FROM {table}"), [], |row| row
                    .get::<_, i64>(0))
                .unwrap(),
            1,
            "{entity_type}"
        );
        let before = connection
            .query_row(&format!("SELECT state FROM {table}"), [], |row| {
                row.get::<_, String>(0)
            })
            .unwrap();
        let tx = connection.transaction().unwrap();
        let old = change(&entity_type, key.clone(), state, 1)
            .translate(&scope())
            .unwrap();
        ClinicalProjector.project(&tx, &scope(), &old).unwrap();
        tx.commit().unwrap();
        assert_eq!(
            connection
                .query_row(&format!("SELECT state FROM {table}"), [], |row| row
                    .get::<_, String>(0))
                .unwrap(),
            before
        );
        let tx = connection.transaction().unwrap();
        let remove = SyncChange {
            entity_type: serde_json::from_value(json!(entity_type)).unwrap(),
            entity_key: key,
            entity_version: 3,
            change_kind: serde_json::from_value(json!("remove")).unwrap(),
            state: Value::Null,
        }
        .translate(&scope())
        .unwrap();
        ClinicalProjector.project(&tx, &scope(), &remove).unwrap();
        tx.commit().unwrap();
        assert_eq!(
            connection
                .query_row(&format!("SELECT count(*) FROM {table}"), [], |row| row
                    .get::<_, i64>(0))
                .unwrap(),
            0
        );
    }
}

#[test]
fn reset_and_failed_projection_preserve_local_intentions() {
    let db = Database::new();
    let mut connection = db.open();
    connection.execute("INSERT INTO clinical_local VALUES (?1,?2,?3,?4,'patient_condition',?5,?6,'CreatePatientCondition',0,NULL,'[]','{}','{}',1)",params![scope().account_id.as_str(),scope().user_id.as_str(),scope().device_id.as_str(),OP,ENTITY,PATIENT]).unwrap();
    let tx = connection.transaction().unwrap();
    ClinicalProjector.reset(&tx, &scope()).unwrap();
    tx.commit().unwrap();
    assert_eq!(
        connection
            .query_row("SELECT count(*) FROM clinical_local", [], |row| row
                .get::<_, i64>(0))
            .unwrap(),
        1
    );
    connection.execute("CREATE TRIGGER fail_clinical_projection BEFORE INSERT ON clinical_condition_view BEGIN SELECT RAISE(ABORT,'fixture'); END;",[]).unwrap();
    let tx = connection.transaction().unwrap();
    let (_, key, state, _) = fixtures().remove(1);
    let projected = change("patient_condition", key, state, 2)
        .translate(&scope())
        .unwrap();
    assert!(
        ClinicalProjector
            .project(&tx, &scope(), &projected)
            .is_err()
    );
    drop(tx);
    assert_eq!(
        connection
            .query_row("SELECT count(*) FROM clinical_condition_view", [], |row| {
                row.get::<_, i64>(0)
            })
            .unwrap(),
        0
    );
}
