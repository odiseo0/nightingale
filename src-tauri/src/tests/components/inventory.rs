use crate::{
    components::{
        identity::{
            domain::{
                AccessRole, AccessStatus, AccountAccess, IdentityContext, InventoryAccess,
                InventoryPermissions,
            },
            repository::{AccessStore, SqliteAccessStore},
        },
        inventory::{
            adapters::{
                outbound::{SqliteInventoryRepository, today_local_in_tz},
                projector::InventoryProjector,
            },
            application::{
                self, CreateItemInput, CreateSupplierInput, CycleCountEntryInput, OrderLineRequest,
                ReceiveLineRequest,
            },
            domain::{
                BatchStatus, CostCurrency, CountingUnit, ExpiryBand, FefoCandidate,
                InstrumentStatus, ItemCategory, ItemKind, MovementKind, RestockOrderStatus,
                StockStatus, classify_expiry_band, compute_stock_status,
                compute_suggested_reorder_qty, plan_fefo_deduction, validate_cost_pair,
                validate_thresholds,
            },
            templates::templates_for_profile,
        },
        sync::{
            adapters::outbound::SqliteOperationStore,
            application::OperationStore,
            remote::{RemoteChange, RemoteProjector},
        },
    },
    platform::{http::APICode, sqlite::open},
    shared_kernel::{
        SystemClock, UuidV7Generator,
        id::{OperationContext, OperationId},
    },
};
use chrono::NaiveDate;
use serde_json::json;
use std::{path::Path, time::SystemTime};

fn scope() -> OperationContext {
    serde_json::from_value(json!({
        "accountId": "019a1234-0000-7000-8000-000000000001",
        "userId": "019a1234-0000-7000-8000-000000000002",
        "deviceId": "019a1234-0000-7000-8000-000000000003",
        "permissionEpoch": 1
    }))
    .unwrap()
}

fn all_inventory_actions() -> Vec<String> {
    let caps: serde_json::Value = serde_json::from_str(include_str!(
        "../../../../docs/contracts/api-v1/capabilities.json"
    ))
    .unwrap();
    let online = caps["onlineOnlyActions"].as_array().unwrap();
    caps["operationCatalog"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|v| v.as_str())
        .filter(|a| !online.contains(&json!(a)))
        .map(str::to_owned)
        .collect()
}

fn seed_access(
    conn: &mut rusqlite::Connection,
    role: AccessRole,
    perms: InventoryPermissions,
) -> AccountAccess {
    let ctx = scope();
    let access = AccountAccess {
        context: ctx.clone(),
        role,
        status: AccessStatus::Active,
        allowed_actions: all_inventory_actions(),
        clinical_permissions: None,
        clinical_document_permissions: None,
        inventory_permissions: Some(perms),
        billing_permissions: None,
        checked_at_millis: 1,
    };
    let tx = conn.transaction().unwrap();
    SqliteAccessStore
        .save_context(
            &tx,
            &IdentityContext {
                issuer: "https://issuer.example".into(),
                subject: "sub".into(),
                user_id: ctx.user_id.clone(),
                selected_account_id: Some(ctx.account_id.clone()),
            },
        )
        .unwrap();
    SqliteAccessStore.save_access(&tx, &access).unwrap();
    tx.commit().unwrap();
    access
}

#[test]
fn domain_rules_cover_stock_expiry_fefo_and_templates() {
    assert_eq!(compute_stock_status(0, 2), StockStatus::OutOfStock);
    assert_eq!(compute_stock_status(2, 2), StockStatus::LowStock);
    assert_eq!(compute_stock_status(3, 2), StockStatus::Ok);
    assert_eq!(compute_suggested_reorder_qty(1, 2, 6), 5);
    assert_eq!(compute_suggested_reorder_qty(4, 2, 6), 0);

    let today = NaiveDate::from_ymd_opt(2026, 12, 16).unwrap();
    assert_eq!(
        classify_expiry_band(NaiveDate::from_ymd_opt(2026, 12, 15).unwrap(), today),
        ExpiryBand::Expired
    );
    assert_eq!(
        classify_expiry_band(NaiveDate::from_ymd_opt(2027, 1, 10).unwrap(), today),
        ExpiryBand::Expiring30d
    );
    assert_eq!(
        classify_expiry_band(NaiveDate::from_ymd_opt(2027, 2, 10).unwrap(), today),
        ExpiryBand::Expiring60d
    );
    assert_eq!(
        classify_expiry_band(NaiveDate::from_ymd_opt(2027, 3, 10).unwrap(), today),
        ExpiryBand::Expiring90d
    );
    assert_eq!(
        classify_expiry_band(NaiveDate::from_ymd_opt(2027, 6, 1).unwrap(), today),
        ExpiryBand::Valid
    );

    let candidates = vec![
        FefoCandidate {
            batch_id: "b-expired".into(),
            expires_at: NaiveDate::from_ymd_opt(2026, 12, 10).unwrap(),
            qty_remaining: 5,
            status: BatchStatus::Active,
        },
        FefoCandidate {
            batch_id: "b-quarantine".into(),
            expires_at: NaiveDate::from_ymd_opt(2027, 1, 5).unwrap(),
            qty_remaining: 5,
            status: BatchStatus::Quarantined,
        },
        FefoCandidate {
            batch_id: "b-second".into(),
            expires_at: NaiveDate::from_ymd_opt(2027, 3, 1).unwrap(),
            qty_remaining: 4,
            status: BatchStatus::Active,
        },
        FefoCandidate {
            batch_id: "b-first".into(),
            expires_at: NaiveDate::from_ymd_opt(2027, 2, 1).unwrap(),
            qty_remaining: 2,
            status: BatchStatus::Active,
        },
    ];
    let alloc = plan_fefo_deduction(&candidates, 3, today).unwrap();
    assert_eq!(alloc[0].batch_id, "b-first");
    assert_eq!(alloc[0].qty_taken, 2);
    assert_eq!(alloc[1].batch_id, "b-second");
    assert_eq!(alloc[1].qty_taken, 1);
    assert!(plan_fefo_deduction(&candidates, 7, today).is_err());

    assert!(validate_thresholds(2, 1).is_err());
    assert!(validate_cost_pair(Some("12.50"), None).is_err());
    assert!(!templates_for_profile(None).is_empty());
}

#[test]
fn offline_operations_persist_across_reopen_and_respect_permissions() {
    let dir = std::env::temp_dir().join(format!(
        "nightingale-inv-{}",
        SystemTime::now()
            .duration_since(SystemTime::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    std::fs::create_dir_all(&dir).unwrap();
    let db_path = dir.join("inv.sqlite");
    let mut conn = open(&db_path).unwrap();

    // Assistant without inventory permissions is denied on reads & writes
    let no_perm = seed_access(
        &mut conn,
        AccessRole::Assistant,
        InventoryPermissions::default(),
    );
    {
        let mut repo = SqliteInventoryRepository {
            connection: &mut conn,
        };
        assert_eq!(
            application::list_items(&repo, &no_perm, &SystemClock)
                .unwrap_err()
                .code,
            "PERMISSION_DENIED"
        );
        assert_eq!(
            application::create_location(
                &mut repo,
                &no_perm,
                "Depósito",
                None,
                &UuidV7Generator,
                &SystemClock
            )
            .unwrap_err()
            .code,
            "PERMISSION_DENIED"
        );
    }

    // Assistant with inventory_read + inventory_use cannot create items, but can use
    let use_only = seed_access(
        &mut conn,
        AccessRole::Assistant,
        InventoryPermissions {
            inventory_read: InventoryAccess::Granted,
            inventory_use: InventoryAccess::Granted,
            inventory_manage: InventoryAccess::None,
        },
    );
    {
        let mut repo = SqliteInventoryRepository {
            connection: &mut conn,
        };
        assert!(application::list_items(&repo, &use_only, &SystemClock).is_ok());
        assert_eq!(
            application::create_location(
                &mut repo,
                &use_only,
                "Depósito",
                None,
                &UuidV7Generator,
                &SystemClock
            )
            .unwrap_err()
            .code,
            "PERMISSION_DENIED"
        );
    }

    // Owner creates item with initial stock = 2, then deducts -1 offline twice
    let owner = seed_access(
        &mut conn,
        AccessRole::Owner,
        InventoryPermissions::default(),
    );
    let item_id = {
        let mut repo = SqliteInventoryRepository {
            connection: &mut conn,
        };
        let created = application::create_item(
            &mut repo,
            &owner,
            CreateItemInput {
                name: "Guantes nitrilo M".into(),
                sku: None,
                item_kind: ItemKind::Consumable,
                category: ItemCategory::PpeBiosafety,
                counting_unit: CountingUnit::Box,
                pack_size_note: None,
                location_id: None,
                preferred_supplier_id: None,
                initial_qty: 2,
                min_stock: 1,
                par_level: 6,
                instrument_status: None,
                maintenance_notes: None,
                next_maintenance_date: None,
                last_unit_cost: None,
                cost_currency: None,
                notes: None,
            },
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap();
        application::record_usage(
            &mut repo,
            &owner,
            &created.entity_key,
            1,
            None,
            Some("Consulta"),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap();
        application::submit_cycle_count(
            &mut repo,
            &owner,
            vec![CycleCountEntryInput {
                item_id: created.entity_key.clone(),
                counted_qty: 3,
            }],
            None,
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap();
        application::create_restock_order(
            &mut repo,
            &owner,
            None,
            None,
            vec![OrderLineRequest {
                item_id: created.entity_key.clone(),
                requested_qty: 4,
            }],
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap();
        created.entity_key
    };
    drop(conn);

    // Reopen database: outbox & folded provisional state survive crash/restart
    let mut reopened = open(&db_path).unwrap();
    let pending = SqliteOperationStore.list_pending(&reopened, 50).unwrap();
    assert_eq!(pending.len(), 4);
    let repo = SqliteInventoryRepository {
        connection: &mut reopened,
    };
    let item = application::get_item(&repo, &owner, &SystemClock, &item_id).unwrap();
    assert!(item.is_provisional);
    assert_eq!(item.current_qty, 3);
    assert_eq!(item.stock_status, StockStatus::Ok);
    assert_eq!(
        application::list_restock_orders(&repo, &owner)
            .unwrap()
            .len(),
        1
    );
    drop(reopened);
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn projector_keeps_local_intents_across_reset_and_ignores_rejected_in_overlay() {
    let mut conn = open(Path::new(":memory:")).unwrap();
    let owner = seed_access(
        &mut conn,
        AccessRole::Owner,
        InventoryPermissions::default(),
    );

    let accepted_json = json!({
        "entityType": "inventory_item",
        "entityKey": "019a1234-0000-7000-8000-000000000099",
        "entityVersion": 1,
        "changeKind": "upsert",
        "state": {
            "id": "019a1234-0000-7000-8000-000000000099",
            "accountId": "019a1234-0000-7000-8000-000000000001",
            "name": "Hisopos estériles",
            "sku": null,
            "templateItemCode": null,
            "itemKind": "consumable",
            "category": "wound_care_injection",
            "countingUnit": "pack",
            "packSizeNote": null,
            "locationId": null,
            "preferredSupplierId": null,
            "currentQty": 5,
            "minStock": 2,
            "parLevel": 8,
            "stockStatus": "ok",
            "suggestedReorderQty": 0,
            "instrumentStatus": null,
            "maintenanceNotes": null,
            "nextMaintenanceDate": null,
            "lastUnitCost": null,
            "costCurrency": null,
            "notes": null,
            "status": "active",
            "batches": [],
            "createdAt": "2026-12-16T12:00:00Z",
            "updatedAt": "2026-12-16T12:00:00Z",
            "version": 1
        }
    });
    let group = crate::components::sync::remote::ChangeGroup {
        group_id: OperationId::try_from("019a1234-0000-7000-8000-000000000100".to_owned()).unwrap(),
        operation_id: OperationId::try_from("019a1234-0000-7000-8000-000000000101".to_owned())
            .unwrap(),
        accepted_at: "2026-12-16T12:00:00Z".into(),
        changes: vec![serde_json::from_value(accepted_json).unwrap()],
    };
    let remote_change = group.changes[0].translate(&owner.context).unwrap();
    {
        let tx = conn.transaction().unwrap();
        InventoryProjector
            .project(&tx, &owner.context, &remote_change)
            .unwrap();
        tx.commit().unwrap();
    }

    // Queue offline -2 usage
    let op_id = {
        let mut repo = SqliteInventoryRepository {
            connection: &mut conn,
        };
        application::record_usage(
            &mut repo,
            &owner,
            "019a1234-0000-7000-8000-000000000099",
            2,
            None,
            None,
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap()
        .operation_id
    };

    // Snapshot reset clears accepted view but keeps local intent untouched
    {
        let tx = conn.transaction().unwrap();
        InventoryProjector.reset(&tx, &owner.context).unwrap();
        assert!(matches!(remote_change, RemoteChange::Upsert { .. }));
        InventoryProjector
            .project(&tx, &owner.context, &remote_change)
            .unwrap();
        tx.commit().unwrap();
    }
    {
        let repo = SqliteInventoryRepository {
            connection: &mut conn,
        };
        let item = application::get_item(
            &repo,
            &owner,
            &SystemClock,
            "019a1234-0000-7000-8000-000000000099",
        )
        .unwrap();
        assert_eq!(item.current_qty, 3);
    }

    // Marking outbox conflict stops altering qty while keeping localChange for review
    conn.execute(
        "UPDATE sync_outbox SET status='conflict', last_error='\"INSUFFICIENT_STOCK\"' WHERE operation_id=?1",
        [&op_id],
    )
    .unwrap();
    let repo = SqliteInventoryRepository {
        connection: &mut conn,
    };
    let item = application::get_item(
        &repo,
        &owner,
        &SystemClock,
        "019a1234-0000-7000-8000-000000000099",
    )
    .unwrap();
    assert_eq!(item.current_qty, 5);
    assert_eq!(item.local_changes.len(), 1);
    assert_eq!(item.local_changes[0].sync_status, "conflict");
    assert_eq!(
        item.local_changes[0].code.as_deref(),
        Some("INSUFFICIENT_STOCK")
    );
}

#[test]
fn real_clinic_scenarios_cover_fefo_restock_conflict_reviews_and_permission_matrix() {
    let dir = std::env::temp_dir().join(format!(
        "nightingale-inv-e2e-{}",
        SystemTime::now()
            .duration_since(SystemTime::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    std::fs::create_dir_all(&dir).unwrap();
    let db_path = dir.join("clinic.sqlite");
    let mut conn = open(&db_path).unwrap();

    // 1) 4-tier assistant permission matrix
    let none_acc = seed_access(
        &mut conn,
        AccessRole::Assistant,
        InventoryPermissions::default(),
    );
    let read_acc = seed_access(
        &mut conn,
        AccessRole::Assistant,
        InventoryPermissions {
            inventory_read: InventoryAccess::Granted,
            inventory_use: InventoryAccess::None,
            inventory_manage: InventoryAccess::None,
        },
    );
    let use_acc = seed_access(
        &mut conn,
        AccessRole::Assistant,
        InventoryPermissions {
            inventory_read: InventoryAccess::Granted,
            inventory_use: InventoryAccess::Granted,
            inventory_manage: InventoryAccess::None,
        },
    );
    let manage_acc = seed_access(
        &mut conn,
        AccessRole::Assistant,
        InventoryPermissions {
            inventory_read: InventoryAccess::Granted,
            inventory_use: InventoryAccess::Granted,
            inventory_manage: InventoryAccess::Granted,
        },
    );
    let owner = seed_access(
        &mut conn,
        AccessRole::Owner,
        InventoryPermissions::default(),
    );

    let item_id = {
        let mut repo = SqliteInventoryRepository {
            connection: &mut conn,
        };
        let created = application::create_item(
            &mut repo,
            &manage_acc,
            CreateItemInput {
                name: "Lidocaína 2% cartucho".into(),
                sku: Some("LID-02".into()),
                item_kind: ItemKind::ExpirableConsumable,
                category: ItemCategory::SpecialtySupplies,
                counting_unit: CountingUnit::Box,
                pack_size_note: Some("Caja x 50".into()),
                location_id: None,
                preferred_supplier_id: None,
                initial_qty: 0,
                min_stock: 2,
                par_level: 6,
                instrument_status: None,
                maintenance_notes: None,
                next_maintenance_date: None,
                last_unit_cost: None,
                cost_currency: None,
                notes: None,
            },
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap();

        // Read-only cannot use or manage
        assert_eq!(
            application::record_usage(
                &mut repo,
                &read_acc,
                &created.entity_key,
                1,
                None,
                None,
                &UuidV7Generator,
                &SystemClock
            )
            .unwrap_err()
            .code,
            "PERMISSION_DENIED"
        );
        // None cannot even read
        assert_eq!(
            application::get_item(&repo, &none_acc, &SystemClock, &created.entity_key)
                .unwrap_err()
                .code,
            "PERMISSION_DENIED"
        );

        // 2) Project an accepted batch with UUIDv7 so it can be quarantined, plus receive expired & valid batches offline
        let quar_batch_id = "019a1234-0000-7000-8000-000000000777";
        let accepted_batch_json = json!({
            "entityType": "inventory_batch",
            "entityKey": quar_batch_id,
            "entityVersion": 1,
            "changeKind": "upsert",
            "state": {
                "id": quar_batch_id,
                "accountId": owner.context.account_id.as_str(),
                "itemId": created.entity_key,
                "batchCode": "L-QUAR",
                "expiresAt": "2099-06-01",
                "qtyRemaining": 3,
                "status": "active",
                "expiryBand": "valid",
                "createdAt": "2026-12-16T12:00:00Z",
                "updatedAt": "2026-12-16T12:00:00Z",
                "version": 1
            }
        });
        let batch_change = serde_json::from_value::<crate::components::sync::remote::SyncChange>(
            accepted_batch_json,
        )
        .unwrap()
        .translate(&owner.context)
        .unwrap();
        {
            let tx = repo.connection.transaction().unwrap();
            InventoryProjector
                .project(&tx, &owner.context, &batch_change)
                .unwrap();
            tx.commit().unwrap();
        }
        application::record_restock_in(
            &mut repo,
            &owner,
            &created.entity_key,
            5,
            Some("L-EXP"),
            Some("2020-01-01"),
            None,
            None,
            None,
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap();
        application::record_restock_in(
            &mut repo,
            &owner,
            &created.entity_key,
            2,
            Some("L-OK"),
            Some("2099-12-31"),
            Some("18.50"),
            Some(CostCurrency::Usd),
            Some("Compra inicial"),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap();

        let loaded =
            application::get_item(&repo, &owner, &SystemClock, &created.entity_key).unwrap();
        let quar_batch = loaded
            .batches
            .iter()
            .find(|b| b.batch_code == "L-QUAR")
            .unwrap();
        // Use-only assistant cannot quarantine or record waste
        assert_eq!(
            application::set_batch_quarantine(
                &mut repo,
                &use_acc,
                &quar_batch.id,
                quar_batch.version,
                true,
                None,
                &UuidV7Generator,
                &SystemClock
            )
            .unwrap_err()
            .code,
            "PERMISSION_DENIED"
        );
        assert_eq!(
            application::record_waste(
                &mut repo,
                &use_acc,
                &created.entity_key,
                MovementKind::WasteExpired,
                1,
                None,
                None,
                &UuidV7Generator,
                &SystemClock
            )
            .unwrap_err()
            .code,
            "PERMISSION_DENIED"
        );

        application::set_batch_quarantine(
            &mut repo,
            &manage_acc,
            &quar_batch.id,
            quar_batch.version,
            true,
            Some("Caja húmeda"),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap();

        // Deducting 2 uses up L-OK; deducting 1 more fails because L-EXP is expired & L-QUAR is quarantined
        application::record_usage(
            &mut repo,
            &use_acc,
            &created.entity_key,
            2,
            None,
            Some("Procedimientos"),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap();
        assert_eq!(
            application::record_usage(
                &mut repo,
                &use_acc,
                &created.entity_key,
                1,
                None,
                None,
                &UuidV7Generator,
                &SystemClock
            )
            .unwrap_err()
            .code,
            "INSUFFICIENT_STOCK"
        );

        // 3) Full restock order lifecycle offline: create -> send -> receive
        let order = application::create_restock_order(
            &mut repo,
            &manage_acc,
            None,
            Some("Pedido mensual"),
            vec![OrderLineRequest {
                item_id: created.entity_key.clone(),
                requested_qty: 4,
            }],
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap();
        let order_view =
            application::get_restock_order(&repo, &manage_acc, &order.entity_key).unwrap();
        application::mark_restock_order_sent(
            &mut repo,
            &manage_acc,
            &order_view.id,
            order_view.version,
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap();
        application::receive_restock_order(
            &mut repo,
            &manage_acc,
            &order_view.id,
            order_view.version,
            vec![ReceiveLineRequest {
                item_id: created.entity_key.clone(),
                received_qty: 4,
                unit_cost: Some("19.00".into()),
                cost_currency: Some(CostCurrency::Usd),
                batch_code: Some("L-NEW".into()),
                expires_at: Some("2099-11-30".into()),
            }],
            Some("Factura #901"),
            &UuidV7Generator,
            &SystemClock,
        )
        .unwrap();

        created.entity_key
    };
    drop(conn);

    // Reopen SQLite file and verify outbox survival + conflict surfacing in SyncReviewPage
    let mut reopened = open(&db_path).unwrap();
    {
        let repo = SqliteInventoryRepository {
            connection: &mut reopened,
        };
        let final_item = application::get_item(&repo, &read_acc, &SystemClock, &item_id).unwrap();
        assert!(
            final_item
                .batches
                .iter()
                .any(|b| b.batch_code == "L-NEW" && b.qty_remaining == 4)
        );
        let orders = application::list_restock_orders(&repo, &read_acc).unwrap();
        assert_eq!(orders[0].status, RestockOrderStatus::Received);
    }

    // Simulate a conflict on one queued usage operation and verify SyncReview query returns it
    let conflict_op_id: String = reopened
        .query_row(
            "SELECT operation_id FROM sync_outbox WHERE action='RecordInventoryUsage' LIMIT 1",
            [],
            |r| r.get(0),
        )
        .unwrap();
    reopened
        .execute(
            "UPDATE sync_outbox SET status='conflict', last_error='\"INSUFFICIENT_STOCK\"' WHERE operation_id=?1",
            [&conflict_op_id],
        )
        .unwrap();
    let reviews = SqliteOperationStore
        .reviews(&reopened, &owner.context)
        .unwrap();
    assert!(reviews.iter().any(|r| {
        r.operation_id == conflict_op_id
            && r.entity_type == "inventory_item"
            && r.status == "conflict"
    }));
    drop(reopened);
    let _ = std::fs::remove_dir_all(&dir);
}

struct FixedClock(SystemTime);

impl crate::shared_kernel::Clock for FixedClock {
    fn now(&self) -> SystemTime {
        self.0
    }
}

#[test]
fn enum_serde_api_codes_and_hierarchical_access_stay_aligned() {
    assert_eq!(
        serde_json::to_value(ExpiryBand::Expiring30d).unwrap(),
        json!("expiring_30d")
    );
    assert_eq!(
        serde_json::to_value(ExpiryBand::Expiring60d).unwrap(),
        json!("expiring_60d")
    );
    assert_eq!(
        serde_json::to_value(ExpiryBand::Expiring90d).unwrap(),
        json!("expiring_90d")
    );
    assert_eq!(
        serde_json::to_value(CountingUnit::Tray).unwrap(),
        json!("tray")
    );
    assert_eq!(
        serde_json::to_value(InstrumentStatus::InSterilization).unwrap(),
        json!("in_sterilization")
    );

    for (raw, expected) in [
        ("INSUFFICIENT_STOCK", APICode::InsufficientStock),
        (
            "BATCH_REQUIRED_FOR_EXPIRABLE",
            APICode::BatchRequiredForExpirable,
        ),
        ("ENTITY_INACTIVE", APICode::EntityInactive),
        ("BATCH_UNAVAILABLE", APICode::BatchUnavailable),
    ] {
        let parsed: APICode = serde_json::from_value(json!(raw)).unwrap();
        assert_eq!(parsed, expected);
    }

    let mut conn = open(Path::new(":memory:")).unwrap();
    let manage_only = seed_access(
        &mut conn,
        AccessRole::Assistant,
        InventoryPermissions {
            inventory_read: InventoryAccess::None,
            inventory_use: InventoryAccess::None,
            inventory_manage: InventoryAccess::Granted,
        },
    );
    assert!(manage_only.can_read_inventory());
    assert!(manage_only.can_use_inventory());
    assert!(manage_only.can_manage_inventory());
}

#[test]
fn account_timezone_date_roll_and_offline_chaining_quarantine_and_kardex() {
    // 2026-12-17T02:00:00Z is 2026-12-16 22:00 in America/Caracas (-04:00)
    let utc_2am = chrono::DateTime::parse_from_rfc3339("2026-12-17T02:00:00Z")
        .unwrap()
        .with_timezone(&chrono::Utc);
    let clock = FixedClock(SystemTime::from(utc_2am));
    assert_eq!(
        today_local_in_tz(&clock, "UTC"),
        NaiveDate::from_ymd_opt(2026, 12, 17).unwrap()
    );
    assert_eq!(
        today_local_in_tz(&clock, "America/Caracas"),
        NaiveDate::from_ymd_opt(2026, 12, 16).unwrap()
    );

    let mut conn = open(Path::new(":memory:")).unwrap();
    let owner = seed_access(
        &mut conn,
        AccessRole::Owner,
        InventoryPermissions {
            inventory_read: InventoryAccess::Granted,
            inventory_use: InventoryAccess::Granted,
            inventory_manage: InventoryAccess::Granted,
        },
    );
    let s = &owner.context;
    conn.execute(
        "INSERT INTO account_view
         (account_id,user_id,device_id,display_name,status,version,time_zone,location_name,location_address,location_city,location_state,location_country,no_show_grace_minutes,reminders_enabled,reminder_include_appointment_link,enabled_specialty_modules)
         VALUES (?1,?2,?3,'Consultorio','active',1,'America/Caracas','Centro','Av 1','Caracas','Miranda','VE',15,1,1,'[]')",
        [s.account_id.as_str(), s.user_id.as_str(), s.device_id.as_str()],
    )
    .unwrap();

    let mut repo = SqliteInventoryRepository {
        connection: &mut conn,
    };
    assert_eq!(
        repo.today_local_for_account(s, &clock),
        NaiveDate::from_ymd_opt(2026, 12, 16).unwrap()
    );

    // 1. Offline supplier + expirable item + restock order create -> update -> send -> receive depends_on & versions
    let sup = application::create_supplier(
        &mut repo,
        &owner,
        CreateSupplierInput {
            name: "Prov Chaining".into(),
            phone_code: None,
            phone: None,
            email: None,
            notes: None,
        },
        &UuidV7Generator,
        &clock,
    )
    .unwrap();
    let exp_bad = application::create_item(
        &mut repo,
        &owner,
        CreateItemInput {
            name: "Anestesia invalid".into(),
            sku: None,
            item_kind: ItemKind::ExpirableConsumable,
            category: ItemCategory::EmergencyKit,
            counting_unit: CountingUnit::Box,
            pack_size_note: None,
            location_id: None,
            preferred_supplier_id: Some(sup.entity_key.clone()),
            initial_qty: 2,
            min_stock: 1,
            par_level: 5,
            instrument_status: None,
            maintenance_notes: None,
            next_maintenance_date: None,
            last_unit_cost: None,
            cost_currency: None,
            notes: None,
        },
        &UuidV7Generator,
        &clock,
    )
    .unwrap_err();
    assert_eq!(exp_bad.code, "VALIDATION_ERROR");

    let exp_item = application::create_item(
        &mut repo,
        &owner,
        CreateItemInput {
            name: "Anestesia".into(),
            sku: None,
            item_kind: ItemKind::ExpirableConsumable,
            category: ItemCategory::EmergencyKit,
            counting_unit: CountingUnit::Box,
            pack_size_note: None,
            location_id: None,
            preferred_supplier_id: Some(sup.entity_key.clone()),
            initial_qty: 0,
            min_stock: 2,
            par_level: 8,
            instrument_status: None,
            maintenance_notes: None,
            next_maintenance_date: None,
            last_unit_cost: None,
            cost_currency: None,
            notes: None,
        },
        &UuidV7Generator,
        &clock,
    )
    .unwrap();

    let ord_create = application::create_restock_order(
        &mut repo,
        &owner,
        Some(&sup.entity_key),
        None,
        vec![OrderLineRequest {
            item_id: exp_item.entity_key.clone(),
            requested_qty: 5,
        }],
        &UuidV7Generator,
        &clock,
    )
    .unwrap();
    let ord_v1 = application::get_restock_order(&repo, &owner, &ord_create.entity_key).unwrap();
    assert_eq!(ord_v1.version, 1);

    application::update_restock_order(
        &mut repo,
        &owner,
        &ord_v1.id,
        ord_v1.version,
        json!({
            "lines": [{ "itemId": &exp_item.entity_key, "requestedQty": 6 }]
        }),
        &UuidV7Generator,
        &clock,
    )
    .unwrap();
    let ord_v2 = application::get_restock_order(&repo, &owner, &ord_v1.id).unwrap();
    assert_eq!(ord_v2.version, 2);
    assert_eq!(ord_v2.lines[0].requested_qty, 6);

    application::mark_restock_order_sent(
        &mut repo,
        &owner,
        &ord_v2.id,
        ord_v2.version,
        &UuidV7Generator,
        &clock,
    )
    .unwrap();
    let ord_v3 = application::get_restock_order(&repo, &owner, &ord_v2.id).unwrap();
    assert_eq!(ord_v3.version, 3);

    let recv_res = application::receive_restock_order(
        &mut repo,
        &owner,
        &ord_v3.id,
        ord_v3.version,
        vec![ReceiveLineRequest {
            item_id: exp_item.entity_key.clone(),
            received_qty: 6,
            unit_cost: Some("10.00".into()),
            cost_currency: Some(CostCurrency::Usd),
            batch_code: Some("L-1".into()),
            expires_at: Some("2027-06-01".into()),
        }],
        None,
        &UuidV7Generator,
        &clock,
    )
    .unwrap();
    let recv_deps: String = repo
        .connection
        .query_row(
            "SELECT depends_on FROM sync_outbox WHERE operation_id=?1",
            [&recv_res.operation_id],
            |r| r.get(0),
        )
        .unwrap();
    let deps_vec: Vec<String> = serde_json::from_str(&recv_deps).unwrap();
    assert!(!deps_vec.is_empty());
    assert!(deps_vec.len() <= 8);

    // 2. Expirable cycle count surplus rejected; shortage (6 -> 4) deducts batch consistently
    let surplus_err = application::submit_cycle_count(
        &mut repo,
        &owner,
        vec![CycleCountEntryInput {
            item_id: exp_item.entity_key.clone(),
            counted_qty: 9,
        }],
        None,
        &UuidV7Generator,
        &clock,
    )
    .unwrap_err();
    assert_eq!(surplus_err.code, "BATCH_REQUIRED_FOR_EXPIRABLE");

    application::submit_cycle_count(
        &mut repo,
        &owner,
        vec![CycleCountEntryInput {
            item_id: exp_item.entity_key.clone(),
            counted_qty: 4,
        }],
        Some("Ajuste físico"),
        &UuidV7Generator,
        &clock,
    )
    .unwrap();
    let after_cc = application::get_item(&repo, &owner, &clock, &exp_item.entity_key).unwrap();
    assert_eq!(after_cc.current_qty, 4);
    assert_eq!(
        after_cc
            .batches
            .iter()
            .map(|b| b.qty_remaining)
            .sum::<i64>(),
        4
    );

    // 3. Provisional Kardex includes ReceiveInventoryRestockOrder & SubmitInventoryCycleCount with RFC3339 & balances
    let moves =
        application::list_item_movements(&repo, &owner, &clock, &exp_item.entity_key).unwrap();
    assert_eq!(moves.len(), 2);
    assert_eq!(moves[0].movement_kind, MovementKind::CycleCountAdjustment);
    assert_eq!(moves[0].qty_before, 6);
    assert_eq!(moves[0].qty_after, 4);
    assert!(chrono::DateTime::parse_from_rfc3339(&moves[0].occurred_at).is_ok());
    assert_eq!(moves[1].movement_kind, MovementKind::PurchaseIn);
    assert_eq!(moves[1].qty_before, 0);
    assert_eq!(moves[1].qty_after, 6);

    // 4. Accepted quarantined batch with quarantine_reason blocks restock-in
    let batch_uuid = "019a1234-0000-7000-8000-000000000099";
    repo.connection
        .execute(
            "INSERT INTO inventory_batches_view
             (account_id,user_id,device_id,batch_id,item_id,batch_code,expires_at,qty_remaining,status,quarantine_reason,created_at,updated_at,version)
             VALUES (?1,?2,?3,?4,?5,'Q-LOT','2027-07-01',2,'quarantined','Caja rota',NULL,NULL,1)",
            [
                s.account_id.as_str(),
                s.user_id.as_str(),
                s.device_id.as_str(),
                batch_uuid,
                exp_item.entity_key.as_str(),
            ],
        )
        .unwrap();
    let loaded_q = application::get_item(&repo, &owner, &clock, &exp_item.entity_key).unwrap();
    assert_eq!(
        loaded_q
            .batches
            .iter()
            .find(|b| b.id == batch_uuid)
            .and_then(|b| b.quarantine_reason.as_deref()),
        Some("Caja rota")
    );
    let q_restock = application::record_restock_in(
        &mut repo,
        &owner,
        &exp_item.entity_key,
        2,
        Some("Q-LOT"),
        Some("2027-07-01"),
        None,
        None,
        None,
        &UuidV7Generator,
        &clock,
    )
    .unwrap_err();
    assert_eq!(q_restock.code, "BATCH_UNAVAILABLE");
}

#[test]
fn t23_apply_movements_batch_is_atomic_tracks_cumulative_stock_and_checks_permissions() {
    use crate::components::inventory::application::{
        InventoryBatchMovementEntry, InventoryBatchMovementOp,
    };

    let mut conn = open(Path::new(":memory:")).unwrap();
    let owner = seed_access(
        &mut conn,
        AccessRole::Owner,
        InventoryPermissions {
            inventory_read: InventoryAccess::Granted,
            inventory_use: InventoryAccess::Granted,
            inventory_manage: InventoryAccess::Granted,
        },
    );
    let clock = FixedClock(SystemTime::now());
    let mut repo = SqliteInventoryRepository {
        connection: &mut conn,
    };

    let item = application::create_item(
        &mut repo,
        &owner,
        CreateItemInput {
            name: "Gasas estériles".into(),
            sku: None,
            item_kind: ItemKind::Consumable,
            category: ItemCategory::WoundCareInjection,
            counting_unit: CountingUnit::Pack,
            pack_size_note: None,
            location_id: None,
            preferred_supplier_id: None,
            initial_qty: 5,
            min_stock: 1,
            par_level: 10,
            instrument_status: None,
            maintenance_notes: None,
            next_maintenance_date: None,
            last_unit_cost: None,
            cost_currency: None,
            notes: None,
        },
        &UuidV7Generator,
        &clock,
    )
    .unwrap();

    // 1. Over-deducting cumulatively across 2 entries (3 + 3 > 5) must roll back ALL entries.
    let err = application::apply_movements_batch(
        &mut repo,
        &owner,
        vec![
            InventoryBatchMovementEntry {
                op: InventoryBatchMovementOp::Usage,
                item_id: item.entity_key.clone(),
                qty: 3,
                kind: None,
                batch_id: None,
                batch_code: None,
                expires_at: None,
                unit_cost: None,
                cost_currency: None,
                reason: Some("Uso 1".into()),
            },
            InventoryBatchMovementEntry {
                op: InventoryBatchMovementOp::Usage,
                item_id: item.entity_key.clone(),
                qty: 3,
                kind: None,
                batch_id: None,
                batch_code: None,
                expires_at: None,
                unit_cost: None,
                cost_currency: None,
                reason: Some("Uso 2".into()),
            },
        ],
        &UuidV7Generator,
        &clock,
    )
    .unwrap_err();
    assert_eq!(err.code, "INSUFFICIENT_STOCK");
    let after_rollback = application::get_item(&repo, &owner, &clock, &item.entity_key).unwrap();
    assert_eq!(after_rollback.current_qty, 5);
    let moves_after_rollback =
        application::list_item_movements(&repo, &owner, &clock, &item.entity_key).unwrap();
    // create_item with initial_qty=5 records 1 initial PurchaseIn movement; failed batch added 0.
    assert_eq!(moves_after_rollback.len(), 1);

    // 2. Valid batch (usage -2, waste -1, restock +4 => 6) commits atomically with chaining.
    let res = application::apply_movements_batch(
        &mut repo,
        &owner,
        vec![
            InventoryBatchMovementEntry {
                op: InventoryBatchMovementOp::Usage,
                item_id: item.entity_key.clone(),
                qty: 2,
                kind: None,
                batch_id: None,
                batch_code: None,
                expires_at: None,
                unit_cost: None,
                cost_currency: None,
                reason: Some("Consulta".into()),
            },
            InventoryBatchMovementEntry {
                op: InventoryBatchMovementOp::Waste,
                item_id: item.entity_key.clone(),
                qty: 1,
                kind: Some(MovementKind::WasteDamaged),
                batch_id: None,
                batch_code: None,
                expires_at: None,
                unit_cost: None,
                cost_currency: None,
                reason: Some("Empaque roto".into()),
            },
            InventoryBatchMovementEntry {
                op: InventoryBatchMovementOp::RestockIn,
                item_id: item.entity_key.clone(),
                qty: 4,
                kind: None,
                batch_id: None,
                batch_code: None,
                expires_at: None,
                unit_cost: None,
                cost_currency: None,
                reason: Some("Ingreso".into()),
            },
        ],
        &UuidV7Generator,
        &clock,
    )
    .unwrap();
    assert_eq!(res.len(), 3);
    let updated = application::get_item(&repo, &owner, &clock, &item.entity_key).unwrap();
    assert_eq!(updated.current_qty, 6);

    // 3. Use-only assistant cannot include waste/restock_in in a batch.
    let use_only = AccountAccess {
        context: owner.context.clone(),
        role: AccessRole::Assistant,
        status: AccessStatus::Active,
        allowed_actions: owner.allowed_actions.clone(),
        clinical_permissions: None,
        clinical_document_permissions: None,
        inventory_permissions: Some(InventoryPermissions {
            inventory_read: InventoryAccess::Granted,
            inventory_use: InventoryAccess::Granted,
            inventory_manage: InventoryAccess::None,
        }),
        billing_permissions: None,
        checked_at_millis: 1,
    };
    let denied = application::apply_movements_batch(
        &mut repo,
        &use_only,
        vec![InventoryBatchMovementEntry {
            op: InventoryBatchMovementOp::Waste,
            item_id: item.entity_key.clone(),
            qty: 1,
            kind: Some(MovementKind::WasteDamaged),
            batch_id: None,
            batch_code: None,
            expires_at: None,
            unit_cost: None,
            cost_currency: None,
            reason: None,
        }],
        &UuidV7Generator,
        &clock,
    )
    .unwrap_err();
    assert_eq!(denied.code, "PERMISSION_DENIED");

    // 4. Non-expirable waste/usage with batch_id and restock_in on reusable instrument return ITEM_KIND_MISMATCH.
    let mismatch = application::apply_movements_batch(
        &mut repo,
        &owner,
        vec![InventoryBatchMovementEntry {
            op: InventoryBatchMovementOp::Waste,
            item_id: item.entity_key.clone(),
            qty: 1,
            kind: Some(MovementKind::WasteDamaged),
            batch_id: Some("019a1234-0000-7000-8000-000000000088".into()),
            batch_code: None,
            expires_at: None,
            unit_cost: None,
            cost_currency: None,
            reason: None,
        }],
        &UuidV7Generator,
        &clock,
    )
    .unwrap_err();
    assert_eq!(mismatch.code, "ITEM_KIND_MISMATCH");

    let usage_mismatch = application::apply_movements_batch(
        &mut repo,
        &owner,
        vec![InventoryBatchMovementEntry {
            op: InventoryBatchMovementOp::Usage,
            item_id: item.entity_key,
            qty: 1,
            kind: None,
            batch_id: Some("019a1234-0000-7000-8000-000000000088".into()),
            batch_code: None,
            expires_at: None,
            unit_cost: None,
            cost_currency: None,
            reason: None,
        }],
        &UuidV7Generator,
        &clock,
    )
    .unwrap_err();
    assert_eq!(usage_mismatch.code, "ITEM_KIND_MISMATCH");

    let inst = application::create_item(
        &mut repo,
        &owner,
        CreateItemInput {
            name: "Pinza quirúrgica".into(),
            sku: None,
            item_kind: ItemKind::ReusableInstrument,
            category: ItemCategory::ReusableInstruments,
            counting_unit: CountingUnit::Unit,
            pack_size_note: None,
            location_id: None,
            preferred_supplier_id: None,
            initial_qty: 1,
            min_stock: 1,
            par_level: 2,
            instrument_status: Some(InstrumentStatus::Operational),
            maintenance_notes: None,
            next_maintenance_date: None,
            last_unit_cost: None,
            cost_currency: None,
            notes: None,
        },
        &UuidV7Generator,
        &clock,
    )
    .unwrap();
    let restock_inst_err = application::apply_movements_batch(
        &mut repo,
        &owner,
        vec![InventoryBatchMovementEntry {
            op: InventoryBatchMovementOp::RestockIn,
            item_id: inst.entity_key,
            qty: 1,
            kind: None,
            batch_id: None,
            batch_code: None,
            expires_at: None,
            unit_cost: None,
            cost_currency: None,
            reason: None,
        }],
        &UuidV7Generator,
        &clock,
    )
    .unwrap_err();
    assert_eq!(restock_inst_err.code, "ITEM_KIND_MISMATCH");

    // 5. Expirable waste without batch_id deducts quarantined first for WasteDamaged,
    //    and active expired batches for WasteExpired (matching intents.rs).
    let s = owner.context.clone();
    let exp_item_id = "019a1234-0000-7000-8000-000000000100";
    repo.connection
        .execute(
            "INSERT INTO inventory_items_view
             (account_id,user_id,device_id,item_id,name,sku,template_item_code,item_kind,category,counting_unit,
              pack_size_note,location_id,preferred_supplier_id,current_qty,min_stock,par_level,
              instrument_status,maintenance_notes,next_maintenance_date,last_unit_cost,cost_currency,notes,status,created_at,updated_at,version)
             VALUES (?1,?2,?3,?4,'Vacuna control',NULL,NULL,'expirable_consumable','emergency_kit','unit',
              NULL,NULL,NULL,9,1,10,NULL,NULL,NULL,NULL,NULL,NULL,'active','2026-01-01T00:00:00Z','2026-01-01T00:00:00Z',1)",
            rusqlite::params![
                s.account_id.as_str(),
                s.user_id.as_str(),
                s.device_id.as_str(),
                exp_item_id,
            ],
        )
        .unwrap();
    let q_id = "019a1234-0000-7000-8000-000000000101";
    let e_id = "019a1234-0000-7000-8000-000000000102";
    let f_id = "019a1234-0000-7000-8000-000000000103";
    for (bid, code, exp, qty, status) in [
        (q_id, "Q-1", "2028-01-01", 2, "quarantined"),
        (e_id, "E-1", "2020-01-01", 3, "active"),
        (f_id, "F-1", "2029-01-01", 4, "active"),
    ] {
        repo.connection
            .execute(
                "INSERT INTO inventory_batches_view
                 (account_id,user_id,device_id,batch_id,item_id,batch_code,expires_at,qty_remaining,status,quarantine_reason,created_at,updated_at,version)
                 VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,NULL,NULL,NULL,1)",
                rusqlite::params![
                    s.account_id.as_str(),
                    s.user_id.as_str(),
                    s.device_id.as_str(),
                    bid,
                    exp_item_id,
                    code,
                    exp,
                    qty,
                    status,
                ],
            )
            .unwrap();
    }

    application::apply_movements_batch(
        &mut repo,
        &owner,
        vec![
            InventoryBatchMovementEntry {
                op: InventoryBatchMovementOp::Waste,
                item_id: exp_item_id.into(),
                qty: 2,
                kind: Some(MovementKind::WasteDamaged),
                batch_id: None,
                batch_code: None,
                expires_at: None,
                unit_cost: None,
                cost_currency: None,
                reason: Some("Caja dañada".into()),
            },
            InventoryBatchMovementEntry {
                op: InventoryBatchMovementOp::Waste,
                item_id: exp_item_id.into(),
                qty: 3,
                kind: Some(MovementKind::WasteExpired),
                batch_id: None,
                batch_code: None,
                expires_at: None,
                unit_cost: None,
                cost_currency: None,
                reason: Some("Vencido".into()),
            },
        ],
        &UuidV7Generator,
        &clock,
    )
    .unwrap();
    let after_waste = application::get_item(&repo, &owner, &clock, exp_item_id).unwrap();
    assert_eq!(after_waste.current_qty, 4);
    assert_eq!(
        after_waste.batches.iter().find(|b| b.id == q_id).unwrap().qty_remaining,
        0
    );
    assert_eq!(
        after_waste.batches.iter().find(|b| b.id == e_id).unwrap().qty_remaining,
        0
    );
    assert_eq!(
        after_waste.batches.iter().find(|b| b.id == f_id).unwrap().qty_remaining,
        4
    );
}
