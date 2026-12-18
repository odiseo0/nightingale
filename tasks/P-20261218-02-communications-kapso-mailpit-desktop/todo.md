# Task List: P-20261218-02-communications-kapso-mailpit-desktop

**Plan:** [plan.md](plan.md)  
**Updated:** 2026-12-18

---

## T01: Importar contrato `api-v1` y añadir permisos de comunicaciones en `identity`

**Status:** Todo

**Description:** Copiar el paquete contractual oficial `contracts/api-v1/` desde `nightingale-api`, actualizar `sync::contract_tests` en Rust para validar esquemas de `communications` y `email`, y añadir los permisos `communications_read` y `communications_manage` en `src-tauri/src/components/identity/`.

- **Componente propietario:** `identity` y `sync::contract_tests` (`src-tauri/src/`).
- **Contratos/datos afectados:** `docs/contracts/api-v1/*`, mapeo local de permisos en `identity`.
- **Límite de transacción / offline:** Actualiza lectura local de permisos recibidos en `sync`; acciones sin permiso quedan bloqueadas localmente y en API.

**Acceptance criteria:**
- [ ] `docs/contracts/api-v1/` coincide exactamente con la copia exportada de `nightingale-api` y `sync::contract_tests` pasa en verde.
- [ ] `identity` expone `communications_read` y `communications_manage` con valor `'none'` por defecto para asistentes.
- [ ] No se añaden dependencias externas ni credenciales de servicios en el cliente.

**Verification:**
- [ ] Focused tests: `cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked sync::contract_tests'`
- [ ] Build or broader check: `cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked'`
- [ ] Manual check: Verificar que perfiles existentes sin los campos nuevos degradan limpiamente a `'none'` / `owner`.

**Dependencies:** `nightingale-api/tasks/P-20261218-02-communications-kapso-mailpit-api/C05`

**Files likely touched:**
- `docs/contracts/api-v1/*`
- `src-tauri/src/tests/components/sync/contract_tests.rs`
- `src-tauri/src/components/identity/domain.rs`
- `src-tauri/src/components/identity/repository.rs`
- `src-tauri/src/components/identity/api.rs`

**Estimated scope:** S

---

## T02: Crear migración SQLite y módulo `src-tauri/src/components/communications/`

**Status:** Todo

**Description:** Añadir la migración SQLite aditiva en `src-tauri/migrations/` (`email` opcional en `account_patients`/`contact_people`, vistas locales de configuración, preferencias de paciente y proyecciones de entregas/alertas) e implementar el componente Rust `src-tauri/src/components/communications/` con dominio puro (validación `email`, bloqueo `CON`/`parent_guidance`) y repositorio `IMMEDIATE`.

- **Componente propietario:** `communications` y `patients` (`src-tauri/src/components/`).
- **Contratos/datos afectados:** Esquema SQLite local y modelos de dominio Rust.
- **Límite de transacción / offline:** Toda escritura local corre en transacción `IMMEDIATE`, sobrevive a reinicios y no requiere red.

**Acceptance criteria:**
- [ ] La migración SQLite aplica limpiamente sobre bases nuevas y bases existentes con datos previos.
- [ ] El dominio Rust rechaza envíos sobre `informed_consent` (`CON`) y `parent_guidance`, y valida formato sintáctico de `email`.
- [ ] Pruebas unitarias y de persistencia SQLite en Rust pasan tras reinicio simulado de conexión.

**Verification:**
- [ ] Focused tests: `cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked communications'`
- [ ] Build or broader check: `cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked'`
- [ ] Manual check: Verificar que el esquema SQLite no contiene columnas de secretos de Kapso ni SMTP.

**Dependencies:** `T01`

**Files likely touched:**
- `src-tauri/migrations/0002_communications.sql` *(nuevo; ajustar prefijo secuencial respecto a `0001_schema.sql`)*
- `src-tauri/src/components/communications/mod.rs` *(nuevo)*
- `src-tauri/src/components/communications/domain.rs` *(nuevo)*
- `src-tauri/src/components/communications/adapters/outbound.rs` *(nuevo)*
- `src-tauri/src/components/patients/domain.rs`

**Estimated scope:** M

---

## T03: Integrar audiencia `communications` en `sync` y exponer IPC Tauri + `src/shared/api/communications.ts`

**Status:** Todo

**Description:** Conectar la audiencia cerrada `communications` y el campo `email` de pacientes/contactos en `src-tauri/src/components/projector.rs`, `sync/snapshot.rs` y `sync/download.rs`, registrar los comandos Tauri tipados en `communications/adapters/inbound.rs` y crear el cliente TypeScript `src/shared/api/communications.ts` (incluyendo el helper listo `sendBillingGrantCommunication` para futuro uso en UI de facturación).

- **Componente propietario:** `sync` y `communications` (`src-tauri/src/components/` + `src/shared/api/`).
- **Contratos/datos afectados:** Snapshot/delta de `sync`, `sync_outbox` e interfaz IPC Tauri.
- **Límite de transacción / offline:** Cambios locales de preferencias/configuración entran en `sync_outbox`; acciones de envío inmediato llaman a API online sin encolar falsos envíos offline.

**Acceptance criteria:**
- [ ] Snapshot y deltas incrementales proyectan la configuración y vista de alertas sin mezclar audiencias ni exponer secretos.
- [ ] Mutaciones offline (`UpdateAccountCommunicationSettings`, `SetPatientCommunicationPreferences`, `email`) se encolan en `sync_outbox` con versión optimista.
- [ ] `src/shared/api/communications.ts` compila con tipado estricto en TypeScript sin `any`.

**Verification:**
- [ ] Focused tests: `cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked sync'`
- [ ] Build or broader check: `pnpm build`
- [ ] Manual check: Inspeccionar tipos exportados en `src/shared/api/communications.ts` contra `contracts/api-v1/`.

**Dependencies:** `T02`

**Files likely touched:**
- `src-tauri/src/components/projector.rs`
- `src-tauri/src/components/sync/snapshot.rs`
- `src-tauri/src/components/sync/download.rs`
- `src-tauri/src/components/communications/adapters/inbound.rs` *(nuevo)*
- `src/shared/api/communications.ts` *(nuevo)*

**Estimated scope:** M

---

## C01: Base nativa Rust, SQLite y contrato verificados
- [ ] Contrato validado en Rust (`sync::contract_tests`), persistencia offline/reinicio en SQLite probada y comandos Tauri compilando sin advertencias
- [ ] Revisión del usuario completada

---

## T04: Añadir `email` opcional y preferencias de comunicación en Paciente y Contacto

**Status:** Todo

**Description:** Incorporar el campo `email` opcional y las preferencias de canal (opt-out WhatsApp / correo, canal preferido) en `PatientEditorPage.tsx`, `PatientRecordPage.tsx` e `InlinePatientRegisterForm.tsx` (y su cliente `src/shared/api/patients.ts`), operables 100% offline siguiendo `DESIGN.md` y Modern Web Guidance.

- **Componente propietario:** `src/features/patients/` y `src/features/appointments/` (`React` / `TypeScript`).
- **Contratos/datos afectados:** Comandos IPC de `patients` y `communications`.
- **Límite de transacción / offline:** Guardado inmediato en SQLite + `sync_outbox`; sin red confirma guardado local únicamente.

**Acceptance criteria:**
- [ ] `email` acepta cadena vacía (`null`) sin obligarlo y normaliza espacios antes de enviar a Rust.
- [ ] Los toggles de opt-out por canal muestran etiqueta clara y estado accesible (nunca solo color).
- [ ] Funciona offline y conserva los datos al reiniciar la aplicación.

**Verification:**
- [ ] Focused tests: `pnpm test:ui`
- [ ] Build or broader check: `pnpm build`
- [ ] Manual check: Crear y editar un paciente offline con y sin `email`, reiniciar y verificar persistencia.

**Dependencies:** `C01`

**Files likely touched:**
- `src/features/patients/PatientEditorPage.tsx`
- `src/features/patients/PatientRecordPage.tsx`
- `src/features/appointments/InlinePatientRegisterForm.tsx`
- `src/shared/api/patients.ts`

**Estimated scope:** M

---

## T05: Ampliar `CommunicationsSettingsPage`, permisos en `Settings` y estado en Agenda

**Status:** Todo

**Description:** Ampliar la página existente `src/features/settings/CommunicationsSettingsPage.tsx` (offsets de recordatorio, *quiet hours*, fallback a correo), añadir `TeamCommunicationsPermissionsSection.tsx` en `TeamClinicalSettingsPage.tsx` (`communications_read`/`communications_manage`), y mostrar en `AgendaPage.tsx` y `AppointmentDetail.tsx` el estado sincronizado del recordatorio con ícono Phosphor + etiqueta y `tabular-nums`.

- **Componente propietario:** `src/features/settings/` y `src/features/appointments/`.
- **Contratos/datos afectados:** IPC `UpdateAccountCommunicationSettings`, `SetMemberCommunicationsPermissions` y lectura de estado por cita.
- **Límite de transacción / offline:** Configuración local funciona offline vía outbox; cambios de permisos exigen conexión; sin red muestra última vista conocida.

**Acceptance criteria:**
- [ ] `CommunicationsSettingsPage.tsx` y `TeamClinicalSettingsPage.tsx` respetan separación de permisos y bloquean edición a asistentes sin permiso.
- [ ] Cada badge de estado de recordatorio combina ícono Phosphor + etiqueta textual legible (nunca solo color) y usa `tabular-nums` en horas.
- [ ] No aparece ningún indicador técnico de estado normal de `sync` en la UI.

**Verification:**
- [ ] Focused tests: `pnpm test:ui`
- [ ] Build or broader check: `pnpm build`
- [ ] Manual check: Revisar visualmente `CommunicationsSettingsPage.tsx` y `AppointmentDetail.tsx` comprobando legibilidad en tema claro.

**Dependencies:** `T03`

**Files likely touched:**
- `src/features/settings/CommunicationsSettingsPage.tsx`
- `src/features/settings/TeamCommunicationsPermissionsSection.tsx` *(nuevo)*
- `src/features/settings/TeamClinicalSettingsPage.tsx`
- `src/features/appointments/AppointmentDetail.tsx`
- `src/features/appointments/AgendaPage.tsx`

**Estimated scope:** M

---

## T06: Integrar envío explícito por WhatsApp/Correo en Documentos e Inventario

**Status:** Todo

**Description:** Añadir la acción online «Enviar por WhatsApp / Correo» en `ClinicalDocumentGrantsModal.tsx` (usando emisión atómica + envío o el `grantSecret` recién emitido, y ocultando/bloqueando estrictamente `informed_consent` `CON` y `parent_guidance`) y en `InventoryRestockPage.tsx` (conservando «Copiar para WhatsApp» offline). *(Nota: el escritorio aún no tiene módulo visual `src/features/billing/`; `sendBillingGrantCommunication` ya queda exportado en `src/shared/api/communications.ts` desde `T03`.)*

- **Componente propietario:** `src/features/clinical/` y `src/features/inventory/`.
- **Contratos/datos afectados:** Comandos IPC online de envío explícito de `communications`.
- **Límite de transacción / offline:** Requiere red y confirmación de API; offline el botón informa claramente que necesita conexión sin alterar la copia manual de inventario.

**Acceptance criteria:**
- [ ] `ClinicalDocumentGrantsModal.tsx` jamás muestra ni permite enviar documentos `informed_consent` (`CON`) o `parent_guidance`, y nunca intenta reenviar grants antiguos sin secreto en claro.
- [ ] `InventoryRestockPage.tsx` conserva el botón offline «Copiar para WhatsApp» y añade el envío directo al proveedor cuando hay red y canal configurado.
- [ ] Los diálogos muestran exactamente qué datos neutros y enlace se enviarán (sin contenido clínico).

**Verification:**
- [ ] Focused tests: `pnpm test:ui`
- [ ] Build or broader check: `pnpm build`
- [ ] Manual check: Abrir un documento `CON`, un `REC` y una orden de inventario comprobando visibilidad, bloqueos y copia offline.

**Dependencies:** `T03`

**Files likely touched:**
- `src/features/clinical/ClinicalDocumentGrantsModal.tsx`
- `src/features/inventory/InventoryRestockPage.tsx`
- `src/shared/api/clinical-documents.ts`
- `src/shared/api/inventory.ts`

**Estimated scope:** M

---

## C02: Uso diario, UX y fronteras clínicas verificadas
- [ ] Envío explícito de grants documentales/órdenes funciona online con retroalimentación clara; documentos `CON` y `parent_guidance` carecen de opción de envío; `sendBillingGrantCommunication` listo en `src/shared/api/communications.ts`
- [ ] Ediciones de `email`/preferencias y copiado manual de inventario funcionan 100% sin red; revisión del usuario completada

---

## T07: Construir bandeja de Alertas de Comunicación y seguimientos neutros `D43`

**Status:** Todo

**Description:** Construir la vista de Alertas de Comunicación (protegida por `communications_read`/`communications_manage`) para revisar citas próximas sin confirmar (`RF-07`), entregas `failed`/`outcome_unknown` con acción online de reintento manual, y disparo explícito de recordatorios de seguimiento usando únicamente la etiqueta cerrada `neutralBookingLabel` (`D43`).

- **Componente propietario:** `src/features/communications/` (`React` / `TypeScript`).
- **Contratos/datos afectados:** Consultas paginadas de alertas y comandos IPC de reintento y seguimiento neutro.
- **Límite de transacción / offline:** Lectura de última vista sincronizada funciona offline; reintentos y seguimientos exigen conexión.

**Acceptance criteria:**
- [ ] Tablas y contadores usan `tabular-nums`, escala tipográfica de 4 en 4 px, Montserrat en encabezados, Mulish en cuerpo e ícono + texto por estado.
- [ ] El disparo de seguimiento muestra exclusivamente `neutralBookingLabel` sin permitir edición libre de texto clínico.
- [ ] Usuarios sin `communications_read` no ven la ruta/pestaña; usuarios solo lectura no ven botones de reintento/envío.

**Verification:**
- [ ] Focused tests: `pnpm test:ui`
- [ ] Build or broader check: `pnpm build`
- [ ] Manual check: Probar navegación completa por teclado y revisar flujo con usuario propietario y asistente restringido.

**Dependencies:** `T05`, `T06`

**Files likely touched:**
- `src/features/communications/CommunicationsAlertsPage.tsx` *(nuevo)*
- `src/features/communications/FollowUpDispatchModal.tsx` *(nuevo)*
- `src/App.tsx`

**Estimated scope:** M

---

## T08: Auditoría visual/UX y pruebas de escenarios offline, permisos y aislamiento

**Status:** Todo

**Description:** Ejecutar auditoría completa contra `DESIGN.md`, `DESIGN-RULES.md`, `.agents/laws-of-ux/SKILL.md` y Modern Web Guidance, añadiendo pruebas en `tests/ui/communications.test.mjs` y pruebas unitarias Rust para escenarios integrales: edición de `email`/preferencias offline + reinicio, revocación concurrente de permisos, aislamiento en `patient-search.ts`, bloqueo `CON`/`parent_guidance` y caída de API.

- **Componente propietario:** Transversal (`tests/ui/`, `src-tauri/src/`).
- **Contratos/datos afectados:** Ninguno nuevo; valida comportamiento end-to-end del escritorio.
- **Límite de transacción / offline:** Verifica integridad SQLite + `sync_outbox` y rechazo limpio en «Por revisar».

**Acceptance criteria:**
- [ ] Cero violaciones de tokens visuales (`DESIGN.md` / `DESIGN-RULES.md`), cero estados comunicados solo por color y cero referencias clínicas en `src/features/search/patient-search.ts`.
- [ ] Escenarios offline/reinicio/revocación y caída de red quedan verificados en `tests/ui/communications.test.mjs` y pruebas Rust sin pérdida de datos locales.
- [ ] Todos los tests UI y Rust pasan sin saltarse aserciones.

**Verification:**
- [ ] Focused tests: `pnpm test:ui`
- [ ] Build or broader check: `cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked'`
- [ ] Manual check: Recorrido completo de los flujos de escritorio conectados a API + Mailpit local.

**Dependencies:** `T07`, `T04`

**Files likely touched:**
- `tests/ui/communications.test.mjs` *(nuevo)*
- `src-tauri/src/components/communications/domain.rs`

**Estimated scope:** M

---

## T09: Actualizar documentación técnica de escritorio y ejecutar compuerta final

**Status:** Todo

**Description:** Documentar el componente `communications` y la extensión `email` en `docs/technical/components/` y ejecutar la compuerta completa de verificación (`pnpm test:ui`, `pnpm build`, `cargo test --workspace --locked`) para cerrar `C03`.

- **Componente propietario:** Documentación técnica y verificación (`docs/technical/components/`).
- **Contratos/datos afectados:** Documentación descriptiva del consumidor Rust/React.
- **Límite de transacción / offline:** N/A (documental y verificación final).

**Acceptance criteria:**
- [ ] `docs/technical/components/communications.md` y `patients.md` reflejan exactamente los comandos, tablas SQLite e invariantes implementados.
- [ ] `pnpm test:ui`, `pnpm build` y `cargo test --workspace --locked` pasan al 100% tras el último cambio.
- [ ] Estado de tareas y evidencia listos para revisión final del usuario en `C03`.

**Verification:**
- [ ] Focused tests: `pnpm test:ui`
- [ ] Build or broader check: `pnpm build` y `cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked'`
- [ ] Manual check: Revisión final de `git status` limpio antes de solicitar aceptación en `C03`.

**Dependencies:** `T08`

**Files likely touched:**
- `docs/technical/components/communications.md` *(nuevo)*
- `docs/technical/components/patients.md`
- `docs/README.md`

**Estimated scope:** S

---

## C03: Aceptación final de Comunicaciones en Escritorio
- [ ] Escenarios integrales, `pnpm test:ui`, `pnpm build`, suite Rust y revisión visual aprobados por el usuario
