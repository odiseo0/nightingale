# P-20261227-01-general-medicine-core-desktop: Medicina General Fluida y Base Clínica Transversal (Desktop)

**Status:** Completed (Olas 1–3 y checkpoints `C01`–`C03` aprobados el `2026-12-29`)
**Created:** 2026-12-27
**Updated:** 2026-12-29
**Task list:** [todo.md](todo.md)
**Related plans:**
- Espejo de API (propietario de contratos y migraciones): [P-20261227-01-general-medicine-core-api](../../../nightingale-api/tasks/P-20261227-01-general-medicine-core-api/plan.md)
- Consistencia visual y anti-burnout previo: [P-20261222-01-clinical-ui-consistency](../P-20261222-01-clinical-ui-consistency/plan.md) (`Completed`)
- Comunicaciones (WhatsApp / SMTP, separado e independiente): [P-20261218-02-communications-kapso-mailpit-desktop](../P-20261218-02-communications-kapso-mailpit-desktop/plan.md) (`Draft`)

## Overview

Transformar la experiencia diaria de **Medicina General** en Nightingale Desktop para eliminar el *screen-hopping* y la fricción documental detectados en la investigación de NotebookLM, construyendo al mismo tiempo una **base clínica transversal reutilizable** que Pediatría, Odontología y futuras especialidades puedan aprovechar sin mezclar sus flujos propios:

1. **Ola 1 — Consulta General Unificada en 1 Vista + Base Transversal (`T01`–`T09` → `C01`):** espacio de consulta en **ruta dedicada** (`/paciente/:patientId/clinica/consulta/nueva` y `/:encounterId`, nunca un `<Modal>` anidado) con divulgación progresiva y regla de *cero datos ocultos* al leer/editar; precarga automática de mediciones tomadas el mismo día (ej. por asistente); cálculo instantáneo de IMC adulto; examen físico de adulto plegable (`No examinado` por defecto); buscador CIE-10 ambulatorio offline (`<50 ms`); diagnósticos de consulta; emisión/impresión en línea de `REC`/`ORD`/`REP`/`CST`/`REF`; edad adulta visible en cabecera; resumen clínico GP con tendencias de PA/IMC/labs; credenciales legales `CD-O02`; campos personalizados `"general"`; y actualización de la Historia Clínica imprimible.
2. **Ola 2 — Operación Diaria Recepción ↔ Consultorio (`T10`–`T11` → `C02`):** sincronización local-first + SSE de `arrival_status` y vista **Cola del día / Sala de espera** en Agenda con relevo visual hacia `billing` (solo si el actor tiene `billing_read`, sin fugas clínicas) y punto de enganche pasivo para confirmaciones de `D46`.
3. **Ola 3 — Confianza Médico-Legal, Portabilidad y Auditoría (`T12`–`T14` → `C03`):** cierre formal de consulta con fricción segura + adendas inmutables, centro de exportación portable (CSV + JSON por paciente online y offline) y visor de auditoría para el propietario.

*(Nota explícita de alcance: el cifrado de SQLite en reposo queda fuera de este plan y se abordará en su propio plan técnico `sqlite-encryption-desktop` para evaluar OpenSSL/SQLCipher vs. SQLite3MultipleCiphers en Windows MSVC sin bloquear esta etapa clínica.)*

## Source of Truth

- [AGENTS.md](../../AGENTS.md) y [tasks/README.md](../README.md) (comprobaciones de arquitectura §§94–111).
- [docs/master-plan.md](../../docs/master-plan.md), [docs/srs.md](../../docs/srs.md) y [docs/technical-architecture.md](../../docs/technical-architecture.md).
- [DESIGN.md](../../DESIGN.md), [DESIGN-RULES.md](../../DESIGN-RULES.md) (§§6, 20, 46) y [.agents/laws-of-ux/SKILL.md](../../.agents/laws-of-ux/SKILL.md).
- Plan espejo API: [P-20261227-01-general-medicine-core-api](../../../nightingale-api/tasks/P-20261227-01-general-medicine-core-api/plan.md).
- Investigación NotebookLM del usuario (*"Historia Clínica y Burnout Médico"*, 9 fuentes).
- Código base verificado: `src/App.tsx`, `src/features/clinical/ClinicalRecordPage.tsx`, `src/features/clinical/ClinicalRecordHeader.tsx`, `src/features/clinical/ClinicalOverviewPanel.tsx`, `src/features/clinical/ClinicalVisitModals.tsx`, `src/features/clinical/ClinicalHistoryPrintModal.tsx`, `src/features/clinical/ClinicalHistorySheet.tsx`, `src/features/settings/AccountSettingsPage.tsx`, `src/features/settings/ClinicalTemplateSettingsPage.tsx`, `src/features/appointments/AgendaPage.tsx`, `src-tauri/Cargo.toml`, `src-tauri/migrations/0037_billing.sql`.

## Architecture Decisions

- **Ruta dedicada para `ClinicalConsultationWorkspace` (nunca `<Modal>`):** siguiendo `DESIGN-RULES.md` §20 y `App.tsx` (`createHashRouter` + `useBlocker`), la consulta unificada vive en `/paciente/:patientId/clinica/consulta/nueva` y `/paciente/:patientId/clinica/consulta/:encounterId` con `ClinicalSafetyStrip` fijo, evitando modales anidados al confirmar o imprimir documentos.
- **Divulgación progresiva con regla *Cero datos ocultos*:**
  - En captura: Nivel 1 muestra lo frecuente del 80–90% de las consultas; Nivel 2 agrupa campos válidos menos comunes a 1 clic (*"Más detalles"* / secciones plegables / chips opcionales), nunca obligatorios si no aplican.
  - En lectura/edición: cualquier campo Nivel 2 con valor registrado se muestra y expande automáticamente para no ocultar contexto clínico.
- **Precarga colaborativa de signos vitales del día:** al abrir una consulta nueva, si existen mediciones válidas capturadas hoy (ej. por una asistente en recepción/triaje), se muestran precargadas con sello *"Registrado hoy · HH:mm"* y opción de conservarlas o registrar una nueva toma, evitando doble captura.
- **Aislamiento de flujos por perfil y reutilización transversal:** `ClinicalConsultationWorkspace` se construye como marco por *slots* extensibles. Los bloques de Medicina General (adulto) se montan solo cuando `enabled_specialty_modules` está vacío (conservando lectura histórica `D31` si luego se activan módulos). Pediatría y Odontología mantienen sus flujos actuales intactos hasta que se decida adoptarlo.
- **Separación estricta clínica ↔ administrativa/financiera:** `PatientsPage.tsx` no importa ni invoca comandos clínicos; el indicador de cobro en la Cola del Día se deriva localmente en UI solo si `billing_read = granted` (`D25`); `AccountSettingsPage.tsx` cablea el comando nuevo `update_professional_profile` hacia `UpdateProfessionalProfile`.
- **Gobernanza visual:** solo tema claro, `Montserrat` (títulos) + `Mulish` (UI/lectura), escala `var(--type-*)`, tokens en `src/styles/tokens.css`, `@phosphor-icons/react`, `<Select>` compartido, `tabular-nums` en tiempos/signos vitales/edades, y nunca depender solo del color para significado clínico.

## Architecture Checks (`tasks/README.md` §§94–111)

- **Propietarios e interfaces públicas:**
  - Rust (`src-tauri/src/components/`): `clinical_records` (CIE-10 offline embebido, `general_physical_exams`), `encounters` / `clinical_records` (`encounter_diagnoses`, cierre y adendas), `clinical_documents` (`REP`/`CST`/`REF`), `account` (`update_professional_profile` + `Professional` en `getAccountView`), `appointments` (`arrival_status` + SSE) y `storage` (migraciones `0038`–`0040`).
  - React (`src/features/`): `clinical/` (`ClinicalConsultationWorkspace`, `<Icd10Picker>`, GP Overview & Print), `appointments/` (Cola del día), `settings/` (`AccountSettingsPage`, `ClinicalTemplateSettingsPage`, Exportación y Auditoría).
- **SQLite local, offline y recuperación:**
  - Funcionan offline: consulta general completa, búsqueda CIE-10 embebida (`<50 ms`), cálculo de IMC adulto, borradores de `REC`/`ORD`/`REP`/`CST`/`REF`, campos personalizados `"general"`, movimientos locales de `arrival_status` y exportación portable desde SQLite.
  - Todo cambio local persiste en SQLite + `sync_outbox` y sobrevive reinicios.
  - Permanecen online-only: emisión/sustitución/anulación de documentos (`EmitClinicalDocument`), descarga de auditoría remota (`GET /audit-events`) y actualización de permisos.
- **Propietario en nube y exclusiones:**
  - `nightingale-api` es la única autoridad de sincronización, contratos `contracts/api-v1/`, permisos vigentes y Patient Hub. Desktop no tiene credenciales SQL ni acceso directo a PostgreSQL.
- **Pruebas de fallo y recuperación relevantes:**
  - Sin conexión: captura completa en `ClinicalConsultationWorkspace`, búsqueda CIE-10 y borradores en `sync_outbox` sin bloqueo ni pérdida tras reiniciar.
  - Conflicto/rechazo remoto (`409 ENCOUNTER_CLOSED` o permiso revocado): conservación en `SyncReviewPage` / aviso claro junto al dato.
  - Fallo de red al emitir documento o consultar auditoría: mensaje claro sin perder el borrador local guardado.
- **Contratos compartidos antes de paralelo:**
  - Cada Ola de Desktop depende del checkpoint API correspondiente (`API C01` → Ola 1 Desktop, `API C02` → Ola 2 Desktop, `API C03` → Ola 3 Desktop) y de copiar `contracts/api-v1/` a `docs/contracts/api-v1/`. **`API C01`–`C03` fueron aprobados en `../nightingale-api` (`alembic head = 20261227_03`) y el corte `2026-12-28` importado byte-a-byte en `docs/contracts/`** (`225 paths, 482 HTTP schemas, 191 batch actions, 20 onlineOnlyActions`; `sourceHead = 8914587f7bdb5dbf902d8c971c5d6b85f6b2a895`, `sourceSha256 = 2fc03186f3909452114e564272b9b21ab2a663ddcac1584b0652cfbf1c34b183`, `API HEAD = df39a8cce0b311fe81531528792371ec3d23afaa`). Desktop Ola 1 (`T01`–`T09`) implementa únicamente el alcance de `C01`.

## Dependency Order

```text
Fase 1 · Ola 1 (requiere API C01)
  T01 (Contracts + SQLite 0038 + Rust IPC/sync parte 1)
    └──► T02 (Rust IPC/sync parte 2: CD-O02, REP/CST/REF, specialty="general")
           ├──► T03 (CIE-10 embebido offline Rust + <Icd10Picker>)
           └──► T04 (Marco transversal ClinicalConsultationWorkspace en ruta dedicada)
                  └──► T05 (Bloques GP 1: vitales + precarga del día + IMC + SOAP + Examen Adulto)
                         └──► T06 (Bloques GP 2: Diagnósticos + Docs en línea + Seguimiento 1-clic)
                                ├──► T07 (Overview GP + edad cabecera + ClinicalHistoryPrintModal/Sheet)
                                └──► T08 (AccountSettings CD-O02 + Campos personalizados + fix ?seccion=)
                                       └──► T09 (Tests UI/Design System + Prueba de una tarde)
                                              └──► C01 (Checkpoint Fin Ola 1)

Fase 2 · Ola 2 (requiere API C02 y C01)
  C01 ──► T10 (SQLite 0039 + Rust IPC/sync + SSE arrival_status)
            └──► T11 (Cola del día / Sala de espera en Agenda + relevo billing + gancho D46)
                   └──► C02 (Checkpoint Fin Ola 2)

Fase 3 · Ola 3 (requiere API C03 y C02)
  C02 ──► T12 (SQLite 0040 + UX cierre con fricción segura + adendas)
            ├──► T13 (Centro de Exportación Portable CSV/JSON online y offline)
            └──► T14 (Visor de Auditoría owner + compuerta final)
                   └──► C03 (Checkpoint Final de Etapa Desktop)
```

## Task List

### Phase 1: Ola 1 — Consulta General Unificada en 1 Vista + Base Transversal
- [x] T01: Sincronizar contratos `api-v1`, crear migración SQLite `0038_general_medicine_core.sql` y comandos Rust IPC/sync (parte 1: diagnósticos y examen adulto)
- [x] T02: Completar comandos Rust IPC/sync (parte 2: `update_professional_profile`, documentos `REP`/`CST`/`REF` y `specialty = "general"`)
- [x] T03: Embeber catálogo CIE-10 ambulatorio offline en Rust (`<50 ms`) y construir componente `<Icd10Picker>` reutilizable
- [x] T04: Construir marco transversal `ClinicalConsultationWorkspace` en ruta dedicada con `useBlocker` y divulgación progresiva
- [x] T05: Implementar bloques GP parte 1 — vitales con precarga del día, IMC adulto, SOAP y examen físico adulto plegable
- [x] T06: Implementar bloques GP parte 2 — diagnósticos de consulta, emisión/impresión en línea de documentos y seguimiento 1-clic
- [x] T07: Actualizar cabecera (edad GP), `ClinicalOverviewPanel` (tendencias GP) y `ClinicalHistoryPrintModal`/`Sheet`
- [x] T08: Cablear credenciales `CD-O02` en `AccountSettingsPage` y habilitar `"general"` como "Campos personalizados" (corrigiendo `?section=` → `?seccion=` en destino y callers)
- [x] T09: Añadir pruebas UI/design-system de Ola 1 y ejecutar validación manual *"Prueba de una tarde"* (automatización y revisión profunda listas; validación manual en `C01`)

### C01: Checkpoint Fin Ola 1 Desktop
- [x] `pnpm build`, `pnpm test:ui` (`274/274`) y `cargo test --workspace --locked` (`630 passed; 0 failed; 9 ignored` + `5` `core_persistence` + `1` doc-test) pasan tras remediación exhaustiva Rondas 1 y 2 y pulido UX/UI post-`C01` (ver evidencia en `todo.md`)
- [x] *"Prueba de una tarde"* validada con flujo completo offline/online y revisión del usuario (aprobado el `2026-12-29`)

### Phase 2: Ola 2 — Operación Diaria Recepción ↔ Consultorio
- [x] T10: Crear migración SQLite `0039_waiting_room_handoff.sql` + comandos Rust IPC/sync y actualización SSE de `arrival_status`
- [x] T11: Construir vista **Cola del día / Sala de espera** en `AgendaPage.tsx` con relevo local-first a cobro (`billing_read`) y gancho pasivo `D46`

### C02: Checkpoint Fin Ola 2 Desktop
- [x] `pnpm build` (exit `0`), `pnpm test:ui` (`279/279`), `cargo test --workspace --locked` (`638 passed; 0 failed; 9 ignored` + `5` `core_persistence` + `1` doc-test) y `cargo clippy --workspace --all-targets --locked` (0 warnings en archivos de Ola 2) pasan en verde tras revisión y remediación completa Ronda 2 (ver evidencia en `todo.md`)
- [x] Relevo Recepción ↔ Consultorio ↔ Cobro validado sin fugas clínicas ni dependencias circulares (aprobado el `2026-12-29`)

### Phase 3: Ola 3 — Confianza Médico-Legal, Portabilidad y Auditoría
- [x] T12: Crear migración SQLite `0040_encounter_closure_addenda.sql` + UX de cierre con fricción segura y adendas
- [x] T13: Construir Centro de Exportación Portable (`owner`-only, CSV y JSON por paciente online/offline)
- [x] T14: Construir Visor de Auditoría para `owner` y ejecutar compuerta final de etapa

### C03: Checkpoint Final de Etapa Desktop
- [x] `pnpm build` (exit `0`), `pnpm test:ui` (`288/288`), `cargo test --workspace --locked` (`652 passed; 0 failed; 9 ignored` + `5` `core_persistence` + `1` doc-test) y `cargo clippy --workspace --all-targets --locked` (0 warnings en Ola 3) pasan sin regresiones tras auditoría independiente de dos ejes y remediación Rondas 2 y 3 (ver evidencia en `todo.md`)
- [x] Verificación de flujo completo, offline/recuperación y aprobación final del usuario (aprobado el `2026-12-29`)

## Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Sobrecarga visual en `ClinicalConsultationWorkspace` (*sesgo aditivo*) | High | Ruta dedicada (no modal), divulgación progresiva Nivel 1/Nivel 2 estricta, regla *cero datos ocultos* al leer, y validación mediante *"Prueba de una tarde"* en `T09`. |
| Fuga de información clínica hacia `PatientsPage.tsx` o recepción sin permiso | High | Mantener `PatientsPage.tsx` libre de imports clínicos; calcular badge de cobro en Cola del Día solo cuando `billing_read = granted`; verificar mediante tests `test:ui`. |
| Regresiones en Pediatría u Odontología al evolucionar `ClinicalRecordHeader` / `ClinicalOverviewPanel` | Medium | Aislar ramas mediante `is_general_medicine_mode` y conservar sin cambios los módulos pediátrico y dental existentes. |
| Pérdida de cambios sin guardar en consulta | Medium | `useBlocker` de `createHashRouter` + confirmación antes de salir + persistencia atómica local-first en `sync_outbox`. |

## Open Questions

None (alcance y separación del cifrado SQLite confirmados por el usuario el 2026-12-27).
