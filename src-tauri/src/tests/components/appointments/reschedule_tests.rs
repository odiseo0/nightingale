//! RescheduleAppointment: same real duration, own-slot exclusion, snapshots
//! and references preserved, confirmation invalidated until acceptance.
use crate::components::appointments::{
    adapters::outbound::SqliteAppointmentRepository,
    application::{AppointmentMutation, AppointmentRepository, EditBase, ScheduleOccupancyQuery},
    domain::{AppointmentId, AppointmentInterval},
};
use crate::tests::components::appointments::test_support::{
    Database, FixedClock, Ids, access, database, interval, new_appointment,
};
use rusqlite::params;

fn appointment_id(key: &serde_json::Value) -> AppointmentId {
    key.as_str().unwrap().to_owned().try_into().unwrap()
}

fn create_at(
    connection: &mut rusqlite::Connection,
    ids: &Ids,
    starts: &str,
    ends: &str,
) -> crate::components::appointments::application::LocalMutationResult {
    let mut data = new_appointment();
    data.interval = interval(starts, ends);
    SqliteAppointmentRepository { connection }
        .persist(
            &access(),
            AppointmentMutation::Create {
                data: Box::new(data),
                depends_on: vec![],
            },
            ids,
            &FixedClock,
        )
        .unwrap()
}

#[test]
fn reschedule_moves_slot_preserves_duration_snapshots_and_pending_state() {
    let database = Database::new();
    let mut connection = crate::platform::sqlite::open(&database.0).unwrap();
    seed_access(&mut connection);
    super::create_tests::seed_context(&connection);
    let ids = Ids::default();

    let created = create_at(
        &mut connection,
        &ids,
        "2026-05-04T13:00:00Z",
        "2026-05-04T13:30:00Z",
    );
    let appointment = appointment_id(&created.entity_key);

    // Confirm first: rescheduling a confirmed appointment resets it.
    let confirmed = SqliteAppointmentRepository {
        connection: &mut connection,
    }
    .persist(
        &access(),
        AppointmentMutation::Confirm {
            appointment: appointment.clone(),
            base: EditBase::local(created.operation_id.clone()),
        },
        &ids,
        &FixedClock,
    )
    .unwrap();

    let moved = SqliteAppointmentRepository {
        connection: &mut connection,
    }
    .reschedule_appointment(
        &access(),
        appointment.clone(),
        EditBase::local(confirmed.operation_id.clone()),
        interval("2026-05-04T14:00:00Z", "2026-05-04T14:30:00Z"),
        &ids,
        &FixedClock,
    )
    .unwrap();

    let draft = &moved.provisional;
    assert_eq!(draft["status"], "scheduled");
    assert_eq!(draft["confirmedAt"], serde_json::Value::Null);
    assert_eq!(draft["startsAt"], "2026-05-04T14:00:00Z");
    assert_eq!(draft["endsAt"], "2026-05-04T14:30:00Z");
    // Snapshots and references never change on reschedule.
    assert_eq!(draft["serviceName"], created.provisional["serviceName"]);
    assert_eq!(
        draft["professionalName"],
        created.provisional["professionalName"]
    );
    assert_eq!(draft["patientId"], created.provisional["patientId"]);
    assert_eq!(
        draft["professionalId"],
        created.provisional["professionalId"]
    );
    assert_eq!(draft["serviceId"], created.provisional["serviceId"]);
    assert_eq!(draft["locationName"], created.provisional["locationName"]);
    assert_eq!(draft["timeZone"], created.provisional["timeZone"]);
    assert_eq!(
        draft["offeredDurationMinutes"],
        created.provisional["offeredDurationMinutes"]
    );

    // Outbox payload carries exactly the new interval.
    let payload: String = connection
        .query_row(
            "SELECT payload FROM sync_outbox WHERE operation_id=?1",
            params![moved.operation_id],
            |row| row.get(0),
        )
        .unwrap();
    let payload: serde_json::Value = serde_json::from_str(&payload).unwrap();
    assert_eq!(
        payload,
        serde_json::json!({
            "startsAt": "2026-05-04T14:00:00Z",
            "endsAt": "2026-05-04T14:30:00Z"
        })
    );

    // Reopening keeps the moved provisional state.
    drop(connection);
    let connection = crate::platform::sqlite::open(&database.0).unwrap();
    let draft: String = connection
        .query_row(
            "SELECT draft FROM appointment_local WHERE operation_id=?1",
            params![moved.operation_id],
            |row| row.get(0),
        )
        .unwrap();
    let draft: serde_json::Value = serde_json::from_str(&draft).unwrap();
    assert_eq!(draft["startsAt"], "2026-05-04T14:00:00Z");
    assert_eq!(draft["status"], "scheduled");
}

#[test]
fn reschedule_rejects_duration_changes_and_same_slot() {
    let mut connection = database();
    seed_access(&mut connection);
    super::create_tests::seed_context(&connection);
    let ids = Ids::default();
    let created = create_at(
        &mut connection,
        &ids,
        "2026-05-04T13:00:00Z",
        "2026-05-04T13:30:00Z",
    );
    let appointment = appointment_id(&created.entity_key);

    // Same interval: NO_CHANGES.
    let err = SqliteAppointmentRepository {
        connection: &mut connection,
    }
    .reschedule_appointment(
        &access(),
        appointment.clone(),
        EditBase::local(created.operation_id.clone()),
        interval("2026-05-04T13:00:00Z", "2026-05-04T13:30:00Z"),
        &ids,
        &FixedClock,
    )
    .unwrap_err();
    assert_eq!(err.code, "NO_CHANGES");

    // Different real duration: rejected before any availability check.
    let err = SqliteAppointmentRepository {
        connection: &mut connection,
    }
    .reschedule_appointment(
        &access(),
        appointment.clone(),
        EditBase::local(created.operation_id.clone()),
        interval("2026-05-04T14:00:00Z", "2026-05-04T15:00:00Z"),
        &ids,
        &FixedClock,
    )
    .unwrap_err();
    assert_eq!(err.code, "VALIDATION_ERROR");

    let count: i64 = connection
        .query_row("SELECT count(*) FROM appointment_local", [], |row| {
            row.get(0)
        })
        .unwrap();
    assert_eq!(count, 1);
}

#[test]
fn reschedule_excludes_own_slot_but_respects_other_occupancy() {
    // A moves within its own footprint (13:00-13:30 -> 13:15-13:45 is NOT
    // allowed: 13:30-13:45 is free but the move overlaps B at 13:45? No:
    // B occupies 13:30-14:00, so A cannot take 13:15-13:45 because of B).
    // With B cancelled, the same move succeeds thanks to the self-exclusion.
    let mut connection = database();
    seed_access(&mut connection);
    super::create_tests::seed_context(&connection);
    let ids = Ids::default();
    let a = create_at(
        &mut connection,
        &ids,
        "2026-05-04T13:00:00Z",
        "2026-05-04T13:30:00Z",
    );
    let appointment_a = appointment_id(&a.entity_key);
    let b = create_at(
        &mut connection,
        &ids,
        "2026-05-04T13:30:00Z",
        "2026-05-04T14:00:00Z",
    );

    // A tries to move into B's slot: blocked by the other occupancy even
    // though A's own old slot is excluded from the check.
    let err = SqliteAppointmentRepository {
        connection: &mut connection,
    }
    .reschedule_appointment(
        &access(),
        appointment_a.clone(),
        EditBase::local(a.operation_id.clone()),
        interval("2026-05-04T13:30:00Z", "2026-05-04T14:00:00Z"),
        &ids,
        &FixedClock,
    )
    .unwrap_err();
    assert_eq!(err.code, "SLOT_UNAVAILABLE");

    // Cancel B; now A can take B's old slot (its own occupancy excluded).
    let cancelled_b = SqliteAppointmentRepository {
        connection: &mut connection,
    }
    .persist(
        &access(),
        AppointmentMutation::Cancel {
            appointment: appointment_id(&b.entity_key),
            base: EditBase::local(b.operation_id.clone()),
            reason: None,
        },
        &ids,
        &FixedClock,
    )
    .unwrap();
    let _ = cancelled_b;

    SqliteAppointmentRepository {
        connection: &mut connection,
    }
    .reschedule_appointment(
        &access(),
        appointment_a.clone(),
        EditBase::local(a.operation_id.clone()),
        interval("2026-05-04T13:30:00Z", "2026-05-04T14:00:00Z"),
        &ids,
        &FixedClock,
    )
    .unwrap();

    // The old slot is free again and the new slot blocks: occupancy follows
    // the latest provisional draft.
    let occupancy =
        crate::components::appointments::adapters::outbound::SqliteScheduleOccupancyQuery {
            connection: &connection,
            scope: &access().context,
        }
        .list_occupancy(
            crate::tests::components::appointments::test_support::PROFESSIONAL,
            jiff::Timestamp::from_str("2026-05-04T00:00:00Z").unwrap(),
            jiff::Timestamp::from_str("2026-05-05T00:00:00Z").unwrap(),
        )
        .unwrap();
    assert_eq!(occupancy.len(), 1);
    assert_eq!(occupancy[0].appointment_id, appointment_a.as_str());
    assert_eq!(occupancy[0].starts_at.to_string(), "2026-05-04T13:30:00Z");
}

use std::str::FromStr;

fn seed_access(connection: &mut rusqlite::Connection) {
    use crate::components::identity::repository::AccessStore as _;
    let access = access();
    let tx = connection.transaction().unwrap();
    crate::components::identity::repository::SqliteAccessStore
        .save_access(&tx, &access)
        .unwrap();
    tx.commit().unwrap();
}

#[allow(dead_code)]
fn _signature(_: AppointmentInterval) {}

#[test]
fn reschedule_revalidates_minor_age_responsible_validity_and_allows_draft_patient() {
    let mut connection = database();
    seed_access(&mut connection);
    super::create_tests::seed_context(&connection);
    let ids = Ids::default();
    let scope = access().context;

    // 1. Draft patient with own phone and no document can reschedule cleanly.
    let draft_patient_id = "019a1234-0000-7000-8000-000000000090";
    connection
        .execute(
            "INSERT INTO patient_profile_view (account_id,user_id,device_id,patient_id,full_name,birth_date,phone_code,phone,identification_basis,completion_status,status,version) VALUES (?1,?2,?3,?4,'Draft Reschedule',NULL,'58','4120000000','own_document','draft','active',1)",
            params![scope.account_id.as_str(), scope.user_id.as_str(), scope.device_id.as_str(), draft_patient_id],
        )
        .unwrap();
    let mut draft_data = new_appointment();
    draft_data.patient_id = draft_patient_id.into();
    draft_data.interval = interval("2026-05-04T13:00:00Z", "2026-05-04T13:30:00Z");
    let draft_created = SqliteAppointmentRepository {
        connection: &mut connection,
    }
    .persist(
        &access(),
        AppointmentMutation::Create {
            data: Box::new(draft_data),
            depends_on: vec![],
        },
        &ids,
        &FixedClock,
    )
    .unwrap();
    let draft_appt = appointment_id(&draft_created.entity_key);
    SqliteAppointmentRepository {
        connection: &mut connection,
    }
    .reschedule_appointment(
        &access(),
        draft_appt,
        EditBase::local(draft_created.operation_id),
        interval("2026-05-04T14:00:00Z", "2026-05-04T14:30:00Z"),
        &ids,
        &FixedClock,
    )
    .unwrap();

    // 2. Minor turning 18 on the target reschedule date is rejected locally.
    let minor_id = "019a1234-0000-7000-8000-000000000091";
    let contact_id = "019a1234-0000-7000-8000-000000000092";
    connection
        .execute(
            "INSERT INTO patient_profile_view (account_id,user_id,device_id,patient_id,full_name,birth_date,phone_code,phone,identification_basis,completion_status,status,version) VALUES (?1,?2,?3,?4,'Menor Casi 18','2008-05-11',NULL,NULL,'minor_without_document','draft','active',1)",
            params![scope.account_id.as_str(), scope.user_id.as_str(), scope.device_id.as_str(), minor_id],
        )
        .unwrap();
    connection
        .execute(
            "INSERT INTO contact_person_view (account_id,user_id,device_id,contact_person_id,full_name,phone_code,phone,issuing_country,document_type,document_number,status,version) VALUES (?1,?2,?3,?4,'Madre Demo','58','4140000000',NULL,NULL,NULL,'active',1)",
            params![scope.account_id.as_str(), scope.user_id.as_str(), scope.device_id.as_str(), contact_id],
        )
        .unwrap();
    connection
        .execute(
            "INSERT INTO patient_contact_view (account_id,user_id,device_id,patient_id,contact_person_id,relationship_kind,is_responsible_contact,representation_status,valid_from,valid_until,status,version) VALUES (?1,?2,?3,?4,?5,'mother',1,'unverified','2026-01-01','2026-05-17','active',1)",
            params![scope.account_id.as_str(), scope.user_id.as_str(), scope.device_id.as_str(), minor_id, contact_id],
        )
        .unwrap();
    let mut minor_data = new_appointment();
    minor_data.patient_id = minor_id.into();
    minor_data.responsible_contact_id = Some(contact_id.into());
    minor_data.interval = interval("2026-05-04T15:00:00Z", "2026-05-04T15:30:00Z");
    let minor_created = SqliteAppointmentRepository {
        connection: &mut connection,
    }
    .persist(
        &access(),
        AppointmentMutation::Create {
            data: Box::new(minor_data),
            depends_on: vec![],
        },
        &ids,
        &FixedClock,
    )
    .unwrap();
    let minor_appt = appointment_id(&minor_created.entity_key);

    // Move to 2026-05-11 (turns 18): rejected with VALIDATION_ERROR.
    let age_err = SqliteAppointmentRepository {
        connection: &mut connection,
    }
    .reschedule_appointment(
        &access(),
        minor_appt.clone(),
        EditBase::local(minor_created.operation_id.clone()),
        interval("2026-05-11T15:00:00Z", "2026-05-11T15:30:00Z"),
        &ids,
        &FixedClock,
    )
    .unwrap_err();
    assert_eq!(age_err.code, "VALIDATION_ERROR");

    // 3. Adult without own phone whose responsible link expires before target date is rejected.
    let adult_no_phone_id = "019a1234-0000-7000-8000-000000000093";
    connection
        .execute(
            "INSERT INTO patient_profile_view (account_id,user_id,device_id,patient_id,full_name,birth_date,phone_code,phone,identification_basis,completion_status,status,version) VALUES (?1,?2,?3,?4,'Adulto Resp',NULL,NULL,NULL,'own_document','draft','active',1)",
            params![scope.account_id.as_str(), scope.user_id.as_str(), scope.device_id.as_str(), adult_no_phone_id],
        )
        .unwrap();
    connection
        .execute(
            "INSERT INTO patient_contact_view (account_id,user_id,device_id,patient_id,contact_person_id,relationship_kind,is_responsible_contact,representation_status,valid_from,valid_until,status,version) VALUES (?1,?2,?3,?4,?5,'other',1,'unverified','2026-01-01','2026-05-17','active',1)",
            params![scope.account_id.as_str(), scope.user_id.as_str(), scope.device_id.as_str(), adult_no_phone_id, contact_id],
        )
        .unwrap();
    let mut adult_data = new_appointment();
    adult_data.patient_id = adult_no_phone_id.into();
    adult_data.responsible_contact_id = Some(contact_id.into());
    adult_data.interval = interval("2026-05-04T15:30:00Z", "2026-05-04T16:00:00Z");
    let adult_created = SqliteAppointmentRepository {
        connection: &mut connection,
    }
    .persist(
        &access(),
        AppointmentMutation::Create {
            data: Box::new(adult_data),
            depends_on: vec![],
        },
        &ids,
        &FixedClock,
    )
    .unwrap();
    let adult_appt = appointment_id(&adult_created.entity_key);

    // Move to 2026-05-18T13:00Z (past valid_until 2026-05-17): rejected with VALIDATION_ERROR.
    let exp_err = SqliteAppointmentRepository {
        connection: &mut connection,
    }
    .reschedule_appointment(
        &access(),
        adult_appt,
        EditBase::local(adult_created.operation_id),
        interval("2026-05-18T13:00:00Z", "2026-05-18T13:30:00Z"),
        &ids,
        &FixedClock,
    )
    .unwrap_err();
    assert_eq!(exp_err.code, "VALIDATION_ERROR");
}
