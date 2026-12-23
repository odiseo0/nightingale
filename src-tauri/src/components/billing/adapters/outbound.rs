//! SQLite outbound adapter for accepted billing projections and local draft intentions (D28).
use super::super::{
    application::BillingRepository,
    domain::{
        ApprovalResultView, BillingBalanceView, BillingError, ChargeView, LocalChargeDraftView,
        LocalPaymentView, PaymentView, Result,
    },
};
use crate::{
    components::{
        identity::{
            domain::AccessStatus,
            repository::{AccessStore, SqliteAccessStore},
        },
        sync::{
            adapters::outbound::SqliteOperationStore,
            application::record_operation,
            domain::NewOperation,
        },
    },
    shared_kernel::{
        Clock, IdGenerator,
        id::{OperationContext, OperationId},
    },
};
use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};
use serde_json::Value;

fn storage_error(_: rusqlite::Error) -> BillingError {
    BillingError::internal("datos locales de facturación no disponibles")
}

fn is_review_error(last_error: Option<&str>) -> bool {
    matches!(
        last_error.map(str::trim),
        Some("\"NOT_FOUND\"" | "\"RESULT_EXPIRED\"" | "NOT_FOUND" | "RESULT_EXPIRED")
    )
}

fn is_attention_status(status: &str) -> bool {
    matches!(status, "conflict" | "rejected" | "review_required")
}

pub struct SqliteBillingRepository<'a> {
    pub connection: &'a mut Connection,
}

impl SqliteBillingRepository<'_> {
    pub fn list_accepted_charges(
        &self,
        scope: &OperationContext,
        patient_id: Option<&str>,
    ) -> Result<Vec<ChargeView>> {
        let mut stmt = self
            .connection
            .prepare(
                "SELECT charge_id,patient_id,appointment_id,encounter_id,service_id,description,
                        amount,currency,price_source,status,paid_amount,outstanding_amount,
                        balance_state,issued_at,cancelled_at,created_at,version
                 FROM billing_charges_view
                 WHERE account_id=?1 AND user_id=?2 AND device_id=?3
                   AND (?4 IS NULL OR patient_id=?4)
                 ORDER BY created_at DESC, charge_id DESC",
            )
            .map_err(storage_error)?;
        let rows = stmt
            .query_map(
                params![
                    scope.account_id.as_str(),
                    scope.user_id.as_str(),
                    scope.device_id.as_str(),
                    patient_id
                ],
                |r| {
                    Ok(ChargeView {
                        charge_id: r.get(0)?,
                        patient_id: r.get(1)?,
                        appointment_id: r.get(2)?,
                        encounter_id: r.get(3)?,
                        service_id: r.get(4)?,
                        description: r.get(5)?,
                        amount: r.get(6)?,
                        currency: r.get(7)?,
                        price_source: r.get(8)?,
                        status: r.get(9)?,
                        balance: BillingBalanceView {
                            paid: r.get(10)?,
                            outstanding: r.get(11)?,
                            state: r.get(12)?,
                        },
                        issued_at: r.get(13)?,
                        cancelled_at: r.get(14)?,
                        created_at: r.get(15)?,
                        version: r.get(16)?,
                    })
                },
            )
            .map_err(storage_error)?;
        rows.collect::<rusqlite::Result<Vec<_>>>()
            .map_err(storage_error)
    }

    pub fn list_local_drafts(
        &self,
        scope: &OperationContext,
        patient_id: Option<&str>,
    ) -> Result<Vec<LocalChargeDraftView>> {
        let mut stmt = self
            .connection
            .prepare(
                "SELECT charge_id,operation_id,patient_id,appointment_id,encounter_id,service_id,
                        description,amount,currency,adjust_reason,expected_version,action,updated_at
                 FROM billing_charges_local
                 WHERE account_id=?1 AND user_id=?2 AND device_id=?3
                   AND (?4 IS NULL OR patient_id=?4)
                 ORDER BY updated_at DESC, operation_id DESC",
            )
            .map_err(storage_error)?;
        let rows = stmt
            .query_map(
                params![
                    scope.account_id.as_str(),
                    scope.user_id.as_str(),
                    scope.device_id.as_str(),
                    patient_id
                ],
                |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, String>(2)?,
                        r.get::<_, Option<String>>(3)?,
                        r.get::<_, Option<String>>(4)?,
                        r.get::<_, Option<String>>(5)?,
                        r.get::<_, Option<String>>(6)?,
                        r.get::<_, Option<String>>(7)?,
                        r.get::<_, Option<String>>(8)?,
                        r.get::<_, Option<String>>(9)?,
                        r.get::<_, i64>(10)?,
                        r.get::<_, String>(11)?,
                        r.get::<_, i64>(12)?,
                    ))
                },
            )
            .map_err(storage_error)?
            .collect::<rusqlite::Result<Vec<_>>>()
            .map_err(storage_error)?;

        let mut by_charge: std::collections::HashMap<String, LocalChargeDraftView> =
            std::collections::HashMap::new();
        let mut order: Vec<String> = Vec::new();
        for (
            charge_id,
            operation_id,
            patient_id,
            appointment_id,
            encounter_id,
            service_id,
            description,
            amount,
            currency,
            adjust_reason,
            expected_version,
            action,
            updated_at,
        ) in rows
        {
            let mut sync_status = "review_required".to_owned();
            let mut accepted_version = None;
            let mut review_code = None;
            if let Ok(op_id) = OperationId::try_from(operation_id.clone())
                && let Some(result) =
                    SqliteOperationStore.operation_result(self.connection, scope, &op_id)?
            {
                sync_status = if result.review_code.is_some() {
                    "review_required".to_owned()
                } else {
                    result.status.as_str().to_owned()
                };
                accepted_version = result
                    .result
                    .as_ref()
                    .and_then(|v| v.get("entityVersion"))
                    .and_then(Value::as_i64);
                review_code = result
                    .result
                    .as_ref()
                    .and_then(|v| v.get("error"))
                    .and_then(|v| v.get("code"))
                    .and_then(Value::as_str)
                    .map(str::to_owned);
                if let Some(code) = result.review_code {
                    review_code = serde_json::to_value(code)
                        .ok()
                        .and_then(|v| v.as_str().map(str::to_owned));
                }
            }
            if let Some(existing) = by_charge.get_mut(&charge_id) {
                // Rows arrive newest-first; fill omitted fields from earlier local rows.
                if existing.appointment_id.is_none() {
                    existing.appointment_id = appointment_id;
                }
                if existing.encounter_id.is_none() {
                    existing.encounter_id = encounter_id;
                }
                if existing.service_id.is_none() {
                    existing.service_id = service_id;
                }
                if existing.description.is_none() {
                    existing.description = description;
                }
                if existing.amount.is_none() {
                    existing.amount = amount;
                }
                if existing.currency.is_none() {
                    existing.currency = currency;
                }
                if existing.adjust_reason.is_none() {
                    existing.adjust_reason = adjust_reason;
                }
                if existing.accepted_version.is_none() {
                    existing.accepted_version = accepted_version;
                }
                if is_attention_status(&sync_status) {
                    existing.sync_status = sync_status;
                    existing.operation_id = operation_id;
                    existing.review_code = review_code.or(existing.review_code.take());
                    existing.next_expected_version = existing
                        .accepted_version
                        .unwrap_or_else(|| expected_version.max(1));
                } else if existing.review_code.is_none() && review_code.is_some() {
                    existing.review_code = review_code;
                }
            } else {
                let next_expected_version = if sync_status == "accepted" {
                    accepted_version.unwrap_or_else(|| expected_version + 1).max(1)
                } else if matches!(
                    sync_status.as_str(),
                    "pending" | "in_flight" | "unknown" | "retryable"
                ) {
                    (expected_version + 1).max(1)
                } else {
                    accepted_version.unwrap_or_else(|| expected_version.max(1))
                };
                order.push(charge_id.clone());
                by_charge.insert(
                    charge_id.clone(),
                    LocalChargeDraftView {
                        charge_id,
                        operation_id,
                        patient_id,
                        appointment_id,
                        encounter_id,
                        service_id,
                        description,
                        amount,
                        currency,
                        adjust_reason,
                        expected_version,
                        next_expected_version,
                        action,
                        sync_status,
                        accepted_version,
                        review_code,
                        updated_at,
                    },
                );
            }
        }

        let mut out = Vec::new();
        for id in order {
            let Some(mut draft) = by_charge.remove(&id) else {
                continue;
            };
            // Keep accepted drafts visible offline while still draft (API never projects drafts
            // into change_log/snapshots). Hide accepted rows once the charge is issued/cancelled
            // remotely, while keeping failed/conflict rows visible for user review.
            if draft.sync_status == "accepted" {
                let projected_final: bool = self
                    .connection
                    .query_row(
                        "SELECT EXISTS(
                            SELECT 1 FROM billing_charges_view
                            WHERE account_id=?1 AND user_id=?2 AND device_id=?3
                              AND charge_id=?4 AND status IN ('issued', 'cancelled')
                        )",
                        params![
                            scope.account_id.as_str(),
                            scope.user_id.as_str(),
                            scope.device_id.as_str(),
                            draft.charge_id
                        ],
                        |r| r.get(0),
                    )
                    .map_err(storage_error)?;
                if projected_final {
                    continue;
                }
                if let Some(v) = draft.accepted_version {
                    draft.next_expected_version = v.max(1);
                }
            }
            out.push(draft);
        }
        Ok(out)
    }

    pub fn get_local_charge(
        &self,
        scope: &OperationContext,
        charge_id: &str,
    ) -> Result<Option<ChargeView>> {
        self.connection
            .query_row(
                "SELECT charge_id,patient_id,appointment_id,encounter_id,service_id,description,
                        amount,currency,price_source,status,paid_amount,outstanding_amount,
                        balance_state,issued_at,cancelled_at,created_at,version
                 FROM billing_charges_view
                 WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND charge_id=?4",
                params![
                    scope.account_id.as_str(),
                    scope.user_id.as_str(),
                    scope.device_id.as_str(),
                    charge_id
                ],
                |r| {
                    Ok(ChargeView {
                        charge_id: r.get(0)?,
                        patient_id: r.get(1)?,
                        appointment_id: r.get(2)?,
                        encounter_id: r.get(3)?,
                        service_id: r.get(4)?,
                        description: r.get(5)?,
                        amount: r.get(6)?,
                        currency: r.get(7)?,
                        price_source: r.get(8)?,
                        status: r.get(9)?,
                        balance: BillingBalanceView {
                            paid: r.get(10)?,
                            outstanding: r.get(11)?,
                            state: r.get(12)?,
                        },
                        issued_at: r.get(13)?,
                        cancelled_at: r.get(14)?,
                        created_at: r.get(15)?,
                        version: r.get(16)?,
                    })
                },
            )
            .optional()
            .map_err(storage_error)
    }

    pub fn list_local_payments(
        &self,
        scope: &OperationContext,
        charge_id: Option<&str>,
    ) -> Result<Vec<LocalPaymentView>> {
        let mut stmt = self
            .connection
            .prepare(
                "SELECT payment_id,charge_id,patient_id,origin,amount,currency,status,
                        paid_on,registered_by,updated_at,version
                 FROM billing_payments_view
                 WHERE account_id=?1 AND user_id=?2 AND device_id=?3
                   AND (?4 IS NULL OR charge_id=?4)
                 ORDER BY paid_on DESC, updated_at DESC, payment_id DESC",
            )
            .map_err(storage_error)?;
        let rows = stmt
            .query_map(
                params![
                    scope.account_id.as_str(),
                    scope.user_id.as_str(),
                    scope.device_id.as_str(),
                    charge_id
                ],
                |r| {
                    Ok(LocalPaymentView {
                        payment_id: r.get(0)?,
                        charge_id: r.get(1)?,
                        patient_id: r.get(2)?,
                        origin: r.get(3)?,
                        amount: r.get(4)?,
                        currency: r.get(5)?,
                        status: r.get(6)?,
                        paid_on: r.get(7)?,
                        registered_by: r.get(8)?,
                        updated_at: r.get(9)?,
                        version: r.get(10)?,
                    })
                },
            )
            .map_err(storage_error)?;
        rows.collect::<rusqlite::Result<Vec<_>>>()
            .map_err(storage_error)
    }

    /// Updates local accepted projections immediately after a confirmed REST payment/annulment
    /// so offline views do not stay stale (API REST payment routes do not emit change_log deltas).
    pub fn apply_confirmed_payment(
        &mut self,
        scope: &OperationContext,
        payment: &PaymentView,
    ) -> Result<()> {
        let tx = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(storage_error)?;
        let affected = tx
            .execute(
                "INSERT INTO billing_payments_view
                    (account_id,user_id,device_id,payment_id,charge_id,patient_id,origin,
                     amount,currency,status,paid_on,registered_by,updated_at,version)
                 VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14)
                 ON CONFLICT(account_id,user_id,device_id,payment_id) DO UPDATE SET
                    charge_id=excluded.charge_id,
                    patient_id=excluded.patient_id,
                    origin=excluded.origin,
                    amount=excluded.amount,
                    currency=excluded.currency,
                    status=excluded.status,
                    paid_on=excluded.paid_on,
                    registered_by=excluded.registered_by,
                    updated_at=excluded.updated_at,
                    version=excluded.version
                 WHERE excluded.version >= billing_payments_view.version",
                params![
                    scope.account_id.as_str(),
                    scope.user_id.as_str(),
                    scope.device_id.as_str(),
                    payment.payment_id,
                    payment.charge_id,
                    payment.patient_id,
                    payment.origin,
                    payment.amount,
                    payment.currency,
                    payment.status,
                    payment.paid_on,
                    payment.registered_by,
                    payment.updated_at,
                    payment.version,
                ],
            )
            .map_err(storage_error)?;
        if affected > 0
            && let Some(balance) = &payment.balance
        {
            tx.execute(
                "UPDATE billing_charges_view
                 SET paid_amount=?5, outstanding_amount=?6, balance_state=?7
                 WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND charge_id=?4",
                params![
                    scope.account_id.as_str(),
                    scope.user_id.as_str(),
                    scope.device_id.as_str(),
                    payment.charge_id,
                    balance.paid,
                    balance.outstanding,
                    balance.state,
                ],
            )
            .map_err(storage_error)?;
        }
        tx.commit().map_err(storage_error)?;
        Ok(())
    }

    /// Updates local accepted projections immediately after a confirmed REST report approval
    /// (API approval route does not emit change_log deltas, §16.2).
    pub fn apply_confirmed_approval(
        &mut self,
        scope: &OperationContext,
        approval: &ApprovalResultView,
    ) -> Result<()> {
        let tx = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(storage_error)?;
        let affected = tx
            .execute(
                "INSERT INTO billing_payments_view
                    (account_id,user_id,device_id,payment_id,charge_id,patient_id,origin,
                     amount,currency,status,paid_on,registered_by,updated_at,version)
                 VALUES (?1,?2,?3,?4,?5,?6,'patient_report',?7,?8,?9,?10,?11,?12,?13)
                 ON CONFLICT(account_id,user_id,device_id,payment_id) DO UPDATE SET
                    charge_id=excluded.charge_id,
                    patient_id=excluded.patient_id,
                    origin=excluded.origin,
                    amount=excluded.amount,
                    currency=excluded.currency,
                    status=excluded.status,
                    paid_on=excluded.paid_on,
                    registered_by=excluded.registered_by,
                    updated_at=excluded.updated_at,
                    version=excluded.version
                 WHERE excluded.version >= billing_payments_view.version",
                params![
                    scope.account_id.as_str(),
                    scope.user_id.as_str(),
                    scope.device_id.as_str(),
                    approval.payment_id,
                    approval.charge_id,
                    approval.patient_id,
                    approval.amount,
                    approval.currency,
                    approval.status,
                    approval.paid_on,
                    approval.registered_by,
                    approval.updated_at,
                    approval.version,
                ],
            )
            .map_err(storage_error)?;
        if affected > 0 {
            tx.execute(
                "UPDATE billing_charges_view
                 SET paid_amount=?5, outstanding_amount=?6, balance_state=?7
                 WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND charge_id=?4",
                params![
                    scope.account_id.as_str(),
                    scope.user_id.as_str(),
                    scope.device_id.as_str(),
                    approval.charge_id,
                    approval.balance.paid,
                    approval.balance.outstanding,
                    approval.balance.state,
                ],
            )
            .map_err(storage_error)?;
        }
        tx.commit().map_err(storage_error)?;
        Ok(())
    }

    /// Retires accepted local draft intention rows once an online `IssuePatientCharge`
    /// or `CancelPatientCharge` has been accepted for the charge. Never touches `sync_outbox`.
    pub fn retire_accepted_local_draft(
        &mut self,
        scope: &OperationContext,
        charge_id: &str,
    ) -> Result<usize> {
        let deleted = self
            .connection
            .execute(
                "DELETE FROM billing_charges_local
                 WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND charge_id=?4
                   AND operation_id IN (
                       SELECT operation_id FROM sync_outbox
                       WHERE account_id=?1 AND user_id=?2 AND device_id=?3
                         AND status='accepted'
                   )",
                params![
                    scope.account_id.as_str(),
                    scope.user_id.as_str(),
                    scope.device_id.as_str(),
                    charge_id
                ],
            )
            .map_err(storage_error)?;
        Ok(deleted)
    }

    /// Discards local draft intention rows in `billing_charges_local` starting at the
    /// earliest row requiring attention. Rejects discarding accepted-only or actively
    /// pending chains, and never deletes from the immutable `sync_outbox`.
    pub fn discard_local_draft(
        &mut self,
        scope: &OperationContext,
        charge_id: &str,
    ) -> Result<bool> {
        let tx = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(storage_error)?;
        let chain_ops: Vec<String> = {
            let mut stmt = tx
                .prepare(
                    "SELECT operation_id FROM billing_charges_local
                     WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND charge_id=?4
                     ORDER BY updated_at ASC, operation_id ASC",
                )
                .map_err(storage_error)?;
            let mapped = stmt
                .query_map(
                    params![
                        scope.account_id.as_str(),
                        scope.user_id.as_str(),
                        scope.device_id.as_str(),
                        charge_id
                    ],
                    |r| r.get(0),
                )
                .map_err(storage_error)?;
            mapped
                .collect::<rusqlite::Result<Vec<_>>>()
                .map_err(storage_error)?
        };
        if chain_ops.is_empty() {
            tx.commit().map_err(storage_error)?;
            return Ok(false);
        }

        let mut states: Vec<(String, bool, bool)> = Vec::with_capacity(chain_ops.len());
        for op_id in chain_ops {
            let outbox_state: Option<(String, Option<String>, Option<i64>)> = tx
                .query_row(
                    "SELECT status, last_error, permission_epoch FROM sync_outbox
                     WHERE operation_id=?1 AND account_id=?2 AND user_id=?3 AND device_id=?4",
                    params![
                        op_id,
                        scope.account_id.as_str(),
                        scope.user_id.as_str(),
                        scope.device_id.as_str(),
                    ],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
                )
                .optional()
                .map_err(storage_error)?;
            let (active_in_flight, attention) = match outbox_state {
                Some((status, last_error, op_epoch)) => {
                    let accepted = status == "accepted";
                    let same_epoch = op_epoch == Some(scope.permission_epoch);
                    let active = same_epoch
                        && matches!(
                            status.as_str(),
                            "pending" | "in_flight" | "unknown" | "retryable"
                        )
                        && !is_review_error(last_error.as_deref());
                    (active, !accepted && !active)
                }
                None => (false, true),
            };
            states.push((op_id, active_in_flight, attention));
        }

        let Some(first_attention) = states.iter().position(|(_, _, attention)| *attention) else {
            return Err(BillingError::validation(
                "Solo se pueden descartar borradores locales que requieren atención.",
            ));
        };
        if states[..first_attention]
            .iter()
            .any(|(_, active_in_flight, _)| *active_in_flight)
        {
            return Err(BillingError::validation(
                "El borrador tiene operaciones pendientes previas y no puede descartarse todavía.",
            ));
        }

        let mut deleted = 0usize;
        for (op_id, _, _) in &states[first_attention..] {
            deleted += tx
                .execute(
                    "DELETE FROM billing_charges_local
                     WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND charge_id=?4
                       AND operation_id=?5",
                    params![
                        scope.account_id.as_str(),
                        scope.user_id.as_str(),
                        scope.device_id.as_str(),
                        charge_id,
                        op_id
                    ],
                )
                .map_err(storage_error)?;
        }
        tx.commit().map_err(storage_error)?;
        Ok(deleted > 0)
    }

    pub fn find_local_draft_patient_id(
        &self,
        scope: &OperationContext,
        charge_id: &str,
    ) -> Result<Option<String>> {
        self.connection
            .query_row(
                "SELECT patient_id FROM billing_charges_local
                 WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND charge_id=?4
                 ORDER BY updated_at DESC, operation_id DESC LIMIT 1",
                params![
                    scope.account_id.as_str(),
                    scope.user_id.as_str(),
                    scope.device_id.as_str(),
                    charge_id
                ],
                |r| r.get(0),
            )
            .optional()
            .map_err(storage_error)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn record_draft_operation(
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
    ) -> Result<String> {
        let tx = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(storage_error)?;

        let current_access = SqliteAccessStore
            .access(&tx, &scope.account_id, &scope.user_id, &scope.device_id)
            .map_err(|e| BillingError::internal(e.message))?
            .ok_or_else(|| BillingError::permission_denied("No hay autorización local vigente."))?;
        if current_access.status != AccessStatus::Active
            || !current_access.can_manage_billing_charges()
            || !current_access.allows_offline(action)
            || current_access.context.permission_epoch != scope.permission_epoch
        {
            return Err(BillingError::permission_denied(
                "Tus permisos cambiaron. Actualiza la vista antes de guardar el borrador.",
            ));
        }

        let accepted_status: Option<String> = tx
            .query_row(
                "SELECT status FROM billing_charges_view
                 WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND charge_id=?4",
                params![
                    scope.account_id.as_str(),
                    scope.user_id.as_str(),
                    scope.device_id.as_str(),
                    charge_id
                ],
                |r| r.get(0),
            )
            .optional()
            .map_err(storage_error)?;
        if matches!(accepted_status.as_deref(), Some("issued" | "cancelled")) {
            return Err(BillingError::new(
                "CHARGE_NOT_DRAFT",
                "El cargo ya fue emitido o cancelado y no admite edición.",
            ));
        }

        let mut depends_on = Vec::new();
        let mut effective_expected_version = expected_version;
        let chain_rows: Vec<(String, i64)> = {
            let mut stmt = tx
                .prepare(
                    "SELECT operation_id, expected_version FROM billing_charges_local
                     WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND charge_id=?4
                     ORDER BY updated_at ASC, operation_id ASC",
                )
                .map_err(storage_error)?;
            let mapped = stmt
                .query_map(
                    params![
                        scope.account_id.as_str(),
                        scope.user_id.as_str(),
                        scope.device_id.as_str(),
                        charge_id
                    ],
                    |r| Ok((r.get(0)?, r.get(1)?)),
                )
                .map_err(storage_error)?;
            mapped
                .collect::<rusqlite::Result<Vec<_>>>()
                .map_err(storage_error)?
        };
        let last_idx = chain_rows.len().saturating_sub(1);
        for (idx, (prev_op, prev_expected_version)) in chain_rows.into_iter().enumerate() {
            // Query sync_outbox directly without filtering by permission_epoch so epoch
            // bumps never drop causal dependencies on still-pending operations.
            let outbox_state: Option<(String, Option<String>, Option<i64>)> = tx
                .query_row(
                    "SELECT status, last_error, permission_epoch FROM sync_outbox
                     WHERE operation_id=?1 AND account_id=?2 AND user_id=?3 AND device_id=?4",
                    params![
                        prev_op,
                        scope.account_id.as_str(),
                        scope.user_id.as_str(),
                        scope.device_id.as_str(),
                    ],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
                )
                .optional()
                .map_err(storage_error)?;
            match outbox_state {
                None => {
                    return Err(BillingError::new(
                        "DEPENDENCY_FAILED",
                        "Revisa o descarta primero el borrador pendiente anterior antes de editarlo nuevamente.",
                    ));
                }
                Some((status, last_error, op_epoch)) => {
                    if status != "accepted" {
                        if matches!(status.as_str(), "conflict" | "rejected")
                            || is_review_error(last_error.as_deref())
                            || op_epoch != Some(scope.permission_epoch)
                        {
                            return Err(BillingError::new(
                                "DEPENDENCY_FAILED",
                                "Revisa o resuelve primero el borrador pendiente anterior antes de editarlo nuevamente.",
                            ));
                        }
                        if idx == last_idx
                            && let Ok(prev_id) = OperationId::try_from(prev_op)
                        {
                            depends_on.push(prev_id);
                            if action == "UpdatePatientCharge" {
                                let chained = (prev_expected_version + 1).max(1);
                                if effective_expected_version < chained {
                                    effective_expected_version = chained;
                                }
                            }
                        }
                    }
                }
            }
        }

        let now = clock
            .now()
            .duration_since(std::time::UNIX_EPOCH)
            .ok()
            .and_then(|d| i64::try_from(d.as_millis()).ok())
            .ok_or_else(|| BillingError::internal("reloj local inválido"))?;

        let op_id = record_operation(
            &tx,
            &SqliteOperationStore,
            ids,
            clock,
            NewOperation {
                context: scope.clone(),
                depends_on,
                action: action.to_owned(),
                entity_type: "billing_charge".to_owned(),
                entity_key: serde_json::json!(charge_id),
                expected_version: effective_expected_version,
                payload,
                occurred_at_local: None,
            },
        )?;

        tx.execute(
            "INSERT INTO billing_charges_local
                (account_id,user_id,device_id,charge_id,operation_id,patient_id,appointment_id,
                 encounter_id,service_id,description,amount,currency,adjust_reason,expected_version,
                 action,created_at,updated_at)
             VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?16)",
            params![
                scope.account_id.as_str(),
                scope.user_id.as_str(),
                scope.device_id.as_str(),
                charge_id,
                op_id.to_string(),
                patient_id,
                appointment_id,
                encounter_id,
                service_id,
                description,
                amount,
                currency,
                adjust_reason,
                effective_expected_version,
                action,
                now
            ],
        )
        .map_err(storage_error)?;

        tx.commit().map_err(storage_error)?;
        Ok(op_id.to_string())
    }
}

impl BillingRepository for SqliteBillingRepository<'_> {
    fn find_local_draft_patient_id(
        &self,
        scope: &OperationContext,
        charge_id: &str,
    ) -> Result<Option<String>> {
        SqliteBillingRepository::find_local_draft_patient_id(self, scope, charge_id)
    }

    fn get_local_charge(
        &self,
        scope: &OperationContext,
        charge_id: &str,
    ) -> Result<Option<ChargeView>> {
        SqliteBillingRepository::get_local_charge(self, scope, charge_id)
    }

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
    ) -> Result<String> {
        SqliteBillingRepository::record_draft_operation(
            self,
            scope,
            charge_id,
            patient_id,
            appointment_id,
            encounter_id,
            service_id,
            description,
            amount,
            currency,
            adjust_reason,
            expected_version,
            action,
            payload,
            ids,
            clock,
        )
    }
}
