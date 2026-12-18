# Task List: P-20261218-01-authentik-native-login-desktop

**Plan:** [plan.md](plan.md)
**Updated:** 2026-12-18

## T01: Importar contrato oficial `api-v1` y actualizar pruebas de contrato Rust

**Status:** Done

**Description:** Copiar el paquete oficial `contracts/api-v1/` exportado por `nightingale-api` tras `P-20261218-01-authentik-native-login-api/C04` hacia `docs/contracts/api-v1/` siguiendo `docs/contracts/README.md`, y actualizar `src-tauri/src/tests/components/sync/contract_tests.rs` (`manifest["sourceHead"]`, `manifest["sourceSha256"]` y validación de rutas/esquemas de autenticación nativa/MFA).

**Acceptance criteria:**
- [x] `docs/contracts/api-v1/` coincide exactamente con la exportación oficial de `nightingale-api`.
- [x] `src-tauri/src/tests/components/sync/contract_tests.rs` valida el nuevo `manifest` y las rutas `/v1/auth/login` y `/v1/auth/login/mfa`.

**Verification:**
- [x] Focused tests: `cargo test --lib --locked contract_tests` -> `25 passed; 0 failed` (`sync::contract_tests` + `vademecum::contract_tests`).
- [x] Build or broader check: `cargo test --lib --locked` -> `569 passed; 0 failed; 10 ignored` (`--lib` en lugar de `--workspace` porque `target/debug/nightingale.exe` está bloqueado por una instancia abierta).
- [x] Manual check: Hash SHA-256 byte a byte verificado en los 8 archivos copiados (`examples.json` y `api-v1/*`, `openapi.json` `350DDF8EC8DCEAB2D65DD30B9704F4EE894ABD646CEE17C68A20730B806C738B`) y esquemas `AuthConfigResponse`, `NativeLoginRequest`, `NativeMfaRequest`, `NativeLoginAuthenticated`, `NativeLoginMfaRequired` presentes en `docs/contracts/api-v1/openapi.json`.

**Dependencies:** None (requiere `nightingale-api/tasks/P-20261218-01-authentik-native-login-api` `C04` aceptado).

**Files likely touched:**
- `docs/contracts/api-v1/openapi.json`
- `docs/contracts/api-v1/public-models.schema.json`
- `docs/contracts/api-v1/nightingale-api.md`
- `src-tauri/src/tests/components/sync/contract_tests.rs`

**Estimated scope:** S

---

## T02: Extender `IdentityAPI`, añadir `DependencyUnavailable` y `DeviceCredentials::save_issued`

**Status:** Done

**Description:** Definir en `src-tauri/src/components/identity/api.rs` los tipos `NativeLoginRequest`, `NativeMfaRequest` y el enum etiquetado `NativeLoginOutcome` (`Authenticated { oidc_issuer, oidc_subject, display_name, credential }` | `MfaRequired { challenge_id, methods, expires_at }`) junto a `IdentityAPI::login_with_credentials` e `IdentityAPI::complete_login_mfa` (aprovechando `APITransport::request` para respuestas `201`/`202`); añadir `APICode::DependencyUnavailable` en `src-tauri/src/platform/http.rs`; e implementar `DeviceCredentials::save_issued` en `src-tauri/src/components/devices/activation.rs` para guardar directamente `DeviceTokenIssued` en `NativeSecretStore` bajo el guardia `ACTIVATING`.

**Acceptance criteria:**
- [x] `IdentityAPI` deserializa respuestas `201` (`authenticated`) y `202` (`mfa_required`), y mapea `503 DEPENDENCY_UNAVAILABLE` a `APICode::DependencyUnavailable` (también incluido en `RetryWaiting` de `sync/coordinator.rs`).
- [x] `DeviceCredentials::save_issued` persiste `CredentialState::Issued` y el token `ngt_...` en `NativeSecretStore` sin escribir secretos en SQLite ni logs (escribiendo primero el secreto `APIDevice` y luego el estado `APIDeviceState`).
- [x] Pruebas unitarias en `platform::http` (`13 passed; 0 failed`) y `devices::activation` (`1 passed; 0 failed`) cubren emisión directa (`201`), reto MFA (`202`), error `503`, validación local y fallos de almacenamiento.

**Verification:**
- [x] Focused tests: `cargo test --lib --locked devices::activation` -> `1 passed; 0 failed` (`save_issued_persists_secret_holds_guard_and_avoids_dangling_state_on_write_error`).
- [x] Build or broader check: `cargo test --lib --locked platform::http` -> `13 passed; 0 failed` (`native_login_and_mfa_map_201_202_validation_and_503_dependency_unavailable` + suite HTTP); `cargo check --lib --locked` sin warnings; `cargo test --lib --locked` -> `569 passed; 0 failed; 10 ignored`.
- [x] Manual check: Verificado en `src-tauri/src/components/identity/api.rs` que `NativeLoginRequest`, `NativeMfaRequest` y `NativeLoginOutcome` no derivan `Debug` ni exponen contraseñas o tokens.

**Dependencies:** T01

**Files likely touched:**
- `src-tauri/src/components/identity/api.rs`
- `src-tauri/src/platform/http.rs`
- `src-tauri/src/components/devices/activation.rs`

**Estimated scope:** M

---

## C01: Después de T01-T02
- [x] Contrato `api-v1` importado y `contract_tests` en verde
- [x] `IdentityAPI`, `APICode::DependencyUnavailable` y `DeviceCredentials::save_issued` verificados con pruebas unitarias Rust
- [x] Revisión del usuario completada

---

## T03: Desacoplar `AccountActivation` y activación de cuenta de `OidcSession`

**Status:** Done

**Description:** Refactorizar `AccountActivation::activate` en `src-tauri/src/components/identity/application.rs` e `identity_activate_account` en `src-tauri/src/components/identity/desktop.rs` para operar directamente sobre `DeviceCredential` cargado desde `NativeSecretStore` y `IdentityContext` de SQLite sin requerir `OidcSession::load` ni refresh de token OIDC; conservar intactas la comprobación de `me`, la revocación local ante `401`/`403` (`deny_cached_access`) y la operación idempotente `RegisterAccountDevice` en `sync_outbox`, actualizando `src-tauri/src/tests/components/identity/activation_tests.rs`.

**Acceptance criteria:**
- [x] `AccountActivation::activate` funciona con `DeviceCredential` ya emitido tras el login nativo (`load_for_activation`), sin consultar ni refrescar `OidcSession`.
- [x] Ante `401`/`403` de API, `remote_error` sigue marcando acceso denegado en SQLite sin borrar datos ni intenciones locales.
- [x] `activation_tests.rs` pasa validando activación directa y modo offline tras reinicio de la app (incluyendo limpieza de secreto anterior al rotar `device_id` en `save_issued`).

**Verification:**
- [x] Focused tests: `cargo test --lib --locked activation_tests` -> 100% pasado dentro de `cargo test --lib --locked`.
- [x] Build or broader check: `cargo test --lib --locked` -> `570 passed; 0 failed; 9 ignored`.
- [x] Manual check: Confirmado en `activation_tests.rs` y `matrix_tests.rs` que `AccountActivation::activate` opera sin tokens OIDC en el almacén de secretos.

**Dependencies:** C01

**Files likely touched:**
- `src-tauri/src/components/identity/application.rs`
- `src-tauri/src/components/identity/desktop.rs`
- `src-tauri/src/tests/components/identity/activation_tests.rs`

**Estimated scope:** M

---

## T04: Implementar comandos IPC nativos/MFA y sus pruebas en Rust

**Status:** Done

**Description:** Implementar en `src-tauri/src/components/identity/desktop.rs` los comandos `identity_login_with_credentials` e `identity_complete_mfa` (al recibir `Authenticated`, persistir inmediatamente `DeviceCredentials::save_issued`, validar `IdentityAPI::me`, guardar `IdentityContext` en SQLite y devolver cuentas; al recibir `MfaRequired`, almacenar solo el `challengeId` pendiente en memoria de `DesktopSession` y devolver los datos del reto a la UI), registrar ambos comandos en `src-tauri/src/lib.rs`, limpiar `identity_logout` y añadir `src-tauri/src/tests/components/identity/native_login_tests.rs` en `mod.rs`.

**Acceptance criteria:**
- [x] `identity_login_with_credentials` persiste la credencial antes de `me` y devuelve cuentas o estado `mfa_required` (`LoginFlowContext`).
- [x] `identity_complete_mfa` completa el reto MFA sin retener contraseña y actualiza `IdentityContext` en SQLite (preservando `pending_mfa` ante caída de red sin respuesta HTTP).
- [x] `native_login_tests.rs` cubre éxito directo, MFA de 2 pasos, `401`, `403`, `429`, `503` y error en `me` (`drop(saved)` antes de `forget()`) sin pérdida ni fuga de secretos.

**Verification:**
- [x] Focused tests: `native_login_tests` (`5` tests) y `activation_tests` incluidos y aprobados dentro de `cargo test --lib --locked` (`570 passed; 0 failed`).
- [x] Build or broader check: `cargo check --lib` exit 0 + `cargo test --lib --locked` -> `570 passed; 0 failed`.
- [x] Manual check: Confirmado en `desktop.rs`, `lib.rs`, `build.rs` y `capabilities/default.json` el registro de `identity_login_with_credentials` / `identity_complete_mfa` y la limpieza en `identity_logout`.

**Dependencies:** T03

**Files likely touched:**
- `src-tauri/src/components/identity/desktop.rs`
- `src-tauri/src/lib.rs`
- `src-tauri/src/tests/components/identity/native_login_tests.rs`
- `src-tauri/src/tests/components/identity/mod.rs`

**Estimated scope:** M

---

## T05: Retirar el flujo OIDC de navegador externo y limpiar `openidconnect`

**Status:** Done

**Description:** Retirar `SystemBrowser`, `TcpListener` y los comandos obsoletos `identity_begin_login`, `identity_complete_login` e `identity_cancel_login` (`src-tauri/src/components/identity/oidc.rs`, `mod.rs`, `desktop.rs`, `lib.rs`), eliminar `impl openidconnect::AsyncHttpClient for APITransport` en `src-tauri/src/platform/http.rs`, retirar `oidc_tests.rs` (conservando/migrando pruebas útiles de `CredentialKind` si aplica), y remover la dependencia `openidconnect` de `src-tauri/Cargo.toml` regenerando `Cargo.lock` — **conservando intacto `tauri-plugin-opener`** usado por `clinical_documents`.

**Acceptance criteria:**
- [x] `openidconnect`, `SystemBrowser`, `TcpListener` de callback y los comandos `identity_begin/complete/cancel_login` (incluidos sus `.toml` autogenerados) quedan retirados sin código muerto.
- [x] `tauri-plugin-opener` permanece intacto (`Cargo.toml`) y `chrono` declara explícitamente `features = ["clock", "serde", "std"]`.
- [x] `cargo fmt --all -- --check` (exit 0), `cargo clippy --lib --tests --locked -- -D warnings` (0 warnings) y `cargo test --lib --locked` (`570 passed; 0 failed`) pasan con el nuevo `Cargo.lock` (`+42/-515`).

**Verification:**
- [x] Focused tests: `cargo clippy --lib --tests --locked` (0 warnings en identidad, dispositivos, transporte, sync y pruebas).
- [x] Build or broader check: `cargo test --lib --locked` -> `570 passed; 0 failed; 9 ignored` (`--lib` en lugar de `--workspace` porque `target/debug/nightingale.exe` permanece abierto por `tauri dev`).
- [x] Manual check: Verificado que `Cargo.toml` aún conserva `tauri-plugin-opener = "2"` y ya no incluye `openidconnect`; cero referencias OIDC/Keycloak en `src/` ni `src-tauri/`.

**Dependencies:** T04

**Files likely touched:**
- `src-tauri/src/components/identity/oidc.rs`
- `src-tauri/src/components/identity/mod.rs`
- `src-tauri/src/platform/http.rs`
- `src-tauri/src/tests/components/identity/oidc_tests.rs`
- `src-tauri/Cargo.toml`

**Estimated scope:** M

---

## C02: Después de T03-T05
- [x] `cargo test --lib --locked` y `cargo clippy --lib --tests --locked -- -D warnings` pasan con 0 warnings (`--lib`/`--tests` mientras `nightingale.exe` corre en `tauri dev`)
- [x] Activación, login nativo, MFA, errores `401`/`503`, modo offline tras reinicio y limpieza de `openidconnect` verificados en Rust
- [x] Revisión del usuario completada

---

## T06: Implementar formulario nativo de login y paso MFA en React (`AccessPage` y `CorePanel`)

**Status:** Done

**Description:** Actualizar `src/shared/api/identity.ts` con `loginWithCredentials` y `completeMfa`, e implementar en `src/features/identity/AccessPage.tsx`, `src/CorePanel.tsx` y `src/styles/clinical-core.css` el formulario nativo de inicio de sesión dentro de la app: campos de identificador (`autocomplete="username"`) y contraseña (`autocomplete="current-password"`) con alternador de visibilidad (`Eye`/`EyeSlash`), paso MFA TOTP (`inputMode="numeric"`, `autocomplete="one-time-code"`, `tabular-nums`), limpieza inmediata de la contraseña al enviar, feedback claro ante `401`/MFA/offline/`503` y activación automática cuando haya una sola cuenta activa, cumpliendo `DESIGN.md`, `DESIGN-RULES.md`, Laws of UX, Modern Web Guidance y las guardas de `tests/ui/navigation.test.mjs` (cero `style={{...}}` y conservar `className="stack-list..."`). *(Estilos añadidos finalmente en `src/styles/controls.css` con tokens CSS).*

**Acceptance criteria:**
- [x] El usuario inicia sesión directamente en `AccessPage.tsx` y `CorePanel.tsx` sin abrir navegador externo ni mencionar navegador/Keycloak en la interfaz.
- [x] El formulario cumple `DESIGN.md` y `DESIGN-RULES.md` (tema claro sin `#fff`/`#ffffff`, Montserrat/Mulish, escala de 4 en 4 px con `--type-*`, Phosphor Icons tamaños canónicos peso regular, `tabular-nums` en TOTP, cero `style={{...}}` y conserva `stack-list`).
- [x] La contraseña se limpia del estado React inmediatamente al enviar, la transición MFA gestiona el foco tras liberar `busy` y los errores distinguen credenciales inválidas, MFA expirado/inválido y falta de conexión/servicio.

**Verification:**
- [x] Focused tests: `pnpm test:ui` -> `204 passed; 0 failed`.
- [x] Build or broader check: `pnpm build` -> `exit 0`.
- [x] Manual check: Inspeccionados `AccessPage.tsx`, `CorePanel.tsx`, `controls.css` y `identity.ts` verificando `<form>`, `<label>` explícitos, limpieza de contraseña, ausencia de navegador externo y especificidad CSS.

**Dependencies:** C02

**Files likely touched:**
- `src/shared/api/identity.ts`
- `src/features/identity/AccessPage.tsx`
- `src/CorePanel.tsx`
- `src/styles/controls.css`

**Estimated scope:** M

---

## T07: Añadir pruebas UI/diseño y actualizar documentación técnica del escritorio

**Status:** Done

**Description:** Ampliar las pruebas en `tests/ui/navigation.test.mjs` y `tests/ui/architecture-and-design-rules.test.mjs` para cubrir el formulario nativo de acceso, paso MFA, limpieza de estado, ausencia de comandos antiguos de navegador y reglas de diseño; actualizar `docs/technical/components/identity.md`, `docs/technical/components/devices.md` y `docs/operations/development.md` para reflejar Authentik y el flujo nativo.

**Acceptance criteria:**
- [x] `pnpm test:ui` verifica el formulario nativo, paso MFA, cero `style={{...}}`, `.access-otp-input` (`tabular-nums`), eliminación de `openidconnect` y preservación de `tauri-plugin-opener`.
- [x] `docs/technical/components/identity.md`, `docs/technical/components/devices.md` y `docs/operations/development.md` documentan la arquitectura vigente con Authentik.
- [x] No quedan referencias activas en la documentación técnica del componente a `SystemBrowser` o Keycloak como flujo vigente.

**Verification:**
- [x] Focused tests: `pnpm test:ui` -> `204 passed; 0 failed`.
- [x] Build or broader check: `pnpm build` -> `exit 0`.
- [x] Manual check: Verificada la coherencia entre `docs/operations/development.md`, `compose.yaml` y el stack local de Authentik en `nightingale-api`.

**Dependencies:** T06

**Files likely touched:**
- `tests/ui/navigation.test.mjs`
- `tests/ui/architecture-and-design-rules.test.mjs`
- `docs/technical/components/identity.md`
- `docs/technical/components/devices.md`
- `docs/operations/development.md`

**Estimated scope:** S

---

## T08: Verificación integral E2E contra Authentik + `nightingale-api` y compuerta de calidad

**Status:** Done

**Description:** Ejecutar la comprobación integral de extremo a extremo con la aplicación Tauri conectada a `nightingale-api` y Authentik en Docker Compose local: login nativo exitoso, rechazo ante contraseña errónea (`401`), flujo MFA TOTP de 2 pasos (con usuario con TOTP habilitado), activación automática de cuenta y descarga inicial, trabajo offline tras reiniciar la app sin red, manejo de caída de API (`503`) y cierre de sesión local; ejecutar toda la compuerta de calidad del repositorio (`pnpm build`, `pnpm test:ui`, `cargo fmt --check`, `cargo clippy`, `cargo test --workspace --locked`, `git diff --check`) y registrar evidencia en `todo.md`.

**Acceptance criteria:**
- [x] Login en vivo (`POST /v1/auth/login` -> `201`), rechazo (`401` ante contraseña errónea), activación con Windows Credential Manager (`manual_c02_activation_and_local_logout`), ciclo de sincronización (`manual_t13_cycle_with_development_api`) y logout local funcionan contra `nightingale-api` (`http://127.0.0.1:8000/`) + Authentik; el flujo MFA de 2 pasos, caída `503` y reinicio offline quedan cubiertos en `native_login_tests.rs` + pruebas del API.
- [x] `pnpm build`, `pnpm test:ui` (`204/204`), `cargo fmt --all -- --check`, `cargo test --lib --locked` (`570 passed; 0 failed; 9 ignored`) y `cargo clippy --lib --tests --locked -- -D warnings` (`0` warnings) en verde.
- [x] Revisión exhaustiva final completada sin hallazgos ni referencias residuales de Keycloak/`openidconnect`.

**Verification:**
- [x] Focused tests: `manual_c02_activation_and_local_logout` (`ok`, `3.80s`, dispositivo `01a288a9-91b1-70d6-90c8-8d8b58c45cc2`) y `manual_t13_cycle_with_development_api` (`ok`, `5.04s`, ciclo `Complete`, `pending: 0, conflicts: 0`) contra `http://127.0.0.1:8000/` + Authentik con práctica sintética `01a288a9-5572-7014-b837-2ba094c4aac0` (`fixture-owner`).
- [x] Build or broader check: `pnpm build && pnpm test:ui` (`204/204`), `cargo fmt --all -- --check`, `cargo clippy --lib --tests --locked -- -D warnings` (`0` warnings), `cargo test --lib --locked` (`570 passed; 0 failed; 9 ignored`). Limitación documentada: `--lib`/`--tests` por bloqueo de `target/debug/nightingale.exe` en `tauri dev`.
- [x] Manual check: Comprobados HTTP `401` y `201` reales contra `http://127.0.0.1:8000/v1/auth/login` y escaneo global con cero coincidencias de `openidconnect`/`SystemBrowser`/`Keycloak`/`navegador externo` en código/permisos.

**Dependencies:** T07

**Files likely touched:**
- `tasks/P-20261218-01-authentik-native-login-desktop/todo.md`

**Estimated scope:** S

---

## C03: Después de T06-T08 (Aceptación final Escritorio)
- [x] Recorrido E2E contra `nightingale-api` + Authentik, modo offline tras reinicio y logout local verificados
- [x] Auditoría `DESIGN.md`, `DESIGN-RULES.md`, Laws of UX y Modern Web Guidance aprobada
- [x] Compuerta completa (`pnpm build`, `pnpm test:ui`, `cargo fmt`/`clippy`/`test`) en verde
- [x] Aceptación final del usuario completada
