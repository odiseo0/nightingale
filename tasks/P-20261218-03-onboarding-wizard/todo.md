# Task List: P-20261218-03-onboarding-wizard

**Plan:** [plan.md](plan.md)
**Updated:** 2026-12-18

## T01: Reservar y crear migración SQLite `0032_account_onboarding_preference.sql` y actualizar pruebas de esquema

**Status:** Done

**Description:** Crear `src-tauri/migrations/0032_account_onboarding_preference.sql` reconstruyendo `account_preferences` para ampliar su restricción a `CHECK (key IN ('theme', 'servicesShowInactive', 'hourFormat', 'onboardingState'))` preservando filas existentes, registrar `(32, '0032_account_onboarding_preference')` en `schema_migrations` y `PRAGMA user_version = 32;`, añadir la entrada `32` en `MIGRATIONS` dentro de `src-tauri/src/platform/sqlite/mod.rs` y actualizar las aserciones `local_schema_version: 31` → `32` en `src-tauri/src/tests/components/identity/activation_tests.rs` (líneas 603 y 896) y `src-tauri/src/tests/components/sync/coordinator_tests.rs` (línea 656).

**Acceptance criteria:**
- [x] `platform::sqlite::open` aplica la migración `0032` sobre bases nuevas y bases previas en `user_version <= 31`, conservando filas de `theme`, `servicesShowInactive` y `hourFormat` y aceptando `'onboardingState'`.
- [x] `PRAGMA user_version` resulta `32` y `PRAGMA integrity_check` devuelve `ok`.
- [x] Todas las pruebas de `platform::sqlite`, `activation_tests`, `coordinator_tests`, `appointments::repository_tests`, `scheduling::repository_tests`, `native_login_tests` y `core_persistence` pasan con versión `32`.

**Verification:**
- [x] Focused tests: `cargo test --lib --locked platform::sqlite` -> `26 passed; 0 failed`.
- [x] Build or broader check: `cargo test --workspace --locked` -> `573` lib + `5` `core_persistence` + `1` doctest passed (`9` ignored).
- [x] Manual check: Inspeccionado `0032_account_onboarding_preference.sql` confirmando `CHECK (key IN ('theme', 'servicesShowInactive', 'hourFormat', 'onboardingState'))`.

**Dependencies:** None

**Files likely touched:**
- `src-tauri/migrations/0032_account_onboarding_preference.sql`
- `src-tauri/src/platform/sqlite/mod.rs`
- `src-tauri/src/tests/components/identity/activation_tests.rs`
- `src-tauri/src/tests/components/sync/coordinator_tests.rs`

**Estimated scope:** S

---

## T02: Definir modelo tipado `OnboardingState` en `account::domain` y pruebas unitarias

**Status:** Done

**Description:** Añadir en `src-tauri/src/components/account/domain.rs` los tipos `Copy` `OnboardingWelcomeStatus` (`Pending | Completed | Dismissed`), `OnboardingToursCompleted` (6 campos booleanos: `agenda`, `patients`, `clinical`, `inventory`, `vademecum`, `settings`), `OnboardingState` (`schema_version: u8`, `welcome_status`, `banner_dismissed`, `tours`), la variante `PreferenceKey::OnboardingState` (`"onboardingState"`) y `Preference::OnboardingState(OnboardingState)`, con validación estricta de `schema_version == 1`, deserialización con `deny_unknown_fields`, campo `onboarding_state` en `Preferences::default()` y actualización del literal `Preferences { ... }` en `domain::tests` (línea 461).

**Acceptance criteria:**
- [x] `OnboardingState::default()` inicializa `schema_version: 1`, `welcome_status: Pending`, `banner_dismissed: false` y todos los tours en `false`.
- [x] `OnboardingState` rechaza `schema_version != 1` y campos desconocidos sin aceptar texto arbitrario ni PII.
- [x] Pruebas unitarias en `account::domain::tests` cubren serialización, `Default`, aplicación en `Preferences` y rechazo de payloads inválidos.

**Verification:**
- [x] Focused tests: `cargo test --lib --locked components::account::domain` -> incluido en `24 passed; 0 failed` de `account`.
- [x] Build or broader check: `cargo test --workspace --locked` en verde.
- [x] Manual check: Verificado en `domain.rs` que `OnboardingState` es `Copy`, `deny_unknown_fields` y sin strings libres.

**Dependencies:** T01

**Files likely touched:**
- `src-tauri/src/components/account/domain.rs`

**Estimated scope:** S

---

## T03: Persistir `"onboardingState"` en `account_preferences` (SQLite) y exponerlo en los comandos IPC de `account`

**Status:** Done

**Description:** Integrar `"onboardingState"` en `read_preferences` y `set_preference` dentro de `src-tauri/src/components/account/adapters/outbound.rs` sobre `account_preferences` (sin escritura en `sync_outbox`), actualizar `PreferencesDto`, `PreferenceRequest` y la aserción de `PreferencesDto::from(Preferences::default())` (línea 861) en `src-tauri/src/components/account/adapters/inbound.rs` con validación estricta, y ampliar las pruebas de aislamiento y rechazo `PERMISSION_DENIED` en `inbound.rs` y `application.rs`.

**Acceptance criteria:**
- [x] `account_get_view`, `account_get_preferences` y `account_set_preference` leen y persisten `onboardingState` en SQLite aislados por `(account_id, user_id, device_id)`.
- [x] Cambiar `onboardingState` funciona sin conexión en una transacción `TransactionBehavior::Immediate`, sobrevive reinicios y falla con `PERMISSION_DENIED` si el acceso está revocado o inactivo.
- [x] `PreferenceRequest` rechaza `schemaVersion != 1`, tipos incorrectos o campos desconocidos antes de escribir en SQLite.

**Verification:**
- [x] Focused tests: `cargo test --lib --locked components::account` -> `24 passed; 0 failed`.
- [x] Build or broader check: `cargo clippy --workspace --all-targets --locked -- -D warnings && cargo test --workspace --locked` -> en verde (`0` warnings).
- [x] Manual check: Verificado en `onboarding_state_persists_scoped_offline_and_validates_payload` que `sync_outbox` permanece en `0` filas.

**Dependencies:** T02

**Files likely touched:**
- `src-tauri/src/components/account/adapters/outbound.rs`
- `src-tauri/src/components/account/adapters/inbound.rs`
- `src-tauri/src/components/account/application.rs`

**Estimated scope:** M

---

## T04: Exponer `OnboardingState` en `account.ts`, crear catálogo puro, `readiness` offline y pruebas base en `tests/ui/onboarding.test.mjs`

**Status:** Done

**Description:** Añadir los tipos `OnboardingWelcomeStatus`, `OnboardingTourId`, `OnboardingToursCompleted` y `OnboardingState` más el caso `"onboardingState"` de `setPreference` en `src/shared/api/account.ts`; crear `src/features/onboarding/catalog.ts` con `import type` puros (sin imports runtime de Tauri) definiendo pasos del wizard, 5 tours de ruta fija (`agenda`, `patients`, `inventory`, `vademecum`, `settings`) y 1 tour contextual `clinical` (`routePattern` sobre ficha abierta, nunca ruta inventada) filtrados por `viewerRole`, `canManage`, `ClinicalPermissions`, `InventoryPermissions` y `enabledSpecialtyModules`; crear `src/features/onboarding/readiness.ts` con `evaluateSetupReadiness(snapshot)` pura y `loadSetupReadiness()` usando exclusivamente consultas SQLite locales (`getAccountView`, `getBookingContext`, `listRules`); y crear la base de `tests/ui/onboarding.test.mjs` cubriendo catálogo por rol/permisos y `evaluateSetupReadiness`.

**Acceptance criteria:**
- [x] `catalog.ts` y `evaluateSetupReadiness` son importables directamente en Node 24, distinguen tours fijos vs. `clinical` contextual y filtran sin inferir rol por `canManage`.
- [x] `readiness.ts` deriva los 4 ítems reales de setup y el estado informativo de recordatorios (`policy.remindersEnabled`) sin invocar comandos online-only ni crear datos ficticios.
- [x] `tests/ui/onboarding.test.mjs` valida matriz `owner` vs. `assistant` (clínica, inventario, especialidades) y `evaluateSetupReadiness`.

**Verification:**
- [x] Focused tests: `node --test tests/ui/onboarding.test.mjs` -> `4 passed; 0 failed`.
- [x] Build or broader check: `pnpm build && pnpm test:ui` -> `208 passed; 0 failed`.
- [x] Manual check: Verificado en `catalog.ts` y `readiness.ts` uso exclusivo de `import type` arriba y cero llamadas online-only.

**Dependencies:** T03

**Files likely touched:**
- `src/shared/api/account.ts`
- `src/features/onboarding/catalog.ts`
- `src/features/onboarding/readiness.ts`
- `tests/ui/onboarding.test.mjs`

**Estimated scope:** M

---

## C01: Después de T01-T04
- [x] Focused and full tests pass (`cargo test --workspace --locked`, `pnpm build`, `pnpm test:ui`)
- [x] The application builds
- [x] SQLite migration `0032`, Rust IPC persistence, scope isolation, offline readiness, and pure permission-filtered catalog work
- [~] User review is pending (ejecución autorizada vía `/goal`)

---

## T05: Implementar `OnboardingContext`, estilos en `onboarding.css` + `App.css` + `print.css` y actualizar `ui-hardening.test.mjs`

**Status:** Done

**Description:** Crear `src/features/onboarding/OnboardingContext.tsx` recibiendo `accountScreen`, `signedIn`, `accessStatus`, `canReadInventory` y `onPreferencesChange` desde `AppLayout` (actualizando `accountScreen.preferences` al completar `setPreference` sin duplicar IPC), consultando `getClinicalAccess()` una sola vez por cuenta/sesión, coordinando `idle | wizard | tour` y pausando ante `<dialog open>` o pérdida de acceso activo; crear `src/styles/onboarding.css` con variables de `src/styles/tokens.css` (escala `var(--type-*)`, `tabular-nums`, `max-inline-size: 60ch`, transiciones ≤ 200 ms y `@media (prefers-reduced-motion: reduce)` acotado a `.onboarding-*` sin `animation-duration: 0.01ms !important`); importarlo en `src/App.css` antes de `responsive.css` y `print.css`; ocultar `.onboarding-banner`, `.onboarding-spotlight` y `.onboarding-popover` en `src/styles/print.css`; y actualizar `imports.length` (`15` → `16`) en `tests/ui/ui-hardening.test.mjs`.

**Acceptance criteria:**
- [x] `OnboardingProvider` expone acciones tipadas persistidas en SQLite vía `setPreference`, sincroniza inmediatamente `AppLayout` vía `onPreferencesChange` y no renderiza nada si `!signedIn || accessStatus !== "active"`.
- [x] `src/styles/onboarding.css`, `src/App.css` y `src/styles/print.css` cumplen todas las guardas de `architecture-and-design-rules.test.mjs`, `navigation.test.mjs` (`@media print` al final) y `ui-hardening.test.mjs` (16 imports y sin `animation-duration: 0.01ms !important`).
- [x] Si usa `<CircleNotch />`, incluye la clase `spin`.

**Verification:**
- [x] Focused tests: `node --test tests/ui/architecture-and-design-rules.test.mjs tests/ui/navigation.test.mjs tests/ui/ui-hardening.test.mjs`
- [x] Build or broader check: `pnpm build && pnpm test:ui`
- [~] Manual check: Confirmar orden de `@import` en `src/App.css`, tokens exclusivos en `src/styles/onboarding.css` y lectura acotada a `60ch` (verificado en archivos y pruebas automatizadas; revisión visual en ventana GUI pendiente del usuario).

**Dependencies:** T04

**Files likely touched:**
- `src/features/onboarding/OnboardingContext.tsx`
- `src/styles/onboarding.css`
- `src/App.css`
- `src/styles/print.css`
- `tests/ui/ui-hardening.test.mjs`

**Estimated scope:** M

---

## T06: Implementar `WelcomeWizardModal` con bienvenida breve y `SetupChecklist` offline para el titular

**Status:** Done

**Description:** Crear `src/features/onboarding/WelcomeWizardModal.tsx` sobre `src/components/primitives/Modal.tsx` (usando `initialFocusRef` y sin `autoFocus`) con 3 pasos para asistentes (bienvenida operativa, flujo local-first + «Por revisar» + `Ctrl+K`, y acceso directo a los mini-tours disponibles) y 4 pasos para el titular con `canManage` (añadiendo el paso de **Setup guiado de consulta** implementado en `src/features/onboarding/SetupChecklist.tsx` con estado real offline desde `readiness.ts` y enlaces directos a `/configuracion/*`).

**Acceptance criteria:**
- [x] El wizard muestra progreso claro (`Paso X de Y` en `tabular-nums`), usa `initialFocusRef` sin `autoFocus`, botones `Anterior`/`Siguiente`/`Omitir` y cierre sobrio con `CheckCircle` sin gamificación.
- [x] El paso de Setup del titular refleja datos locales reales de la consulta y oculta sus enlaces de configuración cuando el usuario no es `owner` con `canManage`.
- [x] Usa únicamente iconos `@phosphor-icons/react` de peso Regular en tamaños `14, 16, 18, 24` y cumple `DESIGN.md` y `DESIGN-RULES.md`.

**Verification:**
- [x] Focused tests: `node --test tests/ui/architecture-and-design-rules.test.mjs`
- [x] Build or broader check: `pnpm build && pnpm test:ui`
- [~] Manual check: Revisar el flujo del wizard tanto en perfil `owner` (`canManage: true`) como en `assistant`, verificando enlaces a `/configuracion/*` y retorno del foco al cerrar (pendiente de inspección interactiva en GUI).

**Dependencies:** T05

**Files likely touched:**
- `src/features/onboarding/WelcomeWizardModal.tsx`
- `src/features/onboarding/SetupChecklist.tsx`

**Estimated scope:** M

---

## T07: Implementar motor interactivo `SpotlightTour` con foco, teclado, `prefers-reduced-motion` y fallback móvil

**Status:** Done

**Description:** Crear `src/features/onboarding/SpotlightTour.tsx` para renderizar el spotlight no destructivo sobre el elemento `[data-onboarding-target="<id>"]`, calcular su posicionamiento mediante variables CSS aplicadas por `ref` (`--onboarding-target-*`, `--onboarding-popover-*`) sin `fontSize:` inline ni hexadecimales, anunciar pasos con `role="dialog"` y `aria-live="polite"`, soportar navegación por teclado (`Escape` para cerrar/pausar y botones visibles `Anterior`/`Siguiente`/`Finalizar`) y hacer fallback automático a tarjeta centrada cuando el elemento objetivo no exista o esté oculto (p. ej. en móvil).

**Acceptance criteria:**
- [x] Cuando `[data-onboarding-target]` es visible, el popover se posiciona vía variables CSS en `ref` sin salirse del viewport ni tapar el control destacado, respetando `prefers-reduced-motion: reduce`.
- [x] Cuando `[data-onboarding-target]` está oculto, ausente tras carga perezosa o fuera de soporte espacial, `SpotlightTour` degrada limpiamente a tarjeta centrada con indicación clara.
- [x] El spotlight no bloquea la app ante otro `<dialog open>` y devuelve el foco al elemento previo al cerrarse o finalizar.

**Verification:**
- [x] Focused tests: `node --test tests/ui/architecture-and-design-rules.test.mjs tests/ui/ui-hardening.test.mjs`
- [x] Build or broader check: `pnpm build && pnpm test:ui`
- [~] Manual check: Probar transición de pasos con teclado (`Tab`, `Enter`, `Escape`) en ancho desktop y móvil (`<= 44rem`) comprobando ausencia de desbordamientos (pendiente de prueba interactiva en GUI).

**Dependencies:** T05

**Files likely touched:**
- `src/features/onboarding/SpotlightTour.tsx`

**Estimated scope:** M

---

## C02: Después de T05-T07
- [x] Focused and full tests pass (`pnpm build`, `pnpm test:ui`)
- [x] The application builds
- [x] Wizard modal, owner offline setup checklist, and spotlight tour engine work with keyboard and responsive fallback
- [~] User review is complete (pendiente de revisión interactiva en GUI por el usuario)

---

## T08: Integrar `OnboardingProvider`, banner en Agenda, hub en Ayuda (`AppLayout`) y acceso en `AccessPage`

**Status:** Done

**Description:** Envolver el shell con `OnboardingProvider` dentro de `src/app/AppLayout.tsx` pasándole el estado ya cargado (`accountScreen`, `signedIn`, `accessStatus`, `canReadInventory`, `onPreferencesChange`) y montando `WelcomeWizardModal` y `SpotlightTour`; ampliar el modal **Ayuda** de `AppLayout.tsx` con la sección de guías interactivas (lanzar wizard, iniciar los tours de ruta fija permitidos, activar el tour contextual `clinical` solo cuando el usuario está en una ficha clínica o mostrar «Ir a Pacientes», y reiniciar progreso); crear `src/features/onboarding/OnboardingBanner.tsx` en `src/features/appointments/AgendaPage.tsx` (sin `role="tablist"`/`role="tab"`); y añadir un acceso discreto en `src/features/identity/AccessPage.tsx` conservando cero `style={{...}}` y las guardas `import.meta.env.DEV` en `/desarrollo`.

**Acceptance criteria:**
- [x] En el primer ingreso con `welcomeStatus === "pending"` y `!bannerDismissed`, Agenda muestra la invitación no bloqueante sin impedir crear citas ni navegar; al descartarla se persiste `bannerDismissed: true`.
- [x] El modal **Ayuda** permite abrir el wizard, lanzar tours fijos permitidos, iniciar `clinical` solo en contexto de ficha clínica real y reiniciar progreso sin colisión de modales ni `style={{...}}`.
- [x] `AccessPage.tsx` y `AppLayout.tsx` pasan todas las aserciones vigentes de `tests/ui/navigation.test.mjs`, `tests/ui/agenda-presentation.test.mjs` y `tests/ui/ui-hardening.test.mjs`.

**Verification:**
- [x] Focused tests: `node --test tests/ui/navigation.test.mjs tests/ui/agenda-presentation.test.mjs tests/ui/ui-hardening.test.mjs`
- [x] Build or broader check: `pnpm build && pnpm test:ui`
- [~] Manual check: Abrir Agenda en estado nuevo, descartar el banner, abrir Ayuda, lanzar el wizard y reiniciar el progreso comprobando persistencia tras recargar (pendiente de prueba interactiva en GUI).

**Dependencies:** T06, T07

**Files likely touched:**
- `src/app/AppLayout.tsx`
- `src/features/appointments/AgendaPage.tsx`
- `src/features/identity/AccessPage.tsx`
- `src/features/onboarding/OnboardingBanner.tsx`

**Estimated scope:** M

---

## T09: Añadir anclas `data-onboarding-target` y mini-tours en Shell, Agenda, Pacientes y Configuración

**Status:** Done

**Description:** Añadir los atributos estables `data-onboarding-target` sin alterar estilos, `style={{...}}`, `stack-list` ni roles en `src/app/AppLayout.tsx` (navegación, búsqueda `Ctrl+K` y Ayuda), `src/features/appointments/AgendaPage.tsx` (selector día/semana/mes, filtros y acción Nueva cita), `src/features/patients/PatientsPage.tsx` (búsqueda, registro de paciente y acceso a ficha) y `src/features/settings/SettingsLayout.tsx` (barra lateral de secciones de configuración), validando las paradas correspondientes en `catalog.ts`.

**Acceptance criteria:**
- [x] Todas las paradas definidas para `agenda`, `patients` y `settings` apuntan a `data-onboarding-target` reales en el DOM cuando el usuario tiene acceso a cada módulo.
- [x] Ninguna ancla altera la estructura visual, layout, `stack-list`, `role="group"` ni reglas verificadas por `tests/ui/navigation.test.mjs`, `tests/ui/agenda-presentation.test.mjs` o `tests/ui/week-layout.test.mjs`.
- [x] Cada mini-tour guía exclusivamente por controles existentes sin crear registros ni requerir salir de la sesión real.

**Verification:**
- [x] Focused tests: `node --test tests/ui/navigation.test.mjs tests/ui/agenda-presentation.test.mjs tests/ui/patients-directory.test.mjs`
- [x] Build or broader check: `pnpm build && pnpm test:ui`
- [~] Manual check: Ejecutar completos los mini-tours de Agenda, Pacientes y Configuración desde Ayuda comprobando cada parada sobre la UI real (correspondencia 1:1 verificada por pruebas; ejecución visual pendiente del usuario).

**Dependencies:** T08

**Files likely touched:**
- `src/app/AppLayout.tsx`
- `src/features/appointments/AgendaPage.tsx`
- `src/features/patients/PatientsPage.tsx`
- `src/features/settings/SettingsLayout.tsx`

**Estimated scope:** S

---

## T10: Añadir anclas `data-onboarding-target` y mini-tours en Registro clínico, Inventario y Vademecum

**Status:** Done

**Description:** Añadir atributos `data-onboarding-target` en `src/features/clinical/ClinicalRecordHeader.tsx` (acceso contextual al tour clínico, chip de seguridad/alergias y acciones de nota/encuentro cuando hay permiso de escritura), `src/features/clinical/ClinicalRecordPage.tsx` (añadiendo solo atributos mínimos para mantenerse estrictamente `< 1000` líneas: navegación de secciones clínicas permitidas, documentos imprimibles y bloques condicionales de especialidad como pediatría/odontología cuando `enabledSpecialtyModules` los active), `src/features/inventory/InventoryPage.tsx` (existencias/lotes FEFO, conteo rápido y reposición) y `src/features/vademecum/VademecumPage.tsx` (búsqueda de monografías y aviso de solo lectura separado de la ficha clínica).

**Acceptance criteria:**
- [x] El mini-tour contextual `clinical` solo se ofrece cuando existe al menos un permiso clínico de lectura, se inicia únicamente dentro de una ficha clínica real y oculta paradas de especialidades no activadas; `ClinicalRecordPage.tsx` permanece `< 1000` líneas.
- [x] El mini-tour de `inventory` solo se ofrece cuando `canRead` de inventario es verdadero; el de `vademecum` explica su carácter de catálogo en línea de solo lectura.
- [x] Ningún paso clínico expone datos de pacientes reales ni introduce lógica clínica automatizada.

**Verification:**
- [x] Focused tests: `node --test tests/ui/clinical-record.test.mjs tests/ui/inventory.test.mjs tests/ui/clinical-product.test.mjs tests/ui/ui-hardening.test.mjs`
- [x] Build or broader check: `pnpm build && pnpm test:ui`
- [~] Manual check: Ejecutar los mini-tours de Clínica (dentro de un paciente real, con y sin módulos de especialidad), Inventario y Vademecum verificando filtrado por permisos (filtrado y anclas verificados por pruebas; ejecución visual pendiente del usuario).

**Dependencies:** T08

**Files likely touched:**
- `src/features/clinical/ClinicalRecordPage.tsx`
- `src/features/clinical/ClinicalRecordHeader.tsx`
- `src/features/inventory/InventoryPage.tsx`
- `src/features/vademecum/VademecumPage.tsx`

**Estimated scope:** S

---

## T11: Ampliar `tests/ui/onboarding.test.mjs`, actualizar documentación y pasar la compuerta completa

**Status:** Done

**Description:** Ampliar `tests/ui/onboarding.test.mjs` para verificar automáticamente la coherencia 1:1 entre todos los `targetId` de `src/features/onboarding/catalog.ts` y los `data-onboarding-target` presentes en `src/` más las guardas finales de diseño y aislamiento; documentar el sistema híbrido en `docs/design-master-plan.md` y actualizar `docs/technical/components/account.md` (incluyendo migración `0032` y clave `onboardingState` en `account_preferences`); y ejecutar la compuerta completa del repositorio.

**Acceptance criteria:**
- [x] `tests/ui/onboarding.test.mjs` valida correspondencia 1:1 de anclas DOM, tours fijos vs. contextual, reglas de permisos por rol, `evaluateSetupReadiness` y cero violaciones de diseño o aislamiento clínico.
- [x] `docs/design-master-plan.md` y `docs/technical/components/account.md` reflejan con exactitud el flujo implementado, la migración `0032` y el contrato local de `onboardingState`.
- [x] `pnpm quality` (o sus pasos equivalentes en Windows MSVC) completa con cero errores ni warnings.

**Verification:**
- [x] Focused tests: `node --test tests/ui/onboarding.test.mjs`
- [x] Build or broader check: `pnpm build && pnpm test:ui && cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo fmt --all -- --check && cargo clippy --workspace --all-targets --locked -- -D warnings && cargo test --workspace --locked'`
- [x] Manual check (`git status` en `nightingale-api` verificado limpio; en SQLite solo `0032_account_onboarding_preference.sql`); [~] verificación interactiva en ventana Tauri normal y sin conexión pendiente del usuario.

**Dependencies:** T09, T10

**Files likely touched:**
- `tests/ui/onboarding.test.mjs`
- `docs/design-master-plan.md`
- `docs/technical/components/account.md`

**Estimated scope:** M

---

## C03: Después de T08-T11
- [x] Focused and full tests pass (`pnpm build`, `pnpm test:ui`, `cargo fmt --check`, `cargo clippy -- -D warnings`, `cargo test --workspace --locked`)
- [x] The application builds
- [~] Complete user paths work across owner/assistant roles, contextual clinical tour on real patient record, desktop/mobile viewports, and offline restart (verificación automatizada completa; recorrido visual en app Tauri pendiente de revisión del usuario)
- [~] User review is complete (pendiente del usuario)
