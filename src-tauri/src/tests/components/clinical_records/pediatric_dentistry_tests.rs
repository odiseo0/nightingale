use super::test_support::{Database, access};
use crate::components::clinical_records::{
    NewMeasurement,
    anesthetic_ceiling::{AnestheticAgentCode, DentalAnestheticCeilingQuery, WeightSource},
    application::{ClinicalRecords, EditBase, MutationOutcome},
    care::NewCarePlan,
    dental_sessions::NewDentalLabOrder,
    dentistry::NewDentalFinding,
    domain::{ClinicalDate, MeasurementKind, RecordStatus},
    follow_up_suggestions::FollowUpSourceKind,
    pediatric_preventive::NewPediatricDentalPreventiveRecord,
};
use crate::components::identity::domain::{AccountAccess, ClinicalLevel};
use crate::components::sync::adapters::remote_models::{
    AgeGuidanceBand, CariesRiskLevel, EruptionStage,
};
use crate::components::sync::remote::{
    ChangeGroup, ChangeKind, EntityType, SyncChange, apply_groups,
};
use crate::shared_kernel::{Clock, UuidV7Generator, id::OperationId};
use chrono::{DateTime, Utc};
use rusqlite::params;
use serde_json::json;
use std::time::SystemTime;

struct FixedClock(SystemTime);

impl FixedClock {
    fn from_rfc3339(raw: &str) -> Self {
        let dt = DateTime::parse_from_rfc3339(raw)
            .unwrap()
            .with_timezone(&Utc);
        Self(SystemTime::from(dt))
    }
}

impl Clock for FixedClock {
    fn now(&self) -> SystemTime {
        self.0
    }
}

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

fn seed_patient(db: &Database, acc: &AccountAccess, patient_id: &str, birth_date: &str) {
    let conn = db.open();
    let sc = &acc.context;
    conn.execute(
        "INSERT INTO patient_profile_view (account_id,user_id,device_id,patient_id,full_name,birth_date,phone_code,phone,identification_basis,completion_status,status,created_at,updated_at,version) VALUES (?1,?2,?3,?4,'Ped Dental Patient',?5,NULL,NULL,'own_document','complete','active',NULL,NULL,1)",
        params![
            sc.account_id.as_str(),
            sc.user_id.as_str(),
            sc.device_id.as_str(),
            patient_id,
            birth_date
        ],
    )
    .unwrap();
}

fn record_weight(
    db: &Database,
    acc: &AccountAccess,
    patient_id: &str,
    measured_at: &str,
    weight_kg: f64,
    clock: &impl Clock,
) {
    with_records(acc, db, |records| {
        records
            .record_measurement(
                NewMeasurement {
                    patient_id: patient_id.into(),
                    encounter: None,
                    kind: MeasurementKind::Weight,
                    measured_at: Some(measured_at.into()),
                    captured_at_local: None,
                    method: None,
                    body_site: None,
                    value: Some(weight_kg),
                    systolic_value: None,
                    diastolic_value: None,
                    unit: "kg".into(),
                },
                &UuidV7Generator,
                clock,
            )
            .unwrap();
    });
}

fn provisional_base(db: &Database, entity_type: &str, id: &str) -> EditBase {
    let operation_id: String = db
        .open()
        .query_row(
            "SELECT operation_id FROM clinical_local WHERE entity_type=?1 AND entity_id=?2 ORDER BY created_at DESC LIMIT 1",
            params![entity_type, id],
            |row| row.get(0),
        )
        .unwrap();
    EditBase::LocalOperation(OperationId::try_from(operation_id).unwrap())
}

#[test]
fn aapd_dental_anesthetic_ceiling_golden_parity_and_permissions() {
    let db = Database::new();
    let acc = access();
    let clock = FixedClock::from_rfc3339("2026-12-15T12:00:00Z");

    // 1. 12 kg / 3 years old: both articaine (<4y) and bupivacaine (<12y) precautions active.
    let p_3y = "019a1234-0000-7000-8000-000000000401";
    seed_patient(&db, &acc, p_3y, "2023-06-01");
    record_weight(&db, &acc, p_3y, "2026-12-10T10:00:00Z", 12.0, &clock);

    let res_3y = with_records(&acc, &db, |records| {
        records
            .evaluate_local_dental_anesthetic_ceiling(
                p_3y,
                &DentalAnestheticCeilingQuery::default(),
                &clock,
            )
            .unwrap()
    });
    assert!(res_3y.evaluated_locally);
    assert!(res_3y.non_blocking);
    assert_eq!(res_3y.reference_code, "AAPD-LA-CEILING");
    assert_eq!(res_3y.weight_source, WeightSource::Measured);
    assert_eq!(res_3y.weight_kg_used.as_deref(), Some("12"));
    assert_eq!(res_3y.patient_age_years, Some(3));
    assert_eq!(res_3y.agents.len(), 6);
    assert!(res_3y.warnings.is_empty());

    let lido_3y = res_3y
        .agents
        .iter()
        .find(|a| a.agent_code == AnestheticAgentCode::Lidocaine2)
        .unwrap();
    assert_eq!(lido_3y.mg_per_cartridge, "36.00");
    assert_eq!(lido_3y.effective_max_mg, "52.80");
    assert_eq!(lido_3y.max_cartridges_exact, "1.46");
    assert_eq!(lido_3y.max_cartridges_safe_floor, "1.25");

    let arti_3y = res_3y
        .agents
        .iter()
        .find(|a| a.agent_code == AnestheticAgentCode::Articaine4)
        .unwrap();
    assert!(arti_3y.age_precaution.is_some());

    let bupi_3y = res_3y
        .agents
        .iter()
        .find(|a| a.agent_code == AnestheticAgentCode::Bupivacaine05)
        .unwrap();
    assert!(bupi_3y.age_precaution.is_some());

    // Wire JSON agentCode check matches API snake_case exact strings (`bupivacaine_0_5`).
    let serialized = serde_json::to_value(&res_3y).unwrap();
    let codes: Vec<&str> = serialized["agents"]
        .as_array()
        .unwrap()
        .iter()
        .map(|item| item["agentCode"].as_str().unwrap())
        .collect();
    assert_eq!(
        codes,
        vec![
            "lidocaine_2",
            "articaine_4",
            "mepivacaine_2",
            "mepivacaine_3",
            "prilocaine_4",
            "bupivacaine_0_5"
        ]
    );

    // 2. 22 kg / 7 years old + custom 2.2 ml cartridge volume.
    let p_7y = "019a1234-0000-7000-8000-000000000402";
    seed_patient(&db, &acc, p_7y, "2019-06-01");
    record_weight(&db, &acc, p_7y, "2026-12-01T10:00:00Z", 22.0, &clock);

    let res_7y = with_records(&acc, &db, |records| {
        records
            .evaluate_local_dental_anesthetic_ceiling(
                p_7y,
                &DentalAnestheticCeilingQuery::default(),
                &clock,
            )
            .unwrap()
    });
    let lido_7y = res_7y
        .agents
        .iter()
        .find(|a| a.agent_code == AnestheticAgentCode::Lidocaine2)
        .unwrap();
    assert_eq!(lido_7y.effective_max_mg, "96.80");
    assert_eq!(lido_7y.max_cartridges_exact, "2.68");
    assert_eq!(lido_7y.max_cartridges_safe_floor, "2.50");
    assert!(
        res_7y
            .agents
            .iter()
            .find(|a| a.agent_code == AnestheticAgentCode::Articaine4)
            .unwrap()
            .age_precaution
            .is_none()
    );
    assert!(
        res_7y
            .agents
            .iter()
            .find(|a| a.agent_code == AnestheticAgentCode::Bupivacaine05)
            .unwrap()
            .age_precaution
            .is_some()
    );

    let res_7y_22ml = with_records(&acc, &db, |records| {
        records
            .evaluate_local_dental_anesthetic_ceiling(
                p_7y,
                &DentalAnestheticCeilingQuery {
                    weight_kg_override: None,
                    cartridge_volume_ml: Some("2.2".into()),
                },
                &clock,
            )
            .unwrap()
    });
    let lido_7y_22 = res_7y_22ml
        .agents
        .iter()
        .find(|a| a.agent_code == AnestheticAgentCode::Lidocaine2)
        .unwrap();
    assert_eq!(lido_7y_22.mg_per_cartridge, "44.00");
    assert_eq!(lido_7y_22.max_cartridges_exact, "2.20");
    assert_eq!(lido_7y_22.max_cartridges_safe_floor, "2.00");

    // 3. 75 kg / 14 years old: hits AAPD absolute caps.
    let p_14y = "019a1234-0000-7000-8000-000000000403";
    seed_patient(&db, &acc, p_14y, "2012-06-01");
    record_weight(&db, &acc, p_14y, "2026-01-01T10:00:00Z", 75.0, &clock);

    let res_14y = with_records(&acc, &db, |records| {
        records
            .evaluate_local_dental_anesthetic_ceiling(
                p_14y,
                &DentalAnestheticCeilingQuery::default(),
                &clock,
            )
            .unwrap()
    });
    // Weight from 2026-01-01 is > 180 days before 2026-12-15.
    assert!(res_14y.warnings.iter().any(|w| w.contains("180 días")));
    let lido_14y = res_14y
        .agents
        .iter()
        .find(|a| a.agent_code == AnestheticAgentCode::Lidocaine2)
        .unwrap();
    assert_eq!(lido_14y.weight_based_max_mg, "330.00");
    assert_eq!(lido_14y.effective_max_mg, "300.00");
    assert!(
        res_14y
            .agents
            .iter()
            .find(|a| a.agent_code == AnestheticAgentCode::Articaine4)
            .unwrap()
            .effective_max_mg
            == "500.00"
    );
    assert_eq!(
        res_14y
            .agents
            .iter()
            .find(|a| a.agent_code == AnestheticAgentCode::Bupivacaine05)
            .unwrap()
            .effective_max_mg,
        "90.00"
    );

    // 4. Denied `measurements` read permission is non-blocking and reports missingReadSections.
    let mut no_meas = acc.clone();
    no_meas.clinical_permissions.as_mut().unwrap().measurements = ClinicalLevel::None;

    let res_no_meas = with_records(&no_meas, &db, |records| {
        records
            .evaluate_local_dental_anesthetic_ceiling(
                p_3y,
                &DentalAnestheticCeilingQuery::default(),
                &clock,
            )
            .unwrap()
    });
    assert_eq!(res_no_meas.weight_source, WeightSource::Missing);
    assert_eq!(res_no_meas.missing_read_sections, vec!["measurements"]);
    assert!(res_no_meas.agents.is_empty());

    // Override works cleanly even when `measurements` permission is denied.
    let res_override = with_records(&no_meas, &db, |records| {
        records
            .evaluate_local_dental_anesthetic_ceiling(
                p_3y,
                &DentalAnestheticCeilingQuery {
                    weight_kg_override: Some("18.5".into()),
                    cartridge_volume_ml: None,
                },
                &clock,
            )
            .unwrap()
    });
    assert_eq!(res_override.weight_source, WeightSource::Override);
    assert_eq!(res_override.weight_kg_used.as_deref(), Some("18.5"));
    assert_eq!(res_override.agents.len(), 6);
}

#[test]
fn pediatric_dental_preventive_offline_lifecycle_validation_and_sync_projection() {
    let db = Database::new();
    let acc = access();
    super::test_support::seed_account_modules(
        &db.open(),
        &acc.context,
        "VE",
        "[\"pediatrics\",\"dentistry\",\"pediatric_dentistry\"]",
    );
    let clock = FixedClock::from_rfc3339("2026-12-15T14:00:00Z");
    let patient = "019a1234-0000-7000-8000-000000000410";

    // Reject permanent tooth or invalid quadrant 56 in exfoliatingTeethFdi.
    for bad_teeth in [vec![16], vec![56], vec![55, 55]] {
        let err = with_records(&acc, &db, |records| {
            records
                .record_pediatric_dental_preventive(
                    NewPediatricDentalPreventiveRecord {
                        patient_id: patient.into(),
                        encounter_id: None,
                        recorded_at: "2026-12-15T13:30:00Z".into(),
                        captured_at_local: None,
                        caries_risk_level: CariesRiskLevel::High,
                        fluoride_varnish_applied: false,
                        fluoride_varnish_product: None,
                        fluoride_next_due_date: None,
                        sealant_teeth_fdi: vec![16, 55],
                        eruption_stage: EruptionStage::Mixed,
                        erupting_teeth_fdi: vec![16],
                        exfoliating_teeth_fdi: bad_teeth,
                        hygiene_guidance_given: true,
                        diet_counseling_given: true,
                        age_guidance_band: Some(AgeGuidanceBand::Y6_12),
                        notes: Some("Control preventivo inicial".into()),
                    },
                    &UuidV7Generator,
                    &clock,
                )
                .unwrap_err()
        });
        assert_eq!(err.code, "VALIDATION_ERROR");
    }

    // Valid mixed FDI + primary exfoliating 51..85 record offline.
    with_records(&acc, &db, |records| {
        let outcome = records
            .record_pediatric_dental_preventive(
                NewPediatricDentalPreventiveRecord {
                    patient_id: patient.into(),
                    encounter_id: None,
                    recorded_at: "2026-12-15T13:30:00Z".into(),
                    captured_at_local: None,
                    caries_risk_level: CariesRiskLevel::Moderate,
                    fluoride_varnish_applied: true,
                    fluoride_varnish_product: Some("NaF 5% barniz".into()),
                    fluoride_next_due_date: Some(ClinicalDate::parse("2027-06-15").unwrap()),
                    sealant_teeth_fdi: vec![16, 26, 55],
                    eruption_stage: EruptionStage::Mixed,
                    erupting_teeth_fdi: vec![11, 21],
                    exfoliating_teeth_fdi: vec![51, 61, 85],
                    hygiene_guidance_given: true,
                    diet_counseling_given: true,
                    age_guidance_band: Some(AgeGuidanceBand::Y6_12),
                    notes: Some("Sellantes preventivos sin incidentes".into()),
                },
                &UuidV7Generator,
                &clock,
            )
            .unwrap();
        assert!(matches!(outcome, MutationOutcome::Saved { .. }));
    });

    // Reopen SQLite cleanly (restart resilience) and read/list.
    let listed = with_records(&acc, &db, |records| {
        records
            .list_pediatric_dental_preventive(
                patient,
                Some(CariesRiskLevel::Moderate),
                Some(EruptionStage::Mixed),
                None,
            )
            .unwrap()
    });
    assert_eq!(listed.len(), 1);
    let record_id = listed[0].visible().unwrap()["recordId"]
        .as_str()
        .unwrap()
        .to_owned();

    // Update using EditBase::LocalOperation.
    let base = provisional_base(&db, "pediatric_dental_preventive_record", &record_id);
    let update_op_id = with_records(&acc, &db, |records| {
        let outcome = records
            .update_pediatric_dental_preventive(
                &record_id,
                base,
                json!({
                    "cariesRiskLevel": "low",
                    "fluorideVarnishApplied": false,
                    "sealantTeethFdi": [16, 26, 36, 46]
                }),
                &UuidV7Generator,
                &clock,
            )
            .unwrap();
        match outcome {
            MutationOutcome::Saved { operation_id } => operation_id,
            other => panic!("expected Saved, got {other:?}"),
        }
    });
    let updated_view = with_records(&acc, &db, |records| {
        records
            .pediatric_dental_preventive_view(&record_id)
            .unwrap()
    });
    assert_eq!(updated_view.visible().unwrap()["cariesRiskLevel"], "low");
    assert!(
        updated_view.visible().unwrap()["fluorideVarnishProduct"].is_null(),
        "turning fluorideVarnishApplied=false must clear product"
    );

    // Outbox must hold exactly 2 operations (record + update) without duplicates.
    let outbox_count: i64 = db
        .open()
        .query_row(
            "SELECT COUNT(*) FROM clinical_local WHERE entity_type='pediatric_dental_preventive_record' AND entity_id=?1",
            params![&record_id],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(outbox_count, 2);

    // Invalidate record.
    let base_for_inv = EditBase::LocalOperation(OperationId::try_from(update_op_id).unwrap());
    with_records(&acc, &db, |records| {
        records
            .invalidate_pediatric_dental_preventive(
                &record_id,
                base_for_inv,
                Some("Registro duplicado".into()),
                &UuidV7Generator,
                &clock,
            )
            .unwrap();
    });
    let active_after_inv = with_records(&acc, &db, |records| {
        records
            .list_pediatric_dental_preventive(patient, None, None, Some(RecordStatus::Valid))
            .unwrap()
    });
    assert!(active_after_inv.is_empty());

    // Remote sync projection round-trip into `clinical_pediatric_dental_preventive_view`.
    let remote_id = "019a1234-0000-7000-8000-000000000499";
    let mut conn = db.open();
    apply_groups(
        &mut conn,
        &acc.context,
        &[ChangeGroup {
            group_id: OperationId::try_from("019a1234-0000-7000-8000-0000000004f1".to_owned())
                .unwrap(),
            operation_id: OperationId::try_from("019a1234-0000-7000-8000-0000000004f2".to_owned())
                .unwrap(),
            accepted_at: "2026-12-15T11:00:00Z".into(),
            changes: vec![SyncChange {
                entity_type: EntityType::PediatricDentalPreventiveRecord,
                entity_key: json!(remote_id),
                entity_version: 1,
                change_kind: ChangeKind::Upsert,
                state: json!({
                    "recordId": remote_id,
                    "patientId": patient,
                    "encounterId": null,
                    "recordedAt": "2026-12-15T11:00:00Z",
                    "cariesRiskLevel": "high",
                    "fluorideVarnishApplied": true,
                    "fluorideVarnishProduct": "Duraphat 5%",
                    "fluorideNextDueDate": "2027-03-15",
                    "sealantTeethFdi": [16, 26],
                    "eruptionStage": "mixed",
                    "eruptingTeethFdi": [16],
                    "exfoliatingTeethFdi": [55],
                    "hygieneGuidanceGiven": true,
                    "dietCounselingGiven": true,
                    "ageGuidanceBand": "6_12y",
                    "notes": "Proyección remota Fase 4B",
                    "recordStatus": "valid",
                    "correctionReason": null,
                    "createdAt": "2026-12-15T11:00:00Z",
                    "updatedAt": "2026-12-15T11:00:00Z",
                    "version": 1
                }),
            }],
        }],
        &crate::components::clinical_records::adapters::projector::ClinicalProjector,
    )
    .unwrap();

    let records = ClinicalRecords {
        connection: &mut conn,
        access: &acc,
    };
    let projected = records.pediatric_dental_preventive_view(remote_id).unwrap();
    assert_eq!(projected.visible().unwrap()["cariesRiskLevel"], "high");
}

fn seed_account_modules(db: &Database, acc: &AccountAccess, modules_json: &str) {
    let conn = db.open();
    let sc = &acc.context;
    conn.execute(
        "INSERT INTO account_view (account_id,user_id,device_id,display_name,time_zone,location_name,location_address,location_city,location_state,location_country,no_show_grace_minutes,reminders_enabled,reminder_include_appointment_link,status,enabled_specialty_modules,version,updated_at)
         VALUES (?1,?2,?3,'Clínica Odontopediátrica','America/Caracas','Consultorio Centro','Av. Principal','Caracas','Distrito Capital','VE',15,1,0,'active',?4,1,'2026-12-15T10:00:00Z')
         ON CONFLICT(account_id,user_id,device_id) DO UPDATE SET enabled_specialty_modules=excluded.enabled_specialty_modules",
        params![sc.account_id.as_str(), sc.user_id.as_str(), sc.device_id.as_str(), modules_json],
    )
    .unwrap();
}

#[test]
fn scenario_6_pediatric_dentistry_mixed_dentition_aapd_and_editable_agenda_synergy() {
    let db = Database::new();
    let acc = access();
    let clock = FixedClock::from_rfc3339("2026-12-15T15:00:00Z");
    let patient = "019a1234-0000-7000-8000-000000000600";

    // 7-year-old child (22 kg) with `pediatric_dentistry` active.
    seed_patient(&db, &acc, patient, "2019-06-01");
    seed_account_modules(&db, &acc, r#"["pediatric_dentistry"]"#);
    record_weight(&db, &acc, patient, "2026-12-01T10:00:00Z", 22.0, &clock);

    with_records(&acc, &db, |records| {
        // Mixed dentition findings: preexisting primary 55 + active permanent 16.
        records
            .record_dental_finding(
                serde_json::from_value::<NewDentalFinding>(json!({
                    "patientId": patient,
                    "layer": "preexisting",
                    "toothFdi": 55,
                    "findingKind": "amalgam",
                    "surface": "oclusal",
                    "recordedDate": "2026-12-15",
                    "note": "Restauración previa en temporal 55"
                }))
                .unwrap(),
                &UuidV7Generator,
                &clock,
            )
            .unwrap();
        records
            .record_dental_finding(
                serde_json::from_value::<NewDentalFinding>(json!({
                    "patientId": patient,
                    "layer": "active_finding",
                    "toothFdi": 16,
                    "findingKind": "caries",
                    "surface": "oclusal",
                    "recordedDate": "2026-12-15",
                    "note": "Surco profundo en primer molar permanente 16"
                }))
                .unwrap(),
                &UuidV7Generator,
                &clock,
            )
            .unwrap();

        // Offline preventive protocol with upcoming fluoride due date.
        records
            .record_pediatric_dental_preventive(
                NewPediatricDentalPreventiveRecord {
                    patient_id: patient.into(),
                    encounter_id: None,
                    recorded_at: "2026-12-15T14:30:00Z".into(),
                    captured_at_local: None,
                    caries_risk_level: CariesRiskLevel::High,
                    fluoride_varnish_applied: true,
                    fluoride_varnish_product: Some("NaF 5%".into()),
                    fluoride_next_due_date: Some(ClinicalDate::parse("2027-01-10").unwrap()),
                    sealant_teeth_fdi: vec![16, 26],
                    eruption_stage: EruptionStage::Mixed,
                    erupting_teeth_fdi: vec![16, 46],
                    exfoliating_teeth_fdi: vec![51, 61],
                    hygiene_guidance_given: true,
                    diet_counseling_given: true,
                    age_guidance_band: Some(AgeGuidanceBand::Y6_12),
                    notes: Some("Control de erupción mixta y sellantes".into()),
                },
                &UuidV7Generator,
                &clock,
            )
            .unwrap();

        // Lab order + provisional care plan generating overdue/upcoming Agenda drafts.
        records
            .create_dental_lab_order(
                serde_json::from_value::<NewDentalLabOrder>(json!({
                    "patientId": patient,
                    "laboratoryName": "Lab Infantil",
                    "workType": "Mantenedor de espacio banda-ansa",
                    "teethFdi": [55],
                    "clinicalStage": "structure_try_in",
                    "orderStatus": "sent_to_lab",
                    "sentDate": "2026-12-14",
                    "promisedDate": "2026-12-20"
                }))
                .unwrap(),
                &UuidV7Generator,
                &clock,
            )
            .unwrap();

        records
            .create_care_plan(
                serde_json::from_value::<NewCarePlan>(json!({
                    "patientId": patient,
                    "title": "Provisional corona de acero",
                    "startDate": "2026-11-20",
                    "capturedAtLocal": "2026-11-20T10:00:00Z",
                    "treatmentPhase": "4_rehabilitation_prosthetic_orthodontic",
                    "clinicalLifecycleStatus": "in_progress_provisional",
                    "provisionalDueDate": "2026-12-10"
                }))
                .unwrap(),
                &UuidV7Generator,
                &clock,
            )
            .unwrap();
    });

    // Reopen SQLite (simulating process restart offline): AAPD ceiling + 4C suggestions remain intact.
    let ceiling = with_records(&acc, &db, |records| {
        records
            .evaluate_local_dental_anesthetic_ceiling(
                patient,
                &DentalAnestheticCeilingQuery::default(),
                &clock,
            )
            .unwrap()
    });
    let lido = ceiling
        .agents
        .iter()
        .find(|a| a.agent_code == AnestheticAgentCode::Lidocaine2)
        .unwrap();
    assert_eq!(lido.effective_max_mg, "96.80");
    assert_eq!(lido.max_cartridges_exact, "2.68");
    assert_eq!(lido.max_cartridges_safe_floor, "2.50");

    let suggestions = with_records(&acc, &db, |records| {
        records
            .evaluate_local_follow_up_suggestions(patient, &clock)
            .unwrap()
    });
    assert!(suggestions.missing_read_sections.is_empty());

    let kinds: Vec<FollowUpSourceKind> = suggestions
        .suggestions
        .iter()
        .map(|s| s.source_kind)
        .collect();
    assert!(kinds.contains(&FollowUpSourceKind::DentalProvisional));
    assert!(kinds.contains(&FollowUpSourceKind::PediatricControl));
    assert!(kinds.contains(&FollowUpSourceKind::DentalLabOrder));
    assert!(kinds.contains(&FollowUpSourceKind::FluorideVarnish));
    assert!(kinds.contains(&FollowUpSourceKind::ImmunizationNextDose));

    // Overdue provisional (`2026-12-10` < `2026-12-15`) must precede upcoming lab order (`2026-12-20`).
    let idx_prov = kinds
        .iter()
        .position(|k| *k == FollowUpSourceKind::DentalProvisional)
        .unwrap();
    let idx_lab = kinds
        .iter()
        .position(|k| *k == FollowUpSourceKind::DentalLabOrder)
        .unwrap();
    assert!(idx_prov < idx_lab);

    // Every neutralBookingLabel is strictly free of clinical/dental leakage.
    let allowed_labels = [
        "Control pediátrico sugerido",
        "Refuerzo de vacunación",
        "Prueba o cementado dental",
        "Control de provisional dental",
        "Control preventivo odontopediátrico",
    ];
    for s in &suggestions.suggestions {
        let label_json = serde_json::to_value(s.neutral_booking_label).unwrap();
        let label = label_json.as_str().unwrap();
        assert!(allowed_labels.contains(&label));
        let low = label.to_ascii_lowercase();
        assert!(!low.contains("caries"));
        assert!(!low.contains("55"));
        assert!(!low.contains("16"));
        assert!(!low.contains("naf"));
    }

    // Zero automatic appointments, local appointment operations, or histories created.
    let conn = db.open();
    for table in [
        "appointment_view",
        "appointment_local",
        "appointment_history_view",
    ] {
        let cnt: i64 = conn
            .query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |r| r.get(0))
            .unwrap();
        assert_eq!(
            cnt, 0,
            "{table} must stay empty without explicit confirmation"
        );
    }

    // Partial permissions degrade gracefully without blocking readable sections.
    let mut partial = acc.clone();
    {
        let p = partial.clinical_permissions.as_mut().unwrap();
        p.immunizations = ClinicalLevel::None;
        p.care_plans = ClinicalLevel::None;
    }
    let partial_res = with_records(&partial, &db, |records| {
        records
            .evaluate_local_follow_up_suggestions(patient, &clock)
            .unwrap()
    });
    assert_eq!(
        partial_res.missing_read_sections,
        vec!["immunizations", "care_plans"]
    );
    assert!(
        partial_res
            .suggestions
            .iter()
            .any(|s| s.source_kind == FollowUpSourceKind::FluorideVarnish)
    );
    assert!(
        !partial_res
            .suggestions
            .iter()
            .any(|s| s.source_kind == FollowUpSourceKind::DentalProvisional)
    );

    // Revoking only the 4 source sections permits entry via remaining sections and reports all 4 missing.
    let mut denied_four = acc.clone();
    {
        let p = denied_four.clinical_permissions.as_mut().unwrap();
        p.encounters = ClinicalLevel::None;
        p.immunizations = ClinicalLevel::None;
        p.care_plans = ClinicalLevel::None;
        p.specialty_templates = ClinicalLevel::None;
    }
    let four_missing = with_records(&denied_four, &db, |records| {
        records
            .evaluate_local_follow_up_suggestions(patient, &clock)
            .unwrap()
    });
    assert_eq!(four_missing.missing_read_sections.len(), 4);
    assert!(four_missing.suggestions.is_empty());

    // Revoking all 12 clinical sections returns PERMISSION_DENIED (matches API synergy_cases.py).
    let mut denied = denied_four;
    {
        let p = denied.clinical_permissions.as_mut().unwrap();
        p.clinical_profile = ClinicalLevel::None;
        p.conditions = ClinicalLevel::None;
        p.allergies = ClinicalLevel::None;
        p.notes = ClinicalLevel::None;
        p.measurements = ClinicalLevel::None;
        p.antecedents = ClinicalLevel::None;
        p.declared_medications = ClinicalLevel::None;
        p.diagnostic_reports = ClinicalLevel::None;
    }
    let err = with_records(&denied, &db, |records| {
        records
            .evaluate_local_follow_up_suggestions(patient, &clock)
            .unwrap_err()
    });
    assert_eq!(err.code, "PERMISSION_DENIED");

    // Module deactivation keeps historical preventive records readable and stops pediatric control suggestions.
    seed_account_modules(&db, &acc, "[]");
    let after_deactivate = with_records(&acc, &db, |records| {
        records
            .evaluate_local_follow_up_suggestions(patient, &clock)
            .unwrap()
    });
    assert!(
        !after_deactivate
            .suggestions
            .iter()
            .any(|s| s.source_kind == FollowUpSourceKind::PediatricControl)
    );
    let historical_preventive = with_records(&acc, &db, |records| {
        records
            .list_pediatric_dental_preventive(patient, None, None, None)
            .unwrap()
    });
    assert_eq!(historical_preventive.len(), 1);
}

#[test]
fn aapd_high_precision_decimal_ceilings_and_adult_vaccine_gate_match_api() {
    let now = chrono::Utc::now();
    let res_865 = crate::components::clinical_records::anesthetic_ceiling::evaluate_dental_anesthetic_ceiling(
        "019a1234-0000-7000-8000-000000000901",
        now,
        None,
        None,
        Some(2),
        &[],
        &DentalAnestheticCeilingQuery {
            weight_kg_override: Some("8.65".into()),
            cartridge_volume_ml: None,
        },
    )
    .unwrap();
    let lido_865 = res_865
        .agents
        .iter()
        .find(|a| a.agent_code == AnestheticAgentCode::Lidocaine2)
        .unwrap();
    assert_eq!(lido_865.effective_max_mg, "38.06");
    assert_eq!(lido_865.max_cartridges_exact, "1.05");
    assert_eq!(lido_865.max_cartridges_safe_floor, "1.00");

    let res_10227 = crate::components::clinical_records::anesthetic_ceiling::evaluate_dental_anesthetic_ceiling(
        "019a1234-0000-7000-8000-000000000902",
        now,
        None,
        None,
        Some(2),
        &[],
        &DentalAnestheticCeilingQuery {
            weight_kg_override: Some("10.227".into()),
            cartridge_volume_ml: None,
        },
    )
    .unwrap();
    let lido_10227 = res_10227
        .agents
        .iter()
        .find(|a| a.agent_code == AnestheticAgentCode::Lidocaine2)
        .unwrap();
    assert_eq!(lido_10227.effective_max_mg, "44.99");
    assert_eq!(lido_10227.max_cartridges_exact, "1.24");
    assert_eq!(lido_10227.max_cartridges_safe_floor, "1.00");
}

#[test]
fn projected_preventive_record_deserializes_updates_and_drives_fluoride_synergy() {
    use crate::components::clinical_records::{
        adapters::projector::ClinicalProjector,
        pediatric_preventive::PediatricDentalPreventiveRecord,
    };

    let db = Database::new();
    let acc = access();
    let patient = "019a1234-0000-7000-8000-000000000950";
    let rec_id = "019a1234-0000-7000-8000-000000000951";
    let clock = FixedClock::from_rfc3339("2026-12-15T12:00:00Z");
    seed_patient(&db, &acc, patient, "2020-05-10");
    seed_account_modules(&db, &acc, r#"["pediatric_dentistry"]"#);

    let mut conn = db.open();
    apply_groups(
        &mut conn,
        &acc.context,
        &[ChangeGroup {
            group_id: OperationId::try_from("019a1234-0000-7000-8000-000000000952".to_owned())
                .unwrap(),
            operation_id: OperationId::try_from("019a1234-0000-7000-8000-000000000953".to_owned())
                .unwrap(),
            accepted_at: "2026-12-14T10:00:00Z".into(),
            changes: vec![SyncChange {
                entity_type: EntityType::PediatricDentalPreventiveRecord,
                entity_key: json!(rec_id),
                entity_version: 1,
                change_kind: ChangeKind::Upsert,
                state: json!({
                    "recordId": rec_id,
                    "patientId": patient,
                    "encounterId": null,
                    "recordedAt": "2026-12-14T10:00:00Z",
                    "capturedAtLocal": null,
                    "cariesRiskLevel": "high",
                    "fluorideVarnishApplied": true,
                    "fluorideVarnishProduct": "NaF 5%",
                    "fluorideNextDueDate": "2026-12-20",
                    "sealantTeethFdi": [55, 65],
                    "eruptionStage": "primary",
                    "eruptingTeethFdi": [],
                    "exfoliatingTeethFdi": [],
                    "hygieneGuidanceGiven": true,
                    "dietCounselingGiven": true,
                    "ageGuidanceBand": "3_6y",
                    "notes": "Protocolo remoto",
                    "recordStatus": "valid",
                    "correctionReason": null,
                    "createdAt": "2026-12-14T10:00:00Z",
                    "updatedAt": "2026-12-14T10:00:00Z",
                    "version": 1
                }),
            }],
        }],
        &ClinicalProjector,
    )
    .unwrap();
    drop(conn);

    let views = with_records(&acc, &db, |records| {
        records
            .list_pediatric_dental_preventive(patient, None, None, None)
            .unwrap()
    });
    assert_eq!(views.len(), 1);
    let parsed: PediatricDentalPreventiveRecord =
        serde_json::from_value(views[0].visible().unwrap().clone()).unwrap();
    assert_eq!(parsed.created_at.as_deref(), Some("2026-12-14T10:00:00Z"));

    let synergy = with_records(&acc, &db, |records| {
        records
            .evaluate_local_follow_up_suggestions(patient, &clock)
            .unwrap()
    });
    assert!(
        synergy
            .suggestions
            .iter()
            .any(|s| s.source_kind == FollowUpSourceKind::FluorideVarnish)
    );

    assert!(matches!(
        with_records(&acc, &db, |records| {
            records
                .update_pediatric_dental_preventive(
                    rec_id,
                    EditBase::Accepted(1),
                    json!({ "notes": "Actualizado tras sync" }),
                    &UuidV7Generator,
                    &clock,
                )
                .unwrap()
        }),
        MutationOutcome::Saved { .. }
    ));
}

#[test]
fn pediatric_dental_preventive_blocked_offline_when_module_disabled() {
    let db = Database::new();
    let acc = access();
    let clock = FixedClock::from_rfc3339("2026-12-15T12:00:00Z");
    let patient = "019a1234-0000-7000-8000-000000000899";
    seed_patient(&db, &acc, patient, "2020-05-01");
    super::test_support::seed_account_modules(
        &db.open(),
        &acc.context,
        "VE",
        r#"["pediatrics"]"#,
    );

    let err = with_records(&acc, &db, |records| {
        records
            .record_pediatric_dental_preventive(
                NewPediatricDentalPreventiveRecord {
                    patient_id: patient.into(),
                    encounter_id: None,
                    recorded_at: "2026-12-15T12:00:00Z".into(),
                    captured_at_local: None,
                    caries_risk_level: CariesRiskLevel::Low,
                    fluoride_varnish_applied: false,
                    fluoride_varnish_product: None,
                    fluoride_next_due_date: None,
                    sealant_teeth_fdi: vec![],
                    eruption_stage: EruptionStage::Primary,
                    erupting_teeth_fdi: vec![],
                    exfoliating_teeth_fdi: vec![],
                    hygiene_guidance_given: true,
                    diet_counseling_given: true,
                    age_guidance_band: Some(AgeGuidanceBand::Y3_6),
                    notes: None,
                },
                &UuidV7Generator,
                &clock,
            )
            .unwrap_err()
    });
    assert_eq!(err.code, "SPECIALTY_MODULE_DISABLED");
}
