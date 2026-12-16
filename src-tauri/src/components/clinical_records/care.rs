//! Care plans, goals, actions, and reviews (Clinical Stage 3). Evaluations,
//! completions, and reviews stay independent: completing an action never
//! evaluates its goal or closes a plan, and reviews create no other facts.
use super::application::{
    ClinicalRecords, EditBase, Mutation, MutationOutcome, Section, apply_patch, next_version,
};
use super::domain::{ClinicalDate, ClinicalError, RecordStatus, Result, validate_present_text};
use crate::components::sync::adapters::remote_models::{
    ActionCompletionStatus, CarePlanStatus, GoalEvaluationStatus, MeasurementKind,
};
use crate::shared_kernel::{Clock, IdGenerator};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

pub use crate::components::sync::adapters::remote_models::{
    ActionCompletionStatus as CareActionCompletion, AlternativeLabel,
    CarePlanGoalKind as CareGoalKind, CarePlanStatus as CarePlanState, ClinicalLifecycleStatus,
    GoalEvaluationStatus as GoalEvaluation, TreatmentPhase,
};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CarePlan {
    pub plan_id: String,
    pub patient_id: String,
    pub title: String,
    pub encounter_id: Option<String>,
    pub condition_id: Option<String>,
    pub plan_status: CarePlanState,
    pub status_reason: Option<String>,
    pub purpose: Option<String>,
    pub start_date: Option<ClinicalDate>,
    pub expected_end_date: Option<ClinicalDate>,
    pub captured_at_local: Option<String>,
    #[serde(default)]
    pub treatment_phase: Option<TreatmentPhase>,
    #[serde(default)]
    pub clinical_lifecycle_status: Option<ClinicalLifecycleStatus>,
    #[serde(default)]
    pub alternative_group_id: Option<String>,
    #[serde(default)]
    pub alternative_label: Option<AlternativeLabel>,
    #[serde(default)]
    pub is_selected_alternative: Option<bool>,
    #[serde(default)]
    pub provisional_due_date: Option<ClinicalDate>,
    #[serde(default)]
    pub is_provisional_overdue: bool,
    pub record_status: RecordStatus,
    pub correction_reason: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
    pub version: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CarePlanGoal {
    pub goal_id: String,
    pub plan_id: String,
    pub patient_id: String,
    pub description: String,
    pub goal_kind: CareGoalKind,
    pub evaluation_status: GoalEvaluation,
    pub evaluated_at: Option<String>,
    pub evaluated_by_user_id: Option<String>,
    /// Required nullable: absence, null, and a note stay distinguishable.
    pub evaluation_note: Option<String>,
    pub measurement_kind: Option<MeasurementKind>,
    /// Numeric or decimal string exactly as entered; zero is preserved.
    pub target_value: Option<Value>,
    pub unit: Option<String>,
    pub expected_result: Option<String>,
    pub reference_description: Option<String>,
    pub due_date: Option<ClinicalDate>,
    pub record_status: RecordStatus,
    pub correction_reason: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
    pub version: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CarePlanAction {
    pub action_id: String,
    pub plan_id: String,
    pub goal_id: Option<String>,
    pub patient_id: String,
    pub description: String,
    pub completion_status: CareActionCompletion,
    pub completed_at: Option<String>,
    pub completion_note: Option<String>,
    pub due_date: Option<ClinicalDate>,
    pub responsible_user_id: Option<String>,
    pub record_status: RecordStatus,
    pub correction_reason: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
    pub version: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CarePlanReview {
    pub review_id: String,
    pub plan_id: String,
    pub patient_id: String,
    pub reviewed_at: String,
    pub summary: String,
    pub findings: Option<String>,
    pub next_review_date: Option<ClinicalDate>,
    pub record_status: RecordStatus,
    pub correction_reason: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
    pub version: i64,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NewCarePlan {
    pub patient_id: String,
    pub title: String,
    pub encounter_id: Option<String>,
    pub condition_id: Option<String>,
    pub purpose: Option<String>,
    pub start_date: Option<ClinicalDate>,
    pub expected_end_date: Option<ClinicalDate>,
    pub captured_at_local: Option<String>,
    #[serde(default)]
    pub treatment_phase: Option<TreatmentPhase>,
    #[serde(default)]
    pub clinical_lifecycle_status: Option<ClinicalLifecycleStatus>,
    #[serde(default)]
    pub alternative_group_id: Option<String>,
    #[serde(default)]
    pub alternative_label: Option<AlternativeLabel>,
    #[serde(default)]
    pub is_selected_alternative: Option<bool>,
    #[serde(default)]
    pub provisional_due_date: Option<ClinicalDate>,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NewCarePlanGoal {
    pub plan_id: String,
    pub patient_id: String,
    pub description: String,
    pub goal_kind: CareGoalKind,
    pub measurement_kind: Option<MeasurementKind>,
    pub target_value: Option<Value>,
    pub unit: Option<String>,
    pub expected_result: Option<String>,
    pub reference_description: Option<String>,
    pub due_date: Option<ClinicalDate>,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NewCarePlanAction {
    pub plan_id: String,
    pub patient_id: String,
    pub description: String,
    pub goal_id: Option<String>,
    pub due_date: Option<ClinicalDate>,
    pub responsible_user_id: Option<String>,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NewCarePlanReview {
    pub plan_id: String,
    pub patient_id: String,
    pub summary: String,
    pub findings: Option<String>,
    pub reviewed_at: Option<String>,
    pub next_review_date: Option<ClinicalDate>,
}

fn plan_payload(plan: &CarePlan) -> Value {
    json!({
        "patientId": plan.patient_id,
        "title": plan.title,
        "encounterId": plan.encounter_id,
        "conditionId": plan.condition_id,
        "purpose": plan.purpose,
        "startDate": plan.start_date,
        "expectedEndDate": plan.expected_end_date,
        "capturedAtLocal": plan.captured_at_local,
        "treatmentPhase": plan.treatment_phase,
        "clinicalLifecycleStatus": plan.clinical_lifecycle_status,
        "alternativeGroupId": plan.alternative_group_id,
        "alternativeLabel": plan.alternative_label,
        "isSelectedAlternative": plan.is_selected_alternative,
        "provisionalDueDate": plan.provisional_due_date,
    })
}

fn due_date_end(value: &str) -> Option<chrono::NaiveDate> {
    let parts: Vec<&str> = value.split('-').collect();
    match parts.as_slice() {
        [y] => {
            let year: i32 = y.parse().ok()?;
            chrono::NaiveDate::from_ymd_opt(year, 12, 31)
        }
        [y, m] => {
            let year: i32 = y.parse().ok()?;
            let month: u32 = m.parse().ok()?;
            let next = if month == 12 {
                chrono::NaiveDate::from_ymd_opt(year + 1, 1, 1)?
            } else {
                chrono::NaiveDate::from_ymd_opt(year, month + 1, 1)?
            };
            next.pred_opt()
        }
        [y, m, d] => {
            let year: i32 = y.parse().ok()?;
            let month: u32 = m.parse().ok()?;
            let day: u32 = d.parse().ok()?;
            chrono::NaiveDate::from_ymd_opt(year, month, day)
        }
        _ => None,
    }
}

pub fn is_provisional_overdue(
    lifecycle: Option<ClinicalLifecycleStatus>,
    due_date: Option<&ClinicalDate>,
    today: chrono::NaiveDate,
) -> bool {
    if lifecycle != Some(ClinicalLifecycleStatus::InProgressProvisional) {
        return false;
    }
    let Some(due) = due_date else {
        return false;
    };
    due_date_end(due.as_str()).is_some_and(|end| end < today)
}

fn validate_dental_plan_fields(plan: &CarePlan) -> Result<()> {
    if let (Some(start), Some(end)) = (&plan.start_date, &plan.expected_end_date)
        && end.as_str() < start.as_str()
    {
        return Err(ClinicalError::validation());
    }
    if (plan.alternative_label.is_some() || plan.is_selected_alternative.is_some())
        && plan.alternative_group_id.is_none()
    {
        return Err(ClinicalError::validation());
    }
    if let Some(group_id) = &plan.alternative_group_id {
        crate::shared_kernel::id::canonical_uuid_v7(group_id)
            .map_err(|_| ClinicalError::validation())?;
    }
    if plan.provisional_due_date.is_some()
        && plan
            .clinical_lifecycle_status
            .is_some_and(|s| s != ClinicalLifecycleStatus::InProgressProvisional)
    {
        return Err(ClinicalError::validation());
    }
    Ok(())
}

fn goal_payload(goal: &CarePlanGoal) -> Value {
    json!({
        "planId": goal.plan_id,
        "patientId": goal.patient_id,
        "description": goal.description,
        "goalKind": goal.goal_kind,
        "measurementKind": goal.measurement_kind,
        "targetValue": goal.target_value,
        "unit": goal.unit,
        "expectedResult": goal.expected_result,
        "referenceDescription": goal.reference_description,
        "dueDate": goal.due_date,
    })
}

fn action_payload(action: &CarePlanAction) -> Value {
    json!({
        "planId": action.plan_id,
        "patientId": action.patient_id,
        "description": action.description,
        "goalId": action.goal_id,
        "dueDate": action.due_date,
        "responsibleUserId": action.responsible_user_id,
    })
}

fn review_payload(review: &CarePlanReview) -> Value {
    json!({
        "planId": review.plan_id,
        "patientId": review.patient_id,
        "summary": review.summary,
        "findings": review.findings,
        "reviewedAt": review.reviewed_at,
        "nextReviewDate": review.next_review_date,
    })
}

fn draft<T: Serialize>(value: &T) -> Result<Value> {
    serde_json::to_value(value).map_err(|_| ClinicalError::validation())
}

fn ensure_plan_editable(plan: &CarePlan) -> Result<()> {
    if plan.record_status == RecordStatus::EnteredInError {
        return Err(ClinicalError::new(
            "INVALID_STATE_TRANSITION",
            "el plan de cuidado ya está anulado",
        ));
    }
    if matches!(
        plan.plan_status,
        CarePlanStatus::Closed | CarePlanStatus::Cancelled
    ) {
        return Err(ClinicalError::new(
            "INVALID_STATE_TRANSITION",
            "el plan de cuidado está cerrado o cancelado",
        ));
    }

    Ok(())
}

fn ensure_child_editable(record_status: RecordStatus) -> Result<()> {
    if record_status == RecordStatus::EnteredInError {
        return Err(ClinicalError::new(
            "INVALID_STATE_TRANSITION",
            "el registro de cuidado ya está anulado",
        ));
    }

    Ok(())
}

fn validate_target(target: &Option<Value>) -> Result<()> {
    if let Some(value) = target
        && !value.is_number()
        && !value.is_string()
    {
        return Err(ClinicalError::validation());
    }

    Ok(())
}

impl ClinicalRecords<'_> {
    fn visible_plan(&self, plan_id: &str) -> Result<CarePlan> {
        self.visible(Section::CarePlans, plan_id)
    }

    /// Child reads resolve on their own view, never on the plan view.
    pub(crate) fn visible_child<T: serde::de::DeserializeOwned>(
        &self,
        entity_type: &str,
        id: &str,
    ) -> Result<T> {
        self.authorize(
            Section::CarePlans,
            crate::components::identity::domain::ClinicalLevel::Read,
        )?;
        let view = super::adapters::outbound::stage_three_view(entity_type)
            .ok_or_else(ClinicalError::validation)?;
        super::application::read_entity_kind(
            self.connection,
            &self.access.context,
            view.table,
            view.entity_type,
            id,
        )?
        .visible()
        .cloned()
        .map(|state| serde_json::from_value(state).map_err(|_| ClinicalError::validation()))
        .transpose()?
        .ok_or_else(|| ClinicalError::new("NOT_FOUND", "registro de cuidado no disponible"))
    }

    /// Parent plan must exist, be valid, non-terminal, and belong to the patient.
    fn ensure_plan_parent(&self, plan_id: &str, patient_id: &str) -> Result<CarePlan> {
        let plan = self.visible_plan(plan_id)?;
        if plan.patient_id != patient_id {
            return Err(ClinicalError::validation());
        }
        ensure_plan_editable(&plan)?;

        Ok(plan)
    }

    fn ensure_single_selected_alternative(
        &self,
        patient_id: &str,
        alternative_group_id: Option<&str>,
        is_selected_alternative: Option<bool>,
        exclude_plan_id: Option<&str>,
    ) -> Result<()> {
        if is_selected_alternative != Some(true) {
            return Ok(());
        }
        let Some(group_id) = alternative_group_id else {
            return Ok(());
        };
        let ids = super::adapters::outbound::list_stage_three_ids(
            self.connection,
            &self.access.context,
            super::adapters::outbound::stage_three_view("care_plan")
                .ok_or_else(ClinicalError::validation)?,
            Some(patient_id),
            None,
        )?;
        for id in ids {
            if Some(id.as_str()) == exclude_plan_id {
                continue;
            }
            if let Ok(other) = self.visible_plan(&id)
                && other.record_status != RecordStatus::EnteredInError
                && other.alternative_group_id.as_deref() == Some(group_id)
                && other.is_selected_alternative == Some(true)
            {
                return Err(ClinicalError::new(
                    "CONFLICT",
                    "ya existe una alternativa elegida en este grupo",
                ));
            }
        }
        Ok(())
    }

    pub fn create_care_plan(
        &mut self,
        input: NewCarePlan,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        validate_present_text(Some(&input.title))?;
        let today = chrono::DateTime::<chrono::Utc>::from(clock.now()).date_naive();
        let overdue = is_provisional_overdue(
            input.clinical_lifecycle_status,
            input.provisional_due_date.as_ref(),
            today,
        );
        let id = ids.new_id().to_string();
        let plan = CarePlan {
            plan_id: id.clone(),
            patient_id: input.patient_id,
            title: input.title,
            encounter_id: input.encounter_id,
            condition_id: input.condition_id,
            plan_status: CarePlanStatus::Active,
            status_reason: None,
            purpose: input.purpose,
            start_date: input.start_date,
            expected_end_date: input.expected_end_date,
            captured_at_local: input.captured_at_local,
            treatment_phase: input.treatment_phase,
            clinical_lifecycle_status: input.clinical_lifecycle_status,
            alternative_group_id: input.alternative_group_id,
            alternative_label: input.alternative_label,
            is_selected_alternative: input.is_selected_alternative,
            provisional_due_date: input.provisional_due_date,
            is_provisional_overdue: overdue,
            record_status: RecordStatus::Valid,
            correction_reason: None,
            created_at: None,
            updated_at: None,
            version: 1,
        };
        validate_dental_plan_fields(&plan)?;
        self.ensure_single_selected_alternative(
            &plan.patient_id,
            plan.alternative_group_id.as_deref(),
            plan.is_selected_alternative,
            None,
        )?;

        let mut depends_on = Vec::new();
        if let Some(dep) =
            self.provisional_dependency_for_section(Section::Encounters, plan.encounter_id.as_deref())?
        {
            depends_on.push(dep);
        }
        if let Some(dep) =
            self.provisional_dependency_for_section(Section::Conditions, plan.condition_id.as_deref())?
            && !depends_on.contains(&dep)
        {
            depends_on.push(dep);
        }

        self.mutate(
            Mutation {
                section: Section::CarePlans,
                action: "CreatePatientCarePlan".into(),
                entity_type: "care_plan".into(),
                entity_id: id,
                patient_id: Some(plan.patient_id.clone()),
                review: None,
                depends_on,
                base: None,
                payload: plan_payload(&plan),
                draft: draft(&plan)?,
            },
            ids,
            clock,
        )
    }

    pub fn update_care_plan(
        &mut self,
        id: &str,
        base: EditBase,
        patch: Value,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        let mut plan = self.visible_plan(id)?;
        ensure_plan_editable(&plan)?;
        let mut state = serde_json::to_value(&plan).map_err(|_| ClinicalError::validation())?;
        let payload = apply_patch(
            &mut state,
            &patch,
            &[
                "title",
                "purpose",
                "startDate",
                "expectedEndDate",
                "planStatus",
                "statusReason",
                "capturedAtLocal",
                "treatmentPhase",
                "clinicalLifecycleStatus",
                "alternativeGroupId",
                "alternativeLabel",
                "isSelectedAlternative",
                "provisionalDueDate",
                "correctionReason",
            ],
            &["title"],
        )?;

        if state == serde_json::to_value(&plan).map_err(|_| ClinicalError::validation())? {
            return Ok(MutationOutcome::NoChanges);
        }

        plan = serde_json::from_value(state).map_err(|_| ClinicalError::validation())?;
        validate_present_text(Some(&plan.title))?;
        validate_dental_plan_fields(&plan)?;
        self.ensure_single_selected_alternative(
            &plan.patient_id,
            plan.alternative_group_id.as_deref(),
            plan.is_selected_alternative,
            Some(id),
        )?;
        plan.is_provisional_overdue = is_provisional_overdue(
            plan.clinical_lifecycle_status,
            plan.provisional_due_date.as_ref(),
            chrono::DateTime::<chrono::Utc>::from(clock.now()).date_naive(),
        );
        plan.version = next_version(plan.version, &Some(base.clone()))?;

        self.mutate(
            Mutation {
                section: Section::CarePlans,
                action: "UpdatePatientCarePlan".into(),
                entity_type: "care_plan".into(),
                entity_id: id.into(),
                patient_id: Some(plan.patient_id.clone()),
                review: None,
                depends_on: vec![],
                base: Some(base),
                payload,
                draft: draft(&plan)?,
            },
            ids,
            clock,
        )
    }

    pub fn invalidate_care_plan(
        &mut self,
        id: &str,
        base: EditBase,
        reason: Option<String>,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        let mut plan = self.visible_plan(id)?;
        ensure_plan_editable(&plan)?;
        validate_present_text(reason.as_deref())?;
        plan.record_status = RecordStatus::EnteredInError;
        plan.correction_reason = reason.clone();
        plan.version = next_version(plan.version, &Some(base.clone()))?;

        self.mutate(
            Mutation {
                section: Section::CarePlans,
                action: "InvalidatePatientCarePlan".into(),
                entity_type: "care_plan".into(),
                entity_id: id.into(),
                patient_id: Some(plan.patient_id.clone()),
                review: None,
                depends_on: vec![],
                base: Some(base),
                payload: json!({"correctionReason": reason}),
                draft: draft(&plan)?,
            },
            ids,
            clock,
        )
    }

    pub fn add_care_plan_goal(
        &mut self,
        input: NewCarePlanGoal,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        validate_present_text(Some(&input.description))?;
        validate_target(&input.target_value)?;
        let plan = self.ensure_plan_parent(&input.plan_id, &input.patient_id)?;
        let id = ids.new_id().to_string();
        let goal = CarePlanGoal {
            goal_id: id.clone(),
            plan_id: plan.plan_id.clone(),
            patient_id: input.patient_id,
            description: input.description,
            goal_kind: input.goal_kind,
            evaluation_status: GoalEvaluationStatus::Pending,
            evaluated_at: None,
            evaluated_by_user_id: None,
            evaluation_note: None,
            measurement_kind: input.measurement_kind,
            target_value: input.target_value,
            unit: input.unit,
            expected_result: input.expected_result,
            reference_description: input.reference_description,
            due_date: input.due_date,
            record_status: RecordStatus::Valid,
            correction_reason: None,
            created_at: None,
            updated_at: None,
            version: 1,
        };

        let depends_on: Vec<_> = self
            .provisional_dependency_for_section(Section::CarePlans, Some(&goal.plan_id))?
            .into_iter()
            .collect();

        self.mutate(
            Mutation {
                section: Section::CarePlans,
                action: "AddCarePlanGoal".into(),
                entity_type: "care_plan_goal".into(),
                entity_id: id,
                patient_id: Some(goal.patient_id.clone()),
                review: None,
                depends_on,
                base: None,
                payload: goal_payload(&goal),
                draft: draft(&goal)?,
            },
            ids,
            clock,
        )
    }

    pub fn update_care_plan_goal(
        &mut self,
        id: &str,
        base: EditBase,
        patch: Value,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        let mut goal: CarePlanGoal = self.visible_child("care_plan_goal", id)?;
        ensure_child_editable(goal.record_status)?;
        let mut state = serde_json::to_value(&goal).map_err(|_| ClinicalError::validation())?;
        let payload = apply_patch(
            &mut state,
            &patch,
            &[
                "description",
                "goalKind",
                "measurementKind",
                "targetValue",
                "unit",
                "expectedResult",
                "referenceDescription",
                "dueDate",
                "correctionReason",
            ],
            &["description", "goalKind"],
        )?;

        if state == serde_json::to_value(&goal).map_err(|_| ClinicalError::validation())? {
            return Ok(MutationOutcome::NoChanges);
        }

        goal = serde_json::from_value(state).map_err(|_| ClinicalError::validation())?;
        validate_present_text(Some(&goal.description))?;
        validate_target(&goal.target_value)?;
        goal.version = next_version(goal.version, &Some(base.clone()))?;

        self.mutate(
            Mutation {
                section: Section::CarePlans,
                action: "UpdateCarePlanGoal".into(),
                entity_type: "care_plan_goal".into(),
                entity_id: id.into(),
                patient_id: Some(goal.patient_id.clone()),
                review: None,
                depends_on: vec![],
                base: Some(base),
                payload,
                draft: draft(&goal)?,
            },
            ids,
            clock,
        )
    }

    /// Evaluation is independent of editing and completion; the note stays
    /// required-nullable in every projection.
    pub fn evaluate_care_plan_goal(
        &mut self,
        id: &str,
        base: EditBase,
        evaluation_status: GoalEvaluation,
        note: Option<String>,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        let mut goal: CarePlanGoal = self.visible_child("care_plan_goal", id)?;
        ensure_child_editable(goal.record_status)?;
        validate_present_text(note.as_deref())?;

        if goal.evaluation_status == evaluation_status && goal.evaluation_note == note {
            return Ok(MutationOutcome::NoChanges);
        }

        goal.evaluation_status = evaluation_status;
        goal.evaluated_by_user_id = Some(self.access.context.user_id.as_str().into());
        goal.evaluated_at = None;
        goal.evaluation_note = note;
        goal.version = next_version(goal.version, &Some(base.clone()))?;

        self.mutate(
            Mutation {
                section: Section::CarePlans,
                action: "EvaluateCarePlanGoal".into(),
                entity_type: "care_plan_goal".into(),
                entity_id: id.into(),
                patient_id: Some(goal.patient_id.clone()),
                review: None,
                depends_on: vec![],
                base: Some(base),
                payload: json!({"evaluationStatus": evaluation_status, "note": goal.evaluation_note}),
                draft: draft(&goal)?,
            },
            ids,
            clock,
        )
    }

    pub fn invalidate_care_plan_goal(
        &mut self,
        id: &str,
        base: EditBase,
        reason: Option<String>,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        let mut goal: CarePlanGoal = self.visible_child("care_plan_goal", id)?;
        ensure_child_editable(goal.record_status)?;
        validate_present_text(reason.as_deref())?;
        goal.record_status = RecordStatus::EnteredInError;
        goal.correction_reason = reason.clone();
        goal.version = next_version(goal.version, &Some(base.clone()))?;

        self.mutate(
            Mutation {
                section: Section::CarePlans,
                action: "InvalidateCarePlanGoal".into(),
                entity_type: "care_plan_goal".into(),
                entity_id: id.into(),
                patient_id: Some(goal.patient_id.clone()),
                review: None,
                depends_on: vec![],
                base: Some(base),
                payload: json!({"correctionReason": reason}),
                draft: draft(&goal)?,
            },
            ids,
            clock,
        )
    }

    pub fn add_care_plan_action(
        &mut self,
        input: NewCarePlanAction,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        validate_present_text(Some(&input.description))?;
        let plan = self.ensure_plan_parent(&input.plan_id, &input.patient_id)?;

        // A goal link must stay within the same plan and patient.
        if let Some(goal_id) = &input.goal_id {
            let goal: CarePlanGoal = self.visible_child("care_plan_goal", goal_id)?;
            if goal.plan_id != plan.plan_id || goal.patient_id != input.patient_id {
                return Err(ClinicalError::validation());
            }
            ensure_child_editable(goal.record_status)?;
        }

        let id = ids.new_id().to_string();
        let action = CarePlanAction {
            action_id: id.clone(),
            plan_id: plan.plan_id.clone(),
            goal_id: input.goal_id,
            patient_id: input.patient_id,
            description: input.description,
            completion_status: ActionCompletionStatus::NotCompleted,
            completed_at: None,
            completion_note: None,
            due_date: input.due_date,
            responsible_user_id: input.responsible_user_id,
            record_status: RecordStatus::Valid,
            correction_reason: None,
            created_at: None,
            updated_at: None,
            version: 1,
        };

        let mut depends_on = Vec::new();
        if let Some(dep) =
            self.provisional_dependency_for_section(Section::CarePlans, Some(&action.plan_id))?
        {
            depends_on.push(dep);
        }
        if let Some(dep) = self.provisional_dependency_for_kind(
            "clinical_care_plan_goal_view",
            "care_plan_goal",
            action.goal_id.as_deref(),
        )? && !depends_on.contains(&dep)
        {
            depends_on.push(dep);
        }

        self.mutate(
            Mutation {
                section: Section::CarePlans,
                action: "AddCarePlanAction".into(),
                entity_type: "care_plan_action".into(),
                entity_id: id,
                patient_id: Some(action.patient_id.clone()),
                review: None,
                depends_on,
                base: None,
                payload: action_payload(&action),
                draft: draft(&action)?,
            },
            ids,
            clock,
        )
    }

    pub fn update_care_plan_action(
        &mut self,
        id: &str,
        base: EditBase,
        patch: Value,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        let mut action: CarePlanAction = self.visible_child("care_plan_action", id)?;
        ensure_child_editable(action.record_status)?;

        if action.completion_status == ActionCompletionStatus::Completed {
            return Err(ClinicalError::new(
                "INVALID_STATE_TRANSITION",
                "la acción ya está completada",
            ));
        }

        let mut state = serde_json::to_value(&action).map_err(|_| ClinicalError::validation())?;
        let payload = apply_patch(
            &mut state,
            &patch,
            &[
                "description",
                "dueDate",
                "responsibleUserId",
                "correctionReason",
            ],
            &["description"],
        )?;

        if state == serde_json::to_value(&action).map_err(|_| ClinicalError::validation())? {
            return Ok(MutationOutcome::NoChanges);
        }

        action = serde_json::from_value(state).map_err(|_| ClinicalError::validation())?;
        validate_present_text(Some(&action.description))?;
        action.version = next_version(action.version, &Some(base.clone()))?;

        self.mutate(
            Mutation {
                section: Section::CarePlans,
                action: "UpdateCarePlanAction".into(),
                entity_type: "care_plan_action".into(),
                entity_id: id.into(),
                patient_id: Some(action.patient_id.clone()),
                review: None,
                depends_on: vec![],
                base: Some(base),
                payload,
                draft: draft(&action)?,
            },
            ids,
            clock,
        )
    }

    /// Completion records its own time and note; it never evaluates the goal
    /// or closes the plan.
    pub fn complete_care_plan_action(
        &mut self,
        id: &str,
        base: EditBase,
        completed_at: Option<String>,
        completion_note: Option<String>,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        let mut action: CarePlanAction = self.visible_child("care_plan_action", id)?;
        ensure_child_editable(action.record_status)?;
        validate_present_text(completion_note.as_deref())?;

        if action.completion_status == ActionCompletionStatus::Completed {
            return Ok(MutationOutcome::NoChanges);
        }

        action.completion_status = ActionCompletionStatus::Completed;
        action.completed_at = completed_at;
        action.completion_note = completion_note;
        action.version = next_version(action.version, &Some(base.clone()))?;

        self.mutate(
            Mutation {
                section: Section::CarePlans,
                action: "CompleteCarePlanAction".into(),
                entity_type: "care_plan_action".into(),
                entity_id: id.into(),
                patient_id: Some(action.patient_id.clone()),
                review: None,
                depends_on: vec![],
                base: Some(base),
                payload: json!({"completedAt": action.completed_at, "completionNote": action.completion_note}),
                draft: draft(&action)?,
            },
            ids,
            clock,
        )
    }

    pub fn invalidate_care_plan_action(
        &mut self,
        id: &str,
        base: EditBase,
        reason: Option<String>,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        let mut action: CarePlanAction = self.visible_child("care_plan_action", id)?;
        ensure_child_editable(action.record_status)?;
        validate_present_text(reason.as_deref())?;
        action.record_status = RecordStatus::EnteredInError;
        action.correction_reason = reason.clone();
        action.version = next_version(action.version, &Some(base.clone()))?;

        self.mutate(
            Mutation {
                section: Section::CarePlans,
                action: "InvalidateCarePlanAction".into(),
                entity_type: "care_plan_action".into(),
                entity_id: id.into(),
                patient_id: Some(action.patient_id.clone()),
                review: None,
                depends_on: vec![],
                base: Some(base),
                payload: json!({"correctionReason": reason}),
                draft: draft(&action)?,
            },
            ids,
            clock,
        )
    }

    /// Reviews record communicated facts only; no goal, action, or plan state
    /// changes as a side effect.
    pub fn add_care_plan_review(
        &mut self,
        input: NewCarePlanReview,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        validate_present_text(Some(&input.summary))?;
        validate_present_text(input.findings.as_deref())?;
        let plan = self.ensure_plan_parent(&input.plan_id, &input.patient_id)?;
        let id = ids.new_id().to_string();
        let reviewed_at = input.reviewed_at.unwrap_or_else(|| {
            clock
                .now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|duration| {
                    chrono::DateTime::<chrono::Utc>::from_timestamp_millis(
                        duration.as_millis() as i64
                    )
                    .map(|value| value.to_rfc3339())
                    .unwrap_or_default()
                })
                .unwrap_or_default()
        });
        let review = CarePlanReview {
            review_id: id.clone(),
            plan_id: plan.plan_id.clone(),
            patient_id: input.patient_id,
            reviewed_at,
            summary: input.summary,
            findings: input.findings,
            next_review_date: input.next_review_date,
            record_status: RecordStatus::Valid,
            correction_reason: None,
            created_at: None,
            updated_at: None,
            version: 1,
        };

        let depends_on: Vec<_> = self
            .provisional_dependency_for_section(Section::CarePlans, Some(&review.plan_id))?
            .into_iter()
            .collect();

        self.mutate(
            Mutation {
                section: Section::CarePlans,
                action: "AddCarePlanReview".into(),
                entity_type: "care_plan_review".into(),
                entity_id: id,
                patient_id: Some(review.patient_id.clone()),
                review: None,
                depends_on,
                base: None,
                payload: review_payload(&review),
                draft: draft(&review)?,
            },
            ids,
            clock,
        )
    }

    pub fn invalidate_care_plan_review(
        &mut self,
        id: &str,
        base: EditBase,
        reason: Option<String>,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        let mut review: CarePlanReview = self.visible_child("care_plan_review", id)?;
        ensure_child_editable(review.record_status)?;
        validate_present_text(reason.as_deref())?;
        review.record_status = RecordStatus::EnteredInError;
        review.correction_reason = reason.clone();
        review.version = next_version(review.version, &Some(base.clone()))?;

        self.mutate(
            Mutation {
                section: Section::CarePlans,
                action: "InvalidateCarePlanReview".into(),
                entity_type: "care_plan_review".into(),
                entity_id: id.into(),
                patient_id: Some(review.patient_id.clone()),
                review: None,
                depends_on: vec![],
                base: Some(base),
                payload: json!({"correctionReason": reason}),
                draft: draft(&review)?,
            },
            ids,
            clock,
        )
    }

    /// Lists care children (goals, actions, reviews) by plan with merged
    /// provisional rows. Table and parent path come from the fixed view map.
    pub fn list_care_children(
        &self,
        entity_type: &str,
        patient_id: &str,
        plan_id: &str,
    ) -> Result<Vec<super::application::EntityView>> {
        self.authorize(
            Section::CarePlans,
            crate::components::identity::domain::ClinicalLevel::Read,
        )?;
        let view = super::adapters::outbound::stage_three_view(entity_type)
            .ok_or_else(ClinicalError::validation)?;
        let ids = super::adapters::outbound::list_stage_three_ids(
            self.connection,
            &self.access.context,
            view,
            Some(patient_id),
            Some(("planId", plan_id)),
        )?;
        ids.into_iter()
            .map(|id| {
                super::application::read_entity_kind(
                    self.connection,
                    &self.access.context,
                    view.table,
                    view.entity_type,
                    &id,
                )
            })
            .collect()
    }

    /// Detail read for one care child on its own view.
    pub fn care_child_view(
        &self,
        entity_type: &str,
        id: &str,
    ) -> Result<super::application::EntityView> {
        self.authorize(
            Section::CarePlans,
            crate::components::identity::domain::ClinicalLevel::Read,
        )?;
        let view = super::adapters::outbound::stage_three_view(entity_type)
            .ok_or_else(ClinicalError::validation)?;
        super::application::read_entity_kind(
            self.connection,
            &self.access.context,
            view.table,
            view.entity_type,
            id,
        )
    }
}
