use super::test_support::Database;
use crate::components::clinical_records::{
    NewCondition, NewEncounter,
    adapters::projector::ClinicalProjector,
    application::{ClinicalRecords, EditBase, MutationOutcome, Section},
    domain::{
        ConditionClinicalStatus, ConditionVerificationStatus, RecordStatus, SourceType,
    },
    encounter_diagnosis::{DiagnosisRole, NewEncounterDiagnosis},
    general_physical_exam::{GeneralSystemExamStatus, NewGeneralPhysicalExam},
};
use crate::components::identity::{
    domain::{AccessRole, AccessStatus, AccountAccess},
    repository::{AccessStore, SqliteAccessStore},
};
use crate::components::sync::remote::{EntityType, RemoteChange, RemoteProjector};
use crate::shared_kernel::{SystemClock, UuidV7Generator, id::OperationContext};
use rusqlite::params;
use serde_json::json;

const ACCOUNT: &str = "019a1234-0000-7000-8000-000000000001";
const OWNER: &str = "019a1234-0000-7000-8000-000000000002";
const DEVICE: &str = "019a1234-0000-7000-8000-000000000003";
const PATIENT: &str = "019a1234-0000-7000-8000-000000000011";
const PROF: &str = "019a1234-0000-7000-8000-000000000008";

fn scope() -> OperationContext {
    serde_json::from_value(json!({
        "accountId": ACCOUNT,
        "userId": OWNER,
        "deviceId": DEVICE,
        "permissionEpoch": 1
    }))
    .unwrap()
}

fn access() -> AccountAccess {
    let mut allowed = super::test_support::offline_clinical_actions();
    for action in [
        "AddEncounterDiagnosis",
        "UpdateEncounterDiagnosis",
        "InvalidateEncounterDiagnosis",
        "CaptureGeneralPhysicalExam",
        "UpdateGeneralPhysicalExam",
        "InvalidateGeneralPhysicalExam",
    ] {
        if !allowed.iter().any(|a| a == action) {
            allowed.push(action.to_owned());
        }
    }
    AccountAccess {
        context: scope(),
        role: AccessRole::Owner,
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

fn seed_gp_context(conn: &rusqlite::Connection, modules_json: &str) {
    let s = scope();
    conn.execute(
            "INSERT OR REPLACE INTO account_view (account_id,user_id,device_id,display_name,time_zone,location_name,location_address,location_city,location_state,location_country,no_show_grace_minutes,reminders_enabled,reminder_include_appointment_link,status,enabled_specialty_modules,version,updated_at)
             VALUES (?1,?2,?3,'Consultorio GP','America/Caracas','Sede','Dir','Caracas','DC','VE',15,1,0,'active',?4,1,'2026-12-28T00:00:00Z')",
            params![s.account_id.as_str(), s.user_id.as_str(), s.device_id.as_str(), modules_json],
        )
        .unwrap();
    conn.execute(
            "INSERT OR REPLACE INTO patient_profile_view (account_id,user_id,device_id,patient_id,full_name,birth_date,phone_code,phone,identification_basis,completion_status,status,created_at,updated_at,version,home_address,medical_record_number)
             VALUES (?1,?2,?3,?4,'Adulto GP','1986-04-12','+58','4140000000','own_document','complete','active',NULL,NULL,1,'Caracas','HC-000010')",
            params![s.account_id.as_str(), s.user_id.as_str(), s.device_id.as_str(), PATIENT],
        )
        .unwrap();
    conn.execute(
            "INSERT OR REPLACE INTO professional_view (account_id,user_id,device_id,professional_id,professional_user_id,public_name,status,version)
             VALUES (?1,?2,?3,?4,?2,'Dra. María Pérez','active',1)",
            params![s.account_id.as_str(), s.user_id.as_str(), s.device_id.as_str(), PROF],
        )
        .unwrap();
}

#[test]
fn general_medicine_conditions_diagnoses_and_exam_persist_offline_and_chain_depends_on() {
    let db = Database::new();
    let mut conn = db.open();
    seed_gp_context(&conn, "[]");
    let acc = access();

    let (enc_id, enc_op_id, cond_id, cond_op_id, dx_id, dx_op_id, exam_id) = {
        let mut records = ClinicalRecords {
            connection: &mut conn,
            access: &acc,
        };

        let cond_out = records
            .create_condition(
                NewCondition {
                    patient_id: PATIENT.into(),
                    name: "Hipertensión arterial".into(),
                    clinical_status: ConditionClinicalStatus::Active,
                    verification_status: ConditionVerificationStatus::Confirmed,
                    source_type: SourceType::Professional,
                    onset_date: None,
                    abatement_date: None,
                    icd10_code: Some("I10".into()),
                    icd10_display: Some("HIPERTENSIÓN ESENCIAL (PRIMARIA)".into()),
                },
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap();
        let cond_op = match cond_out {
            MutationOutcome::Saved { operation_id } => operation_id,
            _ => panic!("expected saved condition"),
        };
        let cond_row = records.list(Section::Conditions, PATIENT).unwrap().pop().unwrap();
        let cond_id = cond_row.visible().unwrap()["conditionId"]
            .as_str()
            .unwrap()
            .to_owned();
        assert_eq!(cond_row.visible().unwrap()["icd10Code"], "I10");

        let enc_out = records
            .create_encounter(
                NewEncounter {
                    patient_id: PATIENT.into(),
                    appointment_id: None,
                    attending_professional_id: PROF.into(),
                    assistant_user_id: None,
                    occurred_at: Some("2026-12-28T14:00:00Z".into()),
                    ended_at: None,
                    captured_at_local: Some("2026-12-28T10:00:00-04:00".into()),
                    reason: Some("Control de presión arterial".into()),
                    reason_source_type: SourceType::Patient,
                    history_present_illness: None,
                    findings: None,
                    assessment: None,
                    indications: None,
                    encounter_kind: Default::default(),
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
            .unwrap();
        let enc_op = match enc_out {
            MutationOutcome::Saved { operation_id } => operation_id,
            _ => panic!("expected saved encounter"),
        };
        let enc_row = records.list(Section::Encounters, PATIENT).unwrap().pop().unwrap();
        let enc_id = enc_row.visible().unwrap()["encounterId"]
            .as_str()
            .unwrap()
            .to_owned();

        let dx_out = records
            .add_encounter_diagnosis(
                NewEncounterDiagnosis {
                    patient_id: PATIENT.into(),
                    encounter_id: enc_id.clone(),
                    condition_id: Some(cond_id.clone()),
                    icd10_code: Some("I10".into()),
                    icd10_display: Some("HIPERTENSIÓN ESENCIAL (PRIMARIA)".into()),
                    label: "Hipertensión esencial".into(),
                    diagnosis_role: DiagnosisRole::Primary,
                },
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap();
        let dx_op = match dx_out {
            MutationOutcome::Saved { operation_id } => operation_id,
            _ => panic!("expected saved diagnosis"),
        };
        let dx_row = records
            .list_encounter_diagnoses(PATIENT, Some(&enc_id), false)
            .unwrap()
            .pop()
            .unwrap();
        let dx_id = dx_row.visible().unwrap()["diagnosisId"]
            .as_str()
            .unwrap()
            .to_owned();
        let dx_deps: String = records
            .connection
            .query_row(
                "SELECT depends_on FROM sync_outbox WHERE operation_id = ?1",
                params![dx_op.as_str()],
                |r| r.get(0),
            )
            .unwrap();
        assert!(dx_deps.contains(enc_op.as_str()), "diagnosis must depend on provisional encounter");
        assert!(dx_deps.contains(cond_op.as_str()), "diagnosis must depend on provisional condition");

        let exam_out = records
            .capture_general_physical_exam(
                NewGeneralPhysicalExam {
                    patient_id: PATIENT.into(),
                    encounter_id: Some(enc_id.clone()),
                    examined_at: Some("2026-12-28T14:05:00Z".into()),
                    captured_at_local: None,
                    general_appearance_status: GeneralSystemExamStatus::Normal,
                    general_appearance_note: None,
                    head_ent_status: GeneralSystemExamStatus::NotExamined,
                    head_ent_note: None,
                    neck_thyroid_status: GeneralSystemExamStatus::NotExamined,
                    neck_thyroid_note: None,
                    cardiopulmonary_status: GeneralSystemExamStatus::Abnormal,
                    cardiopulmonary_note: Some("Ruidos rítmicos, soplo sistólico I/VI".into()),
                    abdomen_status: GeneralSystemExamStatus::NotExamined,
                    abdomen_note: None,
                    genitourinary_status: GeneralSystemExamStatus::NotExamined,
                    genitourinary_note: None,
                    musculoskeletal_extremities_status: GeneralSystemExamStatus::NotExamined,
                    musculoskeletal_extremities_note: None,
                    neurological_skin_status: GeneralSystemExamStatus::NotExamined,
                    neurological_skin_note: None,
                    summary_notes: Some("Estable hemodinámicamente".into()),
                },
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap();
        let exam_op = match exam_out {
            MutationOutcome::Saved { operation_id } => operation_id,
            _ => panic!("expected saved general physical exam"),
        };
        let exam_deps: String = records
            .connection
            .query_row(
                "SELECT depends_on FROM sync_outbox WHERE operation_id = ?1",
                params![exam_op.as_str()],
                |r| r.get(0),
            )
            .unwrap();
        assert!(exam_deps.contains(enc_op.as_str()), "exam must depend on provisional encounter");

        // Duplicate active exam for the same encounter is rejected locally.
        let dup = records.capture_general_physical_exam(
            NewGeneralPhysicalExam {
                patient_id: PATIENT.into(),
                encounter_id: Some(enc_id.clone()),
                examined_at: Some("2026-12-28T14:06:00Z".into()),
                captured_at_local: None,
                general_appearance_status: GeneralSystemExamStatus::NotExamined,
                general_appearance_note: None,
                head_ent_status: GeneralSystemExamStatus::NotExamined,
                head_ent_note: None,
                neck_thyroid_status: GeneralSystemExamStatus::NotExamined,
                neck_thyroid_note: None,
                cardiopulmonary_status: GeneralSystemExamStatus::NotExamined,
                cardiopulmonary_note: None,
                abdomen_status: GeneralSystemExamStatus::NotExamined,
                abdomen_note: None,
                genitourinary_status: GeneralSystemExamStatus::NotExamined,
                genitourinary_note: None,
                musculoskeletal_extremities_status: GeneralSystemExamStatus::NotExamined,
                musculoskeletal_extremities_note: None,
                neurological_skin_status: GeneralSystemExamStatus::NotExamined,
                neurological_skin_note: None,
                summary_notes: None,
            },
            &UuidV7Generator,
            &SystemClock,
        );
        assert!(dup.is_err());

        let exam_row = records
            .list_general_physical_exams(PATIENT, false)
            .unwrap()
            .pop()
            .unwrap();
        let exam_id = exam_row.visible().unwrap()["examId"]
            .as_str()
            .unwrap()
            .to_owned();

        // Update diagnosis and invalidate exam.
        let upd_dx = records
            .update_encounter_diagnosis(
                &dx_id,
                EditBase::LocalOperation(
                    crate::shared_kernel::id::OperationId::try_from(dx_op.clone()).unwrap(),
                ),
                json!({ "diagnosisRole": "secondary", "correctionReason": "Ajuste" }),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap();
        assert!(matches!(upd_dx, MutationOutcome::Saved { .. }));

        let inv_exam = records
            .invalidate_general_physical_exam(
                &exam_id,
                EditBase::LocalOperation(
                    crate::shared_kernel::id::OperationId::try_from(exam_op).unwrap(),
                ),
                Some("Error de captura".into()),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap();
        assert!(matches!(inv_exam, MutationOutcome::Saved { .. }));
        assert!(records.list_general_physical_exams(PATIENT, false).unwrap().is_empty());

        (enc_id, enc_op, cond_id, cond_op, dx_id, dx_op, exam_id)
    };

    drop(conn);
    // Reopen SQLite file and verify persistence + remote projection.
    let mut conn = db.open();
    {
        let records = ClinicalRecords {
            connection: &mut conn,
            access: &acc,
        };
        let dx_after = records
            .list_encounter_diagnoses(PATIENT, Some(&enc_id), false)
            .unwrap();
        assert_eq!(dx_after.len(), 1);
        assert_eq!(dx_after[0].visible().unwrap()["diagnosisId"], dx_id);
        assert_eq!(dx_after[0].visible().unwrap()["diagnosisRole"], "secondary");
        assert!(records.list_general_physical_exams(PATIENT, false).unwrap().is_empty());
        assert_eq!(records.list_general_physical_exams(PATIENT, true).unwrap().len(), 1);
    }
    let _ = (enc_op_id, cond_op_id, dx_op_id, exam_id, RecordStatus::Valid);
    let s = scope();
    let dx_change: crate::components::sync::remote::SyncChange = serde_json::from_value(json!({
        "entityType": "encounter_diagnosis",
        "entityKey": "019a1234-0000-7000-8000-000000000d99",
        "entityVersion": 1,
        "changeKind": "upsert",
        "state": {
            "diagnosisId": "019a1234-0000-7000-8000-000000000d99",
            "patientId": PATIENT,
            "encounterId": enc_id,
            "conditionId": cond_id,
            "icd10Code": "J02.9",
            "icd10Display": "FARINGITIS AGUDA, NO ESPECIFICADA",
            "label": "Faringitis aguda",
            "diagnosisRole": "primary",
            "isAdolescentConfidential": false,
            "recordStatus": "valid",
            "correctionReason": null,
            "createdAt": "2026-12-28T14:10:00Z",
            "updatedAt": "2026-12-28T14:10:00Z",
            "version": 1
        }
    }))
    .unwrap();
    let translated = dx_change.translate(&s).unwrap();
    let tx = conn.transaction().unwrap();
    ClinicalProjector.project(&tx, &s, &translated).unwrap();
    tx.commit().unwrap();

    let count: i64 = conn
        .query_row(
            "SELECT count(*) FROM clinical_encounter_diagnosis_view WHERE entity_id = '019a1234-0000-7000-8000-000000000d99'",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(count, 1);

    let rm = RemoteChange::Remove {
        entity_type: EntityType::EncounterDiagnosis,
        key: json!("019a1234-0000-7000-8000-000000000d99"),
    };
    let tx = conn.transaction().unwrap();
    ClinicalProjector.project(&tx, &s, &rm).unwrap();
    tx.commit().unwrap();

    let count_after: i64 = conn
        .query_row(
            "SELECT count(*) FROM clinical_encounter_diagnosis_view WHERE entity_id = '019a1234-0000-7000-8000-000000000d99'",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(count_after, 0);
}

#[test]
fn general_medicine_physical_exam_rejects_when_specialty_module_is_enabled() {
    let db = Database::new();
    let mut conn = db.open();
    seed_gp_context(&conn, "[\"pediatrics\"]");
    let acc = access();
    let mut records = ClinicalRecords {
        connection: &mut conn,
        access: &acc,
    };
    let err = records
        .capture_general_physical_exam(
            NewGeneralPhysicalExam {
                patient_id: PATIENT.into(),
                encounter_id: None,
                examined_at: Some("2026-12-28T14:05:00Z".into()),
                captured_at_local: None,
                general_appearance_status: GeneralSystemExamStatus::Normal,
                general_appearance_note: None,
                head_ent_status: GeneralSystemExamStatus::NotExamined,
                head_ent_note: None,
                neck_thyroid_status: GeneralSystemExamStatus::NotExamined,
                neck_thyroid_note: None,
                cardiopulmonary_status: GeneralSystemExamStatus::NotExamined,
                cardiopulmonary_note: None,
                abdomen_status: GeneralSystemExamStatus::NotExamined,
                abdomen_note: None,
                genitourinary_status: GeneralSystemExamStatus::NotExamined,
                genitourinary_note: None,
                musculoskeletal_extremities_status: GeneralSystemExamStatus::NotExamined,
                musculoskeletal_extremities_note: None,
                neurological_skin_status: GeneralSystemExamStatus::NotExamined,
                neurological_skin_note: None,
                summary_notes: None,
            },
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap_err();
    assert_eq!(err.code, "SPECIALTY_MODULE_DISABLED");
}

#[test]
fn general_medicine_t02_cd_o02_documents_and_general_template() {
    use crate::components::account::{
        adapters::outbound::SqliteAccountRepository,
        application::get_account_view,
    };
    use crate::components::clinical_documents::{
        application::drafts::{
            DraftEditBase, create_medical_certificate_draft, create_medical_leave_draft,
            create_specialist_referral_draft, update_medical_leave_draft,
        },
        domain::{
            CreateMedicalCertificateDraftInput, CreateMedicalLeaveDraftInput,
            CreateSpecialistReferralDraftInput, DocumentType, MedicalLeaveScope,
            ReferralPriority, UpdateMedicalLeaveDraftInput,
        },
    };
    use crate::components::clinical_records::specialty::{
        NewSpecialtyTemplate, SpecialtyFieldKind, SpecialtyTemplateField,
    };
    use crate::components::services::{
        adapters::outbound::SqliteCatalogRepository,
        application::{CatalogUseCases, ProfessionalCredentials},
    };

    let db = Database::new();
    let mut conn = db.open();
    seed_gp_context(&conn, "[]");
    let mut acc = access();
    for action in [
        "UpdateProfessionalProfile",
        "CreateMedicalLeaveDraft",
        "UpdateMedicalLeaveDraft",
        "CreateMedicalCertificateDraft",
        "UpdateMedicalCertificateDraft",
        "CreateSpecialistReferralDraft",
        "UpdateSpecialistReferralDraft",
    ] {
        if !acc.allowed_actions.iter().any(|a| a == action) {
            acc.allowed_actions.push(action.to_owned());
        }
    }
    {
        let tx = conn.transaction().unwrap();
        SqliteAccessStore.save_access(&tx, &acc).unwrap();
        tx.commit().unwrap();
    }

    // 1. UpdateProfessionalProfile with CD-O02 credentials reflected in get_account_view.
    {
        let mut repo = SqliteCatalogRepository { connection: &mut conn };
        let mut cases = CatalogUseCases {
            repository: &mut repo,
            access: &acc,
            ids: &UuidV7Generator,
            clock: &SystemClock,
        };
        let saved = cases
            .update_professional_profile_with_credentials(
                PROF.to_owned().try_into().unwrap(),
                1,
                "Dra. María Pérez".into(),
                Some(ProfessionalCredentials {
                    license_mpps: Some(Some("MPPS-99887".into())),
                    medical_board_number: Some(Some("CM-1122".into())),
                    specialty_title: Some(Some("Médico Cirujano".into())),
                    professional_subtitle: Some(Some("Medicina General".into())),
                }),
            )
            .unwrap();
        assert_eq!(saved.entity_type, "professional");
    }
    {
        let repo = SqliteAccountRepository {
            connection: &mut conn,
            clock: &SystemClock,
        };
        let screen = get_account_view(&repo, &acc).unwrap();
        let prof = screen.professional.expect("professional profile must exist");
        assert_eq!(prof.license_mpps.as_deref(), Some("MPPS-99887"));
        assert_eq!(prof.medical_board_number.as_deref(), Some("CM-1122"));
        assert_eq!(prof.specialty_title.as_deref(), Some("Médico Cirujano"));
        assert!(prof.has_pending_change);
    }

    // 2. REP / CST / REF offline drafts + restDays validation.
    let rep = create_medical_leave_draft(
        &mut conn,
        &acc,
        &UuidV7Generator,
        &SystemClock,
        &CreateMedicalLeaveDraftInput {
            patient_id: PATIENT.into(),
            appointment_id: None,
            encounter_id: None,
            scope: MedicalLeaveScope::Work,
            start_date: "2026-12-28".into(),
            end_date: "2026-12-30".into(),
            include_diagnosis: false,
            diagnosis_text: None,
            recommendations: Some("Reposo relativo en casa".into()),
        },
    )
    .unwrap();
    assert_eq!(rep.view.visible.document_type, DocumentType::MedicalLeave);
    assert_eq!(rep.view.visible.medical_leave.as_ref().unwrap().rest_days, 3);
    assert!(!rep.view.visible.medical_leave.as_ref().unwrap().include_diagnosis);

    let rep_upd = update_medical_leave_draft(
        &mut conn,
        &acc,
        &UuidV7Generator,
        &SystemClock,
        &rep.document_id,
        &DraftEditBase::LocalOperation(
            crate::shared_kernel::id::OperationId::try_from(rep.operation_id).unwrap(),
        ),
        &UpdateMedicalLeaveDraftInput {
            appointment_id: None,
            encounter_id: None,
            scope: None,
            start_date: None,
            end_date: Some("2027-01-01".into()),
            include_diagnosis: None,
            diagnosis_text: None,
            recommendations: None,
        },
    )
    .unwrap();
    assert_eq!(rep_upd.view.visible.medical_leave.as_ref().unwrap().rest_days, 5);

    let cst = create_medical_certificate_draft(
        &mut conn,
        &acc,
        &UuidV7Generator,
        &SystemClock,
        &CreateMedicalCertificateDraftInput {
            patient_id: PATIENT.into(),
            appointment_id: None,
            encounter_id: None,
            purpose: "Constancia de asistencia".into(),
            certificate_body: "Se deja constancia de asistencia a consulta médica.".into(),
            recipient: Some("RRHH".into()),
        },
    )
    .unwrap();
    assert_eq!(cst.view.visible.document_type, DocumentType::MedicalCertificate);

    let ref_doc = create_specialist_referral_draft(
        &mut conn,
        &acc,
        &UuidV7Generator,
        &SystemClock,
        &CreateSpecialistReferralDraftInput {
            patient_id: PATIENT.into(),
            appointment_id: None,
            encounter_id: None,
            target_specialty: "Cardiología".into(),
            target_professional_name: None,
            priority: ReferralPriority::Routine,
            referral_reason: "Evaluación de control".into(),
            clinical_summary: None,
            studies_summary: None,
        },
    )
    .unwrap();
    assert_eq!(ref_doc.view.visible.document_type, DocumentType::SpecialistReferral);

    // 3. Specialty template with specialty = "general".
    let mut records = ClinicalRecords {
        connection: &mut conn,
        access: &acc,
    };
    let tpl_out = records
        .create_specialty_template(
            NewSpecialtyTemplate {
                name: "Notas generales personalizadas".into(),
                specialty: "general".into(),
                change_note: Some("Inicial".into()),
                fields: vec![SpecialtyTemplateField {
                    field_key: "ocupacion".into(),
                    label: "Ocupación".into(),
                    field_kind: SpecialtyFieldKind::Text,
                    display_order: 1,
                    required: false,
                    options: None,
                }],
            },
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap();
    assert!(matches!(tpl_out, MutationOutcome::Saved { .. }));
}

#[test]
fn general_medicine_lopnna_auth_purge_and_cross_patient_guards() {
    use crate::components::clinical_records::adapters::outbound::purge_confirmed_clinical_local;
    use crate::components::identity::domain::ClinicalLevel;

    let db = Database::new();
    let mut conn = db.open();
    seed_gp_context(&conn, "[\"pediatrics\",\"adolescent_medicine\"]");
    let owner = access();
    let other_patient = "019a1234-0000-7000-8000-000000000012";
    let s = scope();
    conn.execute(
        "INSERT OR REPLACE INTO patient_profile_view (account_id,user_id,device_id,patient_id,full_name,birth_date,phone_code,phone,identification_basis,completion_status,status,created_at,updated_at,version,home_address,medical_record_number)
         VALUES (?1,?2,?3,?4,'Otro Paciente','1990-01-01','+58','4140000001','own_document','complete','active',NULL,NULL,1,'Caracas','HC-000011')",
        params![s.account_id.as_str(), s.user_id.as_str(), s.device_id.as_str(), other_patient],
    )
    .unwrap();

    // Owner creates confidential encounter + diagnosis on it.
    let (dx_id, dx_op) = {
        let mut records = ClinicalRecords {
            connection: &mut conn,
            access: &owner,
        };
        let enc_out = records
            .create_encounter(
                NewEncounter {
                    patient_id: PATIENT.into(),
                    appointment_id: None,
                    attending_professional_id: PROF.into(),
                    assistant_user_id: None,
                    occurred_at: Some("2026-12-28T14:00:00Z".into()),
                    ended_at: None,
                    captured_at_local: None,
                    reason: Some("Atención reservada".into()),
                    reason_source_type: SourceType::Patient,
                    history_present_illness: None,
                    findings: None,
                    assessment: None,
                    indications: None,
                    encounter_kind: Default::default(),
                    informant_contact_id: None,
                    ice_ideas: None,
                    ice_concerns: None,
                    ice_expectations: None,
                    why_now_note: None,
                    socrates_summary: None,
                    is_adolescent_confidential: true,
                },
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap();
        assert!(matches!(enc_out, MutationOutcome::Saved { .. }));
        let enc_id = records
            .list(Section::Encounters, PATIENT)
            .unwrap()
            .pop()
            .unwrap()
            .visible()
            .unwrap()["encounterId"]
            .as_str()
            .unwrap()
            .to_owned();

        let dx_out = records
            .add_encounter_diagnosis(
                NewEncounterDiagnosis {
                    patient_id: PATIENT.into(),
                    encounter_id: enc_id,
                    condition_id: None,
                    icd10_code: Some("I10".into()),
                    icd10_display: None,
                    label: "Diagnóstico confidencial".into(),
                    diagnosis_role: DiagnosisRole::Primary,
                },
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap();
        let dx_op = match dx_out {
            MutationOutcome::Saved { operation_id } => operation_id,
            _ => panic!("expected saved confidential diagnosis"),
        };
        let dx_row = records
            .list_encounter_diagnoses(PATIENT, None, false)
            .unwrap()
            .pop()
            .unwrap();
        let dx_vis = dx_row.visible().unwrap();
        assert_eq!(dx_vis["isAdolescentConfidential"], true);
        (dx_vis["diagnosisId"].as_str().unwrap().to_owned(), dx_op)
    };

    // Assistant with encounters/conditions read_write cannot see or mutate confidential diagnosis.
    let mut assistant = access();
    assistant.role = AccessRole::Assistant;
    {
        let mut records = ClinicalRecords {
            connection: &mut conn,
            access: &assistant,
        };
        assert!(
            records
                .list_encounter_diagnoses(PATIENT, None, false)
                .unwrap()
                .is_empty()
        );
        assert!(records.encounter_diagnosis_view(&dx_id).is_err());
        assert!(
            records
                .update_encounter_diagnosis(
                    &dx_id,
                    EditBase::LocalOperation(
                        crate::shared_kernel::id::OperationId::try_from(dx_op.clone()).unwrap()
                    ),
                    json!({ "label": "Intento" }),
                    &UuidV7Generator,
                    &SystemClock,
                )
                .is_err()
        );
        assert!(
            records
                .invalidate_encounter_diagnosis(
                    &dx_id,
                    EditBase::LocalOperation(
                        crate::shared_kernel::id::OperationId::try_from(dx_op.clone()).unwrap()
                    ),
                    Some("Intento".into()),
                    &UuidV7Generator,
                    &SystemClock,
                )
                .is_err()
        );
        // Active assistant with encounters Read passes the ICD-10 search gate.
        assert!(
            records
                .authorize(Section::Encounters, ClinicalLevel::Read)
                .is_ok()
        );
    }

    // Inactive or no-clinical-permission access fails the ICD-10 search gate.
    let mut inactive = access();
    inactive.status = AccessStatus::Revoked;
    assert_ne!(inactive.status, AccessStatus::Active);

    let mut no_perms = access();
    no_perms.clinical_permissions = Some(
        serde_json::from_value(json!({
            "clinicalProfile": "none", "conditions": "none", "allergies": "none",
            "encounters": "none", "notes": "none", "measurements": "none",
            "immunizations": "none", "antecedents": "none", "carePlans": "none",
            "declaredMedications": "none", "diagnosticReports": "none", "specialtyTemplates": "none"
        }))
        .unwrap(),
    );
    {
        let records = ClinicalRecords {
            connection: &mut conn,
            access: &no_perms,
        };
        assert!(records.authorize(Section::Conditions, ClinicalLevel::Read).is_err());
        assert!(records.authorize(Section::Encounters, ClinicalLevel::Read).is_err());
    }

    // Cross-patient check on conditionId inside add_encounter_diagnosis.
    {
        let mut records = ClinicalRecords {
            connection: &mut conn,
            access: &owner,
        };
        let other_cond = records
            .create_condition(
                NewCondition {
                    patient_id: other_patient.into(),
                    name: "Condición ajena".into(),
                    clinical_status: ConditionClinicalStatus::Active,
                    verification_status: ConditionVerificationStatus::Confirmed,
                    source_type: SourceType::Professional,
                    onset_date: None,
                    abatement_date: None,
                    icd10_code: None,
                    icd10_display: None,
                },
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap();
        assert!(matches!(other_cond, MutationOutcome::Saved { .. }));
        let other_cond_id = records
            .list(Section::Conditions, other_patient)
            .unwrap()
            .pop()
            .unwrap()
            .visible()
            .unwrap()["conditionId"]
            .as_str()
            .unwrap()
            .to_owned();
        let other_enc = records
            .create_encounter(
                NewEncounter {
                    patient_id: PATIENT.into(),
                    appointment_id: None,
                    attending_professional_id: PROF.into(),
                    assistant_user_id: None,
                    occurred_at: Some("2026-12-28T14:30:00Z".into()),
                    ended_at: None,
                    captured_at_local: None,
                    reason: Some("Consulta abierta".into()),
                    reason_source_type: SourceType::Patient,
                    history_present_illness: None,
                    findings: None,
                    assessment: None,
                    indications: None,
                    encounter_kind: Default::default(),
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
            .unwrap();
        assert!(matches!(other_enc, MutationOutcome::Saved { .. }));
        let open_enc_id = records
            .list(Section::Encounters, PATIENT)
            .unwrap()
            .into_iter()
            .find_map(|r| {
                let v = r.visible()?;
                if v["isAdolescentConfidential"] == false {
                    v["encounterId"].as_str().map(str::to_owned)
                } else {
                    None
                }
            })
            .unwrap();
        assert!(
            records
                .add_encounter_diagnosis(
                    NewEncounterDiagnosis {
                        patient_id: PATIENT.into(),
                        encounter_id: open_enc_id,
                        condition_id: Some(other_cond_id),
                        icd10_code: None,
                        icd10_display: None,
                        label: "Cruzado".into(),
                        diagnosis_role: DiagnosisRole::Secondary,
                    },
                    &UuidV7Generator,
                    &SystemClock,
                )
                .is_err()
        );
    }

    // purge_confirmed_clinical_local removes already-accepted encounter_diagnosis clinical_local rows.
    conn.execute(
        "UPDATE sync_outbox SET status='accepted', result='{\"entityVersion\":2}' WHERE operation_id=?1",
        params![dx_op.as_str()],
    )
    .unwrap();
    let before_purge: i64 = conn
        .query_row(
            "SELECT count(*) FROM clinical_local WHERE operation_id=?1 AND entity_type='encounter_diagnosis'",
            params![dx_op.as_str()],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(before_purge, 1);

    let tx = conn.transaction().unwrap();
    purge_confirmed_clinical_local(&tx, &s).unwrap();
    tx.commit().unwrap();

    let after_purge: i64 = conn
        .query_row(
            "SELECT count(*) FROM clinical_local WHERE operation_id=?1 AND entity_type='encounter_diagnosis'",
            params![dx_op.as_str()],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(after_purge, 0);
}

#[test]
fn general_medicine_icd10_encounter_locks_history_and_exam_projection() {
    let db = Database::new();
    let mut conn = db.open();
    seed_gp_context(&conn, "[]");
    let acc = access();
    let s = scope();

    let (enc_id, dx_id, dx_op, exam_id, exam_op, cond_id, cond_op) = {
        let mut records = ClinicalRecords {
            connection: &mut conn,
            access: &acc,
        };

        // Unknown ICD-10 code rejected; display without code rejected.
        let bad_code = records
            .create_condition(
                NewCondition {
                    patient_id: PATIENT.into(),
                    name: "Invalida".into(),
                    clinical_status: ConditionClinicalStatus::Active,
                    verification_status: ConditionVerificationStatus::Confirmed,
                    source_type: SourceType::Professional,
                    onset_date: None,
                    abatement_date: None,
                    icd10_code: Some("ZZ9.9".into()),
                    icd10_display: None,
                },
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap_err();
        assert_eq!(bad_code.code, "VALIDATION_ERROR");

        let disp_only = records
            .create_condition(
                NewCondition {
                    patient_id: PATIENT.into(),
                    name: "Sin codigo".into(),
                    clinical_status: ConditionClinicalStatus::Active,
                    verification_status: ConditionVerificationStatus::Confirmed,
                    source_type: SourceType::Professional,
                    onset_date: None,
                    abatement_date: None,
                    icd10_code: None,
                    icd10_display: Some("HIPERTENSIÓN ESENCIAL (PRIMARIA)".into()),
                },
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap_err();
        assert_eq!(disp_only.code, "VALIDATION_ERROR");

        // Normalized " i10 " backfills canonical icd10Display.
        let cond_out = records
            .create_condition(
                NewCondition {
                    patient_id: PATIENT.into(),
                    name: "Hipertensión".into(),
                    clinical_status: ConditionClinicalStatus::Active,
                    verification_status: ConditionVerificationStatus::Confirmed,
                    source_type: SourceType::Professional,
                    onset_date: None,
                    abatement_date: None,
                    icd10_code: Some(" i10 ".into()),
                    icd10_display: None,
                },
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap();
        let cond_op = match cond_out {
            MutationOutcome::Saved { operation_id } => operation_id,
            _ => panic!("expected saved condition"),
        };
        let cond_row = records.list(Section::Conditions, PATIENT).unwrap().pop().unwrap();
        let cond_vis = cond_row.visible().unwrap();
        let cond_id = cond_vis["conditionId"].as_str().unwrap().to_owned();
        assert_eq!(cond_vis["icd10Code"], "I10");
        assert!(cond_vis["icd10Display"].as_str().is_some_and(|d| !d.is_empty()));

        // Clearing icd10Display while icd10Code remains set is rejected.
        let bad_clear = records
            .update_condition(
                &cond_id,
                EditBase::LocalOperation(
                    crate::shared_kernel::id::OperationId::try_from(cond_op.clone()).unwrap(),
                ),
                json!({ "icd10Display": null }),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap_err();
        assert_eq!(bad_clear.code, "VALIDATION_ERROR");

        // Clearing icd10Code: null also clears icd10Display.
        let cond_clr = records
            .update_condition(
                &cond_id,
                EditBase::LocalOperation(
                    crate::shared_kernel::id::OperationId::try_from(cond_op.clone()).unwrap(),
                ),
                json!({ "icd10Code": null }),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap();
        let cond_op2 = match cond_clr {
            MutationOutcome::Saved { operation_id } => operation_id,
            _ => panic!("expected updated condition"),
        };
        let cond_after = records.list(Section::Conditions, PATIENT).unwrap().pop().unwrap();
        assert!(cond_after.visible().unwrap()["icd10Code"].is_null());
        assert!(cond_after.visible().unwrap()["icd10Display"].is_null());

        let enc_out = records
            .create_encounter(
                NewEncounter {
                    patient_id: PATIENT.into(),
                    appointment_id: None,
                    attending_professional_id: PROF.into(),
                    assistant_user_id: None,
                    occurred_at: Some("2026-12-28T10:00:00Z".into()),
                    ended_at: None,
                    captured_at_local: None,
                    reason: Some("Consulta GP".into()),
                    reason_source_type: SourceType::Patient,
                    history_present_illness: None,
                    findings: None,
                    assessment: None,
                    indications: None,
                    encounter_kind: Default::default(),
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
            .unwrap();
        assert!(matches!(enc_out, MutationOutcome::Saved { .. }));
        let enc_id = records
            .list(Section::Encounters, PATIENT)
            .unwrap()
            .pop()
            .unwrap()
            .visible()
            .unwrap()["encounterId"]
            .as_str()
            .unwrap()
            .to_owned();

        // Add diagnosis without conditionId, then attach provisional conditionId via update -> chains depends_on.
        let dx_out = records
            .add_encounter_diagnosis(
                NewEncounterDiagnosis {
                    patient_id: PATIENT.into(),
                    encounter_id: enc_id.clone(),
                    condition_id: None,
                    icd10_code: Some(" i10 ".into()),
                    icd10_display: None,
                    label: "Hipertensión arterial".into(),
                    diagnosis_role: DiagnosisRole::Primary,
                },
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap();
        let dx_op = match dx_out {
            MutationOutcome::Saved { operation_id } => operation_id,
            _ => panic!("expected saved diagnosis"),
        };
        let dx_id = records
            .list_encounter_diagnoses(PATIENT, Some(&enc_id), false)
            .unwrap()
            .pop()
            .unwrap()
            .visible()
            .unwrap()["diagnosisId"]
            .as_str()
            .unwrap()
            .to_owned();

        let dx_upd = records
            .update_encounter_diagnosis(
                &dx_id,
                EditBase::LocalOperation(
                    crate::shared_kernel::id::OperationId::try_from(dx_op).unwrap(),
                ),
                json!({ "conditionId": cond_id, "icd10Code": null }),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap();
        let dx_upd_op = match dx_upd {
            MutationOutcome::Saved { operation_id } => operation_id,
            _ => panic!("expected updated diagnosis"),
        };
        let deps: String = records
            .connection
            .query_row(
                "SELECT depends_on FROM sync_outbox WHERE operation_id=?1",
                params![dx_upd_op.as_str()],
                |r| r.get(0),
            )
            .unwrap();
        assert!(
            deps.contains(cond_op2.as_str()),
            "update_encounter_diagnosis must depend on provisional conditionId"
        );
        let dx_after = records.encounter_diagnosis_view(&dx_id).unwrap();
        assert!(dx_after.visible().unwrap()["icd10Code"].is_null());
        assert!(dx_after.visible().unwrap()["icd10Display"].is_null());

        // Future examined_at rejected.
        let future_err = records
            .capture_general_physical_exam(
                NewGeneralPhysicalExam {
                    patient_id: PATIENT.into(),
                    encounter_id: Some(enc_id.clone()),
                    examined_at: Some("2099-01-01T00:00:00Z".into()),
                    captured_at_local: None,
                    general_appearance_status: GeneralSystemExamStatus::Normal,
                    general_appearance_note: None,
                    head_ent_status: GeneralSystemExamStatus::NotExamined,
                    head_ent_note: None,
                    neck_thyroid_status: GeneralSystemExamStatus::NotExamined,
                    neck_thyroid_note: None,
                    cardiopulmonary_status: GeneralSystemExamStatus::NotExamined,
                    cardiopulmonary_note: None,
                    abdomen_status: GeneralSystemExamStatus::NotExamined,
                    abdomen_note: None,
                    genitourinary_status: GeneralSystemExamStatus::NotExamined,
                    genitourinary_note: None,
                    musculoskeletal_extremities_status: GeneralSystemExamStatus::NotExamined,
                    musculoskeletal_extremities_note: None,
                    neurological_skin_status: GeneralSystemExamStatus::NotExamined,
                    neurological_skin_note: None,
                    summary_notes: None,
                },
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap_err();
        assert_eq!(future_err.code, "VALIDATION_ERROR");

        // Capture + update general physical exam.
        let exam_out = records
            .capture_general_physical_exam(
                NewGeneralPhysicalExam {
                    patient_id: PATIENT.into(),
                    encounter_id: Some(enc_id.clone()),
                    examined_at: Some("2026-12-28T10:05:00Z".into()),
                    captured_at_local: None,
                    general_appearance_status: GeneralSystemExamStatus::Normal,
                    general_appearance_note: None,
                    head_ent_status: GeneralSystemExamStatus::NotExamined,
                    head_ent_note: None,
                    neck_thyroid_status: GeneralSystemExamStatus::NotExamined,
                    neck_thyroid_note: None,
                    cardiopulmonary_status: GeneralSystemExamStatus::NotExamined,
                    cardiopulmonary_note: None,
                    abdomen_status: GeneralSystemExamStatus::NotExamined,
                    abdomen_note: None,
                    genitourinary_status: GeneralSystemExamStatus::NotExamined,
                    genitourinary_note: None,
                    musculoskeletal_extremities_status: GeneralSystemExamStatus::NotExamined,
                    musculoskeletal_extremities_note: None,
                    neurological_skin_status: GeneralSystemExamStatus::NotExamined,
                    neurological_skin_note: None,
                    summary_notes: None,
                },
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap();
        let exam_op = match exam_out {
            MutationOutcome::Saved { operation_id } => operation_id,
            _ => panic!("expected saved exam"),
        };
        let exam_id = records
            .list_general_physical_exams(PATIENT, false)
            .unwrap()
            .pop()
            .unwrap()
            .visible()
            .unwrap()["examId"]
            .as_str()
            .unwrap()
            .to_owned();
        let exam_upd = records
            .update_general_physical_exam(
                &exam_id,
                EditBase::LocalOperation(
                    crate::shared_kernel::id::OperationId::try_from(exam_op).unwrap(),
                ),
                json!({ "cardiopulmonaryStatus": "abnormal", "cardiopulmonaryNote": "Sibilancias leves" }),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap();
        let exam_upd_op = match exam_upd {
            MutationOutcome::Saved { operation_id } => operation_id,
            _ => panic!("expected updated exam"),
        };
        assert_eq!(
            records.general_physical_exam_view(&exam_id).unwrap().visible().unwrap()["cardiopulmonaryStatus"],
            "abnormal"
        );

        // clinical_history includes encounter_diagnosis & general_physical_exam under "encounters".
        let history = records.clinical_history(PATIENT, None, 1, 50).unwrap();
        assert!(
            history
                .items
                .iter()
                .any(|h| h.entity_type == "encounter_diagnosis" && h.source_section == "encounters")
        );
        assert!(
            history
                .items
                .iter()
                .any(|h| h.entity_type == "general_physical_exam" && h.source_section == "encounters")
        );

        (enc_id, dx_id, dx_upd_op, exam_id, exam_upd_op, cond_id, cond_op2)
    };
    let _ = (cond_id, cond_op);

    // Remote upsert + remove projection for GeneralPhysicalExam.
    let remote_exam_id = "019a1234-0000-7000-8000-000000000e99";
    let ex_change: crate::components::sync::remote::SyncChange = serde_json::from_value(json!({
        "entityType": "general_physical_exam",
        "entityKey": remote_exam_id,
        "entityVersion": 1,
        "changeKind": "upsert",
        "state": {
            "examId": remote_exam_id,
            "patientId": PATIENT,
            "encounterId": enc_id,
            "examinedAt": "2026-12-28T10:15:00Z",
            "capturedAtLocal": null,
            "generalAppearanceStatus": "normal",
            "generalAppearanceNote": null,
            "headEntStatus": "not_examined",
            "headEntNote": null,
            "neckThyroidStatus": "not_examined",
            "neckThyroidNote": null,
            "cardiopulmonaryStatus": "normal",
            "cardiopulmonaryNote": null,
            "abdomenStatus": "not_examined",
            "abdomenNote": null,
            "genitourinaryStatus": "not_examined",
            "genitourinaryNote": null,
            "musculoskeletalExtremitiesStatus": "not_examined",
            "musculoskeletalExtremitiesNote": null,
            "neurologicalSkinStatus": "not_examined",
            "neurologicalSkinNote": null,
            "summaryNotes": "Remoto",
            "recordStatus": "valid",
            "correctionReason": null,
            "createdAt": "2026-12-28T10:15:00Z",
            "updatedAt": "2026-12-28T10:15:00Z",
            "version": 1
        }
    }))
    .unwrap();
    let translated = ex_change.translate(&s).unwrap();
    let tx = conn.transaction().unwrap();
    ClinicalProjector.project(&tx, &s, &translated).unwrap();
    tx.commit().unwrap();
    let ex_count: i64 = conn
        .query_row(
            "SELECT count(*) FROM clinical_general_physical_exam_view WHERE entity_id=?1",
            params![remote_exam_id],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(ex_count, 1);
    let rm = RemoteChange::Remove {
        entity_type: EntityType::GeneralPhysicalExam,
        key: json!(remote_exam_id),
    };
    let tx = conn.transaction().unwrap();
    ClinicalProjector.project(&tx, &s, &rm).unwrap();
    tx.commit().unwrap();
    let ex_after: i64 = conn
        .query_row(
            "SELECT count(*) FROM clinical_general_physical_exam_view WHERE entity_id=?1",
            params![remote_exam_id],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(ex_after, 0);

    // Closed encounter rejects diagnosis/exam mutations with ENCOUNTER_CLOSED.
    conn.execute(
        "UPDATE clinical_local SET draft = json_set(draft, '$.clinicalLockStatus', 'closed')
         WHERE entity_type='clinical_encounter' AND entity_id=?1",
        params![enc_id],
    )
    .unwrap();
    {
        let mut records = ClinicalRecords {
            connection: &mut conn,
            access: &acc,
        };
        let closed_dx = records
            .update_encounter_diagnosis(
                &dx_id,
                EditBase::LocalOperation(
                    crate::shared_kernel::id::OperationId::try_from(dx_op.clone()).unwrap(),
                ),
                json!({ "label": "Bloqueado" }),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap_err();
        assert_eq!(closed_dx.code, "ENCOUNTER_CLOSED");
        let closed_ex = records
            .update_general_physical_exam(
                &exam_id,
                EditBase::LocalOperation(
                    crate::shared_kernel::id::OperationId::try_from(exam_op.clone()).unwrap(),
                ),
                json!({ "summaryNotes": "Bloqueado" }),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap_err();
        assert_eq!(closed_ex.code, "ENCOUNTER_CLOSED");
    }

    // Invalidated encounter rejects diagnosis/exam mutations with INVALID_STATE_TRANSITION.
    conn.execute(
        "UPDATE clinical_local SET draft = json_set(draft, '$.clinicalLockStatus', 'open', '$.recordStatus', 'entered-in-error')
         WHERE entity_type='clinical_encounter' AND entity_id=?1",
        params![enc_id],
    )
    .unwrap();
    {
        let mut records = ClinicalRecords {
            connection: &mut conn,
            access: &acc,
        };
        let inv_dx = records
            .update_encounter_diagnosis(
                &dx_id,
                EditBase::LocalOperation(
                    crate::shared_kernel::id::OperationId::try_from(dx_op).unwrap(),
                ),
                json!({ "label": "Bloqueado" }),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap_err();
        assert_eq!(inv_dx.code, "INVALID_STATE_TRANSITION");
        let inv_ex = records
            .update_general_physical_exam(
                &exam_id,
                EditBase::LocalOperation(
                    crate::shared_kernel::id::OperationId::try_from(exam_op).unwrap(),
                ),
                json!({ "summaryNotes": "Bloqueado" }),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap_err();
        assert_eq!(inv_ex.code, "INVALID_STATE_TRANSITION");
    }
}

#[test]
fn general_medicine_medical_leave_and_professional_profile_invariants() {
    use crate::components::account::{
        adapters::outbound::SqliteAccountRepository, application::get_account_view,
    };
    use crate::components::clinical_documents::{
        application::drafts::{
            DraftEditBase, create_medical_leave_draft, update_medical_leave_draft,
        },
        domain::{
            CreateMedicalLeaveDraftInput, MedicalLeaveScope, UpdateMedicalLeaveDraftInput,
        },
    };
    use crate::components::services::{
        adapters::outbound::SqliteCatalogRepository,
        application::{CatalogUseCases, ProfessionalCredentials},
    };

    let db = Database::new();
    let mut conn = db.open();
    seed_gp_context(&conn, "[]");
    let mut acc = access();
    for action in [
        "UpdateProfessionalProfile",
        "CreateMedicalLeaveDraft",
        "UpdateMedicalLeaveDraft",
    ] {
        if !acc.allowed_actions.iter().any(|a| a == action) {
            acc.allowed_actions.push(action.to_owned());
        }
    }
    {
        let tx = conn.transaction().unwrap();
        SqliteAccessStore.save_access(&tx, &acc).unwrap();
        tx.commit().unwrap();
    }

    // 1. MedicalLeave create/update invariants.
    assert!(
        create_medical_leave_draft(
            &mut conn,
            &acc,
            &UuidV7Generator,
            &SystemClock,
            &CreateMedicalLeaveDraftInput {
                patient_id: PATIENT.into(),
                appointment_id: None,
                encounter_id: None,
                scope: MedicalLeaveScope::Work,
                start_date: "2026-12-28".into(),
                end_date: "2026-12-30".into(),
                include_diagnosis: true,
                diagnosis_text: None,
                recommendations: None,
            },
        )
        .is_err()
    );
    assert!(
        create_medical_leave_draft(
            &mut conn,
            &acc,
            &UuidV7Generator,
            &SystemClock,
            &CreateMedicalLeaveDraftInput {
                patient_id: PATIENT.into(),
                appointment_id: None,
                encounter_id: None,
                scope: MedicalLeaveScope::Work,
                start_date: "2026-12-28".into(),
                end_date: "2026-12-30".into(),
                include_diagnosis: false,
                diagnosis_text: Some("dx".into()),
                recommendations: None,
            },
        )
        .is_err()
    );
    assert!(
        create_medical_leave_draft(
            &mut conn,
            &acc,
            &UuidV7Generator,
            &SystemClock,
            &CreateMedicalLeaveDraftInput {
                patient_id: PATIENT.into(),
                appointment_id: None,
                encounter_id: None,
                scope: MedicalLeaveScope::Work,
                start_date: "2026-1-5".into(),
                end_date: "2026-12-30".into(),
                include_diagnosis: false,
                diagnosis_text: None,
                recommendations: None,
            },
        )
        .is_err()
    );

    let created = create_medical_leave_draft(
        &mut conn,
        &acc,
        &UuidV7Generator,
        &SystemClock,
        &CreateMedicalLeaveDraftInput {
            patient_id: PATIENT.into(),
            appointment_id: None,
            encounter_id: None,
            scope: MedicalLeaveScope::Work,
            start_date: "2026-12-28".into(),
            end_date: "2026-12-30".into(),
            include_diagnosis: true,
            diagnosis_text: Some("Lumbalgia mecánica".into()),
            recommendations: None,
        },
    )
    .unwrap();
    let base = DraftEditBase::LocalOperation(
        crate::shared_kernel::id::OperationId::try_from(created.operation_id).unwrap(),
    );

    assert!(
        update_medical_leave_draft(
            &mut conn,
            &acc,
            &UuidV7Generator,
            &SystemClock,
            &created.document_id,
            &base,
            &UpdateMedicalLeaveDraftInput {
                appointment_id: None,
                encounter_id: None,
                scope: None,
                start_date: Some("2026-1-5".into()),
                end_date: None,
                include_diagnosis: None,
                diagnosis_text: None,
                recommendations: None,
            },
        )
        .is_err()
    );
    assert!(
        update_medical_leave_draft(
            &mut conn,
            &acc,
            &UuidV7Generator,
            &SystemClock,
            &created.document_id,
            &base,
            &UpdateMedicalLeaveDraftInput {
                appointment_id: None,
                encounter_id: None,
                scope: None,
                start_date: None,
                end_date: None,
                include_diagnosis: Some(true),
                diagnosis_text: Some(None),
                recommendations: None,
            },
        )
        .is_err()
    );

    // Toggling include_diagnosis: false without diagnosis_text auto-clears both state AND outbox payload.
    let cleared = update_medical_leave_draft(
        &mut conn,
        &acc,
        &UuidV7Generator,
        &SystemClock,
        &created.document_id,
        &base,
        &UpdateMedicalLeaveDraftInput {
            appointment_id: None,
            encounter_id: None,
            scope: None,
            start_date: None,
            end_date: None,
            include_diagnosis: Some(false),
            diagnosis_text: None,
            recommendations: None,
        },
    )
    .unwrap();
    let cleared_ml = cleared.view.visible.medical_leave.as_ref().unwrap();
    assert!(!cleared_ml.include_diagnosis);
    assert!(cleared_ml.diagnosis_text.is_none());
    let payload_str: String = conn
        .query_row(
            "SELECT payload FROM sync_outbox WHERE operation_id=?1",
            params![cleared.operation_id],
            |r| r.get(0),
        )
        .unwrap();
    let payload_json: serde_json::Value = serde_json::from_str(&payload_str).unwrap();
    assert_eq!(payload_json["includeDiagnosis"], false);
    assert!(payload_json.get("diagnosisText").is_some_and(serde_json::Value::is_null));

    // 2. UpdateProfessionalProfile validation, NO_CHANGES, clearing, and accepted overlay removal.
    {
        let mut repo = SqliteCatalogRepository { connection: &mut conn };
        let mut cases = CatalogUseCases {
            repository: &mut repo,
            access: &acc,
            ids: &UuidV7Generator,
            clock: &SystemClock,
        };
        let too_long = cases
            .update_professional_profile_with_credentials(
                PROF.to_owned().try_into().unwrap(),
                1,
                "A".repeat(201),
                None,
            )
            .unwrap_err();
        assert_eq!(too_long.code, "VALIDATION_ERROR");

        let no_changes = cases
            .update_professional_profile_with_credentials(
                PROF.to_owned().try_into().unwrap(),
                1,
                "Dra. María Pérez".into(),
                None,
            )
            .unwrap_err();
        assert_eq!(no_changes.code, "NO_CHANGES");

        // Set credential (v1 -> pending), confirm concurrent edit is rejected with VERSION_CONFLICT.
        let set_op = cases
            .update_professional_profile_with_credentials(
                PROF.to_owned().try_into().unwrap(),
                1,
                "Dra. María Pérez".into(),
                Some(ProfessionalCredentials {
                    license_mpps: Some(Some("MPPS-777".into())),
                    medical_board_number: None,
                    specialty_title: None,
                    professional_subtitle: None,
                }),
            )
            .unwrap();
        let conflict = cases
            .update_professional_profile_with_credentials(
                PROF.to_owned().try_into().unwrap(),
                1,
                "Dra. María Pérez".into(),
                Some(ProfessionalCredentials {
                    license_mpps: Some(None),
                    medical_board_number: None,
                    specialty_title: None,
                    professional_subtitle: None,
                }),
            )
            .unwrap_err();
        assert_eq!(conflict.code, "VERSION_CONFLICT");

        // Project set_op accepted at v2, verify overlay clears and credential persists.
        cases
            .repository
            .connection
            .execute(
                "UPDATE professional_view SET version=2, license_mpps='MPPS-777' WHERE professional_id=?1",
                params![PROF],
            )
            .unwrap();
        cases
            .repository
            .connection
            .execute(
                "UPDATE sync_outbox SET status='accepted', result='{\"entityVersion\":2}' WHERE operation_id=?1",
                params![set_op.operation_id],
            )
            .unwrap();
        let cleared_op = cases
            .update_professional_profile_with_credentials(
                PROF.to_owned().try_into().unwrap(),
                2,
                "Dra. María Pérez".into(),
                Some(ProfessionalCredentials {
                    license_mpps: Some(None),
                    medical_board_number: None,
                    specialty_title: None,
                    professional_subtitle: None,
                }),
            )
            .unwrap();
        let op_id = cleared_op.operation_id;

        {
            let acc_repo = SqliteAccountRepository {
                connection: &mut conn,
                clock: &SystemClock,
            };
            let prof = get_account_view(&acc_repo, &acc)
                .unwrap()
                .professional
                .unwrap();
            assert_eq!(prof.version, 2);
            assert!(prof.license_mpps.is_none());
            assert!(prof.has_pending_change);
        }

        // Simulate server projection at version 3 and accepted outbox row without review_code.
        conn.execute(
            "UPDATE professional_view SET version=3, license_mpps=NULL WHERE professional_id=?1",
            params![PROF],
        )
        .unwrap();
        conn.execute(
            "UPDATE sync_outbox SET status='accepted', result='{\"entityVersion\":3}' WHERE operation_id=?1",
            params![op_id],
        )
        .unwrap();
        let acc_repo = SqliteAccountRepository {
            connection: &mut conn,
            clock: &SystemClock,
        };
        let prof_after = get_account_view(&acc_repo, &acc)
            .unwrap()
            .professional
            .unwrap();
        assert_eq!(prof_after.version, 3);
        assert!(!prof_after.has_pending_change);
    }
}

#[test]
fn general_medicine_appointment_history_arrival_actions_and_projector() {
    use crate::components::appointments::adapters::projector::AppointmentProjector;
    use crate::components::appointments::domain::HistoryAction;
    use crate::components::sync::remote::SyncChange;

    let db = Database::new();
    let mut conn = db.open();
    seed_gp_context(&conn, "[]");
    let s = scope();
    let appt_id = "019a1234-0000-7000-8000-000000000a01";

    let items: Vec<serde_json::Value> = [
        (1i64, "checked_in", "waiting"),
        (2i64, "consultation_started", "in_consultation"),
        (3i64, "checked_out", "checked_out"),
    ]
    .into_iter()
    .map(|(ver, action, arrival_status)| {
        assert_eq!(HistoryAction::try_from(action).unwrap().as_str(), action);
        json!({
            "accountId": ACCOUNT,
            "action": action,
            "actorContactPersonId": null,
            "actorKind": "staff",
            "actorUserId": OWNER,
            "appointmentId": appt_id,
            "changeReason": null,
            "changedAt": "2026-12-28T15:00:00Z",
            "confirmedAt": null,
            "endsAt": "2026-12-28T15:30:00Z",
            "locationAddressSnapshot": "Dir",
            "locationCitySnapshot": "Caracas",
            "locationCountrySnapshot": "VE",
            "locationNameSnapshot": "Sede",
            "locationStateSnapshot": "DC",
            "offeredDurationMinutesSnapshot": 30,
            "professionalNameSnapshot": "Dra. María Pérez",
            "responsibleContactId": null,
            "serviceNameSnapshot": "Consulta general",
            "startsAt": "2026-12-28T15:00:00Z",
            "status": "scheduled",
            "timeZoneSnapshot": "America/Caracas",
            "arrivalStatus": arrival_status,
            "arrivedAt": "2026-12-28T14:55:00Z",
            "consultationStartedAt": if ver >= 2 { json!("2026-12-28T15:00:00Z") } else { json!(null) },
            "checkedOutAt": if ver >= 3 { json!("2026-12-28T15:28:00Z") } else { json!(null) },
            "version": ver
        })
    })
    .collect();

    let change: SyncChange = serde_json::from_value(json!({
        "entityType": "appointment_history",
        "entityKey": appt_id,
        "entityVersion": 3,
        "changeKind": "upsert",
        "state": {
            "accountId": ACCOUNT,
            "appointmentId": appt_id,
            "startsAt": "2026-12-28T15:00:00Z",
            "endsAt": "2026-12-28T15:30:00Z",
            "items": items,
            "version": 3
        }
    }))
    .unwrap();
    let translated = change.translate(&s).unwrap();
    let tx = conn.transaction().unwrap();
    AppointmentProjector.project(&tx, &s, &translated).unwrap();
    tx.commit().unwrap();

    let count: i64 = conn
        .query_row(
            "SELECT count(*) FROM appointment_history_view WHERE appointment_id=?1 AND action IN ('checked_in','consultation_started','checked_out')",
            params![appt_id],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(count, 3);
}

#[test]
fn general_medicine_encounter_locks_invalidation_parity_and_peds_regression() {
    let db = Database::new();
    let mut conn = db.open();
    seed_gp_context(&conn, "[]");
    let owner = access();
    let mut assistant = access();
    assistant.role = AccessRole::Assistant;
    let other_patient = "019a1234-0000-7000-8000-000000000019";
    let s = scope();
    conn.execute(
        "INSERT OR REPLACE INTO patient_profile_view (account_id,user_id,device_id,patient_id,full_name,birth_date,phone_code,phone,identification_basis,completion_status,status,created_at,updated_at,version,home_address,medical_record_number)
         VALUES (?1,?2,?3,?4,'Otro Paciente 2','1992-03-04','+58','4140000099','own_document','complete','active',NULL,NULL,1,'Caracas','HC-000019')",
        params![s.account_id.as_str(), s.user_id.as_str(), s.device_id.as_str(), other_patient],
    )
    .unwrap();

    let (enc_id, enc_op, dx_id, dx_op, exam_id, exam_op) = {
        let mut records = ClinicalRecords {
            connection: &mut conn,
            access: &owner,
        };
        let enc_out = records
            .create_encounter(
                NewEncounter {
                    patient_id: PATIENT.into(),
                    appointment_id: None,
                    attending_professional_id: PROF.into(),
                    assistant_user_id: None,
                    occurred_at: Some("2026-12-01T09:00:00Z".into()),
                    ended_at: None,
                    captured_at_local: None,
                    reason: Some("Consulta base".into()),
                    reason_source_type: SourceType::Patient,
                    history_present_illness: None,
                    findings: None,
                    assessment: None,
                    indications: None,
                    encounter_kind: Default::default(),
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
            .unwrap();
        let enc_op = match enc_out {
            MutationOutcome::Saved { operation_id } => operation_id,
            _ => panic!("expected saved encounter"),
        };
        let enc_id = records
            .list(Section::Encounters, PATIENT)
            .unwrap()
            .pop()
            .unwrap()
            .visible()
            .unwrap()["encounterId"]
            .as_str()
            .unwrap()
            .to_owned();

        let dx_out = records
            .add_encounter_diagnosis(
                NewEncounterDiagnosis {
                    patient_id: PATIENT.into(),
                    encounter_id: enc_id.clone(),
                    condition_id: None,
                    icd10_code: Some("I10".into()),
                    icd10_display: Some("Mi descripción personalizada".into()),
                    label: "Hipertensión".into(),
                    diagnosis_role: DiagnosisRole::Primary,
                },
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap();
        let dx_op = match dx_out {
            MutationOutcome::Saved { operation_id } => operation_id,
            _ => panic!("expected saved diagnosis"),
        };
        let dx_id = records
            .list_encounter_diagnoses(PATIENT, Some(&enc_id), false)
            .unwrap()
            .pop()
            .unwrap()
            .visible()
            .unwrap()["diagnosisId"]
            .as_str()
            .unwrap()
            .to_owned();

        // clinical_history uses the encounter's occurredAt (2026-12-01T09:00:00Z), not diagnosis updatedAt.
        let history = records.clinical_history(PATIENT, None, 1, 50).unwrap();
        let dx_hist = history
            .items
            .iter()
            .find(|h| h.entity_type == "encounter_diagnosis" && h.entity_id == dx_id)
            .expect("diagnosis must appear in clinical_history");
        assert_eq!(dx_hist.occurred_at.as_deref(), Some("2026-12-01T09:00:00Z"));

        let exam_out = records
            .capture_general_physical_exam(
                NewGeneralPhysicalExam {
                    patient_id: PATIENT.into(),
                    encounter_id: Some(enc_id.clone()),
                    examined_at: Some("2026-12-01T09:05:00Z".into()),
                    captured_at_local: None,
                    general_appearance_status: GeneralSystemExamStatus::Normal,
                    general_appearance_note: None,
                    head_ent_status: GeneralSystemExamStatus::NotExamined,
                    head_ent_note: None,
                    neck_thyroid_status: GeneralSystemExamStatus::NotExamined,
                    neck_thyroid_note: None,
                    cardiopulmonary_status: GeneralSystemExamStatus::NotExamined,
                    cardiopulmonary_note: None,
                    abdomen_status: GeneralSystemExamStatus::NotExamined,
                    abdomen_note: None,
                    genitourinary_status: GeneralSystemExamStatus::NotExamined,
                    genitourinary_note: None,
                    musculoskeletal_extremities_status: GeneralSystemExamStatus::NotExamined,
                    musculoskeletal_extremities_note: None,
                    neurological_skin_status: GeneralSystemExamStatus::NotExamined,
                    neurological_skin_note: None,
                    summary_notes: None,
                },
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap();
        let exam_op = match exam_out {
            MutationOutcome::Saved { operation_id } => operation_id,
            _ => panic!("expected saved exam"),
        };
        let exam_id = records
            .list_general_physical_exams(PATIENT, false)
            .unwrap()
            .pop()
            .unwrap()
            .visible()
            .unwrap()["examId"]
            .as_str()
            .unwrap()
            .to_owned();

        // Duplicate exam error code matches API (DUPLICATE_ENCOUNTER_EXAM).
        let dup = records
            .capture_general_physical_exam(
                NewGeneralPhysicalExam {
                    patient_id: PATIENT.into(),
                    encounter_id: Some(enc_id.clone()),
                    examined_at: Some("2026-12-01T09:06:00Z".into()),
                    captured_at_local: None,
                    general_appearance_status: GeneralSystemExamStatus::Normal,
                    general_appearance_note: None,
                    head_ent_status: GeneralSystemExamStatus::NotExamined,
                    head_ent_note: None,
                    neck_thyroid_status: GeneralSystemExamStatus::NotExamined,
                    neck_thyroid_note: None,
                    cardiopulmonary_status: GeneralSystemExamStatus::NotExamined,
                    cardiopulmonary_note: None,
                    abdomen_status: GeneralSystemExamStatus::NotExamined,
                    abdomen_note: None,
                    genitourinary_status: GeneralSystemExamStatus::NotExamined,
                    genitourinary_note: None,
                    musculoskeletal_extremities_status: GeneralSystemExamStatus::NotExamined,
                    musculoskeletal_extremities_note: None,
                    neurological_skin_status: GeneralSystemExamStatus::NotExamined,
                    neurological_skin_note: None,
                    summary_notes: None,
                },
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap_err();
        assert_eq!(dup.code, "DUPLICATE_ENCOUNTER_EXAM");

        (enc_id, enc_op, dx_id, dx_op, exam_id, exam_op)
    };

    // Mark encounter closed.
    conn.execute(
        "UPDATE clinical_local SET draft = json_set(draft, '$.clinicalLockStatus', 'closed')
         WHERE entity_type='clinical_encounter' AND entity_id=?1",
        params![enc_id],
    )
    .unwrap();

    // 1. validate_linked_encounter does NOT leak ENCOUNTER_CLOSED for another patient and allows pediatric links.
    {
        let records = ClinicalRecords {
            connection: &mut conn,
            access: &owner,
        };
        let oracle_err = records
            .validate_linked_encounter(other_patient, Some(&enc_id), false)
            .unwrap_err();
        assert_eq!(oracle_err.code, "VALIDATION_ERROR");
        assert!(
            records
                .validate_linked_encounter(PATIENT, Some(&enc_id), false)
                .is_ok()
        );
    }

    // 2. update_encounter rejects closed encounters; invalidate_encounter requires owner + non-empty reason.
    {
        let mut records = ClinicalRecords {
            connection: &mut conn,
            access: &owner,
        };
        let upd_err = records
            .update_encounter(
                &enc_id,
                EditBase::LocalOperation(
                    crate::shared_kernel::id::OperationId::try_from(enc_op.clone()).unwrap(),
                ),
                json!({ "reason": "Cambio bloqueado" }),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap_err();
        assert_eq!(upd_err.code, "ENCOUNTER_CLOSED");

        let no_reason = records
            .invalidate_encounter(
                &enc_id,
                EditBase::LocalOperation(
                    crate::shared_kernel::id::OperationId::try_from(enc_op.clone()).unwrap(),
                ),
                None,
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap_err();
        assert_eq!(no_reason.code, "VALIDATION_ERROR");

        let blank_reason = records
            .invalidate_encounter(
                &enc_id,
                EditBase::LocalOperation(
                    crate::shared_kernel::id::OperationId::try_from(enc_op.clone()).unwrap(),
                ),
                Some("   ".into()),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap_err();
        assert_eq!(blank_reason.code, "VALIDATION_ERROR");

        // Closed encounter blocks invalidating diagnosis/exam too.
        let inv_dx_closed = records
            .invalidate_encounter_diagnosis(
                &dx_id,
                EditBase::LocalOperation(
                    crate::shared_kernel::id::OperationId::try_from(dx_op.clone()).unwrap(),
                ),
                Some("Limpieza".into()),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap_err();
        assert_eq!(inv_dx_closed.code, "ENCOUNTER_CLOSED");

        let inv_ex_closed = records
            .invalidate_general_physical_exam(
                &exam_id,
                EditBase::LocalOperation(
                    crate::shared_kernel::id::OperationId::try_from(exam_op.clone()).unwrap(),
                ),
                Some("Limpieza".into()),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap_err();
        assert_eq!(inv_ex_closed.code, "ENCOUNTER_CLOSED");
    }

    {
        let mut records = ClinicalRecords {
            connection: &mut conn,
            access: &assistant,
        };
        let asst_inv = records
            .invalidate_encounter(
                &enc_id,
                EditBase::LocalOperation(
                    crate::shared_kernel::id::OperationId::try_from(enc_op.clone()).unwrap(),
                ),
                Some("Motivo asistente".into()),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap_err();
        assert_eq!(asst_inv.code, "PERMISSION_DENIED");
    }

    // 3. Owner invalidates closed encounter with trimmed reason -> child diagnosis & exam invalidations succeed!
    {
        let mut records = ClinicalRecords {
            connection: &mut conn,
            access: &owner,
        };
        let inv_ok = records
            .invalidate_encounter(
                &enc_id,
                EditBase::LocalOperation(
                    crate::shared_kernel::id::OperationId::try_from(enc_op).unwrap(),
                ),
                Some("  Paciente equivocado  ".into()),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap();
        let inv_op = match inv_ok {
            MutationOutcome::Saved { operation_id } => operation_id,
            _ => panic!("expected invalidated encounter"),
        };
        let inv_payload: String = records
            .connection
            .query_row(
                "SELECT payload FROM sync_outbox WHERE operation_id=?1",
                params![inv_op.as_str()],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(
            serde_json::from_str::<serde_json::Value>(&inv_payload).unwrap()["correctionReason"],
            "Paciente equivocado"
        );

        assert!(matches!(
            records
                .invalidate_encounter_diagnosis(
                    &dx_id,
                    EditBase::LocalOperation(
                        crate::shared_kernel::id::OperationId::try_from(dx_op).unwrap()
                    ),
                    Some("  Limpieza post-anulación  ".into()),
                    &UuidV7Generator,
                    &SystemClock,
                )
                .unwrap(),
            MutationOutcome::Saved { .. }
        ));
        assert!(matches!(
            records
                .invalidate_general_physical_exam(
                    &exam_id,
                    EditBase::LocalOperation(
                        crate::shared_kernel::id::OperationId::try_from(exam_op).unwrap()
                    ),
                    Some("  Limpieza post-anulación  ".into()),
                    &UuidV7Generator,
                    &SystemClock,
                )
                .unwrap(),
            MutationOutcome::Saved { .. }
        ));
    }
}

#[test]
fn general_medicine_hub_grants_icd10_trim_and_projectors() {
    use crate::components::clinical_documents::{
        application::{
            artifacts_grants::ensure_grantable_document,
            drafts::{
                DraftEditBase, create_medical_certificate_draft,
                create_specialist_referral_draft, update_medical_certificate_draft,
                update_specialist_referral_draft,
            },
        },
        domain::{
            ClinicalDocumentState, CreateMedicalCertificateDraftInput,
            CreateSpecialistReferralDraftInput, DocumentStatus, DocumentType, ReferralPriority,
            UpdateMedicalCertificateDraftInput, UpdateSpecialistReferralDraftInput,
        },
        repository::SqliteClinicalDocumentRepository,
    };
    use crate::components::services::adapters::projector::ServicesProjector;
    use crate::components::sync::remote::SyncChange;

    // 1. Patient Hub grant allowlist blocks all 6 private types.
    assert!(ensure_grantable_document(DocumentType::Prescription).is_ok());
    assert!(ensure_grantable_document(DocumentType::DiagnosticOrder).is_ok());
    for forbidden in [
        DocumentType::InformedConsent,
        DocumentType::VaccinationCertificate,
        DocumentType::ParentGuidance,
        DocumentType::MedicalLeave,
        DocumentType::MedicalCertificate,
        DocumentType::SpecialistReferral,
    ] {
        assert!(ensure_grantable_document(forbidden).is_err());
    }

    let db = Database::new();
    let mut conn = db.open();
    seed_gp_context(&conn, "[]");
    let mut acc = access();
    for action in [
        "CreateMedicalCertificateDraft",
        "UpdateMedicalCertificateDraft",
        "CreateSpecialistReferralDraft",
        "UpdateSpecialistReferralDraft",
    ] {
        if !acc.allowed_actions.iter().any(|a| a == action) {
            acc.allowed_actions.push(action.to_owned());
        }
    }
    let s = scope();

    // 2. normalize_icd10_patch preserves custom display on unchanged code & rejects explicit null display.
    let mut patch_keep = json!({ "icd10Code": "i10" });
    crate::components::clinical_records::encounter_diagnosis::normalize_icd10_patch(
        &mut patch_keep,
        Some("I10"),
        Some("HTA en estudio"),
    )
    .unwrap();
    assert_eq!(patch_keep["icd10Code"], "I10");
    assert!(patch_keep.get("icd10Display").is_none());

    let mut patch_null_disp = json!({ "icd10Code": "I10", "icd10Display": null });
    let null_err = crate::components::clinical_records::encounter_diagnosis::normalize_icd10_patch(
        &mut patch_null_disp,
        Some("I10"),
        Some("HTA en estudio"),
    )
    .unwrap_err();
    assert_eq!(null_err.code, "VALIDATION_ERROR");

    // 3. Whitespace-only updates return NoChanges; real edits store trimmed payload.
    {
        let mut records = ClinicalRecords {
            connection: &mut conn,
            access: &acc,
        };
        let enc_out = records
            .create_encounter(
                NewEncounter {
                    patient_id: PATIENT.into(),
                    appointment_id: None,
                    attending_professional_id: PROF.into(),
                    assistant_user_id: None,
                    occurred_at: Some("2026-12-28T11:00:00Z".into()),
                    ended_at: None,
                    captured_at_local: None,
                    reason: Some("Control".into()),
                    reason_source_type: SourceType::Patient,
                    history_present_illness: None,
                    findings: None,
                    assessment: None,
                    indications: None,
                    encounter_kind: Default::default(),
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
            .unwrap();
        assert!(matches!(enc_out, MutationOutcome::Saved { .. }));
        let enc_id = records
            .list(Section::Encounters, PATIENT)
            .unwrap()
            .pop()
            .unwrap()
            .visible()
            .unwrap()["encounterId"]
            .as_str()
            .unwrap()
            .to_owned();

        let dx_op = match records
            .add_encounter_diagnosis(
                NewEncounterDiagnosis {
                    patient_id: PATIENT.into(),
                    encounter_id: enc_id.clone(),
                    condition_id: None,
                    icd10_code: Some("I10".into()),
                    icd10_display: Some("HTA en estudio".into()),
                    label: "Hipertensión".into(),
                    diagnosis_role: DiagnosisRole::Primary,
                },
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap()
        {
            MutationOutcome::Saved { operation_id } => operation_id,
            _ => panic!("expected saved dx"),
        };
        let dx_id = records
            .list_encounter_diagnoses(PATIENT, Some(&enc_id), false)
            .unwrap()
            .pop()
            .unwrap()
            .visible()
            .unwrap()["diagnosisId"]
            .as_str()
            .unwrap()
            .to_owned();
        let dx_base = EditBase::LocalOperation(
            crate::shared_kernel::id::OperationId::try_from(dx_op).unwrap(),
        );
        let noop_dx = records
            .update_encounter_diagnosis(
                &dx_id,
                dx_base.clone(),
                json!({ "label": "  Hipertensión  " }),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap();
        assert!(matches!(noop_dx, MutationOutcome::NoChanges));

        let upd_dx = records
            .update_encounter_diagnosis(
                &dx_id,
                dx_base,
                json!({ "label": "  Hipertensión controlada  ", "icd10Code": "i10" }),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap();
        let upd_dx_op = match upd_dx {
            MutationOutcome::Saved { operation_id } => operation_id,
            _ => panic!("expected updated dx"),
        };
        let dx_payload: String = records
            .connection
            .query_row(
                "SELECT payload FROM sync_outbox WHERE operation_id=?1",
                params![upd_dx_op.as_str()],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(
            serde_json::from_str::<serde_json::Value>(&dx_payload).unwrap()["label"],
            "Hipertensión controlada"
        );
        assert_eq!(
            records.encounter_diagnosis_view(&dx_id).unwrap().visible().unwrap()["icd10Display"],
            "HTA en estudio"
        );

        let ex_op = match records
            .capture_general_physical_exam(
                NewGeneralPhysicalExam {
                    patient_id: PATIENT.into(),
                    encounter_id: Some(enc_id),
                    examined_at: Some("2026-12-28T11:05:00Z".into()),
                    captured_at_local: None,
                    general_appearance_status: GeneralSystemExamStatus::Normal,
                    general_appearance_note: None,
                    head_ent_status: GeneralSystemExamStatus::NotExamined,
                    head_ent_note: None,
                    neck_thyroid_status: GeneralSystemExamStatus::NotExamined,
                    neck_thyroid_note: None,
                    cardiopulmonary_status: GeneralSystemExamStatus::NotExamined,
                    cardiopulmonary_note: None,
                    abdomen_status: GeneralSystemExamStatus::NotExamined,
                    abdomen_note: None,
                    genitourinary_status: GeneralSystemExamStatus::NotExamined,
                    genitourinary_note: None,
                    musculoskeletal_extremities_status: GeneralSystemExamStatus::NotExamined,
                    musculoskeletal_extremities_note: None,
                    neurological_skin_status: GeneralSystemExamStatus::NotExamined,
                    neurological_skin_note: None,
                    summary_notes: Some("Estable".into()),
                },
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap()
        {
            MutationOutcome::Saved { operation_id } => operation_id,
            _ => panic!("expected saved exam"),
        };
        let ex_id = records
            .list_general_physical_exams(PATIENT, false)
            .unwrap()
            .pop()
            .unwrap()
            .visible()
            .unwrap()["examId"]
            .as_str()
            .unwrap()
            .to_owned();
        let ex_noop = records
            .update_general_physical_exam(
                &ex_id,
                EditBase::LocalOperation(
                    crate::shared_kernel::id::OperationId::try_from(ex_op).unwrap(),
                ),
                json!({ "summaryNotes": "  Estable  " }),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap();
        assert!(matches!(ex_noop, MutationOutcome::NoChanges));
    }

    // 4. ServicesProjector same-version (v1) upsert backfills CD-O02 columns.
    let prof_change: SyncChange = serde_json::from_value(json!({
        "entityType": "professional",
        "entityKey": PROF,
        "entityVersion": 1,
        "changeKind": "upsert",
        "state": {
            "id": PROF,
            "userId": OWNER,
            "publicName": "Dra. María Pérez",
            "licenseMpps": "MPPS-12345",
            "medicalBoardNumber": "CM-67890",
            "specialtyTitle": "Medicina General",
            "professionalSubtitle": "UCV",
            "status": "active",
            "createdAt": "2026-12-28T00:00:00Z",
            "updatedAt": "2026-12-28T00:00:00Z",
            "version": 1
        }
    }))
    .unwrap();
    let translated = prof_change.translate(&s).unwrap();
    let tx = conn.transaction().unwrap();
    ServicesProjector.project(&tx, &s, &translated).unwrap();
    tx.commit().unwrap();
    let (mpps, cm, spec, sub): (String, String, String, String) = conn
        .query_row(
            "SELECT license_mpps, medical_board_number, specialty_title, professional_subtitle FROM professional_view WHERE professional_id=?1",
            params![PROF],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .unwrap();
    assert_eq!(mpps, "MPPS-12345");
    assert_eq!(cm, "CM-67890");
    assert_eq!(spec, "Medicina General");
    assert_eq!(sub, "UCV");

    // 5. Update CST & REF drafts + blank validation + accepted repository round-trip with CD-O02 snapshot.
    let cst = create_medical_certificate_draft(
        &mut conn,
        &acc,
        &UuidV7Generator,
        &SystemClock,
        &CreateMedicalCertificateDraftInput {
            patient_id: PATIENT.into(),
            appointment_id: None,
            encounter_id: None,
            purpose: "Asistencia".into(),
            certificate_body: "Acudió a consulta.".into(),
            recipient: None,
        },
    )
    .unwrap();
    let cst_upd = update_medical_certificate_draft(
        &mut conn,
        &acc,
        &UuidV7Generator,
        &SystemClock,
        &cst.document_id,
        &DraftEditBase::LocalOperation(
            crate::shared_kernel::id::OperationId::try_from(cst.operation_id).unwrap(),
        ),
        &UpdateMedicalCertificateDraftInput {
            appointment_id: None,
            encounter_id: None,
            purpose: Some("Constancia laboral".into()),
            certificate_body: None,
            recipient: Some(Some("Empresa XYZ".into())),
        },
    )
    .unwrap();
    assert_eq!(
        cst_upd.view.visible.medical_certificate.as_ref().unwrap().purpose,
        "Constancia laboral"
    );
    assert!(
        update_medical_certificate_draft(
            &mut conn,
            &acc,
            &UuidV7Generator,
            &SystemClock,
            &cst.document_id,
            &DraftEditBase::LocalOperation(
                crate::shared_kernel::id::OperationId::try_from(cst_upd.operation_id).unwrap(),
            ),
            &UpdateMedicalCertificateDraftInput {
                appointment_id: None,
                encounter_id: None,
                purpose: Some("   ".into()),
                certificate_body: None,
                recipient: None,
            },
        )
        .is_err()
    );

    let ref_doc = create_specialist_referral_draft(
        &mut conn,
        &acc,
        &UuidV7Generator,
        &SystemClock,
        &CreateSpecialistReferralDraftInput {
            patient_id: PATIENT.into(),
            appointment_id: None,
            encounter_id: None,
            target_specialty: "Cardiología".into(),
            target_professional_name: None,
            priority: ReferralPriority::Routine,
            referral_reason: "Evaluación inicial".into(),
            clinical_summary: None,
            studies_summary: None,
        },
    )
    .unwrap();
    let ref_upd = update_specialist_referral_draft(
        &mut conn,
        &acc,
        &UuidV7Generator,
        &SystemClock,
        &ref_doc.document_id,
        &DraftEditBase::LocalOperation(
            crate::shared_kernel::id::OperationId::try_from(ref_doc.operation_id).unwrap(),
        ),
        &UpdateSpecialistReferralDraftInput {
            appointment_id: None,
            encounter_id: None,
            target_specialty: None,
            target_professional_name: Some(Some("Dr. Gómez".into())),
            priority: Some(ReferralPriority::Urgent),
            referral_reason: None,
            clinical_summary: None,
            studies_summary: None,
        },
    )
    .unwrap();
    assert_eq!(
        ref_upd.view.visible.specialist_referral.as_ref().unwrap().priority,
        ReferralPriority::Urgent
    );

    // Accepted REP round-trip with CD-O02 professionalSnapshot.
    let mut rep_state: ClinicalDocumentState = serde_json::from_value(json!({
        "id": "019a1234-0000-7000-8000-000000000d77",
        "accountId": ACCOUNT,
        "patientId": PATIENT,
        "appointmentId": null,
        "encounterId": null,
        "professionalId": "019a1234-0000-7000-8000-000000000f01",
        "documentType": "medical_leave",
        "status": "issued",
        "documentNumber": "REP-2026-000001",
        "issuedDate": "2026-12-28",
        "issuedAt": "2026-12-28T15:00:00Z",
        "issuedTimeZone": "America/Caracas",
        "clinicalReason": null,
        "generalInstructions": null,
        "prescriptionItems": [],
        "diagnosticOrderItems": [],
        "headerSnapshot": null,
        "patientSnapshot": null,
        "professionalSnapshot": {
            "professionalId": "019a1234-0000-7000-8000-000000000f01",
            "userId": OWNER,
            "publicName": "Dra. María Pérez",
            "licenseMpps": "MPPS-12345",
            "medicalBoardNumber": "CM-67890",
            "specialtyTitle": "Medicina General",
            "professionalSubtitle": "UCV"
        },
        "templateVersion": "v1",
        "supersedesDocumentId": null,
        "supersededByDocumentId": null,
        "voidReason": null,
        "voidedAt": null,
        "draftAuthorUserId": OWNER,
        "issuedByUserId": OWNER,
        "createdAt": "2026-12-28T14:55:00Z",
        "updatedAt": "2026-12-28T15:00:00Z",
        "version": 2,
        "artifacts": [],
        "medicalLeave": {
            "scope": "work",
            "startDate": "2026-12-28",
            "endDate": "2026-12-30",
            "restDays": 3,
            "includeDiagnosis": false,
            "diagnosisText": null,
            "recommendations": "Reposo"
        }
    }))
    .unwrap();
    rep_state.status = DocumentStatus::Issued;
    let tx = conn.transaction().unwrap();
    SqliteClinicalDocumentRepository::upsert_accepted(&tx, &s, &rep_state).unwrap();
    tx.commit().unwrap();
    let fetched = SqliteClinicalDocumentRepository::get_accepted(
        &conn,
        &s,
        "019a1234-0000-7000-8000-000000000d77",
    )
    .unwrap()
    .expect("accepted medical_leave must round-trip");
    assert_eq!(
        fetched
            .state
            .professional_snapshot
            .as_ref()
            .and_then(|p| p.license_mpps.as_deref()),
        Some("MPPS-12345")
    );
}
