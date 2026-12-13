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
    AccountAccess {
        context: scope(),
        role: AccessRole::Owner,
        status: AccessStatus::Active,
        allowed_actions: if docs_draft == "granted" {
            vec![
                "CreatePrescriptionDraft".into(),
                "UpdatePrescriptionDraft".into(),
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
        "clinicalProfile": "read_write", "conditions": "read_write", "allergies": "read_write",
        "encounters": "read_write", "notes": "read_write", "measurements": "read_write",
        "immunizations": "read_write", "antecedents": "read_write", "carePlans": "read_write",
        "declaredMedications": "read_write", "diagnosticReports": "read_write", "specialtyTemplates": "read_write"
    })
}

fn seed_patient(conn: &rusqlite::Connection, birth_date: &str) {
    let sc = scope();
    conn.execute(
        "INSERT INTO patient_profile_view VALUES (?1,?2,?3,?4,'Ped Patient',?5,NULL,NULL,'own_document','complete','active',NULL,NULL,1)",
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

    let eval = evaluate_local_immunization_schedule(&records, PATIENT, as_of).unwrap();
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
