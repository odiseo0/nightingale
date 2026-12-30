use rusqlite::{Connection, Transaction, TransactionBehavior, functions::FunctionFlags};
use std::{error::Error, io, path::Path};

/// Lowercases via Unicode and folds Latin/Spanish diacritics for case- and
/// accent-insensitive SQLite matching (`ng_fold`).
pub fn fold_search_text(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.chars().flat_map(char::to_lowercase) {
        if ('\u{0300}'..='\u{036F}').contains(&ch) {
            continue;
        }
        let folded = match ch {
            'á' | 'à' | 'ä' | 'â' | 'ã' | 'å' | 'ā' => 'a',
            'é' | 'è' | 'ë' | 'ê' | 'ē' => 'e',
            'í' | 'ì' | 'ï' | 'î' | 'ī' => 'i',
            'ó' | 'ò' | 'ö' | 'ô' | 'õ' | 'ō' => 'o',
            'ú' | 'ù' | 'ü' | 'û' | 'ū' => 'u',
            'ý' | 'ÿ' => 'y',
            'ñ' | 'ň' => 'n',
            'ç' | 'č' | 'ć' => 'c',
            'š' | 'ś' | 'ş' => 's',
            'ž' | 'ź' | 'ż' => 'z',
            'ł' => 'l',
            'ř' => 'r',
            'ť' => 't',
            'ď' => 'd',
            'ğ' => 'g',
            other => other,
        };
        out.push(folded);
    }
    out
}

pub const APPLICATION_ID: i64 = 1_313_297_480;

#[derive(Debug, Clone, Copy)]
struct Migration<'a> {
    version: i64,
    name: &'a str,
    sql: &'a str,
}

// Ordered and embedded. Each SQL file must set `PRAGMA user_version` to its own
// version; the runner verifies it so a file that forgets the pragma is rejected.
// Plans reserve their number in their todo.md before adding an entry here.
const MIGRATIONS: &[Migration] = &[
    Migration {
        version: 1,
        name: "0001_schema",
        sql: include_str!("../../../migrations/0001_schema.sql"),
    },
    Migration {
        version: 2,
        name: "0002_sync_outbox",
        sql: include_str!("../../../migrations/0002_sync_outbox.sql"),
    },
    Migration {
        version: 3,
        name: "0003_identity_access",
        sql: include_str!("../../../migrations/0003_identity_access.sql"),
    },
    Migration {
        version: 4,
        name: "0004_sync_control",
        sql: include_str!("../../../migrations/0004_sync_control.sql"),
    },
    Migration {
        version: 5,
        name: "0005_account",
        sql: include_str!("../../../migrations/0005_account.sql"),
    },
    Migration {
        version: 6,
        name: "0006_services",
        sql: include_str!("../../../migrations/0006_services.sql"),
    },
    Migration {
        version: 7,
        name: "0007_patients",
        sql: include_str!("../../../migrations/0007_patients.sql"),
    },
    Migration {
        version: 8,
        name: "0008_scheduling",
        sql: include_str!("../../../migrations/0008_scheduling.sql"),
    },
    Migration {
        version: 9,
        name: "0009_appointment_occupancy",
        sql: include_str!("../../../migrations/0009_appointment_occupancy.sql"),
    },
    Migration {
        version: 10,
        name: "0010_appointments",
        sql: include_str!("../../../migrations/0010_appointments.sql"),
    },
    Migration {
        version: 11,
        name: "0011_identity_clinical_access",
        sql: include_str!("../../../migrations/0011_identity_clinical_access.sql"),
    },
    Migration {
        version: 12,
        name: "0012_clinical_records",
        sql: include_str!("../../../migrations/0012_clinical_records.sql"),
    },
    Migration {
        version: 13,
        name: "0013_clinical_stage_three",
        sql: include_str!("../../../migrations/0013_clinical_stage_three.sql"),
    },
    Migration {
        version: 14,
        name: "0014_appointment_booking_reason",
        sql: include_str!("../../../migrations/0014_appointment_booking_reason.sql"),
    },
    Migration {
        version: 15,
        name: "0015_account_communications_policy",
        sql: include_str!("../../../migrations/0015_account_communications_policy.sql"),
    },
    Migration {
        version: 16,
        name: "0016_identity_clinical_document_access",
        sql: include_str!("../../../migrations/0016_identity_clinical_document_access.sql"),
    },
    Migration {
        version: 17,
        name: "0017_clinical_documents",
        sql: include_str!("../../../migrations/0017_clinical_documents.sql"),
    },
    Migration {
        version: 18,
        name: "0018_account_specialty_modules",
        sql: include_str!("../../../migrations/0018_account_specialty_modules.sql"),
    },
    Migration {
        version: 19,
        name: "0019_pediatric_measurements_and_perinatal",
        sql: include_str!("../../../migrations/0019_pediatric_measurements_and_perinatal.sql"),
    },
    Migration {
        version: 20,
        name: "0020_pediatric_immunizations_extended",
        sql: include_str!("../../../migrations/0020_pediatric_immunizations_extended.sql"),
    },
    Migration {
        version: 21,
        name: "0021_pediatric_development_and_screenings",
        sql: include_str!("../../../migrations/0021_pediatric_development_and_screenings.sql"),
    },
    Migration {
        version: 22,
        name: "0022_clinical_documents_parent_guidance",
        sql: include_str!("../../../migrations/0022_clinical_documents_parent_guidance.sql"),
    },
    Migration {
        version: 23,
        name: "0023_dental_odontogram_and_periodontogram",
        sql: include_str!("../../../migrations/0023_dental_odontogram_and_periodontogram.sql"),
    },
    Migration {
        version: 24,
        name: "0024_dental_sessions_and_lab_orders",
        sql: include_str!("../../../migrations/0024_dental_sessions_and_lab_orders.sql"),
    },
    Migration {
        version: 25,
        name: "0025_clinical_documents_informed_consent",
        sql: include_str!("../../../migrations/0025_clinical_documents_informed_consent.sql"),
    },
    Migration {
        version: 26,
        name: "0026_pediatric_dental_preventive",
        sql: include_str!("../../../migrations/0026_pediatric_dental_preventive.sql"),
    },
    Migration {
        version: 27,
        name: "0027_clinical_documents_parent_guidance_actions",
        sql: include_str!(
            "../../../migrations/0027_clinical_documents_parent_guidance_actions.sql"
        ),
    },
    Migration {
        version: 28,
        name: "0028_identity_inventory_access",
        sql: include_str!("../../../migrations/0028_identity_inventory_access.sql"),
    },
    Migration {
        version: 29,
        name: "0029_inventory",
        sql: include_str!("../../../migrations/0029_inventory.sql"),
    },
    Migration {
        version: 30,
        name: "0030_inventory_batch_quarantine_reason",
        sql: include_str!("../../../migrations/0030_inventory_batch_quarantine_reason.sql"),
    },
    Migration {
        version: 31,
        name: "0031_service_prices",
        sql: include_str!("../../../migrations/0031_service_prices.sql"),
    },
    Migration {
        version: 32,
        name: "0032_account_onboarding_preference",
        sql: include_str!("../../../migrations/0032_account_onboarding_preference.sql"),
    },
    Migration {
        version: 33,
        name: "0033_patients_ve_legal_fields",
        sql: include_str!("../../../migrations/0033_patients_ve_legal_fields.sql"),
    },
    Migration {
        version: 34,
        name: "0034_pediatrics_ve_clinical",
        sql: include_str!("../../../migrations/0034_pediatrics_ve_clinical.sql"),
    },
    Migration {
        version: 35,
        name: "0035_identity_billing_access",
        sql: include_str!("../../../migrations/0035_identity_billing_access.sql"),
    },
    Migration {
        version: 36,
        name: "0036_service_offer_prices",
        sql: include_str!("../../../migrations/0036_service_offer_prices.sql"),
    },
    Migration {
        version: 37,
        name: "0037_billing",
        sql: include_str!("../../../migrations/0037_billing.sql"),
    },
    Migration {
        version: 38,
        name: "0038_general_medicine_core",
        sql: include_str!("../../../migrations/0038_general_medicine_core.sql"),
    },
    Migration {
        version: 39,
        name: "0039_waiting_room_handoff",
        sql: include_str!("../../../migrations/0039_waiting_room_handoff.sql"),
    },
    Migration {
        version: 40,
        name: "0040_encounter_closure_addenda",
        sql: include_str!("../../../migrations/0040_encounter_closure_addenda.sql"),
    },
    Migration {
        version: 41,
        name: "0041_local_blob_queue",
        sql: include_str!("../../../migrations/0041_local_blob_queue.sql"),
    },
];

type Result<T> = std::result::Result<T, Box<dyn Error>>;

pub fn open(path: &Path) -> Result<Connection> {
    let mut connection = Connection::open(path)?;
    connection.busy_timeout(std::time::Duration::from_millis(5_000))?;
    migrate(&mut connection, MIGRATIONS)?;
    let journal_mode: String =
        connection.pragma_query_value(None, "journal_mode", |row| row.get(0))?;
    if !journal_mode.eq_ignore_ascii_case("wal") && !journal_mode.eq_ignore_ascii_case("memory") {
        let _: String = connection.query_row("PRAGMA journal_mode = WAL", [], |row| row.get(0))?;
    }
    connection.pragma_update(None, "foreign_keys", true)?;
    // A prior process can stop after sending but before saving the result.
    connection.execute(
        "UPDATE sync_outbox SET status = 'unknown', lease_until = NULL WHERE status = 'in_flight'",
        [],
    )?;
    connection.create_scalar_function(
        "ng_fold",
        1,
        FunctionFlags::SQLITE_UTF8 | FunctionFlags::SQLITE_DETERMINISTIC,
        |ctx| {
            let value: Option<String> = ctx.get(0)?;
            Ok(value.as_deref().map(fold_search_text))
        },
    )?;
    connection.commit_hook(Some(|| {
        crate::components::sync::adapters::outbound::flush_outbox_commit();
        false
    }))?;
    connection.rollback_hook(Some(|| {
        crate::components::sync::adapters::outbound::clear_outbox_pending();
    }))?;

    Ok(connection)
}

/// Runs `f` inside a single SQLite transaction: commits on `Ok`, rolls back on `Err`.
/// Business changes and their outbox record must share one call so both land or neither
/// does (Master Plan §9.11).
pub fn in_transaction<T>(
    connection: &mut Connection,
    f: impl FnOnce(&Transaction) -> rusqlite::Result<T>,
) -> rusqlite::Result<T> {
    let transaction = connection.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let output = f(&transaction)?;
    transaction.commit()?;

    Ok(output)
}

fn migrate(connection: &mut Connection, migrations: &[Migration<'_>]) -> Result<()> {
    // Lock before checking the version so two starts cannot both migrate.
    // https://docs.rs/rusqlite/0.40.2/rusqlite/struct.Connection.html#method.transaction_with_behavior
    let transaction = connection.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let version: i64 = transaction.pragma_query_value(None, "user_version", |row| row.get(0))?;
    let application: i64 =
        transaction.pragma_query_value(None, "application_id", |row| row.get(0))?;

    let pending: &[Migration] = match (version, application) {
        (0, 0) => {
            let objects: i64 = transaction.query_row(
                "SELECT count(*) FROM sqlite_schema WHERE name NOT GLOB 'sqlite_*'",
                [],
                |row| row.get(0),
            )?;

            if objects != 0 {
                return Err(
                    io::Error::new(io::ErrorKind::InvalidData, "unrecognized database").into(),
                );
            }

            migrations
        }

        (version, APPLICATION_ID) if version >= 1 && (version as usize) <= migrations.len() => {
            let applied: Vec<(i64, String)> = transaction
                .prepare("SELECT version, name FROM schema_migrations ORDER BY version")?
                .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
                .collect::<rusqlite::Result<_>>()?;
            let expected: Vec<(i64, String)> = migrations[..version as usize]
                .iter()
                .map(|migration| (migration.version, migration.name.to_owned()))
                .collect();

            if applied != expected {
                return Err(io::Error::new(
                    io::ErrorKind::InvalidData,
                    "invalid migration history",
                )
                .into());
            }

            &migrations[version as usize..]
        }
        _ => {
            return Err(
                io::Error::new(io::ErrorKind::InvalidData, "unsupported database schema").into(),
            );
        }
    };

    for migration in pending {
        transaction.execute_batch(migration.sql)?;

        let recorded: i64 =
            transaction.pragma_query_value(None, "user_version", |row| row.get(0))?;

        if recorded != migration.version {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                format!(
                    "migration {} did not set user_version to {}",
                    migration.name, migration.version
                ),
            )
            .into());
        }
    }

    transaction.commit()?;

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        fs,
        path::PathBuf,
        sync::atomic::{AtomicU64, Ordering},
    };

    static NEXT: AtomicU64 = AtomicU64::new(0);

    struct Fixture(PathBuf);

    impl Fixture {
        fn new() -> Self {
            let path = std::env::temp_dir().join(format!(
                "nightingale-sqlite-{}-{}-{}",
                std::process::id(),
                std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .unwrap()
                    .as_nanos(),
                NEXT.fetch_add(1, Ordering::Relaxed)
            ));
            fs::create_dir(&path).unwrap();

            Self(path)
        }

        fn database(&self) -> PathBuf {
            self.0.join("test.sqlite")
        }
    }

    impl Drop for Fixture {
        fn drop(&mut self) {
            fs::remove_dir_all(&self.0).unwrap();
        }
    }

    const SCHEMA: &str = include_str!("../../../migrations/0001_schema.sql");

    const TEST_MIGRATION: Migration<'static> = Migration {
        version: 2,
        name: "0002_test_table",
        sql: "CREATE TABLE test_table (id INTEGER PRIMARY KEY);\nINSERT INTO schema_migrations (version, name) VALUES (2, '0002_test_table');\nPRAGMA user_version = 2;",
    };

    fn test_migrations() -> Vec<Migration<'static>> {
        vec![
            Migration {
                version: 1,
                name: "0001_schema",
                sql: SCHEMA,
            },
            TEST_MIGRATION,
        ]
    }

    #[test]
    fn creates_and_reopens_without_repeating_migration() {
        let fixture = Fixture::new();
        let path = fixture.database();
        let connection = open(&path).unwrap();
        let version: i64 = connection
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .unwrap();
        assert_eq!(version, MIGRATIONS.last().unwrap().version);
        let foreign_keys: bool = connection
            .pragma_query_value(None, "foreign_keys", |row| row.get(0))
            .unwrap();
        assert!(foreign_keys);
        drop(connection);
        let before = fs::read(&path).unwrap();
        let connection = open(&path).unwrap();
        assert_eq!(connection.total_changes(), 0);
        let count: i64 = connection
            .query_row("SELECT count(*) FROM schema_migrations", [], |row| {
                row.get(0)
            })
            .unwrap();
        assert_eq!(count, MIGRATIONS.len() as i64);
        drop(connection);
        assert_eq!(fs::read(path).unwrap(), before);
    }

    #[test]
    fn applies_pending_migrations_in_order() {
        let fixture = Fixture::new();
        let mut connection = Connection::open(fixture.database()).unwrap();
        migrate(&mut connection, &test_migrations()[..1]).unwrap();
        migrate(&mut connection, &test_migrations()).unwrap();
        migrate(&mut connection, &test_migrations()).unwrap();

        let version: i64 = connection
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .unwrap();
        assert_eq!(version, 2);
        let tables: i64 = connection
            .query_row(
                "SELECT count(*) FROM sqlite_schema WHERE name = 'test_table'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(tables, 1);
    }

    fn assert_account_services_schema(connection: &Connection) {
        assert_eq!(
            connection
                .pragma_query_value::<i64, _>(None, "user_version", |r| r.get(0))
                .unwrap(),
            MIGRATIONS.last().unwrap().version
        );
        for table in [
            "account_view",
            "account_preferences",
            "service_catalog_view",
            "service_price_view",
            "service_offer_view",
            "professional_view",
            "service_local",
            "service_price_local",
            "service_offer_local",
        ] {
            assert!(connection.table_exists(None, table).unwrap(), "{table}");
        }
        let history: Vec<(i64, String)> = connection
            .prepare("SELECT version, name FROM schema_migrations ORDER BY version")
            .unwrap()
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
            .unwrap()
            .collect::<rusqlite::Result<_>>()
            .unwrap();
        assert_eq!(
            history,
            MIGRATIONS
                .iter()
                .map(|m| (m.version, m.name.to_owned()))
                .collect::<Vec<_>>()
        );
        assert_eq!(
            connection
                .query_row("PRAGMA integrity_check", [], |r| r.get::<_, String>(0))
                .unwrap(),
            "ok"
        );
    }

    #[test]
    fn account_services_open_new_database_and_upgrade_schema_four() {
        for prior_version in [0, 4] {
            let fixture = Fixture::new();
            let path = fixture.database();
            let mut connection = Connection::open(&path).unwrap();
            if prior_version == 4 {
                migrate(&mut connection, &MIGRATIONS[..4]).unwrap();
                connection.execute("INSERT INTO identity_context VALUES (1, 'synthetic-issuer', 'synthetic-subject', 'synthetic-user', 'synthetic-account')", []).unwrap();
            }
            drop(connection);
            let connection = open(&path).unwrap();
            assert_account_services_schema(&connection);
            if prior_version == 4 {
                assert_eq!(
                    connection
                        .query_row("SELECT subject FROM identity_context", [], |r| r
                            .get::<_, String>(0))
                        .unwrap(),
                    "synthetic-subject"
                );
            }
            drop(connection);
            let bytes = fs::read(&path).unwrap();
            let connection = open(&path).unwrap();
            assert_account_services_schema(&connection);
            assert_eq!(connection.total_changes(), 0);
            drop(connection);
            assert_eq!(fs::read(&path).unwrap(), bytes);
        }
    }

    #[test]
    fn failed_services_migration_rolls_back_account_migration_from_four() {
        let fixture = Fixture::new();
        let path = fixture.database();
        let mut connection = seed_0002(&path);
        migrate(&mut connection, &MIGRATIONS[..4]).unwrap();
        let before = legacy_rows(&connection);
        let broken_sql = format!("{}\nINVALID SQL;", MIGRATIONS[5].sql);
        let mut migrations = MIGRATIONS.to_vec();
        migrations[5].sql = &broken_sql;
        assert!(migrate(&mut connection, &migrations).is_err());
        assert_eq!(legacy_rows(&connection), before);
        assert_eq!(
            connection
                .pragma_query_value::<i64, _>(None, "user_version", |r| r.get(0))
                .unwrap(),
            4
        );
        assert!(!connection.table_exists(None, "account_view").unwrap());
        assert!(
            !connection
                .table_exists(None, "service_catalog_view")
                .unwrap()
        );
        assert_eq!(
            connection
                .query_row("SELECT count(*) FROM schema_migrations", [], |r| r
                    .get::<_, i64>(0))
                .unwrap(),
            4
        );
        drop(connection);
        assert_account_services_schema(&open(&path).unwrap());
    }

    #[test]
    fn account_services_schema_keeps_scope_and_intentions_separate() {
        let fixture = Fixture::new();
        let connection = open(&fixture.database()).unwrap();
        for account in ["account-a", "account-b"] {
            connection.execute("INSERT INTO account_preferences VALUES (?1, 'user', 'device', 'theme', '\"dark\"', 1)", [account]).unwrap();
        }
        assert_eq!(
            connection
                .query_row("SELECT count(*) FROM account_preferences", [], |r| r
                    .get::<_, i64>(0))
                .unwrap(),
            2
        );
        assert!(connection.execute("INSERT INTO account_preferences VALUES ('account-a', 'user', 'device', 'timeZone', '\"UTC\"', 1)", []).is_err());
        assert!(connection.execute("INSERT INTO service_catalog_view VALUES ('a','u','d','s','p','Synthetic',1.5,'active',1)", []).is_err());
        connection.execute("INSERT INTO service_catalog_view VALUES ('a','u','d','s','p','Synthetic',30,'active',1)", []).unwrap();
        connection.execute("INSERT INTO service_local VALUES ('a','u','d','op','service','p','s','CreateService',0,'{}','{}',1,1)", []).unwrap();
        connection.execute("INSERT INTO service_local VALUES ('a','u','d','profile-op','professional','p',NULL,'UpdateProfessionalProfile',1,'{}','{}',1,1)", []).unwrap();
        connection
            .execute("DELETE FROM service_catalog_view", [])
            .unwrap();
        assert_eq!(
            connection
                .query_row("SELECT count(*) FROM service_local", [], |r| r
                    .get::<_, i64>(0))
                .unwrap(),
            2
        );
    }

    #[test]
    fn clinical_access_upgrade_preserves_legacy_access_without_grants_and_rolls_back() {
        let fixture = Fixture::new();
        let path = fixture.database();
        let mut connection = Connection::open(&path).unwrap();
        migrate(&mut connection, &MIGRATIONS[..10]).unwrap();
        connection.execute(
            "INSERT INTO identity_account_access VALUES ('account','user','device','assistant','active',1,'[]',42)",
            [],
        ).unwrap();
        let broken_sql = format!("{}\nINVALID SQL;", MIGRATIONS[10].sql);
        let mut broken = MIGRATIONS.to_vec();
        broken[10].sql = &broken_sql;
        assert!(migrate(&mut connection, &broken).is_err());
        assert_eq!(
            connection
                .pragma_query_value::<i64, _>(None, "user_version", |row| row.get(0))
                .unwrap(),
            10
        );
        drop(connection);

        let connection = open(&path).unwrap();
        let permissions = connection
            .query_row(
                "SELECT clinical_permissions FROM identity_account_access",
                [],
                |row| row.get::<_, Option<String>>(0),
            )
            .unwrap();
        assert_eq!(permissions, None);
        assert_eq!(
            connection
                .query_row(
                    "SELECT checked_at FROM identity_account_access",
                    [],
                    |row| row.get::<_, i64>(0)
                )
                .unwrap(),
            42
        );
    }

    #[test]
    fn clinical_document_access_upgrade_preserves_rows_and_rolls_back() {
        let fixture = Fixture::new();
        let path = fixture.database();
        let mut connection = Connection::open(&path).unwrap();
        migrate(&mut connection, &MIGRATIONS[..15]).unwrap();
        connection
            .execute(
                "INSERT INTO identity_account_access VALUES ('account','user','device','assistant','active',1,'[]',99,NULL)",
                [],
            )
            .unwrap();
        let broken_sql = format!("{}\nINVALID SQL;", MIGRATIONS[15].sql);
        let mut broken = MIGRATIONS.to_vec();
        broken[15].sql = &broken_sql;
        assert!(migrate(&mut connection, &broken).is_err());
        assert_eq!(
            connection
                .pragma_query_value::<i64, _>(None, "user_version", |row| row.get(0))
                .unwrap(),
            15
        );
        drop(connection);

        let connection = open(&path).unwrap();
        let doc_permissions = connection
            .query_row(
                "SELECT clinical_document_permissions FROM identity_account_access",
                [],
                |row| row.get::<_, Option<String>>(0),
            )
            .unwrap();
        assert_eq!(doc_permissions, None);
        assert_eq!(
            connection
                .query_row(
                    "SELECT checked_at FROM identity_account_access",
                    [],
                    |row| row.get::<_, i64>(0)
                )
                .unwrap(),
            99
        );
    }

    #[test]
    fn clinical_documents_migration_upgrades_from_sixteen_and_preserves_local_drafts() {
        let fixture = Fixture::new();
        let path = fixture.database();
        let mut connection = Connection::open(&path).unwrap();
        migrate(&mut connection, &MIGRATIONS[..16]).unwrap();
        let broken_sql = format!("{}\nINVALID SQL;", MIGRATIONS[16].sql);
        let mut broken = MIGRATIONS.to_vec();
        broken[16].sql = &broken_sql;
        assert!(migrate(&mut connection, &broken).is_err());
        assert_eq!(
            connection
                .pragma_query_value::<i64, _>(None, "user_version", |row| row.get(0))
                .unwrap(),
            16
        );
        assert!(
            !connection
                .table_exists(None, "clinical_document_accepted")
                .unwrap()
        );
        drop(connection);

        let connection = open(&path).unwrap();
        assert_eq!(
            connection
                .pragma_query_value::<i64, _>(None, "user_version", |row| row.get(0))
                .unwrap(),
            MIGRATIONS.last().unwrap().version
        );
        assert!(
            connection
                .table_exists(None, "clinical_document_accepted")
                .unwrap()
        );
        assert!(
            connection
                .table_exists(None, "clinical_document_local")
                .unwrap()
        );

        connection.execute(
            "INSERT INTO clinical_document_accepted VALUES ('a','u','d','doc1','p1',NULL,'prescription','draft','{}',1)",
            [],
        ).unwrap();
        connection.execute(
            "INSERT INTO clinical_document_local VALUES ('a','u','d','op1','doc1','p1',NULL,'prescription','CreatePrescriptionDraft',0,'{}','{}',10)",
            [],
        ).unwrap();
        connection
            .execute(
                "DELETE FROM clinical_document_accepted WHERE document_id='doc1'",
                [],
            )
            .unwrap();
        assert_eq!(
            connection
                .query_row("SELECT count(*) FROM clinical_document_local", [], |r| r
                    .get::<_, i64>(0))
                .unwrap(),
            1
        );
    }

    #[test]
    fn failed_clinical_records_migration_preserves_schema_eleven_and_outbox() {
        let fixture = Fixture::new();
        let path = fixture.database();
        let mut connection = seed_0002(&path);
        migrate(&mut connection, &MIGRATIONS[..11]).unwrap();
        let before = legacy_rows(&connection);
        let broken_sql = format!("{}\nINVALID SQL;", MIGRATIONS[11].sql);
        let mut migrations = MIGRATIONS.to_vec();
        migrations[11].sql = &broken_sql;
        assert!(migrate(&mut connection, &migrations).is_err());
        assert_eq!(legacy_rows(&connection), before);
        assert_eq!(
            connection
                .pragma_query_value::<i64, _>(None, "user_version", |row| row.get(0))
                .unwrap(),
            11
        );
        assert!(!connection.table_exists(None, "clinical_local").unwrap());
        drop(connection);
        assert!(open(&path).is_ok());
    }

    #[test]
    fn rejects_future_schema_without_changing_file() {
        let fixture = Fixture::new();
        let path = fixture.database();
        let connection = open(&path).unwrap();
        let future = MIGRATIONS.last().unwrap().version + 1;
        connection
            .pragma_update(None, "user_version", future)
            .unwrap();
        drop(connection);
        let before = fs::read(&path).unwrap();
        assert!(open(&path).is_err());
        assert_eq!(fs::read(path).unwrap(), before);
    }

    #[test]
    fn rejects_unknown_unversioned_database_without_changing_file() {
        let fixture = Fixture::new();
        let path = fixture.database();
        let connection = Connection::open(&path).unwrap();
        connection
            .execute_batch(
                "CREATE TABLE sqlitex (value TEXT); INSERT INTO sqlitex VALUES ('synthetic');",
            )
            .unwrap();
        drop(connection);
        let before = fs::read(&path).unwrap();
        assert!(open(&path).is_err());
        assert_eq!(fs::read(path).unwrap(), before);
    }

    #[test]
    fn rejects_invalid_history_without_changing_file() {
        let fixture = Fixture::new();
        let path = fixture.database();
        let connection = open(&path).unwrap();
        connection
            .execute(
                "UPDATE schema_migrations SET name = 'unknown' WHERE version = 1",
                [],
            )
            .unwrap();
        drop(connection);
        let before = fs::read(&path).unwrap();
        assert!(open(&path).is_err());
        assert_eq!(fs::read(path).unwrap(), before);
    }

    #[test]
    fn rejects_history_with_gap_without_changing_file() {
        let fixture = Fixture::new();
        let path = fixture.database();
        let mut connection = Connection::open(&path).unwrap();
        migrate(&mut connection, &test_migrations()).unwrap();
        connection
            .execute("DELETE FROM schema_migrations WHERE version = 2", [])
            .unwrap();
        drop(connection);
        let before = fs::read(&path).unwrap();
        assert!(open(&path).is_err());
        assert_eq!(fs::read(path).unwrap(), before);
    }

    #[test]
    fn rejects_migration_that_forgets_user_version() {
        let fixture = Fixture::new();
        let mut connection = Connection::open(fixture.database()).unwrap();
        let broken = [Migration {
            version: 1,
            name: "0001_broken",
            sql: "CREATE TABLE broken (id INTEGER);",
        }];

        assert!(migrate(&mut connection, &broken).is_err());
    }

    #[test]
    fn preserves_corrupt_file() {
        let fixture = Fixture::new();
        let path = fixture.database();
        let before = b"synthetic invalid database";
        fs::write(&path, before).unwrap();
        assert!(open(&path).is_err());
        assert_eq!(fs::read(path).unwrap(), before);
    }

    #[test]
    fn rolls_back_failed_migration() {
        let fixture = Fixture::new();
        let path = fixture.database();
        let mut connection = Connection::open(&path).unwrap();
        let broken_sql = format!("{SCHEMA}\nINVALID SQL;");
        let broken = [Migration {
            version: 1,
            name: "0001_schema",
            sql: &broken_sql,
        }];
        assert!(migrate(&mut connection, &broken).is_err());
        let version: i64 = connection
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .unwrap();
        assert_eq!(version, 0);
        let tables: i64 = connection
            .query_row("SELECT count(*) FROM sqlite_schema", [], |row| row.get(0))
            .unwrap();
        assert_eq!(tables, 0);
        drop(connection);
        assert!(open(&path).is_ok());
    }

    #[test]
    fn transaction_commits_on_success_and_rolls_back_on_error() {
        let fixture = Fixture::new();
        let mut connection = Connection::open(fixture.database()).unwrap();

        let committed: rusqlite::Result<i64> = in_transaction(&mut connection, |tx| {
            tx.execute("CREATE TABLE committed (id INTEGER)", [])?;
            tx.query_row("SELECT count(*) FROM committed", [], |row| row.get(0))
        });
        assert_eq!(committed.unwrap(), 0);

        let failed: rusqlite::Result<()> = in_transaction(&mut connection, |tx| {
            tx.execute("CREATE TABLE rolled_back (id INTEGER)", [])?;
            Err(rusqlite::Error::ExecuteReturnedResults)
        });
        assert!(failed.is_err());
        let tables: i64 = connection
            .query_row(
                "SELECT count(*) FROM sqlite_schema WHERE name = 'rolled_back'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(tables, 0);
    }

    #[test]
    fn reports_open_failure_without_replacing_directory() {
        let fixture = Fixture::new();
        assert!(open(&fixture.0).is_err());
        assert!(fixture.0.is_dir());
    }

    fn seed_patients_schema_six(path: &Path) -> Connection {
        let mut connection = Connection::open(path).unwrap();
        migrate(&mut connection, &MIGRATIONS[..6]).unwrap();
        connection.execute("INSERT INTO service_catalog_view VALUES ('a','u','d','s','p','Synthetic',30,'active',1)", []).unwrap();
        connection
            .execute(
                "INSERT INTO account_preferences VALUES ('b','u','d','theme','\"dark\"',1)",
                [],
            )
            .unwrap();
        connection
    }

    #[test]
    fn patients_upgrade_six_keeps_existing_data_and_reopens() {
        let fixture = Fixture::new();
        let path = fixture.database();
        drop(seed_patients_schema_six(&path));
        let connection = open(&path).unwrap();
        assert_eq!(
            connection
                .pragma_query_value::<i64, _>(None, "user_version", |r| r.get(0))
                .unwrap(),
            MIGRATIONS.last().unwrap().version
        );
        for table in [
            "patient_profile_view",
            "patient_identifier_view",
            "contact_person_view",
            "patient_contact_view",
            "patient_local",
        ] {
            assert!(connection.table_exists(None, table).unwrap());
        }
        assert_eq!(
            connection
                .query_row(
                    "SELECT name FROM service_catalog_view WHERE account_id='a'",
                    [],
                    |r| r.get::<_, String>(0)
                )
                .unwrap(),
            "Synthetic"
        );
        assert_eq!(
            connection
                .query_row(
                    "SELECT value FROM account_preferences WHERE account_id='b'",
                    [],
                    |r| r.get::<_, String>(0)
                )
                .unwrap(),
            "\"dark\""
        );
        drop(connection);
        let before = fs::read(&path).unwrap();
        let connection = open(&path).unwrap();
        assert_eq!(connection.total_changes(), 0);
        assert_eq!(
            connection
                .query_row("PRAGMA integrity_check", [], |r| r.get::<_, String>(0))
                .unwrap(),
            "ok"
        );
        drop(connection);
        assert_eq!(fs::read(path).unwrap(), before);
    }

    #[test]
    fn patients_failed_seventh_migration_restores_six_byte_for_byte() {
        let fixture = Fixture::new();
        let path = fixture.database();
        drop(seed_patients_schema_six(&path));
        let before = fs::read(&path).unwrap();
        let mut connection = Connection::open(&path).unwrap();
        let broken_sql = format!("{}\nINVALID SQL;", MIGRATIONS[6].sql);
        let mut migrations = MIGRATIONS.to_vec();
        migrations[6].sql = &broken_sql;
        assert!(migrate(&mut connection, &migrations).is_err());
        assert_eq!(
            connection
                .pragma_query_value::<i64, _>(None, "user_version", |r| r.get(0))
                .unwrap(),
            6
        );
        assert_eq!(
            connection
                .query_row("SELECT count(*) FROM schema_migrations", [], |r| r
                    .get::<_, i64>(0))
                .unwrap(),
            6
        );
        assert!(!connection.table_exists(None, "patient_local").unwrap());
        assert!(
            !connection
                .table_exists(None, "patient_profile_view")
                .unwrap()
        );
        drop(connection);
        assert_eq!(fs::read(&path).unwrap(), before);
        assert!(open(&path).is_ok());
    }

    fn legacy_rows(connection: &Connection) -> Vec<Vec<rusqlite::types::Value>> {
        connection.prepare("SELECT operation_id, contract_version, action, entity_type, entity_key, expected_version, payload, occurred_at_local, attempts, last_error, created_at FROM sync_outbox ORDER BY operation_id")
            .unwrap().query_map([], |row| (0..11).map(|index| row.get(index)).collect()).unwrap()
            .collect::<rusqlite::Result<_>>().unwrap()
    }

    fn seed_0002(path: &Path) -> Connection {
        let mut connection = Connection::open(path).unwrap();
        migrate(&mut connection, &MIGRATIONS[..2]).unwrap();

        for (index, status) in ["pending", "sent", "failed", "conflict"].iter().enumerate() {
            connection.execute("INSERT INTO sync_outbox VALUES (?1,1,'RegisterPatient','patient_profile',?2,0,?3,?4,?5,3,'prior error',42)", rusqlite::params![
                format!("019a1234-0000-7000-8000-00000000000{}", index + 1),
                r#""019a1234-0000-7000-8000-000000000009""#,
                r#"{"fullName":"Synthetic","omitted":null}"#,
                "2026-10-29T10:00:00-04:00", status]).unwrap();
        }

        connection
    }

    #[test]
    fn upgrades_0002_without_losing_or_assigning_operations() {
        use crate::components::sync::application::OperationStore;
        let fixture = Fixture::new();
        let path = fixture.database();
        let connection = seed_0002(&path);
        let before = legacy_rows(&connection);
        drop(connection);
        let connection = open(&path).unwrap();
        assert_eq!(legacy_rows(&connection), before);
        let statuses: Vec<String> = connection
            .prepare("SELECT status FROM sync_outbox ORDER BY operation_id")
            .unwrap()
            .query_map([], |row| row.get(0))
            .unwrap()
            .collect::<rusqlite::Result<_>>()
            .unwrap();
        assert_eq!(statuses, ["pending", "unknown", "retryable", "conflict"]);
        let unassigned: i64 = connection.query_row("SELECT count(*) FROM sync_outbox WHERE account_id IS NULL AND user_id IS NULL AND device_id IS NULL AND permission_epoch IS NULL AND semantic_fingerprint IS NULL AND depends_on = '[]'", [], |row| row.get(0)).unwrap();
        assert_eq!(unassigned, 4);
        let pending = crate::components::sync::adapters::outbound::SqliteOperationStore
            .list_pending(&connection, 10)
            .unwrap();
        assert_eq!(pending.len(), 1);
        assert!(pending[0].context.is_none());
        assert!(pending[0].semantic_fingerprint.is_none());
        assert!(pending[0].envelope().is_err());
        let tables: Vec<String> = connection
            .prepare("SELECT name FROM sqlite_schema WHERE type = 'table'")
            .unwrap()
            .query_map([], |row| row.get(0))
            .unwrap()
            .collect::<rusqlite::Result<_>>()
            .unwrap();
        for expected in [
            "identity_context",
            "device_installation",
            "identity_account_access",
            "sync_inbox",
            "sync_cursor",
            "sync_remote_items",
            "sync_snapshot_recovery",
            "sync_snapshot_items",
        ] {
            assert!(tables.iter().any(|table| table == expected));
        }
        for table in tables {
            let columns: Vec<String> = connection
                .prepare("SELECT name FROM pragma_table_info(?1)")
                .unwrap()
                .query_map([table], |row| row.get(0))
                .unwrap()
                .collect::<rusqlite::Result<_>>()
                .unwrap();
            assert!(!columns.iter().any(|name| name.contains("token")
                || name.contains("secret")
                || name.contains("credential")));
        }
        assert_eq!(
            connection
                .query_row("PRAGMA integrity_check", [], |row| row.get::<_, String>(0))
                .unwrap(),
            "ok"
        );
        drop(connection);
        let bytes = fs::read(&path).unwrap();
        let connection = open(&path).unwrap();
        assert_eq!(connection.total_changes(), 0);
        assert_eq!(legacy_rows(&connection), before);
        drop(connection);
        assert_eq!(fs::read(&path).unwrap(), bytes);
    }

    #[test]
    fn failed_0004_restores_0002_file_history_and_outbox() {
        let fixture = Fixture::new();
        let path = fixture.database();
        let connection = seed_0002(&path);
        let before = legacy_rows(&connection);
        drop(connection);
        let bytes = fs::read(&path).unwrap();
        let mut connection = Connection::open(&path).unwrap();
        let broken_sql = format!("{}\nINVALID SQL;", MIGRATIONS[3].sql);
        let mut migrations = MIGRATIONS.to_vec();
        migrations[3].sql = &broken_sql;
        assert!(migrate(&mut connection, &migrations).is_err());
        assert_eq!(legacy_rows(&connection), before);
        assert_eq!(
            connection
                .pragma_query_value::<i64, _>(None, "user_version", |row| row.get(0))
                .unwrap(),
            2
        );
        assert_eq!(
            connection
                .query_row("SELECT count(*) FROM schema_migrations", [], |row| row
                    .get::<_, i64>(0))
                .unwrap(),
            2
        );
        assert_eq!(
            connection
                .query_row(
                    "SELECT count(*) FROM sqlite_schema WHERE name = 'identity_context'",
                    [],
                    |row| row.get::<_, i64>(0)
                )
                .unwrap(),
            0
        );
        drop(connection);
        assert_eq!(fs::read(&path).unwrap(), bytes);
        assert!(open(&path).is_ok());
    }

    #[test]
    fn reopening_recovers_in_flight_without_changing_intention() {
        let fixture = Fixture::new();
        let path = fixture.database();
        drop(seed_0002(&path));
        let connection = open(&path).unwrap();
        connection.execute("UPDATE sync_outbox SET status = 'in_flight', lease_until = 100 WHERE status = 'pending'", []).unwrap();
        let before = legacy_rows(&connection);
        drop(connection);
        let connection = open(&path).unwrap();
        assert_eq!(legacy_rows(&connection), before);
        assert_eq!(connection.query_row("SELECT count(*) FROM sync_outbox WHERE status = 'in_flight' OR lease_until IS NOT NULL", [], |row| row.get::<_, i64>(0)).unwrap(), 0);
        assert_eq!(
            connection
                .query_row(
                    "SELECT count(*) FROM sync_outbox WHERE status = 'unknown'",
                    [],
                    |row| row.get::<_, i64>(0)
                )
                .unwrap(),
            2
        );
    }
    #[test]
    fn clinical_stage_three_upgrade_from_twelve_preserves_work_and_enforces_scope() {
        let fixture = Fixture::new();
        let path = fixture.database();
        let mut connection = Connection::open(&path).unwrap();
        migrate(&mut connection, &MIGRATIONS[..12]).unwrap();
        connection
            .execute(
                "INSERT INTO clinical_condition_view (account_id,user_id,device_id,entity_id,patient_id,section,state,version)
                 VALUES ('a','u','d','e1','p1',NULL,'{}',1)",
                [],
            )
            .unwrap();
        connection
            .execute(
                "INSERT INTO clinical_local (account_id,user_id,device_id,operation_id,entity_type,entity_id,patient_id,action,expected_version,base_operation_id,depends_on,payload,draft,created_at)
                 VALUES ('a','u','d','o1','patient_condition','e1','p1','UpdatePatientCondition',1,NULL,'[]','{}','{}',1)",
                [],
            )
            .unwrap();
        drop(connection);

        let connection = open(&path).unwrap();
        assert_eq!(
            connection
                .pragma_query_value::<i64, _>(None, "user_version", |r| r.get(0))
                .unwrap(),
            MIGRATIONS.last().unwrap().version
        );
        assert_eq!(
            connection
                .query_row("SELECT count(*) FROM clinical_condition_view", [], |r| r
                    .get::<_, i64>(0))
                .unwrap(),
            1,
            "existing accepted views survive the upgrade"
        );
        assert_eq!(
            connection
                .query_row(
                    "SELECT patient_id, action FROM clinical_local WHERE operation_id='o1'",
                    [],
                    |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)),
                )
                .unwrap(),
            ("p1".to_owned(), "UpdatePatientCondition".to_owned()),
            "existing intentions survive the rebuild"
        );

        for table in [
            "clinical_declared_medication_view",
            "clinical_care_plan_view",
            "clinical_care_plan_goal_view",
            "clinical_care_plan_action_view",
            "clinical_care_plan_review_view",
            "clinical_diagnostic_report_view",
            "clinical_diagnostic_report_result_view",
            "clinical_report_attachment_view",
            "clinical_specialty_template_view",
            "clinical_specialty_record_view",
            "clinical_dental_finding_view",
            "clinical_dental_treatment_view",
        ] {
            assert!(connection.table_exists(None, table).unwrap(), "{table}");
        }
        assert_eq!(
            connection
                .query_row("PRAGMA integrity_check", [], |r| r.get::<_, String>(0))
                .unwrap(),
            "ok"
        );

        // Account-scoped template intentions may omit the patient; versions of
        // one template coexist under the composite key.
        connection
            .execute(
                "INSERT INTO clinical_local (account_id,user_id,device_id,operation_id,entity_type,entity_id,patient_id,action,expected_version,base_operation_id,depends_on,payload,draft,created_at)
                 VALUES ('a','u','d','o2','specialty_template','t1',NULL,'CreateSpecialtyTemplate',0,NULL,'[]','{}','{}',2)",
                [],
            )
            .unwrap();
        for (template_version, version) in [(1, 1), (2, 2)] {
            connection
                .execute(
                    "INSERT INTO clinical_specialty_template_view (account_id,user_id,device_id,template_id,template_version,state,version)
                     VALUES ('a','u','d','t1',?1,'{}',?2)",
                    rusqlite::params![template_version, version],
                )
                .unwrap();
        }
        assert_eq!(
            connection
                .query_row(
                    "SELECT count(*) FROM clinical_specialty_template_view WHERE template_id='t1'",
                    [],
                    |r| r.get::<_, i64>(0),
                )
                .unwrap(),
            2,
            "retired template versions are retained"
        );

        // Patient-owned operations still require a real patient ID.
        assert!(
            connection
                .execute(
                    "INSERT INTO clinical_local (account_id,user_id,device_id,operation_id,entity_type,entity_id,patient_id,action,expected_version,base_operation_id,depends_on,payload,draft,created_at)
                     VALUES ('a','u','d','o3','care_plan','e2',NULL,'CreatePatientCarePlan',0,NULL,'[]','{}','{}',3)",
                    [],
                )
                .is_err(),
            "patient-owned intentions must keep a patient"
        );
        assert!(
            connection
                .execute(
                    "INSERT INTO clinical_specialty_template_view (account_id,user_id,device_id,template_id,template_version,state,version)
                     VALUES ('a','u','d','t1',0,'{}',0)",
                    [],
                )
                .is_err(),
            "versions must be positive"
        );
        assert!(
            connection
                .execute(
                    "INSERT INTO clinical_care_plan_view (account_id,user_id,device_id,entity_id,patient_id,state,version)
                     VALUES ('a','u','d','e2','p1','not json',1)",
                    [],
                )
                .is_err(),
            "states must be JSON objects"
        );
        drop(connection);

        // Reopen is idempotent and snapshot replacement tables keep their rows.
        let before = fs::read(&path).unwrap();
        let connection = open(&path).unwrap();
        assert_eq!(connection.total_changes(), 0);
        drop(connection);
        assert_eq!(fs::read(&path).unwrap(), before);
    }

    #[test]
    fn failed_clinical_stage_three_migration_rolls_back_completely() {
        let fixture = Fixture::new();
        let path = fixture.database();
        let mut connection = Connection::open(&path).unwrap();
        migrate(&mut connection, &MIGRATIONS[..12]).unwrap();
        drop(connection);

        let mut migrations = MIGRATIONS.to_vec();
        let broken_sql = format!(
            "{}
INVALID SQL;",
            MIGRATIONS[12].sql
        );
        migrations[12].sql = &broken_sql;
        let mut connection = Connection::open(&path).unwrap();
        assert!(migrate(&mut connection, &migrations).is_err());
        assert_eq!(
            connection
                .pragma_query_value::<i64, _>(None, "user_version", |r| r.get(0))
                .unwrap(),
            12
        );
        assert!(
            !connection
                .table_exists(None, "clinical_care_plan_view")
                .unwrap()
        );
        // The rebuilt table kept its old shape and content rules.
        assert!(
            connection
                .execute(
                    "INSERT INTO clinical_local (account_id,user_id,device_id,operation_id,entity_type,entity_id,patient_id,action,expected_version,base_operation_id,depends_on,payload,draft,created_at)
                     VALUES ('a','u','d','o9','specialty_template','t1',NULL,'CreateSpecialtyTemplate',0,NULL,'[]','{}','{}',9)",
                    [],
                )
                .is_err(),
            "pre-upgrade table still requires patient_id"
        );
        drop(connection);
        assert!(open(&path).is_ok());
    }

    #[test]
    fn onboarding_preference_migration_preserves_rows_and_enforces_keys() {
        let fixture = Fixture::new();
        let path = fixture.database();
        let mut connection = Connection::open(&path).unwrap();
        migrate(&mut connection, &MIGRATIONS[..31]).unwrap();
        connection
            .execute(
                "INSERT INTO account_preferences VALUES ('a','u','d','theme','\"light\"',10)",
                [],
            )
            .unwrap();
        connection
            .execute(
                "INSERT INTO account_preferences VALUES ('a','u','d','hourFormat','\"12\"',11)",
                [],
            )
            .unwrap();
        drop(connection);

        let connection = open(&path).unwrap();
        assert_eq!(
            connection
                .pragma_query_value::<i64, _>(None, "user_version", |r| r.get(0))
                .unwrap(),
            MIGRATIONS.len() as i64
        );
        assert_eq!(
            connection
                .query_row(
                    "SELECT value FROM account_preferences WHERE account_id='a' AND key='theme'",
                    [],
                    |r| r.get::<_, String>(0)
                )
                .unwrap(),
            "\"light\""
        );
        assert_eq!(
            connection
                .query_row(
                    "SELECT value FROM account_preferences WHERE account_id='a' AND key='hourFormat'",
                    [],
                    |r| r.get::<_, String>(0)
                )
                .unwrap(),
            "\"12\""
        );
        connection
            .execute(
                "INSERT INTO account_preferences VALUES ('a','u','d','onboardingState','{\"schemaVersion\":1}',12)",
                [],
            )
            .unwrap();
        assert!(
            connection
                .execute(
                    "INSERT INTO account_preferences VALUES ('a','u','d','unknownKey','\"x\"',13)",
                    [],
                )
                .is_err()
        );
        assert_eq!(
            connection
                .query_row("PRAGMA integrity_check", [], |r| r.get::<_, String>(0))
                .unwrap(),
            "ok"
        );
    }

    #[test]
    fn patients_ve_legal_fields_migration_upgrades_from_32_preserving_rows() {
        let fixture = Fixture::new();
        let path = fixture.database();
        let mut connection = Connection::open(&path).unwrap();
        migrate(&mut connection, &MIGRATIONS[..32]).unwrap();
        connection
            .execute(
                "INSERT INTO patient_profile_view (account_id,user_id,device_id,patient_id,full_name,birth_date,phone_code,phone,identification_basis,completion_status,status,created_at,updated_at,version)
                 VALUES ('a','u','d','p1','Paciente previo','2018-05-01','+58','4120000000','minor_without_document','draft','active',NULL,NULL,1)",
                [],
            )
            .unwrap();
        connection
            .execute(
                "INSERT INTO patient_identifier_view (account_id,user_id,device_id,identifier_id,patient_id,issuing_country,document_type,document_number,verification_status,created_at,updated_at,version)
                 VALUES ('a','u','d','i1','p1','VE','national_id','V-001','declared',NULL,NULL,1)",
                [],
            )
            .unwrap();
        connection
            .execute(
                "INSERT INTO patient_local (account_id,user_id,device_id,operation_id,entity_type,patient_id,identifier_id,contact_person_id,action,expected_version,base_operation_id,depends_on,payload,draft,created_at)
                 VALUES ('a','u','d','op1','patient_profile','p1',NULL,NULL,'RegisterPatient',0,NULL,'[]','{}','{\"patientId\":\"p1\",\"completionStatus\":\"draft\",\"status\":\"active\"}',1)",
                [],
            )
            .unwrap();
        drop(connection);

        let connection = open(&path).unwrap();
        assert_eq!(
            connection
                .pragma_query_value::<i64, _>(None, "user_version", |r| r.get(0))
                .unwrap(),
            41
        );
        let (name, home_address, mrn): (String, Option<String>, Option<String>) = connection
            .query_row(
                "SELECT full_name, home_address, medical_record_number FROM patient_profile_view WHERE patient_id='p1'",
                [],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .unwrap();
        assert_eq!(name, "Paciente previo");
        assert!(home_address.is_none());
        assert!(mrn.is_none());
        assert_eq!(
            connection
                .query_row(
                    "SELECT count(*) FROM patient_local WHERE operation_id='op1'",
                    [],
                    |r| r.get::<_, i64>(0)
                )
                .unwrap(),
            1
        );
        // Existing identifier preserved and new VE document types accepted.
        assert_eq!(
            connection
                .query_row(
                    "SELECT document_number FROM patient_identifier_view WHERE identifier_id='i1'",
                    [],
                    |r| r.get::<_, String>(0)
                )
                .unwrap(),
            "V-001"
        );
        connection
            .execute(
                "INSERT INTO patient_identifier_view (account_id,user_id,device_id,identifier_id,patient_id,issuing_country,document_type,document_number,verification_status,created_at,updated_at,version)
                 VALUES ('a','u','d','i2','p1','VE','school_id','11800123456','declared',NULL,NULL,1)",
                [],
            )
            .unwrap();
        connection
            .execute(
                "INSERT INTO patient_identifier_view (account_id,user_id,device_id,identifier_id,patient_id,issuing_country,document_type,document_number,verification_status,created_at,updated_at,version)
                 VALUES ('a','u','d','i3','p1','VE','birth_certificate','EV-25-0001','declared',NULL,NULL,1)",
                [],
            )
            .unwrap();
        assert!(
            connection
                .execute(
                    "INSERT INTO patient_identifier_view (account_id,user_id,device_id,identifier_id,patient_id,issuing_country,document_type,document_number,verification_status,created_at,updated_at,version)
                     VALUES ('a','u','d','i4','p1','VE','unknown_doc','X-1','declared',NULL,NULL,1)",
                    [],
                )
                .is_err()
        );
        // home_address and medical_record_number constraints.
        connection
            .execute(
                "UPDATE patient_profile_view SET home_address='Av. Francisco de Miranda, Caracas', medical_record_number='HC-000001' WHERE patient_id='p1'",
                [],
            )
            .unwrap();
        assert!(
            connection
                .execute(
                    "UPDATE patient_profile_view SET home_address='   ' WHERE patient_id='p1'",
                    [],
                )
                .is_err()
        );
        let too_long = "x".repeat(501);
        assert!(
            connection
                .execute(
                    "UPDATE patient_profile_view SET home_address=?1 WHERE patient_id='p1'",
                    [too_long],
                )
                .is_err()
        );
        assert!(
            connection
                .execute(
                    "UPDATE patient_profile_view SET medical_record_number='  ' WHERE patient_id='p1'",
                    [],
                )
                .is_err()
        );
        assert_eq!(
            connection
                .query_row("PRAGMA integrity_check", [], |r| r.get::<_, String>(0))
                .unwrap(),
            "ok"
        );
    }

    #[test]
    fn pediatrics_ve_clinical_migration_upgrades_from_33_preserving_rows() {
        let fixture = Fixture::new();
        let path = fixture.database();
        let mut connection = Connection::open(&path).unwrap();
        migrate(&mut connection, &MIGRATIONS[..33]).unwrap();
        connection
            .execute(
                "INSERT INTO clinical_document_accepted (account_id,user_id,device_id,document_id,patient_id,appointment_id,document_type,status,state,version)
                 VALUES ('a','u','d','doc1','p1',NULL,'prescription','draft','{\"id\":\"doc1\"}',1)",
                [],
            )
            .unwrap();
        connection
            .execute(
                "INSERT INTO clinical_document_local (account_id,user_id,device_id,operation_id,document_id,patient_id,appointment_id,document_type,action,expected_version,payload,draft_state,created_at)
                 VALUES ('a','u','d','op-doc1','doc1','p1',NULL,'prescription','CreatePrescriptionDraft',0,'{}','{\"id\":\"doc1\"}',1)",
                [],
            )
            .unwrap();
        connection
            .execute(
                "INSERT INTO clinical_pediatric_development_view (account_id,user_id,device_id,entity_id,patient_id,state,version)
                 VALUES ('a','u','d','dev1','p1','{\"assessmentId\":\"dev1\"}',1)",
                [],
            )
            .unwrap();
        drop(connection);

        let connection = open(&path).unwrap();
        assert_eq!(
            connection
                .pragma_query_value::<i64, _>(None, "user_version", |r| r.get(0))
                .unwrap(),
            41
        );
        for (sql, expected) in [
            (
                "SELECT count(*) FROM clinical_document_accepted WHERE document_id='doc1'",
                1,
            ),
            (
                "SELECT count(*) FROM clinical_document_local WHERE operation_id='op-doc1'",
                1,
            ),
            (
                "SELECT count(*) FROM clinical_pediatric_development_view WHERE entity_id='dev1'",
                1,
            ),
        ] {
            assert_eq!(
                connection
                    .query_row(sql, [], |r| r.get::<_, i64>(0))
                    .unwrap(),
                expected
            );
        }
        connection
            .execute(
                "INSERT INTO clinical_document_accepted (account_id,user_id,device_id,document_id,patient_id,appointment_id,document_type,status,state,version)
                 VALUES ('a','u','d','doc-vac','p1',NULL,'vaccination_certificate','draft','{\"id\":\"doc-vac\"}',1)",
                [],
            )
            .unwrap();
        connection
            .execute(
                "INSERT INTO clinical_document_local (account_id,user_id,device_id,operation_id,document_id,patient_id,appointment_id,document_type,action,expected_version,payload,draft_state,created_at)
                 VALUES ('a','u','d','op-vac','doc-vac','p1',NULL,'vaccination_certificate','CreateVaccinationCertificateDraft',0,'{}','{\"id\":\"doc-vac\"}',2)",
                [],
            )
            .unwrap();
        connection
            .execute(
                "INSERT INTO clinical_document_local (account_id,user_id,device_id,operation_id,document_id,patient_id,appointment_id,document_type,action,expected_version,payload,draft_state,created_at)
                 VALUES ('a','u','d','op-vac2','doc-vac','p1',NULL,'vaccination_certificate','UpdateVaccinationCertificateDraft',1,'{}','{\"id\":\"doc-vac\"}',3)",
                [],
            )
            .unwrap();
        connection
            .execute(
                "INSERT INTO clinical_pediatric_physical_exam_view (account_id,user_id,device_id,entity_id,patient_id,state,version)
                 VALUES ('a','u','d','ex1','p1','{\"examId\":\"ex1\"}',1)",
                [],
            )
            .unwrap();
        connection
            .execute(
                "INSERT INTO clinical_pediatric_adolescent_view (account_id,user_id,device_id,entity_id,patient_id,state,version)
                 VALUES ('a','u','d','ad1','p1','{\"assessmentId\":\"ad1\"}',1)",
                [],
            )
            .unwrap();
        assert_eq!(
            connection
                .query_row("PRAGMA integrity_check", [], |r| r.get::<_, String>(0))
                .unwrap(),
            "ok"
        );
    }

    #[test]
    fn billing_migrations_upgrade_from_34_preserving_rows_and_null_perms() {
        let fixture = Fixture::new();
        let path = fixture.database();
        let mut connection = Connection::open(&path).unwrap();
        migrate(&mut connection, &MIGRATIONS[..34]).unwrap();
        connection
            .execute(
                "INSERT INTO identity_account_access
                    (account_id,user_id,device_id,role,status,permission_epoch,allowed_actions,checked_at)
                 VALUES ('a','u','d','assistant','active',1,'[]',1)",
                [],
            )
            .unwrap();
        drop(connection);

        let connection = open(&path).unwrap();
        assert_eq!(
            connection
                .pragma_query_value::<i64, _>(None, "user_version", |r| r.get(0))
                .unwrap(),
            41
        );
        let perms: Option<String> = connection
            .query_row(
                "SELECT billing_permissions FROM identity_account_access WHERE account_id='a' AND user_id='u'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert!(perms.is_none());
        for table in [
            "service_offer_price_view",
            "service_offer_price_local",
            "billing_charges_view",
            "billing_payments_view",
            "billing_charges_local",
            "clinical_encounter_diagnosis_view",
            "clinical_general_physical_exam_view",
        ] {
            let count: i64 = connection
                .query_row(&format!("SELECT count(*) FROM {table}"), [], |r| r.get(0))
                .unwrap();
            assert_eq!(count, 0);
        }
    }

    #[test]
    fn general_medicine_migration_upgrades_from_37_preserving_rows() {
        let fixture = Fixture::new();
        let path = fixture.database();
        let mut connection = Connection::open(&path).unwrap();
        migrate(&mut connection, &MIGRATIONS[..37]).unwrap();
        connection
            .execute(
                "INSERT INTO professional_view
                    (account_id,user_id,device_id,professional_id,professional_user_id,public_name,status,version)
                 VALUES ('a','u','d','p1','u','Dr. Demo','active',1)",
                [],
            )
            .unwrap();
        connection
            .execute(
                "INSERT INTO clinical_document_accepted
                    (account_id,user_id,device_id,document_id,patient_id,document_type,status,state,version)
                 VALUES ('a','u','d','doc1','pat1','prescription','draft','{}',1)",
                [],
            )
            .unwrap();
        drop(connection);

        let connection = open(&path).unwrap();
        assert_eq!(
            connection
                .pragma_query_value::<i64, _>(None, "user_version", |r| r.get(0))
                .unwrap(),
            41
        );
        let (public_name, mpps): (String, Option<String>) = connection
            .query_row(
                "SELECT public_name, license_mpps FROM professional_view WHERE professional_id='p1'",
                [],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap();
        assert_eq!(public_name, "Dr. Demo");
        assert!(mpps.is_none());
        let doc_count: i64 = connection
            .query_row(
                "SELECT count(*) FROM clinical_document_accepted WHERE document_id='doc1'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(doc_count, 1);
        connection
            .execute(
                "INSERT INTO clinical_document_accepted
                    (account_id,user_id,device_id,document_id,patient_id,document_type,status,state,version)
                 VALUES ('a','u','d','doc2','pat1','medical_leave','draft','{}',1)",
                [],
            )
            .unwrap();
        connection
            .execute(
                "INSERT INTO clinical_document_local
                    (account_id,user_id,device_id,operation_id,document_id,patient_id,document_type,action,expected_version,payload,draft_state,created_at)
                 VALUES ('a','u','d','op1','doc2','pat1','medical_leave','CreateMedicalLeaveDraft',0,'{}','{}',1)",
                [],
            )
            .unwrap();
        assert_eq!(
            connection
                .query_row("PRAGMA integrity_check", [], |r| r.get::<_, String>(0))
                .unwrap(),
            "ok"
        );
    }

    #[test]
    fn encounter_closure_addenda_migration_upgrades_from_39_and_rolls_back() {
        let fixture = Fixture::new();
        let path = fixture.database();
        let mut connection = Connection::open(&path).unwrap();
        migrate(&mut connection, &MIGRATIONS[..39]).unwrap();
        connection
            .execute(
                "INSERT INTO clinical_encounter_view
                    (account_id,user_id,device_id,entity_id,patient_id,section,state,version)
                 VALUES ('a','u','d','enc1','pat1',NULL,'{\"encounterId\":\"enc1\"}',1)",
                [],
            )
            .unwrap();
        let broken_sql = format!("{}\nINVALID SQL;", MIGRATIONS[39].sql);
        let mut broken = MIGRATIONS.to_vec();
        broken[39].sql = &broken_sql;
        assert!(migrate(&mut connection, &broken).is_err());
        assert_eq!(
            connection
                .pragma_query_value::<i64, _>(None, "user_version", |r| r.get(0))
                .unwrap(),
            39
        );
        assert!(
            !connection
                .table_exists(None, "clinical_encounter_addendum_view")
                .unwrap()
        );
        drop(connection);

        let connection = open(&path).unwrap();
        assert_eq!(
            connection
                .pragma_query_value::<i64, _>(None, "user_version", |r| r.get(0))
                .unwrap(),
            41
        );
        assert!(
            connection
                .table_exists(None, "clinical_encounter_addendum_view")
                .unwrap()
        );
        assert!(
            connection
                .table_exists(None, "pending_blob_uploads")
                .unwrap()
        );
        let enc_count: i64 = connection
            .query_row(
                "SELECT count(*) FROM clinical_encounter_view WHERE entity_id='enc1'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(enc_count, 1);
        connection
            .execute(
                "INSERT INTO clinical_encounter_addendum_view
                    (account_id,user_id,device_id,entity_id,patient_id,encounter_id,state,version)
                 VALUES ('a','u','d','add1','pat1','enc1','{\"addendumId\":\"add1\"}',1)",
                [],
            )
            .unwrap();
        assert_eq!(
            connection
                .query_row("PRAGMA integrity_check", [], |r| r.get::<_, String>(0))
                .unwrap(),
            "ok"
        );
    }
}
