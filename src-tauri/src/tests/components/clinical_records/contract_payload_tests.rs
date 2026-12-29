use super::test_support::*;
use crate::components::clinical_records::application::{
    ClinicalRecords, EditBase, MutationOutcome, Section,
};
use crate::components::clinical_records::domain::*;
use crate::components::clinical_records::{NewAllergy, NewCondition, ReviewInput, SexAtBirthInput};
use crate::components::sync::adapters::outbound::SqliteOperationStore;
use crate::components::sync::application::OperationStore;
use crate::shared_kernel::id::OperationId;
use crate::shared_kernel::{SystemClock, UuidV7Generator};
use crate::tests::components::sync::contract_tests::check;
use chrono::NaiveDate;
use serde_json::{Value, json};

const PATIENT: &str = "019a1234-0000-7000-8000-000000000011";

fn schema() -> Value {
    serde_json::from_str(include_str!(
        "../../../../../docs/contracts/api-v1/accepted-operations.schema.json"
    ))
    .unwrap()
}

fn seed(connection: &rusqlite::Connection) {
    connection
        .execute(
            "INSERT INTO patient_profile_view (account_id,user_id,device_id,patient_id,full_name,birth_date,phone_code,phone,identification_basis,completion_status,status,created_at,updated_at,version) VALUES (?1,?2,?3,?4,'Synthetic patient','2000-02-29',NULL,NULL,'own_document','complete','active',NULL,NULL,1)",
            rusqlite::params![
                scope().account_id.as_str(),
                scope().user_id.as_str(),
                scope().device_id.as_str(),
                PATIENT
            ],
        )
        .unwrap();
}

fn saved_id(outcome: MutationOutcome) -> String {
    let MutationOutcome::Saved { operation_id } = outcome else {
        panic!("expected save")
    };
    operation_id
}

#[test]
fn the_eight_clinical_actions_persist_contract_valid_envelopes() {
    let db = Database::new();
    let mut connection = db.open();
    seed(&connection);
    let access = access();
    let date = NaiveDate::from_ymd_opt(2026, 2, 28).unwrap();

    // 1. SetPatientSexAtBirth, source omitted: contractual default unknown.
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

    // 2-4. Create, update and invalidate a condition, chained offline.
    let condition_op = saved_id(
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
    let condition_id = connection
        .query_row(
            "SELECT entity_id FROM clinical_local WHERE action='CreatePatientCondition'",
            [],
            |row| row.get::<_, String>(0),
        )
        .unwrap();
    let condition_update = saved_id(
        ClinicalRecords {
            connection: &mut connection,
            access: &access,
        }
        .update_condition(
            &condition_id,
            EditBase::LocalOperation(OperationId::try_from(condition_op.clone()).unwrap()),
            json!({"clinicalStatus":"resolved","abatementDate":"2026-11-17"}),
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
        .invalidate_condition(
            &condition_id,
            EditBase::LocalOperation(OperationId::try_from(condition_update.clone()).unwrap()),
            Some("Synthetic correction".into()),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap(),
    );

    // 5. SetPatientClinicalSectionReview.
    saved_id(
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

    // 6-8. Create, update and invalidate an allergy.
    let allergy_op = saved_id(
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
    let allergy_id = connection
        .query_row(
            "SELECT entity_id FROM clinical_local WHERE action='CreatePatientAllergyIntolerance'",
            [],
            |row| row.get::<_, String>(0),
        )
        .unwrap();
    let allergy_update = saved_id(
        ClinicalRecords {
            connection: &mut connection,
            access: &access,
        }
        .update_allergy(
            &allergy_id,
            EditBase::LocalOperation(OperationId::try_from(allergy_op.clone()).unwrap()),
            json!({"clinicalStatus":"inactive","lastOccurrenceDate":"2026-05"}),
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
        .invalidate_allergy(
            &allergy_id,
            EditBase::LocalOperation(OperationId::try_from(allergy_update.clone()).unwrap()),
            Some("Synthetic correction".into()),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap(),
    );

    // Reopen and validate the envelopes that the use cases really persisted.
    drop(connection);
    let connection = db.open();
    let schema = schema();
    let pending = SqliteOperationStore.list_pending(&connection, 20).unwrap();
    assert_eq!(pending.len(), 8);
    let mut seen = std::collections::BTreeSet::new();
    for operation in &pending {
        let envelope = operation.envelope().unwrap();
        let value = serde_json::to_value(&envelope).unwrap();
        check(&schema, &schema, &value, &envelope.action).unwrap_or_else(|error| panic!("{error}"));
        assert!(seen.insert(envelope.action.clone()));
        if envelope.action == "SetPatientSexAtBirth"
            || envelope.action == "SetPatientClinicalSectionReview"
        {
            assert_eq!(envelope.entity_key, json!(PATIENT));
        }
    }
    assert_eq!(
        seen,
        [
            "CreatePatientAllergyIntolerance",
            "CreatePatientCondition",
            "InvalidatePatientAllergyIntolerance",
            "InvalidatePatientCondition",
            "SetPatientClinicalSectionReview",
            "SetPatientSexAtBirth",
            "UpdatePatientAllergyIntolerance",
            "UpdatePatientCondition",
        ]
        .into_iter()
        .map(str::to_owned)
        .collect()
    );

    // Version and dependency chain of the condition mutations as persisted.
    let by_action: std::collections::HashMap<_, _> = pending
        .iter()
        .map(|operation| {
            let envelope = operation.envelope().unwrap();
            (envelope.action.clone(), envelope)
        })
        .collect();
    let create = &by_action["CreatePatientCondition"];
    assert_eq!(create.entity_key, json!(condition_id));
    assert_eq!(create.expected_version, 0);
    let update = &by_action["UpdatePatientCondition"];
    assert_eq!(update.expected_version, 1);
    assert_eq!(
        update.depends_on,
        vec![OperationId::try_from(condition_op).unwrap()]
    );
    let invalidate = &by_action["InvalidatePatientCondition"];
    assert_eq!(invalidate.expected_version, 2);
    assert_eq!(
        invalidate.depends_on,
        vec![OperationId::try_from(condition_update).unwrap()]
    );
    assert_eq!(
        by_action["InvalidatePatientCondition"].payload,
        json!({"correctionReason":"Synthetic correction"})
    );

    // A legacy envelope with sourceType:null is not contract-valid; the fix
    // must keep such persisted rows untouched (checked in T03 regressions).
    let mut legacy = serde_json::to_value(&by_action["SetPatientSexAtBirth"]).unwrap();
    legacy["payload"]["sourceType"] = Value::Null;
    assert!(check(&schema, &schema, &legacy, "SetPatientSexAtBirth").is_err());

    // The visible clinical state survives reopen with the terminal anulment.
    drop(connection);
    let mut connection = db.open();
    let visible: Condition = serde_json::from_value(
        ClinicalRecords {
            connection: &mut connection,
            access: &access,
        }
        .read(Section::Conditions, &condition_id)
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
}
