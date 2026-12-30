use super::super::application::Section;
use super::super::domain::ClinicalError;
use super::online::{CareChildKind, ClinicalOnline};
use crate::components::identity::desktop::{DesktopSession, credential};
use crate::components::identity::repository::{AccessStore, SqliteAccessStore};
use crate::platform::{config::APIConfig, http::APITransport};
use rusqlite::Connection;
use serde::Deserialize;
use serde_json::Value;
use std::sync::Mutex;
use tauri::{AppHandle, Manager};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RemoteRequest {
    pub patient_id: String,
    pub entity_id: Option<String>,
    pub record_status: Option<Value>,
    pub review_status: Option<Value>,
    pub source_type: Option<Value>,
    pub plan_id: Option<String>,
    pub template_id: Option<String>,
    pub template_status: Option<Value>,
    pub tooth_fdi: Option<i64>,
    pub finding_kind: Option<Value>,
    pub finding_status: Option<Value>,
    pub kind: Option<Value>,
    pub indicator: Option<Value>,
    #[serde(default)]
    pub include_reference_bands: Option<bool>,
    #[serde(default)]
    pub reference_code: Option<String>,
    #[serde(default)]
    pub schedule_profile: Option<String>,
    pub page: Option<i64>,
    pub shows: Option<i64>,
}

enum Query {
    History(Section, String),
    MedicationList {
        record_status: Option<Value>,
        review_status: Option<Value>,
        source_type: Option<Value>,
        page: i64,
        shows: i64,
    },
    CarePlanList {
        page: i64,
        shows: i64,
    },
    CarePlanHistory {
        plan: String,
    },
    CareChildList {
        plan: String,
        child: CareChildKind,
        page: i64,
        shows: i64,
    },
    CareChildDetail {
        plan: String,
        child: CareChildKind,
        id: String,
    },
    CareChildHistory {
        plan: String,
        child: CareChildKind,
        id: String,
    },
    ReportList {
        page: i64,
        shows: i64,
    },
    ReportResults {
        report: String,
        page: i64,
        shows: i64,
    },
    AttachmentMetadata {
        attachment: String,
    },
    SpecialtyTemplateList {
        page: i64,
        shows: i64,
        template_status: Option<Value>,
    },
    SpecialtyTemplateDetail {
        template: String,
    },
    SpecialtyTemplateHistory {
        template: String,
    },
    SpecialtyRecordList {
        page: i64,
        shows: i64,
        template_id: Option<String>,
    },
    SpecialtyRecordDetail {
        record: String,
    },
    SpecialtyRecordHistory {
        record: String,
    },
    DentalFindingList {
        page: i64,
        shows: i64,
        tooth_fdi: Option<i64>,
        finding_kind: Option<Value>,
        finding_status: Option<Value>,
        record_status: Option<Value>,
    },
    DentalFindingDetail {
        finding: String,
    },
    DentalFindingHistory {
        finding: String,
    },
    DentalTreatmentList {
        finding: String,
        page: i64,
        shows: i64,
    },
    DentalTreatmentDetail {
        treatment: String,
    },
    DentalTreatmentHistory {
        treatment: String,
    },
    MeasurementSeries {
        kind: super::super::analytics::MeasurementKind,
        page: i64,
        shows: i64,
    },
    Growth {
        indicator: super::super::analytics::GrowthIndicator,
        include_reference_bands: bool,
        reference_code: Option<String>,
    },
    PediatricVitals,
    ImmunizationScheduleEvaluation {
        schedule_profile: Option<String>,
    },
    PediatricDevelopmentHistory {
        assessment: String,
    },
    PediatricScreeningHistory {
        screening: String,
    },
    PediatricPhysicalExamHistory {
        exam: String,
    },
    PediatricAdolescentHistory {
        assessment: String,
    },
    BirthChanges,
    LastVisit,
    Summary,
    Integrated,
}

fn remote_error(error: crate::platform::http::APIFailure) -> ClinicalError {
    let code = serde_json::to_value(error.code)
        .ok()
        .and_then(|v| v.as_str().map(str::to_owned))
        .unwrap_or_else(|| "TEMPORARY_FAILURE".into());

    ClinicalError::new(&code, "no se pudo completar la consulta clínica remota")
}

async fn execute(app: AppHandle, patient: String, query: Query) -> Result<Value, ClinicalError> {
    let session = app.state::<DesktopSession>();
    let _gate = session.gate.read().await;
    let database = app.state::<Mutex<Connection>>();
    let config = APIConfig::from_environment()
        .map_err(|_| ClinicalError::new("SERVICE_UNAVAILABLE", "configure Nightingale API"))?;
    let credential = credential(&config, &database).map_err(|_| {
        ClinicalError::new(
            "AUTHENTICATION_REQUIRED",
            "inicie sesión con un dispositivo autorizado",
        )
    })?;
    let access = {
        let connection = database
            .lock()
            .map_err(|_| ClinicalError::new("INTERNAL_ERROR", "base local no disponible"))?;
        let account = SqliteAccessStore
            .context(&connection)
            .map_err(|_| ClinicalError::new("INTERNAL_ERROR", "base local no disponible"))?
            .and_then(|context| context.selected_account_id)
            .ok_or_else(|| ClinicalError::new("AUTHENTICATION_REQUIRED", "elija una cuenta"))?;
        SqliteAccessStore
            .access(
                &connection,
                &account,
                &credential.user_id,
                &credential.device_id,
            )
            .map_err(|_| ClinicalError::new("INTERNAL_ERROR", "base local no disponible"))?
            .ok_or_else(|| ClinicalError::new("PERMISSION_DENIED", "acceso local no disponible"))?
    };
    let http = APITransport::new(config).map_err(remote_error)?;
    let online = ClinicalOnline {
        http: &http,
        token: &credential.token,
        access: &access,
    };

    match query {
        Query::History(section, id) => online.history(section, &patient, &id).await,
        Query::MedicationList {
            record_status,
            review_status,
            source_type,
            page,
            shows,
        } => {
            online
                .declared_medication_list(
                    &patient,
                    record_status,
                    review_status,
                    source_type,
                    page,
                    shows,
                )
                .await
        }
        Query::CarePlanList { page, shows } => online.care_plan_list(&patient, page, shows).await,
        Query::CarePlanHistory { plan } => online.care_plan_history(&patient, &plan).await,
        Query::CareChildList {
            plan,
            child,
            page,
            shows,
        } => {
            online
                .care_child_list(&patient, &plan, child, page, shows)
                .await
        }
        Query::CareChildDetail { plan, child, id } => {
            online.care_child_detail(&patient, &plan, child, &id).await
        }
        Query::CareChildHistory { plan, child, id } => {
            online.care_child_history(&patient, &plan, child, &id).await
        }
        Query::ReportList { page, shows } => {
            online.diagnostic_report_list(&patient, page, shows).await
        }
        Query::ReportResults {
            report,
            page,
            shows,
        } => online.report_results(&patient, &report, page, shows).await,
        Query::AttachmentMetadata { attachment } => {
            online.attachment_metadata(&patient, &attachment).await
        }
        Query::SpecialtyTemplateList {
            page,
            shows,
            template_status,
        } => {
            online
                .specialty_template_list(page, shows, template_status)
                .await
        }
        Query::SpecialtyTemplateDetail { template } => {
            online.specialty_template_detail(&template).await
        }
        Query::SpecialtyTemplateHistory { template } => {
            online.specialty_template_history(&template).await
        }
        Query::SpecialtyRecordList {
            page,
            shows,
            template_id,
        } => {
            online
                .specialty_record_list(&patient, page, shows, template_id.as_deref())
                .await
        }
        Query::SpecialtyRecordDetail { record } => {
            online.specialty_record_detail(&patient, &record).await
        }
        Query::SpecialtyRecordHistory { record } => {
            online.specialty_record_history(&patient, &record).await
        }
        Query::DentalFindingList {
            page,
            shows,
            tooth_fdi,
            finding_kind,
            finding_status,
            record_status,
        } => {
            online
                .dental_finding_list(
                    &patient,
                    page,
                    shows,
                    tooth_fdi,
                    finding_kind,
                    finding_status,
                    record_status,
                )
                .await
        }
        Query::DentalFindingDetail { finding } => {
            online.dental_finding_detail(&patient, &finding).await
        }
        Query::DentalFindingHistory { finding } => {
            online.dental_finding_history(&patient, &finding).await
        }
        Query::DentalTreatmentList {
            finding,
            page,
            shows,
        } => {
            online
                .dental_treatment_list(&patient, &finding, page, shows)
                .await
        }
        Query::DentalTreatmentDetail { treatment } => {
            online.dental_treatment_detail(&patient, &treatment).await
        }
        Query::DentalTreatmentHistory { treatment } => {
            online.dental_treatment_history(&patient, &treatment).await
        }
        Query::MeasurementSeries { kind, page, shows } => {
            online.measurement_series(&patient, kind, page, shows).await
        }
        Query::Growth {
            indicator,
            include_reference_bands,
            reference_code,
        } => {
            online
                .growth(
                    &patient,
                    indicator,
                    include_reference_bands,
                    reference_code.as_deref(),
                )
                .await
        }
        Query::PediatricVitals => online.pediatric_vitals(&patient).await,
        Query::ImmunizationScheduleEvaluation { schedule_profile } => {
            online
                .immunization_schedule_evaluation(&patient, schedule_profile.as_deref())
                .await
        }
        Query::PediatricDevelopmentHistory { assessment } => {
            online
                .pediatric_development_history(&patient, &assessment)
                .await
        }
        Query::PediatricScreeningHistory { screening } => {
            online
                .pediatric_screening_history(&patient, &screening)
                .await
        }
        Query::PediatricPhysicalExamHistory { exam } => {
            online.pediatric_physical_exam_history(&patient, &exam).await
        }
        Query::PediatricAdolescentHistory { assessment } => {
            online
                .pediatric_adolescent_history(&patient, &assessment)
                .await
        }
        Query::BirthChanges => online.birth_date_changes(&patient).await,
        Query::LastVisit => online.last_visit(&patient).await,
        Query::Summary => online.measurement_summary(&patient).await,
        Query::Integrated => online.clinical_history(&patient).await,
    }
    .map_err(remote_error)
}

macro_rules! history {
    ($name:ident,$section:expr) => {
        #[tauri::command]
        pub async fn $name(app: AppHandle, request: RemoteRequest) -> Result<Value, ClinicalError> {
            execute(
                app,
                request.patient_id,
                Query::History(
                    $section,
                    request.entity_id.ok_or_else(ClinicalError::validation)?,
                ),
            )
            .await
        }
    };
}
history!(clinical_get_remote_condition_history, Section::Conditions);
history!(clinical_get_remote_allergy_history, Section::Allergies);
history!(clinical_get_remote_encounter_history, Section::Encounters);
history!(clinical_get_remote_note_history, Section::Notes);
history!(clinical_get_remote_antecedent_history, Section::Antecedents);
history!(
    clinical_get_remote_measurement_history,
    Section::Measurements
);
history!(
    clinical_get_remote_immunization_history,
    Section::Immunizations
);
history!(
    clinical_get_remote_declared_medication_history,
    Section::DeclaredMedications
);

#[tauri::command]
pub async fn clinical_get_remote_declared_medications(
    app: AppHandle,
    request: RemoteRequest,
) -> Result<Value, ClinicalError> {
    execute(
        app,
        request.patient_id,
        Query::MedicationList {
            record_status: request.record_status,
            review_status: request.review_status,
            source_type: request.source_type,
            page: request.page.unwrap_or(1),
            shows: request.shows.unwrap_or(100),
        },
    )
    .await
}

#[tauri::command]
pub async fn clinical_get_remote_profile_history(
    app: AppHandle,
    request: RemoteRequest,
) -> Result<Value, ClinicalError> {
    execute(
        app,
        request.patient_id.clone(),
        Query::History(Section::Profile, request.patient_id),
    )
    .await
}

#[tauri::command]
pub async fn clinical_get_remote_birth_date_changes(
    app: AppHandle,
    request: RemoteRequest,
) -> Result<Value, ClinicalError> {
    execute(app, request.patient_id, Query::BirthChanges).await
}

#[tauri::command]
pub async fn clinical_get_remote_last_visit(
    app: AppHandle,
    request: RemoteRequest,
) -> Result<Value, ClinicalError> {
    execute(app, request.patient_id, Query::LastVisit).await
}

#[tauri::command]
pub async fn clinical_get_remote_measurement_summary(
    app: AppHandle,
    request: RemoteRequest,
) -> Result<Value, ClinicalError> {
    execute(app, request.patient_id, Query::Summary).await
}

#[tauri::command]
pub async fn clinical_get_remote_clinical_history(
    app: AppHandle,
    request: RemoteRequest,
) -> Result<Value, ClinicalError> {
    execute(app, request.patient_id, Query::Integrated).await
}

fn plan(request: &RemoteRequest) -> Result<String, ClinicalError> {
    request
        .plan_id
        .clone()
        .ok_or_else(ClinicalError::validation)
}

#[tauri::command]
pub async fn clinical_get_remote_care_plans(
    app: AppHandle,
    request: RemoteRequest,
) -> Result<Value, ClinicalError> {
    execute(
        app,
        request.patient_id,
        Query::CarePlanList {
            page: request.page.unwrap_or(1),
            shows: request.shows.unwrap_or(100),
        },
    )
    .await
}

#[tauri::command]
pub async fn clinical_get_remote_care_plan_history(
    app: AppHandle,
    request: RemoteRequest,
) -> Result<Value, ClinicalError> {
    let plan = plan(&request)?;
    execute(app, request.patient_id, Query::CarePlanHistory { plan }).await
}

macro_rules! care_child_remote {
    ($list:ident, $detail:ident, $history:ident,$child:expr) => {
        #[tauri::command]
        pub async fn $list(app: AppHandle, request: RemoteRequest) -> Result<Value, ClinicalError> {
            let plan = plan(&request)?;
            execute(
                app,
                request.patient_id,
                Query::CareChildList {
                    plan,
                    child: $child,
                    page: request.page.unwrap_or(1),
                    shows: request.shows.unwrap_or(100),
                },
            )
            .await
        }

        #[tauri::command]
        pub async fn $detail(
            app: AppHandle,
            request: RemoteRequest,
        ) -> Result<Value, ClinicalError> {
            let plan = plan(&request)?;
            let id = request.entity_id.ok_or_else(ClinicalError::validation)?;
            execute(
                app,
                request.patient_id,
                Query::CareChildDetail {
                    plan,
                    child: $child,
                    id,
                },
            )
            .await
        }

        #[tauri::command]
        pub async fn $history(
            app: AppHandle,
            request: RemoteRequest,
        ) -> Result<Value, ClinicalError> {
            let plan = plan(&request)?;
            let id = request.entity_id.ok_or_else(ClinicalError::validation)?;
            execute(
                app,
                request.patient_id,
                Query::CareChildHistory {
                    plan,
                    child: $child,
                    id,
                },
            )
            .await
        }
    };
}

care_child_remote!(
    clinical_get_remote_care_plan_goals,
    clinical_get_remote_care_plan_goal,
    clinical_get_remote_care_plan_goal_history,
    CareChildKind::Goal
);
care_child_remote!(
    clinical_get_remote_care_plan_actions,
    clinical_get_remote_care_plan_action,
    clinical_get_remote_care_plan_action_history,
    CareChildKind::Action
);
care_child_remote!(
    clinical_get_remote_care_plan_reviews,
    clinical_get_remote_care_plan_review,
    clinical_get_remote_care_plan_review_history,
    CareChildKind::Review
);

#[tauri::command]
pub async fn clinical_get_remote_diagnostic_reports(
    app: AppHandle,
    request: RemoteRequest,
) -> Result<Value, ClinicalError> {
    execute(
        app,
        request.patient_id,
        Query::ReportList {
            page: request.page.unwrap_or(1),
            shows: request.shows.unwrap_or(100),
        },
    )
    .await
}

#[tauri::command]
pub async fn clinical_get_remote_diagnostic_report_results(
    app: AppHandle,
    request: RemoteRequest,
) -> Result<Value, ClinicalError> {
    let report = request.entity_id.ok_or_else(ClinicalError::validation)?;
    execute(
        app,
        request.patient_id,
        Query::ReportResults {
            report,
            page: request.page.unwrap_or(1),
            shows: request.shows.unwrap_or(100),
        },
    )
    .await
}

#[tauri::command]
pub async fn clinical_get_remote_report_attachment(
    app: AppHandle,
    request: RemoteRequest,
) -> Result<Value, ClinicalError> {
    let attachment = request.entity_id.ok_or_else(ClinicalError::validation)?;
    execute(
        app,
        request.patient_id,
        Query::AttachmentMetadata { attachment },
    )
    .await
}

/// Bounded attachment download: authorize, read local metadata, reauthorize,
/// download bytes, verify length and SHA-256, and return bytes plus the
/// permitted metadata. No Blob, file picker, cache, or persistent storage.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AttachmentContentDto {
    pub bytes: Vec<u8>,
    pub content_type: Option<String>,
    pub file_name: String,
    pub byte_size: i64,
    pub sha256: String,
}

#[tauri::command]
pub async fn clinical_download_report_attachment_content(
    app: AppHandle,
    request: RemoteRequest,
) -> Result<AttachmentContentDto, ClinicalError> {
    let attachment = request.entity_id.ok_or_else(ClinicalError::validation)?;
    crate::shared_kernel::id::canonical_uuid_v7(&attachment)
        .map_err(|_| ClinicalError::validation())?;
    let session = app.state::<DesktopSession>();
    let _gate = session.gate.read().await;
    let database = app.state::<Mutex<Connection>>();
    let config = APIConfig::from_environment()
        .map_err(|_| ClinicalError::new("SERVICE_UNAVAILABLE", "configure Nightingale API"))?;
    let credential = credential(&config, &database).map_err(|_| {
        ClinicalError::new(
            "AUTHENTICATION_REQUIRED",
            "inicie sesión con un dispositivo autorizado",
        )
    })?;
    let access = {
        let connection = database
            .lock()
            .map_err(|_| ClinicalError::new("INTERNAL_ERROR", "base local no disponible"))?;
        let account = SqliteAccessStore
            .context(&connection)
            .map_err(|_| ClinicalError::new("INTERNAL_ERROR", "base local no disponible"))?
            .and_then(|context| context.selected_account_id)
            .ok_or_else(|| ClinicalError::new("AUTHENTICATION_REQUIRED", "elija una cuenta"))?;
        SqliteAccessStore
            .access(
                &connection,
                &account,
                &credential.user_id,
                &credential.device_id,
            )
            .map_err(|_| ClinicalError::new("INTERNAL_ERROR", "base local no disponible"))?
            .ok_or_else(|| ClinicalError::new("PERMISSION_DENIED", "acceso local no disponible"))?
    };
    if access.status != crate::components::identity::domain::AccessStatus::Active
        || access
            .clinical_level(crate::components::identity::domain::ClinicalSection::DiagnosticReports)
            == crate::components::identity::domain::ClinicalLevel::None
    {
        return Err(ClinicalError::new(
            "PERMISSION_DENIED",
            "no tiene permiso para esta sección clínica",
        ));
    }

    // Local metadata (never bytes) must exist so the download can be verified.
    let metadata: serde_json::Value = {
        let connection = database
            .lock()
            .map_err(|_| ClinicalError::new("INTERNAL_ERROR", "base local no disponible"))?;
        let accepted = crate::components::clinical_records::adapters::outbound::accepted(
            &connection,
            &access.context,
            "clinical_report_attachment_view",
            &attachment,
        )
        .map_err(|_| ClinicalError::new("INTERNAL_ERROR", "base local no disponible"))?
        .ok_or_else(|| ClinicalError::new("NOT_FOUND", "adjunto no disponible"))?;
        accepted.state
    };
    let file_name = metadata["fileName"]
        .as_str()
        .ok_or_else(ClinicalError::validation)?
        .to_owned();
    let byte_size = metadata["byteSize"]
        .as_i64()
        .ok_or_else(ClinicalError::validation)?;
    let sha256 = metadata["sha256"]
        .as_str()
        .ok_or_else(ClinicalError::validation)?
        .to_owned();

    let http = APITransport::for_large_transfer(config)
        .map_err(remote_error)?
        .with_response_limit(crate::components::storage::blobs::MAX_BLOB_BYTES);
    let online = ClinicalOnline {
        http: &http,
        token: &credential.token,
        access: &access,
    };
    let content = online
        .download_attachment_content(&request.patient_id, &attachment)
        .await
        .map_err(remote_error)?;

    if content.bytes.len() as i64 != byte_size {
        return Err(ClinicalError::new(
            "INVALID_RESPONSE",
            "el contenido no coincide con los metadatos",
        ));
    }
    use sha2::{Digest, Sha256};
    if format!("{:x}", Sha256::digest(&content.bytes)) != sha256 {
        return Err(ClinicalError::new(
            "INVALID_RESPONSE",
            "la huella del contenido no coincide",
        ));
    }

    Ok(AttachmentContentDto {
        bytes: content.bytes,
        content_type: content.content_type,
        file_name,
        byte_size,
        sha256,
    })
}

/// Account-scoped template remote queries: no patient segment exists in these
/// contract routes, so `execute` receives an empty patient placeholder.
#[tauri::command]
pub async fn clinical_get_remote_specialty_templates(
    app: AppHandle,
    request: RemoteRequest,
) -> Result<Value, ClinicalError> {
    execute(
        app,
        String::new(),
        Query::SpecialtyTemplateList {
            page: request.page.unwrap_or(1),
            shows: request.shows.unwrap_or(100),
            template_status: request.template_status,
        },
    )
    .await
}

#[tauri::command]
pub async fn clinical_get_remote_specialty_template(
    app: AppHandle,
    request: RemoteRequest,
) -> Result<Value, ClinicalError> {
    let template = request
        .template_id
        .clone()
        .or(request.entity_id.clone())
        .ok_or_else(ClinicalError::validation)?;
    execute(
        app,
        String::new(),
        Query::SpecialtyTemplateDetail { template },
    )
    .await
}

#[tauri::command]
pub async fn clinical_get_remote_specialty_template_history(
    app: AppHandle,
    request: RemoteRequest,
) -> Result<Value, ClinicalError> {
    let template = request
        .template_id
        .clone()
        .or(request.entity_id.clone())
        .ok_or_else(ClinicalError::validation)?;
    execute(
        app,
        String::new(),
        Query::SpecialtyTemplateHistory { template },
    )
    .await
}

#[tauri::command]
pub async fn clinical_get_remote_specialty_records(
    app: AppHandle,
    request: RemoteRequest,
) -> Result<Value, ClinicalError> {
    execute(
        app,
        request.patient_id,
        Query::SpecialtyRecordList {
            page: request.page.unwrap_or(1),
            shows: request.shows.unwrap_or(100),
            template_id: request.template_id,
        },
    )
    .await
}

#[tauri::command]
pub async fn clinical_get_remote_specialty_record(
    app: AppHandle,
    request: RemoteRequest,
) -> Result<Value, ClinicalError> {
    let record = request.entity_id.ok_or_else(ClinicalError::validation)?;
    execute(
        app,
        request.patient_id,
        Query::SpecialtyRecordDetail { record },
    )
    .await
}

#[tauri::command]
pub async fn clinical_get_remote_specialty_record_history(
    app: AppHandle,
    request: RemoteRequest,
) -> Result<Value, ClinicalError> {
    let record = request.entity_id.ok_or_else(ClinicalError::validation)?;
    execute(
        app,
        request.patient_id,
        Query::SpecialtyRecordHistory { record },
    )
    .await
}

#[tauri::command]
pub async fn clinical_get_remote_dental_findings(
    app: AppHandle,
    request: RemoteRequest,
) -> Result<Value, ClinicalError> {
    execute(
        app,
        request.patient_id,
        Query::DentalFindingList {
            page: request.page.unwrap_or(1),
            shows: request.shows.unwrap_or(100),
            tooth_fdi: request.tooth_fdi,
            finding_kind: request.finding_kind,
            finding_status: request.finding_status,
            record_status: request.record_status,
        },
    )
    .await
}

#[tauri::command]
pub async fn clinical_get_remote_dental_finding(
    app: AppHandle,
    request: RemoteRequest,
) -> Result<Value, ClinicalError> {
    let finding = request.entity_id.ok_or_else(ClinicalError::validation)?;
    execute(
        app,
        request.patient_id,
        Query::DentalFindingDetail { finding },
    )
    .await
}

#[tauri::command]
pub async fn clinical_get_remote_dental_finding_history(
    app: AppHandle,
    request: RemoteRequest,
) -> Result<Value, ClinicalError> {
    let finding = request.entity_id.ok_or_else(ClinicalError::validation)?;
    execute(
        app,
        request.patient_id,
        Query::DentalFindingHistory { finding },
    )
    .await
}

#[tauri::command]
pub async fn clinical_get_remote_dental_treatments(
    app: AppHandle,
    request: RemoteRequest,
) -> Result<Value, ClinicalError> {
    let finding = request
        .plan_id
        .clone()
        .ok_or_else(ClinicalError::validation)?;
    execute(
        app,
        request.patient_id,
        Query::DentalTreatmentList {
            finding,
            page: request.page.unwrap_or(1),
            shows: request.shows.unwrap_or(100),
        },
    )
    .await
}

#[tauri::command]
pub async fn clinical_get_remote_dental_treatment(
    app: AppHandle,
    request: RemoteRequest,
) -> Result<Value, ClinicalError> {
    let treatment = request.entity_id.ok_or_else(ClinicalError::validation)?;
    execute(
        app,
        request.patient_id,
        Query::DentalTreatmentDetail { treatment },
    )
    .await
}

#[tauri::command]
pub async fn clinical_get_remote_dental_treatment_history(
    app: AppHandle,
    request: RemoteRequest,
) -> Result<Value, ClinicalError> {
    let treatment = request.entity_id.ok_or_else(ClinicalError::validation)?;
    execute(
        app,
        request.patient_id,
        Query::DentalTreatmentHistory { treatment },
    )
    .await
}

/// Online-only individual measurement series. The response is validated
/// against the typed contract DTO before crossing IPC; nothing is persisted
/// and nothing is synthesized while offline.
#[tauri::command]
pub async fn clinical_get_measurement_series(
    app: AppHandle,
    request: RemoteRequest,
) -> Result<super::super::analytics::SeriesResponseDto, ClinicalError> {
    let kind = serde_json::from_value::<super::super::analytics::MeasurementKind>(
        request.kind.ok_or_else(ClinicalError::validation)?,
    )
    .map_err(|_| ClinicalError::validation())?;
    let value = execute(
        app,
        request.patient_id,
        Query::MeasurementSeries {
            kind,
            page: request.page.unwrap_or(1),
            shows: request.shows.unwrap_or(100),
        },
    )
    .await?;

    super::super::analytics::series_from_value(value)
}

/// Online-only individual growth with optional reference data. No percentile,
/// band, extrapolation, or WHO coverage is derived locally.
#[tauri::command]
pub async fn clinical_get_growth(
    app: AppHandle,
    request: RemoteRequest,
) -> Result<super::super::analytics::GrowthResponseDto, ClinicalError> {
    let indicator = serde_json::from_value::<super::super::analytics::GrowthIndicator>(
        request.indicator.ok_or_else(ClinicalError::validation)?,
    )
    .map_err(|_| ClinicalError::validation())?;
    let value = execute(
        app,
        request.patient_id,
        Query::Growth {
            indicator,
            include_reference_bands: request.include_reference_bands.unwrap_or(false),
            reference_code: request.reference_code,
        },
    )
    .await?;

    super::super::analytics::growth_from_value(value)
}

#[tauri::command]
pub async fn clinical_get_pediatric_vitals(
    app: AppHandle,
    request: RemoteRequest,
) -> Result<super::super::analytics::PediatricVitalsResponseDto, ClinicalError> {
    let value = execute(app, request.patient_id, Query::PediatricVitals).await?;
    super::super::analytics::pediatric_vitals_from_value(value)
}

#[tauri::command]
pub async fn clinical_evaluate_immunization_schedule(
    app: AppHandle,
    request: RemoteRequest,
) -> Result<
    super::super::immunization_rules::ImmunizationScheduleEvaluationResponseDto,
    ClinicalError,
> {
    let value = execute(
        app,
        request.patient_id,
        Query::ImmunizationScheduleEvaluation {
            schedule_profile: request.schedule_profile,
        },
    )
    .await?;
    super::super::immunization_rules::schedule_evaluation_from_value(value)
}

#[tauri::command]
pub async fn clinical_get_remote_pediatric_development_history(
    app: AppHandle,
    request: RemoteRequest,
) -> Result<Value, ClinicalError> {
    let assessment = request.entity_id.ok_or_else(ClinicalError::validation)?;
    execute(
        app,
        request.patient_id,
        Query::PediatricDevelopmentHistory { assessment },
    )
    .await
}

#[tauri::command]
pub async fn clinical_get_remote_pediatric_screening_history(
    app: AppHandle,
    request: RemoteRequest,
) -> Result<Value, ClinicalError> {
    let screening = request.entity_id.ok_or_else(ClinicalError::validation)?;
    execute(
        app,
        request.patient_id,
        Query::PediatricScreeningHistory { screening },
    )
    .await
}

#[tauri::command]
pub async fn clinical_get_remote_pediatric_physical_exam_history(
    app: AppHandle,
    request: RemoteRequest,
) -> Result<Value, ClinicalError> {
    let exam = request.entity_id.ok_or_else(ClinicalError::validation)?;
    execute(
        app,
        request.patient_id,
        Query::PediatricPhysicalExamHistory { exam },
    )
    .await
}

#[tauri::command]
pub async fn clinical_get_remote_pediatric_adolescent_history(
    app: AppHandle,
    request: RemoteRequest,
) -> Result<Value, ClinicalError> {
    let assessment = request.entity_id.ok_or_else(ClinicalError::validation)?;
    execute(
        app,
        request.patient_id,
        Query::PediatricAdolescentHistory { assessment },
    )
    .await
}
