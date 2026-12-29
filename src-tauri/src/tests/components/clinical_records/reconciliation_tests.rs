use super::test_support::*;
use crate::components::clinical_records::NewCondition;
use crate::components::clinical_records::adapters::outbound::upsert_accepted;
use crate::components::clinical_records::application::{ClinicalRecords, MutationOutcome, Section};
use crate::components::clinical_records::domain::*;
use crate::shared_kernel::{SystemClock, UuidV7Generator};
use serde_json::json;

#[test]
fn provisional_retires_only_with_accepted_receipt_and_confirmed_view() {
    let db = Database::new();
    let mut connection = db.open();
    let access = access();
    let outcome = ClinicalRecords {
        connection: &mut connection,
        access: &access,
    }
    .create_condition(
        NewCondition {
            patient_id: "019a1234-0000-7000-8000-000000000011".into(),
            name: "Synthetic".into(),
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
    .unwrap();
    let MutationOutcome::Saved { operation_id } = outcome else {
        panic!("expected save")
    };
    let entity = connection
        .query_row(
            "SELECT entity_id FROM clinical_local WHERE operation_id=?1",
            [&operation_id],
            |row| row.get::<_, String>(0),
        )
        .unwrap();
    let receipt = json!({"operationId":operation_id,"status":"accepted","entityVersion":1,"state":null,"error":null});
    connection
        .execute(
            "UPDATE sync_outbox SET status='accepted',result=?1 WHERE operation_id=?2",
            rusqlite::params![receipt.to_string(), operation_id],
        )
        .unwrap();
    assert!(
        ClinicalRecords {
            connection: &mut connection,
            access: &access
        }
        .read(Section::Conditions, &entity)
        .unwrap()
        .provisional
        .is_some()
    );
    let tx = connection.transaction().unwrap();
    upsert_accepted(&tx,&scope(),"clinical_condition_view",&entity,"019a1234-0000-7000-8000-000000000011",None,&json!({"conditionId":entity,"patientId":"019a1234-0000-7000-8000-000000000011","name":"Synthetic","clinicalStatus":"active","verificationStatus":"unconfirmed","sourceType":"patient","onsetDate":null,"abatementDate":null,"correctionReason":null,"version":1}),1).unwrap();
    tx.commit().unwrap();
    assert!(
        ClinicalRecords {
            connection: &mut connection,
            access: &access
        }
        .read(Section::Conditions, &entity)
        .unwrap()
        .provisional
        .is_none()
    );
    for status in ["conflict", "unknown"] {
        connection
            .execute(
                "UPDATE sync_outbox SET status=?1 WHERE operation_id=?2",
                rusqlite::params![status, operation_id],
            )
            .unwrap();
        assert!(
            ClinicalRecords {
                connection: &mut connection,
                access: &access
            }
            .read(Section::Conditions, &entity)
            .unwrap()
            .provisional
            .is_some()
        );
    }
    assert_eq!(
        connection
            .query_row("SELECT count(*) FROM clinical_local", [], |row| row
                .get::<_, i64>(0))
            .unwrap(),
        1
    );
}
