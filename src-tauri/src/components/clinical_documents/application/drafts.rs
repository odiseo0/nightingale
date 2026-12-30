use super::super::domain::{
    ClinicalDocumentError, ClinicalDocumentState, ClinicalDocumentView,
    CreateDiagnosticOrderDraftInput, CreateInformedConsentDraftInput,
    CreateMedicalCertificateDraftInput, CreateMedicalLeaveDraftInput,
    CreateParentGuidanceDraftInput, CreatePrescriptionDraftInput,
    CreateSpecialistReferralDraftInput, CreateVaccinationCertificateDraftInput,
    DiagnosticOrderItemInput, DiagnosticOrderItemResponse, DocumentDraftSaved, DocumentStatus,
    DocumentType, MedicalCertificateDetail, MedicalLeaveDetail, PrescriptionItemInput,
    PrescriptionItemResponse, Result, ScheduleProfile, SpecialistReferralDetail,
    UpdateDiagnosticOrderDraftInput, UpdateInformedConsentDraftInput,
    UpdateMedicalCertificateDraftInput, UpdateMedicalLeaveDraftInput,
    UpdateParentGuidanceDraftInput, UpdatePrescriptionDraftInput,
    UpdateSpecialistReferralDraftInput, UpdateVaccinationCertificateDraftInput,
    compute_rest_days, validate_medical_leave_diagnosis, validate_uuid_v7,
};
use super::super::repository::{LocalDocumentRow, SqliteClinicalDocumentRepository};
use super::queries::read_document_view;
use crate::components::identity::domain::AccountAccess;
use crate::components::sync::adapters::outbound::SqliteOperationStore;
use crate::components::sync::application::record_operation;
use crate::components::sync::domain::NewOperation;
use crate::shared_kernel::id::OperationId;
use crate::shared_kernel::{Clock, IdGenerator, NightingaleError};
use rusqlite::{Connection, TransactionBehavior};
use serde_json::Value;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DraftEditBase {
    Accepted(i64),
    LocalOperation(OperationId),
}

fn default_schedule_profile_for_account(
    connection: &Connection,
    access: &AccountAccess,
) -> ScheduleProfile {
    let country: Option<String> = connection
        .query_row(
            "SELECT location_country FROM account_view WHERE account_id=?1 AND user_id=?2 AND device_id=?3",
            rusqlite::params![
                access.context.account_id.as_str(),
                access.context.user_id.as_str(),
                access.context.device_id.as_str()
            ],
            |row| row.get(0),
        )
        .ok()
        .flatten();
    if country
        .as_deref()
        .is_some_and(|c| c.trim().eq_ignore_ascii_case("VE"))
    {
        ScheduleProfile::VePaiSvpp
    } else {
        ScheduleProfile::CdcCdsi
    }
}

fn require_specialty_module(
    connection: &Connection,
    access: &AccountAccess,
    allowed: &[&str],
    label: &str,
) -> Result<()> {
    let raw: Option<String> = connection
        .query_row(
            "SELECT enabled_specialty_modules FROM account_view WHERE account_id=?1 AND user_id=?2 AND device_id=?3",
            rusqlite::params![
                access.context.account_id.as_str(),
                access.context.user_id.as_str(),
                access.context.device_id.as_str()
            ],
            |row| row.get(0),
        )
        .ok();
    let modules: Vec<String> = raw
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default();
    if allowed.iter().any(|need| modules.iter().any(|m| m == need)) {
        Ok(())
    } else {
        Err(ClinicalDocumentError::permission_denied(format!(
            "el módulo requerido para {label} no está habilitado en esta cuenta"
        )))
    }
}

fn require_draft(access: &AccountAccess, action: &str) -> Result<()> {
    if access.can_draft_clinical_documents() && access.allows_offline(action) {
        Ok(())
    } else {
        Err(ClinicalDocumentError::permission_denied(
            "no tiene permiso para crear o editar borradores de documentos clínicos",
        ))
    }
}

fn local_error(error: NightingaleError) -> ClinicalDocumentError {
    let code = serde_json::to_value(error.code)
        .ok()
        .and_then(|value| value.as_str().map(str::to_owned))
        .unwrap_or_else(|| "INTERNAL_ERROR".to_owned());
    ClinicalDocumentError::new(code, error.message)
}

fn storage_error(error: rusqlite::Error) -> ClinicalDocumentError {
    ClinicalDocumentError::internal(error.to_string())
}

fn now_millis(clock: &impl Clock) -> Result<i64> {
    Ok(clock
        .now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(|_| ClinicalDocumentError::internal("reloj local no disponible"))?
        .as_millis() as i64)
}

fn build_rx_items(
    items: &[PrescriptionItemInput],
    ids: &impl IdGenerator,
) -> Vec<PrescriptionItemResponse> {
    items
        .iter()
        .enumerate()
        .map(|(idx, item)| PrescriptionItemResponse {
            id: ids.new_id().to_string(),
            position: (idx + 1) as i64,
            medication_name: item.medication_name.clone(),
            strength: item.strength.clone(),
            dosage_form: item.dosage_form.clone(),
            dosage_instructions: item.dosage_instructions.clone(),
            route: item.route.clone(),
            frequency: item.frequency.clone(),
            duration: item.duration.clone(),
            quantity: item.quantity.clone(),
            item_notes: item.item_notes.clone(),
            weight_kg_basis: item.weight_kg_basis.clone(),
            mg_per_kg_basis: item.mg_per_kg_basis.clone(),
            dose_basis_mode: item.dose_basis_mode,
            schedule_kind: item.schedule_kind,
            condition_text: item.condition_text.clone(),
            bottles_count: item.bottles_count,
        })
        .collect()
}

fn build_order_items(
    items: &[DiagnosticOrderItemInput],
    ids: &impl IdGenerator,
) -> Vec<DiagnosticOrderItemResponse> {
    items
        .iter()
        .enumerate()
        .map(|(idx, item)| DiagnosticOrderItemResponse {
            id: ids.new_id().to_string(),
            position: (idx + 1) as i64,
            exam_name: item.exam_name.clone(),
            item_notes: item.item_notes.clone(),
        })
        .collect()
}

fn resolve_update_base(
    connection: &Connection,
    access: &AccountAccess,
    current: &ClinicalDocumentView,
    base: &DraftEditBase,
) -> Result<(i64, Vec<OperationId>)> {
    let (expected_version, depends_on) = match (base, &current.accepted, &current.provisional) {
        (DraftEditBase::Accepted(version), Some(accepted), None)
            if *version > 0 && accepted.version == *version =>
        {
            (*version, Vec::new())
        }
        (DraftEditBase::LocalOperation(op_id), _, Some(provisional))
            if provisional.operation_id == op_id.as_str() =>
        {
            if current.operations.iter().any(|operation| {
                !matches!(
                    operation.status.as_str(),
                    "pending" | "in_flight" | "unknown" | "retryable" | "accepted"
                )
            }) {
                return Err(ClinicalDocumentError::dependency_failed(
                    "revise la operación clínica previa del documento",
                ));
            }
            let version = provisional.expected_version.checked_add(1).ok_or_else(|| {
                ClinicalDocumentError::version_conflict("versión local fuera de rango")
            })?;
            (version, vec![op_id.clone()])
        }
        _ => {
            return Err(ClinicalDocumentError::version_conflict(
                "el documento cambió; consulte de nuevo antes de editar",
            ));
        }
    };

    for dependency in &depends_on {
        let result = SqliteOperationStore
            .operation_result(connection, &access.context, dependency)
            .map_err(local_error)?
            .ok_or_else(|| {
                ClinicalDocumentError::dependency_failed("la operación previa no está disponible")
            })?;
        if result.review_code.is_some()
            || !matches!(
                result.status.as_str(),
                "pending" | "in_flight" | "unknown" | "retryable" | "accepted"
            )
        {
            return Err(ClinicalDocumentError::dependency_failed(
                "revise la operación previa del documento",
            ));
        }
    }

    Ok((expected_version, depends_on))
}

pub(crate) fn ensure_encounter_not_confidential(
    connection: &Connection,
    access: &AccountAccess,
    encounter_id: Option<&str>,
) -> Result<()> {
    let Some(encounter_id) = encounter_id else {
        return Ok(());
    };
    use crate::components::sync::domain::OperationStatus;
    use rusqlite::OptionalExtension;

    let accepted_row: Option<(Option<i64>, i64)> = connection
        .query_row(
            "SELECT CAST(json_extract(state, '$.isAdolescentConfidential') AS INTEGER), version
             FROM clinical_encounter_view
             WHERE account_id = ?1 AND user_id = ?2 AND device_id = ?3
               AND entity_id = ?4",
            rusqlite::params![
                access.context.account_id.as_str(),
                access.context.user_id.as_str(),
                access.context.device_id.as_str(),
                encounter_id,
            ],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()
        .map_err(storage_error)?;

    let mut confirmed_version = accepted_row.map(|(_, version)| version);
    let mut confirmed_confidential = matches!(accepted_row, Some((Some(flag), _)) if flag != 0);

    let mut stmt = connection
        .prepare(
            "SELECT operation_id, expected_version,
                    CAST(json_extract(draft, '$.isAdolescentConfidential') AS INTEGER)
             FROM clinical_local
             WHERE account_id = ?1 AND user_id = ?2 AND device_id = ?3
               AND entity_type = 'clinical_encounter' AND entity_id = ?4
             ORDER BY created_at ASC, operation_id ASC",
        )
        .map_err(storage_error)?;
    let local_rows = stmt
        .query_map(
            rusqlite::params![
                access.context.account_id.as_str(),
                access.context.user_id.as_str(),
                access.context.device_id.as_str(),
                encounter_id,
            ],
            |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, i64>(1)?,
                    row.get::<_, Option<i64>>(2)?,
                ))
            },
        )
        .map_err(storage_error)?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(storage_error)?;
    drop(stmt);

    let mut pending_local_flag: Option<bool> = None;
    for (op_id_str, expected_version, draft_flag) in local_rows {
        let Ok(op_id) = OperationId::try_from(op_id_str) else {
            continue;
        };
        let op_result = SqliteOperationStore
            .operation_result_any_epoch(connection, &access.context, &op_id)
            .map_err(local_error)?;

        let Some(flag) = draft_flag else {
            continue;
        };
        let local_confidential = flag != 0;

        match op_result.as_ref() {
            None => {
                if confirmed_version.is_none() {
                    pending_local_flag = Some(local_confidential);
                }
            }
            Some(res) => match res.status {
                OperationStatus::Rejected | OperationStatus::Conflict => {}
                OperationStatus::Accepted => {
                    if res.review_code.is_some() {
                        continue;
                    }
                    let op_confirmed_version = res
                        .result
                        .as_ref()
                        .and_then(|value| value.get("entityVersion"))
                        .and_then(Value::as_i64);
                    match (op_confirmed_version, confirmed_version) {
                        (Some(cv), Some(av)) if cv > av => {
                            confirmed_version = Some(cv);
                            confirmed_confidential = local_confidential;
                            pending_local_flag = None;
                        }
                        (Some(cv), None) => {
                            confirmed_version = Some(cv);
                            confirmed_confidential = local_confidential;
                            pending_local_flag = None;
                        }
                        (None, Some(av)) if av > expected_version => {}
                        (None, _) => {
                            pending_local_flag = Some(local_confidential);
                        }
                        _ => {}
                    }
                }
                OperationStatus::Unknown
                    if matches!(
                        res.review_code,
                        Some(
                            crate::platform::http::APICode::NotFound
                                | crate::platform::http::APICode::ResultExpired
                        )
                    ) => {}
                OperationStatus::Pending
                | OperationStatus::InFlight
                | OperationStatus::Retryable
                | OperationStatus::Unknown => {
                    if confirmed_confidential
                        && !local_confidential
                        && confirmed_version.is_some_and(|cv| expected_version < cv)
                    {
                        continue;
                    }
                    pending_local_flag = Some(local_confidential);
                }
            },
        }
    }

    let is_confidential = pending_local_flag.unwrap_or(confirmed_confidential);
    if is_confidential {
        return Err(ClinicalDocumentError::validation(
            "no se pueden vincular documentos clínicos a una atención confidencial de adolescencia (D52)",
        ));
    }
    Ok(())
}

fn resolve_effective_encounter_id<'a>(
    patch_encounter_id: &'a Option<Option<String>>,
    current_encounter_id: &'a Option<String>,
) -> Option<&'a str> {
    match patch_encounter_id {
        Some(inner) => inner.as_deref(),
        None => current_encounter_id.as_deref(),
    }
}

fn attach_link_dependencies(
    connection: &Connection,
    access: &AccountAccess,
    depends_on: &mut Vec<OperationId>,
    patient_id: Option<&str>,
    appointment_id: Option<&str>,
    encounter_id: Option<&str>,
) -> Result<()> {
    ensure_encounter_not_confidential(connection, access, encounter_id)?;
    let extra = SqliteClinicalDocumentRepository::resolve_link_dependencies(
        connection,
        &access.context,
        patient_id,
        appointment_id,
        encounter_id,
    )?;
    for dep in extra {
        if !depends_on.contains(&dep) {
            depends_on.push(dep);
        }
    }
    Ok(())
}

struct PendingDraftOp<'a> {
    action: &'a str,
    expected_version: i64,
    depends_on: Vec<OperationId>,
    payload: Value,
    draft_state: &'a ClinicalDocumentState,
}

fn persist_draft_operation(
    connection: &mut Connection,
    access: &AccountAccess,
    ids: &impl IdGenerator,
    clock: &impl Clock,
    op: PendingDraftOp<'_>,
) -> Result<DocumentDraftSaved> {
    let created_at = now_millis(clock)?;
    let tx = connection
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(storage_error)?;
    let operation_id = record_operation(
        &tx,
        &SqliteOperationStore,
        ids,
        clock,
        NewOperation {
            context: access.context.clone(),
            depends_on: op.depends_on,
            action: op.action.to_owned(),
            entity_type: "clinical_document".to_owned(),
            entity_key: Value::String(op.draft_state.id.clone()),
            expected_version: op.expected_version,
            payload: op.payload.clone(),
            occurred_at_local: None,
        },
    )
    .map_err(local_error)?;

    let operation_id_str = operation_id.to_string();
    let local_row = LocalDocumentRow {
        operation_id: operation_id_str.clone(),
        document_id: op.draft_state.id.clone(),
        patient_id: op.draft_state.patient_id.clone(),
        appointment_id: op.draft_state.appointment_id.clone(),
        document_type: op.draft_state.document_type,
        action: op.action.to_owned(),
        expected_version: op.expected_version,
        payload: op.payload,
        draft_state: op.draft_state.clone(),
        created_at,
    };
    SqliteClinicalDocumentRepository::save_local(&tx, &access.context, &local_row)?;
    tx.commit().map_err(storage_error)?;

    let view =
        read_document_view(connection, &access.context, &op.draft_state.id)?.ok_or_else(|| {
            ClinicalDocumentError::internal("no se pudo leer el borrador recién guardado")
        })?;

    Ok(DocumentDraftSaved {
        document_id: op.draft_state.id.clone(),
        operation_id: operation_id_str,
        view,
    })
}

pub fn create_prescription_draft(
    connection: &mut Connection,
    access: &AccountAccess,
    ids: &impl IdGenerator,
    clock: &impl Clock,
    input: &CreatePrescriptionDraftInput,
) -> Result<DocumentDraftSaved> {
    const ACTION: &str = "CreatePrescriptionDraft";
    require_draft(access, ACTION)?;
    let validated = input.validate()?;
    let document_id = ids.new_id().to_string();
    let payload = serde_json::to_value(&validated)
        .map_err(|err| ClinicalDocumentError::internal(err.to_string()))?;

    let draft_state = ClinicalDocumentState {
        id: document_id,
        account_id: access.context.account_id.as_str().to_owned(),
        patient_id: validated.patient_id,
        document_type: DocumentType::Prescription,
        status: DocumentStatus::Draft,
        appointment_id: validated.appointment_id,
        encounter_id: validated.encounter_id,
        professional_id: None,
        draft_author_user_id: access.context.user_id.as_str().to_owned(),
        issued_by_user_id: None,
        document_number: None,
        issued_at: None,
        issued_date: None,
        issued_time_zone: None,
        general_instructions: validated.general_instructions,
        safety_netting_notes: validated.safety_netting_notes,
        anticipatory_guidance_notes: validated.anticipatory_guidance_notes,
        clinical_reason: None,
        procedure_name: None,
        teeth_fdi: None,
        specific_risks: None,
        alternatives_discussed: None,
        schedule_profile: None,
        guardian_snapshot: None,
        vaccination_snapshot: None,
        medical_leave: None,
        medical_certificate: None,
        specialist_referral: None,
        header_snapshot: None,
        professional_snapshot: None,
        patient_snapshot: None,
        template_version: "v1".to_owned(),
        supersedes_document_id: None,
        superseded_by_document_id: None,
        voided_at: None,
        void_reason: None,
        prescription_items: build_rx_items(&validated.items, ids),
        diagnostic_order_items: Vec::new(),
        artifacts: Vec::new(),
        created_at: None,
        updated_at: None,
        version: 0,
    };

    let mut depends_on = Vec::new();
    attach_link_dependencies(
        connection,
        access,
        &mut depends_on,
        Some(&draft_state.patient_id),
        draft_state.appointment_id.as_deref(),
        draft_state.encounter_id.as_deref(),
    )?;

    persist_draft_operation(
        connection,
        access,
        ids,
        clock,
        PendingDraftOp {
            action: ACTION,
            expected_version: 0,
            depends_on,
            payload,
            draft_state: &draft_state,
        },
    )
}

pub fn create_diagnostic_order_draft(
    connection: &mut Connection,
    access: &AccountAccess,
    ids: &impl IdGenerator,
    clock: &impl Clock,
    input: &CreateDiagnosticOrderDraftInput,
) -> Result<DocumentDraftSaved> {
    const ACTION: &str = "CreateDiagnosticOrderDraft";
    require_draft(access, ACTION)?;
    let validated = input.validate()?;
    let document_id = ids.new_id().to_string();
    let payload = serde_json::to_value(&validated)
        .map_err(|err| ClinicalDocumentError::internal(err.to_string()))?;

    let draft_state = ClinicalDocumentState {
        id: document_id,
        account_id: access.context.account_id.as_str().to_owned(),
        patient_id: validated.patient_id,
        document_type: DocumentType::DiagnosticOrder,
        status: DocumentStatus::Draft,
        appointment_id: validated.appointment_id,
        encounter_id: validated.encounter_id,
        professional_id: None,
        draft_author_user_id: access.context.user_id.as_str().to_owned(),
        issued_by_user_id: None,
        document_number: None,
        issued_at: None,
        issued_date: None,
        issued_time_zone: None,
        general_instructions: validated.general_instructions,
        safety_netting_notes: None,
        anticipatory_guidance_notes: None,
        clinical_reason: Some(validated.clinical_reason),
        procedure_name: None,
        teeth_fdi: None,
        specific_risks: None,
        alternatives_discussed: None,
        schedule_profile: None,
        guardian_snapshot: None,
        vaccination_snapshot: None,
        medical_leave: None,
        medical_certificate: None,
        specialist_referral: None,
        header_snapshot: None,
        professional_snapshot: None,
        patient_snapshot: None,
        template_version: "v1".to_owned(),
        supersedes_document_id: None,
        superseded_by_document_id: None,
        voided_at: None,
        void_reason: None,
        prescription_items: Vec::new(),
        diagnostic_order_items: build_order_items(&validated.items, ids),
        artifacts: Vec::new(),
        created_at: None,
        updated_at: None,
        version: 0,
    };

    let mut depends_on = Vec::new();
    attach_link_dependencies(
        connection,
        access,
        &mut depends_on,
        Some(&draft_state.patient_id),
        draft_state.appointment_id.as_deref(),
        draft_state.encounter_id.as_deref(),
    )?;

    persist_draft_operation(
        connection,
        access,
        ids,
        clock,
        PendingDraftOp {
            action: ACTION,
            expected_version: 0,
            depends_on,
            payload,
            draft_state: &draft_state,
        },
    )
}

pub fn update_prescription_draft(
    connection: &mut Connection,
    access: &AccountAccess,
    ids: &impl IdGenerator,
    clock: &impl Clock,
    document_id: &str,
    base: &DraftEditBase,
    input: &UpdatePrescriptionDraftInput,
) -> Result<DocumentDraftSaved> {
    const ACTION: &str = "UpdatePrescriptionDraft";
    require_draft(access, ACTION)?;
    let document_id = validate_uuid_v7(document_id, "El documento clínico")?;
    let validated = input.validate()?;

    let current = read_document_view(connection, &access.context, &document_id)?
        .ok_or_else(|| ClinicalDocumentError::not_found("documento clínico no encontrado"))?;

    if current.visible.document_type != DocumentType::Prescription {
        return Err(ClinicalDocumentError::validation(
            "el documento no es un récipe médico",
        ));
    }
    if current.visible.status != DocumentStatus::Draft {
        return Err(ClinicalDocumentError::invalid_state(
            "solo se pueden editar documentos en estado borrador",
        ));
    }

    let (expected_version, mut depends_on) =
        resolve_update_base(connection, access, &current, base)?;
    let effective_encounter_id =
        resolve_effective_encounter_id(&validated.encounter_id, &current.visible.encounter_id);
    ensure_encounter_not_confidential(connection, access, effective_encounter_id)?;
    attach_link_dependencies(
        connection,
        access,
        &mut depends_on,
        None,
        validated.appointment_id.as_ref().and_then(|v| v.as_deref()),
        validated.encounter_id.as_ref().and_then(|v| v.as_deref()),
    )?;

    let mut next_state = current.visible;
    if let Some(appointment_id) = &validated.appointment_id {
        next_state.appointment_id = appointment_id.clone();
    }
    if let Some(encounter_id) = &validated.encounter_id {
        next_state.encounter_id = encounter_id.clone();
    }
    if let Some(items) = &validated.items {
        next_state.prescription_items = build_rx_items(items, ids);
    }
    if let Some(instructions) = &validated.general_instructions {
        next_state.general_instructions = instructions.clone();
    }
    if let Some(safety) = &validated.safety_netting_notes {
        next_state.safety_netting_notes = safety.clone();
    }
    if let Some(guidance) = &validated.anticipatory_guidance_notes {
        next_state.anticipatory_guidance_notes = guidance.clone();
    }

    let payload = serde_json::to_value(&validated)
        .map_err(|err| ClinicalDocumentError::internal(err.to_string()))?;

    persist_draft_operation(
        connection,
        access,
        ids,
        clock,
        PendingDraftOp {
            action: ACTION,
            expected_version,
            depends_on,
            payload,
            draft_state: &next_state,
        },
    )
}
pub fn update_diagnostic_order_draft(
    connection: &mut Connection,
    access: &AccountAccess,
    ids: &impl IdGenerator,
    clock: &impl Clock,
    document_id: &str,
    base: &DraftEditBase,
    input: &UpdateDiagnosticOrderDraftInput,
) -> Result<DocumentDraftSaved> {
    const ACTION: &str = "UpdateDiagnosticOrderDraft";
    require_draft(access, ACTION)?;
    let document_id = validate_uuid_v7(document_id, "El documento clínico")?;
    let validated = input.validate()?;

    let current = read_document_view(connection, &access.context, &document_id)?
        .ok_or_else(|| ClinicalDocumentError::not_found("documento clínico no encontrado"))?;

    if current.visible.document_type != DocumentType::DiagnosticOrder {
        return Err(ClinicalDocumentError::validation(
            "el documento no es una orden de diagnóstico",
        ));
    }
    if current.visible.status != DocumentStatus::Draft {
        return Err(ClinicalDocumentError::invalid_state(
            "solo se pueden editar documentos en estado borrador",
        ));
    }

    let (expected_version, mut depends_on) =
        resolve_update_base(connection, access, &current, base)?;
    let effective_encounter_id =
        resolve_effective_encounter_id(&validated.encounter_id, &current.visible.encounter_id);
    ensure_encounter_not_confidential(connection, access, effective_encounter_id)?;
    attach_link_dependencies(
        connection,
        access,
        &mut depends_on,
        None,
        validated.appointment_id.as_ref().and_then(|v| v.as_deref()),
        validated.encounter_id.as_ref().and_then(|v| v.as_deref()),
    )?;

    let mut next_state = current.visible;
    if let Some(appointment_id) = &validated.appointment_id {
        next_state.appointment_id = appointment_id.clone();
    }
    if let Some(encounter_id) = &validated.encounter_id {
        next_state.encounter_id = encounter_id.clone();
    }
    if let Some(reason) = &validated.clinical_reason {
        next_state.clinical_reason = Some(reason.clone());
    }
    if let Some(items) = &validated.items {
        next_state.diagnostic_order_items = build_order_items(items, ids);
    }
    if let Some(instructions) = &validated.general_instructions {
        next_state.general_instructions = instructions.clone();
    }

    let payload = serde_json::to_value(&validated)
        .map_err(|err| ClinicalDocumentError::internal(err.to_string()))?;

    persist_draft_operation(
        connection,
        access,
        ids,
        clock,
        PendingDraftOp {
            action: ACTION,
            expected_version,
            depends_on,
            payload,
            draft_state: &next_state,
        },
    )
}
pub fn create_informed_consent_draft(
    connection: &mut Connection,
    access: &AccountAccess,
    ids: &impl IdGenerator,
    clock: &impl Clock,
    input: &CreateInformedConsentDraftInput,
) -> Result<DocumentDraftSaved> {
    const ACTION: &str = "CreateInformedConsentDraft";
    require_draft(access, ACTION)?;
    require_specialty_module(
        connection,
        access,
        &["dentistry", "pediatric_dentistry"],
        "consentimientos informados",
    )?;
    let validated = input.validate()?;
    let document_id = ids.new_id().to_string();
    let payload = serde_json::to_value(&validated)
        .map_err(|err| ClinicalDocumentError::internal(err.to_string()))?;

    let draft_state = ClinicalDocumentState {
        id: document_id,
        account_id: access.context.account_id.as_str().to_owned(),
        patient_id: validated.patient_id,
        document_type: DocumentType::InformedConsent,
        status: DocumentStatus::Draft,
        appointment_id: validated.appointment_id,
        encounter_id: validated.encounter_id,
        professional_id: None,
        draft_author_user_id: access.context.user_id.as_str().to_owned(),
        issued_by_user_id: None,
        document_number: None,
        issued_at: None,
        issued_date: None,
        issued_time_zone: None,
        general_instructions: validated.general_instructions,
        safety_netting_notes: None,
        anticipatory_guidance_notes: None,
        clinical_reason: None,
        procedure_name: Some(validated.procedure_name),
        teeth_fdi: validated.teeth_fdi,
        specific_risks: Some(validated.specific_risks),
        alternatives_discussed: validated.alternatives_discussed,
        schedule_profile: None,
        guardian_snapshot: None,
        vaccination_snapshot: None,
        medical_leave: None,
        medical_certificate: None,
        specialist_referral: None,
        header_snapshot: None,
        professional_snapshot: None,
        patient_snapshot: None,
        template_version: "v1".to_owned(),
        supersedes_document_id: None,
        superseded_by_document_id: None,
        voided_at: None,
        void_reason: None,
        prescription_items: Vec::new(),
        diagnostic_order_items: Vec::new(),
        artifacts: Vec::new(),
        created_at: None,
        updated_at: None,
        version: 0,
    };

    let mut depends_on = Vec::new();
    attach_link_dependencies(
        connection,
        access,
        &mut depends_on,
        Some(&draft_state.patient_id),
        draft_state.appointment_id.as_deref(),
        draft_state.encounter_id.as_deref(),
    )?;

    persist_draft_operation(
        connection,
        access,
        ids,
        clock,
        PendingDraftOp {
            action: ACTION,
            expected_version: 0,
            depends_on,
            payload,
            draft_state: &draft_state,
        },
    )
}

pub fn update_informed_consent_draft(
    connection: &mut Connection,
    access: &AccountAccess,
    ids: &impl IdGenerator,
    clock: &impl Clock,
    document_id: &str,
    base: &DraftEditBase,
    input: &UpdateInformedConsentDraftInput,
) -> Result<DocumentDraftSaved> {
    const ACTION: &str = "UpdateInformedConsentDraft";
    require_draft(access, ACTION)?;
    require_specialty_module(
        connection,
        access,
        &["dentistry", "pediatric_dentistry"],
        "consentimientos informados",
    )?;
    let document_id = validate_uuid_v7(document_id, "El documento clínico")?;
    let validated = input.validate()?;

    let current = read_document_view(connection, &access.context, &document_id)?
        .ok_or_else(|| ClinicalDocumentError::not_found("documento clínico no encontrado"))?;

    if current.visible.document_type != DocumentType::InformedConsent {
        return Err(ClinicalDocumentError::validation(
            "el documento no es un consentimiento informado",
        ));
    }
    if current.visible.status != DocumentStatus::Draft {
        return Err(ClinicalDocumentError::invalid_state(
            "solo se pueden editar documentos en estado borrador",
        ));
    }

    let (expected_version, mut depends_on) =
        resolve_update_base(connection, access, &current, base)?;
    let effective_encounter_id =
        resolve_effective_encounter_id(&validated.encounter_id, &current.visible.encounter_id);
    ensure_encounter_not_confidential(connection, access, effective_encounter_id)?;
    attach_link_dependencies(
        connection,
        access,
        &mut depends_on,
        None,
        validated.appointment_id.as_ref().and_then(|v| v.as_deref()),
        validated.encounter_id.as_ref().and_then(|v| v.as_deref()),
    )?;

    let mut next_state = current.visible;
    if let Some(appointment_id) = &validated.appointment_id {
        next_state.appointment_id = appointment_id.clone();
    }
    if let Some(encounter_id) = &validated.encounter_id {
        next_state.encounter_id = encounter_id.clone();
    }
    if let Some(procedure_name) = &validated.procedure_name {
        next_state.procedure_name = Some(procedure_name.clone());
    }
    if let Some(teeth_fdi) = &validated.teeth_fdi {
        next_state.teeth_fdi = teeth_fdi.clone();
    }
    if let Some(specific_risks) = &validated.specific_risks {
        next_state.specific_risks = Some(specific_risks.clone());
    }
    if let Some(alternatives_discussed) = &validated.alternatives_discussed {
        next_state.alternatives_discussed = alternatives_discussed.clone();
    }
    if let Some(instructions) = &validated.general_instructions {
        next_state.general_instructions = instructions.clone();
    }

    let payload = serde_json::to_value(&validated)
        .map_err(|err| ClinicalDocumentError::internal(err.to_string()))?;

    persist_draft_operation(
        connection,
        access,
        ids,
        clock,
        PendingDraftOp {
            action: ACTION,
            expected_version,
            depends_on,
            payload,
            draft_state: &next_state,
        },
    )
}
pub fn create_parent_guidance_draft(
    connection: &mut Connection,
    access: &AccountAccess,
    ids: &impl IdGenerator,
    clock: &impl Clock,
    input: &CreateParentGuidanceDraftInput,
) -> Result<DocumentDraftSaved> {
    const ACTION: &str = "CreateParentGuidanceDraft";
    require_draft(access, ACTION)?;
    require_specialty_module(
        connection,
        access,
        &["pediatrics", "pediatric_dentistry"],
        "guías para padres",
    )?;
    let validated = input.validate()?;
    let document_id = ids.new_id().to_string();
    let payload = serde_json::to_value(&validated)
        .map_err(|err| ClinicalDocumentError::internal(err.to_string()))?;

    let draft_state = ClinicalDocumentState {
        id: document_id,
        account_id: access.context.account_id.as_str().to_owned(),
        patient_id: validated.patient_id,
        document_type: DocumentType::ParentGuidance,
        status: DocumentStatus::Draft,
        appointment_id: validated.appointment_id,
        encounter_id: validated.encounter_id,
        professional_id: None,
        draft_author_user_id: access.context.user_id.as_str().to_owned(),
        issued_by_user_id: None,
        document_number: None,
        issued_at: None,
        issued_date: None,
        issued_time_zone: None,
        general_instructions: validated.general_instructions,
        safety_netting_notes: validated.safety_netting_notes,
        anticipatory_guidance_notes: validated.anticipatory_guidance_notes,
        clinical_reason: None,
        procedure_name: None,
        teeth_fdi: None,
        specific_risks: None,
        alternatives_discussed: None,
        schedule_profile: None,
        guardian_snapshot: None,
        vaccination_snapshot: None,
        medical_leave: None,
        medical_certificate: None,
        specialist_referral: None,
        header_snapshot: None,
        professional_snapshot: None,
        patient_snapshot: None,
        template_version: "v1".to_owned(),
        supersedes_document_id: None,
        superseded_by_document_id: None,
        voided_at: None,
        void_reason: None,
        prescription_items: Vec::new(),
        diagnostic_order_items: Vec::new(),
        artifacts: Vec::new(),
        created_at: None,
        updated_at: None,
        version: 0,
    };

    let mut depends_on = Vec::new();
    attach_link_dependencies(
        connection,
        access,
        &mut depends_on,
        Some(&draft_state.patient_id),
        draft_state.appointment_id.as_deref(),
        draft_state.encounter_id.as_deref(),
    )?;

    persist_draft_operation(
        connection,
        access,
        ids,
        clock,
        PendingDraftOp {
            action: ACTION,
            expected_version: 0,
            depends_on,
            payload,
            draft_state: &draft_state,
        },
    )
}

pub fn update_parent_guidance_draft(
    connection: &mut Connection,
    access: &AccountAccess,
    ids: &impl IdGenerator,
    clock: &impl Clock,
    document_id: &str,
    base: &DraftEditBase,
    input: &UpdateParentGuidanceDraftInput,
) -> Result<DocumentDraftSaved> {
    const ACTION: &str = "UpdateParentGuidanceDraft";
    require_draft(access, ACTION)?;
    require_specialty_module(
        connection,
        access,
        &["pediatrics", "pediatric_dentistry"],
        "guías para padres",
    )?;
    let document_id = validate_uuid_v7(document_id, "El documento clínico")?;
    let validated = input.validate()?;

    let current = read_document_view(connection, &access.context, &document_id)?
        .ok_or_else(|| ClinicalDocumentError::not_found("documento clínico no encontrado"))?;

    if current.visible.document_type != DocumentType::ParentGuidance {
        return Err(ClinicalDocumentError::validation(
            "el documento no es una guía para padres",
        ));
    }
    if current.visible.status != DocumentStatus::Draft {
        return Err(ClinicalDocumentError::invalid_state(
            "solo se pueden editar documentos en estado borrador",
        ));
    }

    let (expected_version, mut depends_on) =
        resolve_update_base(connection, access, &current, base)?;
    let effective_encounter_id =
        resolve_effective_encounter_id(&validated.encounter_id, &current.visible.encounter_id);
    ensure_encounter_not_confidential(connection, access, effective_encounter_id)?;
    attach_link_dependencies(
        connection,
        access,
        &mut depends_on,
        None,
        validated.appointment_id.as_ref().and_then(|v| v.as_deref()),
        validated.encounter_id.as_ref().and_then(|v| v.as_deref()),
    )?;

    let mut next_state = current.visible;
    if let Some(appointment_id) = &validated.appointment_id {
        next_state.appointment_id = appointment_id.clone();
    }
    if let Some(encounter_id) = &validated.encounter_id {
        next_state.encounter_id = encounter_id.clone();
    }
    if let Some(safety) = &validated.safety_netting_notes {
        next_state.safety_netting_notes = safety.clone();
    }
    if let Some(anticipatory) = &validated.anticipatory_guidance_notes {
        next_state.anticipatory_guidance_notes = anticipatory.clone();
    }
    if let Some(instructions) = &validated.general_instructions {
        next_state.general_instructions = instructions.clone();
    }
    if next_state.safety_netting_notes.is_none() && next_state.anticipatory_guidance_notes.is_none()
    {
        return Err(ClinicalDocumentError::validation(
            "La guía para padres requiere signos de alarma o guías anticipatorias",
        ));
    }

    let payload = serde_json::to_value(&validated)
        .map_err(|err| ClinicalDocumentError::internal(err.to_string()))?;

    persist_draft_operation(
        connection,
        access,
        ids,
        clock,
        PendingDraftOp {
            action: ACTION,
            expected_version,
            depends_on,
            payload,
            draft_state: &next_state,
        },
    )
}
pub fn create_vaccination_certificate_draft(
    connection: &mut Connection,
    access: &AccountAccess,
    ids: &impl IdGenerator,
    clock: &impl Clock,
    input: &CreateVaccinationCertificateDraftInput,
) -> Result<DocumentDraftSaved> {
    const ACTION: &str = "CreateVaccinationCertificateDraft";
    require_draft(access, ACTION)?;
    require_specialty_module(
        connection,
        access,
        &["pediatrics", "pediatric_dentistry"],
        "certificados de vacunación",
    )?;
    let validated = input.validate()?;
    let document_id = ids.new_id().to_string();
    let payload = serde_json::to_value(&validated)
        .map_err(|err| ClinicalDocumentError::internal(err.to_string()))?;

    let draft_state = ClinicalDocumentState {
        id: document_id,
        account_id: access.context.account_id.as_str().to_owned(),
        patient_id: validated.patient_id,
        document_type: DocumentType::VaccinationCertificate,
        status: DocumentStatus::Draft,
        appointment_id: validated.appointment_id,
        encounter_id: validated.encounter_id,
        professional_id: None,
        draft_author_user_id: access.context.user_id.as_str().to_owned(),
        issued_by_user_id: None,
        document_number: None,
        issued_at: None,
        issued_date: None,
        issued_time_zone: None,
        general_instructions: validated.general_instructions,
        safety_netting_notes: None,
        anticipatory_guidance_notes: None,
        clinical_reason: None,
        procedure_name: None,
        teeth_fdi: None,
        specific_risks: None,
        alternatives_discussed: None,
        schedule_profile: Some(
            validated
                .schedule_profile
                .unwrap_or_else(|| default_schedule_profile_for_account(connection, access)),
        ),
        guardian_snapshot: None,
        vaccination_snapshot: None,
        medical_leave: None,
        medical_certificate: None,
        specialist_referral: None,
        header_snapshot: None,
        professional_snapshot: None,
        patient_snapshot: None,
        template_version: "v1".to_owned(),
        supersedes_document_id: None,
        superseded_by_document_id: None,
        voided_at: None,
        void_reason: None,
        prescription_items: Vec::new(),
        diagnostic_order_items: Vec::new(),
        artifacts: Vec::new(),
        created_at: None,
        updated_at: None,
        version: 0,
    };

    let mut depends_on = Vec::new();
    attach_link_dependencies(
        connection,
        access,
        &mut depends_on,
        Some(&draft_state.patient_id),
        draft_state.appointment_id.as_deref(),
        draft_state.encounter_id.as_deref(),
    )?;

    persist_draft_operation(
        connection,
        access,
        ids,
        clock,
        PendingDraftOp {
            action: ACTION,
            expected_version: 0,
            depends_on,
            payload,
            draft_state: &draft_state,
        },
    )
}

pub fn update_vaccination_certificate_draft(
    connection: &mut Connection,
    access: &AccountAccess,
    ids: &impl IdGenerator,
    clock: &impl Clock,
    document_id: &str,
    base: &DraftEditBase,
    input: &UpdateVaccinationCertificateDraftInput,
) -> Result<DocumentDraftSaved> {
    const ACTION: &str = "UpdateVaccinationCertificateDraft";
    require_draft(access, ACTION)?;
    require_specialty_module(
        connection,
        access,
        &["pediatrics", "pediatric_dentistry"],
        "certificados de vacunación",
    )?;
    let document_id = validate_uuid_v7(document_id, "El documento clínico")?;
    let validated = input.validate()?;

    let current = read_document_view(connection, &access.context, &document_id)?
        .ok_or_else(|| ClinicalDocumentError::not_found("documento clínico no encontrado"))?;

    if current.visible.document_type != DocumentType::VaccinationCertificate {
        return Err(ClinicalDocumentError::validation(
            "el documento no es un certificado de vacunación",
        ));
    }
    if current.visible.status != DocumentStatus::Draft {
        return Err(ClinicalDocumentError::invalid_state(
            "solo se pueden editar documentos en estado borrador",
        ));
    }

    let (expected_version, mut depends_on) =
        resolve_update_base(connection, access, &current, base)?;
    let effective_encounter_id =
        resolve_effective_encounter_id(&validated.encounter_id, &current.visible.encounter_id);
    ensure_encounter_not_confidential(connection, access, effective_encounter_id)?;
    attach_link_dependencies(
        connection,
        access,
        &mut depends_on,
        None,
        validated.appointment_id.as_ref().and_then(|v| v.as_deref()),
        validated.encounter_id.as_ref().and_then(|v| v.as_deref()),
    )?;

    let mut next_state = current.visible;
    if let Some(appointment_id) = &validated.appointment_id {
        next_state.appointment_id = appointment_id.clone();
    }
    if let Some(encounter_id) = &validated.encounter_id {
        next_state.encounter_id = encounter_id.clone();
    }
    if let Some(profile) = validated.schedule_profile {
        next_state.schedule_profile = Some(profile);
    }
    if let Some(instructions) = &validated.general_instructions {
        next_state.general_instructions = instructions.clone();
    }

    let payload = serde_json::to_value(&validated)
        .map_err(|err| ClinicalDocumentError::internal(err.to_string()))?;

    persist_draft_operation(
        connection,
        access,
        ids,
        clock,
        PendingDraftOp {
            action: ACTION,
            expected_version,
            depends_on,
            payload,
            draft_state: &next_state,
        },
    )
}

fn new_empty_document_state(
    access: &AccountAccess,
    document_id: String,
    patient_id: String,
    document_type: DocumentType,
    appointment_id: Option<String>,
    encounter_id: Option<String>,
) -> ClinicalDocumentState {
    ClinicalDocumentState {
        id: document_id,
        account_id: access.context.account_id.as_str().to_owned(),
        patient_id,
        document_type,
        status: DocumentStatus::Draft,
        appointment_id,
        encounter_id,
        professional_id: None,
        draft_author_user_id: access.context.user_id.as_str().to_owned(),
        issued_by_user_id: None,
        document_number: None,
        issued_at: None,
        issued_date: None,
        issued_time_zone: None,
        general_instructions: None,
        safety_netting_notes: None,
        anticipatory_guidance_notes: None,
        clinical_reason: None,
        procedure_name: None,
        teeth_fdi: None,
        specific_risks: None,
        alternatives_discussed: None,
        schedule_profile: None,
        guardian_snapshot: None,
        vaccination_snapshot: None,
        medical_leave: None,
        medical_certificate: None,
        specialist_referral: None,
        header_snapshot: None,
        professional_snapshot: None,
        patient_snapshot: None,
        template_version: "v1".to_owned(),
        supersedes_document_id: None,
        superseded_by_document_id: None,
        voided_at: None,
        void_reason: None,
        prescription_items: Vec::new(),
        diagnostic_order_items: Vec::new(),
        artifacts: Vec::new(),
        created_at: None,
        updated_at: None,
        version: 0,
    }
}

pub fn create_medical_leave_draft(
    connection: &mut Connection,
    access: &AccountAccess,
    ids: &impl IdGenerator,
    clock: &impl Clock,
    input: &CreateMedicalLeaveDraftInput,
) -> Result<DocumentDraftSaved> {
    const ACTION: &str = "CreateMedicalLeaveDraft";
    require_draft(access, ACTION)?;
    let (validated, rest_days) = input.validate()?;
    let document_id = ids.new_id().to_string();
    let payload = serde_json::to_value(&validated)
        .map_err(|err| ClinicalDocumentError::internal(err.to_string()))?;
    let mut draft_state = new_empty_document_state(
        access,
        document_id,
        validated.patient_id,
        DocumentType::MedicalLeave,
        validated.appointment_id,
        validated.encounter_id,
    );
    draft_state.medical_leave = Some(MedicalLeaveDetail {
        scope: validated.scope,
        start_date: validated.start_date,
        end_date: validated.end_date,
        rest_days,
        include_diagnosis: validated.include_diagnosis,
        diagnosis_text: validated.diagnosis_text,
        recommendations: validated.recommendations,
    });
    let mut depends_on = Vec::new();
    attach_link_dependencies(
        connection,
        access,
        &mut depends_on,
        Some(&draft_state.patient_id),
        draft_state.appointment_id.as_deref(),
        draft_state.encounter_id.as_deref(),
    )?;
    persist_draft_operation(
        connection,
        access,
        ids,
        clock,
        PendingDraftOp {
            action: ACTION,
            expected_version: 0,
            depends_on,
            payload,
            draft_state: &draft_state,
        },
    )
}

pub fn update_medical_leave_draft(
    connection: &mut Connection,
    access: &AccountAccess,
    ids: &impl IdGenerator,
    clock: &impl Clock,
    document_id: &str,
    base: &DraftEditBase,
    input: &UpdateMedicalLeaveDraftInput,
) -> Result<DocumentDraftSaved> {
    const ACTION: &str = "UpdateMedicalLeaveDraft";
    require_draft(access, ACTION)?;
    let document_id = validate_uuid_v7(document_id, "El documento clínico")?;
    let mut validated = input.validate()?;
    let current = read_document_view(connection, &access.context, &document_id)?
        .ok_or_else(|| ClinicalDocumentError::not_found("documento clínico no encontrado"))?;
    if current.visible.document_type != DocumentType::MedicalLeave {
        return Err(ClinicalDocumentError::validation("el documento no es un reposo médico"));
    }
    if current.visible.status != DocumentStatus::Draft {
        return Err(ClinicalDocumentError::invalid_state("solo se pueden editar documentos en estado borrador"));
    }
    let (expected_version, mut depends_on) = resolve_update_base(connection, access, &current, base)?;
    let effective_encounter_id =
        resolve_effective_encounter_id(&validated.encounter_id, &current.visible.encounter_id);
    ensure_encounter_not_confidential(connection, access, effective_encounter_id)?;
    attach_link_dependencies(
        connection,
        access,
        &mut depends_on,
        None,
        validated.appointment_id.as_ref().and_then(|v| v.as_deref()),
        validated.encounter_id.as_ref().and_then(|v| v.as_deref()),
    )?;
    let mut next_state = current.visible;
    if let Some(appointment_id) = &validated.appointment_id {
        next_state.appointment_id = appointment_id.clone();
    }
    if let Some(encounter_id) = &validated.encounter_id {
        next_state.encounter_id = encounter_id.clone();
    }
    let mut detail = next_state
        .medical_leave
        .clone()
        .ok_or_else(|| ClinicalDocumentError::internal("detalle de reposo ausente"))?;
    if let Some(scope) = validated.scope {
        detail.scope = scope;
    }
    if let Some(start_date) = &validated.start_date {
        detail.start_date = start_date.clone();
    }
    if let Some(end_date) = &validated.end_date {
        detail.end_date = end_date.clone();
    }
    detail.rest_days = compute_rest_days(&detail.start_date, &detail.end_date)?;
    if let Some(include) = validated.include_diagnosis {
        detail.include_diagnosis = include;
        if !include && validated.diagnosis_text.is_none() {
            detail.diagnosis_text = None;
            validated.diagnosis_text = Some(None);
        }
    }
    if let Some(dx) = &validated.diagnosis_text {
        detail.diagnosis_text = dx.clone();
    }
    validate_medical_leave_diagnosis(detail.include_diagnosis, detail.diagnosis_text.as_deref())?;
    if let Some(rec) = &validated.recommendations {
        detail.recommendations = rec.clone();
    }
    next_state.medical_leave = Some(detail);
    let payload = serde_json::to_value(&validated)
        .map_err(|err| ClinicalDocumentError::internal(err.to_string()))?;
    persist_draft_operation(
        connection,
        access,
        ids,
        clock,
        PendingDraftOp {
            action: ACTION,
            expected_version,
            depends_on,
            payload,
            draft_state: &next_state,
        },
    )
}

pub fn create_medical_certificate_draft(
    connection: &mut Connection,
    access: &AccountAccess,
    ids: &impl IdGenerator,
    clock: &impl Clock,
    input: &CreateMedicalCertificateDraftInput,
) -> Result<DocumentDraftSaved> {
    const ACTION: &str = "CreateMedicalCertificateDraft";
    require_draft(access, ACTION)?;
    let validated = input.validate()?;
    let document_id = ids.new_id().to_string();
    let payload = serde_json::to_value(&validated)
        .map_err(|err| ClinicalDocumentError::internal(err.to_string()))?;
    let mut draft_state = new_empty_document_state(
        access,
        document_id,
        validated.patient_id,
        DocumentType::MedicalCertificate,
        validated.appointment_id,
        validated.encounter_id,
    );
    draft_state.medical_certificate = Some(MedicalCertificateDetail {
        purpose: validated.purpose,
        certificate_body: validated.certificate_body,
        recipient: validated.recipient,
    });
    let mut depends_on = Vec::new();
    attach_link_dependencies(
        connection,
        access,
        &mut depends_on,
        Some(&draft_state.patient_id),
        draft_state.appointment_id.as_deref(),
        draft_state.encounter_id.as_deref(),
    )?;
    persist_draft_operation(
        connection,
        access,
        ids,
        clock,
        PendingDraftOp {
            action: ACTION,
            expected_version: 0,
            depends_on,
            payload,
            draft_state: &draft_state,
        },
    )
}

pub fn update_medical_certificate_draft(
    connection: &mut Connection,
    access: &AccountAccess,
    ids: &impl IdGenerator,
    clock: &impl Clock,
    document_id: &str,
    base: &DraftEditBase,
    input: &UpdateMedicalCertificateDraftInput,
) -> Result<DocumentDraftSaved> {
    const ACTION: &str = "UpdateMedicalCertificateDraft";
    require_draft(access, ACTION)?;
    let document_id = validate_uuid_v7(document_id, "El documento clínico")?;
    let validated = input.validate()?;
    let current = read_document_view(connection, &access.context, &document_id)?
        .ok_or_else(|| ClinicalDocumentError::not_found("documento clínico no encontrado"))?;
    if current.visible.document_type != DocumentType::MedicalCertificate {
        return Err(ClinicalDocumentError::validation("el documento no es una constancia médica"));
    }
    if current.visible.status != DocumentStatus::Draft {
        return Err(ClinicalDocumentError::invalid_state("solo se pueden editar documentos en estado borrador"));
    }
    let (expected_version, mut depends_on) = resolve_update_base(connection, access, &current, base)?;
    let effective_encounter_id =
        resolve_effective_encounter_id(&validated.encounter_id, &current.visible.encounter_id);
    ensure_encounter_not_confidential(connection, access, effective_encounter_id)?;
    attach_link_dependencies(
        connection,
        access,
        &mut depends_on,
        None,
        validated.appointment_id.as_ref().and_then(|v| v.as_deref()),
        validated.encounter_id.as_ref().and_then(|v| v.as_deref()),
    )?;
    let mut next_state = current.visible;
    if let Some(appointment_id) = &validated.appointment_id {
        next_state.appointment_id = appointment_id.clone();
    }
    if let Some(encounter_id) = &validated.encounter_id {
        next_state.encounter_id = encounter_id.clone();
    }
    let mut detail = next_state
        .medical_certificate
        .clone()
        .ok_or_else(|| ClinicalDocumentError::internal("detalle de constancia ausente"))?;
    if let Some(purpose) = &validated.purpose {
        detail.purpose = purpose.clone();
    }
    if let Some(body) = &validated.certificate_body {
        detail.certificate_body = body.clone();
    }
    if let Some(recipient) = &validated.recipient {
        detail.recipient = recipient.clone();
    }
    next_state.medical_certificate = Some(detail);
    let payload = serde_json::to_value(&validated)
        .map_err(|err| ClinicalDocumentError::internal(err.to_string()))?;
    persist_draft_operation(
        connection,
        access,
        ids,
        clock,
        PendingDraftOp {
            action: ACTION,
            expected_version,
            depends_on,
            payload,
            draft_state: &next_state,
        },
    )
}

pub fn create_specialist_referral_draft(
    connection: &mut Connection,
    access: &AccountAccess,
    ids: &impl IdGenerator,
    clock: &impl Clock,
    input: &CreateSpecialistReferralDraftInput,
) -> Result<DocumentDraftSaved> {
    const ACTION: &str = "CreateSpecialistReferralDraft";
    require_draft(access, ACTION)?;
    let validated = input.validate()?;
    let document_id = ids.new_id().to_string();
    let payload = serde_json::to_value(&validated)
        .map_err(|err| ClinicalDocumentError::internal(err.to_string()))?;
    let mut draft_state = new_empty_document_state(
        access,
        document_id,
        validated.patient_id,
        DocumentType::SpecialistReferral,
        validated.appointment_id,
        validated.encounter_id,
    );
    draft_state.specialist_referral = Some(SpecialistReferralDetail {
        target_specialty: validated.target_specialty,
        target_professional_name: validated.target_professional_name,
        priority: validated.priority,
        referral_reason: validated.referral_reason,
        clinical_summary: validated.clinical_summary,
        studies_summary: validated.studies_summary,
    });
    let mut depends_on = Vec::new();
    attach_link_dependencies(
        connection,
        access,
        &mut depends_on,
        Some(&draft_state.patient_id),
        draft_state.appointment_id.as_deref(),
        draft_state.encounter_id.as_deref(),
    )?;
    persist_draft_operation(
        connection,
        access,
        ids,
        clock,
        PendingDraftOp {
            action: ACTION,
            expected_version: 0,
            depends_on,
            payload,
            draft_state: &draft_state,
        },
    )
}

pub fn update_specialist_referral_draft(
    connection: &mut Connection,
    access: &AccountAccess,
    ids: &impl IdGenerator,
    clock: &impl Clock,
    document_id: &str,
    base: &DraftEditBase,
    input: &UpdateSpecialistReferralDraftInput,
) -> Result<DocumentDraftSaved> {
    const ACTION: &str = "UpdateSpecialistReferralDraft";
    require_draft(access, ACTION)?;
    let document_id = validate_uuid_v7(document_id, "El documento clínico")?;
    let validated = input.validate()?;
    let current = read_document_view(connection, &access.context, &document_id)?
        .ok_or_else(|| ClinicalDocumentError::not_found("documento clínico no encontrado"))?;
    if current.visible.document_type != DocumentType::SpecialistReferral {
        return Err(ClinicalDocumentError::validation("el documento no es una referencia a especialista"));
    }
    if current.visible.status != DocumentStatus::Draft {
        return Err(ClinicalDocumentError::invalid_state("solo se pueden editar documentos en estado borrador"));
    }
    let (expected_version, mut depends_on) = resolve_update_base(connection, access, &current, base)?;
    let effective_encounter_id =
        resolve_effective_encounter_id(&validated.encounter_id, &current.visible.encounter_id);
    ensure_encounter_not_confidential(connection, access, effective_encounter_id)?;
    attach_link_dependencies(
        connection,
        access,
        &mut depends_on,
        None,
        validated.appointment_id.as_ref().and_then(|v| v.as_deref()),
        validated.encounter_id.as_ref().and_then(|v| v.as_deref()),
    )?;
    let mut next_state = current.visible;
    if let Some(appointment_id) = &validated.appointment_id {
        next_state.appointment_id = appointment_id.clone();
    }
    if let Some(encounter_id) = &validated.encounter_id {
        next_state.encounter_id = encounter_id.clone();
    }
    let mut detail = next_state
        .specialist_referral
        .clone()
        .ok_or_else(|| ClinicalDocumentError::internal("detalle de referencia ausente"))?;
    if let Some(spec) = &validated.target_specialty {
        detail.target_specialty = spec.clone();
    }
    if let Some(name) = &validated.target_professional_name {
        detail.target_professional_name = name.clone();
    }
    if let Some(priority) = validated.priority {
        detail.priority = priority;
    }
    if let Some(reason) = &validated.referral_reason {
        detail.referral_reason = reason.clone();
    }
    if let Some(summary) = &validated.clinical_summary {
        detail.clinical_summary = summary.clone();
    }
    if let Some(studies) = &validated.studies_summary {
        detail.studies_summary = studies.clone();
    }
    next_state.specialist_referral = Some(detail);
    let payload = serde_json::to_value(&validated)
        .map_err(|err| ClinicalDocumentError::internal(err.to_string()))?;
    persist_draft_operation(
        connection,
        access,
        ids,
        clock,
        PendingDraftOp {
            action: ACTION,
            expected_version,
            depends_on,
            payload,
            draft_state: &next_state,
        },
    )
}
