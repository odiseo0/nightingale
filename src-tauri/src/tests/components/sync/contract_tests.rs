use crate::components::sync::{
    adapters::remote_models::RemoteState, domain::OperationEnvelope, remote::ChangeGroup,
};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};

fn contract() -> Value {
    serde_json::from_str(include_str!(
        "../../../../../docs/contracts/api-v1/openapi.json"
    ))
    .unwrap()
}

#[test]
fn administrative_baseline_matches_api_v1_3_manifest_and_catalog() {
    let manifest: Value = serde_json::from_str(include_str!(
        "../../../../../docs/contracts/api-v1/manifest.json"
    ))
    .unwrap();
    let capabilities: Value = serde_json::from_str(include_str!(
        "../../../../../docs/contracts/api-v1/capabilities.json"
    ))
    .unwrap();
    let administrative_actions = [
        "UpdateAccountDetails",
        "UpdateAccountPolicy",
        "SetAccountStatus",
        "CreateInvitation",
        "RevokeInvitation",
        "SetMembershipStatus",
        "RegisterAccountDevice",
        "RevokeAccountDevice",
        "RestoreAccountDevice",
        "UpdateProfessionalProfile",
        "RegisterPatient",
        "UpdatePatientProfile",
        "SetPatientCompletion",
        "SetPatientProfileStatus",
        "AddPatientIdentifier",
        "CreateContactPerson",
        "UpdateContactPerson",
        "SetContactPersonStatus",
        "CreatePatientContactRelationship",
        "UpdatePatientContactRelationship",
        "SetPatientContactRelationshipStatus",
        "CreateService",
        "UpdateService",
        "SetServiceStatus",
        "OfferService",
        "UpdateServiceOffer",
        "SetServiceOfferStatus",
        "CreateScheduleRule",
        "UpdateScheduleRule",
        "SetScheduleRuleStatus",
        "CreateScheduleException",
        "UpdateScheduleException",
        "SetScheduleExceptionStatus",
        "CreateScheduleBlock",
        "UpdateScheduleBlock",
        "SetScheduleBlockStatus",
        "CreateAppointment",
        "ConfirmAppointment",
        "RescheduleAppointment",
        "CancelAppointment",
        "CompleteAppointment",
        "MarkAppointmentNoShow",
        "CheckInAppointment",
        "StartAppointmentConsultation",
        "CheckOutAppointment",
    ];

    assert_eq!(manifest["files"].as_object().unwrap().len(), 5);
    assert_eq!(manifest["modelRevision"], "api-v1.3");
    assert_eq!(
        manifest["sourceHead"],
        "bf668fe8e9c855f1123b000a6be5ede24dd0a027"
    );
    assert_eq!(
        manifest["sourceSha256"],
        "64fdf6c6679d82dc03d642c41204fe81b4154a98ce5040c3979b037c2057872d"
    );
    assert_eq!(capabilities["contractVersion"], 1);
    assert_eq!(capabilities["modelRevision"], "api-v1.3");
    assert_eq!(
        capabilities["operationCatalog"].as_array().unwrap().len(),
        193
    );
    for atomic_action in [
        "CreateAndIssuePatientCharge",
        "CreateAndEmitClinicalDocument",
    ] {
        assert!(
            capabilities["operationCatalog"]
                .as_array()
                .unwrap()
                .contains(&json!(atomic_action))
        );
        assert!(
            capabilities["onlineOnlyActions"]
                .as_array()
                .unwrap()
                .contains(&json!(atomic_action))
        );
    }
    assert!(
        !capabilities["operationCatalog"]
            .as_array()
            .unwrap()
            .contains(&json!("UploadReportAttachment"))
    );

    for action in administrative_actions {
        assert!(
            capabilities["operationCatalog"]
                .as_array()
                .unwrap()
                .contains(&json!(action))
        );
    }
}

#[test]
fn account_services_actions_payload_models_and_keys_match_fixed_bundle() {
    let capabilities: Value = serde_json::from_str(include_str!(
        "../../../../../docs/contracts/api-v1/capabilities.json"
    ))
    .unwrap();
    let schema: Value = serde_json::from_str(include_str!(
        "../../../../../docs/contracts/api-v1/accepted-operations.schema.json"
    ))
    .unwrap();
    let fixtures: Vec<Value> =
        serde_json::from_str(include_str!("fixtures/account-services-operations.json")).unwrap();
    assert_eq!(fixtures.len(), 10);
    let mut actions = std::collections::BTreeSet::new();
    for fixture in fixtures {
        let operation = &fixture["operation"];
        let action = operation["action"].as_str().unwrap();
        assert!(actions.insert(action.to_owned()));
        assert!(
            capabilities["operationCatalog"]
                .as_array()
                .unwrap()
                .contains(&json!(action))
        );
        let model = capabilities["payloadModels"][action].as_str().unwrap();
        assert_eq!(model.rsplit('.').next().unwrap(), fixture["payloadModel"]);
        check(&schema, &schema, operation, action).unwrap();
        let envelope: OperationEnvelope = serde_json::from_value(operation.clone()).unwrap();
        assert_eq!(serde_json::to_value(envelope).unwrap(), *operation);
        let online = capabilities["onlineOnlyActions"]
            .as_array()
            .unwrap()
            .contains(&json!(action));
        assert_eq!(online, action.contains("Account"));
        if action.contains("Offer") {
            assert_eq!(operation["entityKey"].as_object().unwrap().len(), 2);
            for field in ["professionalId", "serviceId"] {
                crate::shared_kernel::id::canonical_uuid_v7(
                    operation["entityKey"][field].as_str().unwrap(),
                )
                .unwrap();
            }
            let mut change = crate::tests::components::sync::download_tests::group()
                .changes
                .remove(10);
            assert_eq!(
                change
                    .entity_key
                    .as_object()
                    .unwrap()
                    .keys()
                    .collect::<Vec<_>>(),
                operation["entityKey"]
                    .as_object()
                    .unwrap()
                    .keys()
                    .collect::<Vec<_>>()
            );
            change
                .entity_key
                .as_object_mut()
                .unwrap()
                .remove("serviceId");
            assert!(
                change
                    .translate(&crate::tests::components::sync::download_tests::scope())
                    .is_err()
            );
        }
        let mut invalid = operation.clone();
        invalid["payload"]["unexpected"] = json!(true);
        assert!(check(&schema, &schema, &invalid, action).is_err());
    }
}

#[test]
fn patients_actions_payload_models_and_keys_match_fixed_bundle() {
    let capabilities: Value = serde_json::from_str(include_str!(
        "../../../../../docs/contracts/api-v1/capabilities.json"
    ))
    .unwrap();
    let schema: Value = serde_json::from_str(include_str!(
        "../../../../../docs/contracts/api-v1/accepted-operations.schema.json"
    ))
    .unwrap();
    let fixtures: Vec<Value> =
        serde_json::from_str(include_str!("fixtures/patients-operations.json")).unwrap();
    assert_eq!(fixtures.len(), 11);
    let mut actions = std::collections::BTreeSet::new();
    for fixture in fixtures {
        let operation = &fixture["operation"];
        let action = operation["action"].as_str().unwrap();
        assert!(actions.insert(action.to_owned()));
        assert!(
            capabilities["operationCatalog"]
                .as_array()
                .unwrap()
                .contains(&json!(action))
        );
        let model = capabilities["payloadModels"][action].as_str().unwrap();
        assert_eq!(model.rsplit('.').next().unwrap(), fixture["payloadModel"]);
        check(&schema, &schema, operation, action).unwrap();
        let envelope: OperationEnvelope = serde_json::from_value(operation.clone()).unwrap();
        assert_eq!(serde_json::to_value(envelope).unwrap(), *operation);
        assert!(
            !capabilities["onlineOnlyActions"]
                .as_array()
                .unwrap()
                .contains(&json!(action)),
            "{action} must stay offline-capable"
        );
        if action.contains("Relationship") {
            assert_eq!(operation["entityKey"].as_object().unwrap().len(), 2);
            for field in ["patientId", "contactPersonId"] {
                crate::shared_kernel::id::canonical_uuid_v7(
                    operation["entityKey"][field].as_str().unwrap(),
                )
                .unwrap();
            }
            let mut change = crate::tests::components::sync::download_tests::group()
                .changes
                .remove(8);
            assert!(matches!(
                change.entity_type,
                crate::components::sync::remote::EntityType::PatientContact
            ));
            assert_eq!(
                change
                    .entity_key
                    .as_object()
                    .unwrap()
                    .keys()
                    .collect::<Vec<_>>(),
                operation["entityKey"]
                    .as_object()
                    .unwrap()
                    .keys()
                    .collect::<Vec<_>>()
            );
            change
                .entity_key
                .as_object_mut()
                .unwrap()
                .remove("contactPersonId");
            assert!(
                change
                    .translate(&crate::tests::components::sync::download_tests::scope())
                    .is_err()
            );
        } else {
            crate::shared_kernel::id::canonical_uuid_v7(operation["entityKey"].as_str().unwrap())
                .unwrap();
        }
        let mut invalid = operation.clone();
        invalid["payload"]["unexpected"] = json!(true);
        assert!(check(&schema, &schema, &invalid, action).is_err());
    }
}

// Test-only structural checks for the schema forms used in these fixtures.
// Business validation, IANA zones and full date arithmetic belong to API.
pub(crate) fn check(root: &Value, schema: &Value, value: &Value, path: &str) -> Result<(), String> {
    let fail = || Err(format!("contract mismatch at {path}"));

    if let Some(reference) = schema["$ref"].as_str() {
        return check(
            root,
            root.pointer(reference.trim_start_matches('#'))
                .ok_or_else(|| format!("unresolved {reference}"))?,
            value,
            path,
        );
    }

    if let Some(all) = schema["allOf"].as_array() {
        for part in all {
            check(root, part, value, path)?;
        }
    }

    for keyword in ["anyOf", "oneOf"] {
        if let Some(parts) = schema[keyword].as_array() {
            let matches = parts
                .iter()
                .filter(|part| check(root, part, value, path).is_ok())
                .count();

            if matches == 0 || (keyword == "oneOf" && matches != 1) {
                return fail();
            }
        }
    }

    if schema.get("const").is_some_and(|v| v != value)
        || schema["enum"]
            .as_array()
            .is_some_and(|options| !options.contains(value))
    {
        return fail();
    }

    if let Some(kind) = schema["type"].as_str() {
        let valid = match kind {
            "object" => value.is_object(),
            "array" => value.is_array(),
            "string" => value.is_string(),
            "integer" => value.is_i64() || value.is_u64(),
            "number" => value.is_number(),
            "boolean" => value.is_boolean(),
            "null" => value.is_null(),
            _ => false,
        };

        if !valid {
            return fail();
        }
    }
    if let Some(object) = value.as_object() {
        if let Some(required) = schema["required"].as_array() {
            for field in required {
                if !object.contains_key(field.as_str().unwrap()) {
                    return Err(format!("missing {path}.{}", field.as_str().unwrap()));
                }
            }
        }

        for (key, item) in object {
            if let Some(property) = schema["properties"].get(key) {
                check(root, property, item, &format!("{path}.{key}"))?;
            } else if schema["additionalProperties"] == false {
                return fail();
            } else if schema["additionalProperties"].is_object() {
                check(
                    root,
                    &schema["additionalProperties"],
                    item,
                    &format!("{path}.{key}"),
                )?;
            }
        }
    }

    if let Some(items) = value.as_array() {
        for (index, item) in items.iter().enumerate() {
            if let Some(schema) = schema.get("items") {
                check(root, schema, item, &format!("{path}[{index}]"))?;
            }
        }

        if schema["minItems"]
            .as_u64()
            .is_some_and(|n| (items.len() as u64) < n)
            || schema["maxItems"]
                .as_u64()
                .is_some_and(|n| (items.len() as u64) > n)
        {
            return fail();
        }
    }

    if let Some(text) = value.as_str() {
        if schema["minLength"]
            .as_u64()
            .is_some_and(|n| (text.chars().count() as u64) < n)
            || schema["maxLength"]
                .as_u64()
                .is_some_and(|n| (text.chars().count() as u64) > n)
        {
            return fail();
        }

        if schema["format"] == "uuid7" && crate::shared_kernel::id::canonical_uuid_v7(text).is_err()
        {
            return fail();
        }
    }

    if let Some(n) = value.as_f64()
        && (schema["minimum"].as_f64().is_some_and(|min| n < min)
            || schema["maximum"].as_f64().is_some_and(|max| n > max))
    {
        return fail();
    }

    Ok(())
}

#[test]
fn fixed_bundle_hashes_references_and_consumed_routes_match() {
    let manifest: Value = serde_json::from_str(include_str!(
        "../../../../../docs/contracts/api-v1/manifest.json"
    ))
    .unwrap();
    let directory =
        std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../docs/contracts/api-v1");

    for (name, hash) in manifest["files"].as_object().unwrap() {
        let bytes = std::fs::read(directory.join(name)).unwrap();
        assert_eq!(
            format!("{:x}", Sha256::digest(bytes)),
            hash.as_str().unwrap(),
            "contract file {name}"
        );
    }

    let root = contract();
    assert_eq!(
        root["paths"].as_object().unwrap().len() as u64,
        manifest["paths"].as_u64().unwrap()
    );
    assert_eq!(
        root["components"]["schemas"].as_object().unwrap().len() as u64,
        manifest["schemas"].as_u64().unwrap()
    );

    fn refs(root: &Value, value: &Value) {
        match value {
            Value::Object(object) => {
                if let Some(reference) = object.get("$ref").and_then(Value::as_str) {
                    assert!(
                        root.pointer(reference.trim_start_matches('#')).is_some(),
                        "{reference}"
                    );
                }

                for child in object.values() {
                    refs(root, child);
                }
            }
            Value::Array(items) => {
                for child in items {
                    refs(root, child)
                }
            }
            _ => {}
        }
    }
    refs(&root, &root);

    for (method, path) in [
        ("get", "/v1/auth/config"),
        ("post", "/v1/auth/login"),
        ("post", "/v1/auth/login/mfa"),
        ("post", "/v1/auth/register"),
        ("post", "/v1/auth/device-tokens"),
        ("get", "/v1/accounts/{account_id}/sync/changes"),
        ("get", "/v1/accounts/{account_id}/sync/events"),
        ("post", "/v1/accounts/{account_id}/sync/operations"),
        (
            "get",
            "/v1/accounts/{account_id}/sync/operations/{operation_id}",
        ),
        ("post", "/v1/accounts/{account_id}/sync/snapshots"),
        (
            "get",
            "/v1/accounts/{account_id}/sync/snapshots/{snapshot_id}/items",
        ),
        (
            "delete",
            "/v1/accounts/{account_id}/sync/snapshots/{snapshot_id}",
        ),
    ] {
        assert!(root["paths"][path][method].is_object(), "{method} {path}");
    }

    for schema_name in [
        "AuthConfigResponse",
        "NativeLoginRequest",
        "NativeMfaRequest",
        "NativeRegisterRequest",
        "NativeLoginAuthenticated",
        "NativeLoginMfaRequired",
    ] {
        assert!(
            root["components"]["schemas"][schema_name].is_object(),
            "missing schema {schema_name}"
        );
    }
    assert!(
        root["components"]["schemas"]["AuthConfigResponse"]["properties"]["registrationSupported"]
            .is_object(),
        "missing AuthConfigResponse.registrationSupported"
    );
    assert!(
        root["components"]["schemas"]["InvitationResponse"]["properties"]["accountDisplayName"]
            .is_object(),
        "missing InvitationResponse.accountDisplayName"
    );
}

#[test]
fn all_projection_shapes_required_nullable_fields_and_closed_models_match_fixed_schema() {
    let root = contract();
    let fixture: Value = serde_json::from_str(include_str!("fixtures/remote-group.json")).unwrap();
    check(
        &root,
        &root["components"]["schemas"]["ChangeGroup"],
        &fixture,
        "group",
    )
    .unwrap();
    let group: ChangeGroup = serde_json::from_value(fixture.clone()).unwrap();
    assert_eq!(serde_json::to_value(group).unwrap(), fixture);
    let models = [
        "AccountResponse",
        "AccountDeviceResponse",
        "MemberResponse",
        "InvitationResponse",
        "ProfessionalResponse",
        "PatientProfileResponse",
        "PatientIdentifierResponse",
        "ContactResponse",
        "RelationshipResponse",
        "ServiceResponse",
        "ServiceOfferResponse",
        "ScheduleRuleResponse",
        "ScheduleExceptionResponse",
        "ScheduleBlockResponse",
        "AppointmentResponse",
        "AppointmentHistoryProjection",
    ];

    for (item, name) in fixture["changes"].as_array().unwrap().iter().zip(models) {
        let schema = &root["components"]["schemas"][name];
        let state = &item["state"];
        check(&root, schema, state, name).unwrap();
        let envelope = |state: Value| json!({"entityType":item["entityType"],"state":state});
        assert!(
            serde_json::from_value::<RemoteState>(envelope(state.clone())).is_ok(),
            "{name}"
        );

        for required in schema["required"].as_array().unwrap() {
            let field = required.as_str().unwrap();
            let mut missing = state.clone();
            missing.as_object_mut().unwrap().remove(field);
            assert!(
                serde_json::from_value::<RemoteState>(envelope(missing)).is_err(),
                "{name}.{field} must remain required"
            );
        }

        if schema["additionalProperties"] == false {
            let mut extra = state.clone();
            extra["unexpected"] = json!(true);
            assert!(
                serde_json::from_value::<RemoteState>(envelope(extra)).is_err(),
                "{name} extra field"
            );
        }
    }

    let mut bad = fixture.clone();
    bad["changes"][0]["entityVersion"] = json!(0);
    assert!(
        check(
            &root,
            &root["components"]["schemas"]["ChangeGroup"],
            &bad,
            "bad-version"
        )
        .is_err()
    );
}

#[test]
fn operation_payload_absence_null_extra_and_sse_examples_match_fixed_artifacts() {
    let root = contract();
    let operations: Value = serde_json::from_str(include_str!(
        "../../../../../docs/contracts/api-v1/accepted-operations.schema.json"
    ))
    .unwrap();
    let mut operation = json!({"operationId":"019a1234-0000-7000-8000-000000000100","contractVersion":1,"action":"RegisterPatient","entityKey":"019a1234-0000-7000-8000-000000000010","expectedVersion":0,"payload":{"fullName":"Synthetic"},"dependsOn":[]});
    check(&operations, &operations, &operation, "operation").unwrap();
    let dto: OperationEnvelope = serde_json::from_value(operation.clone()).unwrap();
    assert_eq!(serde_json::to_value(dto).unwrap(), operation);
    operation["cloudSecret"] = json!("forbidden");
    assert!(serde_json::from_value::<OperationEnvelope>(operation.clone()).is_err());
    operation.as_object_mut().unwrap().remove("cloudSecret");
    operation["payload"] = Value::Null;
    assert!(check(&operations, &operations, &operation, "null-payload").is_err());
    let original = json!({"operationId":"019a1234-0000-7000-8000-000000000100","status":"accepted","entityVersion":1,"state":null,"error":null});
    check(
        &root,
        &root["components"]["schemas"]["OperationRecord"],
        &original,
        "receipt",
    )
    .unwrap();

    for field in ["entityVersion", "state", "error"] {
        let mut missing = original.clone();
        missing.as_object_mut().unwrap().remove(field);
        assert!(
            serde_json::from_value::<crate::components::sync::adapters::api::OperationRecord>(
                missing
            )
            .is_err()
        );
    }

    let sse: Value = serde_json::from_str(include_str!(
        "../../../../../docs/contracts/api-v1/sse.schema.json"
    ))
    .unwrap();

    for event in [
        json!({"event":"changes_available","data":{"accountId":"019a1234-0000-7000-8000-000000000001","cursor":"opaque"}}),
        json!({"event":"heartbeat","data":{"serverTime":"2026-10-30T12:00:00Z"}}),
        json!({"event":"access_revoked"}),
    ] {
        check(&sse, &sse, &event, "sse").unwrap();
    }
}

#[test]
fn scheduling_actions_payload_models_and_keys_match_fixed_bundle() {
    let capabilities: Value = serde_json::from_str(include_str!(
        "../../../../../docs/contracts/api-v1/capabilities.json"
    ))
    .unwrap();
    let schema: Value = serde_json::from_str(include_str!(
        "../../../../../docs/contracts/api-v1/accepted-operations.schema.json"
    ))
    .unwrap();
    let fixtures: Vec<Value> =
        serde_json::from_str(include_str!("fixtures/scheduling-operations.json")).unwrap();
    assert_eq!(fixtures.len(), 9);
    let mut actions = std::collections::BTreeSet::new();
    for fixture in fixtures {
        let operation = &fixture["operation"];
        let action = operation["action"].as_str().unwrap();
        assert!(actions.insert(action.to_owned()));
        assert!(
            capabilities["operationCatalog"]
                .as_array()
                .unwrap()
                .contains(&json!(action))
        );
        let model = capabilities["payloadModels"][action].as_str().unwrap();
        assert_eq!(model.rsplit('.').next().unwrap(), fixture["payloadModel"]);
        check(&schema, &schema, operation, action).unwrap();
        let envelope: OperationEnvelope = serde_json::from_value(operation.clone()).unwrap();
        assert_eq!(serde_json::to_value(envelope).unwrap(), *operation);
        assert!(
            !capabilities["onlineOnlyActions"]
                .as_array()
                .unwrap()
                .contains(&json!(action)),
            "{action} must stay offline-capable"
        );
        crate::shared_kernel::id::canonical_uuid_v7(operation["entityKey"].as_str().unwrap())
            .unwrap();
        // The local domain accepts the same values the contract fixture carries.
        let payload = &operation["payload"];
        match action {
            "CreateScheduleRule" => {
                crate::components::scheduling::domain::RuleValue::new(
                    payload["professionalId"]
                        .as_str()
                        .unwrap()
                        .to_owned()
                        .try_into()
                        .unwrap(),
                    payload["isoWeekday"].as_i64().unwrap(),
                    payload["localStartMinute"].as_i64().unwrap(),
                    payload["localEndMinute"].as_i64().unwrap(),
                    crate::components::scheduling::domain::parse_local_date(
                        payload["validFrom"].as_str().unwrap(),
                    )
                    .unwrap(),
                    payload["validUntil"]
                        .as_str()
                        .map(crate::components::scheduling::domain::parse_local_date)
                        .transpose()
                        .unwrap(),
                )
                .unwrap();
            }
            "CreateScheduleException" => {
                crate::components::scheduling::domain::ExceptionValue::new(
                    payload["professionalId"]
                        .as_str()
                        .unwrap()
                        .to_owned()
                        .try_into()
                        .unwrap(),
                    crate::components::scheduling::domain::parse_local_date(
                        payload["localDate"].as_str().unwrap(),
                    )
                    .unwrap(),
                    crate::components::scheduling::domain::ExceptionKind::try_from(
                        payload["kind"].as_str().unwrap(),
                    )
                    .unwrap(),
                    payload["localStartMinute"].as_i64(),
                    payload["localEndMinute"].as_i64(),
                )
                .unwrap();
            }
            "CreateScheduleBlock" => {
                crate::components::scheduling::domain::BlockValue::new(
                    payload["professionalId"]
                        .as_str()
                        .unwrap()
                        .to_owned()
                        .try_into()
                        .unwrap(),
                    payload["accountId"]
                        .as_str()
                        .map(|value| value.to_owned().try_into().unwrap()),
                    crate::components::scheduling::domain::Instant::parse(
                        payload["startsAt"].as_str().unwrap(),
                    )
                    .unwrap(),
                    crate::components::scheduling::domain::Instant::parse(
                        payload["endsAt"].as_str().unwrap(),
                    )
                    .unwrap(),
                    crate::components::scheduling::domain::ReasonCode::try_from(
                        payload["reasonCode"].as_str().unwrap(),
                    )
                    .unwrap(),
                )
                .unwrap();
            }
            _ => {}
        }
        let mut invalid = operation.clone();
        invalid["payload"]["unexpected"] = json!(true);
        assert!(check(&schema, &schema, &invalid, action).is_err());
    }
}

#[test]
fn scheduling_agenda_occupancy_and_availability_states_match_fixed_bundle() {
    use crate::components::sync::adapters::remote_models::RemoteState;

    // The three agenda states parse with their typed models and versions.
    for (entity, state) in [
        (
            "schedule_rule",
            json!({"accountId":"019a1234-0000-7000-8000-000000000001","id":"019a1234-0000-7000-8000-000000000030","professionalId":"019a1234-0000-7000-8000-000000000008","isoWeekday":3,"localStartMinute":480,"localEndMinute":720,"validFrom":"2026-01-01","validUntil":null,"status":"active","createdAt":null,"updatedAt":null,"version":1}),
        ),
        (
            "schedule_exception",
            json!({"accountId":"019a1234-0000-7000-8000-000000000001","id":"019a1234-0000-7000-8000-000000000031","professionalId":"019a1234-0000-7000-8000-000000000008","localDate":"2026-05-06","kind":"replacement","localStartMinute":540,"localEndMinute":600,"status":"active","createdAt":null,"updatedAt":null,"version":1}),
        ),
        (
            "schedule_block",
            json!({"accountId":null,"id":"019a1234-0000-7000-8000-000000000032","professionalId":"019a1234-0000-7000-8000-000000000008","startsAt":"2026-04-01T13:00:00Z","endsAt":"2026-04-01T17:00:00Z","reasonCode":null,"status":"active","createdAt":null,"updatedAt":null,"version":1}),
        ),
    ] {
        let parsed: RemoteState =
            serde_json::from_value(json!({"entityType": entity, "state": state})).unwrap();
        assert_eq!(parsed.version(), 1);
        assert!(parsed.key().is_string());
    }

    // Occupancy: occupying states are accepted by the public interval, cancelled is not.
    for (status, occupies) in [
        ("scheduled", true),
        ("confirmed", true),
        ("completed", true),
        ("no_show", true),
        ("cancelled", false),
    ] {
        let result = crate::components::appointments::application::OccupancyInterval::new(
            "019a1234-0000-7000-8000-000000000040".into(),
            "2026-05-06T13:30:00Z".parse().unwrap(),
            "2026-05-06T14:00:00Z".parse().unwrap(),
            status,
        );
        assert_eq!(result.is_ok(), occupies, "occupancy for {status}");
    }

    // Availability response: no structural drift against the fixed bundle.
    let public_models: Value = serde_json::from_str(include_str!(
        "../../../../../docs/contracts/api-v1/public-models.schema.json"
    ))
    .unwrap();
    let availability = public_models["$defs"]["AvailabilityResponse"]["required"]
        .as_array()
        .unwrap();
    let fixture: Value =
        serde_json::from_str(include_str!("fixtures/scheduling-availability.json")).unwrap();
    for field in availability {
        assert!(fixture["response"].get(field.as_str().unwrap()).is_some());
    }
    let response: crate::components::scheduling::adapters::api::RemoteAvailabilityResponse =
        serde_json::from_value(fixture["response"].clone()).unwrap();
    assert_eq!(response.requested_duration_minutes, 45);
    assert_eq!(response.available_intervals.len(), 2);
    let query = &fixture["query"];
    for field in ["professionalId", "serviceId", "from", "until"] {
        assert!(query.get(field).is_some(), "query {field}");
    }
}

#[test]
fn contract_bundle_fingerprints_stay_intact() {
    let manifest: Value = serde_json::from_str(include_str!(
        "../../../../../docs/contracts/api-v1/manifest.json"
    ))
    .unwrap();
    for (file, fingerprint) in manifest["files"].as_object().unwrap() {
        let bytes = match file.as_str() {
            "accepted-operations.schema.json" => include_bytes!(
                "../../../../../docs/contracts/api-v1/accepted-operations.schema.json"
            )
            .as_slice(),
            "capabilities.json" => {
                include_bytes!("../../../../../docs/contracts/api-v1/capabilities.json").as_slice()
            }
            "openapi.json" => {
                include_bytes!("../../../../../docs/contracts/api-v1/openapi.json").as_slice()
            }
            "public-models.schema.json" => {
                include_bytes!("../../../../../docs/contracts/api-v1/public-models.schema.json")
                    .as_slice()
            }
            "sse.schema.json" => {
                include_bytes!("../../../../../docs/contracts/api-v1/sse.schema.json").as_slice()
            }
            other => panic!("unexpected bundle file {other}"),
        };
        let digest = format!("{:x}", Sha256::digest(bytes));
        assert_eq!(&digest, fingerprint, "fingerprint drift in {file}");
    }
}

#[test]
fn appointments_actions_payload_models_and_keys_match_fixed_bundle() {
    use crate::components::appointments::domain as appointments_domain;

    let capabilities: Value = serde_json::from_str(include_str!(
        "../../../../../docs/contracts/api-v1/capabilities.json"
    ))
    .unwrap();
    let schema: Value = serde_json::from_str(include_str!(
        "../../../../../docs/contracts/api-v1/accepted-operations.schema.json"
    ))
    .unwrap();
    let fixtures: Vec<Value> =
        serde_json::from_str(include_str!("fixtures/appointments-operations.json")).unwrap();
    assert_eq!(fixtures.len(), 6);
    let mut actions = std::collections::BTreeSet::new();
    for fixture in fixtures {
        let operation = &fixture["operation"];
        let action = operation["action"].as_str().unwrap();
        assert!(actions.insert(action.to_owned()));
        assert!(
            capabilities["operationCatalog"]
                .as_array()
                .unwrap()
                .contains(&json!(action))
        );
        let model = capabilities["payloadModels"][action].as_str().unwrap();
        assert_eq!(model.rsplit('.').next().unwrap(), fixture["payloadModel"]);
        check(&schema, &schema, operation, action).unwrap();
        let envelope: OperationEnvelope = serde_json::from_value(operation.clone()).unwrap();
        assert_eq!(serde_json::to_value(envelope).unwrap(), *operation);
        assert!(
            !capabilities["onlineOnlyActions"]
                .as_array()
                .unwrap()
                .contains(&json!(action)),
            "{action} must stay offline-capable"
        );
        crate::shared_kernel::id::canonical_uuid_v7(operation["entityKey"].as_str().unwrap())
            .unwrap();

        // The local domain accepts the same values the contract fixture carries.
        let payload = &operation["payload"];
        match action {
            "CreateAppointment" => {
                appointments_domain::AppointmentInterval::new(
                    appointments_domain::MinuteInstant::parse(
                        payload["startsAt"].as_str().unwrap(),
                    )
                    .unwrap(),
                    appointments_domain::MinuteInstant::parse(payload["endsAt"].as_str().unwrap())
                        .unwrap(),
                )
                .unwrap();
                crate::components::patients::domain::PatientId::try_from(
                    payload["patientId"].as_str().unwrap().to_owned(),
                )
                .unwrap();
            }
            "RescheduleAppointment" => {
                appointments_domain::AppointmentInterval::new(
                    appointments_domain::MinuteInstant::parse(
                        payload["startsAt"].as_str().unwrap(),
                    )
                    .unwrap(),
                    appointments_domain::MinuteInstant::parse(payload["endsAt"].as_str().unwrap())
                        .unwrap(),
                )
                .unwrap();
            }
            "CancelAppointment" | "CompleteAppointment" | "MarkAppointmentNoShow" => {
                appointments_domain::ChangeReason::new(
                    payload["changeReason"].as_str().map(str::to_owned),
                )
                .unwrap();
            }
            "ConfirmAppointment" => {
                assert!(payload.as_object().unwrap().is_empty());
            }
            _ => {}
        }
        let mut invalid = operation.clone();
        invalid["payload"]["unexpected"] = json!(true);
        assert!(check(&schema, &schema, &invalid, action).is_err());
    }
}

#[test]
fn appointment_history_and_states_match_fixed_bundle() {
    use crate::components::sync::adapters::remote_models::RemoteState;

    let public_models: Value = serde_json::from_str(include_str!(
        "../../../../../docs/contracts/api-v1/public-models.schema.json"
    ))
    .unwrap();
    let fixture: Value =
        serde_json::from_str(include_str!("fixtures/appointments-history.json")).unwrap();

    // AppointmentResponse and its aggregated history parse with the typed
    // models and expose no structural drift against the fixed bundle.
    for (model, value) in [
        ("AppointmentResponse", &fixture["appointment"]),
        (
            "PaginatedResponse_AppointmentResponse_",
            &json!({"items": [fixture["appointment"].clone()], "page": 1, "size": 1, "total": 1}),
        ),
    ] {
        let required = public_models["$defs"][model]["required"]
            .as_array()
            .unwrap();
        for field in required {
            assert!(
                value.get(field.as_str().unwrap()).is_some(),
                "{model} requires {field}"
            );
        }
    }
    let parsed: RemoteState = serde_json::from_value(json!({
        "entityType": "appointment",
        "state": fixture["appointment"].clone()
    }))
    .unwrap();
    assert_eq!(parsed.version(), 2);
    assert!(parsed.key().is_string());

    let history: RemoteState = serde_json::from_value(json!({
        "entityType": "appointment_history",
        "state": fixture["history"].clone()
    }))
    .unwrap();
    assert_eq!(history.version(), 2);
    let required = public_models["$defs"]["AppointmentHistoryProjection"]["required"]
        .as_array()
        .unwrap();
    for field in required {
        assert!(
            fixture["history"].get(field.as_str().unwrap()).is_some(),
            "AppointmentHistoryProjection requires {field}"
        );
    }

    // The aggregated items stay consecutive from 1 and end at the aggregate.
    if let RemoteState::AppointmentHistory(projection) = history {
        for (index, item) in projection.items.iter().enumerate() {
            assert_eq!(item.version, (index as i64) + 1);
        }
        assert_eq!(projection.items.last().unwrap().version, projection.version);
        assert_eq!(projection.items.len(), 2);
    } else {
        panic!("expected appointment history projection");
    }
}

#[test]
fn clinical_actions_payload_models_and_online_boundary_match_fixed_bundle() {
    let capabilities: Value = serde_json::from_str(include_str!(
        "../../../../../docs/contracts/api-v1/capabilities.json"
    ))
    .unwrap();
    let schema: Value = serde_json::from_str(include_str!(
        "../../../../../docs/contracts/api-v1/accepted-operations.schema.json"
    ))
    .unwrap();
    let permissions = json!({"clinicalProfile":"read_write","conditions":"read_write","allergies":"read_write","encounters":"read_write","notes":"read_write","measurements":"read_write","immunizations":"read_write","antecedents":"read_write"});
    let fixtures = [
        (
            "SetMemberClinicalPermissions",
            json!({"clinicalPermissions":permissions}),
        ),
        (
            "SetPatientSexAtBirth",
            json!({"sexAtBirth":"female","sourceType":"patient"}),
        ),
        (
            "CreatePatientCondition",
            json!({"patientId":"019a1234-0000-7000-8000-000000000010","name":"Synthetic condition","onsetDate":"2026-11"}),
        ),
        (
            "UpdatePatientCondition",
            json!({"verificationStatus":"confirmed"}),
        ),
        (
            "InvalidatePatientCondition",
            json!({"correctionReason":"Synthetic correction"}),
        ),
        (
            "SetPatientClinicalSectionReview",
            json!({"section":"conditions","informationStatus":"none_known","sourceType":"patient"}),
        ),
        (
            "CreatePatientAllergyIntolerance",
            json!({"patientId":"019a1234-0000-7000-8000-000000000010","substance":"Synthetic substance","type":"allergy"}),
        ),
        (
            "UpdatePatientAllergyIntolerance",
            json!({"reactionDescription":"Synthetic reaction"}),
        ),
        ("InvalidatePatientAllergyIntolerance", json!({})),
        (
            "CreatePatientEncounter",
            json!({"patientId":"019a1234-0000-7000-8000-000000000010","attendingProfessionalId":"019a1234-0000-7000-8000-000000000011"}),
        ),
        (
            "UpdatePatientEncounter",
            json!({"assessment":"Synthetic assessment"}),
        ),
        ("InvalidatePatientEncounter", json!({})),
        (
            "CreatePatientNote",
            json!({"patientId":"019a1234-0000-7000-8000-000000000010","body":"Synthetic note"}),
        ),
        ("UpdatePatientNote", json!({"body":"Synthetic correction"})),
        ("InvalidatePatientNote", json!({})),
        (
            "RecordPatientMeasurement",
            json!({"patientId":"019a1234-0000-7000-8000-000000000010","kind":"weight","value":70,"unit":"kg"}),
        ),
        ("CorrectPatientMeasurement", json!({"value":71})),
        ("InvalidatePatientMeasurement", json!({})),
        (
            "RecordPatientImmunization",
            json!({"patientId":"019a1234-0000-7000-8000-000000000010","vaccineName":"Synthetic vaccine","occurrenceDate":"2026"}),
        ),
        ("UpdatePatientImmunization", json!({"lotNumber":"SYN-1"})),
        ("InvalidatePatientImmunization", json!({})),
        (
            "CreatePatientAntecedent",
            json!({"patientId":"019a1234-0000-7000-8000-000000000010","category":"personal","content":"Synthetic antecedent"}),
        ),
        (
            "UpdatePatientAntecedent",
            json!({"content":"Synthetic correction"}),
        ),
        ("InvalidatePatientAntecedent", json!({})),
    ];
    assert_eq!(fixtures.len(), 24);

    for (index, (action, payload)) in fixtures.into_iter().enumerate() {
        let operation = json!({
            "operationId":format!("019a1234-0000-7000-8000-{:012}", index + 100),
            "contractVersion":1,
            "action":action,
            "entityKey":"019a1234-0000-7000-8000-000000000010",
            "expectedVersion":if action.starts_with("Update") || action.starts_with("Invalidate") || action.starts_with("Correct") {1} else {0},
            "payload":payload,
            "dependsOn":[]
        });
        check(&schema, &schema, &operation, action).unwrap();
        let envelope: OperationEnvelope = serde_json::from_value(operation.clone()).unwrap();
        assert_eq!(serde_json::to_value(envelope).unwrap(), operation);
        assert_eq!(
            capabilities["payloadModels"][action]
                .as_str()
                .unwrap()
                .rsplit('.')
                .next()
                .unwrap(),
            schema["$defs"][capabilities["payloadModels"][action]
                .as_str()
                .unwrap()
                .rsplit('.')
                .next()
                .unwrap()]["title"]
                .as_str()
                .unwrap()
        );
        assert_eq!(
            capabilities["onlineOnlyActions"]
                .as_array()
                .unwrap()
                .contains(&json!(action)),
            action == "SetMemberClinicalPermissions"
        );
        let mut invalid = operation.clone();
        invalid["payload"]["unexpected"] = json!(true);
        assert!(check(&schema, &schema, &invalid, action).is_err());
    }
}

#[test]
fn clinical_projection_models_keys_and_member_operation_state_match_fixed_schema() {
    let root = contract();
    let patient = "019a1234-0000-7000-8000-000000000010";
    let entity = "019a1234-0000-7000-8000-000000000011";
    let fixtures = [
        (
            "patient_clinical_profile",
            "ClinicalProfileResponse",
            json!({"patientId":patient,"sexAtBirth":null,"sourceType":null,"version":0,"patientVersion":1,"ageAsOf":"2026-11-16"}),
        ),
        (
            "patient_condition",
            "PatientConditionResponse",
            json!({"conditionId":entity,"patientId":patient,"name":"Synthetic","clinicalStatus":"active","verificationStatus":"refuted","createdAt":"2026-11-16T12:00:00Z","updatedAt":"2026-11-16T12:00:00Z","version":1}),
        ),
        (
            "patient_clinical_section_review",
            "ClinicalSectionReviewResponse",
            json!({"patientId":patient,"section":"conditions","informationStatus":"none_known","sourceType":"patient","reviewedByUserId":null,"reviewedAt":null,"activeCount":0,"version":1}),
        ),
        (
            "patient_allergy_intolerance",
            "PatientAllergyIntoleranceResponse",
            json!({"allergyId":entity,"patientId":patient,"substance":"Synthetic","type":"intolerance","verificationStatus":"entered-in-error","createdAt":"2026-11-16T12:00:00Z","updatedAt":"2026-11-16T12:00:00Z","version":1}),
        ),
        (
            "clinical_encounter",
            "PatientEncounterResponse",
            json!({"encounterId":entity,"patientId":patient,"appointmentId":null,"attendingProfessionalId":entity,"assistantUserId":null,"occurredAt":"2026-11-16T12:00:00Z","endedAt":null,"capturedAtLocal":null,"recordStatus":"valid","correctionReason":null,"createdAt":"2026-11-16T12:00:00Z","updatedAt":"2026-11-16T12:00:00Z","version":1}),
        ),
        (
            "patient_note",
            "PatientNoteResponse",
            json!({"noteId":entity,"patientId":patient,"encounterId":null,"body":"Synthetic","capturedAtLocal":null,"recordStatus":"valid","correctionReason":null,"createdAt":"2026-11-16T12:00:00Z","updatedAt":"2026-11-16T12:00:00Z","version":1}),
        ),
        (
            "patient_measurement",
            "PatientMeasurementResponse",
            json!({"measurementId":entity,"patientId":patient,"encounterId":null,"kind":"weight","measuredAt":"2026-11-16T12:00:00Z","capturedAtLocal":null,"method":null,"bodySite":null,"value":70,"systolicValue":null,"diastolicValue":null,"unit":"kg","recordStatus":"valid","correctionReason":null,"ageYears":null,"ageAsOf":"2026-11-16","patientVersion":1,"createdAt":"2026-11-16T12:00:00Z","updatedAt":"2026-11-16T12:00:00Z","version":1}),
        ),
        (
            "patient_immunization",
            "PatientImmunizationResponse",
            json!({"immunizationId":entity,"patientId":patient,"vaccineName":"Synthetic","occurrenceDate":"2026-11","encounterId":null,"capturedAtLocal":"2026-11-16T12:00:00Z","recordStatus":"valid","correctionReason":null,"createdAt":"2026-11-16T12:00:00Z","updatedAt":"2026-11-16T12:00:00Z","version":1}),
        ),
        (
            "patient_antecedent",
            "PatientAntecedentResponse",
            json!({"antecedentId":entity,"patientId":patient,"category":"family","content":"Synthetic","encounterId":null,"relatedPersonDescription":"Synthetic relative","capturedAtLocal":"2026-11-16T12:00:00Z","recordStatus":"valid","correctionReason":null,"createdAt":"2026-11-16T12:00:00Z","updatedAt":"2026-11-16T12:00:00Z","version":1}),
        ),
    ];

    for (entity_type, model, state) in fixtures {
        let schema = &root["components"]["schemas"][model];
        check(&root, schema, &state, model).unwrap();
        let envelope = |value: Value| json!({"entityType":entity_type,"state":value});
        let parsed: RemoteState = serde_json::from_value(envelope(state.clone())).unwrap();
        assert_eq!(parsed.version(), state["version"].as_i64().unwrap());
        if entity_type == "patient_clinical_section_review" {
            assert_eq!(
                parsed.key(),
                json!({"patientId":patient,"section":"conditions"})
            );
        } else {
            assert!(parsed.key().is_string());
        }
        for required in schema["required"].as_array().unwrap() {
            let mut missing = state.clone();
            missing
                .as_object_mut()
                .unwrap()
                .remove(required.as_str().unwrap());
            assert!(
                serde_json::from_value::<RemoteState>(envelope(missing)).is_err(),
                "{model}.{}",
                required.as_str().unwrap()
            );
        }
        let mut extra = state.clone();
        extra["unexpected"] = json!(true);
        assert!(serde_json::from_value::<RemoteState>(envelope(extra)).is_err());
    }

    let member: crate::components::sync::adapters::remote_models::MemberClinicalPermissionsResponse = serde_json::from_value(json!({
        "userId":patient,
        "clinicalPermissions":{"clinicalProfile":"none","conditions":"read","allergies":"read_write","encounters":"none","notes":"read","measurements":"read_write","immunizations":"none","antecedents":"read","carePlans":"read","declaredMedications":"none","diagnosticReports":"read_write","specialtyTemplates":"none"},
        "membershipVersion":2
    })).unwrap();
    assert_eq!(member.membership_version, 2);
    use crate::components::identity::domain::{
        ClinicalLevel, ClinicalPermissions, ClinicalSection,
    };
    fn level(permissions: &ClinicalPermissions, section: ClinicalSection) -> &'static str {
        match permissions.level(section) {
            ClinicalLevel::None => "none",
            ClinicalLevel::Read => "read",
            ClinicalLevel::ReadWrite => "read_write",
        }
    }
    let permissions = member.clinical_permissions;
    assert_eq!(level(&permissions, ClinicalSection::CarePlans), "read");
    assert_eq!(
        level(&permissions, ClinicalSection::DeclaredMedications),
        "none"
    );
    assert_eq!(
        level(&permissions, ClinicalSection::DiagnosticReports),
        "read_write"
    );
    assert_eq!(
        level(&permissions, ClinicalSection::SpecialtyTemplates),
        "none"
    );
    // Missing scopes are rejected instead of defaulted locally, and no
    // clinicalAnalytics scope exists to be granted or inferred.
    let mut partial = serde_json::to_value(&permissions).unwrap();
    partial.as_object_mut().unwrap().remove("carePlans");
    assert!(serde_json::from_value::<ClinicalPermissions>(partial).is_err());
    let mut unknown = serde_json::to_value(&permissions).unwrap();
    unknown["clinicalAnalytics"] = json!("read");
    assert!(serde_json::from_value::<ClinicalPermissions>(unknown).is_err());
}

#[test]
fn stage3_actions_payload_models_and_online_boundary_match_fixed_bundle() {
    let capabilities: Value = serde_json::from_str(include_str!(
        "../../../../../docs/contracts/api-v1/capabilities.json"
    ))
    .unwrap();
    let schema: Value = serde_json::from_str(include_str!(
        "../../../../../docs/contracts/api-v1/accepted-operations.schema.json"
    ))
    .unwrap();
    let patient = "019a1234-0000-7000-8000-000000000010";
    let plan = "019a1234-0000-7000-8000-000000000020";
    let goal = "019a1234-0000-7000-8000-000000000021";
    let report = "019a1234-0000-7000-8000-000000000030";
    let result = "019a1234-0000-7000-8000-000000000031";
    let result_b = "019a1234-0000-7000-8000-000000000032";
    let template = "019a1234-0000-7000-8000-000000000040";
    let finding = "019a1234-0000-7000-8000-000000000050";
    let fixtures = [
        // Declared medication: source and partial periods are preserved; review
        // is its own action with an empty payload.
        (
            "DeclarePatientMedication",
            0,
            json!({"medicationName":"Synthetic medication","sourceType":"patient","patientId":patient,"startDate":"2026-11","doseDescription":"Synthetic dose"}),
        ),
        (
            "UpdatePatientDeclaredMedication",
            1,
            json!({"medicationName":"Synthetic medication updated","sourceType":"caregiver","correctionReason":"Synthetic correction"}),
        ),
        ("ReviewPatientDeclaredMedication", 1, json!({})),
        (
            "InvalidatePatientDeclaredMedication",
            1,
            json!({"correctionReason":"Synthetic invalidation"}),
        ),
        // Care plans: preventive plan without condition/encounter.
        (
            "CreatePatientCarePlan",
            0,
            json!({"title":"Synthetic plan","patientId":patient,"purpose":"Synthetic purpose","startDate":"2026-11-20"}),
        ),
        (
            "UpdatePatientCarePlan",
            1,
            json!({"planStatus":"suspended","statusReason":"Synthetic suspension"}),
        ),
        (
            "InvalidatePatientCarePlan",
            1,
            json!({"correctionReason":"Synthetic invalidation"}),
        ),
        // Goals: measurable fields stay distinct; evaluation is its own action.
        (
            "AddCarePlanGoal",
            0,
            json!({"description":"Synthetic goal","goalKind":"measurable","planId":plan,"patientId":patient,"measurementKind":"weight","targetValue":70,"unit":"kg","expectedResult":"Synthetic expectation","dueDate":"2027-02"}),
        ),
        (
            "UpdateCarePlanGoal",
            1,
            json!({"description":"Synthetic goal updated","targetValue":70.5}),
        ),
        (
            "EvaluateCarePlanGoal",
            1,
            json!({"evaluationStatus":"achieved","note":"Synthetic evaluation"}),
        ),
        (
            "InvalidateCarePlanGoal",
            1,
            json!({"correctionReason":"Synthetic invalidation"}),
        ),
        // Actions: goal link stays within the same plan/patient.
        (
            "AddCarePlanAction",
            0,
            json!({"description":"Synthetic action","planId":plan,"patientId":patient,"goalId":goal,"dueDate":"2026-12-01"}),
        ),
        (
            "UpdateCarePlanAction",
            1,
            json!({"description":"Synthetic action updated","dueDate":"2026-12-15"}),
        ),
        (
            "CompleteCarePlanAction",
            1,
            json!({"completionNote":"Synthetic completion"}),
        ),
        (
            "InvalidateCarePlanAction",
            1,
            json!({"correctionReason":"Synthetic invalidation"}),
        ),
        // Reviews record communicated facts only.
        (
            "AddCarePlanReview",
            0,
            json!({"planId":plan,"patientId":patient,"summary":"Synthetic summary","findings":"Synthetic findings","reviewedAt":"2026-11-20T12:00:00Z","nextReviewDate":"2027-02-10"}),
        ),
        (
            "InvalidateCarePlanReview",
            1,
            json!({"correctionReason":"Synthetic invalidation"}),
        ),
        // Reports and results: correction carries the complete current result
        // set with unique result IDs.
        (
            "CreateDiagnosticReport",
            0,
            json!({"sourceName":"Synthetic laboratory","sourceType":"external_document","reportKind":"laboratory","reportStatus":"preliminary","patientId":patient,"sampleDate":"2026-11-10","issuedDate":"2026-11-15","clinicalSummary":"Synthetic summary"}),
        ),
        (
            "UpdateDiagnosticReport",
            1,
            json!({"reportStatus":"final","correctionReason":"Synthetic update"}),
        ),
        (
            "CorrectDiagnosticReport",
            1,
            json!({"correctionReason":"Synthetic correction","results":[{"resultId":result,"analyteName":"Synthetic analyte","resultKind":"numeric","value":5,"unit":"mmol/L","referenceLow":4,"referenceHigh":6},{"resultId":result_b,"analyteName":"Synthetic text","resultKind":"text","textValue":"Synthetic text result"}]}),
        ),
        (
            "AddDiagnosticReportResult",
            0,
            json!({"analyteName":"Synthetic analyte","resultKind":"numeric","value":0,"unit":"mg/dL","referenceText":"Synthetic reference","reportId":report,"patientId":patient}),
        ),
        (
            "UpdateDiagnosticReportResult",
            1,
            json!({"value":0.5,"correctionReason":"Synthetic correction"}),
        ),
        (
            "InvalidateDiagnosticReportResult",
            1,
            json!({"correctionReason":"Synthetic invalidation"}),
        ),
        // Attachments: binary upload moved to multipart POST .../report-attachments (D66);
        // invalidation stays in sync/operations.
        (
            "InvalidateReportAttachment",
            1,
            json!({"correctionReason":"Synthetic invalidation"}),
        ),
        // Specialty templates: typed ordered fields; no invented templateVersion.
        (
            "CreateSpecialtyTemplate",
            0,
            json!({"name":"Synthetic template","specialty":"dentistry","changeNote":"Initial synthetic version","fields":[{"fieldKey":"notes","label":"Synthetic notes","fieldKind":"text","displayOrder":1,"required":true},{"fieldKey":"count","label":"Synthetic count","fieldKind":"number","displayOrder":2,"required":false}]}),
        ),
        (
            "UpdateSpecialtyTemplate",
            1,
            json!({"name":"Synthetic template v2","changeNote":"Synthetic change","fields":[{"fieldKey":"notes","label":"Synthetic notes","fieldKind":"text","displayOrder":1,"required":true},{"fieldKey":"count","label":"Synthetic count","fieldKind":"number","displayOrder":2,"required":false},{"fieldKey":"active","label":"Synthetic flag","fieldKind":"boolean","displayOrder":3,"required":false}]}),
        ),
        ("RetireSpecialtyTemplate", 1, json!({})),
        // Specialty records: values validated against the selected template;
        // the payload never carries templateVersion.
        (
            "CaptureSpecialtyRecord",
            0,
            json!({"templateId":template,"patientId":patient,"recordedAt":"2026-11-20T12:00:00Z","values":[{"fieldKey":"notes","valueText":"Synthetic value"},{"fieldKey":"count","valueNumber":0},{"fieldKey":"active","valueBoolean":false},{"fieldKey":"when","valueDate":"2026-11"}]}),
        ),
        (
            "UpdateSpecialtyRecord",
            1,
            json!({"values":[{"fieldKey":"notes","valueText":"Synthetic value updated"}],"correctionReason":"Synthetic correction"}),
        ),
        (
            "InvalidateSpecialtyRecord",
            1,
            json!({"correctionReason":"Synthetic invalidation"}),
        ),
        // Dentistry: permanent FDI 26 with surface; resolve stays distinct from
        // entered-in-error.
        (
            "RecordDentalFinding",
            0,
            json!({"toothFdi":26,"findingKind":"caries","surface":"oclusal","patientId":patient,"recordedDate":"2026-11-20","note":"Synthetic finding"}),
        ),
        (
            "UpdateDentalFinding",
            1,
            json!({"toothFdi":26,"findingKind":"filling","correctionReason":"Synthetic correction"}),
        ),
        ("ResolveDentalFinding", 1, json!({})),
        (
            "InvalidateDentalFinding",
            1,
            json!({"correctionReason":"Synthetic invalidation"}),
        ),
        (
            "AddDentalTreatment",
            0,
            json!({"treatmentKind":"filling","findingId":finding,"patientId":patient,"note":"Synthetic treatment"}),
        ),
        (
            "UpdateDentalTreatment",
            1,
            json!({"treatmentStatus":"performed","performedDate":"2026-11-21","note":"Synthetic note"}),
        ),
        (
            "InvalidateDentalTreatment",
            1,
            json!({"correctionReason":"Synthetic invalidation"}),
        ),
    ];
    assert_eq!(fixtures.len(), 37);

    let mut actions = std::collections::BTreeSet::new();
    for (index, (action, expected_version, payload)) in fixtures.into_iter().enumerate() {
        assert!(actions.insert(action.to_owned()));
        assert!(
            capabilities["operationCatalog"]
                .as_array()
                .unwrap()
                .contains(&json!(action))
        );
        let model = capabilities["payloadModels"][action].as_str().unwrap();
        assert_eq!(
            model.rsplit('.').next().unwrap(),
            schema["$defs"][model.rsplit('.').next().unwrap()]["title"]
                .as_str()
                .unwrap()
        );
        let operation = json!({
            "operationId":format!("019a1234-0000-7000-8000-{:012}", index + 200),
            "contractVersion":1,
            "action":action,
            "entityKey":patient,
            "expectedVersion":expected_version,
            "payload":payload,
            "dependsOn":[]
        });
        check(&schema, &schema, &operation, action).unwrap();
        let envelope: OperationEnvelope = serde_json::from_value(operation.clone()).unwrap();
        assert_eq!(serde_json::to_value(envelope).unwrap(), operation);
        assert!(
            !capabilities["onlineOnlyActions"]
                .as_array()
                .unwrap()
                .contains(&json!(action)),
            "{action} must stay offline-capable"
        );
        let mut invalid = operation.clone();
        invalid["payload"]["unexpected"] = json!(true);
        assert!(
            check(&schema, &schema, &invalid, action).is_err(),
            "{action} must reject unknown payload fields"
        );
    }

    // The catalog stays exactly partitioned: 42 administrative + 24 previous
    // clinical/permission + 38 Stage 3 actions.
    let administrative: [&str; 42] = [
        "UpdateAccountDetails",
        "UpdateAccountPolicy",
        "SetAccountStatus",
        "CreateInvitation",
        "RevokeInvitation",
        "SetMembershipStatus",
        "RegisterAccountDevice",
        "RevokeAccountDevice",
        "RestoreAccountDevice",
        "UpdateProfessionalProfile",
        "RegisterPatient",
        "UpdatePatientProfile",
        "SetPatientCompletion",
        "SetPatientProfileStatus",
        "AddPatientIdentifier",
        "CreateContactPerson",
        "UpdateContactPerson",
        "SetContactPersonStatus",
        "CreatePatientContactRelationship",
        "UpdatePatientContactRelationship",
        "SetPatientContactRelationshipStatus",
        "CreateService",
        "UpdateService",
        "SetServiceStatus",
        "OfferService",
        "UpdateServiceOffer",
        "SetServiceOfferStatus",
        "CreateScheduleRule",
        "UpdateScheduleRule",
        "SetScheduleRuleStatus",
        "CreateScheduleException",
        "UpdateScheduleException",
        "SetScheduleExceptionStatus",
        "CreateScheduleBlock",
        "UpdateScheduleBlock",
        "SetScheduleBlockStatus",
        "CreateAppointment",
        "ConfirmAppointment",
        "RescheduleAppointment",
        "CancelAppointment",
        "CompleteAppointment",
        "MarkAppointmentNoShow",
    ];
    let previous_clinical: [&str; 24] = [
        "SetMemberClinicalPermissions",
        "SetPatientSexAtBirth",
        "CreatePatientCondition",
        "UpdatePatientCondition",
        "InvalidatePatientCondition",
        "SetPatientClinicalSectionReview",
        "CreatePatientAllergyIntolerance",
        "UpdatePatientAllergyIntolerance",
        "InvalidatePatientAllergyIntolerance",
        "CreatePatientEncounter",
        "UpdatePatientEncounter",
        "InvalidatePatientEncounter",
        "CreatePatientNote",
        "UpdatePatientNote",
        "InvalidatePatientNote",
        "RecordPatientMeasurement",
        "CorrectPatientMeasurement",
        "InvalidatePatientMeasurement",
        "RecordPatientImmunization",
        "UpdatePatientImmunization",
        "InvalidatePatientImmunization",
        "CreatePatientAntecedent",
        "UpdatePatientAntecedent",
        "InvalidatePatientAntecedent",
    ];
    let clinical_documents: [&str; 8] = [
        "CreatePrescriptionDraft",
        "UpdatePrescriptionDraft",
        "CreateDiagnosticOrderDraft",
        "UpdateDiagnosticOrderDraft",
        "EmitClinicalDocument",
        "SupersedeClinicalDocument",
        "VoidClinicalDocument",
        "SetMemberClinicalDocumentPermissions",
    ];
    let billing_and_pricing: [&str; 8] = [
        "SetServicePrice",
        "SetServiceOfferPrice",
        "RemoveServiceOfferPrice",
        "SetMemberBillingPermissions",
        "CreatePatientCharge",
        "UpdatePatientCharge",
        "IssuePatientCharge",
        "CancelPatientCharge",
    ];
    let specialty_foundation = [
        "UpdateAccountSpecialtyModules",
        "SetPatientPerinatalProfile",
    ];
    let pediatrics_fase2 = [
        "RecordPediatricDevelopmentAssessment",
        "UpdatePediatricDevelopmentAssessment",
        "InvalidatePediatricDevelopmentAssessment",
        "RecordPediatricScreening",
        "UpdatePediatricScreening",
        "InvalidatePediatricScreening",
    ];
    let dentistry_fase3 = [
        "RecordDentalPeriodontalChart",
        "UpdateDentalPeriodontalChart",
        "InvalidateDentalPeriodontalChart",
        "RecordDentalSessionNote",
        "UpdateDentalSessionNote",
        "InvalidateDentalSessionNote",
        "CreateDentalLabOrder",
        "UpdateDentalLabOrder",
        "InvalidateDentalLabOrder",
        "CreateInformedConsentDraft",
        "UpdateInformedConsentDraft",
        "CreateParentGuidanceDraft",
        "UpdateParentGuidanceDraft",
    ];
    let pediatric_dentistry_fase4 = [
        "RecordPediatricDentalPreventive",
        "UpdatePediatricDentalPreventive",
        "InvalidatePediatricDentalPreventive",
    ];
    let practice_inventory = [
        "SetMemberInventoryPermissions",
        "CreateInventoryLocation",
        "UpdateInventoryLocation",
        "SetInventoryLocationStatus",
        "CreateInventorySupplier",
        "UpdateInventorySupplier",
        "SetInventorySupplierStatus",
        "CreateInventoryItem",
        "UpdateInventoryItem",
        "SetInventoryItemStatus",
        "ApplyInventoryTemplate",
        "RecordInventoryUsage",
        "RecordInventoryWaste",
        "RecordInventoryRestockIn",
        "SetInventoryBatchQuarantine",
        "SubmitInventoryCycleCount",
        "UpdateInventoryInstrumentStatus",
        "CreateInventoryRestockOrder",
        "UpdateInventoryRestockOrder",
        "MarkInventoryRestockOrderSent",
        "ReceiveInventoryRestockOrder",
        "CancelInventoryRestockOrder",
    ];
    let pediatrics_ve = [
        "RecordPediatricPhysicalExam",
        "UpdatePediatricPhysicalExam",
        "InvalidatePediatricPhysicalExam",
        "CreateVaccinationCertificateDraft",
        "UpdateVaccinationCertificateDraft",
        "RecordPediatricAdolescentAssessment",
        "UpdatePediatricAdolescentAssessment",
        "InvalidatePediatricAdolescentAssessment",
    ];
    let general_medicine_core = [
        "AddEncounterDiagnosis",
        "UpdateEncounterDiagnosis",
        "InvalidateEncounterDiagnosis",
        "CaptureGeneralPhysicalExam",
        "UpdateGeneralPhysicalExam",
        "InvalidateGeneralPhysicalExam",
        "CreateMedicalLeaveDraft",
        "UpdateMedicalLeaveDraft",
        "CreateMedicalCertificateDraft",
        "UpdateMedicalCertificateDraft",
        "CreateSpecialistReferralDraft",
        "UpdateSpecialistReferralDraft",
        "CheckInAppointment",
        "StartAppointmentConsultation",
        "CheckOutAppointment",
        "ClosePatientEncounter",
        "AddPatientEncounterAddendum",
    ];
    let ux_automation_api_phase1 = ["SetMemberPermissions"];
    let ux_automation_api_phase2 = [
        "CreateAndIssuePatientCharge",
        "CreateAndEmitClinicalDocument",
    ];
    for action in administrative
        .into_iter()
        .chain(previous_clinical)
        .chain(clinical_documents)
        .chain(billing_and_pricing)
        .chain(specialty_foundation)
        .chain(pediatrics_fase2)
        .chain(dentistry_fase3)
        .chain(pediatric_dentistry_fase4)
        .chain(practice_inventory)
        .chain(pediatrics_ve)
        .chain(general_medicine_core)
        .chain(ux_automation_api_phase1)
        .chain(ux_automation_api_phase2)
    {
        assert!(
            actions.insert(action.to_owned()),
            "{action} overlaps Stage 3"
        );
    }
    assert_eq!(
        actions.len(),
        capabilities["operationCatalog"].as_array().unwrap().len(),
        "catalog must partition into 42 + 24 + 37 + 8 + 8 + 2 + 6 + 13 + 3 + 22 + 8 + 17 + 1 + 2 = 193 actions"
    );
}

#[test]
fn stage3_projection_models_and_changed_response_fields_match_fixed_schema() {
    let root = contract();
    let patient = "019a1234-0000-7000-8000-000000000010";
    let entity = "019a1234-0000-7000-8000-000000000011";
    let plan = "019a1234-0000-7000-8000-000000000020";
    let user = "019a1234-0000-7000-8000-000000000001";
    let template = "019a1234-0000-7000-8000-000000000040";
    let sha256 = "b1f44d6c8a3e4f2a9c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6071";
    let created = "2026-11-16T12:00:00Z";
    let fixtures = [
        (
            "declared_medication",
            "DeclaredMedicationResponse",
            json!({"medicationId":entity,"patientId":patient,"medicationName":"Synthetic medication","sourceType":"caregiver","encounterId":null,"reviewStatus":"reviewed","reviewedAt":"2026-11-20T12:00:00Z","reviewedByUserId":user,"recordStatus":"valid","correctionReason":null,"startDate":"2026-11","endDate":null,"doseDescription":null,"frequencyDescription":null,"routeDescription":null,"prescriberName":null,"capturedAtLocal":"2026-11-20T09:00:00-04:00","createdAt":created,"updatedAt":created,"version":2}),
        ),
        (
            "care_plan",
            "CarePlanResponse",
            json!({"planId":plan,"patientId":patient,"title":"Synthetic plan","encounterId":null,"conditionId":null,"planStatus":"active","statusReason":null,"purpose":"Synthetic purpose","startDate":"2026-11-20","expectedEndDate":null,"capturedAtLocal":null,"recordStatus":"valid","correctionReason":null,"createdAt":created,"updatedAt":created,"version":1}),
        ),
        (
            "care_plan_goal",
            "CarePlanGoalResponse",
            json!({"goalId":entity,"planId":plan,"patientId":patient,"description":"Synthetic goal","goalKind":"measurable","evaluationStatus":"pending","evaluatedAt":null,"evaluatedByUserId":null,"evaluationNote":null,"measurementKind":"weight","targetValue":"0","unit":"kg","expectedResult":null,"referenceDescription":null,"dueDate":null,"recordStatus":"valid","correctionReason":null,"createdAt":created,"updatedAt":created,"version":1}),
        ),
        (
            "care_plan_action",
            "CarePlanActionResponse",
            json!({"actionId":entity,"planId":plan,"goalId":null,"patientId":patient,"description":"Synthetic action","completionStatus":"not_completed","completedAt":null,"completionNote":null,"dueDate":"2026-12-01","responsibleUserId":null,"recordStatus":"valid","correctionReason":null,"createdAt":created,"updatedAt":created,"version":1}),
        ),
        (
            "care_plan_review",
            "CarePlanReviewResponse",
            json!({"reviewId":entity,"planId":plan,"patientId":patient,"reviewedAt":"2026-11-20T12:00:00Z","summary":"Synthetic summary","findings":"Synthetic findings","nextReviewDate":null,"recordStatus":"valid","correctionReason":null,"createdAt":created,"updatedAt":created,"version":1}),
        ),
        (
            "diagnostic_report",
            "DiagnosticReportResponse",
            json!({"reportId":entity,"patientId":patient,"sourceName":"Synthetic laboratory","sourceType":"external_document","attachmentId":null,"reportKind":"laboratory","reportStatus":"final","encounterId":null,"sampleDate":"2026-11-10","issuedDate":"2026-11-15","clinicalSummary":"Synthetic summary","capturedAtLocal":null,"recordStatus":"valid","correctionReason":null,"createdAt":created,"updatedAt":created,"version":1}),
        ),
        (
            "diagnostic_report_result",
            "DiagnosticReportResultResponse",
            json!({"resultId":entity,"reportId":entity,"patientId":patient,"analyteName":"Synthetic analyte","resultKind":"numeric","value":"0","unit":"mg/dL","referenceLow":null,"referenceHigh":null,"referenceText":null,"textValue":null,"recordStatus":"valid","correctionReason":null,"createdAt":created,"updatedAt":created,"version":1}),
        ),
        (
            "report_attachment",
            "ReportAttachmentResponse",
            json!({"attachmentId":entity,"patientId":patient,"reportId":null,"fileName":"synthetic.txt","contentType":"text/plain","byteSize":11,"sha256":sha256,"uploadedAt":created,"recordStatus":"valid","correctionReason":null,"createdAt":created,"updatedAt":created,"version":1}),
        ),
        (
            "specialty_template",
            "SpecialtyTemplateResponse",
            json!({"templateId":template,"name":"Synthetic template","specialty":"dentistry","templateStatus":"active","changeNote":"Initial synthetic version","version":1,"fields":[{"fieldKey":"notes","label":"Synthetic notes","fieldKind":"text","displayOrder":1,"required":true,"options":null}],"createdAt":created,"updatedAt":created}),
        ),
        (
            "specialty_record",
            "SpecialtyRecordResponse",
            json!({"recordId":entity,"patientId":patient,"encounterId":null,"templateId":template,"templateVersion":1,"recordedAt":"2026-11-20T12:00:00Z","values":[{"fieldKey":"count","valueNumber":"0","valueText":null,"valueBoolean":null,"valueDate":null}],"recordStatus":"valid","correctionReason":null,"createdAt":created,"updatedAt":created,"version":1}),
        ),
        (
            "dental_finding",
            "DentalFindingResponse",
            json!({"findingId":entity,"patientId":patient,"toothFdi":55,"findingKind":"caries","surface":null,"findingStatus":"active","encounterId":null,"recordedDate":"2026-11-20","capturedAtLocal":null,"note":"Synthetic finding","recordStatus":"valid","correctionReason":null,"createdAt":created,"updatedAt":created,"version":1}),
        ),
        (
            "dental_treatment",
            "DentalTreatmentResponse",
            json!({"treatmentId":entity,"findingId":entity,"patientId":patient,"treatmentKind":"filling","treatmentStatus":"performed","performedDate":"2026-11-21","note":"Synthetic treatment","recordStatus":"valid","correctionReason":null,"createdAt":created,"updatedAt":created,"version":1}),
        ),
    ];
    assert_eq!(fixtures.len(), 12);

    for (entity_type, model, state) in fixtures {
        let schema = &root["components"]["schemas"][model];
        check(&root, schema, &state, model).unwrap();
        for required in schema["required"].as_array().unwrap() {
            let field = required.as_str().unwrap();
            assert!(
                state.get(field).is_some(),
                "{model}.{field} must appear in the fixture"
            );
            let mut missing = state.clone();
            missing.as_object_mut().unwrap().remove(field);
            assert!(
                check(&root, schema, &missing, model).is_err(),
                "{model}.{field} must remain required"
            );
        }
        let mut extra = state.clone();
        extra["unexpected"] = json!(true);
        assert!(
            check(&root, schema, &extra, model).is_err(),
            "{model} must reject unknown fields"
        );
        // Typed transport coverage: the entityType tag selects the model, the
        // key matches the frozen identity, and required/extra fields hold.
        let envelope = |value: Value| json!({"entityType":entity_type,"state":value});
        let parsed: RemoteState = serde_json::from_value(envelope(state.clone())).unwrap();
        assert_eq!(
            parsed.version(),
            state["version"].as_i64().unwrap(),
            "{model}"
        );
        if entity_type == "specialty_template" {
            assert_eq!(
                parsed.key(),
                json!({"templateId":template,"version":1}),
                "template composite key"
            );
        } else {
            assert!(parsed.key().is_string(), "{model} key");
        }
        for required in schema["required"].as_array().unwrap() {
            let mut missing = state.clone();
            missing
                .as_object_mut()
                .unwrap()
                .remove(required.as_str().unwrap());
            assert!(
                serde_json::from_value::<RemoteState>(envelope(missing)).is_err(),
                "{model}.{} must stay required",
                required.as_str().unwrap()
            );
        }
        let mut extra = state.clone();
        extra["unexpected"] = json!(true);
        assert!(
            serde_json::from_value::<RemoteState>(envelope(extra)).is_err(),
            "{model} must reject unknown fields"
        );
        match &parsed {
            RemoteState::CarePlanGoal(goal) => {
                // Zero, false, absence, and null stay distinguishable.
                assert_eq!(goal.target_value.as_deref(), Some("0"));
                assert_eq!(goal.evaluation_note, None);
                assert!(goal.evaluated_at.is_none());
            }
            RemoteState::SpecialtyRecord(record) => {
                assert_eq!(record.values[0].value_number.as_deref(), Some("0"));
                assert!(record.values[0].value_boolean.is_none());
                assert_eq!(record.template_version, 1);
            }
            RemoteState::DiagnosticReportResult(result) => {
                assert_eq!(result.value.as_deref(), Some("0"));
            }
            RemoteState::ReportAttachment(attachment) => {
                // patientId is required and never null; reportId is nullable.
                assert!(attachment.report_id.is_none());
            }
            _ => {}
        }
    }

    // Changed response semantics stay distinguishable in the fixed schema.
    let goal_schema = &root["components"]["schemas"]["CarePlanGoalResponse"];
    assert!(
        goal_schema["required"]
            .as_array()
            .unwrap()
            .contains(&json!("evaluationNote")),
        "evaluationNote is required and nullable"
    );
    let attachment_schema = &root["components"]["schemas"]["ReportAttachmentResponse"];
    assert!(
        attachment_schema["required"]
            .as_array()
            .unwrap()
            .contains(&json!("patientId")),
        "attachment patientId is required"
    );
    assert_eq!(
        attachment_schema["properties"]["patientId"]["type"],
        json!("string"),
        "attachment patientId is never null"
    );
    assert!(
        attachment_schema["required"]
            .as_array()
            .unwrap()
            .contains(&json!("reportId")),
        "attachment reportId is required and nullable"
    );
    let template_schema = &root["components"]["schemas"]["SpecialtyTemplateResponse"];
    for field in ["templateId", "version"] {
        assert!(
            template_schema["required"]
                .as_array()
                .unwrap()
                .contains(&json!(field)),
            "template composite key needs {field}"
        );
    }
    let record_schema = &root["components"]["schemas"]["SpecialtyRecordResponse"];
    assert!(
        record_schema["required"]
            .as_array()
            .unwrap()
            .contains(&json!("templateVersion")),
        "record carries its immutable applied templateVersion"
    );

    // Online analytics shapes: series paginates independently of total; growth
    // keeps decimal-string values and optional references.
    let series_schema = &root["components"]["schemas"]["SeriesResponse"];
    let series = json!({"patientId":patient,"measurementKind":"weight","points":[{"measurementKind":"weight","measuredAt":"2026-11-01T08:00:00Z","unit":"kg","value":"0","systolicValue":null,"diastolicValue":null,"sourceMeasurementId":entity,"sourceVersion":1}],"total":2});
    check(&root, series_schema, &series, "SeriesResponse").unwrap();
    assert_ne!(
        series["points"].as_array().unwrap().len() as i64,
        series["total"].as_i64().unwrap(),
        "total must be independent of the returned page"
    );
    let pressure_schema = &root["components"]["schemas"]["SeriesPointResponse"];
    let pressure = json!({"measurementKind":"blood_pressure","measuredAt":"2026-11-01T08:00:00Z","unit":"mmHg","value":null,"systolicValue":"110","diastolicValue":"70","sourceMeasurementId":entity,"sourceVersion":2});
    check(&root, pressure_schema, &pressure, "SeriesPointResponse").unwrap();
    let growth_schema = &root["components"]["schemas"]["GrowthResponse"];
    let growth = json!({"patientId":patient,"indicator":"weight_for_age","referenceCode":"who2006","referenceVersion":"Synthetic reference","referenceSha256":null,"usesCorrectedAge":false,"points":[{"measuredAt":"2026-11-01T08:00:00Z","value":"3.250","ageDays":61,"correctedAgeDays":null,"xValue":"61","xUnit":"days","sourceMeasurementId":entity,"sourceVersion":1,"zScore":null,"percentile":null,"lengthHeightAdjustmentCm":null,"limitExplanation":null}]});
    check(&root, growth_schema, &growth, "GrowthResponse").unwrap();
    let indicator = &root["paths"]["/v1/accounts/{account_id}/patients/{patient_id}/analytics/growth"]
        ["get"]["parameters"];
    let indicators: Vec<&str> = indicator
        .as_array()
        .unwrap()
        .iter()
        .find(|p| p["name"] == json!("indicator"))
        .unwrap()["schema"]["enum"]
        .as_array()
        .unwrap()
        .iter()
        .map(|v| v.as_str().unwrap())
        .collect();
    assert_eq!(
        indicators,
        [
            "weight_for_age",
            "length_height_for_age",
            "weight_for_length",
            "bmi_for_age",
            "head_circumference_for_age"
        ]
    );
    let series_route = &root["paths"]["/v1/accounts/{account_id}/patients/{patient_id}/analytics/series"]
        ["get"]["parameters"];
    let names: Vec<&str> = series_route
        .as_array()
        .unwrap()
        .iter()
        .map(|p| p["name"].as_str().unwrap())
        .collect();
    assert!(names.contains(&"kind") && names.contains(&"page") && names.contains(&"shows"));

    // The attachment content success body is intentionally unpinned in OpenAPI;
    // T03/T21 must determine the real body and content type with loopback.
    let content = &root["paths"]["/v1/accounts/{account_id}/patients/{patient_id}/report-attachments/{attachment_id}/content"]
        ["get"]["responses"]["200"]["content"];
    assert!(content.get("application/json").is_some());
    assert!(
        content["application/json"]["schema"]
            .as_object()
            .unwrap()
            .is_empty(),
        "OpenAPI leaves the attachment content 200 schema empty"
    );

    // Twelve permissions with exact levels and no invented analytics scope.
    let public_models: Value = serde_json::from_str(include_str!(
        "../../../../../docs/contracts/api-v1/public-models.schema.json"
    ))
    .unwrap();
    let permissions = public_models["$defs"]["ClinicalPermissions"]["properties"]
        .as_object()
        .unwrap();
    let expected = [
        "allergies",
        "antecedents",
        "carePlans",
        "clinicalProfile",
        "conditions",
        "declaredMedications",
        "diagnosticReports",
        "encounters",
        "immunizations",
        "measurements",
        "notes",
        "specialtyTemplates",
    ];
    let actual: Vec<&str> = permissions.keys().map(String::as_str).collect();
    assert_eq!(actual.len(), 12);
    for field in expected {
        assert!(
            permissions.contains_key(field),
            "missing permission {field}"
        );
        assert_eq!(permissions[field]["$ref"], json!("#/$defs/ClinicalLevel"));
    }
    assert!(!permissions.contains_key("clinicalAnalytics"));
    assert_eq!(
        public_models["$defs"]["ClinicalLevel"]["enum"],
        json!(["none", "read", "read_write"])
    );
}

#[test]
fn clinical_documents_actions_permissions_and_routes_match_fixed_bundle() {
    let root = contract();
    let capabilities: Value = serde_json::from_str(include_str!(
        "../../../../../docs/contracts/api-v1/capabilities.json"
    ))
    .unwrap();
    let schema: Value = serde_json::from_str(include_str!(
        "../../../../../docs/contracts/api-v1/accepted-operations.schema.json"
    ))
    .unwrap();
    let public_models: Value = serde_json::from_str(include_str!(
        "../../../../../docs/contracts/api-v1/public-models.schema.json"
    ))
    .unwrap();

    let patient = "019a1234-0000-7000-8000-000000000010";
    let replacement = "019a1234-0000-7000-8000-000000000060";
    let doc_permissions = json!({
        "clinicalDocumentsRead": "granted",
        "clinicalDocumentsDraft": "none"
    });
    let fixtures = [
        (
            "CreatePrescriptionDraft",
            0,
            false,
            json!({
                "patientId": patient,
                "items": [{
                    "medicationName": "Synthetic medication",
                    "dosageInstructions": "Tomar 1 comprimido cada 8 horas por 5 días"
                }]
            }),
        ),
        (
            "UpdatePrescriptionDraft",
            1,
            false,
            json!({
                "generalInstructions": "Tomar con alimentos"
            }),
        ),
        (
            "CreateDiagnosticOrderDraft",
            0,
            false,
            json!({
                "patientId": patient,
                "clinicalReason": "Control sintético",
                "items": [{
                    "examName": "Hematología completa"
                }]
            }),
        ),
        (
            "UpdateDiagnosticOrderDraft",
            1,
            false,
            json!({
                "generalInstructions": "Ayuno de 8 horas"
            }),
        ),
        ("EmitClinicalDocument", 1, true, json!({})),
        (
            "SupersedeClinicalDocument",
            1,
            true,
            json!({
                "replacementDocumentId": replacement,
                "reason": "Corrección sintética de dosis"
            }),
        ),
        (
            "VoidClinicalDocument",
            1,
            true,
            json!({
                "reason": "Anulación sintética"
            }),
        ),
        (
            "SetMemberClinicalDocumentPermissions",
            1,
            true,
            json!({
                "clinicalDocumentPermissions": doc_permissions
            }),
        ),
        (
            "UpdateAccountSpecialtyModules",
            1,
            true,
            json!({
                "enabledSpecialtyModules": ["pediatrics", "dentistry"]
            }),
        ),
        (
            "SetPatientPerinatalProfile",
            0,
            false,
            json!({
                "gestationalAgeWeeks": 34,
                "gestationalAgeDays": 3,
                "birthWeightG": 2100,
                "sourceType": "unknown"
            }),
        ),
    ];

    for (index, (action, expected_version, online_only, payload)) in
        fixtures.into_iter().enumerate()
    {
        assert!(
            capabilities["operationCatalog"]
                .as_array()
                .unwrap()
                .contains(&json!(action)),
            "missing action {action}"
        );
        assert_eq!(
            capabilities["onlineOnlyActions"]
                .as_array()
                .unwrap()
                .contains(&json!(action)),
            online_only,
            "onlineOnlyActions mismatch for {action}"
        );
        let model = capabilities["payloadModels"][action].as_str().unwrap();
        let model_name = model.rsplit('.').next().unwrap();
        assert_eq!(schema["$defs"][model_name]["title"], json!(model_name));

        let operation = json!({
            "operationId": format!("019a1234-0000-7000-8000-{:012}", index + 400),
            "contractVersion": 1,
            "action": action,
            "entityKey": patient,
            "expectedVersion": expected_version,
            "payload": payload,
            "dependsOn": []
        });
        check(&schema, &schema, &operation, action).unwrap();
        let envelope: OperationEnvelope = serde_json::from_value(operation.clone()).unwrap();
        assert_eq!(serde_json::to_value(envelope).unwrap(), operation);

        let mut invalid = operation.clone();
        invalid["payload"]["unexpected"] = json!(true);
        assert!(
            check(&schema, &schema, &invalid, action).is_err(),
            "{action} must reject unknown fields"
        );
    }

    let doc_perm_props = public_models["$defs"]["ClinicalDocumentPermissions"]["properties"]
        .as_object()
        .unwrap();
    assert_eq!(doc_perm_props.len(), 2);
    assert!(doc_perm_props.contains_key("clinicalDocumentsRead"));
    assert!(doc_perm_props.contains_key("clinicalDocumentsDraft"));
    assert_eq!(
        public_models["$defs"]["ClinicalDocumentAccess"]["enum"],
        json!(["none", "granted"])
    );
    assert!(
        public_models["$defs"]["AccessResponse"]["properties"]
            .as_object()
            .unwrap()
            .contains_key("clinicalDocumentPermissions")
    );
    assert!(
        public_models["$defs"]["ClinicalEntryType"]["enum"]
            .as_array()
            .unwrap()
            .contains(&json!("clinical_document"))
    );

    for (method, path) in [
        ("get", "/v1/accounts/{account_id}/clinical-documents"),
        (
            "get",
            "/v1/accounts/{account_id}/clinical-documents/{document_id}",
        ),
        (
            "get",
            "/v1/accounts/{account_id}/clinical-documents/{document_id}/history",
        ),
        (
            "get",
            "/v1/accounts/{account_id}/clinical-documents/{document_id}/artifacts/{copy_kind}/download",
        ),
        (
            "post",
            "/v1/accounts/{account_id}/clinical-documents/{document_id}/artifacts/{copy_kind}/retry",
        ),
        (
            "post",
            "/v1/accounts/{account_id}/clinical-documents/{document_id}/grants",
        ),
        (
            "get",
            "/v1/accounts/{account_id}/clinical-documents/{document_id}/grants",
        ),
        (
            "post",
            "/v1/accounts/{account_id}/clinical-documents/grants/{grant_id}/revoke",
        ),
    ] {
        assert!(root["paths"][path][method].is_object(), "{method} {path}");
    }

    let doc_id = "019a1234-0000-7000-8000-000000000070";
    let account_id = "019a1234-0000-7000-8000-000000000001";
    let user_id = "019a1234-0000-7000-8000-000000000002";
    let doc_state = json!({
        "id": doc_id,
        "accountId": account_id,
        "patientId": patient,
        "documentType": "prescription",
        "status": "issued",
        "appointmentId": null,
        "encounterId": null,
        "professionalId": "019a1234-0000-7000-8000-000000000008",
        "draftAuthorUserId": user_id,
        "issuedByUserId": user_id,
        "documentNumber": "REC-2026-000001",
        "issuedAt": "2026-12-06T12:00:00Z",
        "issuedDate": "2026-12-06",
        "issuedTimeZone": "America/Caracas",
        "generalInstructions": "Tomar con agua",
        "clinicalReason": null,
        "headerSnapshot": null,
        "professionalSnapshot": null,
        "patientSnapshot": null,
        "templateVersion": "1.0",
        "supersedesDocumentId": null,
        "supersededByDocumentId": null,
        "voidedAt": null,
        "voidReason": null,
        "prescriptionItems": [{
            "id": "019a1234-0000-7000-8000-000000000071",
            "position": 1,
            "medicationName": "Amoxicilina",
            "strength": "500 mg",
            "dosageForm": "Cápsula",
            "dosageInstructions": "1 cápsula cada 8 horas por 7 días",
            "route": "Oral",
            "frequency": "Cada 8 horas",
            "duration": "7 días",
            "quantity": "21",
            "itemNotes": null
        }],
        "diagnosticOrderItems": [],
        "artifacts": [{
            "id": "019a1234-0000-7000-8000-000000000072",
            "copyKind": "pharmacy",
            "templateVersion": "1.0",
            "status": "ready",
            "contentType": "application/pdf",
            "byteSize": 2048,
            "lastErrorCode": null
        }],
        "createdAt": "2026-12-06T12:00:00Z",
        "updatedAt": "2026-12-06T12:00:00Z",
        "version": 2
    });
    let doc_schema = &root["components"]["schemas"]["ClinicalDocumentResponse"];
    check(&root, doc_schema, &doc_state, "ClinicalDocumentResponse").unwrap();
    let envelope = |v: Value| json!({"entityType": "clinical_document", "state": v});
    let parsed: RemoteState = serde_json::from_value(envelope(doc_state.clone())).unwrap();
    assert_eq!(parsed.version(), 2);
    assert_eq!(parsed.key(), json!(doc_id));
    for required in doc_schema["required"].as_array().unwrap() {
        let field = required.as_str().unwrap();
        let mut missing = doc_state.clone();
        missing.as_object_mut().unwrap().remove(field);
        assert!(
            serde_json::from_value::<RemoteState>(envelope(missing)).is_err(),
            "ClinicalDocumentResponse.{field} must remain required"
        );
    }
    let mut extra = doc_state;
    extra["unexpected"] = json!(true);
    assert!(serde_json::from_value::<RemoteState>(envelope(extra)).is_err());
}

#[test]
fn pediatrics_fase2_routes_actions_and_immunization_fields_match_fixed_bundle() {
    let root = contract();
    let capabilities: Value = serde_json::from_str(include_str!(
        "../../../../../docs/contracts/api-v1/capabilities.json"
    ))
    .unwrap();
    let public_models: Value = serde_json::from_str(include_str!(
        "../../../../../docs/contracts/api-v1/public-models.schema.json"
    ))
    .unwrap();

    for path in [
        "/v1/accounts/{account_id}/patients/{patient_id}/analytics/pediatric-vitals",
        "/v1/accounts/{account_id}/patients/{patient_id}/immunizations/schedule-evaluation",
        "/v1/accounts/{account_id}/patients/{patient_id}/pediatric-development",
        "/v1/accounts/{account_id}/patients/{patient_id}/pediatric-development/{assessment_id}/history",
        "/v1/accounts/{account_id}/patients/{patient_id}/pediatric-screenings",
        "/v1/accounts/{account_id}/patients/{patient_id}/pediatric-screenings/{screening_id}/history",
    ] {
        assert!(
            root["paths"][path]["get"].is_object(),
            "missing GET path {path}"
        );
    }

    for action in [
        "RecordPediatricDevelopmentAssessment",
        "UpdatePediatricDevelopmentAssessment",
        "InvalidatePediatricDevelopmentAssessment",
        "RecordPediatricScreening",
        "UpdatePediatricScreening",
        "InvalidatePediatricScreening",
    ] {
        assert!(
            capabilities["operationCatalog"]
                .as_array()
                .unwrap()
                .contains(&json!(action)),
            "missing batch action {action}"
        );
    }

    let imm_props = public_models["$defs"]["PatientImmunizationResponse"]["properties"]
        .as_object()
        .unwrap();
    for field in [
        "cvxCode",
        "manufacturer",
        "expirationDate",
        "fundingSource",
        "adverseEventNote",
        "contraindicationNote",
    ] {
        assert!(
            imm_props.contains_key(field),
            "missing immunization property {field}"
        );
    }
}

#[test]
fn dentistry_fase3_paths_actions_and_schemas_match_fixed_bundle() {
    let root = contract();
    let capabilities: Value = serde_json::from_str(include_str!(
        "../../../../../docs/contracts/api-v1/capabilities.json"
    ))
    .unwrap();
    let public_models: Value = serde_json::from_str(include_str!(
        "../../../../../docs/contracts/api-v1/public-models.schema.json"
    ))
    .unwrap();

    for path in [
        "/v1/accounts/{account_id}/patients/{patient_id}/periodontal-charts",
        "/v1/accounts/{account_id}/patients/{patient_id}/periodontal-charts/compare",
        "/v1/accounts/{account_id}/patients/{patient_id}/periodontal-charts/{chart_id}",
        "/v1/accounts/{account_id}/patients/{patient_id}/periodontal-charts/{chart_id}/history",
        "/v1/accounts/{account_id}/patients/{patient_id}/dental-sessions",
        "/v1/accounts/{account_id}/patients/{patient_id}/dental-sessions/{session_id}",
        "/v1/accounts/{account_id}/patients/{patient_id}/dental-sessions/{session_id}/history",
        "/v1/accounts/{account_id}/patients/{patient_id}/dental-lab-orders",
        "/v1/accounts/{account_id}/patients/{patient_id}/dental-lab-orders/{order_id}",
        "/v1/accounts/{account_id}/patients/{patient_id}/dental-lab-orders/{order_id}/history",
        "/v1/accounts/{account_id}/patients/{patient_id}/dental/systemic-crosscheck",
        "/v1/accounts/{account_id}/patients/{patient_id}/dental/anesthetic-ceiling",
        "/v1/accounts/{account_id}/patients/{patient_id}/pediatric-dental-preventive",
        "/v1/accounts/{account_id}/patients/{patient_id}/pediatric-dental-preventive/{record_id}",
        "/v1/accounts/{account_id}/patients/{patient_id}/pediatric-dental-preventive/{record_id}/history",
        "/v1/accounts/{account_id}/patients/{patient_id}/clinical-follow-up-suggestions",
        "/v1/accounts/{account_id}/appointments/{appointment_id}/clinical-context",
    ] {
        assert!(
            root["paths"][path]["get"].is_object(),
            "missing GET path {path}"
        );
    }

    for action in [
        "RecordDentalPeriodontalChart",
        "UpdateDentalPeriodontalChart",
        "InvalidateDentalPeriodontalChart",
        "RecordDentalSessionNote",
        "UpdateDentalSessionNote",
        "InvalidateDentalSessionNote",
        "CreateDentalLabOrder",
        "UpdateDentalLabOrder",
        "InvalidateDentalLabOrder",
        "CreateInformedConsentDraft",
        "UpdateInformedConsentDraft",
        "CreateParentGuidanceDraft",
        "UpdateParentGuidanceDraft",
        "RecordPediatricDentalPreventive",
        "UpdatePediatricDentalPreventive",
        "InvalidatePediatricDentalPreventive",
    ] {
        assert!(
            capabilities["operationCatalog"]
                .as_array()
                .unwrap()
                .contains(&json!(action)),
            "missing batch action {action}"
        );
    }

    assert!(
        public_models["$defs"]["DentalFindingResponse"]["properties"]
            .as_object()
            .unwrap()
            .contains_key("layer")
    );
    assert!(
        public_models["$defs"]["DentalPeriodontalChartResponse"]["properties"]
            .as_object()
            .unwrap()
            .contains_key("summary")
    );
    assert!(
        public_models["$defs"]["PeriodontalChartSummary"]["properties"]
            .as_object()
            .unwrap()
            .contains_key("pocketsGe4MmCount")
    );
    assert!(
        public_models["$defs"]["CarePlanResponse"]["properties"]
            .as_object()
            .unwrap()
            .contains_key("treatmentPhase")
    );
    assert!(
        public_models["$defs"]["DiagnosticReportResponse"]["properties"]
            .as_object()
            .unwrap()
            .contains_key("imagingModality")
    );
    assert!(
        public_models["$defs"]["ClinicalDocumentResponse"]["properties"]
            .as_object()
            .unwrap()
            .contains_key("specificRisks")
    );
}

#[test]
fn inventory_paths_actions_and_schemas_match_fixed_bundle() {
    let root = contract();
    let capabilities: Value = serde_json::from_str(include_str!(
        "../../../../../docs/contracts/api-v1/capabilities.json"
    ))
    .unwrap();
    let public_models: Value = serde_json::from_str(include_str!(
        "../../../../../docs/contracts/api-v1/public-models.schema.json"
    ))
    .unwrap();

    for path in [
        "/v1/accounts/{account_id}/inventory/summary",
        "/v1/accounts/{account_id}/inventory/locations",
        "/v1/accounts/{account_id}/inventory/suppliers",
        "/v1/accounts/{account_id}/inventory/items",
        "/v1/accounts/{account_id}/inventory/items/{item_id}",
        "/v1/accounts/{account_id}/inventory/items/{item_id}/movements",
        "/v1/accounts/{account_id}/inventory/templates",
        "/v1/accounts/{account_id}/inventory/batches/expiring",
        "/v1/accounts/{account_id}/inventory/restock-suggestions",
        "/v1/accounts/{account_id}/inventory/restock-orders",
        "/v1/accounts/{account_id}/inventory/restock-orders/{order_id}",
        "/v1/accounts/{account_id}/members/{user_id}/inventory-permissions",
    ] {
        assert!(
            root["paths"][path]["get"].is_object(),
            "missing inventory GET path {path}"
        );
    }
    assert_eq!(
        root["paths"]["/v1/accounts/{account_id}/members/{user_id}/inventory-permissions"]["get"]["operationId"],
        "getMemberInventoryPermissions"
    );

    let offline_inventory_actions = [
        "CreateInventoryLocation",
        "UpdateInventoryLocation",
        "SetInventoryLocationStatus",
        "CreateInventorySupplier",
        "UpdateInventorySupplier",
        "SetInventorySupplierStatus",
        "CreateInventoryItem",
        "UpdateInventoryItem",
        "SetInventoryItemStatus",
        "ApplyInventoryTemplate",
        "RecordInventoryUsage",
        "RecordInventoryWaste",
        "RecordInventoryRestockIn",
        "SetInventoryBatchQuarantine",
        "SubmitInventoryCycleCount",
        "UpdateInventoryInstrumentStatus",
        "CreateInventoryRestockOrder",
        "UpdateInventoryRestockOrder",
        "MarkInventoryRestockOrderSent",
        "ReceiveInventoryRestockOrder",
        "CancelInventoryRestockOrder",
    ];
    let online_actions = capabilities["onlineOnlyActions"].as_array().unwrap();
    let catalog = capabilities["operationCatalog"].as_array().unwrap();
    assert!(catalog.contains(&json!("SetMemberInventoryPermissions")));
    assert!(online_actions.contains(&json!("SetMemberInventoryPermissions")));

    for action in offline_inventory_actions {
        assert!(catalog.contains(&json!(action)), "missing {action}");
        assert!(
            !online_actions.contains(&json!(action)),
            "{action} should remain offline-capable"
        );
    }

    for (schema, field) in [
        ("InventorySummaryResponse", "expiring30DCount"),
        ("InventoryItemResponse", "suggestedReorderQty"),
        ("InventoryBatchResponse", "expiryBand"),
        ("InventoryBatchResponse", "quarantineReason"),
        ("InventoryMovementResponse", "movementKind"),
        ("RestockOrderResponse", "lines"),
    ] {
        assert!(
            public_models["$defs"][schema]["properties"]
                .as_object()
                .unwrap()
                .contains_key(field),
            "missing {schema}.{field}"
        );
    }

    assert_eq!(
        serde_json::to_value(crate::components::inventory::domain::ExpiryBand::Expiring30d)
            .unwrap(),
        json!("expiring_30d")
    );
    assert_eq!(
        serde_json::to_value(crate::components::inventory::domain::ExpiryBand::Expiring60d)
            .unwrap(),
        json!("expiring_60d")
    );
    assert_eq!(
        serde_json::to_value(crate::components::inventory::domain::ExpiryBand::Expiring90d)
            .unwrap(),
        json!("expiring_90d")
    );
    assert_eq!(
        serde_json::to_value(crate::components::inventory::domain::CountingUnit::Tray).unwrap(),
        json!("tray")
    );
    assert_eq!(
        serde_json::to_value(
            crate::components::inventory::domain::InstrumentStatus::InSterilization
        )
        .unwrap(),
        json!("in_sterilization")
    );
}

#[test]
fn pediatrics_ve_paths_actions_and_schemas_match_fixed_bundle() {
    let root = contract();
    let capabilities: Value = serde_json::from_str(include_str!(
        "../../../../../docs/contracts/api-v1/capabilities.json"
    ))
    .unwrap();
    let ops_schema: Value = serde_json::from_str(include_str!(
        "../../../../../docs/contracts/api-v1/accepted-operations.schema.json"
    ))
    .unwrap();
    let public_models: Value = serde_json::from_str(include_str!(
        "../../../../../docs/contracts/api-v1/public-models.schema.json"
    ))
    .unwrap();

    for path in [
        "/v1/accounts/{account_id}/patients/{patient_id}/pediatric-physical-exams",
        "/v1/accounts/{account_id}/patients/{patient_id}/pediatric-physical-exams/{exam_id}/history",
        "/v1/accounts/{account_id}/patients/{patient_id}/pediatric-adolescent",
        "/v1/accounts/{account_id}/patients/{patient_id}/pediatric-adolescent/{assessment_id}/history",
    ] {
        assert!(
            root["paths"][path]["get"].is_object(),
            "missing pediatrics VE GET path {path}"
        );
    }

    let patient = "019a1234-0000-7000-8000-000000000010";
    let catalog = capabilities["operationCatalog"].as_array().unwrap();
    let online_only = capabilities["onlineOnlyActions"].as_array().unwrap();
    let sample_actions = [
        (
            "RecordPediatricPhysicalExam",
            0,
            json!({
                "patientId": patient,
                "examinedAt": "2026-12-21T12:00:00Z"
            }),
        ),
        (
            "UpdatePediatricPhysicalExam",
            1,
            json!({
                "summaryNotes": "Actualización sintética"
            }),
        ),
        (
            "InvalidatePediatricPhysicalExam",
            1,
            json!({
                "correctionReason": "Corrección sintética"
            }),
        ),
        (
            "CreateVaccinationCertificateDraft",
            0,
            json!({
                "patientId": patient,
                "scheduleProfile": "ve_pai_svpp"
            }),
        ),
        (
            "UpdateVaccinationCertificateDraft",
            1,
            json!({
                "generalInstructions": "Presentar carné en consulta"
            }),
        ),
        (
            "RecordPediatricAdolescentAssessment",
            0,
            json!({
                "patientId": patient,
                "assessedAt": "2026-12-21T12:00:00Z",
                "isConfidential": true,
                "tannerBreastGenital": 3
            }),
        ),
        (
            "UpdatePediatricAdolescentAssessment",
            1,
            json!({
                "tannerPubicHair": 3
            }),
        ),
        (
            "InvalidatePediatricAdolescentAssessment",
            1,
            json!({
                "correctionReason": "Corrección sintética"
            }),
        ),
    ];

    for (index, (action, expected_version, payload)) in sample_actions.into_iter().enumerate() {
        assert!(catalog.contains(&json!(action)), "missing {action}");
        assert!(
            !online_only.contains(&json!(action)),
            "{action} must stay offline-capable"
        );
        let operation = json!({
            "operationId": format!("019a1234-0000-7000-8000-{:012}", index + 900),
            "contractVersion": 1,
            "action": action,
            "entityKey": patient,
            "expectedVersion": expected_version,
            "payload": payload,
            "dependsOn": []
        });
        check(&ops_schema, &ops_schema, &operation, action).unwrap();
        let envelope: OperationEnvelope = serde_json::from_value(operation.clone()).unwrap();
        assert_eq!(serde_json::to_value(envelope).unwrap(), operation);
    }

    assert_eq!(
        public_models["$defs"]["PatientDocumentType"]["enum"],
        json!(["national_id", "passport", "school_id", "birth_certificate"])
    );
    let profile_props = public_models["$defs"]["PatientProfileResponse"]["properties"]
        .as_object()
        .unwrap();
    assert!(profile_props.contains_key("homeAddress"));
    assert!(profile_props.contains_key("medicalRecordNumber"));

    // RegisterPatient and UpdatePatientProfile with homeAddress and VE identifiers.
    let register = json!({
        "operationId": "019a1234-0000-7000-8000-000000000950",
        "contractVersion": 1,
        "action": "RegisterPatient",
        "entityKey": patient,
        "expectedVersion": 0,
        "payload": {
            "fullName": "Menor VE Sintético",
            "birthDate": "2018-05-10",
            "homeAddress": "Urb. Los Palos Grandes, Caracas",
            "identificationBasis": "own_document",
            "identifiers": [
                {
                    "id": "019a1234-0000-7000-8000-000000000951",
                    "issuingCountry": "VE",
                    "documentType": "school_id",
                    "documentNumber": "11800123456"
                },
                {
                    "id": "019a1234-0000-7000-8000-000000000952",
                    "issuingCountry": "VE",
                    "documentType": "birth_certificate",
                    "documentNumber": "EV-25-0001"
                }
            ]
        },
        "dependsOn": []
    });
    check(&ops_schema, &ops_schema, &register, "RegisterPatient").unwrap();
    let patch = json!({
        "operationId": "019a1234-0000-7000-8000-000000000953",
        "contractVersion": 1,
        "action": "UpdatePatientProfile",
        "entityKey": patient,
        "expectedVersion": 1,
        "payload": {
            "homeAddress": "Av. Principal, Valencia"
        },
        "dependsOn": []
    });
    check(&ops_schema, &ops_schema, &patch, "UpdatePatientProfile").unwrap();

    // RemoteState round-trip for VE PatientProfileResponse and PatientIdentifierResponse.
    let profile_state = json!({
        "accountId": "019a1234-0000-7000-8000-000000000001",
        "patientId": patient,
        "fullName": "Menor VE Sintético",
        "birthDate": "2018-05-10",
        "phoneCode": null,
        "phone": null,
        "homeAddress": "Urb. Los Palos Grandes, Caracas",
        "medicalRecordNumber": "HC-000001",
        "identificationBasis": "own_document",
        "completionStatus": "complete",
        "status": "active",
        "createdAt": "2026-12-21T12:00:00Z",
        "updatedAt": "2026-12-21T12:00:00Z",
        "version": 1
    });
    check(
        &root,
        &root["components"]["schemas"]["PatientProfileResponse"],
        &profile_state,
        "PatientProfileResponse",
    )
    .unwrap();
    let parsed_profile: RemoteState =
        serde_json::from_value(json!({"entityType": "patient_profile", "state": profile_state}))
            .unwrap();
    assert_eq!(parsed_profile.version(), 1);
    if let RemoteState::PatientProfile(profile) = parsed_profile {
        assert_eq!(
            profile.home_address.as_deref(),
            Some("Urb. Los Palos Grandes, Caracas")
        );
        assert_eq!(profile.medical_record_number.as_deref(), Some("HC-000001"));
    } else {
        panic!("expected patient_profile");
    }

    for (doc_type, doc_num) in [
        ("school_id", "11800123456"),
        ("birth_certificate", "EV-25-0001"),
    ] {
        let id_state = json!({
            "id": "019a1234-0000-7000-8000-000000000954",
            "patientId": patient,
            "issuingCountry": "VE",
            "documentType": doc_type,
            "documentNumber": doc_num,
            "verificationStatus": "declared",
            "createdAt": "2026-12-21T12:00:00Z",
            "updatedAt": "2026-12-21T12:00:00Z",
            "version": 1
        });
        check(
            &root,
            &root["components"]["schemas"]["PatientIdentifierResponse"],
            &id_state,
            "PatientIdentifierResponse",
        )
        .unwrap();
        let parsed: RemoteState =
            serde_json::from_value(json!({"entityType": "patient_identifier", "state": id_state}))
                .unwrap();
        assert_eq!(parsed.version(), 1);
    }
}

#[test]
fn billing_contract_and_remote_models_match_exported_bundle() {
    let capabilities: Value = serde_json::from_str(include_str!(
        "../../../../../docs/contracts/api-v1/capabilities.json"
    ))
    .unwrap();
    let root = contract();
    let online_only = capabilities["onlineOnlyActions"].as_array().unwrap();
    for action in [
        "SetMemberBillingPermissions",
        "IssuePatientCharge",
        "CancelPatientCharge",
    ] {
        assert!(online_only.contains(&json!(action)), "missing onlineOnly action {action}");
    }
    let paths = root["paths"].as_object().unwrap();
    for path in [
        "/v1/accounts/{account_id}/members/{user_id}/billing-permissions",
        "/v1/accounts/{account_id}/billing/price-resolution",
        "/v1/accounts/{account_id}/billing/exchange-rates",
        "/v1/accounts/{account_id}/billing/charges",
        "/v1/accounts/{account_id}/billing/charges/{charge_id}",
        "/v1/accounts/{account_id}/billing/payments",
        "/v1/accounts/{account_id}/billing/charges/{charge_id}/payments",
        "/v1/accounts/{account_id}/billing/payments/{payment_id}/annulment",
        "/v1/accounts/{account_id}/billing/payments/{payment_id}/receipt",
        "/v1/accounts/{account_id}/billing/reports",
        "/v1/accounts/{account_id}/billing/reports/{report_id}",
        "/v1/accounts/{account_id}/billing/reports/{report_id}/evidence",
        "/v1/accounts/{account_id}/billing/reports/{report_id}/approval",
        "/v1/accounts/{account_id}/billing/reports/{report_id}/rejection",
        "/v1/accounts/{account_id}/billing/grants",
        "/v1/accounts/{account_id}/billing/grants/{grant_id}/revocation",
        "/v1/accounts/{account_id}/billing/metrics",
    ] {
        assert!(paths.contains_key(path), "missing path {path}");
    }
    let account_id = "019a1234-0000-7000-8000-000000000001";
    let prof_id = "019a1234-0000-7000-8000-000000000002";
    let service_id = "019a1234-0000-7000-8000-000000000003";
    let patient_id = "019a1234-0000-7000-8000-000000000004";
    let charge_id = "019a1234-0000-7000-8000-000000000005";
    let payment_id = "019a1234-0000-7000-8000-000000000006";
    let user_id = "019a1234-0000-7000-8000-000000000007";

    let offer_state = json!({
        "accountId": account_id,
        "professionalId": prof_id,
        "serviceId": service_id,
        "amount": "25.00",
        "currency": "USD",
        "createdAt": "2026-12-23T12:00:00Z",
        "updatedAt": "2026-12-23T12:00:00Z",
        "version": 1
    });
    let parsed_offer: RemoteState =
        serde_json::from_value(json!({"entityType": "service_offer_price", "state": offer_state}))
            .unwrap();
    assert_eq!(parsed_offer.version(), 1);
    assert_eq!(
        parsed_offer.key(),
        json!({"professionalId": prof_id, "serviceId": service_id})
    );

    let charge_state = json!({
        "chargeId": charge_id,
        "patientId": patient_id,
        "appointmentId": null,
        "encounterId": null,
        "serviceId": service_id,
        "description": "Consulta general",
        "amount": "50.00",
        "currency": "USD",
        "priceSource": "offer",
        "status": "issued",
        "balance": {"paid": "20.00", "outstanding": "30.00", "state": "partially_paid"},
        "issuedAt": "2026-12-23T12:00:00Z",
        "cancelledAt": null,
        "createdAt": "2026-12-23T11:00:00Z",
        "version": 2
    });
    let parsed_charge: RemoteState =
        serde_json::from_value(json!({"entityType": "billing_charge", "state": charge_state}))
            .unwrap();
    assert_eq!(parsed_charge.version(), 2);
    assert_eq!(parsed_charge.key(), json!(charge_id));

    let payment_state = json!({
        "paymentId": payment_id,
        "chargeId": charge_id,
        "patientId": patient_id,
        "origin": "staff_entry",
        "amount": "20.00",
        "currency": "USD",
        "status": "annulled",
        "paidOn": "2026-12-23",
        "registeredBy": user_id,
        "updatedAt": "2026-12-23T12:30:00Z",
        "version": 2
    });
    let parsed_payment: RemoteState =
        serde_json::from_value(json!({"entityType": "billing_payment", "state": payment_state}))
            .unwrap();
    assert_eq!(parsed_payment.version(), 2);
    assert_eq!(parsed_payment.key(), json!(payment_id));

    // Validate actual OpenAPI response DTO schemas match Desktop Rust structs.
    let schemas = root["components"]["schemas"].as_object().unwrap();
    let payment_schema = schemas.get("PaymentResponse").expect("PaymentResponse schema");
    assert!(
        !payment_schema["required"]
            .as_array()
            .is_some_and(|r| r.contains(&json!("balance"))),
        "PaymentResponse.balance must remain optional"
    );
    let evidence_schema = schemas
        .get("src__api__billing__application__review_cases__EvidenceView")
        .or_else(|| schemas.get("EvidenceView"))
        .expect("EvidenceView schema");
    for field in ["contentType", "sizeBytes", "sha256", "uploadedAt"] {
        assert!(
            evidence_schema["properties"].get(field).is_some(),
            "EvidenceView missing {field}"
        );
    }
    let warning_schema = schemas
        .get("src__api__billing__application__review_cases__ReferenceWarning")
        .or_else(|| schemas.get("ReferenceWarning"))
        .expect("ReferenceWarning schema");
    for field in ["reportId", "status", "declaredPaidOn", "declaredAmount"] {
        assert!(
            warning_schema["properties"].get(field).is_some(),
            "ReferenceWarning missing {field}"
        );
    }
    let metrics_schema = schemas
        .get("BillingMetricsResponse")
        .expect("BillingMetricsResponse schema");
    assert!(
        metrics_schema["properties"].get("from").is_some(),
        "BillingMetricsResponse must expose 'from'"
    );
    assert!(
        metrics_schema["properties"].get("from_").is_none(),
        "BillingMetricsResponse must not expose 'from_'"
    );
    let rejection_ref = paths["/v1/accounts/{account_id}/billing/reports/{report_id}/rejection"]["post"]["responses"]["200"]["content"]["application/json"]["schema"]["$ref"]
        .as_str()
        .unwrap();
    assert!(
        rejection_ref.ends_with("ReviewItem"),
        "rejectBillingReport must return ReviewItem, got {rejection_ref}"
    );
    let report_status_enum = paths["/v1/accounts/{account_id}/billing/reports"]["get"]["parameters"]
        .as_array()
        .unwrap()
        .iter()
        .find(|p| p["name"] == "status")
        .unwrap();
    assert!(
        report_status_enum["schema"].to_string().contains("\"all\""),
        "listBillingReports status must allow 'all'"
    );
    // Validate approval balance schema is strongly typed BalanceView (not empty {}).
    let approval_schema = schemas
        .get("ApprovalResult")
        .expect("ApprovalResult schema");
    assert!(
        approval_schema["properties"]["balance"].get("$ref").is_some(),
        "ApprovalResult.balance must reference BalanceView"
    );
    // Validate all 7 billing/offer-price batch actions exist in accepted-operations schema.
    let ops: Value = serde_json::from_str(include_str!(
        "../../../../../docs/contracts/api-v1/accepted-operations.schema.json"
    ))
    .unwrap();
    let ops_text = ops.to_string();
    for action in [
        "CreatePatientCharge",
        "UpdatePatientCharge",
        "IssuePatientCharge",
        "CancelPatientCharge",
        "SetMemberBillingPermissions",
        "SetServiceOfferPrice",
        "RemoveServiceOfferPrice",
    ] {
        assert!(
            ops_text.contains(&format!("\"{action}\"")),
            "accepted-operations missing {action}"
        );
    }
}

#[test]
fn general_medicine_wave1_actions_and_remote_models_match_exported_bundle() {
    let capabilities: Value = serde_json::from_str(include_str!(
        "../../../../../docs/contracts/api-v1/capabilities.json"
    ))
    .unwrap();
    let ops_schema: Value = serde_json::from_str(include_str!(
        "../../../../../docs/contracts/api-v1/accepted-operations.schema.json"
    ))
    .unwrap();
    let root = contract();
    let catalog = capabilities["operationCatalog"].as_array().unwrap();
    let online_only = capabilities["onlineOnlyActions"].as_array().unwrap();
    assert_eq!(online_only.len(), 23);
    assert!(online_only.contains(&json!("SetMemberPermissions")));
    assert!(online_only.contains(&json!("CreateAndIssuePatientCharge")));
    assert!(online_only.contains(&json!("CreateAndEmitClinicalDocument")));

    let patient = "019a1234-0000-7000-8000-000000000010";
    let encounter = "019a1234-0000-7000-8000-000000000020";
    let samples = [
        (
            "AddEncounterDiagnosis",
            0,
            json!({
                "patientId": patient,
                "encounterId": encounter,
                "icd10Code": "I10",
                "icd10Display": "HIPERTENSIÓN ESENCIAL (PRIMARIA)",
                "label": "Hipertensión esencial",
                "diagnosisRole": "primary"
            }),
        ),
        (
            "UpdateEncounterDiagnosis",
            1,
            json!({
                "diagnosisRole": "secondary",
                "correctionReason": "Ajuste sintético"
            }),
        ),
        (
            "InvalidateEncounterDiagnosis",
            1,
            json!({ "correctionReason": "Error de captura" }),
        ),
        (
            "CaptureGeneralPhysicalExam",
            0,
            json!({
                "patientId": patient,
                "encounterId": encounter,
                "examinedAt": "2026-12-28T12:00:00Z",
                "generalAppearanceStatus": "normal",
                "cardiopulmonaryStatus": "abnormal",
                "cardiopulmonaryNote": "Soplo sistólico leve"
            }),
        ),
        (
            "UpdateGeneralPhysicalExam",
            1,
            json!({ "summaryNotes": "Resumen sintético" }),
        ),
        (
            "InvalidateGeneralPhysicalExam",
            1,
            json!({ "correctionReason": "Error de captura" }),
        ),
        (
            "UpdateProfessionalProfile",
            1,
            json!({
                "publicName": "Dra. Ana Pérez",
                "licenseMpps": "MPPS-12345",
                "medicalBoardNumber": "CM-6789",
                "specialtyTitle": "Médico Cirujano",
                "professionalSubtitle": "Medicina General"
            }),
        ),
        (
            "CreateMedicalLeaveDraft",
            0,
            json!({
                "patientId": patient,
                "encounterId": encounter,
                "scope": "work",
                "startDate": "2026-12-28",
                "endDate": "2026-12-30",
                "includeDiagnosis": false
            }),
        ),
        (
            "UpdateMedicalLeaveDraft",
            1,
            json!({ "recommendations": "Reposo relativo" }),
        ),
        (
            "CreateMedicalCertificateDraft",
            0,
            json!({
                "patientId": patient,
                "purpose": "Constancia de asistencia",
                "certificateBody": "Se hace constar que el paciente asistió a consulta."
            }),
        ),
        (
            "UpdateMedicalCertificateDraft",
            1,
            json!({ "recipient": "Departamento de RRHH" }),
        ),
        (
            "CreateSpecialistReferralDraft",
            0,
            json!({
                "patientId": patient,
                "targetSpecialty": "Cardiología",
                "priority": "routine",
                "referralReason": "Evaluación de control"
            }),
        ),
        (
            "UpdateSpecialistReferralDraft",
            1,
            json!({ "clinicalSummary": "Resumen clínico sintético" }),
        ),
    ];

    for (idx, (action, expected_version, payload)) in samples.into_iter().enumerate() {
        assert!(catalog.contains(&json!(action)), "missing {action}");
        assert!(
            !online_only.contains(&json!(action)),
            "{action} must stay offline-capable"
        );
        let operation = json!({
            "operationId": format!("019a1234-0000-7000-8000-{:012}", idx + 1200),
            "contractVersion": 1,
            "action": action,
            "entityKey": patient,
            "expectedVersion": expected_version,
            "payload": payload,
            "dependsOn": []
        });
        check(&ops_schema, &ops_schema, &operation, action).unwrap();
    }

    let dx_state = json!({
        "diagnosisId": "019a1234-0000-7000-8000-000000000d01",
        "patientId": patient,
        "encounterId": encounter,
        "conditionId": null,
        "icd10Code": "I10",
        "icd10Display": "HIPERTENSIÓN ESENCIAL (PRIMARIA)",
        "label": "Hipertensión esencial",
        "diagnosisRole": "primary",
        "isAdolescentConfidential": false,
        "recordStatus": "valid",
        "correctionReason": null,
        "createdAt": "2026-12-28T12:00:00Z",
        "updatedAt": "2026-12-28T12:00:00Z",
        "version": 1
    });
    check(
        &root,
        &root["components"]["schemas"]["EncounterDiagnosisResponse"],
        &dx_state,
        "EncounterDiagnosisResponse",
    )
    .unwrap();
    let parsed_dx: RemoteState =
        serde_json::from_value(json!({"entityType": "encounter_diagnosis", "state": dx_state}))
            .unwrap();
    assert_eq!(parsed_dx.version(), 1);

    let exam_state = json!({
        "examId": "019a1234-0000-7000-8000-000000000e01",
        "patientId": patient,
        "encounterId": encounter,
        "examinedAt": "2026-12-28T12:00:00Z",
        "capturedAtLocal": null,
        "generalAppearanceStatus": "normal",
        "generalAppearanceNote": null,
        "headEntStatus": "not_examined",
        "headEntNote": null,
        "neckThyroidStatus": "not_examined",
        "neckThyroidNote": null,
        "cardiopulmonaryStatus": "normal",
        "cardiopulmonaryNote": null,
        "abdomenStatus": "not_examined",
        "abdomenNote": null,
        "genitourinaryStatus": "not_examined",
        "genitourinaryNote": null,
        "musculoskeletalExtremitiesStatus": "not_examined",
        "musculoskeletalExtremitiesNote": null,
        "neurologicalSkinStatus": "not_examined",
        "neurologicalSkinNote": null,
        "summaryNotes": null,
        "recordStatus": "valid",
        "correctionReason": null,
        "createdAt": "2026-12-28T12:00:00Z",
        "updatedAt": "2026-12-28T12:00:00Z",
        "version": 1
    });
    check(
        &root,
        &root["components"]["schemas"]["GeneralPhysicalExamResponse"],
        &exam_state,
        "GeneralPhysicalExamResponse",
    )
    .unwrap();
    let parsed_exam: RemoteState = serde_json::from_value(
        json!({"entityType": "general_physical_exam", "state": exam_state}),
    )
    .unwrap();
    assert_eq!(parsed_exam.version(), 1);
}
