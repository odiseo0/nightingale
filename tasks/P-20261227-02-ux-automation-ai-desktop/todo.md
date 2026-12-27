# Task List: P-20261227-02-ux-automation-ai-desktop

**Plan:** [plan.md](plan.md)  
**Updated:** 2026-12-27

## T01: Retirar `headsss` de Tamizajes (`D52`) y corregir defaults `R17` en Odontopediatría y Tamizajes

**Status:** Todo

**Description:** Eliminar `headsss` del catálogo de tamizajes no confidenciales en `pediatric-helpers.ts` / `ClinicalPediatricDevelopmentPanel.tsx` para preservar la confidencialidad adolescente (`D52`), dejar `riskBand` sin preselección obligatoria y corregir `hygieneGuidance`/`dietCounseling` y banda etaria automática en `ClinicalPediatricDentistryPanel.tsx` (`R17`).

**Acceptance criteria:**
- [ ] `headsss` no aparece como instrumento sin protección LOPNNA en `ClinicalPediatricDevelopmentPanel.tsx` y redirige a `ClinicalPediatricAdolescentPanel.tsx` si el módulo está activo.
- [ ] El modal de tamizaje inicia con `riskBand` vacío (`""`) exigiendo selección explícita, y sugiere banda orientativa sin imponerla en `mchat_rf`/`phq9a`/`epds`.
- [ ] `ClinicalPediatricDentistryPanel.tsx` inicia `hygieneGuidance` y `dietCounseling` en `false` y deriva `ageGuidanceBand`/`eruptionStage` desde `birthDate`.

**Verification:**
- [ ] Focused tests: `pnpm test:ui`
- [ ] Build or broader check: `pnpm build`
- [ ] Manual check: Abrir Tamizajes y Odontopediatría en un paciente adolescente y un lactante y confirmar ausencia de `headsss` sin candado LOPNNA y cero valores pre-llenados en `true`/`low`.

**Dependencies:** None

**Files likely touched:**
- `src/features/clinical/pediatric-helpers.ts`
- `src/features/clinical/ClinicalPediatricDevelopmentPanel.tsx`
- `src/features/clinical/ClinicalPediatricDentistryPanel.tsx`

**Estimated scope:** S

---

## T02: Corregir `R17` en Periodontograma, retirar `"16"` hardcodeado en Sesiones/Lab y corregir prop de error dental

**Status:** Todo

**Description:** Evitar el pre-llenado de `probingDepthMm = 2` como examinado en sitios vacíos de `ClinicalPeriodontogramPanel.tsx` (`R17`), retirar el valor inicial `"16"` en `ClinicalDentalSessionsPanel.tsx` y `ClinicalDentalLabPanel.tsx`, y corregir `sectionErrors.specialtyTemplates` en `ClinicalRecordSectionView.tsx`.

**Acceptance criteria:**
- [ ] Los sitios no sondeados de un periodontograma nuevo no se persisten como `PS=2` normal sin acción del clínico (`R17`), y se sugiere marcar `missing`/`implant` desde el odontograma.
- [ ] `teethInput` inicia vacío en Sesiones técnicas y Laboratorio dental, ofreciendo chips de piezas activas del odontograma.
- [ ] `ClinicalDentalSection` recibe `sectionErrors.dental ?? null` en `ClinicalRecordSectionView.tsx`.

**Verification:**
- [ ] Focused tests: `pnpm test:ui`
- [ ] Build or broader check: `pnpm build`
- [ ] Manual check: Crear un periodontograma sondeando solo 1 cuadrante y abrir Sesiones/Lab verificando que ningún campo se pre-llene con `"16"` o `2 mm` no medido.

**Dependencies:** None

**Files likely touched:**
- `src/features/clinical/ClinicalPeriodontogramPanel.tsx`
- `src/features/clinical/ClinicalDentalSessionsPanel.tsx`
- `src/features/clinical/ClinicalDentalLabPanel.tsx`
- `src/features/clinical/ClinicalRecordSectionView.tsx`

**Estimated scope:** M

---

## T03: Corregir duración de hueco libre en `BookingForm`, `reviewRoute()`/hora en `SyncReviewPage`, filtro profesional en Horarios y `fieldKey` en Plantillas

**Status:** Todo

**Description:** Corregir cuatro bugs operativos verificados en Agenda, Sync y Configuración: calcular `endClock` por duración del servicio al agendar desde un hueco libre, completar `reviewRoute()` y eliminar la hora duplicada en `SyncReviewPage`, filtrar las 3 tablas de `ScheduleSettingsPage` por `professionalId`, y evitar que `fieldKey` quede truncado al primer carácter en `ClinicalTemplateSettingsPage`.

**Acceptance criteria:**
- [ ] Al clicar un hueco libre de varias horas en Agenda, `BookingForm` propone `inicio + effectiveDurationMinutes` en lugar de todo el hueco.
- [ ] `SyncReviewPage` mapea las 18 entidades en `reviewRoute()` a su ruta real y muestra fecha + rango horario sin duplicar la hora de inicio.
- [ ] `ScheduleSettingsPage` filtra reglas/excepciones/bloqueos por el profesional activo y `ClinicalTemplateSettingsPage` deriva `fieldKey` completo de la etiqueta hasta publicar.

**Verification:**
- [ ] Focused tests: `pnpm test:ui`
- [ ] Build or broader check: `pnpm build`
- [ ] Manual check: Agendar desde un hueco de 4 h en Agenda, revisar una plantilla nueva y comprobar que `fieldKey` refleja la etiqueta completa.

**Dependencies:** None

**Files likely touched:**
- `src/features/appointments/BookingForm.tsx`
- `src/features/sync/SyncReviewPage.tsx`
- `src/features/scheduling/ScheduleSettingsPage.tsx`
- `src/features/settings/ClinicalTemplateSettingsPage.tsx`

**Estimated scope:** M

---

## T04: Reemplazar `timeZone="America/Caracas"` hardcodeado por `account.timeZone` en Inventario

**Status:** Todo

**Description:** Reemplazar la zona horaria fija `"America/Caracas"` por `account.timeZone` (desde `getAccountView()` / contexto de cuenta) en las 4 vistas de Inventario afectadas.

**Acceptance criteria:**
- [ ] `InventoryItemDetailPage`, `InventoryItemModal`, `InventoryQuickRestockModal` e `InventoryReceiveOrderModal` pasan `account.timeZone` (fallback `"UTC"`) a `<DatePicker>`.
- [ ] Ninguna vista de `src/features/inventory/` conserva `"America/Caracas"` hardcodeado.

**Verification:**
- [ ] Focused tests: `pnpm test:ui`
- [ ] Build or broader check: `pnpm build`
- [ ] Manual check: Abrir creación de artículo e ingreso rápido de lote en Inventario y comprobar fechas consistentes con la zona de la cuenta.

**Dependencies:** None

**Files likely touched:**
- `src/features/inventory/InventoryItemDetailPage.tsx`
- `src/features/inventory/InventoryItemModal.tsx`
- `src/features/inventory/InventoryQuickRestockModal.tsx`
- `src/features/inventory/InventoryReceiveOrderModal.tsx`

**Estimated scope:** XS

---

## T05: Podar código muerto clínico y operativo (`ClinicalEditorLegacyFields`, `AppointmentListPage`, `BookingSummary`, etc.)

**Status:** Todo

**Description:** Eliminar archivos y bloques 100% muertos o inaccesibles en producción (`ClinicalEditorLegacyFields.tsx`, `ClinicalDentalSessionsAndLabPanel.tsx`, `AppointmentListPage.tsx`, `BookingSummary.tsx`, JSX muerto de `AvailabilityPicker.tsx`, `BOOKING_DRAFT_KEY` y el modo standalone sin uso de `MetricsTab.tsx`), actualizando las referencias de pruebas afectadas.

**Acceptance criteria:**
- [ ] Los 4 archivos sin consumidores (`ClinicalEditorLegacyFields.tsx`, `ClinicalDentalSessionsAndLabPanel.tsx`, `AppointmentListPage.tsx`, `BookingSummary.tsx`) quedan eliminados y su rama en `ClinicalEditorPage.tsx` retirada.
- [ ] `AvailabilityState` se mueve a `booking-helpers.ts` y `AvailabilityPicker.tsx` queda eliminado; `MetricsTab.tsx` conserva solo el flujo consumido por `AnalyticsPage.tsx`.
- [ ] `pnpm build` y `pnpm test:ui` pasan sin imports rotos ni regresiones.

**Verification:**
- [ ] Focused tests: `pnpm test:ui`
- [ ] Build or broader check: `pnpm build`
- [ ] Manual check: Navegar por Agenda, Nueva cita, Editor clínico, Odontología y Analítica confirmando carga normal sin errores en consola.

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

- [ ] Focused and full tests pass (`pnpm test:ui`, `cargo test --workspace --locked`)
- [ ] The application builds (`pnpm build`)
- [ ] Regresiones `R17`/`D52` y bugs críticos verificados manualmente
- [ ] User review is complete

---

## T06: Agregar wakeup reactivo de `start_watch` ante escrituras en `sync_outbox` y emitir eventos push Tauri (`nightingale://*`)

**Status:** Todo

**Description:** Incorporar un canal `tokio::sync::Notify` con debounce (300–800 ms) en `DesktopSession` para despertar `start_watch` cada vez que `record_operation` persista en `sync_outbox`, y emitir eventos Tauri (`nightingale://sync-completed`, `nightingale://outbox-changed`, `nightingale://account-changed`) desde Rust.

**Acceptance criteria:**
- [ ] Toda escritura local en `sync_outbox` despierta el ciclo de sincronización en <1 s cuando hay conexión sin esperar un evento SSE externo.
- [ ] Rust emite `nightingale://sync-completed`, `nightingale://outbox-changed` y `nightingale://account-changed` con payload mínimo sin secretos ni PHI.
- [ ] Sin conexión, el debounce falla de forma silenciosa y conserva la operación en `sync_outbox` sin errores bloqueantes.

**Verification:**
- [ ] Focused tests: `cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked sync'`
- [ ] Build or broader check: `cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked'`
- [ ] Manual check: Crear una cita/nota local con red activa y comprobar sincronización automática en <2 s sin pulsar sincronizar manualmente.

**Dependencies:** C01

**Files likely touched:**
- `src-tauri/src/components/identity/desktop.rs`
- `src-tauri/src/components/sync/application.rs`
- `src-tauri/src/components/sync/events.rs`
- `src-tauri/src/lib.rs`

**Estimated scope:** M

---

## T07: Crear `SessionAccessContext` en `AppLayout` suscrito a eventos Tauri, corregir `logout()` y retirar `setInterval` de polling

**Status:** Todo

**Description:** Elevar `coreStatus`, `accountScreen`, `clinicalAccess`, `billingAccess` e `inventoryAccess` a un `SessionAccessContext` compartido que escuche eventos `nightingale://*`, arreglar `logout()` en `DevicesSettingsPage.tsx` para invocar `refreshCore()` de inmediato, y retirar los `setInterval` de polling en producción.

**Acceptance criteria:**
- [ ] Cambiar de ruta en `AppLayout` no dispara re-consultas redundantes de `getAccountView`, `getCoreStatus` ni `get*Access`.
- [ ] Se retiran los `setInterval` de `AppLayout`, `AccessPage`, `AccountSettingsPage`, `ScheduleSettingsPage`, `ServicesPage`, `AgendaPage` y `SyncReviewPage`, reemplazados por suscripción a `nightingale://*`.
- [ ] Pulsar «Cerrar sesión en este equipo» en `DevicesSettingsPage.tsx` transiciona inmediatamente a `/acceso`.

**Verification:**
- [ ] Focused tests: `pnpm test:ui`
- [ ] Build or broader check: `pnpm build`
- [ ] Manual check: Navegar entre Agenda, Pacientes, Facturación y Configuración verificando actualización reactiva tras mutaciones y cierre de sesión inmediato.

**Dependencies:** T06

**Files likely touched:**
- `src/app/AppLayout.tsx`
- `src/app/SessionAccessContext.tsx`
- `src/features/settings/DevicesSettingsPage.tsx`
- `src/features/appointments/AgendaPage.tsx`
- `src/features/settings/AccountSettingsPage.tsx`

**Estimated scope:** M

---

## T08: Implementar `patients_list_directory` en 1 consulta SQLite y optimizar getters en Rust

**Status:** Todo

**Description:** Añadir el comando compuesto `patients_list_directory` en `patients` para resolver búsqueda `q`, `status`, `completionStatus`, `ageStage`, filtro real `upcoming`, contacto responsable y próxima/última cita en 1 consulta SQLite (eliminando el bucle de 20 páginas y los 16 IPCs N+1 de `PatientsPage.tsx`), además de añadir `WHERE` indexados en getters individuales de `patients` y `appointments`.

**Acceptance criteria:**
- [ ] `patients_list_directory` devuelve paginación y `total` exactos para los filtros `upcoming` y `ageStage` sin descargas múltiples ni filtrado en JS.
- [ ] `appointments_get_appointment` y `patients_list_patient_contacts` consultan por ID con `WHERE` sin cargar toda la tabla de la cuenta en memoria.
- [ ] `PatientsPage.tsx` consume `patients_list_directory` con 1 solo IPC por cambio de página/filtro.

**Verification:**
- [ ] Focused tests: `cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked patients'`
- [ ] Build or broader check: `pnpm build && pnpm test:ui`
- [ ] Manual check: Aplicar filtros «Con cita próxima» y etapa pediátrica en `/pacientes` comprobando resultados exactos y paginación consistente.

**Dependencies:** C01

**Files likely touched:**
- `src-tauri/src/components/patients/adapters/inbound_profiles.rs`
- `src-tauri/src/components/patients/adapters/outbound.rs`
- `src-tauri/src/components/appointments/adapters/outbound.rs`
- `src/shared/api/patients.ts`
- `src/features/patients/PatientsPage.tsx`

**Estimated scope:** M

---

## T09: Implementar cambio multi-cuenta local-first en Rust y simplificar shell (`AppLayout` + breadcrumbs)

**Status:** Todo

**Description:** Añadir `identity_list_local_accounts` e `identity_switch_account` local-first en Rust (cambiando de cuenta previamente activada desde SQLite en <5 ms sin exigir 3 HTTP online ni logout, revalidando en segundo plano) y simplificar `AppLayout.tsx`/`navigation.ts` con menú de cuenta en `app-identity`, retiro de `/acceso` fijo cuando la sesión está activa, botón `+ Crear` en desktop y breadcrumbs de 2 niveles en Configuración.

**Acceptance criteria:**
- [ ] Un usuario con ≥2 cuentas activadas en el equipo puede cambiar entre ellas offline/online desde el menú del footer `app-identity` sin cerrar sesión.
- [ ] `Acceso` desaparece de la navegación principal cuando `signedIn && accountId && access === "active"`.
- [ ] Las 7 subrutas de `/configuracion/*` muestran breadcrumb de 2 niveles y `AppLayout` incluye botón `+ Crear` en desktop.

**Verification:**
- [ ] Focused tests: `cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked identity'`
- [ ] Build or broader check: `pnpm build && pnpm test:ui`
- [ ] Manual check: Cambiar de consulta desde el menú de identidad, abrir `+ Crear` en desktop y navegar por `/configuracion/*` comprobando breadcrumbs.

**Dependencies:** T06, T07

**Files likely touched:**
- `src-tauri/src/components/identity/desktop.rs`
- `src-tauri/src/components/identity/inbound.rs`
- `src/app/AppLayout.tsx`
- `src/app/navigation.ts`
- `src/features/identity/AccessPage.tsx`

**Estimated scope:** M

---

## T10: Convertir `DatePicker` y `TimePicker` en híbridos, crear `Combobox` buscable, mejorar `Modal` y `ToastHost`

**Status:** Todo

**Description:** Mejorar los 5 primitivos en `src/components/primitives/`: permitir tecleo directo (`DD/MM/YYYY`, `YYYY-MM-DD`, `DDMMYYYY`) y arreglar foco entre meses en `DatePicker`, permitir tecleo `HH:MM` y cierre automático en `TimePicker`, crear `Combobox` buscable sin acentos, añadir `Ctrl/Cmd+Enter` + fix de foco en modales anidados en `Modal`, y mostrar `ToastHost` sobre modales sin `MutationObserver` global.

**Acceptance criteria:**
- [ ] `DatePicker` y `TimePicker` aceptan entrada directa por teclado manteniendo sincronizado el popover calendario/selector.
- [ ] `Modal` envía su formulario interno con `Ctrl/Cmd+Enter` y restaura el foco correctamente al cerrar modales anidados.
- [ ] `ToastHost` permanece visible encima de `<dialog open>` sin `MutationObserver` en `document.body` ni `setInterval(250ms)`.

**Verification:**
- [ ] Focused tests: `pnpm test:ui`
- [ ] Build or broader check: `pnpm build`
- [ ] Manual check: Teclear `12/04/1980` en nacimiento y `0930` en cita, abrir un modal hijo y cerrarlo verificando foco y toast visible.

**Dependencies:** None

**Files likely touched:**
- `src/components/primitives/DatePicker.tsx`
- `src/components/primitives/TimePicker.tsx`
- `src/components/primitives/Combobox.tsx`
- `src/components/primitives/Modal.tsx`
- `src/components/primitives/ToastHost.tsx`

**Estimated scope:** M

---

## T11: Implementar `useKeyboardShortcuts` y ampliar `CommandPalette` con acciones administrativas

**Status:** Todo

**Description:** Crear el hook `useKeyboardShortcuts` (consciente de `isComposing`, inputs y `dialog[open]`) para habilitar `Ctrl/Cmd+S` en editores, `/` en búsquedas y `T`/`Alt+←/→`/`N` en Agenda, y ampliar `CommandPalette.tsx` con acciones administrativas rápidas, pacientes recientes, `activeIndex = 0` visible y CTA directo `Registrar paciente` ante 0 resultados (eliminando el bucle N+1 de contactos).

**Acceptance criteria:**
- [ ] `CommandPalette` (`Ctrl+K`) muestra pacientes recientes/acciones administrativas sin filtrar datos clínicos, resalta el primer resultado y ofrece registro directo ante 0 coincidencias.
- [ ] `/` enfoca el buscador en Pacientes, Inventario, Facturación, Servicios y Vademécum; `T`, `Alt+←/→` y `N` operan en Agenda.
- [ ] `Ctrl/Cmd+S` guarda en `ClinicalEditorPage` y `PatientEditorPage` sin interferir con IME ni diálogos abiertos.

**Verification:**
- [ ] Focused tests: `pnpm test:ui`
- [ ] Build or broader check: `pnpm build`
- [ ] Manual check: Operar `Ctrl+K`, `/`, `Ctrl+Enter` y atajos de Agenda exclusivamente con teclado.

**Dependencies:** T08, T10

**Files likely touched:**
- `src/shared/ui/useKeyboardShortcuts.ts`
- `src/features/search/CommandPalette.tsx`
- `src/features/appointments/AgendaPage.tsx`
- `src/features/patients/PatientsPage.tsx`

**Estimated scope:** M

---

## C02: Checkpoint Fase 2 — Cimientos Transversales

- [ ] Focused and full tests pass (`pnpm test:ui`, `cargo test --workspace --locked`)
- [ ] The application builds (`pnpm build`)
- [ ] Sync reactivo en <2 s, 0 `setInterval` de polling, switch multi-cuenta local y primitivos híbridos verificados
- [ ] User review is complete

---

## T12: Consolidar los 3 formularios de paciente en un único `PatientForm` progresivo

**Status:** Todo

**Description:** Unificar `PatientRegistrationWizardModal.tsx`, el modo creación de `PatientEditorPage.tsx` e `InlinePatientRegisterForm.tsx` en un único componente `PatientForm` (`mode="quick" | "edit"`) con inferencia automática LOPNNA `<18` desde `birthDate`, defaults silenciosos (`VE`, `+58`, `validFrom=hoy`), CTA dual (`Guardar` / `Guardar y agendar cita`), retirando `InlinePatientRegisterForm.tsx` y la ruta muerta `/pacientes/nueva`.

**Acceptance criteria:**
- [ ] Existe una única implementación de alta/edición administrativa con la regla LOPNNA `<18` aplicada de forma idéntica desde Agenda y Pacientes.
- [ ] El alta estándar de adulto se completa en 1 vista con 4 campos visibles y detalles opcionales colapsados.
- [ ] `InlinePatientRegisterForm.tsx` y la ruta `/pacientes/nueva` quedan eliminados (redirigiendo `/pacientes/nueva` a `/pacientes?registrar=1` si se necesita compatibilidad).

**Verification:**
- [ ] Focused tests: `pnpm test:ui`
- [ ] Build or broader check: `pnpm build`
- [ ] Manual check: Registrar un adulto y un menor `<18` desde Agenda y desde `/pacientes` comprobando paridad de validaciones LOPNNA.

**Dependencies:** T08, T10

**Files likely touched:**
- `src/features/patients/PatientForm.tsx`
- `src/features/patients/PatientRegistrationWizardModal.tsx`
- `src/features/patients/PatientEditorPage.tsx`
- `src/features/appointments/BookingForm.tsx`
- `src/App.tsx`

**Estimated scope:** M

---

## T13: Unificar apertura modal de citas desde Agenda/Pacientes/Ficha con acciones rápidas y filtro en vista Día

**Status:** Todo

**Description:** Permitir abrir `BookingForm`, `AppointmentDetail` y `RescheduleForm` en modal sin perder contexto desde `PatientsPage` y `PatientRecordPage` (eliminando parpadeo de redirección usando `SessionAccessContext` y quitando la barra `record-tabs` cuando `!canReadClinical`), promover `Reprogramar` y `Atendida` fuera de `Más acciones`, añadir acciones rápidas en `DailyTimeline`, filtro de estado en vista Día y popover directo de fecha en `AgendaPage`.

**Acceptance criteria:**
- [ ] Clicar una cita o «Nueva cita» en `PatientRecordPage` y `PatientsPage` abre el modal correspondiente sin expulsar al usuario a `/agenda` ni `/cita/nueva`.
- [ ] En vista Día de `AgendaPage`, el filtro de estado está disponible y el salto a fecha usa popover directo; `DailyTimeline` ofrece acción rápida 1-clic.
- [ ] `AppointmentDetail` muestra `Reprogramar` visible, promueve `Atendida` cuando `now >= startsAt` y permite «Agendar seguimiento» en citas completadas.

**Verification:**
- [ ] Focused tests: `pnpm test:ui`
- [ ] Build or broader check: `pnpm build`
- [ ] Manual check: Confirmar, atender y agendar seguimiento desde Ficha y Agenda en 1–2 clics sin saltos de página.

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

**Status:** Todo

**Description:** Añadir en Rust los comandos batch atómicos `clinical_record_measurements_batch`, `clinical_record_immunizations_batch` y `clinical_add_diagnostic_report_results_batch` (1 transacción SQLite), paralelizar `loadClinicalRecord()` con `Promise.all` y refresco selectivo en `ClinicalRecordPage.tsx`, y consolidar los 5 modales duplicados de anulación por error en un único `ClinicalInvalidateModal`.

**Acceptance criteria:**
- [ ] Los 3 comandos batch validan y persisten múltiples registros en una sola transacción SQLite todo-o-nada.
- [ ] `ClinicalRecordPage` carga secciones elegibles en paralelo (`Promise.all`) y refresca solo la sección modificada tras guardar.
- [ ] Los 5 modales de anulación clínica quedan unificados en `ClinicalInvalidateModal`.

**Verification:**
- [ ] Focused tests: `cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked clinical_records'`
- [ ] Build or broader check: `pnpm build && pnpm test:ui`
- [ ] Manual check: Abrir una ficha clínica con múltiples secciones y anular un registro comprobando carga veloz y recarga parcial.

**Dependencies:** T05, T07

**Files likely touched:**
- `src-tauri/src/components/clinical_records/adapters/inbound.rs`
- `src-tauri/src/components/clinical_records/adapters/inbound_reports.rs`
- `src/features/clinical/ClinicalRecordPage.tsx`
- `src/features/clinical/ClinicalInvalidateModal.tsx`
- `src/shared/api/clinical.ts`

**Estimated scope:** M

---

## T15: Captura en lote de signos vitales (`R17`), unificación de editor de atención, puente a récipe y simplificación de Planes

**Status:** Todo

**Description:** Incorporar fila/lote de signos vitales vacíos por defecto (`R17`), unificar `ClinicalEncounterModal` con las capacidades de `ClinicalEditorPage` manteniendo compatibilidad por *slots* con `P-20261227-01`, añadir botón explícito «Crear borrador de récipe/orden con estas indicaciones» (`A02`), mostrar Récipes emitidos dentro de `ClinicalMedicationsSection`, y retirar el campo manual `UUIDv7` de `CarePlanCoreModals` con acciones inline en Planes/Medicación.

**Acceptance criteria:**
- [ ] El editor de atención permite capturar múltiples signos vitales en lote (vacíos por defecto, `R17`), oculta selector de profesional único y colapsa `ICE/SOCRATES` y metadatos secundarios.
- [ ] Al guardar indicaciones en una atención, existe acción explícita de 1 clic para pre-llenar un borrador de récipe u orden diagnóstica (`A02`).
- [ ] `CarePlanCoreModals` gestiona alternativas Plan A/B/C sin exponer inputs de `UUIDv7` y permite completar acciones / revisar medicación inline.

**Verification:**
- [ ] Focused tests: `pnpm test:ui`
- [ ] Build or broader check: `pnpm build`
- [ ] Manual check: Registrar atención + 5 vitales en lote + pasar indicaciones a borrador de récipe y crear alternativa Plan B sin copiar UUIDs.

**Dependencies:** T14

**Files likely touched:**
- `src/features/clinical/ClinicalVisitModals.tsx`
- `src/features/clinical/ClinicalEditorPage.tsx`
- `src/features/clinical/ClinicalMeasurementsSection.tsx`
- `src/features/clinical/ClinicalMedicationsSection.tsx`
- `src/features/clinical/CarePlanCoreModals.tsx`

**Estimated scope:** M

---

## T16: Conectar Vademécum en Récipe, emitir en 1 clic y crear Paquete de Egreso imprimible

**Status:** Todo

**Description:** Integrar `ClinicalVademecumMedicationField` dentro de `ClinicalPrescriptionEditorModal`, añadir `clinical_documents_sync_and_emit` / consumo de `CreateAndEmitClinicalDocument` en `EmitDocumentModal`, simplificar cabecera y sustitución de `ClinicalDocumentsSection`, y agregar **Paquete de Egreso** (1 PDF combinado imprimible con copia farmacia+paciente, orden diagnóstica y guía) con auto-refresco push de artefactos `pending`.

**Acceptance criteria:**
- [ ] Al redactar un récipe, el médico puede buscar en Vademécum (online) y aplicar nombre/concentración/forma editable al ítem.
- [ ] `EmitDocumentModal` permite emitir borradores recién creados en 1 clic cuando hay red (`sync_and_emit` / `CreateAndEmitClinicalDocument`) sin bloquear con `needsSyncFirst`.
- [ ] Desde una consulta o récipe emitido se puede imprimir en 1 clic el documento completo o paquete de egreso sin pulsar manualmente «Actualizar estado» en PDFs `pending`.

**Verification:**
- [ ] Focused tests: `cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked clinical_documents'`
- [ ] Build or broader check: `pnpm build && pnpm test:ui`
- [ ] Manual check: Crear un récipe usando Vademécum, emitirlo en 1 clic e imprimir el paquete completo en una sola operación.

**Dependencies:** T06, T15, API C02

**Files likely touched:**
- `src-tauri/src/components/clinical_documents/adapters/desktop.rs`
- `src/features/clinical/ClinicalPrescriptionEditorModal.tsx`
- `src/features/clinical/ClinicalDocumentLifecycleModals.tsx`
- `src/features/clinical/ClinicalDocumentPreview.tsx`
- `src/features/clinical/ClinicalDocumentsSection.tsx`

**Estimated scope:** M

---

## T17: Almacén local de blobs (`storage`), adjuntos multipart (>47 KB), informes multi-fila e historial legible

**Status:** Todo

**Description:** Implementar almacén local de blobs en disco (`app_data_dir/blobs/`) en Rust y subir adjuntos diagnósticos por el endpoint binario multipart (>47 KB, sin `contentBase64` en `sync_outbox`), habilitar tabla multi-fila desde la creación de informes diagnósticos, y mostrar extractos clínicos + filtrado automático en `ClinicalHistoryPanel.tsx`.

**Acceptance criteria:**
- [ ] Un PDF o imagen clínica >1 MB se adjunta offline/online sin error de límite de 47 KB y se sube automáticamente cuando hay conexión.
- [ ] `ClinicalDiagnosticReportModals` permite capturar múltiples analitos en tabla desde la creación del estudio.
- [ ] `ClinicalHistoryPanel` muestra extractos legibles por fila y filtra automáticamente sin botón manual «Aplicar filtros».

**Verification:**
- [ ] Focused tests: `cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked clinical_records'`
- [ ] Build or broader check: `pnpm build && pnpm test:ui`
- [ ] Manual check: Adjuntar un PDF de >500 KB a un informe con 5 resultados en tabla y verificar lectura en historial.

**Dependencies:** T06, T14, API C02

**Files likely touched:**
- `src-tauri/src/components/storage/mod.rs`
- `src-tauri/src/components/clinical_records/reports.rs`
- `src/features/clinical/ClinicalReportAttachmentsPanel.tsx`
- `src/features/clinical/ClinicalDiagnosticReportModals.tsx`
- `src/features/clinical/ClinicalHistoryPanel.tsx`

**Estimated scope:** M

---

## T18: Aceleradores de Especialidades (Examen Físico, Vacunas, Adolescencia, Odontograma y AAPD)

**Status:** Todo

**Description:** Reemplazar `<Select>` por pills segmentadas de 1 clic (`No exam.`|`Normal`|`Anormal`, `R17`) en Examen Físico y Desarrollo, agregar registro en lote de vacunas de la visita del día, ocultar campos incompatibles con `sexAtBirth` en `ClinicalPediatricAdolescentPanel`, añadir barra rápida inline + actuación `Realizada hoy` en Odontograma, y mostrar el tope AAPD dentro de `ClinicalDentalSessionsPanel`.

**Acceptance criteria:**
- [ ] Examen físico pediátrico usa pills 1-clic con notas visibles solo si `≠ not_examined` (`R17`) y pre-vincula la atención de hoy (respetando `D52`).
- [ ] Odontograma permite registrar hallazgos frecuentes en 2–3 clics desde barra rápida y crear actuaciones directamente como `Realizada hoy` en 1 modal.
- [ ] `ClinicalImmunizationSchedulePanel` permite registrar en lote las vacunas aplicadas hoy y `ClinicalDentalSessionsPanel` muestra el tope AAPD en menores.

**Verification:**
- [ ] Focused tests: `pnpm test:ui`
- [ ] Build or broader check: `pnpm build`
- [ ] Manual check: Documentar un control pediátrico completo (examen físico + lote de vacunas) y una sesión dental (hallazgo + actuación realizada + anestesia AAPD).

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

- [ ] Focused and full tests pass (`pnpm test:ui`, `cargo test --workspace --locked`)
- [ ] The application builds (`pnpm build`)
- [ ] Flujo completo de consulta, Vademécum en récipe, paquete de egreso y adjunto >1 MB verificados
- [ ] User review is complete

---

## T19: Rediseñar `TeamClinicalSettingsPage` con `SetMemberPermissions`, invitaciones por código y recortar `RegistrationWizard`

**Status:** Todo

**Description:** Consumir `GET .../permissions` y `SetMemberPermissions` (`account_update_member_permissions_bundle`) en `TeamClinicalSettingsPage` (drawer por miembro, switches binarios, presets explícitos de 1 clic, sin inputs de UUID/Versión), soportar invitaciones por código canjeable, y recortar `RegistrationWizard` de 5 a 3 pasos (`StepSummary` eliminado, contraseñas intactas en error) y `WelcomeWizardModal` de 4 a 2 pasos.

**Acceptance criteria:**
- [ ] `TeamClinicalSettingsPage` carga y guarda los permisos de clínica, documentos, inventario y facturación en 1 operación sin `VERSION_CONFLICT` ni campos UUID/Versión visibles.
- [ ] Las invitaciones soportan código/enlace canjeable además de autocomprobación en `AssistantInvitationsStep`.
- [ ] `RegistrationWizard` completa el alta en 3 pasos directos hacia `/agenda` sin borrar contraseñas ante errores de validación.

**Verification:**
- [ ] Focused tests: `cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked account'`
- [ ] Build or broader check: `pnpm build && pnpm test:ui`
- [ ] Manual check: Invitar y configurar permisos completos de un asistente con 1 preset y ejecutar flujo de registro nuevo.

**Dependencies:** T07, API C01

**Files likely touched:**
- `src-tauri/src/components/account/adapters/inbound.rs`
- `src/features/settings/TeamClinicalSettingsPage.tsx`
- `src/features/settings/TeamInvitationsSection.tsx`
- `src/features/identity/RegistrationWizard.tsx`
- `src/features/onboarding/WelcomeWizardModal.tsx`

**Estimated scope:** M

---

## T20: Actualizar `ScheduleSettingsPage` y unificar `AccountSettingsPage`/`ServicesPage`/`CommunicationsSettingsPage`

**Status:** Todo

**Description:** Dotar a `ScheduleSettingsPage.tsx` de pills multi-día (`Lun–Dom`), edición (`updateRule`/`updateException`/`updateBlock`) y filtro `Mostrar inactivos` (default `false`); unificar precio base y precio de sede en `ServicesPage.tsx`; y fusionar los 2 switches de `CommunicationsSettingsPage` + `Perfil profesional` en `AccountSettingsPage.tsx` eliminando `servicesShowInactive` duplicado y la caja estática `Tema: Claro`.

**Acceptance criteria:**
- [ ] `ScheduleSettingsPage` permite crear reglas semanales para varios días a la vez y editar reglas, excepciones y bloqueos existentes.
- [ ] `ServicesPage` gestiona precio base y de sede desde el mismo modal `Editar servicio` sin botón duplicado por fila para el propietario.
- [ ] `AccountSettingsPage` integra recordatorios y perfil público, ofrece botón `Descartar` y elimina la caja estática `Tema: Claro`.

**Verification:**
- [ ] Focused tests: `pnpm test:ui`
- [ ] Build or broader check: `pnpm build`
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

**Status:** Todo

**Description:** Eliminar definitivamente los 10 paneles legacy montados solo en `DevelopmentPage.tsx` (`CorePanel`, `SettingsPanel`, `ServicesPanel`, `SchedulingPanel`, `AgendaEditor`, `AvailabilityPanel`, `AppointmentsPanel`, `AgendaPanel`, `BookingPanel`, `AppointmentActions`) y el código muerto `requestWelcomeWizard` en `OnboardingContext.tsx`, ajustando `DevelopmentPage.tsx` y los tests de aislamiento UI. *(Excepción justificada de >5 archivos al tratarse de borrado puro de archivos legacy aislados en `/desarrollo`).*

**Acceptance criteria:**
- [ ] Los 10 paneles legacy y `requestWelcomeWizard` quedan eliminados del repositorio.
- [ ] `DevelopmentPage.tsx` compila limpiamente en modo dev y conserva solo utilidades técnicas mínimas si aplican.
- [ ] `pnpm build` y `pnpm test:ui` (incluidos `navigation.test.mjs` y `ui-hardening.test.mjs`) pasan en verde.

**Verification:**
- [ ] Focused tests: `pnpm test:ui`
- [ ] Build or broader check: `pnpm build`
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

**Status:** Todo

**Description:** Añadir cálculo automático de saldo en `VES` (tasa BCV vigente) y presets de método/nota en `DirectPaymentModal.tsx`, exponer `billing_sync_and_issue_charge` / `CreateAndIssuePatientCharge`, rediseñar `ReviewDetailModal.tsx` en 2 columnas (comprobante fijo a la izquierda) con «Aprobar y siguiente», extraer `BcvRatePreviewBanner` compartido y añadir búsqueda/acciones inline en `ChargesTab.tsx`.

**Acceptance criteria:**
- [ ] Cambiar moneda a `VES` en un cargo `USD` dentro de `DirectPaymentModal` calcula automáticamente el saldo pendiente a la tasa BCV vigente.
- [ ] `ChargesTab` permite crear+emitir en 1 paso online, filtrar por saldo pendiente y cobrar/imprimir recibo desde la fila.
- [ ] `ReviewDetailModal` muestra comprobante y formulario lado a lado y permite avanzar con «Aprobar y siguiente».

**Verification:**
- [ ] Focused tests: `cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked billing'`
- [ ] Build or broader check: `pnpm build && pnpm test:ui`
- [ ] Manual check: Crear cargo en USD, emitirlo en 1 paso, cobrar en VES con cálculo automático y revisar 2 reportes seguidos en cola.

**Dependencies:** T06, T10, API C02

**Files likely touched:**
- `src-tauri/src/components/billing/adapters/inbound.rs`
- `src/features/billing/ChargesTab.tsx`
- `src/features/billing/DirectPaymentModal.tsx`
- `src/features/billing/ReviewDetailModal.tsx`
- `src/features/billing/BcvRatePreviewBanner.tsx`

**Estimated scope:** M

---

## T23: Acelerar Inventario (`apply_movements_batch`, `-N`/merma en fila, lote inicial, Conteo Rápido y WhatsApp 1-clic)

**Status:** Todo

**Description:** Añadir `inventory_apply_movements_batch` en Rust, habilitar consumo `-N`/merma desde filas de `InventoryPage`, permitir lote inicial al crear `expirable_consumable` en `InventoryItemModal`, desbloquear sobrantes (`delta > 0`) en `InventoryCycleCountPage` abriendo `InventoryQuickRestockModal` inline con `useBlocker`, añadir «Crear orden y enviar por WhatsApp» en `InventoryRestockPage` y unificar el modal de catálogo.

**Acceptance criteria:**
- [ ] `InventoryPage` permite descontar `N` unidades o dar de baja lotes vencidos en 1 clic sin entrar al detalle ni recargar catálogos estáticos.
- [ ] `InventoryCycleCountPage` protege cambios con `useBlocker` y permite registrar lotes sobrantes inline sin abandonar el conteo.
- [ ] `InventoryRestockPage` crea la orden, marca `sent` y abre/copia WhatsApp en 1 acción.

**Verification:**
- [ ] Focused tests: `cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked inventory'`
- [ ] Build or broader check: `pnpm build && pnpm test:ui`
- [ ] Manual check: Crear insumo caducable con lote inicial, descontar 5 unidades, resolver un sobrante en conteo y enviar reposición por WhatsApp.

**Dependencies:** T04, T07

**Files likely touched:**
- `src-tauri/src/components/inventory/adapters/inbound.rs`
- `src/features/inventory/InventoryPage.tsx`
- `src/features/inventory/InventoryItemModal.tsx`
- `src/features/inventory/InventoryCycleCountPage.tsx`
- `src/features/inventory/InventoryRestockPage.tsx`

**Estimated scope:** M

---

## T24: Optimizar Analítica y Vademécum, y consumir endpoints API listos (`subscriptions`, `/v1/me/devices`, `periodontal-charts/compare`)

**Status:** Todo

**Description:** Optimizar `AnalyticsPage` (separar fuentes independientes de fecha, presets mensuales, filtro por profesional y KPIs enlazados), mejorar `VademecumPage`/`VademecumMonographPage` (búsqueda paralela, recientes locales, primer esquema de posología abierto) y consumir en Desktop los endpoints ya existentes en API (`subscriptions`, `/v1/me/devices` y comparativa periodontal).

**Acceptance criteria:**
- [ ] Cambiar rango de fechas en `AnalyticsPage` no vuelve a descargar pacientes ni inventario, y los KPIs enlazan a sus módulos filtrados.
- [ ] `VademecumPage` busca en monografías y productos en paralelo y enlaza directo desde producto a su monografía.
- [ ] La cuenta muestra estado de suscripción/cotización/reportes (`subscriptions`), dispositivos propios (`/v1/me/devices`) y comparativa longitudinal de periodontogramas.

**Verification:**
- [ ] Focused tests: `pnpm test:ui`
- [ ] Build or broader check: `pnpm build`
- [ ] Manual check: Consultar estado de suscripción en Configuración, buscar una marca comercial en Vademécum y comparar dos periodontogramas.

**Dependencies:** T07, T09

**Files likely touched:**
- `src/features/analytics/AnalyticsPage.tsx`
- `src/features/vademecum/VademecumPage.tsx`
- `src/features/vademecum/VademecumMonographPage.tsx`
- `src/features/settings/DevicesSettingsPage.tsx`
- `src/features/clinical/ClinicalPeriodontogramPanel.tsx`

**Estimated scope:** M

---

## C04: Checkpoint Fase 4 — Ergonomía Operativa y Poda Completa

- [ ] Focused and full tests pass (`pnpm test:ui`, `cargo test --workspace --locked`)
- [ ] The application builds (`pnpm build`)
- [ ] Paneles legacy retirados; flujos de Equipo, Horarios, Facturación, Inventario y Suscripciones verificados
- [ ] User review is complete

---

## T25: Implementar `SpeechToTextPort` y `WhisperSidecarAdapter` en Rust (`whisper.cpp` offline)

**Status:** Todo

**Description:** Crear el componente `src-tauri/src/components/voice/` con el puerto hexagonal `SpeechToTextPort` y su adaptador `WhisperSidecarAdapter` (`externalBin`), descarga *opt-in* verificada por SHA-256 de modelos cuantizados (`small-q5` / `large-v3-turbo-q5`), transcripción en español y borrado inmediato del archivo temporal de audio.

**Acceptance criteria:**
- [ ] `WhisperSidecarAdapter` transcribe audio en español 100% offline sin persistir audio crudo en SQLite ni en `sync_outbox`.
- [ ] Los modelos se descargan únicamente bajo acción explícita del usuario con verificación SHA-256 obligatoria.
- [ ] El audio temporal se elimina inmediatamente al finalizar o cancelar la transcripción.

**Verification:**
- [ ] Focused tests: `cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked voice'`
- [ ] Build or broader check: `cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked'`
- [ ] Manual check: Descargar modelo `small-q5`, grabar 10 s de dictado médico sin internet y verificar texto limpio y ausencia de archivos de audio residuales.

**Dependencies:** C02

**Files likely touched:**
- `src-tauri/src/components/voice/mod.rs`
- `src-tauri/src/components/voice/whisper_sidecar.rs`
- `src-tauri/src/lib.rs`
- `src-tauri/tauri.conf.json`

**Estimated scope:** M

---

## T26: Implementar dictado *push-to-talk* (Wispr Flow) y captura de consulta con consentimiento visible

**Status:** Todo

**Description:** Añadir el control de dictado por micrófono (*push-to-talk* y atajo configurable) en campos narrativos clínicos y `CommandPalette`, más la modalidad de captura de consulta con indicador visual persistente de grabación y aviso de consentimiento del paciente.

**Acceptance criteria:**
- [ ] Cualquier campo narrativo de atención/nota/motivo permite dictar con micrófono e insertar el texto transcrito localmente en el cursor.
- [ ] La captura continua de consulta muestra indicador persistente de grabación y recordatorio de consentimiento del paciente (`AI-O04`).
- [ ] Funciona completamente offline sin requerir ningún proveedor LLM configurado.

**Verification:**
- [ ] Focused tests: `pnpm test:ui`
- [ ] Build or broader check: `pnpm build`
- [ ] Manual check: Dictar en español dentro de una nota clínica y en `Ctrl+K` con la red desconectada.

**Dependencies:** T11, T25

**Files likely touched:**
- `src/features/voice/VoiceDictationButton.tsx`
- `src/features/voice/ConsultationCaptureBar.tsx`
- `src/features/clinical/ClinicalVisitModals.tsx`
- `src/features/search/CommandPalette.tsx`
- `src/shared/api/voice.ts`

**Estimated scope:** M

---

## C05: Checkpoint Fase 5 — Voz Local Offline

- [ ] Focused and full tests pass (`pnpm test:ui`, `cargo test --workspace --locked`)
- [ ] The application builds (`pnpm build`)
- [ ] Dictado local offline y borrado inmediato de audio verificados manualmente
- [ ] User review is complete

---

## T27: Implementar `AiProviderPort` y servidor MCP interno seudonimizado (`D52` / 12 `ClinicalPermissions`)

**Status:** Todo

**Description:** Crear el componente `src-tauri/src/components/ai_assistant/` con el puerto `AiProviderPort` y un servidor MCP interno (`stdio`) que exponga herramientas de lectura y propuesta de borradores estrictamente sobre los casos de uso autorizados de Rust, aplicando seudonimización de PII directa y exclusión por defecto de registros `is_adolescent_confidential` (`D52`).

**Acceptance criteria:**
- [ ] Ninguna herramienta MCP accede a SQLite directamente; todas respetan los 12 `ClinicalPermissions` vigentes del actor.
- [ ] Registros `is_adolescent_confidential = true` quedan excluidos por defecto y los identificadores directos (nombre, cédula, teléfono, dirección) se seudonimizan antes de salir del proceso.
- [ ] Toda herramienta de escritura devuelve únicamente propuestas de borrador sin mutar SQLite ni `sync_outbox`.

**Verification:**
- [ ] Focused tests: `cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked ai_assistant'`
- [ ] Build or broader check: `cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked'`
- [ ] Manual check: Inspeccionar payload de contexto de un paciente con atención confidencial verificando ausencia de PII directa y exclusión LOPNNA.

**Dependencies:** C02, T25

**Files likely touched:**
- `src-tauri/src/components/ai_assistant/mod.rs`
- `src-tauri/src/components/ai_assistant/mcp_server.rs`
- `src-tauri/src/components/ai_assistant/pseudonymizer.rs`
- `src-tauri/src/lib.rs`

**Estimated scope:** M

---

## T28: Implementar adaptadores Opción 1 (ACP sandboxed, BYOK `keyring`, Ollama) y UI `Configuración → IA`

**Status:** Todo

**Description:** Implementar `AcpProviderAdapter` (crate `agent-client-protocol`, soportando `agy acp`, Gemini CLI, Claude Code ACP y Codex ACP en `cwd` aislado denegando filesystem/shell e inyectando el MCP interno vía `session/new`), `ByokAdapter` en `keyring` y `LocalLlmAdapter` (Ollama/LM Studio), junto a la vista guiada sin terminal en `Configuración → Inteligencia Artificial`.

**Acceptance criteria:**
- [ ] El Cliente ACP deniega cualquier petición del agente para leer/escribir archivos locales o ejecutar comandos de terminal, permitiendo únicamente las herramientas del MCP interno.
- [ ] El médico puede conectar un proveedor ACP, guardar una API key en `keyring` o configurar Ollama desde UI gráfica sin abrir terminal.
- [ ] La pantalla advierte claramente sobre retención de datos al vincular cuentas personales de consumo frente a Workspace/Enterprise/ZDR (`AI-O06`).

**Verification:**
- [ ] Focused tests: `cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked ai_assistant'`
- [ ] Build or broader check: `pnpm build && pnpm test:ui`
- [ ] Manual check: Conectar un agente ACP (o Ollama local) desde Configuración y verificar denegación de acceso a archivos del sistema.

**Dependencies:** T27

**Files likely touched:**
- `src-tauri/Cargo.toml`
- `src-tauri/src/components/ai_assistant/acp_client.rs`
- `src-tauri/src/components/ai_assistant/byok_local.rs`
- `src/features/settings/AiSettingsPage.tsx`
- `src/features/settings/SettingsLayout.tsx`

**Estimated scope:** M

---

## T29: Implementar `OpenRouterCreditsAdapter` y panel de Créditos Prepago USD/VES BCV

**Status:** Todo

**Description:** Implementar `OpenRouterCreditsAdapter` conectado al componente `ai_credits` de `nightingale-api` (ZDR obligatorio), junto al panel en Desktop para ver saldo en USD y consultas estimadas, elegir perfil (*Rápido* / *Profundo* + selector avanzado ZDR) y reportar recargas en USD o VES a tasa BCV.

**Acceptance criteria:**
- [ ] El médico puede usar IA con saldo prepago de Nightingale sin configurar API keys ni ACP, eligiendo perfil *Rápido* o *Profundo*.
- [ ] El saldo muestra USD disponibles, equivalente estimado en consultas e historial básico de recargas aprobadas/pendientes.
- [ ] El flujo de recarga reutiliza tasa BCV vigente y reporte de pago con captura igual que suscripciones.

**Verification:**
- [ ] Focused tests: `pnpm test:ui`
- [ ] Build or broader check: `pnpm build`
- [ ] Manual check: Consultar saldo, ejecutar una estructuración con perfil *Rápido* y verificar actualización del saldo restante.

**Dependencies:** T27, API C03

**Files likely touched:**
- `src-tauri/src/components/ai_assistant/openrouter_credits.rs`
- `src/shared/api/ai.ts`
- `src/features/settings/AiCreditsPanel.tsx`
- `src/features/settings/AiSettingsPage.tsx`

**Estimated scope:** M

---

## T30: Implementar Tarjeta de Borrador Revisable Human-in-the-Loop (`A02`/`R17`/`D43`)

**Status:** Todo

**Description:** Construir la UI unificada de Tarjeta de Borrador Revisable para notas de consulta estilo Granola (atención + mediciones detectadas + borrador de récipe/orden + borrador de cita de control), briefing pre-consulta de 10 segundos y comandos en lenguaje natural desde `CommandPalette`, ejecutando las escrituras solo tras confirmación explícita del usuario.

**Acceptance criteria:**
- [ ] Ninguna acción del agente modifica SQLite ni crea citas/récipes sin confirmación explícita de casillas en la Tarjeta de Borrador Revisable (`A02`).
- [ ] Los borradores generados jamás pre-llenan hallazgos `normal` ni inventan mediciones ausentes en el dictado (`R17`).
- [ ] Si falla la red o el proveedor IA, la transcripción local de `whisper.cpp` permanece intacta y editable en pantalla.

**Verification:**
- [ ] Focused tests: `pnpm test:ui`
- [ ] Build or broader check: `pnpm build && cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked'`
- [ ] Manual check: Dictar un resumen de consulta post-atención, revisar/editar la tarjeta generada y aplicar únicamente los bloques seleccionados.

**Dependencies:** T26, T28, T29

**Files likely touched:**
- `src/features/ai/AiDraftReviewCard.tsx`
- `src/features/ai/AiPreVisitBriefing.tsx`
- `src/features/clinical/ClinicalVisitModals.tsx`
- `src/features/search/CommandPalette.tsx`

**Estimated scope:** M

---

## C06: Checkpoint Final — IA Híbrida y E2E

- [ ] Focused and full tests pass (`pnpm test:ui`, `cargo test --workspace --locked`)
- [ ] The application builds (`pnpm build`)
- [ ] Flujo completo Voz local + ACP/BYOK + Créditos OpenRouter ZDR + Tarjeta Human-in-the-Loop verificado
- [ ] User review is complete
