# P-20261230-01-clinical-productivity-desktop: Suite de Productividad Clínica (Macros, Renovación, Seguridad, Calculadoras, Flowsheet, Órdenes y Recalls)

**Status:** Draft
**Created:** 2026-12-30
**Updated:** 2026-12-30
**Task list:** [todo.md](todo.md)
**Related plans (sin solapamiento):**
- Espejo de API: [P-20261230-01-clinical-productivity-api](../../../nightingale-api/tasks/P-20261230-01-clinical-productivity-api/plan.md) (`Draft`)
- UX, Automatización, Voz e IA: [P-20261227-02-ux-automation-ai-desktop](../P-20261227-02-ux-automation-ai-desktop/plan.md) (`In progress — Bloque A: Fases 1–3 Done, Fase 4 pendiente; Fases 5–6 Voz/IA bloqueadas`)
- Medicina General y base transversal: [P-20261227-01-general-medicine-core-desktop](../P-20261227-01-general-medicine-core-desktop/plan.md) (`Completed`, 2026-12-29)
- Comunicaciones (`D46`): [P-20261218-02-communications-kapso-mailpit-desktop](../P-20261218-02-communications-kapso-mailpit-desktop/plan.md) (`Draft`)

## Overview

Implementar en **Nightingale Desktop** las 7 mejoras de productividad clínica seleccionadas por el usuario el 2026-12-30, con cobertura real para **Medicina General, Pediatría y Odontología**, organizadas en **5 Fases** divididas en dos bloques operativos:

### Bloque 1 · Ejecutable de inmediato (100% local-first Desktop, cero cambios API)
1. **Fase 1 — Renovación 1-clic/grupal y Seguridad Terapéutica Transversal (`T01`–`T04` → `C01`):** botones **"Renovar récipe"** / **"Repetir orden"** en `ClinicalDocumentsSection` y `ConsultationDocumentsPanel` (sin anular originales), selección múltiple **"Recetar seleccionados"** en `ClinicalMedicationsSection` para polimedicados, y evaluador local no bloqueante `therapeutic_safety.rs` (duplicidad intra-récipe, reactividad cruzada, negaciones) deduplicado frente a `ClinicalDentalSystemicBanner`.
2. **Fase 2 — Calculadoras Deterministas (Adultos + Pediatría) y Flowsheet Completo (`T05`–`T08` → `C02`):** motor offline de **9 fórmulas** (`calculators.rs`: CKD-EPI 2021 solo `≥ 18` + **Bedside Schwartz** pediátrico, Mosteller, Naegele `0..=315` d, CHA2DS2-VASc, CURB-65, **Wells TVP** y **Wells TEP**, PAM adulto y Calcio corregido) con guardia estricta de unidades, cajón accesible desde `ClinicalConsultationWorkspace` **y** `ClinicalRecordHeader`, y *Flowsheet* longitudinal con resultados numéricos y cualitativos (`text`), prioridad determinista de fecha, **"Copiar tabla"** e impresión `@media print`.

### Bloque 2 · Sincronizado con `nightingale-api` (requiere `API C01`–`C03`)
3. **Fase 3 — Macros Clínicas y *Order Sets* Multi-Especialidad (`T09`–`T15` → `C03`, requiere `API C01`):** SQLite `0042_clinical_macros.sql`, ciclo de catálogo **`active | retired`** (`RetireClinicalMacro`), prohibición de `weight_kg_basis`/`bottles_count` en macros `prescription_set`, `Configuración → Macros y paquetes` en `CLINICAL_GROUP`, autocompletado inline `.atajo` en SOAP/adendas (`D62`), selector `ClinicalMacroPickerModal` (`Ctrl+.` / `CommandPalette`) conectado también a `ClinicalVitalsBatchFieldset` (`R17`), e inserción rápida `ClinicalMacroQuickInsertButton` dentro de récipes y órdenes.
4. **Fase 4 — Cierre de Ciclo 1:N de Órdenes Diagnósticas y Referencias (`T16`–`T18` → `C04`, requiere `API C02`):** SQLite `0043_order_follow_up.sql`, vínculo opcional **1:N** (`linkedReportIds`/`linkedReportsCount`), exclusión de `voided`/`superseded`, reversión `result_received -> pending_result` al anular último informe válido, permiso cruzado sin oráculo y bandeja `ClinicalPendingOrdersTab`.
5. **Fase 5 — Tablero Proactivo de *Recalls* y "Mi Día Clínico" (`T19`–`T21` → `C05`, requiere `API C03` y `C04`):** orquestación hexagonal vía puertos públicos (cero JOINs SQL entre tablas ajenas), filtros anti-ruido (excluye `inactive`, citas futuras `scheduled`/`confirmed` y cuadros agudos fuera del catálogo crónico), ruta lazy `/seguimiento` con reserva neutra 1-clic hacia `BookingForm` y verificación E2E.

*(Nota explícita de alcance: Patient Hub, mejoras comerciales y endurecimiento operativo de producción quedan fuera de este plan y se abordarán en planes independientes.)*

## Source of Truth

- [AGENTS.md](../../AGENTS.md), [tasks/README.md](../README.md) (§§94–111), [DESIGN.md](../../DESIGN.md), [DESIGN-RULES.md](../../DESIGN-RULES.md) y [.agents/laws-of-ux/SKILL.md](../../.agents/laws-of-ux/SKILL.md).
- [docs/master-plan.md](../../docs/master-plan.md) (§7.2 fronteras entre componentes), [docs/srs.md](../../docs/srs.md), [docs/technical-architecture.md](../../docs/technical-architecture.md) y [docs/design-master-plan.md](../../docs/design-master-plan.md).
- Plan espejo API: [P-20261230-01-clinical-productivity-api](../../../nightingale-api/tasks/P-20261230-01-clinical-productivity-api/plan.md).
- Código base verificado (SQLite base `0041_local_blob_queue.sql` registrada en `src-tauri/src/platform/sqlite/mod.rs`): `src/App.tsx`, `src/App.css`, `src/app/navigation.ts`, `src/styles/print.css`, `src/features/settings/SettingsLayout.tsx`, `src/features/clinical/ClinicalConsultationWorkspace.tsx`, `src/features/clinical/ClinicalRecordHeader.tsx`, `src/features/clinical/ConsultationSoapCard.tsx`, `src/features/clinical/ConsultationDocumentsPanel.tsx`, `src/features/clinical/EncounterAddendaPanel.tsx`, `src/features/clinical/GeneralConsultationVitalsBlock.tsx`, `src/features/clinical/ClinicalVitalsBatchFieldset.tsx`, `src/features/clinical/ClinicalPrescriptionEditorModal.tsx`, `src/features/clinical/ClinicalDiagnosticOrderEditorModal.tsx`, `src/features/clinical/ClinicalDocumentsSection.tsx`, `src/features/clinical/ClinicalDiagnosticReportModals.tsx`, `src/features/clinical/ClinicalMedicationsSection.tsx`, `src/features/clinical/ClinicalRecordPage.tsx`, `src/features/clinical/ClinicalRecordSectionView.tsx`, `src/features/search/CommandPalette.tsx`, `src/features/sync/presentation.ts`, `src/features/appointments/BookingForm.tsx`, `src-tauri/src/components/clinical_records/systemic_crosscheck.rs`, `src-tauri/src/components/clinical_records/follow_up_suggestions.rs`, `src-tauri/src/components/projector.rs`, `src-tauri/src/lib.rs`, `src-tauri/capabilities/default.json`, `tests/ui/ui-hardening.test.mjs`.

## Architecture Decisions

- **Renovación individual y grupal vs. Sustitución:** **"Renovar récipe"**, **"Repetir orden"** y **"Recetar seleccionados"** (selección múltiple en `declared_medications`) abren el editor en `mode="create"` **sin** `supersedesDocumentId`, vinculando el `encounterId` activo si está abierto; jamás anulan ni sustituyen el documento anterior ni alteran `declared_medications`.
- **Seguridad terapéutica determinista y sin doble banner (`A02` / `D33`):** `therapeutic_safety.rs` evalúa en solo lectura `allergies`, `declared_medications`, `conditions` y `antecedents` en SQLite más **duplicidad de principio activo entre filas del propio borrador**, reactividad cruzada bidireccional por familia y manejo de negaciones (`"niega embarazo"`, `"prueba negativa"`). En `ClinicalPrescriptionEditorModal.tsx`, cuando `dentistryModuleActive = true`, deduplica códigos ya emitidos por `ClinicalDentalSystemicBanner` (`penicillin_allergy`, `pregnancy_precaution`, etc.) para no apilar alertas repetidas. Nunca bloquea, diagnostica ni importa `vademecum`.
- **Calculadoras seguras (Adultos + Pediatría) y guardia de unidades (`A02` / `D62`):** `calculators.rs` implementa 9 fórmulas: **CKD-EPI 2021** (bloqueada en `< 18` años con aviso explícito), **Bedside Schwartz** (`0.413 × talla_cm / Cr` para Pediatría), **Mosteller BSA**, **Naegele** (ventana `0..=315` d y aviso si `sex_at_birth == "male"`), **CHA2DS2-VASc**, **CURB-65**, **Wells TVP** y **Wells TEP** como modos explícitos separados, **PAM** adulto y **Calcio corregido**. Verifica estrictamente las unidades de `report_results` al precargar (`mg/dL` vs `µmol/L`, `g/dL` vs `g/L`: convierte explícitamente o rechaza autoprecarga con aviso). El cajón se abre desde `ClinicalConsultationWorkspace` **y** `ClinicalRecordHeader` (cubriendo Pediatría y Odontología) y respeta `clinicalLockStatus === "closed"` (`D62`).
- **Flowsheet completo y seguro ante unidades:** normalizador ES/EN que separa filas con unidades incompatibles (`mg/dL` vs `mmol/L`), incluye resultados cualitativos (`result_kind = 'text'`, no graficables en SVG), fija prioridad determinista de fecha (`sample_date ?? issued_date ?? created_at_local_date`) con ordenamiento de `ClinicalDate` parciales (`YYYY-MM`, `YYYY`), botón **"Copiar tabla"** e impresión `@media print` en `src/styles/print.css`.
- **Macros `active | retired`, sin peso fijo y multi-especialidad (`R17`/`A02`/`D62`):** ciclo de catálogo `macro_status: "active" | "retired"` (`RetireClinicalMacro`); `prescription_set` prohíbe `weight_kg_basis` y `bottles_count` (al aplicar una macro pediátrica, el editor toma el último peso válido del paciente actual); `measurement_panel` solo activa inputs **vacíos** en `GeneralConsultationVitalsBlock` **y** `ClinicalVitalsBatchFieldset` (cobertura GP/Pediatría/Odontología); `text_snippet` queda deshabilitado en selectores de examen físico `normal` y en consultas `closed` (`D62`) solo aplica en `EncounterAddendaPanel`. `/configuracion/macros` vive en `CLINICAL_GROUP` (`SettingsLayout.tsx`, protegido por `canTemplates`, audiencia `clinical_specialty_templates` de `D68`).
- **Frontera hexagonal en "Mi Día Clínico" (`docs/master-plan.md` §7.2):** `practice_recalls.rs` y la vista de citas de hoy se orquestan en la capa de aplicación/inbound consumiendo **puertos/consultas públicas** de `appointments`, `patients`, `clinical_records` y `clinical_documents` (prohibidos JOINs SQL directos entre tablas privadas de distintos componentes).
- **Techo duro `< 1000` líneas TSX y ratchet `App.css === 19` (`tests/ui/ui-hardening.test.mjs`):**
  - Alturas medidas: `ClinicalPrescriptionEditorModal.tsx` (**969 L**), `ClinicalDiagnosticReportModals.tsx` (**963 L**), `ClinicalDocumentsSection.tsx` (**923 L**), `ClinicalRecordPage.tsx` (**904 L**), `ConsultationDocumentsPanel.tsx` (**897 L**), `ClinicalRecordHeader.tsx` (**448 L**), `ClinicalVitalsBatchFieldset.tsx` (**132 L**) y `src/styles/print.css` (**183 L**). Toda edición sobre los 5 primeros debe ser delgada/extraída para permanecer `< 1000` líneas.
  - `src/App.css` conserva exactamente **19** `@import`: estilos nuevos únicamente en `src/styles/clinical-core.css`, `src/styles/clinical-documents.css`, `src/styles/clinical-notes-pediatrics.css`, `src/styles/settings.css` y `src/styles/print.css`.

## Architecture Checks (`tasks/README.md` §§94–111)

- **Propietarios e interfaces públicas:**
  - Rust (`src-tauri/src/components/`): `clinical_records` (`therapeutic_safety.rs`, `calculators.rs`, `flowsheet.rs`, `follow_up_suggestions.rs`, `practice_recalls.rs`, `reports.rs`), nuevo componente `clinical_macros` (dominio, aplicación, proyector e inbound), `clinical_documents` (seguimiento 1:N e inbound/proyector), `platform/sqlite` (registro de `0042` y `0043` en `src-tauri/src/platform/sqlite/mod.rs`).
  - React (`src/`): `features/clinical/` (renovación, `ClinicalTherapeuticSafetyBanner`, `ClinicalCalculatorsDrawer`, `ClinicalFlowsheetPanel`, `useMacroSlashTrigger`, `ClinicalMacroPickerModal`, `ClinicalMacroQuickInsertButton`, `ClinicalPendingOrdersTab`, `ClinicalFollowUpHubPage`), `features/settings/ClinicalMacrosSettingsPage.tsx`, `features/settings/SettingsLayout.tsx`, `features/search/CommandPalette.tsx`, `features/sync/presentation.ts`, `App.tsx`, `app/navigation.ts`.
- **Capabilities Tauri 2:** registrar cada nuevo comando IPC (`allow-*`) en `src-tauri/capabilities/default.json` y sus handlers en `src-tauri/src/lib.rs`.
- **SQLite local, migraciones, offline y recuperación:**
  - *Nota de encadenamiento SQLite:* `0042`/`0043` parten de `0041_local_blob_queue.sql`; si entra otra migración antes, ajustar al siguiente número secuencial libre en `src-tauri/src/platform/sqlite/mod.rs`.
  - Funcionan 100% offline: renovación individual/grupal, seguridad terapéutica, 9 calculadoras, flowsheet (numérico + texto), creación/retiro/aplicación de macros, vínculo 1:N de informes a órdenes y estado de seguimiento en `sync_outbox`, y tablero de *recalls*/Mi Día sobre datos locales.
  - Permanecen online opcionales/obligatorios: `sync_and_emit` para emisión inmediata, y refresco remoto paginado de `GET .../clinical/recalls` y `GET .../pending-orders`.
- **Propietario en nube y exclusiones:** `nightingale-api` posee PostgreSQL, `contracts/api-v1/` y permisos vigentes (`D06`). Desktop no tiene credenciales SQL; ningún dato clínico se copia a `appointments` ni a Patient Hub.
- **Pruebas de fallo y recuperación:** sin red (Fases 1–5 operan y sobreviven reinicio), revocación de permisos (`missingReadSections` limpio, permiso cruzado en vínculo de órdenes), anulación de último informe (`result_received -> pending_result`) y colisión de `.atajo` al sincronizar.

## Dependency Order

```text
BLOQUE 1 · 100% Local-First (sin bloqueo API)
  Fase 1 (T01..T04 -> C01: Renovación individual/grupal + Seguridad sin doble banner)
    └──► Fase 2 (T05..T08 -> C02: 9 Calculadoras + guardia de unidades + Flowsheet completo)

BLOQUE 2 · Sincronizado (requiere cortes API C01..C03)
  API C01 ──► Fase 3 (T09..T15 -> C03: Macros active|retired sin peso fijo + multi-especialidad, 0042)
  API C02 ──► Fase 4 (T16..T18 -> C04: Cierre de Ciclo 1:N + permiso cruzado + void/supersede, 0043)
  API C03 + C04 ──► Fase 5 (T19..T21 -> C05: Recalls anti-ruido por puertos públicos / Mi Día + E2E)
```

## Task List

### Phase 1: Renovación 1-clic/Grupal y Seguridad Terapéutica Transversal *(Bloque 1)*
- [ ] T01: Añadir helpers de renovación y acciones **"Renovar récipe"** / **"Repetir orden"** en `ClinicalDocumentsSection` y `ConsultationDocumentsPanel` sin anular el original
- [ ] T02: Añadir selección múltiple **"Recetar seleccionados"** en `ClinicalMedicationsSection` y completar **"Repetir orden"** en `ClinicalDiagnosticOrderEditorModal`
- [ ] T03: Implementar `therapeutic_safety.rs` (duplicidad intra-récipe, reactividad cruzada y negaciones) e IPC `clinical_evaluate_therapeutic_safety`
- [ ] T04: Crear `ClinicalTherapeuticSafetyBanner.tsx` deduplicado con `ClinicalDentalSystemicBanner` e integrarlo en forma delgada en `ClinicalPrescriptionEditorModal` (`< 1000 L`)

### C01: Checkpoint Fase 1 Desktop — Renovación y Seguridad Terapéutica
- [ ] `pnpm build`, `pnpm test:ui` y `cargo test --workspace --locked` pasan; renovación individual/grupal y alertas sin duplicados validadas

### Phase 2: Calculadoras Deterministas (Adultos + Pediatría) y Flowsheet Completo *(Bloque 1)*
- [ ] T05: Implementar `calculators.rs` (9 fórmulas: CKD-EPI `≥18` + Bedside Schwartz, Wells TVP/TEP, Naegele `0..=315` d y guardia de unidades) e IPC
- [ ] T06: Crear `ClinicalCalculatorsDrawer.tsx` con fecha de dato precargado y `D62`, accesible desde `ClinicalConsultationWorkspace` **y** `ClinicalRecordHeader`
- [ ] T07: Implementar `flowsheet.rs` (numéricos + cualitativos `text`, separación por unidad y prioridad determinista de fecha) e IPC `clinical_get_flowsheet`
- [ ] T08: Crear `ClinicalFlowsheetPanel.tsx` accesible (SVG sin `aria-hidden`, **"Copiar tabla"** y `@media print` en `src/styles/print.css`)

### C02: Checkpoint Fase 2 Desktop — Calculadoras y Flowsheet
- [ ] `pnpm build`, `pnpm test:ui` y `cargo test --workspace --locked` pasan; oráculos `<= 0.01`, guardia de unidades y Flowsheet cualitativo/imprimible verificados

### Phase 3: Macros Clínicas y *Order Sets* Multi-Especialidad *(Bloque 2 · requiere `API C01`)*
- [ ] T09: Sincronizar `API C01`, crear/registrar `0042_clinical_macros.sql` en `platform/sqlite/mod.rs` y dominio Rust (`active|retired`, sin `weight_kg_basis`/`bottles_count`)
- [ ] T10: Implementar casos de uso offline-first (`RetireClinicalMacro`, `sync_outbox`), `RemoteProjector` e inbound de `clinical_macros` (`components/mod.rs`)
- [ ] T11: Registrar IPCs de `clinical_macros`, crear cliente TS `clinical-macros.ts` y mapear `clinical_macro` en `reviewRoute()`
- [ ] T12: Crear `ClinicalMacrosSettingsPage.tsx` dentro de `CLINICAL_GROUP` (`SettingsLayout`), sin campos de peso ni valor por defecto (`R17`), y breadcrumb en `navigation.ts`
- [ ] T13: Implementar `useMacroSlashTrigger.ts` (evitando `1.5`/`Dr.`) y popover inline `text_snippet` en `ConsultationSoapCard` y `EncounterAddendaPanel` (`D62`)
- [ ] T14: Crear `ClinicalMacroPickerModal.tsx` (`Ctrl+.` / `CommandPalette`) conectado a `GeneralConsultationVitalsBlock` y `ClinicalVitalsBatchFieldset` (inputs vacíos `R17`)
- [ ] T15: Crear `ClinicalMacroQuickInsertButton.tsx` en `ClinicalPrescriptionEditorModal` (`< 1000 L`, toma peso actual) y `ClinicalDiagnosticOrderEditorModal`

### C03: Checkpoint Fase 3 Desktop — Macros y *Order Sets*
- [ ] `pnpm build`, `pnpm test:ui` y `cargo test --workspace --locked` pasan; macros `active|retired`, sin peso fijo y cobertura GP/Pediatría/Odontología verificadas

### Phase 4: Cierre de Ciclo 1:N de Órdenes Diagnósticas y Referencias *(Bloque 2 · requiere `API C02`)*
- [ ] T16: Sincronizar `API C02`, crear/registrar `0043_order_follow_up.sql` en `platform/sqlite/mod.rs` y proyectores Rust 1:N (sin `linked_report_id` único)
- [ ] T17: Registrar inbound/IPCs de seguimiento (reversión por informe anulado y permiso cruzado), actualizar `clinical-documents.ts` y selector en `ClinicalDiagnosticReportModals` (`< 1000 L`)
- [ ] T18: Crear `ClinicalPendingOrdersTab.tsx` (1:N, excluye `voided`/`superseded`, `D52`) e integrarla en `ClinicalDocumentsSection` (`< 1000 L`), `ClinicalRecordPage` (`< 1000 L`) y `reviewRoute()`

### C04: Checkpoint Fase 4 Desktop — Cierre de Ciclo 1:N
- [ ] `pnpm build`, `pnpm test:ui` y `cargo test --workspace --locked` pasan; flujo 1:N, anulación de último informe y permiso cruzado verificados

### Phase 5: Tablero Proactivo de *Recalls* y "Mi Día Clínico" *(Bloque 2 · requiere `API C03` y `C04`)*
- [ ] T19: Sincronizar `API C03`, ampliar `follow_up_suggestions.rs` e implementar `practice_recalls.rs` vía puertos públicos (sin JOINs ajenos) con filtros anti-ruido (`D52`/`D62`)
- [ ] T20: Registrar IPCs de *recalls*, breadcrumb de `/seguimiento` en `navigation.ts` y construir `ClinicalFollowUpHubPage.tsx` (lazy-loaded) con **"Mi Día Clínico"** y **"Recalls"**
- [ ] T21: Añadir pruebas UI/navegación de `/seguimiento`, prefill neutro en `BookingForm` y verificación E2E completa de las 5 fases

### C05: Checkpoint Final Desktop — Suite de Productividad Clínica
- [ ] `pnpm build`, `pnpm test:ui` y `cargo test --workspace --locked` pasan; E2E offline/reinicio/sync/permisos/LOPNNA `D52`/`R17`/`D62` aprobado por el usuario

## Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Superar el límite duro `< 1000` líneas TSX en `ui-hardening.test.mjs` | High | `ClinicalPrescriptionEditorModal.tsx` (969 L), `ClinicalDiagnosticReportModals.tsx` (963 L), `ClinicalDocumentsSection.tsx` (923 L), `ClinicalRecordPage.tsx` (904 L) y `ConsultationDocumentsPanel.tsx` (897 L) están cerca del techo: integrar solo llamadas delgadas y extraer subcomponentes (`T01`, `T04`, `T15`, `T17`, `T18`). |
| Romper el ratchet `App.css === 19` `@import` | Medium | Reutilizar únicamente `src/styles/clinical-core.css`, `src/styles/clinical-documents.css`, `src/styles/clinical-notes-pediatrics.css`, `src/styles/settings.css` y `src/styles/print.css`. |
| Sobredosis pediátrica o error de unidades en calculadoras/macros | High | Prohibir `weight_kg_basis`/`bottles_count` en macros; bloquear CKD-EPI en `< 18` años (sumar Bedside Schwartz); exigir guardia de unidades (`mg/dL` vs `µmol/L`, `g/dL` vs `g/L`) antes de precargar laboratorios. |
| Violación de `R17` o doble alerta en Odontología | High | `measurement_panel` solo activa inputs vacíos en GP y especialidades; deduplicar códigos entre `ClinicalTherapeuticSafetyBanner` y `ClinicalDentalSystemicBanner`. |
| Acoplamiento SQL entre componentes o ruido en *Recalls* | Medium | Orquestar `practice_recalls.rs` mediante puertos públicos (`docs/master-plan.md` §7.2); excluir pacientes `inactive`, citas futuras `scheduled`/`confirmed`, órdenes `voided`/`superseded` y cuadros agudos fuera del catálogo crónico. |
| Colisión del disparador `.` al escribir decimales o abreviaturas (`1.5`, `Dr.`) | Medium | Abrir el popover de `useMacroSlashTrigger` solo al inicio de línea o tras espacio seguido de `[a-z]`, nunca tras dígito. |

## Open Questions

- **Heredadas del plan espejo API (`P-20261230-01-clinical-productivity-api`):** `CP-O01` (macros compartidas por cuenta en v1 vs. personales), `CP-O02` (ventanas por defecto `180` días crónicos / `15` días órdenes), y `CP-O03` (placeholders seguros de solo lectura `{{edad}}`, `{{peso_kg}}`, `{{fecha_hoy}}`).
- **`CP-O04` · Ubicación exacta de `/seguimiento` en navegación:** ¿mostrar un ítem dedicado en el sidebar (visible únicamente para usuarios con al menos un permiso clínico de lectura), o ubicar **"Mi Día Clínico / Recalls"** como sub-vista dentro de Agenda/Clínica? *(Recomendado: ítem dedicado **"Seguimiento"** en sidebar visible solo con permiso clínico de lectura, manteniendo Agenda estrictamente administrativa.)*
