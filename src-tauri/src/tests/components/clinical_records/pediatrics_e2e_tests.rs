use super::test_support::Database;
use crate::components::clinical_documents::{
    application::drafts::create_prescription_draft,
    domain::{
        CreatePrescriptionDraftInput, DocumentStatus, PrescriptionItemInput,
        PrescriptionScheduleKind,
    },
};
use crate::components::clinical_records::{
    NewImmunization, NewMeasurement, PerinatalProfileInput, SexAtBirthInput,
    analytics::GrowthIndicator,
    application::{ClinicalRecords, EditBase, MutationOutcome},
    domain::{ClinicalDate, MeasurementKind, RecordKind, SexAtBirth, SourceType},
    immunization_rules::evaluate_local_immunization_schedule,
    pediatric_development::{
        NewPediatricDevelopmentAssessment, NewPediatricScreening, ScreeningInstrumentCode,
        ScreeningRiskBand, SphereStatus,
    },
    who_lms::{compute_local_growth, compute_local_pediatric_vitals},
};
use crate::components::identity::domain::{AccessRole, AccessStatus, AccountAccess};
use crate::components::sync::{
    adapters::outbound::SqliteOperationStore, application::OperationStore,
};
use crate::shared_kernel::{
    SystemClock, UuidV7Generator,
    id::{OperationContext, OperationId},
};
use chrono::NaiveDate;
use rusqlite::params;
use serde_json::json;

const PATIENT: &str = "019a1234-0000-7000-8000-000000000011";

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
        allowed.push("CreatePrescriptionDraft".into());
        allowed.push("UpdatePrescriptionDraft".into());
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
        "clinicalProfile": "read_write", "conditions": "read_write", "allergies": "read_write",
        "encounters": "read_write", "notes": "read_write", "measurements": "read_write",
        "immunizations": "read_write", "antecedents": "read_write", "carePlans": "read_write",
        "declaredMedications": "read_write", "diagnosticReports": "read_write", "specialtyTemplates": "read_write"
    })
}

fn seed_patient(conn: &rusqlite::Connection, birth_date: &str) {
    let sc = scope();
    super::test_support::seed_account_modules(
        conn,
        &sc,
        "VE",
        "[\"pediatrics\",\"neonatology\",\"adolescent_medicine\"]",
    );
    conn.execute(
        "INSERT INTO patient_profile_view (account_id,user_id,device_id,patient_id,full_name,birth_date,phone_code,phone,identification_basis,completion_status,status,created_at,updated_at,version) VALUES (?1,?2,?3,?4,'Ped Patient',?5,NULL,NULL,'own_document','complete','active',NULL,NULL,1)",
        params![sc.account_id.as_str(), sc.user_id.as_str(), sc.device_id.as_str(), PATIENT, birth_date],
    )
    .unwrap();
}

#[test]
fn scenario_1_preterm_infant_corrected_age_velocity_and_cdsi_survives_restart() {
    let db = Database::new();
    let mut conn = db.open();
    seed_patient(&conn, "2026-08-01");
    let access = access_with(full_clinical_perms(), "granted", "granted");
    let as_of = NaiveDate::from_ymd_opt(2026, 12, 1).unwrap();

    {
        let mut records = ClinicalRecords {
            connection: &mut conn,
            access: &access,
        };
        let MutationOutcome::Saved {
            operation_id: sex_op,
        } = records
            .set_sex_at_birth(
                SexAtBirthInput {
                    patient_id: PATIENT.into(),
                    sex: Some(SexAtBirth::Male),
                    source: None,
                    as_of,
                },
                None,
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap()
        else {
            panic!("expected Saved");
        };
        records
            .set_perinatal_profile(
                PerinatalProfileInput {
                    patient_id: PATIENT.into(),
                    gestational_age_weeks: Some(Some(32)),
                    gestational_age_days: Some(Some(0)),
                    birth_weight_g: Some(Some(1800)),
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
                    as_of,
                },
                Some(EditBase::LocalOperation(
                    OperationId::try_from(sex_op).unwrap(),
                )),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap();

        for (measured_at, w) in [("2026-09-01T10:00:00Z", 2.3), ("2026-12-01T10:00:00Z", 4.9)] {
            records
                .record_measurement(
                    NewMeasurement {
                        patient_id: PATIENT.into(),
                        encounter: None,
                        kind: MeasurementKind::Weight,
                        measured_at: Some(measured_at.into()),
                        captured_at_local: None,
                        method: None,
                        body_site: None,
                        value: Some(w),
                        systolic_value: None,
                        diastolic_value: None,
                        unit: "kg".into(),
                    },
                    &UuidV7Generator,
                    &SystemClock,
                )
                .unwrap();
        }
        records
            .record_immunization(
                NewImmunization {
                    patient_id: PATIENT.into(),
                    vaccine_name: "Pentavalente".into(),
                    occurrence_date: ClinicalDate::parse("2026-10-01").unwrap(),
                    encounter: None,
                    record_kind: RecordKind::Reported,
                    source_type: SourceType::Unknown,
                    product_name: None,
                    dose_description: None,
                    lot_number: None,
                    route: None,
                    body_site: None,
                    location_text: None,
                    administrator_name: None,
                    cvx_code: Some("120".into()),
                    manufacturer: None,
                    expiration_date: None,
                    funding_source: Some("public".into()),
                    adverse_event_note: None,
                    contraindication_note: None,
                    captured_at_local: Some("2026-10-01T10:00:00Z".into()),
                },
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap();
    }

    // Simulate process restart by dropping & reopening SQLite file
    drop(conn);
    let mut reopened = db.open();
    let pending_before = SqliteOperationStore
        .list_pending(&reopened, 50)
        .unwrap()
        .len();
    assert_eq!(pending_before, 5);

    let records = ClinicalRecords {
        connection: &mut reopened,
        access: &access,
    };
    let growth = compute_local_growth(&records, PATIENT, GrowthIndicator::WeightForAge).unwrap();
    assert!(growth.uses_corrected_age);
    assert!(growth.velocity_g_per_day.is_some());

    let eval =
        evaluate_local_immunization_schedule(&records, PATIENT, as_of, Some("cdc_cdsi")).unwrap();
    let dtap = eval
        .series
        .iter()
        .find(|s| s.antigen == "dtap_hib_polio")
        .unwrap();
    assert_eq!(dtap.valid_doses_recorded, 1);
    assert!(matches!(
        dtap.status.as_str(),
        "due_now" | "catch_up_due" | "upcoming"
    ));
}

#[test]
fn scenario_2_toddler_regression_mchat_and_permission_revocation_matrix() {
    let db = Database::new();
    let mut conn = db.open();
    seed_patient(&conn, "2025-06-01");
    let rw_access = access_with(full_clinical_perms(), "granted", "granted");

    {
        let mut records = ClinicalRecords {
            connection: &mut conn,
            access: &rw_access,
        };
        records
            .record_pediatric_development(
                NewPediatricDevelopmentAssessment {
                    patient_id: PATIENT.into(),
                    encounter_id: None,
                    assessed_at: Some("2026-12-13T10:00:00Z".into()),
                    age_months_at_assessment: 18,
                    gross_motor_status: SphereStatus::Expected,
                    fine_motor_status: SphereStatus::Expected,
                    language_hearing_status: SphereStatus::Concern,
                    social_adaptive_status: SphereStatus::Monitor,
                    regression_detected: true,
                    regression_notes: Some("Dejó de señalar y decir 4 palabras".into()),
                    summary_notes: None,
                    milestones_achieved_codes: vec![],
                    milestones_pending_codes: vec![],
                    executive_function_notes: None,
                },
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap();
        records
            .record_pediatric_screening(
                NewPediatricScreening {
                    patient_id: PATIENT.into(),
                    encounter_id: None,
                    instrument_code: ScreeningInstrumentCode::MchatRf,
                    screened_at: Some("2026-12-13T10:05:00Z".into()),
                    raw_score: Some("5".into()),
                    risk_band: ScreeningRiskBand::Medium,
                    self_harm_ideation_positive: None,
                    asq3_communication_score: None,
                    asq3_gross_motor_score: None,
                    asq3_fine_motor_score: None,
                    asq3_problem_solving_score: None,
                    asq3_personal_social_score: None,
                    domain_summary: Some("Riesgo medio".into()),
                    follow_up_note: Some("Aplicar entrevista R/F".into()),
                },
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap();
    }

    drop(conn);
    let mut reopened = db.open();

    // Downgrade Encounters permission to Read -> preserves read-only history, denies writes
    let mut ro_perms = full_clinical_perms();
    ro_perms["encounters"] = json!("read");
    let ro_access = access_with(ro_perms, "granted", "none");
    let mut ro_records = ClinicalRecords {
        connection: &mut reopened,
        access: &ro_access,
    };
    let devs = ro_records
        .list_pediatric_development(PATIENT, false)
        .unwrap();
    assert_eq!(devs.len(), 1);
    assert!(devs[0].visible().unwrap()["redFlagSignal"].is_string());
    assert!(
        ro_records
            .record_pediatric_screening(
                NewPediatricScreening {
                    patient_id: PATIENT.into(),
                    encounter_id: None,
                    instrument_code: ScreeningInstrumentCode::Asq3,
                    screened_at: None,
                    raw_score: None,
                    risk_band: ScreeningRiskBand::Pass,
                    self_harm_ideation_positive: None,
                    asq3_communication_score: None,
                    asq3_gross_motor_score: None,
                    asq3_fine_motor_score: None,
                    asq3_problem_solving_score: None,
                    asq3_personal_social_score: None,
                    domain_summary: None,
                    follow_up_note: None,
                },
                &UuidV7Generator,
                &SystemClock,
            )
            .is_err()
    );
}

#[test]
fn scenario_3_preschool_aap2017_bp_dosing_and_safety_netting_survives_restart() {
    let db = Database::new();
    let mut conn = db.open();
    seed_patient(&conn, "2022-06-01");
    let access = access_with(full_clinical_perms(), "granted", "granted");
    let as_of = NaiveDate::from_ymd_opt(2026, 12, 13).unwrap();

    {
        let mut records = ClinicalRecords {
            connection: &mut conn,
            access: &access,
        };
        let MutationOutcome::Saved {
            operation_id: sex_op,
        } = records
            .set_sex_at_birth(
                SexAtBirthInput {
                    patient_id: PATIENT.into(),
                    sex: Some(SexAtBirth::Female),
                    source: None,
                    as_of,
                },
                None,
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap()
        else {
            panic!("expected Saved");
        };
        let _ = sex_op;
        records
            .record_measurement(
                NewMeasurement {
                    patient_id: PATIENT.into(),
                    encounter: None,
                    kind: MeasurementKind::Height,
                    measured_at: Some("2026-12-13T10:00:00Z".into()),
                    captured_at_local: None,
                    method: None,
                    body_site: None,
                    value: Some(104.0),
                    systolic_value: None,
                    diastolic_value: None,
                    unit: "cm".into(),
                },
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap();
        records
            .record_measurement(
                NewMeasurement {
                    patient_id: PATIENT.into(),
                    encounter: None,
                    kind: MeasurementKind::BloodPressure,
                    measured_at: Some("2026-12-13T10:02:00Z".into()),
                    captured_at_local: None,
                    method: None,
                    body_site: None,
                    value: None,
                    systolic_value: Some(96.0),
                    diastolic_value: Some(58.0),
                    unit: "mm[Hg]".into(),
                },
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap();
    }

    let draft = create_prescription_draft(
        &mut conn,
        &access,
        &UuidV7Generator,
        &SystemClock,
        &CreatePrescriptionDraftInput {
            patient_id: PATIENT.into(),
            appointment_id: None,
            encounter_id: None,
            items: vec![
                PrescriptionItemInput {
                    medication_name: "Amoxicilina".into(),
                    dosage_instructions: "Administrar 5.5 ml cada 8 horas por 7 días".into(),
                    strength: Some("250 mg / 5 ml".into()),
                    dosage_form: Some("Suspensión".into()),
                    route: Some("Oral".into()),
                    frequency: Some("Cada 8 horas".into()),
                    duration: Some("7 días".into()),
                    quantity: Some("2 frasco(s)".into()),
                    item_notes: None,
                    weight_kg_basis: Some("16.0".into()),
                    mg_per_kg_basis: Some("50".into()),
                    dose_basis_mode: Default::default(),
                    schedule_kind: PrescriptionScheduleKind::Fixed,
                    condition_text: None,
                    bottles_count: Some(2),
                },
                PrescriptionItemInput {
                    medication_name: "Acetaminofén".into(),
                    dosage_instructions: "Administrar 5 ml si fiebre".into(),
                    strength: Some("160 mg / 5 ml".into()),
                    dosage_form: Some("Jarabe".into()),
                    route: Some("Oral".into()),
                    frequency: Some("Cada 6 horas si requiere".into()),
                    duration: Some("3 días".into()),
                    quantity: Some("1 frasco".into()),
                    item_notes: None,
                    weight_kg_basis: Some("16.0".into()),
                    mg_per_kg_basis: Some("15".into()),
                    dose_basis_mode: Default::default(),
                    schedule_kind: PrescriptionScheduleKind::Conditional,
                    condition_text: Some("Si fiebre >= 38.5 °C o dolor".into()),
                    bottles_count: Some(1),
                },
            ],
            general_instructions: Some("Completar tratamiento antibiótico.".into()),
            safety_netting_notes: Some("Acudir a urgencias si dificultad respiratoria.".into()),
            anticipatory_guidance_notes: Some("Control en 48 horas si persiste fiebre.".into()),
        },
    )
    .unwrap();
    assert_eq!(draft.view.visible.status, DocumentStatus::Draft);
    assert_eq!(draft.view.visible.prescription_items.len(), 2);

    drop(conn);
    let mut reopened = db.open();
    let records = ClinicalRecords {
        connection: &mut reopened,
        access: &access,
    };
    let vitals = compute_local_pediatric_vitals(&records, PATIENT).unwrap();
    let bp = vitals.blood_pressure.unwrap();
    assert_eq!(bp.category, "normal");
    assert!(bp.p90_sbp.is_some());
}

#[test]
fn projected_stage2_records_depends_on_parent_guidance_and_migration_0027() {
    use crate::components::clinical_documents::{
        application::drafts::{
            DraftEditBase, create_parent_guidance_draft, update_parent_guidance_draft,
        },
        domain::{CreateParentGuidanceDraftInput, DocumentType, UpdateParentGuidanceDraftInput},
    };
    use crate::components::clinical_records::{
        NewEncounter,
        adapters::projector::ClinicalProjector,
        application::Section,
        domain::Antecedent,
        medication::{DeclaredMedicationSource, NewDeclaredMedication},
        pediatric_development::{PediatricDevelopmentAssessment, PediatricScreening},
    };
    use crate::components::sync::remote::{
        ChangeGroup, ChangeKind, EntityType, SyncChange, apply_groups,
    };

    let db = Database::new();
    let mut conn = db.open();
    seed_patient(&conn, "2024-06-01");

    // Verify migration 0027 ran and allows ParentGuidance actions.
    let user_version: i64 = conn
        .pragma_query_value(None, "user_version", |row| row.get(0))
        .unwrap();
    assert!(user_version >= 27);

    let mut access = access_with(full_clinical_perms(), "granted", "granted");
    access
        .allowed_actions
        .push("CreateParentGuidanceDraft".into());
    access
        .allowed_actions
        .push("UpdateParentGuidanceDraft".into());
    let scope_ctx = scope();

    let dev_id = "019a1234-0000-7000-8000-000000000701";
    let scr_id = "019a1234-0000-7000-8000-000000000702";
    let ant_null_id = "019a1234-0000-7000-8000-000000000703";
    let ant_omitted_id = "019a1234-0000-7000-8000-000000000704";
    let ts = "2026-12-14T10:00:00Z";

    apply_groups(
        &mut conn,
        &scope_ctx,
        &[ChangeGroup {
            group_id: OperationId::try_from("019a1234-0000-7000-8000-000000000790".to_owned())
                .unwrap(),
            operation_id: OperationId::try_from("019a1234-0000-7000-8000-000000000791".to_owned())
                .unwrap(),
            accepted_at: ts.into(),
            changes: vec![
                SyncChange {
                    entity_type: EntityType::PediatricDevelopmentAssessment,
                    entity_key: json!(dev_id),
                    entity_version: 1,
                    change_kind: ChangeKind::Upsert,
                    state: json!({
                        "assessmentId": dev_id,
                        "patientId": PATIENT,
                        "encounterId": null,
                        "assessedAt": ts,
                        "ageMonthsAtAssessment": 30,
                        "grossMotorStatus": "expected",
                        "fineMotorStatus": "expected",
                        "languageHearingStatus": "monitor",
                        "socialAdaptiveStatus": "expected",
                        "regressionDetected": false,
                        "regressionNotes": null,
                        "summaryNotes": "Evaluación remota",
                        "redFlagSignal": null,
                        "recordStatus": "valid",
                        "correctionReason": null,
                        "createdAt": ts,
                        "updatedAt": ts,
                        "version": 1
                    }),
                },
                SyncChange {
                    entity_type: EntityType::PediatricScreening,
                    entity_key: json!(scr_id),
                    entity_version: 1,
                    change_kind: ChangeKind::Upsert,
                    state: json!({
                        "screeningId": scr_id,
                        "patientId": PATIENT,
                        "encounterId": null,
                        "instrumentCode": "mchat_rf",
                        "screenedAt": ts,
                        "rawScore": "1",
                        "riskBand": "low",
                        "domainSummary": "Tamizaje remoto",
                        "followUpNote": null,
                        "recordStatus": "valid",
                        "correctionReason": null,
                        "createdAt": ts,
                        "updatedAt": ts,
                        "version": 1
                    }),
                },
                SyncChange {
                    entity_type: EntityType::PatientAntecedent,
                    entity_key: json!(ant_null_id),
                    entity_version: 1,
                    change_kind: ChangeKind::Upsert,
                    state: json!({
                        "antecedentId": ant_null_id,
                        "patientId": PATIENT,
                        "category": "personal",
                        "content": "Parto eutócico",
                        "encounterId": null,
                        "relatedPersonDescription": null,
                        "occurrenceDate": "2024-06-01",
                        "sourceType": "related_person",
                        "capturedAtLocal": null,
                        "recordStatus": "valid",
                        "correctionReason": null,
                        "createdAt": ts,
                        "updatedAt": ts,
                        "version": 1
                    }),
                },
                SyncChange {
                    entity_type: EntityType::PatientAntecedent,
                    entity_key: json!(ant_omitted_id),
                    entity_version: 1,
                    change_kind: ChangeKind::Upsert,
                    state: json!({
                        "antecedentId": ant_omitted_id,
                        "patientId": PATIENT,
                        "category": "family",
                        "content": "Sin atopia",
                        "encounterId": null,
                        "relatedPersonDescription": "Madre",
                        "occurrenceDate": null,
                        "sourceType": "related_person",
                        "recordStatus": "valid",
                        "correctionReason": null,
                        "createdAt": ts,
                        "updatedAt": ts,
                        "version": 1
                    }),
                },
            ],
        }],
        &ClinicalProjector,
    )
    .unwrap();

    {
        let mut records = ClinicalRecords {
            connection: &mut conn,
            access: &access,
        };
        let devs = records.list_pediatric_development(PATIENT, false).unwrap();
        assert_eq!(devs.len(), 1);
        let _: PediatricDevelopmentAssessment =
            serde_json::from_value(devs[0].visible().unwrap().clone()).unwrap();

        let scrs = records.list_pediatric_screenings(PATIENT, false).unwrap();
        assert_eq!(scrs.len(), 1);
        let _: PediatricScreening =
            serde_json::from_value(scrs[0].visible().unwrap().clone()).unwrap();

        let ants = records.list(Section::Antecedents, PATIENT).unwrap();
        assert_eq!(ants.len(), 2);
        for view in &ants {
            let _: Antecedent = serde_json::from_value(view.visible().unwrap().clone()).unwrap();
        }

        // Accepted base updates succeed on projected assessment & screening.
        assert!(matches!(
            records
                .update_pediatric_development(
                    dev_id,
                    EditBase::Accepted(1),
                    json!({ "summaryNotes": "Actualizado tras sync" }),
                    &UuidV7Generator,
                    &SystemClock,
                )
                .unwrap(),
            MutationOutcome::Saved { .. }
        ));
        assert!(matches!(
            records
                .update_pediatric_screening(
                    scr_id,
                    EditBase::Accepted(1),
                    json!({ "rawScore": "2", "riskBand": "low" }),
                    &UuidV7Generator,
                    &SystemClock,
                )
                .unwrap(),
            MutationOutcome::Saved { .. }
        ));

        // Creating a declared medication linked to a provisional encounter sets depends_on.
        let MutationOutcome::Saved {
            operation_id: enc_op,
        } = records
            .create_encounter(
                NewEncounter {
                    patient_id: PATIENT.into(),
                    appointment_id: None,
                    attending_professional_id: "019a1234-0000-7000-8000-000000000002".into(),
                    assistant_user_id: None,
                    occurred_at: Some(ts.into()),
                    ended_at: None,
                    captured_at_local: None,
                    reason: Some("Control febril".into()),
                    reason_source_type: SourceType::RelatedPerson,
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
                },
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap()
        else {
            panic!("expected Saved");
        };
        let enc_id = records
            .list(Section::Encounters, PATIENT)
            .unwrap()
            .into_iter()
            .next()
            .unwrap()
            .visible()
            .unwrap()["encounterId"]
            .as_str()
            .unwrap()
            .to_owned();
        records
            .create_declared_medication(
                NewDeclaredMedication {
                    patient_id: PATIENT.into(),
                    medication_name: "Ibuprofeno".into(),
                    source_type: DeclaredMedicationSource::Caregiver,
                    encounter_id: Some(enc_id),
                    dose_description: None,
                    frequency_description: None,
                    route_description: None,
                    prescriber_name: None,
                    medication_category: None,
                    start_date: None,
                    end_date: None,
                    captured_at_local: None,
                },
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap();
        let pending = SqliteOperationStore.list_pending(&conn, 20).unwrap();
        let med_env = pending
            .iter()
            .map(|op| op.envelope().unwrap())
            .find(|env| env.action == "DeclarePatientMedication")
            .unwrap();
        assert_eq!(
            med_env.depends_on,
            vec![OperationId::try_from(enc_op).unwrap()]
        );
    }

    // Create & update ParentGuidance draft and validate Outbox envelopes against JSON Schema.
    let created = create_parent_guidance_draft(
        &mut conn,
        &access,
        &UuidV7Generator,
        &SystemClock,
        &CreateParentGuidanceDraftInput {
            patient_id: PATIENT.into(),
            appointment_id: None,
            encounter_id: None,
            safety_netting_notes: Some("Acudir si fiebre > 39 °C o decaimiento.".into()),
            anticipatory_guidance_notes: Some("Mantener hidratación oral frecuente.".into()),
            general_instructions: Some("Control en 48 h.".into()),
        },
    )
    .unwrap();
    assert_eq!(
        created.view.visible.document_type,
        DocumentType::ParentGuidance
    );

    let updated = update_parent_guidance_draft(
        &mut conn,
        &access,
        &UuidV7Generator,
        &SystemClock,
        &created.document_id,
        &DraftEditBase::LocalOperation(
            OperationId::try_from(created.operation_id.clone()).unwrap(),
        ),
        &UpdateParentGuidanceDraftInput {
            appointment_id: None,
            encounter_id: None,
            safety_netting_notes: Some(Some("Vigilar dificultad respiratoria.".into())),
            anticipatory_guidance_notes: None,
            general_instructions: None,
        },
    )
    .unwrap();
    assert_eq!(
        updated.view.visible.safety_netting_notes.as_deref(),
        Some("Vigilar dificultad respiratoria.")
    );

    let schema: serde_json::Value = serde_json::from_str(include_str!(
        "../../../../../docs/contracts/api-v1/accepted-operations.schema.json"
    ))
    .unwrap();
    let pending = SqliteOperationStore.list_pending(&conn, 20).unwrap();
    let mut parent_actions = Vec::new();
    for op in pending {
        let env = op.envelope().unwrap();
        if env.action == "CreateParentGuidanceDraft" || env.action == "UpdateParentGuidanceDraft" {
            let value = serde_json::to_value(&env).unwrap();
            crate::tests::components::sync::contract_tests::check(
                &schema,
                &schema,
                &value,
                &env.action,
            )
            .unwrap_or_else(|e| panic!("{e}"));
            parent_actions.push(env.action);
        }
    }
    assert_eq!(
        parent_actions,
        vec![
            "CreateParentGuidanceDraft".to_owned(),
            "UpdateParentGuidanceDraft".to_owned(),
        ]
    );
}

#[test]
fn phase_2_regression_profile_auth_vitals_immunization_screening_limit_and_depends_on() {
    use crate::components::clinical_documents::{
        application::drafts::create_parent_guidance_draft, domain::CreateParentGuidanceDraftInput,
    };
    use crate::components::clinical_records::{
        NewEncounter,
        dental_sessions::{LabClinicalStage, LabOrderStatus, NewDentalLabOrder},
        reports::{NewDiagnosticReport, NewReportAttachment, ReportKind, ReportStatus},
    };
    use sha2::{Digest, Sha256};

    let db = Database::new();
    let mut conn = db.open();
    seed_patient(&conn, "2026-06-01");

    // 1. Pre-birth vital measurement does not clamp age to 0d; Section::Profile none
    // hides profile-dependent LMS z-scores and age brackets.
    let rw_access = access_with(full_clinical_perms(), "granted", "granted");
    let mut rw_records = ClinicalRecords {
        connection: &mut conn,
        access: &rw_access,
    };
    rw_records
        .set_sex_at_birth(
            SexAtBirthInput {
                patient_id: PATIENT.into(),
                sex: Some(SexAtBirth::Female),
                source: None,
                as_of: NaiveDate::from_ymd_opt(2026, 9, 1).unwrap(),
            },
            None,
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap();
    rw_records
        .record_measurement(
            NewMeasurement {
                patient_id: PATIENT.into(),
                encounter: None,
                kind: MeasurementKind::Weight,
                measured_at: Some("2026-09-01T10:00:00Z".into()),
                captured_at_local: None,
                method: None,
                body_site: None,
                value: Some(6.0),
                systolic_value: None,
                diastolic_value: None,
                unit: "kg".into(),
            },
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap();
    rw_records
        .record_measurement(
            NewMeasurement {
                patient_id: PATIENT.into(),
                encounter: None,
                kind: MeasurementKind::HeartRate,
                measured_at: Some("2026-06-15T12:00:00Z".into()),
                captured_at_local: None,
                method: None,
                body_site: None,
                value: Some(130.0),
                systolic_value: None,
                diastolic_value: None,
                unit: "/min".into(),
            },
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap();

    let no_profile = access_with(
        json!({
            "clinicalProfile": "none", "conditions": "none", "allergies": "none",
            "encounters": "none", "notes": "none", "measurements": "read",
            "immunizations": "none", "antecedents": "none", "carePlans": "none",
            "declaredMedications": "none", "diagnosticReports": "none", "specialtyTemplates": "none"
        }),
        "none",
        "none",
    );
    let no_profile_records = ClinicalRecords {
        connection: &mut conn,
        access: &no_profile,
    };
    let growth_no_prof =
        compute_local_growth(&no_profile_records, PATIENT, GrowthIndicator::WeightForAge).unwrap();
    assert!(!growth_no_prof.uses_corrected_age);
    assert!(growth_no_prof.points.iter().all(|p| p.z_score.is_none()));

    // Simulate corrected birth_date moving later than recorded HeartRate timestamp.
    conn.execute(
        "UPDATE patient_profile_view SET birth_date = '2026-08-01' WHERE patient_id = ?1",
        params![PATIENT],
    )
    .unwrap();
    let vitals_pre_birth = compute_local_pediatric_vitals(
        &ClinicalRecords {
            connection: &mut conn,
            access: &rw_access,
        },
        PATIENT,
    )
    .unwrap();
    assert!(vitals_pre_birth.heart_rate.is_none());
    conn.execute(
        "UPDATE patient_profile_view SET birth_date = '2026-06-01' WHERE patient_id = ?1",
        params![PATIENT],
    )
    .unwrap();

    // RFC 3339 ordering across offsets: 2026-10-01T23:30:00-04:00 (03:30Z) beats 2026-10-02T01:00:00Z.
    let mut rw_records = ClinicalRecords {
        connection: &mut conn,
        access: &rw_access,
    };
    rw_records
        .record_measurement(
            NewMeasurement {
                patient_id: PATIENT.into(),
                encounter: None,
                kind: MeasurementKind::HeartRate,
                measured_at: Some("2026-10-02T01:00:00Z".into()),
                captured_at_local: None,
                method: None,
                body_site: None,
                value: Some(122.0),
                systolic_value: None,
                diastolic_value: None,
                unit: "/min".into(),
            },
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap();
    rw_records
        .record_measurement(
            NewMeasurement {
                patient_id: PATIENT.into(),
                encounter: None,
                kind: MeasurementKind::HeartRate,
                measured_at: Some("2026-10-01T23:30:00-04:00".into()),
                captured_at_local: None,
                method: None,
                body_site: None,
                value: Some(144.0),
                systolic_value: None,
                diastolic_value: None,
                unit: "/min".into(),
            },
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap();
    let vitals_tz = compute_local_pediatric_vitals(&rw_records, PATIENT).unwrap();
    assert_eq!(vitals_tz.heart_rate.as_ref().unwrap().value, "144");

    // 2. RotaTeq matched by vaccine name (3-dose schedule) and partial dose 1 avoids aged_out at >=105d.
    let db_imm = Database::new();
    let mut conn_imm = db_imm.open();
    seed_patient(&conn_imm, "2026-09-01");
    let mut imm_records = ClinicalRecords {
        connection: &mut conn_imm,
        access: &rw_access,
    };
    imm_records
        .record_immunization(
            NewImmunization {
                patient_id: PATIENT.into(),
                vaccine_name: "RotaTeq".into(),
                occurrence_date: serde_json::from_value(json!("2026-10")).unwrap(),
                encounter: None,
                record_kind: RecordKind::Reported,
                source_type: SourceType::ExternalDocument,
                product_name: None,
                dose_description: Some("1ra dosis".into()),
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
        .unwrap();
    let sched = evaluate_local_immunization_schedule(
        &imm_records,
        PATIENT,
        NaiveDate::from_ymd_opt(2026, 12, 20).unwrap(),
        None,
    )
    .unwrap();
    let rota = sched
        .series
        .iter()
        .find(|s| s.antigen == "rotavirus")
        .unwrap();
    assert_eq!(rota.target_doses, 3);
    assert_ne!(rota.status, "aged_out");

    // 3. PHQ-9A and EPDS reject ScreeningRiskBand::NotApplicable.
    for code in [
        ScreeningInstrumentCode::Phq9a,
        ScreeningInstrumentCode::Epds,
    ] {
        assert_eq!(
            imm_records
                .record_pediatric_screening(
                    NewPediatricScreening {
                        patient_id: PATIENT.into(),
                        encounter_id: None,
                        instrument_code: code,
                        screened_at: None,
                        raw_score: None,
                        risk_band: ScreeningRiskBand::NotApplicable,
                        self_harm_ideation_positive: None,
                        asq3_communication_score: None,
                        asq3_gross_motor_score: None,
                        asq3_fine_motor_score: None,
                        asq3_problem_solving_score: None,
                        asq3_personal_social_score: None,
                        domain_summary: None,
                        follow_up_note: None,
                    },
                    &UuidV7Generator,
                    &SystemClock,
                )
                .unwrap_err()
                .code,
            "VALIDATION_ERROR"
        );
    }

    // 4. upload_report_attachment rejects payload within 38 bytes of MAX_OPERATION_BYTES
    // once provisional report_id adds its dependsOn UUID.
    imm_records
        .create_diagnostic_report(
            NewDiagnosticReport {
                patient_id: PATIENT.into(),
                source_name: "Lab".into(),
                source_type: None,
                report_kind: ReportKind::Laboratory,
                report_status: ReportStatus::Final,
                imaging_modality: None,
                teeth_fdi: None,
                encounter_id: None,
                sample_date: None,
                issued_date: None,
                clinical_summary: None,
                captured_at_local: None,
            },
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap();
    let report_id = imm_records
        .list(
            crate::components::clinical_records::application::Section::DiagnosticReports,
            PATIENT,
        )
        .unwrap()
        .into_iter()
        .find_map(|v| {
            let obj = v.visible()?;
            obj["reportId"].as_str().map(str::to_owned)
        })
        .unwrap();
    // 4. T17 local blob queue: ~50 KiB attachment links depends_on_operation_id to provisional
    // report without hitting legacy 64 KiB outbox ceiling; >15 MiB fails with PAYLOAD_TOO_LARGE.
    let blobs_root = std::env::temp_dir().join(format!(
        "nightingale-ped-e2e-blobs-{}",
        uuid::Uuid::now_v7()
    ));
    let mut raw_bytes = b"%PDF-1.4\n".to_vec();
    raw_bytes.resize(50 * 1024, 0x41u8);
    let b64 = crate::tests::components::clinical_records::reports_support::encode(&raw_bytes);
    let sha = format!("{:x}", Sha256::digest(&raw_bytes));
    imm_records
        .queue_report_attachment(
            &blobs_root,
            NewReportAttachment {
                patient_id: PATIENT.into(),
                report_id: Some(report_id.clone()),
                file_name: "a.pdf".into(),
                content_type: "application/pdf".into(),
                byte_size: raw_bytes.len() as i64,
                sha256: sha,
                content_base64: b64,
            },
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap();
    let attach_err = imm_records
        .queue_report_attachment(
            &blobs_root,
            NewReportAttachment {
                patient_id: PATIENT.into(),
                report_id: Some(report_id),
                file_name: "huge.pdf".into(),
                content_type: "application/pdf".into(),
                byte_size: (crate::components::storage::blobs::MAX_BLOB_BYTES + 1) as i64,
                sha256: "a".repeat(64),
                content_base64: "AAAA".into(),
            },
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap_err();
    assert_eq!(attach_err.code, "PAYLOAD_TOO_LARGE");
    let _ = std::fs::remove_dir_all(&blobs_root);

    // 5. Causal depends_on chaining across patient_local (RegisterPatient),
    // appointment_local (CreateAppointment), and clinical_local (CreatePatientEncounter).
    let db_chain = Database::new();
    let mut conn_chain = db_chain.open();
    let sc = scope();
    let prov_patient = "019a1234-0000-7000-8000-000000000771";
    let pat_op = "019a1234-0000-7000-8000-000000000772";
    let prov_appt = "019a1234-0000-7000-8000-000000000773";
    let appt_op = "019a1234-0000-7000-8000-000000000774";
    conn_chain
        .execute(
            "INSERT INTO patient_local (account_id,user_id,device_id,operation_id,entity_type,patient_id,identifier_id,action,expected_version,base_operation_id,depends_on,payload,draft,created_at) VALUES (?1,?2,?3,?4,'patient_profile',?5,NULL,'RegisterPatient',0,NULL,'[]','{}','{}',1)",
            params![sc.account_id.as_str(), sc.user_id.as_str(), sc.device_id.as_str(), pat_op, prov_patient],
        )
        .unwrap();
    conn_chain
        .execute(
            "INSERT INTO sync_outbox (operation_id,contract_version,action,entity_type,entity_key,expected_version,payload,occurred_at_local,status,attempts,last_error,created_at,account_id,user_id,device_id,permission_epoch,depends_on) VALUES (?1,1,'RegisterPatient','patient_profile',?2,0,'{}',NULL,'pending',0,NULL,1,?3,?4,?5,?6,'[]')",
            params![pat_op, json!(prov_patient).to_string(), sc.account_id.as_str(), sc.user_id.as_str(), sc.device_id.as_str(), sc.permission_epoch],
        )
        .unwrap();
    conn_chain
        .execute(
            "INSERT INTO appointment_local (account_id,user_id,device_id,operation_id,appointment_id,action,expected_version,base_operation_id,depends_on,payload,draft,created_at) VALUES (?1,?2,?3,?4,?5,'CreateAppointment',0,NULL,'[]','{}',?6,1)",
            params![sc.account_id.as_str(), sc.user_id.as_str(), sc.device_id.as_str(), appt_op, prov_appt, json!({"patientId": prov_patient}).to_string()],
        )
        .unwrap();
    conn_chain
        .execute(
            "INSERT INTO sync_outbox (operation_id,contract_version,action,entity_type,entity_key,expected_version,payload,occurred_at_local,status,attempts,last_error,created_at,account_id,user_id,device_id,permission_epoch,depends_on) VALUES (?1,1,'CreateAppointment','appointment',?2,0,'{}',NULL,'pending',0,NULL,1,?3,?4,?5,?6,'[]')",
            params![appt_op, json!(prov_appt).to_string(), sc.account_id.as_str(), sc.user_id.as_str(), sc.device_id.as_str(), sc.permission_epoch],
        )
        .unwrap();

    let mut chain_records = ClinicalRecords {
        connection: &mut conn_chain,
        access: &rw_access,
    };
    let MutationOutcome::Saved {
        operation_id: enc_op,
    } = chain_records
        .create_encounter(
            NewEncounter {
                patient_id: prov_patient.into(),
                appointment_id: Some(prov_appt.into()),
                attending_professional_id: "019a1234-0000-7000-8000-000000000002".into(),
                assistant_user_id: None,
                occurred_at: Some("2026-12-15T10:00:00Z".into()),
                ended_at: None,
                captured_at_local: None,
                reason: Some("Control".into()),
                reason_source_type: SourceType::RelatedPerson,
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
            },
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap()
    else {
        panic!("expected Saved encounter");
    };
    let enc_id = chain_records
        .list(
            crate::components::clinical_records::application::Section::Encounters,
            prov_patient,
        )
        .unwrap()
        .into_iter()
        .next()
        .unwrap()
        .visible()
        .unwrap()["encounterId"]
        .as_str()
        .unwrap()
        .to_owned();

    chain_records
        .create_dental_lab_order(
            NewDentalLabOrder {
                patient_id: prov_patient.into(),
                encounter_id: None,
                care_plan_id: None,
                appointment_id: Some(prov_appt.into()),
                laboratory_name: "Lab".into(),
                work_type: "Corona".into(),
                teeth_fdi: vec![16],
                material: None,
                shade_spec: None,
                bite_registration_note: None,
                clinical_stage: LabClinicalStage::StructureTryIn,
                order_status: LabOrderStatus::Ordered,
                sent_date: None,
                promised_date: None,
                received_date: None,
                notes: None,
            },
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap();

    let mut parent_access = rw_access.clone();
    super::test_support::seed_account_modules(
        &conn_chain,
        &parent_access.context,
        "VE",
        "[\"pediatrics\"]",
    );
    parent_access
        .allowed_actions
        .push("CreateParentGuidanceDraft".into());
    create_parent_guidance_draft(
        &mut conn_chain,
        &parent_access,
        &UuidV7Generator,
        &SystemClock,
        &CreateParentGuidanceDraftInput {
            patient_id: prov_patient.into(),
            appointment_id: Some(prov_appt.into()),
            encounter_id: Some(enc_id),
            safety_netting_notes: Some("Fiebre".into()),
            anticipatory_guidance_notes: None,
            general_instructions: None,
        },
    )
    .unwrap();

    let pat_op_id = OperationId::try_from(pat_op.to_owned()).unwrap();
    let appt_op_id = OperationId::try_from(appt_op.to_owned()).unwrap();
    let enc_op_id = OperationId::try_from(enc_op).unwrap();

    let pending = SqliteOperationStore.list_pending(&conn_chain, 20).unwrap();
    let enc_env = pending
        .iter()
        .map(|o| o.envelope().unwrap())
        .find(|e| e.action == "CreatePatientEncounter")
        .unwrap();
    assert!(enc_env.depends_on.contains(&pat_op_id));
    assert!(enc_env.depends_on.contains(&appt_op_id));

    let lab_env = pending
        .iter()
        .map(|o| o.envelope().unwrap())
        .find(|e| e.action == "CreateDentalLabOrder")
        .unwrap();
    assert!(lab_env.depends_on.contains(&pat_op_id));
    assert!(lab_env.depends_on.contains(&appt_op_id));

    let doc_env = pending
        .iter()
        .map(|o| o.envelope().unwrap())
        .find(|e| e.action == "CreateParentGuidanceDraft")
        .unwrap();
    assert!(doc_env.depends_on.contains(&pat_op_id));
    assert!(doc_env.depends_on.contains(&appt_op_id));
    assert!(doc_env.depends_on.contains(&enc_op_id));
}
