use super::test_support::*;
use crate::components::clinical_records::application::{
    ClinicalRecords, EditBase, MutationOutcome, Section,
};
use crate::components::clinical_records::domain::*;
use crate::components::clinical_records::{
    NewAllergy, NewCondition, PerinatalProfileInput, ReviewInput, SexAtBirthInput,
};
use crate::components::sync::application::record_operation;
use crate::shared_kernel::id::OperationId;
use crate::shared_kernel::{SystemClock, UuidV7Generator};
use chrono::NaiveDate;
use rusqlite::Connection;
use serde_json::json;

const PATIENT: &str = "019a1234-0000-7000-8000-000000000011";

fn seed_patient(connection: &Connection) {
    seed_patient_with(connection, PATIENT);
}

fn seed_patient_with(connection: &Connection, patient_id: &str) {
    connection.execute(
        "INSERT INTO patient_profile_view (account_id,user_id,device_id,patient_id,full_name,birth_date,phone_code,phone,identification_basis,completion_status,status,created_at,updated_at,version) VALUES (?1,?2,?3,?4,'Synthetic patient','2000-02-29',NULL,NULL,'own_document','complete','active',NULL,NULL,1)",
        params![scope().account_id.as_str(),scope().user_id.as_str(),scope().device_id.as_str(),patient_id],
    ).unwrap();
}

use rusqlite::params;

fn saved_id(outcome: MutationOutcome) -> String {
    let MutationOutcome::Saved { operation_id } = outcome else {
        panic!("expected save")
    };
    operation_id
}

fn entity_id(connection: &Connection) -> String {
    connection
        .query_row(
            "SELECT entity_id FROM clinical_local ORDER BY created_at DESC LIMIT 1",
            [],
            |row| row.get(0),
        )
        .unwrap()
}

#[test]
fn profile_absent_does_not_write_and_offline_sequence_survives_reopen() {
    let db = Database::new();
    let mut connection = db.open();
    seed_patient(&connection);
    let access = access();
    let date = NaiveDate::from_ymd_opt(2026, 2, 28).unwrap();
    let absent = ClinicalRecords {
        connection: &mut connection,
        access: &access,
    }
    .profile(PATIENT, date)
    .unwrap();
    assert_eq!(absent.version, 0);
    assert_eq!(absent.age_years, Some(25));
    assert_eq!(
        connection
            .query_row("SELECT count(*) FROM sync_outbox", [], |row| row
                .get::<_, i64>(0))
            .unwrap(),
        0
    );
    let operation = saved_id(
        ClinicalRecords {
            connection: &mut connection,
            access: &access,
        }
        .set_sex_at_birth(
            SexAtBirthInput {
                patient_id: PATIENT.into(),
                sex: Some(SexAtBirth::Female),
                source: Some(SourceType::Patient),
                as_of: date,
            },
            None,
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap(),
    );
    drop(connection);
    let mut connection = db.open();
    let profile = ClinicalRecords {
        connection: &mut connection,
        access: &access,
    }
    .profile(PATIENT, date)
    .unwrap();
    assert_eq!(profile.sex_at_birth, Some(SexAtBirth::Female));
    assert_eq!(profile.version, 1);
    let next = ClinicalRecords {
        connection: &mut connection,
        access: &access,
    }
    .set_sex_at_birth(
        SexAtBirthInput {
            patient_id: PATIENT.into(),
            sex: Some(SexAtBirth::Unknown),
            source: Some(SourceType::Professional),
            as_of: date,
        },
        Some(EditBase::LocalOperation(operation.try_into().unwrap())),
        &UuidV7Generator,
        &SystemClock,
    )
    .unwrap();
    assert!(matches!(next, MutationOutcome::Saved { .. }));
    assert_eq!(
        connection
            .query_row("SELECT count(*) FROM sync_outbox", [], |row| row
                .get::<_, i64>(0))
            .unwrap(),
        2
    );
}

#[test]
fn conditions_support_partial_dates_refutation_invalidation_and_review() {
    let db = Database::new();
    let mut connection = db.open();
    let access = access();
    let created = saved_id(
        ClinicalRecords {
            connection: &mut connection,
            access: &access,
        }
        .create_condition(
            NewCondition {
                patient_id: PATIENT.into(),
                name: "Synthetic condition".into(),
                clinical_status: ConditionClinicalStatus::Active,
                verification_status: ConditionVerificationStatus::Unconfirmed,
                source_type: SourceType::Patient,
                onset_date: Some(ClinicalDate::parse("2026-11").unwrap()),
                abatement_date: None,
                icd10_code: None,
                icd10_display: None,
            },
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap(),
    );
    let id = entity_id(&connection);
    let review = ClinicalRecords {
        connection: &mut connection,
        access: &access,
    }
    .review(PATIENT, ReviewSection::Conditions)
    .unwrap();
    assert_eq!(review.information_status, InformationStatus::HasEntries);
    let updated = saved_id(
        ClinicalRecords {
            connection: &mut connection,
            access: &access,
        }
        .update_condition(
            &id,
            EditBase::LocalOperation(created.clone().try_into().unwrap()),
            json!({"verificationStatus":"refuted","onsetDate":null}),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap(),
    );
    let condition: Condition = serde_json::from_value(
        ClinicalRecords {
            connection: &mut connection,
            access: &access,
        }
        .read(Section::Conditions, &id)
        .unwrap()
        .visible()
        .unwrap()
        .clone(),
    )
    .unwrap();
    assert_eq!(
        condition.verification_status,
        ConditionVerificationStatus::Refuted
    );
    assert_eq!(condition.onset_date, None);
    ClinicalRecords {
        connection: &mut connection,
        access: &access,
    }
    .invalidate_condition(
        &id,
        EditBase::LocalOperation(updated.try_into().unwrap()),
        Some("Synthetic error".into()),
        &UuidV7Generator,
        &SystemClock,
    )
    .unwrap();
    assert!(
        ClinicalRecords {
            connection: &mut connection,
            access: &access
        }
        .list(Section::Conditions, PATIENT)
        .unwrap()
        .is_empty()
    );
    assert_eq!(
        ClinicalRecords {
            connection: &mut connection,
            access: &access
        }
        .review(PATIENT, ReviewSection::Conditions)
        .unwrap()
        .information_status,
        InformationStatus::Unknown
    );
    assert!(
        ClinicalRecords {
            connection: &mut connection,
            access: &access
        }
        .set_review(
            ReviewInput {
                patient_id: PATIENT.into(),
                section: ReviewSection::Conditions,
                status: InformationStatus::NotRecorded,
                source: None
            },
            None,
            &UuidV7Generator,
            &SystemClock
        )
        .is_err()
    );
}

#[test]
fn allergies_validate_permissions_and_exclude_entered_in_error_from_ordinary_lists() {
    let db = Database::new();
    let mut connection = db.open();
    let mut access = access();
    with_level(&mut access, "allergies", "read");
    let input = NewAllergy {
        patient_id: PATIENT.into(),
        substance: "Synthetic substance".into(),
        kind: AllergyType::Intolerance,
        reaction_description: Some("Synthetic reaction".into()),
        reaction_severity: None,
        clinical_status: AllergyClinicalStatus::Active,
        verification_status: AllergyVerificationStatus::Unconfirmed,
        source_type: SourceType::Patient,
        onset_date: Some(ClinicalDate::parse("2026").unwrap()),
        last_occurrence_date: None,
    };
    assert_eq!(
        ClinicalRecords {
            connection: &mut connection,
            access: &access
        }
        .create_allergy(input, &UuidV7Generator, &SystemClock)
        .unwrap_err()
        .code,
        "PERMISSION_DENIED"
    );
    with_level(&mut access, "allergies", "read_write");
    let created = saved_id(
        ClinicalRecords {
            connection: &mut connection,
            access: &access,
        }
        .create_allergy(
            NewAllergy {
                patient_id: PATIENT.into(),
                substance: "Synthetic substance".into(),
                kind: AllergyType::Intolerance,
                reaction_description: Some("Synthetic reaction".into()),
                reaction_severity: None,
                clinical_status: AllergyClinicalStatus::Active,
                verification_status: AllergyVerificationStatus::Unconfirmed,
                source_type: SourceType::Patient,
                onset_date: Some(ClinicalDate::parse("2026").unwrap()),
                last_occurrence_date: None,
            },
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap(),
    );
    let id = entity_id(&connection);
    let allergy: Allergy = serde_json::from_value(
        ClinicalRecords {
            connection: &mut connection,
            access: &access,
        }
        .read(Section::Allergies, &id)
        .unwrap()
        .visible()
        .unwrap()
        .clone(),
    )
    .unwrap();
    assert_eq!(allergy.onset_date.unwrap().as_str(), "2026");
    ClinicalRecords {
        connection: &mut connection,
        access: &access,
    }
    .invalidate_allergy(
        &id,
        EditBase::LocalOperation(created.try_into().unwrap()),
        None,
        &UuidV7Generator,
        &SystemClock,
    )
    .unwrap();
    let ordinary = ClinicalRecords {
        connection: &mut connection,
        access: &access,
    }
    .list(Section::Allergies, PATIENT)
    .unwrap();
    assert!(
        ordinary
            .iter()
            .all(|entry| entry.visible().unwrap()["verificationStatus"] != "entered-in-error")
    );
}

#[test]
fn reviews_are_isolated_per_section_and_chain_local_and_accepted_bases() {
    use crate::components::clinical_records::adapters::outbound::upsert_accepted;
    use crate::components::clinical_records::application::read_review;

    let db = Database::new();
    let mut connection = db.open();
    seed_patient(&connection);
    let access = access();
    let _condition = saved_id(
        ClinicalRecords {
            connection: &mut connection,
            access: &access,
        }
        .create_condition(
            NewCondition {
                patient_id: PATIENT.into(),
                name: "Synthetic condition".into(),
                clinical_status: ConditionClinicalStatus::Active,
                verification_status: ConditionVerificationStatus::Unconfirmed,
                source_type: SourceType::Patient,
                onset_date: None,
                abatement_date: None,
                icd10_code: None,
                icd10_display: None,
            },
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap(),
    );

    // First write on conditions; base resolves on the review view, not on conditions.
    let first = saved_id(
        ClinicalRecords {
            connection: &mut connection,
            access: &access,
        }
        .set_review(
            ReviewInput {
                patient_id: PATIENT.into(),
                section: ReviewSection::Conditions,
                status: InformationStatus::HasEntries,
                source: Some(SourceType::Professional),
            },
            None,
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap(),
    );
    // The allergies review of the same patient is a different key and stays untouched.
    let allergies = saved_id(
        ClinicalRecords {
            connection: &mut connection,
            access: &access,
        }
        .set_review(
            ReviewInput {
                patient_id: PATIENT.into(),
                section: ReviewSection::Allergies,
                status: InformationStatus::NoneKnown,
                source: None,
            },
            None,
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap(),
    );
    let conditions = ClinicalRecords {
        connection: &mut connection,
        access: &access,
    }
    .review(PATIENT, ReviewSection::Conditions)
    .unwrap();
    assert_eq!(conditions.information_status, InformationStatus::HasEntries);
    assert_eq!(conditions.version, 1);
    let allergies_review = ClinicalRecords {
        connection: &mut connection,
        access: &access,
    }
    .review(PATIENT, ReviewSection::Allergies)
    .unwrap();
    assert_eq!(
        allergies_review.information_status,
        InformationStatus::NoneKnown
    );
    assert_eq!(allergies_review.version, 1);

    // Second chained local edit depends on the first review operation only.
    let second = saved_id(
        ClinicalRecords {
            connection: &mut connection,
            access: &access,
        }
        .set_review(
            ReviewInput {
                patient_id: PATIENT.into(),
                section: ReviewSection::Conditions,
                status: InformationStatus::NotAsked,
                source: Some(SourceType::Patient),
            },
            Some(EditBase::LocalOperation(first.clone().try_into().unwrap())),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap(),
    );
    let view = read_review(&connection, &scope(), PATIENT, ReviewSection::Conditions).unwrap();
    assert_eq!(view.operations.len(), 2);
    assert_eq!(view.operations[1].depends_on, vec![first.clone()]);
    assert_eq!(view.operations[1].operation_id, second);
    // Allergies review has exactly one intention, unaffected by conditions edits.
    let view = read_review(&connection, &scope(), PATIENT, ReviewSection::Allergies).unwrap();
    assert_eq!(view.operations.len(), 1);
    assert_eq!(view.operations[0].operation_id, allergies);

    // Reopen: both provisional reviews survive with their own sections; the
    // conditions status re-derives to has_entries because the condition is active.
    let mut connection = db.open();
    let conditions = ClinicalRecords {
        connection: &mut connection,
        access: &access,
    }
    .review(PATIENT, ReviewSection::Conditions)
    .unwrap();
    assert_eq!(conditions.information_status, InformationStatus::HasEntries);
    assert_eq!(conditions.version, 2);
    assert_eq!(conditions.source_type, Some(SourceType::Patient));
    let allergies_review = ClinicalRecords {
        connection: &mut connection,
        access: &access,
    }
    .review(PATIENT, ReviewSection::Allergies)
    .unwrap();
    assert_eq!(
        allergies_review.information_status,
        InformationStatus::NoneKnown
    );
    assert_eq!(allergies_review.version, 1);

    // Accepted base on the review view; the remote entityKey stays the patient UUID.
    // A second patient avoids the pending provisional intentions above: an accepted
    // base can only be edited when no local intention is still open.
    const PATIENT_B: &str = "019a1234-0000-7000-8000-000000000012";
    seed_patient_with(&connection, PATIENT_B);
    {
        let state = json!({
            "patientId": PATIENT_B, "section":"conditions", "informationStatus":"has_entries",
            "sourceType":"professional", "reviewedByUserId":null, "reviewedAt":null,
            "activeCount":1, "version":1
        });
        let tx = connection.transaction().unwrap();
        upsert_accepted(
            &tx,
            &scope(),
            "clinical_section_review_view",
            PATIENT_B,
            PATIENT_B,
            Some("conditions"),
            &state,
            1,
        )
        .unwrap();
        tx.commit().unwrap();
    }
    let from_accepted = ClinicalRecords {
        connection: &mut connection,
        access: &access,
    }
    .set_review(
        ReviewInput {
            patient_id: PATIENT_B.into(),
            section: ReviewSection::Conditions,
            status: InformationStatus::Unknown,
            source: Some(SourceType::Patient),
        },
        Some(EditBase::Accepted(1)),
        &UuidV7Generator,
        &SystemClock,
    )
    .unwrap();
    assert!(matches!(from_accepted, MutationOutcome::Saved { .. }));
    let stale = ClinicalRecords {
        connection: &mut connection,
        access: &access,
    }
    .set_review(
        ReviewInput {
            patient_id: PATIENT_B.into(),
            section: ReviewSection::Conditions,
            status: InformationStatus::NotAsked,
            source: Some(SourceType::Patient),
        },
        Some(EditBase::Accepted(1)),
        &UuidV7Generator,
        &SystemClock,
    );
    assert_eq!(stale.unwrap_err().code, "VERSION_CONFLICT");
    assert_eq!(
        connection
            .query_row("SELECT count(*) FROM sync_outbox", [], |row| row
                .get::<_, i64>(0))
            .unwrap(),
        5
    );
    let row: String = connection
        .query_row(
            "SELECT entity_key FROM sync_outbox WHERE action='SetPatientClinicalSectionReview' ORDER BY rowid DESC LIMIT 1",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(row, json!(PATIENT_B).to_string());
}

#[test]
fn a_revoked_section_cannot_be_reached_through_the_other_section() {
    let db = Database::new();
    let mut connection = db.open();
    seed_patient(&connection);
    let mut access = access();
    with_level(&mut access, "conditions", "none");
    let denied = ClinicalRecords {
        connection: &mut connection,
        access: &access,
    }
    .review(PATIENT, ReviewSection::Conditions);
    assert_eq!(denied.unwrap_err().code, "PERMISSION_DENIED");
    let denied_write = ClinicalRecords {
        connection: &mut connection,
        access: &access,
    }
    .set_review(
        ReviewInput {
            patient_id: PATIENT.into(),
            section: ReviewSection::Conditions,
            status: InformationStatus::HasEntries,
            source: None,
        },
        None,
        &UuidV7Generator,
        &SystemClock,
    );
    assert_eq!(denied_write.unwrap_err().code, "PERMISSION_DENIED");

    // Allergies stay fully usable and never surface the conditions review.
    let saved = saved_id(
        ClinicalRecords {
            connection: &mut connection,
            access: &access,
        }
        .set_review(
            ReviewInput {
                patient_id: PATIENT.into(),
                section: ReviewSection::Allergies,
                status: InformationStatus::NoneKnown,
                source: None,
            },
            None,
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap(),
    );
    let review = ClinicalRecords {
        connection: &mut connection,
        access: &access,
    }
    .review(PATIENT, ReviewSection::Allergies)
    .unwrap();
    assert_eq!(review.information_status, InformationStatus::NoneKnown);
    assert_eq!(review.version, 1);
    let local: String = connection
        .query_row(
            "SELECT draft FROM clinical_local WHERE operation_id=?1",
            params![saved],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(
        serde_json::from_str::<serde_json::Value>(&local).unwrap()["section"],
        "allergies"
    );
}

fn outbox_payload(connection: &Connection, action: &str) -> serde_json::Value {
    let row: String = connection
        .query_row(
            "SELECT payload FROM sync_outbox WHERE action=?1 ORDER BY rowid DESC LIMIT 1",
            params![action],
            |row| row.get(0),
        )
        .unwrap();
    serde_json::from_str(&row).unwrap()
}

#[test]
fn clinical_writes_default_missing_source_to_unknown_and_never_serialize_null() {
    let db = Database::new();
    let mut connection = db.open();
    seed_patient(&connection);
    let access = access();
    let date = NaiveDate::from_ymd_opt(2026, 2, 28).unwrap();

    let first = saved_id(
        ClinicalRecords {
            connection: &mut connection,
            access: &access,
        }
        .set_sex_at_birth(
            SexAtBirthInput {
                patient_id: PATIENT.into(),
                sex: Some(SexAtBirth::Male),
                source: None,
                as_of: date,
            },
            None,
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap(),
    );
    assert_eq!(
        outbox_payload(&connection, "SetPatientSexAtBirth"),
        json!({"sexAtBirth":"male","sourceType":"unknown"})
    );
    let draft: serde_json::Value = serde_json::from_str(
        &connection
            .query_row(
                "SELECT draft FROM clinical_local WHERE action='SetPatientSexAtBirth'",
                [],
                |row| row.get::<_, String>(0),
            )
            .unwrap(),
    )
    .unwrap();
    assert_eq!(draft["sourceType"], "unknown");

    // Clearing the sex is a valid write with an explicit source…
    let second = saved_id(
        ClinicalRecords {
            connection: &mut connection,
            access: &access,
        }
        .set_sex_at_birth(
            SexAtBirthInput {
                patient_id: PATIENT.into(),
                sex: None,
                source: Some(SourceType::Professional),
                as_of: date,
            },
            Some(EditBase::LocalOperation(
                OperationId::try_from(first).unwrap(),
            )),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap(),
    );
    assert_eq!(
        outbox_payload(&connection, "SetPatientSexAtBirth"),
        json!({"sexAtBirth":null,"sourceType":"professional"})
    );
    // …and with the source omitted.
    saved_id(
        ClinicalRecords {
            connection: &mut connection,
            access: &access,
        }
        .set_sex_at_birth(
            SexAtBirthInput {
                patient_id: PATIENT.into(),
                sex: None,
                source: None,
                as_of: date,
            },
            Some(EditBase::LocalOperation(
                OperationId::try_from(second).unwrap(),
            )),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap(),
    );
    assert_eq!(
        outbox_payload(&connection, "SetPatientSexAtBirth"),
        json!({"sexAtBirth":null,"sourceType":"unknown"})
    );

    // Reviews follow the same default; a missing source never becomes null.
    saved_id(
        ClinicalRecords {
            connection: &mut connection,
            access: &access,
        }
        .set_review(
            ReviewInput {
                patient_id: PATIENT.into(),
                section: ReviewSection::Allergies,
                status: InformationStatus::NoneKnown,
                source: None,
            },
            None,
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap(),
    );
    assert_eq!(
        outbox_payload(&connection, "SetPatientClinicalSectionReview"),
        json!({
            "section":"allergies",
            "informationStatus":"none_known",
            "sourceType":"unknown"
        })
    );
}

#[test]
fn legacy_operations_with_null_source_are_preserved_byte_for_byte() {
    let db = Database::new();
    let mut connection = db.open();
    seed_patient(&connection);
    let access = access();

    // An operation persisted before this fix may carry sourceType:null;
    // it must keep its identity, payload and dependencies for remote review.
    let tx = connection.transaction().unwrap();
    let legacy = record_operation(
        &tx,
        &crate::components::sync::adapters::outbound::SqliteOperationStore,
        &UuidV7Generator,
        &SystemClock,
        crate::components::sync::domain::NewOperation {
            context: scope(),
            depends_on: vec![],
            action: "SetPatientSexAtBirth".into(),
            entity_type: "patient_clinical_profile".into(),
            entity_key: json!(PATIENT),
            expected_version: 0,
            payload: json!({"sexAtBirth":"male","sourceType":null}),
            occurred_at_local: None,
        },
    )
    .unwrap();
    tx.execute(
        "INSERT INTO clinical_local (account_id,user_id,device_id,operation_id,entity_type,entity_id,patient_id,action,expected_version,base_operation_id,depends_on,payload,draft,created_at)
         VALUES (?1,?2,?3,?4,'patient_clinical_profile',?5,?6,'SetPatientSexAtBirth',0,NULL,'[]',?7,?8,1)",
        params![
            scope().account_id.as_str(),
            scope().user_id.as_str(),
            scope().device_id.as_str(),
            legacy.to_string(),
            PATIENT,
            PATIENT,
            "{\"sexAtBirth\":\"male\",\"sourceType\":null}",
            "{\"patientId\":\"019a1234-0000-7000-8000-000000000011\",\"sexAtBirth\":\"male\",\"sourceType\":null,\"birthDate\":null,\"version\":1,\"patientVersion\":1,\"ageAsOf\":\"2026-02-28\",\"ageYears\":null}"
        ],
    )
    .unwrap();
    tx.commit().unwrap();
    let legacy_payload: String = connection
        .query_row(
            "SELECT payload FROM sync_outbox WHERE operation_id=?1",
            params![legacy.to_string()],
            |row| row.get(0),
        )
        .unwrap();

    // A new, valid write must not disturb the legacy invalid one.
    let date = NaiveDate::from_ymd_opt(2026, 2, 28).unwrap();
    let outcome = ClinicalRecords {
        connection: &mut connection,
        access: &access,
    }
    .set_sex_at_birth(
        SexAtBirthInput {
            patient_id: PATIENT.into(),
            sex: Some(SexAtBirth::Female),
            source: Some(SourceType::Patient),
            as_of: date,
        },
        None,
        &UuidV7Generator,
        &SystemClock,
    );
    assert_eq!(outcome.unwrap_err().code, "VERSION_CONFLICT");
    let outcome = ClinicalRecords {
        connection: &mut connection,
        access: &access,
    }
    .set_sex_at_birth(
        SexAtBirthInput {
            patient_id: PATIENT.into(),
            sex: Some(SexAtBirth::Female),
            source: Some(SourceType::Patient),
            as_of: date,
        },
        Some(EditBase::LocalOperation(
            OperationId::try_from(legacy.to_string()).unwrap(),
        )),
        &UuidV7Generator,
        &SystemClock,
    )
    .unwrap();
    assert!(matches!(outcome, MutationOutcome::Saved { .. }));

    let preserved: String = connection
        .query_row(
            "SELECT payload FROM sync_outbox WHERE operation_id=?1",
            params![legacy.to_string()],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(preserved, legacy_payload);
    assert!(preserved.contains("\"sourceType\":null"));
    let count: i64 = connection
        .query_row(
            "SELECT count(*) FROM clinical_local WHERE operation_id=?1",
            params![legacy.to_string()],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(count, 1);
}

#[test]
fn review_derivation_is_isolated_per_entity_and_tracks_the_last_entry() {
    let db = Database::new();
    let mut connection = db.open();
    seed_patient(&connection);
    let access = access();
    let date = NaiveDate::from_ymd_opt(2026, 2, 28).unwrap();

    // An empty section is not_recorded, never none_known.
    let empty = ClinicalRecords {
        connection: &mut connection,
        access: &access,
    }
    .review(PATIENT, ReviewSection::Allergies)
    .unwrap();
    assert_eq!(empty.information_status, InformationStatus::NotRecorded);
    assert_eq!(empty.active_count, 0);

    // The first allergy derives has_entries on allergies only.
    let allergy = saved_id(
        ClinicalRecords {
            connection: &mut connection,
            access: &access,
        }
        .create_allergy(
            NewAllergy {
                patient_id: PATIENT.into(),
                substance: "Synthetic substance".into(),
                kind: AllergyType::Allergy,
                reaction_description: None,
                reaction_severity: None,
                clinical_status: AllergyClinicalStatus::Active,
                verification_status: AllergyVerificationStatus::Unconfirmed,
                source_type: SourceType::Patient,
                onset_date: None,
                last_occurrence_date: None,
            },
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap(),
    );
    let allergies = ClinicalRecords {
        connection: &mut connection,
        access: &access,
    }
    .review(PATIENT, ReviewSection::Allergies)
    .unwrap();
    assert_eq!(allergies.information_status, InformationStatus::HasEntries);
    // Conditions of the same patient remain untouched: no condition exists.
    let conditions = ClinicalRecords {
        connection: &mut connection,
        access: &access,
    }
    .review(PATIENT, ReviewSection::Conditions)
    .unwrap();
    assert_eq!(
        conditions.information_status,
        InformationStatus::NotRecorded
    );
    assert_eq!(conditions.active_count, 0);

    // Removing the last entry derives unknown, and unrelated entities
    // (profile writes, condition intentions) never change that derivation.
    let allergy_id = entity_id(&connection);
    ClinicalRecords {
        connection: &mut connection,
        access: &access,
    }
    .invalidate_allergy(
        &allergy_id,
        EditBase::LocalOperation(OperationId::try_from(allergy).unwrap()),
        Some("Synthetic correction".into()),
        &UuidV7Generator,
        &SystemClock,
    )
    .unwrap();
    saved_id(
        ClinicalRecords {
            connection: &mut connection,
            access: &access,
        }
        .set_sex_at_birth(
            SexAtBirthInput {
                patient_id: PATIENT.into(),
                sex: Some(SexAtBirth::Female),
                source: None,
                as_of: date,
            },
            None,
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap(),
    );
    saved_id(
        ClinicalRecords {
            connection: &mut connection,
            access: &access,
        }
        .create_condition(
            NewCondition {
                patient_id: PATIENT.into(),
                name: "Synthetic condition".into(),
                clinical_status: ConditionClinicalStatus::Active,
                verification_status: ConditionVerificationStatus::Unconfirmed,
                source_type: SourceType::Patient,
                onset_date: None,
                abatement_date: None,
                icd10_code: None,
                icd10_display: None,
            },
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap(),
    );
    let allergies = ClinicalRecords {
        connection: &mut connection,
        access: &access,
    }
    .review(PATIENT, ReviewSection::Allergies)
    .unwrap();
    assert_eq!(allergies.information_status, InformationStatus::Unknown);
    assert_eq!(allergies.active_count, 0);
    // The condition lands on the conditions review, not on allergies.
    let conditions = ClinicalRecords {
        connection: &mut connection,
        access: &access,
    }
    .review(PATIENT, ReviewSection::Conditions)
    .unwrap();
    assert_eq!(conditions.information_status, InformationStatus::HasEntries);
    assert_eq!(conditions.active_count, 1);
}

#[test]
fn invalid_dates_and_blank_texts_are_rejected_without_new_intentions() {
    let db = Database::new();
    let mut connection = db.open();
    seed_patient(&connection);
    let access = access();
    let created = saved_id(
        ClinicalRecords {
            connection: &mut connection,
            access: &access,
        }
        .create_condition(
            NewCondition {
                patient_id: PATIENT.into(),
                name: "Synthetic condition".into(),
                clinical_status: ConditionClinicalStatus::Active,
                verification_status: ConditionVerificationStatus::Unconfirmed,
                source_type: SourceType::Patient,
                onset_date: None,
                abatement_date: None,
                icd10_code: None,
                icd10_display: None,
            },
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap(),
    );
    let id = entity_id(&connection);

    // A patch with an impossible date or a blank name is rolled back whole.
    let patch = ClinicalRecords {
        connection: &mut connection,
        access: &access,
    }
    .update_condition(
        &id,
        EditBase::LocalOperation(OperationId::try_from(created.clone()).unwrap()),
        json!({"onsetDate":"2026-02-30"}),
        &UuidV7Generator,
        &SystemClock,
    );
    assert_eq!(patch.unwrap_err().code, "VALIDATION_ERROR");
    let patch = ClinicalRecords {
        connection: &mut connection,
        access: &access,
    }
    .update_condition(
        &id,
        EditBase::LocalOperation(OperationId::try_from(created.clone()).unwrap()),
        json!({"name":"   "}),
        &UuidV7Generator,
        &SystemClock,
    );
    assert_eq!(patch.unwrap_err().code, "VALIDATION_ERROR");
    // A nonexistent month in a valid-looking shape is rejected too.
    let patch = ClinicalRecords {
        connection: &mut connection,
        access: &access,
    }
    .update_condition(
        &id,
        EditBase::LocalOperation(OperationId::try_from(created.clone()).unwrap()),
        json!({"onsetDate":"2026-13"}),
        &UuidV7Generator,
        &SystemClock,
    );
    assert_eq!(patch.unwrap_err().code, "VALIDATION_ERROR");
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

    // Valid partial dates and untouched texts still pass through unchanged.
    let updated = saved_id(
        ClinicalRecords {
            connection: &mut connection,
            access: &access,
        }
        .update_condition(
            &id,
            EditBase::LocalOperation(OperationId::try_from(created).unwrap()),
            json!({"onsetDate":"2026"}),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap(),
    );
    let condition: Condition = serde_json::from_value(
        ClinicalRecords {
            connection: &mut connection,
            access: &access,
        }
        .read(Section::Conditions, &id)
        .unwrap()
        .visible()
        .unwrap()
        .clone(),
    )
    .unwrap();
    assert_eq!(condition.onset_date.unwrap().as_str(), "2026");

    // Blank names, substances, reactions and reasons fail at every entry point.
    assert!(
        ClinicalRecords {
            connection: &mut connection,
            access: &access,
        }
        .create_condition(
            NewCondition {
                patient_id: PATIENT.into(),
                name: "   ".into(),
                clinical_status: ConditionClinicalStatus::Active,
                verification_status: ConditionVerificationStatus::Unconfirmed,
                source_type: SourceType::Patient,
                onset_date: None,
                abatement_date: None,
                icd10_code: None,
                icd10_display: None,
            },
            &UuidV7Generator,
            &SystemClock,
        )
        .is_err()
    );
    assert!(
        ClinicalRecords {
            connection: &mut connection,
            access: &access,
        }
        .create_allergy(
            NewAllergy {
                patient_id: PATIENT.into(),
                substance: " ".into(),
                kind: AllergyType::Allergy,
                reaction_description: None,
                reaction_severity: None,
                clinical_status: AllergyClinicalStatus::Active,
                verification_status: AllergyVerificationStatus::Unconfirmed,
                source_type: SourceType::Patient,
                onset_date: None,
                last_occurrence_date: None,
            },
            &UuidV7Generator,
            &SystemClock,
        )
        .is_err()
    );
    let blank_reason = ClinicalRecords {
        connection: &mut connection,
        access: &access,
    }
    .invalidate_condition(
        &id,
        EditBase::LocalOperation(OperationId::try_from(updated).unwrap()),
        Some("   ".into()),
        &UuidV7Generator,
        &SystemClock,
    );
    assert_eq!(blank_reason.unwrap_err().code, "VALIDATION_ERROR");
    assert_eq!(
        connection
            .query_row("SELECT count(*) FROM sync_outbox", [], |row| row
                .get::<_, i64>(0))
            .unwrap(),
        2
    );
}

#[test]
fn entered_in_error_is_terminal_for_updates_and_new_invalidations() {
    let db = Database::new();
    let mut connection = db.open();
    seed_patient(&connection);
    let access = access();
    let created = saved_id(
        ClinicalRecords {
            connection: &mut connection,
            access: &access,
        }
        .create_condition(
            NewCondition {
                patient_id: PATIENT.into(),
                name: "Synthetic condition".into(),
                clinical_status: ConditionClinicalStatus::Active,
                verification_status: ConditionVerificationStatus::Unconfirmed,
                source_type: SourceType::Patient,
                onset_date: None,
                abatement_date: None,
                icd10_code: None,
                icd10_display: None,
            },
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap(),
    );
    let id = entity_id(&connection);
    let base = EditBase::LocalOperation(OperationId::try_from(created).unwrap());

    // Refuted stays editable and is not an annulment.
    let refuted = saved_id(
        ClinicalRecords {
            connection: &mut connection,
            access: &access,
        }
        .update_condition(
            &id,
            base.clone(),
            json!({"verificationStatus":"refuted"}),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap(),
    );
    let refute_base = EditBase::LocalOperation(OperationId::try_from(refuted).unwrap());
    let annulled = saved_id(
        ClinicalRecords {
            connection: &mut connection,
            access: &access,
        }
        .invalidate_condition(
            &id,
            refute_base.clone(),
            Some("Synthetic correction".into()),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap(),
    );

    // Terminal provisional state: update, re-invalidation and a verification
    // patch trying to reopen are all rejected before any Outbox write.
    let update = ClinicalRecords {
        connection: &mut connection,
        access: &access,
    }
    .update_condition(
        &id,
        EditBase::LocalOperation(OperationId::try_from(annulled.clone()).unwrap()),
        json!({"name":"Reopened"}),
        &UuidV7Generator,
        &SystemClock,
    );
    assert_eq!(update.unwrap_err().code, "INVALID_STATE_TRANSITION");
    let reopen = ClinicalRecords {
        connection: &mut connection,
        access: &access,
    }
    .update_condition(
        &id,
        EditBase::LocalOperation(OperationId::try_from(annulled.clone()).unwrap()),
        json!({"verificationStatus":"confirmed"}),
        &UuidV7Generator,
        &SystemClock,
    );
    assert_eq!(reopen.unwrap_err().code, "INVALID_STATE_TRANSITION");
    let again = ClinicalRecords {
        connection: &mut connection,
        access: &access,
    }
    .invalidate_condition(
        &id,
        EditBase::LocalOperation(OperationId::try_from(annulled.clone()).unwrap()),
        Some("Synthetic again".into()),
        &UuidV7Generator,
        &SystemClock,
    );
    assert_eq!(again.unwrap_err().code, "INVALID_STATE_TRANSITION");
    assert_eq!(
        connection
            .query_row("SELECT count(*) FROM sync_outbox", [], |row| row
                .get::<_, i64>(0))
            .unwrap(),
        3
    );
    assert_eq!(
        connection
            .query_row("SELECT count(*) FROM clinical_local", [], |row| row
                .get::<_, i64>(0))
            .unwrap(),
        3
    );
    // The visible provisional draft is still the annulment, untouched.
    let visible: Condition = serde_json::from_value(
        ClinicalRecords {
            connection: &mut connection,
            access: &access,
        }
        .read(Section::Conditions, &id)
        .unwrap()
        .visible()
        .unwrap()
        .clone(),
    )
    .unwrap();
    assert_eq!(
        visible.verification_status,
        ConditionVerificationStatus::EnteredInError
    );
    assert_eq!(
        visible.correction_reason.as_deref(),
        Some("Synthetic correction")
    );

    // A terminal accepted state (synced) is rejected the same way.
    const PATIENT_B: &str = "019a1234-0000-7000-8000-000000000012";
    seed_patient_with(&connection, PATIENT_B);
    let accepted = json!({
        "conditionId":"019a1234-0000-7000-8000-000000000020",
        "patientId": PATIENT_B,
        "name":"Accepted condition",
        "clinicalStatus":"active",
        "verificationStatus":"entered-in-error",
        "sourceType":"patient",
        "onsetDate":null,
        "abatementDate":null,
        "correctionReason":"Accepted correction",
        "version":4
    });
    {
        let tx = connection.transaction().unwrap();
        crate::components::clinical_records::adapters::outbound::upsert_accepted(
            &tx,
            &scope(),
            "clinical_condition_view",
            "019a1234-0000-7000-8000-000000000020",
            PATIENT_B,
            None,
            &accepted,
            4,
        )
        .unwrap();
        tx.commit().unwrap();
    }
    let update = ClinicalRecords {
        connection: &mut connection,
        access: &access,
    }
    .update_condition(
        "019a1234-0000-7000-8000-000000000020",
        EditBase::Accepted(4),
        json!({"name":"Changed"}),
        &UuidV7Generator,
        &SystemClock,
    );
    assert_eq!(update.unwrap_err().code, "INVALID_STATE_TRANSITION");
    let again = ClinicalRecords {
        connection: &mut connection,
        access: &access,
    }
    .invalidate_condition(
        "019a1234-0000-7000-8000-000000000020",
        EditBase::Accepted(4),
        Some("Again".into()),
        &UuidV7Generator,
        &SystemClock,
    );
    assert_eq!(again.unwrap_err().code, "INVALID_STATE_TRANSITION");
    assert_eq!(
        connection
            .query_row("SELECT count(*) FROM sync_outbox", [], |row| row
                .get::<_, i64>(0))
            .unwrap(),
        3
    );
}

#[test]
fn allergies_in_entered_in_error_reject_updates_and_new_invalidations() {
    let db = Database::new();
    let mut connection = db.open();
    seed_patient(&connection);
    let access = access();
    let created = saved_id(
        ClinicalRecords {
            connection: &mut connection,
            access: &access,
        }
        .create_allergy(
            NewAllergy {
                patient_id: PATIENT.into(),
                substance: "Synthetic substance".into(),
                kind: AllergyType::Allergy,
                reaction_description: Some("Synthetic reaction".into()),
                reaction_severity: None,
                clinical_status: AllergyClinicalStatus::Active,
                verification_status: AllergyVerificationStatus::Unconfirmed,
                source_type: SourceType::Patient,
                onset_date: None,
                last_occurrence_date: None,
            },
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap(),
    );
    let id = entity_id(&connection);
    let annulled = saved_id(
        ClinicalRecords {
            connection: &mut connection,
            access: &access,
        }
        .invalidate_allergy(
            &id,
            EditBase::LocalOperation(OperationId::try_from(created).unwrap()),
            Some("Synthetic correction".into()),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap(),
    );
    let base = EditBase::LocalOperation(OperationId::try_from(annulled).unwrap());
    let update = ClinicalRecords {
        connection: &mut connection,
        access: &access,
    }
    .update_allergy(
        &id,
        base.clone(),
        json!({"substance":"Changed"}),
        &UuidV7Generator,
        &SystemClock,
    );
    assert_eq!(update.unwrap_err().code, "INVALID_STATE_TRANSITION");
    let again = ClinicalRecords {
        connection: &mut connection,
        access: &access,
    }
    .invalidate_allergy(
        &id,
        base,
        Some("Again".into()),
        &UuidV7Generator,
        &SystemClock,
    );
    assert_eq!(again.unwrap_err().code, "INVALID_STATE_TRANSITION");
    assert_eq!(
        connection
            .query_row("SELECT count(*) FROM sync_outbox", [], |row| row
                .get::<_, i64>(0))
            .unwrap(),
        2
    );
}

#[test]
fn perinatal_profile_preserves_sex_at_birth_validates_ranges_and_queues_outbox() {
    let db = Database::new();
    let mut connection = db.open();
    seed_account_modules(&connection, &scope(), "VE", "[\"pediatrics\"]");
    seed_patient(&connection);
    let access = access();
    let date = NaiveDate::from_ymd_opt(2026, 12, 12).unwrap();

    // Days without weeks are rejected.
    let bad = ClinicalRecords {
        connection: &mut connection,
        access: &access,
    }
    .set_perinatal_profile(
        PerinatalProfileInput {
            patient_id: PATIENT.into(),
            gestational_age_weeks: None,
            gestational_age_days: Some(Some(3)),
            birth_weight_g: None,
            delivery_mode: None,
            apgar_1min: None,
            apgar_5min: None,
            birth_length_cm: None,
            birth_head_circumference_cm: None,
            blood_type_rh: None,
            prenatal_visits_count: None,
            prenatal_complications_note: None,
            perinatal_complications_note: None,
            nicu_stay_days: None,
            neonatal_jaundice: None,
            source: None,
            as_of: date,
        },
        None,
        &UuidV7Generator,
        &SystemClock,
    );
    assert_eq!(bad.unwrap_err().code, "VALIDATION_ERROR");

    // First create with sex_at_birth, then update perinatal preserving sex_at_birth.
    let sex_id = saved_id(
        ClinicalRecords {
            connection: &mut connection,
            access: &access,
        }
        .set_sex_at_birth(
            SexAtBirthInput {
                patient_id: PATIENT.into(),
                sex: Some(SexAtBirth::Female),
                source: Some(SourceType::Professional),
                as_of: date,
            },
            None,
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap(),
    );

    let peri_id = saved_id(
        ClinicalRecords {
            connection: &mut connection,
            access: &access,
        }
        .set_perinatal_profile(
            PerinatalProfileInput {
                patient_id: PATIENT.into(),
                gestational_age_weeks: Some(Some(34)),
                gestational_age_days: Some(Some(3)),
                birth_weight_g: Some(Some(2100)),
                delivery_mode: None,
                apgar_1min: None,
                apgar_5min: None,
                birth_length_cm: None,
                birth_head_circumference_cm: None,
                blood_type_rh: None,
                prenatal_visits_count: None,
                prenatal_complications_note: None,
                perinatal_complications_note: None,
                nicu_stay_days: None,
                neonatal_jaundice: None,
                source: None,
                as_of: date,
            },
            Some(EditBase::LocalOperation(
                OperationId::try_from(sex_id).unwrap(),
            )),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap(),
    );

    let profile = ClinicalRecords {
        connection: &mut connection,
        access: &access,
    }
    .profile(PATIENT, date)
    .unwrap();
    assert_eq!(profile.sex_at_birth, Some(SexAtBirth::Female));
    assert_eq!(profile.gestational_age_weeks, Some(34));
    assert_eq!(profile.gestational_age_days, Some(3));
    assert_eq!(profile.birth_weight_g, Some(2100));
    assert_eq!(profile.version, 2);

    let payload = outbox_payload(&connection, "SetPatientPerinatalProfile");
    assert_eq!(payload["gestationalAgeWeeks"], 34);
    assert_eq!(payload["gestationalAgeDays"], 3);
    assert_eq!(payload["birthWeightG"], 2100);
    assert!(payload.get("sourceType").is_none());
    assert_ne!(peri_id, "");
}
