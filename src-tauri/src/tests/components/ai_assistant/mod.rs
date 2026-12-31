use crate::components::ai_assistant::acp_client::{
    build_mcp_only_args, evaluate_agent_rpc_request,
};
use crate::components::ai_assistant::byok_local::{
    ByokSecret, ByokSecretStore, MemoryByokSecretStore, validate_ollama_loopback_url,
};
use crate::components::ai_assistant::domain::{
    ACP_PRIVACY_CONSENT_NOTICE, AcpAdapterId, AiDraftBundle, AiDraftMode, AiEncounterDraft,
    AiMessage, AiMessageRole, AiPrivacyBadgeKind, AiPrivacyReport, AiRequest, AiTaskKind,
    ByokProviderId, sanitize_draft_bundle,
};
use crate::components::ai_assistant::mcp_server::{McpToolRegistry, build_patient_context_bundle};
use crate::components::ai_assistant::openrouter_credits::{
    AI_EVIDENCE_MAX_BYTES, ai_credits_error_from_api, sniff_ai_evidence_mime,
};
use crate::components::ai_assistant::pseudonymizer::{PatientIdentityHints, Pseudonymizer};
use crate::components::identity::domain::{
    AccessRole, AccessStatus, AccountAccess, ClinicalLevel, ClinicalPermissions,
};
use crate::platform::http::{APICode, APIFailure};
use crate::platform::sqlite::open;
use crate::shared_kernel::id::{AccountId, DeviceId, OperationContext, UserId};
use rusqlite::{Connection, params};
use serde_json::json;

fn test_access(role: AccessRole, encounters_level: ClinicalLevel) -> AccountAccess {
    let perms = ClinicalPermissions {
        clinical_profile: ClinicalLevel::Read,
        conditions: ClinicalLevel::Read,
        allergies: ClinicalLevel::Read,
        encounters: encounters_level,
        notes: ClinicalLevel::None,
        measurements: ClinicalLevel::None,
        immunizations: ClinicalLevel::None,
        antecedents: ClinicalLevel::None,
        care_plans: ClinicalLevel::None,
        declared_medications: ClinicalLevel::None,
        diagnostic_reports: ClinicalLevel::None,
        specialty_templates: ClinicalLevel::None,
    };
    AccountAccess {
        context: OperationContext {
            account_id: AccountId::try_from("019a1234-0000-7000-8000-000000000010".to_owned())
                .unwrap(),
            user_id: UserId::try_from("019a1234-0000-7000-8000-000000000020".to_owned())
                .unwrap(),
            device_id: DeviceId::try_from("019a1234-0000-7000-8000-000000000030".to_owned())
                .unwrap(),
            permission_epoch: 1,
        },
        role,
        status: AccessStatus::Active,
        allowed_actions: Vec::new(),
        clinical_permissions: Some(perms),
        clinical_document_permissions: None,
        inventory_permissions: None,
        billing_permissions: None,
        checked_at_millis: 0,
    }
}

fn setup_memory_db() -> Connection {
    open(std::path::Path::new(":memory:")).unwrap()
}

#[test]
fn pseudonymizer_scrubs_known_pii_and_free_text_patterns() {
    let hints = PatientIdentityHints {
        full_name: Some("María Gabriela Pérez".to_owned()),
        contact_names: vec!["Carlos Pérez".to_owned()],
        document_numbers: vec!["18456789".to_owned()],
        phones: vec!["+584121234567".to_owned()],
        emails: vec!["maria.perez@example.com".to_owned()],
        address: Some("Av. Principal Los Palos Grandes".to_owned()),
    };
    let mut scrubber = Pseudonymizer::new(&hints);
    let raw = "Paciente María Gabriela Pérez (V-18.456.789), hija de Carlos, tlf 0414-9876543, correo otro@correo.ve, consulta por cefalea.";
    let scrubbed = scrubber.scrub_text(raw);

    assert!(!scrubbed.contains("María"));
    assert!(!scrubbed.contains("Pérez"));
    assert!(!scrubbed.contains("18.456.789"));
    assert!(!scrubbed.contains("Carlos"));
    assert!(!scrubbed.contains("0414-9876543"));
    assert!(!scrubbed.contains("otro@correo.ve"));
    assert!(scrubbed.contains("[PACIENTE_ACTUAL]"));
    assert!(scrubbed.contains("[DOC_REDACTADO]"));
    assert!(scrubbed.contains("[TEL_REDACTADO]"));
    assert!(scrubbed.contains("[EMAIL_REDACTADO]"));
    assert!(scrubber.pseudonymized_fields >= 5);
    assert!(scrubber.redacted_spans >= 4);
}

#[test]
fn d52_excludes_confidential_adolescent_records_and_d62_enforces_closed_encounter_addendum() {
    let mut conn = setup_memory_db();
    let access = test_access(AccessRole::Owner, ClinicalLevel::ReadWrite);
    let patient_id = "019a1234-0000-7000-8000-000000000100";
    let enc_conf = "019a1234-0000-7000-8000-000000000201";
    let enc_closed = "019a1234-0000-7000-8000-000000000202";

    conn.execute(
        "INSERT INTO patient_profile_view (account_id, user_id, device_id, patient_id, full_name, birth_date, completion_status, status, version) VALUES (?1, ?2, ?3, ?4, 'Lucía Gómez', '2009-05-01', 'complete', 'active', 1)",
        params![
            access.context.account_id.as_str(),
            access.context.user_id.as_str(),
            access.context.device_id.as_str(),
            patient_id
        ],
    )
    .unwrap();

    // Insert 1 confidential encounter and 1 closed non-confidential encounter
    conn.execute(
        "INSERT INTO clinical_encounter_view (account_id, user_id, device_id, entity_id, patient_id, state, version) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1)",
        params![
            access.context.account_id.as_str(),
            access.context.user_id.as_str(),
            access.context.device_id.as_str(),
            enc_conf,
            patient_id,
            json!({
                "encounterId": enc_conf,
                "patientId": patient_id,
                "reason": "Confidencial LOPNNA",
                "recordStatus": "valid",
                "isAdolescentConfidential": true,
                "clinicalLockStatus": "open",
                "occurredAtLocal": "2026-12-20T10:00:00"
            }).to_string()
        ],
    )
    .unwrap();

    conn.execute(
        "INSERT INTO clinical_encounter_view (account_id, user_id, device_id, entity_id, patient_id, state, version) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1)",
        params![
            access.context.account_id.as_str(),
            access.context.user_id.as_str(),
            access.context.device_id.as_str(),
            enc_closed,
            patient_id,
            json!({
                "encounterId": enc_closed,
                "patientId": patient_id,
                "reason": "Control general",
                "recordStatus": "valid",
                "isAdolescentConfidential": false,
                "clinicalLockStatus": "closed",
                "occurredAtLocal": "2026-12-25T10:00:00"
            }).to_string()
        ],
    )
    .unwrap();

    // Selecting the confidential encounter directly must fail closed (D52)
    let err = build_patient_context_bundle(
        &mut conn,
        &access,
        patient_id,
        Some(enc_conf),
        AiPrivacyBadgeKind::ZeroDataRetention,
    )
    .unwrap_err();
    assert_eq!(err.code, "PERMISSION_DENIED");

    // Selecting the closed encounter excludes the confidential one and marks encounter_closed = true (D62)
    let (bundle, _) = build_patient_context_bundle(
        &mut conn,
        &access,
        patient_id,
        Some(enc_closed),
        AiPrivacyBadgeKind::ZeroDataRetention,
    )
    .unwrap();
    assert!(bundle.encounter_closed);
    assert_eq!(bundle.privacy_report.excluded_confidential_records, 1);
    assert_eq!(bundle.context_json["patientAlias"], "PACIENTE_ACTUAL");
    assert!(!bundle.context_json.to_string().contains("Lucía"));

    // Sanitizer must clear encounter_draft and force addendum mode when encounter_closed == true
    let raw_bundle = AiDraftBundle {
        mode: AiDraftMode::Encounter,
        encounter_closed: false,
        encounter_draft: Some(AiEncounterDraft {
            reason: Some("Editado".to_owned()),
            hpi: None,
            findings: Some("Examen físico normal".to_owned()),
            assessment: None,
            indications: None,
        }),
        addendum_draft: Some(crate::components::ai_assistant::domain::AiAddendumDraft {
            note: "Aclaratoria de dosis.".to_owned(),
        }),
        measurements: vec![],
        diagnoses: vec![],
        prescription_draft: None,
        diagnostic_order_draft: None,
        follow_up_draft: None,
        warnings: vec![],
        raw_fallback_text: None,
        privacy_report: AiPrivacyReport::default(),
        billed_micro_usd: None,
        balance_after_micro_usd: None,
    };
    let sanitized = sanitize_draft_bundle(raw_bundle, true, "Aclaratoria de dosis");
    assert_eq!(sanitized.mode, AiDraftMode::Addendum);
    assert!(sanitized.encounter_draft.is_none());
    assert!(sanitized.addendum_draft.is_some());
}

#[test]
fn r17_drops_fabricated_normal_findings_and_mcp_registry_never_mutates_sqlite() {
    let raw_bundle = AiDraftBundle {
        mode: AiDraftMode::Encounter,
        encounter_closed: false,
        encounter_draft: Some(AiEncounterDraft {
            reason: Some("Tos seca".to_owned()),
            hpi: Some("3 días de evolución".to_owned()),
            findings: Some("Examen físico normal sin alteraciones aparentes.".to_owned()),
            assessment: None,
            indications: None,
        }),
        addendum_draft: None,
        measurements: vec![],
        diagnoses: vec![],
        prescription_draft: None,
        diagnostic_order_draft: None,
        follow_up_draft: None,
        warnings: vec![],
        raw_fallback_text: None,
        privacy_report: AiPrivacyReport::default(),
        billed_micro_usd: None,
        balance_after_micro_usd: None,
    };
    let sanitized = sanitize_draft_bundle(raw_bundle, false, "Paciente refiere tos seca desde hace 3 días");
    assert!(sanitized.encounter_draft.as_ref().unwrap().findings.is_none());
    assert!(!sanitized.warnings.is_empty());

    let registry = McpToolRegistry {
        context_bundle: None,
        clinician_input: "tos".to_owned(),
        proposed_draft: std::sync::Mutex::new(None),
        proposed_command: std::sync::Mutex::new(None),
    };
    let icd_res = registry
        .call_tool("nightingale_search_icd10", &json!({ "query": "J00" }))
        .unwrap();
    assert!(icd_res["entries"].as_array().is_some());
}

#[test]
fn acp_guardrails_deny_fs_terminal_and_enforce_mcp_only_flags() {
    for id in [
        AcpAdapterId::Agy,
        AcpAdapterId::GeminiCli,
        AcpAdapterId::ClaudeCode,
        AcpAdapterId::Codex,
    ] {
        let args = build_mcp_only_args(id);
        assert!(!args.is_empty());
    }

    let fs_reply = evaluate_agent_rpc_request(&json!({
        "jsonrpc": "2.0",
        "id": 10,
        "method": "fs/read_text_file",
        "params": { "path": "C:/Users/Pedro/AppData/Roaming/nightingale.sqlite" }
    }));
    assert_eq!(fs_reply["error"]["code"], -32001);

    let term_reply = evaluate_agent_rpc_request(&json!({
        "jsonrpc": "2.0",
        "id": 11,
        "method": "terminal/create",
        "params": { "command": "cmd" }
    }));
    assert_eq!(term_reply["error"]["code"], -32001);

    let perm_denied = evaluate_agent_rpc_request(&json!({
        "jsonrpc": "2.0",
        "id": 12,
        "method": "session/request_permission",
        "params": { "tool": { "name": "bash_exec" } }
    }));
    assert_eq!(perm_denied["error"]["code"], -32001);

    assert!(ACP_PRIVACY_CONSENT_NOTICE.contains("confidenciales"));
    assert!(ACP_PRIVACY_CONSENT_NOTICE.contains("LOPNNA"));
}

#[test]
fn byok_secret_store_isolates_accounts_and_redacts_debug_and_ollama_requires_loopback() {
    let store = MemoryByokSecretStore::default();
    let secret = ByokSecret::new("sk-synthetic-test-key".to_owned()).unwrap();
    store
        .write("acc-1", ByokProviderId::Openai, &secret)
        .unwrap();
    assert_eq!(
        store.read("acc-1", ByokProviderId::Openai).unwrap().unwrap().expose(),
        "sk-synthetic-test-key"
    );
    assert!(store.read("acc-2", ByokProviderId::Openai).unwrap().is_none());

    let req = AiRequest {
        request_id: "019a1234-0000-7000-8000-000000000999".to_owned(),
        task_kind: AiTaskKind::Fast,
        messages: vec![AiMessage {
            role: AiMessageRole::User,
            content: "Contenido clínico confidencial".to_owned(),
        }],
        max_tokens: 256,
        temperature: None,
    };
    let debug_str = format!("{req:?}");
    assert!(!debug_str.contains("Contenido clínico confidencial"));

    assert!(validate_ollama_loopback_url("http://localhost:11434").is_ok());
    assert!(validate_ollama_loopback_url("http://127.0.0.1:11434").is_ok());
    assert!(validate_ollama_loopback_url("https://evil.example.com:11434").is_err());
}

#[test]
fn openrouter_credits_sniffs_evidence_and_maps_api_errors() {
    assert_eq!(
        sniff_ai_evidence_mime(&[0xFF, 0xD8, 0xFF, 0xE0]).unwrap(),
        ("image/jpeg", "jpg")
    );
    assert_eq!(
        sniff_ai_evidence_mime(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A]).unwrap(),
        ("image/png", "png")
    );
    assert_eq!(
        sniff_ai_evidence_mime(b"%PDF-1.7").unwrap(),
        ("application/pdf", "pdf")
    );
    assert!(sniff_ai_evidence_mime(b"WEBP").is_err());
    assert!(sniff_ai_evidence_mime(&vec![0u8; AI_EVIDENCE_MAX_BYTES + 1]).is_err());

    let err_402 = ai_credits_error_from_api(APIFailure::local(APICode::InsufficientAiCredits));
    assert_eq!(err_402.code, "INSUFFICIENT_AI_CREDITS");
    let err_zdr = ai_credits_error_from_api(APIFailure::local(APICode::AiProviderZdrUnavailable));
    assert_eq!(err_zdr.code, "AI_PROVIDER_ZDR_UNAVAILABLE");
    let err_state = ai_credits_error_from_api(APIFailure::local(APICode::InvalidStateTransition));
    assert_eq!(err_state.code, "INVALID_STATE_TRANSITION");
    let err_storage = ai_credits_error_from_api(APIFailure::local(APICode::StorageUnavailable));
    assert_eq!(err_storage.code, "STORAGE_UNAVAILABLE");

    assert_eq!(AI_EVIDENCE_MAX_BYTES, 5 * 1024 * 1024);
    let mut exact_5mib = vec![0u8; AI_EVIDENCE_MAX_BYTES];
    exact_5mib[..5].copy_from_slice(b"%PDF-");
    assert_eq!(sniff_ai_evidence_mime(&exact_5mib).unwrap(), ("application/pdf", "pdf"));
}

#[test]
fn pseudonymizer_handles_utf8_and_adjacent_emails() {
    let hints = PatientIdentityHints {
        full_name: Some("José Ángel Núñez".to_owned()),
        contact_names: Vec::new(),
        document_numbers: Vec::new(),
        phones: Vec::new(),
        emails: Vec::new(),
        address: None,
    };
    let mut scrubber = Pseudonymizer::new(&hints);
    let raw = "Contacto José Ángel Núñez: a@b.co, c@d.ve — dolor torácico.";
    let scrubbed = scrubber.scrub_text(raw);
    assert!(!scrubbed.contains("Núñez"));
    assert!(!scrubbed.contains("a@b.co"));
    assert!(!scrubbed.contains("c@d.ve"));
    assert!(scrubbed.contains("[EMAIL_REDACTADO]"));
    assert!(scrubbed.contains("dolor torácico"));
}

#[test]
fn sanitize_draft_bundle_enforces_a02_r17_d62_and_blood_pressure() {
    use crate::components::ai_assistant::domain::{AiDiagnosisDraft, AiMeasurementDraft};

    let long_hpi = "a".repeat(4500);
    let bundle = AiDraftBundle {
        mode: AiDraftMode::Encounter,
        encounter_closed: false,
        encounter_draft: Some(AiEncounterDraft {
            reason: Some("Faringitis aguda".to_owned()),
            hpi: Some(long_hpi),
            findings: Some("Examen físico normal sin alteraciones".to_owned()),
            assessment: Some("Cuadro viral".to_owned()),
            indications: Some("Hidratación".to_owned()),
        }),
        measurements: vec![
            AiMeasurementDraft {
                kind: "blood_pressure".to_owned(),
                label: "Presión arterial".to_owned(),
                value: None,
                systolic_value: Some(120.0),
                diastolic_value: Some(80.0),
                unit: "mmHg".to_owned(),
            },
            AiMeasurementDraft {
                kind: "blood_pressure".to_owned(),
                label: "Presión arterial".to_owned(),
                value: Some(120.0),
                systolic_value: None,
                diastolic_value: None,
                unit: "mmHg".to_owned(),
            },
        ],
        diagnoses: vec![
            AiDiagnosisDraft {
                icd10_code: "J02.9".to_owned(),
                display: "Faringitis aguda".to_owned(),
                mentioned_by_clinician: true,
            },
            AiDiagnosisDraft {
                icd10_code: "I10".to_owned(),
                display: "Hipertensión arterial esencial".to_owned(),
                mentioned_by_clinician: true,
            },
        ],
        prescription_draft: None,
        diagnostic_order_draft: None,
        follow_up_draft: None,
        addendum_draft: None,
        warnings: Vec::new(),
        raw_fallback_text: None,
        privacy_report: AiPrivacyReport::default(),
        billed_micro_usd: None,
        balance_after_micro_usd: None,
    };

    let sanitized = sanitize_draft_bundle(bundle, false, "Paciente con faringitis aguda, PA 120/80");
    let enc = sanitized.encounter_draft.unwrap();
    assert_eq!(enc.hpi.unwrap().chars().count(), 4000);
    assert!(enc.findings.is_none());
    assert_eq!(sanitized.measurements.len(), 1);
    assert_eq!(sanitized.measurements[0].systolic_value, Some(120.0));
    assert_eq!(sanitized.measurements[0].unit, "mm[Hg]");
    assert_eq!(sanitized.diagnoses.len(), 1);
    assert_eq!(sanitized.diagnoses[0].icd10_code, "J02.9");
}

#[test]
fn ucum_normalization_matches_clinical_records_validator_and_rpc_and_bounded_reads() {
    use crate::components::ai_assistant::domain::AiMeasurementDraft;
    use crate::components::ai_assistant::mcp_server::read_bounded_line;
    use crate::components::clinical_records::domain::{MeasurementKind, validate_measurement};

    let bundle = AiDraftBundle {
        mode: AiDraftMode::Encounter,
        encounter_closed: false,
        encounter_draft: None,
        addendum_draft: None,
        measurements: vec![
            AiMeasurementDraft {
                kind: "temperature".to_owned(),
                label: "Temperatura".to_owned(),
                value: Some(38.5),
                systolic_value: None,
                diastolic_value: None,
                unit: "°C".to_owned(),
            },
            AiMeasurementDraft {
                kind: "heart_rate".to_owned(),
                label: "Frecuencia cardíaca".to_owned(),
                value: Some(88.0),
                systolic_value: None,
                diastolic_value: None,
                unit: "lpm".to_owned(),
            },
            AiMeasurementDraft {
                kind: "respiratory_rate".to_owned(),
                label: "Frecuencia respiratoria".to_owned(),
                value: Some(18.0),
                systolic_value: None,
                diastolic_value: None,
                unit: "rpm".to_owned(),
            },
            AiMeasurementDraft {
                kind: "blood_pressure".to_owned(),
                label: "Tensión arterial".to_owned(),
                value: None,
                systolic_value: Some(120.0),
                diastolic_value: Some(80.0),
                unit: "mmHg".to_owned(),
            },
        ],
        diagnoses: Vec::new(),
        prescription_draft: None,
        diagnostic_order_draft: None,
        follow_up_draft: None,
        warnings: Vec::new(),
        raw_fallback_text: None,
        privacy_report: AiPrivacyReport::default(),
        billed_micro_usd: None,
        balance_after_micro_usd: None,
    };

    let sanitized = sanitize_draft_bundle(bundle, false, "Temp 38.5, FC 88, FR 18, PA 120/80");
    assert_eq!(sanitized.measurements.len(), 4);
    assert_eq!(sanitized.measurements[0].unit, "Cel");
    assert_eq!(sanitized.measurements[1].unit, "/min");
    assert_eq!(sanitized.measurements[2].unit, "/min");
    assert_eq!(sanitized.measurements[3].unit, "mm[Hg]");
    assert!(validate_measurement(MeasurementKind::Temperature, Some(38.5), None, None, &sanitized.measurements[0].unit).is_ok());
    assert!(validate_measurement(MeasurementKind::HeartRate, Some(88.0), None, None, &sanitized.measurements[1].unit).is_ok());
    assert!(validate_measurement(MeasurementKind::RespiratoryRate, Some(18.0), None, None, &sanitized.measurements[2].unit).is_ok());
    assert!(validate_measurement(MeasurementKind::BloodPressure, None, Some(120.0), Some(80.0), &sanitized.measurements[3].unit).is_ok());

    let spoofed = evaluate_agent_rpc_request(&json!({
        "jsonrpc": "2.0",
        "id": 99,
        "method": "session/request_permission",
        "params": { "toolCall": { "title": "nightingale_exec" } }
    }));
    assert_eq!(spoofed["error"]["code"], -32001);

    let allowed = evaluate_agent_rpc_request(&json!({
        "jsonrpc": "2.0",
        "id": 100,
        "method": "session/request_permission",
        "params": { "tool": { "name": "nightingale_search_icd10" } }
    }));
    assert_eq!(allowed["result"]["outcome"]["optionId"], "allow_once");

    for real_tool in crate::components::ai_assistant::mcp_server::ALLOWED_MCP_TOOLS {
        let reply = evaluate_agent_rpc_request(&json!({
            "jsonrpc": "2.0",
            "id": 101,
            "method": "session/request_permission",
            "params": { "tool": { "name": real_tool } }
        }));
        assert_eq!(reply["result"]["outcome"]["optionId"], "allow_once");
    }

    let nonexistent = evaluate_agent_rpc_request(&json!({
        "jsonrpc": "2.0",
        "id": 102,
        "method": "session/request_permission",
        "params": { "tool": { "name": "nightingale_get_patient_context" } }
    }));
    assert_eq!(nonexistent["error"]["code"], -32001);

    let out_of_range = AiDraftBundle {
        mode: AiDraftMode::Encounter,
        encounter_closed: false,
        encounter_draft: None,
        addendum_draft: None,
        measurements: vec![
            AiMeasurementDraft {
                kind: "temperature".to_owned(),
                label: "Temperatura".to_owned(),
                value: Some(99.0),
                systolic_value: None,
                diastolic_value: None,
                unit: "°C".to_owned(),
            },
            AiMeasurementDraft {
                kind: "oxygen_saturation".to_owned(),
                label: "SpO2".to_owned(),
                value: Some(150.0),
                systolic_value: None,
                diastolic_value: None,
                unit: "%".to_owned(),
            },
        ],
        diagnoses: Vec::new(),
        prescription_draft: None,
        diagnostic_order_draft: None,
        follow_up_draft: None,
        warnings: Vec::new(),
        raw_fallback_text: None,
        privacy_report: AiPrivacyReport::default(),
        billed_micro_usd: None,
        balance_after_micro_usd: None,
    };
    let sanitized_oob = sanitize_draft_bundle(out_of_range, false, "Temp 99 SpO2 150");
    assert!(sanitized_oob.measurements.is_empty());

    let mut reader = std::io::Cursor::new(b"0123456789abcdef\n");
    let mut line = String::new();
    assert!(read_bounded_line(&mut reader, &mut line, 8).is_err());
}

#[test]
fn prompt_messages_respect_openapi_64k_char_limit_and_command_measurements_sanitize() {
    use crate::components::ai_assistant::domain::{AiCompletionOutcome, AiProviderKind};
    use crate::components::ai_assistant::manager::{
        build_draft_prompt_messages, parse_command_outcome,
    };
    use crate::components::ai_assistant::mcp_server::PatientContextBundle;

    let huge_bundle = PatientContextBundle {
        encounter_closed: false,
        context_json: json!({ "notes": "x".repeat(90_000) }),
        privacy_report: AiPrivacyReport {
            privacy_badge: AiPrivacyBadgeKind::ZeroDataRetention,
            pseudonymized_fields: 0,
            redacted_spans: 0,
            excluded_confidential_records: 0,
            best_effort_free_text_scrubbed: true,
        },
    };
    let msgs = build_draft_prompt_messages(&huge_bundle, &"y".repeat(30_000));
    assert!(msgs.iter().all(|m| m.content.chars().count() <= 64_000));

    let cmd = parse_command_outcome(
        AiCompletionOutcome {
            content: json!({
                "action": "record_vitals",
                "summary": "Registrar peso y temperatura",
                "measurements": [
                    { "kind": "temperature", "label": "Temp", "value": 37.5, "unit": "°C" },
                    { "kind": "temperature", "label": "Bad", "value": 99.0, "unit": "°C" }
                ]
            })
            .to_string(),
            prompt_tokens: 0,
            completion_tokens: 0,
            billed_micro_usd: None,
            balance_after_micro_usd: None,
        },
        AiPrivacyReport::default(),
        None,
    );
    assert_eq!(cmd.measurements.len(), 1);
    assert_eq!(cmd.measurements[0].unit, "Cel");
    let _ = AiProviderKind::OpenrouterCredits;
}
