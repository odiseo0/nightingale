# Evidencia T40 · Comunicaciones compartidas y vista previa administrativa

## Alcance implementado
- **Nightingale API (`nightingale-api`)**:
  - Migración Alembic `migrations/versions/20261206_02_account_communications_policy.py`: añade `reminders_enabled` (`boolean NOT NULL DEFAULT true`) y `reminder_include_appointment_link` (`boolean NOT NULL DEFAULT true`) con `CHECK (reminders_enabled OR NOT reminder_include_appointment_link)` en `nightingale.accounts`.
  - Documentación en `docs/database-schema.md`, modelo ORM `Account` (`src/api/accounts/repository/models.py`), `AccountResponse` y `AccountPolicyPayload` (`src/api/accounts/domain/accounts.py`) y validación de estado combinado en `apply_management_operation` (`src/api/accounts/application/management_cases.py`).
  - Exportación oficial verificada con `scripts/export_contracts.py` y `--check`.
- **Nightingale Desktop (`nightingale`)**:
  - Migración SQLite `src-tauri/migrations/0015_account_communications_policy.sql` (y actualización de `account_preferences` para `hourFormat`), `AccountResponse` en `src-tauri/src/components/sync/adapters/remote_models.rs`, `AccountPolicy`/`AccountPolicyPatch` en `domain.rs`, proyector en `outbound.rs` y `account_update_policy` en `inbound.rs`.
  - Vista `src/features/settings/CommunicationsSettingsPage.tsx` conectada a `updateAccountPolicy` (solo propietario y con conexión), desactivación automática de enlace cuando los recordatorios están apagados, comprobación de recibo (`checkAccountOperationResult`) ante errores con `operationId`, y vista previa administrativa sin envío ni contenido clínico.

## Comprobaciones
- `nightingale-api`:
  - `unittest` (`test_account_changes`, `AccountsStructureTests`, `AccountSchemaTests`): 14/14 OK.
  - `scripts.export_contracts --check`: OK (157 rutas, 296 esquemas HTTP, 112 acciones batch).
  - **PostgreSQL 18 real (`127.0.0.1:55433`, clúster aislado Test)**:
    - `test-support/persistence/check.py`: OK (upgrade/downgrade/reapply hasta `20261206_02 (head)`, rollback de revisión fallida, permisos runtime, dos escritores concurrentes).
    - Comprobación directa de `20261206_02`: `alembic upgrade head` -> `20261206_02 (head)`, `alembic downgrade 20261206_01` elimina ambas columnas, reaplicación restaura defaults `true`, y `UPDATE` con `(reminders_enabled=false, reminder_include_appointment_link=true)` falla con `CheckViolationError` (`ck_accounts_reminder_link_requires_reminders`).
  - **PostgreSQL 18 Development (`127.0.0.1:55432`)**: `nightingale_local` actualizado con `alembic upgrade head` a `20261206_02 (head)`.
- `nightingale`: `cargo test --workspace --locked`, `cargo clippy -- -D warnings`, `node --test tests/ui/*.test.mjs` (154/154), `pnpm build`.
