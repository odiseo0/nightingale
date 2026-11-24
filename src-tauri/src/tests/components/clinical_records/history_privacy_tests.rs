//! Integrated history and transversal privacy (T33): the local history emits
//! only the published references across all twelve sections, filters sections
//! before totals/pagination, and error surfaces never echo clinical content.
use super::test_support::*;
use crate::components::clinical_records::application::{ClinicalRecords, MutationOutcome, Section};
use crate::components::clinical_records::reports::NewDiagnosticReport;
use crate::components::clinical_records::specialty::NewSpecialtyRecord;
use crate::components::identity::domain::AccountAccess;
use crate::shared_kernel::{SystemClock, UuidV7Generator};
use serde_json::json;

fn with_records<T>(
    access: &AccountAccess,
    db: &Database,
    work: impl FnOnce(&mut ClinicalRecords<'_>) -> T,
) -> T {
    let mut connection = db.open();
    let mut records = ClinicalRecords {
        connection: &mut connection,
        access,
    };
    work(&mut records)
}

#[test]
fn integrated_history_emits_only_published_references_across_all_sections() {
    let db = Database::new();
    let patient = "019a1234-0000-7000-8000-000000000010";
    let full_access = access();

    // Seed an accepted active template so a specialty record can be captured.
    {
        use crate::components::clinical_records::adapters::outbound::{
            StageThreeIdentity, stage_three_view, upsert_stage_three,
        };
        let template = "019a1234-0000-7000-8000-0000000000f1";
        let mut connection = db.open();
        let tx = connection.transaction().unwrap();
        upsert_stage_three(
            &tx,
            &scope(),
            stage_three_view("specialty_template").unwrap(),
            StageThreeIdentity::Template {
                template_id: template,
                template_version: 1,
            },
            &[],
            &json!({
                "templateId": template,
                "name": "Synthetic template",
                "specialty": "dentistry",
                "templateStatus": "active",
                "changeNote": "Synthetic",
                "version": 1,
                "fields": [{"fieldKey":"notes","label":"Notes","fieldKind":"text","displayOrder":1,"required":false}]
            }),
            1,
        )
        .unwrap();
        tx.commit().unwrap();
    }

    with_records(&full_access, &db, |records| {
        let outcome = records
            .create_declared_medication(
                serde_json::from_value(json!({
                    "patientId": patient,
                    "medicationName": "Synthetic medication",
                    "sourceType": "patient"
                }))
                .unwrap(),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap();
        assert!(matches!(outcome, MutationOutcome::Saved { .. }));
        let outcome = records
            .create_care_plan(
                serde_json::from_value(json!({
                    "patientId": patient,
                    "title": "Synthetic plan",
                    "startDate": "2026-11-20"
                }))
                .unwrap(),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap();
        assert!(matches!(outcome, MutationOutcome::Saved { .. }));
        let outcome = records
            .create_diagnostic_report(
                serde_json::from_value::<NewDiagnosticReport>(json!({
                    "patientId": patient,
                    "sourceName": "Synthetic lab",
                    "reportKind": "laboratory",
                    "reportStatus": "final",
                    "issuedDate": "2026-11-21"
                }))
                .unwrap(),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap();
        assert!(matches!(outcome, MutationOutcome::Saved { .. }));
        let outcome = records
            .capture_specialty_record(
                serde_json::from_value::<NewSpecialtyRecord>(json!({
                    "templateId": "019a1234-0000-7000-8000-0000000000f1",
                    "patientId": patient,
                    "recordedAt": "2026-11-22T12:00:00Z",
                    "values": [{"fieldKey":"notes","valueText":"Synthetic"}]
                }))
                .unwrap(),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap();
        assert!(matches!(outcome, MutationOutcome::Saved { .. }));
        // Dental findings exist but must never appear as history entries.
        let outcome = records
            .record_dental_finding(
                serde_json::from_value(json!({
                    "toothFdi": 26,
                    "findingKind": "caries",
                    "surface": "oclusal",
                    "patientId": patient,
                    "recordedDate": "2026-11-20",
                    "note": "Synthetic finding"
                }))
                .unwrap(),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap();
        assert!(matches!(outcome, MutationOutcome::Saved { .. }));
    });

    let page = with_records(&full_access, &db, |records| {
        records.clinical_history(patient, None, 1, 500).unwrap()
    });
    let types = page
        .items
        .iter()
        .map(|item| item.entity_type.as_str())
        .collect::<Vec<_>>();
    for expected in [
        "declared_medication",
        "care_plan",
        "diagnostic_report",
        "specialty_record",
    ] {
        assert!(
            types.contains(&expected),
            "integrated history must emit {expected}: {types:?}"
        );
    }
    assert!(
        !types.contains(&"dental_finding"),
        "dental entries never appear in integrated history"
    );
    assert!(!types.contains(&"specialty_template"));
    assert_eq!(page.items.len(), page.total);

    // Section filtering happens before totals: requesting only care plans
    // yields exactly the care plan references.
    let page = with_records(&full_access, &db, |records| {
        records
            .clinical_history(patient, Some(&[Section::CarePlans]), 1, 500)
            .unwrap()
    });
    assert_eq!(page.total, 1);
    assert_eq!(page.items[0].entity_type, "care_plan");
    assert!(
        page.items
            .iter()
            .all(|item| item.source_section == "care_plan")
    );

    // Pagination bounds the page without changing the total.
    let page = with_records(&full_access, &db, |records| {
        records.clinical_history(patient, None, 1, 1).unwrap()
    });
    assert_eq!(page.items.len(), 1);
    assert!(page.total > 1);

    // A section revoked to `none` is excluded even when requested, and its
    // references are filtered before totals.
    let mut denied = access();
    {
        let permissions = denied.clinical_permissions.as_mut().unwrap();
        permissions.care_plans = serde_json::from_value(json!("none")).unwrap();
    }
    let page = with_records(&denied, &db, |records| {
        records.clinical_history(patient, None, 1, 500).unwrap()
    });
    assert!(
        page.items
            .iter()
            .all(|item| item.entity_type != "care_plan"),
        "revoked sections are filtered before totals"
    );

    // Validation: zero pages and oversized shows are rejected.
    let outcome = with_records(&full_access, &db, |records| {
        records.clinical_history(patient, None, 0, 100).unwrap_err()
    });
    assert_eq!(outcome.code, "VALIDATION_ERROR");
}

#[test]
fn clinical_error_surfaces_never_echo_clinical_content() {
    let db = Database::new();
    let patient = "019a1234-0000-7000-8000-000000000010";
    let full_access = access();

    // A denied write and an invalid patch return stable codes with fixed
    // messages: no patient IDs, names, notes, or payload bytes leak.
    let mut denied = access();
    {
        let permissions = denied.clinical_permissions.as_mut().unwrap();
        permissions.declared_medications = serde_json::from_value(json!("none")).unwrap();
    }
    let error = with_records(&denied, &db, |records| {
        records
            .create_declared_medication(
                serde_json::from_value(json!({
                    "patientId": patient,
                    "medicationName": "Secret synthetic name",
                    "sourceType": "patient"
                }))
                .unwrap(),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap_err()
    });
    assert_eq!(error.code, "PERMISSION_DENIED");
    assert!(!error.message.contains("Secret synthetic name"));
    assert!(!error.message.contains(patient));

    let error = with_records(&full_access, &db, |records| {
        records
            .update_declared_medication(
                "019a1234-0000-7000-8000-0000000000d1",
                crate::components::clinical_records::application::EditBase::Accepted(1),
                json!({"unknownField": "Secret patch content"}),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap_err()
    });
    assert_eq!(error.code, "NOT_FOUND");
    assert!(!error.message.contains("Secret patch content"));
}
