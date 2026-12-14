//! Dentistry scenarios (T27–T29, F15): FDI validation, duplicate active
//! rejection, resolve vs entered-in-error, performed-date rules, treatment
//! side-effect freedom, and the six online routes.
use super::test_support::*;
use crate::components::clinical_records::application::{
    ClinicalRecords, EditBase, MutationOutcome,
};
use crate::components::clinical_records::dentistry::{
    DentalFinding, DentalFindingKind, DentalFindingStatus, DentalTreatment, DentalTreatmentStatus,
    NewDentalFinding, NewDentalTreatment, valid_tooth_fdi,
};
use crate::components::identity::domain::AccountAccess;
use crate::shared_kernel::{SystemClock, UuidV7Generator};
use rusqlite::params;
use serde_json::{Value, json};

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

fn local_id(db: &Database, entity_type: &str) -> String {
    db.open()
        .query_row(
            "SELECT entity_id FROM clinical_local WHERE entity_type=?1 ORDER BY created_at DESC LIMIT 1",
            [entity_type],
            |row| row.get(0),
        )
        .unwrap()
}

fn provisional_base(db: &Database, entity_type: &str, id: &str) -> EditBase {
    let connection = db.open();
    let operation_id: String = connection
        .query_row(
            "SELECT operation_id FROM clinical_local WHERE entity_type=?1 AND entity_id=?2 ORDER BY created_at DESC LIMIT 1",
            params![entity_type, id],
            |row| row.get(0),
        )
        .unwrap();
    EditBase::LocalOperation(crate::shared_kernel::id::OperationId::try_from(operation_id).unwrap())
}

fn new_finding(patient: &str, tooth: i64, kind: &str, surface: Value) -> NewDentalFinding {
    serde_json::from_value::<NewDentalFinding>(json!({
        "toothFdi": tooth,
        "findingKind": kind,
        "surface": surface,
        "patientId": patient,
        "recordedDate": "2026-11-20",
        "note": "Synthetic finding"
    }))
    .unwrap()
}

fn visible_finding(records: &ClinicalRecords<'_>, id: &str) -> DentalFinding {
    records
        .dental_finding_view(id)
        .unwrap()
        .visible()
        .cloned()
        .map(|state| serde_json::from_value(state).unwrap())
        .unwrap()
}

fn visible_treatment(records: &ClinicalRecords<'_>, id: &str) -> DentalTreatment {
    records
        .dental_treatment_view(id)
        .unwrap()
        .visible()
        .cloned()
        .map(|state| serde_json::from_value(state).unwrap())
        .unwrap()
}

#[test]
fn fdi_teeth_validate_permanent_and_primary_quadrants() {
    for valid in [11, 18, 26, 38, 41, 48, 51, 55, 65, 71, 85] {
        assert!(valid_tooth_fdi(valid), "FDI {valid} must be valid");
    }
    // Primary quadrants 5–8 only have teeth 1–5, matching API `_valid_fdi`.
    for invalid in [
        0, 9, 10, 19, 29, 49, 50, 56, 58, 66, 78, 88, 89, 99, -1, 260,
    ] {
        assert!(!valid_tooth_fdi(invalid), "FDI {invalid} must be invalid");
    }

    let db = Database::new();
    let patient = "019a1234-0000-7000-8000-000000000010";
    let outcome = with_records(&access(), &db, |records| {
        records
            .record_dental_finding(
                new_finding(patient, 49, "caries", json!(null)),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap_err()
    });
    assert_eq!(outcome.code, "VALIDATION_ERROR");
}

#[test]
fn dental_findings_reject_duplicate_active_and_keep_resolve_distinct() {
    let db = Database::new();
    let patient = "019a1234-0000-7000-8000-000000000010";
    let finding_id = {
        let outcome = with_records(&access(), &db, |records| {
            records
                .record_dental_finding(
                    new_finding(patient, 26, "caries", json!("oclusal")),
                    &UuidV7Generator,
                    &SystemClock,
                )
                .unwrap()
        });
        assert!(matches!(outcome, MutationOutcome::Saved { .. }));
        local_id(&db, "dental_finding")
    };
    let finding = with_records(&access(), &db, |records| {
        visible_finding(records, &finding_id)
    });
    assert_eq!(finding.tooth_fdi, 26);
    assert_eq!(finding.finding_kind, DentalFindingKind::Caries);
    assert_eq!(finding.finding_status, DentalFindingStatus::Active);
    assert_eq!(finding.version, 1);

    // Same patient/tooth/surface/kind is rejected while active.
    let outcome = with_records(&access(), &db, |records| {
        records
            .record_dental_finding(
                new_finding(patient, 26, "caries", json!("oclusal")),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap_err()
    });
    assert_eq!(outcome.code, "DUPLICATE_ENTITY");

    // Different surface or kind, primary dentition, and other patients pass.
    for (tooth, kind, surface) in [
        (26, "caries", json!("mesial")),
        (26, "crown", json!("oclusal")),
        (65, "caries", json!(null)),
    ] {
        let outcome = with_records(&access(), &db, |records| {
            records
                .record_dental_finding(
                    new_finding(patient, tooth, kind, surface),
                    &UuidV7Generator,
                    &SystemClock,
                )
                .unwrap()
        });
        assert!(
            matches!(outcome, MutationOutcome::Saved { .. }),
            "{tooth}/{kind}"
        );
    }

    // Update may move the finding, re-checking duplicates without self-match.
    let base = provisional_base(&db, "dental_finding", &finding_id);
    let outcome = with_records(&access(), &db, |records| {
        records
            .update_dental_finding(
                &finding_id,
                base,
                json!({"findingKind":"filling","correctionReason":"Synthetic correction"}),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap()
    });
    assert!(matches!(outcome, MutationOutcome::Saved { .. }));
    let finding = with_records(&access(), &db, |records| {
        visible_finding(records, &finding_id)
    });
    assert_eq!(finding.finding_kind, DentalFindingKind::Filling);
    assert_eq!(finding.version, 2);

    // Resolving is terminal for edits but stays distinct from retraction, and
    // a resolved finding frees the tooth/surface/kind slot.
    let base = provisional_base(&db, "dental_finding", &finding_id);
    let outcome = with_records(&access(), &db, |records| {
        records
            .resolve_dental_finding(&finding_id, base, &UuidV7Generator, &SystemClock)
            .unwrap()
    });
    assert!(matches!(outcome, MutationOutcome::Saved { .. }));
    let finding = with_records(&access(), &db, |records| {
        visible_finding(records, &finding_id)
    });
    assert_eq!(finding.finding_status, DentalFindingStatus::Resolved);
    assert_eq!(
        finding.record_status,
        crate::components::clinical_records::domain::RecordStatus::Valid
    );

    let base = provisional_base(&db, "dental_finding", &finding_id);
    let outcome = with_records(&access(), &db, |records| {
        records
            .resolve_dental_finding(&finding_id, base, &UuidV7Generator, &SystemClock)
            .unwrap()
    });
    assert!(
        matches!(outcome, MutationOutcome::NoChanges),
        "double resolve is NO_CHANGES"
    );

    let base = provisional_base(&db, "dental_finding", &finding_id);
    let outcome = with_records(&access(), &db, |records| {
        records
            .update_dental_finding(
                &finding_id,
                base,
                json!({"note":"too late"}),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap_err()
    });
    assert_eq!(outcome.code, "INVALID_STATE_TRANSITION");

    let outcome = with_records(&access(), &db, |records| {
        records
            .record_dental_finding(
                new_finding(patient, 26, "filling", json!("oclusal")),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap()
    });
    assert!(
        matches!(outcome, MutationOutcome::Saved { .. }),
        "resolved findings do not block new active ones"
    );

    // Invalidation is retraction, not resolution.
    let finding_id = local_id(&db, "dental_finding");
    let base = provisional_base(&db, "dental_finding", &finding_id);
    let outcome = with_records(&access(), &db, |records| {
        records
            .invalidate_dental_finding(
                &finding_id,
                base,
                Some("Synthetic invalidation".into()),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap()
    });
    assert!(matches!(outcome, MutationOutcome::Saved { .. }));
    let finding = with_records(&access(), &db, |records| {
        visible_finding(records, &finding_id)
    });
    assert_eq!(
        finding.record_status,
        crate::components::clinical_records::domain::RecordStatus::EnteredInError
    );
    let base = provisional_base(&db, "dental_finding", &finding_id);
    let outcome = with_records(&access(), &db, |records| {
        records
            .invalidate_dental_finding(&finding_id, base, None, &UuidV7Generator, &SystemClock)
            .unwrap_err()
    });
    assert_eq!(outcome.code, "INVALID_STATE_TRANSITION");
}

#[test]
fn dental_treatments_require_performed_date_and_never_resolve_the_finding() {
    let db = Database::new();
    let patient = "019a1234-0000-7000-8000-000000000010";
    let other_patient = "019a1234-0000-7000-8000-000000000099";
    let finding_id = {
        let outcome = with_records(&access(), &db, |records| {
            records
                .record_dental_finding(
                    new_finding(patient, 26, "caries", json!("oclusal")),
                    &UuidV7Generator,
                    &SystemClock,
                )
                .unwrap()
        });
        assert!(matches!(outcome, MutationOutcome::Saved { .. }));
        local_id(&db, "dental_finding")
    };

    // Treatments link to a finding of the same patient only.
    let outcome = with_records(&access(), &db, |records| {
        records
            .add_dental_treatment(
                serde_json::from_value::<NewDentalTreatment>(json!({
                    "treatmentKind":"filling",
                    "findingId":finding_id,
                    "patientId":other_patient,
                    "note":"Synthetic treatment"
                }))
                .unwrap(),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap_err()
    });
    assert_eq!(outcome.code, "VALIDATION_ERROR");

    let treatment_id = {
        let outcome = with_records(&access(), &db, |records| {
            records
                .add_dental_treatment(
                    serde_json::from_value::<NewDentalTreatment>(json!({
                        "treatmentKind":"filling",
                        "findingId":finding_id,
                        "patientId":patient,
                        "note":"Synthetic treatment"
                    }))
                    .unwrap(),
                    &UuidV7Generator,
                    &SystemClock,
                )
                .unwrap()
        });
        assert!(matches!(outcome, MutationOutcome::Saved { .. }));
        local_id(&db, "dental_treatment")
    };
    let treatment = with_records(&access(), &db, |records| {
        visible_treatment(records, &treatment_id)
    });
    assert_eq!(treatment.treatment_status, DentalTreatmentStatus::Planned);
    assert_eq!(treatment.version, 1);

    // Performed requires a valid performed date.
    let base = provisional_base(&db, "dental_treatment", &treatment_id);
    let outcome = with_records(&access(), &db, |records| {
        records
            .update_dental_treatment(
                &treatment_id,
                base,
                json!({"treatmentStatus":"performed"}),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap_err()
    });
    assert_eq!(outcome.code, "VALIDATION_ERROR");

    let base = provisional_base(&db, "dental_treatment", &treatment_id);
    let outcome = with_records(&access(), &db, |records| {
        records
            .update_dental_treatment(
                &treatment_id,
                base,
                json!({"treatmentStatus":"performed","performedDate":"2026-11-21","note":"Synthetic note"}),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap()
    });
    assert!(matches!(outcome, MutationOutcome::Saved { .. }));
    let treatment = with_records(&access(), &db, |records| {
        visible_treatment(records, &treatment_id)
    });
    assert_eq!(treatment.treatment_status, DentalTreatmentStatus::Performed);
    assert_eq!(
        treatment.performed_date.as_ref().map(|date| date.as_str()),
        Some("2026-11-21")
    );
    assert_eq!(treatment.version, 2);

    // The finding was never resolved or edited by the treatment change.
    let finding = with_records(&access(), &db, |records| {
        visible_finding(records, &finding_id)
    });
    assert_eq!(finding.finding_status, DentalFindingStatus::Active);
    assert_eq!(finding.version, 1);

    // Invalidation is terminal.
    let base = provisional_base(&db, "dental_treatment", &treatment_id);
    let outcome = with_records(&access(), &db, |records| {
        records
            .invalidate_dental_treatment(
                &treatment_id,
                base,
                Some("Synthetic invalidation".into()),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap()
    });
    assert!(matches!(outcome, MutationOutcome::Saved { .. }));
    let base = provisional_base(&db, "dental_treatment", &treatment_id);
    let outcome = with_records(&access(), &db, |records| {
        records
            .update_dental_treatment(
                &treatment_id,
                base,
                json!({"note":"too late"}),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap_err()
    });
    assert_eq!(outcome.code, "INVALID_STATE_TRANSITION");

    // Local filters and the finding-scoped treatment list work.
    let views = with_records(&access(), &db, |records| {
        records
            .list_dental_findings(patient, None, Some(26), None, None, None)
            .unwrap()
    });
    assert_eq!(views.len(), 1);
    let views = with_records(&access(), &db, |records| {
        records
            .list_dental_findings(patient, None, Some(65), None, None, None)
            .unwrap()
    });
    assert!(views.is_empty());
    let views = with_records(&access(), &db, |records| {
        records
            .list_dental_treatments(patient, &finding_id)
            .unwrap()
    });
    assert_eq!(views.len(), 1);
}

#[test]
fn dental_permissions_gate_the_domain() {
    let db = Database::new();
    let patient = "019a1234-0000-7000-8000-000000000010";
    let mut denied = access();
    {
        let permissions = denied.clinical_permissions.as_mut().unwrap();
        permissions.specialty_templates = serde_json::from_value(json!("none")).unwrap();
    }
    let outcome = with_records(&denied, &db, |records| {
        records
            .record_dental_finding(
                new_finding(patient, 26, "caries", json!("oclusal")),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap_err()
    });
    assert_eq!(outcome.code, "PERMISSION_DENIED");
    assert!(with_records(&denied, &db, |records| records
        .list_dental_findings(patient, None, None, None, None, None)
        .is_err()));
}

#[test]
fn dental_online_routes_cover_all_six_contract_paths() {
    use crate::components::clinical_records::adapters::online::ClinicalOnline;
    use crate::platform::{
        config::APIConfig, http::APITransport, secrets::Secret, test_api::TestApi,
    };

    tauri::async_runtime::block_on(async {
        let patient = "019a1234-0000-7000-8000-000000000010";
        let finding = "019a1234-0000-7000-8000-0000000000f1";
        let treatment = "019a1234-0000-7000-8000-0000000000f2";
        let base = format!("patients/{patient}/dental-findings");
        let expected = [
            format!(
                "{base}?page=1&shows=100&toothFdi=26&findingKind=caries&findingStatus=active&recordStatus=valid"
            ),
            format!("{base}/{finding} "),
            format!("{base}/{finding}/history "),
            format!("{base}/{finding}/treatments?page=2&shows=50"),
            format!("patients/{patient}/dental-treatments/{treatment} "),
            format!("patients/{patient}/dental-treatments/{treatment}/history "),
        ];
        let seen = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
        let seen_clone = seen.clone();
        let api = TestApi::new(6, move |request| {
            let line = request.lines().next().unwrap();
            let raw = line
                .trim_start_matches("GET ")
                .trim_end_matches(" HTTP/1.1");
            let path = raw.split('/').skip(4).collect::<Vec<_>>().join("/");
            let with_query = if path.contains('?') {
                path
            } else {
                format!("{path} ")
            };
            seen_clone.lock().unwrap().push(with_query);
            (200, serde_json::json!({"items":[],"total":0}))
        });
        let http = APITransport::new(APIConfig::parse(&api.url).unwrap()).unwrap();
        let secret = Secret::new("synthetic".into()).unwrap();
        let online = ClinicalOnline {
            http: &http,
            token: &secret,
            access: &access(),
        };

        online
            .dental_finding_list(
                patient,
                1,
                100,
                Some(26),
                Some(json!("caries")),
                Some(json!("active")),
                Some(json!("valid")),
            )
            .await
            .unwrap();
        online
            .dental_finding_detail(patient, finding)
            .await
            .unwrap();
        online
            .dental_finding_history(patient, finding)
            .await
            .unwrap();
        online
            .dental_treatment_list(patient, finding, 2, 50)
            .await
            .unwrap();
        online
            .dental_treatment_detail(patient, treatment)
            .await
            .unwrap();
        online
            .dental_treatment_history(patient, treatment)
            .await
            .unwrap();
        api.finish();

        let mut seen = seen.lock().unwrap().clone();
        seen.sort();
        let mut expected = expected.to_vec();
        expected.sort();
        assert_eq!(seen, expected, "all six dental routes must be consumed");

        // Invalid FDI teeth and bad pagination are rejected locally.
        assert!(
            online
                .dental_finding_list(patient, 1, 100, Some(49), None, None, None)
                .await
                .is_err()
        );
        assert!(
            online
                .dental_treatment_list(patient, finding, 0, 50)
                .await
                .is_err()
        );
        assert!(
            online
                .dental_treatment_detail(patient, "not-a-uuid")
                .await
                .is_err()
        );
    });
}

#[test]
fn three_layer_odontogram_allows_same_tooth_across_layers_and_keeps_preexisting_immutable() {
    use crate::components::clinical_records::dentistry::OdontogramLayer;

    let db = Database::new();
    let acc = access();
    let patient = "019a1234-0000-7000-8000-000000000010";

    // Same tooth 16 + surface oclusal across distinct layers is allowed.
    let preexisting = serde_json::from_value::<NewDentalFinding>(json!({
        "layer": "preexisting",
        "toothFdi": 16,
        "findingKind": "amalgam",
        "surface": "oclusal",
        "patientId": patient,
        "recordedDate": "2026-11-20",
        "note": "Amalgama previa"
    }))
    .unwrap();
    with_records(&acc, &db, |records| {
        records
            .record_dental_finding(preexisting, &UuidV7Generator, &SystemClock)
            .unwrap();
    });
    let pre_id = local_id(&db, "dental_finding");

    let active = serde_json::from_value::<NewDentalFinding>(json!({
        "layer": "active_finding",
        "toothFdi": 16,
        "findingKind": "amalgam",
        "surface": "oclusal",
        "patientId": patient,
        "recordedDate": "2026-11-20",
        "note": "Filtración marginal"
    }))
    .unwrap();
    with_records(&acc, &db, |records| {
        records
            .record_dental_finding(active, &UuidV7Generator, &SystemClock)
            .unwrap();
    });
    let act_id = local_id(&db, "dental_finding");

    let performed = serde_json::from_value::<NewDentalFinding>(json!({
        "layer": "performed_treatment",
        "toothFdi": 55,
        "findingKind": "sealant",
        "surface": "oclusal",
        "patientId": patient,
        "recordedDate": "2026-11-20",
        "note": "Sellante en temporal"
    }))
    .unwrap();
    with_records(&acc, &db, |records| {
        records
            .record_dental_finding(performed, &UuidV7Generator, &SystemClock)
            .unwrap()
    });

    // Layer filter returns only the matching layer.
    let pre_only = with_records(&acc, &db, |records| {
        records
            .list_dental_findings(
                patient,
                Some(OdontogramLayer::Preexisting),
                None,
                None,
                None,
                None,
            )
            .unwrap()
    });
    assert_eq!(pre_only.len(), 1);
    assert_eq!(
        with_records(&acc, &db, |records| visible_finding(records, &pre_id)).layer,
        OdontogramLayer::Preexisting
    );

    // Preexisting cannot be updated or resolved.
    let pre_base = provisional_base(&db, "dental_finding", &pre_id);
    let update_err = with_records(&acc, &db, |records| {
        records
            .update_dental_finding(
                &pre_id,
                pre_base.clone(),
                json!({"note": "Intento de mutación"}),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap_err()
    });
    assert_eq!(update_err.code, "INVALID_STATE_TRANSITION");

    let resolve_err = with_records(&acc, &db, |records| {
        records
            .resolve_dental_finding(&pre_id, pre_base.clone(), &UuidV7Generator, &SystemClock)
            .unwrap_err()
    });
    assert_eq!(resolve_err.code, "INVALID_STATE_TRANSITION");

    // Reclassifying an active_finding into preexisting is rejected.
    let act_base = provisional_base(&db, "dental_finding", &act_id);
    let reclassify_err = with_records(&acc, &db, |records| {
        records
            .update_dental_finding(
                &act_id,
                act_base,
                json!({"layer": "preexisting"}),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap_err()
    });
    assert_eq!(reclassify_err.code, "INVALID_STATE_TRANSITION");

    // Preexisting invalidation requires a non-empty reason.
    let empty_reason_err = with_records(&acc, &db, |records| {
        records
            .invalidate_dental_finding(
                &pre_id,
                pre_base.clone(),
                Some("   ".into()),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap_err()
    });
    assert_eq!(empty_reason_err.code, "VALIDATION_ERROR");

    with_records(&acc, &db, |records| {
        records
            .invalidate_dental_finding(
                &pre_id,
                pre_base,
                Some("Error de registro inicial".into()),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap()
    });
    assert_eq!(
        with_records(&acc, &db, |records| visible_finding(records, &pre_id)).record_status,
        crate::components::clinical_records::domain::RecordStatus::EnteredInError
    );
}
