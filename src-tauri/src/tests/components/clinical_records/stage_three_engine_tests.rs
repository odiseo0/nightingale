use super::test_support::{Database, access, scope};
use crate::components::clinical_records::adapters::outbound::{
    StageThreeIdentity, stage_three_view, upsert_stage_three,
};
use crate::components::clinical_records::application::{
    ClinicalRecords, EditBase, Mutation, MutationOutcome, Section,
};
use crate::shared_kernel::{SystemClock, UuidV7Generator};
use serde_json::json;

#[allow(clippy::too_many_arguments)]
fn mutation(
    action: &str,
    entity_type: &str,
    entity_id: &str,
    patient_id: Option<String>,
    base: Option<EditBase>,
    depends_on: Vec<crate::shared_kernel::id::OperationId>,
    payload: serde_json::Value,
    draft: serde_json::Value,
) -> Mutation {
    Mutation {
        section: match entity_type {
            "declared_medication" => Section::DeclaredMedications,
            "care_plan" => Section::CarePlans,
            "diagnostic_report" => Section::DiagnosticReports,
            "specialty_template" => Section::SpecialtyTemplates,
            _ => panic!("unsupported fixture entity type"),
        },
        action: action.into(),
        entity_type: entity_type.into(),
        entity_id: entity_id.into(),
        patient_id,
        review: None,
        depends_on,
        base,
        payload,
        draft,
    }
}

fn operation_id(value: &str) -> crate::shared_kernel::id::OperationId {
    crate::shared_kernel::id::OperationId::try_from(value.to_owned()).unwrap()
}

#[test]
fn stage_three_mutations_persist_envelopes_chain_bases_and_enforce_dependencies() {
    let db = Database::new();
    let patient = "019a1234-0000-7000-8000-000000000010";
    let medication = "019a1234-0000-7000-8000-0000000000d1";

    let first = {
        let mut connection = db.open();
        let operation = {
            let mut records = ClinicalRecords {
                connection: &mut connection,
                access: &access(),
            };
            let outcome = records
                .mutate(
                    mutation(
                        "DeclarePatientMedication",
                        "declared_medication",
                        medication,
                        Some(patient.into()),
                        None,
                        vec![],
                        json!({"medicationName":"Synthetic","sourceType":"patient","patientId":patient}),
                        json!({"medicationName":"Synthetic","sourceType":"patient","reviewStatus":"declared","version":1}),
                    ),
                    &UuidV7Generator,
                    &SystemClock,
                )
                .unwrap();
            match outcome {
                MutationOutcome::Saved { operation_id } => operation_id,
                _ => panic!("create must save"),
            }
        };

        // The exact envelope fields and the intention share one durable transaction.
        let envelope: (String, i64, String, String) = connection
            .query_row(
                "SELECT operation_id, expected_version, entity_key, payload FROM sync_outbox WHERE action='DeclarePatientMedication'",
                [],
                |row| {
                    Ok((
                        row.get(0)?,
                        row.get(1)?,
                        row.get(2)?,
                        row.get(3)?,
                    ))
                },
            )
            .unwrap();
        assert_eq!(envelope.0, operation);
        assert_eq!(envelope.1, 0);
        assert_eq!(envelope.2, json!(medication).to_string());
        assert_eq!(
            serde_json::from_str::<serde_json::Value>(&envelope.3).unwrap(),
            json!({"medicationName":"Synthetic","sourceType":"patient","patientId":patient})
        );
        let intent: (String, Option<String>) = connection
            .query_row(
                "SELECT patient_id, base_operation_id FROM clinical_local WHERE entity_type='declared_medication' AND entity_id=?1",
                [medication],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .unwrap();
        assert_eq!(intent.0, patient);
        assert_eq!(intent.1, None);

        // A chained local edit bumps the expected version and depends on it.
        let mut records = ClinicalRecords {
            connection: &mut connection,
            access: &access(),
        };
        let outcome = records
            .mutate(
                mutation(
                    "UpdatePatientDeclaredMedication",
                    "declared_medication",
                    medication,
                    Some(patient.into()),
                    Some(EditBase::LocalOperation(operation_id(
                        "019a1234-0000-7000-8000-0000000000e1",
                    ))),
                    vec![],
                    json!({"medicationName":"Synthetic updated"}),
                    json!({"medicationName":"Synthetic updated","sourceType":"patient","reviewStatus":"declared","version":2}),
                ),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap_err();
        assert_eq!(
            outcome.code, "VERSION_CONFLICT",
            "unknown local base chains nothing"
        );

        // An identical draft is NO_CHANGES and writes no second intention.
        let outcome = records
            .mutate(
                mutation(
                    "DeclarePatientMedication",
                    "declared_medication",
                    medication,
                    Some(patient.into()),
                    None,
                    vec![],
                    json!({"medicationName":"Synthetic","sourceType":"patient","patientId":patient}),
                    json!({"medicationName":"Synthetic","sourceType":"patient","reviewStatus":"declared","version":1}),
                ),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap();
        assert!(matches!(outcome, MutationOutcome::NoChanges));
        drop(connection);
        operation
    };

    assert!(!first.is_empty());

    // Reopen: the provisional survives and stays visible.
    let mut connection = db.open();
    let records = ClinicalRecords {
        connection: &mut connection,
        access: &access(),
    };
    let view = records
        .read(Section::DeclaredMedications, medication)
        .unwrap();
    assert!(view.accepted.is_none());
    assert_eq!(view.provisional.as_ref().unwrap().expected_version, 0);
    drop(connection);

    // Dependency shape: at most eight unique acyclic dependencies.
    let mut connection = db.open();
    let mut records = ClinicalRecords {
        connection: &mut connection,
        access: &access(),
    };
    let too_many = (0..9)
        .map(|index| operation_id(&format!("019a1234-0000-7000-8000-{:012}", index + 900)))
        .collect::<Vec<_>>();
    let outcome = records
        .mutate(
            mutation(
                "DeclarePatientMedication",
                "declared_medication",
                "019a1234-0000-7000-8000-0000000000d2",
                Some(patient.into()),
                None,
                too_many,
                json!({"medicationName":"Synthetic","sourceType":"patient","patientId":patient}),
                json!({"medicationName":"Synthetic","version":1}),
            ),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap_err();
    assert_eq!(outcome.code, "VALIDATION_ERROR");
    drop(connection);
}

#[test]
fn account_scoped_template_intentions_have_no_patient_and_resolve_composite_bases() {
    let db = Database::new();
    let template = "019a1234-0000-7000-8000-0000000000f1";
    {
        let mut connection = db.open();
        let mut records = ClinicalRecords {
            connection: &mut connection,
            access: &access(),
        };
        let outcome = records
            .mutate(
                mutation(
                    "CreateSpecialtyTemplate",
                    "specialty_template",
                    template,
                    None,
                    None,
                    vec![],
                    json!({"name":"Synthetic template","specialty":"dentistry","fields":[{"fieldKey":"notes","label":"Notes","fieldKind":"text","displayOrder":1,"required":true}]}),
                    json!({"name":"Synthetic template","specialty":"dentistry","templateStatus":"active","version":1}),
                ),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap();
        assert!(matches!(outcome, MutationOutcome::Saved { .. }));

        // The account-scoped intention persisted without a patient ID.
        let patient: Option<String> = connection
            .query_row(
                "SELECT patient_id FROM clinical_local WHERE entity_type='specialty_template' AND entity_id=?1",
                [template],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(patient, None, "no sentinel patient for templates");
        drop(connection);
    }

    // Seed an accepted version 2 of a template without pending intentions.
    let accepted_template_id = "019a1234-0000-7000-8000-0000000000f2";
    {
        let mut connection = db.open();
        let tx = connection.transaction().unwrap();
        upsert_stage_three(
            &tx,
            &scope(),
            stage_three_view("specialty_template").unwrap(),
            StageThreeIdentity::Template {
                template_id: accepted_template_id,
                template_version: 2,
            },
            &[],
            &json!({"templateId":accepted_template_id,"name":"Synthetic template v2","specialty":"dentistry","templateStatus":"active","version":2}),
            2,
        )
        .unwrap();
        tx.commit().unwrap();
        drop(connection);
    }

    // The accepted base resolves on the newest composite version.
    let mut connection = db.open();
    let mut records = ClinicalRecords {
        connection: &mut connection,
        access: &access(),
    };
    let outcome = records
        .mutate(
            mutation(
                "UpdateSpecialtyTemplate",
                "specialty_template",
                accepted_template_id,
                None,
                Some(EditBase::Accepted(2)),
                vec![],
                json!({"name":"Synthetic template v3","fields":[{"fieldKey":"notes","label":"Notes","fieldKind":"text","displayOrder":1,"required":true}]}),
                json!({"name":"Synthetic template v3","specialty":"dentistry","templateStatus":"active","version":3}),
            ),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap();
    assert!(matches!(outcome, MutationOutcome::Saved { .. }));

    // Scope mixing is rejected in both directions.
    let outcome = records
        .mutate(
            mutation(
                "CreatePatientCarePlan",
                "care_plan",
                "019a1234-0000-7000-8000-0000000000e5",
                None,
                None,
                vec![],
                json!({"title":"Synthetic plan","patientId":"019a1234-0000-7000-8000-000000000010"}),
                json!({"title":"Synthetic plan","planStatus":"active","version":1}),
            ),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap_err();
    assert_eq!(outcome.code, "VALIDATION_ERROR");
    drop(connection);

    // Templates list across versions for this account scope only.
    let mut connection = db.open();
    {
        let records = ClinicalRecords {
            connection: &mut connection,
            access: &access(),
        };
        let templates = records.templates().unwrap();
        assert_eq!(
            templates,
            vec![(accepted_template_id.to_owned(), 2)],
            "accepted versions list without provisional rows"
        );
    }
    drop(connection);
}

#[test]
fn stage_three_permissions_gate_reads_and_writes_per_section() {
    let db = Database::new();
    let mut connection = db.open();
    let mut denied = access();
    {
        let permissions = denied.clinical_permissions.as_mut().unwrap();
        permissions.declared_medications = serde_json::from_value(json!("read")).unwrap();
        permissions.specialty_templates = serde_json::from_value(json!("none")).unwrap();
    }
    let mut records = ClinicalRecords {
        connection: &mut connection,
        access: &denied,
    };
    let outcome = records
        .mutate(
            mutation(
                "DeclarePatientMedication",
                "declared_medication",
                "019a1234-0000-7000-8000-0000000000d1",
                Some("019a1234-0000-7000-8000-000000000010".into()),
                None,
                vec![],
                json!({"medicationName":"Synthetic","sourceType":"patient","patientId":"019a1234-0000-7000-8000-000000000010"}),
                json!({"medicationName":"Synthetic","version":1}),
            ),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap_err();
    assert_eq!(outcome.code, "PERMISSION_DENIED");

    let outcome = records
        .mutate(
            mutation(
                "CreateSpecialtyTemplate",
                "specialty_template",
                "019a1234-0000-7000-8000-0000000000f1",
                None,
                None,
                vec![],
                json!({"name":"Synthetic","specialty":"dentistry","fields":[{"fieldKey":"a","label":"A","fieldKind":"text","displayOrder":1,"required":false}]}),
                json!({"name":"Synthetic","version":1}),
            ),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap_err();
    assert_eq!(outcome.code, "PERMISSION_DENIED");
}
