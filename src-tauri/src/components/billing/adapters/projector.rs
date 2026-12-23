//! Accepted remote billing projection (`billing` closed audience, §16.1).
use crate::{
    components::sync::{
        adapters::remote_models::{ProjectionId, RemoteState},
        remote::{EntityType, RemoteChange, RemoteProjector},
    },
    shared_kernel::{NightingaleError, Result, id::OperationContext},
};
use rusqlite::{Transaction, params};

pub struct BillingProjector;

fn id(value: &ProjectionId) -> String {
    value.clone().into()
}

fn opt_id(value: &Option<ProjectionId>) -> Option<String> {
    value.as_ref().map(id)
}

fn storage_error(_error: impl std::fmt::Display) -> NightingaleError {
    NightingaleError::internal("proyección local de facturación no disponible")
}

fn key_str(value: &serde_json::Value) -> Result<String> {
    value
        .as_str()
        .map(str::to_owned)
        .ok_or_else(|| NightingaleError::validation("clave remota de facturación inválida"))
}

fn parse_cents(raw: &str) -> Option<i128> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.starts_with('-') || trimmed.starts_with('+') {
        return None;
    }
    let (whole_s, frac_s) = match trimmed.split_once('.') {
        Some((w, f)) => {
            if f.len() > 2 || !f.bytes().all(|b| b.is_ascii_digit()) {
                return None;
            }
            (w, f)
        }
        None => (trimmed, ""),
    };
    if whole_s.is_empty() || !whole_s.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    let whole: i128 = whole_s.parse().ok()?;
    let frac: i128 = match frac_s.len() {
        0 => 0,
        1 => frac_s.parse::<i128>().ok()? * 10,
        2 => frac_s.parse().ok()?,
        _ => return None,
    };
    whole.checked_mul(100)?.checked_add(frac)
}

fn format_cents(cents: i128) -> String {
    let whole = cents / 100;
    let frac = (cents % 100).abs();
    format!("{whole}.{frac:02}")
}

impl RemoteProjector for BillingProjector {
    fn reset(&self, tx: &Transaction, scope: &OperationContext) -> Result<()> {
        for table in ["billing_charges_view", "billing_payments_view"] {
            tx.execute(
                &format!("DELETE FROM {table} WHERE account_id=?1 AND user_id=?2 AND device_id=?3"),
                params![
                    scope.account_id.as_str(),
                    scope.user_id.as_str(),
                    scope.device_id.as_str()
                ],
            )
            .map_err(storage_error)?;
        }
        Ok(())
    }

    fn project(
        &self,
        tx: &Transaction,
        scope: &OperationContext,
        change: &RemoteChange,
    ) -> Result<()> {
        match change {
            RemoteChange::Upsert { state, .. } => match state.as_ref() {
                RemoteState::BillingCharge(v) => {
                    let charge_id = id(&v.charge_id);
                    let existed_before: bool = tx
                        .query_row(
                            "SELECT EXISTS(
                                SELECT 1 FROM billing_charges_view
                                WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND charge_id=?4
                            )",
                            params![
                                scope.account_id.as_str(),
                                scope.user_id.as_str(),
                                scope.device_id.as_str(),
                                charge_id,
                            ],
                            |r| r.get(0),
                        )
                        .map_err(storage_error)?;
                    tx.execute(
                        "INSERT INTO billing_charges_view
                            (account_id,user_id,device_id,charge_id,patient_id,appointment_id,
                             encounter_id,service_id,description,amount,currency,price_source,
                             status,paid_amount,outstanding_amount,balance_state,issued_at,
                             cancelled_at,created_at,version)
                         VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20)
                         ON CONFLICT(account_id,user_id,device_id,charge_id) DO UPDATE SET
                            patient_id=excluded.patient_id,
                            appointment_id=excluded.appointment_id,
                            encounter_id=excluded.encounter_id,
                            service_id=excluded.service_id,
                            description=excluded.description,
                            amount=excluded.amount,
                            currency=excluded.currency,
                            price_source=excluded.price_source,
                            status=excluded.status,
                            paid_amount=excluded.paid_amount,
                            outstanding_amount=excluded.outstanding_amount,
                            balance_state=excluded.balance_state,
                            issued_at=excluded.issued_at,
                            cancelled_at=excluded.cancelled_at,
                            created_at=excluded.created_at,
                            version=excluded.version
                         WHERE excluded.version > billing_charges_view.version",
                        params![
                            scope.account_id.as_str(),
                            scope.user_id.as_str(),
                            scope.device_id.as_str(),
                            charge_id,
                            id(&v.patient_id),
                            opt_id(&v.appointment_id),
                            opt_id(&v.encounter_id),
                            opt_id(&v.service_id),
                            v.description,
                            v.amount,
                            v.currency,
                            v.price_source,
                            v.status,
                            v.balance.paid,
                            v.balance.outstanding,
                            v.balance.state,
                            v.issued_at,
                            v.cancelled_at,
                            v.created_at,
                            v.version,
                        ],
                    )
                    .map_err(storage_error)?;
                    if !existed_before && v.status == "issued" && parse_cents(&v.balance.paid) == Some(0) {
                        let active_amounts: Vec<String> = {
                            let mut stmt = tx
                                .prepare(
                                    "SELECT amount FROM billing_payments_view
                                     WHERE account_id=?1 AND user_id=?2 AND device_id=?3
                                       AND charge_id=?4 AND status='active'",
                                )
                                .map_err(storage_error)?;
                            let rows = stmt
                                .query_map(
                                    params![
                                        scope.account_id.as_str(),
                                        scope.user_id.as_str(),
                                        scope.device_id.as_str(),
                                        charge_id,
                                    ],
                                    |r| r.get(0),
                                )
                                .map_err(storage_error)?;
                            rows.collect::<rusqlite::Result<Vec<_>>>()
                                .map_err(storage_error)?
                        };
                        if !active_amounts.is_empty()
                            && let Some(total_cents) = parse_cents(&v.amount)
                        {
                            let mut sum_cents: i128 = 0;
                            let mut all_valid = true;
                            for raw in &active_amounts {
                                match parse_cents(raw) {
                                    Some(c) => match sum_cents.checked_add(c) {
                                        Some(next) => sum_cents = next,
                                        None => {
                                            all_valid = false;
                                            break;
                                        }
                                    },
                                    None => {
                                        all_valid = false;
                                        break;
                                    }
                                }
                            }
                            if all_valid {
                                let paid_cents = sum_cents.min(total_cents);
                                let outstanding_cents = total_cents - paid_cents;
                                let state = if outstanding_cents == 0 {
                                    "paid"
                                } else if paid_cents == 0 {
                                    "unpaid"
                                } else {
                                    "partially_paid"
                                };
                                tx.execute(
                                    "UPDATE billing_charges_view
                                     SET paid_amount=?5, outstanding_amount=?6, balance_state=?7
                                     WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND charge_id=?4",
                                    params![
                                        scope.account_id.as_str(),
                                        scope.user_id.as_str(),
                                        scope.device_id.as_str(),
                                        charge_id,
                                        format_cents(paid_cents),
                                        format_cents(outstanding_cents),
                                        state,
                                    ],
                                )
                                .map_err(storage_error)?;
                            }
                        }
                    }
                }
                RemoteState::BillingPayment(v) => {
                    tx.execute(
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
                            id(&v.payment_id),
                            id(&v.charge_id),
                            id(&v.patient_id),
                            v.origin,
                            v.amount,
                            v.currency,
                            v.status,
                            v.paid_on,
                            id(&v.registered_by),
                            v.updated_at,
                            v.version,
                        ],
                    )
                    .map_err(storage_error)?;
                }
                _ => {}
            },
            RemoteChange::Remove {
                entity_type,
                key: entity_key,
            } => match entity_type {
                EntityType::BillingCharge => {
                    let charge_id = key_str(entity_key)?;
                    tx.execute(
                        "DELETE FROM billing_charges_view
                         WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND charge_id=?4",
                        params![
                            scope.account_id.as_str(),
                            scope.user_id.as_str(),
                            scope.device_id.as_str(),
                            charge_id
                        ],
                    )
                    .map_err(storage_error)?;
                }
                EntityType::BillingPayment => {
                    let payment_id = key_str(entity_key)?;
                    tx.execute(
                        "DELETE FROM billing_payments_view
                         WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND payment_id=?4",
                        params![
                            scope.account_id.as_str(),
                            scope.user_id.as_str(),
                            scope.device_id.as_str(),
                            payment_id
                        ],
                    )
                    .map_err(storage_error)?;
                }
                _ => {}
            },
        }
        Ok(())
    }
}
