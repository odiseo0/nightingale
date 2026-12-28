# Task List: P-20261227-01-general-medicine-core-desktop

**Plan:** [plan.md](plan.md)
**Updated:** 2026-12-28

## T01: Sincronizar contratos `api-v1`, crear migración SQLite `0038_general_medicine_core.sql` y comandos Rust IPC/sync (parte 1: diagnósticos y examen adulto)

**Status:** Todo

**Description:** Copiar `contracts/api-v1/` actualizado desde `nightingale-api` (tras `API C01`) a `docs/contracts/api-v1/`, crear `src-tauri/migrations/0038_general_medicine_core.sql` con las tablas/columnas locales para `icd10_code`/`icd10_display` en condiciones, `encounter_diagnoses` y `general_physical_exams`, e implementar en Rust los tipos IPC, persistencia SQLite y envío/proyección en `sync_outbox` para estas entidades.

**Acceptance criteria:**
- [ ] `docs/contracts/api-v1/` coincide exactamente con `nightingale-api/contracts/api-v1/` tras `API C01`.
- [ ] La migración `0038_general_medicine_core.sql` aplica limpiamente sobre `0037_billing.sql` y conserva datos previos.
- [ ] Crear/editar diagnósticos de consulta y exámenes físicos de adulto funciona offline, sobrevive reinicios en SQLite y encola operaciones válidas en `sync_outbox`.

**Verification:**
- [ ] Focused tests: `cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked general_medicine'`
- [ ] Build or broader check: `cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked'`
- [ ] Manual check: verificar apertura de SQLite existente tras migrar a `0038` sin errores de esquema.

**Dependencies:** API C01 *(aprobado y saneado el 2026-12-28; contratos `221 paths, 476 HTTP schemas, 186 batch actions` listos)*

**Files likely touched:**
- `docs/contracts/api-v1/manifest.json`
- `src-tauri/migrations/0038_general_medicine_core.sql`
- `src-tauri/src/components/clinical_records/`
- `src-tauri/src/components/sync/`
- `src/shared/api/clinical.ts`

**Estimated scope:** M

---

## T02: Completar comandos Rust IPC/sync (parte 2: `update_professional_profile`, documentos `REP`/`CST`/`REF` y `specialty = "general"`)

**Status:** Todo

**Description:** Implementar en Rust el comando IPC `update_professional_profile` y exponer las credenciales `CD-O02` del profesional en `getAccountView()` (`account` + `sync`), añadir soporte completo en `clinical_documents` para borradores offline y emisión/PDF de `medical_leave` (`REP`), `medical_certificate` (`CST`) y `specialist_referral` (`REF`), y habilitar `specialty = "general"` en `SpecialtyTemplate`.

**Acceptance criteria:**
- [ ] `update_professional_profile` persiste intención en `sync_outbox` y `getAccountView()` devuelve `licenseMpps`, `medicalBoardNumber`, `specialtyTitle` y `professionalSubtitle`.
- [ ] Los borradores de `REP`, `CST` y `REF` se guardan offline en SQLite y sobreviven reinicios; la emisión online-only genera número y descarga PDF.
- [ ] `SpecialtyTemplate` acepta `"general"` en Rust y en los clientes TypeScript sin afectar plantillas existentes.

**Verification:**
- [ ] Focused tests: `cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked clinical_documents'`
- [ ] Build or broader check: `cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked'`
- [ ] Manual check: verificar tipos compartidos con `pnpm build`.

**Dependencies:** T01

**Files likely touched:**
- `src-tauri/src/components/account/`
- `src-tauri/src/components/clinical_documents/`
- `src-tauri/src/components/sync/`
- `src/shared/api/account.ts`
- `src/shared/api/clinical-documents.ts`

**Estimated scope:** M

---

## T03: Embeber catálogo CIE-10 ambulatorio offline en Rust (`<50 ms`) y construir componente `<Icd10Picker>` reutilizable

**Status:** Todo

**Description:** Embeber el mismo dataset estático CIE-10 ambulatorio (3–4 caracteres, licencia abierta verificada con SHA-256) dentro de Rust para búsqueda instantánea offline (`search_icd10_codes`), y construir el componente accesible `<Icd10Picker>` (en `Montserrat`/`Mulish`, Phosphor, `tabular-nums` en códigos) que permite seleccionar código o conservar entrada por texto libre.

**Acceptance criteria:**
- [ ] `search_icd10_codes` valida el hash SHA-256 del catálogo embebido y responde búsquedas por código o descripción en español sin red en `<50 ms`.
- [ ] `<Icd10Picker>` permite buscar por código o síntoma/enfermedad, limpiar selección y aceptar diagnóstico en texto libre sin bloquear al médico.
- [ ] El componente cumple `DESIGN-RULES.md` y accesibilidad por teclado.

**Verification:**
- [ ] Focused tests: `pnpm test:ui` (tests de `<Icd10Picker>`) y `cargo test --workspace --locked icd10`
- [ ] Build or broader check: `pnpm build`
- [ ] Manual check: buscar `I10`, `hipertension` y `faringitis` sin conexión comprobando respuesta instantánea.

**Dependencies:** T02

**Files likely touched:**
- `src-tauri/src/components/clinical_records/icd10.rs`
- `src-tauri/src/components/clinical_records/icd10_dataset.json`
- `src/components/clinical/Icd10Picker.tsx`
- `src/shared/api/clinical.ts`
- `tests/ui/icd10-picker.test.tsx`

**Estimated scope:** S

---

## T04: Construir marco transversal `ClinicalConsultationWorkspace` en ruta dedicada con `useBlocker` y divulgación progresiva

**Status:** Todo

**Description:** Crear la ruta dedicada `/paciente/:patientId/clinica/consulta/nueva` y `/paciente/:patientId/clinica/consulta/:encounterId` en `src/App.tsx` (**declaradas explícitamente antes de `/paciente/:patientId/clinica/:section/nuevo` y `/:section/:entityId/editar` para evitar colisión de rutas**) con el componente marco `ClinicalConsultationWorkspace` (nunca un `<Modal>`), incluyendo `PatientRecordHeader` / `ClinicalSafetyStrip` fijo arriba, protección `useBlocker` contra salida con cambios sin guardar, navegación ligera por anclas laterales y patrón reutilizable de **divulgación progresiva** (Nivel 1 visible, Nivel 2 plegable a 1 clic, **auto-expandido siempre que exista dato guardado**).

**Acceptance criteria:**
- [ ] Las rutas `/paciente/:patientId/clinica/consulta/nueva` y `/paciente/:patientId/clinica/consulta/:encounterId` se registran antes de `/paciente/:patientId/clinica/:section/nuevo` en `src/App.tsx` sin colisión de parámetros.
- [ ] La consulta abre en ruta completa dedicada con `ClinicalSafetyStrip` visible y `useBlocker` activo ante cambios sin guardar.
- [ ] El marco soporta *slots* limpios reutilizables para futuras especialidades sin mezclar lógica pediátrica o dental.
- [ ] Cualquier campo de Nivel 2 que contenga un valor guardado se muestra automáticamente visible en lectura y edición.

**Verification:**
- [ ] Focused tests: `pnpm test:ui` (tests de navegación, `useBlocker` y divulgación progresiva)
- [ ] Build or broader check: `pnpm build`
- [ ] Manual check: intentar navegar fuera con cambios sin guardar y comprobar la confirmación; abrir una consulta con campo Nivel 2 relleno y verificar auto-expansión.

**Dependencies:** T02, T03

**Files likely touched:**
- `src/App.tsx`
- `src/features/clinical/ClinicalConsultationWorkspace.tsx`
- `src/features/clinical/ClinicalRecordPage.tsx`
- `src/styles/clinical-core.css`
- `tests/ui/clinical-consultation-workspace.test.tsx`

**Estimated scope:** M

---

## T05: Implementar bloques GP parte 1 — vitales con precarga del día, IMC adulto, SOAP y examen físico adulto plegable

**Status:** Todo

**Description:** Montar dentro de `ClinicalConsultationWorkspace` (solo en modo Medicina General) los bloques de captura clínica parte 1: signos vitales frecuentes de adulto en lote (PA, FC, FR, T°, SpO₂, peso, talla) con **precarga automática de mediciones válidas registradas hoy** (ej. por asistente, etiquetadas con hora y sin duplicar), cálculo instantáneo informativo de **IMC adulto** (`tabular-nums`, sin diagnóstico automático), campos SOAP frecuentes con acceso 1-clic a Nivel 2 (ICE/SOCRATES/fuente/hora fin/campos personalizados) y el **Examen Físico de Adulto** por 8 sistemas con chips rápidos (`No examinado` por defecto, `Normal`, `Hallazgo`).

**Acceptance criteria:**
- [ ] Al abrir consulta nueva de un paciente con vitales tomados hoy, los valores aparecen precargados con su hora sin crear tomas duplicadas al guardar si no cambian.
- [ ] El examen físico adulto inicia todos sus 8 sistemas en `No examinado` y oculta detalle en Nivel 2 salvo que tenga hallazgos o el médico lo expanda.
- [ ] Ningún bloque de Pediatría ni Odontología se renderiza en el flujo de Medicina General.

**Verification:**
- [ ] Focused tests: `pnpm test:ui` (tests de precarga del día, IMC adulto y examen físico adulto)
- [ ] Build or broader check: `pnpm build`
- [ ] Manual check: registrar peso/PA como asistente, abrir consulta como médico y verificar precarga + guardado en 1 gesto.

**Dependencies:** T04

**Files likely touched:**
- `src/features/clinical/GeneralConsultationVitalsBlock.tsx`
- `src/features/clinical/GeneralPhysicalExamBlock.tsx`
- `src/features/clinical/ClinicalConsultationWorkspace.tsx`
- `src/features/clinical/visit-helpers.ts`
- `tests/ui/general-consultation-part1.test.tsx`

**Estimated scope:** M

---

## T06: Implementar bloques GP parte 2 — diagnósticos de consulta, emisión/impresión en línea de documentos y seguimiento 1-clic

**Status:** Todo

**Description:** Montar dentro de `ClinicalConsultationWorkspace` los bloques de cierre de consulta: sección de **Diagnósticos de la consulta** (`encounter_diagnoses` con `<Icd10Picker>` y opción explícita de promover a lista longitudinal de `conditions`), panel inline (sin modales anidados) para preparar borradores y emitir/imprimir directamente `REC`, `ORD`, `REP` (con toggle opcional de incluir diagnóstico en PDF), `CST` y `REF` ligados a la atención, y botón de 1 clic para agendar cita de seguimiento.

**Acceptance criteria:**
- [ ] El médico puede añadir diagnósticos (CIE-10 o texto libre, principal/secundario) y emitir/imprimir `REC`/`ORD`/`REP`/`CST`/`REF` desde la misma consulta sin modales anidados.
- [ ] En `REP` (reposo), el diagnóstico aparece desmarcado u opcional según preferencia explícita antes de emitir.
- [ ] Todo se guarda offline en SQLite/`sync_outbox` si no hay red (conservando borradores listos para emitir al reconectar).

**Verification:**
- [ ] Focused tests: `pnpm test:ui` (tests de diagnósticos, documentos inline y flujo offline)
- [ ] Build or broader check: `pnpm build`
- [ ] Manual check: completar una consulta con CIE-10 + récipe + reposo sin diagnóstico en PDF desde la misma vista.

**Dependencies:** T05

**Files likely touched:**
- `src/features/clinical/EncounterDiagnosesBlock.tsx`
- `src/features/clinical/ConsultationDocumentsPanel.tsx`
- `src/features/clinical/ClinicalConsultationWorkspace.tsx`
- `src/features/clinical/ClinicalDocumentsSection.tsx`
- `tests/ui/general-consultation-part2.test.tsx`

**Estimated scope:** M

---

## T07: Actualizar cabecera (edad GP), `ClinicalOverviewPanel` (tendencias GP) y `ClinicalHistoryPrintModal`/`Sheet`

**Status:** Todo

**Description:** Mostrar la edad limpia del paciente adulto en el subtítulo de `ClinicalRecordHeader.tsx` cuando está en modo Medicina General; enriquecer `ClinicalOverviewPanel.tsx` exclusivamente para Medicina General con tarjetas limpias de tendencia local-first (PA, Peso/IMC y últimos resultados diagnósticos) manteniendo acceso directo a *"Nueva consulta"*; y actualizar `ClinicalHistoryPrintModal.tsx` y `ClinicalHistorySheet.tsx` para imprimir códigos CIE-10, `encounter_diagnoses`, `general_physical_exams` y credenciales `CD-O02`.

**Acceptance criteria:**
- [ ] En Medicina General, `ClinicalRecordHeader.tsx` muestra la edad y sexo del paciente sin badges pediátricos.
- [ ] `ClinicalOverviewPanel.tsx` presenta tendencias de PA/Peso/IMC y últimos laboratorios en modo GP sin mostrar tarjetas pediátricas ni dentales.
- [ ] La impresión de Historia Clínica (`ClinicalHistorySheet.tsx`) incluye `encounter_diagnoses`, `general_physical_exams` y credenciales `CD-O02`, respetando confidencialidad LOPNNA.

**Verification:**
- [ ] Focused tests: `pnpm test:ui` (tests de cabecera, overview GP e impresión de historia)
- [ ] Build or broader check: `pnpm build`
- [ ] Manual check: abrir vista previa de impresión de Historia Clínica de un paciente adulto con examen físico y CIE-10.

**Dependencies:** T06

**Files likely touched:**
- `src/features/clinical/ClinicalRecordHeader.tsx`
- `src/features/clinical/ClinicalOverviewPanel.tsx`
- `src/features/clinical/ClinicalHistoryPrintModal.tsx`
- `src/features/clinical/ClinicalHistorySheet.tsx`
- `src/features/clinical/history-print-helpers.ts`

**Estimated scope:** M

---

## T08: Cablear credenciales `CD-O02` en `AccountSettingsPage` y habilitar `"general"` como "Campos personalizados" (corrigiendo `?section=` → `?seccion=` en destino y callers)

**Status:** Todo

**Description:** Añadir el bloque de *"Perfil profesional y credenciales (`CD-O02`)"* en `AccountSettingsPage.tsx` conectado a `update_professional_profile` (`publicName`, `licenseMpps`, `medicalBoardNumber`, `specialtyTitle`, `professionalSubtitle`), y actualizar `ClinicalTemplateSettingsPage.tsx`, `ClinicalSpecialtySection.tsx` (líneas 133, 164), `ClinicalPediatricSection.tsx` (línea 195) y `ClinicalRecordPage.tsx` para unificar el query param `?section=` → `?seccion=` (pudiendo aceptar ambos parámetros como fallback seguro en `ClinicalTemplateSettingsPage.tsx`) y habilitar el ámbito `"general"` presentado al usuario como **"Campos personalizados"**.

**Acceptance criteria:**
- [ ] El propietario puede editar y guardar sus credenciales `CD-O02` desde `AccountSettingsPage.tsx` con aviso claro de cambios sin guardar.
- [ ] `ClinicalTemplateSettingsPage.tsx` permite crear y gestionar campos personalizados para `"general"`, los callers `ClinicalSpecialtySection.tsx` y `ClinicalPediatricSection.tsx` enlazan con `?seccion=` (manteniendo fallback compatible para `?section=`) y el retorno a `ClinicalRecordPage.tsx` preserva `?seccion=`.
- [ ] En la ficha clínica de Medicina General los campos personalizados conviven en Nivel 2 sin romper registros previos de Pediatría u Odontología.

**Verification:**
- [ ] Focused tests: `pnpm test:ui` (tests de `AccountSettingsPage` y `ClinicalTemplateSettingsPage`)
- [ ] Build or broader check: `pnpm build`
- [ ] Manual check: configurar MPPS/colegiatura en Configuración, crear un campo personalizado `"general"` y verificar su aparición en consulta.

**Dependencies:** T07

**Files likely touched:**
- `src/features/settings/AccountSettingsPage.tsx`
- `src/features/settings/ClinicalTemplateSettingsPage.tsx`
- `src/features/clinical/ClinicalSpecialtySection.tsx`
- `src/features/clinical/ClinicalPediatricSection.tsx`
- `src/features/clinical/specialty-helpers.ts`
- `src/features/clinical/ClinicalRecordPage.tsx`
- `tests/ui/settings-general-medicine.test.tsx`

**Estimated scope:** S

---

## T09: Añadir pruebas UI/design-system de Ola 1 y ejecutar validación manual *"Prueba de una tarde"*

**Status:** Todo

**Description:** Completar cobertura de `pnpm test:ui` (reglas `DESIGN.md`, `DESIGN-RULES.md`, Phosphor icons, `tabular-nums`, cero hex fuera de `tokens.css`, cero leaks clínicos en `PatientsPage.tsx`), ejecutar compuerta completa de Ola 1 (`pnpm build`, `pnpm test:ui`, `cargo test --workspace --locked`) y realizar el recorrido manual *"Prueba de una tarde"* de punta a punta.

**Acceptance criteria:**
- [ ] `pnpm build`, `pnpm test:ui` y `cargo test --workspace --locked` terminan en verde sin advertencias ni regresiones.
- [ ] El recorrido manual (alta de paciente → toma de vitales → consulta general → CIE-10 → receta + reposo → seguimiento → impresión de historia) se completa fluido desde una sola experiencia.
- [ ] Cero fugas de datos pediátricos, dentales o de facturación en Medicina General.

**Verification:**
- [ ] Focused tests: `pnpm test:ui`
- [ ] Build or broader check: `pnpm build` y `cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked'`
- [ ] Manual check: ejecutar *"Prueba de una tarde"* completa y documentar resultado en `C01`.

**Dependencies:** T08

**Files likely touched:**
- `tests/ui/design-system.test.ts`
- `tests/ui/general-medicine-e2e.test.tsx`

**Estimated scope:** S

---

## C01: Checkpoint Fin Ola 1 Desktop
- [ ] `pnpm build`, `pnpm test:ui` y `cargo test --workspace --locked` pasan en verde
- [ ] *"Prueba de una tarde"* validada sin *screen-hopping* ni *alert fatigue*
- [ ] Revisión del usuario completada

---

## T10: Crear migración SQLite `0039_waiting_room_handoff.sql` + comandos Rust IPC/sync y actualización SSE de `arrival_status`

**Status:** Todo

**Description:** Copiar contratos de `API C02` a `docs/contracts/api-v1/`, crear `src-tauri/migrations/0039_waiting_room_handoff.sql` para `arrival_status` y timestamps operativos en `appointments`, e implementar los comandos Rust IPC (`check_in_appointment`, `start_appointment_consultation`, `check_out_appointment`) con persistencia offline en `sync_outbox` y actualización en vivo mediante SSE.

**Acceptance criteria:**
- [ ] La migración `0039` aplica limpiamente con `not_arrived` por defecto en citas previas.
- [ ] Las acciones de sala de espera funcionan offline en `sync_outbox` y reflejan cambios remotos en vivo vía SSE.
- [ ] `cargo test --workspace --locked` pasa al 100%.

**Verification:**
- [ ] Focused tests: `cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked appointments'`
- [ ] Build or broader check: `cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked'`
- [ ] Manual check: verificar sincronización de `arrival_status` tras reiniciar la app.

**Dependencies:** API C02, C01

**Files likely touched:**
- `docs/contracts/api-v1/manifest.json`
- `src-tauri/migrations/0039_waiting_room_handoff.sql`
- `src-tauri/src/components/appointments/`
- `src-tauri/src/components/sync/`
- `src/shared/api/appointments.ts`

**Estimated scope:** M

---

## T11: Construir vista **Cola del día / Sala de espera** en `AgendaPage.tsx` con relevo local-first a cobro (`billing_read`) y gancho pasivo `D46`

**Status:** Todo

**Description:** Añadir la banda/vista compacta **Cola del día** en `AgendaPage.tsx` para el flujo Recepción ↔ Médico: 1 clic *"Registrar llegada"* (asistente/recepción) con contador de minutos en espera en `tabular-nums`; 1 clic *"Atender"* (médico) que marca *En consulta* y abre `ClinicalConsultationWorkspace` con la cita vinculada; botón *"Finalizar y avisar a recepción"* al cerrar atención; badge local-first *"Listo para cobro / Facturado"* calculado en UI **exclusivamente si el actor posee `billing_read = granted`** (`D25`); y columna/chip pasivo preparado para reflejar confirmaciones futuras de `P-20261218-02` (`D46`).

**Acceptance criteria:**
- [ ] Recepción y médico operan el ciclo completo llegada → atención → salida en 1 clic por paso sin recados verbales.
- [ ] Un usuario sin `billing_read` no ve badges ni enlaces financieros; un médico que trabaja solo puede atender y completar sin pasar por recepción.
- [ ] Ningún dato clínico aparece en la Cola del Día de Agenda.

**Verification:**
- [ ] Focused tests: `pnpm test:ui` (tests de Cola del día y permisos `billing_read`)
- [ ] Build or broader check: `pnpm build` y `pnpm test:ui`
- [ ] Manual check: simular flujo completo con sesión de asistente (sin acceso clínico) y sesión de médico.

**Dependencies:** T10

**Files likely touched:**
- `src/features/appointments/AgendaPage.tsx`
- `src/features/appointments/DailyQueuePanel.tsx`
- `src/features/clinical/ClinicalConsultationWorkspace.tsx`
- `src/styles/appointments.css`
- `tests/ui/daily-queue.test.tsx`

**Estimated scope:** M

---

## C02: Checkpoint Fin Ola 2 Desktop
- [ ] `pnpm build`, `pnpm test:ui` y `cargo test --workspace --locked` pasan en verde
- [ ] Relevo Recepción ↔ Consultorio ↔ Cobro validado sin fugas clínicas ni dependencias circulares
- [ ] Revisión del usuario completada

---

## T12: Crear migración SQLite `0040_encounter_closure_addenda.sql` + UX de cierre con fricción segura y adendas

**Status:** Todo

**Description:** Copiar contratos de `API C03` a `docs/contracts/api-v1/`, crear `src-tauri/migrations/0040_encounter_closure_addenda.sql` e implementar comandos Rust IPC/sync para `ClosePatientEncounter` y `AddPatientEncounterAddendum`. Añadir en `ClinicalConsultationWorkspace`, la ficha clínica y `ClinicalHistorySheet.tsx` el flujo de **"Cerrar consulta"** con *fricción segura* (`DESIGN-RULES.md` §6, explicando que luego solo admitirá adendas o anulación por error con motivo) y el panel limpio de **"Añadir adenda"**.

**Acceptance criteria:**
- [ ] Una consulta `closed` bloquea edición del cuerpo original en UI y muestra claramente fecha/autor de cierre + lista cronológica de adendas.
- [ ] La adenda se guarda offline en `sync_outbox`, aparece en la impresión de Historia Clínica y respeta confidencialidad LOPNNA.
- [ ] `cargo test --workspace --locked` y `pnpm test:ui` pasan en verde.

**Verification:**
- [ ] Focused tests: `pnpm test:ui` y `cargo test --workspace --locked encounters`
- [ ] Build or broader check: `pnpm build` y `cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked'`
- [ ] Manual check: cerrar una consulta, confirmar bloqueo de edición, añadir una adenda y verificarla en impresión.

**Dependencies:** API C03, C02

**Files likely touched:**
- `docs/contracts/api-v1/manifest.json`
- `src-tauri/migrations/0040_encounter_closure_addenda.sql`
- `src-tauri/src/components/clinical_records/`
- `src/features/clinical/ClinicalConsultationWorkspace.tsx`
- `src/features/clinical/ClinicalHistorySheet.tsx`

**Estimated scope:** M

---

## T13: Construir Centro de Exportación Portable (`owner`-only, CSV y JSON por paciente online/offline)

**Status:** Todo

**Description:** Añadir en Configuración (solo visible para `owner`) una sección sobria de **Respaldo y Exportación** que permita descargar el directorio de pacientes en CSV (vía API o SQLite local offline con la misma sanitización anti-inyección) y exportar el expediente estructurado de un paciente en JSON (aclarando que los archivos adjuntos binarios se respaldan aparte).

**Acceptance criteria:**
- [ ] La vista es inaccesible para `assistant` y funciona tanto conectado (API) como desconectado (desde SQLite local).
- [ ] La exportación CSV local aplica la misma neutralización de fórmulas (`=`, `+`, `-`, `@`) que el servidor.
- [ ] El archivo generado es legible, completo y no mezcla datos de otras cuentas.

**Verification:**
- [ ] Focused tests: `pnpm test:ui` y `cargo test --workspace --locked export`
- [ ] Build or broader check: `pnpm build`
- [ ] Manual check: exportar CSV de pacientes y JSON de un paciente con consultas y adendas en modo offline.

**Dependencies:** T12

**Files likely touched:**
- `src-tauri/src/components/patients/`
- `src/features/settings/ExportSettingsPage.tsx`
- `src/features/settings/SettingsLayout.tsx`
- `src/App.tsx`
- `tests/ui/export-settings.test.tsx`

**Estimated scope:** S

---

## T14: Construir Visor de Auditoría para `owner` y ejecutar compuerta final de etapa

**Status:** Todo

**Description:** Añadir en Configuración (solo `owner`, conectado a `GET /v1/accounts/{id}/audit-events`) un visor paginado y sobrio de eventos de auditoría (con filtros básicos por rango/acción y manejo claro de estado sin red), y ejecutar la compuerta final completa de todo el repositorio Desktop.

**Acceptance criteria:**
- [ ] El visor de auditoría muestra eventos paginados en `tabular-nums` para `owner` y maneja limpiamente la ausencia de red sin errores crípticos.
- [ ] `pnpm build`, `pnpm test:ui` y `cargo test --workspace --locked` pasan al 100% sin regresiones.
- [ ] `git diff --check` termina limpio.

**Verification:**
- [ ] Focused tests: `pnpm test:ui`
- [ ] Build or broader check: `pnpm build` y `cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked'`
- [ ] Manual check: revisar visor de auditoría con eventos de exportación y consultas emitidas.

**Dependencies:** T13

**Files likely touched:**
- `src/features/settings/AuditLogSettingsPage.tsx`
- `src/features/settings/SettingsLayout.tsx`
- `src/App.tsx`
- `src/shared/api/audit.ts`
- `tests/ui/audit-settings.test.tsx`

**Estimated scope:** S

---

## C03: Checkpoint Final de Etapa Desktop
- [ ] `pnpm build`, `pnpm test:ui` y `cargo test --workspace --locked` pasan en verde
- [ ] Verificación de flujo completo, modo offline y aislamiento de especialidades completada
- [ ] Aprobación final del usuario completada
