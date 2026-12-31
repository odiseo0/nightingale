use super::super::application::{
    ClinicalRecords, EditBase, EntityView, MutationOutcome, Section, local_error, read_review,
};
use super::super::domain::*;
use super::super::medication::{
    DeclaredMedicationReviewStatus, DeclaredMedicationSource, NewDeclaredMedication,
};
use super::super::{
    HistoryPage, LastVisit, NewAllergy, NewAntecedent, NewCondition, NewEncounter, NewImmunization,
    NewMeasurement, NewNote, PerinatalProfileInput, ReviewInput, SexAtBirthInput,
};
use crate::components::identity::repository::SqliteAccessStore;
use crate::shared_kernel::id::OperationId;
use crate::shared_kernel::{SystemClock, UuidV7Generator};
use chrono::NaiveDate;
use rusqlite::Connection;
use serde::Deserialize;
use serde_json::Value;
use std::sync::Mutex;
use tauri::State;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BaseDto {
    pub accepted_version: Option<i64>,
    pub operation_id: Option<OperationId>,
}

impl BaseDto {
    pub(crate) fn base(self) -> std::result::Result<EditBase, ClinicalError> {
        match (self.accepted_version, self.operation_id) {
            (Some(version), None) if version > 0 => Ok(EditBase::Accepted(version)),
            (None, Some(id)) => Ok(EditBase::LocalOperation(id)),
            _ => Err(ClinicalError::validation()),
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CreateRequest {
    pub input: Value,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BatchCreateRequest {
    pub inputs: Vec<Value>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct EditRequest {
    pub entity_id: String,
    pub base: BaseDto,
    pub patch: Value,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct InvalidateRequest {
    pub entity_id: String,
    pub base: BaseDto,
    pub correction_reason: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct EntityRequest {
    pub patient_id: String,
    pub entity_id: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ProfileRequest {
    pub input: SexAtBirthInput,
    pub base: Option<BaseDto>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PerinatalProfileRequest {
    pub input: PerinatalProfileInput,
    pub base: Option<BaseDto>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LocalGrowthRequest {
    pub patient_id: String,
    pub indicator: super::super::analytics::GrowthIndicator,
    #[serde(default)]
    pub include_reference_bands: bool,
    #[serde(default)]
    pub reference_code: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LocalImmunizationScheduleRequest {
    pub patient_id: String,
    #[serde(default)]
    pub schedule_profile: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PatientIdRequest {
    pub patient_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ReviewRequest {
    pub input: ReviewInput,
    pub base: Option<BaseDto>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ProfileReadRequest {
    pub patient_id: String,
    pub as_of: NaiveDate,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MeasurementsRequest {
    pub patient_id: String,
    pub kind: MeasurementKind,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct HistoryRequest {
    pub patient_id: String,
    pub sources: Option<Vec<Section>>,
    pub page: usize,
    pub shows: usize,
}

fn parse<T: serde::de::DeserializeOwned>(value: Value) -> std::result::Result<T, ClinicalError> {
    serde_json::from_value(value).map_err(|_| ClinicalError::validation())
}

fn with<T>(
    connection: &State<Mutex<Connection>>,
    work: impl FnOnce(&mut ClinicalRecords) -> std::result::Result<T, ClinicalError>,
) -> std::result::Result<T, ClinicalError> {
    let mut connection = connection
        .lock()
        .map_err(|_| ClinicalError::new("INTERNAL_ERROR", "base local no disponible"))?;
    let access = SqliteAccessStore
        .selected_access(&connection)
        .map_err(local_error)?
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

macro_rules! create {
    ($name:ident,$method:ident,$input:ty) => {
        #[tauri::command]
        pub fn $name(
            connection: State<Mutex<Connection>>,
            request: CreateRequest,
        ) -> std::result::Result<MutationOutcome, ClinicalError> {
            with(&connection, |records| {
                records.$method(
                    parse::<$input>(request.input)?,
                    &UuidV7Generator,
                    &SystemClock,
                )
            })
        }
    };
}

macro_rules! update {
    ($name:ident,$method:ident) => {
        #[tauri::command]
        pub fn $name(
            connection: State<Mutex<Connection>>,
            request: EditRequest,
        ) -> std::result::Result<MutationOutcome, ClinicalError> {
            with(&connection, |records| {
                records.$method(
                    &request.entity_id,
                    request.base.base()?,
                    request.patch,
                    &UuidV7Generator,
                    &SystemClock,
                )
            })
        }
    };
}

macro_rules! invalidate {
    ($name:ident,$method:ident) => {
        #[tauri::command]
        pub fn $name(
            connection: State<Mutex<Connection>>,
            request: InvalidateRequest,
        ) -> std::result::Result<MutationOutcome, ClinicalError> {
            with(&connection, |records| {
                records.$method(
                    &request.entity_id,
                    request.base.base()?,
                    request.correction_reason,
                    &UuidV7Generator,
                    &SystemClock,
                )
            })
        }
    };
}

macro_rules! list {
    ($name:ident,$section:expr) => {
        #[tauri::command]
        pub fn $name(
            connection: State<Mutex<Connection>>,
            request: EntityRequest,
        ) -> std::result::Result<Vec<EntityView>, ClinicalError> {
            with(&connection, |records| {
                records.list($section, &request.patient_id)
            })
        }
    };
}

create!(clinical_create_condition, create_condition, NewCondition);
create!(clinical_create_allergy, create_allergy, NewAllergy);
create!(clinical_create_encounter, create_encounter, NewEncounter);
create!(clinical_create_note, create_note, NewNote);
create!(clinical_create_antecedent, create_antecedent, NewAntecedent);
create!(
    clinical_declare_medication,
    create_declared_medication,
    NewDeclaredMedication
);
create!(
    clinical_record_measurement,
    record_measurement,
    NewMeasurement
);
create!(
    clinical_record_immunization,
    record_immunization,
    NewImmunization
);

#[tauri::command]
pub fn clinical_record_measurements_batch(
    connection: State<Mutex<Connection>>,
    request: BatchCreateRequest,
) -> std::result::Result<Vec<MutationOutcome>, ClinicalError> {
    let inputs = request
        .inputs
        .into_iter()
        .map(parse::<NewMeasurement>)
        .collect::<std::result::Result<Vec<_>, _>>()?;
    with(&connection, |records| {
        records.record_measurements_batch(inputs, &UuidV7Generator, &SystemClock)
    })
}

#[tauri::command]
pub fn clinical_record_immunizations_batch(
    connection: State<Mutex<Connection>>,
    request: BatchCreateRequest,
) -> std::result::Result<Vec<MutationOutcome>, ClinicalError> {
    let inputs = request
        .inputs
        .into_iter()
        .map(parse::<NewImmunization>)
        .collect::<std::result::Result<Vec<_>, _>>()?;
    with(&connection, |records| {
        records.record_immunizations_batch(inputs, &UuidV7Generator, &SystemClock)
    })
}
update!(clinical_update_condition, update_condition);
update!(clinical_update_allergy, update_allergy);
update!(clinical_update_encounter, update_encounter);
update!(clinical_update_note, update_note);
update!(clinical_update_antecedent, update_antecedent);
update!(clinical_correct_measurement, correct_measurement);
update!(clinical_update_immunization, update_immunization);
update!(
    clinical_update_declared_medication,
    update_declared_medication
);
invalidate!(clinical_invalidate_condition, invalidate_condition);
invalidate!(clinical_invalidate_allergy, invalidate_allergy);

#[tauri::command]
pub fn clinical_invalidate_encounter(
    app: tauri::AppHandle,
    connection: State<Mutex<Connection>>,
    request: InvalidateRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    let (outcome, account_id, patient_id) = with(&connection, |records| {
        let patient_before = records
            .read(Section::Encounters, &request.entity_id)
            .ok()
            .and_then(|view| {
                view.visible()
                    .and_then(|state| state["patientId"].as_str().map(str::to_owned))
            });
        let outcome = records.invalidate_encounter(
            &request.entity_id,
            request.base.base()?,
            request.correction_reason,
            &UuidV7Generator,
            &SystemClock,
        )?;
        let account_id = records.access.context.account_id.as_str().to_owned();
        let patient_id = patient_before.or_else(|| {
            records
                .read(Section::Encounters, &request.entity_id)
                .ok()
                .and_then(|view| {
                    view.visible()
                        .and_then(|state| state["patientId"].as_str().map(str::to_owned))
                })
        });
        Ok((outcome, account_id, patient_id))
    })?;
    crate::components::voice::stop_session_for_encounter(
        &app,
        &account_id,
        patient_id.as_deref(),
        &request.entity_id,
        true,
    );
    Ok(outcome)
}

invalidate!(clinical_invalidate_note, invalidate_note);
invalidate!(clinical_invalidate_antecedent, invalidate_antecedent);
invalidate!(clinical_invalidate_measurement, invalidate_measurement);
invalidate!(clinical_invalidate_immunization, invalidate_immunization);
invalidate!(
    clinical_invalidate_declared_medication,
    invalidate_declared_medication
);
list!(clinical_list_conditions, Section::Conditions);
list!(clinical_list_care_plans, Section::CarePlans);
list!(clinical_list_allergies, Section::Allergies);
list!(clinical_list_encounters, Section::Encounters);
list!(clinical_list_notes, Section::Notes);
list!(clinical_list_antecedents, Section::Antecedents);
list!(clinical_list_immunizations, Section::Immunizations);
list!(clinical_list_measurement_views, Section::Measurements);

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MedicationListRequest {
    pub patient_id: String,
    pub record_status: Option<RecordStatus>,
    pub review_status: Option<DeclaredMedicationReviewStatus>,
    pub source_type: Option<DeclaredMedicationSource>,
}

#[tauri::command]
pub fn clinical_list_declared_medications(
    connection: State<Mutex<Connection>>,
    request: MedicationListRequest,
) -> std::result::Result<Vec<EntityView>, ClinicalError> {
    with(&connection, |records| {
        records.list_declared_medications(
            &request.patient_id,
            request.record_status,
            request.review_status,
            request.source_type,
        )
    })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MedicationReviewRequest {
    pub entity_id: String,
    pub base: BaseDto,
}

#[tauri::command]
pub fn clinical_review_declared_medication(
    connection: State<Mutex<Connection>>,
    request: MedicationReviewRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    with(&connection, |records| {
        records.review_declared_medication(
            &request.entity_id,
            request.base.base()?,
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

macro_rules! read {
    ($name:ident,$section:expr) => {
        #[tauri::command]
        pub fn $name(
            connection: State<Mutex<Connection>>,
            request: EntityRequest,
        ) -> std::result::Result<EntityView, ClinicalError> {
            let id = request.entity_id.ok_or_else(ClinicalError::validation)?;
            with(&connection, |records| records.read($section, &id))
        }
    };
}

read!(clinical_get_profile_view, Section::Profile);
read!(clinical_get_condition, Section::Conditions);
read!(clinical_get_care_plan, Section::CarePlans);
read!(clinical_get_allergy, Section::Allergies);
read!(clinical_get_encounter, Section::Encounters);
read!(clinical_get_note, Section::Notes);
read!(clinical_get_antecedent, Section::Antecedents);
read!(clinical_get_immunization, Section::Immunizations);
read!(clinical_get_measurement, Section::Measurements);
read!(
    clinical_get_declared_medication,
    Section::DeclaredMedications
);

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClinicalAccessDto {
    pub clinical_permissions: crate::components::identity::domain::ClinicalPermissions,
    pub clinical_document_permissions:
        crate::components::identity::domain::ClinicalDocumentPermissions,
}

#[tauri::command]
pub fn clinical_get_access(
    connection: State<Mutex<Connection>>,
) -> std::result::Result<ClinicalAccessDto, ClinicalError> {
    let connection = connection
        .lock()
        .map_err(|_| ClinicalError::new("INTERNAL_ERROR", "base local no disponible"))?;
    let access = SqliteAccessStore
        .selected_access(&connection)
        .map_err(local_error)?
        .ok_or_else(|| {
            ClinicalError::new(
                "AUTHENTICATION_REQUIRED",
                "inicie sesión y elija una cuenta",
            )
        })?;
    let clinical_permissions = access.clinical_permissions.ok_or_else(|| {
        ClinicalError::new("PERMISSION_DENIED", "actualice el acceso de la cuenta")
    })?;
    let clinical_document_permissions = access.clinical_document_permissions.unwrap_or_default();

    Ok(ClinicalAccessDto {
        clinical_permissions,
        clinical_document_permissions,
    })
}

#[tauri::command]
pub fn clinical_set_sex_at_birth(
    connection: State<Mutex<Connection>>,
    request: ProfileRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    with(&connection, |records| {
        records.set_sex_at_birth(
            request.input,
            request.base.map(BaseDto::base).transpose()?,
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[tauri::command]
pub fn clinical_set_perinatal_profile(
    connection: State<Mutex<Connection>>,
    request: PerinatalProfileRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    with(&connection, |records| {
        records.set_perinatal_profile(
            request.input,
            request.base.map(BaseDto::base).transpose()?,
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[tauri::command]
pub fn clinical_compute_local_growth(
    connection: State<Mutex<Connection>>,
    request: LocalGrowthRequest,
) -> std::result::Result<super::super::analytics::GrowthResponseDto, ClinicalError> {
    with(&connection, |records| {
        super::super::who_lms::compute_local_growth_with_options(
            records,
            &request.patient_id,
            request.indicator,
            request.include_reference_bands,
            request.reference_code.as_deref(),
        )
    })
}

#[tauri::command]
pub fn clinical_compute_local_pediatric_vitals(
    connection: State<Mutex<Connection>>,
    request: PatientIdRequest,
) -> std::result::Result<super::super::analytics::PediatricVitalsResponseDto, ClinicalError> {
    with(&connection, |records| {
        super::super::who_lms::compute_local_pediatric_vitals(records, &request.patient_id)
    })
}

#[tauri::command]
pub fn clinical_evaluate_local_immunization_schedule(
    connection: State<Mutex<Connection>>,
    request: LocalImmunizationScheduleRequest,
) -> std::result::Result<
    super::super::immunization_rules::ImmunizationScheduleEvaluationResponseDto,
    ClinicalError,
> {
    with(&connection, |records| {
        let tz = super::outbound::read_account_time_zone(records.connection, &records.access.context)
            .ok()
            .flatten();
        let today = crate::shared_kernel::clock::civil_today_in_tz(tz.as_deref());
        super::super::immunization_rules::evaluate_local_immunization_schedule(
            records,
            &request.patient_id,
            today,
            request.schedule_profile.as_deref(),
        )
    })
}

#[tauri::command]
pub fn clinical_set_section_review(
    connection: State<Mutex<Connection>>,
    request: ReviewRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    with(&connection, |records| {
        records.set_review(
            request.input,
            request.base.map(BaseDto::base).transpose()?,
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SectionReviewReadRequest {
    pub patient_id: String,
    pub section: ReviewSection,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SectionReviewView {
    pub review: SectionReview,
    pub view: EntityView,
}

#[tauri::command]
pub fn clinical_get_section_review(
    connection: State<Mutex<Connection>>,
    request: SectionReviewReadRequest,
) -> std::result::Result<SectionReviewView, ClinicalError> {
    with(&connection, |records| {
        let review = records.review(&request.patient_id, request.section)?;
        let view = read_review(
            records.connection,
            &records.access.context,
            &request.patient_id,
            request.section,
        )?;
        Ok(SectionReviewView { review, view })
    })
}

#[tauri::command]
pub fn clinical_get_profile(
    connection: State<Mutex<Connection>>,
    request: ProfileReadRequest,
) -> std::result::Result<ClinicalProfile, ClinicalError> {
    with(&connection, |records| {
        records.profile(&request.patient_id, request.as_of)
    })
}

#[tauri::command]
pub fn clinical_get_last_visit(
    connection: State<Mutex<Connection>>,
    request: EntityRequest,
) -> std::result::Result<LastVisit, ClinicalError> {
    with(&connection, |records| {
        records.last_visit(&request.patient_id)
    })
}

#[tauri::command]
pub fn clinical_list_measurements(
    connection: State<Mutex<Connection>>,
    request: MeasurementsRequest,
) -> std::result::Result<Vec<Measurement>, ClinicalError> {
    with(&connection, |records| {
        records.measurements(&request.patient_id, request.kind)
    })
}

#[tauri::command]
pub fn clinical_get_measurement_summary(
    connection: State<Mutex<Connection>>,
    request: EntityRequest,
) -> std::result::Result<Vec<Measurement>, ClinicalError> {
    with(&connection, |records| {
        records.measurement_summary(&request.patient_id)
    })
}

#[tauri::command]
pub fn clinical_get_history(
    connection: State<Mutex<Connection>>,
    request: HistoryRequest,
) -> std::result::Result<HistoryPage, ClinicalError> {
    with(&connection, |records| {
        records.clinical_history(
            &request.patient_id,
            request.sources.as_deref(),
            request.page,
            request.shows,
        )
    })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PediatricListRequest {
    pub patient_id: String,
    #[serde(default)]
    pub include_invalidated: bool,
}

#[tauri::command]
pub fn clinical_list_pediatric_development(
    connection: State<Mutex<Connection>>,
    request: PediatricListRequest,
) -> std::result::Result<Vec<EntityView>, ClinicalError> {
    with(&connection, |records| {
        records.list_pediatric_development(&request.patient_id, request.include_invalidated)
    })
}

#[tauri::command]
pub fn clinical_record_pediatric_development(
    connection: State<Mutex<Connection>>,
    request: CreateRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    let input = parse(request.input)?;
    with(&connection, |records| {
        records.record_pediatric_development(input, &UuidV7Generator, &SystemClock)
    })
}

#[tauri::command]
pub fn clinical_update_pediatric_development(
    connection: State<Mutex<Connection>>,
    request: EditRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    with(&connection, |records| {
        records.update_pediatric_development(
            &request.entity_id,
            request.base.base()?,
            request.patch,
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[tauri::command]
pub fn clinical_invalidate_pediatric_development(
    connection: State<Mutex<Connection>>,
    request: InvalidateRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    with(&connection, |records| {
        records.invalidate_pediatric_development(
            &request.entity_id,
            request.base.base()?,
            request.correction_reason,
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[tauri::command]
pub fn clinical_list_pediatric_screenings(
    connection: State<Mutex<Connection>>,
    request: PediatricListRequest,
) -> std::result::Result<Vec<EntityView>, ClinicalError> {
    with(&connection, |records| {
        records.list_pediatric_screenings(&request.patient_id, request.include_invalidated)
    })
}

#[tauri::command]
pub fn clinical_record_pediatric_screening(
    connection: State<Mutex<Connection>>,
    request: CreateRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    let input = parse(request.input)?;
    with(&connection, |records| {
        records.record_pediatric_screening(input, &UuidV7Generator, &SystemClock)
    })
}

#[tauri::command]
pub fn clinical_update_pediatric_screening(
    connection: State<Mutex<Connection>>,
    request: EditRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    with(&connection, |records| {
        records.update_pediatric_screening(
            &request.entity_id,
            request.base.base()?,
            request.patch,
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[tauri::command]
pub fn clinical_invalidate_pediatric_screening(
    connection: State<Mutex<Connection>>,
    request: InvalidateRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    with(&connection, |records| {
        records.invalidate_pediatric_screening(
            &request.entity_id,
            request.base.base()?,
            request.correction_reason,
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[tauri::command]
pub fn clinical_list_pediatric_physical_exams(
    connection: State<Mutex<Connection>>,
    request: PediatricListRequest,
) -> std::result::Result<Vec<EntityView>, ClinicalError> {
    with(&connection, |records| {
        records.list_pediatric_physical_exams(&request.patient_id, request.include_invalidated)
    })
}

#[tauri::command]
pub fn clinical_get_pediatric_physical_exam(
    connection: State<Mutex<Connection>>,
    request: EntityRequest,
) -> std::result::Result<EntityView, ClinicalError> {
    with(&connection, |records| {
        let entity_id = request
            .entity_id
            .as_deref()
            .ok_or_else(ClinicalError::validation)?;
        records.pediatric_physical_exam_view(entity_id)
    })
}

#[tauri::command]
pub fn clinical_record_pediatric_physical_exam(
    connection: State<Mutex<Connection>>,
    request: CreateRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    let input = parse(request.input)?;
    with(&connection, |records| {
        records.record_pediatric_physical_exam(input, &UuidV7Generator, &SystemClock)
    })
}

#[tauri::command]
pub fn clinical_update_pediatric_physical_exam(
    connection: State<Mutex<Connection>>,
    request: EditRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    with(&connection, |records| {
        records.update_pediatric_physical_exam(
            &request.entity_id,
            request.base.base()?,
            request.patch,
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[tauri::command]
pub fn clinical_invalidate_pediatric_physical_exam(
    connection: State<Mutex<Connection>>,
    request: InvalidateRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    with(&connection, |records| {
        records.invalidate_pediatric_physical_exam(
            &request.entity_id,
            request.base.base()?,
            request.correction_reason,
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[tauri::command]
pub fn clinical_list_pediatric_adolescent_assessments(
    connection: State<Mutex<Connection>>,
    request: PediatricListRequest,
) -> std::result::Result<Vec<EntityView>, ClinicalError> {
    with(&connection, |records| {
        records.list_pediatric_adolescent_assessments(
            &request.patient_id,
            request.include_invalidated,
        )
    })
}

#[tauri::command]
pub fn clinical_get_pediatric_adolescent_assessment(
    connection: State<Mutex<Connection>>,
    request: EntityRequest,
) -> std::result::Result<EntityView, ClinicalError> {
    with(&connection, |records| {
        let entity_id = request
            .entity_id
            .as_deref()
            .ok_or_else(ClinicalError::validation)?;
        records.pediatric_adolescent_view(entity_id)
    })
}

#[tauri::command]
pub fn clinical_record_pediatric_adolescent_assessment(
    connection: State<Mutex<Connection>>,
    request: CreateRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    let input = parse(request.input)?;
    with(&connection, |records| {
        records.record_pediatric_adolescent_assessment(input, &UuidV7Generator, &SystemClock)
    })
}

#[tauri::command]
pub fn clinical_update_pediatric_adolescent_assessment(
    connection: State<Mutex<Connection>>,
    request: EditRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    with(&connection, |records| {
        records.update_pediatric_adolescent_assessment(
            &request.entity_id,
            request.base.base()?,
            request.patch,
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[tauri::command]
pub fn clinical_invalidate_pediatric_adolescent_assessment(
    connection: State<Mutex<Connection>>,
    request: InvalidateRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    with(&connection, |records| {
        records.invalidate_pediatric_adolescent_assessment(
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
pub struct EncounterChildListRequest {
    pub patient_id: String,
    #[serde(default)]
    pub encounter_id: Option<String>,
    #[serde(default)]
    pub include_invalidated: bool,
}

#[tauri::command]
pub fn clinical_list_encounter_diagnoses(
    connection: State<Mutex<Connection>>,
    request: EncounterChildListRequest,
) -> std::result::Result<Vec<EntityView>, ClinicalError> {
    with(&connection, |records| {
        records.list_encounter_diagnoses(
            &request.patient_id,
            request.encounter_id.as_deref(),
            request.include_invalidated,
        )
    })
}

#[tauri::command]
pub fn clinical_get_encounter_diagnosis(
    connection: State<Mutex<Connection>>,
    request: EntityRequest,
) -> std::result::Result<EntityView, ClinicalError> {
    with(&connection, |records| {
        let entity_id = request
            .entity_id
            .as_deref()
            .ok_or_else(ClinicalError::validation)?;
        let view = records.encounter_diagnosis_view(entity_id)?;
        if view.visible().and_then(|s| s["patientId"].as_str()) != Some(request.patient_id.as_str())
        {
            return Err(ClinicalError::new(
                "NOT_FOUND",
                "el diagnóstico de consulta no está disponible",
            ));
        }
        Ok(view)
    })
}

#[tauri::command]
pub fn clinical_add_encounter_diagnosis(
    connection: State<Mutex<Connection>>,
    request: CreateRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    let input = parse(request.input)?;
    with(&connection, |records| {
        records.add_encounter_diagnosis(input, &UuidV7Generator, &SystemClock)
    })
}

#[tauri::command]
pub fn clinical_update_encounter_diagnosis(
    connection: State<Mutex<Connection>>,
    request: EditRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    with(&connection, |records| {
        records.update_encounter_diagnosis(
            &request.entity_id,
            request.base.base()?,
            request.patch,
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[tauri::command]
pub fn clinical_invalidate_encounter_diagnosis(
    connection: State<Mutex<Connection>>,
    request: InvalidateRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    with(&connection, |records| {
        records.invalidate_encounter_diagnosis(
            &request.entity_id,
            request.base.base()?,
            request.correction_reason,
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[tauri::command]
pub fn clinical_list_general_physical_exams(
    connection: State<Mutex<Connection>>,
    request: PediatricListRequest,
) -> std::result::Result<Vec<EntityView>, ClinicalError> {
    with(&connection, |records| {
        records.list_general_physical_exams(&request.patient_id, request.include_invalidated)
    })
}

#[tauri::command]
pub fn clinical_get_general_physical_exam(
    connection: State<Mutex<Connection>>,
    request: EntityRequest,
) -> std::result::Result<EntityView, ClinicalError> {
    with(&connection, |records| {
        let entity_id = request
            .entity_id
            .as_deref()
            .ok_or_else(ClinicalError::validation)?;
        let view = records.general_physical_exam_view(entity_id)?;
        if view.visible().and_then(|s| s["patientId"].as_str()) != Some(request.patient_id.as_str())
        {
            return Err(ClinicalError::new(
                "NOT_FOUND",
                "el examen físico general no está disponible",
            ));
        }
        Ok(view)
    })
}

#[tauri::command]
pub fn clinical_capture_general_physical_exam(
    connection: State<Mutex<Connection>>,
    request: CreateRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    let input = parse(request.input)?;
    with(&connection, |records| {
        records.capture_general_physical_exam(input, &UuidV7Generator, &SystemClock)
    })
}

#[tauri::command]
pub fn clinical_update_general_physical_exam(
    connection: State<Mutex<Connection>>,
    request: EditRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    with(&connection, |records| {
        records.update_general_physical_exam(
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
pub struct Icd10SearchRequest {
    pub query: String,
    #[serde(default = "default_icd10_limit")]
    pub limit: usize,
}

fn default_icd10_limit() -> usize {
    15
}

#[tauri::command]
pub fn clinical_search_icd10_codes(
    connection: State<Mutex<Connection>>,
    request: Icd10SearchRequest,
) -> std::result::Result<super::super::icd10::Icd10SearchResult, ClinicalError> {
    use crate::components::identity::domain::{AccessStatus, ClinicalLevel};
    with(&connection, |records| {
        let can_conditions = records.authorize(Section::Conditions, ClinicalLevel::Read).is_ok();
        let can_encounters = records.authorize(Section::Encounters, ClinicalLevel::Read).is_ok();
        if records.access.status != AccessStatus::Active || (!can_conditions && !can_encounters) {
            return Err(ClinicalError::new(
                "PERMISSION_DENIED",
                "no tiene permiso para consultar el catálogo CIE-10",
            ));
        }
        Ok(super::super::icd10::search_icd10(
            &request.query,
            request.limit,
        ))
    })
}

#[tauri::command]
pub fn clinical_invalidate_general_physical_exam(
    connection: State<Mutex<Connection>>,
    request: InvalidateRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    with(&connection, |records| {
        records.invalidate_general_physical_exam(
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
pub struct CloseEncounterRequest {
    pub entity_id: String,
    pub base: BaseDto,
}

#[tauri::command]
pub fn clinical_close_encounter(
    app: tauri::AppHandle,
    connection: State<Mutex<Connection>>,
    request: CloseEncounterRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    let (outcome, account_id, patient_id) = with(&connection, |records| {
        let patient_before = records
            .read(Section::Encounters, &request.entity_id)
            .ok()
            .and_then(|view| {
                view.visible()
                    .and_then(|state| state["patientId"].as_str().map(str::to_owned))
            });
        let outcome = records.close_encounter(
            &request.entity_id,
            request.base.base()?,
            &UuidV7Generator,
            &SystemClock,
        )?;
        let account_id = records.access.context.account_id.as_str().to_owned();
        let patient_id = patient_before.or_else(|| {
            records
                .read(Section::Encounters, &request.entity_id)
                .ok()
                .and_then(|view| {
                    view.visible()
                        .and_then(|state| state["patientId"].as_str().map(str::to_owned))
                })
        });
        Ok((outcome, account_id, patient_id))
    })?;
    crate::components::voice::stop_session_for_encounter(
        &app,
        &account_id,
        patient_id.as_deref(),
        &request.entity_id,
        false,
    );
    Ok(outcome)
}

#[tauri::command]
pub fn clinical_add_encounter_addendum(
    connection: State<Mutex<Connection>>,
    request: CreateRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    let input = parse(request.input)?;
    with(&connection, |records| {
        records.add_encounter_addendum(input, &UuidV7Generator, &SystemClock)
    })
}

#[tauri::command]
pub fn clinical_list_encounter_addenda(
    connection: State<Mutex<Connection>>,
    request: EncounterChildListRequest,
) -> std::result::Result<Vec<EntityView>, ClinicalError> {
    with(&connection, |records| {
        records.list_encounter_addenda(
            &request.patient_id,
            request.encounter_id.as_deref(),
            request.include_invalidated,
        )
    })
}

#[tauri::command]
pub fn clinical_get_encounter_addendum(
    connection: State<Mutex<Connection>>,
    request: EntityRequest,
) -> std::result::Result<EntityView, ClinicalError> {
    with(&connection, |records| {
        let entity_id = request
            .entity_id
            .as_deref()
            .ok_or_else(ClinicalError::validation)?;
        let view = records.encounter_addendum_view(entity_id)?;
        if view.visible().and_then(|s| s["patientId"].as_str()) != Some(request.patient_id.as_str())
        {
            return Err(ClinicalError::new(
                "NOT_FOUND",
                "la adenda clínica no está disponible",
            ));
        }
        Ok(view)
    })
}
