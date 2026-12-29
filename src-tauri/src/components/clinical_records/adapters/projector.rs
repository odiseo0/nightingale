use super::super::domain::*;
use super::super::encounter_addendum::EncounterAddendum;
use super::super::encounter_diagnosis::EncounterDiagnosis;
use super::super::general_physical_exam::GeneralPhysicalExam;
use super::super::pediatric_adolescent::PediatricAdolescentAssessment;
use super::super::pediatric_development::{PediatricDevelopmentAssessment, PediatricScreening};
use super::super::pediatric_physical_exam::PediatricPhysicalExam;
use super::outbound::{
    StageThreeIdentity, StageThreeView, purge_clinical_local_entity,
    purge_confirmed_clinical_local, remove_stage_three, stage_three_view, upsert_stage_three,
};
use crate::components::sync::adapters::remote_models as remote;
use crate::components::sync::remote::{EntityType, RemoteChange, RemoteProjector};
use crate::shared_kernel::{NightingaleError, Result, id::OperationContext};
use rusqlite::Transaction;
use serde_json::Value;

pub struct ClinicalProjector;

type CanonicalProjection = (String, String, Option<String>, Value, i64);

fn invalid() -> NightingaleError {
    NightingaleError::validation("estado clínico remoto inválido")
}

fn id(value: &remote::ProjectionId) -> String {
    value.clone().into()
}

fn convert<T: serde::de::DeserializeOwned>(value: impl serde::Serialize) -> Result<T> {
    serde_json::from_value(serde_json::to_value(value).map_err(|_| invalid())?)
        .map_err(|_| invalid())
}

fn date(value: Option<String>) -> Result<Option<ClinicalDate>> {
    value
        .map(ClinicalDate::parse)
        .transpose()
        .map_err(|_| invalid())
}

fn age(value: Option<i64>) -> Result<Option<u32>> {
    value
        .map(|value| u32::try_from(value).map_err(|_| invalid()))
        .transpose()
}

fn perinatal<T: TryFrom<i64>>(value: Option<i64>) -> Result<Option<T>> {
    value
        .map(|value| T::try_from(value).map_err(|_| invalid()))
        .transpose()
}

fn record_status(value: remote::RecordStatus) -> Result<RecordStatus> {
    convert(value)
}

fn canonical(state: &remote::RemoteState) -> Result<Option<CanonicalProjection>> {
    match state {
        remote::RemoteState::PatientClinicalProfile(value) => {
            let state = ClinicalProfile {
                patient_id: id(&value.patient_id),
                sex_at_birth: convert(value.sex_at_birth)?,
                source_type: convert(value.source_type)?,
                birth_date: value.birth_date.clone(),
                version: value.version,
                patient_version: value.patient_version,
                age_as_of: value.age_as_of.clone(),
                age_years: age(value.age_years)?,
                gestational_age_weeks: perinatal(value.gestational_age_weeks)?,
                gestational_age_days: perinatal(value.gestational_age_days)?,
                birth_weight_g: perinatal(value.birth_weight_g)?,
                delivery_mode: convert(value.delivery_mode)?,
                apgar_1min: perinatal(value.apgar_1min)?,
                apgar_5min: perinatal(value.apgar_5min)?,
                birth_length_cm: value.birth_length_cm.clone(),
                birth_head_circumference_cm: value.birth_head_circumference_cm.clone(),
                blood_type_rh: convert(value.blood_type_rh)?,
                prenatal_visits_count: perinatal(value.prenatal_visits_count)?,
                prenatal_complications_note: value.prenatal_complications_note.clone(),
                perinatal_complications_note: value.perinatal_complications_note.clone(),
                nicu_stay_days: perinatal(value.nicu_stay_days)?,
                neonatal_jaundice: value.neonatal_jaundice,
            };
            Ok(Some((
                id(&value.patient_id),
                state.patient_id.clone(),
                None,
                json(&state)?,
                value.version,
            )))
        }
        remote::RemoteState::PatientCondition(value) => {
            let state = Condition {
                condition_id: id(&value.condition_id),
                patient_id: id(&value.patient_id),
                name: value.name.clone(),
                clinical_status: convert(
                    value
                        .clinical_status
                        .unwrap_or(remote::ConditionClinicalStatus::Active),
                )?,
                verification_status: convert(
                    value
                        .verification_status
                        .unwrap_or(remote::ConditionVerificationStatus::Unconfirmed),
                )?,
                source_type: convert(
                    value
                        .source_type
                        .unwrap_or(remote::ClinicalSourceType::Unknown),
                )?,
                onset_date: date(value.onset_date.clone())?,
                abatement_date: date(value.abatement_date.clone())?,
                icd10_code: value.icd10_code.clone(),
                icd10_display: value.icd10_display.clone(),
                correction_reason: value.correction_reason.clone(),
                created_at: Some(value.created_at.clone()),
                updated_at: Some(value.updated_at.clone()),
                version: value.version,
            };
            Ok(Some((
                state.condition_id.clone(),
                state.patient_id.clone(),
                None,
                json(&state)?,
                value.version,
            )))
        }
        remote::RemoteState::PatientClinicalSectionReview(value) => {
            let state = SectionReview {
                patient_id: id(&value.patient_id),
                section: convert(value.section)?,
                information_status: convert(value.information_status)?,
                source_type: convert(value.source_type)?,
                reviewed_by_user_id: value.reviewed_by_user_id.as_ref().map(id),
                reviewed_at: value.reviewed_at.clone(),
                active_count: u64::try_from(value.active_count).map_err(|_| invalid())?,
                version: value.version,
            };
            Ok(Some((
                state.patient_id.clone(),
                state.patient_id.clone(),
                Some(
                    match state.section {
                        ReviewSection::Conditions => "conditions",
                        ReviewSection::Allergies => "allergies",
                    }
                    .into(),
                ),
                json(&state)?,
                value.version,
            )))
        }
        remote::RemoteState::PatientAllergyIntolerance(value) => {
            let state = Allergy {
                allergy_id: id(&value.allergy_id),
                patient_id: id(&value.patient_id),
                substance: value.substance.clone(),
                kind: convert(value.kind.unwrap_or(remote::AllergyType::Unknown))?,
                reaction_description: value.reaction_description.clone(),
                reaction_severity: convert(value.reaction_severity)?,
                clinical_status: convert(
                    value
                        .clinical_status
                        .unwrap_or(remote::AllergyClinicalStatus::Active),
                )?,
                verification_status: convert(
                    value
                        .verification_status
                        .unwrap_or(remote::AllergyVerificationStatus::Unconfirmed),
                )?,
                source_type: convert(
                    value
                        .source_type
                        .unwrap_or(remote::ClinicalSourceType::Unknown),
                )?,
                onset_date: date(value.onset_date.clone())?,
                last_occurrence_date: date(value.last_occurrence_date.clone())?,
                correction_reason: value.correction_reason.clone(),
                created_at: Some(value.created_at.clone()),
                updated_at: Some(value.updated_at.clone()),
                version: value.version,
            };
            Ok(Some((
                state.allergy_id.clone(),
                state.patient_id.clone(),
                None,
                json(&state)?,
                value.version,
            )))
        }
        remote::RemoteState::ClinicalEncounter(value) => {
            let state = Encounter {
                encounter_id: id(&value.encounter_id),
                patient_id: id(&value.patient_id),
                appointment_id: value.appointment_id.as_ref().map(id),
                attending_professional_id: id(&value.attending_professional_id),
                assistant_user_id: value.assistant_user_id.as_ref().map(id),
                occurred_at: value.occurred_at.clone(),
                ended_at: value.ended_at.clone(),
                captured_at_local: value.captured_at_local.clone(),
                reason: value.reason.clone(),
                reason_source_type: convert(
                    value
                        .reason_source_type
                        .unwrap_or(remote::ClinicalSourceType::Unknown),
                )?,
                history_present_illness: value.history_present_illness.clone(),
                findings: value.findings.clone(),
                assessment: value.assessment.clone(),
                indications: value.indications.clone(),
                encounter_kind: convert(value.encounter_kind)?,
                informant_contact_id: value.informant_contact_id.as_ref().map(id),
                ice_ideas: value.ice_ideas.clone(),
                ice_concerns: value.ice_concerns.clone(),
                ice_expectations: value.ice_expectations.clone(),
                why_now_note: value.why_now_note.clone(),
                socrates_summary: value.socrates_summary.clone(),
                is_adolescent_confidential: value.is_adolescent_confidential,
                clinical_lock_status: value.clinical_lock_status.as_ref().map(|s| match s {
                    remote::ClinicalLockStatus::Open => "open".to_owned(),
                    remote::ClinicalLockStatus::Closed => "closed".to_owned(),
                }),
                closed_at: value.closed_at.clone(),
                closed_by_user_id: value.closed_by_user_id.as_ref().map(id),
                record_status: record_status(value.record_status)?,
                correction_reason: value.correction_reason.clone(),
                created_at: Some(value.created_at.clone()),
                updated_at: Some(value.updated_at.clone()),
                version: value.version,
            };
            Ok(Some((
                state.encounter_id.clone(),
                state.patient_id.clone(),
                None,
                json(&state)?,
                value.version,
            )))
        }
        remote::RemoteState::PatientNote(value) => {
            let state = Note {
                note_id: id(&value.note_id),
                patient_id: id(&value.patient_id),
                encounter_id: value.encounter_id.as_ref().map(id),
                body: value.body.clone(),
                captured_at_local: value.captured_at_local.clone(),
                is_adolescent_confidential: value.is_adolescent_confidential,
                record_status: record_status(value.record_status)?,
                correction_reason: value.correction_reason.clone(),
                created_at: Some(value.created_at.clone()),
                updated_at: Some(value.updated_at.clone()),
                version: value.version,
            };
            Ok(Some((
                state.note_id.clone(),
                state.patient_id.clone(),
                None,
                json(&state)?,
                value.version,
            )))
        }
        remote::RemoteState::PatientMeasurement(value) => {
            let state = Measurement {
                measurement_id: id(&value.measurement_id),
                patient_id: id(&value.patient_id),
                encounter_id: value.encounter_id.as_ref().map(id),
                kind: convert(value.kind)?,
                measured_at: value.measured_at.clone(),
                captured_at_local: value.captured_at_local.clone(),
                method: value.method.clone(),
                body_site: value.body_site.clone(),
                value: value.value,
                systolic_value: value.systolic_value,
                diastolic_value: value.diastolic_value,
                unit: value.unit.clone(),
                record_status: record_status(value.record_status)?,
                correction_reason: value.correction_reason.clone(),
                age_years: age(value.age_years)?,
                age_as_of: value.age_as_of.clone(),
                patient_version: value.patient_version,
                created_at: Some(value.created_at.clone()),
                updated_at: Some(value.updated_at.clone()),
                version: value.version,
            };
            Ok(Some((
                state.measurement_id.clone(),
                state.patient_id.clone(),
                None,
                json(&state)?,
                value.version,
            )))
        }
        remote::RemoteState::PatientImmunization(value) => {
            let state = Immunization {
                immunization_id: id(&value.immunization_id),
                patient_id: id(&value.patient_id),
                vaccine_name: value.vaccine_name.clone(),
                occurrence_date: ClinicalDate::parse(value.occurrence_date.clone())
                    .map_err(|_| invalid())?,
                encounter_id: value.encounter_id.as_ref().map(id),
                record_kind: convert(value.record_kind.unwrap_or(remote::RecordKind::Unknown))?,
                source_type: convert(
                    value
                        .source_type
                        .unwrap_or(remote::ClinicalSourceType::Unknown),
                )?,
                product_name: value.product_name.clone(),
                dose_description: value.dose_description.clone(),
                lot_number: value.lot_number.clone(),
                route: value.route.clone(),
                body_site: value.body_site.clone(),
                location_text: value.location_text.clone(),
                administrator_name: value.administrator_name.clone(),
                cvx_code: value.cvx_code.clone(),
                manufacturer: value.manufacturer.clone(),
                expiration_date: value.expiration_date.clone(),
                funding_source: value.funding_source.clone(),
                adverse_event_note: value.adverse_event_note.clone(),
                contraindication_note: value.contraindication_note.clone(),
                captured_at_local: value.captured_at_local.clone(),
                record_status: record_status(value.record_status)?,
                correction_reason: value.correction_reason.clone(),
                created_at: Some(value.created_at.clone()),
                updated_at: Some(value.updated_at.clone()),
                version: value.version,
            };
            Ok(Some((
                state.immunization_id.clone(),
                state.patient_id.clone(),
                None,
                json(&state)?,
                value.version,
            )))
        }
        remote::RemoteState::PatientAntecedent(value) => {
            let state = Antecedent {
                antecedent_id: id(&value.antecedent_id),
                patient_id: id(&value.patient_id),
                category: convert(value.category)?,
                content: value.content.clone(),
                encounter_id: value.encounter_id.as_ref().map(id),
                related_person_description: value.related_person_description.clone(),
                occurrence_date: date(value.occurrence_date.clone())?,
                source_type: convert(
                    value
                        .source_type
                        .unwrap_or(remote::ClinicalSourceType::Unknown),
                )?,
                captured_at_local: value.captured_at_local.clone(),
                record_status: record_status(value.record_status)?,
                correction_reason: value.correction_reason.clone(),
                created_at: Some(value.created_at.clone()),
                updated_at: Some(value.updated_at.clone()),
                version: value.version,
            };
            Ok(Some((
                state.antecedent_id.clone(),
                state.patient_id.clone(),
                None,
                json(&state)?,
                value.version,
            )))
        }
        _ => Ok(None),
    }
}

fn json<T: serde::Serialize>(value: &T) -> Result<Value> {
    serde_json::to_value(value).map_err(|_| invalid())
}

/// One Stage 3 accepted row. Stage 3 verticals refine domain models later;
/// the accepted state stored here is the typed remote response verbatim.
struct StageThreeRow {
    view: StageThreeView,
    /// Patient-owned identity; `None` for account-scoped templates.
    entity: Option<(String, String)>, // (entity_id, patient_id)
    /// Composite template identity.
    template: Option<(String, i64)>, // (template_id, template_version)
    parents: Vec<(&'static str, String)>,
    state: Value,
    version: i64,
}

fn patient_row(
    entity_type: &str,
    entity_id: String,
    patient_id: String,
    parents: Vec<(&'static str, String)>,
    state: Value,
    version: i64,
) -> Result<StageThreeRow> {
    Ok(StageThreeRow {
        view: stage_three_view(entity_type).ok_or_else(invalid)?,
        entity: Some((entity_id, patient_id)),
        template: None,
        parents,
        state,
        version,
    })
}

fn stage_three_row(state: &remote::RemoteState) -> Result<Option<StageThreeRow>> {
    let row = match state {
        remote::RemoteState::DeclaredMedication(value) => patient_row(
            "declared_medication",
            id(&value.medication_id),
            id(&value.patient_id),
            vec![],
            json(value)?,
            value.version,
        )?,
        remote::RemoteState::CarePlan(value) => patient_row(
            "care_plan",
            id(&value.plan_id),
            id(&value.patient_id),
            vec![],
            json(value)?,
            value.version,
        )?,
        remote::RemoteState::CarePlanGoal(value) => patient_row(
            "care_plan_goal",
            id(&value.goal_id),
            id(&value.patient_id),
            vec![("plan_id", id(&value.plan_id))],
            json(value)?,
            value.version,
        )?,
        remote::RemoteState::CarePlanAction(value) => patient_row(
            "care_plan_action",
            id(&value.action_id),
            id(&value.patient_id),
            vec![("plan_id", id(&value.plan_id))],
            json(value)?,
            value.version,
        )?,
        remote::RemoteState::CarePlanReview(value) => patient_row(
            "care_plan_review",
            id(&value.review_id),
            id(&value.patient_id),
            vec![("plan_id", id(&value.plan_id))],
            json(value)?,
            value.version,
        )?,
        remote::RemoteState::DiagnosticReport(value) => patient_row(
            "diagnostic_report",
            id(&value.report_id),
            id(&value.patient_id),
            vec![],
            json(value)?,
            value.version,
        )?,
        remote::RemoteState::DiagnosticReportResult(value) => patient_row(
            "diagnostic_report_result",
            id(&value.result_id),
            id(&value.patient_id),
            vec![("report_id", id(&value.report_id))],
            json(value)?,
            value.version,
        )?,
        remote::RemoteState::ReportAttachment(value) => patient_row(
            "report_attachment",
            id(&value.attachment_id),
            id(&value.patient_id),
            vec![(
                "report_id",
                value.report_id.as_ref().map(id).unwrap_or_default(),
            )],
            json(value)?,
            value.version,
        )?,
        remote::RemoteState::SpecialtyTemplate(value) => StageThreeRow {
            view: stage_three_view("specialty_template").ok_or_else(invalid)?,
            entity: None,
            template: Some((id(&value.template_id), value.version)),
            parents: vec![],
            state: json(value)?,
            version: value.version,
        },
        remote::RemoteState::SpecialtyRecord(value) => patient_row(
            "specialty_record",
            id(&value.record_id),
            id(&value.patient_id),
            vec![
                ("template_id", id(&value.template_id)),
                ("template_version", value.template_version.to_string()),
            ],
            json(value)?,
            value.version,
        )?,
        remote::RemoteState::DentalFinding(value) => patient_row(
            "dental_finding",
            id(&value.finding_id),
            id(&value.patient_id),
            vec![],
            json(value)?,
            value.version,
        )?,
        remote::RemoteState::DentalTreatment(value) => patient_row(
            "dental_treatment",
            id(&value.treatment_id),
            id(&value.patient_id),
            vec![("finding_id", id(&value.finding_id))],
            json(value)?,
            value.version,
        )?,
        remote::RemoteState::DentalPeriodontalChart(value) => patient_row(
            "dental_periodontal_chart",
            id(&value.chart_id),
            id(&value.patient_id),
            vec![],
            json(value)?,
            value.version,
        )?,
        remote::RemoteState::DentalSessionNote(value) => patient_row(
            "dental_session_note",
            id(&value.session_id),
            id(&value.patient_id),
            vec![],
            json(value)?,
            value.version,
        )?,
        remote::RemoteState::DentalLabOrder(value) => patient_row(
            "dental_lab_order",
            id(&value.order_id),
            id(&value.patient_id),
            vec![],
            json(value)?,
            value.version,
        )?,
        remote::RemoteState::PediatricDentalPreventiveRecord(value) => patient_row(
            "pediatric_dental_preventive_record",
            id(&value.record_id),
            id(&value.patient_id),
            vec![],
            json(value)?,
            value.version,
        )?,
        remote::RemoteState::PediatricDevelopmentAssessment(value) => {
            let state = PediatricDevelopmentAssessment {
                assessment_id: id(&value.assessment_id),
                patient_id: id(&value.patient_id),
                encounter_id: value.encounter_id.as_ref().map(id),
                assessed_at: value.assessed_at.clone(),
                age_months_at_assessment: value.age_months_at_assessment,
                gross_motor_status: convert(value.gross_motor_status)?,
                fine_motor_status: convert(value.fine_motor_status)?,
                language_hearing_status: convert(value.language_hearing_status)?,
                social_adaptive_status: convert(value.social_adaptive_status)?,
                regression_detected: value.regression_detected,
                regression_notes: value.regression_notes.clone(),
                summary_notes: value.summary_notes.clone(),
                red_flag_signal: value.red_flag_signal.clone(),
                milestones_achieved_codes: value.milestones_achieved_codes.clone(),
                milestones_pending_codes: value.milestones_pending_codes.clone(),
                executive_function_notes: value.executive_function_notes.clone(),
                record_status: record_status(value.record_status)?,
                correction_reason: value.correction_reason.clone(),
                created_at: Some(value.created_at.clone()),
                updated_at: Some(value.updated_at.clone()),
                version: value.version,
            };
            patient_row(
                "pediatric_development_assessment",
                state.assessment_id.clone(),
                state.patient_id.clone(),
                vec![],
                json(&state)?,
                value.version,
            )?
        }
        remote::RemoteState::PediatricScreening(value) => {
            let state = PediatricScreening {
                screening_id: id(&value.screening_id),
                patient_id: id(&value.patient_id),
                encounter_id: value.encounter_id.as_ref().map(id),
                instrument_code: convert(value.instrument_code)?,
                screened_at: value.screened_at.clone(),
                raw_score: value.raw_score.clone(),
                risk_band: convert(value.risk_band)?,
                self_harm_ideation_positive: value.self_harm_ideation_positive,
                asq3_communication_score: value.asq3_communication_score,
                asq3_gross_motor_score: value.asq3_gross_motor_score,
                asq3_fine_motor_score: value.asq3_fine_motor_score,
                asq3_problem_solving_score: value.asq3_problem_solving_score,
                asq3_personal_social_score: value.asq3_personal_social_score,
                domain_summary: value.domain_summary.clone(),
                follow_up_note: value.follow_up_note.clone(),
                record_status: record_status(value.record_status)?,
                correction_reason: value.correction_reason.clone(),
                created_at: Some(value.created_at.clone()),
                updated_at: Some(value.updated_at.clone()),
                version: value.version,
            };
            patient_row(
                "pediatric_screening",
                state.screening_id.clone(),
                state.patient_id.clone(),
                vec![],
                json(&state)?,
                value.version,
            )?
        }
        remote::RemoteState::PediatricPhysicalExam(value) => {
            let state = PediatricPhysicalExam {
                exam_id: id(&value.exam_id),
                patient_id: id(&value.patient_id),
                encounter_id: value.encounter_id.as_ref().map(id),
                examined_at: value.examined_at.clone(),
                captured_at_local: value.captured_at_local.clone(),
                age_stage: value.age_stage,
                general_appearance_status: value.general_appearance_status,
                general_appearance_note: value.general_appearance_note.clone(),
                skin_status: value.skin_status,
                skin_note: value.skin_note.clone(),
                head_ent_status: value.head_ent_status,
                head_ent_note: value.head_ent_note.clone(),
                cardiopulmonary_status: value.cardiopulmonary_status,
                cardiopulmonary_note: value.cardiopulmonary_note.clone(),
                abdomen_status: value.abdomen_status,
                abdomen_note: value.abdomen_note.clone(),
                genitourinary_status: value.genitourinary_status,
                genitourinary_note: value.genitourinary_note.clone(),
                musculoskeletal_status: value.musculoskeletal_status,
                musculoskeletal_note: value.musculoskeletal_note.clone(),
                neurological_status: value.neurological_status,
                neurological_note: value.neurological_note.clone(),
                anterior_fontanelle_status: value.anterior_fontanelle_status,
                ortolani_barlow_status: value.ortolani_barlow_status,
                meningeal_signs_status: value.meningeal_signs_status,
                reflex_rooting_status: value.reflex_rooting_status,
                reflex_sucking_status: value.reflex_sucking_status,
                reflex_moro_status: value.reflex_moro_status,
                reflex_palmar_grasp_status: value.reflex_palmar_grasp_status,
                summary_notes: value.summary_notes.clone(),
                record_status: record_status(value.record_status)?,
                correction_reason: value.correction_reason.clone(),
                created_at: Some(value.created_at.clone()),
                updated_at: Some(value.updated_at.clone()),
                version: value.version,
            };
            patient_row(
                "pediatric_physical_exam",
                state.exam_id.clone(),
                state.patient_id.clone(),
                vec![],
                json(&state)?,
                value.version,
            )?
        }
        remote::RemoteState::EncounterDiagnosis(value) => {
            let state = EncounterDiagnosis {
                diagnosis_id: id(&value.diagnosis_id),
                patient_id: id(&value.patient_id),
                encounter_id: id(&value.encounter_id),
                condition_id: value.condition_id.as_ref().map(id),
                icd10_code: value.icd10_code.clone(),
                icd10_display: value.icd10_display.clone(),
                label: value.label.clone(),
                diagnosis_role: value.diagnosis_role,
                is_adolescent_confidential: value.is_adolescent_confidential,
                record_status: record_status(value.record_status)?,
                correction_reason: value.correction_reason.clone(),
                created_at: value.created_at.clone(),
                updated_at: value.updated_at.clone(),
                version: value.version,
            };
            patient_row(
                "encounter_diagnosis",
                state.diagnosis_id.clone(),
                state.patient_id.clone(),
                vec![],
                json(&state)?,
                value.version,
            )?
        }
        remote::RemoteState::ClinicalEncounterAddendum(value) => {
            let state = EncounterAddendum {
                addendum_id: id(&value.addendum_id),
                patient_id: id(&value.patient_id),
                encounter_id: id(&value.encounter_id),
                body: value.body.clone(),
                author_user_id: id(&value.author_user_id),
                captured_at_local: value.captured_at_local.clone(),
                is_adolescent_confidential: value.is_adolescent_confidential,
                created_at: value.created_at.clone(),
                version: value.version,
            };
            patient_row(
                "clinical_encounter_addendum",
                state.addendum_id.clone(),
                state.patient_id.clone(),
                vec![("encounter_id", state.encounter_id.clone())],
                json(&state)?,
                value.version,
            )?
        }
        remote::RemoteState::GeneralPhysicalExam(value) => {
            let state = GeneralPhysicalExam {
                exam_id: id(&value.exam_id),
                patient_id: id(&value.patient_id),
                encounter_id: value.encounter_id.as_ref().map(id),
                examined_at: value.examined_at.clone(),
                captured_at_local: value.captured_at_local.clone(),
                general_appearance_status: value.general_appearance_status,
                general_appearance_note: value.general_appearance_note.clone(),
                head_ent_status: value.head_ent_status,
                head_ent_note: value.head_ent_note.clone(),
                neck_thyroid_status: value.neck_thyroid_status,
                neck_thyroid_note: value.neck_thyroid_note.clone(),
                cardiopulmonary_status: value.cardiopulmonary_status,
                cardiopulmonary_note: value.cardiopulmonary_note.clone(),
                abdomen_status: value.abdomen_status,
                abdomen_note: value.abdomen_note.clone(),
                genitourinary_status: value.genitourinary_status,
                genitourinary_note: value.genitourinary_note.clone(),
                musculoskeletal_extremities_status: value.musculoskeletal_extremities_status,
                musculoskeletal_extremities_note: value.musculoskeletal_extremities_note.clone(),
                neurological_skin_status: value.neurological_skin_status,
                neurological_skin_note: value.neurological_skin_note.clone(),
                summary_notes: value.summary_notes.clone(),
                record_status: record_status(value.record_status)?,
                correction_reason: value.correction_reason.clone(),
                created_at: value.created_at.clone(),
                updated_at: value.updated_at.clone(),
                version: value.version,
            };
            patient_row(
                "general_physical_exam",
                state.exam_id.clone(),
                state.patient_id.clone(),
                vec![],
                json(&state)?,
                value.version,
            )?
        }
        remote::RemoteState::PediatricAdolescentAssessment(value) => {
            let state = PediatricAdolescentAssessment {
                assessment_id: id(&value.assessment_id),
                patient_id: id(&value.patient_id),
                encounter_id: value.encounter_id.as_ref().map(id),
                assessed_at: value.assessed_at.clone(),
                captured_at_local: value.captured_at_local.clone(),
                is_confidential: value.is_confidential,
                tanner_breast_genital: value.tanner_breast_genital,
                tanner_pubic_hair: value.tanner_pubic_hair,
                tanner_testicular_volume_ml: value.tanner_testicular_volume_ml,
                thelarche_age_years: value.thelarche_age_years,
                pubarche_age_years: value.pubarche_age_years,
                menarche_age_years: value.menarche_age_years,
                last_menstrual_period_date: date(value.last_menstrual_period_date.clone())?,
                menstrual_cycle_notes: value.menstrual_cycle_notes.clone(),
                headsss_home: value.headsss_home.clone(),
                headsss_education: value.headsss_education.clone(),
                headsss_activities: value.headsss_activities.clone(),
                headsss_drugs: value.headsss_drugs.clone(),
                headsss_sexuality: value.headsss_sexuality.clone(),
                headsss_suicide_mood: value.headsss_suicide_mood.clone(),
                headsss_safety: value.headsss_safety.clone(),
                summary_notes: value.summary_notes.clone(),
                record_status: record_status(value.record_status)?,
                correction_reason: value.correction_reason.clone(),
                created_at: Some(value.created_at.clone()),
                updated_at: Some(value.updated_at.clone()),
                version: value.version,
            };
            patient_row(
                "pediatric_adolescent_assessment",
                state.assessment_id.clone(),
                state.patient_id.clone(),
                vec![],
                json(&state)?,
                value.version,
            )?
        }
        _ => return Ok(None),
    };

    Ok(Some(row))
}

fn table(entity_type: EntityType) -> Option<&'static str> {
    match entity_type {
        EntityType::PatientClinicalProfile => Some("clinical_profile_view"),
        EntityType::PatientCondition => Some("clinical_condition_view"),
        EntityType::PatientClinicalSectionReview => Some("clinical_section_review_view"),
        EntityType::PatientAllergyIntolerance => Some("clinical_allergy_view"),
        EntityType::ClinicalEncounter => Some("clinical_encounter_view"),
        EntityType::PatientNote => Some("clinical_note_view"),
        EntityType::PatientMeasurement => Some("clinical_measurement_view"),
        EntityType::PatientImmunization => Some("clinical_immunization_view"),
        EntityType::PatientAntecedent => Some("clinical_antecedent_view"),
        _ => None,
    }
}

impl RemoteProjector for ClinicalProjector {
    fn reset(&self, tx: &Transaction, scope: &OperationContext) -> Result<()> {
        for table in [
            "clinical_profile_view",
            "clinical_condition_view",
            "clinical_section_review_view",
            "clinical_allergy_view",
            "clinical_encounter_view",
            "clinical_note_view",
            "clinical_measurement_view",
            "clinical_immunization_view",
            "clinical_antecedent_view",
            "clinical_declared_medication_view",
            "clinical_care_plan_view",
            "clinical_care_plan_goal_view",
            "clinical_care_plan_action_view",
            "clinical_care_plan_review_view",
            "clinical_diagnostic_report_view",
            "clinical_diagnostic_report_result_view",
            "clinical_report_attachment_view",
            "clinical_specialty_template_view",
            "clinical_specialty_record_view",
            "clinical_dental_finding_view",
            "clinical_dental_treatment_view",
            "clinical_dental_periodontal_chart_view",
            "clinical_dental_session_note_view",
            "clinical_dental_lab_order_view",
            "clinical_pediatric_dental_preventive_view",
            "clinical_pediatric_development_view",
            "clinical_pediatric_screening_view",
            "clinical_pediatric_physical_exam_view",
            "clinical_general_physical_exam_view",
            "clinical_encounter_diagnosis_view",
            "clinical_encounter_addendum_view",
            "clinical_pediatric_adolescent_view",
        ] {
            tx.execute(
                &format!("DELETE FROM {table} WHERE account_id=?1 AND user_id=?2 AND device_id=?3"),
                rusqlite::params![
                    scope.account_id.as_str(),
                    scope.user_id.as_str(),
                    scope.device_id.as_str()
                ],
            )
            .map_err(|_| invalid())?;
        }
        // AUD-04 (LOPNNA): prevent already-confirmed confidentializable rows from resurrecting after reset().
        purge_confirmed_clinical_local(tx, scope).map_err(|_| invalid())?;

        Ok(())
    }

    fn project(
        &self,
        tx: &Transaction,
        scope: &OperationContext,
        change: &RemoteChange,
    ) -> Result<()> {
        match change {
            RemoteChange::Upsert { item, state } => {
                if let Some(row) = stage_three_row(state)? {
                    let identity = match (&row.entity, &row.template) {
                        (Some((entity_id, patient_id)), None) => StageThreeIdentity::PatientOwned {
                            entity_id,
                            patient_id,
                        },
                        (None, Some((template_id, template_version))) => {
                            StageThreeIdentity::Template {
                                template_id,
                                template_version: *template_version,
                            }
                        }
                        _ => return Err(invalid()),
                    };
                    return upsert_stage_three(
                        tx,
                        scope,
                        row.view,
                        identity,
                        &row.parents,
                        &row.state,
                        row.version,
                    )
                    .map_err(|_| invalid());
                }

                if let Some((entity_id, patient_id, section, state, version)) = canonical(state)? {
                    let entity_type: EntityType =
                        serde_json::from_value(Value::String(item.entity_type.clone()))
                            .map_err(|_| invalid())?;
                    let table = table(entity_type).ok_or_else(invalid)?;

                    super::outbound::upsert_accepted(
                        tx,
                        scope,
                        table,
                        &entity_id,
                        &patient_id,
                        section.as_deref(),
                        &state,
                        version,
                    )
                    .map_err(|_| invalid())?;
                }
            }
            RemoteChange::Remove { entity_type, key } => {
                let entity_type_string = entity_type.as_str();

                if let Some(view) = stage_three_view(entity_type_string) {
                    let identity = if entity_type_string == "specialty_template" {
                        let object = key.as_object().ok_or_else(invalid)?;
                        StageThreeIdentity::Template {
                            template_id: object
                                .get("templateId")
                                .and_then(Value::as_str)
                                .ok_or_else(invalid)?,
                            template_version: object
                                .get("version")
                                .and_then(Value::as_i64)
                                .ok_or_else(invalid)?,
                        }
                    } else {
                        StageThreeIdentity::PatientOwned {
                            entity_id: key.as_str().ok_or_else(invalid)?,
                            patient_id: "",
                        }
                    };

                    if matches!(
                        entity_type_string,
                        "pediatric_adolescent_assessment"
                            | "encounter_diagnosis"
                            | "clinical_encounter_addendum"
                    ) && let StageThreeIdentity::PatientOwned { entity_id, .. } = identity
                    {
                        purge_clinical_local_entity(tx, scope, entity_type_string, entity_id)
                            .map_err(|_| invalid())?;
                    }
                    return remove_stage_three(tx, scope, view, identity).map_err(|_| invalid());
                }

                if let Some(table) = table(*entity_type) {
                    if *entity_type == EntityType::PatientClinicalSectionReview {
                        let patient = key["patientId"].as_str().ok_or_else(invalid)?;
                        let section = key["section"].as_str().ok_or_else(invalid)?;
                        tx.execute("DELETE FROM clinical_section_review_view WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND patient_id=?4 AND section=?5",rusqlite::params![scope.account_id.as_str(),scope.user_id.as_str(),scope.device_id.as_str(),patient,section]).map_err(|_|invalid())?;
                    } else {
                        let id = key.as_str().ok_or_else(invalid)?;
                        tx.execute(&format!("DELETE FROM {table} WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND entity_id=?4"),rusqlite::params![scope.account_id.as_str(),scope.user_id.as_str(),scope.device_id.as_str(),id]).map_err(|_|invalid())?;
                        // AUD-04 (LOPNNA): purge local intention rows when server removes a confidentialized encounter/note.
                        if matches!(
                            *entity_type,
                            EntityType::ClinicalEncounter | EntityType::PatientNote
                        ) {
                            purge_clinical_local_entity(tx, scope, entity_type_string, id)
                                .map_err(|_| invalid())?;
                        }
                    }
                }
            }
        }

        Ok(())
    }
}
