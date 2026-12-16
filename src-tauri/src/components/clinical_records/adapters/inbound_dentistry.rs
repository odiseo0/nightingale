//! Dentistry IPC commands (T30): findings and treatments with FDI validation,
//! duplicate-active rejection, and resolve distinct from entered-in-error.
//! No odontogram or other UI is implied; these are specific typed commands.
use super::super::anesthetic_ceiling::{
    DentalAnestheticCeilingQuery, DentalAnestheticCeilingResult,
};
use super::super::application::{ClinicalRecords, EntityView, MutationOutcome};
use super::super::dental_sessions::{
    DentalBranch, LabClinicalStage, LabOrderStatus, NewDentalLabOrder, NewDentalSessionNote,
};
use super::super::dentistry::{
    DentalFindingKind, DentalFindingStatus, NewDentalFinding, NewDentalTreatment, OdontogramLayer,
};
use super::super::domain::{ClinicalError, RecordStatus};
use super::super::follow_up_suggestions::ClinicalFollowUpSuggestionsResponse;
use super::super::pediatric_preventive::{
    CariesRiskLevel, EruptionStage, NewPediatricDentalPreventiveRecord,
};
use super::super::periodontogram::{DentalPeriodontalComparison, NewDentalPeriodontalChart};
use super::super::systemic_crosscheck::{
    DentalSystemicCrossCheckQuery, DentalSystemicCrossCheckResult,
};
use super::inbound::{BaseDto, CreateRequest, EditRequest, EntityRequest, InvalidateRequest};
use crate::components::identity::repository::SqliteAccessStore;
use crate::shared_kernel::{SystemClock, UuidV7Generator};
use rusqlite::Connection;
use serde::Deserialize;
use std::sync::Mutex;
use tauri::State;

fn with<T>(
    connection: &State<Mutex<Connection>>,
    work: impl FnOnce(&mut ClinicalRecords) -> std::result::Result<T, ClinicalError>,
) -> std::result::Result<T, ClinicalError> {
    let mut connection = connection
        .lock()
        .map_err(|_| ClinicalError::new("INTERNAL_ERROR", "base local no disponible"))?;
    let access = SqliteAccessStore
        .selected_access(&connection)
        .map_err(super::super::application::local_error)?
        .ok_or_else(|| {
            ClinicalError::new(
                "AUTHENTICATION_REQUIRED",
                "inicie sesión y elija una cuenta",
            )
        })?;

    work(&mut ClinicalRecords {
        connection: &mut connection,
        access: &access,
    })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DentalFindingListRequest {
    pub patient_id: String,
    pub layer: Option<OdontogramLayer>,
    pub tooth_fdi: Option<i64>,
    pub finding_kind: Option<DentalFindingKind>,
    pub finding_status: Option<DentalFindingStatus>,
    pub record_status: Option<RecordStatus>,
}

#[tauri::command]
pub fn clinical_list_dental_findings(
    connection: State<Mutex<Connection>>,
    request: DentalFindingListRequest,
) -> std::result::Result<Vec<EntityView>, ClinicalError> {
    with(&connection, |records| {
        records.list_dental_findings(
            &request.patient_id,
            request.layer,
            request.tooth_fdi,
            request.finding_kind,
            request.finding_status,
            request.record_status,
        )
    })
}

#[tauri::command]
pub fn clinical_get_dental_finding(
    connection: State<Mutex<Connection>>,
    request: EntityRequest,
) -> std::result::Result<EntityView, ClinicalError> {
    let id = request.entity_id.ok_or_else(ClinicalError::validation)?;
    with(&connection, |records| records.dental_finding_view(&id))
}

#[tauri::command]
pub fn clinical_record_dental_finding(
    connection: State<Mutex<Connection>>,
    request: CreateRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    with(&connection, |records| {
        records.record_dental_finding(
            serde_json::from_value::<NewDentalFinding>(request.input)
                .map_err(|_| ClinicalError::validation())?,
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[tauri::command]
pub fn clinical_update_dental_finding(
    connection: State<Mutex<Connection>>,
    request: EditRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    with(&connection, |records| {
        records.update_dental_finding(
            &request.entity_id,
            request.base.base()?,
            request.patch,
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ResolveRequest {
    pub entity_id: String,
    pub base: BaseDto,
}

#[tauri::command]
pub fn clinical_resolve_dental_finding(
    connection: State<Mutex<Connection>>,
    request: ResolveRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    with(&connection, |records| {
        records.resolve_dental_finding(
            &request.entity_id,
            request.base.base()?,
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[tauri::command]
pub fn clinical_invalidate_dental_finding(
    connection: State<Mutex<Connection>>,
    request: InvalidateRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    with(&connection, |records| {
        records.invalidate_dental_finding(
            &request.entity_id,
            request.base.base()?,
            request.correction_reason,
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DentalTreatmentListRequest {
    pub patient_id: String,
    pub finding_id: String,
}

#[tauri::command]
pub fn clinical_list_dental_treatments(
    connection: State<Mutex<Connection>>,
    request: DentalTreatmentListRequest,
) -> std::result::Result<Vec<EntityView>, ClinicalError> {
    with(&connection, |records| {
        records.list_dental_treatments(&request.patient_id, &request.finding_id)
    })
}

#[tauri::command]
pub fn clinical_get_dental_treatment(
    connection: State<Mutex<Connection>>,
    request: EntityRequest,
) -> std::result::Result<EntityView, ClinicalError> {
    let id = request.entity_id.ok_or_else(ClinicalError::validation)?;
    with(&connection, |records| records.dental_treatment_view(&id))
}

#[tauri::command]
pub fn clinical_add_dental_treatment(
    connection: State<Mutex<Connection>>,
    request: CreateRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    with(&connection, |records| {
        records.add_dental_treatment(
            serde_json::from_value::<NewDentalTreatment>(request.input)
                .map_err(|_| ClinicalError::validation())?,
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[tauri::command]
pub fn clinical_update_dental_treatment(
    connection: State<Mutex<Connection>>,
    request: EditRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    with(&connection, |records| {
        records.update_dental_treatment(
            &request.entity_id,
            request.base.base()?,
            request.patch,
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[tauri::command]
pub fn clinical_invalidate_dental_treatment(
    connection: State<Mutex<Connection>>,
    request: InvalidateRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    with(&connection, |records| {
        records.invalidate_dental_treatment(
            &request.entity_id,
            request.base.base()?,
            request.correction_reason,
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PeriodontalChartListRequest {
    pub patient_id: String,
    pub record_status: Option<RecordStatus>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PeriodontalChartCompareRequest {
    pub patient_id: String,
    pub baseline_chart_id: String,
    pub current_chart_id: String,
}

#[tauri::command]
pub fn clinical_list_dental_periodontal_charts(
    connection: State<Mutex<Connection>>,
    request: PeriodontalChartListRequest,
) -> std::result::Result<Vec<EntityView>, ClinicalError> {
    with(&connection, |records| {
        records.list_dental_periodontal_charts(&request.patient_id, request.record_status)
    })
}

#[tauri::command]
pub fn clinical_get_dental_periodontal_chart(
    connection: State<Mutex<Connection>>,
    request: EntityRequest,
) -> std::result::Result<EntityView, ClinicalError> {
    let id = request.entity_id.ok_or_else(ClinicalError::validation)?;
    with(&connection, |records| {
        records.dental_periodontal_chart_view(&id)
    })
}

#[tauri::command]
pub fn clinical_record_dental_periodontal_chart(
    connection: State<Mutex<Connection>>,
    request: CreateRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    with(&connection, |records| {
        records.record_dental_periodontal_chart(
            serde_json::from_value::<NewDentalPeriodontalChart>(request.input)
                .map_err(|_| ClinicalError::validation())?,
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[tauri::command]
pub fn clinical_update_dental_periodontal_chart(
    connection: State<Mutex<Connection>>,
    request: EditRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    with(&connection, |records| {
        records.update_dental_periodontal_chart(
            &request.entity_id,
            request.base.base()?,
            request.patch,
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[tauri::command]
pub fn clinical_invalidate_dental_periodontal_chart(
    connection: State<Mutex<Connection>>,
    request: InvalidateRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    with(&connection, |records| {
        records.invalidate_dental_periodontal_chart(
            &request.entity_id,
            request.base.base()?,
            request.correction_reason,
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[tauri::command]
pub fn clinical_compare_dental_periodontal_charts(
    connection: State<Mutex<Connection>>,
    request: PeriodontalChartCompareRequest,
) -> std::result::Result<DentalPeriodontalComparison, ClinicalError> {
    with(&connection, |records| {
        records.compare_dental_periodontal_charts(
            &request.patient_id,
            &request.baseline_chart_id,
            &request.current_chart_id,
        )
    })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DentalSessionListRequest {
    pub patient_id: String,
    pub branch: Option<DentalBranch>,
    pub record_status: Option<RecordStatus>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DentalLabOrderListRequest {
    pub patient_id: String,
    pub order_status: Option<LabOrderStatus>,
    pub clinical_stage: Option<LabClinicalStage>,
    pub record_status: Option<RecordStatus>,
}

#[tauri::command]
pub fn clinical_list_dental_session_notes(
    connection: State<Mutex<Connection>>,
    request: DentalSessionListRequest,
) -> std::result::Result<Vec<EntityView>, ClinicalError> {
    with(&connection, |records| {
        records.list_dental_session_notes(
            &request.patient_id,
            request.branch,
            request.record_status,
        )
    })
}

#[tauri::command]
pub fn clinical_get_dental_session_note(
    connection: State<Mutex<Connection>>,
    request: EntityRequest,
) -> std::result::Result<EntityView, ClinicalError> {
    let id = request.entity_id.ok_or_else(ClinicalError::validation)?;
    with(&connection, |records| records.dental_session_note_view(&id))
}

#[tauri::command]
pub fn clinical_record_dental_session_note(
    connection: State<Mutex<Connection>>,
    request: CreateRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    with(&connection, |records| {
        records.record_dental_session_note(
            serde_json::from_value::<NewDentalSessionNote>(request.input)
                .map_err(|_| ClinicalError::validation())?,
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[tauri::command]
pub fn clinical_update_dental_session_note(
    connection: State<Mutex<Connection>>,
    request: EditRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    with(&connection, |records| {
        records.update_dental_session_note(
            &request.entity_id,
            request.base.base()?,
            request.patch,
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[tauri::command]
pub fn clinical_invalidate_dental_session_note(
    connection: State<Mutex<Connection>>,
    request: InvalidateRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    with(&connection, |records| {
        records.invalidate_dental_session_note(
            &request.entity_id,
            request.base.base()?,
            request.correction_reason,
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[tauri::command]
pub fn clinical_list_dental_lab_orders(
    connection: State<Mutex<Connection>>,
    request: DentalLabOrderListRequest,
) -> std::result::Result<Vec<EntityView>, ClinicalError> {
    with(&connection, |records| {
        records.list_dental_lab_orders(
            &request.patient_id,
            request.order_status,
            request.clinical_stage,
            request.record_status,
        )
    })
}

#[tauri::command]
pub fn clinical_get_dental_lab_order(
    connection: State<Mutex<Connection>>,
    request: EntityRequest,
) -> std::result::Result<EntityView, ClinicalError> {
    let id = request.entity_id.ok_or_else(ClinicalError::validation)?;
    with(&connection, |records| records.dental_lab_order_view(&id))
}

#[tauri::command]
pub fn clinical_create_dental_lab_order(
    connection: State<Mutex<Connection>>,
    request: CreateRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    with(&connection, |records| {
        records.create_dental_lab_order(
            serde_json::from_value::<NewDentalLabOrder>(request.input)
                .map_err(|_| ClinicalError::validation())?,
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[tauri::command]
pub fn clinical_update_dental_lab_order(
    connection: State<Mutex<Connection>>,
    request: EditRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    with(&connection, |records| {
        records.update_dental_lab_order(
            &request.entity_id,
            request.base.base()?,
            request.patch,
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[tauri::command]
pub fn clinical_invalidate_dental_lab_order(
    connection: State<Mutex<Connection>>,
    request: InvalidateRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    with(&connection, |records| {
        records.invalidate_dental_lab_order(
            &request.entity_id,
            request.base.base()?,
            request.correction_reason,
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DentalSystemicCrossCheckRequest {
    pub patient_id: String,
    #[serde(default)]
    pub planned_procedure: Option<String>,
    #[serde(default)]
    pub planned_analgesic: Option<String>,
    #[serde(default)]
    pub planned_duration_days: Option<i64>,
}

#[tauri::command]
pub fn clinical_evaluate_local_dental_systemic_crosscheck(
    connection: State<Mutex<Connection>>,
    request: DentalSystemicCrossCheckRequest,
) -> std::result::Result<DentalSystemicCrossCheckResult, ClinicalError> {
    let query = DentalSystemicCrossCheckQuery {
        planned_procedure: request.planned_procedure,
        planned_analgesic: request.planned_analgesic,
        planned_duration_days: request.planned_duration_days,
    };
    with(&connection, |records| {
        records.evaluate_local_dental_systemic_crosscheck(&request.patient_id, &query)
    })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DentalAnestheticCeilingRequest {
    pub patient_id: String,
    #[serde(default)]
    pub weight_kg_override: Option<String>,
    #[serde(default)]
    pub cartridge_volume_ml: Option<String>,
}

#[tauri::command]
pub fn clinical_evaluate_local_dental_anesthetic_ceiling(
    connection: State<Mutex<Connection>>,
    request: DentalAnestheticCeilingRequest,
) -> std::result::Result<DentalAnestheticCeilingResult, ClinicalError> {
    let query = DentalAnestheticCeilingQuery {
        weight_kg_override: request.weight_kg_override,
        cartridge_volume_ml: request.cartridge_volume_ml,
    };
    with(&connection, |records| {
        records.evaluate_local_dental_anesthetic_ceiling(&request.patient_id, &query, &SystemClock)
    })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PediatricDentalPreventiveListRequest {
    pub patient_id: String,
    pub caries_risk_level: Option<CariesRiskLevel>,
    pub eruption_stage: Option<EruptionStage>,
    pub record_status: Option<RecordStatus>,
}

#[tauri::command]
pub fn clinical_list_pediatric_dental_preventive(
    connection: State<Mutex<Connection>>,
    request: PediatricDentalPreventiveListRequest,
) -> std::result::Result<Vec<EntityView>, ClinicalError> {
    with(&connection, |records| {
        records.list_pediatric_dental_preventive(
            &request.patient_id,
            request.caries_risk_level,
            request.eruption_stage,
            request.record_status,
        )
    })
}

#[tauri::command]
pub fn clinical_get_pediatric_dental_preventive(
    connection: State<Mutex<Connection>>,
    request: EntityRequest,
) -> std::result::Result<EntityView, ClinicalError> {
    let id = request.entity_id.ok_or_else(ClinicalError::validation)?;
    with(&connection, |records| {
        records.pediatric_dental_preventive_view(&id)
    })
}

#[tauri::command]
pub fn clinical_record_pediatric_dental_preventive(
    connection: State<Mutex<Connection>>,
    request: CreateRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    with(&connection, |records| {
        records.record_pediatric_dental_preventive(
            serde_json::from_value::<NewPediatricDentalPreventiveRecord>(request.input)
                .map_err(|_| ClinicalError::validation())?,
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[tauri::command]
pub fn clinical_update_pediatric_dental_preventive(
    connection: State<Mutex<Connection>>,
    request: EditRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    with(&connection, |records| {
        records.update_pediatric_dental_preventive(
            &request.entity_id,
            request.base.base()?,
            request.patch,
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[tauri::command]
pub fn clinical_invalidate_pediatric_dental_preventive(
    connection: State<Mutex<Connection>>,
    request: InvalidateRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    with(&connection, |records| {
        records.invalidate_pediatric_dental_preventive(
            &request.entity_id,
            request.base.base()?,
            request.correction_reason,
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[tauri::command]
pub fn clinical_evaluate_local_follow_up_suggestions(
    connection: State<Mutex<Connection>>,
    patient_id: String,
) -> std::result::Result<ClinicalFollowUpSuggestionsResponse, ClinicalError> {
    with(&connection, |records| {
        records.evaluate_local_follow_up_suggestions(&patient_id, &SystemClock)
    })
}
