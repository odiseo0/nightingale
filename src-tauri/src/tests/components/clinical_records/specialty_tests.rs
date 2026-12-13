//! Specialty template and versioned record scenarios (T23–T24, F14):
//! account-scoped template versions, typed value validation against the
//! selected accepted template version, and the immutable applied version.
use super::test_support::*;
use crate::components::clinical_records::application::{
    ClinicalRecords, EditBase, MutationOutcome,
};
use crate::components::clinical_records::specialty::{
    NewSpecialtyRecord, NewSpecialtyTemplate, SpecialtyFieldKind, SpecialtyRecord,
    SpecialtyTemplate, SpecialtyTemplateStatus,
};
use crate::components::identity::domain::AccountAccess;
use crate::shared_kernel::{SystemClock, UuidV7Generator};
use rusqlite::params;
use serde_json::{Value, json};

fn with_records<T>(
    access: &AccountAccess,
    db: &Database,
    work: impl FnOnce(&mut ClinicalRecords<'_>) -> T,
) -> T {
    let mut connection = db.open();
    let mut records = ClinicalRecords {
        connection: &mut connection,
        access,
    };
    work(&mut records)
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

fn new_template(name: &str) -> NewSpecialtyTemplate {
    serde_json::from_value::<NewSpecialtyTemplate>(json!({
        "name": name,
        "specialty": "dentistry",
        "changeNote": "Synthetic initial version",
        "fields": template_fields()
    }))
    .unwrap()
}

fn new_record(patient: &str, template: &str) -> NewSpecialtyRecord {
    serde_json::from_value::<NewSpecialtyRecord>(json!({
        "templateId": template,
        "patientId": patient,
        "recordedAt": "2026-11-20T12:00:00Z",
        "values": [
            {"fieldKey":"notes","valueText":"Synthetic value"},
            {"fieldKey":"count","valueNumber":0},
            {"fieldKey":"active","valueBoolean":false},
            {"fieldKey":"when","valueDate":"2026-11"}
        ]
    }))
    .unwrap()
}

fn template_fields() -> Value {
    json!([
        {"fieldKey":"notes","label":"Synthetic notes","fieldKind":"text","displayOrder":1,"required":true},
        {"fieldKey":"count","label":"Synthetic count","fieldKind":"number","displayOrder":2,"required":false},
        {"fieldKey":"active","label":"Synthetic flag","fieldKind":"boolean","displayOrder":3,"required":false},
        {"fieldKey":"when","label":"Synthetic date","fieldKind":"date_partial","displayOrder":4,"required":false}
    ])
}

/// Seeds an accepted template version directly in the accepted view, the same
/// way the projector writes a confirmed remote version.
fn seed_accepted_template(
    db: &Database,
    template_id: &str,
    name: &str,
    status: &str,
    version: i64,
    fields: Value,
) {
    use crate::components::clinical_records::adapters::outbound::{
        StageThreeIdentity, stage_three_view, upsert_stage_three,
    };
    let mut connection = db.open();
    let tx = connection.transaction().unwrap();
    upsert_stage_three(
        &tx,
        &scope(),
        stage_three_view("specialty_template").unwrap(),
        StageThreeIdentity::Template {
            template_id,
            template_version: version,
        },
        &[],
        &json!({
            "templateId": template_id,
            "name": name,
            "specialty": "dentistry",
            "templateStatus": status,
            "changeNote": "Synthetic accepted version",
            "version": version,
            "fields": fields,
        }),
        version,
    )
    .unwrap();
    tx.commit().unwrap();
}

fn visible_record(records: &ClinicalRecords<'_>, record_id: &str) -> SpecialtyRecord {
    records
        .specialty_record_view(record_id)
        .unwrap()
        .visible()
        .cloned()
        .map(|state| serde_json::from_value(state).unwrap())
        .unwrap()
}

#[test]
fn specialty_templates_publish_versions_and_retire_keeps_history() {
    let db = Database::new();
    let outcome = with_records(&access(), &db, |records| {
        records
            .create_specialty_template(
                new_template("Synthetic template"),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap()
    });
    let template_id = match outcome {
        MutationOutcome::Saved { operation_id } => {
            assert!(!operation_id.is_empty());
            let connection = db.open();
            let patient: Option<String> = connection
                .query_row(
                    "SELECT patient_id FROM clinical_local WHERE entity_type='specialty_template' AND entity_id=?1",
                    [local_id(&db, "specialty_template")],
                    |row| row.get(0),
                )
                .unwrap();
            assert_eq!(patient, None, "account-scoped intentions carry no patient");
            local_id(&db, "specialty_template")
        }
        MutationOutcome::NoChanges => panic!("create must save"),
    };

    // Chained local update publishes the next version on the same template ID.
    let base = provisional_base(&db, "specialty_template", &template_id);
    let outcome = with_records(&access(), &db, |records| {
        records
            .update_specialty_template(
                &template_id,
                base,
                json!({
                    "name": "Synthetic template v2",
                    "changeNote": "Synthetic change",
                    "fields": [
                        {"fieldKey":"notes","label":"Synthetic notes","fieldKind":"text","displayOrder":1,"required":true},
                        {"fieldKey":"count","label":"Synthetic count","fieldKind":"number","displayOrder":2,"required":false},
                        {"fieldKey":"extra","label":"Synthetic extra","fieldKind":"text","displayOrder":3,"required":false}
                    ]
                }),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap()
    });
    assert!(matches!(outcome, MutationOutcome::Saved { .. }));
    let template: SpecialtyTemplate = with_records(&access(), &db, |records| {
        records.specialty_template(&template_id).unwrap()
    });
    assert_eq!(template.name, "Synthetic template v2");
    assert_eq!(template.version, 2);
    assert_eq!(template.fields.len(), 3);
    assert_eq!(template.fields[2].field_kind, SpecialtyFieldKind::Text);

    // Retire is terminal and preserves the draft chain.
    let base = provisional_base(&db, "specialty_template", &template_id);
    let outcome = with_records(&access(), &db, |records| {
        records
            .retire_specialty_template(&template_id, base, &UuidV7Generator, &SystemClock)
            .unwrap()
    });
    assert!(matches!(outcome, MutationOutcome::Saved { .. }));
    let template: SpecialtyTemplate = with_records(&access(), &db, |records| {
        records.specialty_template(&template_id).unwrap()
    });
    assert_eq!(template.template_status, SpecialtyTemplateStatus::Retired);
    assert_eq!(template.version, 3);

    // Double retire is NO_CHANGES.
    let base = provisional_base(&db, "specialty_template", &template_id);
    let outcome = with_records(&access(), &db, |records| {
        records
            .retire_specialty_template(&template_id, base, &UuidV7Generator, &SystemClock)
            .unwrap()
    });
    assert!(matches!(outcome, MutationOutcome::NoChanges));

    // Retired templates reject further edits.
    let base = provisional_base(&db, "specialty_template", &template_id);
    let outcome = with_records(&access(), &db, |records| {
        records
            .update_specialty_template(
                &template_id,
                base,
                json!({"name":"Synthetic template v3"}),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap_err()
    });
    assert_eq!(outcome.code, "INVALID_STATE_TRANSITION");

    // Listing keeps the provisional chain visible before any acceptance.
    let views = with_records(&access(), &db, |records| {
        records.list_specialty_templates().unwrap()
    });
    assert_eq!(views.len(), 1);
    assert!(views[0].accepted.is_none(), "no accepted rows yet");
    assert!(views[0].provisional.is_some());
}

#[test]
fn specialty_templates_validate_field_shapes_and_specialty() {
    let db = Database::new();

    // Only `dentistry` is published.
    let mut input = new_template("Synthetic template");
    input.specialty = "cardiology".into();
    let outcome = with_records(&access(), &db, |records| {
        records
            .create_specialty_template(input, &UuidV7Generator, &SystemClock)
            .unwrap_err()
    });
    assert_eq!(outcome.code, "VALIDATION_ERROR");

    // Duplicate display orders, duplicate keys, and empty templates rejected.
    for fields in [
        json!([
            {"fieldKey":"a","label":"A","fieldKind":"text","displayOrder":1,"required":false},
            {"fieldKey":"b","label":"B","fieldKind":"text","displayOrder":1,"required":false}
        ]),
        json!([
            {"fieldKey":"a","label":"A","fieldKind":"text","displayOrder":1,"required":false},
            {"fieldKey":"a","label":"B","fieldKind":"text","displayOrder":2,"required":false}
        ]),
        json!([]),
    ] {
        let outcome = with_records(&access(), &db, |records| {
            records
                .create_specialty_template(
                    serde_json::from_value::<NewSpecialtyTemplate>(json!({
                        "name":"Synthetic",
                        "specialty":"dentistry",
                        "fields":fields
                    }))
                    .unwrap(),
                    &UuidV7Generator,
                    &SystemClock,
                )
                .unwrap_err()
        });
        assert_eq!(outcome.code, "VALIDATION_ERROR");
    }
}

#[test]
fn specialty_records_validate_values_and_keep_the_applied_version_immutable() {
    let db = Database::new();
    let patient = "019a1234-0000-7000-8000-000000000010";
    let template = "019a1234-0000-7000-8000-0000000000f1";
    seed_accepted_template(
        &db,
        template,
        "Synthetic template",
        "active",
        2,
        template_fields(),
    );
    // A newer accepted version exists; an already-applied record must still
    // pin its own version.
    seed_accepted_template(
        &db,
        template,
        "Synthetic template v3",
        "active",
        3,
        template_fields(),
    );

    // Capture against the newest accepted active version.
    let outcome = with_records(&access(), &db, |records| {
        records
            .capture_specialty_record(
                new_record(patient, template),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap()
    });
    assert!(matches!(outcome, MutationOutcome::Saved { .. }));
    let record_id = local_id(&db, "specialty_record");
    let record = with_records(&access(), &db, |records| {
        visible_record(records, &record_id)
    });
    assert_eq!(record.template_version, 3);
    assert_eq!(record.version, 1);

    // `0`, `false`, and partial dates survive round trips.
    assert_eq!(
        record.values[1].value_number,
        Some(json!(0)),
        "zero stays a number"
    );
    assert_eq!(record.values[2].value_boolean, Some(false));
    assert_eq!(
        record.values[3]
            .value_date
            .as_ref()
            .map(|date| date.as_str()),
        Some("2026-11")
    );

    // Unknown, duplicated, mistyped, and missing-required values are rejected.
    for values in [
        json!([{"fieldKey":"unknown","valueText":"Synthetic"}]),
        json!([
            {"fieldKey":"notes","valueText":"A"},
            {"fieldKey":"notes","valueText":"B"}
        ]),
        json!([{"fieldKey":"notes","valueNumber":1}]),
        json!([{"fieldKey":"count","valueNumber":0}]),
    ] {
        let outcome = with_records(&access(), &db, |records| {
            records
                .capture_specialty_record(
                    serde_json::from_value::<NewSpecialtyRecord>(json!({
                        "templateId": template,
                        "patientId": patient,
                        "recordedAt": "2026-11-20T12:00:00Z",
                        "values": values
                    }))
                    .unwrap(),
                    &UuidV7Generator,
                    &SystemClock,
                )
                .unwrap_err()
        });
        assert_eq!(outcome.code, "VALIDATION_ERROR");

        let ped_tpl = with_records(&access(), &db, |records| {
            records
            .create_specialty_template(
                serde_json::from_value::<NewSpecialtyTemplate>(json!({
                    "name": "PED-CONTROL-SANO",
                    "specialty": "pediatrics",
                    "fields": [{"fieldKey":"peso","label":"Peso","fieldKind":"number","displayOrder":1,"required":true}]
                }))
                .unwrap(),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap()
        });
        assert!(matches!(ped_tpl, MutationOutcome::Saved { .. }));
    }

    // Update keeps the applied version (3) and re-validates against the
    // version-3 fields even though newer template versions exist.
    let base = provisional_base(&db, "specialty_record", &record_id);
    let outcome = with_records(&access(), &db, |records| {
        records
            .update_specialty_record(
                &record_id,
                base,
                json!({
                    "values":[{"fieldKey":"notes","valueText":"Synthetic value updated"}],
                    "correctionReason":"Synthetic correction"
                }),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap()
    });
    assert!(matches!(outcome, MutationOutcome::Saved { .. }));
    let record = with_records(&access(), &db, |records| {
        visible_record(records, &record_id)
    });
    assert_eq!(record.template_version, 3, "applied version is immutable");
    assert_eq!(record.version, 2);
    assert_eq!(record.values.len(), 1);
    assert_eq!(
        record.correction_reason.as_deref(),
        Some("Synthetic correction")
    );

    // The payload sent to the API never carries a client-invented
    // templateVersion; the local draft may track the applied version.
    let connection = db.open();
    let (payload, draft): (String, String) = connection
        .query_row(
            "SELECT payload,draft FROM clinical_local WHERE entity_type='specialty_record' ORDER BY created_at DESC LIMIT 1",
            [],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .unwrap();
    assert!(!payload.contains("templateVersion"));
    let draft: Value = serde_json::from_str(&draft).unwrap();
    assert_eq!(draft["templateVersion"], json!(3));

    // Capture requires an accepted active template: unknown and retired
    // templates are not eligible.
    let outcome = with_records(&access(), &db, |records| {
        records
            .capture_specialty_record(
                new_record(patient, "019a1234-0000-7000-8000-0000000000f9"),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap_err()
    });
    assert_eq!(outcome.code, "NOT_FOUND");
    seed_accepted_template(
        &db,
        "019a1234-0000-7000-8000-0000000000f8",
        "Synthetic retired",
        "retired",
        1,
        template_fields(),
    );
    let outcome = with_records(&access(), &db, |records| {
        records
            .capture_specialty_record(
                new_record(patient, "019a1234-0000-7000-8000-0000000000f8"),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap_err()
    });
    assert_eq!(outcome.code, "INVALID_STATE_TRANSITION");
}

#[test]
fn specialty_records_invalidate_is_terminal_and_permissions_gate_the_section() {
    let db = Database::new();
    let patient = "019a1234-0000-7000-8000-000000000010";
    let template = "019a1234-0000-7000-8000-0000000000f1";
    seed_accepted_template(
        &db,
        template,
        "Synthetic template",
        "active",
        1,
        template_fields(),
    );

    let outcome = with_records(&access(), &db, |records| {
        records
            .capture_specialty_record(
                new_record(patient, template),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap()
    });
    assert!(matches!(outcome, MutationOutcome::Saved { .. }));
    let record_id = local_id(&db, "specialty_record");

    let base = provisional_base(&db, "specialty_record", &record_id);
    let outcome = with_records(&access(), &db, |records| {
        records
            .invalidate_specialty_record(
                &record_id,
                base,
                Some("Synthetic invalidation".into()),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap()
    });
    assert!(matches!(outcome, MutationOutcome::Saved { .. }));

    let base = provisional_base(&db, "specialty_record", &record_id);
    let outcome = with_records(&access(), &db, |records| {
        records
            .invalidate_specialty_record(&record_id, base, None, &UuidV7Generator, &SystemClock)
            .unwrap_err()
    });
    assert_eq!(outcome.code, "INVALID_STATE_TRANSITION");

    // `none` blocks reads and writes; `read` blocks mutations only.
    let mut denied = access();
    {
        let permissions = denied.clinical_permissions.as_mut().unwrap();
        permissions.specialty_templates = serde_json::from_value(json!("none")).unwrap();
    }
    let outcome = with_records(&denied, &db, |records| {
        records
            .capture_specialty_record(
                new_record(patient, template),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap_err()
    });
    assert_eq!(outcome.code, "PERMISSION_DENIED");
    assert!(with_records(&denied, &db, |records| records
        .list_specialty_records(patient, None)
        .is_err()));

    let mut read_only = access();
    {
        let permissions = read_only.clinical_permissions.as_mut().unwrap();
        permissions.specialty_templates = serde_json::from_value(json!("read")).unwrap();
    }
    let outcome = with_records(&read_only, &db, |records| {
        records
            .capture_specialty_record(
                new_record(patient, template),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap_err()
    });
    assert_eq!(outcome.code, "PERMISSION_DENIED");
    let views = with_records(&read_only, &db, |records| {
        records
            .list_specialty_records(patient, Some(template))
            .unwrap()
    });
    assert_eq!(views.len(), 1);

    // Assistant read_write may administer templates: no owner assumption.
    let mut assistant = access();
    assistant.role = crate::components::identity::domain::AccessRole::Assistant;
    let outcome = with_records(&assistant, &db, |records| {
        records
            .create_specialty_template(
                new_template("Assistant template"),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap()
    });
    assert!(matches!(outcome, MutationOutcome::Saved { .. }));
}

#[test]
fn specialty_online_routes_cover_all_six_contract_paths() {
    use crate::components::clinical_records::adapters::online::ClinicalOnline;
    use crate::platform::{
        config::APIConfig, http::APITransport, secrets::Secret, test_api::TestApi,
    };

    tauri::async_runtime::block_on(async {
        let patient = "019a1234-0000-7000-8000-000000000010";
        let template = "019a1234-0000-7000-8000-0000000000f1";
        let record = "019a1234-0000-7000-8000-0000000000f2";
        let expected = [
            "specialty-templates?page=1&shows=100&templateStatus=active".to_owned(),
            format!("specialty-templates/{template} "),
            format!("specialty-templates/{template}/history "),
            format!("patients/{patient}/specialty-records?page=2&shows=50&templateId={template}"),
            format!("patients/{patient}/specialty-records/{record} "),
            format!("patients/{patient}/specialty-records/{record}/history "),
        ];
        let seen = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
        let seen_clone = seen.clone();
        let api = TestApi::new(6, move |request| {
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

        online
            .specialty_template_list(1, 100, Some(json!("active")))
            .await
            .unwrap();
        online.specialty_template_detail(template).await.unwrap();
        online.specialty_template_history(template).await.unwrap();
        online
            .specialty_record_list(patient, 2, 50, Some(template))
            .await
            .unwrap();
        online
            .specialty_record_detail(patient, record)
            .await
            .unwrap();
        online
            .specialty_record_history(patient, record)
            .await
            .unwrap();
        api.finish();

        let mut seen = seen.lock().unwrap().clone();
        seen.sort();
        let mut expected = expected.to_vec();
        expected.sort();
        assert_eq!(seen, expected, "all six specialty routes must be consumed");

        // Pagination bounds and invalid IDs are rejected locally.
        assert!(online.specialty_template_list(0, 100, None).await.is_err());
        assert!(online.specialty_template_list(1, 501, None).await.is_err());
        assert!(
            online
                .specialty_record_list(patient, 1, 100, Some("not-a-uuid"))
                .await
                .is_err()
        );
        assert!(
            online
                .specialty_template_detail("not-a-uuid")
                .await
                .is_err()
        );

        // A revoked section is denied before any request is made.
        let mut denied = access();
        {
            let permissions = denied.clinical_permissions.as_mut().unwrap();
            permissions.specialty_templates = serde_json::from_value(json!("none")).unwrap();
        }
        let online = ClinicalOnline {
            http: &http,
            token: &secret,
            access: &denied,
        };
        assert!(online.specialty_template_list(1, 100, None).await.is_err());
        assert!(
            online
                .specialty_record_detail(patient, record)
                .await
                .is_err()
        );
    });
}

#[test]
fn specialty_template_versions_preserves_historical_definitions_and_enforces_access() {
    let db = Database::new();
    let template_id = "019a1234-0000-7000-8000-000000000077";
    seed_accepted_template(
        &db,
        template_id,
        "Odontología inicial",
        "active",
        1,
        json!([{"fieldKey":"notes","label":"Motivo v1","fieldKind":"text","displayOrder":1,"required":true}]),
    );
    seed_accepted_template(
        &db,
        template_id,
        "Odontología actualizada",
        "retired",
        2,
        json!([{"fieldKey":"notes","label":"Motivo v2","fieldKind":"text","displayOrder":1,"required":true}]),
    );

    let versions = with_records(&access(), &db, |records| {
        records.list_specialty_template_versions().unwrap()
    });
    assert_eq!(versions.len(), 2);
    assert_eq!(versions[0]["version"], 1);
    assert_eq!(versions[0]["fields"][0]["label"], "Motivo v1");
    assert_eq!(versions[1]["version"], 2);
    assert_eq!(versions[1]["templateStatus"], "retired");
    assert_eq!(versions[1]["fields"][0]["label"], "Motivo v2");

    let mut denied = access();
    denied.clinical_permissions = None;
    let err = with_records(&denied, &db, |records| {
        records.list_specialty_template_versions().unwrap_err()
    });
    assert_eq!(err.code, "PERMISSION_DENIED");
}
