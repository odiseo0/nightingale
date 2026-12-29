use crate::components::clinical_records::adapters::inbound::BaseDto;
use serde_json::{Value, json};

#[test]
fn ipc_bases_reject_ambiguity_scope_and_unknown_fields() {
    for value in [
        json!({"acceptedVersion":1,"operationId":"019a1234-0000-7000-8000-000000000010"}),
        json!({}),
        json!({"acceptedVersion":0}),
    ] {
        assert!(
            serde_json::from_value::<BaseDto>(value.clone()).is_ok_and(|base| base.base().is_err())
                || serde_json::from_value::<BaseDto>(value).is_err()
        );
    }
    assert!(
        serde_json::from_value::<BaseDto>(json!({"acceptedVersion":1,"accountId":"foreign"}))
            .is_err()
    );
}

#[test]
fn clinical_commands_are_registered_with_specific_permissions() {
    let commands = [
        "clinical_set_sex_at_birth",
        "clinical_set_perinatal_profile",
        "clinical_compute_local_growth",
        "clinical_compute_local_pediatric_vitals",
        "clinical_evaluate_local_immunization_schedule",
        "clinical_list_pediatric_development",
        "clinical_record_pediatric_development",
        "clinical_update_pediatric_development",
        "clinical_invalidate_pediatric_development",
        "clinical_list_pediatric_screenings",
        "clinical_record_pediatric_screening",
        "clinical_update_pediatric_screening",
        "clinical_invalidate_pediatric_screening",
        "clinical_create_condition",
        "clinical_update_condition",
        "clinical_invalidate_condition",
        "clinical_set_section_review",
        "clinical_create_allergy",
        "clinical_update_allergy",
        "clinical_invalidate_allergy",
        "clinical_create_encounter",
        "clinical_update_encounter",
        "clinical_invalidate_encounter",
        "clinical_close_encounter",
        "clinical_add_encounter_addendum",
        "clinical_list_encounter_addenda",
        "clinical_get_encounter_addendum",
        "clinical_create_note",
        "clinical_update_note",
        "clinical_invalidate_note",
        "clinical_create_antecedent",
        "clinical_update_antecedent",
        "clinical_invalidate_antecedent",
        "clinical_record_measurement",
        "clinical_correct_measurement",
        "clinical_invalidate_measurement",
        "clinical_record_immunization",
        "clinical_update_immunization",
        "clinical_invalidate_immunization",
        "clinical_get_profile",
        "clinical_get_profile_view",
        "clinical_get_section_review",
        "clinical_list_conditions",
        "clinical_list_allergies",
        "clinical_list_encounters",
        "clinical_list_notes",
        "clinical_list_antecedents",
        "clinical_list_immunizations",
        "clinical_get_last_visit",
        "clinical_get_measurement_summary",
        "clinical_get_history",
        "clinical_get_condition",
        "clinical_get_allergy",
        "clinical_get_encounter",
        "clinical_get_note",
        "clinical_get_antecedent",
        "clinical_get_immunization",
        "clinical_get_measurement",
        "clinical_list_measurements",
        "clinical_list_measurement_views",
        "clinical_list_report_attachments",
        "clinical_list_specialty_template_versions",
        "account_set_member_clinical_permissions",
    ];
    let lib = include_str!("../../../lib.rs");
    let build = include_str!("../../../../build.rs");
    let capabilities: Value =
        serde_json::from_str(include_str!("../../../../capabilities/default.json")).unwrap();
    for command in commands {
        assert!(lib.contains(command), "{command}");
        assert!(build.contains(&format!("\"{command}\"")), "{command}");
        let permission = format!("allow-{}", command.replace('_', "-"));
        assert!(
            capabilities["permissions"]
                .as_array()
                .unwrap()
                .contains(&json!(permission)),
            "{permission}"
        );
    }
    assert!(!lib.contains("clinical_execute"));
}
