use super::test_support::Database;
use crate::components::clinical_documents::{
    application::{
        artifacts_grants::ensure_grantable_document,
        drafts::{DraftEditBase, create_informed_consent_draft, update_informed_consent_draft},
        queries::get_document,
    },
    domain::{
        CreateInformedConsentDraftInput, DocumentStatus, DocumentType,
        UpdateInformedConsentDraftInput,
    },
};
use crate::components::clinical_records::{
    NewAllergy, NewAntecedent, NewCondition,
    application::{ClinicalRecords, EditBase, MutationOutcome},
    care::NewCarePlan,
    dental_sessions::{NewDentalLabOrder, NewDentalSessionNote},
    dentistry::NewDentalFinding,
    domain::{
        AllergyClinicalStatus, AllergyType, AllergyVerificationStatus, AntecedentCategory,
        ClinicalDate, ConditionClinicalStatus, ConditionVerificationStatus, SourceType,
    },
    medication::{DeclaredMedicationSource, NewDeclaredMedication},
    periodontogram::NewDentalPeriodontalChart,
    reports::{DentalImagingModality, NewDiagnosticReport, ReportKind, ReportStatus},
    systemic_crosscheck::{DentalSystemicCrossCheckQuery, SystemicAlertCode},
};
use crate::components::identity::domain::{AccessRole, AccessStatus, AccountAccess};
use crate::components::sync::{
    adapters::outbound::SqliteOperationStore, application::OperationStore,
};
use crate::shared_kernel::{
    SystemClock, UuidV7Generator,
    id::{OperationContext, OperationId},
};
use serde_json::json;

const PATIENT_ADULT: &str = "019a1234-0000-7000-8000-000000000111";
const PATIENT_MIXED: &str = "019a1234-0000-7000-8000-000000000222";

fn scope() -> OperationContext {
    serde_json::from_value(json!({
        "accountId": "019a1234-0000-7000-8000-000000000001",
        "userId": "019a1234-0000-7000-8000-000000000002",
        "deviceId": "019a1234-0000-7000-8000-000000000003",
        "permissionEpoch": 1
    }))
    .unwrap()
}

fn access_with(clinical: serde_json::Value, docs_read: &str, docs_draft: &str) -> AccountAccess {
    let mut allowed: Vec<String> = super::test_support::offline_clinical_actions()
        .into_iter()
        .filter(|a| !a.ends_with("Draft"))
        .collect();
    if docs_draft == "granted" {
        allowed.push("CreateInformedConsentDraft".into());
        allowed.push("UpdateInformedConsentDraft".into());
    }
    AccountAccess {
        context: scope(),
        role: AccessRole::Owner,
        status: AccessStatus::Active,
        allowed_actions: allowed,
        clinical_permissions: Some(serde_json::from_value(clinical).unwrap()),
        clinical_document_permissions: Some(
            serde_json::from_value(json!({
                "clinicalDocumentsRead": docs_read,
                "clinicalDocumentsDraft": docs_draft
            }))
            .unwrap(),
        ),
        inventory_permissions: None,
        billing_permissions: None,
        checked_at_millis: 1,
    }
}

fn full_clinical_perms() -> serde_json::Value {
    json!({
        "clinicalProfile": "read_write",
        "conditions": "read_write",
        "allergies": "read_write",
        "encounters": "read_write",
        "notes": "read_write",
        "measurements": "read_write",
        "immunizations": "read_write",
        "antecedents": "read_write",
        "carePlans": "read_write",
        "declaredMedications": "read_write",
        "diagnosticReports": "read_write",
        "specialtyTemplates": "read_write"
    })
}

fn d(raw: &str) -> ClinicalDate {
    serde_json::from_value(json!(raw)).unwrap()
}

#[test]
fn scenario_4_adult_dentistry_end_to_end_workflow() {
    let db = Database::new();
    let mut conn = db.open();
    super::test_support::seed_account_modules(&conn, &scope(), "VE", "[\"dentistry\"]");
    let full = access_with(full_clinical_perms(), "granted", "granted");
    let ids = UuidV7Generator;
    let clock = SystemClock;

    {
        let mut records = ClinicalRecords {
            connection: &mut conn,
            access: &full,
        };

        // 1. Seed systemic context: Warfarin + Penicillin allergy + Diabetes
        records
            .create_declared_medication(
                NewDeclaredMedication {
                    patient_id: PATIENT_ADULT.into(),
                    medication_name: "Warfarina 5 mg".into(),
                    source_type: DeclaredMedicationSource::Patient,
                    encounter_id: None,
                    dose_description: Some("1 comp/día".into()),
                    frequency_description: None,
                    route_description: None,
                    prescriber_name: None,
                    medication_category: None,
                    start_date: None,
                    end_date: None,
                    captured_at_local: Some("2026-12-14T08:00:00Z".into()),
                },
                &ids,
                &clock,
            )
            .unwrap();
        records
            .create_allergy(
                NewAllergy {
                    patient_id: PATIENT_ADULT.into(),
                    substance: "Penicilina".into(),
                    kind: AllergyType::Allergy,
                    reaction_description: Some("Urticaria".into()),
                    reaction_severity: None,
                    clinical_status: AllergyClinicalStatus::Active,
                    verification_status: AllergyVerificationStatus::Confirmed,
                    source_type: SourceType::Patient,
                    onset_date: None,
                    last_occurrence_date: None,
                },
                &ids,
                &clock,
            )
            .unwrap();
        records
            .create_condition(
                NewCondition {
                    patient_id: PATIENT_ADULT.into(),
                    name: "Diabetes mellitus tipo 2".into(),
                    clinical_status: ConditionClinicalStatus::Active,
                    verification_status: ConditionVerificationStatus::Confirmed,
                    source_type: SourceType::Professional,
                    onset_date: None,
                    abatement_date: None,
                icd10_code: None,
                icd10_display: None,
                },
                &ids,
                &clock,
            )
            .unwrap();

        // 2. Pure local non-blocking systemic cross-check
        let crosscheck = records
            .evaluate_local_dental_systemic_crosscheck(
                PATIENT_ADULT,
                &DentalSystemicCrossCheckQuery {
                    planned_procedure: Some("Endodoncia".into()),
                    planned_analgesic: Some("Ketorolaco".into()),
                    planned_duration_days: Some(7),
                },
            )
            .unwrap();
        assert!(crosscheck.evaluated_locally);
        assert!(crosscheck.non_blocking);
        assert!(crosscheck.missing_read_sections.is_empty());
        let codes: Vec<_> = crosscheck.alerts.iter().map(|a| a.code).collect();
        assert!(codes.contains(&SystemicAlertCode::AnticoagulantBleedingRisk));
        assert!(codes.contains(&SystemicAlertCode::PenicillinAllergy));
        assert!(codes.contains(&SystemicAlertCode::DiabetesHealingInfectionPrecaution));
        assert!(codes.contains(&SystemicAlertCode::KetorolacDurationCeiling));

        // 3. 3-layer odontogram: preexisting immutable + active_finding caries
        let preexisting = records
            .record_dental_finding(
                serde_json::from_value::<NewDentalFinding>(json!({
                    "layer": "preexisting",
                    "toothFdi": 26,
                    "findingKind": "amalgam",
                    "surface": "oclusal",
                    "patientId": PATIENT_ADULT,
                    "recordedDate": "2026-12-14",
                    "note": "Amalgama previa"
                }))
                .unwrap(),
                &ids,
                &clock,
            )
            .unwrap();
        let MutationOutcome::Saved {
            operation_id: pre_op,
        } = preexisting
        else {
            panic!("expected saved");
        };
        let pre_id = records
            .list_dental_findings(PATIENT_ADULT, None, None, None, None, None)
            .unwrap()[0]
            .visible()
            .unwrap()["findingId"]
            .as_str()
            .unwrap()
            .to_owned();
        let pre_err = records
            .update_dental_finding(
                &pre_id,
                EditBase::LocalOperation(OperationId::try_from(pre_op).unwrap()),
                json!({ "note": "No debe mutar" }),
                &ids,
                &clock,
            )
            .unwrap_err();
        assert_eq!(pre_err.code, "INVALID_STATE_TRANSITION");

        records
            .record_dental_finding(
                serde_json::from_value::<NewDentalFinding>(json!({
                    "layer": "active_finding",
                    "toothFdi": 16,
                    "findingKind": "caries",
                    "surface": "mesial",
                    "patientId": PATIENT_ADULT,
                    "recordedDate": "2026-12-14",
                    "note": "Caries profunda"
                }))
                .unwrap(),
                &ids,
                &clock,
            )
            .unwrap();

        // 4. 6-site periodontogram
        records
            .record_dental_periodontal_chart(
                serde_json::from_value::<NewDentalPeriodontalChart>(json!({
                    "patientId": PATIENT_ADULT,
                    "chartedAt": "2026-12-14T10:00:00Z",
                    "notes": "Control periodontal inicial",
                    "teeth": [{
                        "toothFdi": 16,
                        "isMissing": false,
                        "isImplant": false,
                        "mobilityGrade": 1,
                        "furcationGrade": 1,
                        "sites": [
                            { "siteCode": "MB", "probingDepthMm": 4, "gingivalMarginMm": -1, "bleedingOnProbing": true, "suppuration": false, "plaque": true },
                            { "siteCode": "B",  "probingDepthMm": 3, "gingivalMarginMm": 0,  "bleedingOnProbing": false, "suppuration": false, "plaque": true },
                            { "siteCode": "DB", "probingDepthMm": 5, "gingivalMarginMm": -1, "bleedingOnProbing": true, "suppuration": false, "plaque": false },
                            { "siteCode": "ML", "probingDepthMm": 4, "gingivalMarginMm": 0,  "bleedingOnProbing": false, "suppuration": false, "plaque": false },
                            { "siteCode": "L",  "probingDepthMm": 3, "gingivalMarginMm": 0,  "bleedingOnProbing": false, "suppuration": false, "plaque": false },
                            { "siteCode": "DL", "probingDepthMm": 4, "gingivalMarginMm": -1, "bleedingOnProbing": false, "suppuration": false, "plaque": false }
                        ]
                    }]
                }))
                .unwrap(),
                &ids,
                &clock,
            )
            .unwrap();

        // 5. Plan A vs Plan B care plans (zero finances, double selection conflict)
        let group_id = "019a1234-0000-7000-8000-000000000999";
        records
            .create_care_plan(
                serde_json::from_value::<NewCarePlan>(json!({
                    "patientId": PATIENT_ADULT,
                    "title": "Plan A · Endodoncia + Corona",
                    "purpose": "Conservar pieza 16",
                    "startDate": "2026-12-14",
                    "expectedEndDate": "2027-01-15",
                    "capturedAtLocal": "2026-12-14T10:15:00Z",
                    "treatmentPhase": "3_restorative_endodontic",
                    "clinicalLifecycleStatus": "approved",
                    "alternativeGroupId": group_id,
                    "alternativeLabel": "plan_a",
                    "isSelectedAlternative": true
                }))
                .unwrap(),
                &ids,
                &clock,
            )
            .unwrap();
        let conflict = records
            .create_care_plan(
                serde_json::from_value::<NewCarePlan>(json!({
                    "patientId": PATIENT_ADULT,
                    "title": "Plan B · Exodoncia",
                    "capturedAtLocal": "2026-12-14T10:16:00Z",
                    "treatmentPhase": "4_rehabilitation_prosthetic_orthodontic",
                    "clinicalLifecycleStatus": "proposed",
                    "alternativeGroupId": group_id,
                    "alternativeLabel": "plan_b",
                    "isSelectedAlternative": true
                }))
                .unwrap(),
                &ids,
                &clock,
            )
            .unwrap_err();
        assert_eq!(conflict.code, "CONFLICT");

        // 6. Endodontic session + Lab order lifecycle
        records
            .record_dental_session_note(
                serde_json::from_value::<NewDentalSessionNote>(json!({
                    "patientId": PATIENT_ADULT,
                    "sessionAt": "2026-12-14T10:30:00Z",
                    "branch": "endodontics",
                    "teethFdi": [16],
                    "surfaces": ["oclusal"],
                    "isolationKind": "absolute_rubber_dam",
                    "canalCount": 3,
                    "workingLengthMm": "20.5",
                    "irrigant": "NaOCl 2.5%",
                    "obturationOrMedication": "Ca(OH)2"
                }))
                .unwrap(),
                &ids,
                &clock,
            )
            .unwrap();

        let lab = records
            .create_dental_lab_order(
                serde_json::from_value::<NewDentalLabOrder>(json!({
                    "patientId": PATIENT_ADULT,
                    "laboratoryName": "Lab Dental Central",
                    "workType": "Corona disilicato",
                    "teethFdi": [16],
                    "shadeSpec": "A2",
                    "clinicalStage": "structure_try_in",
                    "orderStatus": "ordered",
                    "sentDate": "2026-12-14",
                    "promisedDate": "2026-12-20"
                }))
                .unwrap(),
                &ids,
                &clock,
            )
            .unwrap();
        let MutationOutcome::Saved {
            operation_id: lab_op,
        } = lab
        else {
            panic!("expected saved");
        };
        let lab_id = records
            .list_dental_lab_orders(PATIENT_ADULT, None, None, None)
            .unwrap()[0]
            .visible()
            .unwrap()["orderId"]
            .as_str()
            .unwrap()
            .to_owned();
        records
            .update_dental_lab_order(
                &lab_id,
                EditBase::LocalOperation(OperationId::try_from(lab_op).unwrap()),
                json!({ "clinicalStage": "esthetic_try_in", "orderStatus": "received_from_lab" }),
                &ids,
                &clock,
            )
            .unwrap();

        // 7. Typed dental imaging in diagnostic_reports
        let bad_img = records
            .create_diagnostic_report(
                NewDiagnosticReport {
                    patient_id: PATIENT_ADULT.into(),
                    source_name: "Lab".into(),
                    source_type: None,
                    report_kind: ReportKind::Laboratory,
                    report_status: ReportStatus::Final,
                    imaging_modality: Some(DentalImagingModality::Periapical),
                    teeth_fdi: Some(vec![16]),
                    encounter_id: None,
                    sample_date: None,
                    issued_date: None,
                    clinical_summary: None,
                    captured_at_local: None,
                },
                &ids,
                &clock,
            )
            .unwrap_err();
        assert_eq!(bad_img.code, "VALIDATION_ERROR");

        records
            .create_diagnostic_report(
                NewDiagnosticReport {
                    patient_id: PATIENT_ADULT.into(),
                    source_name: "Centro Radiológico Dental".into(),
                    source_type: None,
                    report_kind: ReportKind::Imaging,
                    report_status: ReportStatus::Final,
                    imaging_modality: Some(DentalImagingModality::Periapical),
                    teeth_fdi: Some(vec![16]),
                    encounter_id: None,
                    sample_date: Some(d("2026-12-14")),
                    issued_date: Some(d("2026-12-14")),
                    clinical_summary: Some("Lesión periapical en pieza 16".into()),
                    captured_at_local: Some("2026-12-14T11:15:00Z".into()),
                },
                &ids,
                &clock,
            )
            .unwrap();
    }

    // 8. Private CON informed consent draft + strict Hub grant rejection
    let saved_con = create_informed_consent_draft(
        &mut conn,
        &full,
        &ids,
        &clock,
        &CreateInformedConsentDraftInput {
            patient_id: PATIENT_ADULT.into(),
            appointment_id: None,
            encounter_id: None,
            procedure_name: "Endodoncia pieza 16".into(),
            teeth_fdi: Some(vec![16]),
            specific_risks: "Riesgo de fractura de instrumento o dolor postoperatorio.".into(),
            alternatives_discussed: Some("Exodoncia y rehabilitación protésica.".into()),
            general_instructions: Some("Acudir a control en 7 días.".into()),
        },
    )
    .unwrap();
    assert_eq!(
        saved_con.view.visible.document_type,
        DocumentType::InformedConsent
    );
    assert_eq!(saved_con.view.visible.status, DocumentStatus::Draft);

    let updated_con = update_informed_consent_draft(
        &mut conn,
        &full,
        &ids,
        &clock,
        &saved_con.document_id,
        &DraftEditBase::LocalOperation(OperationId::try_from(saved_con.operation_id).unwrap()),
        &UpdateInformedConsentDraftInput {
            appointment_id: None,
            encounter_id: None,
            procedure_name: None,
            teeth_fdi: Some(Some(vec![16, 26])),
            specific_risks: None,
            alternatives_discussed: None,
            general_instructions: None,
        },
    )
    .unwrap();
    assert_eq!(updated_con.view.visible.teeth_fdi, Some(vec![16, 26]));

    let read_back = get_document(&conn, &full, &saved_con.document_id).unwrap();
    assert_eq!(
        read_back.visible.document_type,
        DocumentType::InformedConsent
    );
    let hub_err = ensure_grantable_document(read_back.visible.document_type).unwrap_err();
    assert_eq!(hub_err.code, "VALIDATION_ERROR");
}

#[test]
fn scenario_5_mixed_dentition_reopen_permissions_and_isolation() {
    let dir =
        std::env::temp_dir().join(format!("nightingale-dentistry-e2e-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let db_path = dir.join("clinic.sqlite");
    let full = access_with(full_clinical_perms(), "granted", "granted");
    let ids = UuidV7Generator;
    let clock = SystemClock;

    {
        let mut conn = crate::platform::sqlite::open(&db_path).unwrap();
        let mut records = ClinicalRecords {
            connection: &mut conn,
            access: &full,
        };
        records
            .create_antecedent(
                NewAntecedent {
                    patient_id: PATIENT_MIXED.into(),
                    category: AntecedentCategory::Personal,
                    content: "Hipertensión arterial controlada".into(),
                    encounter: None,
                    related_person_description: None,
                    occurrence_date: None,
                    source_type: SourceType::Patient,
                    captured_at_local: Some("2026-12-14T09:00:00Z".into()),
                },
                &ids,
                &clock,
            )
            .unwrap();
        // Deciduous tooth 55 + permanent tooth 16
        records
            .record_dental_finding(
                serde_json::from_value::<NewDentalFinding>(json!({
                    "layer": "active_finding",
                    "toothFdi": 55,
                    "findingKind": "sealant",
                    "surface": "oclusal",
                    "patientId": PATIENT_MIXED,
                    "recordedDate": "2026-12-14",
                    "note": "Sellante preventivo"
                }))
                .unwrap(),
                &ids,
                &clock,
            )
            .unwrap();
        records
            .record_dental_finding(
                serde_json::from_value::<NewDentalFinding>(json!({
                    "layer": "active_finding",
                    "toothFdi": 16,
                    "findingKind": "caries",
                    "surface": "oclusal",
                    "patientId": PATIENT_MIXED,
                    "recordedDate": "2026-12-14"
                }))
                .unwrap(),
                &ids,
                &clock,
            )
            .unwrap();
    }

    // Reopen SQLite file (simulating app restart offline)
    let mut reopened = crate::platform::sqlite::open(&db_path).unwrap();
    let store = SqliteOperationStore;
    assert!(!store.list_pending(&reopened, 50).unwrap().is_empty());

    {
        let records = ClinicalRecords {
            connection: &mut reopened,
            access: &full,
        };
        let findings = records
            .list_dental_findings(PATIENT_MIXED, None, None, None, None, None)
            .unwrap();
        assert_eq!(findings.len(), 2);

        // Isolation: integrated history never contains dental findings
        let history = records
            .clinical_history(PATIENT_MIXED, None, 1, 500)
            .unwrap();
        assert!(
            !history
                .items
                .iter()
                .any(|item| item.entity_type.contains("dental"))
        );
    }

    // Partial permission degradation on systemic cross-check (no allergies read)
    let mut partial_perms = full_clinical_perms();
    partial_perms["allergies"] = json!("none");
    let partial = access_with(partial_perms, "granted", "none");
    {
        let records = ClinicalRecords {
            connection: &mut reopened,
            access: &partial,
        };
        let crosscheck = records
            .evaluate_local_dental_systemic_crosscheck(
                PATIENT_MIXED,
                &DentalSystemicCrossCheckQuery::default(),
            )
            .unwrap();
        assert_eq!(crosscheck.missing_read_sections, vec!["allergies"]);
        assert!(
            crosscheck
                .alerts
                .iter()
                .any(|a| a.code == SystemicAlertCode::HypertensionVasoconstrictorPrecaution)
        );
    }

    // Permission revocation on specialtyTemplates blocks dental reads
    let mut revoked_perms = full_clinical_perms();
    revoked_perms["specialtyTemplates"] = json!("none");
    let revoked = access_with(revoked_perms, "none", "none");
    {
        let records = ClinicalRecords {
            connection: &mut reopened,
            access: &revoked,
        };
        let err = records
            .list_dental_findings(PATIENT_MIXED, None, None, None, None, None)
            .unwrap_err();
        assert_eq!(err.code, "PERMISSION_DENIED");
    }

    drop(reopened);
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn projected_records_with_audit_timestamps_work_across_crosscheck_synergy_and_edits() {
    use crate::components::clinical_records::{
        adapters::projector::ClinicalProjector,
        application::Section,
        care::CarePlan,
        dental_sessions::{DentalLabOrder, DentalSessionNote},
        dentistry::{DentalFinding, DentalTreatment},
        follow_up_suggestions::FollowUpSourceKind,
        medication::DeclaredMedication,
        periodontogram::DentalPeriodontalChart,
    };
    use crate::components::sync::remote::{
        ChangeGroup, ChangeKind, EntityType, SyncChange, apply_groups,
    };

    let db = Database::new();
    let mut conn = db.open();
    let full = access_with(full_clinical_perms(), "granted", "granted");
    let scope_ctx = scope();
    let ids = UuidV7Generator;
    let clock = SystemClock;

    let med_id = "019a1234-0000-7000-8000-000000000801";
    let finding_id = "019a1234-0000-7000-8000-000000000802";
    let treatment_id = "019a1234-0000-7000-8000-000000000803";
    let perio_id = "019a1234-0000-7000-8000-000000000804";
    let session_id = "019a1234-0000-7000-8000-000000000805";
    let lab_id = "019a1234-0000-7000-8000-000000000806";
    let plan_id = "019a1234-0000-7000-8000-000000000807";
    let ts = "2026-12-14T10:00:00Z";

    let changes = vec![
        SyncChange {
            entity_type: EntityType::DeclaredMedication,
            entity_key: json!(med_id),
            entity_version: 1,
            change_kind: ChangeKind::Upsert,
            state: json!({
                "medicationId": med_id,
                "patientId": PATIENT_ADULT,
                "medicationName": "Warfarina 5 mg",
                "sourceType": "patient",
                "encounterId": null,
                "reviewStatus": "declared",
                "reviewedAt": null,
                "reviewedByUserId": null,
                "recordStatus": "valid",
                "correctionReason": null,
                "doseDescription": "5 mg",
                "frequencyDescription": "1 vez/día",
                "routeDescription": "Oral",
                "prescriberName": null,
                "startDate": "2026-01",
                "endDate": null,
                "capturedAtLocal": null,
                "createdAt": ts,
                "updatedAt": ts,
                "version": 1
            }),
        },
        SyncChange {
            entity_type: EntityType::DentalFinding,
            entity_key: json!(finding_id),
            entity_version: 1,
            change_kind: ChangeKind::Upsert,
            state: json!({
                "findingId": finding_id,
                "patientId": PATIENT_ADULT,
                "layer": "active_finding",
                "toothFdi": 16,
                "findingKind": "caries",
                "surface": "oclusal",
                "findingStatus": "active",
                "encounterId": null,
                "recordedDate": "2026-12-14",
                "capturedAtLocal": null,
                "note": "Caries oclusal remota",
                "recordStatus": "valid",
                "correctionReason": null,
                "createdAt": ts,
                "updatedAt": ts,
                "version": 1
            }),
        },
        SyncChange {
            entity_type: EntityType::DentalTreatment,
            entity_key: json!(treatment_id),
            entity_version: 1,
            change_kind: ChangeKind::Upsert,
            state: json!({
                "treatmentId": treatment_id,
                "findingId": finding_id,
                "patientId": PATIENT_ADULT,
                "treatmentKind": "filling",
                "treatmentStatus": "performed",
                "performedDate": "2026-12-14",
                "note": "Resina oclusal",
                "recordStatus": "valid",
                "correctionReason": null,
                "createdAt": ts,
                "updatedAt": ts,
                "version": 1
            }),
        },
        SyncChange {
            entity_type: EntityType::DentalPeriodontalChart,
            entity_key: json!(perio_id),
            entity_version: 1,
            change_kind: ChangeKind::Upsert,
            state: json!({
                "chartId": perio_id,
                "patientId": PATIENT_ADULT,
                "encounterId": null,
                "chartedAt": ts,
                "notes": null,
                "capturedAtLocal": null,
                "teeth": [{
                    "toothFdi": 16,
                    "isMissing": false,
                    "isImplant": false,
                    "mobilityGrade": null,
                    "furcationGrade": null,
                    "note": null,
                    "sites": [
                        {"siteCode": "MB", "probingDepthMm": 3, "gingivalMarginMm": 1, "bleedingOnProbing": false, "suppuration": false, "plaque": false, "nicMm": 4, "isActivePocket": false},
                        {"siteCode": "B",  "probingDepthMm": 2, "gingivalMarginMm": 0, "bleedingOnProbing": false, "suppuration": false, "plaque": false, "nicMm": 2, "isActivePocket": false},
                        {"siteCode": "DB", "probingDepthMm": 2, "gingivalMarginMm": 0, "bleedingOnProbing": false, "suppuration": false, "plaque": false, "nicMm": 2, "isActivePocket": false},
                        {"siteCode": "ML", "probingDepthMm": 2, "gingivalMarginMm": 0, "bleedingOnProbing": false, "suppuration": false, "plaque": false, "nicMm": 2, "isActivePocket": false},
                        {"siteCode": "L",  "probingDepthMm": 2, "gingivalMarginMm": 0, "bleedingOnProbing": false, "suppuration": false, "plaque": false, "nicMm": 2, "isActivePocket": false},
                        {"siteCode": "DL", "probingDepthMm": 2, "gingivalMarginMm": 0, "bleedingOnProbing": false, "suppuration": false, "plaque": false, "nicMm": 2, "isActivePocket": false}
                    ]
                }],
                "summary": {
                    "chartedTeethCount": 1,
                    "missingTeethCount": 0,
                    "totalSites": 6,
                    "bopSitesCount": 0,
                    "bopPercent": "0.00",
                    "suppurationSitesCount": 0,
                    "plaqueSitesCount": 0,
                    "pocketsGe4MmCount": 0,
                    "maxProbingDepthMm": 3,
                    "meanProbingDepthMm": "2.17",
                    "maxNicMm": 4,
                    "meanNicMm": "2.33"
                },
                "recordStatus": "valid",
                "correctionReason": null,
                "createdAt": ts,
                "updatedAt": ts,
                "version": 1
            }),
        },
        SyncChange {
            entity_type: EntityType::DentalSessionNote,
            entity_key: json!(session_id),
            entity_version: 1,
            change_kind: ChangeKind::Upsert,
            state: json!({
                "sessionId": session_id,
                "patientId": PATIENT_ADULT,
                "encounterId": null,
                "carePlanId": null,
                "sessionAt": ts,
                "branch": "operative",
                "teethFdi": [16],
                "surfaces": ["oclusal"],
                "anesthesiaTechnique": null,
                "anestheticDrug": null,
                "vasoconstrictor": null,
                "anesthesiaCarpules": null,
                "isolationKind": "absolute_rubber_dam",
                "adhesiveSystem": "Universal",
                "resinBrand": null,
                "resinShade": "A2",
                "canalCount": null,
                "workingLengthMm": null,
                "referencePoint": null,
                "masterApicalFile": null,
                "irrigant": null,
                "obturationOrMedication": null,
                "extractionComplexity": null,
                "sutureMaterial": null,
                "sutureRemovalDueDate": null,
                "implantBrand": null,
                "implantDiameterMm": null,
                "implantLengthMm": null,
                "insertionTorqueNcm": null,
                "shadeGuide": null,
                "cementType": null,
                "postOpBitePrecaution": true,
                "postOpExtractionCare": false,
                "postOpWhiteDiet": false,
                "postOpNotes": null,
                "capturedAtLocal": null,
                "recordStatus": "valid",
                "correctionReason": null,
                "createdAt": ts,
                "updatedAt": ts,
                "version": 1
            }),
        },
        SyncChange {
            entity_type: EntityType::DentalLabOrder,
            entity_key: json!(lab_id),
            entity_version: 1,
            change_kind: ChangeKind::Upsert,
            state: json!({
                "orderId": lab_id,
                "patientId": PATIENT_ADULT,
                "encounterId": null,
                "carePlanId": plan_id,
                "appointmentId": null,
                "laboratoryName": "Lab Andino",
                "workType": "Corona zirconia",
                "teethFdi": [16],
                "material": "Zirconia",
                "shadeSpec": "A2",
                "biteRegistrationNote": null,
                "clinicalStage": "structure_try_in",
                "orderStatus": "ordered",
                "sentDate": "2026-12-14",
                "promisedDate": "2026-12-20",
                "receivedDate": null,
                "notes": null,
                "recordStatus": "valid",
                "correctionReason": null,
                "createdAt": ts,
                "updatedAt": ts,
                "version": 1
            }),
        },
        SyncChange {
            entity_type: EntityType::CarePlan,
            entity_key: json!(plan_id),
            entity_version: 1,
            change_kind: ChangeKind::Upsert,
            state: json!({
                "planId": plan_id,
                "patientId": PATIENT_ADULT,
                "title": "Plan Corona Provisional",
                "encounterId": null,
                "conditionId": null,
                "planStatus": "active",
                "statusReason": null,
                "purpose": "Rehabilitación pieza 16",
                "startDate": "2026-12-14",
                "expectedEndDate": null,
                "capturedAtLocal": null,
                "treatmentPhase": "4_rehabilitation_prosthetic_orthodontic",
                "clinicalLifecycleStatus": "in_progress_provisional",
                "alternativeGroupId": null,
                "alternativeLabel": null,
                "isSelectedAlternative": null,
                "provisionalDueDate": "2026-12-18",
                "isProvisionalOverdue": false,
                "recordStatus": "valid",
                "correctionReason": null,
                "createdAt": ts,
                "updatedAt": ts,
                "version": 1
            }),
        },
    ];

    apply_groups(
        &mut conn,
        &scope_ctx,
        &[ChangeGroup {
            group_id: OperationId::try_from("019a1234-0000-7000-8000-000000000890".to_owned())
                .unwrap(),
            operation_id: OperationId::try_from("019a1234-0000-7000-8000-000000000891".to_owned())
                .unwrap(),
            accepted_at: ts.into(),
            changes,
        }],
        &ClinicalProjector,
    )
    .unwrap();

    let mut records = ClinicalRecords {
        connection: &mut conn,
        access: &full,
    };

    // Every projected Stage 3 entity must deserialize cleanly with createdAt/updatedAt intact.
    let meds = records
        .list_declared_medications(PATIENT_ADULT, None, None, None)
        .unwrap();
    assert_eq!(meds.len(), 1);
    let parsed_med: DeclaredMedication =
        serde_json::from_value(meds[0].visible().unwrap().clone()).unwrap();
    assert_eq!(parsed_med.created_at.as_deref(), Some(ts));

    let findings = records
        .list_dental_findings(PATIENT_ADULT, None, None, None, None, None)
        .unwrap();
    assert_eq!(findings.len(), 1);
    let _: DentalFinding = serde_json::from_value(findings[0].visible().unwrap().clone()).unwrap();

    let treatments = records
        .list_dental_treatments(PATIENT_ADULT, finding_id)
        .unwrap();
    assert_eq!(treatments.len(), 1);
    let _: DentalTreatment =
        serde_json::from_value(treatments[0].visible().unwrap().clone()).unwrap();

    let charts = records
        .list_dental_periodontal_charts(PATIENT_ADULT, None)
        .unwrap();
    assert_eq!(charts.len(), 1);
    let _: DentalPeriodontalChart =
        serde_json::from_value(charts[0].visible().unwrap().clone()).unwrap();

    let sessions = records
        .list_dental_session_notes(PATIENT_ADULT, None, None)
        .unwrap();
    assert_eq!(sessions.len(), 1);
    let _: DentalSessionNote =
        serde_json::from_value(sessions[0].visible().unwrap().clone()).unwrap();

    let labs = records
        .list_dental_lab_orders(PATIENT_ADULT, None, None, None)
        .unwrap();
    assert_eq!(labs.len(), 1);
    let _: DentalLabOrder = serde_json::from_value(labs[0].visible().unwrap().clone()).unwrap();

    let plans = records.list(Section::CarePlans, PATIENT_ADULT).unwrap();
    assert_eq!(plans.len(), 1);
    let _: CarePlan = serde_json::from_value(plans[0].visible().unwrap().clone()).unwrap();

    // Systemic cross-check fires from projected Warfarina + Ketorolaco duration ceiling.
    let xcheck = records
        .evaluate_local_dental_systemic_crosscheck(
            PATIENT_ADULT,
            &DentalSystemicCrossCheckQuery {
                planned_procedure: Some("Exodoncia".into()),
                planned_analgesic: Some("Ketorolaco".into()),
                planned_duration_days: Some(7),
            },
        )
        .unwrap();
    let codes: Vec<_> = xcheck.alerts.iter().map(|a| a.code).collect();
    assert!(codes.contains(&SystemicAlertCode::AnticoagulantBleedingRisk));
    assert!(codes.contains(&SystemicAlertCode::KetorolacDurationCeiling));

    // Synergy fires from projected DentalLabOrder + CarePlan provisional.
    let synergy = records
        .evaluate_local_follow_up_suggestions(PATIENT_ADULT, &clock)
        .unwrap();
    let sources: Vec<_> = synergy.suggestions.iter().map(|s| s.source_kind).collect();
    assert!(sources.contains(&FollowUpSourceKind::DentalLabOrder));
    assert!(sources.contains(&FollowUpSourceKind::DentalProvisional));

    // EditBase::Accepted(1) updates work cleanly on projected entities.
    assert!(matches!(
        records
            .update_dental_finding(
                finding_id,
                EditBase::Accepted(1),
                json!({ "note": "Caries profunda confirmada" }),
                &ids,
                &clock,
            )
            .unwrap(),
        MutationOutcome::Saved { .. }
    ));
    assert!(matches!(
        records
            .update_care_plan(
                plan_id,
                EditBase::Accepted(1),
                json!({ "title": "Plan Corona Definitivo" }),
                &ids,
                &clock,
            )
            .unwrap(),
        MutationOutcome::Saved { .. }
    ));
    assert!(matches!(
        records
            .update_dental_lab_order(
                lab_id,
                EditBase::Accepted(1),
                json!({ "clinicalStage": "esthetic_try_in" }),
                &ids,
                &clock,
            )
            .unwrap(),
        MutationOutcome::Saved { .. }
    ));
}

#[test]
fn phase_2_regression_crosscheck_synergy_lab_and_ceiling_fixes() {
    use crate::components::clinical_records::{
        anesthetic_ceiling::{DentalAnestheticCeilingQuery, evaluate_dental_anesthetic_ceiling},
        dental_sessions::{LabClinicalStage, LabOrderStatus},
        systemic_crosscheck::evaluate_pure_systemic_crosscheck,
    };

    // 1. Systemic crosscheck: English terms, word boundaries ("aphtha" vs "hta"),
    // latex negation + "guante" non-trigger, expired anticoagulant vs expired bisphosphonate,
    // and planned_procedure "Exodoncia".
    let res = evaluate_pure_systemic_crosscheck(
        PATIENT_ADULT,
        &[
            "Penicillin anaphylaxis".into(),
            "Sin látex (guantes de nitrilo)".into(),
        ],
        &["Aspirin 81 mg".into()],
        &["Alendronate 70 mg".into()],
        &["aphtha oral recurrente".into()],
        &[],
        vec![],
        &DentalSystemicCrossCheckQuery {
            planned_procedure: Some("Exodoncia".into()),
            planned_analgesic: None,
            planned_duration_days: None,
        },
    );
    let codes: Vec<_> = res.alerts.iter().map(|a| a.code).collect();
    assert!(codes.contains(&SystemicAlertCode::PenicillinAllergy));
    assert!(codes.contains(&SystemicAlertCode::BisphosphonateOnjRisk));
    assert!(codes.contains(&SystemicAlertCode::AnticoagulantBleedingRisk));
    assert!(!codes.contains(&SystemicAlertCode::LatexAllergy));
    assert!(!codes.contains(&SystemicAlertCode::HypertensionVasoconstrictorPrecaution));

    // Historical expired anticoagulant must not trigger bleeding alert.
    let expired_anticoag = evaluate_pure_systemic_crosscheck(
        PATIENT_ADULT,
        &[],
        &[],
        &["Warfarin 5 mg".into()],
        &[],
        &[],
        vec![],
        &DentalSystemicCrossCheckQuery {
            planned_procedure: Some("Exodoncia".into()),
            planned_analgesic: None,
            planned_duration_days: None,
        },
    );
    assert!(
        !expired_anticoag
            .alerts
            .iter()
            .any(|a| a.code == SystemicAlertCode::AnticoagulantBleedingRisk)
    );

    // 2. Anesthetic ceiling rejects whitespace overrides.
    assert_eq!(
        evaluate_dental_anesthetic_ceiling(
            PATIENT_ADULT,
            chrono::Utc::now(),
            Some(20.0),
            None,
            Some(6),
            &[],
            &DentalAnestheticCeilingQuery {
                weight_kg_override: Some("   ".into()),
                cartridge_volume_ml: None,
            },
        )
        .unwrap_err()
        .code,
        "VALIDATION_ERROR"
    );
    assert_eq!(
        evaluate_dental_anesthetic_ceiling(
            PATIENT_ADULT,
            chrono::Utc::now(),
            Some(20.0),
            None,
            Some(6),
            &[],
            &DentalAnestheticCeilingQuery {
                weight_kg_override: None,
                cartridge_volume_ml: Some("   ".into()),
            },
        )
        .unwrap_err()
        .code,
        "VALIDATION_ERROR"
    );

    // 3. DB-backed checks: planned_duration_days == 0, partial lab dates,
    // and follow_up_suggestions accessible with Allergies-only Read permission.
    let db = Database::new();
    let mut conn = db.open();
    let s = scope();
    conn.execute(
        "INSERT INTO patient_profile_view (account_id,user_id,device_id,patient_id,full_name,birth_date,phone_code,phone,identification_basis,completion_status,status,created_at,updated_at,version) VALUES (?1,?2,?3,?4,'Adult Patient','1990-01-01',NULL,NULL,'own_document','complete','active',NULL,NULL,1)",
        rusqlite::params![s.account_id.as_str(), s.user_id.as_str(), s.device_id.as_str(), PATIENT_ADULT],
    )
    .unwrap();

    let access_full = access_with(full_clinical_perms(), "granted", "granted");
    let mut records = ClinicalRecords {
        connection: &mut conn,
        access: &access_full,
    };

    assert_eq!(
        records
            .evaluate_local_dental_systemic_crosscheck(
                PATIENT_ADULT,
                &DentalSystemicCrossCheckQuery {
                    planned_procedure: None,
                    planned_analgesic: Some("Ketorolaco".into()),
                    planned_duration_days: Some(0),
                },
            )
            .unwrap_err()
            .code,
        "VALIDATION_ERROR"
    );

    assert_eq!(
        records
            .create_dental_lab_order(
                NewDentalLabOrder {
                    patient_id: PATIENT_ADULT.into(),
                    encounter_id: None,
                    care_plan_id: None,
                    appointment_id: None,
                    laboratory_name: "Lab Central".into(),
                    work_type: "Corona".into(),
                    teeth_fdi: vec![16],
                    material: None,
                    shade_spec: None,
                    bite_registration_note: None,
                    clinical_stage: LabClinicalStage::StructureTryIn,
                    order_status: LabOrderStatus::Ordered,
                    sent_date: Some(d("2026-06-15")),
                    promised_date: Some(d("2025-01")),
                    received_date: None,
                    notes: None,
                },
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap_err()
            .code,
        "VALIDATION_ERROR"
    );

    let mut perms_allergies = json!({
        "clinicalProfile": "none", "conditions": "none", "allergies": "read",
        "encounters": "none", "notes": "none", "measurements": "none",
        "immunizations": "none", "antecedents": "none", "carePlans": "none",
        "declaredMedications": "none", "diagnosticReports": "none", "specialtyTemplates": "none"
    });
    let access_allergies_only = access_with(perms_allergies.take(), "none", "none");
    let records_allergies = ClinicalRecords {
        connection: &mut conn,
        access: &access_allergies_only,
    };
    let synergy = records_allergies
        .evaluate_local_follow_up_suggestions(PATIENT_ADULT, &SystemClock)
        .unwrap();
    assert_eq!(synergy.missing_read_sections.len(), 4);
}
