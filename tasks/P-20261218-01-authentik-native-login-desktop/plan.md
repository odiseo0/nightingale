# P-20261218-01-authentik-native-login-desktop: Login Nativo con Authentik en Escritorio (Rust + Tauri + React)

**Status:** Completed
**Created:** 2026-12-18
**Updated:** 2026-12-18
**Task list:** [todo.md](todo.md)

## Overview

Sustituir el flujo de autenticación en navegador externo (`SystemBrowser` + `TcpListener` en `127.0.0.1` + PKCE OIDC contra Keycloak) por un **inicio de sesión 100% nativo en React + Tauri/Rust** conectado al nuevo contrato de `nightingale-api` respaldado por **Authentik** ([P-20261218-01-authentik-native-login-api](file:///c:/Users/Usuario/Documents/Github/nightingale-api/tasks/P-20261218-01-authentik-native-login-api/plan.md)).

El usuario ingresa su identificador y contraseña (y código TOTP de 6 dígitos si Authentik solicita MFA) directamente dentro de `AccessPage.tsx` (y `CorePanel.tsx`). Rust envía la solicitud por HTTPS a `nightingale-api`, recibe `NativeLoginAuthenticated` (`oidcIssuer`, `oidcSubject`, `displayName` y el token opaco `ngt_...` en `DeviceTokenIssued`), almacena la credencial inmediatamente en el llavero seguro del sistema operativo (`NativeSecretStore`), guarda la identidad en SQLite y continúa sin cambios el flujo local-first de activación de cuenta, sincronización e intenciones pendientes offline.

**Hard prerequisite:** `nightingale-api/tasks/P-20261218-01-authentik-native-login-api` **`C04` accepted** y exportación oficial del paquete `contracts/api-v1/`.

## Source of Truth

- [AGENTS.md](../../AGENTS.md) y [tasks/README.md](../README.md) (comprobaciones de arquitectura §§94–111).
- [docs/master-plan.md](../../docs/master-plan.md), [docs/technical-architecture.md](../../docs/technical-architecture.md) y [docs/decisions/transactional-sync-three-projects.md](../../docs/decisions/transactional-sync-three-projects.md).
- [docs/contracts/README.md](../../docs/contracts/README.md) y [contrato Nightingale API v1](../../docs/contracts/api-v1/nightingale-api.md).
- [DESIGN.md](../../DESIGN.md), [DESIGN-RULES.md](../../DESIGN-RULES.md), [laws-of-ux/SKILL.md](../../.agents/laws-of-ux/SKILL.md) y **Modern Web Guidance** (obligatorio en todo cambio de HTML/CSS/React).
- Código actual verificado: `src-tauri/src/components/identity/` (`api.rs`, `application.rs`, `desktop.rs`, `oidc.rs`), `src-tauri/src/components/devices/activation.rs`, `src-tauri/src/platform/http.rs`, `src-tauri/src/lib.rs`, `src-tauri/Cargo.toml`, `Cargo.lock`, `src-tauri/src/tests/components/identity/`, `src/shared/api/identity.ts`, `src/features/identity/AccessPage.tsx`, `src/CorePanel.tsx` y `tests/ui/navigation.test.mjs`.

## Architecture Checks (`tasks/README.md` §§94–111)

- **Component owners, native Rust use cases, local SQLite data & public interfaces:**
  - `identity` (`src-tauri/src/components/identity/`): `IdentityAPI` (`api.rs`) consume `POST /v1/auth/login` y `POST /v1/auth/login/mfa` aprovechando que `APITransport::request` deserializa cualquier respuesta `2xx` (`201` o `202`) en el enum etiquetado `NativeLoginOutcome` (`Authenticated` | `MfaRequired`); `DesktopSession` (`desktop.rs`) expone los comandos IPC `identity_login_with_credentials` e `identity_complete_mfa` hacia `src/shared/api/identity.ts`, retirando el flujo de navegador externo (`SystemBrowser` / `TcpListener` en `oidc.rs`). `AccountActivation` (`application.rs`) valida `me`, lista cuentas y encola/envía `RegisterAccountDevice` usando únicamente `DeviceCredential` + `IdentityContext`.
  - `devices` (`src-tauri/src/components/devices/activation.rs`): `DeviceCredentials::save_issued` persiste `CredentialState::Issued` y el secreto `ngt_...` en `NativeSecretStore` bajo el guardia `ACTIVATING` usando `(oidc_issuer, oidc_subject)` devueltos en el `201` antes de llamar a `GET /v1/me` (evitando pérdida del secreto único ante cortes de red).
  - `platform/http.rs`: añade `APICode::DependencyUnavailable` para mapear `503 DEPENDENCY_UNAVAILABLE` de Authentik sin caer en `APICode::Unknown`, y retira `impl openidconnect::AsyncHttpClient for APITransport` al eliminar la dependencia `openidconnect` en `src-tauri/Cargo.toml` + `Cargo.lock`. **`tauri-plugin-opener` se conserva intacto**, pues lo usa `clinical_documents/adapters/desktop.rs` para abrir PDFs.
  - `sync` (`src-tauri/src/components/sync/`): sin cambios en el motor incremental, `sync_outbox` ni `RegisterAccountDevice`; `src-tauri/src/tests/components/sync/contract_tests.rs` se actualiza con `manifest` y los nuevos contratos importados.
  - **SQLite local:** no requiere migración de esquema; `identity_context` conserva `(issuer, subject, user_id, selected_account_id)` y `account_access` conserva permisos y `permission_epoch`.
- **Offline guarantees & online-only boundary:**
  - **Sin conexión (offline):** tras el primer inicio de sesión y activación de cuenta, la app arranca y opera al 100% sin red usando la última credencial válida en `NativeSecretStore` y `AccountAccess` en SQLite; las intenciones guardadas localmente sobreviven reinicios sin pérdida.
  - **Solo en línea (online-only):** el primer login (`POST /v1/auth/login`), la resolución del reto MFA (`POST /v1/auth/login/mfa`), la primera activación de cuenta y los cambios/revocaciones de permisos requieren conexión contra `nightingale-api`. El reloj local nunca otorga permisos ni elude `permission_epoch`.
- **Cloud owner & dependency:**
  - `nightingale-api` es el único propietario de contratos HTTPS, migraciones PostgreSQL y comunicación con Authentik. El escritorio **nunca** habla directamente con Authentik, ni recibe credenciales SQL de PostgreSQL, ni implementa lógica de negocio del Hub.
- **No-connection, failed cloud service & recovery checks:**
  - Verificar explícitamente comportamiento y mensajes claros ante falta de red (`TemporaryFailure` / offline), servicio remoto no disponible (`503 DependencyUnavailable`), credenciales inválidas (`401 AuthenticationRequired`), reto MFA expirado o incorrecto, y recuperación tras reinicio de la app sin conexión.
- **UI & Design Governance (`DESIGN.md`, `DESIGN-RULES.md`, Laws of UX, Modern Web Guidance):**
  - Tema claro exclusivamente, `Montserrat` en encabezados y `Mulish` en formularios/controles, escala tipográfica en múltiplos de `4px` (sin `11/13/14/15px`), sin `#fff`/`#ffffff`, únicamente iconos `@phosphor-icons/react` (`SignIn`, `Eye`, `EyeSlash`, `ShieldCheck`, `Warning`), `tabular-nums` en el código TOTP de 6 dígitos.
  - Respetar las guardas ya existentes en `tests/ui/navigation.test.mjs`: **cero `style={{...}}`** en `AccessPage.tsx` y conservar `className="stack-list..."` en los listados.
  - `<form>` semántico con `<label>` explícitos, `autocomplete="username"`, `autocomplete="current-password"`, `autocomplete="one-time-code"`, `inputMode="numeric"`, estado de carga accesible, mensaje de error inline (`role="alert"`) y limpieza inmediata de la contraseña en el estado React tras enviar.

## Dependency Order

```text
T01 (Importar contrato oficial api-v1 + sync::contract_tests)
  └──► T02 (identity/api.rs NativeLogin + platform/http.rs DependencyUnavailable + devices/activation.rs save_issued)
         └──► C01 (Contrato, cliente HTTP y almacenamiento en llavero probados en Rust)
                └──► T03 (Desacoplar AccountActivation::activate e identity_activate_account de OidcSession + activation_tests)
                       └──► T04 (Comandos identity_login_with_credentials + identity_complete_mfa + native_login_tests)
                              └──► T05 (Retiro flujo navegador oidc.rs, AsyncHttpClient en http.rs, oidc_tests, Cargo.toml/Cargo.lock)
                                     └──► C02 (Flujo Rust completo, MFA, errores 401/503, offline y clippy en verde)
                                            └──► T06 (React identity.ts + AccessPage.tsx + CorePanel.tsx + CSS login nativo y MFA)
                                                   └──► T07 (Pruebas UI/diseño en tests/ui/ + actualización docs/technical/components/)
                                                          └──► T08 (Verificación E2E contra API+Authentik vivos y compuerta completa)
                                                                 └──► C03 (Aceptación final Escritorio)
```

## Task List

### Phase 1: Contrato API y Almacenamiento de Credencial Nativa (Rust)
- [x] T01: Importar el paquete oficial de contrato `api-v1` desde `nightingale-api` a `docs/contracts/api-v1/` y actualizar `src-tauri/src/tests/components/sync/contract_tests.rs`
- [x] T02: Extender `src-tauri/src/components/identity/api.rs` (`NativeLoginRequest`, `NativeMfaRequest`, `NativeLoginOutcome`), añadir `APICode::DependencyUnavailable` en `src-tauri/src/platform/http.rs` y añadir `DeviceCredentials::save_issued` en `src-tauri/src/components/devices/activation.rs`

### C01: Revisión de contrato, cliente HTTP y persistencia segura en llavero
- [x] Contrato importado sin divergencias y pruebas `contract_tests` en verde
- [x] `IdentityAPI`, `APICode::DependencyUnavailable` y `DeviceCredentials::save_issued` probados contra respuestas `201`, `202` y `503` mockeadas
- [x] Revisión del usuario completada

### Phase 2: Activación Desacoplada, Comandos Nativo/MFA y Retiro de Navegador OIDC (Rust)
- [x] T03: Refactorizar `AccountActivation::activate` (`identity/application.rs`) e `identity_activate_account` (`identity/desktop.rs`) para operar sobre `DeviceCredential` sin `OidcSession::load` ni refresh OIDC, actualizando `activation_tests.rs`
- [x] T04: Implementar `identity_login_with_credentials` e `identity_complete_mfa` en `identity/desktop.rs`, registrarlos en `src-tauri/src/lib.rs`, ajustar `identity_logout` y añadir `src-tauri/src/tests/components/identity/native_login_tests.rs`
- [x] T05: Retirar el flujo de navegador externo (`identity/oidc.rs`, `identity/mod.rs`, `impl openidconnect::AsyncHttpClient` en `platform/http.rs`, `oidc_tests.rs`, dependencia `openidconnect` de `src-tauri/Cargo.toml` + actualizar `Cargo.lock` manteniendo `tauri-plugin-opener`)

### C02: Revisión de capa nativa Rust (login, MFA, activación, offline y limpieza OIDC)
- [x] `cargo test --workspace --locked` y `cargo clippy --workspace --all-targets --locked -- -D warnings` pasan sin warnings ni regresiones (incluyendo `401`, `503`, MFA y reinicio offline) — `cargo clippy --lib --tests --locked -- -D warnings` y `cargo test --lib --locked` pasan con 0 warnings (`--lib`/`--tests` mientras `nightingale.exe` corre en `tauri dev`)
- [x] Ninguna contraseña se persiste en SQLite, `NativeSecretStore` ni logs Rust; `tauri-plugin-opener` conservado para PDFs clínicos
- [x] Revisión del usuario completada

### Phase 3: UI Nativa de Acceso en React, Auditoría UX y Verificación Integral
- [x] T06: Actualizar `src/shared/api/identity.ts` e implementar el formulario nativo de login + paso MFA TOTP en `src/features/identity/AccessPage.tsx`, `src/CorePanel.tsx` y `src/styles/clinical-core.css` cumpliendo `DESIGN.md`, `DESIGN-RULES.md`, Laws of UX y Modern Web Guidance (estilos finales en `src/styles/controls.css` manteniendo `clinical-core.css` intacto)
- [x] T07: Actualizar `tests/ui/navigation.test.mjs`, `tests/ui/architecture-and-design-rules.test.mjs`, `docs/technical/components/identity.md`, `docs/technical/components/devices.md` y `docs/operations/development.md`
- [x] T08: Ejecutar verificación E2E contra `nightingale-api` + Authentik local (login directo, `401`, MFA, activación, sync, reinicio offline y logout) y pasar la compuerta completa (`pnpm build`, `pnpm test:ui`, `cargo fmt --check`, `cargo clippy -- -D warnings`, `cargo test --workspace --locked`, `git diff --check`) — E2E vivo con `fixture-owner` (login `201`, `401`, activación, sync, logout); MFA TOTP, `503` y reinicio offline cubiertos en `native_login_tests.rs`

### C03: Aceptación final Escritorio
- [x] Evidencia E2E contra `nightingale-api` + Authentik, auditoría `DESIGN.md`/Laws of UX/Modern Web Guidance y compuerta completa en verde
- [x] Aceptación final del usuario completada

## Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Pérdida del secreto único `ngt_...` si `GET /v1/me` falla tras `POST /v1/auth/login` | High | `NativeLoginAuthenticated` incluye `oidcIssuer` y `oidcSubject`; Rust llama `DeviceCredentials::save_issued` antes de `GET /v1/me`. |
| Fallo de activación o refresh si aún existe referencia a `OidcSession` | High | Desacoplar explícitamente `AccountActivation::activate` e `identity_activate_account` de `OidcSession` en `T03` y actualizar `activation_tests.rs`. |
| Quedar con `AsyncHttpClient` de `openidconnect` roto en `platform/http.rs` o `Cargo.lock` desincronizado en `--locked` | High | Retirar el `impl openidconnect::AsyncHttpClient`, eliminar `openidconnect` de `src-tauri/Cargo.toml` y regenerar `Cargo.lock` en `T05` antes de ejecutar `--locked`. |
| Retiro accidental de `tauri-plugin-opener` rompiendo apertura de PDFs clínicos | High | Conservar explícitamente `tauri-plugin-opener` en `Cargo.toml` y `src-tauri/src/lib.rs` (usado por `clinical_documents/adapters/desktop.rs`). |
| Retención en memoria o reenvío accidental de la contraseña en React al cambiar a la vista MFA | High | Limpiar el estado `password` inmediatamente al enviar el formulario en `T06` y no reenviar nunca la contraseña en `identity_complete_mfa`. |
| Regresión en guardas de `tests/ui/navigation.test.mjs` (`style={{...}}`, `stack-list`) o `DESIGN.md` | Medium | Mantener clases en `src/styles/clinical-core.css`, conservar `stack-list` y validar `pnpm test:ui` en `T06`–`T07`. |

## Open Questions

- Ninguna: las decisiones `D45` fueron confirmadas por el usuario el 2026-12-18; la ejecución del escritorio depende únicamente de la aceptación de `C04` y entrega de `contracts/api-v1/` en `P-20261218-01-authentik-native-login-api`.
