// Care IPC commands (T18): specific commands per use case with explicit
// Tauri capabilities; child reads resolve on their own views.
use super::super::application::{ClinicalRecords, EntityView, MutationOutcome};
use super::super::care::{
    GoalEvaluation, NewCarePlan, NewCarePlanAction, NewCarePlanGoal, NewCarePlanReview,
};
use super::super::domain::ClinicalError;
use super::inbound::{BaseDto, CreateRequest, EditRequest, InvalidateRequest};
use crate::components::identity::repository::SqliteAccessStore;
use crate::shared_kernel::{SystemClock, UuidV7Generator};
use rusqlite::Connection;
use serde::Deserialize;
use std::sync::Mutex;
use tauri::State;

macro_rules! create {
    ($name:ident,$method:ident,$input:ty) => {
        #[tauri::command]
        pub fn $name(
            connection: State<Mutex<Connection>>,
            request: CreateRequest,
        ) -> std::result::Result<MutationOutcome, ClinicalError> {
            with(&connection, |records| {
                records.$method(
                    serde_json::from_value::<$input>(request.input)
                        .map_err(|_| ClinicalError::validation())?,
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

macro_rules! child_list {
    ($name:ident,$entity_type:expr) => {
        #[tauri::command]
        pub fn $name(
            connection: State<Mutex<Connection>>,
            request: CareChildListRequest,
        ) -> std::result::Result<Vec<EntityView>, ClinicalError> {
            with(&connection, |records| {
                records.list_care_children($entity_type, &request.patient_id, &request.plan_id)
            })
        }
    };
}

macro_rules! child_read {
    ($name:ident,$entity_type:expr) => {
        #[tauri::command]
        pub fn $name(
            connection: State<Mutex<Connection>>,
            request: super::inbound::EntityRequest,
        ) -> std::result::Result<EntityView, ClinicalError> {
            let id = request.entity_id.ok_or_else(ClinicalError::validation)?;
            with(&connection, |records| {
                records.care_child_view($entity_type, &id)
            })
        }
    };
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
pub struct CareChildListRequest {
    pub patient_id: String,
    pub plan_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct EvaluateGoalRequest {
    pub entity_id: String,
    pub base: BaseDto,
    pub evaluation_status: GoalEvaluation,
    pub note: Option<String>,
}

#[tauri::command]
pub fn clinical_evaluate_care_plan_goal(
    connection: State<Mutex<Connection>>,
    request: EvaluateGoalRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    with(&connection, |records| {
        records.evaluate_care_plan_goal(
            &request.entity_id,
            request.base.base()?,
            request.evaluation_status,
            request.note,
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CompleteActionRequest {
    pub entity_id: String,
    pub base: BaseDto,
    pub completed_at: Option<String>,
    pub completion_note: Option<String>,
}

#[tauri::command]
pub fn clinical_complete_care_plan_action(
    connection: State<Mutex<Connection>>,
    request: CompleteActionRequest,
) -> std::result::Result<MutationOutcome, ClinicalError> {
    with(&connection, |records| {
        records.complete_care_plan_action(
            &request.entity_id,
            request.base.base()?,
            request.completed_at,
            request.completion_note,
            &UuidV7Generator,
            &SystemClock,
        )
    })
}

create!(clinical_create_care_plan, create_care_plan, NewCarePlan);
create!(
    clinical_add_care_plan_goal,
    add_care_plan_goal,
    NewCarePlanGoal
);
create!(
    clinical_add_care_plan_action,
    add_care_plan_action,
    NewCarePlanAction
);
create!(
    clinical_add_care_plan_review,
    add_care_plan_review,
    NewCarePlanReview
);
update!(clinical_update_care_plan, update_care_plan);
update!(clinical_update_care_plan_goal, update_care_plan_goal);
update!(clinical_update_care_plan_action, update_care_plan_action);
invalidate!(clinical_invalidate_care_plan, invalidate_care_plan);
invalidate!(
    clinical_invalidate_care_plan_goal,
    invalidate_care_plan_goal
);
invalidate!(
    clinical_invalidate_care_plan_action,
    invalidate_care_plan_action
);
invalidate!(
    clinical_invalidate_care_plan_review,
    invalidate_care_plan_review
);
child_list!(clinical_list_care_plan_goals, "care_plan_goal");
child_list!(clinical_list_care_plan_actions, "care_plan_action");
child_list!(clinical_list_care_plan_reviews, "care_plan_review");
child_read!(clinical_get_care_plan_goal, "care_plan_goal");
child_read!(clinical_get_care_plan_action, "care_plan_action");
child_read!(clinical_get_care_plan_review, "care_plan_review");
