//! Patient billing use cases (permission checks, offline draft validation, D25–D28).
use super::domain::{
    BillingAccessView, BillingError, ChargeView, CreateChargeDraftInput, LocalDraftSaved, Result,
    UpdateChargeDraftInput, validate_currency, validate_decimal, validate_non_empty, validate_uuid,
};
use crate::{
    components::identity::domain::{AccessRole, AccessStatus, AccountAccess},
    shared_kernel::{Clock, IdGenerator, id::OperationContext},
};
use serde_json::{Map, Value};

pub trait BillingRepository {
    fn find_local_draft_patient_id(
        &self,
        scope: &OperationContext,
        charge_id: &str,
    ) -> Result<Option<String>>;

    fn get_local_charge(
        &self,
        scope: &OperationContext,
        charge_id: &str,
    ) -> Result<Option<ChargeView>>;

    #[allow(clippy::too_many_arguments)]
    fn record_draft_operation(
        &mut self,
        scope: &OperationContext,
        charge_id: &str,
        patient_id: &str,
        appointment_id: Option<&str>,
        encounter_id: Option<&str>,
        service_id: Option<&str>,
        description: Option<&str>,
        amount: Option<&str>,
        currency: Option<&str>,
        adjust_reason: Option<&str>,
        expected_version: i64,
        action: &str,
        payload: Value,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<String>;
}

pub fn get_access(access: &AccountAccess) -> BillingAccessView {
    BillingAccessView {
        is_owner: access.status == AccessStatus::Active && access.role == AccessRole::Owner,
        billing_read: access.can_read_billing(),
        billing_charges: access.can_manage_billing_charges(),
        billing_review: access.can_review_billing(),
    }
}

pub fn require_read(access: &AccountAccess) -> Result<()> {
    if access.status != AccessStatus::Active || !access.can_read_billing() {
        return Err(BillingError::permission_denied(
            "No tienes permiso de lectura de facturación.",
        ));
    }
    Ok(())
}

pub fn require_charges(access: &AccountAccess) -> Result<()> {
    if access.status != AccessStatus::Active || !access.can_manage_billing_charges() {
        return Err(BillingError::permission_denied(
            "No tienes permiso para gestionar cargos.",
        ));
    }
    Ok(())
}

pub fn require_review(access: &AccountAccess) -> Result<()> {
    if access.status != AccessStatus::Active || !access.can_review_billing() {
        return Err(BillingError::permission_denied(
            "No tienes permiso para revisar reportes o registrar pagos.",
        ));
    }
    Ok(())
}

pub fn require_read_or_charges(access: &AccountAccess) -> Result<()> {
    if access.status != AccessStatus::Active
        || !(access.can_read_billing() || access.can_manage_billing_charges())
    {
        return Err(BillingError::permission_denied(
            "No tienes permiso para consultar o gestionar cargos.",
        ));
    }
    Ok(())
}

pub fn require_read_or_review(access: &AccountAccess) -> Result<()> {
    if access.status != AccessStatus::Active
        || !(access.can_read_billing() || access.can_review_billing())
    {
        return Err(BillingError::permission_denied(
            "No tienes permiso de lectura o revisión de facturación.",
        ));
    }
    Ok(())
}

pub struct ValidatedCreateCharge {
    pub patient_id: String,
    pub appointment_id: Option<String>,
    pub encounter_id: Option<String>,
    pub service_id: Option<String>,
    pub description: Option<String>,
    pub amount: Option<String>,
    pub currency: Option<String>,
    pub adjust_reason: Option<String>,
    pub payload: Value,
}

pub fn validate_create_charge(input: &CreateChargeDraftInput) -> Result<ValidatedCreateCharge> {
    let patient_id = validate_uuid(&input.patient_id, "Paciente")?;
    let appointment_id = input
        .appointment_id
        .as_deref()
        .filter(|v| !v.trim().is_empty())
        .map(|v| validate_uuid(v, "Cita"))
        .transpose()?;
    let encounter_id = input
        .encounter_id
        .as_deref()
        .filter(|v| !v.trim().is_empty())
        .map(|v| validate_uuid(v, "Encuentro"))
        .transpose()?;
    let service_id = input
        .service_id
        .as_deref()
        .filter(|v| !v.trim().is_empty())
        .map(|v| validate_uuid(v, "Servicio"))
        .transpose()?;

    let description = input
        .description
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(str::to_owned);
    let adjust_reason = input
        .adjust_reason
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(str::to_owned);
    let amount = input
        .amount
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(|v| validate_decimal(v, true, 10, 2))
        .transpose()?;
    let currency = input
        .currency
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(validate_currency)
        .transpose()?;

    if amount.is_some() != currency.is_some() {
        return Err(BillingError::validation(
            "Debes indicar monto y moneda juntos.",
        ));
    }
    if service_id.is_none() && (description.is_none() || amount.is_none()) {
        return Err(BillingError::validation(
            "Selecciona un servicio o ingresa descripción, monto y moneda.",
        ));
    }
    if amount.is_some() && adjust_reason.is_none() {
        return Err(BillingError::validation(
            "Indica el motivo del ajuste manual al ingresar un monto explícito.",
        ));
    }
    if amount.is_none() && adjust_reason.is_some() {
        return Err(BillingError::validation(
            "No incluyas motivo de ajuste sin ingresar un monto manual.",
        ));
    }

    let mut payload = Map::new();
    payload.insert("patientId".into(), Value::String(patient_id.clone()));
    if let Some(v) = &appointment_id {
        payload.insert("appointmentId".into(), Value::String(v.clone()));
    }
    if let Some(v) = &encounter_id {
        payload.insert("encounterId".into(), Value::String(v.clone()));
    }
    if let Some(v) = &service_id {
        payload.insert("serviceId".into(), Value::String(v.clone()));
    }
    if let Some(v) = &description {
        payload.insert("description".into(), Value::String(v.clone()));
    }
    if let Some(v) = &amount {
        payload.insert("amount".into(), Value::String(v.clone()));
    }
    if let Some(v) = &currency {
        payload.insert("currency".into(), Value::String(v.clone()));
    }
    if let Some(v) = &adjust_reason {
        payload.insert("adjustReason".into(), Value::String(v.clone()));
    }

    Ok(ValidatedCreateCharge {
        patient_id,
        appointment_id,
        encounter_id,
        service_id,
        description,
        amount,
        currency,
        adjust_reason,
        payload: Value::Object(payload),
    })
}

pub fn resolve_sync_and_issue_version(
    draft: Option<&super::domain::LocalChargeDraftView>,
    requested_version: Option<i64>,
) -> Result<i64> {
    if let Some(draft) = draft {
        match draft.sync_status.as_str() {
            "conflict" | "rejected" | "review_required" => {
                let code = draft
                    .review_code
                    .clone()
                    .unwrap_or_else(|| draft.sync_status.to_ascii_uppercase());
                return Err(BillingError::new(
                    code,
                    "El borrador requiere revisión antes de emitirse. Revísalo en la lista de borradores.",
                ));
            }
            "accepted" => {
                if let Some(v) = draft.accepted_version.filter(|v| *v >= 1) {
                    return Ok(v);
                }
                if let Some(v) = requested_version.filter(|v| *v >= 1) {
                    return Ok(v);
                }
                return Err(BillingError::service_unavailable(
                    "El borrador aún no tiene una versión confirmada por Nightingale API. Sigue guardado localmente.",
                ));
            }
            _ => {
                return Err(BillingError::service_unavailable(
                    "El borrador aún no pudo sincronizarse con el servidor. Verifica tu conexión; sigue guardado localmente.",
                ));
            }
        }
    }
    requested_version
        .filter(|v| *v >= 1)
        .ok_or_else(|| {
            BillingError::validation(
                "Se requiere una versión aceptada mayor o igual a 1 para emitir el cargo.",
            )
        })
}

pub fn create_charge_draft(
    repo: &mut impl BillingRepository,
    access: &AccountAccess,
    input: CreateChargeDraftInput,
    ids: &impl IdGenerator,
    clock: &impl Clock,
) -> Result<LocalDraftSaved> {
    require_charges(access)?;
    if !access.allows_offline("CreatePatientCharge") {
        return Err(BillingError::permission_denied(
            "No tienes autorización vigente para crear borradores de cargo.",
        ));
    }

    let validated = validate_create_charge(&input)?;
    let charge_id = ids.new_id().to_string();
    let op_id = repo.record_draft_operation(
        &access.context,
        &charge_id,
        &validated.patient_id,
        validated.appointment_id.as_deref(),
        validated.encounter_id.as_deref(),
        validated.service_id.as_deref(),
        validated.description.as_deref(),
        validated.amount.as_deref(),
        validated.currency.as_deref(),
        validated.adjust_reason.as_deref(),
        0,
        "CreatePatientCharge",
        validated.payload,
        ids,
        clock,
    )?;

    Ok(LocalDraftSaved {
        charge_id,
        operation_id: op_id,
        sync_status: "pending".to_owned(),
    })
}

pub fn update_charge_draft(
    repo: &mut impl BillingRepository,
    access: &AccountAccess,
    input: UpdateChargeDraftInput,
    ids: &impl IdGenerator,
    clock: &impl Clock,
) -> Result<LocalDraftSaved> {
    require_charges(access)?;
    if !access.allows_offline("UpdatePatientCharge") {
        return Err(BillingError::permission_denied(
            "No tienes autorización vigente para editar borradores de cargo.",
        ));
    }
    if input.expected_version < 1 {
        return Err(BillingError::validation(
            "Se requiere una versión aceptada mayor o igual a 1 para editar el borrador.",
        ));
    }

    let charge_id = validate_uuid(&input.charge_id, "Cargo")?;
    let description = input
        .description
        .as_deref()
        .map(|v| validate_non_empty(v, "La descripción"))
        .transpose()?;
    let amount = input
        .amount
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(|v| validate_decimal(v, true, 10, 2))
        .transpose()?;
    let currency = input
        .currency
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(validate_currency)
        .transpose()?;
    let adjust_reason = input
        .adjust_reason
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(str::to_owned);

    if amount.is_some() != currency.is_some() {
        return Err(BillingError::validation(
            "Debes indicar monto y moneda juntos.",
        ));
    }
    if amount.is_some() && adjust_reason.is_none() {
        return Err(BillingError::validation(
            "Indica el motivo del ajuste manual al cambiar el monto.",
        ));
    }
    if amount.is_none() && adjust_reason.is_some() {
        return Err(BillingError::validation(
            "No incluyas motivo de ajuste sin modificar el monto.",
        ));
    }
    if description.is_none() && amount.is_none() {
        return Err(BillingError::validation(
            "Indica una nueva descripción o un nuevo monto para actualizar el borrador.",
        ));
    }

    let mut payload = Map::new();
    if let Some(v) = &description {
        payload.insert("description".into(), Value::String(v.clone()));
    }
    if let Some(v) = &amount {
        payload.insert("amount".into(), Value::String(v.clone()));
    }
    if let Some(v) = &currency {
        payload.insert("currency".into(), Value::String(v.clone()));
    }
    if let Some(v) = &adjust_reason {
        payload.insert("adjustReason".into(), Value::String(v.clone()));
    }

    let fallback_patient_id = input
        .patient_id
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(|v| validate_uuid(v, "Paciente"))
        .transpose()?;
    let patient_id = repo
        .find_local_draft_patient_id(&access.context, &charge_id)?
        .or_else(|| {
            repo.get_local_charge(&access.context, &charge_id)
                .ok()
                .flatten()
                .map(|c| c.patient_id)
        })
        .or(fallback_patient_id)
        .ok_or_else(|| BillingError::new("NOT_FOUND", "Borrador no encontrado en este equipo."))?;

    let op_id = repo.record_draft_operation(
        &access.context,
        &charge_id,
        &patient_id,
        None,
        None,
        None,
        description.as_deref(),
        amount.as_deref(),
        currency.as_deref(),
        adjust_reason.as_deref(),
        input.expected_version,
        "UpdatePatientCharge",
        Value::Object(payload),
        ids,
        clock,
    )?;

    Ok(LocalDraftSaved {
        charge_id,
        operation_id: op_id,
        sync_status: "pending".to_owned(),
    })
}
