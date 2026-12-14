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
    AccountAccess {
        context: scope(),
        role: AccessRole::Owner,
        status: AccessStatus::Active,
        allowed_actions: if docs_draft == "granted" {
            vec![
                "CreateInformedConsentDraft".into(),
                "UpdateInformedConsentDraft".into(),
            ]
        } else {
            vec![]
        },
        clinical_permissions: Some(serde_json::from_value(clinical).unwrap()),
        clinical_document_permissions: Some(
            serde_json::from_value(json!({
                "clinicalDocumentsRead": docs_read,
                "clinicalDocumentsDraft": docs_draft
            }))
            .unwrap(),
        ),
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
