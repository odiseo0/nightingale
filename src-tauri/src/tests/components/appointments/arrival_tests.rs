//! Waiting-room handoff (Ola 2 · T10): migration 0039 defaults, offline
//! lifecycle, solo-doctor flow, cross-state matrix, remote projection, query
//! filtering, and live SSE notification callback.
use super::test_support::{
    Database, FixedClock, Ids, PATIENT, PROFESSIONAL, SERVICE, access, new_appointment, repository,
    snapshots,
};
use crate::components::appointments::adapters::inbound_queries::{
    ListAppointmentsRequest, list_appointments,
};
use crate::components::appointments::adapters::outbound::{
    AppointmentHistoryRecord, AppointmentRecord, appointment_rows, save_appointment,
    save_history_entry,
};
use crate::components::appointments::adapters::projector::AppointmentProjector;
use crate::components::appointments::application::{
    AppointmentMutation, AppointmentRepository, EditBase,
};
use crate::components::appointments::domain::{
    AppointmentId, AppointmentStatus, AppointmentTransition, ArrivalStatus,
    validate_arrival_invariants, validate_arrival_transition,
};
use crate::components::identity::repository::{AccessStore, SqliteAccessStore};
use crate::components::sync::remote::{
    ChangeGroup, ChangeKind, EntityType, SyncChange, apply_groups,
};
use crate::platform::sqlite;
use crate::shared_kernel::{Clock, id::OperationContext};
use jiff::Timestamp;
use rusqlite::params;
use serde_json::json;
use std::str::FromStr;
use std::time::{Duration, SystemTime};

struct OffsetClock(u64);

impl Clock for OffsetClock {
    fn now(&self) -> SystemTime {
        SystemTime::UNIX_EPOCH + Duration::from_millis(self.0)
    }
}

struct ArrivalSeed<'a> {
    arrival_status: &'a str,
    arrived_at: Option<&'a str>,
    consultation_started_at: Option<&'a str>,
    checked_out_at: Option<&'a str>,
}

impl<'a> ArrivalSeed<'a> {
    const fn not_arrived() -> Self {
        Self {
            arrival_status: "not_arrived",
            arrived_at: None,
            consultation_started_at: None,
            checked_out_at: None,
        }
    }
}

fn seed_accepted_appointment(
    c: &mut rusqlite::Connection,
    s: &OperationContext,
    appt_id: &str,
    status: &str,
    arrival: ArrivalSeed<'_>,
) {
    sqlite::in_transaction(c, |tx| {
        save_appointment(
            tx,
            s,
            &AppointmentRecord {
                appointment_id: appt_id.into(),
                patient_id: PATIENT.into(),
                professional_id: PROFESSIONAL.into(),
                service_id: SERVICE.into(),
                responsible_contact_id: None,
                starts_at: "2026-11-04T20:00:00Z".into(),
                ends_at: "2026-11-04T20:30:00Z".into(),
                status: status.into(),
                confirmed_at: (status == "confirmed").then(|| "2026-11-04T19:00:00Z".into()),
                arrival_status: arrival.arrival_status.into(),
                arrived_at: arrival.arrived_at.map(str::to_owned),
                consultation_started_at: arrival.consultation_started_at.map(str::to_owned),
                checked_out_at: arrival.checked_out_at.map(str::to_owned),
                snapshots: snapshots(),
                booking_reason: None,
                created_at: Some("2026-11-04T18:00:00Z".into()),
                updated_at: Some("2026-11-04T19:00:00Z".into()),
                version: 1,
            },
        )?;
        save_history_entry(
            tx,
            s,
            &AppointmentHistoryRecord {
                appointment_id: appt_id.into(),
                version: 1,
                action: "created".into(),
                actor_kind: "staff".into(),
                actor_user_id: Some(s.user_id.as_str().into()),
                actor_contact_person_id: None,
                change_reason: None,
                changed_at: "2026-11-04T18:00:00Z".into(),
                starts_at: "2026-11-04T20:00:00Z".into(),
                ends_at: "2026-11-04T20:30:00Z".into(),
                status: status.into(),
                confirmed_at: (status == "confirmed").then(|| "2026-11-04T19:00:00Z".into()),
                arrival_status: arrival.arrival_status.into(),
                arrived_at: arrival.arrived_at.map(str::to_owned),
                consultation_started_at: arrival.consultation_started_at.map(str::to_owned),
                checked_out_at: arrival.checked_out_at.map(str::to_owned),
                snapshots: snapshots(),
            },
        )
    })
    .unwrap();
}

#[test]
fn migration_0039_defaults_existing_rows_to_not_arrived_and_preserves_local_intentions() {
    let db = Database::new();
    let c = rusqlite::Connection::open(&db.0).unwrap();
    let s = access().context;

    // Apply all migrations strictly before 0039.
    for v in 1..=38 {
        let name = match v {
            1 => "0001_schema",
            2 => "0002_sync_outbox",
            3 => "0003_identity_access",
            4 => "0004_sync_control",
            5 => "0005_account",
            6 => "0006_services",
            7 => "0007_patients",
            8 => "0008_scheduling",
            9 => "0009_appointment_occupancy",
            10 => "0010_appointments",
            11 => "0011_identity_clinical_access",
            12 => "0012_clinical_records",
            13 => "0013_clinical_stage_three",
            14 => "0014_appointment_booking_reason",
            15 => "0015_account_communications_policy",
            16 => "0016_identity_clinical_document_access",
            17 => "0017_clinical_documents",
            18 => "0018_account_specialty_modules",
            19 => "0019_pediatric_measurements_and_perinatal",
            20 => "0020_pediatric_immunizations_extended",
            21 => "0021_pediatric_development_and_screenings",
            22 => "0022_clinical_documents_parent_guidance",
            23 => "0023_dental_odontogram_and_periodontogram",
            24 => "0024_dental_sessions_and_lab_orders",
            25 => "0025_clinical_documents_informed_consent",
            26 => "0026_pediatric_dental_preventive",
            27 => "0027_clinical_documents_parent_guidance_actions",
            28 => "0028_identity_inventory_access",
            29 => "0029_inventory",
            30 => "0030_inventory_batch_quarantine_reason",
            31 => "0031_service_prices",
            32 => "0032_account_onboarding_preference",
            33 => "0033_patients_ve_legal_fields",
            34 => "0034_pediatrics_ve_clinical",
            35 => "0035_identity_billing_access",
            36 => "0036_service_offer_prices",
            37 => "0037_billing",
            38 => "0038_general_medicine_core",
            _ => unreachable!(),
        };
        let path = format!("{}/migrations/{name}.sql", env!("CARGO_MANIFEST_DIR"));
        let sql = std::fs::read_to_string(path).unwrap();
        c.execute_batch(&sql).unwrap();
    }

    let appt_id = "019a1234-0000-7000-8000-000000000501";
    c.execute(
        "INSERT INTO appointment_view (account_id,user_id,device_id,appointment_id,patient_id,professional_id,service_id,responsible_contact_id,starts_at,ends_at,status,confirmed_at,service_name_snapshot,offered_duration_minutes_snapshot,professional_name_snapshot,location_name_snapshot,location_address_snapshot,location_country_snapshot,location_state_snapshot,location_city_snapshot,time_zone_snapshot,created_at,updated_at,version) VALUES (?1,?2,?3,?4,?5,?6,?7,NULL,'2026-11-04T20:00:00Z','2026-11-04T20:30:00Z','confirmed','2026-11-04T19:00:00Z','Consulta',30,'Dra. Demo','Sede','Av. 1','VE','DC','Caracas','America/Caracas',NULL,NULL,1)",
        params![s.account_id.as_str(), s.user_id.as_str(), s.device_id.as_str(), appt_id, PATIENT, PROFESSIONAL, SERVICE],
    )
    .unwrap();
    c.execute(
        "INSERT INTO appointment_local (account_id,user_id,device_id,operation_id,appointment_id,action,expected_version,base_operation_id,depends_on,payload,draft,created_at) VALUES (?1,?2,?3,'019a1234-0000-7000-8000-000000000502',?4,'ConfirmAppointment',1,NULL,'[]','{}','{}',10)",
        params![s.account_id.as_str(), s.user_id.as_str(), s.device_id.as_str(), appt_id],
    )
    .unwrap();
    drop(c);

    let c = sqlite::open(&db.0).unwrap();
    let version: i64 = c
        .pragma_query_value(None, "user_version", |row| row.get(0))
        .unwrap();
    assert_eq!(version, 41);

    let (arrival_status, arrived_at, started_at, out_at): (String, Option<String>, Option<String>, Option<String>) = c
        .query_row(
            "SELECT arrival_status, arrived_at, consultation_started_at, checked_out_at FROM appointment_view WHERE appointment_id=?1",
            params![appt_id],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
        )
        .unwrap();
    assert_eq!(arrival_status, "not_arrived");
    assert_eq!(arrived_at, None);
    assert_eq!(started_at, None);
    assert_eq!(out_at, None);

    let local_count: i64 = c
        .query_row("SELECT count(*) FROM appointment_local", [], |row| {
            row.get(0)
        })
        .unwrap();
    assert_eq!(local_count, 1);
}

#[test]
fn offline_reception_doctor_checkout_chain_survives_reopen_and_queues_empty_payloads() {
    let db = Database::new();
    let acc = access();
    let s = acc.context.clone();
    let appt_id_str = "019a1234-0000-7000-8000-000000000601";
    let appt_id: AppointmentId = appt_id_str.to_owned().try_into().unwrap();
    let ids = Ids::default();

    let mut c = sqlite::open(&db.0).unwrap();
    let tx = c.transaction().unwrap();
    SqliteAccessStore.save_access(&tx, &acc).unwrap();
    tx.commit().unwrap();
    seed_accepted_appointment(
        &mut c,
        &s,
        appt_id_str,
        "confirmed",
        ArrivalSeed::not_arrived(),
    );

    // 1) CheckInAppointment (arrival_status = waiting)
    let r1 = repository(&mut c)
        .check_in_appointment(
            &acc,
            appt_id.clone(),
            EditBase::accepted(1),
            &ids,
            &OffsetClock(1_793_822_100_000),
        )
        .unwrap();
    assert_eq!(r1.provisional["arrivalStatus"], "waiting");
    assert!(r1.provisional["arrivedAt"].is_string());

    // 2) StartAppointmentConsultation (waiting -> in_consultation, keeps arrivedAt)
    let r2 = repository(&mut c)
        .start_appointment_consultation(
            &acc,
            appt_id.clone(),
            EditBase::local(r1.operation_id.clone()),
            &ids,
            &OffsetClock(1_793_822_400_000),
        )
        .unwrap();
    assert_eq!(r2.provisional["arrivalStatus"], "in_consultation");
    assert_eq!(r2.provisional["arrivedAt"], r1.provisional["arrivedAt"]);
    assert!(r2.provisional["consultationStartedAt"].is_string());

    // 3) CompleteAppointment while in_consultation (allowed, keeps arrival_status)
    let r3 = repository(&mut c)
        .complete_appointment(
            &acc,
            appt_id.clone(),
            EditBase::local(r2.operation_id.clone()),
            None,
            &ids,
            &OffsetClock(1_793_823_500_000),
        )
        .unwrap();
    assert_eq!(r3.provisional["status"], "completed");
    assert_eq!(r3.provisional["arrivalStatus"], "in_consultation");

    // 4) CheckOutAppointment AFTER status is completed
    let r4 = repository(&mut c)
        .check_out_appointment(
            &acc,
            appt_id.clone(),
            EditBase::local(r3.operation_id.clone()),
            &ids,
            &OffsetClock(1_793_823_800_000),
        )
        .unwrap();
    assert_eq!(r4.provisional["status"], "completed");
    assert_eq!(r4.provisional["arrivalStatus"], "checked_out");
    assert!(r4.provisional["checkedOutAt"].is_string());
    drop(c);

    // Reopen database from disk and verify survival + outbox payloads
    let c = sqlite::open(&db.0).unwrap();
    let rows = appointment_rows(&c, &s).unwrap();
    let row = rows
        .iter()
        .find(|item| {
            item.visible()
                .is_some_and(|v| v.appointment_id == appt_id_str)
        })
        .unwrap();
    let visible = row.visible().unwrap();
    assert_eq!(visible.status, "completed");
    assert_eq!(visible.arrival_status, "checked_out");
    assert!(visible.arrived_at.is_some());
    assert!(visible.consultation_started_at.is_some());
    assert!(visible.checked_out_at.is_some());

    let outbox: Vec<(String, String)> = c
        .prepare("SELECT action, payload FROM sync_outbox ORDER BY expected_version")
        .unwrap()
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))
        .unwrap()
        .collect::<rusqlite::Result<_>>()
        .unwrap();
    assert_eq!(
        outbox,
        vec![
            ("CheckInAppointment".into(), "{}".into()),
            ("StartAppointmentConsultation".into(), "{}".into()),
            ("CompleteAppointment".into(), "{}".into()),
            ("CheckOutAppointment".into(), "{}".into()),
        ]
    );
}

#[test]
fn solo_doctor_flow_and_cross_state_rejections_and_permissions() {
    let mut c = sqlite::open(std::path::Path::new(":memory:")).unwrap();
    let acc = access();
    let s = acc.context.clone();
    let tx = c.transaction().unwrap();
    SqliteAccessStore.save_access(&tx, &acc).unwrap();
    tx.commit().unwrap();
    let ids = Ids::default();

    // Solo doctor: start directly from not_arrived (arrivedAt remains null)
    let solo_id_str = "019a1234-0000-7000-8000-000000000602";
    let solo_id: AppointmentId = solo_id_str.to_owned().try_into().unwrap();
    seed_accepted_appointment(
        &mut c,
        &s,
        solo_id_str,
        "scheduled",
        ArrivalSeed::not_arrived(),
    );
    let started = repository(&mut c)
        .start_appointment_consultation(
            &acc,
            solo_id.clone(),
            EditBase::accepted(1),
            &ids,
            &FixedClock,
        )
        .unwrap();
    assert_eq!(started.provisional["arrivalStatus"], "in_consultation");
    assert!(started.provisional["arrivedAt"].is_null());

    // Complete directly from not_arrived without CheckIn
    let direct_id_str = "019a1234-0000-7000-8000-000000000603";
    let direct_id: AppointmentId = direct_id_str.to_owned().try_into().unwrap();
    seed_accepted_appointment(
        &mut c,
        &s,
        direct_id_str,
        "scheduled",
        ArrivalSeed::not_arrived(),
    );
    let completed = repository(&mut c)
        .complete_appointment(
            &acc,
            direct_id,
            EditBase::accepted(1),
            None,
            &ids,
            &OffsetClock(1_793_823_500_000),
        )
        .unwrap();
    assert_eq!(completed.provisional["status"], "completed");
    assert_eq!(completed.provisional["arrivalStatus"], "not_arrived");

    // Permission check rejects when action is absent from allowed_actions
    let mut denied_acc = access();
    denied_acc
        .allowed_actions
        .retain(|a| a != "CheckInAppointment");
    let perm_id_str = "019a1234-0000-7000-8000-000000000604";
    let perm_id: AppointmentId = perm_id_str.to_owned().try_into().unwrap();
    seed_accepted_appointment(
        &mut c,
        &s,
        perm_id_str,
        "scheduled",
        ArrivalSeed::not_arrived(),
    );
    let err = repository(&mut c)
        .check_in_appointment(
            &denied_acc,
            perm_id,
            EditBase::accepted(1),
            &ids,
            &FixedClock,
        )
        .unwrap_err();
    assert_eq!(err.code, "PERMISSION_DENIED");

    // Cross-state transition matrix (mirroring API tests)
    use AppointmentStatus as S;
    use AppointmentTransition as T;
    use ArrivalStatus as A;
    let invalid = [
        (T::CheckIn, S::Cancelled, A::NotArrived),
        (T::CheckIn, S::Completed, A::NotArrived),
        (T::CheckIn, S::Scheduled, A::Waiting),
        (T::StartConsultation, S::Completed, A::NotArrived),
        (T::StartConsultation, S::Scheduled, A::InConsultation),
        (T::CheckOut, S::Scheduled, A::NotArrived),
        (T::CheckOut, S::Confirmed, A::Waiting),
        (T::CheckOut, S::Completed, A::CheckedOut),
        (T::Cancel, S::Scheduled, A::InConsultation),
        (T::Cancel, S::Confirmed, A::CheckedOut),
        (T::Reschedule, S::Scheduled, A::InConsultation),
        (T::Confirm, S::Scheduled, A::Waiting),
        (T::MarkNoShow, S::Scheduled, A::Waiting),
        (T::Complete, S::Confirmed, A::Waiting),
    ];
    for (tr, st, ar) in invalid {
        assert_eq!(
            validate_arrival_transition(tr, st, ar).unwrap_err().code,
            "INVALID_STATE_TRANSITION",
            "expected rejection for ({tr:?}, {st:?}, {ar:?})"
        );
    }

    // Cancel from waiting resets arrival_status and clears arrived_at
    let cancel_id_str = "019a1234-0000-7000-8000-000000000605";
    let cancel_id: AppointmentId = cancel_id_str.to_owned().try_into().unwrap();
    seed_accepted_appointment(
        &mut c,
        &s,
        cancel_id_str,
        "confirmed",
        ArrivalSeed {
            arrival_status: "waiting",
            arrived_at: Some("2026-11-04T19:50:00Z"),
            consultation_started_at: None,
            checked_out_at: None,
        },
    );
    let cancelled = repository(&mut c)
        .persist(
            &acc,
            AppointmentMutation::Cancel {
                appointment: cancel_id,
                base: EditBase::accepted(1),
                reason: None,
            },
            &ids,
            &FixedClock,
        )
        .unwrap();
    assert_eq!(cancelled.provisional["status"], "cancelled");
    assert_eq!(cancelled.provisional["arrivalStatus"], "not_arrived");
    assert!(cancelled.provisional["arrivedAt"].is_null());

    // Create initializes not_arrived
    let created = repository(&mut c)
        .persist(
            &acc,
            AppointmentMutation::Create {
                data: Box::new(new_appointment()),
                depends_on: vec![],
            },
            &ids,
            &FixedClock,
        )
        .unwrap();
    assert_eq!(created.provisional["arrivalStatus"], "not_arrived");
}

#[test]
fn projector_validates_and_projects_arrival_fields_and_list_filters_by_arrival_status() {
    let mut c = sqlite::open(std::path::Path::new(":memory:")).unwrap();
    let acc = access();
    let s = acc.context.clone();
    let tx = c.transaction().unwrap();
    SqliteAccessStore
        .save_context(
            &tx,
            &crate::components::identity::domain::IdentityContext {
                issuer: "https://issuer.example".into(),
                subject: "subject".into(),
                user_id: s.user_id.clone(),
                selected_account_id: Some(s.account_id.clone()),
            },
        )
        .unwrap();
    SqliteAccessStore.save_access(&tx, &acc).unwrap();
    tx.commit().unwrap();
    let appt_id = "019a1234-0000-7000-8000-000000000701";

    let group = ChangeGroup {
        group_id: uuid::Uuid::now_v7().to_string().try_into().unwrap(),
        operation_id: uuid::Uuid::now_v7().to_string().try_into().unwrap(),
        accepted_at: "2026-11-04T19:55:00Z".into(),
        changes: vec![
            SyncChange {
                entity_type: EntityType::Appointment,
                entity_key: json!(appt_id),
                entity_version: 2,
                change_kind: ChangeKind::Upsert,
                state: json!({
                    "id": appt_id,
                    "accountId": s.account_id,
                    "patientId": PATIENT,
                    "professionalId": PROFESSIONAL,
                    "serviceId": SERVICE,
                    "responsibleContactId": null,
                    "startsAt": "2026-11-04T20:00:00Z",
                    "endsAt": "2026-11-04T20:30:00Z",
                    "status": "confirmed",
                    "confirmedAt": "2026-11-04T19:00:00Z",
                    "arrivalStatus": "waiting",
                    "arrivedAt": "2026-11-04T19:50:00Z",
                    "consultationStartedAt": null,
                    "checkedOutAt": null,
                    "serviceNameSnapshot": "Consulta",
                    "offeredDurationMinutesSnapshot": 30,
                    "professionalNameSnapshot": "Dra. Prueba",
                    "locationNameSnapshot": "Sede",
                    "locationAddressSnapshot": "Av. 1",
                    "locationCountrySnapshot": "VE",
                    "locationStateSnapshot": "DC",
                    "locationCitySnapshot": "Caracas",
                    "timeZoneSnapshot": "America/Caracas",
                    "createdAt": "2026-11-04T18:00:00Z",
                    "updatedAt": "2026-11-04T19:50:00Z",
                    "version": 2
                }),
            },
            SyncChange {
                entity_type: EntityType::AppointmentHistory,
                entity_key: json!(appt_id),
                entity_version: 2,
                change_kind: ChangeKind::Upsert,
                state: json!({
                    "appointmentId": appt_id,
                    "accountId": s.account_id,
                    "version": 2,
                    "startsAt": "2026-11-04T20:00:00Z",
                    "endsAt": "2026-11-04T20:30:00Z",
                    "items": [
                        {
                            "appointmentId": appt_id,
                            "accountId": s.account_id,
                            "version": 1,
                            "action": "created",
                            "actorKind": "staff",
                            "actorUserId": s.user_id,
                            "actorContactPersonId": null,
                            "changeReason": null,
                            "changedAt": "2026-11-04T18:00:00Z",
                            "startsAt": "2026-11-04T20:00:00Z",
                            "endsAt": "2026-11-04T20:30:00Z",
                            "status": "scheduled",
                            "confirmedAt": null,
                            "arrivalStatus": "not_arrived",
                            "arrivedAt": null,
                            "consultationStartedAt": null,
                            "checkedOutAt": null,
                            "serviceNameSnapshot": "Consulta",
                            "offeredDurationMinutesSnapshot": 30,
                            "professionalNameSnapshot": "Dra. Prueba",
                            "locationNameSnapshot": "Sede",
                            "locationAddressSnapshot": "Av. 1",
                            "locationCountrySnapshot": "VE",
                            "locationStateSnapshot": "DC",
                            "locationCitySnapshot": "Caracas",
                            "timeZoneSnapshot": "America/Caracas",
                            "responsibleContactId": null
                        },
                        {
                            "appointmentId": appt_id,
                            "accountId": s.account_id,
                            "version": 2,
                            "action": "checked_in",
                            "actorKind": "staff",
                            "actorUserId": s.user_id,
                            "actorContactPersonId": null,
                            "changeReason": null,
                            "changedAt": "2026-11-04T19:50:00Z",
                            "startsAt": "2026-11-04T20:00:00Z",
                            "endsAt": "2026-11-04T20:30:00Z",
                            "status": "confirmed",
                            "confirmedAt": "2026-11-04T19:00:00Z",
                            "arrivalStatus": "waiting",
                            "arrivedAt": "2026-11-04T19:50:00Z",
                            "consultationStartedAt": null,
                            "checkedOutAt": null,
                            "serviceNameSnapshot": "Consulta",
                            "offeredDurationMinutesSnapshot": 30,
                            "professionalNameSnapshot": "Dra. Prueba",
                            "locationNameSnapshot": "Sede",
                            "locationAddressSnapshot": "Av. 1",
                            "locationCountrySnapshot": "VE",
                            "locationStateSnapshot": "DC",
                            "locationCitySnapshot": "Caracas",
                            "timeZoneSnapshot": "America/Caracas",
                            "responsibleContactId": null
                        }
                    ]
                }),
            },
        ],
    };

    apply_groups(&mut c, &s, &[group], &AppointmentProjector).unwrap();

    let waiting = list_appointments(
        &mut c,
        ListAppointmentsRequest {
            from: "2026-11-04T00:00:00Z".into(),
            until: "2026-11-05T00:00:00Z".into(),
            professional_id: None,
            service_id: None,
            patient_id: None,
            status: None,
            arrival_status: Some("waiting".into()),
            page: Some(1),
            shows: Some(50),
        },
    )
    .unwrap();
    assert_eq!(waiting.total, 1);
    assert_eq!(
        waiting.items[0].visible().unwrap().arrival_status,
        "waiting"
    );

    let empty = list_appointments(
        &mut c,
        ListAppointmentsRequest {
            from: "2026-11-04T00:00:00Z".into(),
            until: "2026-11-05T00:00:00Z".into(),
            professional_id: None,
            service_id: None,
            patient_id: None,
            status: None,
            arrival_status: Some("checked_out".into()),
            page: Some(1),
            shows: Some(50),
        },
    )
    .unwrap();
    assert_eq!(empty.total, 0);

    // Invalid timestamp invariant rejected
    let t1 = Timestamp::from_str("2026-11-04T20:00:00Z").unwrap();
    let t0 = Timestamp::from_str("2026-11-04T19:50:00Z").unwrap();
    assert!(
        validate_arrival_invariants(
            AppointmentStatus::Confirmed,
            ArrivalStatus::InConsultation,
            Some(t1),
            Some(t0),
            None
        )
        .is_err()
    );

    // Explicit JSON null for arrivalStatus is rejected by remote models
    let null_arrival: serde_json::Value = json!({
        "entityType": "appointment",
        "state": {
            "id": appt_id,
            "accountId": s.account_id,
            "patientId": PATIENT,
            "professionalId": PROFESSIONAL,
            "serviceId": SERVICE,
            "responsibleContactId": null,
            "startsAt": "2026-11-04T20:00:00Z",
            "endsAt": "2026-11-04T20:30:00Z",
            "status": "confirmed",
            "confirmedAt": "2026-11-04T19:00:00Z",
            "arrivalStatus": null,
            "arrivedAt": null,
            "consultationStartedAt": null,
            "checkedOutAt": null,
            "serviceNameSnapshot": "Consulta",
            "offeredDurationMinutesSnapshot": 30,
            "professionalNameSnapshot": "Dra. Prueba",
            "locationNameSnapshot": "Sede",
            "locationAddressSnapshot": "Av. 1",
            "locationCountrySnapshot": "VE",
            "locationStateSnapshot": "DC",
            "locationCitySnapshot": "Caracas",
            "timeZoneSnapshot": "America/Caracas",
            "createdAt": "2026-11-04T18:00:00Z",
            "updatedAt": "2026-11-04T19:50:00Z",
            "version": 2
        }
    });
    assert!(
        serde_json::from_value::<crate::components::sync::adapters::remote_models::RemoteState>(
            null_arrival
        )
        .is_err(),
        "explicit null arrivalStatus must be rejected"
    );

    // Mismatched operational timestamp in history at exact same version is rejected
    let mismatched_hist_group = ChangeGroup {
        group_id: uuid::Uuid::now_v7().to_string().try_into().unwrap(),
        operation_id: uuid::Uuid::now_v7().to_string().try_into().unwrap(),
        accepted_at: "2026-11-04T19:56:00Z".into(),
        changes: vec![SyncChange {
            entity_type: EntityType::AppointmentHistory,
            entity_key: json!("019a1234-0000-7000-8000-000000000702"),
            entity_version: 1,
            change_kind: ChangeKind::Upsert,
            state: json!({
                "appointmentId": "019a1234-0000-7000-8000-000000000702",
                "accountId": s.account_id,
                "version": 1,
                "startsAt": "2026-11-04T20:00:00Z",
                "endsAt": "2026-11-04T20:30:00Z",
                "items": [{
                    "appointmentId": "019a1234-0000-7000-8000-000000000702",
                    "accountId": s.account_id,
                    "version": 1,
                    "action": "checked_in",
                    "actorKind": "staff",
                    "actorUserId": s.user_id,
                    "actorContactPersonId": null,
                    "changeReason": null,
                    "changedAt": "2026-11-04T19:51:00Z",
                    "startsAt": "2026-11-04T20:00:00Z",
                    "endsAt": "2026-11-04T20:30:00Z",
                    "status": "confirmed",
                    "confirmedAt": "2026-11-04T19:00:00Z",
                    "arrivalStatus": "waiting",
                    "arrivedAt": "2026-11-04T19:51:00Z",
                    "consultationStartedAt": null,
                    "checkedOutAt": null,
                    "serviceNameSnapshot": "Consulta",
                    "offeredDurationMinutesSnapshot": 30,
                    "professionalNameSnapshot": "Dra. Prueba",
                    "locationNameSnapshot": "Sede",
                    "locationAddressSnapshot": "Av. 1",
                    "locationCountrySnapshot": "VE",
                    "locationStateSnapshot": "DC",
                    "locationCitySnapshot": "Caracas",
                    "timeZoneSnapshot": "America/Caracas",
                    "responsibleContactId": null
                }]
            }),
        }],
    };
    seed_accepted_appointment(
        &mut c,
        &s,
        "019a1234-0000-7000-8000-000000000702",
        "confirmed",
        ArrivalSeed {
            arrival_status: "waiting",
            arrived_at: Some("2026-11-04T19:50:00Z"),
            consultation_started_at: None,
            checked_out_at: None,
        },
    );
    c.execute(
        "DELETE FROM appointment_history_view WHERE appointment_id='019a1234-0000-7000-8000-000000000702'",
        [],
    )
    .unwrap();
    assert!(
        apply_groups(&mut c, &s, &[mismatched_hist_group], &AppointmentProjector).is_err(),
        "history with mismatched arrivedAt at same version must be rejected"
    );
}

#[test]
fn sse_changes_available_projects_arrival_status_and_triggers_callback() {
    use crate::components::sync::coordinator::{SyncCoordinator, SyncEngine};
    use crate::platform::{config::APIConfig, http::APITransport};
    use crate::tests::components::sync::download_tests::{
        Database as SyncDb, access as sync_access, credential, scope as sync_scope,
    };
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::sync::{
        Arc,
        atomic::{AtomicUsize, Ordering},
    };

    tauri::async_runtime::block_on(async {
        let db = SyncDb::new();
        let s = sync_scope();
        let appt_id = "019a1234-0000-7000-8000-000000000799";
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/", listener.local_addr().unwrap());
        let handle = std::thread::spawn(move || {
            for n in 0..3 {
                let (mut stream, _) = listener.accept().unwrap();
                stream
                    .set_read_timeout(Some(Duration::from_secs(5)))
                    .unwrap();
                let mut req = Vec::new();
                while !req.windows(4).any(|w| w == b"\r\n\r\n") {
                    let mut buf = [0; 4096];
                    let read = stream.read(&mut buf).unwrap();
                    assert!(read > 0);
                    req.extend_from_slice(&buf[..read]);
                }
                let req = String::from_utf8(req).unwrap();
                if n == 0 {
                    let body = format!(
                        "event: changes_available\ndata: {{\"accountId\":\"{}\",\"cursor\":\"adv\"}}\n\nevent: access_revoked\n\n",
                        s.account_id.as_str()
                    );
                    write!(stream, "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}", body.len(), body).unwrap();
                } else {
                    let body = if req.contains("/access ") {
                        sync_access(1, "active").to_string()
                    } else {
                        json!({
                            "groups": [{
                                "groupId": "019a1234-0000-7000-8000-000000000801",
                                "operationId": "019a1234-0000-7000-8000-000000000802",
                                "acceptedAt": "2026-11-04T19:50:00Z",
                                "changes": [{
                                    "entityType": "appointment",
                                    "entityKey": appt_id,
                                    "entityVersion": 2,
                                    "changeKind": "upsert",
                                    "state": {
                                        "id": appt_id,
                                        "accountId": s.account_id.as_str(),
                                        "patientId": PATIENT,
                                        "professionalId": PROFESSIONAL,
                                        "serviceId": SERVICE,
                                        "responsibleContactId": null,
                                        "startsAt": "2026-11-04T20:00:00Z",
                                        "endsAt": "2026-11-04T20:30:00Z",
                                        "status": "confirmed",
                                        "confirmedAt": "2026-11-04T19:00:00Z",
                                        "arrivalStatus": "waiting",
                                        "arrivedAt": "2026-11-04T19:50:00Z",
                                        "consultationStartedAt": null,
                                        "checkedOutAt": null,
                                        "serviceNameSnapshot": "Consulta",
                                        "offeredDurationMinutesSnapshot": 30,
                                        "professionalNameSnapshot": "Dra. Prueba",
                                        "locationNameSnapshot": "Sede",
                                        "locationAddressSnapshot": "Av. 1",
                                        "locationCountrySnapshot": "VE",
                                        "locationStateSnapshot": "DC",
                                        "locationCitySnapshot": "Caracas",
                                        "timeZoneSnapshot": "America/Caracas",
                                        "createdAt": "2026-11-04T18:00:00Z",
                                        "updatedAt": "2026-11-04T19:50:00Z",
                                        "version": 2
                                    }
                                }]
                            }],
                            "nextCursor": "applied-arrival",
                            "hasMore": false
                        })
                        .to_string()
                    };
                    write!(stream, "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}", body.len(), body).unwrap();
                }
            }
        });

        let config = APIConfig::parse(&url).unwrap();
        let http = APITransport::new(APIConfig::parse(&url).unwrap()).unwrap();
        let coord = SyncCoordinator::default();
        let hits = Arc::new(AtomicUsize::new(0));
        let hits_clone = hits.clone();
        let outcome = SyncEngine {
            http: &http,
            database: &db.data,
            coordinator: &coord,
        }
        .listen_once_with(
            &credential(&config),
            &sync_scope(),
            &AppointmentProjector,
            move || {
                hits_clone.fetch_add(1, Ordering::SeqCst);
            },
        )
        .await
        .unwrap();
        assert_eq!(
            outcome,
            crate::components::sync::events::StreamOutcome::Revoked {
                auth_invalidated: false,
            }
        );
        assert_eq!(hits.load(Ordering::SeqCst), 1);

        let c = db.data.lock().unwrap();
        let projected: String = c
            .query_row(
                "SELECT arrival_status FROM appointment_view WHERE appointment_id=?1",
                params![appt_id],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(projected, "waiting");
        handle.join().unwrap();
    });
}

#[test]
fn reschedule_from_waiting_resets_arrival_and_resolve_conflict_guards_in_consultation() {
    use crate::components::appointments::domain::{AppointmentInterval, MinuteInstant};

    let mut c = sqlite::open(std::path::Path::new(":memory:")).unwrap();
    let acc = access();
    let s = acc.context.clone();
    let tx = c.transaction().unwrap();
    SqliteAccessStore.save_access(&tx, &acc).unwrap();
    tx.commit().unwrap();
    let ids = Ids::default();

    // Seed waiting appointment and reschedule via intents/persist (verifies reset_arrival).
    let waiting_id_str = "019a1234-0000-7000-8000-000000000901";
    let waiting_id: AppointmentId = waiting_id_str.to_owned().try_into().unwrap();
    seed_accepted_appointment(
        &mut c,
        &s,
        waiting_id_str,
        "confirmed",
        ArrivalSeed {
            arrival_status: "waiting",
            arrived_at: Some("2026-11-04T19:50:00Z"),
            consultation_started_at: None,
            checked_out_at: None,
        },
    );
    let interval = AppointmentInterval::new(
        MinuteInstant::parse("2026-11-04T21:00:00Z").unwrap(),
        MinuteInstant::parse("2026-11-04T21:30:00Z").unwrap(),
    )
    .unwrap();
    let rescheduled = repository(&mut c)
        .persist(
            &acc,
            AppointmentMutation::Reschedule {
                appointment: waiting_id.clone(),
                base: EditBase::accepted(1),
                interval,
            },
            &ids,
            &FixedClock,
        )
        .unwrap();
    assert_eq!(rescheduled.provisional["status"], "scheduled");
    assert_eq!(rescheduled.provisional["arrivalStatus"], "not_arrived");
    assert!(rescheduled.provisional["arrivedAt"].is_null());

    // resolve_conflict_reschedule rejects in_consultation and checked_out accepted rows.
    for (id_str, arrival_status, arrived_at, started_at, out_at) in [
        (
            "019a1234-0000-7000-8000-000000000902",
            "in_consultation",
            Some("2026-11-04T19:50:00Z"),
            Some("2026-11-04T20:00:00Z"),
            None,
        ),
        (
            "019a1234-0000-7000-8000-000000000903",
            "checked_out",
            Some("2026-11-04T19:50:00Z"),
            Some("2026-11-04T20:00:00Z"),
            Some("2026-11-04T20:25:00Z"),
        ),
    ] {
        seed_accepted_appointment(
            &mut c,
            &s,
            id_str,
            "confirmed",
            ArrivalSeed {
                arrival_status,
                arrived_at,
                consultation_started_at: started_at,
                checked_out_at: out_at,
            },
        );
        let err = repository(&mut c)
            .resolve_conflict_reschedule(
                &acc,
                id_str.to_owned().try_into().unwrap(),
                1,
                interval,
                &ids,
                &FixedClock,
            )
            .unwrap_err();
        assert_eq!(err.code, "INVALID_STATE_TRANSITION");
    }

    // Seed account/patient/service/schedule via shared helper so resolve_conflict_reschedule succeeds on waiting row.
    let waiting_conflict = "019a1234-0000-7000-8000-000000000904";
    seed_accepted_appointment(
        &mut c,
        &s,
        waiting_conflict,
        "confirmed",
        ArrivalSeed {
            arrival_status: "waiting",
            arrived_at: Some("2026-11-04T19:50:00Z"),
            consultation_started_at: None,
            checked_out_at: None,
        },
    );
    super::create_tests::seed_context(&c);
    let valid_slot = AppointmentInterval::new(
        MinuteInstant::parse("2026-05-04T14:00:00Z").unwrap(),
        MinuteInstant::parse("2026-05-04T14:30:00Z").unwrap(),
    )
    .unwrap();
    let conflict_id: AppointmentId = waiting_conflict.to_owned().try_into().unwrap();
    let conflicting_prop = repository(&mut c)
        .persist(
            &acc,
            AppointmentMutation::Reschedule {
                appointment: conflict_id.clone(),
                base: EditBase::accepted(1),
                interval: AppointmentInterval::new(
                    MinuteInstant::parse("2026-05-04T15:00:00Z").unwrap(),
                    MinuteInstant::parse("2026-05-04T15:30:00Z").unwrap(),
                )
                .unwrap(),
            },
            &ids,
            &FixedClock,
        )
        .unwrap();
    c.execute(
        "UPDATE sync_outbox SET status='conflict' WHERE operation_id=?1",
        params![conflicting_prop.operation_id],
    )
    .unwrap();
    let resolved = repository(&mut c)
        .resolve_conflict_reschedule(&acc, conflict_id, 1, valid_slot, &ids, &FixedClock)
        .unwrap();
    assert_eq!(resolved.provisional["status"], "scheduled");
    assert_eq!(resolved.provisional["arrivalStatus"], "not_arrived");
    assert!(resolved.provisional["arrivedAt"].is_null());
}

#[test]
fn check_in_provisional_retires_only_when_appointment_and_history_reach_version() {
    let mut c = sqlite::open(std::path::Path::new(":memory:")).unwrap();
    let acc = access();
    let s = acc.context.clone();
    let tx = c.transaction().unwrap();
    SqliteAccessStore.save_access(&tx, &acc).unwrap();
    tx.commit().unwrap();
    let ids = Ids::default();

    let appt_id_str = "019a1234-0000-7000-8000-000000000910";
    let appt_id: AppointmentId = appt_id_str.to_owned().try_into().unwrap();
    seed_accepted_appointment(
        &mut c,
        &s,
        appt_id_str,
        "confirmed",
        ArrivalSeed::not_arrived(),
    );

    let r1 = repository(&mut c)
        .check_in_appointment(
            &acc,
            appt_id,
            EditBase::accepted(1),
            &ids,
            &OffsetClock(1_793_822_100_000),
        )
        .unwrap();

    // Mark receipt accepted at entityVersion 2 while views are still at version 1.
    let receipt_json = json!({
        "operationId": r1.operation_id,
        "status": "accepted",
        "entityVersion": 2,
        "state": null,
        "error": null
    });
    c.execute(
        "UPDATE sync_outbox SET status='accepted', result=?2 WHERE operation_id=?1",
        params![r1.operation_id, receipt_json.to_string()],
    )
    .unwrap();

    let row = appointment_rows(&c, &s)
        .unwrap()
        .into_iter()
        .find(|r| r.visible().is_some_and(|v| v.appointment_id == appt_id_str))
        .unwrap();
    assert!(
        row.provisional.is_some(),
        "provisional must stay until accepted view & history reach v2"
    );

    // Advance ONLY appointment_view to v2 -> provisional must still wait for history v2.
    let appt_v2 = SyncChange {
        entity_type: EntityType::Appointment,
        entity_key: json!(appt_id_str),
        entity_version: 2,
        change_kind: ChangeKind::Upsert,
        state: json!({
            "id": appt_id_str, "accountId": s.account_id, "patientId": PATIENT,
            "professionalId": PROFESSIONAL, "serviceId": SERVICE, "responsibleContactId": null,
            "startsAt": "2026-11-04T20:00:00Z", "endsAt": "2026-11-04T20:30:00Z",
            "status": "confirmed", "confirmedAt": "2026-11-04T19:00:00Z",
            "arrivalStatus": "waiting", "arrivedAt": "2026-11-04T19:50:00Z",
            "consultationStartedAt": null, "checkedOutAt": null,
            "serviceNameSnapshot": "Consulta", "offeredDurationMinutesSnapshot": 30,
            "professionalNameSnapshot": "Dra. Prueba", "locationNameSnapshot": "Sede",
            "locationAddressSnapshot": "Av. 1", "locationCountrySnapshot": "VE",
            "locationStateSnapshot": "DC", "locationCitySnapshot": "Caracas",
            "timeZoneSnapshot": "America/Caracas",
            "createdAt": "2026-11-04T18:00:00Z", "updatedAt": "2026-11-04T19:50:00Z", "version": 2
        }),
    };
    let g_appt = ChangeGroup {
        group_id: uuid::Uuid::now_v7().to_string().try_into().unwrap(),
        operation_id: uuid::Uuid::now_v7().to_string().try_into().unwrap(),
        accepted_at: "2026-11-04T19:50:00Z".into(),
        changes: vec![appt_v2],
    };
    apply_groups(&mut c, &s, &[g_appt], &AppointmentProjector).unwrap();
    let row = appointment_rows(&c, &s)
        .unwrap()
        .into_iter()
        .find(|r| r.visible().is_some_and(|v| v.appointment_id == appt_id_str))
        .unwrap();
    assert!(
        row.provisional.is_some(),
        "provisional must wait for appointment_history_view v2"
    );

    // Advance history to v2 -> provisional retires cleanly.
    let hist_v2 = SyncChange {
        entity_type: EntityType::AppointmentHistory,
        entity_key: json!(appt_id_str),
        entity_version: 2,
        change_kind: ChangeKind::Upsert,
        state: json!({
            "appointmentId": appt_id_str, "accountId": s.account_id, "version": 2,
            "startsAt": "2026-11-04T20:00:00Z", "endsAt": "2026-11-04T20:30:00Z",
            "items": [
                {
                    "appointmentId": appt_id_str, "accountId": s.account_id, "version": 1,
                    "action": "created", "actorKind": "staff", "actorUserId": s.user_id,
                    "actorContactPersonId": null, "changeReason": null,
                    "changedAt": "2026-11-04T18:00:00Z", "startsAt": "2026-11-04T20:00:00Z",
                    "endsAt": "2026-11-04T20:30:00Z", "status": "confirmed",
                    "confirmedAt": "2026-11-04T19:00:00Z", "arrivalStatus": "not_arrived",
                    "arrivedAt": null, "consultationStartedAt": null, "checkedOutAt": null,
                    "serviceNameSnapshot": "Consulta", "offeredDurationMinutesSnapshot": 30,
                    "professionalNameSnapshot": "Dra. Prueba", "locationNameSnapshot": "Sede",
                    "locationAddressSnapshot": "Av. 1", "locationCountrySnapshot": "VE",
                    "locationStateSnapshot": "DC", "locationCitySnapshot": "Caracas",
                    "timeZoneSnapshot": "America/Caracas", "responsibleContactId": null
                },
                {
                    "appointmentId": appt_id_str, "accountId": s.account_id, "version": 2,
                    "action": "checked_in", "actorKind": "staff", "actorUserId": s.user_id,
                    "actorContactPersonId": null, "changeReason": null,
                    "changedAt": "2026-11-04T19:50:00Z", "startsAt": "2026-11-04T20:00:00Z",
                    "endsAt": "2026-11-04T20:30:00Z", "status": "confirmed",
                    "confirmedAt": "2026-11-04T19:00:00Z", "arrivalStatus": "waiting",
                    "arrivedAt": "2026-11-04T19:50:00Z", "consultationStartedAt": null, "checkedOutAt": null,
                    "serviceNameSnapshot": "Consulta", "offeredDurationMinutesSnapshot": 30,
                    "professionalNameSnapshot": "Dra. Prueba", "locationNameSnapshot": "Sede",
                    "locationAddressSnapshot": "Av. 1", "locationCountrySnapshot": "VE",
                    "locationStateSnapshot": "DC", "locationCitySnapshot": "Caracas",
                    "timeZoneSnapshot": "America/Caracas", "responsibleContactId": null
                }
            ]
        }),
    };
    let g_hist = ChangeGroup {
        group_id: uuid::Uuid::now_v7().to_string().try_into().unwrap(),
        operation_id: uuid::Uuid::now_v7().to_string().try_into().unwrap(),
        accepted_at: "2026-11-04T19:50:00Z".into(),
        changes: vec![hist_v2],
    };
    apply_groups(&mut c, &s, &[g_hist], &AppointmentProjector).unwrap();
    let row = appointment_rows(&c, &s)
        .unwrap()
        .into_iter()
        .find(|r| r.visible().is_some_and(|v| v.appointment_id == appt_id_str))
        .unwrap();
    assert!(
        row.provisional.is_none(),
        "provisional must retire once both views reach v2"
    );
    assert_eq!(row.accepted.unwrap().state.arrival_status, "waiting");
}

#[test]
fn projector_ignores_stale_history_and_rejects_symmetric_appointment_mismatch() {
    let mut c = sqlite::open(std::path::Path::new(":memory:")).unwrap();
    let acc = access();
    let s = acc.context.clone();
    let tx = c.transaction().unwrap();
    SqliteAccessStore.save_access(&tx, &acc).unwrap();
    tx.commit().unwrap();

    // Case 1: appointment_view is at v3 (completed), stale AppointmentHistory v2 (confirmed) arrives -> accepted without error.
    let stale_id = "019a1234-0000-7000-8000-000000000920";
    sqlite::in_transaction(&mut c, |tx| {
        save_appointment(
            tx,
            &s,
            &AppointmentRecord {
                appointment_id: stale_id.into(),
                patient_id: PATIENT.into(),
                professional_id: PROFESSIONAL.into(),
                service_id: SERVICE.into(),
                responsible_contact_id: None,
                starts_at: "2026-11-04T20:00:00Z".into(),
                ends_at: "2026-11-04T20:30:00Z".into(),
                status: "completed".into(),
                confirmed_at: Some("2026-11-04T19:00:00Z".into()),
                arrival_status: "checked_out".into(),
                arrived_at: Some("2026-11-04T19:50:00Z".into()),
                consultation_started_at: Some("2026-11-04T20:00:00Z".into()),
                checked_out_at: Some("2026-11-04T20:25:00Z".into()),
                snapshots: snapshots(),
                booking_reason: None,
                created_at: Some("2026-11-04T18:00:00Z".into()),
                updated_at: Some("2026-11-04T20:25:00Z".into()),
                version: 3,
            },
        )
    })
    .unwrap();
    let stale_hist = ChangeGroup {
        group_id: uuid::Uuid::now_v7().to_string().try_into().unwrap(),
        operation_id: uuid::Uuid::now_v7().to_string().try_into().unwrap(),
        accepted_at: "2026-11-04T19:50:00Z".into(),
        changes: vec![SyncChange {
            entity_type: EntityType::AppointmentHistory,
            entity_key: json!(stale_id),
            entity_version: 2,
            change_kind: ChangeKind::Upsert,
            state: json!({
                "appointmentId": stale_id, "accountId": s.account_id, "version": 2,
                "startsAt": "2026-11-04T20:00:00Z", "endsAt": "2026-11-04T20:30:00Z",
                "items": [
                    {
                        "appointmentId": stale_id, "accountId": s.account_id, "version": 1,
                        "action": "created", "actorKind": "staff", "actorUserId": s.user_id,
                        "actorContactPersonId": null, "changeReason": null,
                        "changedAt": "2026-11-04T18:00:00Z", "startsAt": "2026-11-04T20:00:00Z",
                        "endsAt": "2026-11-04T20:30:00Z", "status": "scheduled",
                        "confirmedAt": null, "arrivalStatus": "not_arrived",
                        "arrivedAt": null, "consultationStartedAt": null, "checkedOutAt": null,
                        "serviceNameSnapshot": "Consulta", "offeredDurationMinutesSnapshot": 30,
                        "professionalNameSnapshot": "Dra. Prueba", "locationNameSnapshot": "Sede",
                        "locationAddressSnapshot": "Av. 1", "locationCountrySnapshot": "VE",
                        "locationStateSnapshot": "DC", "locationCitySnapshot": "Caracas",
                        "timeZoneSnapshot": "America/Caracas", "responsibleContactId": null
                    },
                    {
                        "appointmentId": stale_id, "accountId": s.account_id, "version": 2,
                        "action": "confirmed", "actorKind": "staff", "actorUserId": s.user_id,
                        "actorContactPersonId": null, "changeReason": null,
                        "changedAt": "2026-11-04T19:00:00Z", "startsAt": "2026-11-04T20:00:00Z",
                        "endsAt": "2026-11-04T20:30:00Z", "status": "confirmed",
                        "confirmedAt": "2026-11-04T19:00:00Z", "arrivalStatus": "not_arrived",
                        "arrivedAt": null, "consultationStartedAt": null, "checkedOutAt": null,
                        "serviceNameSnapshot": "Consulta", "offeredDurationMinutesSnapshot": 30,
                        "professionalNameSnapshot": "Dra. Prueba", "locationNameSnapshot": "Sede",
                        "locationAddressSnapshot": "Av. 1", "locationCountrySnapshot": "VE",
                        "locationStateSnapshot": "DC", "locationCitySnapshot": "Caracas",
                        "timeZoneSnapshot": "America/Caracas", "responsibleContactId": null
                    }
                ]
            }),
        }],
    };
    assert!(apply_groups(&mut c, &s, &[stale_hist], &AppointmentProjector).is_ok());

    // Case 2: AppointmentHistory v2 arrives FIRST, contradictory Appointment v2 is rejected.
    let sym_id = "019a1234-0000-7000-8000-000000000921";
    let hist_first = ChangeGroup {
        group_id: uuid::Uuid::now_v7().to_string().try_into().unwrap(),
        operation_id: uuid::Uuid::now_v7().to_string().try_into().unwrap(),
        accepted_at: "2026-11-04T19:50:00Z".into(),
        changes: vec![SyncChange {
            entity_type: EntityType::AppointmentHistory,
            entity_key: json!(sym_id),
            entity_version: 2,
            change_kind: ChangeKind::Upsert,
            state: json!({
                "appointmentId": sym_id, "accountId": s.account_id, "version": 2,
                "startsAt": "2026-11-04T20:00:00Z", "endsAt": "2026-11-04T20:30:00Z",
                "items": [
                    {
                        "appointmentId": sym_id, "accountId": s.account_id, "version": 1,
                        "action": "created", "actorKind": "staff", "actorUserId": s.user_id,
                        "actorContactPersonId": null, "changeReason": null,
                        "changedAt": "2026-11-04T18:00:00Z", "startsAt": "2026-11-04T20:00:00Z",
                        "endsAt": "2026-11-04T20:30:00Z", "status": "confirmed",
                        "confirmedAt": "2026-11-04T19:00:00Z", "arrivalStatus": "not_arrived",
                        "arrivedAt": null, "consultationStartedAt": null, "checkedOutAt": null,
                        "serviceNameSnapshot": "Consulta", "offeredDurationMinutesSnapshot": 30,
                        "professionalNameSnapshot": "Dra. Prueba", "locationNameSnapshot": "Sede",
                        "locationAddressSnapshot": "Av. 1", "locationCountrySnapshot": "VE",
                        "locationStateSnapshot": "DC", "locationCitySnapshot": "Caracas",
                        "timeZoneSnapshot": "America/Caracas", "responsibleContactId": null
                    },
                    {
                        "appointmentId": sym_id, "accountId": s.account_id, "version": 2,
                        "action": "checked_in", "actorKind": "staff", "actorUserId": s.user_id,
                        "actorContactPersonId": null, "changeReason": null,
                        "changedAt": "2026-11-04T19:50:00Z", "startsAt": "2026-11-04T20:00:00Z",
                        "endsAt": "2026-11-04T20:30:00Z", "status": "confirmed",
                        "confirmedAt": "2026-11-04T19:00:00Z", "arrivalStatus": "waiting",
                        "arrivedAt": "2026-11-04T19:50:00Z", "consultationStartedAt": null, "checkedOutAt": null,
                        "serviceNameSnapshot": "Consulta", "offeredDurationMinutesSnapshot": 30,
                        "professionalNameSnapshot": "Dra. Prueba", "locationNameSnapshot": "Sede",
                        "locationAddressSnapshot": "Av. 1", "locationCountrySnapshot": "VE",
                        "locationStateSnapshot": "DC", "locationCitySnapshot": "Caracas",
                        "timeZoneSnapshot": "America/Caracas", "responsibleContactId": null
                    }
                ]
            }),
        }],
    };
    apply_groups(&mut c, &s, &[hist_first], &AppointmentProjector).unwrap();

    let bad_appt = ChangeGroup {
        group_id: uuid::Uuid::now_v7().to_string().try_into().unwrap(),
        operation_id: uuid::Uuid::now_v7().to_string().try_into().unwrap(),
        accepted_at: "2026-11-04T19:51:00Z".into(),
        changes: vec![SyncChange {
            entity_type: EntityType::Appointment,
            entity_key: json!(sym_id),
            entity_version: 2,
            change_kind: ChangeKind::Upsert,
            state: json!({
                "id": sym_id, "accountId": s.account_id, "patientId": PATIENT,
                "professionalId": PROFESSIONAL, "serviceId": SERVICE, "responsibleContactId": null,
                "startsAt": "2026-11-04T20:00:00Z", "endsAt": "2026-11-04T20:30:00Z",
                "status": "confirmed", "confirmedAt": "2026-11-04T19:00:00Z",
                "arrivalStatus": "waiting", "arrivedAt": "2026-11-04T19:51:00Z",
                "consultationStartedAt": null, "checkedOutAt": null,
                "serviceNameSnapshot": "Consulta", "offeredDurationMinutesSnapshot": 30,
                "professionalNameSnapshot": "Dra. Prueba", "locationNameSnapshot": "Sede",
                "locationAddressSnapshot": "Av. 1", "locationCountrySnapshot": "VE",
                "locationStateSnapshot": "DC", "locationCitySnapshot": "Caracas",
                "timeZoneSnapshot": "America/Caracas",
                "createdAt": "2026-11-04T18:00:00Z", "updatedAt": "2026-11-04T19:51:00Z", "version": 2
            }),
        }],
    };
    assert!(
        apply_groups(&mut c, &s, &[bad_appt], &AppointmentProjector).is_err(),
        "appointment contradicting pre-existing history at same version must be rejected"
    );
}
