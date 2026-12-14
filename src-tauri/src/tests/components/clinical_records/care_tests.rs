use super::test_support::*;
use crate::components::clinical_records::application::{
    ClinicalRecords, EditBase, MutationOutcome, Section,
};
use crate::components::clinical_records::care::{
    CarePlanAction, CarePlanGoal, CarePlanReview, GoalEvaluation, NewCarePlan, NewCarePlanAction,
    NewCarePlanGoal, NewCarePlanReview,
};
use crate::components::sync::adapters::remote_models::{
    ActionCompletionStatus, CarePlanStatus, GoalEvaluationStatus,
};
use crate::shared_kernel::{SystemClock, UuidV7Generator};
use rusqlite::params;
use serde_json::json;

fn new_plan(patient: &str, title: &str) -> NewCarePlan {
    serde_json::from_value(json!({
        "patientId": patient,
        "title": title,
        "startDate": "2026-11-20"
    }))
    .unwrap()
}

fn local_id(db: &Database, entity_type: &str) -> String {
    db.open()
        .query_row(
            "SELECT entity_id FROM clinical_local WHERE entity_type=?1 ORDER BY created_at DESC LIMIT 1",
            [entity_type],
            |row| row.get(0),
        )
        .unwrap()
}

fn provisional_base(db: &Database, entity_type: &str, id: &str) -> EditBase {
    let connection = db.open();
    let operation_id: String = connection
        .query_row(
            "SELECT operation_id FROM clinical_local WHERE entity_type=?1 AND entity_id=?2 ORDER BY created_at DESC LIMIT 1",
            params![entity_type, id],
            |row| row.get(0),
        )
        .unwrap();
    EditBase::LocalOperation(crate::shared_kernel::id::OperationId::try_from(operation_id).unwrap())
}

#[test]
fn care_plans_support_preventive_plans_and_terminal_transitions() {
    let db = Database::new();
    let patient = "019a1234-0000-7000-8000-000000000010";
    let plan_id = {
        let mut connection = db.open();
        let mut records = ClinicalRecords {
            connection: &mut connection,
            access: &access(),
        };
        // Preventive plan: no condition, no encounter.
        let outcome = records
            .create_care_plan(
                new_plan(patient, "Synthetic preventive plan"),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap();
        assert!(matches!(outcome, MutationOutcome::Saved { .. }));
        let stored = local_id(&db, "care_plan");
        crate::shared_kernel::id::canonical_uuid_v7(&stored).unwrap();
        stored
    };

    let mut connection = db.open();
    let mut records = ClinicalRecords {
        connection: &mut connection,
        access: &access(),
    };
    let base = provisional_base(&db, "care_plan", &plan_id);
    // Suspend with a reason.
    let outcome = records
        .update_care_plan(
            &plan_id,
            base.clone(),
            json!({"planStatus": "suspended", "statusReason": "Synthetic suspension"}),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap();
    assert!(matches!(outcome, MutationOutcome::Saved { .. }));

    // A stale accepted base on an editable plan conflicts and keeps the proposal.
    let outcome = records
        .update_care_plan(
            &plan_id,
            EditBase::Accepted(1),
            json!({"title": "Nope"}),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap_err();
    assert_eq!(outcome.code, "VERSION_CONFLICT");

    // Closing is terminal: further edits fail with INVALID_STATE_TRANSITION.
    let base = provisional_base(&db, "care_plan", &plan_id);
    let outcome = records
        .update_care_plan(
            &plan_id,
            base.clone(),
            json!({"planStatus": "closed"}),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap();
    assert!(matches!(outcome, MutationOutcome::Saved { .. }));
    let outcome = records
        .update_care_plan(
            &plan_id,
            base,
            json!({"title": "Nope"}),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap_err();
    assert_eq!(outcome.code, "INVALID_STATE_TRANSITION");

    // Stale accepted bases on a terminal plan are rejected before any write.
    let outcome = records
        .update_care_plan(
            &plan_id,
            EditBase::Accepted(1),
            json!({"title": "Nope"}),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap_err();
    assert_eq!(outcome.code, "INVALID_STATE_TRANSITION");

    // A plan from another patient cannot anchor children.
    let outcome = records
        .add_care_plan_goal(
            serde_json::from_value(json!({
                "planId": plan_id,
                "patientId": "019a1234-0000-7000-8000-000000000099",
                "description": "Synthetic goal",
                "goalKind": "narrative"
            }))
            .unwrap(),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap_err();
    assert_eq!(outcome.code, "VALIDATION_ERROR");
}

#[test]
fn care_goals_keep_evaluation_independent_with_required_nullable_note() {
    let db = Database::new();
    let patient = "019a1234-0000-7000-8000-000000000010";
    let plan_id = {
        let mut connection = db.open();
        let mut records = ClinicalRecords {
            connection: &mut connection,
            access: &access(),
        };
        records
            .create_care_plan(
                new_plan(patient, "Synthetic plan"),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap();
        local_id(&db, "care_plan")
    };

    let mut connection = db.open();
    let mut records = ClinicalRecords {
        connection: &mut connection,
        access: &access(),
    };
    // Measurable goal with a zero target keeps zero.
    records
        .add_care_plan_goal(
            serde_json::from_value::<NewCarePlanGoal>(json!({
                "planId": plan_id,
                "patientId": patient,
                "description": "Synthetic measurable goal",
                "goalKind": "measurable",
                "measurementKind": "weight",
                "targetValue": 0,
                "unit": "kg",
                "dueDate": "2027-02"
            }))
            .unwrap(),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap();
    let goal_id = local_id(&db, "care_plan_goal");

    // Evaluate with a note, then edit the description: evaluation is independent.
    let base = provisional_base(&db, "care_plan_goal", &goal_id);
    records
        .evaluate_care_plan_goal(
            &goal_id,
            base,
            GoalEvaluation::Achieved,
            Some("Synthetic evaluation".into()),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap();
    let goal: CarePlanGoal = records
        .visible_child::<CarePlanGoal>("care_plan_goal", &goal_id)
        .unwrap();
    assert_eq!(goal.evaluation_status, GoalEvaluationStatus::Achieved);
    assert_eq!(
        goal.evaluation_note.as_deref(),
        Some("Synthetic evaluation")
    );
    assert_eq!(goal.target_value, Some(json!(0)));

    // Evaluation with the same status and note is NO_CHANGES.
    let base = provisional_base(&db, "care_plan_goal", &goal_id);
    let outcome = records
        .evaluate_care_plan_goal(
            &goal_id,
            base,
            GoalEvaluation::Achieved,
            Some("Synthetic evaluation".into()),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap();
    assert!(matches!(outcome, MutationOutcome::NoChanges));

    // Unknown patch fields and non-numeric targets fail.
    let base = provisional_base(&db, "care_plan_goal", &goal_id);
    let outcome = records
        .update_care_plan_goal(
            &goal_id,
            base.clone(),
            json!({"unexpected": true}),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap_err();
    assert_eq!(outcome.code, "VALIDATION_ERROR");
    let outcome = records
        .update_care_plan_goal(
            &goal_id,
            base,
            json!({"targetValue": {"bad": true}}),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap_err();
    assert_eq!(outcome.code, "VALIDATION_ERROR");
}

#[test]
fn care_actions_link_goals_within_the_plan_and_complete_independently() {
    let db = Database::new();
    let patient = "019a1234-0000-7000-8000-000000000010";
    let (plan_id, other_plan_id) = {
        let mut connection = db.open();
        let mut records = ClinicalRecords {
            connection: &mut connection,
            access: &access(),
        };
        records
            .create_care_plan(new_plan(patient, "Plan A"), &UuidV7Generator, &SystemClock)
            .unwrap();
        let first = local_id(&db, "care_plan");
        records
            .create_care_plan(new_plan(patient, "Plan B"), &UuidV7Generator, &SystemClock)
            .unwrap();
        (first, local_id(&db, "care_plan"))
    };

    let mut connection = db.open();
    let mut records = ClinicalRecords {
        connection: &mut connection,
        access: &access(),
    };
    records
        .add_care_plan_goal(
            serde_json::from_value::<NewCarePlanGoal>(json!({
                "planId": plan_id,
                "patientId": patient,
                "description": "Synthetic goal",
                "goalKind": "narrative"
            }))
            .unwrap(),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap();
    let goal_id = local_id(&db, "care_plan_goal");

    // Cross-plan goal link is rejected.
    let outcome = records
        .add_care_plan_action(
            serde_json::from_value::<NewCarePlanAction>(json!({
                "planId": other_plan_id,
                "patientId": patient,
                "description": "Synthetic action",
                "goalId": goal_id
            }))
            .unwrap(),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap_err();
    assert_eq!(outcome.code, "VALIDATION_ERROR");

    // Same-plan link works.
    records
        .add_care_plan_action(
            serde_json::from_value::<NewCarePlanAction>(json!({
                "planId": plan_id,
                "patientId": patient,
                "description": "Synthetic action",
                "goalId": goal_id,
                "dueDate": "2026-12-01"
            }))
            .unwrap(),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap();
    let action_id = local_id(&db, "care_plan_action");

    // Completing the action does not evaluate the goal or close the plan.
    let base = provisional_base(&db, "care_plan_action", &action_id);
    records
        .complete_care_plan_action(
            &action_id,
            base,
            Some("2026-11-21T10:00:00Z".into()),
            Some("Synthetic completion".into()),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap();
    let action: CarePlanAction = records
        .visible_child::<CarePlanAction>("care_plan_action", &action_id)
        .unwrap();
    assert_eq!(action.completion_status, ActionCompletionStatus::Completed);
    let goal: CarePlanGoal = records
        .visible_child::<CarePlanGoal>("care_plan_goal", &goal_id)
        .unwrap();
    assert_eq!(goal.evaluation_status, GoalEvaluationStatus::Pending);
    let plan: crate::components::clinical_records::care::CarePlan = records
        .visible_child::<crate::components::clinical_records::care::CarePlan>("care_plan", &plan_id)
        .unwrap();
    assert_eq!(plan.plan_status, CarePlanStatus::Active);

    // Completed actions reject further edits; double completion is NO_CHANGES.
    let base = provisional_base(&db, "care_plan_action", &action_id);
    let outcome = records
        .update_care_plan_action(
            &action_id,
            base.clone(),
            json!({"description": "Nope"}),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap_err();
    assert_eq!(outcome.code, "INVALID_STATE_TRANSITION");
    let outcome = records
        .complete_care_plan_action(&action_id, base, None, None, &UuidV7Generator, &SystemClock)
        .unwrap();
    assert!(matches!(outcome, MutationOutcome::NoChanges));
}

#[test]
fn care_reviews_record_facts_only_without_side_effects() {
    let db = Database::new();
    let patient = "019a1234-0000-7000-8000-000000000010";
    let plan_id = {
        let mut connection = db.open();
        let mut records = ClinicalRecords {
            connection: &mut connection,
            access: &access(),
        };
        records
            .create_care_plan(
                new_plan(patient, "Synthetic plan"),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap();
        local_id(&db, "care_plan")
    };

    let mut connection = db.open();
    let mut records = ClinicalRecords {
        connection: &mut connection,
        access: &access(),
    };
    records
        .add_care_plan_review(
            serde_json::from_value::<NewCarePlanReview>(json!({
                "planId": plan_id,
                "patientId": patient,
                "summary": "Synthetic summary",
                "findings": "Synthetic findings",
                "nextReviewDate": "2027-02-10"
            }))
            .unwrap(),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap();
    let review_id = local_id(&db, "care_plan_review");
    let review: CarePlanReview = records
        .visible_child::<CarePlanReview>("care_plan_review", &review_id)
        .unwrap();
    assert_eq!(review.summary, "Synthetic summary");
    assert!(
        review.reviewed_at.contains('T'),
        "reviewedAt defaults to now"
    );

    // No goal, action, or plan transition was inferred.
    let plan: crate::components::clinical_records::care::CarePlan = records
        .visible_child::<crate::components::clinical_records::care::CarePlan>("care_plan", &plan_id)
        .unwrap();
    assert_eq!(plan.plan_status, CarePlanStatus::Active);
    assert_eq!(plan.version, 1);

    // Invalidating the review is terminal and side-effect free.
    let base = provisional_base(&db, "care_plan_review", &review_id);
    records
        .invalidate_care_plan_review(
            &review_id,
            base,
            Some("Synthetic invalidation".into()),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap();
    let review: CarePlanReview = records
        .visible_child::<CarePlanReview>("care_plan_review", &review_id)
        .unwrap();
    assert_eq!(
        review.record_status,
        crate::components::clinical_records::domain::RecordStatus::EnteredInError
    );
}

#[test]
fn care_permissions_gate_the_whole_domain() {
    let db = Database::new();
    let patient = "019a1234-0000-7000-8000-000000000010";
    let mut denied = access();
    {
        let permissions = denied.clinical_permissions.as_mut().unwrap();
        permissions.care_plans = serde_json::from_value(json!("none")).unwrap();
    }
    let mut connection = db.open();
    let mut records = ClinicalRecords {
        connection: &mut connection,
        access: &denied,
    };
    let outcome = records
        .create_care_plan(
            new_plan(patient, "Synthetic plan"),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap_err();
    assert_eq!(outcome.code, "PERMISSION_DENIED");
    assert!(records.list(Section::CarePlans, patient).is_err());
}

#[test]
fn care_online_routes_cover_all_twelve_contract_paths() {
    use crate::components::clinical_records::adapters::online::{CareChildKind, ClinicalOnline};
    use crate::platform::{
        config::APIConfig, http::APITransport, secrets::Secret, test_api::TestApi,
    };

    tauri::async_runtime::block_on(async {
        let patient = "019a1234-0000-7000-8000-000000000010";
        let plan = "019a1234-0000-7000-8000-000000000020";
        let child = "019a1234-0000-7000-8000-000000000030";
        let base = format!("patients/{patient}/care-plans");
        let expected = [
            format!("{base}?page=1&shows=100"),
            format!("{base}/{plan} "),
            format!("{base}/{plan}/history "),
            format!("{base}/{plan}/goals?page=2&shows=50"),
            format!("{base}/{plan}/goals/{child} "),
            format!("{base}/{plan}/goals/{child}/history "),
            format!("{base}/{plan}/actions?page=1&shows=100"),
            format!("{base}/{plan}/actions/{child} "),
            format!("{base}/{plan}/actions/{child}/history "),
            format!("{base}/{plan}/reviews?page=1&shows=100"),
            format!("{base}/{plan}/reviews/{child} "),
            format!("{base}/{plan}/reviews/{child}/history "),
        ];
        let seen = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
        let seen_clone = seen.clone();
        let api = TestApi::new(12, move |request| {
            let line = request.lines().next().unwrap();
            let raw = line
                .trim_start_matches("GET ")
                .trim_end_matches(" HTTP/1.1");
            let path = raw.split('/').skip(4).collect::<Vec<_>>().join("/");
            let with_query = if path.contains('?') {
                path
            } else {
                format!("{path} ")
            };
            seen_clone.lock().unwrap().push(with_query);
            (200, serde_json::json!({"items":[],"total":0}))
        });
        let http = APITransport::new(APIConfig::parse(&api.url).unwrap()).unwrap();
        let secret = Secret::new("synthetic".into()).unwrap();
        let online = ClinicalOnline {
            http: &http,
            token: &secret,
            access: &access(),
        };

        online.care_plan_list(patient, 1, 100).await.unwrap();
        online.care_plan_detail(patient, plan).await.unwrap();
        online.care_plan_history(patient, plan).await.unwrap();
        for (kind, page, shows) in [
            (CareChildKind::Goal, 2, 50),
            (CareChildKind::Action, 1, 100),
            (CareChildKind::Review, 1, 100),
        ] {
            online
                .care_child_list(patient, plan, kind, page, shows)
                .await
                .unwrap();
            online
                .care_child_detail(patient, plan, kind, child)
                .await
                .unwrap();
            online
                .care_child_history(patient, plan, kind, child)
                .await
                .unwrap();
        }
        api.finish();

        let mut seen = seen.lock().unwrap().clone();
        seen.sort();
        let mut expected = expected.to_vec();
        expected.sort();
        assert_eq!(seen, expected, "all twelve care routes must be consumed");
    });
}

#[test]
fn dental_care_plans_3c_phases_plan_abc_provisionals_and_zero_finances() {
    use crate::components::clinical_records::care::{
        AlternativeLabel, CarePlan, ClinicalLifecycleStatus, TreatmentPhase, is_provisional_overdue,
    };

    // Pure overdue oracle checks.
    let today = chrono::NaiveDate::from_ymd_opt(2026, 12, 14).unwrap();
    let past: crate::components::clinical_records::domain::ClinicalDate =
        serde_json::from_value(json!("2026-12-01")).unwrap();
    let future: crate::components::clinical_records::domain::ClinicalDate =
        serde_json::from_value(json!("2027-01-15")).unwrap();
    assert!(is_provisional_overdue(
        Some(ClinicalLifecycleStatus::InProgressProvisional),
        Some(&past),
        today
    ));
    assert!(!is_provisional_overdue(
        Some(ClinicalLifecycleStatus::InProgressProvisional),
        Some(&future),
        today
    ));
    assert!(!is_provisional_overdue(
        Some(ClinicalLifecycleStatus::Completed),
        Some(&past),
        today
    ));

    // Financial/pricing fields are strictly forbidden by deny_unknown_fields.
    assert!(
        serde_json::from_value::<NewCarePlan>(json!({
            "patientId": "019a1234-0000-7000-8000-000000000010",
            "title": "Plan A",
            "price": 100
        }))
        .is_err()
    );

    let db = Database::new();
    let patient = "019a1234-0000-7000-8000-000000000010";
    let group_id = "019a1234-0000-7000-8000-000000000099";

    let mut connection = db.open();
    let mut records = ClinicalRecords {
        connection: &mut connection,
        access: &access(),
    };

    let plan_a = serde_json::from_value::<NewCarePlan>(json!({
        "patientId": patient,
        "title": "Plan A · Corona cerámica",
        "treatmentPhase": "4_rehabilitation_prosthetic_orthodontic",
        "clinicalLifecycleStatus": "in_progress_provisional",
        "alternativeGroupId": group_id,
        "alternativeLabel": "plan_a",
        "isSelectedAlternative": true,
        "provisionalDueDate": "2020-01-10"
    }))
    .unwrap();
    records
        .create_care_plan(plan_a, &UuidV7Generator, &SystemClock)
        .unwrap();
    let plan_a_id = local_id(&db, "care_plan");
    let loaded_a: CarePlan = records.visible_child("care_plan", &plan_a_id).unwrap();
    assert_eq!(
        loaded_a.treatment_phase,
        Some(TreatmentPhase::RehabilitationProstheticOrthodontic)
    );
    assert_eq!(loaded_a.alternative_label, Some(AlternativeLabel::PlanA));
    assert_eq!(loaded_a.is_selected_alternative, Some(true));
    assert!(loaded_a.is_provisional_overdue);

    // Second selected alternative in the same group is rejected with CONFLICT.
    let plan_b_conflict = serde_json::from_value::<NewCarePlan>(json!({
        "patientId": patient,
        "title": "Plan B · Puente",
        "treatmentPhase": "4_rehabilitation_prosthetic_orthodontic",
        "alternativeGroupId": group_id,
        "alternativeLabel": "plan_b",
        "isSelectedAlternative": true
    }))
    .unwrap();
    let err = records
        .create_care_plan(plan_b_conflict, &UuidV7Generator, &SystemClock)
        .unwrap_err();
    assert_eq!(err.code, "CONFLICT");

    // Non-selected alternative in the same group succeeds.
    let plan_b_discarded = serde_json::from_value::<NewCarePlan>(json!({
        "patientId": patient,
        "title": "Plan B · Puente",
        "treatmentPhase": "4_rehabilitation_prosthetic_orthodontic",
        "alternativeGroupId": group_id,
        "alternativeLabel": "plan_b",
        "isSelectedAlternative": false
    }))
    .unwrap();
    records
        .create_care_plan(plan_b_discarded, &UuidV7Generator, &SystemClock)
        .unwrap();
}
