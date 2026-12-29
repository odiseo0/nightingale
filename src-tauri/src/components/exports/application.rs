use super::csv::{PATIENTS_CSV_HEADERS, format_csv_rows};
use super::domain::{
    ExportError, ExportOrigin, ExportPatientClinicalCounts, ExportPatientClinicalJsonOutput,
    ExportPatientsCsvOutput, Result,
};
use crate::components::{
    clinical_documents::repository::SqliteClinicalDocumentRepository,
    clinical_records::application::ClinicalRecords,
    identity::domain::{AccessRole, AccessStatus, AccountAccess},
    patients::adapters::outbound as patients_outbound,
};
use crate::shared_kernel::{Clock, id::canonical_uuid_v7};
use rusqlite::Connection;
use serde_json::{Value, json};

pub fn require_owner_export(access: &AccountAccess) -> Result<()> {
    if access.status != AccessStatus::Active || access.role != AccessRole::Owner {
        return Err(ExportError::permission_denied());
    }
    Ok(())
}

pub fn build_local_patients_csv(
    connection: &Connection,
    access: &AccountAccess,
    clock: &impl Clock,
) -> Result<ExportPatientsCsvOutput> {
    require_owner_export(access)?;
    let patients = patients_outbound::export_all_patient_rows(connection, &access.context)
        .map_err(|e| ExportError::new(&e.code, &e.message))?;
    let mut rows: Vec<Vec<String>> = Vec::with_capacity(patients.len() + 1);
    rows.push(
        PATIENTS_CSV_HEADERS
            .iter()
            .map(|header| (*header).to_owned())
            .collect(),
    );
    for profile in &patients {
        let formatted_identifiers = profile
            .identifiers
            .iter()
            .map(|item| {
                format!(
                    "{}:{}:{}",
                    item.document_type, item.issuing_country, item.document_number
                )
            })
            .collect::<Vec<_>>()
            .join("; ");
        rows.push(vec![
            profile.patient_id.clone(),
            profile.medical_record_number.clone().unwrap_or_default(),
            profile.full_name.clone().unwrap_or_default(),
            profile.birth_date.clone().unwrap_or_default(),
            profile.phone_code.clone().unwrap_or_default(),
            profile.phone.clone().unwrap_or_default(),
            profile.home_address.clone().unwrap_or_default(),
            profile.status.clone(),
            profile.completion_status.clone(),
            profile.identification_basis.clone().unwrap_or_default(),
            formatted_identifiers,
            profile.created_at.clone().unwrap_or_default(),
            profile.updated_at.clone().unwrap_or_default(),
        ]);
    }
    let exported_at = chrono::DateTime::<chrono::Utc>::from(clock.now())
        .to_rfc3339_opts(chrono::SecondsFormat::Secs, true);
    let content = format_csv_rows(&rows);
    Ok(ExportPatientsCsvOutput {
        filename: format!("patients-{}.csv", access.context.account_id.as_str()),
        content,
        origin: ExportOrigin::LocalOffline,
        row_count: patients.len(),
        exported_at,
    })
}

pub fn build_local_patient_clinical_json(
    connection: &mut Connection,
    access: &AccountAccess,
    patient_id: &str,
    include_entered_in_error: bool,
    clock: &impl Clock,
) -> Result<ExportPatientClinicalJsonOutput> {
    require_owner_export(access)?;
    canonical_uuid_v7(patient_id)
        .map_err(|_| ExportError::validation("identificador de paciente inválido"))?;

    let admin = patients_outbound::export_patient_admin(connection, &access.context, patient_id)
        .map_err(|e| ExportError::new(&e.code, &e.message))?
        .ok_or_else(|| ExportError::new("NOT_FOUND", "paciente no encontrado en esta cuenta"))?;

    let exported_at = chrono::DateTime::<chrono::Utc>::from(clock.now())
        .to_rfc3339_opts(chrono::SecondsFormat::Secs, true);

    let clinical = {
        let records = ClinicalRecords { connection, access };
        records
            .export_patient_clinical(patient_id, include_entered_in_error, &exported_at)
            .map_err(|e| ExportError::new(&e.code, &e.message))?
    };

    let clinical_documents = SqliteClinicalDocumentRepository::export_patient_documents(
        connection,
        &access.context,
        patient_id,
        include_entered_in_error,
    )
    .map_err(|e| ExportError::new(&e.code, &e.message))?;

    let counts = ExportPatientClinicalCounts {
        encounters: clinical.encounters.len(),
        diagnoses: clinical.encounter_diagnoses.len(),
        addenda: clinical.encounter_addenda.len(),
        documents: clinical_documents.len(),
        attachments: clinical.report_attachments.len(),
    };

    let mut map = serde_json::Map::with_capacity(42);
    let mut put = |key: &str, value: Value| {
        map.insert(key.to_owned(), value);
    };
    put("exportVersion", json!(1));
    put("exportedAt", json!(exported_at));
    put("accountId", json!(access.context.account_id.as_str()));
    put("patientId", json!(patient_id));
    put("includeEnteredInError", json!(include_entered_in_error));
    put("patient", admin.patient);
    put("identifiers", json!(admin.identifiers));
    put("contacts", json!(admin.contacts));
    put("contactRelationships", json!(admin.contact_relationships));
    put("clinicalProfile", clinical.clinical_profile);
    put("sectionReviews", json!(clinical.section_reviews));
    put("conditions", json!(clinical.conditions));
    put("allergies", json!(clinical.allergies));
    put("antecedents", json!(clinical.antecedents));
    put("encounters", json!(clinical.encounters));
    put("encounterDiagnoses", json!(clinical.encounter_diagnoses));
    put("encounterAddenda", json!(clinical.encounter_addenda));
    put("notes", json!(clinical.notes));
    put("measurements", json!(clinical.measurements));
    put("immunizations", json!(clinical.immunizations));
    put(
        "generalPhysicalExams",
        json!(clinical.general_physical_exams),
    );
    put(
        "pediatricPhysicalExams",
        json!(clinical.pediatric_physical_exams),
    );
    put(
        "pediatricDevelopmentAssessments",
        json!(clinical.pediatric_development_assessments),
    );
    put("pediatricScreenings", json!(clinical.pediatric_screenings));
    put(
        "pediatricAdolescentAssessments",
        json!(clinical.pediatric_adolescent_assessments),
    );
    put("declaredMedications", json!(clinical.declared_medications));
    put("carePlans", json!(clinical.care_plans));
    put("carePlanGoals", json!(clinical.care_plan_goals));
    put("carePlanActions", json!(clinical.care_plan_actions));
    put("carePlanReviews", json!(clinical.care_plan_reviews));
    put("diagnosticReports", json!(clinical.diagnostic_reports));
    put(
        "diagnosticReportResults",
        json!(clinical.diagnostic_report_results),
    );
    put("reportAttachments", json!(clinical.report_attachments));
    put("clinicalDocuments", json!(clinical_documents));
    put("specialtyTemplates", json!(clinical.specialty_templates));
    put("specialtyRecords", json!(clinical.specialty_records));
    put("dentalFindings", json!(clinical.dental_findings));
    put("dentalTreatments", json!(clinical.dental_treatments));
    put(
        "dentalPeriodontalCharts",
        json!(clinical.dental_periodontal_charts),
    );
    put("dentalSessionNotes", json!(clinical.dental_session_notes));
    put("dentalLabOrders", json!(clinical.dental_lab_orders));
    put(
        "pediatricDentalPreventiveRecords",
        json!(clinical.pediatric_dental_preventive_records),
    );
    let payload = Value::Object(map);
    let content = serde_json::to_string_pretty(&payload)
        .map_err(|_| ExportError::internal("no se pudo serializar la exportación JSON"))?;
    Ok(ExportPatientClinicalJsonOutput {
        filename: format!("patient-{patient_id}.json"),
        content,
        origin: ExportOrigin::LocalOffline,
        exported_at,
        counts,
    })
}

pub fn counts_from_export_json(parsed: &Value) -> ExportPatientClinicalCounts {
    let len = |key: &str| {
        parsed
            .get(key)
            .and_then(Value::as_array)
            .map_or(0, Vec::len)
    };
    ExportPatientClinicalCounts {
        encounters: len("encounters"),
        diagnoses: len("encounterDiagnoses"),
        addenda: len("encounterAddenda"),
        documents: len("clinicalDocuments"),
        attachments: len("reportAttachments"),
    }
}
