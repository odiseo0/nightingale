# P-20261221-02-registration-wizard-desktop: Flujo Inmersivo de Registro Wizard (Escritorio y Móvil)

**Status:** Completed (C04 accepted by user on 2026-12-22)
**Created:** 2026-12-21
**Updated:** 2026-12-22
**Task list:** [todo.md](todo.md)
**Hard prerequisite:** [P-20261221-02-registration-api](file:///c:/Users/Usuario/Documents/Github/nightingale-api/tasks/P-20261221-02-registration-api/plan.md) **`C03` accepted** y exportación oficial de `contracts/api-v1/`
**Related plans:** [P-20261218-01-authentik-native-login-desktop](../P-20261218-01-authentik-native-login-desktop/plan.md) (Login nativo Authentik), [P-20261218-03-onboarding-wizard](../P-20261218-03-onboarding-wizard/plan.md) (Onboarding post-activación y mini-tours)

## Overview

Sustituir el setup monolítico incrustado en `/acceso` y eliminar todo rastro de la interfaz operativa o pantallas de error antes de iniciar sesión/activar una consulta, mediante un **`AuthShell` + `AuthGate` inmersivo a pantalla completa** y un **Wizard de Registro paso a paso** diseñado para **escritorio y móvil** (`<= 44rem`).

El flujo guía al usuario de principio a fin sin exponer jamás Authentik:

- **Camino Médico titular (4 pasos + resumen):**
  1. **Rol y cuenta:** elección visual (*Médico titular* / *Asistente*), datos personales y credenciales (`POST /v1/auth/register`, guarda token opaco `ngt_...` en el llavero seguro y persiste `IdentityContext` en SQLite; si se cierra la app a mitad del flujo, retoma directamente en el Paso 2 sin reingresar contraseña).
  2. **Tu consulta y ubicación:** nombre de la consulta, nombre profesional visible (prellenado), lugar, dirección, ciudad, estado, país y zona horaria autodetectada.
  3. **Especialidades clínicas:** medicina general incluida + módulos opcionales con dependencias claras (`Pediatría`, `Odontología` y sub-módulos). Al avanzar, crea la consulta (`POST /v1/accounts`), activa el dispositivo y dispara el primer `sync_now()`.
  4. **Primer servicio y horario habitual (opcional / saltable):** crea servicio + oferta + bloque horario semanal local-first (`services_create_service`, `services_offer_service`, `scheduling_create_rule`) con opción visible *«Omitir por ahora»* y recuperación amable si `professionalId` aún no descargó por un fallo puntual de red.
  5. **Resumen final («Tu consulta está lista»):** resumen verificable de lo creado, marca `welcomeStatus: "completed"` para evitar colisión con `WelcomeWizardModal`, y botón único *«Ir a mi agenda»*.
- **Camino Asistente (Paso 1 + centro de invitaciones):**
  - Tras crear su usuario en el Paso 1, accede a una pantalla inmersiva con su **UUID de identidad copiable**, botón *«Comprobar invitaciones»*, listado de invitaciones pendientes mostrando `accountDisplayName`, y botón *«Aceptar y abrir consulta»* (acepta, activa dispositivo, sincroniza y entra a Agenda).
- **Usuarios ya existentes en Authentik con 0 cuentas:** al iniciar sesión en `/acceso`, entran directamente al Paso 2 del mismo `RegistrationWizard` unificado (eliminando la duplicación con `PracticeSetupForm.tsx`).

## Source of Truth

- [AGENTS.md](../../AGENTS.md), [tasks/README.md](../README.md) (§§94–111), [docs/master-plan.md](../../docs/master-plan.md), [docs/technical-architecture.md](../../docs/technical-architecture.md) y [docs/design-master-plan.md](../../docs/design-master-plan.md).
- [DESIGN.md](../../DESIGN.md), [DESIGN-RULES.md](../../DESIGN-RULES.md), [.agents/laws-of-ux/SKILL.md](../../.agents/laws-of-ux/SKILL.md) y la guía **Modern Web Guidance** (obligatoria en todo cambio HTML/CSS/React).
- Código actual verificado: `src-tauri/src/components/identity/` (`api.rs`, `desktop.rs`, `domain.rs`, `repository.rs`), `src-tauri/src/components/services/adapters/outbound.rs`, `src-tauri/src/components/scheduling/adapters/inbound_rules.rs`, `src-tauri/src/lib.rs`, `src-tauri/build.rs`, `src-tauri/capabilities/default.json`, `src/shared/api/identity.ts`, `src/App.tsx`, `src/app/AppLayout.tsx`, `src/features/identity/AccessPage.tsx`, `src/features/identity/PracticeSetupForm.tsx`, `src/features/onboarding/OnboardingContext.tsx`, `src/App.css`, `src/styles/responsive.css`, `src/styles/print.css`, `tests/ui/navigation.test.mjs`, `tests/ui/onboarding.test.mjs`, `tests/ui/ui-hardening.test.mjs`, `tests/ui/architecture-and-design-rules.test.mjs`, `src-tauri/src/tests/components/sync/contract_tests.rs` y `src-tauri/src/tests/components/vademecum/contract_tests.rs`.

## Architecture Decisions

- **Reutilización total del contrato y comandos nativos sin migración SQLite:** el escritorio consume `POST /v1/auth/register`, `GET /v1/me/invitations?status=pending` y `POST /v1/me/invitations/{id}/accept` a través de Rust (`identity`). `IdentityContext` y `account_access` ya cubren el estado local sin nueva migración. Se expone `userId` opcional en `DesktopView`/`CoreStatus` para mostrar/copiar el UUID del asistente.
- **ACL completa de Tauri 2 para los 3 nuevos comandos IPC:** `identity_register_with_credentials`, `identity_list_own_invitations` e `identity_accept_invitation` se declaran obligatoriamente en los **tres** archivos exigidos por Tauri 2: `src-tauri/src/lib.rs`, `src-tauri/build.rs` y `src-tauri/capabilities/default.json`.
- **Gate inmersivo sin regresiones offline ni bloqueos de recuperación (`AuthGate` + `AuthShell`):**
  - El arranque resuelve `getCoreStatus()` desde SQLite local **antes** de montar `AppLayout` (eliminando el `signedIn = true` inicial optimista).
  - `AuthGate` muestra `AuthShell` (pantalla completa sin sidebar, topbar operativa, `Ctrl+K` ni tabbar móvil) **únicamente** cuando: (a) `!signedIn`, (b) `signedIn && !accountId`, o (c) la ruta activa es `/registro`.
  - Mantener `/registro` dentro de `AuthShell` impide que al crear y activar la consulta al final del Paso 3 el usuario sea expulsado antes de ver los Pasos 4 y 5.
  - Cuando existe sesión y cuenta guardada en SQLite (`signedIn && accountId`), la app entra directo a `AppLayout` **sin llamadas de red** (local-first). Si `access` es `revoked` o `inactive`, el usuario conserva acceso a `/acceso` y `/cambios` para revisar pendientes.
  - Las rutas `/diagnostico` y `/desarrollo` (solo bajo `import.meta.env.DEV`) siguen accesibles desde `AuthShell` sin sesión para diagnosticar `!core.configured`.
- **Encadenamiento local-first en Paso 4 con recuperación ante fallo de sync:** `services_offer_service` encadena provisionalmente su `depends_on` sobre un `services_create_service` pendiente (verificado en `services/adapters/outbound.rs`), por lo que servicio + oferta + reglas semanales funcionan juntos sin esperar sincronización intermedia. Todos requieren el `professionalId` descargado por el primer `sync_now()`; si ese sync falló temporalmente tras el Paso 3, el Paso 4 muestra estado amable con **«Reintentar sincronización»** y **«Omitir por ahora e ir a la agenda»**.
- **Sin doble wizard al llegar a Agenda:** al finalizar el wizard de registro (botón *«Ir a mi agenda»*), se marca `welcomeStatus: "completed"` en `account_preferences` (`onboardingState`) para que `WelcomeWizardModal` no se superponga encima de Agenda; los mini-tours interactivos siguen disponibles desde Ayuda y el banner discreto.
- **Unificación de flujo y cumplimiento estricto de `DESIGN.md` / `DESIGN-RULES.md` / `tests/ui/`:**
  - `src/styles/auth-wizard.css` se importa en `src/App.css` **antes** de `responsive.css` y `print.css` (actualizando la cuenta explícita de módulos en `tests/ui/ui-hardening.test.mjs` de `16` a `17` y añadiendo reglas `@media print` en `src/styles/print.css`).
  - Solo tema claro (`#F8FAFC`/`#FCFDFE`), `Montserrat` en títulos y `Mulish` en cuerpo/controles, escala `var(--type-*)`, cero hex fuera de `:root`, cero `#fff`, solo iconos `@phosphor-icons/react` (`14|16|18|24`, sin `weight=`), `<Select>` compartido, `tabular-nums` en progreso/horarios/duraciones, cero `style={{...}}`, `<CircleNotch className="spin" />` y `prefers-reduced-motion` acotado a `.auth-wizard-*`.
  - Móvil (`<= 44rem`): layout full-height, barra de progreso compacta sticky arriba, acciones principales sticky abajo con `env(safe-area-inset-bottom, 0px)` y áreas táctiles mínimas de `44px`.
  - Limpiar `password` del estado React inmediatamente al enviar; preservar en `AccessPage.tsx` las guardas de `navigation.test.mjs` y `ui-hardening.test.mjs` (`import.meta.env.DEV >= 2`, `className="stack-list"`, cero `style={{...}}`, `Eye`/`EyeSlash`/`ShieldCheck`, `autoComplete`, `inputMode="numeric"`, `setPassword("")`).
  - *Leyes de UX aplicadas:* *Chunking* y *Hick's Law* (una decisión clara por paso, elección explícita de rol), *Goal-Gradient* (`Paso X de Y` en `tabular-nums`), *Doherty Threshold* (feedback inmediato, transiciones `<= 200ms`), *Postel's Law* (zona horaria autodetectada, valores por defecto editables en Paso 4, email normalizado) y *Peak-End Rule* (resumen claro al finalizar sin gamificación).

## Architecture Checks (`tasks/README.md` §§94–111)

- **Component owners, native Rust use cases, local SQLite data & public interfaces:**
  - `identity` (`src-tauri/src/components/identity/`): nuevos comandos `identity_register_with_credentials`, `identity_list_own_invitations` e `identity_accept_invitation` en `desktop.rs` + métodos HTTP en `api.rs`; expone `userId` en `DesktopView`. Reutiliza `NativeSecretStore` y `IdentityContext` en SQLite (sin nueva migración).
  - `services` y `scheduling`: reutilizan `services_create_service`, `services_offer_service` y `scheduling_create_rule` sin cambios en sus reglas de dominio.
  - `account`: reutiliza `account_set_preference` (`onboardingState`) para marcar `welcomeStatus: "completed"` al concluir el wizard.
- **Offline guarantees & online-only boundary:**
  - **Sin conexión (offline):** arrancar con sesión y cuenta ya activadas entra directo a `AppLayout` usando SQLite local; Paso 4 guarda servicio/oferta/reglas localmente en `sync_outbox` y sobrevive reinicios.
  - **Solo en línea (online-only):** registro en Authentik/API (`POST /v1/auth/register`), creación de consulta (`POST /v1/accounts`), listado/aceptación de invitaciones (`GET /v1/me/invitations`, `POST /v1/me/invitations/{id}/accept`) y activación inicial requieren conexión contra `nightingale-api`.
- **Cloud owner & dependency:**
  - `nightingale-api` es el único propietario de contratos HTTPS, PostgreSQL y comunicación con Authentik. El cliente nunca habla con Authentik ni recibe credenciales SQL.
- **No-connection, failed cloud service & recovery checks:**
  - Verificar explícitamente: falta de red en registro (`TemporaryFailure`), `409 ALREADY_EXISTS`, `422 VALIDATION_ERROR`, `429 CONNECTION_LIMIT`, `503 DEPENDENCY_UNAVAILABLE`, cierre/reinicio de la app tras Paso 1 (retoma en Paso 2 sin reingresar contraseña), fallo de `sync_now()` antes del Paso 4 (reintento u omisión), arranque offline con cuenta activa, y estados `revoked`/`inactive` sin quedar atrapado en registro.
- **Shared contracts before parallel tasks:**
  - `T01`–`T03` congelan el contrato importado `docs/contracts/api-v1/`, los comandos Rust + ACL y `src/shared/api/identity.ts`; `T04`–`T05` congelan `AuthGate`/`AuthShell` y rutas; `T07` y `T08` pueden desarrollarse en paralelo tras `T06` antes del ensamblado en `T09`.

## Dependency Order

```text
T01 (Importar docs/contracts/api-v1 + actualizar sync/contract_tests.rs y vademecum/contract_tests.rs)
  └──► T02 (Rust identity/api.rs + desktop.rs: register, invitations, userId en DesktopView)
         └──► T03 (ACL Tauri 2 lib.rs/build.rs/capabilities + src/shared/api/identity.ts + tests Rust)
                └──► C01 (Contrato, capa nativa Rust y ACL verificados)
                       └──► T04 (AuthGate + AuthShell + App.tsx/AppLayout.tsx + eliminación signedIn=true inicial)
                              └──► T05 (src/styles/auth-wizard.css + App.css + print.css + ui-hardening.test.mjs + AccessPage inmersivo)
                                     └──► C02 (Gate inmersivo, rutas, offline boot y AccessPage verificados)
                                            └──► T06 (Paso 1 Rol+Cuenta + flujo de Invitaciones para Asistente)
                                                   ├──► T07 (Pasos 2–3 Consulta/Ubicación + Especialidades + creación/activación)
                                                   └──► T08 (Paso 4 Servicio/Horario opcional + Paso 5 Resumen y welcomeStatus completed)
                                                          └──► T09 (Ensamblar RegistrationWizard + unificar entrada desde AccessPage + retirar duplicación)
                                                                 └──► C03 (Wizard completo escritorio y móvil verificado)
                                                                        └──► T10 (tests/ui/registration-wizard.test.mjs + actualizar onboarding.test.mjs/navigation.test.mjs)
                                                                               └──► T11 (Verificación E2E contra API+Authentik vivos y compuerta completa)
                                                                                      └──► C04 (Aceptación final Escritorio y Móvil)
```

## Task List

### Phase 1: Contrato API y Capa Nativa Rust (Escritorio + Móvil)
- [x] T01: Importar el paquete oficial `docs/contracts/api-v1/` desde `nightingale-api` y actualizar `sourceHead`/`sourceSha256` en `sync/contract_tests.rs` y `vademecum/contract_tests.rs`
- [x] T02: Implementar `register_with_credentials`, `list_own_invitations` y `accept_invitation` en `identity/api.rs` + `identity/desktop.rs` y exponer `userId` en `DesktopView`
- [x] T03: Registrar los 3 nuevos comandos en `lib.rs`, `build.rs` y `capabilities/default.json`, actualizar `src/shared/api/identity.ts` y añadir pruebas unitarias Rust

### C01: Revisión de contrato, capa Rust y ACL Tauri 2
- [x] `sync/contract_tests.rs`, `vademecum/contract_tests.rs` y pruebas Rust de `identity` en verde (incluyendo `409`, `422`, `429`, `503` y `save_issued` antes de `GET /v1/me`)
- [x] Los 3 comandos nuevos están declarados en `lib.rs`, `build.rs` y `capabilities/default.json`
- [x] Revisión del usuario completada

### Phase 2: `AuthGate`, `AuthShell` Inmersivo y Estilos Responsivos
- [x] T04: Implementar `AuthGate` y `AuthShell` inmersivo en `src/features/identity/` y conectarlo en `src/App.tsx` / `src/app/AppLayout.tsx` eliminando `signedIn = true` inicial
- [x] T05: Crear `src/styles/auth-wizard.css`, importarlo en `src/App.css` antes de `responsive.css`/`print.css`, añadir reglas de impresión en `src/styles/print.css`, actualizar `imports.length === 17` en `ui-hardening.test.mjs` y refinar `AccessPage.tsx` inmersivo

### C02: Revisión del shell inmersivo, arranque offline y recuperación
- [x] Sin sesión o sin cuenta activa no se muestra sidebar, topbar, `Ctrl+K`, tabbar móvil ni errores de Agenda/Pacientes
- [x] Arranque offline con sesión+cuenta en SQLite entra directo a `AppLayout`; `/diagnostico`, `/desarrollo` (`DEV`), `revoked`/`inactive` y `/registro` respetan las reglas de `AuthGate`
- [x] Revisión del usuario completada

### Phase 3: Wizard Paso a Paso (Titular y Asistente, Escritorio y Móvil)
- [x] T06: Implementar Paso 1 (`StepRoleAndAccount`) con elección de rol y creación de cuenta, y `AssistantInvitationsStep` con UUID copiable, `accountDisplayName` y aceptación de invitación
- [x] T07: Implementar Pasos 2–3 (`StepPracticeLocation` y `StepSpecialties`) reutilizando `SPECIALTY_CLUSTERS` y ejecutando `createPractice` → `activateAccount` → `syncNow`
- [x] T08: Implementar Paso 4 (`StepInitialSetup`, opcional/saltable con recuperación si falta `professionalId`) y Paso 5 (`StepSummary`, marcando `welcomeStatus: "completed"` en `onboardingState`)
- [x] T09: Ensamblar `RegistrationWizard.tsx`, conectar ruta `/registro` y unificar el ingreso de usuarios existentes con 0 cuentas desde `AccessPage.tsx`

### C03: Revisión UX y funcional del wizard completo (escritorio y móvil)
- [x] Flujo completo de Médico titular (Pasos 1→5) y Asistente (Paso 1→Invitaciones→Agenda) funciona sin colisión con `WelcomeWizardModal`
- [x] Reanudación tras cierre en Paso 2 y vista móvil (`360px`–`704px`) con barra sticky superior, acciones sticky inferiores, `safe-area-inset` y targets `>= 44px`
- [x] Revisión del usuario completada

### Phase 4: Pruebas, Auditoría UX y Compuerta Completa
- [x] T10: Crear `tests/ui/registration-wizard.test.mjs` y actualizar aserciones en `tests/ui/onboarding.test.mjs` y `tests/ui/navigation.test.mjs`
- [x] T11: Ejecutar verificación E2E contra `nightingale-api` + Authentik vivos y pasar la compuerta completa (`pnpm build`, `pnpm test:ui`, `cargo fmt`, `cargo clippy`, `cargo test --workspace --locked`)

### C04: Aceptación final Escritorio y Móvil
- [x] Compuerta automatizada completa en verde y verificación E2E documentada
- [x] Revisión visual interactiva en escritorio y móvil completada por el usuario
- [x] Aceptación final del usuario completada (2026-12-22)

## Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Bloqueo en runtime de Tauri 2 por olvidar ACL de un comando nuevo | High | Declarar explícitamente los 3 comandos en `lib.rs`, `build.rs` y `capabilities/default.json` en `T03` y verificarlo en `C01`. |
| Redirección prematura de `AuthGate` entre Paso 3 y Paso 4 al existir ya `accountId` | High | `AuthGate` mantiene `AuthShell` mientras la ruta activa sea `/registro`, permitiendo completar Pasos 4 y 5 hasta pulsar *«Ir a mi agenda»*. |
| Regresión de arranque offline o encierro de cuentas `revoked`/`inactive` | High | `AuthGate` lee solo `getCoreStatus()` local y solo intercepta `!signedIn`, `signedIn && !accountId` o `/registro`; `/diagnostico` y `/desarrollo` (`DEV`) siguen accesibles sin sesión. |
| Paso 4 sin `professionalId` si `sync_now()` falla justo tras crear la consulta | Medium | Comprobar `professionalId` al entrar al Paso 4; si falta, ofrecer botones *«Reintentar sincronización»* y *«Omitir por ahora e ir a la agenda»*. |
| Doble wizard (`WelcomeWizardModal` apareciendo tras finalizar el registro) | Medium | Marcar `welcomeStatus: "completed"` en `account_preferences` (`onboardingState`) al completar el wizard en `T08`/`T09`. |
| Fallo de hashes contractuales en Rust (`sync` y `vademecum`) | Medium | Actualizar `sourceHead` y `sourceSha256` en **ambos** archivos (`sync/contract_tests.rs` y `vademecum/contract_tests.rs`) en `T01`. |
| Guardas estrictas en `tests/ui/` (`AccessPage.tsx`, `App.css`, `onboarding.test.mjs`) | Medium | Mantener intactas las reglas de `navigation.test.mjs` y `architecture-and-design-rules.test.mjs`, actualizar `imports.length === 17` en `ui-hardening.test.mjs` y alinear `onboarding.test.mjs` con el wizard unificado en `T10`. |
| Retención accidental de contraseñas en estado React | High | Limpiar `password` y `confirmPassword` inmediatamente al enviar el formulario y no persistirlos en `sessionStorage`/`localStorage` ni enviarlos en logs. |

## Open Questions

- Ninguna bloqueante: todas las decisiones de alcance, pasos (4 pasos + resumen, Paso 4 opcional), registro inmediato (`is_active: true`) y camino para asistentes fueron confirmadas el 2026-12-21.
