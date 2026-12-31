//! Internal pseudonymized MCP server (`T27`) enforcing all 12 `ClinicalPermissions`,
//! `D52` adolescent confidentiality exclusion, `D62` closed-encounter lock status,
//! bounded bridge reads, and zero direct SQLite access.

use super::domain::{
    AiCommandIntent, AiDraftBundle, AiError, AiPrivacyBadgeKind, AiPrivacyReport,
    sanitize_draft_bundle, sanitize_measurements,
};
use super::pseudonymizer::{PatientIdentityHints, Pseudonymizer};
use crate::components::clinical_records::{
    application::{ClinicalRecords, Section},
    icd10::search_icd10,
};
use crate::components::identity::domain::{AccessStatus, AccountAccess, ClinicalLevel};
use crate::components::patients::{
    adapters::outbound::SqlitePatientRepository,
    application::PatientUseCases,
    domain::{ContactPersonId, PatientId},
};
use crate::shared_kernel::{SystemClock, UuidV7Generator};
use chrono::{Datelike, NaiveDate};
use rusqlite::Connection;
use serde_json::{Value, json};
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::sync::{
    Arc, Mutex,
    atomic::{AtomicBool, Ordering},
};
use std::thread::JoinHandle;
use std::time::Duration;

const MAX_BRIDGE_LINE_BYTES: u64 = 1_048_576;

#[derive(Debug, Clone)]
pub struct PatientContextBundle {
    pub context_json: Value,
    pub encounter_closed: bool,
    pub privacy_report: AiPrivacyReport,
}

pub fn calculate_age_years_on(birth_date: &str, today: NaiveDate) -> Option<i32> {
    let dob = NaiveDate::parse_from_str(birth_date.trim(), "%Y-%m-%d").ok()?;
    if dob > today {
        return None;
    }
    let mut age = today.year() - dob.year();
    if (today.month(), today.day()) < (dob.month(), dob.day()) {
        age -= 1;
    }
    if (0..=130).contains(&age) {
        Some(age)
    } else {
        None
    }
}

fn calculate_age_years(birth_date: &str) -> Option<i32> {
    calculate_age_years_on(birth_date, chrono::Utc::now().date_naive())
}

pub fn load_patient_identity_hints(
    conn: &mut Connection,
    access: &AccountAccess,
    patient_id: &str,
) -> (PatientIdentityHints, Option<i32>) {
    let mut hints = PatientIdentityHints::default();
    let mut age_years = None;

    let Ok(pid) = PatientId::try_from(patient_id.to_owned()) else {
        return (hints, age_years);
    };
    let mut repo = SqlitePatientRepository { connection: conn };
    let mut cases = PatientUseCases {
        repository: &mut repo,
        access,
        ids: &UuidV7Generator,
        clock: &SystemClock,
    };

    if let Ok(row) = cases.get_patient(&pid)
        && let Some(profile) = row
            .provisional
            .as_ref()
            .map(|p| &p.state)
            .or(row.accepted.as_ref().map(|a| &a.state))
    {
        if let Some(full_name) = profile.full_name.as_deref()
            && !full_name.trim().is_empty()
        {
            hints.full_name = Some(full_name.to_owned());
        }
        if let Some(bd) = profile.birth_date.as_deref() {
            age_years = calculate_age_years(bd);
        }
        if let Some(phone) = profile.phone.as_deref() {
            let full_phone = match profile.phone_code.as_deref() {
                Some(code) if !code.trim().is_empty() => format!("{}{}", code.trim(), phone.trim()),
                _ => phone.trim().to_owned(),
            };
            hints.phones.push(full_phone);
            hints.phones.push(phone.trim().to_owned());
        }
        if let Some(addr) = profile.home_address.as_deref()
            && !addr.trim().is_empty()
        {
            hints.address = Some(addr.trim().to_owned());
        }
    }

    if let Ok(ids) = cases.list_patient_identifiers(&pid) {
        for row in ids {
            if let Some(id_state) = row
                .provisional
                .as_ref()
                .map(|p| &p.state)
                .or(row.accepted.as_ref().map(|a| &a.state))
                && !id_state.document_number.trim().is_empty()
            {
                hints.document_numbers.push(id_state.document_number.clone());
            }
        }
    }

    if let Ok(contacts) = cases.list_patient_contacts(&pid, None) {
        for row in contacts {
            if let Some(rel) = row
                .provisional
                .as_ref()
                .map(|p| &p.state)
                .or(row.accepted.as_ref().map(|a| &a.state))
            {
                if !rel.contact_full_name.trim().is_empty() {
                    hints.contact_names.push(rel.contact_full_name.clone());
                }
                if let Some(phone) = rel
                    .contact_phone
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                {
                    if let Some(code) = rel
                        .contact_phone_code
                        .as_deref()
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                    {
                        hints.phones.push(format!("{code}{phone}"));
                    }
                    hints.phones.push(phone.to_owned());
                }
                if let Ok(cid) = ContactPersonId::try_from(rel.relationship.contact_person_id.clone())
                    && let Ok(contact_row) = cases.get_contact(&cid)
                    && let Some(contact_state) = contact_row
                        .provisional
                        .as_ref()
                        .map(|p| &p.state)
                        .or(contact_row.accepted.as_ref().map(|a| &a.state))
                {
                    if !contact_state.full_name.trim().is_empty() {
                        hints.contact_names.push(contact_state.full_name.clone());
                    }
                    if let Some(doc) = contact_state
                        .document_number
                        .as_deref()
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                    {
                        hints.document_numbers.push(doc.to_owned());
                    }
                    if let Some(phone) = contact_state
                        .phone
                        .as_deref()
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                    {
                        if let Some(code) = contact_state
                            .phone_code
                            .as_deref()
                            .map(str::trim)
                            .filter(|s| !s.is_empty())
                        {
                            hints.phones.push(format!("{code}{phone}"));
                        }
                        hints.phones.push(phone.to_owned());
                    }
                }
            }
        }
    }

    (hints, age_years)
}

fn collect_visible_section(
    records: &ClinicalRecords<'_>,
    section: Section,
    patient_id: &str,
    limit: usize,
    excluded_confidential_records: &mut usize,
    mut map_row: impl FnMut(&Value) -> Value,
) -> Vec<Value> {
    let mut out = Vec::new();
    if records.authorize(section, ClinicalLevel::Read).is_err() {
        return out;
    }
    let Ok(views) = records.list(section, patient_id) else {
        return out;
    };
    for view in views {
        if out.len() >= limit {
            break;
        }
        let Some(state) = view.visible() else {
            continue;
        };
        if state["recordStatus"].as_str() == Some("entered-in-error") {
            continue;
        }
        // D52: strictly exclude confidential adolescent records for ALL roles before LLM export
        if state["isAdolescentConfidential"].as_bool().unwrap_or(false) {
            *excluded_confidential_records += 1;
            continue;
        }
        out.push(map_row(state));
    }
    out
}

pub fn build_patient_context_bundle(
    conn: &mut Connection,
    access: &AccountAccess,
    patient_id: &str,
    encounter_id: Option<&str>,
    privacy_badge: AiPrivacyBadgeKind,
) -> Result<(PatientContextBundle, Pseudonymizer), AiError> {
    if access.status != AccessStatus::Active {
        return Err(AiError::permission_denied(
            "La cuenta activa no tiene acceso habilitado en este equipo.",
        ));
    }

    let (hints, age_years) = load_patient_identity_hints(conn, access, patient_id);
    let mut scrubber = Pseudonymizer::new(&hints);
    let mut excluded_confidential_records = 0usize;

    let records = ClinicalRecords {
        connection: conn,
        access,
    };

    // 1. Profile
    let mut sex_at_birth: Option<String> = None;
    if records.authorize(Section::Profile, ClinicalLevel::Read).is_ok()
        && let Ok(view) = records.read(Section::Profile, patient_id)
        && let Some(state) = view.visible()
    {
        sex_at_birth = state["sexAtBirth"].as_str().map(str::to_owned);
    }

    // 2. Allergies
    let allergies = collect_visible_section(
        &records,
        Section::Allergies,
        patient_id,
        20,
        &mut excluded_confidential_records,
        |s| {
            json!({
                "substance": scrubber.scrub_text(s["substance"].as_str().unwrap_or("")),
                "reactionDescription": scrubber.scrub_text(s["reactionDescription"].as_str().unwrap_or("")),
                "reactionSeverity": s["reactionSeverity"],
                "clinicalStatus": s["clinicalStatus"],
            })
        },
    );

    // 3. Conditions
    let conditions = collect_visible_section(
        &records,
        Section::Conditions,
        patient_id,
        20,
        &mut excluded_confidential_records,
        |s| {
            json!({
                "name": scrubber.scrub_text(s["name"].as_str().unwrap_or("")),
                "icd10Code": s["icd10Code"],
                "clinicalStatus": s["clinicalStatus"],
            })
        },
    );

    // 4. DeclaredMedications
    let declared_medications = collect_visible_section(
        &records,
        Section::DeclaredMedications,
        patient_id,
        20,
        &mut excluded_confidential_records,
        |s| {
            json!({
                "medicationName": scrubber.scrub_text(s["medicationName"].as_str().unwrap_or("")),
                "doseDescription": scrubber.scrub_text(s["doseDescription"].as_str().unwrap_or("")),
                "frequencyDescription": scrubber.scrub_text(s["frequencyDescription"].as_str().unwrap_or("")),
                "reviewStatus": s["reviewStatus"],
            })
        },
    );

    // 5. Measurements
    let recent_measurements = collect_visible_section(
        &records,
        Section::Measurements,
        patient_id,
        15,
        &mut excluded_confidential_records,
        |s| {
            json!({
                "kind": s["kind"],
                "value": s["value"],
                "systolicValue": s["systolicValue"],
                "diastolicValue": s["diastolicValue"],
                "unit": s["unit"],
                "measuredAt": s["measuredAt"],
                "capturedAtLocal": s["capturedAtLocal"],
            })
        },
    );

    // 6. Encounters
    let recent_encounters = collect_visible_section(
        &records,
        Section::Encounters,
        patient_id,
        5,
        &mut excluded_confidential_records,
        |s| {
            json!({
                "occurredAt": s["occurredAt"],
                "capturedAtLocal": s["capturedAtLocal"],
                "reason": scrubber.scrub_text(s["reason"].as_str().unwrap_or("")),
                "historyPresentIllness": scrubber.scrub_text(s["historyPresentIllness"].as_str().unwrap_or("")),
                "assessment": scrubber.scrub_text(s["assessment"].as_str().unwrap_or("")),
                "clinicalLockStatus": s["clinicalLockStatus"],
            })
        },
    );

    // 7. Notes
    let recent_notes = collect_visible_section(
        &records,
        Section::Notes,
        patient_id,
        5,
        &mut excluded_confidential_records,
        |s| {
            json!({
                "capturedAtLocal": s["capturedAtLocal"],
                "body": scrubber.scrub_text(s["body"].as_str().unwrap_or("")),
            })
        },
    );

    // 8. Antecedents
    let antecedents = collect_visible_section(
        &records,
        Section::Antecedents,
        patient_id,
        15,
        &mut excluded_confidential_records,
        |s| {
            json!({
                "category": s["category"],
                "content": scrubber.scrub_text(s["content"].as_str().unwrap_or("")),
                "occurrenceDate": s["occurrenceDate"],
            })
        },
    );

    // 9. Immunizations
    let immunizations = collect_visible_section(
        &records,
        Section::Immunizations,
        patient_id,
        15,
        &mut excluded_confidential_records,
        |s| {
            json!({
                "vaccineName": scrubber.scrub_text(s["vaccineName"].as_str().unwrap_or("")),
                "occurrenceDate": s["occurrenceDate"],
                "doseDescription": scrubber.scrub_text(s["doseDescription"].as_str().unwrap_or("")),
            })
        },
    );

    // 10. CarePlans
    let care_plans = collect_visible_section(
        &records,
        Section::CarePlans,
        patient_id,
        5,
        &mut excluded_confidential_records,
        |s| {
            json!({
                "title": scrubber.scrub_text(s["title"].as_str().unwrap_or("")),
                "planStatus": s["planStatus"],
                "purpose": scrubber.scrub_text(s["purpose"].as_str().unwrap_or("")),
            })
        },
    );

    // 11. DiagnosticReports
    let diagnostic_reports = collect_visible_section(
        &records,
        Section::DiagnosticReports,
        patient_id,
        8,
        &mut excluded_confidential_records,
        |s| {
            json!({
                "sourceName": scrubber.scrub_text(s["sourceName"].as_str().unwrap_or("")),
                "reportKind": s["reportKind"],
                "reportStatus": s["reportStatus"],
                "sampleDate": s["sampleDate"],
                "issuedDate": s["issuedDate"],
                "clinicalSummary": scrubber.scrub_text(s["clinicalSummary"].as_str().unwrap_or("")),
            })
        },
    );

    // 12. SpecialtyTemplates (specialty records only; never queries `pediatric_adolescent_assessments`)
    let specialty_records = collect_visible_section(
        &records,
        Section::SpecialtyTemplates,
        patient_id,
        8,
        &mut excluded_confidential_records,
        |s| {
            let values_text = s["values"].to_string();
            json!({
                "recordedAt": s["recordedAt"],
                "valuesSummary": scrubber.scrub_text(&values_text),
            })
        },
    );

    // Active encounter validation & D62/D52 enforcement
    let mut encounter_closed = false;
    let mut active_encounter = Value::Null;
    if let Some(enc_id) = encounter_id.map(str::trim).filter(|s| !s.is_empty()) {
        let view = records.read(Section::Encounters, enc_id).map_err(|_| {
            AiError::permission_denied("La atención clínica indicada no está disponible.")
        })?;
        let state = view.visible().ok_or_else(|| {
            AiError::permission_denied("La atención clínica indicada no está disponible.")
        })?;
        if state["patientId"].as_str() != Some(patient_id) {
            return Err(AiError::validation(
                "La atención no corresponde al paciente seleccionado.",
            ));
        }
        if state["recordStatus"].as_str() == Some("entered-in-error") {
            return Err(AiError::validation(
                "Esta atención fue anulada por error y no admite asistencia de IA.",
            ));
        }
        if state["isAdolescentConfidential"].as_bool().unwrap_or(false) {
            return Err(AiError::permission_denied(
                "Las atenciones confidenciales LOPNNA (D52) están excluidas del asistente de IA.",
            ));
        }
        encounter_closed = state["clinicalLockStatus"].as_str() == Some("closed");
        active_encounter = json!({
            "encounterAlias": "CONSULTA_ACTUAL",
            "clinicalLockStatus": if encounter_closed { "closed" } else { "open" },
            "reason": scrubber.scrub_text(state["reason"].as_str().unwrap_or("")),
            "historyPresentIllness": scrubber.scrub_text(state["historyPresentIllness"].as_str().unwrap_or("")),
            "findings": scrubber.scrub_text(state["findings"].as_str().unwrap_or("")),
            "assessment": scrubber.scrub_text(state["assessment"].as_str().unwrap_or("")),
            "indications": scrubber.scrub_text(state["indications"].as_str().unwrap_or("")),
        });
    }

    let context_json = json!({
        "patientAlias": "PACIENTE_ACTUAL",
        "ageYears": age_years,
        "sexAtBirth": sex_at_birth,
        "allergies": allergies,
        "conditions": conditions,
        "declaredMedications": declared_medications,
        "recentMeasurements": recent_measurements,
        "recentEncounters": recent_encounters,
        "recentNotes": recent_notes,
        "antecedents": antecedents,
        "immunizations": immunizations,
        "carePlans": care_plans,
        "diagnosticReports": diagnostic_reports,
        "specialtyRecords": specialty_records,
        "activeEncounter": active_encounter,
    });

    let privacy_report = AiPrivacyReport {
        privacy_badge,
        pseudonymized_fields: scrubber.pseudonymized_fields,
        redacted_spans: scrubber.redacted_spans,
        excluded_confidential_records,
        best_effort_free_text_scrubbed: true,
    };

    Ok((
        PatientContextBundle {
            context_json,
            encounter_closed,
            privacy_report,
        },
        scrubber,
    ))
}

/// Exact internal MCP tool allowlist shared with `acp_client::evaluate_agent_rpc_request`.
pub const ALLOWED_MCP_TOOLS: &[&str] = &[
    "nightingale_get_patient_clinical_summary",
    "nightingale_get_encounter_context",
    "nightingale_search_icd10",
    "nightingale_propose_clinical_draft",
    "nightingale_propose_operational_command",
];

/// In-process MCP tool registry exposed over authenticated loopback TCP -> stdio relay for ACP.
pub struct McpToolRegistry {
    pub context_bundle: Option<PatientContextBundle>,
    pub clinician_input: String,
    pub proposed_draft: Mutex<Option<AiDraftBundle>>,
    pub proposed_command: Mutex<Option<AiCommandIntent>>,
}

impl McpToolRegistry {
    pub fn list_tools_json() -> Value {
        json!({
            "tools": [
                {
                    "name": "nightingale_get_patient_clinical_summary",
                    "description": "Obtiene el resumen clínico seudonimizado del paciente actual (sin PII directa ni registros confidenciales LOPNNA D52).",
                    "inputSchema": { "type": "object", "properties": {}, "additionalProperties": false }
                },
                {
                    "name": "nightingale_get_encounter_context",
                    "description": "Obtiene el estado de la consulta actual (open/closed D62) y campos clínicos seudonimizados.",
                    "inputSchema": { "type": "object", "properties": {}, "additionalProperties": false }
                },
                {
                    "name": "nightingale_search_icd10",
                    "description": "Busca códigos CIE-10 en el catálogo offline local cuando el médico mencionó un diagnóstico.",
                    "inputSchema": {
                        "type": "object",
                        "properties": { "query": { "type": "string" } },
                        "required": ["query"],
                        "additionalProperties": false
                    }
                },
                {
                    "name": "nightingale_propose_clinical_draft",
                    "description": "Registra una propuesta de borrador revisable Human-in-the-Loop (no escribe en SQLite).",
                    "inputSchema": {
                        "type": "object",
                        "properties": { "draft": { "type": "object" } },
                        "required": ["draft"],
                        "additionalProperties": false
                    }
                },
                {
                    "name": "nightingale_propose_operational_command",
                    "description": "Propone una acción operativa revisable para confirmar en pantalla.",
                    "inputSchema": {
                        "type": "object",
                        "properties": { "intent": { "type": "object" } },
                        "required": ["intent"],
                        "additionalProperties": false
                    }
                }
            ]
        })
    }

    pub fn handle_json_rpc(&self, req: &Value) -> Option<Value> {
        let id = req.get("id").cloned();
        let method = req.get("method").and_then(Value::as_str).unwrap_or("");
        match method {
            "initialize" => id.map(|id| {
                json!({
                    "jsonrpc": "2.0",
                    "id": id,
                    "result": {
                        "protocolVersion": "2024-11-05",
                        "capabilities": { "tools": {} },
                        "serverInfo": { "name": "nightingale-internal-mcp", "version": "0.1.0" }
                    }
                })
            }),
            "notifications/initialized" => None,
            "tools/list" => id.map(|id| {
                json!({
                    "jsonrpc": "2.0",
                    "id": id,
                    "result": Self::list_tools_json()
                })
            }),
            "tools/call" => {
                let params = req.get("params").cloned().unwrap_or(Value::Null);
                let name = params.get("name").and_then(Value::as_str).unwrap_or("");
                let args = params.get("arguments").cloned().unwrap_or(Value::Null);
                let result = self.call_tool(name, &args);
                id.map(|id| match result {
                    Ok(content) => json!({
                        "jsonrpc": "2.0",
                        "id": id,
                        "result": {
                            "content": [{ "type": "text", "text": content.to_string() }]
                        }
                    }),
                    Err(msg) => json!({
                        "jsonrpc": "2.0",
                        "id": id,
                        "result": {
                            "isError": true,
                            "content": [{ "type": "text", "text": msg }]
                        }
                    }),
                })
            }
            _ => id.map(|id| {
                json!({
                    "jsonrpc": "2.0",
                    "id": id,
                    "error": { "code": -32601, "message": "Method not found" }
                })
            }),
        }
    }

    pub fn call_tool(&self, name: &str, args: &Value) -> Result<Value, String> {
        match name {
            "nightingale_get_patient_clinical_summary" => self
                .context_bundle
                .as_ref()
                .map(|b| b.context_json.clone())
                .ok_or_else(|| "No hay contexto clínico activo.".to_owned()),
            "nightingale_get_encounter_context" => self
                .context_bundle
                .as_ref()
                .map(|b| {
                    json!({
                        "encounterClosed": b.encounter_closed,
                        "activeEncounter": b.context_json.get("activeEncounter").cloned().unwrap_or(Value::Null),
                    })
                })
                .ok_or_else(|| "No hay consulta clínica activa.".to_owned()),
            "nightingale_search_icd10" => {
                let query = args
                    .get("query")
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .ok_or_else(|| "Parámetro query requerido.".to_owned())?;
                let res = search_icd10(query, 8);
                serde_json::to_value(res).map_err(|_| "Error serializando catálogo CIE-10.".to_owned())
            }
            "nightingale_propose_clinical_draft" => {
                let raw_draft = args.get("draft").cloned().unwrap_or(Value::Null);
                let parsed: AiDraftBundle = serde_json::from_value(raw_draft)
                    .map_err(|_| "Formato de borrador inválido.".to_owned())?;
                let closed = self
                    .context_bundle
                    .as_ref()
                    .map(|b| b.encounter_closed)
                    .unwrap_or(false);
                let sanitized = sanitize_draft_bundle(parsed, closed, &self.clinician_input);
                let mode = sanitized.mode;
                if let Ok(mut guard) = self.proposed_draft.lock() {
                    *guard = Some(sanitized);
                }
                Ok(json!({ "acceptedForReview": true, "mode": mode }))
            }
            "nightingale_propose_operational_command" => {
                let raw_intent = args.get("intent").cloned().unwrap_or(Value::Null);
                let mut parsed: AiCommandIntent = serde_json::from_value(raw_intent)
                    .map_err(|_| "Formato de comando operativo inválido.".to_owned())?;
                parsed.measurements = sanitize_measurements(parsed.measurements);
                let action = parsed.action;
                if let Ok(mut guard) = self.proposed_command.lock() {
                    *guard = Some(parsed);
                }
                Ok(json!({ "acceptedForReview": true, "action": action }))
            }
            _ => Err(format!("Herramienta desconocida: {name}")),
        }
    }
}

/// Loopback TCP bridge for ACP child processes so `--nightingale-mcp-stdio`
/// proxies stdio JSON-RPC to the in-process `McpToolRegistry` with zero SQLite access.
pub struct LoopbackMcpBridge {
    pub addr: SocketAddr,
    pub token: String,
    stop: Arc<AtomicBool>,
    handle: Option<JoinHandle<()>>,
}

impl LoopbackMcpBridge {
    pub fn start(registry: Arc<McpToolRegistry>) -> Result<Self, AiError> {
        let listener = TcpListener::bind("127.0.0.1:0")
            .map_err(|_| AiError::internal("No se pudo iniciar el puente MCP interno."))?;
        let addr = listener
            .local_addr()
            .map_err(|_| AiError::internal("No se pudo obtener el puerto MCP interno."))?;
        listener
            .set_nonblocking(true)
            .map_err(|_| AiError::internal("No se pudo configurar el puente MCP interno."))?;

        let token = format!("{}-{}", uuid::Uuid::now_v7(), uuid::Uuid::now_v7());
        let stop = Arc::new(AtomicBool::new(false));
        let stop_clone = Arc::clone(&stop);
        let token_clone = token.clone();

        let handle = std::thread::spawn(move || {
            while !stop_clone.load(Ordering::Relaxed) {
                match listener.accept() {
                    Ok((stream, _)) => {
                        let reg = Arc::clone(&registry);
                        let tok = token_clone.clone();
                        let stop_inner = Arc::clone(&stop_clone);
                        std::thread::spawn(move || {
                            handle_bridge_client(stream, &tok, &reg, &stop_inner);
                        });
                    }
                    Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                        std::thread::sleep(Duration::from_millis(15));
                    }
                    Err(_) => break,
                }
            }
        });

        Ok(Self {
            addr,
            token,
            stop,
            handle: Some(handle),
        })
    }
}

impl Drop for LoopbackMcpBridge {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
        let _ = TcpStream::connect_timeout(&self.addr, Duration::from_millis(50));
        if let Some(handle) = self.handle.take() {
            let _ = handle.join();
        }
    }
}

pub(crate) const MAX_ACP_LINE_BYTES: u64 = 1_048_576;

pub(crate) fn read_bounded_line<R: BufRead>(
    reader: &mut R,
    buf: &mut String,
    max_bytes: u64,
) -> std::io::Result<usize> {
    buf.clear();
    let n = reader.take(max_bytes).read_line(buf)?;
    if n as u64 >= max_bytes && !buf.ends_with('\n') {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidData,
            "line exceeds maximum allowed size",
        ));
    }
    Ok(n)
}

fn handle_bridge_client(
    stream: TcpStream,
    expected_token: &str,
    registry: &McpToolRegistry,
    stop: &AtomicBool,
) {
    let _ = stream.set_read_timeout(Some(Duration::from_millis(250)));
    let Ok(mut writer) = stream.try_clone() else {
        return;
    };
    let mut reader = BufReader::new(stream);
    let mut auth_line = String::new();
    let auth_deadline = std::time::Instant::now() + Duration::from_secs(5);
    loop {
        if stop.load(Ordering::Relaxed) || std::time::Instant::now() >= auth_deadline {
            return;
        }
        match read_bounded_line(&mut reader, &mut auth_line, 512) {
            Ok(0) => return,
            Ok(_) => break,
            Err(e)
                if matches!(
                    e.kind(),
                    std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut
                ) =>
            {
                continue;
            }
            Err(_) => return,
        }
    }
    if auth_line.trim() != expected_token {
        return;
    }

    let mut line = String::new();
    while !stop.load(Ordering::Relaxed) {
        match read_bounded_line(&mut reader, &mut line, MAX_BRIDGE_LINE_BYTES) {
            Ok(0) => break,
            Ok(_) => {
                let trimmed = line.trim();
                if trimmed.is_empty() {
                    continue;
                }
                if let Ok(req) = serde_json::from_str::<Value>(trimmed)
                    && let Some(resp) = registry.handle_json_rpc(&req)
                {
                    let _ = writeln!(writer, "{resp}");
                    let _ = writer.flush();
                }
            }
            Err(e)
                if matches!(
                    e.kind(),
                    std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut
                ) =>
            {
                continue;
            }
            Err(_) => break,
        }
    }
}

/// Entrypoint invoked when `nightingale.exe --nightingale-mcp-stdio <addr>` is spawned by an ACP CLI.
/// Reads the one-time bridge token from `NIGHTINGALE_MCP_TOKEN` (never passed on `argv`).
pub fn run_stdio_bridge_cli(addr_str: &str) -> std::io::Result<()> {
    let token = std::env::var("NIGHTINGALE_MCP_TOKEN").map_err(|_| {
        std::io::Error::new(std::io::ErrorKind::PermissionDenied, "missing bridge token")
    })?;
    let addr: SocketAddr = addr_str
        .parse()
        .map_err(|_| std::io::Error::new(std::io::ErrorKind::InvalidInput, "invalid addr"))?;
    let mut stream = TcpStream::connect_timeout(&addr, Duration::from_secs(5))?;
    writeln!(stream, "{token}")?;
    stream.flush()?;

    let mut sock_reader = BufReader::new(stream.try_clone()?);
    let stdout = std::io::stdout();
    let reader_thread = std::thread::spawn(move || {
        let mut out = stdout.lock();
        let mut line = String::new();
        while let Ok(n) = read_bounded_line(&mut sock_reader, &mut line, MAX_ACP_LINE_BYTES) {
            if n == 0 {
                break;
            }
            if out.write_all(line.as_bytes()).is_err() || out.flush().is_err() {
                break;
            }
        }
    });

    let stdin = std::io::stdin();
    let mut stdin_lock = stdin.lock();
    let mut in_line = String::new();
    while let Ok(n) = read_bounded_line(&mut stdin_lock, &mut in_line, MAX_ACP_LINE_BYTES) {
        if n == 0 {
            break;
        }
        if stream.write_all(in_line.as_bytes()).is_err() || stream.flush().is_err() {
            break;
        }
    }

    let _ = stream.shutdown(std::net::Shutdown::Both);
    let _ = reader_thread.join();
    Ok(())
}
