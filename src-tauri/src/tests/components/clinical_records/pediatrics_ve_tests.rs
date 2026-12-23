use super::test_support::Database;
use crate::components::clinical_documents::{
    application::{
        artifacts_grants::ensure_grantable_document,
        drafts::{
            DraftEditBase, create_prescription_draft, create_vaccination_certificate_draft,
            update_vaccination_certificate_draft,
        },
        queries::get_document,
    },
    domain::{
        CreatePrescriptionDraftInput, CreateVaccinationCertificateDraftInput, DocumentStatus,
        DocumentType, DoseBasisMode, PrescriptionItemInput, PrescriptionScheduleKind,
        ScheduleProfile, UpdateVaccinationCertificateDraftInput,
    },
};
use crate::components::clinical_records::{
    NewAllergy, NewEncounter, NewNote, PerinatalProfileInput,
    adapters::projector::ClinicalProjector,
    application::{ClinicalRecords, EditBase, MutationOutcome, Section},
    domain::{
        AllergyClinicalStatus, AllergyReactionSeverity, AllergyType, AllergyVerificationStatus,
        BloodTypeRh, DeliveryMode, EncounterKind, MeasurementKind, SourceType,
        validate_measurement,
    },
    medication::{DeclaredMedicationCategory, DeclaredMedicationSource, NewDeclaredMedication},
    pediatric_adolescent::NewPediatricAdolescentAssessment,
    pediatric_development::{NewPediatricDevelopmentAssessment, SphereStatus},
    pediatric_physical_exam::{
        NewPediatricPhysicalExam, PhysicalExamAgeStage, SystemExamStatus,
    },
};
use crate::components::identity::domain::{AccessRole, AccessStatus, AccountAccess};
use crate::components::sync::{
    adapters::{outbound::SqliteOperationStore, remote_models::RemoteState},
    application::OperationStore,
    remote::{EntityType, RemoteChange, RemoteProjector},
};
use crate::shared_kernel::{
    SystemClock, UuidV7Generator,
    id::{OperationContext, OperationId},
};
use crate::tests::components::sync::contract_tests::check;
use chrono::NaiveDate;
use rusqlite::{Connection, TransactionBehavior, params};
use serde_json::{Value, json};

const ACCOUNT: &str = "019a1234-0000-7000-8000-000000000001";
const OWNER: &str = "019a1234-0000-7000-8000-000000000002";
const ASSISTANT: &str = "019a1234-0000-7000-8000-000000000009";
const DEVICE: &str = "019a1234-0000-7000-8000-000000000003";
const PATIENT: &str = "019a1234-0000-7000-8000-000000000011";
const CONTACT: &str = "019a1234-0000-7000-8000-000000000022";

fn scope_for(user_id: &str) -> OperationContext {
    serde_json::from_value(json!({
        "accountId": ACCOUNT,
        "userId": user_id,
        "deviceId": DEVICE,
        "permissionEpoch": 1
    }))
    .unwrap()
}

fn access_for(role: AccessRole, user_id: &str) -> AccountAccess {
    let allowed = super::test_support::offline_clinical_actions();
    AccountAccess {
        context: scope_for(user_id),
        role,
        status: AccessStatus::Active,
        allowed_actions: allowed,
        clinical_permissions: Some(
            serde_json::from_value(json!({
                "clinicalProfile": "read_write", "conditions": "read_write", "allergies": "read_write",
                "encounters": "read_write", "notes": "read_write", "measurements": "read_write",
                "immunizations": "read_write", "antecedents": "read_write", "carePlans": "read_write",
                "declaredMedications": "read_write", "diagnosticReports": "read_write", "specialtyTemplates": "read_write"
            }))
            .unwrap(),
        ),
        clinical_document_permissions: Some(
            serde_json::from_value(json!({
                "clinicalDocumentsRead": "granted",
                "clinicalDocumentsDraft": "granted"
            }))
            .unwrap(),
        ),
        inventory_permissions: None,
        billing_permissions: None,
        checked_at_millis: 1,
    }
}

fn seed_patient(conn: &Connection, scope: &OperationContext) {
    conn.execute(
        "INSERT INTO patient_profile_view (account_id,user_id,device_id,patient_id,full_name,birth_date,phone_code,phone,identification_basis,completion_status,status,created_at,updated_at,version,home_address,medical_record_number)
         VALUES (?1,?2,?3,?4,'Paciente VE','2012-06-15','+58','4120000000','minor_without_document','complete','active',NULL,NULL,1,'Av. Bolívar, Valencia','HC-000001')",
        params![
            scope.account_id.as_str(),
            scope.user_id.as_str(),
            scope.device_id.as_str(),
            PATIENT
        ],
    )
    .unwrap();
}

fn seed_account_modules(conn: &Connection, scope: &OperationContext, modules_json: &str) {
    conn.execute(
        "INSERT OR REPLACE INTO account_view (account_id,user_id,device_id,display_name,time_zone,location_name,location_address,location_city,location_state,location_country,no_show_grace_minutes,reminders_enabled,reminder_include_appointment_link,status,enabled_specialty_modules,version,updated_at)
         VALUES (?1,?2,?3,'Clínica VE','America/Caracas','Sede','Dir','Caracas','DC','VE',15,1,0,'active',?4,1,'2026-12-21T00:00:00Z')",
        params![
            scope.account_id.as_str(),
            scope.user_id.as_str(),
            scope.device_id.as_str(),
            modules_json
        ],
    )
    .unwrap();
}

fn saved_id(outcome: MutationOutcome) -> String {
    match outcome {
        MutationOutcome::Saved { operation_id } => operation_id,
        MutationOutcome::NoChanges => panic!("expected Saved"),
    }
}

fn schema() -> Value {
    serde_json::from_str(include_str!(
        "../../../../../docs/contracts/api-v1/accepted-operations.schema.json"
    ))
    .unwrap()
}

#[test]
fn pediatrics_ve_outbox_envelopes_match_api_v1_schema_and_enforce_invariants() {
    let db = Database::new();
    let mut conn = db.open();
    let owner_access = access_for(AccessRole::Owner, OWNER);
    seed_patient(&conn, &owner_access.context);
    seed_account_modules(
        &conn,
        &owner_access.context,
        r#"["pediatrics","neonatology","adolescent_medicine"]"#,
    );
    let ids = UuidV7Generator;
    let clock = SystemClock;
    let today = NaiveDate::from_ymd_opt(2026, 12, 21).unwrap();

    // 4 new complementary measurement kinds (D51).
    for (kind, ok_val, bad_val) in [
        (MeasurementKind::MidUpperArmCircumference, 14.5, 4.9),
        (MeasurementKind::AbdominalCircumference, 52.0, 201.0),
        (MeasurementKind::ThoracicCircumference, 48.0, 14.0),
        (MeasurementKind::AnteriorFontanelle, 2.0, 10.5),
    ] {
        assert!(validate_measurement(kind, Some(ok_val), None, None, "cm").is_ok());
        assert!(validate_measurement(kind, Some(bad_val), None, None, "cm").is_err());
        assert!(validate_measurement(kind, Some(ok_val), None, None, "mm").is_err());
    }

    // 1. Extended perinatal profile.
    saved_id(
        ClinicalRecords {
            connection: &mut conn,
            access: &owner_access,
        }
        .set_perinatal_profile(
            PerinatalProfileInput {
                patient_id: PATIENT.into(),
                gestational_age_weeks: Some(Some(38)),
                gestational_age_days: Some(Some(2)),
                birth_weight_g: Some(Some(3200)),
                delivery_mode: Some(Some(DeliveryMode::Vaginal)),
                apgar_1min: Some(Some(8)),
                apgar_5min: Some(Some(9)),
                birth_length_cm: Some(Some("50.5".into())),
                birth_head_circumference_cm: Some(Some("34.5".into())),
                blood_type_rh: Some(Some(BloodTypeRh::OPos)),
                prenatal_visits_count: Some(Some(8)),
                prenatal_complications_note: Some(Some("Sin complicaciones".into())),
                perinatal_complications_note: Some(None),
                nicu_stay_days: Some(Some(0)),
                neonatal_jaundice: Some(Some(false)),
                source: Some(SourceType::Professional),
                as_of: today,
            },
            None,
            &ids,
            &clock,
        )
        .unwrap(),
    );

    // 2. Allergy with reactionSeverity.
    saved_id(
        ClinicalRecords {
            connection: &mut conn,
            access: &owner_access,
        }
        .create_allergy(
            NewAllergy {
                patient_id: PATIENT.into(),
                substance: "Amoxicilina".into(),
                kind: AllergyType::Allergy,
                reaction_description: Some("Rash cutáneo".into()),
                reaction_severity: Some(AllergyReactionSeverity::Moderate),
                clinical_status: AllergyClinicalStatus::Active,
                verification_status: AllergyVerificationStatus::Confirmed,
                source_type: SourceType::RelatedPerson,
                onset_date: None,
                last_occurrence_date: None,
            },
            &ids,
            &clock,
        )
        .unwrap(),
    );

    // 3. Dual encounter (well_child) with informant, ICE/SOCRATES, confidential=true + update.
    let enc_op = saved_id(
        ClinicalRecords {
            connection: &mut conn,
            access: &owner_access,
        }
        .create_encounter(
            NewEncounter {
                patient_id: PATIENT.into(),
                appointment_id: None,
                attending_professional_id: OWNER.into(),
                assistant_user_id: None,
                occurred_at: Some("2026-12-21T10:00:00Z".into()),
                ended_at: None,
                captured_at_local: None,
                reason: Some("Control integral adolescente".into()),
                reason_source_type: SourceType::RelatedPerson,
                history_present_illness: Some("Asintomático".into()),
                findings: None,
                assessment: None,
                indications: None,
                encounter_kind: Some(EncounterKind::WellChild),
                informant_contact_id: Some(CONTACT.into()),
                ice_ideas: Some("Control anual".into()),
                ice_concerns: Some("Talla".into()),
                ice_expectations: Some("Orientación".into()),
                why_now_note: Some("Inicio de año escolar".into()),
                socrates_summary: None,
                is_adolescent_confidential: false,
            },
            &ids,
            &clock,
        )
        .unwrap(),
    );
    let enc_id: String = conn
        .query_row(
            "SELECT entity_id FROM clinical_local WHERE operation_id=?1",
            [&enc_op],
            |r| r.get(0),
        )
        .unwrap();
    saved_id(
        ClinicalRecords {
            connection: &mut conn,
            access: &owner_access,
        }
        .update_encounter(
            &enc_id,
            EditBase::LocalOperation(OperationId::try_from(enc_op.clone()).unwrap()),
            json!({"encounterKind":"morbidity","socratesSummary":"Cefalea frontal leve"}),
            &ids,
            &clock,
        )
        .unwrap(),
    );

    // 3b. Separate confidential encounter for confidential note & adolescent assessment (D58/O5).
    let conf_enc_op = saved_id(
        ClinicalRecords {
            connection: &mut conn,
            access: &owner_access,
        }
        .create_encounter(
            NewEncounter {
                patient_id: PATIENT.into(),
                appointment_id: None,
                attending_professional_id: OWNER.into(),
                assistant_user_id: None,
                occurred_at: Some("2026-12-21T10:05:00Z".into()),
                ended_at: None,
                captured_at_local: None,
                reason: Some("Entrevista confidencial adolescente".into()),
                reason_source_type: SourceType::Professional,
                history_present_illness: None,
                findings: None,
                assessment: None,
                indications: None,
                encounter_kind: Some(EncounterKind::WellChild),
                informant_contact_id: None,
                ice_ideas: None,
                ice_concerns: None,
                ice_expectations: None,
                why_now_note: None,
                socrates_summary: None,
                is_adolescent_confidential: true,
            },
            &ids,
            &clock,
        )
        .unwrap(),
    );
    let conf_enc_id: String = conn
        .query_row(
            "SELECT entity_id FROM clinical_local WHERE operation_id=?1",
            [&conf_enc_op],
            |r| r.get(0),
        )
        .unwrap();

    // 4. Confidential note + update.
    let note_op = saved_id(
        ClinicalRecords {
            connection: &mut conn,
            access: &owner_access,
        }
        .create_note(
            NewNote {
                patient_id: PATIENT.into(),
                body: "Entrevista privada con adolescente".into(),
                encounter: None,
                captured_at_local: None,
                is_adolescent_confidential: true,
            },
            &ids,
            &clock,
        )
        .unwrap(),
    );
    let note_id: String = conn
        .query_row(
            "SELECT entity_id FROM clinical_local WHERE operation_id=?1",
            [&note_op],
            |r| r.get(0),
        )
        .unwrap();
    saved_id(
        ClinicalRecords {
            connection: &mut conn,
            access: &owner_access,
        }
        .update_note(
            &note_id,
            EditBase::LocalOperation(OperationId::try_from(note_op).unwrap()),
            json!({"body":"Entrevista privada actualizada"}),
            &ids,
            &clock,
        )
        .unwrap(),
    );

    // 5. Declared medication OTC.
    saved_id(
        ClinicalRecords {
            connection: &mut conn,
            access: &owner_access,
        }
        .create_declared_medication(
            NewDeclaredMedication {
                patient_id: PATIENT.into(),
                medication_name: "Acetaminofén gotas".into(),
                source_type: DeclaredMedicationSource::Caregiver,
                encounter_id: Some(enc_id.clone()),
                dose_description: Some("10 gotas".into()),
                frequency_description: None,
                route_description: Some("Oral".into()),
                prescriber_name: None,
                medication_category: Some(DeclaredMedicationCategory::Otc),
                start_date: None,
                end_date: None,
                captured_at_local: None,
            },
            &ids,
            &clock,
        )
        .unwrap(),
    );

    // 6. Pediatric development with VPCD milestones & executive function notes.
    saved_id(
        ClinicalRecords {
            connection: &mut conn,
            access: &owner_access,
        }
        .record_pediatric_development(
            NewPediatricDevelopmentAssessment {
                patient_id: PATIENT.into(),
                encounter_id: Some(enc_id.clone()),
                assessed_at: Some("2026-12-21T10:10:00Z".into()),
                age_months_at_assessment: 108,
                gross_motor_status: SphereStatus::Expected,
                fine_motor_status: SphereStatus::Expected,
                language_hearing_status: SphereStatus::Expected,
                social_adaptive_status: SphereStatus::Expected,
                regression_detected: false,
                regression_notes: None,
                summary_notes: Some("Acorde a la edad".into()),
                milestones_achieved_codes: vec!["VPCD_9Y_READING".into()],
                milestones_pending_codes: vec!["VPCD_9Y_PLANNING".into()],
                executive_function_notes: Some("Buena atención sostenida".into()),
            },
            &ids,
            &clock,
        )
        .unwrap(),
    );

    // 7. Physical exam R17: note forbidden when not_examined, max 1 active per encounter.
    let bad_exam = ClinicalRecords {
        connection: &mut conn,
        access: &owner_access,
    }
    .record_pediatric_physical_exam(
        NewPediatricPhysicalExam {
            patient_id: PATIENT.into(),
            encounter_id: Some(enc_id.clone()),
            examined_at: Some("2026-12-21T10:15:00Z".into()),
            captured_at_local: None,
            age_stage: Some(PhysicalExamAgeStage::Adolescent12_18y),
            general_appearance_status: SystemExamStatus::NotExamined,
            general_appearance_note: Some("Nota prohibida".into()),
            skin_status: Default::default(),
            skin_note: None,
            head_ent_status: Default::default(),
            head_ent_note: None,
            cardiopulmonary_status: Default::default(),
            cardiopulmonary_note: None,
            abdomen_status: Default::default(),
            abdomen_note: None,
            genitourinary_status: Default::default(),
            genitourinary_note: None,
            musculoskeletal_status: Default::default(),
            musculoskeletal_note: None,
            neurological_status: Default::default(),
            neurological_note: None,
            anterior_fontanelle_status: Default::default(),
            ortolani_barlow_status: Default::default(),
            meningeal_signs_status: Default::default(),
            reflex_rooting_status: Default::default(),
            reflex_sucking_status: Default::default(),
            reflex_moro_status: Default::default(),
            reflex_palmar_grasp_status: Default::default(),
            summary_notes: None,
        },
        &ids,
        &clock,
    );
    assert_eq!(bad_exam.unwrap_err().code, "VALIDATION_ERROR");

    let exam_op = saved_id(
        ClinicalRecords {
            connection: &mut conn,
            access: &owner_access,
        }
        .record_pediatric_physical_exam(
            NewPediatricPhysicalExam {
                patient_id: PATIENT.into(),
                encounter_id: Some(enc_id.clone()),
                examined_at: Some("2026-12-21T10:15:00Z".into()),
                captured_at_local: None,
                age_stage: Some(PhysicalExamAgeStage::Adolescent12_18y),
                general_appearance_status: SystemExamStatus::Normal,
                general_appearance_note: Some("Buen estado general".into()),
                skin_status: Default::default(),
                skin_note: None,
                head_ent_status: Default::default(),
                head_ent_note: None,
                cardiopulmonary_status: Default::default(),
                cardiopulmonary_note: None,
                abdomen_status: Default::default(),
                abdomen_note: None,
                genitourinary_status: Default::default(),
                genitourinary_note: None,
                musculoskeletal_status: Default::default(),
                musculoskeletal_note: None,
                neurological_status: Default::default(),
                neurological_note: None,
                anterior_fontanelle_status: Default::default(),
                ortolani_barlow_status: Default::default(),
                meningeal_signs_status: Default::default(),
                reflex_rooting_status: Default::default(),
                reflex_sucking_status: Default::default(),
                reflex_moro_status: Default::default(),
                reflex_palmar_grasp_status: Default::default(),
                summary_notes: None,
            },
            &ids,
            &clock,
        )
        .unwrap(),
    );
    let exam_id: String = conn
        .query_row(
            "SELECT entity_id FROM clinical_local WHERE operation_id=?1",
            [&exam_op],
            |r| r.get(0),
        )
        .unwrap();
    let dup_exam = ClinicalRecords {
        connection: &mut conn,
        access: &owner_access,
    }
    .record_pediatric_physical_exam(
        NewPediatricPhysicalExam {
            patient_id: PATIENT.into(),
            encounter_id: Some(enc_id.clone()),
            examined_at: Some("2026-12-21T10:16:00Z".into()),
            captured_at_local: None,
            age_stage: Some(PhysicalExamAgeStage::Adolescent12_18y),
            general_appearance_status: SystemExamStatus::NotExamined,
            general_appearance_note: None,
            skin_status: Default::default(),
            skin_note: None,
            head_ent_status: Default::default(),
            head_ent_note: None,
            cardiopulmonary_status: Default::default(),
            cardiopulmonary_note: None,
            abdomen_status: Default::default(),
            abdomen_note: None,
            genitourinary_status: Default::default(),
            genitourinary_note: None,
            musculoskeletal_status: Default::default(),
            musculoskeletal_note: None,
            neurological_status: Default::default(),
            neurological_note: None,
            anterior_fontanelle_status: Default::default(),
            ortolani_barlow_status: Default::default(),
            meningeal_signs_status: Default::default(),
            reflex_rooting_status: Default::default(),
            reflex_sucking_status: Default::default(),
            reflex_moro_status: Default::default(),
            reflex_palmar_grasp_status: Default::default(),
            summary_notes: None,
        },
        &ids,
        &clock,
    );
    assert_eq!(dup_exam.unwrap_err().code, "CONFLICT");

    let exam_upd_op = saved_id(
        ClinicalRecords {
            connection: &mut conn,
            access: &owner_access,
        }
        .update_pediatric_physical_exam(
            &exam_id,
            EditBase::LocalOperation(OperationId::try_from(exam_op).unwrap()),
            json!({"skinStatus":"normal","skinNote":"Hidratada"}),
            &ids,
            &clock,
        )
        .unwrap(),
    );
    saved_id(
        ClinicalRecords {
            connection: &mut conn,
            access: &owner_access,
        }
        .invalidate_pediatric_physical_exam(
            &exam_id,
            EditBase::LocalOperation(OperationId::try_from(exam_upd_op).unwrap()),
            Some("Registro duplicado".into()),
            &ids,
            &clock,
        )
        .unwrap(),
    );

    // 8. Adolescent assessment (record, update, invalidate).
    let adol_op = saved_id(
        ClinicalRecords {
            connection: &mut conn,
            access: &owner_access,
        }
        .record_pediatric_adolescent_assessment(
            NewPediatricAdolescentAssessment {
                patient_id: PATIENT.into(),
                encounter_id: Some(conf_enc_id),
                assessed_at: Some("2026-12-21T10:20:00Z".into()),
                captured_at_local: None,
                is_confidential: true,
                tanner_breast_genital: Some(3),
                tanner_pubic_hair: Some(3),
                tanner_testicular_volume_ml: Some(12),
                thelarche_age_years: None,
                pubarche_age_years: Some(11.5),
                menarche_age_years: None,
                last_menstrual_period_date: None,
                menstrual_cycle_notes: None,
                headsss_home: Some("Convivencia estable".into()),
                headsss_education: Some("Buen rendimiento".into()),
                headsss_activities: Some("Deporte escolar".into()),
                headsss_drugs: Some("Niega".into()),
                headsss_sexuality: None,
                headsss_suicide_mood: Some("Ánimo adecuado".into()),
                headsss_safety: Some("Usa cinturón".into()),
                summary_notes: Some("Seguimiento anual".into()),
            },
            &ids,
            &clock,
        )
        .unwrap(),
    );
    let adol_id: String = conn
        .query_row(
            "SELECT entity_id FROM clinical_local WHERE operation_id=?1",
            [&adol_op],
            |r| r.get(0),
        )
        .unwrap();
    let adol_upd_op = saved_id(
        ClinicalRecords {
            connection: &mut conn,
            access: &owner_access,
        }
        .update_pediatric_adolescent_assessment(
            &adol_id,
            EditBase::LocalOperation(OperationId::try_from(adol_op).unwrap()),
            json!({"tannerTesticularVolumeMl": 15}),
            &ids,
            &clock,
        )
        .unwrap(),
    );
    saved_id(
        ClinicalRecords {
            connection: &mut conn,
            access: &owner_access,
        }
        .invalidate_pediatric_adolescent_assessment(
            &adol_id,
            EditBase::LocalOperation(OperationId::try_from(adol_upd_op).unwrap()),
            Some("Error de paciente".into()),
            &ids,
            &clock,
        )
        .unwrap(),
    );

    // 9. VaccinationCertificate (VAC) draft + update + Hub grant block + Prescription doseBasisMode.
    let vac_saved = create_vaccination_certificate_draft(
        &mut conn,
        &owner_access,
        &ids,
        &clock,
        &CreateVaccinationCertificateDraftInput {
            patient_id: PATIENT.into(),
            appointment_id: None,
            encounter_id: Some(enc_id.clone()),
            schedule_profile: Some(ScheduleProfile::VePaiSvpp),
            general_instructions: Some("Presentar en inscripción escolar".into()),
        },
    )
    .unwrap();
    update_vaccination_certificate_draft(
        &mut conn,
        &owner_access,
        &ids,
        &clock,
        &vac_saved.document_id,
        &DraftEditBase::LocalOperation(OperationId::try_from(vac_saved.operation_id).unwrap()),
        &UpdateVaccinationCertificateDraftInput {
            appointment_id: None,
            encounter_id: None,
            schedule_profile: Some(ScheduleProfile::CdcCdsi),
            general_instructions: None,
        },
    )
    .unwrap();
    assert_eq!(
        ensure_grantable_document(DocumentType::VaccinationCertificate)
            .unwrap_err()
            .code,
        "VALIDATION_ERROR"
    );

    create_prescription_draft(
        &mut conn,
        &owner_access,
        &ids,
        &clock,
        &CreatePrescriptionDraftInput {
            patient_id: PATIENT.into(),
            appointment_id: None,
            encounter_id: Some(enc_id),
            items: vec![PrescriptionItemInput {
                medication_name: "Acetaminofén".into(),
                dosage_instructions: "Administrar 5 ml cada 6 horas si fiebre".into(),
                strength: Some("160 mg / 5 ml".into()),
                dosage_form: Some("Jarabe".into()),
                route: Some("Oral".into()),
                frequency: Some("Cada 6 horas".into()),
                duration: Some("3 días".into()),
                quantity: Some("1 frasco".into()),
                item_notes: None,
                weight_kg_basis: Some("16.0".into()),
                mg_per_kg_basis: Some("15".into()),
                dose_basis_mode: DoseBasisMode::PerDose,
                schedule_kind: PrescriptionScheduleKind::Fixed,
                condition_text: None,
                bottles_count: Some(1),
            }],
            general_instructions: None,
            safety_netting_notes: None,
            anticipatory_guidance_notes: None,
        },
    )
    .unwrap();

    // Validate EVERY Outbox envelope against the official api-v1 accepted-operations.schema.json!
    let ops_schema = schema();
    let pending = SqliteOperationStore.list_pending(&conn, 50).unwrap();
    assert!(pending.len() >= 16);
    for op in &pending {
        let envelope = op.envelope().unwrap();
        let envelope_json = serde_json::to_value(&envelope).unwrap();
        if let Err(err) = check(&ops_schema, &ops_schema, &envelope_json, "$") {
            panic!(
                "Outbox action {} failed schema validation: {err}\nPayload: {}",
                op.action, envelope_json
            );
        }
    }

    // Reopen SQLite and confirm VAC draft survived offline restart.
    drop(conn);
    let reopened = db.open();
    let doc = get_document(&reopened, &owner_access, &vac_saved.document_id).unwrap();
    assert_eq!(doc.visible.document_type, DocumentType::VaccinationCertificate);
    assert_eq!(doc.visible.status, DocumentStatus::Draft);
    assert_eq!(doc.visible.schedule_profile, Some(ScheduleProfile::CdcCdsi));
}

#[test]
fn lopnna_confidential_guards_and_assistant_remove_tombstone_purge_sqlite() {
    let db = Database::new();
    let mut conn = db.open();
    let owner_access = access_for(AccessRole::Owner, OWNER);
    let assistant_access = access_for(AccessRole::Assistant, ASSISTANT);
    seed_patient(&conn, &owner_access.context);
    seed_patient(&conn, &assistant_access.context);

    // Owner without adolescent_medicine enabled cannot create confidential assessment.
    seed_account_modules(&conn, &owner_access.context, r#"["pediatrics"]"#);
    let denied_owner = ClinicalRecords {
        connection: &mut conn,
        access: &owner_access,
    }
    .record_pediatric_adolescent_assessment(
        NewPediatricAdolescentAssessment {
            patient_id: PATIENT.into(),
            encounter_id: None,
            assessed_at: Some("2026-12-21T10:00:00Z".into()),
            captured_at_local: None,
            is_confidential: true,
            tanner_breast_genital: Some(2),
            tanner_pubic_hair: None,
            tanner_testicular_volume_ml: None,
            thelarche_age_years: None,
            pubarche_age_years: None,
            menarche_age_years: None,
            last_menstrual_period_date: None,
            menstrual_cycle_notes: None,
            headsss_home: None,
            headsss_education: None,
            headsss_activities: None,
            headsss_drugs: None,
            headsss_sexuality: None,
            headsss_suicide_mood: None,
            headsss_safety: None,
            summary_notes: None,
        },
        &UuidV7Generator,
        &SystemClock,
    );
    assert_eq!(denied_owner.unwrap_err().code, "SPECIALTY_MODULE_DISABLED");

    // Assistant cannot create confidential encounter/note/assessment.
    let denied_asst = ClinicalRecords {
        connection: &mut conn,
        access: &assistant_access,
    }
    .create_note(
        NewNote {
            patient_id: PATIENT.into(),
            body: "No permitido".into(),
            encounter: None,
            captured_at_local: None,
            is_adolescent_confidential: true,
        },
        &UuidV7Generator,
        &SystemClock,
    );
    assert_eq!(denied_asst.unwrap_err().code, "PERMISSION_DENIED");

    // Project non-confidential encounter, note, and adolescent assessment into assistant SQLite cache.
    let enc_id = "019a1234-0000-7000-8000-000000000101";
    let note_id = "019a1234-0000-7000-8000-000000000102";
    let adol_id = "019a1234-0000-7000-8000-000000000103";

    let enc_state: RemoteState = serde_json::from_value(json!({
        "entityType": "clinical_encounter",
        "state": {
            "encounterId": enc_id, "patientId": PATIENT, "appointmentId": null,
            "attendingProfessionalId": OWNER, "assistantUserId": null,
            "occurredAt": "2026-12-21T09:00:00Z", "endedAt": null, "capturedAtLocal": null,
            "reason": "Control", "reasonSourceType": "patient",
            "encounterKind": "well_child", "isAdolescentConfidential": false,
            "recordStatus": "valid", "correctionReason": null,
            "createdAt": "2026-12-21T09:00:00Z", "updatedAt": "2026-12-21T09:00:00Z", "version": 1
        }
    }))
    .unwrap();
    let note_state: RemoteState = serde_json::from_value(json!({
        "entityType": "patient_note",
        "state": {
            "noteId": note_id, "patientId": PATIENT, "encounterId": enc_id,
            "body": "Nota inicialmente visible", "capturedAtLocal": null,
            "isAdolescentConfidential": false,
            "recordStatus": "valid", "correctionReason": null,
            "createdAt": "2026-12-21T09:00:00Z", "updatedAt": "2026-12-21T09:00:00Z", "version": 1
        }
    }))
    .unwrap();
    let adol_state: RemoteState = serde_json::from_value(json!({
        "entityType": "pediatric_adolescent_assessment",
        "state": {
            "assessmentId": adol_id, "patientId": PATIENT, "encounterId": enc_id,
            "assessedAt": "2026-12-21T09:00:00Z", "capturedAtLocal": null,
            "isConfidential": false, "tannerBreastGenital": 2,
            "recordStatus": "valid", "correctionReason": null,
            "createdAt": "2026-12-21T09:00:00Z", "updatedAt": "2026-12-21T09:00:00Z", "version": 1
        }
    }))
    .unwrap();

    let projector = ClinicalProjector;
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate).unwrap();
    for (et, st) in [
        (EntityType::ClinicalEncounter, enc_state),
        (EntityType::PatientNote, note_state),
        (EntityType::PediatricAdolescentAssessment, adol_state),
    ] {
        let item = crate::components::sync::domain::RemoteItem {
            entity_type: et.as_str().into(),
            entity_key: st.key(),
            entity_version: st.version(),
            state: serde_json::to_value(&st).unwrap(),
        };
        projector
            .project(
                &tx,
                &assistant_access.context,
                &RemoteChange::Upsert {
                    item,
                    state: Box::new(st),
                },
            )
            .unwrap();
    }
    tx.commit().unwrap();

    // All 3 exist before redaction tombstone.
    assert_eq!(
        ClinicalRecords { connection: &mut conn, access: &assistant_access }
            .list(Section::Encounters, PATIENT).unwrap().len(),
        1
    );
    assert_eq!(
        ClinicalRecords { connection: &mut conn, access: &assistant_access }
            .list(Section::Notes, PATIENT).unwrap().len(),
        1
    );
    assert_eq!(
        ClinicalRecords { connection: &mut conn, access: &assistant_access }
            .list_pediatric_adolescent_assessments(PATIENT, false).unwrap().len(),
        1
    );

    // Server sends `remove` tombstones when records flip false -> true (D52).
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate).unwrap();
    for (et, key) in [
        (EntityType::ClinicalEncounter, json!(enc_id)),
        (EntityType::PatientNote, json!(note_id)),
        (EntityType::PediatricAdolescentAssessment, json!(adol_id)),
    ] {
        projector
            .project(
                &tx,
                &assistant_access.context,
                &RemoteChange::Remove {
                    entity_type: et,
                    key,
                },
            )
            .unwrap();
    }
    tx.commit().unwrap();

    // Verify all 3 rows are completely purged from local SQLite!
    for table in [
        "clinical_encounter_view",
        "clinical_note_view",
        "clinical_pediatric_adolescent_view",
    ] {
        let count: i64 = conn
            .query_row(
                &format!("SELECT count(*) FROM {table} WHERE account_id=?1 AND user_id=?2 AND device_id=?3"),
                params![ACCOUNT, ASSISTANT, DEVICE],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(count, 0, "expected {table} purged after confidential remove tombstone");
    }
    assert!(
        ClinicalRecords { connection: &mut conn, access: &assistant_access }
            .list(Section::Encounters, PATIENT).unwrap().is_empty()
    );
    assert!(
        ClinicalRecords { connection: &mut conn, access: &assistant_access }
            .list(Section::Notes, PATIENT).unwrap().is_empty()
    );
    assert!(
        ClinicalRecords { connection: &mut conn, access: &assistant_access }
            .list_pediatric_adolescent_assessments(PATIENT, false).unwrap().is_empty()
    );
}

#[test]
fn d52_module_disabled_blocks_new_and_escalation_but_allows_owner_correction_and_invalidation() {
    let db = Database::new();
    let mut conn = db.open();
    let owner_access = access_for(AccessRole::Owner, OWNER);
    seed_patient(&conn, &owner_access.context);
    let ids = UuidV7Generator;
    let clock = SystemClock;

    // 1. Fail-closed when account_view has NO row for this scope.
    let err = ClinicalRecords { connection: &mut conn, access: &owner_access }
        .record_pediatric_adolescent_assessment(
            NewPediatricAdolescentAssessment {
                patient_id: PATIENT.into(),
                encounter_id: None,
                assessed_at: Some("2026-12-21T10:00:00Z".into()),
                captured_at_local: None,
                is_confidential: false,
                tanner_breast_genital: Some(2),
                tanner_pubic_hair: None,
                tanner_testicular_volume_ml: None,
                thelarche_age_years: None,
                pubarche_age_years: None,
                menarche_age_years: None,
                last_menstrual_period_date: None,
                menstrual_cycle_notes: None,
                headsss_home: None,
                headsss_education: None,
                headsss_activities: None,
                headsss_drugs: None,
                headsss_sexuality: None,
                headsss_suicide_mood: None,
                headsss_safety: None,
                summary_notes: None,
            },
            &ids,
            &clock,
        )
        .unwrap_err();
    assert_eq!(err.code, "SPECIALTY_MODULE_DISABLED");

    // 2. Enable adolescent_medicine and create confidential encounter, note, and assessment + non-confidential encounter.
    seed_account_modules(&conn, &owner_access.context, r#"["pediatrics","adolescent_medicine"]"#);
    let enc_conf_op = saved_id(
        ClinicalRecords { connection: &mut conn, access: &owner_access }
            .create_encounter(
                NewEncounter {
                    patient_id: PATIENT.into(),
                    appointment_id: None,
                    attending_professional_id: OWNER.into(),
                    assistant_user_id: None,
                    occurred_at: Some("2026-12-21T10:00:00Z".into()),
                    ended_at: None,
                    captured_at_local: None,
                    reason: Some("Consulta confidencial".into()),
                    reason_source_type: SourceType::Professional,
                    history_present_illness: None,
                    findings: None,
                    assessment: None,
                    indications: None,
                    encounter_kind: Some(EncounterKind::WellChild),
                    informant_contact_id: None,
                    ice_ideas: None,
                    ice_concerns: None,
                    ice_expectations: None,
                    why_now_note: None,
                    socrates_summary: None,
                    is_adolescent_confidential: true,
                },
                &ids,
                &clock,
            )
            .unwrap(),
    );
    let enc_conf_id: String = conn
        .query_row("SELECT entity_id FROM clinical_local WHERE operation_id=?1", [&enc_conf_op], |r| r.get(0))
        .unwrap();

    let enc_plain_op = saved_id(
        ClinicalRecords { connection: &mut conn, access: &owner_access }
            .create_encounter(
                NewEncounter {
                    patient_id: PATIENT.into(),
                    appointment_id: None,
                    attending_professional_id: OWNER.into(),
                    assistant_user_id: None,
                    occurred_at: Some("2026-12-21T11:00:00Z".into()),
                    ended_at: None,
                    captured_at_local: None,
                    reason: Some("Consulta general".into()),
                    reason_source_type: SourceType::Professional,
                    history_present_illness: None,
                    findings: None,
                    assessment: None,
                    indications: None,
                    encounter_kind: Some(EncounterKind::General),
                    informant_contact_id: None,
                    ice_ideas: None,
                    ice_concerns: None,
                    ice_expectations: None,
                    why_now_note: None,
                    socrates_summary: None,
                    is_adolescent_confidential: false,
                },
                &ids,
                &clock,
            )
            .unwrap(),
    );
    let enc_plain_id: String = conn
        .query_row("SELECT entity_id FROM clinical_local WHERE operation_id=?1", [&enc_plain_op], |r| r.get(0))
        .unwrap();

    let note_conf_op = saved_id(
        ClinicalRecords { connection: &mut conn, access: &owner_access }
            .create_note(
                NewNote {
                    patient_id: PATIENT.into(),
                    body: "Nota privada".into(),
                    encounter: None,
                    captured_at_local: None,
                    is_adolescent_confidential: true,
                },
                &ids,
                &clock,
            )
            .unwrap(),
    );
    let note_conf_id: String = conn
        .query_row("SELECT entity_id FROM clinical_local WHERE operation_id=?1", [&note_conf_op], |r| r.get(0))
        .unwrap();

    let adol_op = saved_id(
        ClinicalRecords { connection: &mut conn, access: &owner_access }
            .record_pediatric_adolescent_assessment(
                NewPediatricAdolescentAssessment {
                    patient_id: PATIENT.into(),
                    encounter_id: None,
                    assessed_at: Some("2026-12-21T12:00:00Z".into()),
                    captured_at_local: None,
                    is_confidential: true,
                    tanner_breast_genital: Some(3),
                    tanner_pubic_hair: Some(3),
                    tanner_testicular_volume_ml: None,
                    thelarche_age_years: None,
                    pubarche_age_years: None,
                    menarche_age_years: None,
                    last_menstrual_period_date: None,
                    menstrual_cycle_notes: None,
                    headsss_home: None,
                    headsss_education: None,
                    headsss_activities: None,
                    headsss_drugs: None,
                    headsss_sexuality: None,
                    headsss_suicide_mood: None,
                    headsss_safety: None,
                    summary_notes: None,
                },
                &ids,
                &clock,
            )
            .unwrap(),
    );
    let adol_id: String = conn
        .query_row("SELECT entity_id FROM clinical_local WHERE operation_id=?1", [&adol_op], |r| r.get(0))
        .unwrap();

    // 3. Deactivate adolescent_medicine.
    conn.execute(
        "UPDATE account_view SET enabled_specialty_modules=?1 WHERE account_id=?2 AND user_id=?3 AND device_id=?4",
        params![r#"["pediatrics"]"#, ACCOUNT, OWNER, DEVICE],
    )
    .unwrap();

    // 3a. New non-confidential adolescent assessment must be rejected with SPECIALTY_MODULE_DISABLED.
    let err = ClinicalRecords { connection: &mut conn, access: &owner_access }
        .record_pediatric_adolescent_assessment(
            NewPediatricAdolescentAssessment {
                patient_id: PATIENT.into(),
                encounter_id: None,
                assessed_at: Some("2026-12-21T13:00:00Z".into()),
                captured_at_local: None,
                is_confidential: false,
                tanner_breast_genital: Some(2),
                tanner_pubic_hair: None,
                tanner_testicular_volume_ml: None,
                thelarche_age_years: None,
                pubarche_age_years: None,
                menarche_age_years: None,
                last_menstrual_period_date: None,
                menstrual_cycle_notes: None,
                headsss_home: None,
                headsss_education: None,
                headsss_activities: None,
                headsss_drugs: None,
                headsss_sexuality: None,
                headsss_suicide_mood: None,
                headsss_safety: None,
                summary_notes: None,
            },
            &ids,
            &clock,
        )
        .unwrap_err();
    assert_eq!(err.code, "SPECIALTY_MODULE_DISABLED");

    // 3b. Escalating false -> true on plain encounter must be rejected.
    let err = ClinicalRecords { connection: &mut conn, access: &owner_access }
        .update_encounter(
            &enc_plain_id,
            EditBase::LocalOperation(OperationId::try_from(enc_plain_op).unwrap()),
            json!({"isAdolescentConfidential": true}),
            &ids,
            &clock,
        )
        .unwrap_err();
    assert_eq!(err.code, "SPECIALTY_MODULE_DISABLED");

    // 3c. Owner CAN still correct and invalidate already-confidential encounter, note, and assessment!
    let enc_upd = saved_id(
        ClinicalRecords { connection: &mut conn, access: &owner_access }
            .update_encounter(
                &enc_conf_id,
                EditBase::LocalOperation(OperationId::try_from(enc_conf_op).unwrap()),
                json!({"findings": "Actualización permitida"}),
                &ids,
                &clock,
            )
            .unwrap(),
    );
    ClinicalRecords { connection: &mut conn, access: &owner_access }
        .invalidate_encounter(
            &enc_conf_id,
            EditBase::LocalOperation(OperationId::try_from(enc_upd).unwrap()),
            Some("Error de captura".into()),
            &ids,
            &clock,
        )
        .unwrap();

    let note_upd = saved_id(
        ClinicalRecords { connection: &mut conn, access: &owner_access }
            .update_note(
                &note_conf_id,
                EditBase::LocalOperation(OperationId::try_from(note_conf_op).unwrap()),
                json!({"body": "Nota corregida"}),
                &ids,
                &clock,
            )
            .unwrap(),
    );
    ClinicalRecords { connection: &mut conn, access: &owner_access }
        .invalidate_note(
            &note_conf_id,
            EditBase::LocalOperation(OperationId::try_from(note_upd).unwrap()),
            Some("Corrección".into()),
            &ids,
            &clock,
        )
        .unwrap();

    let adol_upd = saved_id(
        ClinicalRecords { connection: &mut conn, access: &owner_access }
            .update_pediatric_adolescent_assessment(
                &adol_id,
                EditBase::LocalOperation(OperationId::try_from(adol_op).unwrap()),
                json!({"summaryNotes": "Actualización permitida"}),
                &ids,
                &clock,
            )
            .unwrap(),
    );
    ClinicalRecords { connection: &mut conn, access: &owner_access }
        .invalidate_pediatric_adolescent_assessment(
            &adol_id,
            EditBase::LocalOperation(OperationId::try_from(adol_upd).unwrap()),
            Some("Corrección".into()),
            &ids,
            &clock,
        )
        .unwrap();
}

#[test]
fn ve_clinic_scenarios_1_and_2_preterm_intergrowth_pma_and_infant_pai_svpp_vac_survive_restart() {
    use crate::components::clinical_records::{
        NewImmunization, NewMeasurement, SexAtBirthInput,
        analytics::GrowthIndicator,
        domain::{ClinicalDate, RecordKind, SexAtBirth},
        immunization_rules::evaluate_local_immunization_schedule,
        who_lms::compute_local_growth_with_options,
    };

    let db = Database::new();
    let mut conn = db.open();
    let owner_access = access_for(AccessRole::Owner, OWNER);
    let ids = UuidV7Generator;
    let clock = SystemClock;

    seed_account_modules(
        &conn,
        &owner_access.context,
        r#"["pediatrics","neonatology"]"#,
    );

    // Scenario 1: 32w preterm infant (born 2026-10-01) -> INTERGROWTH-21st Preterm (50 bands)
    let preterm = "019a1234-0000-7000-8000-000000000101";
    conn.execute(
        "INSERT INTO patient_profile_view (account_id,user_id,device_id,patient_id,full_name,birth_date,phone_code,phone,identification_basis,completion_status,status,created_at,updated_at,version)
         VALUES (?1,?2,?3,?4,'Prematuro 32s','2026-10-01','+58','4121111111','minor_without_document','complete','active',NULL,NULL,1)",
        params![ACCOUNT, OWNER, DEVICE, preterm],
    )
    .unwrap();
    {
        let mut rec = ClinicalRecords {
            connection: &mut conn,
            access: &owner_access,
        };
        let sex_op = saved_id(
            rec.set_sex_at_birth(
                SexAtBirthInput {
                    patient_id: preterm.into(),
                    sex: Some(SexAtBirth::Male),
                    source: Some(SourceType::Professional),
                    as_of: NaiveDate::from_ymd_opt(2026, 12, 21).unwrap(),
                },
                None,
                &ids,
                &clock,
            )
            .unwrap(),
        );
        rec.set_perinatal_profile(
            PerinatalProfileInput {
                patient_id: preterm.into(),
                gestational_age_weeks: Some(Some(32)),
                gestational_age_days: Some(Some(0)),
                birth_weight_g: Some(Some(1650)),
                delivery_mode: Some(Some(DeliveryMode::Cesarean)),
                apgar_1min: Some(Some(7)),
                apgar_5min: Some(Some(9)),
                birth_length_cm: Some(Some("42.0".into())),
                birth_head_circumference_cm: Some(Some("29.5".into())),
                blood_type_rh: Some(Some(BloodTypeRh::OPos)),
                prenatal_visits_count: Some(Some(5)),
                prenatal_complications_note: None,
                perinatal_complications_note: None,
                nicu_stay_days: Some(Some(14)),
                neonatal_jaundice: Some(Some(true)),
                source: Some(SourceType::Professional),
                as_of: NaiveDate::from_ymd_opt(2026, 12, 21).unwrap(),
            },
            Some(EditBase::LocalOperation(OperationId::try_from(sex_op).unwrap())),
            &ids,
            &clock,
        )
        .unwrap();
        // Explicit Day-0 opt-in Weight/Length/HC + 38w PMA Weight (day 42)
        for (kind, val, unit, at) in [
            (MeasurementKind::Weight, 1.65, "kg", "2026-10-01T12:00:00Z"),
            (MeasurementKind::Length, 42.0, "cm", "2026-10-01T12:00:00Z"),
            (MeasurementKind::HeadCircumference, 29.5, "cm", "2026-10-01T12:00:00Z"),
            (MeasurementKind::Weight, 2.75, "kg", "2026-11-12T12:00:00Z"),
        ] {
            rec.record_measurement(
                NewMeasurement {
                    patient_id: preterm.into(),
                    encounter: None,
                    kind,
                    measured_at: Some(at.into()),
                    captured_at_local: None,
                    method: None,
                    body_site: None,
                    value: Some(val),
                    systolic_value: None,
                    diastolic_value: None,
                    unit: unit.into(),
                },
                &ids,
                &clock,
            )
            .unwrap();
        }
    }
    drop(conn);

    // Scenario 2: 6m term infant -> ve_pai_svpp separated polio/dtap_hib + OMS 2006 50 bands + private VAC draft
    let mut reopened = db.open();
    let preterm_growth = {
        let rec = ClinicalRecords {
            connection: &mut reopened,
            access: &owner_access,
        };
        assert!(
            compute_local_growth_with_options(
                &rec,
                preterm,
                GrowthIndicator::WeightForAge,
                true,
                Some("fenton"),
            )
            .is_err()
        );
        let bmi_preterm = compute_local_growth_with_options(
            &rec,
            preterm,
            GrowthIndicator::BmiForAge,
            true,
            Some("intergrowth21_preterm"),
        )
        .unwrap();
        assert!(bmi_preterm.reference_bands.is_empty());
        compute_local_growth_with_options(
            &rec,
            preterm,
            GrowthIndicator::WeightForAge,
            true,
            None,
        )
        .unwrap()
    };
    assert_eq!(
        preterm_growth.reference_code.as_deref(),
        Some("intergrowth21_preterm")
    );
    assert_eq!(preterm_growth.reference_bands.len(), 50);

    let infant = "019a1234-0000-7000-8000-000000000102";
    reopened
        .execute(
            "INSERT INTO patient_profile_view (account_id,user_id,device_id,patient_id,full_name,birth_date,phone_code,phone,identification_basis,completion_status,status,created_at,updated_at,version)
             VALUES (?1,?2,?3,?4,'Lactante 6m','2026-06-01','+58','4122222222','minor_without_document','complete','active',NULL,NULL,1)",
            params![ACCOUNT, OWNER, DEVICE, infant],
        )
        .unwrap();
    let vac_doc_id = {
        let mut rec = ClinicalRecords {
            connection: &mut reopened,
            access: &owner_access,
        };
        rec.set_sex_at_birth(
            SexAtBirthInput {
                patient_id: infant.into(),
                sex: Some(SexAtBirth::Female),
                source: Some(SourceType::Professional),
                as_of: NaiveDate::from_ymd_opt(2026, 12, 21).unwrap(),
            },
            None,
            &ids,
            &clock,
        )
        .unwrap();
        rec.record_measurement(
            NewMeasurement {
                patient_id: infant.into(),
                encounter: None,
                kind: MeasurementKind::Weight,
                measured_at: Some("2026-12-01T10:00:00Z".into()),
                captured_at_local: None,
                method: None,
                body_site: None,
                value: Some(7.4),
                systolic_value: None,
                diastolic_value: None,
                unit: "kg".into(),
            },
            &ids,
            &clock,
        )
        .unwrap();
        rec.record_immunization(
            NewImmunization {
                patient_id: infant.into(),
                vaccine_name: "Pentavalente".into(),
                occurrence_date: ClinicalDate::parse("2026-08-05").unwrap(),
                encounter: None,
                record_kind: RecordKind::Reported,
                source_type: SourceType::RelatedPerson,
                product_name: None,
                dose_description: None,
                lot_number: None,
                route: Some("IM".into()),
                body_site: None,
                location_text: None,
                administrator_name: None,
                cvx_code: Some("198".into()),
                manufacturer: None,
                expiration_date: None,
                funding_source: Some("public".into()),
                adverse_event_note: None,
                contraindication_note: None,
                captured_at_local: None,
            },
            &ids,
            &clock,
        )
        .unwrap();

        let eval_before_ipv = evaluate_local_immunization_schedule(
            &rec,
            infant,
            NaiveDate::from_ymd_opt(2026, 12, 21).unwrap(),
            None,
        )
        .unwrap();
        assert_eq!(eval_before_ipv.schedule_profile, "ve_pai_svpp");
        assert_eq!(
            eval_before_ipv.series.iter().find(|s| s.antigen == "dtap_hib").unwrap().valid_doses_recorded,
            1
        );
        assert_eq!(
            eval_before_ipv.series.iter().find(|s| s.antigen == "hepb").unwrap().valid_doses_recorded,
            1
        );
        assert_eq!(
            eval_before_ipv.series.iter().find(|s| s.antigen == "polio").unwrap().valid_doses_recorded,
            0
        );

        rec.record_immunization(
            NewImmunization {
                patient_id: infant.into(),
                vaccine_name: "Antipoliomielítica IPV".into(),
                occurrence_date: ClinicalDate::parse("2026-08-05").unwrap(),
                encounter: None,
                record_kind: RecordKind::Reported,
                source_type: SourceType::RelatedPerson,
                product_name: None,
                dose_description: None,
                lot_number: None,
                route: Some("IM".into()),
                body_site: None,
                location_text: None,
                administrator_name: None,
                cvx_code: Some("10".into()),
                manufacturer: None,
                expiration_date: None,
                funding_source: Some("public".into()),
                adverse_event_note: None,
                contraindication_note: None,
                captured_at_local: None,
            },
            &ids,
            &clock,
        )
        .unwrap();
        let eval_after_ipv = evaluate_local_immunization_schedule(
            &rec,
            infant,
            NaiveDate::from_ymd_opt(2026, 12, 21).unwrap(),
            None,
        )
        .unwrap();
        assert_eq!(
            eval_after_ipv.series.iter().find(|s| s.antigen == "polio").unwrap().valid_doses_recorded,
            1
        );

        let who_growth = compute_local_growth_with_options(
            &rec,
            infant,
            GrowthIndicator::WeightForAge,
            true,
            None,
        )
        .unwrap();
        assert_eq!(who_growth.reference_code.as_deref(), Some("who2006"));
        assert_eq!(who_growth.reference_bands.len(), 50);

        drop(rec);
        let saved_vac = create_vaccination_certificate_draft(
            &mut reopened,
            &owner_access,
            &ids,
            &clock,
            &CreateVaccinationCertificateDraftInput {
                patient_id: infant.into(),
                appointment_id: None,
                encounter_id: None,
                schedule_profile: Some(ScheduleProfile::VePaiSvpp),
                general_instructions: Some("Certificado PAI/SVPP".into()),
            },
        )
        .unwrap();
        saved_vac.document_id
    };
    drop(reopened);

    // Reopen SQLite to confirm offline VAC draft durability & private Hub exclusion.
    let conn_final = db.open();
    let vac_view = get_document(&conn_final, &owner_access, &vac_doc_id).unwrap();
    assert_eq!(vac_view.visible.document_type, DocumentType::VaccinationCertificate);
    assert_eq!(vac_view.visible.status, DocumentStatus::Draft);
    assert_eq!(
        ensure_grantable_document(DocumentType::VaccinationCertificate)
            .unwrap_err()
            .code,
        "VALIDATION_ERROR"
    );
}

#[test]
fn ve_clinic_scenarios_3_and_4_morbidity_dosing_r17_exam_and_adolescent_lopnna_deactivation_sync_purge() {
    use crate::components::clinical_records::{
        NewMeasurement, SexAtBirthInput,
        domain::SexAtBirth,
        who_lms::compute_local_pediatric_vitals,
    };

    let db = Database::new();
    let mut conn = db.open();
    let owner_access = access_for(AccessRole::Owner, OWNER);
    let assistant_access = access_for(AccessRole::Assistant, ASSISTANT);
    let ids = UuidV7Generator;
    let clock = SystemClock;

    seed_account_modules(
        &conn,
        &owner_access.context,
        r#"["pediatrics","adolescent_medicine"]"#,
    );

    // Scenario 3: 4y febrile morbidity + R17 exam (max 1/encounter) + BP/MAP + mg/kg/dosis Rx draft
    let child = "019a1234-0000-7000-8000-000000000103";
    conn.execute(
        "INSERT INTO patient_profile_view (account_id,user_id,device_id,patient_id,full_name,birth_date,phone_code,phone,identification_basis,completion_status,status,created_at,updated_at,version)
         VALUES (?1,?2,?3,?4,'Preescolar 4a','2022-06-01','+58','4123333333','minor_without_document','complete','active',NULL,NULL,1)",
        params![ACCOUNT, OWNER, DEVICE, child],
    )
    .unwrap();
    let (morb_enc_id, rx_doc_id) = {
        let mut rec = ClinicalRecords {
            connection: &mut conn,
            access: &owner_access,
        };
        rec.set_sex_at_birth(
            SexAtBirthInput {
                patient_id: child.into(),
                sex: Some(SexAtBirth::Male),
                source: Some(SourceType::Professional),
                as_of: NaiveDate::from_ymd_opt(2026, 12, 21).unwrap(),
            },
            None,
            &ids,
            &clock,
        )
        .unwrap();
        let enc_op = saved_id(
            rec.create_encounter(
                NewEncounter {
                    patient_id: child.into(),
                    appointment_id: None,
                    attending_professional_id: OWNER.into(),
                    assistant_user_id: None,
                    occurred_at: Some("2026-12-21T10:00:00Z".into()),
                    ended_at: None,
                    captured_at_local: None,
                    reason: Some("Fiebre de 48 horas".into()),
                    reason_source_type: SourceType::RelatedPerson,
                    history_present_illness: Some("Cuadro febril agudo".into()),
                    findings: None,
                    assessment: Some("Virosis respiratoria".into()),
                    indications: Some("Hidratación oral".into()),
                    encounter_kind: Some(EncounterKind::Morbidity),
                    informant_contact_id: Some(CONTACT.into()),
                    ice_ideas: None,
                    ice_concerns: Some("Fiebre alta".into()),
                    ice_expectations: None,
                    why_now_note: None,
                    socrates_summary: Some("Inicio 48 h, picos 38.8 C".into()),
                    is_adolescent_confidential: false,
                },
                &ids,
                &clock,
            )
            .unwrap(),
        );
        let enc_id: String = rec
            .connection
            .query_row(
                "SELECT entity_id FROM clinical_local WHERE operation_id=?1",
                [&enc_op],
                |r| r.get(0),
            )
            .unwrap();
        let enc_list = rec.list(Section::Encounters, child).unwrap();
        let enc_view = enc_list
            .iter()
            .find(|v| v.visible().is_some_and(|s| s["encounterId"] == enc_id))
            .unwrap();
        let enc_state = enc_view.visible().unwrap();
        assert_eq!(enc_state["encounterKind"], "morbidity");
        assert!(!enc_state.to_string().contains("[Control pediátrico]"));

        // Physical exam R17 (explicit NotExamined defaults + 1 Abnormal) and duplicate rejection
        rec.record_pediatric_physical_exam(
            NewPediatricPhysicalExam {
                patient_id: child.into(),
                encounter_id: Some(enc_id.clone()),
                examined_at: Some("2026-12-21T10:05:00Z".into()),
                captured_at_local: None,
                age_stage: Some(PhysicalExamAgeStage::Preschool2_5y),
                general_appearance_status: SystemExamStatus::Abnormal,
                general_appearance_note: Some("Febril leve, alerta".into()),
                skin_status: Default::default(),
                skin_note: None,
                head_ent_status: Default::default(),
                head_ent_note: None,
                cardiopulmonary_status: Default::default(),
                cardiopulmonary_note: None,
                abdomen_status: Default::default(),
                abdomen_note: None,
                genitourinary_status: Default::default(),
                genitourinary_note: None,
                musculoskeletal_status: Default::default(),
                musculoskeletal_note: None,
                neurological_status: Default::default(),
                neurological_note: None,
                anterior_fontanelle_status: Default::default(),
                ortolani_barlow_status: Default::default(),
                meningeal_signs_status: Default::default(),
                reflex_rooting_status: Default::default(),
                reflex_sucking_status: Default::default(),
                reflex_moro_status: Default::default(),
                reflex_palmar_grasp_status: Default::default(),
                summary_notes: None,
            },
            &ids,
            &clock,
        )
        .unwrap();
        assert!(
            rec.record_pediatric_physical_exam(
                NewPediatricPhysicalExam {
                    patient_id: child.into(),
                    encounter_id: Some(enc_id.clone()),
                    examined_at: Some("2026-12-21T10:06:00Z".into()),
                    captured_at_local: None,
                    age_stage: Some(PhysicalExamAgeStage::Preschool2_5y),
                    general_appearance_status: SystemExamStatus::Normal,
                    general_appearance_note: None,
                    skin_status: Default::default(),
                    skin_note: None,
                    head_ent_status: Default::default(),
                    head_ent_note: None,
                    cardiopulmonary_status: Default::default(),
                    cardiopulmonary_note: None,
                    abdomen_status: Default::default(),
                    abdomen_note: None,
                    genitourinary_status: Default::default(),
                    genitourinary_note: None,
                    musculoskeletal_status: Default::default(),
                    musculoskeletal_note: None,
                    neurological_status: Default::default(),
                    neurological_note: None,
                    anterior_fontanelle_status: Default::default(),
                    ortolani_barlow_status: Default::default(),
                    meningeal_signs_status: Default::default(),
                    reflex_rooting_status: Default::default(),
                    reflex_sucking_status: Default::default(),
                    reflex_moro_status: Default::default(),
                    reflex_palmar_grasp_status: Default::default(),
                    summary_notes: None,
                },
                &ids,
                &clock,
            )
            .is_err()
        );

        // Height + BP -> AAP 2017 evaluation + MAP
        rec.record_measurement(
            NewMeasurement {
                patient_id: child.into(),
                encounter: None,
                kind: MeasurementKind::Height,
                measured_at: Some("2026-12-21T10:00:00Z".into()),
                captured_at_local: None,
                method: None,
                body_site: None,
                value: Some(103.0),
                systolic_value: None,
                diastolic_value: None,
                unit: "cm".into(),
            },
            &ids,
            &clock,
        )
        .unwrap();
        rec.record_measurement(
            NewMeasurement {
                patient_id: child.into(),
                encounter: None,
                kind: MeasurementKind::BloodPressure,
                measured_at: Some("2026-12-21T10:00:00Z".into()),
                captured_at_local: None,
                method: None,
                body_site: None,
                value: None,
                systolic_value: Some(92.0),
                diastolic_value: Some(56.0),
                unit: "mm[Hg]".into(),
            },
            &ids,
            &clock,
        )
        .unwrap();
        let vitals = compute_local_pediatric_vitals(&rec, child).unwrap();
        assert!(vitals.blood_pressure.unwrap().map_mmhg.is_some());

        drop(rec);
        let rx = create_prescription_draft(
            &mut conn,
            &owner_access,
            &ids,
            &clock,
            &CreatePrescriptionDraftInput {
                patient_id: child.into(),
                appointment_id: None,
                encounter_id: Some(enc_id.clone()),
                items: vec![PrescriptionItemInput {
                    medication_name: "Acetaminofén".into(),
                    dosage_instructions: "Administrar 7.5 ml cada 6 horas si fiebre".into(),
                    strength: Some("160 mg / 5 ml".into()),
                    dosage_form: Some("Jarabe".into()),
                    route: Some("Oral".into()),
                    frequency: Some("Cada 6 horas".into()),
                    duration: Some("3 días".into()),
                    quantity: Some("1 frasco".into()),
                    item_notes: None,
                    weight_kg_basis: Some("16.0".into()),
                    mg_per_kg_basis: Some("15".into()),
                    dose_basis_mode: DoseBasisMode::PerDose,
                    schedule_kind: PrescriptionScheduleKind::Conditional,
                    condition_text: Some("Si temperatura >= 38 C".into()),
                    bottles_count: Some(1),
                }],
                general_instructions: None,
                safety_netting_notes: Some("Acudir si dificultad respiratoria".into()),
                anticipatory_guidance_notes: None,
            },
        )
        .unwrap();
        (enc_id, rx.document_id)
    };
    assert!(!morb_enc_id.is_empty());

    // Scenario 4: 14y adolescent confidential Tanner/HEADSSS + deactivation read-only + assistant sync remove purge
    let teen = "019a1234-0000-7000-8000-000000000104";
    conn.execute(
        "INSERT INTO patient_profile_view (account_id,user_id,device_id,patient_id,full_name,birth_date,phone_code,phone,identification_basis,completion_status,status,created_at,updated_at,version)
         VALUES (?1,?2,?3,?4,'Adolescente 14a','2012-06-01','+58','4124444444','minor_without_document','complete','active',NULL,NULL,1)",
        params![ACCOUNT, OWNER, DEVICE, teen],
    )
    .unwrap();
    let (teen_enc_id, teen_note_id, teen_adol_id) = {
        let mut rec = ClinicalRecords {
            connection: &mut conn,
            access: &owner_access,
        };
        let enc_op = saved_id(
            rec.create_encounter(
                NewEncounter {
                    patient_id: teen.into(),
                    appointment_id: None,
                    attending_professional_id: OWNER.into(),
                    assistant_user_id: None,
                    occurred_at: Some("2026-12-21T11:00:00Z".into()),
                    ended_at: None,
                    captured_at_local: None,
                    reason: Some("Control confidencial adolescente".into()),
                    reason_source_type: SourceType::Professional,
                    history_present_illness: None,
                    findings: None,
                    assessment: None,
                    indications: None,
                    encounter_kind: Some(EncounterKind::WellChild),
                    informant_contact_id: None,
                    ice_ideas: None,
                    ice_concerns: None,
                    ice_expectations: None,
                    why_now_note: None,
                    socrates_summary: None,
                    is_adolescent_confidential: true,
                },
                &ids,
                &clock,
            )
            .unwrap(),
        );
        let e_id: String = rec
            .connection
            .query_row("SELECT entity_id FROM clinical_local WHERE operation_id=?1", [&enc_op], |r| r.get(0))
            .unwrap();
        let n_op = saved_id(
            rec.create_note(
                NewNote {
                    patient_id: teen.into(),
                    body: "Espacio confidencial LOPNNA".into(),
                    encounter: None,
                    captured_at_local: None,
                    is_adolescent_confidential: true,
                },
                &ids,
                &clock,
            )
            .unwrap(),
        );
        let n_id: String = rec
            .connection
            .query_row("SELECT entity_id FROM clinical_local WHERE operation_id=?1", [&n_op], |r| r.get(0))
            .unwrap();
        let a_op = saved_id(
            rec.record_pediatric_adolescent_assessment(
                NewPediatricAdolescentAssessment {
                    patient_id: teen.into(),
                    encounter_id: Some(e_id.clone()),
                    assessed_at: Some("2026-12-21T11:05:00Z".into()),
                    captured_at_local: None,
                    is_confidential: true,
                    tanner_breast_genital: Some(3),
                    tanner_pubic_hair: Some(3),
                    tanner_testicular_volume_ml: Some(12),
                    thelarche_age_years: None,
                    pubarche_age_years: None,
                    menarche_age_years: None,
                    last_menstrual_period_date: None,
                    menstrual_cycle_notes: None,
                    headsss_home: Some("Red de apoyo estable".into()),
                    headsss_education: Some("Buen rendimiento".into()),
                    headsss_activities: Some("Deporte escolar".into()),
                    headsss_drugs: Some("Niega consumo".into()),
                    headsss_sexuality: Some("Orientación preventiva".into()),
                    headsss_suicide_mood: Some("Ánimo eutímico".into()),
                    headsss_safety: Some("Sin violencia".into()),
                    summary_notes: Some("Seguimiento anual".into()),
                },
                &ids,
                &clock,
            )
            .unwrap(),
        );
        let a_id: String = rec
            .connection
            .query_row("SELECT entity_id FROM clinical_local WHERE operation_id=?1", [&a_op], |r| r.get(0))
            .unwrap();
        (e_id, n_id, a_id)
    };
    drop(conn);

    // Reopen SQLite -> verify offline durability of Rx draft (PerDose) & adolescent history after deactivation
    let mut reopened = db.open();
    let rx_view = get_document(&reopened, &owner_access, &rx_doc_id).unwrap();
    assert_eq!(rx_view.visible.prescription_items[0].dose_basis_mode, DoseBasisMode::PerDose);

    reopened
        .execute(
            "UPDATE account_view SET enabled_specialty_modules=?1 WHERE account_id=?2 AND user_id=?3 AND device_id=?4",
            params![r#"[]"#, ACCOUNT, OWNER, DEVICE],
        )
        .unwrap();
    {
        let mut rec = ClinicalRecords {
            connection: &mut reopened,
            access: &owner_access,
        };
        assert_eq!(rec.list_pediatric_adolescent_assessments(teen, false).unwrap().len(), 1);
        assert_eq!(
            rec.record_pediatric_adolescent_assessment(
                NewPediatricAdolescentAssessment {
                    patient_id: teen.into(),
                    encounter_id: None,
                    assessed_at: Some("2026-12-21T12:00:00Z".into()),
                    captured_at_local: None,
                    is_confidential: false,
                    tanner_breast_genital: Some(4),
                    tanner_pubic_hair: None,
                    tanner_testicular_volume_ml: None,
                    thelarche_age_years: None,
                    pubarche_age_years: None,
                    menarche_age_years: None,
                    last_menstrual_period_date: None,
                    menstrual_cycle_notes: None,
                    headsss_home: None,
                    headsss_education: None,
                    headsss_activities: None,
                    headsss_drugs: None,
                    headsss_sexuality: None,
                    headsss_suicide_mood: None,
                    headsss_safety: None,
                    summary_notes: None,
                },
                &ids,
                &clock,
            )
            .unwrap_err()
            .code,
            "SPECIALTY_MODULE_DISABLED"
        );
    }

    // Assistant sync redaction: project Upsert (non-confidential) then Remove tombstone -> purged from SQLite
    let projector = ClinicalProjector;
    let tx = reopened.transaction_with_behavior(TransactionBehavior::Immediate).unwrap();
    for (et, st) in [
        (
            EntityType::ClinicalEncounter,
            serde_json::from_value::<RemoteState>(json!({
                "entityType": "clinical_encounter",
                "state": {
                    "encounterId": teen_enc_id, "patientId": teen, "appointmentId": null,
                    "attendingProfessionalId": OWNER, "assistantUserId": null,
                    "occurredAt": "2026-12-21T11:00:00Z", "endedAt": null, "capturedAtLocal": null,
                    "reason": "Control", "reasonSourceType": "professional",
                    "historyPresentIllness": null, "findings": null, "assessment": null, "indications": null,
                    "encounterKind": "well_child", "isAdolescentConfidential": false,
                    "recordStatus": "valid", "correctionReason": null,
                    "createdAt": "2026-12-21T11:00:00Z", "updatedAt": "2026-12-21T11:00:00Z", "version": 1
                }
            }))
            .unwrap(),
        ),
        (
            EntityType::PatientNote,
            serde_json::from_value::<RemoteState>(json!({
                "entityType": "patient_note",
                "state": {
                    "noteId": teen_note_id, "patientId": teen, "encounterId": null,
                    "body": "Nota previa", "capturedAtLocal": null,
                    "isAdolescentConfidential": false, "recordStatus": "valid", "correctionReason": null,
                    "createdAt": "2026-12-21T11:00:00Z", "updatedAt": "2026-12-21T11:00:00Z", "version": 1
                }
            }))
            .unwrap(),
        ),
        (
            EntityType::PediatricAdolescentAssessment,
            serde_json::from_value::<RemoteState>(json!({
                "entityType": "pediatric_adolescent_assessment",
                "state": {
                    "assessmentId": teen_adol_id, "patientId": teen, "encounterId": teen_enc_id,
                    "assessedAt": "2026-12-21T11:05:00Z", "capturedAtLocal": null,
                    "isConfidential": false, "tannerBreastGenital": 3,
                    "recordStatus": "valid", "correctionReason": null,
                    "createdAt": "2026-12-21T11:05:00Z", "updatedAt": "2026-12-21T11:05:00Z", "version": 1
                }
            }))
            .unwrap(),
        ),
    ] {
        let item = crate::components::sync::domain::RemoteItem {
            entity_type: et.as_str().into(),
            entity_key: st.key(),
            entity_version: st.version(),
            state: serde_json::to_value(&st).unwrap(),
        };
        projector
            .project(&tx, &assistant_access.context, &RemoteChange::Upsert { item, state: Box::new(st) })
            .unwrap();
    }
    tx.commit().unwrap();

    let tx = reopened.transaction_with_behavior(TransactionBehavior::Immediate).unwrap();
    for (et, key) in [
        (EntityType::ClinicalEncounter, json!(teen_enc_id)),
        (EntityType::PatientNote, json!(teen_note_id)),
        (EntityType::PediatricAdolescentAssessment, json!(teen_adol_id)),
    ] {
        projector
            .project(&tx, &assistant_access.context, &RemoteChange::Remove { entity_type: et, key })
            .unwrap();
    }
    tx.commit().unwrap();

    let assistant_records = ClinicalRecords {
        connection: &mut reopened,
        access: &assistant_access,
    };
    assert_eq!(assistant_records.list(Section::Encounters, teen).unwrap().len(), 0);
    assert_eq!(assistant_records.list(Section::Notes, teen).unwrap().len(), 0);
    assert_eq!(assistant_records.list_pediatric_adolescent_assessments(teen, true).unwrap().len(), 0);
}

#[test]
fn clinical_local_remove_and_reset_never_resurrect_and_offline_validation_enforced() {
    let db = Database::new();
    let mut conn = db.open();
    let owner_access = access_for(AccessRole::Owner, OWNER);
    let ids = UuidV7Generator;
    let clock = SystemClock;
    seed_patient(&conn, &owner_access.context);
    seed_account_modules(&conn, &owner_access.context, r#"["pediatrics","adolescent_medicine"]"#);

    // 1. Seed a local encounter, mark it confirmed, then simulate RemoteChange::Remove + reset()
    let enc_op = saved_id(
        ClinicalRecords {
            connection: &mut conn,
            access: &owner_access,
        }
        .create_encounter(
            NewEncounter {
                patient_id: PATIENT.into(),
                appointment_id: None,
                attending_professional_id: OWNER.into(),
                assistant_user_id: None,
                occurred_at: Some("2026-12-21T11:00:00Z".into()),
                ended_at: None,
                captured_at_local: None,
                reason: Some("Borrador local confidencializado remotamente".into()),
                reason_source_type: SourceType::Professional,
                history_present_illness: None,
                findings: None,
                assessment: None,
                indications: None,
                encounter_kind: Some(EncounterKind::WellChild),
                informant_contact_id: None,
                ice_ideas: None,
                ice_concerns: None,
                ice_expectations: None,
                why_now_note: None,
                socrates_summary: None,
                is_adolescent_confidential: false,
            },
            &ids,
            &clock,
        )
        .unwrap(),
    );
    let local_enc_id: String = conn
        .query_row(
            "SELECT entity_id FROM clinical_local WHERE operation_id=?1",
            [&enc_op],
            |r| r.get(0),
        )
        .unwrap();
    // Non-confidential sibling draft must survive Remove on local_enc_id
    let survivor_op = saved_id(
        ClinicalRecords {
            connection: &mut conn,
            access: &owner_access,
        }
        .create_note(
            NewNote {
                patient_id: PATIENT.into(),
                body: "Nota independiente no confidencial".into(),
                encounter: None,
                captured_at_local: None,
                is_adolescent_confidential: false,
            },
            &ids,
            &clock,
        )
        .unwrap(),
    );
    assert!(!survivor_op.is_empty());

    let projector = ClinicalProjector;
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate).unwrap();
    projector
        .project(
            &tx,
            &owner_access.context,
            &RemoteChange::Remove {
                entity_type: EntityType::ClinicalEncounter,
                key: json!(local_enc_id),
            },
        )
        .unwrap();
    tx.commit().unwrap();

    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate).unwrap();
    projector.reset(&tx, &owner_access.context).unwrap();
    tx.commit().unwrap();

    let remaining_enc_local: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM clinical_local WHERE entity_id=?1",
            [&local_enc_id],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(remaining_enc_local, 0, "RemoteChange::Remove must purge clinical_local");
    let rec = ClinicalRecords {
        connection: &mut conn,
        access: &owner_access,
    };
    assert_eq!(rec.list(Section::Encounters, PATIENT).unwrap().len(), 0);
    assert_eq!(rec.list(Section::Notes, PATIENT).unwrap().len(), 1);

    // 2. non_null checks: encounterKind: null & fundingSource: null rejected locally
    let enc2_op = saved_id(
        ClinicalRecords {
            connection: &mut conn,
            access: &owner_access,
        }
        .create_encounter(
            NewEncounter {
                patient_id: PATIENT.into(),
                appointment_id: None,
                attending_professional_id: OWNER.into(),
                assistant_user_id: None,
                occurred_at: Some("2026-12-21T11:30:00Z".into()),
                ended_at: None,
                captured_at_local: None,
                reason: Some("Control".into()),
                reason_source_type: SourceType::Professional,
                history_present_illness: None,
                findings: None,
                assessment: None,
                indications: None,
                encounter_kind: Some(EncounterKind::WellChild),
                informant_contact_id: None,
                ice_ideas: None,
                ice_concerns: None,
                ice_expectations: None,
                why_now_note: None,
                socrates_summary: None,
                is_adolescent_confidential: false,
            },
            &ids,
            &clock,
        )
        .unwrap(),
    );
    let enc2_id: String = conn
        .query_row(
            "SELECT entity_id FROM clinical_local WHERE operation_id=?1",
            [&enc2_op],
            |r| r.get(0),
        )
        .unwrap();
    let null_kind_err = ClinicalRecords {
        connection: &mut conn,
        access: &owner_access,
    }
    .update_encounter(
        &enc2_id,
        EditBase::LocalOperation(OperationId::try_from(enc2_op).unwrap()),
        json!({"encounterKind": null}),
        &ids,
        &clock,
    )
    .unwrap_err();
    assert_eq!(null_kind_err.code, "VALIDATION_ERROR");

    let imm_op = saved_id(
        ClinicalRecords {
            connection: &mut conn,
            access: &owner_access,
        }
        .record_immunization(
            crate::components::clinical_records::NewImmunization {
                patient_id: PATIENT.into(),
                vaccine_name: "Pentavalente".into(),
                occurrence_date: crate::components::clinical_records::domain::ClinicalDate::parse("2026-12-21").unwrap(),
                encounter: None,
                record_kind: crate::components::clinical_records::domain::RecordKind::Reported,
                source_type: SourceType::Professional,
                product_name: None,
                dose_description: None,
                lot_number: None,
                route: None,
                body_site: None,
                location_text: None,
                administrator_name: None,
                cvx_code: Some("198".into()),
                manufacturer: None,
                expiration_date: None,
                funding_source: Some("public".into()),
                adverse_event_note: None,
                contraindication_note: None,
                captured_at_local: None,
            },
            &ids,
            &clock,
        )
        .unwrap(),
    );
    let imm_id: String = conn
        .query_row(
            "SELECT entity_id FROM clinical_local WHERE operation_id=?1",
            [&imm_op],
            |r| r.get(0),
        )
        .unwrap();
    let null_funding_err = ClinicalRecords {
        connection: &mut conn,
        access: &owner_access,
    }
    .update_immunization(
        &imm_id,
        EditBase::LocalOperation(OperationId::try_from(imm_op).unwrap()),
        json!({"fundingSource": null}),
        &ids,
        &clock,
    )
    .unwrap_err();
    assert_eq!(null_funding_err.code, "VALIDATION_ERROR");

    // 3. Strict Decimal(5,2) / Decimal(4,2) rejection
    let bad_peri = ClinicalRecords {
        connection: &mut conn,
        access: &owner_access,
    }
    .set_perinatal_profile(
        PerinatalProfileInput {
            patient_id: PATIENT.into(),
            gestational_age_weeks: Some(Some(39)),
            gestational_age_days: Some(Some(0)),
            birth_weight_g: Some(Some(3200)),
            delivery_mode: None,
            apgar_1min: None,
            apgar_5min: None,
            birth_length_cm: Some(Some("50.123".into())),
            birth_head_circumference_cm: None,
            blood_type_rh: None,
            prenatal_visits_count: None,
            prenatal_complications_note: None,
            perinatal_complications_note: None,
            nicu_stay_days: None,
            neonatal_jaundice: None,
            source: None,
            as_of: NaiveDate::from_ymd_opt(2026, 12, 21).unwrap(),
        },
        None,
        &ids,
        &clock,
    )
    .unwrap_err();
    assert_eq!(bad_peri.code, "VALIDATION_ERROR");

    let bad_adol = ClinicalRecords {
        connection: &mut conn,
        access: &owner_access,
    }
    .record_pediatric_adolescent_assessment(
        NewPediatricAdolescentAssessment {
            patient_id: PATIENT.into(),
            encounter_id: None,
            assessed_at: Some("2026-12-21T11:45:00Z".into()),
            captured_at_local: None,
            is_confidential: false,
            tanner_breast_genital: None,
            tanner_pubic_hair: None,
            tanner_testicular_volume_ml: None,
            thelarche_age_years: Some(12.345),
            pubarche_age_years: None,
            menarche_age_years: None,
            last_menstrual_period_date: None,
            menstrual_cycle_notes: None,
            headsss_home: None,
            headsss_education: None,
            headsss_activities: None,
            headsss_drugs: None,
            headsss_sexuality: None,
            headsss_suicide_mood: None,
            headsss_safety: None,
            summary_notes: None,
        },
        &ids,
        &clock,
    )
    .unwrap_err();
    assert_eq!(bad_adol.code, "VALIDATION_ERROR");

    // 4. Offline specialty module gating when pediatrics is disabled
    seed_account_modules(&conn, &owner_access.context, r#"[]"#);
    let gated_dev = ClinicalRecords {
        connection: &mut conn,
        access: &owner_access,
    }
    .record_pediatric_development(
        NewPediatricDevelopmentAssessment {
            patient_id: PATIENT.into(),
            encounter_id: None,
            assessed_at: Some("2026-12-21T11:50:00Z".into()),
            age_months_at_assessment: 12,
            gross_motor_status: SphereStatus::NotEvaluated,
            fine_motor_status: SphereStatus::NotEvaluated,
            language_hearing_status: SphereStatus::NotEvaluated,
            social_adaptive_status: SphereStatus::NotEvaluated,
            regression_detected: false,
            regression_notes: None,
            summary_notes: None,
            milestones_achieved_codes: vec![],
            milestones_pending_codes: vec![],
            executive_function_notes: None,
        },
        &ids,
        &clock,
    )
    .unwrap_err();
    assert_eq!(gated_dev.code, "SPECIALTY_MODULE_DISABLED");
}
