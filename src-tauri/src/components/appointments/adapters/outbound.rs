//! SQLite read access to the accepted appointment occupancy projection.
use super::super::application::{OccupancyInterval, ScheduleOccupancyQuery};
use super::super::domain::Snapshots;
use crate::shared_kernel::{NightingaleError, Result, id::OperationContext};
use jiff::Timestamp;
use rusqlite::{Connection, Transaction, params};
use std::str::FromStr;

fn storage_error(_: rusqlite::Error) -> NightingaleError {
    NightingaleError::internal("datos locales de ocupación no disponibles")
}

/// Scope-bound read-only occupancy query. It exposes no SQL to consumers and
/// never writes: intentions and accepted views have distinct writers.
pub struct SqliteScheduleOccupancyQuery<'a> {
    pub connection: &'a Connection,
    pub scope: &'a OperationContext,
}

impl ScheduleOccupancyQuery for SqliteScheduleOccupancyQuery<'_> {
    fn list_occupancy(
        &self,
        professional_id: &str,
        from: Timestamp,
        until: Timestamp,
    ) -> Result<Vec<OccupancyInterval>> {
        let mut intervals = self.list_accepted_occupancy(professional_id, from, until)?;
        self.add_provisional_occupancy(professional_id, from, until, &mut intervals)?;

        Ok(intervals)
    }
}

impl SqliteScheduleOccupancyQuery<'_> {
    fn list_accepted_occupancy(
        &self,
        professional_id: &str,
        from: Timestamp,
        until: Timestamp,
    ) -> Result<Vec<OccupancyInterval>> {
        let mut query = self
            .connection
            .prepare(
                "SELECT appointment_id,starts_at,ends_at,status FROM appointment_occupancy_view \
                 WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND professional_id=?4",
            )
            .map_err(storage_error)?;
        let rows = query
            .query_map(
                params![
                    self.scope.account_id.as_str(),
                    self.scope.user_id.as_str(),
                    self.scope.device_id.as_str(),
                    professional_id
                ],
                |row| {
                    Ok((
                        row.get::<_, String>(0)?,
                        row.get::<_, String>(1)?,
                        row.get::<_, String>(2)?,
                        row.get::<_, String>(3)?,
                    ))
                },
            )
            .map_err(storage_error)?
            .collect::<rusqlite::Result<Vec<_>>>()
            .map_err(storage_error)?;

        let mut intervals = rows
            .iter()
            .filter_map(|(id, starts, ends, status)| {
                let starts_at = match Timestamp::from_str(starts) {
                    Ok(ts) => ts,
                    Err(_) => {
                        return Some(Err(NightingaleError::internal(
                            "ocupación local con instante inválido",
                        )));
                    }
                };
                let ends_at = match Timestamp::from_str(ends) {
                    Ok(ts) => ts,
                    Err(_) => {
                        return Some(Err(NightingaleError::internal(
                            "ocupación local con instante inválido",
                        )));
                    }
                };
                if starts_at < until && ends_at > from {
                    Some(OccupancyInterval::new(
                        id.clone(),
                        starts_at,
                        ends_at,
                        status,
                    ))
                } else {
                    None
                }
            })
            .collect::<Result<Vec<_>>>()?;
        intervals.sort_by(|a, b| {
            a.starts_at
                .cmp(&b.starts_at)
                .then_with(|| a.appointment_id.cmp(&b.appointment_id))
        });
        Ok(intervals)
    }

    /// Provisional occupancy from local appointment intentions: a pending
    /// appointment blocks locally and a provisional cancellation frees the
    /// slot. Intentions whose operations are rejected or in conflict cannot
    /// anchor anything and are excluded; the accepted projection wins when
    /// both exist.
    fn add_provisional_occupancy(
        &self,
        professional_id: &str,
        from: Timestamp,
        until: Timestamp,
        accepted: &mut Vec<OccupancyInterval>,
    ) -> Result<()> {
        use std::collections::BTreeMap;

        let store = crate::components::sync::adapters::outbound::SqliteOperationStore;

        let mut by_appointment: BTreeMap<String, Vec<LocalChange>> = BTreeMap::new();

        for change in read_local_changes(self.connection, self.scope).map_err(storage_error)? {
            by_appointment
                .entry(change.appointment_id.clone())
                .or_default()
                .push(change);
        }

        for (appointment_id, changes) in by_appointment {
            if accepted
                .iter()
                .any(|interval| interval.appointment_id == appointment_id)
            {
                continue;
            }

            let mut blocked = false;

            for change in &changes {
                let result = store
                    .operation_result(
                        self.connection,
                        self.scope,
                        &crate::shared_kernel::id::OperationId::try_from(
                            change.operation_id.clone(),
                        )
                        .map_err(|_| NightingaleError::internal("operación local inválida"))?,
                    )
                    .map_err(|_| {
                        NightingaleError::internal("resultado de operación no disponible")
                    })?;

                if let Some(result) = result {
                    let status = result.status.as_str();
                    let review = result
                        .review_code
                        .map(|code| serde_json::to_string(&code).unwrap_or_default());

                    if status == "conflict" || status == "rejected" || review.is_some() {
                        blocked = true;
                        break;
                    }
                }
            }

            if blocked {
                continue;
            }

            // The latest draft at the local level defines the provisional status.
            let Some(latest) = changes.last() else {
                continue;
            };
            let Ok(draft) = serde_json::from_str::<serde_json::Value>(&latest.draft) else {
                continue;
            };
            let (Some(professional), Some(starts), Some(ends), Some(status)) = (
                draft
                    .get("professionalId")
                    .and_then(serde_json::Value::as_str),
                draft.get("startsAt").and_then(serde_json::Value::as_str),
                draft.get("endsAt").and_then(serde_json::Value::as_str),
                draft.get("status").and_then(serde_json::Value::as_str),
            ) else {
                continue;
            };

            if professional != professional_id {
                continue;
            }

            let Ok(starts_at) = Timestamp::from_str(starts) else {
                continue;
            };
            let Ok(ends_at) = Timestamp::from_str(ends) else {
                continue;
            };

            if starts_at >= until || ends_at <= from {
                continue;
            }

            // OccupancyInterval rejects unoccupied states:
            // A provisional cancellation frees up the unoccupied slot.
            if let Ok(interval) = OccupancyInterval::new(appointment_id, starts_at, ends_at, status)
            {
                accepted.push(interval);
            }
        }

        accepted.sort_by(|a, b| {
            a.starts_at
                .cmp(&b.starts_at)
                .then_with(|| a.appointment_id.cmp(&b.appointment_id))
        });

        Ok(())
    }
}

/// Accepted appointment row of `appointment_view`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AppointmentRecord {
    pub appointment_id: String,
    pub patient_id: String,
    pub professional_id: String,
    pub service_id: String,
    pub responsible_contact_id: Option<String>,
    pub starts_at: String,
    pub ends_at: String,
    pub status: String,
    pub confirmed_at: Option<String>,
    pub arrival_status: String,
    pub arrived_at: Option<String>,
    pub consultation_started_at: Option<String>,
    pub checked_out_at: Option<String>,
    pub snapshots: Snapshots,
    pub booking_reason: Option<String>,
    pub created_at: Option<String>,
    pub updated_at: Option<String>,
    pub version: i64,
}

/// One accepted history entry of `appointment_history_view`.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppointmentHistoryRecord {
    pub appointment_id: String,
    pub version: i64,
    pub action: String,
    pub actor_kind: String,
    pub actor_user_id: Option<String>,
    pub actor_contact_person_id: Option<String>,
    pub change_reason: Option<String>,
    pub changed_at: String,
    pub starts_at: String,
    pub ends_at: String,
    pub status: String,
    pub confirmed_at: Option<String>,
    pub arrival_status: String,
    pub arrived_at: Option<String>,
    pub consultation_started_at: Option<String>,
    pub checked_out_at: Option<String>,
    pub snapshots: Snapshots,
}

/// A local appointment intention of `appointment_local`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LocalChange {
    pub operation_id: String,
    pub appointment_id: String,
    pub action: String,
    pub expected_version: i64,
    pub base_operation_id: Option<String>,
    pub depends_on: String,
    pub payload: String,
    pub draft: String,
    pub created_at: i64,
}

const SNAPSHOT_COLUMNS: &str = "service_name_snapshot,offered_duration_minutes_snapshot,professional_name_snapshot,location_name_snapshot,location_address_snapshot,location_country_snapshot,location_state_snapshot,location_city_snapshot,time_zone_snapshot";

fn snapshots_from(row: &rusqlite::Row<'_>, offset: usize) -> rusqlite::Result<Snapshots> {
    Ok(Snapshots {
        service_name: row.get(offset)?,
        offered_duration_minutes: row.get(offset + 1)?,
        professional_name: row.get(offset + 2)?,
        location_name: row.get(offset + 3)?,
        location_address: row.get(offset + 4)?,
        location_country: row.get(offset + 5)?,
        location_state: row.get(offset + 6)?,
        location_city: row.get(offset + 7)?,
        time_zone: row.get(offset + 8)?,
    })
}

pub fn save_appointment(
    tx: &Transaction,
    scope: &OperationContext,
    record: &AppointmentRecord,
) -> rusqlite::Result<()> {
    tx.execute(
        &format!("INSERT INTO appointment_view (account_id,user_id,device_id,appointment_id,patient_id,professional_id,service_id,responsible_contact_id,starts_at,ends_at,status,confirmed_at,arrival_status,arrived_at,consultation_started_at,checked_out_at,{SNAPSHOT_COLUMNS},created_at,updated_at,version) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,?21,?22,?23,?24,?25,?26,?27,?28) ON CONFLICT(account_id,user_id,device_id,appointment_id) DO UPDATE SET patient_id=?5,professional_id=?6,service_id=?7,responsible_contact_id=?8,starts_at=?9,ends_at=?10,status=?11,confirmed_at=?12,arrival_status=?13,arrived_at=?14,consultation_started_at=?15,checked_out_at=?16,service_name_snapshot=?17,offered_duration_minutes_snapshot=?18,professional_name_snapshot=?19,location_name_snapshot=?20,location_address_snapshot=?21,location_country_snapshot=?22,location_state_snapshot=?23,location_city_snapshot=?24,time_zone_snapshot=?25,created_at=?26,updated_at=?27,version=?28"),
        rusqlite::params![
            scope.account_id.as_str(),
            scope.user_id.as_str(),
            scope.device_id.as_str(),
            record.appointment_id,
            record.patient_id,
            record.professional_id,
            record.service_id,
            record.responsible_contact_id,
            record.starts_at,
            record.ends_at,
            record.status,
            record.confirmed_at,
            record.arrival_status,
            record.arrived_at,
            record.consultation_started_at,
            record.checked_out_at,
            record.snapshots.service_name,
            record.snapshots.offered_duration_minutes,
            record.snapshots.professional_name,
            record.snapshots.location_name,
            record.snapshots.location_address,
            record.snapshots.location_country,
            record.snapshots.location_state,
            record.snapshots.location_city,
            record.snapshots.time_zone,
            record.created_at,
            record.updated_at,
            record.version,
        ],
    )?;

    Ok(())
}

fn appointment_record_from_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<AppointmentRecord> {
    Ok(AppointmentRecord {
        appointment_id: row.get(0)?,
        patient_id: row.get(1)?,
        professional_id: row.get(2)?,
        service_id: row.get(3)?,
        responsible_contact_id: row.get(4)?,
        starts_at: row.get(5)?,
        ends_at: row.get(6)?,
        status: row.get(7)?,
        confirmed_at: row.get(8)?,
        arrival_status: row.get(9)?,
        arrived_at: row.get(10)?,
        consultation_started_at: row.get(11)?,
        checked_out_at: row.get(12)?,
        snapshots: snapshots_from(row, 13)?,
        booking_reason: row.get(22)?,
        created_at: row.get(23)?,
        updated_at: row.get(24)?,
        version: row.get(25)?,
    })
}

pub fn read_appointments(
    connection: &Connection,
    scope: &OperationContext,
) -> rusqlite::Result<Vec<AppointmentRecord>> {
    let mut query = connection.prepare(
        "SELECT a.appointment_id,a.patient_id,a.professional_id,a.service_id,a.responsible_contact_id,a.starts_at,a.ends_at,a.status,a.confirmed_at,a.arrival_status,a.arrived_at,a.consultation_started_at,a.checked_out_at,a.service_name_snapshot,a.offered_duration_minutes_snapshot,a.professional_name_snapshot,a.location_name_snapshot,a.location_address_snapshot,a.location_country_snapshot,a.location_state_snapshot,a.location_city_snapshot,a.time_zone_snapshot,r.booking_reason,a.created_at,a.updated_at,a.version \
         FROM appointment_view a \
         LEFT JOIN appointment_booking_reason_view r \
           ON r.account_id=a.account_id AND r.user_id=a.user_id AND r.device_id=a.device_id AND r.appointment_id=a.appointment_id \
         WHERE a.account_id=?1 AND a.user_id=?2 AND a.device_id=?3 ORDER BY a.appointment_id",
    )?;
    query
        .query_map(
            params![
                scope.account_id.as_str(),
                scope.user_id.as_str(),
                scope.device_id.as_str()
            ],
            appointment_record_from_row,
        )?
        .collect()
}

pub fn read_appointment_by_id(
    connection: &Connection,
    scope: &OperationContext,
    appointment_id: &str,
) -> rusqlite::Result<Option<AppointmentRecord>> {
    use rusqlite::OptionalExtension as _;

    connection
        .query_row(
            "SELECT a.appointment_id,a.patient_id,a.professional_id,a.service_id,a.responsible_contact_id,a.starts_at,a.ends_at,a.status,a.confirmed_at,a.arrival_status,a.arrived_at,a.consultation_started_at,a.checked_out_at,a.service_name_snapshot,a.offered_duration_minutes_snapshot,a.professional_name_snapshot,a.location_name_snapshot,a.location_address_snapshot,a.location_country_snapshot,a.location_state_snapshot,a.location_city_snapshot,a.time_zone_snapshot,r.booking_reason,a.created_at,a.updated_at,a.version \
             FROM appointment_view a \
             LEFT JOIN appointment_booking_reason_view r \
               ON r.account_id=a.account_id AND r.user_id=a.user_id AND r.device_id=a.device_id AND r.appointment_id=a.appointment_id \
             WHERE a.account_id=?1 AND a.user_id=?2 AND a.device_id=?3 AND a.appointment_id=?4",
            params![
                scope.account_id.as_str(),
                scope.user_id.as_str(),
                scope.device_id.as_str(),
                appointment_id
            ],
            appointment_record_from_row,
        )
        .optional()
}

pub fn save_history_entry(
    tx: &Transaction,
    scope: &OperationContext,
    record: &AppointmentHistoryRecord,
) -> rusqlite::Result<()> {
    tx.execute(
        &format!("INSERT INTO appointment_history_view (account_id,user_id,device_id,appointment_id,version,action,actor_kind,actor_user_id,actor_contact_person_id,change_reason,changed_at,starts_at,ends_at,status,confirmed_at,arrival_status,arrived_at,consultation_started_at,checked_out_at,{SNAPSHOT_COLUMNS}) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,?21,?22,?23,?24,?25,?26,?27,?28) ON CONFLICT(account_id,user_id,device_id,appointment_id,version) DO UPDATE SET action=?6,actor_kind=?7,actor_user_id=?8,actor_contact_person_id=?9,change_reason=?10,changed_at=?11,starts_at=?12,ends_at=?13,status=?14,confirmed_at=?15,arrival_status=?16,arrived_at=?17,consultation_started_at=?18,checked_out_at=?19,service_name_snapshot=?20,offered_duration_minutes_snapshot=?21,professional_name_snapshot=?22,location_name_snapshot=?23,location_address_snapshot=?24,location_country_snapshot=?25,location_state_snapshot=?26,location_city_snapshot=?27,time_zone_snapshot=?28"),
        rusqlite::params![
            scope.account_id.as_str(),
            scope.user_id.as_str(),
            scope.device_id.as_str(),
            record.appointment_id,
            record.version,
            record.action,
            record.actor_kind,
            record.actor_user_id,
            record.actor_contact_person_id,
            record.change_reason,
            record.changed_at,
            record.starts_at,
            record.ends_at,
            record.status,
            record.confirmed_at,
            record.arrival_status,
            record.arrived_at,
            record.consultation_started_at,
            record.checked_out_at,
            record.snapshots.service_name,
            record.snapshots.offered_duration_minutes,
            record.snapshots.professional_name,
            record.snapshots.location_name,
            record.snapshots.location_address,
            record.snapshots.location_country,
            record.snapshots.location_state,
            record.snapshots.location_city,
            record.snapshots.time_zone,
        ],
    )?;

    Ok(())
}

pub fn read_history(
    connection: &Connection,
    scope: &OperationContext,
) -> rusqlite::Result<Vec<AppointmentHistoryRecord>> {
    let mut query = connection.prepare(&format!(
        "SELECT appointment_id,version,action,actor_kind,actor_user_id,actor_contact_person_id,change_reason,changed_at,starts_at,ends_at,status,confirmed_at,arrival_status,arrived_at,consultation_started_at,checked_out_at,{SNAPSHOT_COLUMNS} FROM appointment_history_view WHERE account_id=?1 AND user_id=?2 AND device_id=?3 ORDER BY appointment_id,version"
    ))?;
    query
        .query_map(
            params![
                scope.account_id.as_str(),
                scope.user_id.as_str(),
                scope.device_id.as_str()
            ],
            |row| {
                Ok(AppointmentHistoryRecord {
                    appointment_id: row.get(0)?,
                    version: row.get(1)?,
                    action: row.get(2)?,
                    actor_kind: row.get(3)?,
                    actor_user_id: row.get(4)?,
                    actor_contact_person_id: row.get(5)?,
                    change_reason: row.get(6)?,
                    changed_at: row.get(7)?,
                    starts_at: row.get(8)?,
                    ends_at: row.get(9)?,
                    status: row.get(10)?,
                    confirmed_at: row.get(11)?,
                    arrival_status: row.get(12)?,
                    arrived_at: row.get(13)?,
                    consultation_started_at: row.get(14)?,
                    checked_out_at: row.get(15)?,
                    snapshots: snapshots_from(row, 16)?,
                })
            },
        )?
        .collect()
}

pub fn insert_local_change(
    tx: &Transaction,
    scope: &OperationContext,
    change: &LocalChange,
) -> rusqlite::Result<()> {
    tx.execute(
        "INSERT INTO appointment_local (account_id,user_id,device_id,operation_id,appointment_id,action,expected_version,base_operation_id,depends_on,payload,draft,created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12)",
        params![
            scope.account_id.as_str(),
            scope.user_id.as_str(),
            scope.device_id.as_str(),
            change.operation_id,
            change.appointment_id,
            change.action,
            change.expected_version,
            change.base_operation_id,
            change.depends_on,
            change.payload,
            change.draft,
            change.created_at,
        ],
    )?;

    Ok(())
}

fn local_change_from_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<LocalChange> {
    Ok(LocalChange {
        operation_id: row.get(0)?,
        appointment_id: row.get(1)?,
        action: row.get(2)?,
        expected_version: row.get(3)?,
        base_operation_id: row.get(4)?,
        depends_on: row.get(5)?,
        payload: row.get(6)?,
        draft: row.get(7)?,
        created_at: row.get(8)?,
    })
}

pub fn read_local_changes(
    connection: &Connection,
    scope: &OperationContext,
) -> rusqlite::Result<Vec<LocalChange>> {
    let mut query = connection.prepare(
        "SELECT operation_id,appointment_id,action,expected_version,base_operation_id,depends_on,payload,draft,created_at FROM appointment_local WHERE account_id=?1 AND user_id=?2 AND device_id=?3 ORDER BY created_at,operation_id",
    )?;
    query
        .query_map(
            params![
                scope.account_id.as_str(),
                scope.user_id.as_str(),
                scope.device_id.as_str()
            ],
            local_change_from_row,
        )?
        .collect()
}

pub fn read_local_changes_for_appointment(
    connection: &Connection,
    scope: &OperationContext,
    appointment_id: &str,
) -> rusqlite::Result<Vec<LocalChange>> {
    let mut query = connection.prepare(
        "SELECT operation_id,appointment_id,action,expected_version,base_operation_id,depends_on,payload,draft,created_at FROM appointment_local WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND appointment_id=?4 ORDER BY expected_version,operation_id",
    )?;
    query
        .query_map(
            params![
                scope.account_id.as_str(),
                scope.user_id.as_str(),
                scope.device_id.as_str(),
                appointment_id
            ],
            local_change_from_row,
        )?
        .collect()
}

use super::super::application::{
    Accepted, AppointmentMutation, AppointmentRepository, AppointmentState, EntityRow,
    LocalMutationResult, OperationView, Provisional,
};
use super::intents;
use crate::components::account::application::AccountViewQuery as _;
use crate::components::identity::domain::AccountAccess;
use crate::components::identity::repository::{AccessStore, SqliteAccessStore};
use crate::components::patients::application::PatientBookingQuery as _;
use crate::components::scheduling::application::ScheduleAvailabilityQuery as _;
use crate::components::services::application::CatalogBookingQuery as _;
use crate::components::sync::{
    adapters::outbound::SqliteOperationStore, application::record_operation, domain::NewOperation,
};
use crate::shared_kernel::id::OperationId;
use crate::shared_kernel::{Clock, IdGenerator};
use rusqlite::TransactionBehavior;
use serde_json::Value;

fn state_of(record: &AppointmentRecord) -> AppointmentState {
    AppointmentState {
        appointment_id: record.appointment_id.clone(),
        patient_id: record.patient_id.clone(),
        professional_id: record.professional_id.clone(),
        service_id: record.service_id.clone(),
        responsible_contact_id: record.responsible_contact_id.clone(),
        starts_at: record.starts_at.clone(),
        ends_at: record.ends_at.clone(),
        status: record.status.clone(),
        confirmed_at: record.confirmed_at.clone(),
        arrival_status: record.arrival_status.clone(),
        arrived_at: record.arrived_at.clone(),
        consultation_started_at: record.consultation_started_at.clone(),
        checked_out_at: record.checked_out_at.clone(),
        service_name: record.snapshots.service_name.clone(),
        offered_duration_minutes: record.snapshots.offered_duration_minutes,
        professional_name: record.snapshots.professional_name.clone(),
        location_name: record.snapshots.location_name.clone(),
        location_address: record.snapshots.location_address.clone(),
        location_country: record.snapshots.location_country.clone(),
        location_state: record.snapshots.location_state.clone(),
        location_city: record.snapshots.location_city.clone(),
        time_zone: record.snapshots.time_zone.clone(),
        booking_reason: record.booking_reason.clone(),
    }
}

/// Operation status view of one local change, for query outputs.
pub fn operation_view_of(
    connection: &Connection,
    scope: &OperationContext,
    local: &LocalChange,
) -> super::super::application::AppResult<OperationView> {
    operation_view(connection, scope, local)
}

fn operation_view(
    connection: &Connection,
    scope: &OperationContext,
    local: &LocalChange,
) -> super::super::application::AppResult<OperationView> {
    let result = SqliteOperationStore
        .operation_result(
            connection,
            scope,
            &OperationId::try_from(local.operation_id.clone())
                .map_err(|_| NightingaleError::internal("operación local inválida"))?,
        )
        .map_err(|_| NightingaleError::internal("resultado de operación no disponible"))?;
    let mut view = OperationView {
        operation_id: local.operation_id.clone(),
        depends_on: serde_json::from_str(&local.depends_on)
            .map_err(|_| NightingaleError::internal("dependencias locales inválidas"))?,
        status: "review_required".into(),
        error: None,
    };

    if let Some(result) = result {
        view.status = if result.review_code.is_some() {
            "review_required"
        } else {
            result.status.as_str()
        }
        .into();
        view.error = result
            .result
            .as_ref()
            .and_then(|v| v.get("error"))
            .and_then(|e| e.get("code"))
            .and_then(Value::as_str)
            .map(str::to_owned);
    }

    Ok(view)
}

/// Merged accepted/provisional appointment rows of one scope. A provisional
/// retires only when its receipt and the accepted view confirm it.
pub fn appointment_rows(
    connection: &Connection,
    scope: &OperationContext,
) -> super::super::application::AppResult<Vec<EntityRow<AppointmentState>>> {
    use std::collections::BTreeMap;

    let mut rows: BTreeMap<String, EntityRow<AppointmentState>> = BTreeMap::new();

    for record in read_appointments(connection, scope).map_err(storage_error)? {
        let version = record.version;
        let state = state_of(&record);
        rows.insert(
            state.appointment_id.clone(),
            EntityRow {
                accepted: Some(Accepted { state, version }),
                provisional: None,
                operations: vec![],
            },
        );
    }

    for local in intents::appointment_changes(connection, scope)? {
        let state: AppointmentState = serde_json::from_str(&local.draft)
            .map_err(|_| NightingaleError::internal("borrador de cita inválido"))?;
        let accepted_version = rows
            .get(&state.appointment_id)
            .and_then(|row| row.accepted.as_ref().map(|accepted| accepted.version));
        let row = rows
            .entry(state.appointment_id.clone())
            .or_insert_with(|| EntityRow {
                accepted: None,
                provisional: None,
                operations: vec![],
            });
        row.operations
            .push(operation_view(connection, scope, &local)?);

        if !intents::confirmed(connection, scope, accepted_version, &local)? {
            row.provisional = Some(Provisional {
                state,
                operation_id: local.operation_id,
                expected_version: local.expected_version,
            });
        }
    }

    Ok(rows.into_values().collect())
}

/// Indexed single-appointment merge avoiding a full scan of the account scope.
pub fn appointment_row_by_id(
    connection: &Connection,
    scope: &OperationContext,
    appointment_id: &str,
) -> super::super::application::AppResult<Option<EntityRow<AppointmentState>>> {
    let accepted = read_appointment_by_id(connection, scope, appointment_id)
        .map_err(storage_error)?
        .map(|record| {
            let version = record.version;
            Accepted {
                state: state_of(&record),
                version,
            }
        });
    let accepted_version = accepted.as_ref().map(|a| a.version);
    let locals = read_local_changes_for_appointment(connection, scope, appointment_id)
        .map_err(storage_error)?;

    if accepted.is_none() && locals.is_empty() {
        return Ok(None);
    }

    let mut row = EntityRow {
        accepted,
        provisional: None,
        operations: vec![],
    };
    for local in locals {
        let state: AppointmentState = serde_json::from_str(&local.draft)
            .map_err(|_| NightingaleError::internal("borrador de cita inválido"))?;
        row.operations
            .push(operation_view(connection, scope, &local)?);
        if !intents::confirmed(connection, scope, accepted_version, &local)? {
            row.provisional = Some(Provisional {
                state,
                operation_id: local.operation_id,
                expected_version: local.expected_version,
            });
        }
    }

    Ok(Some(row))
}

fn current_access(
    connection: &Connection,
    access: &AccountAccess,
) -> super::super::application::AppResult<()> {
    let scope = &access.context;
    let current = SqliteAccessStore
        .access(
            connection,
            &scope.account_id,
            &scope.user_id,
            &scope.device_id,
        )
        .map_err(|_| NightingaleError::internal("autorización local no disponible"))?
        .ok_or_else(|| {
            super::super::domain::AppointmentsError::new(
                "PERMISSION_DENIED",
                "no hay permiso local",
            )
        })?;

    super::super::application::require_active(&current)?;

    if current.context.permission_epoch != scope.permission_epoch {
        return Err(super::super::domain::AppointmentsError::new(
            "PERMISSION_DENIED",
            "los permisos locales cambieron",
        ));
    }

    Ok(())
}

/// Highest accepted history version of one appointment in this scope
/// (0 when the accepted history is absent).
pub fn history_version(
    connection: &Connection,
    scope: &OperationContext,
    appointment_id: &str,
) -> rusqlite::Result<i64> {
    connection.query_row(
        "SELECT COALESCE(MAX(version),0) FROM appointment_history_view WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND appointment_id=?4",
        params![
            scope.account_id.as_str(),
            scope.user_id.as_str(),
            scope.device_id.as_str(),
            appointment_id
        ],
        |row| row.get(0),
    )
}

/// Write-side repository: the provisional draft and the Outbox record commit
/// or roll back together.
pub struct SqliteAppointmentRepository<'a> {
    pub connection: &'a mut Connection,
}

impl AppointmentRepository for SqliteAppointmentRepository<'_> {
    fn appointment_row(
        &mut self,
        access: &AccountAccess,
        appointment: &super::super::domain::AppointmentId,
    ) -> super::super::application::AppResult<EntityRow<AppointmentState>> {
        current_access(self.connection, access)?;
        appointment_row_by_id(self.connection, &access.context, appointment.as_str())?.ok_or_else(
            || {
                super::super::domain::AppointmentsError::new(
                    "NOT_FOUND",
                    "cita no disponible en este ámbito",
                )
            },
        )
    }

    fn persist(
        &mut self,
        access: &AccountAccess,
        mutation: AppointmentMutation,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> super::super::application::AppResult<LocalMutationResult> {
        super::super::application::require_active(access)?;
        let scope = access.context.clone();

        // Validation reads happen before the IMMEDIATE transaction opens.
        let prepared = intents::prepare(self.connection, &scope, mutation, ids, clock)?;

        let tx = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(storage_error)?;
        current_access(&tx, access)?;
        let now = clock
            .now()
            .duration_since(std::time::UNIX_EPOCH)
            .ok()
            .and_then(|value| i64::try_from(value.as_millis()).ok())
            .ok_or_else(|| {
                super::super::domain::AppointmentsError::internal("reloj local inválido")
            })?;
        let operation_id = record_operation(
            &tx,
            &SqliteOperationStore,
            ids,
            clock,
            NewOperation {
                context: scope.clone(),
                depends_on: prepared.base.depends_on.clone(),
                action: prepared.action.into(),
                entity_type: "appointment".into(),
                entity_key: prepared.key.clone(),
                expected_version: prepared.base.version,
                payload: prepared.payload.clone(),
                occurred_at_local: None,
            },
        )
        .map_err(|_| {
            super::super::domain::AppointmentsError::internal("no se pudo registrar la operación")
        })?;
        insert_local_change(
            &tx,
            &scope,
            &LocalChange {
                operation_id: operation_id.to_string(),
                appointment_id: prepared.appointment_id.clone(),
                action: prepared.action.into(),
                expected_version: prepared.base.version,
                base_operation_id: prepared
                    .base
                    .operation_id
                    .as_ref()
                    .map(|id| id.as_str().to_owned()),
                depends_on: serde_json::to_string(
                    &prepared
                        .base
                        .depends_on
                        .iter()
                        .map(|id| id.as_str().to_owned())
                        .collect::<Vec<_>>(),
                )
                .map_err(|_| {
                    super::super::domain::AppointmentsError::internal("dependencias inválidas")
                })?,
                payload: prepared.payload.to_string(),
                draft: prepared.draft.to_string(),
                created_at: now,
            },
        )
        .map_err(storage_error)?;
        tx.commit().map_err(storage_error)?;

        Ok(LocalMutationResult {
            operation_id: operation_id.to_string(),
            entity_type: "appointment".into(),
            entity_key: prepared.key,
            expected_version: prepared.base.version,
            depends_on: prepared
                .base
                .depends_on
                .iter()
                .map(|id| id.as_str().to_owned())
                .collect(),
            provisional: prepared.draft,
            provisional_operation_id: operation_id.to_string(),
        })
    }
}

impl SqliteAppointmentRepository<'_> {
    /// Creates an appointment against the local booking context. Every
    /// validation failure returns before any transaction opens, so nothing
    /// partial is ever stored.
    pub fn create_appointment(
        &mut self,
        access: &AccountAccess,
        input: super::super::application::CreateAppointmentInput,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> super::super::application::AppResult<LocalMutationResult> {
        use super::super::application as app;

        app::require_active(access)?;

        if !access.allows_offline("CreateAppointment") {
            return Err(super::super::domain::AppointmentsError::new(
                "PERMISSION_DENIED",
                "la acción CreateAppointment no está permitida para este acceso",
            ));
        }

        if input.booking_reason.is_some()
            && access.role != crate::components::identity::domain::AccessRole::Owner
        {
            return Err(super::super::domain::AppointmentsError::new(
                "PERMISSION_DENIED",
                "solo el titular puede registrar el motivo de la cita",
            ));
        }

        let scope = access.context.clone();
        let interval = input.interval()?;

        // Accepted account view: zone, location snapshots and policy.
        let account = crate::components::account::adapters::outbound::SqliteAccountRepository {
            connection: &mut *self.connection,
            clock: &crate::shared_kernel::SystemClock,
        }
        .account_view(&scope)
        .map_err(|error| super::super::domain::AppointmentsError::new(&error.code, &error.message))?
        .ok_or_else(|| {
            super::super::domain::AppointmentsError::new("NOT_FOUND", "cuenta no disponible")
        })?;

        // Booking references: accepted or chainable provisional rows only.
        let patient_id: crate::components::patients::domain::PatientId =
            input.patient_id.clone().try_into().map_err(|_| {
                super::super::domain::AppointmentsError::validation("patientId inválido")
            })?;
        let patient = crate::components::patients::adapters::outbound::SqlitePatientRepository {
            connection: &mut *self.connection,
        }
        .booking_patient(access, &patient_id)
        .map_err(|error| super::super::domain::AppointmentsError::new(&error.code, &error.message))?
        .ok_or_else(|| {
            super::super::domain::AppointmentsError::new(
                "NOT_FOUND",
                "paciente no disponible para reservar",
            )
        })?;

        let professional_id: crate::components::services::domain::ProfessionalId =
            input.professional_id.clone().try_into().map_err(|_| {
                super::super::domain::AppointmentsError::validation("professionalId inválido")
            })?;
        let service_id: crate::components::services::domain::ServiceId =
            input.service_id.clone().try_into().map_err(|_| {
                super::super::domain::AppointmentsError::validation("serviceId inválido")
            })?;
        let offer = crate::components::services::adapters::outbound::SqliteCatalogRepository {
            connection: &mut *self.connection,
        }
        .booking_offer(access, &professional_id, &service_id)
        .map_err(|error| super::super::domain::AppointmentsError::new(&error.code, &error.message))?
        .ok_or_else(|| {
            super::super::domain::AppointmentsError::new(
                "NOT_FOUND",
                "oferta de servicio no disponible para reservar",
            )
        })?;

        // Local availability with explicit coverage. The occupancy snapshot is
        // read first so the scheduling repository never shares its &mut borrow.
        let request = crate::components::scheduling::application::AvailabilityRequest {
            professional_id: input.professional_id.clone(),
            service_id: input.service_id.clone(),
            from: interval.starts_at.timestamp(),
            until: interval.ends_at.timestamp(),
            duration_minutes: Some(interval.duration_minutes()),
            exclude_appointment_id: None,
        };
        let known = SqliteScheduleOccupancyQuery {
            connection: &*self.connection,
            scope: &scope,
        }
        .list_occupancy(&input.professional_id, request.from, request.until)
        .map_err(super::super::domain::AppointmentsError::from)?;
        let known = crate::components::scheduling::adapters::outbound::KnownOccupancy(
            known
                .into_iter()
                .map(|interval| (input.professional_id.clone(), interval))
                .collect(),
        );
        let evaluation =
            crate::components::scheduling::adapters::outbound::SqliteSchedulingRepository {
                connection: &mut *self.connection,
            }
            .local_availability(
                access,
                &request,
                &known,
                &crate::components::sync::adapters::control::SqliteSyncControlStore,
            )
            .map_err(|error| {
                super::super::domain::AppointmentsError::new(&error.code, &error.message)
            })?;

        let validated =
            app::validate_new_appointment(&account, &patient, &offer, &input, &evaluation)?;

        // Provisional references become causal dependencies of the new operation.
        let mut depends_on: Vec<String> = vec![];

        if let crate::components::patients::application::BookingReference::Provisional {
            operation_id,
            ..
        } = &patient.reference
        {
            depends_on.push(operation_id.clone());
        }

        if let crate::components::services::application::CatalogReference::Provisional {
            operation_id,
        } = &offer.reference
            && !depends_on.contains(operation_id)
        {
            depends_on.push(operation_id.clone());
        }

        if let Some(selected_contact_id) = &input.responsible_contact_id {
            if let Some(rel_row) = patient.responsible_contacts.iter().find(|row| {
                row.visible()
                    .is_some_and(|v| v.relationship.contact_person_id == *selected_contact_id)
            }) && let Some(local) = &rel_row.provisional
                && !depends_on.contains(&local.operation_id)
            {
                depends_on.push(local.operation_id.clone());
            }

            if let Ok(contact_id) = crate::components::patients::domain::ContactPersonId::try_from(
                selected_contact_id.clone(),
            ) && let Ok(contact_row) =
                crate::components::patients::application::PatientRepository::contact(
                    &mut crate::components::patients::adapters::outbound::SqlitePatientRepository {
                        connection: &mut *self.connection,
                    },
                    access,
                    &contact_id,
                )
                && let Some(local) = &contact_row.provisional
                && !depends_on.contains(&local.operation_id)
            {
                depends_on.push(local.operation_id.clone());
            }
        }

        self.persist(
            access,
            AppointmentMutation::Create {
                data: Box::new(validated),
                depends_on,
            },
            ids,
            clock,
        )
    }
}

impl SqliteAppointmentRepository<'_> {
    /// Reschedules an appointment to a new interval of the same real
    /// duration. The availability check excludes the appointment itself so it
    /// never blocks its own move, while every other known occupancy still
    /// applies. All validation happens before any transaction opens.
    pub fn reschedule_appointment(
        &mut self,
        access: &AccountAccess,
        appointment: super::super::domain::AppointmentId,
        base: super::super::application::EditBase,
        interval: super::super::domain::AppointmentInterval,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> super::super::application::AppResult<LocalMutationResult> {
        use super::super::application as app;

        app::require_active(access)?;

        if !access.allows_offline("RescheduleAppointment") {
            return Err(super::super::domain::AppointmentsError::new(
                "PERMISSION_DENIED",
                "la acción RescheduleAppointment no está permitida para este acceso",
            ));
        }

        let scope = access.context.clone();

        // The merged row resolves the base and the transition before any write.
        let row = self.appointment_row(access, &appointment)?;
        let current = row.visible().ok_or_else(|| {
            super::super::domain::AppointmentsError::new("NOT_FOUND", "cita no disponible")
        })?;
        let current_status = current.status()?;
        let next = super::super::domain::apply_transition(
            super::super::domain::AppointmentTransition::Reschedule,
            Some(current_status),
        )?;
        let _ = next; // the prepared draft recomputes the same transition
        super::super::domain::validate_arrival_transition(
            super::super::domain::AppointmentTransition::Reschedule,
            current_status,
            current.arrival_status()?,
        )?;

        let current_starts = jiff::Timestamp::from_str(&current.starts_at).map_err(|_| {
            super::super::domain::AppointmentsError::internal("inicio actual inválido")
        })?;
        let current_ends = jiff::Timestamp::from_str(&current.ends_at).map_err(|_| {
            super::super::domain::AppointmentsError::internal("fin actual inválido")
        })?;
        let current_duration = current_starts
            .until(current_ends)
            .map_or(0, |d| d.get_seconds() / 60);
        if interval.duration_minutes() != current_duration {
            return Err(super::super::domain::AppointmentsError::validation(
                "la reprogramación conserva la duración real de la cita",
            ));
        }
        if interval.starts_at.timestamp() == current_starts
            && interval.ends_at.timestamp() == current_ends
        {
            return Err(super::super::domain::AppointmentsError::new(
                "NO_CHANGES",
                "el cambio no modifica el horario vigente",
            ));
        }

        // Revalidate patient and responsible eligibility on the new interval.
        let account = crate::components::account::adapters::outbound::SqliteAccountRepository {
            connection: &mut *self.connection,
            clock: &crate::shared_kernel::SystemClock,
        }
        .account_view(&scope)
        .map_err(|error| super::super::domain::AppointmentsError::new(&error.code, &error.message))?
        .ok_or_else(|| {
            super::super::domain::AppointmentsError::new("NOT_FOUND", "cuenta no disponible")
        })?;
        let patient_id: crate::components::patients::domain::PatientId =
            current.patient_id.clone().try_into().map_err(|_| {
                super::super::domain::AppointmentsError::validation("patientId inválido")
            })?;
        let patient = crate::components::patients::adapters::outbound::SqlitePatientRepository {
            connection: &mut *self.connection,
        }
        .booking_patient(access, &patient_id)
        .map_err(|error| super::super::domain::AppointmentsError::new(&error.code, &error.message))?
        .ok_or_else(|| {
            super::super::domain::AppointmentsError::new(
                "NOT_FOUND",
                "paciente no disponible para reservar",
            )
        })?;
        app::validate_reschedule_patient(
            &account,
            &patient,
            current.responsible_contact_id.as_deref(),
            &interval,
        )?;

        // Local availability excluding the appointment being moved.
        let request = crate::components::scheduling::application::AvailabilityRequest {
            professional_id: current.professional_id.clone(),
            service_id: current.service_id.clone(),
            from: interval.starts_at.timestamp(),
            until: interval.ends_at.timestamp(),
            duration_minutes: Some(interval.duration_minutes()),
            exclude_appointment_id: Some(appointment.as_str().into()),
        };
        let known = SqliteScheduleOccupancyQuery {
            connection: &*self.connection,
            scope: &scope,
        }
        .list_occupancy(&current.professional_id, request.from, request.until)
        .map_err(super::super::domain::AppointmentsError::from)?;
        let known = crate::components::scheduling::adapters::outbound::KnownOccupancy(
            known
                .into_iter()
                .map(|occupancy| (current.professional_id.clone(), occupancy))
                .collect(),
        );
        let evaluation =
            crate::components::scheduling::adapters::outbound::SqliteSchedulingRepository {
                connection: &mut *self.connection,
            }
            .local_availability(
                access,
                &request,
                &known,
                &crate::components::sync::adapters::control::SqliteSyncControlStore,
            )
            .map_err(|error| {
                super::super::domain::AppointmentsError::new(&error.code, &error.message)
            })?;

        if evaluation.coverage == "insufficient_coverage" {
            return Err(super::super::domain::AppointmentsError::new(
                "INSUFFICIENT_COVERAGE",
                "la ventana de ocupación descargada no cubre el intervalo; sincronice antes de reprogramar",
            ));
        }

        let start = interval.starts_at.timestamp().to_string();
        let end = interval.ends_at.timestamp().to_string();
        let fits = evaluation
            .intervals
            .iter()
            .any(|available| available.starts_at <= start && end <= available.ends_at);

        if !fits {
            return Err(super::super::domain::AppointmentsError::new(
                "SLOT_UNAVAILABLE",
                "el intervalo queda fuera del horario disponible o dentro de una ocupación",
            ));
        }

        self.persist(
            access,
            AppointmentMutation::Reschedule {
                appointment,
                base,
                interval,
            },
            ids,
            clock,
        )
    }

    /// Discards conflicted/rejected local intentions for one appointment and
    /// restores the accepted view cleanly in a single transaction.
    pub fn discard_conflict(
        &mut self,
        access: &AccountAccess,
        appointment: super::super::domain::AppointmentId,
    ) -> super::super::application::AppResult<super::super::application::DiscardConflictResult>
    {
        use super::super::application as app;

        app::require_active(access)?;
        let scope = access.context.clone();

        let tx = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(storage_error)?;
        current_access(&tx, access)?;

        let to_discard = conflicted_local_operations(&tx, &scope, appointment.as_str())?;
        let discarded_operation_ids: Vec<String> = to_discard
            .iter()
            .map(|change| change.operation_id.clone())
            .collect();

        delete_local_operations(&tx, &scope, &discarded_operation_ids)?;

        let restored_accepted_version = read_appointments(&tx, &scope)
            .map_err(storage_error)?
            .into_iter()
            .find(|record| record.appointment_id == appointment.as_str())
            .map(|record| record.version);

        tx.commit().map_err(storage_error)?;

        Ok(app::DiscardConflictResult {
            appointment_id: appointment.as_str().to_owned(),
            discarded_operation_ids,
            restored_accepted_version,
        })
    }

    /// Atomically discards a conflicted/rejected local proposal and records a
    /// fresh RescheduleAppointment anchored to the accepted version.
    pub fn resolve_conflict_reschedule(
        &mut self,
        access: &AccountAccess,
        appointment: super::super::domain::AppointmentId,
        accepted_version: i64,
        interval: super::super::domain::AppointmentInterval,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> super::super::application::AppResult<LocalMutationResult> {
        use super::super::application as app;
        use super::super::domain::{AppointmentStatus, AppointmentTransition, AppointmentsError};
        use jiff::Timestamp;

        app::require_active(access)?;

        if !access.allows_offline("RescheduleAppointment") {
            return Err(AppointmentsError::new(
                "PERMISSION_DENIED",
                "la acción RescheduleAppointment no está permitida para este acceso",
            ));
        }

        let scope = access.context.clone();
        let accepted = read_appointments(self.connection, &scope)
            .map_err(storage_error)?
            .into_iter()
            .find(|record| record.appointment_id == appointment.as_str())
            .ok_or_else(|| AppointmentsError::new("NOT_FOUND", "cita aceptada no disponible"))?;

        if accepted.version != accepted_version || accepted_version <= 0 {
            return Err(AppointmentsError::new(
                "VERSION_CONFLICT",
                "la versión aceptada cambió; consulte la cita",
            ));
        }

        let accepted_status = AppointmentStatus::try_from(accepted.status.as_str())?;
        let accepted_arrival =
            super::super::domain::ArrivalStatus::try_from(accepted.arrival_status.as_str())?;
        super::super::domain::validate_arrival_transition(
            AppointmentTransition::Reschedule,
            accepted_status,
            accepted_arrival,
        )?;
        super::super::domain::apply_transition(
            AppointmentTransition::Reschedule,
            Some(accepted_status),
        )?;

        let accepted_starts = Timestamp::from_str(&accepted.starts_at)
            .map_err(|_| AppointmentsError::internal("inicio aceptado inválido"))?;
        let accepted_ends = Timestamp::from_str(&accepted.ends_at)
            .map_err(|_| AppointmentsError::internal("fin aceptado inválido"))?;
        let accepted_duration = accepted_starts
            .until(accepted_ends)
            .map_or(0, |d| d.get_seconds() / 60);
        if interval.duration_minutes() != accepted_duration {
            return Err(AppointmentsError::validation(
                "la reprogramación conserva la duración real de la cita",
            ));
        }
        if interval.starts_at.timestamp() == accepted_starts
            && interval.ends_at.timestamp() == accepted_ends
        {
            return Err(AppointmentsError::new(
                "NO_CHANGES",
                "el cambio no modifica el horario vigente",
            ));
        }

        // Revalidate patient and responsible eligibility on the new interval.
        let account = crate::components::account::adapters::outbound::SqliteAccountRepository {
            connection: &mut *self.connection,
            clock: &crate::shared_kernel::SystemClock,
        }
        .account_view(&scope)
        .map_err(|error| AppointmentsError::new(&error.code, &error.message))?
        .ok_or_else(|| AppointmentsError::new("NOT_FOUND", "cuenta no disponible"))?;
        let patient_id: crate::components::patients::domain::PatientId = accepted
            .patient_id
            .clone()
            .try_into()
            .map_err(|_| AppointmentsError::validation("patientId inválido"))?;
        let patient = crate::components::patients::adapters::outbound::SqlitePatientRepository {
            connection: &mut *self.connection,
        }
        .booking_patient(access, &patient_id)
        .map_err(|error| AppointmentsError::new(&error.code, &error.message))?
        .ok_or_else(|| {
            AppointmentsError::new("NOT_FOUND", "paciente no disponible para reservar")
        })?;
        app::validate_reschedule_patient(
            &account,
            &patient,
            accepted.responsible_contact_id.as_deref(),
            &interval,
        )?;

        // Check local availability before opening the write transaction.
        let request = crate::components::scheduling::application::AvailabilityRequest {
            professional_id: accepted.professional_id.clone(),
            service_id: accepted.service_id.clone(),
            from: interval.starts_at.timestamp(),
            until: interval.ends_at.timestamp(),
            duration_minutes: Some(interval.duration_minutes()),
            exclude_appointment_id: Some(appointment.as_str().into()),
        };
        let known = SqliteScheduleOccupancyQuery {
            connection: &*self.connection,
            scope: &scope,
        }
        .list_occupancy(&accepted.professional_id, request.from, request.until)
        .map_err(AppointmentsError::from)?;
        let known = crate::components::scheduling::adapters::outbound::KnownOccupancy(
            known
                .into_iter()
                .map(|occupancy| (accepted.professional_id.clone(), occupancy))
                .collect(),
        );
        let evaluation =
            crate::components::scheduling::adapters::outbound::SqliteSchedulingRepository {
                connection: &mut *self.connection,
            }
            .local_availability(
                access,
                &request,
                &known,
                &crate::components::sync::adapters::control::SqliteSyncControlStore,
            )
            .map_err(|error| AppointmentsError::new(&error.code, &error.message))?;

        if evaluation.coverage == "insufficient_coverage" {
            return Err(AppointmentsError::new(
                "INSUFFICIENT_COVERAGE",
                "la ventana de ocupación descargada no cubre el intervalo; sincronice antes de reprogramar",
            ));
        }

        let start_str = interval.starts_at.timestamp().to_string();
        let end_str = interval.ends_at.timestamp().to_string();
        let fits = evaluation
            .intervals
            .iter()
            .any(|available| available.starts_at <= start_str && end_str <= available.ends_at);
        if !fits {
            return Err(AppointmentsError::new(
                "SLOT_UNAVAILABLE",
                "el intervalo queda fuera del horario disponible o dentro de una ocupación",
            ));
        }

        let mut next_state = state_of(&accepted);
        next_state.starts_at = start_str.clone();
        next_state.ends_at = end_str.clone();
        next_state.status = "scheduled".into();
        next_state.confirmed_at = None;
        next_state.reset_arrival();
        let draft_val = serde_json::to_value(&next_state)
            .map_err(|_| AppointmentsError::internal("borrador de cita inválido"))?;
        let draft = serde_json::to_string(&draft_val)
            .map_err(|_| AppointmentsError::internal("borrador de cita inválido"))?;
        let payload = serde_json::json!({
            "startsAt": start_str,
            "endsAt": end_str,
        });
        let payload_text = serde_json::to_string(&payload)
            .map_err(|_| AppointmentsError::internal("payload de cita inválido"))?;

        let tx = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(storage_error)?;
        current_access(&tx, access)?;

        let to_discard = conflicted_local_operations(&tx, &scope, appointment.as_str())?;
        let discarded_ids: Vec<String> =
            to_discard.iter().map(|c| c.operation_id.clone()).collect();
        delete_local_operations(&tx, &scope, &discarded_ids)?;

        let now = clock
            .now()
            .duration_since(std::time::UNIX_EPOCH)
            .ok()
            .and_then(|value| i64::try_from(value.as_millis()).ok())
            .ok_or_else(|| AppointmentsError::internal("reloj local inválido"))?;
        let key = serde_json::json!(appointment.as_str());
        let operation_id = record_operation(
            &tx,
            &SqliteOperationStore,
            ids,
            clock,
            NewOperation {
                context: scope.clone(),
                depends_on: vec![],
                action: "RescheduleAppointment".into(),
                entity_type: "appointment".into(),
                entity_key: key.clone(),
                expected_version: accepted.version,
                payload,
                occurred_at_local: None,
            },
        )
        .map_err(|_| AppointmentsError::internal("no se pudo registrar la operación"))?;

        insert_local_change(
            &tx,
            &scope,
            &LocalChange {
                operation_id: operation_id.to_string(),
                appointment_id: appointment.as_str().to_owned(),
                action: "RescheduleAppointment".into(),
                expected_version: accepted.version,
                base_operation_id: None,
                depends_on: "[]".into(),
                payload: payload_text,
                draft,
                created_at: now,
            },
        )
        .map_err(storage_error)?;

        tx.commit().map_err(storage_error)?;

        Ok(LocalMutationResult {
            operation_id: operation_id.to_string(),
            entity_type: "appointment".into(),
            entity_key: key,
            expected_version: accepted.version,
            depends_on: vec![],
            provisional: draft_val,
            provisional_operation_id: operation_id.to_string(),
        })
    }
}

fn conflicted_local_operations(
    tx: &Transaction,
    scope: &OperationContext,
    appointment_id: &str,
) -> super::super::application::AppResult<Vec<LocalChange>> {
    use super::super::domain::AppointmentsError;
    use std::collections::HashSet;

    let mut changes: Vec<LocalChange> = read_local_changes(tx, scope)
        .map_err(storage_error)?
        .into_iter()
        .filter(|change| change.appointment_id == appointment_id)
        .collect();
    changes.sort_by(|a, b| {
        (a.expected_version, &a.operation_id).cmp(&(b.expected_version, &b.operation_id))
    });

    let mut conflict_idx: Option<usize> = None;
    for (idx, change) in changes.iter().enumerate() {
        let view = operation_view(tx, scope, change)?;
        if matches!(
            view.status.as_str(),
            "conflict" | "rejected" | "review_required"
        ) {
            conflict_idx = Some(idx);
            break;
        }
    }

    let Some(start_idx) = conflict_idx else {
        return Err(AppointmentsError::invalid_state(
            "la cita no tiene conflictos pendientes de resolución",
        ));
    };

    let selected: Vec<LocalChange> = changes.into_iter().skip(start_idx).collect();
    let discarded_set: HashSet<&str> = selected.iter().map(|c| c.operation_id.as_str()).collect();
    let appt_key_json = serde_json::json!(appointment_id).to_string();

    let mut query = tx
        .prepare(
            "SELECT entity_type, entity_key, depends_on FROM sync_outbox \
             WHERE account_id=?1 AND user_id=?2 AND device_id=?3",
        )
        .map_err(storage_error)?;
    let rows = query
        .query_map(
            params![
                scope.account_id.as_str(),
                scope.user_id.as_str(),
                scope.device_id.as_str()
            ],
            |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                ))
            },
        )
        .map_err(storage_error)?;

    for item in rows {
        let (entity_type, entity_key, depends_on_raw) = item.map_err(storage_error)?;
        if entity_type == "appointment" && entity_key == appt_key_json {
            continue;
        }
        let deps: Vec<String> = serde_json::from_str(&depends_on_raw).unwrap_or_default();
        if deps.iter().any(|dep| discarded_set.contains(dep.as_str())) {
            return Err(AppointmentsError::new(
                "DEPENDENCY_FAILED",
                "otra entidad depende de esta operación en conflicto",
            ));
        }
    }

    Ok(selected)
}

fn delete_local_operations(
    tx: &Transaction,
    scope: &OperationContext,
    operation_ids: &[String],
) -> super::super::application::AppResult<()> {
    for op_id in operation_ids {
        tx.execute(
            "DELETE FROM appointment_local WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND operation_id=?4",
            params![
                scope.account_id.as_str(),
                scope.user_id.as_str(),
                scope.device_id.as_str(),
                op_id
            ],
        )
        .map_err(storage_error)?;
        tx.execute(
            "DELETE FROM sync_outbox WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND operation_id=?4",
            params![
                scope.account_id.as_str(),
                scope.user_id.as_str(),
                scope.device_id.as_str(),
                op_id
            ],
        )
        .map_err(storage_error)?;
        crate::components::sync::adapters::outbound::mark_outbox_pending_commit();
    }

    Ok(())
}

impl SqliteAppointmentRepository<'_> {
    /// Completes an appointment whose start has been reached. The injected
    /// clock is the only local time source; the server stays authoritative.
    pub fn complete_appointment(
        &mut self,
        access: &AccountAccess,
        appointment: super::super::domain::AppointmentId,
        base: super::super::application::EditBase,
        reason: Option<super::super::domain::ChangeReason>,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> super::super::application::AppResult<LocalMutationResult> {
        use super::super::application as app;

        app::require_active(access)?;

        if !access.allows_offline("CompleteAppointment") {
            return Err(super::super::domain::AppointmentsError::new(
                "PERMISSION_DENIED",
                "la acción CompleteAppointment no está permitida para este acceso",
            ));
        }

        let row = self.appointment_row(access, &appointment)?;
        let current = row.visible().ok_or_else(|| {
            super::super::domain::AppointmentsError::new("NOT_FOUND", "cita no disponible")
        })?;

        // Completing before the start never creates an operation.
        let starts_millis = jiff::Timestamp::from_str(&current.starts_at)
            .map_err(|_| {
                super::super::domain::AppointmentsError::internal("intervalo local inválido")
            })?
            .as_millisecond();
        let now_millis = clock_millis(clock)?;

        if now_millis < starts_millis {
            return Err(super::super::domain::AppointmentsError::validation(
                "aún no se alcanza el inicio de la cita",
            ));
        }

        self.persist(
            access,
            AppointmentMutation::Complete {
                appointment,
                base,
                reason,
            },
            ids,
            clock,
        )
    }

    /// Marks a no-show after the start plus the accepted account grace
    /// window. A missed response never marks absence by itself: this is an
    /// explicit staff action gated by the injected clock.
    pub fn mark_no_show_appointment(
        &mut self,
        access: &AccountAccess,
        appointment: super::super::domain::AppointmentId,
        base: super::super::application::EditBase,
        reason: Option<super::super::domain::ChangeReason>,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> super::super::application::AppResult<LocalMutationResult> {
        use super::super::application as app;

        app::require_active(access)?;

        if !access.allows_offline("MarkAppointmentNoShow") {
            return Err(super::super::domain::AppointmentsError::new(
                "PERMISSION_DENIED",
                "la acción MarkAppointmentNoShow no está permitida para este acceso",
            ));
        }

        let scope = access.context.clone();
        let row = self.appointment_row(access, &appointment)?;
        let current = row.visible().ok_or_else(|| {
            super::super::domain::AppointmentsError::new("NOT_FOUND", "cita no disponible")
        })?;

        // The accepted, currently valid account policy owns the grace window.
        let account = crate::components::account::adapters::outbound::SqliteAccountRepository {
            connection: &mut *self.connection,
            clock: &crate::shared_kernel::SystemClock,
        }
        .account_view(&scope)
        .map_err(|error| super::super::domain::AppointmentsError::new(&error.code, &error.message))?
        .ok_or_else(|| {
            super::super::domain::AppointmentsError::new("NOT_FOUND", "cuenta no disponible")
        })?;
        let grace_minutes = account.policy.no_show_grace_minutes();

        let starts_millis = jiff::Timestamp::from_str(&current.starts_at)
            .map_err(|_| {
                super::super::domain::AppointmentsError::internal("intervalo local inválido")
            })?
            .as_millisecond();
        let now_millis = clock_millis(clock)?;
        let grace_millis = i128::from(grace_minutes) * 60_000;

        if i128::from(now_millis) < i128::from(starts_millis) + grace_millis {
            return Err(super::super::domain::AppointmentsError::validation(
                "aún no vence el margen de ausencia de la cita",
            ));
        }

        self.persist(
            access,
            AppointmentMutation::NoShow {
                appointment,
                base,
                reason,
            },
            ids,
            clock,
        )
    }

    fn persist_arrival_action(
        &mut self,
        access: &AccountAccess,
        action_name: &'static str,
        mutation: AppointmentMutation,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> super::super::application::AppResult<LocalMutationResult> {
        super::super::application::require_active(access)?;
        if !access.allows_offline(action_name) {
            return Err(super::super::domain::AppointmentsError::new(
                "PERMISSION_DENIED",
                format!("la acción {action_name} no está permitida para este acceso"),
            ));
        }
        self.persist(access, mutation, ids, clock)
    }

    /// Checks a waiting-room patient in (`not_arrived` -> `waiting`).
    pub fn check_in_appointment(
        &mut self,
        access: &AccountAccess,
        appointment: super::super::domain::AppointmentId,
        base: super::super::application::EditBase,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> super::super::application::AppResult<LocalMutationResult> {
        self.persist_arrival_action(
            access,
            "CheckInAppointment",
            AppointmentMutation::CheckIn { appointment, base },
            ids,
            clock,
        )
    }

    /// Marks the consultation started (`not_arrived | waiting` -> `in_consultation`).
    pub fn start_appointment_consultation(
        &mut self,
        access: &AccountAccess,
        appointment: super::super::domain::AppointmentId,
        base: super::super::application::EditBase,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> super::super::application::AppResult<LocalMutationResult> {
        self.persist_arrival_action(
            access,
            "StartAppointmentConsultation",
            AppointmentMutation::StartConsultation { appointment, base },
            ids,
            clock,
        )
    }

    /// Marks checkout complete (`in_consultation` -> `checked_out`).
    pub fn check_out_appointment(
        &mut self,
        access: &AccountAccess,
        appointment: super::super::domain::AppointmentId,
        base: super::super::application::EditBase,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> super::super::application::AppResult<LocalMutationResult> {
        self.persist_arrival_action(
            access,
            "CheckOutAppointment",
            AppointmentMutation::CheckOut { appointment, base },
            ids,
            clock,
        )
    }
}

fn clock_millis(clock: &impl Clock) -> super::super::application::AppResult<i64> {
    let millis = clock
        .now()
        .duration_since(std::time::UNIX_EPOCH)
        .ok()
        .and_then(|value| i64::try_from(value.as_millis()).ok())
        .ok_or_else(|| super::super::domain::AppointmentsError::internal("reloj local inválido"))?;
    Ok(millis)
}
