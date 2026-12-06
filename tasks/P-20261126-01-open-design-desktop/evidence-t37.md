# Evidence T37 · Cuenta y preferencias del dispositivo (`hourFormat`)

## Cambios realizados

- `src-tauri/src/components/account/domain.rs`, `adapters/inbound.rs` y `adapters/outbound.rs`: preferencia local `hourFormat` (`"24"` | `"12"`, por defecto `"24"`) almacenada en `account_preferences` de SQLite sin modificar el esquema ni el outbox.
- `src/shared/api/account.ts`, `src/app/AppLayout.tsx`, `src/features/appointments/presentation.ts` y `src/features/settings/AccountSettingsPage.tsx`: selector `"Formato de hora en este dispositivo"` (`24 horas` / `12 horas`) sincronizado al iniciar la aplicación y aplicado a `formatTime` / `formatTimeEnd`.

## Verificación

- `cargo test --manifest-path src-tauri/Cargo.toml --workspace --locked`: 500/500 lib + 5/5 `core_persistence` pasaron (incluye pruebas de dominio e IPC de `account`).
- `node --test tests/ui/*.test.mjs`: 151/151 pasaron (incluye `tests/ui/settings-preferences.test.mjs`).
- `pnpm build`: compilación exitosa (0 errores).
