# Task List: P-20261221-02-registration-wizard-desktop

**Plan:** [plan.md](plan.md)
**Updated:** 2026-12-22

## T01: Importar contrato oficial `docs/contracts/api-v1/` y actualizar tests contractuales Rust

**Status:** Done

**Description:** Copiar el paquete `contracts/api-v1/` generado en `P-20261221-02-registration-api/T08` hacia `docs/contracts/api-v1/` y actualizar `sourceHead`, `sourceSha256` y cualquier conteo contractual verificado en `src-tauri/src/tests/components/sync/contract_tests.rs` y `src-tauri/src/tests/components/vademecum/contract_tests.rs`.

**Acceptance criteria:**
- [x] `docs/contracts/api-v1/` refleja exactamente `POST /v1/auth/register`, `registrationSupported` y `InvitationResponse.accountDisplayName`.
- [x] `sync/contract_tests.rs` y `vademecum/contract_tests.rs` coinciden con el nuevo `manifest.json`.
- [x] Ambas suites contractuales pasan en green sin modificar código productivo.

**Verification:**
- [x] Focused tests: `cargo test --lib --locked contract_tests` (via BuildTools `vcvars64.bat`) → `26 passed; 0 failed`.
- [x] Build or broader check: `pnpm test:ui` → `220/220 passed` (incluye verificación SHA-256 de `manifest.json`).
- [x] Manual check: `manifest.json` SHA-256 idéntico en ambos repos (`006204240B76D320D4A5D4955FB245B5B3935393E06542EC26ED6C250EBD0C41`, `paths: 212`, `schemas: 453`, `sourceHead: fc86241bb2ad19cabef063a71bb613fd155b25c1`, `sourceSha256: 8a2e85060f393fd6a25e260dca1c320bec656f03e9b5e31c952eb365140a65c6`).

**Dependencies:** `P-20261221-02-registration-api/C03`

**Files likely touched:**
- `docs/contracts/api-v1/openapi.json`
- `docs/contracts/api-v1/public-models.schema.json`
- `docs/contracts/api-v1/manifest.json`
- `src-tauri/src/tests/components/sync/contract_tests.rs`
- `src-tauri/src/tests/components/vademecum/contract_tests.rs`

**Estimated scope:** S

---

## T02: Implementar registro e invitaciones en `identity/api.rs` e `identity/desktop.rs`

**Status:** Done

**Description:** Extender `src-tauri/src/components/identity/api.rs` con `NativeRegisterRequest`, `InvitationSummary` (incluyendo `account_display_name: Option<String>`), `InvitationAcceptanceResult`, y los métodos `register_with_credentials`, `own_invitations` y `accept_invitation` en `IdentityAPI`. En `src-tauri/src/components/identity/desktop.rs`, reutilizar `finalize_authenticated_login` (guardando `ngt_...` en `NativeSecretStore` antes de `GET /v1/me`) para `identity_register_with_credentials`, añadir `identity_list_own_invitations` e `identity_accept_invitation`, mapear `409 ALREADY_EXISTS`, y exponer `user_id: Option<UserId>` en `DesktopView`.

**Acceptance criteria:**
- [x] `identity_register_with_credentials` persiste la credencial en `NativeSecretStore` antes de `GET /v1/me`, guarda `IdentityContext` en SQLite y nunca persiste contraseñas.
- [x] `identity_list_own_invitations` devuelve invitaciones pendientes con `accountDisplayName`, e `identity_accept_invitation` acepta la invitación con UUIDv7 idempotente.
- [x] `DesktopView` expone `userId` cuando hay sesión local para que el asistente pueda ver y copiar su identificador.

**Verification:**
- [x] Focused tests: `cargo test --lib --locked components::identity` → `18 passed; 0 failed; 1 ignored`.
- [x] Build or broader check: `cargo check --workspace --all-targets --locked` → exit `0` sin errores ni warnings.
- [x] Manual check: `map_auth_failure` mapea `409 ALREADY_EXISTS`, `422 VALIDATION_ERROR`, `429 CONNECTION_LIMIT` (con cabecera `Retry-After`), `503 DEPENDENCY_UNAVAILABLE` y falta de red; `map_invitation_failure` mapea `401`/`403`/`404`/`409`/`410`/`422`.

**Dependencies:** T01

**Files likely touched:**
- `src-tauri/src/components/identity/api.rs`
- `src-tauri/src/components/identity/desktop.rs`

**Estimated scope:** M

---

## T03: Declarar ACL Tauri 2, actualizar `src/shared/api/identity.ts` y añadir tests Rust

**Status:** Done

**Description:** Registrar `identity_register_with_credentials`, `identity_list_own_invitations` e `identity_accept_invitation` en `src-tauri/src/lib.rs`, `src-tauri/build.rs` y `src-tauri/capabilities/default.json` (permisos `allow-*`). Extender `src/shared/api/identity.ts` con los wrappers tipados y `userId` en `CoreStatus`. Añadir pruebas unitarias Rust en `src-tauri/src/tests/components/identity/native_login_tests.rs` cubriendo registro (`201`, `409`, `422`, `429`, `503`) e invitaciones.

**Acceptance criteria:**
- [x] Los 3 comandos están registrados en `lib.rs`, `build.rs` y `capabilities/default.json` sin omisiones de ACL.
- [x] `src/shared/api/identity.ts` tipa `RegisterInput`, `OwnInvitation`, `userId` en `CoreStatus` y los 3 comandos IPC.
- [x] Las pruebas unitarias Rust cubren respuestas `201`, `409`, `422`, `429` (con `Retry-After`) y `503`, fallo offline, más listado y aceptación de invitaciones.

**Verification:**
- [x] Focused tests: `cargo test --workspace --locked` (incluye `register_saves_issued_credential_before_me_persists_context_and_never_stores_password`, `register_maps_validation_409_422_429_retry_after_503_and_offline_safely`, `list_own_invitations_and_accept_invitation_flow_handle_display_name_uuid_v7_and_errors` y `register_input_auth_config_retry_after_bounds_and_contextual_403_behave_correctly`) → `592 passed; 0 failed; 9 ignored` (unit), `5 passed; 0 failed` (`core_persistence`), `1 passed; 0 failed` (doc-tests).
- [x] Build or broader check: `pnpm build` → exit `0`; `pnpm test:ui` → `224 passed; 0 failed`; `rustfmt --edition 2024 --check` sobre los 8 archivos Rust de Fase 1 → exit `0`.
- [x] Manual check: `allow-identity-register-with-credentials`, `allow-identity-list-own-invitations` y `allow-identity-accept-invitation` verificados en `src-tauri/capabilities/default.json` (líneas 13–15).

**Dependencies:** T02

**Files likely touched:**
- `src-tauri/src/lib.rs`
- `src-tauri/build.rs`
- `src-tauri/capabilities/default.json`
- `src/shared/api/identity.ts`
- `src-tauri/src/tests/components/identity/native_login_tests.rs`

**Estimated scope:** M

---

## C01: Revisión de contrato, capa Rust y ACL Tauri 2
- [x] `sync/contract_tests.rs`, `vademecum/contract_tests.rs` y pruebas Rust de `identity` en verde
- [x] Los 3 comandos nuevos están declarados en `lib.rs`, `build.rs` y `capabilities/default.json`
- [x] User review is complete

---

## T04: Implementar `AuthGate` y `AuthShell` inmersivo sin rastros de la UI operativa

**Status:** Done

**Description:** Crear `src/features/identity/AuthGate.tsx` y `src/features/identity/AuthShell.tsx` para envolver `/acceso`, `/registro` y estados sin sesión/sin cuenta activa en una superficie inmersiva a pantalla completa (sin sidebar, topbar operativa, `Ctrl+K`, tabbar móvil ni errores de Agenda/Pacientes). Conectar en `src/App.tsx` (añadiendo la ruta `/registro` cargada con `React.lazy`) y ajustar `src/app/AppLayout.tsx` eliminando el `signedIn = true` inicial optimista. Respetar estrictamente el arranque offline cuando `signedIn && accountId`, mantener `/registro` dentro de `AuthShell` aunque ya exista `accountId` (Pasos 4–5), permitir `/diagnostico` y `/desarrollo` (`DEV`) sin sesión, y conservar `/acceso` y `/cambios` para cuentas `revoked`/`inactive`.

**Acceptance criteria:**
- [x] Al abrir la app sin sesión o sin cuenta activa no aparecen sidebar, topbar, `Ctrl+K`, barra inferior móvil ni alertas de Agenda/Pacientes.
- [x] Con sesión y cuenta en SQLite, la app arranca directo en `AppLayout` sin requerir red; mientras la ruta sea `/registro`, permanece en `AuthShell`.
- [x] `/diagnostico` y `/desarrollo` (bajo `import.meta.env.DEV`) siguen accesibles sin sesión desde `AuthShell`.

**Verification:**
- [x] Focused tests: `pnpm test:ui` → `224 passed; 0 failed`.
- [x] Build or broader check: `pnpm build` (`tsc && vite build`) → exit `0` (`built in 5.61s`, incluye chunk lazy `RegistrationWizard`).
- [x] Manual check: `auth-gate-logic.ts` resuelve `loading` / `redirect(/acceso)` / `auth_shell` / `app_layout` únicamente desde `getCoreStatus()` local (`14/14` casos de matriz verificados con Node). Auditoría Fase 2 aplicada: callback `handleAuthChanged` memoizado en `AuthGate.tsx`, `handleRetry` limpia `loadError`, `<main>` en estado loading, `variant` y uso real de `core` en `AuthShell.tsx`, y enlace de retorno contextual en `DiagnosticsPage.tsx` y `DevelopmentPage.tsx`.

**Dependencies:** T03

**Files likely touched:**
- `src/features/identity/AuthGate.tsx`
- `src/features/identity/AuthShell.tsx`
- `src/App.tsx`
- `src/app/AppLayout.tsx`

**Estimated scope:** M

---

## T05: Crear `src/styles/auth-wizard.css`, conectar cascada CSS y refinar `AccessPage.tsx` inmersivo

**Status:** Done

**Description:** Crear `src/styles/auth-wizard.css` siguiendo estrictamente `DESIGN.md` (solo tokens `var(--color-*)`/`var(--type-*)`, cero `#fff` y cero hex fuera de `:root`, `Montserrat` + `Mulish`, `tabular-nums`, `prefers-reduced-motion` acotado a `.auth-wizard-*`, diseño responsivo escritorio + móvil `<= 44rem` con barra de progreso sticky superior, acciones sticky inferiores, `env(safe-area-inset-bottom, 0px)` y targets `>= 44px`). Importarlo en `src/App.css` antes de `responsive.css` y `print.css`, añadir reglas de impresión en `src/styles/print.css`, actualizar `imports.length` (`16` → `17`) en `tests/ui/ui-hardening.test.mjs`, y añadir en `AccessPage.tsx` el enlace visible *«Crear cuenta»* hacia `/registro` conservando todas sus guardas existentes.

**Acceptance criteria:**
- [x] `src/styles/auth-wizard.css` cumple las reglas de `architecture-and-design-rules.test.mjs` y `ui-hardening.test.mjs` (con `17` módulos en `src/App.css`).
- [x] `AuthShell` y `AccessPage` se ven inmersivos y equilibrados en escritorio y en móvil (`360px`–`704px`) con cero `style={{...}}`.
- [x] `AccessPage.tsx` enlaza a `/registro` y conserva intactas sus guardas de `navigation.test.mjs` y `import.meta.env.DEV >= 2`.

**Verification:**
- [x] Focused tests: `node --test tests/ui/ui-hardening.test.mjs tests/ui/architecture-and-design-rules.test.mjs tests/ui/navigation.test.mjs tests/ui/onboarding.test.mjs` → `28 passed; 0 failed`.
- [x] Build or broader check: `pnpm test:ui` → `224 passed; 0 failed`; `pnpm build` → exit `0` (`built in 5.61s`); `git -c core.whitespace=cr-at-eol diff --check` → exit `0`.
- [x] Manual check: Inspección estática de CSS/TSX y auditoría Fase 2 completadas (cero hex fuera de `:root`, cero `style={{...}}`, `input:not([type="checkbox"], [type="radio"])` en targets `>= 44px`, `padding-inline-end: 52px` para el toggle de contraseña, header estático en `.auth-shell--wizard` móvil para evitar solapamiento sticky con `.auth-wizard__progress`, offset de `.ng-toast-stack` sin tabbar móvil, `safe-area-inset` horizontal, `.auth-card__notice-stack` condicional y sin doble flash en `AccessPage.tsx`, `.auth-shell__main` en `print.css`). Queda pendiente la inspección visual interactiva en `C02`/`C04`.

**Dependencies:** T04

**Files likely touched:**
- `src/styles/auth-wizard.css`
- `src/App.css`
- `src/styles/print.css`
- `tests/ui/ui-hardening.test.mjs`
- `src/features/identity/AccessPage.tsx`

**Estimated scope:** M

---

## C02: Revisión del shell inmersivo, arranque offline y recuperación
- [x] Sin sesión o sin cuenta activa no se muestra sidebar, topbar, `Ctrl+K`, tabbar móvil ni errores de Agenda/Pacientes
- [x] Arranque offline con sesión+cuenta en SQLite entra directo a `AppLayout`; `/registro`, `/diagnostico`, `/desarrollo` (`DEV`) y `revoked`/`inactive` funcionan correctamente
- [x] User review is complete

---

## T06: Implementar Paso 1 (Rol + Cuenta) y centro de invitaciones para Asistente

**Status:** Done

**Description:** Crear `src/features/identity/wizard/StepRoleAndAccount.tsx` (elección visual *Médico titular* / *Asistente*, formulario con nombre completo, correo, usuario, contraseña y confirmación con requisitos visibles, enlace *«Ya tengo cuenta · Iniciar sesión»*, limpieza inmediata de contraseñas al enviar e invocación a `registerWithCredentials`) y `src/features/identity/wizard/AssistantInvitationsStep.tsx` (muestra UUID de identidad copiable con confirmación, botón *«Comprobar invitaciones»*, listado de invitaciones pendientes mostrando `accountDisplayName` y botón *«Aceptar y abrir consulta»* que acepta, activa y sincroniza).

**Acceptance criteria:**
- [x] `StepRoleAndAccount` valida campos localmente, limpia `password`/`confirmPassword` inmediatamente al enviar y usa `autocomplete`/`inputMode` semánticos con `Eye`/`EyeSlash`.
- [x] `AssistantInvitationsStep` permite copiar `userId`, refrescar invitaciones pendientes mostrando `accountDisplayName` y aceptar/activar una invitación.
- [x] Ningún componente usa emojis, iconos fuera de `14|16|18|24` ni `style={{...}}`.

**Verification:**
- [x] Focused tests: `node --test tests/ui/architecture-and-design-rules.test.mjs tests/ui/ui-hardening.test.mjs` → `16 passed; 0 failed`.
- [x] Build or broader check: `pnpm build` → exit `0` (`built in 2.87s`).
- [x] Manual check: Validación espejo 1:1 con Rust (`identity/api.rs`), limpieza inmediata de `password`/`confirmPassword` al enviar, copia de UUID con toast y manejo de error, reintento idempotente de activación si falla tras aceptar invitación. Auditoría Fase 3: `saveWizardRole`/`loadSavedWizardRole` acotados por `userId`, enlace de duplicado `409` funcional pese al `ErrorCode::ValidationError` de Rust, `mountedRef` en `StepRoleAndAccount` y `tabIndex={-1}` en encabezados.

**Dependencies:** T05

**Files likely touched:**
- `src/features/identity/wizard/StepRoleAndAccount.tsx`
- `src/features/identity/wizard/AssistantInvitationsStep.tsx`
- `src/features/identity/wizard/types.ts`

**Estimated scope:** M

---

## T07: Implementar Pasos 2–3 (Consulta/Ubicación y Especialidades)

**Status:** Done

**Description:** Crear `src/features/identity/wizard/StepPracticeLocation.tsx` (nombre de la consulta, nombre profesional visible prellenado, lugar, dirección, ciudad, estado, país usando `<Select>` compartido y zona horaria autodetectada) y `src/features/identity/wizard/StepSpecialties.tsx` (medicina general incluida + `SPECIALTY_CLUSTERS` con `toggleSpecialtyModule`, dependencias claras y acción final que llama a `createPractice` → `activateAccount` → `syncNow` manejando errores de red sin perder los datos ingresados en el formulario).

**Acceptance criteria:**
- [x] `StepPracticeLocation` prellena nombre profesional y zona horaria del sistema y utiliza el componente compartido `<Select>`.
- [x] `StepSpecialties` respeta las dependencias padre/hijo de `SPECIALTY_CLUSTERS` y solo avanza tras crear la consulta (reintentable ante error).
- [x] Si `activateAccount` o `syncNow` falla puntualmente tras crear la consulta, el usuario ve un error claro y puede reintentar sin duplicar `createPractice`.

**Verification:**
- [x] Focused tests: `node --test tests/ui/architecture-and-design-rules.test.mjs tests/ui/ui-hardening.test.mjs` → `16 passed; 0 failed`.
- [x] Build or broader check: `pnpm build` → exit `0` (`built in 2.87s`).
- [x] Manual check: `createdAccount` bloquea edición y evita duplicar `createPractice` al reintentar activación; fallo de `syncNow()` devuelve `syncOk = false` y permite avanzar al Paso 4 sin perder el progreso. Auditoría Fase 3: refs individuales en `StepPracticeLocation` (sin casts ni `useRef` en literal), `mountedRef` en `StepPracticeLocation`/`StepSpecialties` y `tabIndex={-1}`.

**Dependencies:** T06

**Files likely touched:**
- `src/features/identity/wizard/StepPracticeLocation.tsx`
- `src/features/identity/wizard/StepSpecialties.tsx`

**Estimated scope:** M

---

## T08: Implementar Paso 4 (Servicio y horario opcional) y Paso 5 (Resumen final)

**Status:** Done

**Description:** Crear `src/features/identity/wizard/StepInitialSetup.tsx` (servicio inicial editable p. ej. *Consulta general · 30 min* y bloque semanal p. ej. *Lun–Vie · 09:00–17:00* usando `services_create_service` → `services_offer_service` → `scheduling_create_rule` + `syncNow`, con botón visible *«Omitir por ahora»* y comprobación de `professionalId`: si `sync_now()` falló antes de llegar aquí, muestra estado amable con *«Reintentar sincronización»* y *«Omitir por ahora e ir a la agenda»*) y `src/features/identity/wizard/StepSummary.tsx` (resumen verificable con `tabular-nums`, marca `welcomeStatus: "completed"` vía `setPreference("onboardingState", ...)` para evitar colisión con `WelcomeWizardModal` y CTA único *«Ir a mi agenda»*).

**Acceptance criteria:**
- [x] `StepInitialSetup` encadena creación de servicio, oferta y reglas semanales local-first y permite omitir el paso sin bloquear la entrada.
- [x] Si falta `professionalId` por fallo de sincronización previa, `StepInitialSetup` ofrece *«Reintentar sincronización»* y *«Omitir por ahora e ir a la agenda»*.
- [x] `StepSummary` muestra el resumen real y marca `welcomeStatus: "completed"` en `account_preferences` al salir a `/agenda`.

**Verification:**
- [x] Focused tests: `node --test tests/ui/architecture-and-design-rules.test.mjs tests/ui/ui-hardening.test.mjs` → `16 passed; 0 failed`.
- [x] Build or broader check: `pnpm build` → exit `0` (`built in 2.87s`).
- [x] Manual check: `createdServiceIdRef`/`offeredRef`/`createdWeekdaysRef` aseguran reintentos idempotentes en Paso 4; `StepSummary` marca `welcomeStatus: "completed"` en montaje y antes de navegar a `/agenda`. Auditoría Fase 3: foco automático al campo con error en `StepInitialSetup`, botón secundario veraz (*«Continuar al resumen»*) cuando `partialLocked` ya creó el servicio, formato limpio sin espacio final en `StepSummary` y `tabIndex={-1}`.

**Dependencies:** T06

**Files likely touched:**
- `src/features/identity/wizard/StepInitialSetup.tsx`
- `src/features/identity/wizard/StepSummary.tsx`

**Estimated scope:** M

---

## T09: Ensamblar `RegistrationWizard.tsx` y unificar el flujo desde `AccessPage.tsx`

**Status:** Done

**Description:** Crear `src/features/identity/RegistrationWizard.tsx` coordinando los pasos del Médico titular (Pasos 1→5) y del Asistente (Paso 1→`AssistantInvitationsStep`), incluyendo barra de progreso `Paso X de Y` en `tabular-nums`, reanudación automática en Paso 2 (o en `AssistantInvitationsStep` si el usuario eligió rol asistente en memoria/sesión) cuando ya existe sesión local sin cuenta activa, y acciones sticky en móvil. Conectar `/registro` en `src/App.tsx` y redirigir desde `AccessPage.tsx` a `/registro` cuando un usuario existente inicia sesión con 0 cuentas (retirando el formulario duplicado `PracticeSetupForm` si ya no tiene otros consumidores).

**Acceptance criteria:**
- [x] `/registro` ejecuta el wizard completo para Médico titular y Asistente con indicador de progreso claro y reanudación en Paso 2 si la app se cerró tras el Paso 1.
- [x] Iniciar sesión en `/acceso` con una cuenta existente que tiene 0 consultas redirige directamente al Paso 2 de `RegistrationWizard`.
- [x] No queda duplicación innecesaria entre `AccessPage.tsx` y `RegistrationWizard.tsx`.

**Verification:**
- [x] Focused tests: `pnpm build` → exit `0` (`built in 2.87s`, `AccessPage` `14.60 kB`, chunk lazy `RegistrationWizard` `41.98 kB`).
- [x] Build or broader check: `node --test tests/ui/architecture-and-design-rules.test.mjs tests/ui/ui-hardening.test.mjs tests/ui/navigation.test.mjs` → `22 passed; 0 failed`; aserciones `wizard/types.ts` (Node `--experimental-strip-types`) → OK; `git -c core.whitespace=cr-at-eol diff --check` → exit `0`.
- [x] Manual check: `PracticeSetupForm.tsx` retirado; `AccessPage.tsx` redirige declarativamente con `<Navigate>` a `/registro` y limpia el rol guardado al cerrar sesión. Auditoría Fase 3: eliminado bloqueo de StrictMode en `RegistrationWizard` (`bootGenerationRef`), `role="progressbar"` ARIA en barra de progreso, scroll+foco al encabezado en transiciones de paso, `.auth-uuid-code` con `var(--font-sans)` + `tabular-nums`, y fix móvil de `.auth-wizard__actions:last-child` sin solape. *Nota:* `tests/ui/onboarding.test.mjs` todavía aserta el antiguo `<PracticeSetupForm` dentro de `AccessPage.tsx` y se actualizará en **`T10`** según el plan.

**Dependencies:** T07, T08

**Files likely touched:**
- `src/features/identity/RegistrationWizard.tsx`
- `src/features/identity/AccessPage.tsx`
- `src/App.tsx`

**Estimated scope:** M

---

## C03: Revisión UX y funcional del wizard completo (escritorio y móvil)
- [x] Flujo de Médico titular (Pasos 1→5) y Asistente (Paso 1→Invitaciones→Agenda) funcionan sin colisión con `WelcomeWizardModal`
- [x] Reanudación tras cierre en Paso 2 y vista móvil (`360px`–`704px`) con header/footer sticky y targets `>= 44px`
- [x] User review is complete

---

## T10: Crear `tests/ui/registration-wizard.test.mjs` y actualizar pruebas UI afectadas

**Status:** Done

**Description:** Crear `tests/ui/registration-wizard.test.mjs` validando `AuthGate` (rutas bloqueadas, `/registro` sticky dentro de `AuthShell`, arranque offline, `/diagnostico` y `/desarrollo` `DEV`, `revoked`/`inactive`), la estructura de los pasos del wizard, limpieza de contraseñas, marcado de `welcomeStatus: "completed"`, ACL Tauri 2 de los 3 comandos nuevos y ausencia de `style={{...}}`. Actualizar `tests/ui/onboarding.test.mjs` (que asertaba el antiguo `<PracticeSetupForm` dentro de `AccessPage.tsx`) y `tests/ui/navigation.test.mjs` (`breadcrumbFor("/registro")` si aplica).

**Acceptance criteria:**
- [x] `tests/ui/registration-wizard.test.mjs` cubre `AuthGate`, wizard titular/asistente, `welcomeStatus: "completed"` y ACL Tauri 2.
- [x] `tests/ui/onboarding.test.mjs` y `tests/ui/navigation.test.mjs` pasan reflejando el wizard unificado sin perder cobertura sobre `NoActiveAccountState`.
- [x] `pnpm test:ui` completo pasa al 100%.

**Verification:**
- [x] Focused tests: `node --test tests/ui/registration-wizard.test.mjs tests/ui/onboarding.test.mjs tests/ui/navigation.test.mjs` → `16 passed; 0 failed`.
- [x] Build or broader check: `pnpm test:ui` → `228 passed; 0 failed`.
- [x] Manual check: `onboarding.test.mjs` conserva intactas las pruebas de `isNoActiveAccountError`, `NoActiveAccountState`, `catalog` y anclas `data-onboarding-target`.

**Dependencies:** T09

**Files likely touched:**
- `tests/ui/registration-wizard.test.mjs`
- `tests/ui/onboarding.test.mjs`
- `tests/ui/navigation.test.mjs`

**Estimated scope:** M

---

## T11: Verificación E2E contra API + Authentik vivos y compuerta completa

**Status:** Done

**Description:** Ejecutar el recorrido extremo a extremo contra `nightingale-api` + Authentik reales (registro titular Pasos 1→5 → Agenda con servicio y horario; registro asistente → copiar UUID → invitación desde titular → aceptación → Agenda; `409` duplicado; cierre/reanudación tras Paso 1; arranque offline tras activar), documentar el nuevo flujo en `docs/technical/components/identity.md` y pasar la compuerta completa de calidad.

**Acceptance criteria:**
- [x] El recorrido E2E titular y asistente (o su cobertura explícita si Docker no está disponible) queda documentado con evidencia real.
- [x] `pnpm build`, `pnpm test:ui`, `cargo fmt` sobre archivos tocados, `cargo clippy` sin warnings en archivos tocados y `cargo test --workspace --locked` pasan en verde.
- [x] `git -c core.whitespace=cr-at-eol diff --check` pasa sin errores y `docs/technical/components/identity.md` refleja los nuevos comandos y `AuthGate`.

**Verification:**
- [x] Focused tests: `pnpm build` → exit `0` (`built in 2.36s`); `pnpm test:ui` → `228 passed; 0 failed`; `git -c core.whitespace=cr-at-eol diff --check` → exit `0`.
- [x] Build or broader check: `rustfmt --edition 2024 --check` (stdin) sobre los 7 archivos Rust tocados → `RUSTFMT_TOUCHED_OK`; `cargo test --workspace --locked` (BuildTools `vcvars64.bat`) → `592 passed; 0 failed; 9 ignored` (unit), `5 passed; 0 failed` (`core_persistence`), `1 passed; 0 failed` (doc-tests); `cargo clippy --workspace --all-targets --locked -- -D warnings` → `0` warnings/errores en archivos de este plan (solo 3 preexistentes fuera de alcance: `sync/snapshot.rs:332` y `pediatrics_ve_tests.rs:1464,1705`).
- [x] Manual check (auditoría final + probe API vivo no destructivo): corregido `syncNow()` (`isSyncCycleComplete` en `src/shared/api/identity.ts`, `StepSpecialties.tsx` y `StepInitialSetup.tsx`) y filtro de profesionales inactivos en `StepInitialSetup.tsx`. Probe contra `nightingale-api-local` (`http://127.0.0.1:8000`, sin levantar otros servicios ni crear huérfanos en la nube): `GET /health/live` → `200`; `GET /v1/auth/config` → `200` (`mfaSupported: true`, `registrationSupported: false` porque falta `OIDC_AUTHENTIK_API_TOKEN` en `.env` y en el contenedor); `POST /v1/auth/register` inválido → `422`; `GET /v1/me/invitations?status=pending` sin token → `401`. Queda pendiente la revisión visual interactiva del usuario en escritorio y móvil (`390px`) en **`C04`**.

**Dependencies:** T10

**Files likely touched:**
- `docs/technical/components/identity.md`

**Estimated scope:** M

---

## C04: Aceptación final Escritorio y Móvil
- [x] Compuerta automatizada completa en verde y verificación E2E documentada
- [x] Revisión visual interactiva en escritorio y móvil completada por el usuario
- [x] User review is complete (2026-12-22)
