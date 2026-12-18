# P-20261218-03-onboarding-wizard: Onboarding Híbrido — Setup Guiado de Consulta y Mini-Tours Interactivos por Módulo

**Status:** Completed (verificación automatizada completa en verde; revisión visual interactiva en ventana Tauri pendiente del usuario)
**Created:** 2026-12-18
**Updated:** 2026-12-18
**Task list:** [todo.md](todo.md)
**Related plans:** [P-20261109-07-access-onboarding-ui](../P-20261109-07-access-onboarding-ui/plan.md) (Acceso y preparación), [P-20261109-17-shell-discovery-ui](../P-20261109-17-shell-discovery-ui/plan.md) (Búsqueda global y ayuda)

## Overview

Diseñar e implementar un sistema de onboarding **híbrido, local-first y no bloqueante** en Nightingale Desktop que enseñe a usar la aplicación a médicos titulares y asistentes según su rol y permisos reales, compuesto por tres capas:

1. **Invitación discreta al primer uso:** banner/tarjeta descartable en Agenda que invita a iniciar la guía rápida o el setup sin impedir operar ni bloquear la pantalla; relanzable y reiniciable en cualquier momento desde el modal **Ayuda** en `AppLayout.tsx` y accesible desde `AccessPage.tsx`.
2. **Wizard breve de bienvenida y puesta en marcha (3–4 pasos en modal):** explica el modelo operativo de Nightingale (trabajo local silencioso + «Por revisar» solo cuando hace falta decidir, y búsqueda rápida `Ctrl+K`) y, **exclusivamente para usuarios con rol `owner` y permiso `canManage`**, ofrece un checklist guiado de **Setup real de la consulta** derivado de datos locales en SQLite (`account`, `professionals`, `offers`, `rules` de horario y estado local de `policy.remindersEnabled`), con accesos directos a `/configuracion/cuenta`, `/configuracion/servicios`, `/configuracion/horarios`, `/configuracion/comunicaciones` y `/configuracion/permisos-clinicos`.
3. **Mini-tours interactivos por módulo (spotlight + popover anclado sobre la UI real):** recorridos breves de 3–5 paradas por superficie, divididos explícitamente en:
   - **5 tours de ruta fija** navegables directamente: `agenda` (`/agenda`), `patients` (`/pacientes`), `inventory` (`/inventario`), `vademecum` (`/vademecum`) y `settings` (`/configuracion/cuenta`).
   - **1 tour contextual (`clinical`):** sujeto a `routePattern: /^\/paciente\/[^/]+\/clinica/`, porque `/paciente/:patientId/clinica` requiere un `:patientId` real; el onboarding nunca inventa pacientes ficticios ni abre una ficha arbitraria desde Ayuda. Si el usuario ya está en una ficha clínica, Ayuda (y un acceso contextual en `ClinicalRecordHeader.tsx`) permite iniciarlo de inmediato; en otra pantalla, Ayuda indica «Disponible al abrir el registro clínico de un paciente» con acceso «Ir a Pacientes».
   - Todos los tours y pasos se filtran dinámicamente por `viewerRole`, `canManage`, `ClinicalPermissions`, `InventoryPermissions` y `enabledSpecialtyModules` (pediatría, odontología, etc.), sin crear datos ficticios ni ensuciar pacientes, citas o historia clínica.

Decisiones confirmadas por el usuario el 2026-12-18: enfoque híbrido (setup titular + tour por rol/permisos), activación no bloqueante y relanzable en Ayuda, formato wizard breve + mini-tours spotlight sobre la UI real, y persistencia local en SQLite dentro de `account_preferences` (sin tocar `nightingale-api`).

## Source of Truth

- [AGENTS.md](../../AGENTS.md), [tasks/README.md](../README.md) (comprobaciones de arquitectura §§94–111), [docs/master-plan.md](../../docs/master-plan.md) y [docs/design-master-plan.md](../../docs/design-master-plan.md) (§9.1: *«No se impondrá un tutorial antes de operar. Las acciones de configuración se limitarán al permiso disponible»*).
- [DESIGN.md](../../DESIGN.md), [DESIGN-RULES.md](../../DESIGN-RULES.md), [laws-of-ux/SKILL.md](../../.agents/laws-of-ux/SKILL.md) (y [ux-patterns.md](../../.agents/laws-of-ux/references/ux-patterns.md)), y guardas de UI en [tests/ui/architecture-and-design-rules.test.mjs](../../tests/ui/architecture-and-design-rules.test.mjs), [tests/ui/navigation.test.mjs](../../tests/ui/navigation.test.mjs), [tests/ui/agenda-presentation.test.mjs](../../tests/ui/agenda-presentation.test.mjs) y [tests/ui/ui-hardening.test.mjs](../../tests/ui/ui-hardening.test.mjs).
- Código actual verificado:
  - SQLite y migraciones: `src-tauri/migrations/0005_account.sql`, `src-tauri/migrations/0015_account_communications_policy.sql`, `src-tauri/src/platform/sqlite/mod.rs` (última migración `31`: `0031_service_prices`), `src-tauri/src/tests/components/identity/activation_tests.rs`, `src-tauri/src/tests/components/sync/coordinator_tests.rs`.
  - Rust `account`: `src-tauri/src/components/account/domain.rs`, `application.rs`, `adapters/outbound.rs` (tabla SQLite `account_preferences`), `adapters/inbound.rs` (`account_get_view`, `account_get_preferences`, `account_set_preference`).
  - Frontend: `src/shared/api/account.ts`, `src/app/AppLayout.tsx`, `src/app/navigation.ts`, `src/components/primitives/Modal.tsx`, `src/features/identity/AccessPage.tsx`, `src/features/appointments/AgendaPage.tsx`, `src/features/patients/PatientsPage.tsx`, `src/features/clinical/ClinicalRecordPage.tsx`, `src/features/clinical/ClinicalRecordHeader.tsx`, `src/features/inventory/InventoryPage.tsx`, `src/features/vademecum/VademecumPage.tsx`, `src/features/settings/SettingsLayout.tsx`, `src/styles/tokens.css`, `src/styles/print.css`, `src/App.css`.

## Architecture Decisions

- **Propietario en `account` con migración SQLite `0032`:** el estado de onboarding pertenece al componente `account` (`src-tauri/src/components/account/`) y reutiliza la tabla `account_preferences (account_id, user_id, device_id, key, value, updated_at)`. Dado que `0015_account_communications_policy.sql` impone `CHECK (key IN ('theme', 'servicesShowInactive', 'hourFormat'))`, se reserva explícitamente la migración **`0032_account_onboarding_preference.sql`** en `src-tauri/src/platform/sqlite/mod.rs` para ampliar el `CHECK` a `('theme', 'servicesShowInactive', 'hourFormat', 'onboardingState')`, preservando filas existentes y actualizando `PRAGMA user_version = 32` junto a las pruebas que asertan `local_schema_version: 32`.
- **Esquema estricto y acotado en Rust (`domain.rs`):** `OnboardingState` (`Copy`, `PartialEq`, `Eq`, `Serialize`, `Deserialize`) con `schema_version: u8` (`1`), `welcome_status: OnboardingWelcomeStatus` (`Pending | Completed | Dismissed`), `banner_dismissed: bool` y `tours: OnboardingToursCompleted` con 6 campos booleanos explícitos (`agenda`, `patients`, `clinical`, `inventory`, `vademecum`, `settings`). Se prohíben mapas libres o texto arbitrario para evitar PII o crecimiento no acotado.
- **Reutilización de interfaz IPC y sincronización de estado en `AppLayout.tsx`:** se conservan `account_get_view`, `account_get_preferences` y `account_set_preference` (`inbound.rs` con `deny_unknown_fields` y validación de esquema), añadiendo el campo tipado `onboardingState` en `PreferencesDto` y `src/shared/api/account.ts`. En frontend, `OnboardingProvider` recibe `accountScreen`, `signedIn`, `accessStatus`, `canReadInventory` y el callback `onPreferencesChange: (prefs: Preferences) => void` desde `AppLayout.tsx` (actualizando `accountScreen.preferences` inmediatamente tras `setPreference` sin duplicar `account_get_view` o `identity_get_status` en cada navegación), y consulta `getClinicalAccess()` una única vez por cambio de cuenta o sesión.
- **Módulos puros importables en Node 24 y setup real 100% offline:** `src/features/onboarding/catalog.ts` utiliza únicamente `import type` hacia `src/shared/api/*` (cero dependencias runtime de Tauri) y `src/features/onboarding/readiness.ts` separa la función pura `evaluateSetupReadiness(snapshot)` del cargador `loadSetupReadiness()`, permitiendo ejecutar pruebas reales con `node --test` desde `T04`. `readiness.ts` **no invoca** `account_list_members` ni `account_list_invitations` (online-only); evalúa 4 pasos 100% locales en SQLite (`getAccountView()`, `getBookingContext()` para profesionales y ofertas activas, y `listRules()`) más un 5.º bloque informativo local con `account.policy.remindersEnabled` y enlaces directos a `/configuracion/comunicaciones` y `/configuracion/permisos-clinicos`.
- **Autorización y filtrado de permisos sin inferencias:** nunca inferir el rol desde `canManage`; usar explícitamente `viewerRole` (`owner` | `assistant`), `canManage`, `getClinicalAccess()` (`ClinicalPermissions`), `getInventoryAccess()` (`InventoryPermissions`) y `account.enabledSpecialtyModules`.
- **Cero datos ficticios y sincronización silenciosa:** el onboarding nunca crea registros de prueba ni lee o exhibe datos reales de pacientes o registros clínicos; explica la sincronización local-first acorde a `DESIGN-RULES.md` («Cambios guardados en este equipo; si algo requiere decisión aparecerá en Por revisar»).
- **Leyes de UX y guardas estrictas de UI/CSS (`ui-hardening.test.mjs`, `navigation.test.mjs`, `architecture-and-design-rules.test.mjs`):**
  - *Paradox of the Active User* y *Hick's Law* (no bloqueante, filtrado por rol y permisos), *Chunking* y *Cognitive Load* (wizard ≤ 4 pasos; mini-tours de 3–5 paradas), *Goal-Gradient* y *Zeigarnik* (progreso explícito `Paso X de Y` en `tabular-nums` + checklist real de setup), *Peak-End Rule* (cierre sobrio con `CheckCircle` y siguiente acción clara, sin gamificación), y *Doherty Threshold* (transiciones ≤ 200 ms).
  - `@import "./styles/onboarding.css";` va en `src/App.css` **antes** de `responsive.css` y `print.css` (actualizando la cuenta explícita en `tests/ui/ui-hardening.test.mjs` de `15` a `16` módulos importados y conservando `@media print` al final); las reglas `@media print` para ocultar `.onboarding-banner`, `.onboarding-spotlight` y `.onboarding-popover` van en `src/styles/print.css`.
  - En `src/styles/onboarding.css`, `@media (prefers-reduced-motion: reduce)` desactiva transiciones y animaciones únicamente en `.onboarding-*` sin usar `animation-duration: 0.01ms !important`; cualquier `<CircleNotch />` incluye la clase `spin`; y `src/features/clinical/ClinicalRecordPage.tsx` (actualmente 934 líneas) recibe solo atributos `data-onboarding-target` mínimos para mantenerse por debajo del límite de `1000` líneas.
  - Cero `style={{...}}` en `AppLayout.tsx` y `AccessPage.tsx`; usar `initialFocusRef` y cero `autoFocus` en `WelcomeWizardModal.tsx`; conservar guardas `import.meta.env.DEV` en `/desarrollo` dentro de `AccessPage.tsx`; sin `role="tablist"` ni `role="tab"` en `AgendaPage.tsx`; y en `SpotlightTour.tsx` posicionar con propiedades CSS personalizadas vía `ref` (`--onboarding-target-*` / `--onboarding-popover-*`), sin `fontSize:` inline ni hexadecimales fuera de `:root`.
- **Contenedores accesibles y fallback móvil:** el wizard reutiliza `Modal.tsx` (`<dialog>` nativo con retorno de foco); el spotlight usa `role="dialog"`, `aria-live="polite"`, cierre con `Escape`, controles visibles `Anterior`/`Siguiente`/`Omitir` y fallback automático a tarjeta centrada si el elemento `[data-onboarding-target]` no está visible en el viewport (p. ej. menú colapsado en móvil) o si existe otro `<dialog open>` abierto.

## Architecture Checks (`tasks/README.md` §§94–111)

- **Component owner, native Rust use case, local SQLite data & public interface:**
  - Propietario: `account` (`src-tauri/src/components/account/`), con migración de plataforma `0032_account_onboarding_preference.sql` en `src-tauri/src/platform/sqlite/mod.rs`.
  - Casos de uso nativos: `application::get_account_view`, `application::get_preferences` y `application::set_preference` operando en una única transacción `TransactionBehavior::Immediate` sobre `account_preferences` sin encolar operaciones en `sync_outbox`.
  - Aislamiento por ámbito: cada lectura y escritura filtra por `(account_id, user_id, device_id)` y exige `require_access(access)`; un acceso revocado o inactivo falla con `PERMISSION_DENIED` y oculta toda superficie de onboarding en UI.
- **Offline guarantees & online-only boundary:**
  - **Sin conexión (offline):** consultar `onboardingState`, leer `readiness.ts`, descartar el banner, completar o reiniciar el wizard y recorrer todos los mini-tours funcionan al 100% sin red y sobreviven reinicios de la aplicación.
  - **Solo en línea (online-only):** las mutaciones reales de configuración en `/configuracion/*` a las que enlaza el Setup del titular siguen sometidas a sus flujos online-only existentes; el onboarding no simula ni promete éxito remoto sin conexión.
- **Cloud owner & dependency:**
  - Cero cambios en `nightingale-api`, PostgreSQL, Nightingale Patient Hub o `docs/contracts/api-v1/`.
- **No-connection, failed storage & UI collision checks:**
  - Verificar explícitamente: migración incremental desde `user_version <= 31` hacia `32` preservando preferencias previas; persistencia y tours offline tras reinicio; rechazo `PERMISSION_DENIED` ante acceso revocado/inactivo; rechazo de `schemaVersion` inválido o campos desconocidos; tour `clinical` restringido al contexto de ficha abierta sin inventar pacientes; ancla DOM ausente/oculta en viewport estrecho (`fallback` centrado); y coordinación sin colisiones con `CommandPalette`, `BookingForm` y modal `Ayuda`. Quedan fuera de este plan pruebas remotas contra `nightingale-api` o Patient Hub.

## Dependency Order

```text
T01 (Migración SQLite 0032 + registro sqlite/mod.rs + local_schema_version 32 en tests)
  └──► T02 (Dominio Rust OnboardingState en account::domain)
         └──► T03 (Persistencia SQLite account_preferences + IPC inbound/outbound/application)
                └──► T04 (API TS account.ts + catálogo puro + readiness offline + pruebas base onboarding.test.mjs)
                       └──► C01 (Migración, capa Rust, aislamiento y catálogo puro en verde)
                              └──► T05 (OnboardingContext + onboarding.css + App.css + print.css + ui-hardening.test.mjs)
                                     ├──► T06 (WelcomeWizardModal + SetupChecklist offline)
                                     └──► T07 (SpotlightTour engine accesible y responsivo)
                                            └──► C02 (Wizard, setup y motor spotlight verificados)
                                                   └──► T08 (Integración en AppLayout/Ayuda, banner en Agenda y acceso en AccessPage)
                                                          ├──► T09 (Anclas data-onboarding-target: shell, Agenda, Pacientes, Configuración)
                                                          └──► T10 (Anclas data-onboarding-target: Clínica/Header, Inventario, Vademecum)
                                                                 └──► T11 (Ampliar onboarding.test.mjs + docs + compuerta completa)
                                                                        └──► C03 (Aceptación final y validación manual)
```

**Contratos compartidos fijados antes del paralelismo:**
- `T01`–`T04` congelan el esquema SQLite (`version = 32`), el contrato JSON de `onboardingState`, los valores de `OnboardingTourId` (`"agenda" | "patients" | "clinical" | "inventory" | "vademecum" | "settings"`), la distinción `route` vs `routePattern` (`clinical` contextual) y el catálogo de anclas `[data-onboarding-target]`, habilitando que `T06` y `T07` avancen en paralelo tras `T05`, y `T09` y `T10` tras `T08`.

## Task List

### Phase 1: Migración SQLite, Persistencia Rust y Catálogo por Rol/Permisos
- [x] T01: Reservar y crear migración SQLite `0032_account_onboarding_preference.sql` y actualizar pruebas de esquema
- [x] T02: Definir modelo tipado `OnboardingState` en `account::domain` y pruebas unitarias
- [x] T03: Persistir `"onboardingState"` en `account_preferences` (SQLite) y exponerlo en los comandos IPC de `account`
- [x] T04: Exponer `OnboardingState` en `account.ts`, crear catálogo puro, `readiness` offline y pruebas base en `tests/ui/onboarding.test.mjs`

### C01: Después de T01-T04
- [x] Migración `0032`, pruebas `platform::sqlite` (`26 passed`), pruebas de `account` en Rust (`24 passed`), `tests/ui/onboarding.test.mjs` y compilación TypeScript en verde.
- [x] Verificado aislamiento por `(account_id, user_id, device_id)`, rechazo con `PERMISSION_DENIED` si el acceso no está activo y cero uso de `sync_outbox`.
- [~] Revisión visual del usuario pendiente (autorizado por `/goal`).

### Phase 2: Contexto de Onboarding, Estilos, Wizard de Bienvenida/Setup y Motor Spotlight
- [x] T05: Implementar `OnboardingContext`, estilos en `onboarding.css` + `App.css` + `print.css` y actualizar `ui-hardening.test.mjs`
- [x] T06: Implementar `WelcomeWizardModal` con bienvenida breve y `SetupChecklist` offline para el titular
- [x] T07: Implementar motor interactivo `SpotlightTour` con foco, teclado, `prefers-reduced-motion` y fallback móvil

### C02: Después de T05-T07
- [x] Wizard, checklist real de setup y motor spotlight pasan `pnpm build` y `pnpm test:ui` (reglas de `DESIGN.md`, `DESIGN-RULES.md`, `navigation.test.mjs`, `ui-hardening.test.mjs` y `print.css`).
- [x] Verificado estáticamente manejo de foco (`initialFocusRef` sin `autoFocus`), `Escape`, `prefers-reduced-motion: reduce` y fallback cuando falta el ancla DOM.
- [~] Revisión visual del usuario pendiente (autorizado por `/goal`).

### Phase 3: Integración en Shell/Ayuda, Anclas por Módulo y Validación Integral
- [x] T08: Integrar `OnboardingProvider`, banner en Agenda, hub en Ayuda (`AppLayout`) y acceso en `AccessPage`
- [x] T09: Añadir anclas `data-onboarding-target` y mini-tours en Shell, Agenda, Pacientes y Configuración
- [x] T10: Añadir anclas `data-onboarding-target` y mini-tours en Registro clínico, Inventario y Vademecum
- [x] T11: Ampliar `tests/ui/onboarding.test.mjs`, actualizar documentación y pasar la compuerta completa

### C03: Después de T08-T11
- [x] Compuerta completa en verde (`pnpm build`, `pnpm test:ui` `208/208`, `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets --locked -- -D warnings`, `cargo test --workspace --locked`: `573` unit tests + `5` `core_persistence` + `1` doctest).
- [~] Recorrido manual interactivo en ventana Tauri (roles `owner`/`assistant`, `clinical` contextual, viewport desktop/móvil y reinicio offline) pendiente de revisión manual del usuario.
- [~] Aceptación final del usuario pendiente.

## Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Bloquear el primer acceso violando `docs/design-master-plan.md` §9.1 | High | Activación mediante invitación descartable no bloqueante en Agenda; nunca impedir abrir Agenda ni crear citas. |
| Rechazo SQLite `CHECK (key IN (...))` en `account_preferences` o fallo de migración | High | Migración explícita `0032_account_onboarding_preference.sql` reconstruyendo el `CHECK` de `account_preferences` y actualizando `local_schema_version = 32` en pruebas. |
| Tour `clinical` sin `:patientId` o filtración de módulos sin permiso (o inferir rol por `canManage`) | High | `clinical` es contextual (`routePattern` sobre ficha ya abierta, nunca inventa pacientes); filtrado centralizado en `catalog.ts` con `viewerRole`, `canManage`, `getClinicalAccess()`, `getInventoryAccess()` y `enabledSpecialtyModules`. |
| Llamadas online-only, estado desincronizado o IPC duplicado en `readiness.ts` / `OnboardingContext` | Medium | `readiness.ts` usa solo lecturas SQLite locales; `OnboardingProvider` reutiliza estado de `AppLayout` y notifica vía `onPreferencesChange` al guardar `setPreference`. |
| Anclas DOM rotas por `React.lazy`, rutas dinámicas o elementos ocultos en móvil | Medium | Atributo estable `data-onboarding-target`, espera breve de montaje tras navegar y fallback automático a tarjeta centrada accesible si no hay rectángulo visible. |
| Violación de guardas de `ui-hardening.test.mjs`, `navigation.test.mjs` o `architecture-and-design-rules.test.mjs` | Medium | Actualizar `imports.length === 16` en `ui-hardening.test.mjs`, `@import` antes de `responsive.css`/`print.css`, evitar `animation-duration: 0.01ms !important`, mantener `ClinicalRecordPage.tsx` `< 1000` líneas, `initialFocusRef` en modales y cero `style={{...}}` en `AppLayout`/`AccessPage`. |

## Open Questions

- Ninguna bloqueante para aprobar este plan: todas las decisiones de alcance, activación, formato y persistencia local fueron confirmadas por el usuario el 2026-12-18. Como mejora futura fuera de alcance queda evaluar sincronización opcional del progreso entre dispositivos vía `nightingale-api`.
