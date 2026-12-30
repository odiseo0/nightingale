# Task List: P-20261230-01-clinical-productivity-desktop

**Plan:** [plan.md](plan.md)
**Updated:** 2026-12-30

## T01: Helpers de renovación y acciones "Renovar récipe" / "Repetir orden"

**Status:** Todo

**Description:** Añadir helpers puros en `document-prefill.ts` para clonar ítems/instrucciones de un récipe u orden emitida en un borrador nuevo (`mode="create"`, sin `supersedesDocumentId`, enlazado al encuentro activo si está abierto) e incorporar en forma delgada los botones **"Renovar récipe"** y **"Repetir orden"** tanto en `ClinicalDocumentsSection.tsx` (923 L) como en `ConsultationDocumentsPanel.tsx` (897 L), cuidando el límite `< 1000` líneas de `ui-hardening.test.mjs`.

**Acceptance criteria:**
- [ ] Pulsar **"Renovar récipe"** en la ficha o en la consulta abre `ClinicalPrescriptionEditorModal` en `mode="create"` prellenado, sin `supersedesDocumentId` y sin modificar ni anular el original.
- [ ] Pulsar **"Repetir orden"** en ambos paneles prepara un borrador nuevo con sus exámenes e indicaciones previas.
- [ ] `ClinicalDocumentsSection.tsx`, `ConsultationDocumentsPanel.tsx` y `ClinicalPrescriptionEditorModal.tsx` permanecen estrictamente `< 1000` líneas.

**Verification:**
- [ ] Focused tests: `pnpm test:ui` (casos de renovación en `tests/ui/clinical-record.test.mjs` y ratchet `< 1000 L` en `tests/ui/ui-hardening.test.mjs`)
- [ ] Build or broader check: `pnpm build`
- [ ] Manual check: Renovar un récipe emitido tanto desde la pestaña Documentos como dentro de una consulta activa y confirmar que el original sigue `emitido`.

**Dependencies:** None

**Files likely touched:**
- `src/features/clinical/document-prefill.ts`
- `src/features/clinical/ClinicalDocumentsSection.tsx`
- `src/features/clinical/ConsultationDocumentsPanel.tsx`
- `src/features/clinical/ClinicalPrescriptionEditorModal.tsx`
- `tests/ui/clinical-record.test.mjs`

**Estimated scope:** M

---

## T02: Renovación grupal desde `declared_medications` y cierre de "Repetir orden"

**Status:** Todo

**Description:** Incorporar en `ClinicalMedicationsSection.tsx` tanto la acción individual como la **selección múltiple ("Recetar seleccionados")** sobre registros activos para pacientes polimedicados (prellenando un borrador editable en `ClinicalPrescriptionEditorModal`), y completar el consumo del prefill de renovación en `ClinicalDiagnosticOrderEditorModal.tsx` y `ClinicalConsultationWorkspace.tsx` (respetando `clinicalLockStatus === "closed"` por `D62`).

**Acceptance criteria:**
- [ ] `ClinicalMedicationsSection.tsx` permite marcar varios fármacos activos y abrir un único borrador de récipe con todos los seleccionados editables (sin alterar `declared_medications`).
- [ ] `ClinicalDiagnosticOrderEditorModal.tsx` precarga correctamente `examName` e `itemNotes` al renovar sin copiar `documentNumber` ni fechas de emisión previas.
- [ ] Desde `ClinicalConsultationWorkspace.tsx`, el flujo respeta `clinicalLockStatus === "closed"` (`D62`).

**Verification:**
- [ ] Focused tests: `pnpm test:ui` (pruebas en `tests/ui/clinical-record.test.mjs`)
- [ ] Build or broader check: `pnpm build`
- [ ] Manual check: Marcar 3 medicamentos crónicos activos y pulsar **"Recetar seleccionados"** verificando que aparecen como 3 renglones editables en el récipe.

**Dependencies:** T01

**Files likely touched:**
- `src/features/clinical/ClinicalMedicationsSection.tsx`
- `src/features/clinical/ClinicalDiagnosticOrderEditorModal.tsx`
- `src/features/clinical/ClinicalConsultationWorkspace.tsx`
- `tests/ui/clinical-record.test.mjs`

**Estimated scope:** M

---

## T03: Implementar evaluador offline `therapeutic_safety.rs` e IPC

**Status:** Todo

**Description:** Crear el evaluador puro y local-first `src-tauri/src/components/clinical_records/therapeutic_safety.rs` (siguiendo el patrón de `systemic_crosscheck.rs`, sin acoplar `vademecum` `D33`) para evaluar en solo lectura alergias activas por familia con reactividad cruzada bidireccional (penicilinas, AINEs, sulfas, látex, anestésicos), duplicidad con `declared_medications`, **duplicidad de principio activo entre filas del mismo borrador**, avisos de embarazo/lactancia con manejo de negaciones (`"niega embarazo"`, `"prueba negativa"`) y nota de medicamento controlado.

**Acceptance criteria:**
- [ ] Detecta coincidencias normalizadas (ES/EN, sin tildes), reactividad cruzada, duplicados intra-récipe y excluye afirmaciones negadas (`"niega embarazo"`, `"prueba negativa"`).
- [ ] Reporta `missing_read_sections` si falta lectura en `allergies`, `declared_medications`, `conditions` o `antecedents`; nunca bloquea, diagnostica ni importa `vademecum` (`D33`).
- [ ] El comando `clinical_evaluate_therapeutic_safety` queda registrado en `lib.rs` y `capabilities/default.json` con pruebas unitarias Rust.

**Verification:**
- [ ] Focused tests: `cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked therapeutic_safety'`
- [ ] Build or broader check: `cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked'`
- [ ] Manual check: Verificar que añadir dos veces amoxicilina en el mismo récipe emite aviso de duplicidad intra-récipe sin impedir guardar.

**Dependencies:** None

**Files likely touched:**
- `src-tauri/src/components/clinical_records/therapeutic_safety.rs`
- `src-tauri/src/components/clinical_records/mod.rs`
- `src-tauri/src/components/clinical_records/adapters/inbound.rs`
- `src-tauri/src/lib.rs`
- `src-tauri/capabilities/default.json`

**Estimated scope:** M

---

## T04: Crear `ClinicalTherapeuticSafetyBanner.tsx` deduplicado en Odontología (`< 1000 L`)

**Status:** Todo

**Description:** Construir el banner transversal no bloqueante `ClinicalTherapeuticSafetyBanner.tsx` (tema claro, iconos Phosphor + texto explícito, estilos en `src/styles/clinical-documents.css` sin tocar `App.css`) e integrarlo en forma delgada en `ClinicalPrescriptionEditorModal.tsx` (969 L actuales → extraer si es necesario para quedar `< 1000` líneas), deduplicando códigos ya mostrados por `ClinicalDentalSystemicBanner` cuando `dentistryModuleActive = true`.

**Acceptance criteria:**
- [ ] Cuando `dentistryModuleActive = true`, códigos compartidos (`penicillin_allergy`, `pregnancy_precaution`, etc.) no se muestran duplicados en dos banners apilados.
- [ ] Cada alerta indica severidad en texto (`Aviso` / `Precaución`), sección fuente y término coincidente, junto con `missingReadSections`, sin bloquear guardado ni emisión.
- [ ] `ClinicalPrescriptionEditorModal.tsx` permanece `< 1000` líneas y `src/App.css` conserva exactamente 19 `@import`.

**Verification:**
- [ ] Focused tests: `pnpm test:ui` (pruebas en `tests/ui/clinical-record.test.mjs` y `tests/ui/ui-hardening.test.mjs`)
- [ ] Build or broader check: `pnpm build`
- [ ] Manual check: Abrir un récipe en un paciente alérgico a penicilina con módulo dental activo y comprobar que la alerta aparece una sola vez.

**Dependencies:** T03

**Files likely touched:**
- `src/features/clinical/ClinicalTherapeuticSafetyBanner.tsx`
- `src/features/clinical/ClinicalPrescriptionEditorModal.tsx`
- `src/shared/api/clinical.ts`
- `src/styles/clinical-documents.css`
- `tests/ui/clinical-record.test.mjs`

**Estimated scope:** M

---

## C01: Checkpoint Fase 1 Desktop — Renovación y Seguridad Terapéutica

- [ ] `pnpm build`, `pnpm test:ui` y `cargo test --workspace --locked` pasan
- [ ] Renovación individual/grupal funciona sin anular originales
- [ ] Banner de seguridad terapéutica transversal opera offline, sin duplicación dental y sin bloquear al médico
- [ ] Revisión del usuario completa

---

## T05: Implementar `calculators.rs` (9 fórmulas seguras + guardia de unidades)

**Status:** Todo

**Description:** Crear `src-tauri/src/components/clinical_records/calculators.rs` con **9 calculadoras clínicas deterministas**: **CKD-EPI 2021** (bloqueada en `< 18` años con aviso explícito), **Bedside Schwartz** (`0.413 × talla_cm / Cr` para Pediatría), **Mosteller BSA**, **Naegele** (ventana `0..=315` d + aviso si `sex_at_birth == "male"`), **CHA2DS2-VASc**, **CURB-65**, **Wells TVP** y **Wells TEP** separados explícitamente, **PAM** adulto y **Calcio corregido**, añadiendo **guardia estricta de unidades** al precargar desde `report_results` (`mg/dL` vs `µmol/L`, `g/dL` vs `g/L`).

**Acceptance criteria:**
- [ ] Las 9 fórmulas pasan pruebas unitarias en Rust contra oráculos independientes (`<= 0.01`); CKD-EPI rechaza `< 18` años sugiriendo Bedside Schwartz y Naegele valida `0..=315` d + aviso `sex_at_birth == "male"`.
- [ ] La autoprecarga de laboratorios verifica unidades (convierte explícitamente si es una unidad conocida o rechaza la autoprecarga con aviso), evitando meter `µmol/L` en fórmulas `mg/dL`.
- [ ] El comando `clinical_compute_calculator_context` expone `sourceDate` y `missing_read_sections`, y queda registrado en `lib.rs` y `capabilities/default.json`.

**Verification:**
- [ ] Focused tests: `cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked calculators'`
- [ ] Build or broader check: `cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked'`
- [ ] Manual check: Comprobar precarga de creatinina en `µmol/L` vs `mg/dL` y comportamiento en paciente pediátrico (10 años).

**Dependencies:** None

**Files likely touched:**
- `src-tauri/src/components/clinical_records/calculators.rs`
- `src-tauri/src/components/clinical_records/mod.rs`
- `src-tauri/src/components/clinical_records/adapters/inbound.rs`
- `src-tauri/src/lib.rs`
- `src-tauri/capabilities/default.json`

**Estimated scope:** M

---

## T06: Crear `ClinicalCalculatorsDrawer.tsx` en consulta y en cabecera de ficha

**Status:** Todo

**Description:** Construir el cajón lateral rápido `ClinicalCalculatorsDrawer.tsx` (Montserrat/Mulish, `tabular-nums`, sin modales anidados, reutilizando clases de `src/styles/clinical-core.css`) con selector de las 9 calculadoras (mostrando modos **Wells TVP** / **Wells TEP** y avisos etarios/unidades), fecha visible de cada valor precargado, **"Copiar resultado"** e **"Insertar en nota/valoración"** respetando `D62`, e integrarlo tanto en `ClinicalConsultationWorkspace.tsx` como en `ClinicalRecordHeader.tsx` (448 L) para cubrir Pediatría y Odontología.

**Acceptance criteria:**
- [ ] El cajón se abre tanto desde `ClinicalConsultationWorkspace.tsx` como desde `ClinicalRecordHeader.tsx` (cobertura real en Medicina General, Pediatría y Odontología) sin perder el estado en pantalla.
- [ ] Cada dato precargado muestra su fecha de captura y aviso si fue omitido por unidad incompatible; el médico puede editar cualquier entrada manualmente.
- [ ] **"Insertar en nota"** inserta en consulta abierta y redirige a borrador de adenda si `clinicalLockStatus === "closed"` (`D62`).

**Verification:**
- [ ] Focused tests: `pnpm test:ui` (pruebas en `tests/ui/clinical-consultation-workspace.test.mjs`)
- [ ] Build or broader check: `pnpm build`
- [ ] Manual check: Verificar las 9 calculadoras en Medicina General y abrir el cajón desde la cabecera de una ficha pediátrica.

**Dependencies:** T05

**Files likely touched:**
- `src/features/clinical/ClinicalCalculatorsDrawer.tsx`
- `src/features/clinical/ClinicalConsultationWorkspace.tsx`
- `src/features/clinical/ClinicalRecordHeader.tsx`
- `src/shared/api/clinical.ts`
- `tests/ui/clinical-consultation-workspace.test.mjs`

**Estimated scope:** M

---

## T07: Implementar agregador longitudinal `flowsheet.rs` (numérico + texto + fechas)

**Status:** Todo

**Description:** Crear `src-tauri/src/components/clinical_records/flowsheet.rs` con normalizador determinista ES/EN de analitos frecuentes (`Glucemia`/`Glicemia`, `HbA1c`, `Creatinina`, `LDL`, `HDL`, `Triglicéridos`, `TSH`, `Hemoglobina`, `TGO`/`AST`, `TGP`/`ALT`) y vitales (`measurements`), incluyendo resultados cualitativos (`result_kind = 'text'` marcados no graficables), separación estricta por unidad (`mg/dL` vs `mmol/L`), prioridad determinista de fecha (`sample_date ?? issued_date ?? created_at_local_date`) y ordenamiento de `ClinicalDate` parciales (`YYYY-MM`, `YYYY`).

**Acceptance criteria:**
- [ ] Analitos equivalentes con la misma unidad se agrupan; unidades incompatibles generan filas separadas sin mezclar ni convertir implícitamente.
- [ ] Resultados `result_kind = 'text'` (`"Positivo"`, `"Negativo"`, `"Reactivo"`) se preservan en filas no graficables; fechas parciales siguen la prioridad `sample_date ?? issued_date ?? created_at_local_date`.
- [ ] Excluye `entered-in-error`, respeta `D52` y permisos por sección, y registra `clinical_get_flowsheet` en `lib.rs` y `capabilities/default.json`.

**Verification:**
- [ ] Focused tests: `cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked flowsheet'`
- [ ] Build or broader check: `cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked'`
- [ ] Manual check: Verificar con `Glucemia` (`mg/dL`), `Glicemia` (`mmol/L`), un `VDRL` cualitativo y un informe con fecha parcial `2026-08`.

**Dependencies:** None

**Files likely touched:**
- `src-tauri/src/components/clinical_records/flowsheet.rs`
- `src-tauri/src/components/clinical_records/mod.rs`
- `src-tauri/src/components/clinical_records/adapters/inbound.rs`
- `src-tauri/src/lib.rs`
- `src-tauri/capabilities/default.json`

**Estimated scope:** M

---

## T08: Crear `ClinicalFlowsheetPanel.tsx` (copiar tabla + `@media print`)

**Status:** Todo

**Description:** Construir `ClinicalFlowsheetPanel.tsx` con la matriz longitudinal (`.measurement-table data-table--cards` con `data-label`, `.table-scroll` con `tabIndex={0}`/`role="region"`, `tabular-nums`, filas cualitativas sin gráfica SVG, etiquetas `↑ Alto` / `↓ Bajo` / `Normal`), gráfica SVG de tendencia accesible (sin `aria-hidden`), botón **"Copiar tabla"** y reglas `@media print` en `src/styles/print.css` (183 L), integrado en `ClinicalRecordSectionView.tsx`.

**Acceptance criteria:**
- [ ] Cumple `ui-hardening.test.mjs` (`data-table--cards`, `data-label`, `.table-scroll` enfocable, SVG con `role="img"` y `aria-label`, `App.css === 19` `@import`).
- [ ] Muestra resultados cualitativos (`text`) correctamente sin intentar graficarlos en SVG y ofrece filtros de ventana (`6m`, `12m`, `24m`, `Todo`).
- [ ] **"Copiar tabla"** copia una tabla legible para referencias (`REF`) y `@media print` en `src/styles/print.css` imprime limpio en papel.

**Verification:**
- [ ] Focused tests: `pnpm test:ui` (pruebas en `tests/ui/clinical-reports.test.mjs` y `tests/ui/ui-hardening.test.mjs`)
- [ ] Build or broader check: `pnpm build`
- [ ] Manual check: Copiar la tabla y probar vista previa de impresión de un paciente con laboratorios numéricos y cualitativos.

**Dependencies:** T07

**Files likely touched:**
- `src/features/clinical/ClinicalFlowsheetPanel.tsx`
- `src/features/clinical/ClinicalRecordSectionView.tsx`
- `src/shared/api/clinical.ts`
- `src/styles/print.css`
- `tests/ui/clinical-reports.test.mjs`

**Estimated scope:** M

---

## C02: Checkpoint Fase 2 Desktop — Calculadoras y Flowsheet

- [ ] `pnpm build`, `pnpm test:ui` y `cargo test --workspace --locked` pasan
- [ ] Las 9 calculadoras (adulto + pediatría) verifican contra oráculos (`<= 0.01`) y validan unidades
- [ ] Flowsheet separa unidades, muestra cualitativos, copia/imprime y cumple `ui-hardening.test.mjs`
- [ ] Revisión del usuario completa

---

## T09: Sincronizar `API C01`, crear/registrar `0042_clinical_macros.sql` y dominio Rust

**Status:** Todo

**Description:** Copiar los contratos de `P-20261230-01-clinical-productivity-api/C01` a `docs/contracts/api-v1/`, crear y registrar `0042_clinical_macros.sql` en `src-tauri/src/platform/sqlite/mod.rs`, e implementar `src-tauri/src/components/clinical_macros/domain.rs` con ciclo de vida de catálogo `macro_status: active | retired` (`RetireClinicalMacro`), prohibición de `weight_kg_basis` y `bottles_count` en `prescription_set` (`R17`/`D33`), y regex `^\.[a-z0-9_]{2,32}$`.

**Acceptance criteria:**
- [ ] Los contratos en `docs/contracts/api-v1/` coinciden con `API C01` y pasan los guards de `pnpm test:ui`.
- [ ] `0042_clinical_macros.sql` está registrada en `src-tauri/src/platform/sqlite/mod.rs` con `macro_status IN ('active', 'retired')` y sin `weight_kg_basis`/`bottles_count`.
- [ ] `clinical_macros/domain.rs` rechaza valores pre-llenados en `measurement_panel`, destinos de examen físico `normal` en `text_snippet` y atajos inválidos.

**Verification:**
- [ ] Focused tests: `cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked clinical_macros'`
- [ ] Build or broader check: `pnpm test:ui`
- [ ] Manual check: Inspeccionar que no se hayan añadido campos de paciente, peso fijo ni referencias a `vademecum`.

**Dependencies:** C02, P-20261230-01-clinical-productivity-api/C01

**Files likely touched:**
- `docs/contracts/api-v1/manifest.json`
- `src-tauri/migrations/0042_clinical_macros.sql`
- `src-tauri/src/platform/sqlite/mod.rs`
- `src-tauri/src/components/clinical_macros/domain.rs`
- `src-tauri/src/components/clinical_macros/mod.rs`

**Estimated scope:** M

---

## T10: Implementar casos de uso offline-first (`RetireClinicalMacro`), proyector e inbound

**Status:** Todo

**Description:** Exponer `pub mod clinical_macros;` en `src-tauri/src/components/mod.rs`, implementar los casos de uso locales (listar, crear, actualizar y retirar con `RetireClinicalMacro` en transacción SQLite junto con `sync::application::record_operation`), su `RemoteProjector` registrado en `src-tauri/src/components/projector.rs`, y el adaptador inbound Tauri con pruebas offline, reinicio y rollback.

**Acceptance criteria:**
- [ ] Crear, editar o retirar (`RetireClinicalMacro`) una macro offline persiste vista local e intención en `sync_outbox` en una sola transacción SQLite y sobrevive reinicios.
- [ ] `RemoteProjector` aplica deltas/snapshots `clinical_macro` (audiencia `clinical_specialty_templates`) y retira filas en `reset` sin tocar `sync_outbox`.
- [ ] Un error al insertar en `sync_outbox` revierte íntegramente el cambio local y una macro `retired` libera su `.atajo`.

**Verification:**
- [ ] Focused tests: `cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked clinical_macros'`
- [ ] Build or broader check: `cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked'`
- [ ] Manual check: Retirar una macro y verificar que deja de aparecer en sugerencias activas mientras sigue visible con el filtro `Retiradas`.

**Dependencies:** T09

**Files likely touched:**
- `src-tauri/src/components/mod.rs`
- `src-tauri/src/components/clinical_macros/application.rs`
- `src-tauri/src/components/clinical_macros/adapters/projector.rs`
- `src-tauri/src/components/clinical_macros/adapters/inbound.rs`
- `src-tauri/src/components/projector.rs`

**Estimated scope:** M

---

## T11: Registrar IPCs de `clinical_macros`, cliente TS y `reviewRoute()`

**Status:** Todo

**Description:** Registrar los comandos Tauri de `clinical_macros` en `src-tauri/src/lib.rs` y `src-tauri/capabilities/default.json`, crear el cliente tipado `src/shared/api/clinical-macros.ts` y mapear `clinical_macro` en `reviewRoute()` de `src/features/sync/presentation.ts` para resolver conflictos `409 ALREADY_EXISTS` de atajos duplicados.

**Acceptance criteria:**
- [ ] Todos los comandos `clinical_macros_*` están declarados en `lib.rs` y `capabilities/default.json`.
- [ ] `src/shared/api/clinical-macros.ts` expone DTOs `camelCase` alineados a `API C01` (incluyendo `macroStatus: "active" | "retired"`).
- [ ] `reviewRoute("clinical_macro", ...)` dirige al usuario a `/configuracion/macros`.

**Verification:**
- [ ] Focused tests: `pnpm test:ui` (pruebas en `tests/ui/reviews.test.mjs`)
- [ ] Build or broader check: `pnpm build`
- [ ] Manual check: Simular un rechazo `ALREADY_EXISTS` en `sync_outbox` y confirmar que el enlace en `SyncReviewPage` apunta a `/configuracion/macros`.

**Dependencies:** T10

**Files likely touched:**
- `src-tauri/src/lib.rs`
- `src-tauri/capabilities/default.json`
- `src/shared/api/clinical-macros.ts`
- `src/features/sync/presentation.ts`
- `tests/ui/reviews.test.mjs`

**Estimated scope:** S

---

## T12: Crear `ClinicalMacrosSettingsPage.tsx` dentro de `CLINICAL_GROUP` (`SettingsLayout`)

**Status:** Todo

**Description:** Implementar la pantalla lazy-loaded `ClinicalMacrosSettingsPage.tsx` (estilos en `src/styles/settings.css`) para crear, editar, filtrar (`Activas` / `Retiradas`) y retirar las 4 clases de macros respetando `R17` (sin `weight_kg_basis`/`bottles_count` en `prescription_set` y sin valores en `measurement_panel`), añadir **"Macros y paquetes"** dentro de `CLINICAL_GROUP` en `SettingsLayout.tsx` (protegido por `canTemplates`), registrar `/configuracion/macros` en `src/App.tsx` (preservando `/configuracion/suscripcion`) y añadir su breadcrumb en `src/app/navigation.ts`.

**Acceptance criteria:**
- [ ] Permite gestionar las 4 clases con validación inmediata de `.atajo`, ciclo `active`/`retired`, cero peso fijo en récipes y cero valores en `measurement_panel` (`R17`).
- [ ] `/configuracion/macros` vive en `CLINICAL_GROUP` de `SettingsLayout.tsx`, carga con `React.lazy` y muestra breadcrumb `Configuración / Macros y paquetes`.
- [ ] `src/App.tsx` conserva intacta `/configuracion/suscripcion` y `src/App.css` conserva exactamente 19 `@import`.

**Verification:**
- [ ] Focused tests: `pnpm test:ui` (pruebas en `tests/ui/settings-admin.test.mjs` y `tests/ui/ui-hardening.test.mjs`)
- [ ] Build or broader check: `pnpm build`
- [ ] Manual check: Crear una macro de cada tipo sin red, retirar una y confirmar que su atajo puede reutilizarse.

**Dependencies:** T11

**Files likely touched:**
- `src/features/settings/ClinicalMacrosSettingsPage.tsx`
- `src/features/settings/SettingsLayout.tsx`
- `src/App.tsx`
- `src/app/navigation.ts`
- `src/styles/settings.css`

**Estimated scope:** M

---

## T13: Implementar `useMacroSlashTrigger.ts` y popover inline en SOAP/adendas (`D62`)

**Status:** Todo

**Description:** Crear el hook `useMacroSlashTrigger.ts` para autocompletar macros de texto (`text_snippet` activas) inline únicamente cuando `.` aparece al inicio de línea o precedido de espacio y seguido de `[a-z]` (nunca tras dígito como `1.5` o abreviaturas tipo `Dr.`), e integrarlo en `ConsultationSoapCard.tsx` y `EncounterAddendaPanel.tsx` (`D62`: en consulta cerrada solo expande en el borrador de adenda).

**Acceptance criteria:**
- [ ] Escribir `1.5 mg` o `Dr. Pérez` nunca dispara el popover; escribir `.dieta` al inicio o tras espacio abre el selector filtrable por teclado.
- [ ] En consultas abiertas inserta texto en el campo SOAP activo; en consultas `closed` (`D62`) solo aplica sobre `EncounterAddendaPanel.tsx`.
- [ ] Ninguna macro de texto puede inyectar valores en selectores de examen físico `normal` (`R17`).

**Verification:**
- [ ] Focused tests: `pnpm test:ui` (pruebas en `tests/ui/shortcuts-and-palette.test.mjs`)
- [ ] Build or broader check: `pnpm build`
- [ ] Manual check: Expandir `.atajo` en SOAP y en una adenda de consulta cerrada, y comprobar que `1.5` y `Dr.` no abren el popover.

**Dependencies:** T12

**Files likely touched:**
- `src/features/clinical/useMacroSlashTrigger.ts`
- `src/features/clinical/ConsultationSoapCard.tsx`
- `src/features/clinical/EncounterAddendaPanel.tsx`
- `tests/ui/shortcuts-and-palette.test.mjs`

**Estimated scope:** M

---

## T14: Crear `ClinicalMacroPickerModal.tsx` conectado a GP y `ClinicalVitalsBatchFieldset`

**Status:** Todo

**Description:** Crear el modal buscable `ClinicalMacroPickerModal.tsx` accesible mediante `Ctrl+.` y desde `CommandPalette.tsx` para invocar `prescription_set`, `diagnostic_order_set` y `measurement_panel` dentro de `ClinicalConsultationWorkspace.tsx`, asegurando que tanto `GeneralConsultationVitalsBlock.tsx` como `ClinicalVitalsBatchFieldset.tsx` (132 L, usado en Pediatría y Odontología) habiliten los campos seleccionados completamente **vacíos** (`R17`).

**Acceptance criteria:**
- [ ] `Ctrl+.` y `CommandPalette.tsx` abren `ClinicalMacroPickerModal.tsx` filtrando paquetes activos de las 3 clases.
- [ ] Al aplicar un `measurement_panel`, tanto `GeneralConsultationVitalsBlock.tsx` como `ClinicalVitalsBatchFieldset.tsx` muestran/enfocan los inputs completamente vacíos sin valores por defecto (`R17`).
- [ ] Al aplicar `prescription_set` o `diagnostic_order_set`, se abre un borrador editable (activando el banner de seguridad terapéutica en récipes).

**Verification:**
- [ ] Focused tests: `pnpm test:ui` (pruebas en `tests/ui/shortcuts-and-palette.test.mjs`)
- [ ] Build or broader check: `pnpm build`
- [ ] Manual check: Probar `Ctrl+.` con un panel de mediciones tanto en Medicina General como en una consulta pediátrica.

**Dependencies:** T13

**Files likely touched:**
- `src/features/clinical/ClinicalMacroPickerModal.tsx`
- `src/features/search/CommandPalette.tsx`
- `src/features/clinical/ClinicalConsultationWorkspace.tsx`
- `src/features/clinical/GeneralConsultationVitalsBlock.tsx`
- `src/features/clinical/ClinicalVitalsBatchFieldset.tsx`

**Estimated scope:** M

---

## T15: Botón rápido `ClinicalMacroQuickInsertButton.tsx` en récipes y órdenes

**Status:** Todo

**Description:** Crear el componente delgado `ClinicalMacroQuickInsertButton.tsx` y montarlo dentro de `ClinicalPrescriptionEditorModal.tsx` (`< 1000 L`, tomando el último peso válido del paciente actual al aplicar `mg_per_kg_basis` de una macro pediátrica) y `ClinicalDiagnosticOrderEditorModal.tsx`, extendiendo la cobertura de macros a Pediatría y Odontología sin pasar por `ClinicalConsultationWorkspace`.

**Acceptance criteria:**
- [ ] `ClinicalPrescriptionEditorModal.tsx` permite insertar una macro `prescription_set` aplicando automáticamente el último peso válido del paciente actual (nunca un peso fijo).
- [ ] `ClinicalDiagnosticOrderEditorModal.tsx` permite insertar una macro `diagnostic_order_set` sumando sus exámenes editables.
- [ ] `ClinicalPrescriptionEditorModal.tsx` permanece estrictamente `< 1000` líneas.

**Verification:**
- [ ] Focused tests: `pnpm test:ui` (pruebas en `tests/ui/shortcuts-and-palette.test.mjs` y ratchet `< 1000 L` en `tests/ui/ui-hardening.test.mjs`)
- [ ] Build or broader check: `pnpm build`
- [ ] Manual check: Insertar una macro pediátrica `mg/kg` en dos pacientes con distinto peso y confirmar que el cálculo se ajusta al peso actual de cada uno.

**Dependencies:** T14

**Files likely touched:**
- `src/features/clinical/ClinicalMacroQuickInsertButton.tsx`
- `src/features/clinical/ClinicalPrescriptionEditorModal.tsx`
- `src/features/clinical/ClinicalDiagnosticOrderEditorModal.tsx`
- `tests/ui/shortcuts-and-palette.test.mjs`

**Estimated scope:** S

---

## C03: Checkpoint Fase 3 Desktop — Macros y *Order Sets*

- [ ] `pnpm build`, `pnpm test:ui` y `cargo test --workspace --locked` pasan
- [ ] Macros `active|retired` sin peso fijo operan offline y sincronizan bajo `clinical_specialty_templates`
- [ ] Cobertura real en Medicina General, Pediatría y Odontología (`ClinicalVitalsBatchFieldset`, récipes y órdenes) verificada
- [ ] Revisión del usuario completa

---

## T16: Sincronizar `API C02`, crear/registrar `0043_order_follow_up.sql` y proyectores 1:N

**Status:** Todo

**Description:** Copiar los contratos oficiales de `P-20261230-01-clinical-productivity-api/C02` a `docs/contracts/api-v1/`, crear y registrar `0043_order_follow_up.sql` en `src-tauri/src/platform/sqlite/mod.rs` (sin `linked_report_id` único para soportar **1:N** `linkedReportIds`/`linkedReportsCount`), y extender `reports.rs` y `clinical_documents/adapters/projector.rs` con reversión `result_received -> pending_result` al invalidar el último informe válido.

**Acceptance criteria:**
- [ ] `docs/contracts/api-v1/` refleja `API C02` y supera los guards de `pnpm test:ui`.
- [ ] `0043_order_follow_up.sql` está registrada en `src-tauri/src/platform/sqlite/mod.rs` y soporta múltiples informes por orden (1:N) proyectando órdenes previas como `pending_result`.
- [ ] `ClinicalDocumentProjector` proyecta `clinical_document_follow_up` respetando audiencia cerrada `clinical_documents`.

**Verification:**
- [ ] Focused tests: `cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked clinical_documents'`
- [ ] Build or broader check: `cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked'`
- [ ] Manual check: Comprobar offline que anular el único informe vinculado revierte la orden a `pending_result` sin revertir `reviewed_with_patient`.

**Dependencies:** C03, P-20261230-01-clinical-productivity-api/C02

**Files likely touched:**
- `docs/contracts/api-v1/manifest.json`
- `src-tauri/migrations/0043_order_follow_up.sql`
- `src-tauri/src/platform/sqlite/mod.rs`
- `src-tauri/src/components/clinical_records/reports.rs`
- `src-tauri/src/components/clinical_documents/adapters/projector.rs`

**Estimated scope:** M

---

## T17: Registrar inbound/IPCs de seguimiento y selector `diagnosticOrderDocumentId` (`< 1000 L`)

**Status:** Todo

**Description:** Exponer los comandos IPC de seguimiento en `src-tauri/src/components/clinical_documents/adapters/inbound.rs`, `src-tauri/src/lib.rs` y `src-tauri/capabilities/default.json` (validando permiso cruzado `diagnostic_reports` + `clinical_documents_read`), actualizar `src/shared/api/clinical-documents.ts`, y añadir un selector opcional y delgado dentro de `ClinicalDiagnosticReportModals.tsx` (963 L actuales → extraer subcomponente si es necesario para quedar `< 1000` líneas).

**Acceptance criteria:**
- [ ] Al crear o editar un informe diagnóstico con ambos permisos, puede vincularse opcionalmente a una orden `diagnostic_order` o referencia `specialist_referral` emitida (`status = issued`, excluyendo `voided`/`superseded` y confidenciales `D58`).
- [ ] Todos los IPCs de seguimiento están autorizados en `capabilities/default.json` y tipados en `src/shared/api/clinical-documents.ts`.
- [ ] `ClinicalDiagnosticReportModals.tsx` permanece estrictamente `< 1000` líneas.

**Verification:**
- [ ] Focused tests: `pnpm test:ui` (pruebas en `tests/ui/clinical-reports.test.mjs` y ratchet `< 1000 L` en `tests/ui/ui-hardening.test.mjs`)
- [ ] Build or broader check: `pnpm build` y `cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked'`
- [ ] Manual check: Vincular dos informes distintos a la misma orden emitida y verificar el contador 1:N.

**Dependencies:** T16

**Files likely touched:**
- `src-tauri/src/components/clinical_documents/adapters/inbound.rs`
- `src-tauri/src/lib.rs`
- `src-tauri/capabilities/default.json`
- `src/shared/api/clinical-documents.ts`
- `src/features/clinical/ClinicalDiagnosticReportModals.tsx`

**Estimated scope:** M

---

## T18: Crear `ClinicalPendingOrdersTab.tsx` (1:N, `< 1000 L`) y `reviewRoute()`

**Status:** Todo

**Description:** Construir la bandeja `ClinicalPendingOrdersTab.tsx` para visualizar órdenes diagnósticas y referencias activas (`linkedReportsCount`, excluyendo `voided`/`superseded`) con filtros (`Pendiente`, `Recibido`, `Revisado con paciente`, `Todas`, antigüedad), tabla accesible (`.table-scroll` enfocable, `tabular-nums`, sin depender solo del color) y acción **"Revisado con paciente"**, integrándola en forma delgada en `ClinicalDocumentsSection.tsx` (923 L) y `ClinicalRecordPage.tsx` (904 L) junto con `reviewRoute()`.

**Acceptance criteria:**
- [ ] Muestra días transcurridos, contador de informes vinculados (`1:N`), excluye órdenes `voided`/`superseded` y permite actualizar estado offline en `sync_outbox`.
- [ ] `reviewRoute("clinical_document_follow_up", ...)` dirige a la pestaña de seguimiento para resolver conflictos `VERSION_CONFLICT`.
- [ ] `ClinicalDocumentsSection.tsx` y `ClinicalRecordPage.tsx` permanecen estrictamente `< 1000` líneas y respetan `D52`/`D56`/`D60`.

**Verification:**
- [ ] Focused tests: `pnpm test:ui` (pruebas en `tests/ui/clinical-record.test.mjs` y `tests/ui/ui-hardening.test.mjs`)
- [ ] Build or broader check: `pnpm build`
- [ ] Manual check: Anular una orden y comprobar que desaparece de la bandeja de pendientes; recargar tras reiniciar.

**Dependencies:** T17

**Files likely touched:**
- `src/features/clinical/ClinicalPendingOrdersTab.tsx`
- `src/features/clinical/ClinicalDocumentsSection.tsx`
- `src/features/clinical/ClinicalRecordPage.tsx`
- `src/features/sync/presentation.ts`
- `tests/ui/clinical-record.test.mjs`

**Estimated scope:** M

---

## C04: Checkpoint Fase 4 Desktop — Cierre de Ciclo 1:N

- [ ] `pnpm build`, `pnpm test:ui` y `cargo test --workspace --locked` pasan
- [ ] Ciclo 1:N emisión → informes vinculados → anulación/reversión → revisión con paciente opera offline y sincroniza
- [ ] Permiso cruzado, exclusión `voided`/`superseded` y barreras `D52`/`D56`/`D60` verificados
- [ ] Revisión del usuario completa

---

## T19: Sincronizar `API C03` e implementar `practice_recalls.rs` vía puertos públicos

**Status:** Todo

**Description:** Copiar los contratos oficiales de `P-20261230-01-clinical-productivity-api/C03` a `docs/contracts/api-v1/`, extender `follow_up_suggestions.rs` con paridad para `chronic_condition_follow_up` (catálogo crónico determinista) y `pending_diagnostic_order` (sin `voided`/`superseded`), e implementar `practice_recalls.rs` orquestando **"Mi Día Clínico"** y *recalls* únicamente a través de **puertos/consultas públicas** de `appointments`, `patients`, `clinical_records` y `clinical_documents` (sin JOINs SQL entre tablas ajenas, `docs/master-plan.md` §7.2), excluyendo pacientes `inactive` y pacientes con cita futura `scheduled`/`confirmed`.

**Acceptance criteria:**
- [ ] `practice_recalls.rs` no ejecuta JOINs SQL sobre tablas privadas de otros componentes y excluye pacientes `inactive`, citas futuras `scheduled`/`confirmed`, cuadros agudos y órdenes `voided`/`superseded`.
- [ ] Reporta `missing_read_sections` y excluye registros confidenciales LOPNNA (`D52`) para asistentes.
- [ ] Incluye banderas del día (`alergia severa`, `resultados recibidos sin revisar`, `consultas abiertas D62`) con etiquetas neutras cerradas (`D43`/`D70`).

**Verification:**
- [ ] Focused tests: `cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked practice_recalls'`
- [ ] Build or broader check: `cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked'`
- [ ] Manual check: Confirmar offline que un paciente hipertenso con cita agendada para la próxima semana no aparece en la cola de *recalls* vencidos.

**Dependencies:** C04, P-20261230-01-clinical-productivity-api/C03

**Files likely touched:**
- `docs/contracts/api-v1/manifest.json`
- `src-tauri/src/components/clinical_records/follow_up_suggestions.rs`
- `src-tauri/src/components/clinical_records/practice_recalls.rs`
- `src-tauri/src/components/clinical_records/mod.rs`
- `src-tauri/src/components/clinical_records/adapters/inbound.rs`

**Estimated scope:** M

---

## T20: Construir `ClinicalFollowUpHubPage.tsx` (`/seguimiento`, lazy-loaded) y breadcrumb

**Status:** Todo

**Description:** Registrar los IPCs de *recalls* y **"Mi Día Clínico"** en `src-tauri/src/lib.rs` y `src-tauri/capabilities/default.json`, construir la página lazy-loaded `ClinicalFollowUpHubPage.tsx` con dos vistas (**"Mi Día Clínico"** y **"Recalls"**) y filtros por fuente/urgencia, registrarla en `src/App.tsx` conforme a `CP-O04` y añadir su entrada en `breadcrumbFor()` de `src/app/navigation.ts`.

**Acceptance criteria:**
- [ ] La vista solo aparece en navegación para usuarios con al menos un permiso clínico de lectura (`CP-O04`), carga con `React.lazy` y muestra breadcrumb en `breadcrumbFor()`.
- [ ] Combina vista local offline inmediata con refresco de resultados remotos paginados (`GET .../clinical/recalls`) cuando hay conexión.
- [ ] Cada recall ofrece un botón de 1 clic **"Agendar control"** que abre `BookingForm` únicamente con `neutralBookingLabel` (sin diagnósticos ni notas clínicas).

**Verification:**
- [ ] Focused tests: `pnpm build` y `pnpm test:ui` (validando `ui-hardening.test.mjs`)
- [ ] Build or broader check: `cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked'`
- [ ] Manual check: Abrir `/seguimiento` con red y sin red y verificar banderas del día y filtros anti-ruido de *recalls*.

**Dependencies:** T19

**Files likely touched:**
- `src-tauri/src/lib.rs`
- `src-tauri/capabilities/default.json`
- `src/features/clinical/ClinicalFollowUpHubPage.tsx`
- `src/App.tsx`
- `src/app/navigation.ts`

**Estimated scope:** M

---

## T21: Pruebas UI/navegación de `/seguimiento`, prefill neutro en `BookingForm` y verificación E2E

**Status:** Todo

**Description:** Asegurar que `BookingForm.tsx` (717 L) consuma el motivo administrativo neutro desde `/seguimiento` sin filtrar información clínica, añadir cobertura automatizada en `tests/ui/clinical-follow-up-hub.test.mjs` y `tests/ui/navigation.test.mjs`, y ejecutar el recorrido E2E completo de las 5 fases (offline/reinicio/permisos/LOPNNA `D52`/`R17`/`D62`).

**Acceptance criteria:**
- [ ] `BookingForm.tsx` prellena únicamente paciente y etiqueta administrativa neutra (`neutralBookingLabel`) al llegar desde `/seguimiento`, sin copiar diagnósticos ni notas clínicas a la cita.
- [ ] `tests/ui/clinical-follow-up-hub.test.mjs` verifica renderizado, filtros, ausencia de fugas clínicas y cumplimiento `ui-hardening.test.mjs`.
- [ ] El recorrido E2E completo de Bloque 1 y Bloque 2 funciona sin regresiones en `ClinicalConsultationWorkspace`, Pediatría ni Odontología.

**Verification:**
- [ ] Focused tests: `pnpm test:ui`
- [ ] Build or broader check: `pnpm build` y `cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked'`
- [ ] Manual check: Ejecutar una consulta completa usando `.atajo` + calculadoras + renovación grupal + alerta terapéutica + vínculo 1:N + revisión + reserva neutra desde `/seguimiento`.

**Dependencies:** T20

**Files likely touched:**
- `tests/ui/clinical-follow-up-hub.test.mjs`
- `tests/ui/navigation.test.mjs`
- `tests/ui/clinical-consultation-workspace.test.mjs`
- `src/features/appointments/BookingForm.tsx`

**Estimated scope:** S

---

## C05: Checkpoint Final Desktop — Suite de Productividad Clínica

- [ ] `pnpm build`, `pnpm test:ui` y `cargo test --workspace --locked` pasan
- [ ] Verificación E2E offline/reinicio/sync/permisos/LOPNNA `D52`/`R17`/`D62` completa
- [ ] Ninguna fuga clínica hacia Agenda, búsqueda administrativa o Patient Hub
- [ ] Revisión y aprobación final del usuario completa
