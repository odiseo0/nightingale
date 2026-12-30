use super::test_support::*;
use crate::components::clinical_records::adapters::outbound::upsert_accepted;
use crate::components::clinical_records::application::{
    ClinicalRecords, EditBase, MutationOutcome, Section,
};
use crate::components::clinical_records::domain::*;
use crate::components::clinical_records::{
    EncounterLink, NewAntecedent, NewEncounter, NewImmunization, NewMeasurement, NewNote,
};
use crate::components::sync::adapters::outbound::SqliteOperationStore;
use crate::components::sync::application::OperationStore;
use crate::shared_kernel::id::OperationId;
use crate::shared_kernel::{SystemClock, UuidV7Generator};
use crate::tests::components::sync::contract_tests::check;
use rusqlite::{Connection, params};
use serde_json::{Value, json};
use std::collections::BTreeSet;

const PATIENT: &str = "019a1234-0000-7000-8000-000000000011";
const PROFESSIONAL: &str = "019a1234-0000-7000-8000-000000000012";

fn seed(connection: &Connection) {
    connection.execute("INSERT INTO patient_profile_view (account_id,user_id,device_id,patient_id,full_name,birth_date,phone_code,phone,identification_basis,completion_status,status,created_at,updated_at,version) VALUES (?1,?2,?3,?4,'Synthetic patient','2000-02-29',NULL,NULL,'own_document','complete','active',NULL,NULL,1)",params![scope().account_id.as_str(),scope().user_id.as_str(),scope().device_id.as_str(),PATIENT]).unwrap();
}
fn saved(outcome: MutationOutcome) -> String {
    let MutationOutcome::Saved { operation_id } = outcome else {
        panic!("expected save")
    };
    operation_id
}
fn local(id: &str) -> EditBase {
    EditBase::LocalOperation(OperationId::try_from(id.to_owned()).unwrap())
}
fn entity(connection: &Connection, operation: &str) -> String {
    connection
        .query_row(
            "SELECT entity_id FROM clinical_local WHERE operation_id=?1",
            [operation],
            |row| row.get(0),
        )
        .unwrap()
}
fn new_encounter() -> NewEncounter {
    NewEncounter {
        patient_id: PATIENT.into(),
        appointment_id: None,
        attending_professional_id: PROFESSIONAL.into(),
        assistant_user_id: None,
        occurred_at: Some("2026-11-17T10:00:00Z".into()),
        ended_at: None,
        captured_at_local: None,
        reason: Some("Synthetic reason".into()),
        reason_source_type: SourceType::Patient,
        history_present_illness: None,
        findings: None,
        assessment: None,
        indications: None,
        encounter_kind: None,
        informant_contact_id: None,
        ice_ideas: None,
        ice_concerns: None,
        ice_expectations: None,
        why_now_note: None,
        socrates_summary: None,
        is_adolescent_confidential: false,
    }
}
fn assert_contracts(connection: &Connection) {
    let schema: Value = serde_json::from_str(include_str!(
        "../../../../../docs/contracts/api-v1/accepted-operations.schema.json"
    ))
    .unwrap();
    for operation in SqliteOperationStore.list_pending(connection, 100).unwrap() {
        let envelope = operation.envelope().unwrap();
        check(
            &schema,
            &schema,
            &serde_json::to_value(&envelope).unwrap(),
            &envelope.action,
        )
        .unwrap();
    }
}

#[test]
fn encounters_notes_antecedents_measurements_and_immunizations_complete_fifteen_contract_actions() {
    let db = Database::new();
    let mut connection = db.open();
    seed(&connection);
    let access = access();
    let encounter_create = saved(
        ClinicalRecords {
            connection: &mut connection,
            access: &access,
        }
        .create_encounter(new_encounter(), &UuidV7Generator, &SystemClock)
        .unwrap(),
    );
    let encounter_id = entity(&connection, &encounter_create);
    let encounter_update = saved(
        ClinicalRecords {
            connection: &mut connection,
            access: &access,
        }
        .update_encounter(
            &encounter_id,
            local(&encounter_create),
            json!({"assessment":"Synthetic assessment"}),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap(),
    );
    let encounter_link = || {
        Some(EncounterLink {
            encounter_id: encounter_id.clone(),
            operation_id: Some(OperationId::try_from(encounter_update.clone()).unwrap()),
        })
    };
    assert_eq!(
        ClinicalRecords {
            connection: &mut connection,
            access: &access
        }
        .last_visit(PATIENT)
        .unwrap()
        .provisional_at
        .as_deref(),
        Some("2026-11-17T10:00:00Z")
    );
    assert_eq!(
        ClinicalRecords {
            connection: &mut connection,
            access: &access
        }
        .last_visit(PATIENT)
        .unwrap()
        .accepted_at,
        None
    );

    let note_create = saved(
        ClinicalRecords {
            connection: &mut connection,
            access: &access,
        }
        .create_note(
            NewNote {
                patient_id: PATIENT.into(),
                body: "Synthetic note".into(),
                encounter: encounter_link(),
                captured_at_local: None,
                is_adolescent_confidential: false,
            },
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap(),
    );
    let note_id = entity(&connection, &note_create);
    let note_update = saved(
        ClinicalRecords {
            connection: &mut connection,
            access: &access,
        }
        .update_note(
            &note_id,
            local(&note_create),
            json!({"body":"Synthetic corrected note"}),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap(),
    );
    saved(
        ClinicalRecords {
            connection: &mut connection,
            access: &access,
        }
        .invalidate_note(
            &note_id,
            local(&note_update),
            None,
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap(),
    );

    let antecedent_create = saved(
        ClinicalRecords {
            connection: &mut connection,
            access: &access,
        }
        .create_antecedent(
            NewAntecedent {
                patient_id: PATIENT.into(),
                category: AntecedentCategory::Family,
                content: "Synthetic family history".into(),
                encounter: encounter_link(),
                related_person_description: Some("Synthetic relative".into()),
                occurrence_date: Some(ClinicalDate::parse("2020").unwrap()),
                source_type: SourceType::RelatedPerson,
                captured_at_local: None,
            },
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap(),
    );
    let antecedent_id = entity(&connection, &antecedent_create);
    let antecedent_update = saved(
        ClinicalRecords {
            connection: &mut connection,
            access: &access,
        }
        .update_antecedent(
            &antecedent_id,
            local(&antecedent_create),
            json!({"content":"Synthetic corrected history"}),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap(),
    );
    saved(
        ClinicalRecords {
            connection: &mut connection,
            access: &access,
        }
        .invalidate_antecedent(
            &antecedent_id,
            local(&antecedent_update),
            None,
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap(),
    );
    assert!(
        ClinicalRecords {
            connection: &mut connection,
            access: &access
        }
        .list(Section::Conditions, PATIENT)
        .unwrap()
        .is_empty()
    );

    let measurement_create = saved(
        ClinicalRecords {
            connection: &mut connection,
            access: &access,
        }
        .record_measurement(
            NewMeasurement {
                patient_id: PATIENT.into(),
                encounter: encounter_link(),
                kind: MeasurementKind::Weight,
                measured_at: Some("2026-11-17T10:30:00Z".into()),
                captured_at_local: None,
                method: None,
                body_site: None,
                value: Some(70.0),
                systolic_value: None,
                diastolic_value: None,
                unit: "kg".into(),
            },
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap(),
    );
    let measurement_id = entity(&connection, &measurement_create);
    let measurement_correct = saved(
        ClinicalRecords {
            connection: &mut connection,
            access: &access,
        }
        .correct_measurement(
            &measurement_id,
            local(&measurement_create),
            json!({"value":71}),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap(),
    );
    let second = saved(
        ClinicalRecords {
            connection: &mut connection,
            access: &access,
        }
        .record_measurement(
            NewMeasurement {
                patient_id: PATIENT.into(),
                encounter: None,
                kind: MeasurementKind::Weight,
                measured_at: Some("2026-11-17T11:30:00Z".into()),
                captured_at_local: None,
                method: None,
                body_site: None,
                value: Some(72.0),
                systolic_value: None,
                diastolic_value: None,
                unit: "kg".into(),
            },
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap(),
    );
    assert_ne!(measurement_id, entity(&connection, &second));
    assert_eq!(
        ClinicalRecords {
            connection: &mut connection,
            access: &access
        }
        .measurements(PATIENT, MeasurementKind::Weight)
        .unwrap()
        .len(),
        2
    );
    saved(
        ClinicalRecords {
            connection: &mut connection,
            access: &access,
        }
        .invalidate_measurement(
            &measurement_id,
            local(&measurement_correct),
            None,
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap(),
    );
    assert_eq!(
        ClinicalRecords {
            connection: &mut connection,
            access: &access
        }
        .measurement_summary(PATIENT)
        .unwrap()[0]
            .value,
        Some(72.0)
    );

    let immunization_create = saved(
        ClinicalRecords {
            connection: &mut connection,
            access: &access,
        }
        .record_immunization(
            NewImmunization {
                patient_id: PATIENT.into(),
                vaccine_name: "Synthetic vaccine".into(),
                occurrence_date: ClinicalDate::parse("2026-11").unwrap(),
                encounter: encounter_link(),
                record_kind: RecordKind::AdministeredHere,
                source_type: SourceType::Professional,
                product_name: None,
                dose_description: None,
                lot_number: None,
                route: None,
                body_site: None,
                location_text: None,
                administrator_name: None,
                cvx_code: None,
                manufacturer: None,
                expiration_date: None,
                funding_source: None,
                adverse_event_note: None,
                contraindication_note: None,
                captured_at_local: None,
            },
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap(),
    );
    let immunization_id = entity(&connection, &immunization_create);
    let immunization_update = saved(
        ClinicalRecords {
            connection: &mut connection,
            access: &access,
        }
        .update_immunization(
            &immunization_id,
            local(&immunization_create),
            json!({"lotNumber":"SYN-1"}),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap(),
    );
    saved(
        ClinicalRecords {
            connection: &mut connection,
            access: &access,
        }
        .invalidate_immunization(
            &immunization_id,
            local(&immunization_update),
            None,
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap(),
    );
    assert!(
        ClinicalRecords {
            connection: &mut connection,
            access: &access
        }
        .list(Section::Allergies, PATIENT)
        .unwrap()
        .is_empty()
    );
    saved(
        ClinicalRecords {
            connection: &mut connection,
            access: &access,
        }
        .invalidate_encounter(
            &encounter_id,
            local(&encounter_update),
            None,
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap(),
    );
    let history = ClinicalRecords {
        connection: &mut connection,
        access: &access,
    }
    .clinical_history(PATIENT, Some(&[Section::Notes]), 1, 10)
    .unwrap();
    assert_eq!(history.total, 1);
    assert_eq!(history.coverage, "current_local");
    let serialized = serde_json::to_value(&history).unwrap();
    for forbidden in ["body", "substance", "name", "value"] {
        assert!(serialized["items"][0].get(forbidden).is_none());
    }
    drop(connection);
    let connection = db.open();
    assert_contracts(&connection);

    let actions: BTreeSet<String> = SqliteOperationStore
        .list_pending(&connection, 100)
        .unwrap()
        .into_iter()
        .map(|operation| operation.action)
        .collect();
    for action in [
        "CreatePatientEncounter",
        "UpdatePatientEncounter",
        "InvalidatePatientEncounter",
        "CreatePatientNote",
        "UpdatePatientNote",
        "InvalidatePatientNote",
        "CreatePatientAntecedent",
        "UpdatePatientAntecedent",
        "InvalidatePatientAntecedent",
        "RecordPatientMeasurement",
        "CorrectPatientMeasurement",
        "InvalidatePatientMeasurement",
        "RecordPatientImmunization",
        "UpdatePatientImmunization",
        "InvalidatePatientImmunization",
    ] {
        assert!(actions.contains(action), "{action}");
    }
    assert_eq!(
        connection
            .query_row(
                "SELECT depends_on FROM clinical_local WHERE operation_id=?1",
                [&note_create],
                |row| row.get::<_, String>(0)
            )
            .unwrap(),
        json!([encounter_update]).to_string()
    );
}

#[test]
fn accepted_last_visit_excludes_provisional_and_annulled_encounters() {
    let db = Database::new();
    let mut connection = db.open();
    let access = access();
    let tx = connection.transaction().unwrap();
    for (id, time, status, version) in [
        (
            "019a1234-0000-7000-8000-000000000020",
            "2026-11-16T10:00:00Z",
            "valid",
            1,
        ),
        (
            "019a1234-0000-7000-8000-000000000021",
            "2026-11-17T10:00:00Z",
            "entered-in-error",
            2,
        ),
    ] {
        let state = json!({"encounterId":id,"patientId":PATIENT,"occurredAt":time,"recordStatus":status,"version":version});
        upsert_accepted(
            &tx,
            &scope(),
            "clinical_encounter_view",
            id,
            PATIENT,
            None,
            &state,
            version,
        )
        .unwrap();
    }
    tx.commit().unwrap();
    assert_eq!(
        ClinicalRecords {
            connection: &mut connection,
            access: &access
        }
        .last_visit(PATIENT)
        .unwrap()
        .accepted_at
        .as_deref(),
        Some("2026-11-16T10:00:00Z")
    );
}

#[test]
fn invalid_links_units_and_family_history_do_not_write() {
    let db = Database::new();
    let mut connection = db.open();
    seed(&connection);
    let access = access();
    let error = ClinicalRecords {
        connection: &mut connection,
        access: &access,
    }
    .create_antecedent(
        NewAntecedent {
            patient_id: PATIENT.into(),
            category: AntecedentCategory::Family,
            content: "Synthetic".into(),
            encounter: None,
            related_person_description: None,
            occurrence_date: None,
            source_type: SourceType::Unknown,
            captured_at_local: None,
        },
        &UuidV7Generator,
        &SystemClock,
    )
    .unwrap_err();
    assert_eq!(error.code, "VALIDATION_ERROR");
    let error = ClinicalRecords {
        connection: &mut connection,
        access: &access,
    }
    .record_measurement(
        NewMeasurement {
            patient_id: PATIENT.into(),
            encounter: None,
            kind: MeasurementKind::Weight,
            measured_at: None,
            captured_at_local: None,
            method: None,
            body_site: None,
            value: Some(70.0),
            systolic_value: None,
            diastolic_value: None,
            unit: "g".into(),
        },
        &UuidV7Generator,
        &SystemClock,
    )
    .unwrap_err();
    assert_eq!(error.code, "VALIDATION_ERROR");
    let error = ClinicalRecords {
        connection: &mut connection,
        access: &access,
    }
    .record_immunization(
        NewImmunization {
            patient_id: PATIENT.into(),
            vaccine_name: "Synthetic".into(),
            occurrence_date: ClinicalDate::parse("2026").unwrap(),
            encounter: None,
            record_kind: RecordKind::AdministeredHere,
            source_type: SourceType::Unknown,
            product_name: None,
            dose_description: None,
            lot_number: None,
            route: None,
            body_site: None,
            location_text: None,
            administrator_name: None,
            cvx_code: None,
            manufacturer: None,
            expiration_date: None,
            funding_source: None,
            adverse_event_note: None,
            contraindication_note: None,
            captured_at_local: None,
        },
        &UuidV7Generator,
        &SystemClock,
    )
    .unwrap_err();
    assert_eq!(error.code, "VALIDATION_ERROR");
    assert_eq!(
        connection
            .query_row("SELECT count(*) FROM sync_outbox", [], |row| row
                .get::<_, i64>(0))
            .unwrap(),
        0
    );
}

#[test]
fn immunizations_reject_another_patients_encounter_but_allow_reported_history() {
    let db = Database::new();
    let mut connection = db.open();
    seed(&connection);
    let access = access();
    let other = NewEncounter {
        patient_id: "019a1234-0000-7000-8000-000000000099".into(),
        ..new_encounter()
    };
    let operation = saved(
        ClinicalRecords {
            connection: &mut connection,
            access: &access,
        }
        .create_encounter(other, &UuidV7Generator, &SystemClock)
        .unwrap(),
    );
    let encounter_id = entity(&connection, &operation);
    let link = Some(EncounterLink {
        encounter_id,
        operation_id: Some(OperationId::try_from(operation).unwrap()),
    });
    let input = NewImmunization {
        patient_id: PATIENT.into(),
        vaccine_name: "Synthetic".into(),
        occurrence_date: ClinicalDate::parse("2026").unwrap(),
        encounter: link,
        record_kind: RecordKind::AdministeredHere,
        source_type: SourceType::Unknown,
        product_name: None,
        dose_description: None,
        lot_number: None,
        route: None,
        body_site: None,
        location_text: None,
        administrator_name: None,
        cvx_code: None,
        manufacturer: None,
        expiration_date: None,
        funding_source: None,
        adverse_event_note: None,
        contraindication_note: None,
        captured_at_local: None,
    };
    assert_eq!(
        ClinicalRecords {
            connection: &mut connection,
            access: &access
        }
        .record_immunization(input, &UuidV7Generator, &SystemClock)
        .unwrap_err()
        .code,
        "VALIDATION_ERROR"
    );
    let reported = NewImmunization {
        patient_id: PATIENT.into(),
        vaccine_name: "Synthetic reported".into(),
        occurrence_date: ClinicalDate::parse("2020-05").unwrap(),
        encounter: None,
        record_kind: RecordKind::Reported,
        source_type: SourceType::Patient,
        product_name: None,
        dose_description: None,
        lot_number: None,
        route: None,
        body_site: None,
        location_text: None,
        administrator_name: None,
        cvx_code: None,
        manufacturer: None,
        expiration_date: None,
        funding_source: None,
        adverse_event_note: None,
        contraindication_note: None,
        captured_at_local: None,
    };
    assert!(matches!(
        ClinicalRecords {
            connection: &mut connection,
            access: &access
        }
        .record_immunization(reported, &UuidV7Generator, &SystemClock)
        .unwrap(),
        MutationOutcome::Saved { .. }
    ));
    assert!(
        ClinicalRecords {
            connection: &mut connection,
            access: &access
        }
        .list(Section::Allergies, PATIENT)
        .unwrap()
        .is_empty()
    );
}

#[test]
fn batch_measurements_and_immunizations_are_atomic_all_or_nothing() {
    let db = Database::new();
    let mut connection = db.open();
    seed(&connection);
    let access = access();

    // Empty batches rejected
    assert!(
        ClinicalRecords {
            connection: &mut connection,
            access: &access
        }
        .record_measurements_batch(vec![], &UuidV7Generator, &SystemClock)
        .is_err()
    );
    assert!(
        ClinicalRecords {
            connection: &mut connection,
            access: &access
        }
        .record_immunizations_batch(vec![], &UuidV7Generator, &SystemClock)
        .is_err()
    );

    // Invalid second measurement rolls back the whole batch (0 rows persisted)
    let bad_measurements = vec![
        NewMeasurement {
            patient_id: PATIENT.into(),
            encounter: None,
            kind: MeasurementKind::Weight,
            measured_at: Some("2026-12-20T12:00:00Z".into()),
            captured_at_local: None,
            method: None,
            body_site: None,
            value: Some(18.5),
            systolic_value: None,
            diastolic_value: None,
            unit: "kg".into(),
        },
        NewMeasurement {
            patient_id: PATIENT.into(),
            encounter: None,
            kind: MeasurementKind::Temperature,
            measured_at: Some("2026-12-20T12:00:00Z".into()),
            captured_at_local: None,
            method: None,
            body_site: None,
            value: Some(-5.0),
            systolic_value: None,
            diastolic_value: None,
            unit: "Cel".into(),
        },
    ];
    assert!(
        ClinicalRecords {
            connection: &mut connection,
            access: &access
        }
        .record_measurements_batch(bad_measurements, &UuidV7Generator, &SystemClock)
        .is_err()
    );
    assert!(
        ClinicalRecords {
            connection: &mut connection,
            access: &access
        }
        .list(Section::Measurements, PATIENT)
        .unwrap()
        .is_empty()
    );

    // Valid batch of 2 measurements persists both in 1 transaction
    let ok_measurements = vec![
        NewMeasurement {
            patient_id: PATIENT.into(),
            encounter: None,
            kind: MeasurementKind::Weight,
            measured_at: Some("2026-12-20T12:00:00Z".into()),
            captured_at_local: None,
            method: None,
            body_site: None,
            value: Some(18.5),
            systolic_value: None,
            diastolic_value: None,
            unit: "kg".into(),
        },
        NewMeasurement {
            patient_id: PATIENT.into(),
            encounter: None,
            kind: MeasurementKind::HeartRate,
            measured_at: Some("2026-12-20T12:00:00Z".into()),
            captured_at_local: None,
            method: None,
            body_site: None,
            value: Some(92.0),
            systolic_value: None,
            diastolic_value: None,
            unit: "/min".into(),
        },
    ];
    let outcomes = ClinicalRecords {
        connection: &mut connection,
        access: &access,
    }
    .record_measurements_batch(ok_measurements, &UuidV7Generator, &SystemClock)
    .unwrap();
    assert_eq!(outcomes.len(), 2);
    assert_eq!(
        ClinicalRecords {
            connection: &mut connection,
            access: &access
        }
        .list(Section::Measurements, PATIENT)
        .unwrap()
        .len(),
        2
    );

    // Invalid second immunization rolls back the whole batch (0 rows persisted)
    let make_imm = |vaccine_name: &str| NewImmunization {
        patient_id: PATIENT.into(),
        vaccine_name: vaccine_name.into(),
        occurrence_date: ClinicalDate::parse("2026-12-20").unwrap(),
        encounter: None,
        record_kind: RecordKind::Reported,
        source_type: SourceType::Professional,
        product_name: None,
        dose_description: None,
        lot_number: None,
        route: None,
        body_site: None,
        location_text: None,
        administrator_name: None,
        cvx_code: None,
        manufacturer: None,
        expiration_date: None,
        funding_source: None,
        adverse_event_note: None,
        contraindication_note: None,
        captured_at_local: None,
    };
    assert!(
        ClinicalRecords {
            connection: &mut connection,
            access: &access
        }
        .record_immunizations_batch(
            vec![make_imm("Pentavalente"), make_imm("   ")],
            &UuidV7Generator,
            &SystemClock
        )
        .is_err()
    );
    assert!(
        ClinicalRecords {
            connection: &mut connection,
            access: &access
        }
        .list(Section::Immunizations, PATIENT)
        .unwrap()
        .is_empty()
    );

    // Valid batch of 2 immunizations persists atomically
    let imm_outcomes = ClinicalRecords {
        connection: &mut connection,
        access: &access,
    }
    .record_immunizations_batch(
        vec![make_imm("Pentavalente"), make_imm("SRP")],
        &UuidV7Generator,
        &SystemClock,
    )
    .unwrap();
    assert_eq!(imm_outcomes.len(), 2);
    assert_eq!(
        ClinicalRecords {
            connection: &mut connection,
            access: &access
        }
        .list(Section::Immunizations, PATIENT)
        .unwrap()
        .len(),
        2
    );
}
