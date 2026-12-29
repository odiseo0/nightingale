# Task List: P-20261227-01-general-medicine-core-desktop

**Plan:** [plan.md](plan.md)
**Updated:** 2026-12-29

## T01: Sincronizar contratos `api-v1`, crear migración SQLite `0038_general_medicine_core.sql` y comandos Rust IPC/sync (parte 1: diagnósticos y examen adulto)

**Status:** Done

**Description:** Copiar `contracts/api-v1/` actualizado desde `nightingale-api` (tras `API C01`) a `docs/contracts/api-v1/`, crear `src-tauri/migrations/0038_general_medicine_core.sql` con las tablas/columnas locales para `icd10_code`/`icd10_display` en condiciones, `encounter_diagnoses` y `general_physical_exams`, e implementar en Rust los tipos IPC, persistencia SQLite y envío/proyección en `sync_outbox` para estas entidades.

**Acceptance criteria:**
- [x] `docs/contracts/api-v1/` coincide exactamente con `nightingale-api/contracts/api-v1/` (corte `2026-12-28`: `225 paths, 482 HTTP schemas, 191 batch actions, 20 onlineOnlyActions`, `sourceHead = 8914587f7bdb5dbf902d8c971c5d6b85f6b2a895`, `API HEAD = df39a8cce0b311fe81531528792371ec3d23afaa`).
- [x] La migración `0038_general_medicine_core.sql` aplica limpiamente sobre `0037_billing.sql` y conserva datos previos.
- [x] Crear/editar diagnósticos de consulta y exámenes físicos de adulto funciona offline, sobrevive reinicios en SQLite y encola operaciones válidas en `sync_outbox`.

**Verification:**
- [x] Contratos SHA-256 verificados byte-a-byte contra `manifest.json`; `docs/contracts/README.md` y `docs/README.md` actualizados; `../nightingale-api` sin cambios.
- [x] `cargo test --workspace --locked` (`nightingale_lib` `general_medicine_tests`, `contract_tests`, `platform::sqlite::tests` + `core_persistence`).
- [x] `build.rs` y `capabilities/default.json` registrados para todos los nuevos comandos IPC.

**Dependencies:** API C01–C03 *(aprobados el 2026-12-28; corte real `225 paths, 482 HTTP schemas, 191 batch actions, 20 onlineOnlyActions`)*

**Files likely touched:**
- `docs/contracts/api-v1/manifest.json`
- `src-tauri/migrations/0038_general_medicine_core.sql`
- `src-tauri/src/components/clinical_records/`
- `src-tauri/src/components/sync/`
- `src/shared/api/clinical.ts`

**Estimated scope:** M

---

## T02: Completar comandos Rust IPC/sync (parte 2: `update_professional_profile`, documentos `REP`/`CST`/`REF` y `specialty = "general"`)

**Status:** Done

**Description:** Implementar en Rust el comando IPC `update_professional_profile` y exponer las credenciales `CD-O02` del profesional en `getAccountView()` (`account` + `sync`), añadir soporte completo en `clinical_documents` para borradores offline y emisión/PDF de `medical_leave` (`REP`), `medical_certificate` (`CST`) y `specialist_referral` (`REF`), y habilitar `specialty = "general"` en `SpecialtyTemplate`.

**Acceptance criteria:**
- [x] `update_professional_profile` persiste intención en `sync_outbox` y `getAccountView()` devuelve `licenseMpps`, `medicalBoardNumber`, `specialtyTitle` y `professionalSubtitle`.
- [x] Los borradores de `REP`, `CST` y `REF` se guardan offline en SQLite y sobreviven reinicios; la emisión online-only genera número y descarga PDF.
- [x] `SpecialtyTemplate` acepta `"general"` en Rust y en los clientes TypeScript sin afectar plantillas existentes.

**Verification:**
- [x] `general_medicine_t02_cd_o02_documents_and_general_template`, `services::*`, `clinical_documents::*` y `core_persistence` en verde.
- [x] `pnpm build` (`tsc && vite build`) en verde (exit 0).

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

**Status:** Done

**Description:** Embeber el mismo dataset estático CIE-10 ambulatorio (3–4 caracteres, licencia abierta verificada con SHA-256) dentro de Rust para búsqueda instantánea offline (`search_icd10_codes`), y construir el componente accesible `<Icd10Picker>` (en `Montserrat`/`Mulish`, Phosphor, `tabular-nums` en códigos) que permite seleccionar código o conservar entrada por texto libre.

**Acceptance criteria:**
- [x] `search_icd10_codes` valida el hash SHA-256 del catálogo embebido (`f8fe760f...`, 14,485 entradas, LF) y responde búsquedas por código o descripción en español sin red en `<50 ms`.
- [x] `<Icd10Picker>` permite buscar por código o síntoma/enfermedad, limpiar selección y aceptar diagnóstico en texto libre sin bloquear al médico.
- [x] El componente cumple `DESIGN-RULES.md` y accesibilidad por teclado (ARIA combobox).

**Verification:**
- [x] `icd10_embedded_dataset_matches_canonical_sha256_and_count` y `icd10_search_matches_codes_and_spanish_terms_under_50ms` en verde.
- [x] `tests/ui/icd10-picker.test.mjs` en `pnpm test:ui` (`271/271 pass`).
- [x] `pnpm build` en verde.

**Dependencies:** T02

**Files likely touched:**
- `src-tauri/src/components/clinical_records/icd10.rs`
- `src-tauri/src/components/clinical_records/icd10_dataset.json`
- `src/components/clinical/Icd10Picker.tsx`
- `src/shared/api/clinical.ts`
- `tests/ui/icd10-picker.test.mjs`

**Estimated scope:** S

---

## T04: Construir marco transversal `ClinicalConsultationWorkspace` en ruta dedicada con `useBlocker` y divulgación progresiva

**Status:** Done

**Description:** Crear la ruta dedicada `/paciente/:patientId/clinica/consulta/nueva` y `/paciente/:patientId/clinica/consulta/:encounterId` en `src/App.tsx` (**declaradas explícitamente antes de `/paciente/:patientId/clinica/:section/nuevo` y `/:section/:entityId/editar` para evitar colisión de rutas**) con el componente marco `ClinicalConsultationWorkspace` (nunca un `<Modal>`), incluyendo `PatientRecordHeader` / `ClinicalSafetyStrip` fijo arriba, protección `useBlocker` contra salida con cambios sin guardar, navegación ligera por anclas laterales y patrón reutilizable de **divulgación progresiva** (Nivel 1 visible, Nivel 2 plegable a 1 clic, **auto-expandido siempre que exista dato guardado**).

**Acceptance criteria:**
- [x] Las rutas `/paciente/:patientId/clinica/consulta/nueva` y `/paciente/:patientId/clinica/consulta/:encounterId` se registran antes de `/paciente/:patientId/clinica/:section/nuevo` en `src/App.tsx` sin colisión de parámetros.
- [x] La consulta abre en ruta completa dedicada con `ClinicalSafetyStrip` visible y `useBlocker` activo ante cambios sin guardar.
- [x] El marco soporta *slots* limpios reutilizables (`ConsultationWorkspaceSlots`) para futuras especialidades sin mezclar lógica pediátrica o dental.
- [x] Cualquier campo de Nivel 2 (incluidas plantillas `"general"`) que contenga un valor guardado se muestra automáticamente visible en lectura y edición (`ConsultationSoapCard.tsx`).

**Verification:**
- [x] `tests/ui/clinical-consultation-workspace.test.mjs` en `pnpm test:ui` (`271/271 pass`).
- [x] `pnpm build` en verde (`ClinicalConsultationWorkspace` code-split 53.77 kB / 14.41 kB gzip).

**Dependencies:** T02, T03

**Files likely touched:**
- `src/App.tsx`
- `src/features/clinical/ClinicalConsultationWorkspace.tsx`
- `src/features/clinical/ClinicalRecordPage.tsx`
- `src/styles/clinical-core.css`
- `tests/ui/clinical-consultation-workspace.test.mjs`

**Estimated scope:** M

---

## T05: Implementar bloques GP parte 1 — vitales con precarga del día, IMC adulto, SOAP y examen físico adulto plegable

**Status:** Done

**Description:** Montar dentro de `ClinicalConsultationWorkspace` (solo en modo Medicina General) los bloques de captura clínica parte 1: signos vitales frecuentes de adulto en lote (PA, FC, FR, T°, SpO₂, peso, talla) con **precarga automática de mediciones válidas registradas hoy** (ej. por asistente, etiquetadas con hora y sin duplicar), cálculo instantáneo informativo de **IMC adulto** (`tabular-nums`, sin diagnóstico automático), campos SOAP frecuentes con acceso 1-clic a Nivel 2 (ICE/SOCRATES/fuente/hora fin/campos personalizados) y el **Examen Físico de Adulto** por 8 sistemas con chips rápidos (`No examinado` por defecto, `Normal`, `Hallazgo`).

**Acceptance criteria:**
- [x] Al abrir consulta nueva de un paciente con vitales tomados hoy, los valores aparecen precargados con su hora (`Registrado hoy · HH:mm`) sin crear tomas duplicadas al guardar si no cambian; las nuevas mediciones encadenan `depends_on` al encuentro provisional offline.
- [x] El examen físico adulto inicia todos sus 8 sistemas en `No examinado` y oculta detalle en Nivel 2 salvo que tenga hallazgos o notas guardadas.
- [x] Ningún bloque de Pediatría ni Odontología se renderiza en el flujo de Medicina General.

**Verification:**
- [x] `tests/ui/general-consultation-part1.test.mjs` en `pnpm test:ui` (`271/271 pass`).
- [x] `pnpm build` en verde.

**Dependencies:** T04

**Files likely touched:**
- `src/features/clinical/GeneralConsultationVitalsBlock.tsx`
- `src/features/clinical/GeneralPhysicalExamBlock.tsx`
- `src/features/clinical/ClinicalConsultationWorkspace.tsx`
- `src/features/clinical/consultation-helpers.ts`
- `src/features/clinical/ConsultationSoapCard.tsx`
- `tests/ui/general-consultation-part1.test.mjs`

**Estimated scope:** M

---

## T06: Implementar bloques GP parte 2 — diagnósticos de consulta, emisión/impresión en línea de documentos y seguimiento 1-clic

**Status:** Done

**Description:** Montar dentro de `ClinicalConsultationWorkspace` los bloques de cierre de consulta: sección de **Diagnósticos de la consulta** (`encounter_diagnoses` con `<Icd10Picker>` y opción explícita de promover a lista longitudinal de `conditions`), panel inline (sin modales anidados) para preparar borradores y emitir/imprimir directamente `REC`, `ORD`, `REP` (con toggle opcional de incluir diagnóstico en PDF), `CST` y `REF` ligados a la atención, y botón de 1 clic para agendar cita de seguimiento.

**Acceptance criteria:**
- [x] El médico puede añadir diagnósticos (CIE-10 o texto libre, principal/secundario), promover a `conditions` enlazando `conditionId` y emitir/imprimir `REC`/`ORD`/`REP`/`CST`/`REF` desde la misma consulta sin modales anidados (`ClinicalGeneralDocumentEditorModal.tsx` y `ClinicalDocumentsSection.tsx` también soportan crear/editar/filtrar `REP`/`CST`/`REF` desde la pestaña Documentos).
- [x] En `REP` (reposo), `includeDiagnosis` inicia explícitamente en `false`. `REP`/`CST`/`REF` quedan excluidos del Patient Hub (`canShareDocumentInHub = false`).
- [x] Todo se guarda offline en SQLite/`sync_outbox` si no hay red (conservando borradores listos para emitir al reconectar).

**Verification:**
- [x] `tests/ui/general-consultation-part2.test.mjs` en `pnpm test:ui` (`271/271 pass`).
- [x] `pnpm build` en verde.

**Dependencies:** T05

**Files likely touched:**
- `src/features/clinical/EncounterDiagnosesBlock.tsx`
- `src/features/clinical/ConsultationDocumentsPanel.tsx`
- `src/features/clinical/ClinicalConsultationWorkspace.tsx`
- `src/features/clinical/ClinicalDocumentsSection.tsx`
- `tests/ui/general-consultation-part2.test.mjs`

**Estimated scope:** M

---

## T07: Actualizar cabecera (edad GP), `ClinicalOverviewPanel` (tendencias GP) y `ClinicalHistoryPrintModal`/`Sheet`

**Status:** Done

**Description:** Mostrar la edad limpia del paciente adulto en el subtítulo de `ClinicalRecordHeader.tsx` cuando está en modo Medicina General; enriquecer `ClinicalOverviewPanel.tsx` exclusivamente para Medicina General con tarjetas limpias de tendencia local-first (PA, Peso/IMC y últimos resultados diagnósticos) manteniendo acceso directo a *"Nueva consulta"*; y actualizar `ClinicalHistoryPrintModal.tsx` y `ClinicalHistorySheet.tsx` para imprimir códigos CIE-10, `encounter_diagnoses`, `general_physical_exams` y credenciales `CD-O02`.

**Acceptance criteria:**
- [x] En Medicina General, `ClinicalRecordHeader.tsx` muestra la edad y sexo del paciente sin badges pediátricos.
- [x] `ClinicalOverviewPanel.tsx` presenta CTA *"Nueva consulta"* y tendencias local-first de PA (últimas 5), Peso/IMC (últimos 5) y últimos 3 informes diagnósticos en modo GP sin tarjetas pediátricas ni dentales.
- [x] La impresión de Historia Clínica (`ClinicalHistorySheet.tsx`) incluye CIE-10, `encounter_diagnoses` (filtrado por `filterPrintableEncounterDiagnoses` para LOPNNA), `general_physical_exams` y credenciales `CD-O02`.

**Verification:**
- [x] `tests/ui/general-medicine-e2e.test.mjs` en `pnpm test:ui` (`271/271 pass`).
- [x] `pnpm build` en verde.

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

**Status:** Done

**Description:** Añadir el bloque de *"Perfil profesional y credenciales (`CD-O02`)"* en `AccountSettingsPage.tsx` conectado a `update_professional_profile` (`publicName`, `licenseMpps`, `medicalBoardNumber`, `specialtyTitle`, `professionalSubtitle`), y actualizar `ClinicalTemplateSettingsPage.tsx` y `ClinicalRecordPage.tsx` para unificar el query param `?section=` → `?seccion=` (aceptando ambos parámetros como fallback seguro en `ClinicalTemplateSettingsPage.tsx`; `ClinicalSpecialtySection.tsx` y `ClinicalPediatricSection.tsx` ya usaban `?seccion=`) y habilitar el ámbito `"general"` presentado al usuario como **"Campos personalizados"**.

**Acceptance criteria:**
- [x] El propietario puede editar y guardar sus credenciales `CD-O02` desde `AccountSettingsPage.tsx` con aviso de cambios sin guardar (`useBlocker`) y toast *"Cambios guardados"*.
- [x] `ClinicalTemplateSettingsPage.tsx` permite crear y gestionar campos personalizados para `"general"` (predeterminado en modo GP), y preserva `&seccion=` con fallback `?section=`.
- [x] En la ficha clínica de Medicina General los campos personalizados conviven en Nivel 2 sin romper registros previos de Pediatría u Odontología.

**Verification:**
- [x] `tests/ui/settings-general-medicine.test.mjs` en `pnpm test:ui` (`271/271 pass`).
- [x] `pnpm build` en verde.

**Dependencies:** T07

**Files likely touched:**
- `src/features/settings/AccountSettingsPage.tsx`
- `src/features/settings/ClinicalTemplateSettingsPage.tsx`
- `src/features/clinical/ClinicalSpecialtySection.tsx`
- `src/features/clinical/ClinicalPediatricSection.tsx`
- `src/features/clinical/specialty-helpers.ts`
- `src/features/clinical/ClinicalRecordPage.tsx`
- `tests/ui/settings-general-medicine.test.mjs`

**Estimated scope:** S

---

## T09: Añadir pruebas UI/design-system de Ola 1 y ejecutar validación manual *"Prueba de una tarde"*

**Status:** Done *(automatización, compuerta y revisión independiente completas; pendiente checklist manual del usuario en `C01`)*

**Description:** Completar cobertura de `pnpm test:ui` (reglas `DESIGN.md`, `DESIGN-RULES.md`, Phosphor icons, `tabular-nums`, cero hex fuera de `tokens.css`, cero leaks clínicos en `PatientsPage.tsx`), ejecutar compuerta completa de Ola 1 (`pnpm build`, `pnpm test:ui`, `cargo test --workspace --locked`) y dejar lista la checklist para el recorrido manual *"Prueba de una tarde"* en `C01`.

**Acceptance criteria:**
- [x] `pnpm build` (exit 0), `pnpm test:ui` (`271/271 pass`) y `cargo test --workspace --locked` (`nightingale_lib`: `630 passed; 0 failed; 9 ignored`, `core_persistence`: `5 passed; 0 failed`, doc-test: `1 passed; 0 failed`) en verde sin regresiones ni warnings nuevos tras la remediación raíz de las rondas 1 y 2 de auditoría.
- [x] Flujo automatizado *"Prueba de una tarde"* y regresiones de auditoría cubiertos en `tests/ui/general-medicine-e2e.test.mjs`, `clinical-consultation-workspace.test.mjs`, `general-consultation-part1.test.mjs`, `general-consultation-part2.test.mjs`, `icd10-picker.test.mjs`, `settings-general-medicine.test.mjs`, `audit-fixes.test.mjs` y `src-tauri/src/tests/components/clinical_records/general_medicine_tests.rs` + `icd10.rs`.
- [x] Revisión profunda de diff y remediación completa (Ronda 1 + Ronda 2: `C1`–`C3`, `A1`–`A10`, `M1`–`M14`, `L1`–`L13` + fix de puntuación en `icd10.rs`): `0` violaciones `DESIGN-RULES`, todos los `.tsx` clínicos `< 1000` líneas (`ClinicalConsultationWorkspace.tsx`: 977), `PatientsPage.tsx` sin imports/comandos clínicos, `git -c core.whitespace=cr-at-eol diff --check` limpio en `0` (EOL exacto de `HEAD` preservado por archivo: `i/crlf` como `w/crlf`, `i/lf` como `w/lf`, nuevos archivos en LF; `icd10_dataset.json` marcado `text eol=lf` en `.gitattributes`; 8 archivos contractuales intactos) y `../nightingale-api` limpio (`git status --short` vacío).

**Verification:**
- [x] `pnpm test:ui` (`271/271 pass`, 0 failed)
- [x] `pnpm build` (`tsc && vite build`, exit 0)
- [x] `cargo test --workspace --locked` con BuildTools MSVC (`nightingale_lib`: `630 passed; 0 failed; 9 ignored`; `core_persistence`: `5 passed; 0 failed`; doc-test: `1 passed; 0 failed`)
- [x] `git -c core.whitespace=cr-at-eol diff --check` (exit 0, sin salida)
- [x] `git -C ../nightingale-api status --short` (vacío)
- [x] Manual check en `C01`: ejecutar checklist *"Prueba de una tarde"* y aprobar checkpoint.

---

## C01: Checkpoint Fin Ola 1 Desktop
- [x] `pnpm build`, `pnpm test:ui` (`274/274`) y `cargo test --workspace --locked` (`630 passed; 0 failed; 9 ignored` + `5` + `1`) pasan en verde tras remediación (Rondas 1 y 2) y pulido UX/UI post-`C01`
- [x] *"Prueba de una tarde"* validada sin *screen-hopping* ni *alert fatigue*
- [x] Revisión del usuario completada (aprobado el `2026-12-29`)

### Pulido UX/UI post-`C01` verificado (2026-12-29, veredicto `PASS`)
- Opción explícita **Medicina General (consulta base)** en `AccountSettingsPage.tsx`.
- **Modal Wizard** de 4 pasos (`ClinicalGeneralConsultationModal.tsx` + `useGeneralConsultation.ts`) para nueva/editar consulta GP, conservando la ruta dedicada `ClinicalConsultationWorkspace.tsx`.
- Compuerta perinatal `D31` en `ClinicalProfileSection.tsx` y fallback de edad `effectiveBirthDate` en cabecera, `ClinicalOverviewPanel.tsx` y `ClinicalProfileSection.tsx`.
- Rediseño de **Atenciones**, **Notas** e **Historial clínico** (`history-timeline-helpers.ts`, `ClinicalHistoryPanel.tsx`, `ClinicalVisitsSection.tsx`, `EncounterClinicalDetails.tsx`).
- Baseline verificado: `pnpm build` (exit `0`), `pnpm test:ui` (`274/274` pass, todos los `.tsx` clínicos `< 1000` líneas), `cargo test --workspace --locked` (`630 passed` + `5` + `1`), `git -c core.whitespace=cr-at-eol diff --check` limpio.

### Evidencia de remediación post-auditoría — Ronda 2 (2026-12-28)
- **Rust / SQL / Contratos (`C1`, `A1`–`A3`, `A10`, `M1`–`M2`, `L1`–`L4` + `icd10.rs`):**
  - `C1`: agregados `CheckedIn`, `ConsultationStarted`, `CheckedOut` en `AppointmentHistoryResponseAction` (`remote_models.rs`), `action_str` (`appointments/adapters/projector.rs`), `HistoryAction` (`appointments/domain.rs`, preservando LF) y `CHECK (action IN (...))` reconstruido en `appointment_history_view` (`0038_general_medicine_core.sql`) con índice recreado.
  - `A1`–`A2`: `update_encounter` bloquea `closed` con `ENCOUNTER_CLOSED`; `invalidate_encounter` en `closed` exige `require_owner_role()` + `correctionReason` no vacío; `ensure_encounter_not_closed` permite invalidar diagnósticos/exámenes de encuentros `entered-in-error` y bloquea `valid && closed`.
  - `A3`: allowlist explícita (`Prescription | DiagnosticOrder`) en `clinical_documents/application/artifacts_grants.rs`, bloqueando `REP`/`CST`/`REF` y demás documentos fuera de Hub.
  - `A10`: `validate_linked_encounter` (`pub(crate)`) lee el encuentro una vez y valida `patient_id` → `record_status` → confidencialidad sin afectar Pediatría; `validate_linked_open_encounter` añade compuerta `INVALID_STATE_TRANSITION`/`ENCOUNTER_CLOSED` para altas de diagnósticos/examen adulto.
  - `M1`–`M2`: `normalize_icd10_patch` rechaza `icd10Display: null` con `icd10Code` activo y preserva display personalizado al no cambiar código; `trim` previo a `state == draft(&current)` en diagnósticos y examen adulto (`NoChanges` real en whitespace-only).
  - `L1`–`L4` + `icd10.rs`: `WHERE excluded.version >= professional_view.version` en `services/adapters/projector.rs`; `encounter_diagnosis` fechado con `occurred_at` del encuentro en `clinical_history()`; error `DUPLICATE_ENCOUNTER_EXAM`; `search_icd10` rechaza consultas sin caracteres alfanuméricos (`"."`, `"..."`, `"-"`) y filtra tokens sin alfanuméricos (`"I10 ."` → `I10`).
  - Pruebas Rust nuevas: `general_medicine_appointment_history_arrival_actions_and_projector`, `general_medicine_encounter_locks_invalidation_parity_and_peds_regression`, `general_medicine_hub_grants_icd10_trim_and_projectors` y aserciones de puntuación en `icd10.rs`.
- **Frontend / CSS / Print / Hygiene (`C2`–`C3`, `A4`–`A9`, `M3`–`M14`, `L5`–`L13`):**
  - `C2`–`C3`: `provisionalEncounterOpId` siempre toma `activeEncounterRowRef.current?.provisional?.operationId ?? null` incluso en encuentros aceptados con ediciones pendientes; `promotedEncounterIdRef` + `bypassBlockerOnceRef` evitan desmontar/resetear la vista al promover URL y protegen `docsDirty`.
  - `A4`–`A7`: comparación numérica (`sameNumeric`) en `changedVitalsToRecord`, recarga de vitales/encuentro ante guardado parcial; `Icd10Picker` distingue Enter con lista abierta/cerrada y no abre al enfocar con código seleccionado (`M9`); `ClinicalConsultationWorkspace` carga plantillas `"general"` retiradas/D31 en modo solo lectura (`ConsultationSoapCard` ya no oculta si `!gpMode`) e impide vaciar registros guardados; `EncounterDiagnosesBlock` añade `busyRef`, recarga ante condición creada antes de error y validaciones explícitas.
  - `A8`–`A9`, `M10`–`M14`: `@media (max-width: 900px)` movido debajo de reglas base en `clinical-core.css`; `44px` en targets táctiles móviles; `scroll-margin-block-start` móvil; `.consultation-workspace__anchors`/`.consultation-footer-bar` ocultos en `@media print` (`print.css`) y `line-height: 1.67` en `.history-print-credentials`; `icd10_dataset.json text eol=lf` en `.gitattributes` y restauración CRLF en los 23 archivos `i/crlf` + `appointments/domain.rs` vuelto a LF; `GeneralPhysicalExamBlock` plegable (auto-expandido con hallazgos) y movimiento de foco seguro (`L9`); `dx.icd10Code` con `.tabular` en `ClinicalHistorySheet.tsx`; `parseStrictCivilDate` en `computeInclusiveRestDays`.
  - `M3`–`M8`, `L5`–`L13`: reset síncrono en `EncounterClinicalDetails`; mejoras de `ConsultationDocumentsPanel` (`COPY_FOR_TYPE`, selector de identificador si `identifiers.length > 1`, `inlineDirty` transversal a las 5 pestañas, reset en cancelar/guardar, `{ ok, message }`, `maxLength` en `REC` y `ORD`); `isAdultPatientOn` + `formatGeneralPatientAge` compartidos en cabecera/overview/workspace (sin talla infantil en IMC); `encounterLinkedMeas` ordenado descendente por `measuredAt` con hora local `formatTimeHhMm` y `dateLabel` en fechas pasadas; `readOnly` en plantillas `"general"` resuelto contra `latestTplById` (cubre plantillas retiradas en v2); `handleFollowUp(days | null)` con `URLSearchParams`; `occurredAtTouched` + validación `endedIso < occurredIso` + `selectableAppointments`; `clinicalLockStatus` solo en `EncounterState` y acciones ocultas en `ClinicalVisitsSection`; `profDirty` trimmed y `NO_CHANGES` informativo en `AccountSettingsPage`; `defaultSpecialty` ampliado en `ClinicalTemplateSettingsPage`; `Object.prototype.hasOwnProperty.call` en `parseInitialCreateDocumentType`; `ProfessionalDraft` con campos `CD-O02`; `appointmentId` preservado en `ClinicalGeneralDocumentEditorModal`; limpieza `aria-live` y `scroll-margin-block-start` móvil (`L12`); nota histórica aclarada en `docs/README.md`.
  - *(Nota de entorno Windows: en este equipo MSVC está en `C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat`, equivalente al path `Community` documentado en `AGENTS.md`.)*

### Evidencia de remediación post-auditoría — Ronda 1 (2026-12-28)
- **Rust / SQL / Contratos (`C6`, `C7`, `A1`–`A5`, `M1`–`M5`, `L13`–`L15`):**
  - LOPNNA/Auth/Purge: validaciones owner-only en `encounter_diagnosis_view`, `list_encounter_diagnoses`, `add/update/invalidate_encounter_diagnosis`; `'encounter_diagnosis'` añadido a `purge_confirmed_clinical_local`; validación de `patientId` en `clinical_get_encounter_diagnosis`/`clinical_get_general_physical_exam`; compuerta `AccessStatus::Active` + (`Conditions: Read || Encounters: Read`) en `clinical_search_icd10_codes`.
  - CIE-10 offline: normalización de diacríticos, índice compacto `by_code_compact` (`"J029"` → `"J02.9"`) en `lookup_icd10_code`, validación canónica y backfill en `create_condition`/`update_condition`/`add_encounter_diagnosis`/`update_encounter_diagnosis`, rechazo de `icd10Display` sin `icd10Code` y limpieza acoplada al enviar `icd10Code: null`.
  - Integridad clínica y causalidad: `clinical_lock_status`/`closed_at`/`closed_by_user_id` solo en `Encounter`; `ensure_encounter_open_and_valid` (`ENCOUNTER_CLOSED`/`INVALID_STATE_TRANSITION`); `validate_linked_condition` + `depends_on` provisional en `update_encounter_diagnosis`; rechazo de `examinedAt` futuro; `encounter_diagnosis` y `general_physical_exam` en `clinical_history()`; `#[serde(default = "default_version")]` en `ClinicalEncounterAddendumResponse.version`.
  - `MedicalLeave` (`REP`): fecha ISO estricta `YYYY-MM-DD`, invariante `includeDiagnosis`/`diagnosisText` en creación y actualización (limpiando `diagnosisText = null` tanto en estado como en payload de `sync_outbox` al desactivar `includeDiagnosis`), y helper `new_empty_document_state`.
  - Propiedad `account` → `services` (`CONTRIBUTING.md:21`): `account/adapters/outbound.rs` delega completamente en `services::adapters::outbound::read_own_professional_profile`; `apply_pending_professional_overlay` compartido entre lectura y `prepare()`; credenciales `Option<Option<String>>` con `double_option`, validación de longitud y `NO_CHANGES`, y reconciliación de overlay al aceptar/proyectar en el servidor.
- **Frontend / UX / Print / Settings (`C1`–`C5`, `A6`–`A12`, `M15`, `M17`, `M22`, `M23`, `L24`):**
  - UCUM canónico en `changedVitalsToRecord` (`mm[Hg]`, `/min`, `Cel`, `%`, `kg`, `cm`) + `validateConsultationVitals`; `ClinicalConsultationWorkspace` sin `appointmentId` en `updateEncounter`, mutex `savingRef`/`inFlightSaveRef`, `loadGenRef`, preservación de `indications` estructuradas, `D31` read-only en examen histórico, `handleFollowUp` respetando `useBlocker`, plantillas `"general"` aceptadas únicamente.
  - `ConsultationDocumentsPanel`: compuertas `canRead`/`canDraft`/`isOwner`, validación previa a `onEnsureEncounterSaved`, `syncNow()` antes de `emitClinicalDocument`, cero jerga de sync, botones inline de emisión y PDF farmacia/paciente separados.
  - `Icd10Picker`, `ClinicalGeneralDocumentEditorModal`, `ClinicalDocumentsSection`, `ClinicalDocumentPreview`: cancelación de búsquedas obsoletas, `onBlur`, `scrollIntoView`, `maxLength={300}`, `busyRef`, `.consultation-fieldset`, fechas con `formatClinicalKnownDate`, `diagnosisText` requerido si `includeDiagnosis`, iconos Phosphor en `Reposo`/`Constancia`/`Referencia`, y `professionalSubtitle`.
  - Condiciones/Atenciones/Cabecera/Overview/Impresión/Configuración: `Icd10Picker` y badge CIE-10 en `ClinicalRiskModals`/`ClinicalRiskSection`; `<EncounterClinicalDetails>` en `ClinicalVisitsSection`; CTA `"Nueva consulta"` y edad exacta `< 2` años en `ClinicalRecordHeader`; reenvío de `?cita=` en `ClinicalRecordPage`; `"Tendencias recientes"`, `REPORT_KIND_LABELS` y clases `.gp-*` en `ClinicalOverviewPanel`; `countConfidentialRecords` incluyendo `encounterDiagnoses` confidenciales sin doble conteo, `CD-O02` en cabecera de `ClinicalHistorySheet`, `D31` sin filtro `mode === "general"` y separador limpio en resumen de examen; `accountDirty`/`profDirty` separados con `preserveAccountForm`/`preserveProfForm`, sin badge `"Pendiente de sincronizar"`, y `professionalErrorMessage` en `AccountSettingsPage`; `defaultSpecialty` corregido en `ClinicalTemplateSettingsPage`; ajustes CSS en `clinical-core.css` (`aria-checked="true"`, anclas móviles, `scroll-margin-block-start: 160px`, `inline-flex` en título/sello, `.icd10-picker__clear` 36×36 px).
- **Documentación y formato:** `docs/contracts/README.md` (`60 proyecciones`), `docs/README.md` (orden cronológico `2026-12-28`), y normalización inicial CRLF→LF de 26 archivos *(superada en Ronda 2 al restaurar el EOL exacto de `HEAD` en los 23 archivos `i/crlf` y mantener `appointments/domain.rs` en LF)*.

---

## T10: Crear migración SQLite `0039_waiting_room_handoff.sql` + comandos Rust IPC/sync y actualización SSE de `arrival_status`

**Status:** Done

**Description:** Copiar contratos de `API C02` a `docs/contracts/api-v1/`, crear `src-tauri/migrations/0039_waiting_room_handoff.sql` para `arrival_status` y timestamps operativos en `appointments`, e implementar los comandos Rust IPC (`check_in_appointment`, `start_appointment_consultation`, `check_out_appointment`) con persistencia offline en `sync_outbox` y actualización en vivo mediante SSE.

**Acceptance criteria:**
- [x] `docs/contracts/api-v1/manifest.json` verificado (5 hashes SHA-256 intactos, `CheckInAppointment`/`StartAppointmentConsultation`/`CheckOutAppointment` offline-capable con `EmptyAppointmentPayload`, sin mutar `../nightingale-api`).
- [x] La migración `0039_waiting_room_handoff.sql` aplica limpiamente sobre `0038_general_medicine_core.sql` con `not_arrived` por defecto en citas previas, índice `appointment_arrival_window`, `CHECK` ampliado en `appointment_local` y preservación de datos previos.
- [x] Las acciones de sala de espera funcionan offline en `sync_outbox` (`payload: {}`), sobreviven reapertura, reflejan cambios remotos en vivo vía SSE (`nightingale:sync-updated` emitido tras `CycleOutcome::Complete`) y validan la matriz cruzada `(status, arrival_status)` en paridad 1:1 con API.

**Verification:**
- [x] `src-tauri/src/tests/components/appointments/arrival_tests.rs` (migración `0039`, cadena recepción→médico→complete→checkout, flujo médico solo, matriz de rechazos, permisos `PERMISSION_DENIED`, proyección remota + rechazo de `arrivalStatus: null` explícito + timestamps en misma versión, filtro `arrivalStatus`, stream SSE real con callback `on_changes`).
- [x] `nightingale_lib`: `635 passed; 0 failed; 9 ignored`; `core_persistence`: `5 passed; 0 failed`; doc-test: `1 passed; 0 failed`.
- [x] `build.rs`, `src-tauri/src/lib.rs`, `capabilities/default.json` e `ipc_registration_tests.rs` registrados para los 3 nuevos comandos IPC (15 total).

**Dependencies:** API C02, C01

**Files likely touched:**
- `docs/contracts/api-v1/manifest.json`
- `src-tauri/migrations/0039_waiting_room_handoff.sql`
- `src-tauri/src/components/appointments/`
- `src-tauri/src/components/sync/`
- `src-tauri/src/components/identity/desktop.rs`
- `src/shared/api/appointments.ts`
- `src/shared/api/sync-events.ts`

**Estimated scope:** M

---

## T11: Construir vista **Cola del día / Sala de espera** en `AgendaPage.tsx` con relevo local-first a cobro (`billing_read`) y gancho pasivo `D46`

**Status:** Done *(aprobado en `C02` el `2026-12-29`)*

**Description:** Añadir la banda/vista compacta **Cola del día** en `AgendaPage.tsx` para el flujo Recepción ↔ Médico: 1 clic *"Registrar llegada"* (asistente/recepción) con contador de minutos en espera en `tabular-nums`; 1 clic *"Atender"* (médico) que marca *En consulta* y abre `ClinicalConsultationWorkspace` con la cita vinculada; botón *"Finalizar y avisar a recepción"* al cerrar atención; badge local-first *"Listo para cobro / Facturado"* calculado en UI **exclusivamente si el actor posee `billing_read = granted`** (`D25`); y columna/chip pasivo preparado para reflejar confirmaciones futuras de `P-20261218-02` (`D46`).

**Acceptance criteria:**
- [x] Recepción y médico operan el ciclo completo llegada → atención → salida en 1 clic por paso (y *"Finalizar y avisar a recepción"* también desde `ClinicalConsultationWorkspace.tsx` y `ClinicalGeneralConsultationModal.tsx` usando `getAppointment(appointmentId)` directo).
- [x] Un usuario sin `billing_read` no ve badges ni enlaces financieros ni dispara consultas a IPCs de `billing`; un médico solo puede atender y completar sin pasar por recepción.
- [x] Ningún dato clínico aparece en `DailyQueuePanel.tsx`, `daily-queue-helpers.ts` ni en la Cola del Día de `AgendaPage.tsx`; chip pasivo `D46` (`data-d46-confirmation`, `data-d46-channel`) sin bloqueos ni dependencias circulares.
- [x] Estilos en `src/styles/agenda.css` (solo tokens de `tokens.css`, `tabular-nums`, targets táctiles `44px` en móvil/coarse incluidos `.daily-queue__patient-btn`).

**Verification:**
- [x] `tests/ui/daily-queue.test.mjs` (`5/5 pass`) dentro de `pnpm test:ui` (`279/279 pass`, 0 failed).
- [x] `pnpm build` (`tsc && vite build`, exit `0`).
- [x] Auditoría independiente de solo lectura (`Wave 2 Independent Auditor`): veredicto **`PASS`** tras remediar 1 CRÍTICO, 2 ALTOS, 2 MEDIOS y 2 BAJOS (ver evidencia abajo).
- [x] Manual check en `C02`: simular flujo completo con sesión de asistente (sin acceso clínico) y sesión de médico (aprobado el `2026-12-29`).

**Dependencies:** T10

**Files likely touched:**
- `src/features/appointments/AgendaPage.tsx`
- `src/features/appointments/DailyQueuePanel.tsx`
- `src/features/appointments/daily-queue-helpers.ts`
- `src/features/appointments/AppointmentDetail.tsx`
- `src/features/appointments/LifecycleActions.tsx`
- `src/features/appointments/appointment-helpers.ts`
- `src/features/appointments/presentation.ts`
- `src/features/clinical/useGeneralConsultation.ts`
- `src/features/clinical/ClinicalConsultationWorkspace.tsx`
- `src/features/clinical/ClinicalGeneralConsultationModal.tsx`
- `src/styles/agenda.css`
- `tests/ui/daily-queue.test.mjs`

**Estimated scope:** M

---

## C02: Checkpoint Fin Ola 2 Desktop
- [x] `pnpm build` (exit `0`), `pnpm test:ui` (`279/279`), `cargo test --workspace --locked` (`638 passed; 0 failed; 9 ignored` + `5` `core_persistence` + `1` doc-test) y `cargo clippy --workspace --all-targets --locked` (0 warnings en archivos de Ola 2) pasan en verde tras remediación de Ronda 1 y Ronda 2
- [x] Revisión línea por línea + doble eje (Standards y Spec, Ronda 2): todos los hallazgos corregidos y verificados (sin fugas clínicas, compuerta `billing_read` estricta, validación cruzada `patientId` en citas vinculadas, EOL `HEAD` preservado, cero dependencias circulares)
- [x] Relevo Recepción ↔ Consultorio ↔ Cobro validado manualmente y aprobado por el usuario (aprobado el `2026-12-29`)

### Evidencia de implementación y remediación Ola 2 (2026-12-29)
- **T10 (SQLite + Rust + SSE):** `0039_waiting_room_handoff.sql` (`arrival_status` default `'not_arrived'`, timestamps operativos, índice `appointment_arrival_window`, `CHECK` ampliado en `appointment_local`), `ArrivalStatus` + `validate_arrival_invariants` + `validate_arrival_transition` + `format_utc_z` compartido en `appointments/domain.rs`, `AppointmentState::reset_arrival()` en `application.rs`, enum tipado `AppointmentArrivalStatus` en `remote_models.rs` (rechaza `null` y cadenas desconocidas), acciones `CheckInAppointment`/`StartAppointmentConsultation`/`CheckOutAppointment` (`payload: {}`) con clamping monotónico y helper `persist_arrival_action`, alias `ArrivalAppointmentRequest = ConfirmAppointmentRequest`, filtro `arrivalStatus` en `list_appointments`, `SYNC_UPDATED_EVENT` en `identity/desktop.rs` emitido tras `CycleOutcome::Complete`, y `subscribeSyncUpdates` seguro fuera de Tauri.
- **T11 (Cola del día + relevo cobro + D46):** `daily-queue-helpers.ts` puro sin imports clínicos (clasificación `isSoloCompleted`/`queueBucket` para médico solo, `chargeId` sin uso eliminado, `D46` con `status` explícito opcional), `DailyQueuePanel.tsx` aislado (concurrencia por fila `busyIdsRef`, guarda `reviewRequired` con badge `"Cambio pendiente"`, timer neutro `.daily-queue__elapsed` en consulta, botones `btn` sin `btn--primary` por fila, copy local-first honesto `"Salida registrada para ..."`, enlaces `"Ir a cobro"`/`"Ver cobro"` sin `ChargeFormModal` inline), `DailyTimeline.tsx` con badge `arrivalStatus` vía `arrivalBadgeTone` compartido, `AppointmentDetail.tsx` con `loadGenRef` y `resolveAttendRoute`, estilos planos con divisores en `src/styles/agenda.css` (solo tokens, cero hex, `44px` móvil/coarse), y hook compartido `useLinkedAppointmentCheckout.ts` (SSE en vivo, validación cruzada `patientId`, copy honesto `"Salida registrada en este equipo."`, desacoplado de `isEncounterClosed`).
- **Remediación Ronda 1 (`CHANGES_REQUIRED` → resuelto):**
  - `useGeneralConsultation.ts` reemplazó rango `2000–2100` (`MAX_LIST_RANGE_DAYS = 366`) por `appointmentListWindow()` (`±180d`) y consulta directa `getAppointment(appointmentId)`.
  - `finishAndNotifyReception()` re-adquiere `savingRef`/`setSaving` en `try/finally`, relee `getAppointment` fresco (idempotente si `checked_out`), y `ClinicalGeneralConsultationModal.tsx` centraliza validación en `validateBeforeFinish()`.
  - Restaurado LF en los 7 archivos con regresión `LF → CRLF`.
  - Aserciones de versión de esquema actualizadas `38` → `39` en `sqlite/mod.rs`, `appointments/repository_tests.rs`, `billing.rs`, `native_login_tests.rs`, `scheduling/repository_tests.rs` y `tests/core_persistence.rs`.
- **Remediación Ronda 2 (revisión línea por línea + Standards + Spec + Clippy):**
  - **Alto — `projector.rs`:** `project_history()` ahora compara `appointment_view` solo cuando `cur.version == v.version` (evita abortar sync ante historiales atrasados), se añadió verificación simétrica en `RemoteState::Appointment` contra `appointment_history_view` (`version = v.version`), y se extrajeron `ProjectedArrival`, `CurrentAppointmentRow::from_row` y `check_arrival_consistency` (0 `clippy::type_complexity`).
  - **Alto — encuentro duplicado al reabrir cita `in_consultation`:** `useGeneralConsultation.ts` y `ClinicalEditorPage.tsx` buscan y reanudan un encuentro `valid` existente vinculado a `?cita=`.
  - **Alto — médico solo `(completed, not_arrived)`:** `daily-queue-helpers.ts` lo ubica en `checked_out` (`"Finalizadas"`) y `DailyQueuePanel.tsx` muestra `"Atendida"`.
  - **Alto — `ClinicalEditorPage.tsx` y `ClinicalRecordPage.tsx`:** reemplazadas ventanas `2000–2100` por `appointmentListWindow()`, añadido fallback `getAppointment(citaParam)` con `if (cancelled) return;` y checkout en `ClinicalEditorPage.tsx`.
  - **Medio — privacidad cruzada `patientId`:** `useLinkedAppointmentCheckout.ts`, `ClinicalEditorPage.tsx` y `useGeneralConsultation.ts` descartan cualquier cita cuyo `patientId` no coincida con el paciente abierto.
  - **Tests añadidos/actualizados:** `arrival_tests.rs` (`8/8 ok`: `ArrivalSeed`, `Reschedule` desde `waiting`, `resolve_conflict_reschedule` con guardas `in_consultation`/`checked_out`, retiro provisional exigiendo cita+historia en `v2`, historial atrasado + inconsistencia simétrica); `tests/ui/daily-queue.test.mjs` dentro de `pnpm test:ui` (`279/279 pass`, todos los `.tsx` clínicos `< 1000` líneas).
- **Limpieza Ronda 3 (`Spec: PASS`, `Standards` → remediado):** `rustfmt --edition 2024` aplicado a `intents.rs`, `projector.rs` y `arrival_tests.rs` (`canonical_interval` movido a cabecera); eliminados `refreshLinkedAppointment` y `linkedAppointmentRow` sin uso y limpiado estado previo al cambiar `appointmentId` en `useLinkedAppointmentCheckout.ts`; extraído `ClinicalEditorActions.tsx` restaurando formato multilínea original en `ClinicalEditorPage.tsx` (y guarda `?cita=` contra `loadedAppts`); extraído `startAndAttend` en `DailyQueuePanel.tsx`.
- **Verificación final:** `pnpm build` (exit `0`), `pnpm test:ui` (`279/279`), `cargo test --workspace --locked` (`638 passed; 0 failed; 9 ignored` + `5` `core_persistence` + `1` doc-test), `cargo clippy --workspace --all-targets --locked` (exit `0`, 0 warnings en archivos de Ola 2; 10 warnings preexistentes en archivos no tocados), `rustfmt --edition 2024 --check` limpio en todos los Rust de Ola 2, `git -c core.whitespace=cr-at-eol diff --check` limpio y `git diff --shortstat` idéntico a `--ignore-cr-at-eol` (sin deriva de EOL).
- **Nota de entorno (`../nightingale-api`):** no se editó ningún archivo desde esta ejecución (cambios externos preexistentes no revertidos).

---

## T12: Crear migración SQLite `0040_encounter_closure_addenda.sql` + UX de cierre con fricción segura y adendas

**Status:** Done *(aprobado en `C03` el `2026-12-29`)*

**Description:** Verificar integridad de contratos de `API C03` en `docs/contracts/api-v1/` (sin mutar `../nightingale-api`), crear `src-tauri/migrations/0040_encounter_closure_addenda.sql` (`PRAGMA user_version = 40`) e implementar comandos Rust IPC/sync para `ClosePatientEncounter` (`owner`-only + profesional activo vinculado) y `AddPatientEncounterAddendum` (`encounters: read_write` + herencia LOPNNA + `depends_on` offline). Añadir en `ClinicalConsultationWorkspace.tsx`, `ClinicalGeneralConsultationModal.tsx`, la ficha clínica (`ClinicalVisitsSection.tsx` / `EncounterClinicalDetails.tsx` / `ClinicalEditorPage.tsx` / `ClinicalVisitModals.tsx`) y `ClinicalHistorySheet.tsx` el flujo **"Cerrar consulta"** con *fricción segura* (`DESIGN-RULES.md` §6) y el panel **"Añadir adenda"**.

**Acceptance criteria:**
- [x] Una consulta `closed` bloquea edición del cuerpo original en UI (`ClinicalEditorPage`, `ClinicalVisitModals`, `ClinicalOverviewPanel`, `ClinicalMedicationsSection`) y en Rust (`ENCOUNTER_CLOSED`), exige `owner` + `correctionReason` al anular por error y muestra fecha/autor de cierre + lista cronológica de adendas.
- [x] La adenda se guarda offline en `sync_outbox` con `depends_on`, se ordena por instante RFC3339 real (`Date.parse` / `chrono`), aparece en la impresión de Historia Clínica (`ClinicalHistoryEncounterBlock.tsx`) y respeta confidencialidad LOPNNA.
- [x] `cargo test --workspace --locked` (`652 passed; 0 failed; 9 ignored` + `5` + `1`) y `pnpm test:ui` (`288/288 pass`) pasan en verde.

**Verification:**
- [x] `encounter_closure_addenda_migration_upgrades_from_39_and_rolls_back` (`sqlite/mod.rs`) y aserciones `user_version = 40` actualizadas en todos los tests Rust.
- [x] `encounter_closure_tests.rs` (incluye `close_encounter_denies_owner_without_active_linked_professional`), `ipc_tests.rs` (4 nuevos comandos registrados en `build.rs`/`lib.rs`/`capabilities/default.json`) y `tests/ui/encounter-closure-addenda.test.mjs` (`4/4 pass`).
- [x] `pnpm build` (exit `0`), `pnpm test:ui` (`288/288 pass`), `cargo test --workspace --locked` (`652 passed; 0 failed; 9 ignored` + `5` `core_persistence` + `1` doc-test).
- [x] Manual check en `C03`: cerrar una consulta, confirmar bloqueo de edición, añadir una adenda y verificarla en impresión.

**Dependencies:** API C03, C02

**Files likely touched:**
- `src-tauri/migrations/0040_encounter_closure_addenda.sql`
- `src-tauri/src/components/clinical_records/{encounter_addendum.rs,stage_two.rs,adapters/{inbound.rs,outbound.rs,projector.rs}}`
- `src-tauri/src/components/services/adapters/outbound.rs`
- `src/features/clinical/{EncounterClosureModal.tsx,EncounterAddendaPanel.tsx,EncounterInvalidateModal.tsx,ClinicalHistoryEncounterBlock.tsx,encounter-editor-diff.ts,ClinicalConsultationWorkspace.tsx,ClinicalGeneralConsultationModal.tsx,ClinicalVisitsSection.tsx,ClinicalRecordPage.tsx,ClinicalEditorPage.tsx,ClinicalVisitModals.tsx,ClinicalOverviewPanel.tsx,ClinicalMedicationsSection.tsx,ClinicalHistorySheet.tsx,ClinicalHistoryPrintModal.tsx,history-print-helpers.ts}`
- `tests/ui/encounter-closure-addenda.test.mjs`

**Estimated scope:** M

---

## T13: Construir Centro de Exportación Portable (`owner`-only, CSV y JSON por paciente online/offline)

**Status:** Done *(aprobado en `C03` el `2026-12-29`)*

**Description:** Añadir en Configuración (`/configuracion/exportacion`, solo visible para `owner`) la vista sobria **Respaldo y exportación** que permite descargar el directorio de pacientes en CSV (vía API o SQLite local offline con la misma sanitización anti-inyección de fórmulas `=`, `+`, `-`, `@`, `\t`, `\r`, `\n`) y exportar el expediente clínico estructurado de un paciente en JSON (42 claves `PatientClinicalExportResponse`, aviso explícito de que los archivos adjuntos binarios se respaldan aparte).

**Acceptance criteria:**
- [x] La vista es inaccesible para `assistant` en UI y Rust (`PERMISSION_DENIED`), funciona online y offline (fallback solo en `TemporaryFailure`/`ServiceUnavailable`), valida HTTP `200`, `Content-Type` y JSON objeto en respuestas remotas, pagina todos los pacientes (`shows: 500`) y muestra errores reales.
- [x] La exportación CSV local aplica los 13 encabezados exactos, `identifiers` en formato `type:country:number` (`"; "`), terminador `\r\n` y la misma neutralización de fórmulas que el servidor.
- [x] El JSON offline incluye las 42 claves del contrato OpenAPI, respeta `includeEnteredInError` en condiciones/alergias (vía `list_for_owner_export`), autoriza por `owner` activo y no mezcla cuentas.

**Verification:**
- [x] `exports_tests.rs` (`csv_sanitization_matches_api_formula_neutralization_and_quoting`, `local_exports_are_owner_only_account_scoped_and_match_openapi_schema`, `online_exports_use_contract_routes_and_only_fallback_on_network_errors`, `local_export_respects_include_entered_in_error_and_owner_without_section_perms`, `online_exports_reject_wrong_content_type_and_invalid_json`).
- [x] `tests/ui/export-settings.test.mjs` dentro de `pnpm test:ui` (`288/288 pass`).
- [x] `pnpm build` (exit `0`) y `cargo test --workspace --locked` (`652 passed; 0 failed; 9 ignored` + `5` + `1`).
- [x] Manual check en `C03`: exportar CSV de pacientes y JSON de un paciente con consultas y adendas en modo offline.

**Dependencies:** T12

**Files likely touched:**
- `src-tauri/src/components/exports/`
- `src-tauri/src/components/clinical_records/{export.rs,application.rs}`
- `src-tauri/src/components/patients/adapters/outbound.rs`
- `src-tauri/src/components/clinical_documents/repository.rs`
- `src-tauri/src/platform/http.rs`
- `src/shared/api/exports.ts`
- `src/features/settings/ExportSettingsPage.tsx`
- `src/features/settings/SettingsLayout.tsx`
- `src/App.tsx`
- `tests/ui/export-settings.test.mjs`

**Estimated scope:** S

---

## T14: Construir Visor de Auditoría para `owner` y ejecutar compuerta final de etapa

**Status:** Done *(aprobado en `C03` el `2026-12-29`)*

**Description:** Añadir en Configuración (`/configuracion/auditoria`, solo `owner`, conectado online-only a `GET /v1/accounts/{account_id}/audit-events`) el visor paginado y sobrio de eventos de auditoría (filtros `<DatePicker>` `Desde`/`Hasta` con rango semiabierto `[from, until)` y manejo DST de medianoche, `<Select>` `Acción`, estado offline calmado sin caché engañosa, guardas contra condiciones de carrera y tabla responsiva accesible `.table-scroll` + `data-table--cards`), y ejecutar la compuerta final completa de todo el repositorio Desktop.

**Acceptance criteria:**
- [x] El visor de auditoría muestra eventos paginados en `tabular-nums` para `owner`, limpia filas previas ante ausencia de red (`setPageData(null)`), muestra aviso calmado con `WifiSlash` y `Reintentar`, y usa `<nav>` para paginación.
- [x] `pnpm build` (exit `0`), `pnpm test:ui` (`288/288 pass`, 9 rutas de Configuración en `settings-preferences.test.mjs`, todos los `.tsx` clínicos `< 1000` líneas, `App.css` con 19 `@import`s) y `cargo test --workspace --locked` (`652 passed; 0 failed; 9 ignored` + `5` `core_persistence` + `1` doc-test) pasan sin regresiones.
- [x] `cargo clippy --workspace --all-targets --locked` (exit `0`, 0 warnings en archivos de Ola 3; 9 warnings preexistentes en líneas no tocadas), `rustfmt --edition 2024 --config skip_children=true --check` limpio en los 11 archivos Rust nuevos y en todos los hunks Rust modificados de Ola 3, `git -c core.whitespace=cr-at-eol diff --check` limpio (`0`), EOL `HEAD` exacto preservado (`git diff --shortstat` === `--ignore-cr-at-eol`), `../nightingale-api` y `docs/contracts/api-v1/` intactos.

**Verification:**
- [x] `list_audit_events_validates_filters_parses_mixed_object_keys_and_enforces_owner` (`account/online_tests.rs`) + `account_commands_have_specific_permissions_and_registration` (`account/adapters/inbound.rs`).
- [x] `tests/ui/audit-settings.test.mjs` (incluye DST `America/Havana` `2026-03-08` y `America/Santiago` `2026-09-06`) y `tests/ui/settings-preferences.test.mjs` (9 rutas).
- [x] `pnpm build` (exit `0`), `pnpm test:ui` (`288/288 pass`), `cargo test --workspace --locked` (`652 passed; 0 failed; 9 ignored` + `5` + `1`), `cargo clippy --workspace --all-targets --locked` (exit `0`).
- [x] Manual check en `C03`: revisar visor de auditoría con eventos de exportación y consultas emitidas.

**Dependencies:** T13

**Files likely touched:**
- `src-tauri/src/components/account/{application.rs,adapters/{online.rs,desktop.rs,inbound.rs}}`
- `src-tauri/src/tests/components/account/online_tests.rs`
- `src/features/settings/AuditLogSettingsPage.tsx`
- `src/features/settings/SettingsLayout.tsx`
- `src/App.tsx`
- `src/styles/settings.css`
- `src/shared/api/audit.ts`
- `tests/ui/audit-settings.test.mjs`
- `tests/ui/settings-preferences.test.mjs`

**Estimated scope:** S

---

## C03: Checkpoint Final de Etapa Desktop
- [x] `pnpm build` (exit `0`), `pnpm test:ui` (`288/288`), `cargo test --workspace --locked` (`652 passed; 0 failed; 9 ignored` + `5` `core_persistence` + `1` doc-test), `cargo clippy --workspace --all-targets --locked` (0 warnings en Ola 3) y `git -c core.whitespace=cr-at-eol diff --check` pasan en verde tras auditoría independiente de dos ejes (**Standards** y **Spec/Correctitud**) y remediación Rondas 2 y 3
- [x] Contratos `docs/contracts/api-v1/` intactos y `../nightingale-api` sin modificaciones
- [x] Verificación manual del flujo completo (cierre/adendas/impresión, exportación CSV/JSON offline, visor de auditoría `owner`) y aprobación final del usuario (aprobado el `2026-12-29`)

### Evidencia de revisión independiente de dos ejes y remediación Ola 3 (2026-12-29)
- **Standards (revisado por subagente read-only, remediado):** `.notice` con `<span>` único para prosa en línea en `ExportSettingsPage.tsx` y `ClinicalEditorPage.tsx`; `settings-inline-heading` en encabezados `<FileCsv>`/`<FileJs>` y avisos `<Lock>` (`svg { display: block }` de Tailwind v4 Preflight); restauración de LF en `ipc_tests.rs` (EOL exacto de `HEAD` en los 53 archivos modificados); eliminación de mención a sync en `EncounterClosureModal.tsx:51`; `<nav>` en `audit-pagination`; `line-height: 1.5` en `.encounter-closure-check` y `1.67` en `.audit-subcode`.
- **Spec & Correctitud (revisado por subagente read-only vs. `docs/contracts/api-v1/` y `../nightingale-api`, remediado):** `list_for_owner_export` / `read_for_owner_export` en `clinical_records/application.rs` y `export.rs` (incluye condiciones/alergias `entered-in-error` cuando `includeEnteredInError: true` y autoriza por `owner` activo sin depender de permisos por sección); `services::adapters::outbound::has_active_own_professional` en `close_encounter`; `parent_encounter_hidden_or_invalidated` fail-closed ante `Err`/`None`; ordenamiento RFC3339 real de adendas en Rust y TS (`EncounterAddendaPanel.tsx`, `history-print-helpers.ts`); `ClinicalRecordPage.tsx` fail-closed (`role = "assistant"`); bloqueo de edición de encuentros `closed` en `ClinicalOverviewPanel.tsx`, `ClinicalMedicationsSection.tsx`, `ClinicalVisitModals.tsx` y refresco al montar en `ClinicalEditorPage.tsx`; validación HTTP `200`, `Content-Type` y objeto JSON en `http.rs` y `exports/adapters/online.rs`; paginación completa de pacientes y error visible en `ExportSettingsPage.tsx`; `URL.revokeObjectURL` diferido (`60_000 ms`) en `src/shared/api/exports.ts`; guardas `accessGenRef`/`eventsGenRef`/`mountedRef` en `AuditLogSettingsPage.tsx`; resolución de saltos DST de medianoche (`America/Havana`, `America/Santiago`) en `src/shared/api/audit.ts`. *(Se conserva `skip_serializing_if = "Option::is_none"` en `EncounterAddendum.captured_at_local` para validar contra OpenAPI `ClinicalEncounterAddendumResponse`.)*
- **Verificación final Ronda 1:** `pnpm build` (exit `0`), `pnpm test:ui` (`288/288`), `cargo test --workspace --locked` (`648 passed; 0 failed; 9 ignored` + `5` `core_persistence` + `1` doc-test), `cargo clippy --workspace --all-targets --locked` (exit `0`, 0 warnings en archivos de Ola 3; 10 warnings preexistentes en archivos/líneas no tocados), `rustfmt --edition 2024 --config skip_children=true --check` exit `0` en los 11 `.rs` nuevos de Ola 3, `git -c core.whitespace=cr-at-eol diff --check` exit `0`, `git diff --shortstat` === `--ignore-cr-at-eol` (`53 files changed, 1859 insertions(+), 398 deletions(-)`).

### Evidencia de remediación exhaustiva post-revisión — Ronda 2 (2026-12-29)
- **Backend / Exportación / Sync (`13` hallazgos Spec + `9` Standards):**
  - `clinical_documents/repository.rs`: `export_patient_documents` ahora consulta `sync_outbox` vía `SqliteOperationStore::operation_result` e ignora borradores locales `rejected`/`conflict` o `accepted` obsoletos (`accepted_version >= confirmed_version`).
  - `platform/http.rs`: agregado `APICode::EncounterClosed` con test de ida y vuelta.
  - `clinical_records/{domain,pediatric_development,pediatric_physical_exam,pediatric_adolescent,immunization_rules}.rs`, `projector.rs`, `stage_one.rs`, `stage_two.rs`, `reports.rs`: campos `createdAt`/`updatedAt` añadidos a los 11 structs clínicos (después de chequeos `NoChanges` al editar/invalidar/cerrar), `date_precision = Some("instant")` en adendas y `uploadedAt`/`correctionReason`/`createdAt`/`updatedAt` en borradores locales de adjuntos.
  - `clinical_records/export.rs` + `exports/`: `cmp_rfc3339_then_id` compartido, `normalize_export_timestamps` + normalización de `encounterKind` (`"general"`), `clinicalLockStatus` (`"open"`) y `reasonSourceType` (`"unknown"`), limpieza de `reportId` huérfano cuando `!include_entered_in_error`, fallback de `specialtyTemplates` provisionales offline, preservación de `exportedAt` del servidor y fallback `has_local_only_provisional_patient` ante `APICode::NotFound`.
  - `clinical_records/adapters/{outbound,inbound}.rs`: añadida `clinical_encounter_addendum` a la compuerta D58 (`linked_non_confidential_child_types`), eliminado `clippy::let_and_return` en `purge_confirmed_clinical_local` y renombrado `EncounterDiagnosisListRequest` → `EncounterChildListRequest`; `account/application.rs`: limpiado `AuditEventsQuery`.
- **UI Clínica (`ClinicalNotesSection.tsx` extraído):** `ClinicalVisitsSection.tsx` modularizado (`~762` líneas; todos los `.tsx` clínicos `< 1000`, máx. `995`); `compareEncounterAddenda` y `resolveEncounterAuthorLabel` compartidos; `EncounterAddendaPanel.tsx` con reset por `encounterId`, `sectionId` opcional y `headingLevel`; `EncounterClosureModal.tsx` con etiqueta unificada `"Cerrar consulta"` y foco sin `preventScroll`; `canCloseEncounter` requiere `professional?.status === "active"`; `validateStepZero()` omitido en solo lectura; `ClinicalHistoryPanel.tsx` consulta `listEncounterAddenda(..., true)`; autor impreso en `ClinicalHistoryEncounterBlock.tsx`; `ClinicalEditorPage.tsx` con encabezados honestos de solo lectura y sin `isEncounterClosedOrInvalidated`; tokens y `max-inline-size: 65ch` en `clinical-core.css`.
- **Configuración, Auditoría y `SyncReview`:** `SyncReviewPage.tsx` / `sync/presentation.ts` con etiquetas españolas y mensajes explícitos (`ENCOUNTER_CLOSED`, `PERMISSION_DENIED`, `INVALID_STATE_TRANSITION`) + ruta de fallback clínica; `shared/api/audit.ts` con `readApiErrorParts`/`formatApiError` y stringificación segura; `ExportSettingsPage.tsx` y `AuditLogSettingsPage.tsx` con `accessError` + `"Reintentar"`, `mountedRef`/generaciones, `patientsTruncated`, `selectedIsVisible`, `<div className="field">` + `<label htmlFor>`, `hourCycle`, clamping de paginación, refresco de `memberNames` al reconectar, `.audit-cell-stack`, `className="page-heading"`, `role="status"` y `max-inline-size: 65ch`.
- **Pruebas y verificación final Ronda 2:** `exports_tests.rs` (validación raíz completa `PatientClinicalExportResponse` contra `openapi.json`, borradores `conflict`/`rejected` obsoletos, adjuntos huérfanos, plantillas provisionales y `exportedAt` del servidor; corregidos nombres de columna `sync_outbox` y `clinical_local` en los nuevos tests), `encounter_closure_tests.rs`, `platform/http.rs` y `tests/ui/{encounter-closure-addenda,export-settings,audit-settings,general-medicine-e2e}.test.mjs`. Verificado: `pnpm build` (exit `0`), `pnpm test:ui` (`288/288 pass`, `0` fail), `nightingale_lib` (`650/651` en corrida `--test-threads=4` + `icd10_search_matches_codes_and_spanish_terms_under_50ms` `ok` aislado en `0.41s` ⇒ `651/651 pass; 9 ignored`), `core_persistence` (`5/5 pass`), doc-test (`1/1 pass`), `cargo clippy --workspace --all-targets --locked` (exit `0`, `0` warnings en Ola 3; `9` warnings preexistentes en líneas no tocadas), `rustfmt --edition 2024 --config skip_children=true --check` limpio en los 11 `.rs` nuevos y todos los hunks Rust modificados de Ola 3 (`RUSTFMT_MODIFIED_HUNKS_CLEAN=1`), `git -c core.whitespace=cr-at-eol diff --check` exit `0`, `git diff --shortstat` === `--ignore-cr-at-eol`, `docs/contracts/api-v1/` intacto y `../nightingale-api` sin ediciones de esta sesión.

### Evidencia de auditoría independiente y remediación — Ronda 3 (2026-12-29)
- **Backend / Exportación / Sync (`7` hallazgos Spec + `Standards` Judgement #4, #5, #7):**
  - `clinical_records/export.rs`: helpers `strip_null_fields`, `fill_default_str_fields`, `fill_default_bool_fields`, `fill_default_array_fields`, `export_stage_three`, `export_section_values` (sin `clippy::too_many_arguments`) y `filter_by_parent_id`; normalización completa de campos opcionales no-anulables (`closedAt` en encuentros abiertos, `capturedAtLocal` en medicación/antecedentes/inmunizaciones/adendas, `sourceType` en informes, `fundingSource`/`recordKind`/`sourceType` en inmunizaciones, defaults de condiciones/alergias/exámenes/pediatría/odontología) y corrección de `recordedAt` → `sessionAt` en `dental_session_notes`.
  - `sync/adapters/outbound.rs` + `clinical_documents/repository.rs`: extraído `read_operation_result_row` y añadido `operation_result_any_epoch`; `export_patient_documents` ahora bloquea borradores `rejected`/`conflict` de épocas previas y borradores huérfanos sin fila en `sync_outbox` cuando existe documento aceptado.
  - `clinical_records/domain.rs`: extraído `now_rfc3339(clock)` compartido y reutilizado en `stage_one.rs`, `stage_two.rs`, `encounter_addendum.rs`, `reports.rs`, `pediatric_adolescent.rs`, `pediatric_development.rs` y `pediatric_physical_exam.rs`.
  - `clinical_records/adapters/outbound.rs`: `clinical_encounter_addendum_view` consulta ahora por columna indexada `encounter_id=?4` (en lugar de `json_extract`).
  - `account/adapters/inbound.rs`: `impl Default` válido en `AuditEventsRequest` (`page: 1`, `shows: 50`).
- **Frontend / UX / CSS (`4` Hard Standards + Spec #4–#7 + Judgement #1, #2, #3, #6, #7):**
  - Creado `src/shared/api/errors.ts` (`readApiErrorParts`, `formatApiError`) importado por `ExportSettingsPage.tsx` y reexportado desde `audit.ts`; movido `resolveEncounterAuthorLabel` a `history-print-helpers.ts`; añadido `clinicalRecordVersionStatusLabel` en `clinical/presentation.ts` y eliminada la rama/importación muerta `getRemoteNoteHistory` de `ClinicalVisitsSection.tsx`.
  - `ClinicalNotesSection.tsx`: `scrollIntoView` respeta `prefers-reduced-motion: reduce` y añade `.tabular` en números de versión.
  - `ClinicalConsultationWorkspace.tsx` y `ClinicalVisitsSection.tsx`: reset de modales de cierre/anulación al cambiar paciente/ruta/selección; copy condicional del pie de consulta según `c.canCloseEncounter`.
  - `ClinicalEditorPage.tsx`: prosa de aviso anulado envuelta en `<span>` para `65ch`.
  - `ExportSettingsPage.tsx`: guardas `csvBusyRef`/`jsonBusyRef` + `mountedRef`, aviso honesto de truncamiento (sin prometer búsqueda remota en filtro local), `role="alert"` movido al `<p>` interno.
  - `AuditLogSettingsPage.tsx`: clamping de paginación protegido con `if (clamped !== page)`, `role="alert"` movido al `<p>` interno y copy `"No se guarda copia local en este equipo."`.
  - `sync/presentation.ts` y `SyncReviewPage.tsx`: `isClinicalEntityType` ampliado a todas las entidades clínicas y variables locales para `reviewCodeMessage`/`isClinicalEntityType`.
  - CSS (`controls.css`, `settings.css`, `clinical-core.css`): `.sync-review-card > p { max-inline-size: 65ch; }` y `flex: none` en SVG de `.settings-inline-heading`, `.encounter-closure-inline__head` y `.encounter-addenda-panel__title`.
- **Pruebas y verificación final Ronda 3:** `exports_tests.rs` (nuevo test `local_export_normalizes_open_encounters_optional_non_nullables_and_session_at` con validación raíz OpenAPI + casos de época previa y borrador huérfano en `export_patient_documents_ignores_stale_rejected_and_accepted_local_drafts`) y aserciones UI actualizadas en `tests/ui/{encounter-closure-addenda,export-settings,audit-settings}.test.mjs`. Verificado: `pnpm build` (exit `0`), `pnpm test:ui` (`288/288 pass`, `0` fail), `cargo test --workspace --locked -- --test-threads=4` (**`652 passed; 0 failed; 9 ignored`** en `nightingale_lib`, **`5/5`** `core_persistence`, **`1/1`** `doc-test`), `exports_tests` (`8/8 pass` tras ajuste en `export.rs`), `cargo clippy --workspace --all-targets --locked` (exit `0`, **`0` warnings en Ola 3**; `9` warnings preexistentes en líneas no tocadas), `rustfmt --edition 2024 --config skip_children=true --check` limpio en los 11 `.rs` nuevos y todos los hunks Rust modificados de Ola 3 (`RUSTFMT_MODIFIED_HUNKS_CLEAN=1`), `git -c core.whitespace=cr-at-eol diff --check` exit `0`, `git diff --shortstat` === `--ignore-cr-at-eol`, `docs/contracts/api-v1/` intacto y `../nightingale-api` sin modificaciones.
