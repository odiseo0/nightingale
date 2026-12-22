# Task List: P-20261221-02-registration-wizard-desktop

**Plan:** [plan.md](plan.md)
**Updated:** 2026-12-21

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

**Status:** In progress

**Description:** Extender `src-tauri/src/components/identity/api.rs` con `NativeRegisterRequest`, `InvitationSummary` (incluyendo `account_display_name: Option<String>`), `InvitationAcceptanceResult`, y los métodos `register_with_credentials`, `own_invitations` y `accept_invitation` en `IdentityAPI`. En `src-tauri/src/components/identity/desktop.rs`, reutilizar `finalize_authenticated_login` (guardando `ngt_...` en `NativeSecretStore` antes de `GET /v1/me`) para `identity_register_with_credentials`, añadir `identity_list_own_invitations` e `identity_accept_invitation`, mapear `409 ALREADY_EXISTS`, y exponer `user_id: Option<UserId>` en `DesktopView`.

**Acceptance criteria:**
- [ ] `identity_register_with_credentials` persiste la credencial en `NativeSecretStore` antes de `GET /v1/me`, guarda `IdentityContext` en SQLite y nunca persiste contraseñas.
- [ ] `identity_list_own_invitations` devuelve invitaciones pendientes con `accountDisplayName`, e `identity_accept_invitation` acepta la invitación con UUIDv7 idempotente.
- [ ] `DesktopView` expone `userId` cuando hay sesión local para que el asistente pueda ver y copiar su identificador.

**Verification:**
- [ ] Focused tests: `cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --lib --locked components::identity'`
- [ ] Build or broader check: `cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo check --workspace --all-targets --locked'`
- [ ] Manual check: Confirmar mensajes claros en español en `map_auth_failure` para `409`, `422`, `429`, `503` y falta de red.

**Dependencies:** T01

**Files likely touched:**
- `src-tauri/src/components/identity/api.rs`
- `src-tauri/src/components/identity/desktop.rs`

**Estimated scope:** M

---

## T03: Declarar ACL Tauri 2, actualizar `src/shared/api/identity.ts` y añadir tests Rust

**Status:** Todo

**Description:** Registrar `identity_register_with_credentials`, `identity_list_own_invitations` e `identity_accept_invitation` en `src-tauri/src/lib.rs`, `src-tauri/build.rs` y `src-tauri/capabilities/default.json` (permisos `allow-*`). Extender `src/shared/api/identity.ts` con los wrappers tipados y `userId` en `CoreStatus`. Añadir pruebas unitarias Rust en `src-tauri/src/tests/components/identity/native_login_tests.rs` cubriendo registro (`201`, `409`, `422`, `429`, `503`) e invitaciones.

**Acceptance criteria:**
- [ ] Los 3 comandos están registrados en `lib.rs`, `build.rs` y `capabilities/default.json` sin omisiones de ACL.
- [ ] `src/shared/api/identity.ts` tipa `RegisterInput`, `OwnInvitation`, `userId` en `CoreStatus` y los 3 comandos IPC.
- [ ] Las pruebas unitarias Rust cubren respuestas `201`, `409`, `422`, `429` y `503`, más listado y aceptación de invitaciones.

**Verification:**
- [ ] Focused tests: `cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --lib --locked components::identity'`
- [ ] Build or broader check: `pnpm build`
- [ ] Manual check: Verificar que `allow-identity-register-with-credentials`, `allow-identity-list-own-invitations` y `allow-identity-accept-invitation` aparecen en `capabilities/default.json`.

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
- [ ] `sync/contract_tests.rs`, `vademecum/contract_tests.rs` y pruebas Rust de `identity` en verde
- [ ] Los 3 comandos nuevos están declarados en `lib.rs`, `build.rs` y `capabilities/default.json`
- [ ] User review is complete

---

## T04: Implementar `AuthGate` y `AuthShell` inmersivo sin rastros de la UI operativa

**Status:** Todo

**Description:** Crear `src/features/identity/AuthGate.tsx` y `src/features/identity/AuthShell.tsx` para envolver `/acceso`, `/registro` y estados sin sesión/sin cuenta activa en una superficie inmersiva a pantalla completa (sin sidebar, topbar operativa, `Ctrl+K`, tabbar móvil ni errores de Agenda/Pacientes). Conectar en `src/App.tsx` (añadiendo la ruta `/registro` cargada con `React.lazy`) y ajustar `src/app/AppLayout.tsx` eliminando el `signedIn = true` inicial optimista. Respetar estrictamente el arranque offline cuando `signedIn && accountId`, mantener `/registro` dentro de `AuthShell` aunque ya exista `accountId` (Pasos 4–5), permitir `/diagnostico` y `/desarrollo` (`DEV`) sin sesión, y conservar `/acceso` y `/cambios` para cuentas `revoked`/`inactive`.

**Acceptance criteria:**
- [ ] Al abrir la app sin sesión o sin cuenta activa no aparecen sidebar, topbar, `Ctrl+K`, barra inferior móvil ni alertas de Agenda/Pacientes.
- [ ] Con sesión y cuenta en SQLite, la app arranca directo en `AppLayout` sin requerir red; mientras la ruta sea `/registro`, permanece en `AuthShell`.
- [ ] `/diagnostico` y `/desarrollo` (bajo `import.meta.env.DEV`) siguen accesibles sin sesión desde `AuthShell`.

**Verification:**
- [ ] Focused tests: `pnpm test:ui`
- [ ] Build or broader check: `pnpm build`
- [ ] Manual check: Abrir la app sin sesión (redirige limpio a `/acceso` sin errores) y probar que `/desarrollo` sigue accesible en `DEV`.

**Dependencies:** T03

**Files likely touched:**
- `src/features/identity/AuthGate.tsx`
- `src/features/identity/AuthShell.tsx`
- `src/App.tsx`
- `src/app/AppLayout.tsx`

**Estimated scope:** M

---

## T05: Crear `src/styles/auth-wizard.css`, conectar cascada CSS y refinar `AccessPage.tsx` inmersivo

**Status:** Todo

**Description:** Crear `src/styles/auth-wizard.css` siguiendo estrictamente `DESIGN.md` (solo tokens `var(--color-*)`/`var(--type-*)`, cero `#fff` y cero hex fuera de `:root`, `Montserrat` + `Mulish`, `tabular-nums`, `prefers-reduced-motion` acotado a `.auth-wizard-*`, diseño responsivo escritorio + móvil `<= 44rem` con barra de progreso sticky superior, acciones sticky inferiores, `env(safe-area-inset-bottom, 0px)` y targets `>= 44px`). Importarlo en `src/App.css` antes de `responsive.css` y `print.css`, añadir reglas de impresión en `src/styles/print.css`, actualizar `imports.length` (`16` → `17`) en `tests/ui/ui-hardening.test.mjs`, y añadir en `AccessPage.tsx` el enlace visible *«Crear cuenta»* hacia `/registro` conservando todas sus guardas existentes.

**Acceptance criteria:**
- [ ] `src/styles/auth-wizard.css` cumple las reglas de `architecture-and-design-rules.test.mjs` y `ui-hardening.test.mjs` (con `17` módulos en `src/App.css`).
- [ ] `AuthShell` y `AccessPage` se ven inmersivos y equilibrados en escritorio y en móvil (`360px`–`704px`) con cero `style={{...}}`.
- [ ] `AccessPage.tsx` enlaza a `/registro` y conserva intactas sus guardas de `navigation.test.mjs` y `import.meta.env.DEV >= 2`.

**Verification:**
- [ ] Focused tests: `node --test tests/ui/ui-hardening.test.mjs tests/ui/architecture-and-design-rules.test.mjs tests/ui/navigation.test.mjs`
- [ ] Build or broader check: `pnpm build`
- [ ] Manual check: Inspeccionar `AccessPage` en viewport escritorio y móvil verificando contraste, foco y targets táctiles `>= 44px`.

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
- [ ] Sin sesión o sin cuenta activa no se muestra sidebar, topbar, `Ctrl+K`, tabbar móvil ni errores de Agenda/Pacientes
- [ ] Arranque offline con sesión+cuenta en SQLite entra directo a `AppLayout`; `/registro`, `/diagnostico`, `/desarrollo` (`DEV`) y `revoked`/`inactive` funcionan correctamente
- [ ] User review is complete

---

## T06: Implementar Paso 1 (Rol + Cuenta) y centro de invitaciones para Asistente

**Status:** Todo

**Description:** Crear `src/features/identity/wizard/StepRoleAndAccount.tsx` (elección visual *Médico titular* / *Asistente*, formulario con nombre completo, correo, usuario, contraseña y confirmación con requisitos visibles, enlace *«Ya tengo cuenta · Iniciar sesión»*, limpieza inmediata de contraseñas al enviar e invocación a `registerWithCredentials`) y `src/features/identity/wizard/AssistantInvitationsStep.tsx` (muestra UUID de identidad copiable con confirmación, botón *«Comprobar invitaciones»*, listado de invitaciones pendientes mostrando `accountDisplayName` y botón *«Aceptar y abrir consulta»* que acepta, activa y sincroniza).

**Acceptance criteria:**
- [ ] `StepRoleAndAccount` valida campos localmente, limpia `password`/`confirmPassword` inmediatamente al enviar y usa `autocomplete`/`inputMode` semánticos con `Eye`/`EyeSlash`.
- [ ] `AssistantInvitationsStep` permite copiar `userId`, refrescar invitaciones pendientes mostrando `accountDisplayName` y aceptar/activar una invitación.
- [ ] Ningún componente usa emojis, iconos fuera de `14|16|18|24` ni `style={{...}}`.

**Verification:**
- [ ] Focused tests: `node --test tests/ui/architecture-and-design-rules.test.mjs`
- [ ] Build or broader check: `pnpm build`
- [ ] Manual check: Revisar validación inline, visibilidad de contraseña y copia de UUID en escritorio y móvil.

**Dependencies:** T05

**Files likely touched:**
- `src/features/identity/wizard/StepRoleAndAccount.tsx`
- `src/features/identity/wizard/AssistantInvitationsStep.tsx`
- `src/features/identity/wizard/types.ts`

**Estimated scope:** M

---

## T07: Implementar Pasos 2–3 (Consulta/Ubicación y Especialidades)

**Status:** Todo

**Description:** Crear `src/features/identity/wizard/StepPracticeLocation.tsx` (nombre de la consulta, nombre profesional visible prellenado, lugar, dirección, ciudad, estado, país usando `<Select>` compartido y zona horaria autodetectada) y `src/features/identity/wizard/StepSpecialties.tsx` (medicina general incluida + `SPECIALTY_CLUSTERS` con `toggleSpecialtyModule`, dependencias claras y acción final que llama a `createPractice` → `activateAccount` → `syncNow` manejando errores de red sin perder los datos ingresados en el formulario).

**Acceptance criteria:**
- [ ] `StepPracticeLocation` prellena nombre profesional y zona horaria del sistema y utiliza el componente compartido `<Select>`.
- [ ] `StepSpecialties` respeta las dependencias padre/hijo de `SPECIALTY_CLUSTERS` y solo avanza tras crear la consulta (reintentable ante error).
- [ ] Si `activateAccount` o `syncNow` falla puntualmente tras crear la consulta, el usuario ve un error claro y puede reintentar sin duplicar `createPractice`.

**Verification:**
- [ ] Focused tests: `node --test tests/ui/architecture-and-design-rules.test.mjs`
- [ ] Build or broader check: `pnpm build`
- [ ] Manual check: Comprobar la transición de Paso 2 a Paso 3 y la conservación del estado al pulsar *«Anterior»*.

**Dependencies:** T06

**Files likely touched:**
- `src/features/identity/wizard/StepPracticeLocation.tsx`
- `src/features/identity/wizard/StepSpecialties.tsx`

**Estimated scope:** M

---

## T08: Implementar Paso 4 (Servicio y horario opcional) y Paso 5 (Resumen final)

**Status:** Todo

**Description:** Crear `src/features/identity/wizard/StepInitialSetup.tsx` (servicio inicial editable p. ej. *Consulta general · 30 min* y bloque semanal p. ej. *Lun–Vie · 09:00–17:00* usando `services_create_service` → `services_offer_service` → `scheduling_create_rule` + `syncNow`, con botón visible *«Omitir por ahora»* y comprobación de `professionalId`: si `sync_now()` falló antes de llegar aquí, muestra estado amable con *«Reintentar sincronización»* y *«Omitir por ahora e ir a la agenda»*) y `src/features/identity/wizard/StepSummary.tsx` (resumen verificable con `tabular-nums`, marca `welcomeStatus: "completed"` vía `setPreference("onboardingState", ...)` para evitar colisión con `WelcomeWizardModal` y CTA único *«Ir a mi agenda»*).

**Acceptance criteria:**
- [ ] `StepInitialSetup` encadena creación de servicio, oferta y reglas semanales local-first y permite omitir el paso sin bloquear la entrada.
- [ ] Si falta `professionalId` por fallo de sincronización previa, `StepInitialSetup` ofrece *«Reintentar sincronización»* y *«Omitir por ahora e ir a la agenda»*.
- [ ] `StepSummary` muestra el resumen real y marca `welcomeStatus: "completed"` en `account_preferences` al salir a `/agenda`.

**Verification:**
- [ ] Focused tests: `node --test tests/ui/architecture-and-design-rules.test.mjs`
- [ ] Build or broader check: `pnpm build`
- [ ] Manual check: Verificar que al entrar a `/agenda` tras el Paso 5 no se abre `WelcomeWizardModal` encima.

**Dependencies:** T06

**Files likely touched:**
- `src/features/identity/wizard/StepInitialSetup.tsx`
- `src/features/identity/wizard/StepSummary.tsx`

**Estimated scope:** M

---

## T09: Ensamblar `RegistrationWizard.tsx` y unificar el flujo desde `AccessPage.tsx`

**Status:** Todo

**Description:** Crear `src/features/identity/RegistrationWizard.tsx` coordinando los pasos del Médico titular (Pasos 1→5) y del Asistente (Paso 1→`AssistantInvitationsStep`), incluyendo barra de progreso `Paso X de Y` en `tabular-nums`, reanudación automática en Paso 2 (o en `AssistantInvitationsStep` si el usuario eligió rol asistente en memoria/sesión) cuando ya existe sesión local sin cuenta activa, y acciones sticky en móvil. Conectar `/registro` en `src/App.tsx` y redirigir desde `AccessPage.tsx` a `/registro` cuando un usuario existente inicia sesión con 0 cuentas (retirando el formulario duplicado `PracticeSetupForm` si ya no tiene otros consumidores).

**Acceptance criteria:**
- [ ] `/registro` ejecuta el wizard completo para Médico titular y Asistente con indicador de progreso claro y reanudación en Paso 2 si la app se cerró tras el Paso 1.
- [ ] Iniciar sesión en `/acceso` con una cuenta existente que tiene 0 consultas redirige directamente al Paso 2 de `RegistrationWizard`.
- [ ] No queda duplicación innecesaria entre `AccessPage.tsx` y `RegistrationWizard.tsx`.

**Verification:**
- [ ] Focused tests: `pnpm build`
- [ ] Build or broader check: `node --test tests/ui/architecture-and-design-rules.test.mjs tests/ui/ui-hardening.test.mjs`
- [ ] Manual check: Probar el recorrido completo Paso 1 → Paso 5 (y Paso 1 → Asistente) y la reanudación tras recargar en Paso 2.

**Dependencies:** T07, T08

**Files likely touched:**
- `src/features/identity/RegistrationWizard.tsx`
- `src/features/identity/AccessPage.tsx`
- `src/App.tsx`

**Estimated scope:** M

---

## C03: Revisión UX y funcional del wizard completo (escritorio y móvil)
- [ ] Flujo de Médico titular (Pasos 1→5) y Asistente (Paso 1→Invitaciones→Agenda) funcionan sin colisión con `WelcomeWizardModal`
- [ ] Reanudación tras cierre en Paso 2 y vista móvil (`360px`–`704px`) con header/footer sticky y targets `>= 44px`
- [ ] User review is complete

---

## T10: Crear `tests/ui/registration-wizard.test.mjs` y actualizar pruebas UI afectadas

**Status:** Todo

**Description:** Crear `tests/ui/registration-wizard.test.mjs` validando `AuthGate` (rutas bloqueadas, `/registro` sticky dentro de `AuthShell`, arranque offline, `/diagnostico` y `/desarrollo` `DEV`, `revoked`/`inactive`), la estructura de los pasos del wizard, limpieza de contraseñas, marcado de `welcomeStatus: "completed"`, ACL Tauri 2 de los 3 comandos nuevos y ausencia de `style={{...}}`. Actualizar `tests/ui/onboarding.test.mjs` (que asertaba el antiguo `<PracticeSetupForm` dentro de `AccessPage.tsx`) y `tests/ui/navigation.test.mjs` (`breadcrumbFor("/registro")` si aplica).

**Acceptance criteria:**
- [ ] `tests/ui/registration-wizard.test.mjs` cubre `AuthGate`, wizard titular/asistente, `welcomeStatus: "completed"` y ACL Tauri 2.
- [ ] `tests/ui/onboarding.test.mjs` y `tests/ui/navigation.test.mjs` pasan reflejando el wizard unificado sin perder cobertura sobre `NoActiveAccountState`.
- [ ] `pnpm test:ui` completo pasa al 100%.

**Verification:**
- [ ] Focused tests: `node --test tests/ui/registration-wizard.test.mjs tests/ui/onboarding.test.mjs tests/ui/navigation.test.mjs`
- [ ] Build or broader check: `pnpm test:ui`
- [ ] Manual check: Verificar que `onboarding.test.mjs` conserva los tests de `isNoActiveAccountError` y anclas `data-onboarding-target`.

**Dependencies:** T09

**Files likely touched:**
- `tests/ui/registration-wizard.test.mjs`
- `tests/ui/onboarding.test.mjs`
- `tests/ui/navigation.test.mjs`

**Estimated scope:** M

---

## T11: Verificación E2E contra API + Authentik vivos y compuerta completa

**Status:** Todo

**Description:** Ejecutar el recorrido extremo a extremo contra `nightingale-api` + Authentik reales (registro titular Pasos 1→5 → Agenda con servicio y horario; registro asistente → copiar UUID → invitación desde titular → aceptación → Agenda; `409` duplicado; cierre/reanudación tras Paso 1; arranque offline tras activar), documentar el nuevo flujo en `docs/technical/components/identity.md` y pasar la compuerta completa de calidad.

**Acceptance criteria:**
- [ ] El recorrido E2E titular y asistente (o su cobertura explícita si Docker no está disponible) queda documentado con evidencia real.
- [ ] `pnpm build`, `pnpm test:ui`, `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets --locked -- -D warnings` y `cargo test --workspace --locked` pasan en verde.
- [ ] `git diff --check` pasa sin errores y `docs/technical/components/identity.md` refleja los nuevos comandos y `AuthGate`.

**Verification:**
- [ ] Focused tests: `pnpm build; pnpm test:ui`
- [ ] Build or broader check: `cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo fmt --all -- --check && cargo clippy --workspace --all-targets --locked -- -D warnings && cargo test --workspace --locked'`
- [ ] Manual check: Recorrido visual completo en escritorio y ancho móvil (`390px`) en la app Tauri.

**Dependencies:** T10

**Files likely touched:**
- `docs/technical/components/identity.md`

**Estimated scope:** M

---

## C04: Aceptación final Escritorio y Móvil
- [ ] Compuerta automatizada completa en verde y verificación E2E documentada
- [ ] Revisión visual interactiva en escritorio y móvil completada por el usuario
- [ ] User review is complete
