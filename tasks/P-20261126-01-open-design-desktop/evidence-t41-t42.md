# Evidencia T41 y T42 · Equipo, invitaciones y dispositivos de cuenta

## Alcance implementado
- **Comandos Rust e IPC en `src-tauri/src/components/account/`**:
  - Lecturas online exclusivas de propietario: `account_list_members`, `account_get_member_clinical_permissions`, `account_list_invitations`, `account_list_devices` (incluye `currentDeviceId`), y `account_check_operation_result` (`GET /v1/accounts/{account_id}/sync/operations/{operation_id}`).
  - Mutaciones online-only exclusivas de propietario: `account_create_invitation` (`expectedVersion = 0`), `account_revoke_invitation`, `account_set_membership_status`, `account_revoke_device` y `account_restore_device`.
  - Todos registrados en `src-tauri/src/lib.rs`, `src-tauri/build.rs` y `src-tauri/capabilities/default.json`.
- **T41 · Equipo y permisos (`src/features/settings/TeamClinicalSettingsPage.tsx` + `TeamInvitationsSection.tsx`)**:
  - Lista de miembros con carga real de permisos clínicos del miembro seleccionado, activación/desactivación de membresía con diálogo de confirmación, creación/revocación/re-invitación de asistentes por `inviteeUserId` (`UUIDv7`) y comprobación de operación interrumpida.
- **T42 · Dispositivos (`src/features/settings/DevicesSettingsPage.tsx`)**:
  - Lista de dispositivos de la cuenta distinguiendo el equipo actual, revocación remota con diálogo de confirmación, restauración de dispositivos revocados y botón **Comprobar resultado sin repetir** ante fallos con `operationId`.

## Comprobaciones
- Pruebas HTTP/IPC en `src-tauri/src/tests/components/account/online_tests.rs` y `inbound.rs`.
- Pruebas UI en `tests/ui/settings-admin.test.mjs` y `tests/ui/clinical-product.test.mjs`.
- `cargo fmt --check`, `cargo clippy -- -D warnings`, `cargo test --workspace --locked`, `node --test tests/ui/*.test.mjs`, `pnpm build`.
