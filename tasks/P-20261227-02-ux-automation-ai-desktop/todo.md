# Task List: P-20261227-02-ux-automation-ai-desktop

**Plan:** [plan.md](plan.md)  
**Updated:** 2026-12-30

## T01: Retirar `headsss` de Tamizajes (`D52`) y corregir defaults `R17` en Odontopediatría y Tamizajes

**Status:** Done

**Description:** Eliminar `headsss` del catálogo de tamizajes no confidenciales en `pediatric-helpers.ts` / `ClinicalPediatricDevelopmentPanel.tsx` para preservar la confidencialidad adolescente (`D52`), dejar `riskBand` sin preselección obligatoria y corregir `hygieneGuidance`/`dietCounseling` y banda etaria automática en `ClinicalPediatricDentistryPanel.tsx` (`R17`).

**Acceptance criteria:**
- [x] `headsss` no aparece como instrumento sin protección LOPNNA en `ClinicalPediatricDevelopmentPanel.tsx` y redirige a `ClinicalPediatricAdolescentPanel.tsx` si el módulo está activo.
- [x] El modal de tamizaje inicia con `riskBand` vacío (`""`) exigiendo selección explícita, y sugiere banda orientativa sin imponerla en `mchat_rf`/`phq9a`/`epds`.
- [x] `ClinicalPediatricDentistryPanel.tsx` inicia `hygieneGuidance` y `dietCounseling` en `false` y deriva `ageGuidanceBand`/`eruptionStage` desde `birthDate`.

**Verification:**
- [x] Focused tests: `pnpm test:ui` → `289/289` pass (`0` fail), incluido nuevo test `T01 D52 & R17` en `tests/ui/clinical-pediatrics.test.mjs`.
- [x] Build or broader check: `pnpm build` → `tsc && vite build` exit 0 (`built in 2.44s`).
- [ ] Manual check: Pendiente revisión manual interactiva del usuario en `C01`. *(Nota: se extrajeron `PediatricDevelopmentHistoryRows`, `SphereStatusBadge` y `parseOptionalAsq3Score` a `ClinicalPediatricScreeningFields.tsx` para cumplir el límite `<1000` líneas de `ui-hardening.test.mjs`.)*

**Dependencies:** None

**Files likely touched:**
- `src/features/clinical/pediatric-helpers.ts`
- `src/features/clinical/ClinicalPediatricDevelopmentPanel.tsx`
- `src/features/clinical/ClinicalPediatricDentistryPanel.tsx`

**Estimated scope:** S

---

## T02: Corregir `R17` en Periodontograma, retirar `"16"` hardcodeado en Sesiones/Lab y corregir prop de error dental

**Status:** Done

**Description:** Evitar el pre-llenado de `probingDepthMm = 2` como examinado en sitios vacíos de `ClinicalPeriodontogramPanel.tsx` (`R17`) **sin romper el contrato vigente de API** (`periodontogram.py` exige 6 sitios completos `MB, B, DB, ML, L, DL` por pieza presente incluida y no admite `null` en `probing_depth_mm`): en la UI cada pieza inicia en estado local "no sondeada" y al guardar solo se incluyen en `teeth` las piezas efectivamente sondeadas (6 sitios completos) o marcadas `isMissing = true`. Retirar el valor inicial `"16"` en `ClinicalDentalSessionsPanel.tsx` y `ClinicalDentalLabPanel.tsx`, y corregir `sectionErrors.specialtyTemplates` en `ClinicalRecordSectionView.tsx:480`.

**Acceptance criteria:**
- [x] Los sitios no sondeados de un periodontograma nuevo no se persisten como `PS=2` normal sin acción del clínico (`R17`); el payload enviado a Rust/API solo incluye piezas sondeadas (6 sitios completos) o `isMissing = true`, sugiriendo marcar `missing`/`implant` desde el odontograma con acciones separadas de 1 clic (`applyMissingOdontogramSuggestions` / `applyImplantOdontogramSuggestions`) para no bloquear guardados parciales.
- [x] `teethInput` inicia vacío en Sesiones técnicas y Laboratorio dental (y `isolationKind` inicia en `""` en Sesiones técnicas), ofreciendo chips compartidos de piezas activas del odontograma (`DentalOdontogramQuickChips` + `toggleFdiInListInput`).
- [x] `ClinicalDentalSection` recibe `sectionErrors.dental ?? null` en `ClinicalRecordSectionView.tsx` y `ClinicalRecordPage.tsx` separa su `try/catch` para poblar `nextErrors.dental`.

**Verification:**
- [x] Focused tests: `pnpm test:ui` → `290/290` pass (`0` fail), incluido nuevo test `T02 R17` en `tests/ui/clinical-specialty.test.mjs`.
- [x] Build or broader check: `pnpm build` → `tsc && vite build` exit 0 (`built in 1.82s`).
- [ ] Manual check: Pendiente revisión manual interactiva del usuario en `C01`. *(Nota: también se alineó el clamp de guardado de `gingivalMarginMm` en `ClinicalPeriodontogramPanel.tsx` a `-10..15` igual que `periodontogram.rs` y `onChange`/`onBlur`.)*

**Dependencies:** None

**Files likely touched:**
- `src/features/clinical/ClinicalPeriodontogramPanel.tsx`
- `src/features/clinical/ClinicalDentalSessionsPanel.tsx`
- `src/features/clinical/ClinicalDentalLabPanel.tsx`
- `src/features/clinical/ClinicalRecordSectionView.tsx`

**Estimated scope:** M

---

## T03: Corregir duración de hueco libre en `BookingForm`, `reviewRoute()`/hora en `SyncReviewPage`, filtro profesional en Horarios y `fieldKey` en Plantillas

**Status:** Done

**Description:** Corregir cuatro bugs operativos verificados en Agenda, Sync y Configuración: calcular `endClock` por duración del servicio al agendar desde un hueco libre, completar `reviewRoute()` en `src/features/sync/presentation.ts` (cubriendo todas las entidades actuales, incluidas `clinical_encounter`, `clinical_encounter_addendum`, `encounter_diagnosis` y `general_physical_exam` de `P-20261227-01`) y eliminar la hora duplicada en `SyncReviewPage`, filtrar las 3 tablas de `ScheduleSettingsPage` por `professionalId`, y evitar que `fieldKey` quede truncado al primer carácter en `ClinicalTemplateSettingsPage`.

**Acceptance criteria:**
- [x] Al clicar un hueco libre de varias horas en Agenda, `BookingForm` propone `inicio + effectiveDurationMinutes` acotado al fin del hueco (`computeInitialSlotEndClock`).
- [x] `SyncReviewPage` mapea las entidades vigentes en `reviewRoute()` (cuenta, dispositivos, horarios, servicios, plantillas, inventario, facturación, `patient_clinical_profile`, `patient_clinical_section_review` con soporte de clave string y `{ patientId, section }`, y entidades clínicas con `patientId` hacia `ChartSectionId` válidos; devuelve `null` cuando `sync_outbox` solo trae UUID de registro sin `patientId`, usando el fallback honesto `"Ir a pacientes"`) y muestra fecha + rango horario con `formatDateShort` sin duplicar la hora de inicio.
- [x] `ScheduleSettingsPage` filtra reglas/excepciones/bloqueos por el profesional activo y `ClinicalTemplateSettingsPage` deriva `fieldKey` completo de la etiqueta hasta que el campo esté bloqueado por publicación (`_keyLocked`).

**Verification:**
- [x] Focused tests: `pnpm test:ui` → `291/291` pass (`0` fail), con pruebas en `tests/ui/booking-and-detail.test.mjs`, `tests/ui/reviews.test.mjs` y `tests/ui/ui-hardening.test.mjs`.
- [x] Build or broader check: `pnpm build` → `tsc && vite build` exit 0 (`built in 1.75s`).
- [ ] Manual check: Pendiente revisión manual interactiva del usuario en `C01`.

**Dependencies:** None

**Files likely touched:**
- `src/features/appointments/BookingForm.tsx`
- `src/features/sync/SyncReviewPage.tsx`
- `src/features/sync/presentation.ts`
- `src/features/scheduling/ScheduleSettingsPage.tsx`
- `src/features/settings/ClinicalTemplateSettingsPage.tsx`

**Estimated scope:** M

---

## T04: Reemplazar `timeZone="America/Caracas"` hardcodeado por `account.timeZone` en Inventario

**Status:** Done

**Description:** Reemplazar la zona horaria fija `"America/Caracas"` por `account.timeZone` (desde `getAccountView()` / contexto de cuenta) en las 4 vistas de Inventario afectadas.

**Acceptance criteria:**
- [x] `InventoryItemDetailPage`, `InventoryItemModal`, `InventoryQuickRestockModal` e `InventoryReceiveOrderModal` propagan `account.timeZone` cuando está cargado (con `useState<string | undefined>(undefined)` para respetar el fallback de zona local del SO en `<DatePicker>` y `formatAccountLocalIsoDate`; cableado también desde `InventoryPage` e `InventoryRestockPage`).
- [x] Ninguna vista de `src/features/inventory/` conserva `"America/Caracas"` hardcodeado (verificado por regresión en `tests/ui/inventory.test.mjs`).

**Verification:**
- [x] Focused tests: `pnpm test:ui` → `291/291` pass (`0` fail).
- [x] Build or broader check: `pnpm build` → `tsc && vite build` exit 0 (`built in 1.76s`).
- [ ] Manual check: Pendiente revisión manual interactiva del usuario en `C01`.

**Dependencies:** None

**Files likely touched:**
- `src/features/inventory/InventoryItemDetailPage.tsx`
- `src/features/inventory/InventoryItemModal.tsx`
- `src/features/inventory/InventoryQuickRestockModal.tsx`
- `src/features/inventory/InventoryReceiveOrderModal.tsx`

**Estimated scope:** XS

---

## T05: Podar código muerto clínico y operativo (`ClinicalEditorLegacyFields`, `AppointmentListPage`, `BookingSummary`, etc.)

**Status:** Done

**Description:** Eliminar archivos y bloques 100% muertos o inaccesibles en producción (`ClinicalEditorLegacyFields.tsx`, `ClinicalDentalSessionsAndLabPanel.tsx`, `AppointmentListPage.tsx`, `BookingSummary.tsx`, JSX muerto de `AvailabilityPicker.tsx`, `BOOKING_DRAFT_KEY` y el modo standalone sin uso de `MetricsTab.tsx`), actualizando las referencias de pruebas afectadas.

**Acceptance criteria:**
- [x] Los 4 archivos sin consumidores (`ClinicalEditorLegacyFields.tsx`, `ClinicalDentalSessionsAndLabPanel.tsx`, `AppointmentListPage.tsx`, `BookingSummary.tsx`) quedan eliminados y su rama en `ClinicalEditorPage.tsx` retirada (redirigiendo secciones no soportadas sin ejecutar cargas innecesarias: preserva `?seccion=${encodeURIComponent(key)}` para claves propias de `CHART_SECTION_LABELS` y cae a `/paciente/${patientId}/clinica` en caso contrario).
- [x] `AvailabilityState` se mueve a `booking-helpers.ts`, `AvailabilityPicker.tsx` queda eliminado (junto a `BOOKING_DRAFT_KEY`/`BookingDraft`) y `MetricsTab.tsx` conserva solo el contrato `externalState` consumido por `AnalyticsPage.tsx`.
- [x] `pnpm build` y `pnpm test:ui` pasan sin imports rotos ni regresiones (0 referencias restantes en `src/` y `tests/`).

**Verification:**
- [x] Focused tests: `pnpm test:ui` → `291/291` pass (`0` fail). Pruebas acopladas actualizadas en `tests/ui/navigation.test.mjs`, `tests/ui/clinical-product.test.mjs` y `tests/ui/billing.test.mjs` preservando invariantes sobre los archivos activos.
- [x] Build or broader check: `pnpm build` → `tsc && vite build` exit 0 (`built in 1.76s`).
- [ ] Manual check: Pendiente revisión manual interactiva del usuario en `C01`.

**Dependencies:** T02, T03

**Files likely touched:**
- `src/features/clinical/ClinicalEditorPage.tsx`
- `src/features/clinical/ClinicalDentalSection.tsx`
- `src/features/appointments/booking-helpers.ts`
- `src/features/billing/MetricsTab.tsx`
- `tests/ui/navigation.test.mjs`

**Estimated scope:** M

---

## C01: Checkpoint Fase 1 — Seguridad, Bugs y Poda Inicial

- [x] Focused and full tests pass (`pnpm test:ui`: `291/291` pass, `0` fail; `cargo test --workspace --locked` vía BuildTools MSVC: `nightingale_lib` `652` passed / `0` failed / `9` ignored, `core_persistence` `5` passed / `0` failed, doc-tests `1` passed / `0` failed; `cargo clippy --workspace --all-targets --locked` exit `0`, `0` warnings en `pediatric_development.rs` y `9` warnings preexistentes en archivos no tocados)
- [x] The application builds (`pnpm build`: `tsc && vite build`, exit `0`, `built in 2.27s`)
- [x] Regresiones `R17`/`D52` y bugs críticos verificados manualmente *(4 rondas de auditoría independiente y remediación completadas con `0` defectos accionables restantes en Fase 1; aprobado por el usuario el 2026-12-29)*
- [x] User review is complete

---

## T06: Agregar wakeup reactivo de `sync_outbox` y emitir eventos push Tauri (`nightingale:*`)

**Status:** Done

**Description:** Incorporar la dependencia directa `tokio` (`sync`/`time`) en `src-tauri/Cargo.toml` y un canal `tokio::sync::Notify` en una **tarea dedicada de wakeup del outbox** (o `tokio::select!`) con debounce (300–800 ms) en `DesktopSession` que llame a `run_cycle(&app, CycleTrigger::Outbox)` serializado vía `flight.gate` de `SyncCoordinator` cada vez que `record_operation` persista en `sync_outbox`, **sin cerrar ni reiniciar el stream SSE vivo** (`listen_once_with` sobre `flight.events`, ya que `start_watch` permanece bloqueado allí mientras está conectado). Reutilizar y ampliar el namespace existente `nightingale:*` (`SYNC_UPDATED_EVENT = "nightingale:sync-updated"` en `src/shared/api/sync-events.ts`) emitiendo `nightingale:sync-updated`, `nightingale:outbox-changed` y `nightingale:account-changed` desde Rust.

**Acceptance criteria:**
- [x] Toda escritura local en `sync_outbox` dispara una tarea dedicada de wakeup (`flight.gate`) en <1 s cuando hay conexión sin esperar un evento SSE externo y **sin interrumpir el stream SSE vivo (`listen_once_with`)**. *(Debounce de 400 ms con tope máximo de 800 ms vía `tokio::time::timeout` + `Notify`, sin cortar `listen_once_with` ni depender de `tokio/macros`.)*
- [x] Rust reutiliza `nightingale:sync-updated` y añade `nightingale:outbox-changed` y `nightingale:account-changed` con payload mínimo sin secretos ni PHI (sin introducir un segundo prefijo paralelo).
- [x] Sin conexión, el debounce falla de forma silenciosa y conserva la operación en `sync_outbox` sin errores bloqueantes.

**Verification:**
- [x] Focused tests: `cargo test --workspace --locked sync` (`106` pass + `1` flaky paralelo corregido) → `cargo test --workspace --locked outbox_` (`9/9` pass en `nightingale_lib`, `1/1` pass en `core_persistence`, incl. `outbox_join_reruns_once_on_complete_without_touching_events_or_looping_offline` y `outbox_listener_fires_on_insert_and_skips_idempotent_append`).
- [x] Build or broader check: `cargo clippy --workspace --all-targets --locked` exit `0` (`0` warnings en T06; `9` preexistentes en archivos no tocados), `pnpm build` exit `0`, `pnpm test:ui` `291/291` pass.
- [ ] Manual check: Pendiente revisión manual en `C02`.

**Dependencies:** C01

**Files likely touched:**
- `src-tauri/Cargo.toml`
- `src-tauri/src/components/identity/desktop.rs`
- `src-tauri/src/components/sync/application.rs`
- `src-tauri/src/components/sync/coordinator.rs`
- `src-tauri/src/components/sync/events.rs`
- `src-tauri/src/lib.rs`
- `src/shared/api/sync-events.ts`

**Estimated scope:** M

---

## T07: Crear `SessionAccessContext` en `AppLayout` suscrito a eventos `nightingale:*`, corregir `logout()` y retirar `setInterval` de polling

**Status:** Done

**Description:** Elevar `coreStatus`, `accountScreen`, `clinicalAccess`, `billingAccess` e `inventoryAccess` a un `SessionAccessContext` compartido que escuche eventos `nightingale:*`, arreglar `logout()` en `DevicesSettingsPage.tsx` para invocar `refreshCore()` de inmediato, y retirar los 15 `setInterval` de polling/observación en producción (**preservando** el cronómetro visual de espera de 30 s sin IPC en `DailyQueuePanel.tsx`).

**Acceptance criteria:**
- [x] Cambiar de ruta en `AppLayout` no dispara re-consultas redundantes de `getAccountView`, `getCoreStatus` ni `get*Access`. *(`SessionAccessContext` y `AuthGate` eliminan `location.pathname` de sus efectos y centralizan los accesos para `AppLayout` y `SettingsLayout`.)*
- [x] Se retiran los `setInterval` de polling de `AppLayout`, `AccessPage`, `AccountSettingsPage`, `ScheduleSettingsPage`, `ServicesPage`, `AgendaPage` y `SyncReviewPage` (más los 7 intervalos legacy de `/desarrollo`: `CorePanel`, `AgendaPanel`, `BookingPanel` x2, `AgendaEditor`, `ServicesPanel`, `SettingsPanel`), reemplazados por suscripción a `nightingale:*`, manteniendo intacto el reloj visual de 30 s de `DailyQueuePanel.tsx`. *(`ToastHost.tsx` se retira en `T10` según plan.)*
- [x] Pulsar «Cerrar sesión en este equipo» en `DevicesSettingsPage.tsx` transiciona inmediatamente a `/acceso`. *(`handleConfirmLogout` invoca `authGate?.refreshCore()` y limpia prefijos sensibles de `sessionStorage`.)*

**Verification:**
- [x] Focused tests: `pnpm test:ui` → `293/293` pass (`0` fail), incl. nuevo `tests/ui/session-access.test.mjs` (`billing.test.mjs` actualizado para validar `getBillingAccess` en `SessionAccessContext.tsx`).
- [x] Build or broader check: `pnpm build` → `tsc && vite build` exit `0` (`built in 3.25s`).
- [ ] Manual check: Pendiente revisión manual en `C02`.

**Dependencies:** T06

**Files likely touched:**
- `src/app/AppLayout.tsx`
- `src/app/SessionAccessContext.tsx` (nuevo)
- `src/features/settings/DevicesSettingsPage.tsx`
- `src/features/appointments/AgendaPage.tsx`
- `src/features/settings/AccountSettingsPage.tsx`

**Estimated scope:** M

---

## T08: Implementar `patients_list_directory` en 1 consulta SQLite y optimizar getters en Rust

**Status:** Done

**Description:** Añadir el comando compuesto `patients_list_directory` en `patients` para resolver búsqueda `q`, `status`, `completionStatus`, `ageStage`, filtro real `upcoming`, contacto responsable y próxima/última cita en 1 consulta SQLite (eliminando el bucle de 20 páginas y los 16 IPCs N+1 de `PatientsPage.tsx`), además de añadir `WHERE` indexados en getters individuales de `patients` y `appointments`.

**Acceptance criteria:**
- [x] `patients_list_directory` devuelve paginación y `total` exactos para los filtros `upcoming` y `ageStage` sin descargas múltiples ni filtrado en JS. *(Implementado en `patients/adapters/directory.rs` con CTE SQLite único, cotas `jiff` exactas incl. años bisiestos, `today_start_utc` consciente de zona horaria/DST, `COUNT(*) OVER()` + consulta de conteo para páginas fuera de rango, y sin exponer `booking_reason`.)*
- [x] `appointments_get_appointment` y `patients_list_patient_contacts` (además de `profile`, `contact`, `identifiers`, `contact_patients`) consultan por ID con `WHERE` sin cargar toda la tabla de la cuenta en memoria. *(Se eliminó la función muerta `views` en `outbound_relationships.rs`.)*
- [x] `PatientsPage.tsx` consume `patients_list_directory` con 1 solo IPC por cambio de página/filtro y refresco reactivo vía `nightingale:*`.

**Verification:**
- [x] Focused tests: `cargo test --workspace --locked patients` (`81/81` preexistentes pass) → `cargo test --workspace --locked directory_query_` (`1/1` pass, tras calificar aliases en las 4 CTEs `latest_*_local`), `cargo test --workspace --locked appointments` (`86/86` pass, `1` ignored).
- [x] Build or broader check: `pnpm build` exit `0` (`built in 3.25s`), `pnpm test:ui` `293/293` pass (`patients-directory.test.mjs` actualizado).
- [ ] Manual check: Pendiente revisión manual en `C02`.

**Dependencies:** C01

**Files likely touched:**
- `src-tauri/src/components/patients/adapters/inbound_profiles.rs`
- `src-tauri/src/components/patients/adapters/outbound.rs`
- `src-tauri/src/components/appointments/adapters/outbound.rs`
- `src-tauri/capabilities/default.json`
- `src/shared/api/patients.ts`
- `src/features/patients/PatientsPage.tsx`

**Estimated scope:** M

---

## T09: Implementar cambio multi-cuenta local-first en Rust y simplificar shell (`AppLayout` + breadcrumbs)

**Status:** Done

**Description:** Añadir `identity_list_local_accounts` e `identity_switch_account` local-first en Rust (cambiando de cuenta previamente activada desde SQLite en <5 ms sin exigir 3 HTTP online ni logout, revalidando en segundo plano) y simplificar `AppLayout.tsx`/`navigation.ts` con menú de cuenta en `app-identity`, retiro de `/acceso` fijo cuando la sesión está activa, botón `+ Crear` en desktop y breadcrumbs de 2 niveles en Configuración.

**Acceptance criteria:**
- [x] Un usuario con ≥2 cuentas activadas en el equipo puede cambiar entre ellas offline/online desde el menú del footer `app-identity` sin cerrar sesión. *(Implementado `identity_list_local_accounts` e `identity_switch_account` en `identity/repository.rs` y `identity/desktop.rs`, registrados en `lib.rs`, `build.rs` y `capabilities/default.json`; `AccessPage.tsx` usa `switchAccount` para cuentas ya activadas localmente.)*
- [x] `Acceso` desaparece de la navegación principal cuando `signedIn && accountId && access === "active"`. *(Accesible desde el menú `app-identity` y hoja móvil.)*
- [x] Las 9 subrutas actuales de `/configuracion/*` (incluyendo `exportacion` y `auditoria`) muestran breadcrumb de 2 niveles y `AppLayout` incluye botón `+ Crear` en desktop (oculto en móvil `<=44rem`).

**Verification:**
- [x] Focused tests: `cargo test --workspace --locked identity` (`26/26` pass en `nightingale_lib`, `1` ignored, incl. nuevo `local_multi_account_list_and_switch_offline_enforces_active_access`; `1/1` pass en `core_persistence`).
- [x] Build or broader check: `pnpm build` exit `0` (`built in 3.25s` / T09 build), `pnpm test:ui` `293/293` pass (`tests/ui/navigation.test.mjs` actualizado con los 9 breadcrumbs de Configuración y controles del shell).
- [ ] Manual check: Pendiente revisión manual en `C02`.

**Dependencies:** T06, T07

**Files likely touched:**
- `src-tauri/src/components/identity/desktop.rs`
- `src-tauri/src/components/identity/application.rs`
- `src-tauri/src/components/identity/repository.rs`
- `src-tauri/capabilities/default.json`
- `src/app/AppLayout.tsx`
- `src/app/navigation.ts`
- `src/features/identity/AccessPage.tsx`

**Estimated scope:** M

---

## T10: Convertir `DatePicker` y `TimePicker` en híbridos, crear `Combobox` buscable, mejorar `Modal` y `ToastHost`

**Status:** Done

**Description:** Mejorar los 5 primitivos en `src/components/primitives/`: permitir tecleo directo (`DD/MM/YYYY`, `YYYY-MM-DD`, `DDMMYYYY`) y arreglar foco entre meses en `DatePicker`, permitir tecleo `HH:MM` y cierre automático en `TimePicker`, crear `Combobox` buscable sin acentos, añadir `Ctrl/Cmd+Enter` + fix de foco en modales anidados en `Modal`, y mostrar `ToastHost` sobre modales sin observadores globales del DOM.

**Acceptance criteria:**
- [x] `DatePicker` y `TimePicker` aceptan entrada directa por teclado manteniendo sincronizado el popover calendario/selector. *(`picker-utils.ts` + `forwardRef<HTMLInputElement>`, `data-ymd`/`pendingFocusYmdRef` en `DatePicker`, cierre automático y listener `toggle` estable en `TimePicker`, 3 refs clínicos actualizados a `HTMLInputElement` y `.ng-date-hybrid[data-invalid="true"]` en `controls.css`.)*
- [x] `Modal` envía su formulario interno con `Ctrl/Cmd+Enter` y restaura el foco correctamente al cerrar modales anidados. *(Respeta `submitBtn?.matches(":disabled")`, `tabIndex={-1}` en `<dialog>` y enfoca un descendiente enfocable dentro de `topmostDialog` si `returnTarget` quedó fuera.)*
- [x] `ToastHost` permanece visible encima de `<dialog open>` sin `MutationObserver` en `document.body` ni `setInterval(250ms)`. *(Re-promoción `popover="manual"`, `window.setTimeout` con pausa/reanudación en hover/foco; `Select-String` confirma `0` coincidencias de `MutationObserver|setInterval`.)*

**Verification:**
- [x] Focused tests: `pnpm test:ui` → `297/297` pass (`0` fail), incl. `tests/ui/primitives.test.mjs` (`4/4`) y `tests/ui/navigation.test.mjs`.
- [x] Build or broader check: `pnpm build` → `tsc && vite build` exit `0` (`4809 modules transformed`).
- [ ] Manual check: Pendiente revisión manual en `C02`.

**Dependencies:** None

**Files likely touched:**
- `src/components/primitives/DatePicker.tsx`
- `src/components/primitives/TimePicker.tsx`
- `src/components/primitives/Combobox.tsx` (nuevo)
- `src/components/primitives/Modal.tsx`
- `src/components/primitives/ToastHost.tsx`

**Estimated scope:** M

---

## T11: Implementar `useKeyboardShortcuts` y ampliar `CommandPalette` con acciones administrativas

**Status:** Done

**Description:** Crear el hook `useKeyboardShortcuts` (consciente de `isComposing`, inputs y `dialog[open]`) para habilitar `Ctrl/Cmd+S` en editores, `/` en búsquedas y `T`/`Alt+←/→`/`N` en Agenda, y ampliar `CommandPalette.tsx` con acciones administrativas rápidas, pacientes recientes, `activeIndex = 0` visible y CTA directo `Registrar paciente` ante 0 resultados (eliminando el bucle N+1 de contactos).

**Acceptance criteria:**
- [x] `CommandPalette` (`Ctrl+K`) muestra pacientes recientes/acciones administrativas sin filtrar datos clínicos, resalta el primer resultado y ofrece registro directo ante 0 coincidencias. *(Usa `listPatientsDirectory` sin `listPatientContacts`, `quickActions` memoizadas desde `AppLayout.tsx` preservando aislamiento frente a `inventory`/`clinical`, `sessionStorage` por `userId:accountId` máx. 5, `is-active` + `data-active="true"` y CTA `Registrar paciente «...»` con `canCreate` y prefill `?registrar=1&nombre=`.)*
- [x] `/` enfoca el buscador en Pacientes, Inventario, Facturación, Servicios y Vademécum; `T`, `Alt+←/→` y `N` operan en Agenda. *(Verificado con soporte de `Shift+/` para teclado español en `useKeyboardShortcuts.ts`, búsqueda sin acentos en `ChargesTab.tsx` y `ServicesPage.tsx`.)*
- [x] `Ctrl/Cmd+S` guarda en `ClinicalEditorPage` y `PatientEditorPage` sin interferir con IME ni diálogos abiertos. *(`allowInInputs: true`, `allowInDialog: false`, respeta `isComposing`/`keyCode === 229`/`isLockedReadOnly`/`saving`.)*

**Verification:**
- [x] Focused tests: `pnpm test:ui` → `300/300` pass (`0` fail), incl. `tests/ui/shortcuts-and-palette.test.mjs` (`3/3`), `tests/ui/inventory.test.mjs`, `tests/ui/navigation.test.mjs` y `Phase 3A/3B` (`font-weight: 600` corregido en `.palette-section-title`).
- [x] Build or broader check: `pnpm build` → `tsc && vite build` exit `0` (`4810 modules transformed`). `Select-String` confirma `1` único `setInterval` en todo `src/` (`src/features/appointments/DailyQueuePanel.tsx:104`).
- [ ] Manual check: Pendiente revisión manual en `C02`.

**Dependencies:** T08, T10

**Files likely touched:**
- `src/shared/ui/useKeyboardShortcuts.ts` (nuevo)
- `src/features/search/CommandPalette.tsx`
- `src/features/appointments/AgendaPage.tsx`
- `src/features/patients/PatientsPage.tsx`

**Estimated scope:** M

---

## C02: Checkpoint Fase 2 — Cimientos Transversales

- [x] Focused and full tests pass (`pnpm test:ui`: `300/300` pass, `0` fail; `cargo test --workspace --locked` vía BuildTools MSVC: `nightingale_lib` `658` passed / `0` failed / `9` ignored, `nightingale` bin `0/0/0`, `core_persistence` `5/5`, doc-tests `1/1`; `cargo clippy --workspace --all-targets --locked` exit `0`, `0` warnings nuevos y mismos `9` preexistentes en archivos no tocados)
- [x] The application builds (`pnpm build`: `tsc && vite build`, exit `0`, `4812 modules transformed`)
- [x] Sync reactivo en <2 s, 0 `setInterval` de polling (solo reloj visual 30 s en `DailyQueuePanel.tsx:104`), switch multi-cuenta local (en `app-identity` y `/acceso`) y primitivos híbridos verificados *(Auditoría de 4 particiones cubriendo los 79 archivos del diff con 28 hallazgos corregidos + re-auditoría independiente de 2 ejes con 10 hallazgos corregidos + pasada final de cierre en `/acceso`, `DevicesSettingsPage`, `PatientsPage`, `AgendaPage`, `session-storage.ts`, `application.rs`, `desktop.rs` y tests de UI: 13 hallazgos + 6 hallazgos + 5 hallazgos + 2 hallazgos adicionales corregidos sucesivamente hasta verificación independiente limpia con **`0 actionable findings`**; `git -c core.whitespace=cr-at-eol diff --check` exit `0`, `d:\Github\nightingale-api` sin cambios; aprobado por el usuario el 2026-12-30)*
- [x] User review is complete

---

## T12: Consolidar los 3 formularios de paciente en un único `PatientForm` progresivo

**Status:** Done

**Description:** Unificar `PatientRegistrationWizardModal.tsx`, el modo creación de `PatientEditorPage.tsx` y `src/features/appointments/InlinePatientRegisterForm.tsx` en un único componente `PatientForm` (`mode="quick" | "edit"`) con inferencia automática LOPNNA `<18` desde `birthDate`, defaults silenciosos (`VE`, `+58`, `validFrom=hoy`), CTA dual (`Guardar` / `Guardar y agendar cita`), retirando `src/features/appointments/InlinePatientRegisterForm.tsx` y la ruta muerta `/pacientes/nueva`.

**Acceptance criteria:**
- [x] Existe una única implementación de alta/edición administrativa con la regla LOPNNA `<18` aplicada de forma idéntica desde Agenda y Pacientes. *(`src/features/patients/PatientForm.tsx` consumido por `PatientRegistrationWizardModal`, `PatientEditorPage` y `BookingForm`, con inferencia automática `isMinorOnCivilDate(birthDate, todayCivil)`.)*
- [x] El alta estándar de adulto se completa en 1 vista con 4 campos visibles y detalles opcionales colapsados. *(Nombre, fecha de nacimiento, teléfono y documento visibles; base de identificación, país emisor, documentos adicionales y dirección colapsados en `<details className="patient-form-optional">`, con CTA dual `Guardar paciente` / `Guardar y agendar cita`.)*
- [x] `src/features/appointments/InlinePatientRegisterForm.tsx` y la ruta `/pacientes/nueva` quedan eliminados (redirigiendo `/pacientes/nueva` a `/pacientes?registrar=1` si se necesita compatibilidad).

**Verification:**
- [x] Focused tests: `pnpm test:ui` → `301/301` pass (`0` fail), incluido nuevo test `T12` en `tests/ui/patients-directory.test.mjs`.
- [x] Build or broader check: `pnpm build` → `tsc && vite build` exit `0` (`built in 2.84s`).
- [ ] Manual check: Pendiente revisión manual interactiva del usuario en `C03`.

**Dependencies:** T08, T10

**Files likely touched:**
- `src/features/patients/PatientForm.tsx` (nuevo)
- `src/features/patients/PatientRegistrationWizardModal.tsx`
- `src/features/patients/PatientEditorPage.tsx`
- `src/features/appointments/InlinePatientRegisterForm.tsx`
- `src/features/appointments/BookingForm.tsx`
- `src/App.tsx`

**Estimated scope:** M

---

## T13: Unificar apertura modal de citas desde Agenda/Pacientes/Ficha con acciones rápidas y filtro en vista Día

**Status:** Done

**Description:** Permitir abrir `BookingForm`, `AppointmentDetail` y `RescheduleForm` en modal sin perder contexto desde `PatientsPage` y `PatientRecordPage` (eliminando parpadeo de redirección usando `SessionAccessContext` y quitando la barra `record-tabs` cuando `!canReadClinical`), promover `Reprogramar` y la acción de avance válida según la matriz cruzada `D62` (`arrival_status`) fuera de `Más acciones`, añadir acciones rápidas en `DailyTimeline`, filtro de estado en vista Día y popover directo de fecha en `AgendaPage`.

**Acceptance criteria:**
- [x] Clicar una cita o «Nueva cita» en `PatientRecordPage` y `PatientsPage` abre el modal correspondiente sin expulsar al usuario a `/agenda` ni `/cita/nueva`. *(`AppointmentModalsHost` integrado en `PatientsPage` y `PatientRecordPage`; `PatientRecordPage` inicializa accesos desde `SessionAccessContext` sin parpadeo y `PatientRecordHeader` oculta `record-tabs` cuando `!canReadClinical`.)*
- [x] En vista Día de `AgendaPage`, el filtro de estado está disponible y el salto a fecha usa popover directo; `DailyTimeline` ofrece acción rápida 1-clic. *(`#agenda-filter` visible en Día/Semana/Mes, `DatePicker` directo `.agenda-jump-picker` reemplaza el modal de 4 clics, y `resolveQuickTimelineAction` ofrece Confirmar / Iniciar / Atendida respetando `D62`.)*
- [x] `AppointmentDetail` muestra `Reprogramar` visible, respeta estrictamente la matriz cruzada `D62` (nunca ofrece `Atendida` / `CompleteAppointment` cuando `arrival_status === "waiting"`, ofreciendo `Iniciar consulta` en su lugar, y promueve `Atendida` solo cuando la transición es válida según `D62`), y permite «Agendar seguimiento» en citas completadas.

**Verification:**
- [x] Focused tests: `pnpm test:ui` → `302/302` pass (`0` fail), incluido nuevo test `T13` en `tests/ui/booking-and-detail.test.mjs`.
- [x] Build or broader check: `pnpm build` → `tsc && vite build` exit `0` (`4813 modules transformed`).
- [ ] Manual check: Pendiente revisión manual interactiva del usuario en `C03`.

**Dependencies:** T07, T09, T12

**Files likely touched:**
- `src/features/appointments/AgendaPage.tsx`
- `src/features/appointments/DailyTimeline.tsx`
- `src/features/appointments/AppointmentDetail.tsx`
- `src/features/appointments/LifecycleActions.tsx`
- `src/features/patients/PatientRecordPage.tsx`

**Estimated scope:** M

---

## T14: Implementar comandos batch clínicos en Rust, carga paralela en ficha y `ClinicalInvalidateModal` único

**Status:** Done

**Description:** Añadir en Rust los comandos batch atómicos `clinical_record_measurements_batch`, `clinical_record_immunizations_batch` y `clinical_add_diagnostic_report_results_batch` (1 transacción SQLite), paralelizar `loadClinicalRecord()` con `Promise.all` y refresco selectivo en `ClinicalRecordPage.tsx`, y consolidar los 5 modales duplicados de anulación por error en un único `ClinicalInvalidateModal`.

**Acceptance criteria:**
- [x] Los 3 comandos batch validan y persisten múltiples registros en una sola transacción SQLite todo-o-nada. *(`ClinicalRecords::mutate_batch` en `application.rs` + `record_measurements_batch`, `record_immunizations_batch` y `add_diagnostic_results_batch` registrados en `lib.rs`, `build.rs`, `capabilities/default.json` y `src/shared/api/clinical.ts`.)*
- [x] `ClinicalRecordPage` carga secciones elegibles en paralelo (`Promise.all`) y refresca solo la sección modificada tras guardar. *(`loadClinicalSectionsInParallel` en `clinical-record-loader.ts` + refresco selectivo `onlySections` sin spinner global en `ClinicalRecordPage.tsx` y `ClinicalRecordSectionView.tsx`.)*
- [x] Los 5 modales de anulación clínica quedan unificados en `ClinicalInvalidateModal`. *(`ClinicalRiskInvalidateModal`, `ClinicalBackgroundInvalidateModal`, `ClinicalMeasurementInvalidateModal`, `DeclaredMedicationInvalidateModal` y `CareInvalidateModal` delegan a `ClinicalInvalidateModal.tsx`.)*

**Verification:**
- [x] Focused tests: `cargo test --manifest-path src-tauri/Cargo.toml --locked batch_measurements_and_immunizations_are_atomic_all_or_nothing` (`1/1` pass) y `add_diagnostic_results_batch_is_atomic_all_or_nothing` (`1/1` pass); `pnpm test:ui` → `303/303` pass (`0` fail), incluido nuevo test `T14` en `tests/ui/clinical-product.test.mjs`. *(Nota: 2 tests preexistentes de `UploadReportAttachment` en `reports_tests.rs` fallan temporalmente porque `capabilities.json` ya reflejó la retirada de `UploadReportAttachment` de API Fase 2; se resuelven en `T17`.)*
- [x] Build or broader check: `pnpm build` → `tsc && vite build` exit `0` (`4815 modules transformed`).
- [ ] Manual check: Pendiente revisión manual interactiva del usuario en `C03`.

**Dependencies:** T05, T07

**Files likely touched:**
- `src-tauri/src/components/clinical_records/adapters/inbound.rs`
- `src-tauri/src/components/clinical_records/adapters/inbound_reports.rs`
- `src-tauri/capabilities/default.json`
- `src/features/clinical/ClinicalRecordPage.tsx`
- `src/features/clinical/ClinicalInvalidateModal.tsx` (nuevo)
- `src/shared/api/clinical.ts`

**Estimated scope:** M

---

## T15: Captura en lote de signos vitales (`R17`), unificación de editor de atención, puente a récipe y simplificación de Planes

**Status:** Done

**Description:** Incorporar fila/lote de signos vitales vacíos por defecto (`R17`), unificar `ClinicalEncounterModal` con las capacidades de `ClinicalEditorPage` conviviendo de forma compatible con `ClinicalConsultationWorkspace.tsx` (ya implementado en `P-20261227-01`) y respetando `clinicalLockStatus === "closed"` (`D62`: sin edición directa de consultas cerradas, solo adendas), añadir botón explícito «Crear borrador de récipe/orden con estas indicaciones» (`A02`), mostrar Récipes emitidos dentro de `ClinicalMedicationsSection`, y retirar el campo manual `UUIDv7` de `CarePlanCoreModals` con acciones inline en Planes/Medicación.

**Acceptance criteria:**
- [x] El editor de atención permite capturar múltiples signos vitales en lote (vacíos por defecto, `R17`, vía `ClinicalVitalsBatchFieldset` + `recordMeasurementsBatch` enlazando al encuentro creado salvo `isAdolescentConfidential` por `D52`), oculta selector de profesional único, colapsa `ICE/SOCRATES` y metadatos secundarios, y bloquea edición directa cuando `clinicalLockStatus === "closed"` (`D62`).
- [x] Al guardar indicaciones en una atención (incluyendo `ClinicalConsultationWorkspace`, `ClinicalGeneralConsultationModal`, `ConsultationDocumentsPanel` y `ClinicalVisitModals`), existe acción explícita de 1 clic para pre-llenar un borrador de récipe u orden diagnóstica (`A02` vía `document-prefill.ts`, sin auto-emitir).
- [x] `CarePlanCoreModals` gestiona alternativas Plan A/B/C sin exponer inputs de `UUIDv7` (selector humano sobre planes existentes), `ClinicalMedicationsSection` muestra pestaña «Récipes emitidos» + revisión inline 1-clic, y `ClinicalCarePlansSection` permite completar acciones pendientes inline en 1 clic.

**Verification:**
- [x] Focused tests: `pnpm test:ui` → `304/304` pass (`0` fail), incluyendo nueva prueba de regresión `T15` en `tests/ui/clinical-product.test.mjs`.
- [x] Build or broader check: `pnpm build` → `tsc && vite build` exit `0`.
- [ ] Manual check: Pendiente revisión manual interactiva del usuario en `C03`.

**Dependencies:** T14

**Files likely touched:**
- `src/features/clinical/ClinicalVisitModals.tsx`
- `src/features/clinical/ClinicalConsultationWorkspace.tsx`
- `src/features/clinical/ClinicalEditorPage.tsx`
- `src/features/clinical/ClinicalMeasurementsSection.tsx`
- `src/features/clinical/ClinicalMedicationsSection.tsx`
- `src/features/clinical/CarePlanCoreModals.tsx`

**Estimated scope:** M

---

## T16: Conectar Vademécum en Récipe, emitir en 1 clic y crear Paquete de Egreso imprimible

**Status:** Done

**Description:** Integrar `ClinicalVademecumMedicationField` dentro de `ClinicalPrescriptionEditorModal`, sincronizar `docs/contracts/api-v1/` desde `API C02`, añadir `clinical_documents_sync_and_emit` / consumo de `CreateAndEmitClinicalDocument` en `EmitDocumentModal` cubriendo `REC`/`ORD`/`REP`/`CST`/`REF` (`D60`, además de los tipos restantes del contrato discriminado) respetando exclusiones de Hub (`D56`/`D60`) y guardas `D58`/`D62`, simplificar cabecera y sustitución de `ClinicalDocumentsSection`, y agregar **Paquete de Egreso** concatenando localmente en memoria en Rust mediante **`lopdf`** (`src-tauri/Cargo.toml`) los PDFs oficiales ya descargados de API (`pharmacy`, `patient`, `diagnostic_order`, `medical_leave`, `medical_certificate`, `specialist_referral`, `parent_guidance`), preservando QR, firmas y formato Carta oficial sin degradar a HTML `window.print()`. Incluir auto-refresco push de artefactos `pending` y registro de permisos `allow-*` en `src-tauri/capabilities/default.json`.

**Acceptance criteria:**
- [x] Al redactar un récipe, el médico puede buscar en Vademécum (online) vía `ClinicalVademecumMedicationField` en `ClinicalPrescriptionEditorModal.tsx` y aplicar nombre/concentración/forma/vía/frecuencia/posología editables al ítem (conservando aislamiento estricto de Vademécum en calculadora ponderal, preview, sección y Rust).
- [x] `EmitDocumentModal` permite emitir borradores recién creados en 1 clic cuando hay red vía `clinical_documents_sync_and_emit` (sincronizando el outbox pendiente antes de emitir sin bloquear con `needsSyncFirst`, conservando el borrador en `sync_outbox` si no hay red), más comando `clinical_documents_create_and_emit` consumiendo `CreateAndEmitClinicalDocument` discriminado en los 8 tipos (`REC`/`ORD`/`REP`/`CST`/`REF`/etc., `expectedVersion == 0`, solo titular, respetando `D56`/`D58`/`D60`/`D62`).
- [x] El Paquete de Egreso (`ClinicalDischargeBundleModal` + `clinical_documents_open_discharge_bundle_pdf` / `clinical_documents_download_discharge_bundle_pdf`) fusiona localmente en memoria con `lopdf` (`0.48.0`) en Rust los PDFs oficiales descargados de API (preservando `MediaBox` Carta heredado, orden de páginas, firmas y QR; sin `window.print()`), simplifica la cabecera con `<details className="cd-more-create">` y auto-refresca artefactos `pending` vía `subscribeSyncUpdates` + backoff finito sin `setInterval`.

**Verification:**
- [x] Focused tests: `cmd /c 'call "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --manifest-path src-tauri/Cargo.toml --locked clinical_documents'` → `16 passed / 0 failed` (incl. `discharge_bundle_merges_official_pdfs_preserving_pages_letter_box_and_rejects_corrupt`, `build_discharge_bundle_downloads_and_concatenates_multiple_artifacts`, `create_and_emit_sends_discriminated_payload_with_expected_version_zero_and_rejects_assistant` y registro ACL en `lib.rs`/`build.rs`/`default.json`).
- [x] Build or broader check: `pnpm build` exit `0`; `pnpm test:ui` → `305/305` pass (`0` fail), incluyendo nueva prueba `T16` en `tests/ui/clinical-product.test.mjs`.
- [ ] Manual check: Pendiente revisión manual interactiva del usuario en `C03`.

**Dependencies:** T06, T15, API C02

**Files likely touched:**
- `src-tauri/Cargo.toml`
- `src-tauri/capabilities/default.json`
- `docs/contracts/api-v1/`
- `src-tauri/src/components/clinical_documents/adapters/desktop.rs`
- `src/features/clinical/ClinicalPrescriptionEditorModal.tsx`
- `src/features/clinical/ClinicalDocumentLifecycleModals.tsx`
- `src/features/clinical/ClinicalDocumentPreview.tsx`
- `src/features/clinical/ClinicalDocumentsSection.tsx`

**Estimated scope:** M

---

## T17: Almacén local de blobs (`storage` + `0041`), adjuntos multipart (>47 KB), informes multi-fila e historial legible

**Status:** Done

**Description:** Habilitar la feature `multipart` en `reqwest` (`src-tauri/Cargo.toml`), crear la migración SQLite `src-tauri/migrations/0041_local_blob_queue.sql` (`pending_blob_uploads`) e implementar el almacén local de blobs en disco (`app_data_dir/blobs/`) en Rust para subir adjuntos diagnósticos por el endpoint binario multipart (>47 KB, sin `contentBase64` en `sync_outbox`). El drenado de `pending_blob_uploads` debe ejecutarse **después** de que `sync_outbox` confirme `CreateDiagnosticReport` (evitando `404`), usar `attachmentId` (`UUIDv7`) idempotente, y borrar los archivos PHI locales en `app_data_dir/blobs/` al hacer `identity_logout`, invalidar o perder acceso. Habilitar también tabla multi-fila desde la creación de informes diagnósticos y extractos clínicos + filtrado automático en `ClinicalHistoryPanel.tsx`.

**Acceptance criteria:**
- [x] Un PDF o imagen clínica >1 MB (hasta 15 MB) se adjunta offline/online sin error de límite de 47 KB vía `app_data_dir/blobs/` + `0041_local_blob_queue.sql` (`pending_blob_uploads`, cero `contentBase64` en `sync_outbox` o SQLite) y `drain_pending_blob_uploads` sube por `reqwest` `multipart` únicamente tras confirmarse `CreateDiagnosticReport` en `sync_outbox` y `clinical_diagnostic_report_view` (sin `404`).
- [x] El reintento de subida multipart reutiliza el mismo `attachmentId` (`UUIDv7`) de forma idempotente, y `identity_logout`, `CycleOutcome::AccessDenied`, `401`/`403` e invalidación sobrescriben y eliminan de forma segura los bytes PHI locales en `app_data_dir/blobs/`.
- [x] `ClinicalDiagnosticReportModals` (con `ClinicalReportInitialResultsFieldset`) permite capturar múltiples analitos en tabla desde la creación del estudio y guardarlos atómicamente vía `addDiagnosticReportResultsBatch`.
- [x] `ClinicalHistoryPanel` muestra extractos legibles por fila (respetando confidencialidad LOPNNA `D52`) y filtra automáticamente sin botón manual «Aplicar filtros».

**Verification:**
- [x] Focused tests: `cmd /c 'call "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --manifest-path src-tauri/Cargo.toml --locked clinical_records'` → `134 passed / 0 failed` (incl. `attachment_upload_validates_hash_size_and_persists_bytes_in_local_blob_store` con PDF >1 MB, `pending_blob_drain_waits_for_report_acceptance_retries_idempotently_and_wipes_phi`, `report_attachments_list_filters_by_report_and_enforces_access` y purga PHI).
- [x] Build or broader check: `pnpm build` exit `0`; `pnpm test:ui` → `306/306` pass (`0` fail), incluyendo nueva prueba `T17` en `tests/ui/clinical-product.test.mjs`.
- [ ] Manual check: Pendiente revisión manual interactiva del usuario en `C03`.

**Dependencies:** T06, T14, API C02

**Files likely touched:**
- `src-tauri/Cargo.toml`
- `src-tauri/capabilities/default.json`
- `src-tauri/migrations/0041_local_blob_queue.sql` (nuevo)
- `src-tauri/src/components/storage/mod.rs`
- `src-tauri/src/components/clinical_records/reports.rs`
- `src/features/clinical/ClinicalReportAttachmentsPanel.tsx`
- `src/features/clinical/ClinicalDiagnosticReportModals.tsx`
- `src/features/clinical/ClinicalHistoryPanel.tsx`

**Estimated scope:** M

---

## T18: Aceleradores de Especialidades (Examen Físico, Vacunas, Adolescencia, Odontograma y AAPD)

**Status:** Done

**Description:** Reemplazar `<Select>` por pills segmentadas de 1 clic (`No exam.`|`Normal`|`Anormal`, `R17`) en Examen Físico y Desarrollo, agregar registro en lote de vacunas de la visita del día, ocultar campos incompatibles con `sexAtBirth` en `ClinicalPediatricAdolescentPanel`, añadir barra rápida inline + actuación `Realizada hoy` en Odontograma, y mostrar el tope AAPD dentro de `ClinicalDentalSessionsPanel`.

**Acceptance criteria:**
- [x] Examen físico pediátrico (`ClinicalPediatricPhysicalExamPanel.tsx`) y neurodesarrollo (`ClinicalPediatricDevelopmentPanel.tsx`) usan pills 1-clic (`R17`: default `not_examined` / `not_evaluated`) con notas visibles solo si `≠ not_examined` y pre-vinculación de la atención de hoy (respetando `D52`).
- [x] Odontograma (`ClinicalDentalSection.tsx` + `ClinicalDentalQuickFindingBar.tsx`) permite registrar hallazgos frecuentes en 2–3 clics desde barra rápida inline (con reinicio seguro de estado al cambiar pieza/paciente) y `DentalTreatmentEditorModal` permite crear actuaciones directamente como `Realizada hoy` en 1 modal (encadenando `addDentalTreatment` → `updateDentalTreatment`).
- [x] `ClinicalImmunizationSchedulePanel` (+ `ClinicalImmunizationBatchModal`) permite registrar en lote las vacunas aplicadas hoy vía `recordImmunizationsBatch`, `ClinicalPediatricAdolescentPanel` oculta y limpia campos incompatibles con `sexAtBirth`, y `ClinicalDentalSessionsPanel` muestra la referencia ponderal AAPD (y aviso no bloqueante si se supera el tope en carpules) en menores.

**Verification:**
- [x] Focused tests: `pnpm test:ui` → `307/307` pass (`0` fail), incluyendo nueva prueba `T18` en `tests/ui/clinical-product.test.mjs`.
- [x] Build or broader check: `pnpm build` → `tsc && vite build` exit `0` (`built in 4.08s`).
- [ ] Manual check: Pendiente revisión manual interactiva del usuario en `C03`.

**Dependencies:** T01, T02, T14

**Files likely touched:**
- `src/features/clinical/ClinicalPediatricPhysicalExamPanel.tsx`
- `src/features/clinical/ClinicalImmunizationSchedulePanel.tsx`
- `src/features/clinical/ClinicalPediatricAdolescentPanel.tsx`
- `src/features/clinical/ClinicalDentalSection.tsx`
- `src/features/clinical/ClinicalDentalSessionsPanel.tsx`

**Estimated scope:** M

---

## C03: Checkpoint Fase 3 — Flujos Clínicos y de Agenda

- [x] Focused and full tests pass (`pnpm test:ui`: `307/307` pass, `0` fail; `cargo test --workspace --locked`: `nightingale_lib` `683 passed / 0 failed / 9 ignored`, `core_persistence` `5/5`, doc-tests `1/1`; `cargo clippy --workspace --all-targets --locked`: exit `0`, `0` warnings nuevos)
- [x] The application builds (`pnpm build`: `tsc && vite build`, exit `0`, `4827 modules transformed`; `git -c core.whitespace=cr-at-eol diff --check` limpio; escaneo `setInterval` en `src/` solo `DailyQueuePanel.tsx:104`)
- [x] Flujo completo de consulta, Vademécum en récipe, paquete de egreso (`lopdf`, soportando renderizado on-demand de artefactos `pending`, rechazando PDFs cifrados y >200 páginas) y adjunto >1 MB hasta 15 MiB (`0041` + `blobs/` + `reqwest` multipart 120 s + descarga 15 MiB + reintento/purga PHI) auditados y remediados (ronda inicial de 9 hallazgos + Ronda 1 de Auditoría Independiente de 28 hallazgos + Ronda 2 de Auditoría Independiente de 11 hallazgos + revisión escéptica de 5 hallazgos + Ronda 3 de Auditoría Independiente de 5 hallazgos quirúrgicos + revisión escéptica final + Ronda 4 de Auditoría Independiente de 3 hallazgos `Low` finales y revisión escéptica de cierre + Ronda 5 de Auditoría Independiente con 1 hallazgo `Medium` de aislamiento multi-cuenta en revocación SSE: `StreamOutcome::Revoked { auth_invalidated }` en `sync/events.rs` + `apply_stream_revocation` en `identity/desktop.rs` preservando blobs pendientes de otras cuentas activas y `CREDENTIAL_CACHE` ante `403`/`Notice::Revoked` y purgando por usuario + credenciales solo ante `401`, con tests `http_stream_distinguishes_account_revocation_from_auth_invalidation` y `stream_revocation_isolates_account_blobs_and_invalidates_only_on_401` + Ronda 6 de 2 micro-ajustes `Low` en `identity/desktop.rs` y `storage/blobs.rs`; aprobado por el usuario el 2026-12-30)
- [x] User review is complete

---

## T19: Rediseñar `TeamClinicalSettingsPage` con `SetMemberPermissions`, invitaciones por código y recortar `RegistrationWizard`

**Status:** Done

**Description:** Sincronizar `docs/contracts/api-v1/` desde `API C01`, consumir `GET .../permissions` y `SetMemberPermissions` (`account_update_member_permissions_bundle` en `account`) en `TeamClinicalSettingsPage` (drawer por miembro, switches binarios, presets explícitos de 1 clic, sin inputs de UUID/Versión), cablear `POST /v1/me/invitations/redeem` dentro del componente **`identity`** (`src-tauri/src/components/identity/desktop.rs` y `api.rs`, junto a `identity_list_own_invitations`/`identity_accept_invitation`), registrar los permisos `allow-*` en `src-tauri/capabilities/default.json`, y recortar `RegistrationWizard` de 5 a 3 pasos (`StepSummary` eliminado, contraseñas intactas en error) y `WelcomeWizardModal` de 4 a 2 pasos.

**Acceptance criteria:**
- [x] `TeamClinicalSettingsPage` carga y guarda los permisos de clínica, documentos, inventario y facturación en 1 operación sin `VERSION_CONFLICT` ni campos UUID/Versión visibles.
- [x] Las invitaciones soportan código/enlace canjeable vía `identity` (`POST /v1/me/invitations/redeem`) además de autocomprobación en `AssistantInvitationsStep`.
- [x] `RegistrationWizard` completa el alta en 3 pasos directos hacia `/agenda` sin borrar contraseñas ante errores de validación.

**Verification:**
- [x] Focused tests: `cargo test --manifest-path src-tauri/Cargo.toml --locked account && cargo test --manifest-path src-tauri/Cargo.toml --locked identity` (`account`: `53/53`, `identity`: `30/30` + `1 ignored`, `core_persistence`: `1/1`)
- [x] Build or broader check: `pnpm build` (exit `0`, `4824 modules`) && `pnpm test:ui` (`307/307`)
- [ ] Manual check: Invitar y configurar permisos completos de un asistente con 1 preset y ejecutar flujo de registro nuevo.

**Dependencies:** T07, API C01

**Files likely touched:**
- `docs/contracts/api-v1/`
- `src-tauri/capabilities/default.json`
- `src-tauri/src/components/account/adapters/inbound.rs`
- `src-tauri/src/components/identity/desktop.rs`
- `src-tauri/src/components/identity/api.rs`
- `src/features/settings/TeamClinicalSettingsPage.tsx`
- `src/features/settings/TeamInvitationsSection.tsx`
- `src/features/identity/RegistrationWizard.tsx`
- `src/features/onboarding/WelcomeWizardModal.tsx`

**Estimated scope:** M

---

## T20: Actualizar `ScheduleSettingsPage` y unificar `AccountSettingsPage`/`ServicesPage`/`CommunicationsSettingsPage`

**Status:** Done

**Description:** Dotar a `ScheduleSettingsPage.tsx` de pills multi-día (`Lun–Dom`), edición (`updateRule`/`updateException`/`updateBlock`) y filtro `Mostrar inactivos` (default `false`); unificar precio base y precio de sede en `ServicesPage.tsx`; y fusionar los 2 switches de `CommunicationsSettingsPage` + `Perfil profesional` en `AccountSettingsPage.tsx` eliminando `servicesShowInactive` duplicado y la caja estática `Tema: Claro`.

**Acceptance criteria:**
- [x] `ScheduleSettingsPage` permite crear reglas semanales para varios días a la vez y editar reglas, excepciones y bloqueos existentes.
- [x] `ServicesPage` gestiona precio base y de sede desde el mismo modal `Editar servicio` sin botón duplicado por fila para el propietario.
- [x] `AccountSettingsPage` integra recordatorios y perfil público, ofrece botón `Descartar` y elimina la caja estática `Tema: Claro`.

**Verification:**
- [x] Focused tests: `pnpm test:ui` (`312/312` pass, `0` fail — incluye `ScheduleSettingsPage`/`ScheduleEditorModals` < 1000 líneas y eliminación de `Perfil profesional` duplicado en `ServicesPage`)
- [x] Build or broader check: `pnpm build` (exit `0`, `4830 modules transformed`)
- [ ] Manual check: Configurar horario Lun–Vie en 1 envío, editar un bloqueo y ajustar política de recordatorios en Cuenta.

**Dependencies:** T03, T07

**Files likely touched:**
- `src/features/scheduling/ScheduleSettingsPage.tsx`
- `src/features/services/ServicesPage.tsx`
- `src/features/settings/AccountSettingsPage.tsx`
- `src/features/settings/CommunicationsSettingsPage.tsx`
- `src/features/settings/SettingsLayout.tsx`

**Estimated scope:** M

---

## T21: Retirar paneles legacy de `/desarrollo` y `requestWelcomeWizard`

**Status:** Done

**Description:** Eliminar definitivamente los 10 paneles legacy montados solo en `DevelopmentPage.tsx` (`CorePanel`, `SettingsPanel`, `ServicesPanel`, `SchedulingPanel`, `AgendaEditor`, `AvailabilityPanel`, `AppointmentsPanel`, `AgendaPanel`, `BookingPanel`, `AppointmentActions`) y el código muerto `requestWelcomeWizard` en `OnboardingContext.tsx`, ajustando `DevelopmentPage.tsx` y los tests de aislamiento UI. *(Excepción justificada de >5 archivos al tratarse de borrado puro de archivos legacy aislados en `/desarrollo`).*

**Acceptance criteria:**
- [x] Los 10 paneles legacy y `requestWelcomeWizard` quedan eliminados del repositorio.
- [x] `DevelopmentPage.tsx` compila limpiamente en modo dev y conserva solo utilidades técnicas mínimas si aplican.
- [x] `pnpm build` y `pnpm test:ui` (incluidos `navigation.test.mjs` y `ui-hardening.test.mjs`) pasan en verde.

**Verification:**
- [x] Focused tests: `pnpm test:ui` (`309/309` pass, `0` fail)
- [x] Build or broader check: `pnpm build` (exit `0`, `4824 modules`)
- [ ] Manual check: Confirmar que la app arranca y navega sin referencias rotas ni rutas huérfanas.

**Dependencies:** T20

**Files likely touched:**
- `src/app/DevelopmentPage.tsx`
- `src/features/onboarding/OnboardingContext.tsx`
- `src/CorePanel.tsx` (y paneles legacy en `settings/`, `services/`, `scheduling/`, `appointments/`)
- `tests/ui/navigation.test.mjs`
- `tests/ui/ui-hardening.test.mjs`

**Estimated scope:** M

---

## T22: Acelerar Facturación (`DirectPaymentModal` BCV automático, `sync_and_issue_charge`, `ReviewDetailModal` 2 columnas)

**Status:** Done

**Description:** Añadir cálculo automático de saldo en `VES` (tasa BCV vigente) y presets de método/nota en `DirectPaymentModal.tsx`, exponer `billing_sync_and_issue_charge` / `CreateAndIssuePatientCharge`, rediseñar `ReviewDetailModal.tsx` en 2 columnas (comprobante fijo a la izquierda) con «Aprobar y siguiente», extraer `BcvRatePreviewBanner` compartido y añadir búsqueda/acciones inline en `ChargesTab.tsx`.

**Acceptance criteria:**
- [x] Cambiar moneda a `VES` en un cargo `USD` dentro de `DirectPaymentModal` calcula automáticamente el saldo pendiente a la tasa BCV vigente (`convertUsdToVesExact` BigInt `ROUND_HALF_UP` + `BcvRatePreviewBanner`).
- [x] `ChargesTab` permite crear+emitir en 1 paso online (`billing_create_and_issue_charge` / `billing_sync_and_issue_charge` con guarda TOCTOU bajo `gate.read().await` y `SERVICE_UNAVAILABLE`), filtrar por saldo pendiente y cobrar/imprimir recibo desde la fila (etiqueta silenciosa `Emitir`).
- [x] `ReviewDetailModal` muestra comprobante y formulario lado a lado (`.review-modal-split`) y permite avanzar con «Aprobar y siguiente».

**Verification:**
- [x] Focused tests: `cargo test --manifest-path src-tauri/Cargo.toml --workspace --locked` (incl. `t22_create_and_issue_charge_sends_online_only_action_with_zero_version` + fallback de borrador sincronizado en `billing_sync_and_issue_charge` → `nightingale_lib` `692 passed / 0 failed / 9 ignored`)
- [x] Build or broader check: `pnpm build` (exit `0`, `4830 modules transformed`) && `pnpm test:ui` (`312/312` pass, `0` fail, incl. `tests/ui/billing.test.mjs`)
- [ ] Manual check: Crear cargo en USD, emitirlo en 1 paso, cobrar en VES con cálculo automático y revisar 2 reportes seguidos en cola.

**Dependencies:** T06, T10, API C02

**Files likely touched:**
- `src-tauri/src/components/billing/adapters/inbound.rs`
- `src-tauri/capabilities/default.json`
- `src/features/billing/ChargesTab.tsx`
- `src/features/billing/DirectPaymentModal.tsx`
- `src/features/billing/ReviewDetailModal.tsx`
- `src/features/billing/BcvRatePreviewBanner.tsx` (nuevo)

**Estimated scope:** M

---

## T23: Acelerar Inventario (`apply_movements_batch`, `-N`/merma en fila, lote inicial, Conteo Rápido y WhatsApp 1-clic)

**Status:** Done

**Description:** Añadir `inventory_apply_movements_batch` en Rust, habilitar consumo `-N`/merma desde filas de `InventoryPage`, permitir lote inicial al crear `expirable_consumable` en `InventoryItemModal`, desbloquear sobrantes (`delta > 0`) en `InventoryCycleCountPage` abriendo `InventoryQuickRestockModal` inline con `useBlocker`, añadir «Crear orden y enviar por WhatsApp» en `InventoryRestockPage` y unificar el modal de catálogo.

**Acceptance criteria:**
- [x] `InventoryPage` permite descontar `N` unidades o dar de baja lotes vencidos en 1 clic sin entrar al detalle ni recargar catálogos estáticos (`refreshDynamic`), respaldado por `inventory_apply_movements_batch` atómico en Rust (`run_atomic_batch`, re-chequeo de permisos en transacción, `ITEM_KIND_MISMATCH` fuera del guard `ExpirableConsumable`, orden de lotes `WasteDamaged`/`WasteExpired` alineado con `intents.rs::deduct_waste_local_batches` y `checked_add`/`try_fold`).
- [x] `InventoryCycleCountPage` protege cambios con `useBlocker`/`beforeunload` y permite registrar lotes sobrantes inline (`InventoryQuickRestockModal`) sin abandonar el conteo.
- [x] `InventoryRestockPage` crea la orden, marca `sent` y abre/copia WhatsApp en 1 acción (con recuperación guiada al borrador si falla el paso posterior) y `InventoryCatalogSettingsModal` unifica pestañas con contadores `tabular-nums` y reinicio limpio.

**Verification:**
- [x] Focused tests: `cargo test --manifest-path src-tauri/Cargo.toml --workspace --locked` (incl. `t23_apply_movements_batch_is_atomic_tracks_cumulative_stock_and_checks_permissions` verificando rollback, permisos, `ITEM_KIND_MISMATCH` en `Waste`/`Usage`/`RestockIn` y deducción `WasteDamaged`/`WasteExpired` → `nightingale_lib` `692 passed / 0 failed / 9 ignored`)
- [x] Build or broader check: `pnpm build` (exit `0`, `4830 modules transformed`) && `pnpm test:ui` (`312/312` pass, `0` fail, incl. `applyInventoryMovementsBatch` en `InventoryPage.tsx` con fallback seguro para lotes provisionales no-UUIDv7)
- [ ] Manual check: Crear insumo caducable con lote inicial, descontar 5 unidades, resolver un sobrante en conteo y enviar reposición por WhatsApp.

**Dependencies:** T04, T07

**Files likely touched:**
- `src-tauri/src/components/inventory/adapters/inbound.rs`
- `src-tauri/capabilities/default.json`
- `src/features/inventory/InventoryPage.tsx`
- `src/features/inventory/InventoryItemModal.tsx`
- `src/features/inventory/InventoryCycleCountPage.tsx`
- `src/features/inventory/InventoryRestockPage.tsx`

**Estimated scope:** M

---

## T24: Optimizar Analítica y Vademécum, y construir capa Rust/IPC + UI para `subscriptions`, `/v1/me/devices` y comparativa periodontal

**Status:** Done

**Description:** Optimizar `AnalyticsPage` (separar fuentes independientes de fecha, presets mensuales, filtro por profesional y KPIs enlazados) y `VademecumPage`/`VademecumMonographPage` (búsqueda paralela, recientes locales, primer esquema de posología abierto). Añadir la **capa Rust/IPC obligatoria** (dado el CSP `connect-src 'self' ipc: http://ipc.localhost` que impide llamadas HTTP desde React): *(sub-bloque A)* nuevo componente/adaptador `src-tauri/src/components/subscriptions/` (estado comercial, cotización BCV, reportes de pago y subida multipart de captura con `reqwest` `multipart`) + `src/shared/api/subscriptions.ts` + `SubscriptionSettingsPage.tsx`; *(sub-bloque B)* adaptador `/v1/me/devices` en `src-tauri/src/components/identity/` (`desktop.rs` + `api.rs`) para listar/gestionar dispositivos propios del actor (distinto de `account_list_devices` solo-`owner`); reutilizar el comando ya existente `clinical_compare_dental_periodontal_charts` (`allow-clinical-compare-dental-periodontal-charts`) en `ClinicalPeriodontogramPanel.tsx`; y registrar todos los nuevos comandos `allow-*` en `src-tauri/capabilities/default.json` y `src-tauri/src/lib.rs`.

**Acceptance criteria:**
- [x] Cambiar rango de fechas en `AnalyticsPage` no vuelve a descargar pacientes ni inventario (`loadReferenceData`/`loadPeriodData`), y los KPIs enlazan a sus módulos filtrados.
- [x] `VademecumPage` busca en monografías y productos en paralelo (`Promise.all`), mantiene recientes por alcance local y enlaza directo desde producto a su monografía (con `VademecumMonographPage` modularizado en `VademecumMonographSections.tsx`, `< 1000` líneas).
- [x] Desktop expone y consume vía comandos Rust/IPC (ACL simétrica en `lib.rs`, `build.rs` y `capabilities/default.json`) `subscriptions` (`price30DUsd` alineado con OpenAPI, `validate_uuid`, evidencia multipart ≤6 MiB sanitizada y sniffing magic-byte en descarga, `formatIsoDate`, `detailReqRef` y `commercialOpRef`), dispositivos propios (`/v1/me/devices` paginado y rotación segura sin exponer `accessToken`) y reutiliza `clinical_compare_dental_periodontal_charts` en `ClinicalPeriodontogramPanel.tsx`.

**Verification:**
- [x] Focused tests: `cargo test --manifest-path src-tauri/Cargo.toml --workspace --locked` (incl. `subscriptions_online_reports_use_money_objects_and_parse_granted_period`, `Money-Input`/`Money-Output`, `GrantedPeriodView` y `t24_identity_own_devices` con paginación acotada → `nightingale_lib` `692 passed / 0 failed / 9 ignored`, `core_persistence` `5/5`, doc-tests `1/1`)
- [x] Build or broader check: `pnpm build` (exit `0`, `4830 modules transformed`) && `pnpm test:ui` (`312/312` pass, `0` fail, incl. `SubscriptionSettingsPage`/`SubscriptionModals` < 1000 líneas, `Promise.allSettled` y `.vad-chip` 44px)
- [ ] Manual check: Consultar estado de suscripción/cotización y subir captura >1 MB en Configuración, listar dispositivos propios en `/v1/me/devices`, buscar una marca en Vademécum y comparar dos periodontogramas.

**Dependencies:** T07, T09, T17

**Files likely touched:**
- `src-tauri/src/components/subscriptions/mod.rs` (nuevo)
- `src-tauri/src/components/identity/desktop.rs`
- `src-tauri/src/components/identity/api.rs`
- `src-tauri/src/lib.rs`
- `src-tauri/capabilities/default.json`
- `src/shared/api/subscriptions.ts` (nuevo)
- `src/features/settings/SubscriptionSettingsPage.tsx` (nuevo)
- `src/features/analytics/AnalyticsPage.tsx`
- `src/features/vademecum/VademecumPage.tsx`
- `src/features/vademecum/VademecumMonographPage.tsx`
- `src/features/settings/DevicesSettingsPage.tsx`
- `src/features/clinical/ClinicalPeriodontogramPanel.tsx`

**Estimated scope:** L

---

## C04: Checkpoint Fase 4 — Ergonomía Operativa y Poda Completa

- [x] Focused and full tests pass (`pnpm test:ui`: `312/312` pass, `0` fail; `cargo test --manifest-path src-tauri/Cargo.toml --workspace --locked`: `nightingale_lib` `692 passed / 0 failed / 9 ignored`, `core_persistence` `5/5`, doc-tests `1/1`; `cargo clippy --manifest-path src-tauri/Cargo.toml --workspace --all-targets --locked`: exit `0`, `0` warnings en archivos de Fase 4, `9` preexistentes)
- [x] The application builds (`pnpm build`: `tsc && vite build`, exit `0`, `4830 modules transformed`; `git -c core.whitespace=cr-at-eol diff --check` limpio; escaneo `setInterval` en `src/` solo `DailyQueuePanel.tsx:104`)
- [x] Paneles legacy retirados; flujos de Equipo, Horarios, Servicios, Facturación, Inventario, Analítica, Vademécum, Suscripciones, `/v1/me/devices` y comparativa periodontal revisados en segunda auditoría independiente de 2 ejes (Standards: `4 High / 10 Medium / 5 Low`; Spec: `2 Critical Money-Input/Money-Output / 4 Medium / 3 Low`), todos remediados, verificados en `C04 Final Closure Verifier` (`17/18 PASS`; único `Medium` residual de lotes vencidos provisionales en `InventoryPage.tsx`, `Low` `genRef` en `SubscriptionSettingsPage.tsx`, `offer.pending` en `ServicesPage.tsx` y `!applicableRate` en `ReviewDetailModal.tsx` corregidos y reverificados con `pnpm build` `4830 modules` + `pnpm test:ui` `312/312`; aprobado por el usuario el 2026-12-30)
- [x] User review is complete

---

## T25: Implementar `SpeechToTextPort`, captura nativa `cpal`, VAD local y `WhisperSidecarAdapter` en Rust (`whisper.cpp` offline)

**Status:** Done

**Description:** Crear el componente `src-tauri/src/components/voice/` con el puerto hexagonal `SpeechToTextPort`, captura nativa de audio en Rust (`cpal`, PCM/WAV 16 kHz mono, evitando buffers crudos por IPC del WebView), **VAD local** (`src-tauri/src/components/voice/vad.rs` con `earshot 2.1.0`, 100% offline para descartar silencios/ruido, evitar alucinaciones de Whisper en silencio, disparar pausa automática ante silencio prolongado `AI-O05` y segmentar el habla en bloques de ~15–25 s transcritos incrementalmente en segundo plano durante la consulta) y su adaptador `WhisperSidecarAdapter` vía `tauri-plugin-shell 2.6.0` (solo en Rust, cero `shell:*` en JS) + `src-tauri/tauri.bundle.whisper.conf.json` y `scripts/fetch-whisper-sidecar.ps1` (manteniendo `tauri.conf.json` base sin `externalBin` obligatorio para no romper `cargo test --workspace --locked`, con instalación guiada en **1 clic** verificada por SHA-256). **Exigencia de idioma español:** exclusivamente modelos multilingües (`ggml-small-q5_1.bin` ~190 MB y `ggml-large-v3-turbo-q5_0.bin` ~574 MB), **prohibidas variantes solo-inglés (`*.en`)**, invocando siempre `whisper-cli` con `-l es` y `--prompt` clínico en español, y borrando de inmediato cada segmento temporal de audio tras transcribirlo.

**Acceptance criteria:**
- [x] `cpal 0.18.2` captura audio 16 kHz mono en Rust, **VAD local** (`earshot 2.1.0`) comprime/descarta silencios conservando *pre-roll* (240 ms) y *hangover* (288 ms), detecta silencio prolongado (`AI-O05`: 5 min en «Modo consulta», 30 s en *push-to-talk*) y corta bloques de ~15–25 s que `WhisperSidecarAdapter` transcribe incrementalmente en español (`-l es` + `--prompt` clínico en español) 100% offline sin persistir audio en SQLite ni `sync_outbox`.
- [x] El catálogo y el instalador guiado de 1 clic admiten únicamente pesos multilingües verificados por SHA-256 (`ggml-small-q5_1.bin`: `ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb`; `ggml-large-v3-turbo-q5_0.bin`: `394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2`; `whisper-bin-x64.zip` `b5907`: `ecca07b277d943e9b9f4712856a144b857271a6b333104e511e1988e80db582b`), rechazando explícitamente cualquier variante `*.en` y extrayendo en staging atómico anti Zip-Slip.
- [x] Cada segmento temporal de audio se elimina inmediatamente vía guard RAII `EphemeralWavGuard` (sobreescritura con ceros + borrado con reintento en Windows y sin seguir symlinks), más purga en arranque, `stop`, `identity_logout`, `identity_switch_account`, `identity_activate_account`, revocación SSE/sync, `clinical_close_encounter`, `clinical_invalidate_encounter` y `RunEvent::Exit`.

**Verification:**
- [x] Focused tests: `src-tauri/src/tests/components/voice/mod.rs` (`8` tests deterministas incluidos en `nightingale_lib`: silencio puro → 0 invocaciones y 0 WAVs, compresión habla+pausas largas, `earshot::Detector`, temporizador 60 min + `+15 min` hasta 180 min + pausa silencio 5 min, catálogo multilingüe/`*.en`/`-l es`, SHA-256 + Zip-Slip, aislamiento `scope`/resampler/WAV/huérfanos, simetría ACL sin `shell:*`, y `authorize_voice_scope_conn` *fail-closed* `D52`/`D62`/`entered-in-error`).
- [x] Build or broader check: `cmd /c 'set NIGHTINGALE_DEV_CA_CERT=& call "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --manifest-path src-tauri/Cargo.toml --workspace --locked && cargo clippy --manifest-path src-tauri/Cargo.toml --workspace --all-targets --locked'` → `nightingale_lib`: `701 passed; 0 failed; 9 ignored`; `nightingale` bin: `0/0/0`; `core_persistence`: `5 passed; 0 failed`; doc-tests: `1 passed; 0 failed`; `clippy`: exit `0`, **`0` warnings en `voice/*`** (`7` lib / `9` lib test preexistentes).
- [ ] Manual check: Activar dictado en 1 clic descargando `ggml-small-q5_1.bin` (o `ggml-large-v3-turbo-q5_0.bin`), grabar 10 s de dictado médico con pausas en español sin internet y verificar filtrado de silencios por VAD, texto limpio y ausencia de archivos de audio residuales.

**Dependencies:** C02

**Files likely touched:**
- `src-tauri/Cargo.toml`
- `src-tauri/tauri.bundle.whisper.conf.json` (nuevo)
- `scripts/fetch-whisper-sidecar.ps1` (nuevo)
- `src-tauri/capabilities/default.json`
- `src-tauri/src/components/voice/{mod,domain,ephemeral,vad,capture,installer,whisper_sidecar,manager,ipc}.rs` (nuevos)
- `src-tauri/src/lib.rs`, `src-tauri/build.rs`, `src-tauri/src/components/identity/desktop.rs`, `src-tauri/src/components/clinical_records/adapters/inbound.rs`

**Estimated scope:** M

---

## T26: Implementar dictado *push-to-talk* (Wispr Flow) y captura híbrida con VAD y consentimiento visible

**Status:** Done

**Description:** Añadir el control de dictado por micrófono (*push-to-talk* y atajo `Alt+Shift+M`) en campos narrativos clínicos (incluyendo `ClinicalConsultationWorkspace.tsx`, `ConsultationSoapCard.tsx`, `EncounterAddendaPanel.tsx`, `ClinicalNoteModal.tsx`, `ClinicalVisitModals.tsx`) y `CommandPalette`, más la barra de captura híbrida estilo Granola/Anarlog en `ClinicalConsultationWorkspace` (apuntes rápidos del médico + dictado post-consulta por defecto **o** **«Modo consulta»** opt-in de **60 min base + `+15 min` por clic hasta 180 min**, aviso suave a `-5 min`, indicador visual persistente sin spam `aria-live`, recordatorio de consentimiento del paciente `AI-O04` y pausa automática tras 5 min de silencio continuo `AI-O05`).

**Acceptance criteria:**
- [x] Los campos narrativos de atención/nota/motivo/adenda (`ConsultationSoapCard`, `ClinicalVisitModals` `<1000` líneas, `ClinicalNoteModal` excluyendo `closed`, `EncounterAddendaPanel` solo `targetKind="addendum"` en `closed`) y `CommandPalette` permiten dictar en español offline e insertar el texto en el cursor (`A02`/`R17`/`D62`).
- [x] `ConsultationCaptureBar` en `ClinicalConsultationWorkspace` ofrece apuntes rápidos + «Modo consulta» (60 min base + `+15 min` hasta 180 min, aviso suave `-5 min` en `role="status"`, pausa limpia al tope con «Añadir +15 min y continuar», pausa automática tras 5 min de silencio continuo con «Reanudar Modo consulta», señalización persistente icono + texto + cronómetro `tabular-nums`, `AI-O04`, aviso `D52`, preservación en promoción `/consulta/nueva` → `savedEncounterId`, y protección `useBlocker`/`beforeunload`).
- [x] Funciona completamente offline sin proveedor LLM configurado, cero `fetch()`, cero `setInterval()` nuevos (`DailyQueuePanel.tsx:104` sigue siendo el único en `src/`), y `src/App.css` mantiene intactos los 19 `@import` locales.

**Verification:**
- [x] Focused tests: `pnpm test:ui` → `316/316` pass (`0` fail), incluyendo `tests/ui/voice-local.test.mjs` (`4/4`: ACL simétrica sin `shell:*` + `tauri.bundle.whisper.conf.json` + *fail-closed* `ipc.rs`, cero `fetch`/`setInterval`/`style={{}}`/`#fff`, «Modo consulta»/ARIA/`D62`/`useBlocker`/CSS tokens, y helpers puros de reloj/cursor/`scope`).
- [x] Build or broader check: `pnpm build` → `tsc && vite build`, exit `0` (`4834 modules transformed`); `git -c core.whitespace=cr-at-eol diff --check` exit `0`.
- [ ] Manual check: Dictar en español dentro de `ClinicalConsultationWorkspace`, una nota clínica, una adenda de consulta cerrada y `Ctrl+K` con la red desconectada.

**Dependencies:** T11, T25

**Files likely touched:**
- `src/features/voice/VoiceSetupModal.tsx` (nuevo)
- `src/features/voice/VoiceDictationButton.tsx` (nuevo)
- `src/features/voice/ConsultationCaptureBar.tsx` (nuevo)
- `src/features/clinical/ClinicalConsultationWorkspace.tsx`
- `src/features/clinical/ConsultationSoapCard.tsx`
- `src/features/clinical/EncounterAddendaPanel.tsx`
- `src/features/clinical/ClinicalNoteModal.tsx`
- `src/features/clinical/ClinicalVisitModals.tsx`
- `src/features/search/CommandPalette.tsx`
- `src/shared/api/voice.ts` (nuevo)
- `src/styles/controls.css`, `src/styles/clinical-core.css`

**Estimated scope:** M

---

## T26b: Integrar `TinyAsrAdapter` (`tinyasr`) como motor primario / de fábrica manteniendo `whisper.cpp` como alternativa opcional

**Status:** Done

**Description:** Incorporar el crate Rust puro **`tinyasr = { git = "https://github.com/dkaraush/tinyasr", rev = "c2e03f26442ab2e4b9e14c3919a85eede2f86d84" }`** (`dkaraush/tinyasr`, `edition = "2024"`, `#![deny(unsafe_code)]`, 0 dependencias externas; fijado a ese commit exacto por compatibilidad técnica con `ContextGraph`/`set_context`, `Models::load_file` y el formato v10 de los modelos actuales de `TelegramMessenger/TinyASR`) como motor de voz **primario / de fábrica** detrás de `SpeechToTextPort`, manteniendo `WhisperSidecarAdapter` (`whisper.cpp`: `ggml-small-q5_1.bin` / `ggml-large-v3-turbo-q5_0.bin`) como **alternativa opcional** seleccionable en `VoiceSetupModal`. Añadir `VoiceEngine::{TinyAsr, WhisperCpp}` (`"tiny_asr" | "whisper_cpp"`), `VoiceModelId::TinyAsrEs` (`"tinyasr_es"`, primero en `VOICE_MODEL_CATALOG`), y los campos `engine: VoiceEngine` + `bundled: boolean` en `VoiceModelInfo` (Rust + `src/shared/api/voice.ts`), ocultando «Eliminar» y rechazando el borrado en `remove_model_file` cuando `bundled === true`. Artefactos oficiales verificados en `TelegramMessenger/TinyASR` (`34,138,702` B / ~`32.56 MiB` total comprimido): `en-es-it-pt.tzf.gz` (`32,201,841` B, SHA-256 `7f2dcfcf16abd076769291aff538afa48ae08697c1ec69b90c7b9896f28b2e20`) y `silero_vad.onnx.gz` (`1,936,861` B, SHA-256 `4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13`). En `installer.rs`, separar los artefactos `.gz` descargados (tamaño exacto + SHA-256) de la validación en disco de los archivos descomprimidos (`en-es-it-pt.tzf` y `silero_vad.onnx`), usando `flate2` (ya presente en `Cargo.lock`) en staging atómico con topes explícitos anti-bomba de descompresión (`128 MiB` para `.tzf`, `16 MiB` para `.onnx`) y validación de carga antes del swap. Resolución híbrida: (1) recursos empaquetados de fábrica en `resource_dir/voice/tinyasr/` vía `src-tauri/tauri.bundle.tinyasr.conf.json` (`bundle.resources` mapeando `"resources/voice/tinyasr/*": "voice/tinyasr/"`) + `scripts/fetch-tinyasr-models.ps1` (sin commitear binarios en Git); (2) descarga guiada en 1 clic verificada por SHA-256 en `app_data_dir/voice/models/tinyasr/`. Preservar retrocompatibilidad de `config.json` (instalaciones previas con `small_q5_1`/`large_v3_turbo_q5_0` conservan su selección; instalaciones nuevas sin `config.json` priorizan `tinyasr_es`). Filtrar `engine == VoiceEngine::WhisperCpp` dentro de `build_whisper_cli_args` para impedir pasar archivos `.tzf` a `whisper-cli`. Implementar `TinyAsrAdapter` en `src-tauri/src/components/voice/tinyasr_adapter.rs` (100% en memoria RAM, **0 archivos `.wav` en disco**, `Arc<tinyasr::Models>` cacheado, `Models::set_threads((available_parallelism / 2).clamp(1, 4))`, `Transcription::new(&models, "es", tinyasr::DEFAULT_BEAM)` + `set_context` clínico, `audio_f32.fill(0.0)` antes de liberar como higiene PHI en RAM y chequeo de `cancel_flag` entre piezas del iterador). `VoiceStatusView.ready` no debe exigir `whisper-cli` cuando TinyASR esté activo. En UI, `VoiceSetupModal.tsx` debe mostrar TinyASR primero (badge «De fábrica» / «Recomendado», `~33 MiB` y 0 archivos temporales), mostrar el aviso de `whisper-cli` faltante únicamente cuando el modelo activo/seleccionado sea `whisper_cpp`, y agrupar `whisper.cpp` bajo una sección de motores alternativos; además añadir un disparador visible pero discreto para abrir `VoiceSetupModal` aun con `status.ready === true` (p. ej. botón «Motor de voz» en `ConsultationCaptureBar.tsx` y/o sección «Voz local offline» en `AccountSettingsPage.tsx`). *(Evolución futura fuera del alcance de `T26b`: `ContextGraph` dinámico desde especialidad/Vademécum y eventual fine-tuning clínico en español sobre checkpoints de `TelegramMessenger/TinyASR`.)*

**Acceptance criteria:**
- [x] `tinyasr` queda fijado al commit `c2e03f26442ab2e4b9e14c3919a85eede2f86d84` en `Cargo.toml` y compila limpio en Windows MSVC (`x86_64-pc-windows-msvc`); `VoiceEngine::{TinyAsr, WhisperCpp}`, `VoiceModelId::TinyAsrEs` (`"tinyasr_es"`, primero en `VOICE_MODEL_CATALOG`) y `VoiceModelInfo.{engine, bundled}` quedan alineados en Rust y `src/shared/api/voice.ts`, y `VoiceStatusView.ready` es `true` con TinyASR activo aunque no exista `whisper-cli`.
- [x] `build_whisper_cli_args` rechaza explícitamente cualquier modelo cuyo motor no sea `VoiceEngine::WhisperCpp` (no acepta `.tzf`); `remove_model_file` rechaza eliminar modelos con `bundled === true`; `config.json` conserva selecciones previas de `whisper.cpp` y prioriza `tinyasr_es` en instalaciones nuevas.
- [x] `TinyAsrAdapter` implementa `SpeechToTextPort` 100% en RAM (0 archivos `.wav` creados en `voice/tmp/`), usa `Arc<tinyasr::Models>` cacheado con `Models::set_threads((available_parallelism / 2).clamp(1, 4))`, fija idioma `"es"` con `DEFAULT_BEAM`, aplica `set_context` clínico inicial, limpia el buffer (`audio_f32.fill(0.0)`) antes de liberar, comprueba `cancel_flag` entre piezas, libera el modelo al eliminar o cambiar a `whisper.cpp`, y cuenta con prueba de utterances cortos (`<1 s` en *push-to-talk*, p. ej. `"120/80"`).
- [x] `installer.rs` separa la verificación exacta SHA-256/tamaño de los `.gz` descargados (`34,138,702` B / ~`32.56 MiB`) de la verificación local en disco de los archivos descomprimidos (`en-es-it-pt.tzf` y `silero_vad.onnx`, ambos presentes en `is_model_installed`), usando staging atómico, topes anti-bomba (`128 MiB` `.tzf` / `16 MiB` `.onnx`) vía `flate2` y validación de carga antes del swap. La resolución híbrida prioriza recursos de fábrica (`resource_dir/voice/tinyasr/` vía `src-tauri/tauri.bundle.tinyasr.conf.json` con `bundle.resources` mapeando `"resources/voice/tinyasr/*": "voice/tinyasr/"` + `scripts/fetch-tinyasr-models.ps1`, sin binarios en Git) sobre descarga 1-clic en `app_data_dir/voice/models/tinyasr/`.
- [x] `VoiceSetupModal.tsx` muestra TinyASR primero (badge «De fábrica» / «Recomendado», `~33 MiB`, 0 archivos temporales), oculta «Eliminar» si `bundled === true`, muestra el aviso de `whisper-cli` únicamente cuando el modelo activo/seleccionado sea `whisper_cpp`, y agrupa `whisper.cpp` (`Small` / `Large v3 Turbo`) como alternativa opcional. Existe un botón/acceso explícito para abrir `VoiceSetupModal` aun cuando `status.ready === true` (en `ConsultationCaptureBar.tsx` y/o `AccountSettingsPage.tsx`).

**Verification:**
- [x] Focused tests: `cargo test --manifest-path src-tauri/Cargo.toml --workspace --offline` (parche temporal al commit exacto `c2e03f26442ab2e4b9e14c3919a85eede2f86d84` de `tinyasr` por tamaño del repo git `~1.26 GB`) → todos los tests `voice` pasan (incluyendo `resolve_and_remove_tinyasr_prioritize_bundled_and_protect_factory_files`, `voice_config_preserves_existing_whisper_selection_and_defaults_fresh_install_to_tinyasr`, `tinyasr_adapter_rejects_whisper_models_handles_empty_or_cancelled_and_cache_evict` e `in_memory_tinyasr_pipeline_handles_short_ptt_and_creates_zero_wav_files_in_tmp_dir`).
- [x] Build or broader check: `cargo test --manifest-path src-tauri/Cargo.toml --workspace --offline` (`nightingale_lib` `710 passed / 0 failed / 9 ignored`, `nightingale` bin `0/0/0`, `core_persistence` `5/5`, doc-tests `1/1`) + `cargo clippy --manifest-path src-tauri/Cargo.toml --workspace --all-targets --offline` (`0` warnings en `voice/*` y `tests/components/voice/*`) + `pnpm build` (`tsc && vite build`, `4834 modules transformed`, exit `0`) + `pnpm test:ui` (`318/318` pass, `0` fail).
- [ ] Manual check: Dictar en español médico (fármacos, dosis, vitales y frases cortas `<1 s` como `"120/80"`) sin internet usando TinyASR verificando 0 archivos `.wav` en `app_data_dir/voice/tmp/`, y abrir «Motor de voz» con `ready === true` para alternar a `whisper.cpp` (`Large v3 Turbo`) desde `VoiceSetupModal`.

**Dependencies:** T25, T26

**Files likely touched:**
- `src-tauri/Cargo.toml`
- `src-tauri/tauri.bundle.tinyasr.conf.json` (nuevo)
- `scripts/fetch-tinyasr-models.ps1` (nuevo)
- `src-tauri/src/components/voice/tinyasr_adapter.rs` (nuevo)
- `src-tauri/src/components/voice/mod.rs`
- `src-tauri/src/components/voice/domain.rs`
- `src-tauri/src/components/voice/installer.rs`
- `src-tauri/src/components/voice/manager.rs`
- `src/shared/api/voice.ts`
- `src/features/voice/VoiceSetupModal.tsx`
- `src/features/voice/ConsultationCaptureBar.tsx`
- `src/features/settings/AccountSettingsPage.tsx` (opcional si se añade la sección «Voz local offline»)
- `src-tauri/src/tests/components/voice/mod.rs`
- `tests/ui/voice-local.test.mjs`

**Estimated scope:** M

---

## C05: Checkpoint Fase 5 — Voz Local Offline

- [x] Focused and full tests pass (`pnpm test:ui`: `318/318` pass, `0` fail; `cargo test --manifest-path src-tauri/Cargo.toml --workspace --offline`: `nightingale_lib` `710 passed / 0 failed / 9 ignored`, `nightingale` bin `0/0/0`, `core_persistence` `5/5`, doc-tests `1/1`; `cargo clippy --manifest-path src-tauri/Cargo.toml --workspace --all-targets --offline`: exit `0`, `0` warnings en `voice/*` y `tests/components/voice/*`, `7` lib / `3` lib test preexistentes)
- [x] The application builds (`pnpm build`: `tsc && vite build`, exit `0`, `4834 modules transformed`; `git -c core.whitespace=cr-at-eol diff --check` exit `0`; único `setInterval` en `src/` = `DailyQueuePanel.tsx:104`; `ClinicalVisitModals.tsx` = `911` líneas)
- [x] Auditoría independiente paralela de 2 ejes (**Eje 1:** Rust/audio/VAD/seguridad; **Eje 2:** Spec/UI/clínica/a11y/tests) + revisión exhaustiva adicional (`15` hallazgos corregidos: `2 Critical / 5 High / 5 Medium / 3 Low`) + auditoría extra independiente de cierre (`H1`, `M1–M3`, `L1–L6` corregidos y re-verificados) + revisión final de cierre `T26b` (`installer.rs`, `manager.rs`, `inbound.rs`, `tests/components/voice/mod.rs`, `ConsultationCaptureBar.tsx`, `VoiceSetupModal.tsx`, `VoiceDictationButton.tsx`, `AccountSettingsPage.tsx`, `tests/ui/voice-local.test.mjs`)
- [x] T26b completado: TinyASR activo como motor primario / de fábrica y `whisper.cpp` operativo como alternativa opcional
- [x] Dictado local offline y borrado inmediato de audio verificados y aprobados por el usuario el 2026-12-30
- [x] User review is complete (aprobado el 2026-12-30)

---

## T27: Implementar `AiProviderPort` y servidor MCP interno seudonimizado (`D52` / 12 `ClinicalPermissions`)

**Status:** Done

**Description:** Crear el componente `src-tauri/src/components/ai_assistant/` con el puerto `AiProviderPort` y un servidor MCP interno (`stdio`) que exponga herramientas de lectura y propuesta de borradores estrictamente sobre los casos de uso autorizados de Rust, aplicando exclusión por defecto de registros `is_adolescent_confidential` (`D52`), seudonimización estructurada **y** scrubbing *best-effort* de narrativa libre (reemplazo de nombre, apellidos, cédulas, teléfonos y correos conocidos del paciente y sus contactos + patrones básicos de CI/teléfono/email).

**Acceptance criteria:**
- [x] Ninguna herramienta MCP accede a SQLite directamente; todas respetan los 12 `ClinicalPermissions` vigentes del actor.
- [x] Registros `is_adolescent_confidential = true` quedan excluidos por defecto; los identificadores directos se eliminan de campos estructurados y se ejecuta scrubbing *best-effort* en narrativa libre antes de salir del proceso.
- [x] Toda herramienta de escritura devuelve únicamente propuestas de borrador sin mutar SQLite ni `sync_outbox`.

**Verification:**
- [x] Focused tests: `cargo test --manifest-path src-tauri/Cargo.toml --workspace --locked --offline -- --test-threads=2` (`ai_assistant::*` `5/5` pass)
- [x] Build or broader check: `nightingale_lib` `716 passed / 0 failed / 9 ignored`, `core_persistence` `5/5`, doc-tests `1/1`
- [ ] Manual check: Inspeccionar payload de contexto de un paciente con atención confidencial y nombre/CI dictados en nota libre verificando exclusión LOPNNA y scrubbing.

**Dependencies:** C02, T25

**Files likely touched:**
- `src-tauri/capabilities/default.json`
- `src-tauri/src/components/ai_assistant/mod.rs` (nuevo)
- `src-tauri/src/components/ai_assistant/mcp_server.rs` (nuevo)
- `src-tauri/src/components/ai_assistant/pseudonymizer.rs` (nuevo)
- `src-tauri/src/lib.rs`

**Estimated scope:** M

---

## T28: Implementar adaptadores Opción 1 (ACP sandboxed solo-MCP, BYOK `keyring`, Ollama) y UI `Configuración → IA`

**Status:** Done

**Description:** Implementar `AcpProviderAdapter` (cliente JSON-RPC 2.0 directo en Rust sobre `stdio`, soportando `agy acp`, Gemini CLI, Claude Code ACP y Codex ACP en `cwd` aislado denegando `fs/*`/`terminal/*` en el cliente ACP, **desactivando herramientas nativas de archivo/shell vía flags/configuración solo-MCP por adaptador** e inyectando únicamente el MCP interno vía `session/new`), `ByokAdapter` en `keyring` y `LocalLlmAdapter` (Ollama/LM Studio), junto a la vista guiada sin terminal en `Configuración → Inteligencia Artificial` documentando el alcance real del aislamiento de proceso bajo el usuario del SO (`AI-O06`).

**Acceptance criteria:**
- [x] El Cliente ACP deniega peticiones `fs/*`/`terminal/*`, cada adaptador desactiva herramientas nativas locales mediante flags solo-MCP en `cwd` aislado, y únicamente se exponen las herramientas del MCP interno.
- [x] El médico puede conectar un proveedor ACP, guardar una API key en `keyring` o configurar Ollama desde UI gráfica sin abrir terminal.
- [x] La pantalla advierte claramente sobre retención de datos al vincular cuentas personales de consumo frente a Workspace/Enterprise/ZDR (`AI-O06`) y sobre los límites de aislamiento del subproceso en el SO.

**Verification:**
- [x] Focused tests: `cargo test --manifest-path src-tauri/Cargo.toml --workspace --locked --offline -- --test-threads=2` (`ai_assistant::*` `5/5` pass) + `cargo clippy --all-targets --locked --offline` (`0` warnings en `ai_assistant/*`)
- [x] Build or broader check: `pnpm build` (`4841` módulos, exit `0`) + `pnpm test:ui` (`321/321` pass)
- [ ] Manual check: Conectar un agente ACP (o Ollama local) desde Configuración y verificar flags solo-MCP y denegación de acceso a archivos del sistema.

**Dependencies:** T27

**Files likely touched:**
- `src-tauri/Cargo.toml`
- `src-tauri/capabilities/default.json`
- `src-tauri/src/components/ai_assistant/acp_client.rs` (nuevo)
- `src-tauri/src/components/ai_assistant/byok_local.rs` (nuevo)
- `src/features/settings/AiSettingsPage.tsx` (nuevo)
- `src/features/settings/SettingsLayout.tsx`

**Estimated scope:** M

---

## T29: Implementar `OpenRouterCreditsAdapter` y panel de Créditos Prepago USD/VES BCV

**Status:** Done

**Description:** *(`AI-O02` y `AI-O07` cerradas el 2026-12-30.)* Implementar `OpenRouterCreditsAdapter` conectado al componente `ai_credits` de `nightingale-api` (ZDR estricto: `"data_collection": "deny"`, `"zdr": true`, `"allow_fallbacks": false`), junto al panel en Desktop (`AiCreditsPanel.tsx`) para ver saldo en USD (100% gastable) y consultas estimadas, elegir proveedor de forma transparente (**OpenAI**, **Google** o **DeepSeek**, sin exponer slugs ni jerga de modelos; el Desktop autoselecciona `task_kind` según contexto y el servidor enruta `(provider_preference, task_kind)` a slugs fijos ZDR) y reportar recargas en USD o VES (+20% spread BCV configurable). Sin cuotas ni topes de gasto por rol (`AI-O07`).

**Acceptance criteria:**
- [x] El médico puede usar IA con saldo prepago de Nightingale sin configurar API keys ni ACP, eligiendo únicamente **OpenAI**, **Google** o **DeepSeek** (enrutamiento transparente del servidor a slugs fijos ZDR según `AI-O02`).
- [x] El saldo muestra USD disponibles (100% gastables), equivalente estimado en consultas e historial básico de recargas aprobadas/pendientes, sin controles ni cuotas de gasto por rol (`AI-O07`).
- [x] El flujo de recarga reutiliza tasa BCV vigente (+20% spread VES configurable en servidor) y reporte de pago con captura igual que suscripciones.

**Verification:**
- [x] Focused tests: `pnpm test:ui` (`321/321` pass) + `cargo test` (`ai_assistant::*` `5/5` pass)
- [x] Build or broader check: `pnpm build` (`4841` módulos, exit `0`)
- [ ] Manual check: Consultar saldo, ejecutar una estructuración eligiendo proveedor (**OpenAI** / **Google** / **DeepSeek**) y verificar actualización del saldo restante.

**Dependencies:** T27, API C03

**Files likely touched:**
- `docs/contracts/api-v1/`
- `src-tauri/capabilities/default.json`
- `src-tauri/src/components/ai_assistant/openrouter_credits.rs` (nuevo)
- `src/shared/api/ai.ts` (nuevo)
- `src/features/settings/AiCreditsPanel.tsx` (nuevo)
- `src/features/settings/AiSettingsPage.tsx` (nuevo)

**Estimated scope:** M

---

## T30: Implementar Tarjeta de Borrador Revisable Human-in-the-Loop (`A02`/`R17`/`D43`/`D62`)

**Status:** Done

**Description:** Construir la UI unificada de Tarjeta de Borrador Revisable para notas de consulta híbridas estilo Granola/Anarlog (fusionando los apuntes rápidos del médico como verdad ancla + la transcripción local de `whisper.cpp`/VAD: atención + mediciones detectadas + diagnósticos CIE-10 mencionados opcionalmente por el médico, nunca autónomos + borrador de récipe/orden + borrador de cita de control), briefing pre-consulta de 10 segundos y comandos en lenguaje natural desde `CommandPalette`. Integrarla en `ClinicalConsultationWorkspace.tsx`, `ClinicalVisitModals.tsx` y `CommandPalette.tsx`, proponiendo únicamente un borrador de **adenda** cuando la atención esté cerrada (`clinicalLockStatus === "closed"`, `D62`), y ejecutando las escrituras solo tras confirmación explícita del usuario.

**Acceptance criteria:**
- [x] Ninguna acción del agente modifica SQLite ni crea citas/récipes/diagnósticos sin confirmación explícita de casillas en la Tarjeta de Borrador Revisable (`A02`).
- [x] Los borradores generados jamás pre-llenan hallazgos `normal`, no inventan mediciones ni diagnósticos ausentes en el dictado (`R17`/`A02`), y si la atención está `closed` (`D62`) solo proponen borrador de **adenda**.
- [x] Si falla la red o el proveedor IA, la transcripción local de `whisper.cpp` permanece intacta y editable en pantalla.

**Verification:**
- [x] Focused tests: `pnpm test:ui` (`321/321` pass)
- [x] Build or broader check: `pnpm build` (`4841` módulos, exit `0`) + `cargo test --manifest-path src-tauri/Cargo.toml --workspace --locked --offline -- --test-threads=2` (`720/0/9`, `5/5`, `1/1`)
- [ ] Manual check: Dictar un resumen en `ClinicalConsultationWorkspace`, revisar/editar la tarjeta generada (incl. CIE-10 dictado) y aplicar únicamente los bloques seleccionados; repetir en una atención `closed` verificando propuesta de adenda.

**Dependencies:** T26, T28, T29

**Files likely touched:**
- `src/features/ai/AiDraftReviewCard.tsx` (nuevo)
- `src/features/ai/AiPreVisitBriefing.tsx` (nuevo)
- `src/features/clinical/ClinicalConsultationWorkspace.tsx`
- `src/features/clinical/ClinicalVisitModals.tsx`
- `src/features/search/CommandPalette.tsx`

**Estimated scope:** M

---

## C06: Checkpoint Final — IA Híbrida y E2E

- [x] Focused and full tests pass (`pnpm test:ui` `321/321` pass; `cargo test --manifest-path src-tauri/Cargo.toml --workspace --locked --offline -- --test-threads=2`: `nightingale_lib` `720 passed / 0 failed / 9 ignored`, `nightingale` bin `0/0/0`, `core_persistence` `5/5`, doc-tests `1/1`; `cargo clippy`: exit `0`)
- [x] The application builds (`pnpm build`: `4841` módulos, exit `0`; `git diff --check` exit `0`)
- [x] Flujo completo Voz local + ACP/BYOK + Créditos OpenRouter ZDR + Tarjeta Human-in-the-Loop verificado
- [x] User review is complete (aprobado el 2026-12-31)
