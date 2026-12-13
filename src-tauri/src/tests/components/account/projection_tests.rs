use crate::components::account::adapters::outbound::*;
use crate::components::account::application::{AccountReadRepository, AccountViewQuery};
use crate::components::account::domain::{Preference, Preferences, Theme};
use crate::components::sync::remote::{EntityType, RemoteChange, RemoteProjector};
use crate::shared_kernel::id::OperationContext;
use crate::{
    components::sync::remote::{ChangeKind, SyncChange},
    shared_kernel::SystemClock,
};
use rusqlite::Connection;
use serde_json::json;

fn scope(account: u8) -> OperationContext {
    serde_json::from_value(json!({
        "accountId": format!("019a1234-0000-7000-8000-00000000000{account}"),
        "userId": "019a1234-0000-7000-8000-000000000008",
        "deviceId": "019a1234-0000-7000-8000-000000000009", "permissionEpoch": 1
    }))
    .unwrap()
}

fn database() -> Connection {
    crate::platform::sqlite::open(std::path::Path::new(":memory:")).unwrap()
}

fn change(scope: &OperationContext, version: i64) -> RemoteChange {
    SyncChange {
        entity_type: EntityType::Account, entity_key: json!(scope.account_id),
        entity_version: version, change_kind: ChangeKind::Upsert,
        state: json!({"id":scope.account_id,"kind":"independent","ownerUserId":scope.user_id,
            "displayName":format!("Synthetic {version}"),"timeZone":"America/Caracas","locationName":"Synthetic",
            "locationAddress":"Synthetic","locationCity":"Synthetic","locationState":"Synthetic","locationCountry":"VE",
            "noShowGraceMinutes":15,"status":"active","version":version,"createdAt":null,"updatedAt":null}),
    }.translate(scope).unwrap()
}

#[test]
fn projection_is_scoped_replay_safe_and_remove_keeps_preferences() {
    let mut c = database();
    let a = scope(1);
    let b = scope(2);
    let tx = c.transaction().unwrap();
    for s in [&a, &b] {
        AccountProjector.project(&tx, s, &change(s, 2)).unwrap();
        AccountProjector.project(&tx, s, &change(s, 2)).unwrap();
        AccountProjector.project(&tx, s, &change(s, 1)).unwrap();
    }
    tx.commit().unwrap();
    {
        let mut repository = SqliteAccountRepository {
            connection: &mut c,
            clock: &SystemClock,
        };
        assert_eq!(repository.account_view(&a).unwrap().unwrap().version, 2);
        assert_eq!(
            repository
                .account_policy(&b)
                .unwrap()
                .unwrap()
                .no_show_grace_minutes(),
            15
        );
        repository
            .set_preference(&a, Preference::Theme(Theme::Dark))
            .unwrap();
        assert_eq!(repository.preferences(&b).unwrap(), Preferences::default());
    }
    let tx = c.transaction().unwrap();
    AccountProjector
        .project(
            &tx,
            &a,
            &RemoteChange::Remove {
                entity_type: EntityType::Account,
                key: json!(a.account_id),
            },
        )
        .unwrap();
    tx.commit().unwrap();
    let repository = SqliteAccountRepository {
        connection: &mut c,
        clock: &SystemClock,
    };
    assert!(repository.account_view(&a).unwrap().is_none());
    assert!(repository.account_view(&b).unwrap().is_some());
    assert_eq!(repository.preferences(&a).unwrap().theme, Theme::Dark);
    assert_eq!(
        c.query_row("SELECT count(*) FROM sync_outbox", [], |r| r
            .get::<_, i64>(0))
            .unwrap(),
        0
    );
}

#[test]
fn projection_persists_communications_policy_and_defaults_legacy_payload() {
    let mut c = database();
    let a = scope(1);
    let custom = SyncChange {
        entity_type: EntityType::Account,
        entity_key: json!(a.account_id),
        entity_version: 2,
        change_kind: ChangeKind::Upsert,
        state: json!({
            "id": a.account_id,
            "kind": "independent",
            "ownerUserId": a.user_id,
            "displayName": "Synthetic 2",
            "timeZone": "America/Caracas",
            "locationName": "Synthetic",
            "locationAddress": "Synthetic",
            "locationCity": "Synthetic",
            "locationState": "Synthetic",
            "locationCountry": "VE",
            "noShowGraceMinutes": 20,
            "remindersEnabled": false,
            "reminderIncludeAppointmentLink": false,
            "status": "active",
            "version": 2,
            "createdAt": null,
            "updatedAt": null
        }),
    }
    .translate(&a)
    .unwrap();
    let tx = c.transaction().unwrap();
    AccountProjector.project(&tx, &a, &custom).unwrap();
    tx.commit().unwrap();
    let repo = SqliteAccountRepository {
        connection: &mut c,
        clock: &SystemClock,
    };
    let policy = repo.account_policy(&a).unwrap().unwrap();
    assert_eq!(policy.no_show_grace_minutes(), 20);
    assert!(!policy.reminders_enabled());
    assert!(!policy.reminder_include_appointment_link());
}

#[test]
fn snapshot_reset_rebuilds_own_scope_and_ignores_other_types() {
    let mut c = database();
    let a = scope(1);
    let b = scope(2);
    let tx = c.transaction().unwrap();
    AccountProjector.project(&tx, &a, &change(&a, 3)).unwrap();
    AccountProjector.project(&tx, &b, &change(&b, 2)).unwrap();
    AccountProjector.reset(&tx, &a).unwrap();
    AccountProjector.project(&tx, &a, &change(&a, 1)).unwrap();
    AccountProjector
        .project(
            &tx,
            &a,
            &RemoteChange::Remove {
                entity_type: EntityType::Service,
                key: json!(a.account_id),
            },
        )
        .unwrap();
    assert!(AccountProjector.project(&tx, &a, &change(&b, 5)).is_err());
    tx.commit().unwrap();
    let repository = SqliteAccountRepository {
        connection: &mut c,
        clock: &SystemClock,
    };
    assert_eq!(repository.account_view(&a).unwrap().unwrap().version, 1);
    assert_eq!(repository.account_view(&b).unwrap().unwrap().version, 2);
}

#[test]
fn failed_preference_transaction_rolls_back_and_never_queues_work() {
    let mut c = database();
    let a = scope(1);
    c.execute_batch("CREATE TRIGGER reject_preference BEFORE INSERT ON account_preferences BEGIN SELECT RAISE(ABORT, 'synthetic'); END;").unwrap();
    let mut repository = SqliteAccountRepository {
        connection: &mut c,
        clock: &SystemClock,
    };
    assert!(
        repository
            .set_preference(&a, Preference::Theme(Theme::Dark))
            .is_err()
    );
    assert_eq!(repository.preferences(&a).unwrap(), Preferences::default());
    assert_eq!(
        c.query_row("SELECT count(*) FROM sync_outbox", [], |r| r
            .get::<_, i64>(0))
            .unwrap(),
        0
    );
}

#[test]
fn projection_persists_enabled_specialty_modules_and_rejects_orphans() {
    use crate::components::account::domain::SpecialtyModule;

    let mut c = database();
    let a = scope(1);
    let legacy = change(&a, 1);
    let with_modules = SyncChange {
        entity_type: EntityType::Account,
        entity_key: json!(a.account_id),
        entity_version: 2,
        change_kind: ChangeKind::Upsert,
        state: json!({
            "id": a.account_id,
            "kind": "independent",
            "ownerUserId": a.user_id,
            "displayName": "Synthetic Modules",
            "timeZone": "America/Caracas",
            "locationName": "Synthetic",
            "locationAddress": "Synthetic",
            "locationCity": "Synthetic",
            "locationState": "Synthetic",
            "locationCountry": "VE",
            "noShowGraceMinutes": 15,
            "enabledSpecialtyModules": ["pediatrics", "neonatology"],
            "status": "active",
            "version": 2,
            "createdAt": null,
            "updatedAt": null
        }),
    }
    .translate(&a)
    .unwrap();
    let orphan = SyncChange {
        entity_type: EntityType::Account,
        entity_key: json!(a.account_id),
        entity_version: 3,
        change_kind: ChangeKind::Upsert,
        state: json!({
            "id": a.account_id,
            "kind": "independent",
            "ownerUserId": a.user_id,
            "displayName": "Invalid",
            "timeZone": "America/Caracas",
            "locationName": "Synthetic",
            "locationAddress": "Synthetic",
            "locationCity": "Synthetic",
            "locationState": "Synthetic",
            "locationCountry": "VE",
            "noShowGraceMinutes": 15,
            "enabledSpecialtyModules": ["orthodontics"],
            "status": "active",
            "version": 3,
            "createdAt": null,
            "updatedAt": null
        }),
    }
    .translate(&a)
    .unwrap();

    let tx = c.transaction().unwrap();
    AccountProjector.project(&tx, &a, &legacy).unwrap();
    tx.commit().unwrap();
    let repo = SqliteAccountRepository {
        connection: &mut c,
        clock: &SystemClock,
    };
    assert_eq!(
        repo.account_view(&a)
            .unwrap()
            .unwrap()
            .enabled_specialty_modules,
        vec![]
    );

    let tx = c.transaction().unwrap();
    AccountProjector.project(&tx, &a, &with_modules).unwrap();
    assert!(AccountProjector.project(&tx, &a, &orphan).is_err());
    tx.commit().unwrap();
    let repo = SqliteAccountRepository {
        connection: &mut c,
        clock: &SystemClock,
    };
    assert_eq!(
        repo.account_view(&a)
            .unwrap()
            .unwrap()
            .enabled_specialty_modules,
        vec![SpecialtyModule::Pediatrics, SpecialtyModule::Neonatology]
    );
}
